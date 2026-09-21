"""
Regression tests for session lifecycle stale-RUNNING reconciliation.

Root cause: when a VisionQueue backend is killed (SIGKILL, crash, power loss),
CVService.stop() never runs, so the active session remains with
status='RUNNING' and ended_at=NULL in the database.  On the next launch a new
session is created, but the old RUNNING record persists — the /api/v1/sessions
endpoint then reports multiple "running" sessions.

Fix: CVService.start() now calls repo.close_stale_running_sessions() before
creating the new session, closing any orphaned RUNNING records for this camera.
"""

import time
import pytest
from unittest.mock import MagicMock, patch

from visionqueue.persistence.models import (
    CameraRecord,
    SessionCreateRecord,
    SessionCloseRecord,
)
from visionqueue.persistence.database import Database
from visionqueue.persistence.repository import PersistenceRepository


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_camera(repo: PersistenceRepository, source: str = "0") -> int:
    """Create a camera record and return its id.
    Uses the same name format as CVService._ensure_camera_record().
    """
    return repo.get_or_create_camera(
        CameraRecord(
            id=None,
            name=f"Camera {source}",
            source=str(source),
            location=None,
            capacity=None,
            roi_x=None,
            roi_y=None,
            roi_width=None,
            roi_height=None,
            created_at="2026-01-01T00:00:00Z",
        )
    )


def _insert_session(
    repo: PersistenceRepository,
    session_id: str,
    camera_id: int,
    status: str = "RUNNING",
    started_at: str = "2026-01-01T00:00:00Z",
) -> None:
    """Insert a session record directly (bypassing ON CONFLICT logic)."""
    repo.execute(
        SessionCreateRecord(
            id=session_id,
            camera_id=camera_id,
            started_at=started_at,
            status=status,
        )
    )


def _close_session(
    repo: PersistenceRepository,
    session_id: str,
    status: str = "STOPPED",
    ended_at: str = "2026-01-01T01:00:00Z",
) -> None:
    """Close a session directly."""
    repo.execute(
        SessionCloseRecord(
            session_id=session_id,
            ended_at=ended_at,
            status=status,
        )
    )


# ---------------------------------------------------------------------------
# Unit tests — PersistenceRepository.close_stale_running_sessions()
# ---------------------------------------------------------------------------

class TestCloseStaleRunningSessions:
    """Tests for the repository-level stale session reconciliation."""

    def test_closes_stale_running_sessions_for_camera(self, tmp_path):
        """All RUNNING sessions for the given camera are closed."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)

        cam_id = _make_camera(repo)
        _insert_session(repo, "old-sess-1", cam_id)
        _insert_session(repo, "old-sess-2", cam_id)

        closed = repo.close_stale_running_sessions(cam_id, "2026-06-01T12:00:00Z")

        assert closed == 2
        s1 = repo.get_session("old-sess-1")
        s2 = repo.get_session("old-sess-2")
        assert s1["status"] == "STOPPED"
        assert s1["ended_at"] == "2026-06-01T12:00:00Z"
        assert s2["status"] == "STOPPED"
        assert s2["ended_at"] == "2026-06-01T12:00:00Z"

    def test_returns_zero_when_no_stale_sessions(self, tmp_path):
        """No RUNNING sessions → zero closed, no error."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)

        cam_id = _make_camera(repo)
        closed = repo.close_stale_running_sessions(cam_id, "2026-06-01T12:00:00Z")
        assert closed == 0

    def test_does_not_close_sessions_for_other_cameras(self, tmp_path):
        """Only sessions belonging to the specified camera are closed."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)

        cam_a = _make_camera(repo, source="0")
        cam_b = _make_camera(repo, source="1")

        _insert_session(repo, "sess-cam-a", cam_a)
        _insert_session(repo, "sess-cam-b", cam_b)

        closed = repo.close_stale_running_sessions(cam_a, "2026-06-01T12:00:00Z")

        assert closed == 1
        assert repo.get_session("sess-cam-a")["status"] == "STOPPED"
        # cam_b session must remain RUNNING
        assert repo.get_session("sess-cam-b")["status"] == "RUNNING"

    def test_does_not_touch_already_stopped_sessions(self, tmp_path):
        """Historical STOPPED/FAILED sessions are not modified."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)

        cam_id = _make_camera(repo)
        _insert_session(repo, "old-stopped", cam_id, status="RUNNING")
        _close_session(repo, "old-stopped", status="STOPPED", ended_at="2026-05-01T00:00:00Z")

        _insert_session(repo, "still-running", cam_id)

        closed = repo.close_stale_running_sessions(cam_id, "2026-06-01T12:00:00Z")

        assert closed == 1  # only "still-running"
        stopped = repo.get_session("old-stopped")
        assert stopped["status"] == "STOPPED"
        assert stopped["ended_at"] == "2026-05-01T00:00:00Z"  # original close time preserved

    def test_preserves_historical_measurements_and_events(self, tmp_path):
        """Closing stale sessions does not delete or modify measurement/event data."""
        from visionqueue.persistence.models import MeasurementRecord, EventRecord

        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)

        cam_id = _make_camera(repo)
        _insert_session(repo, "sess-with-data", cam_id)

        repo.execute(MeasurementRecord(
            session_id="sess-with-data",
            recorded_at="2026-01-01T00:01:00Z",
            current_count=5,
            unique_count=8,
            entries=3,
            exits=1,
            net_count=2,
            occupancy_percent=10.0,
            crowd_level="LOW",
            crowd_trend="STABLE",
            peak_count=6,
            peak_occupancy_percent=12.0,
            peak_timestamp="2026-01-01T00:00:30Z",
            processing_latency_ms=15.0,
            system_state="LIVE",
            camera_state="CONNECTED",
            queue_people=0,
        ))
        repo.execute(EventRecord(
            session_id="sess-with-data",
            event_type="ENTRY",
            occurred_at="2026-01-01T00:01:05Z",
            value=1,
            zone=None,
            metadata_json=None,
            dedup_key="sess-with-data:ENTRY:1",
        ))

        repo.close_stale_running_sessions(cam_id, "2026-06-01T12:00:00Z")

        history = repo.get_history("sess-with-data")
        assert len(history) == 1
        assert history[0]["current_count"] == 5

        events = repo.get_events("sess-with-data")
        assert len(events) == 1
        assert events[0]["event_type"] == "ENTRY"


# ---------------------------------------------------------------------------
# Integration test — CVService startup reconciliation
# ---------------------------------------------------------------------------

class TestCVServiceStartupReconciliation:
    """Test that CVService.start() reconciles stale RUNNING sessions."""

    def test_startup_closes_stale_and_creates_one_running(self, tmp_path):
        """Simulate: old process left RUNNING sessions, new start() reconciles them."""
        from visionqueue.api.service import CVService
        from visionqueue.persistence.config import PersistenceConfig
        from visionqueue.pipeline.types import CVPipelineConfig

        db_path = str(tmp_path / "lifecycle.db")

        # --- Phase 1: simulate a previous process that left stale sessions ---
        db = Database(db_path)
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo, source="rtsp://test")
        _insert_session(repo, "stale-session-1", cam_id, started_at="2025-01-01T00:00:00Z")
        _insert_session(repo, "stale-session-2", cam_id, started_at="2025-06-01T00:00:00Z")
        # Also add a historical STOPPED session that must not be touched
        _insert_session(repo, "historical-stopped", cam_id, status="RUNNING")
        _close_session(repo, "historical-stopped", status="STOPPED", ended_at="2025-12-01T00:00:00Z")
        del db, repo  # close so the service can open the same DB

        # --- Phase 2: start a fresh CVService ---
        from visionqueue.camera.types import CameraConfig
        pipeline_config = CVPipelineConfig()
        # Ensure the pipeline uses the same camera source as the stale sessions
        pipeline_config.camera = CameraConfig(source="rtsp://test")
        new_session_id = pipeline_config.session_id

        mock_pipeline = MagicMock()
        mock_pipeline.config = pipeline_config
        mock_pipeline.last_state = None

        persistence_config = PersistenceConfig(enabled=True, database_path=db_path)
        service = CVService.__new__(CVService)
        # Minimal internal state needed for start()
        service._pipeline = mock_pipeline
        service._persistence_config = persistence_config
        service._persistence_healthy = True
        service._running = False
        service._thread = None
        service._stop_event = MagicMock()
        service._lifecycle_lock = __import__("threading").Lock()
        service._state_lock = __import__("threading").Lock()
        service._active_session_id = None
        service._writer = None
        service._repo = None
        service._camera_id = None
        service._frame_encoder = None
        service._prev_persist_state = {}
        service._known_active_alerts = set()
        service._pending_critical = set()
        service._in_flight_critical = set()
        service._latest_state_dict = None
        service._latest_tracks = None

        # Mock pipeline.start() so it doesn't try to open a camera
        mock_pipeline.start = MagicMock()

        service.start()

        # --- Assertions ---
        # The service should have closed 2 stale RUNNING sessions
        db2 = Database(db_path)
        repo2 = PersistenceRepository(db2)

        sessions = repo2.get_sessions(limit=100)
        running = [s for s in sessions if s["status"] == "RUNNING"]
        stopped = [s for s in sessions if s["status"] == "STOPPED"]

        # Exactly one RUNNING session (the new one)
        assert len(running) == 1
        assert running[0]["id"] == new_session_id

        # Stale sessions + historical stopped = 3 STOPPED
        assert len(stopped) == 3

        # Historical session's ended_at is preserved (not overwritten)
        hist = repo2.get_session("historical-stopped")
        assert hist["ended_at"] == "2025-12-01T00:00:00Z"

        # Cleanup
        service._running = False
        service._stop_event.set()
        if service._writer:
            service._writer.stop_async_worker()

    def test_clean_startup_with_no_stale_sessions(self, tmp_path):
        """Fresh database with no stale sessions still works correctly."""
        from visionqueue.api.service import CVService
        from visionqueue.persistence.config import PersistenceConfig
        from visionqueue.pipeline.types import CVPipelineConfig

        db_path = str(tmp_path / "clean.db")

        pipeline_config = CVPipelineConfig()
        new_session_id = pipeline_config.session_id

        mock_pipeline = MagicMock()
        mock_pipeline.config = pipeline_config
        mock_pipeline.last_state = None
        mock_pipeline.start = MagicMock()

        persistence_config = PersistenceConfig(enabled=True, database_path=db_path)
        service = CVService.__new__(CVService)
        service._pipeline = mock_pipeline
        service._persistence_config = persistence_config
        service._persistence_healthy = True
        service._running = False
        service._thread = None
        service._stop_event = MagicMock()
        service._lifecycle_lock = __import__("threading").Lock()
        service._state_lock = __import__("threading").Lock()
        service._active_session_id = None
        service._writer = None
        service._repo = None
        service._camera_id = None
        service._frame_encoder = None
        service._prev_persist_state = {}
        service._known_active_alerts = set()
        service._pending_critical = set()
        service._in_flight_critical = set()
        service._latest_state_dict = None
        service._latest_tracks = None

        service.start()

        db2 = Database(db_path)
        repo2 = PersistenceRepository(db2)
        sessions = repo2.get_sessions(limit=100)
        running = [s for s in sessions if s["status"] == "RUNNING"]

        assert len(running) == 1
        assert running[0]["id"] == new_session_id

        service._running = False
        service._stop_event.set()
        if service._writer:
            service._writer.stop_async_worker()

    def test_graceful_stop_closes_active_session(self, tmp_path):
        """After start(), calling stop() closes the active session as STOPPED."""
        from visionqueue.api.service import CVService
        from visionqueue.persistence.config import PersistenceConfig
        from visionqueue.pipeline.types import CVPipelineConfig

        db_path = str(tmp_path / "stop.db")

        pipeline_config = CVPipelineConfig()
        session_id = pipeline_config.session_id

        mock_pipeline = MagicMock()
        mock_pipeline.config = pipeline_config
        mock_pipeline.last_state = None
        mock_pipeline.start = MagicMock()
        mock_pipeline.stop = MagicMock()

        persistence_config = PersistenceConfig(enabled=True, database_path=db_path)
        service = CVService.__new__(CVService)
        service._pipeline = mock_pipeline
        service._persistence_config = persistence_config
        service._persistence_healthy = True
        service._running = False
        service._thread = None
        service._stop_event = MagicMock()
        service._lifecycle_lock = __import__("threading").Lock()
        service._state_lock = __import__("threading").Lock()
        service._active_session_id = None
        service._writer = None
        service._repo = None
        service._camera_id = None
        service._frame_encoder = None
        service._prev_persist_state = {}
        service._known_active_alerts = set()
        service._pending_critical = set()
        service._in_flight_critical = set()
        service._latest_state_dict = None
        service._latest_tracks = None

        service.start()
        assert service._active_session_id == session_id

        service.stop()

        db2 = Database(db_path)
        repo2 = PersistenceRepository(db2)
        sess = repo2.get_session(session_id)
        assert sess is not None
        assert sess["status"] == "STOPPED"
        assert sess["ended_at"] is not None
        assert service._active_session_id is None


# ---------------------------------------------------------------------------
# Helper — build a minimal CVService for ownership tests
# ---------------------------------------------------------------------------

def _build_service(db_path, source="rtsp://test", mock_stop=True):
    """Create a minimal CVService with mocked pipeline for ownership tests."""
    from visionqueue.api.service import CVService
    from visionqueue.persistence.config import PersistenceConfig
    from visionqueue.pipeline.types import CVPipelineConfig
    from visionqueue.camera.types import CameraConfig

    pipeline_config = CVPipelineConfig()
    pipeline_config.camera = CameraConfig(source=source)

    mock_pipeline = MagicMock()
    mock_pipeline.config = pipeline_config
    mock_pipeline.last_state = None
    mock_pipeline.start = MagicMock()
    if mock_stop:
        mock_pipeline.stop = MagicMock()

    persistence_config = PersistenceConfig(enabled=True, database_path=db_path)
    service = CVService.__new__(CVService)
    service._pipeline = mock_pipeline
    service._persistence_config = persistence_config
    service._persistence_healthy = True
    service._running = False
    service._thread = None
    service._stop_event = MagicMock()
    service._lifecycle_lock = __import__("threading").Lock()
    service._state_lock = __import__("threading").Lock()
    service._active_session_id = None
    service._writer = None
    service._repo = None
    service._camera_id = None
    service._frame_encoder = None
    service._prev_persist_state = {}
    service._known_active_alerts = {}
    service._pending_critical = {}
    service._in_flight_critical = set()
    service._latest_state_dict = {}
    service._latest_tracks = []
    return service


# ---------------------------------------------------------------------------
# Unit tests — Process ownership via repository
# ---------------------------------------------------------------------------

class TestProcessOwnership:
    """Tests for the repository-level process ownership mechanism."""

    def test_claim_ownership_succeeds_on_clean_database(self, tmp_path):
        """First claim on a camera succeeds without error."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo)

        repo.claim_ownership(cam_id, pid=1234, started_at="2026-01-01T00:00:00Z")

        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_id,)).fetchone()
        conn.close()
        assert row is not None
        assert row["pid"] == 1234

    def test_claim_ownership_fails_when_pid_alive(self, tmp_path):
        """Claiming ownership of a camera owned by a live PID raises ValueError."""
        import os
        from unittest.mock import patch
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo)

        # Claim with a foreign PID (not ours, but we'll mock os.kill to treat it as alive)
        repo.claim_ownership(cam_id, pid=999997, started_at="2026-01-01T00:00:00Z")

        # Second claim with a DIFFERENT PID — mock os.kill to indicate the first is alive
        def fake_kill(pid, signal):
            if pid == 999997:
                return  # alive — no exception
            raise OSError("No such process")

        with patch("os.kill", side_effect=fake_kill):
            with pytest.raises(ValueError, match="already owned by process"):
                repo.claim_ownership(cam_id, pid=999996, started_at="2026-06-01T00:00:00Z")

    def test_claim_ownership_takes_over_dead_pid(self, tmp_path):
        """If the owning PID is dead, a new process can claim ownership."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo)

        # Claim with a definitely-dead PID (999999 is not a real process)
        repo.claim_ownership(cam_id, pid=999999, started_at="2026-01-01T00:00:00Z")

        # New claim with another dead PID should succeed (takeover)
        repo.claim_ownership(cam_id, pid=999998, started_at="2026-06-01T00:00:00Z")

        conn = db.get_connection()
        row = conn.execute("SELECT pid FROM process_ownership WHERE camera_id = ?", (cam_id,)).fetchone()
        conn.close()
        assert row["pid"] == 999998

    def test_release_ownership_clears_row(self, tmp_path):
        """Releasing ownership removes the row for the given PID."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo)

        repo.claim_ownership(cam_id, pid=1234, started_at="2026-01-01T00:00:00Z")
        repo.release_ownership(cam_id, pid=1234)

        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_id,)).fetchone()
        conn.close()
        assert row is None

    def test_release_ownership_does_not_affect_other_cameras(self, tmp_path):
        """Releasing ownership for one camera does not affect another."""
        db = Database(str(tmp_path / "test.db"))
        db.initialize()
        repo = PersistenceRepository(db)
        cam_a = _make_camera(repo, source="0")
        cam_b = _make_camera(repo, source="1")

        repo.claim_ownership(cam_a, pid=1234, started_at="2026-01-01T00:00:00Z")
        repo.claim_ownership(cam_b, pid=5678, started_at="2026-01-01T00:00:00Z")

        repo.release_ownership(cam_a, pid=1234)

        conn = db.get_connection()
        row_a = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_a,)).fetchone()
        row_b = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_b,)).fetchone()
        conn.close()
        assert row_a is None
        assert row_b is not None
        assert row_b["pid"] == 5678


# ---------------------------------------------------------------------------
# Integration tests — CVService ownership lifecycle
# ---------------------------------------------------------------------------

class TestCVServiceOwnership:
    """Tests for the CVService-level process ownership enforcement."""

    def test_start_claims_ownership_and_stop_releases(self, tmp_path):
        """start() claims ownership; stop() releases it."""
        db_path = str(tmp_path / "own.db")
        service = _build_service(db_path)
        service.start()

        # Ownership row should exist
        db = Database(db_path)
        repo = PersistenceRepository(db)
        cam_id = service._camera_id
        import os
        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_id,)).fetchone()
        conn.close()
        assert row is not None
        assert row["pid"] == os.getpid()

        service.stop()

        # Ownership row should be released
        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership WHERE camera_id = ?", (cam_id,)).fetchone()
        conn.close()
        assert row is None

    def test_second_service_same_camera_rejected(self, tmp_path):
        """A second CVService for the same camera/database is rejected when the first is alive."""
        import os
        from unittest.mock import patch
        db_path = str(tmp_path / "steal.db")

        service_a = _build_service(db_path)
        service_a.start()

        real_pid = os.getpid()

        # Attempting to start a second service for the same camera with a
        # different PID should fail.  Mock os.getpid() to simulate a second
        # process, and os.kill to indicate the first process is still alive.
        service_b = _build_service(db_path)
        with patch("visionqueue.api.service.os.getpid", return_value=999999), \
             patch("os.kill", return_value=None):
            with pytest.raises(ValueError, match="already owned by process"):
                service_b.start()

        service_a.stop()

    def test_second_service_different_camera_allowed(self, tmp_path):
        """Two CVService instances for different cameras on the same DB can coexist."""
        db_path = str(tmp_path / "multi.db")

        service_a = _build_service(db_path, source="rtsp://cam-a")
        service_a.start()

        service_b = _build_service(db_path, source="rtsp://cam-b")
        service_b.start()

        # Both should be running
        assert service_a._active_session_id is not None
        assert service_b._active_session_id is not None
        assert service_a._active_session_id != service_b._active_session_id

        service_a.stop()
        service_b.stop()

    def test_crash_recovery_takes_over_dead_process(self, tmp_path):
        """A new process can take over after the previous process died (dead PID)."""
        import os
        db_path = str(tmp_path / "crash.db")

        # Phase 1: simulate a process that crashed (insert fake dead-PID ownership + stale session)
        db = Database(db_path)
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo, source="rtsp://test")
        _insert_session(repo, "crashed-session", cam_id, started_at="2025-01-01T00:00:00Z")
        # Insert ownership with a definitely-dead PID
        repo.claim_ownership(cam_id, pid=999999, started_at="2025-01-01T00:00:00Z")
        del db, repo

        # Phase 2: start a new service — should take over and close stale session
        service = _build_service(db_path, source="rtsp://test")
        service.start()

        db2 = Database(db_path)
        repo2 = PersistenceRepository(db2)
        sessions = repo2.get_sessions(limit=100)
        running = [s for s in sessions if s["status"] == "RUNNING"]
        stopped = [s for s in sessions if s["status"] == "STOPPED"]

        # Old crashed session is closed
        assert len(stopped) == 1
        assert stopped[0]["id"] == "crashed-session"

        # New session is RUNNING
        assert len(running) == 1
        assert running[0]["id"] == service._active_session_id

        service.stop()

    def test_ownership_preserves_historical_stopped_sessions(self, tmp_path):
        """Ownership claiming and stale reconciliation do not touch historical STOPPED sessions."""
        db_path = str(tmp_path / "hist.db")

        # Phase 1: insert a historical STOPPED session
        db = Database(db_path)
        db.initialize()
        repo = PersistenceRepository(db)
        cam_id = _make_camera(repo, source="rtsp://test")
        _insert_session(repo, "old-stopped", cam_id, status="RUNNING")
        _close_session(repo, "old-stopped", status="STOPPED", ended_at="2025-06-01T00:00:00Z")
        del db, repo

        # Phase 2: start service
        service = _build_service(db_path, source="rtsp://test")
        service.start()

        db2 = Database(db_path)
        repo2 = PersistenceRepository(db2)
        hist = repo2.get_session("old-stopped")
        assert hist is not None
        assert hist["status"] == "STOPPED"
        assert hist["ended_at"] == "2025-06-01T00:00:00Z"

        service.stop()

    def test_graceful_stop_releases_ownership(self, tmp_path):
        """After graceful stop, a new process can claim the same camera."""
        import os
        db_path = str(tmp_path / "graceful.db")

        service_a = _build_service(db_path, source="rtsp://cam")
        service_a.start()

        # Verify ownership is held
        db = Database(db_path)
        repo = PersistenceRepository(db)
        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership").fetchone()
        conn.close()
        assert row is not None
        assert row["pid"] == os.getpid()

        service_a.stop()

        # Verify ownership is released
        conn = db.get_connection()
        row = conn.execute("SELECT * FROM process_ownership").fetchone()
        conn.close()
        assert row is None

        # New service should be able to start without error
        service_b = _build_service(db_path, source="rtsp://cam")
        service_b.start()
        assert service_b._active_session_id is not None
        service_b.stop()
