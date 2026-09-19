"""Tests for GET /api/v1/frame endpoint."""

from concurrent.futures import ThreadPoolExecutor
import threading
from unittest.mock import MagicMock, patch

import cv2
import numpy as np
import pytest
from starlette.testclient import TestClient

from visionqueue.api.app import create_app
from visionqueue.api.config import APIConfig
from visionqueue.api.dependencies import reset_cv_service
from visionqueue.api.service import CVService
from visionqueue.camera.types import FrameData, SourceState
from visionqueue.persistence.config import PersistenceConfig


@pytest.fixture
def dummy_frame():
    """Create a deterministic synthetic BGR frame for testing."""
    img = np.zeros((480, 640, 3), dtype=np.uint8)
    cv2.rectangle(img, (50, 50), (200, 200), (0, 255, 0), -1)
    return img


@pytest.fixture
def mock_service(tmp_path, dummy_frame):
    """Fixture providing a configured CVService with a mock camera and pipeline."""
    reset_cv_service()
    db_path = str(tmp_path / "frame_test.db")
    pcfg = PersistenceConfig(enabled=False, database_path=db_path)

    mock_camera = MagicMock()
    mock_camera.is_running = True
    mock_camera.get_latest_frame.return_value = FrameData(
        frame=dummy_frame,
        timestamp=1726000000.5,
        frame_id=1,
        width=640,
        height=480,
        source_state=SourceState.RUNNING,
        fps=30.0,
    )

    mock_pipeline = MagicMock()
    mock_pipeline.camera = mock_camera
    mock_pipeline.config.session_id = "frame_test_session"
    mock_pipeline.config.camera.source = "0"
    mock_pipeline.config.analytics.capacity = 50
    mock_pipeline.config.enable_roi = False
    mock_pipeline.config.roi = None

    service = CVService(pipeline=mock_pipeline, persistence_config=pcfg)
    yield service
    if service.is_running:
        service.stop()
    reset_cv_service()


@pytest.fixture
def client(mock_service):
    app = create_app(
        APIConfig(debug=True, persistence=mock_service._persistence_config),
        cv_service=mock_service,
    )
    return TestClient(app)


def test_frame_endpoint_success_200_and_headers(client, mock_service):
    """GET /api/v1/frame returns 200 with image/jpeg and all required metadata headers."""
    mock_service._running = True

    res = client.get("/api/v1/frame")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/jpeg"
    assert res.headers["x-frame-id"] == "1"
    assert res.headers["x-capture-timestamp"] == "1726000000.500000"
    assert res.headers["x-frame-width"] == "640"
    assert res.headers["x-frame-height"] == "480"
    assert res.headers["cache-control"] == "no-store, must-revalidate"

    # JPEG magic bytes (FF D8 FF)
    assert res.content[:3] == b"\xff\xd8\xff"


def test_frame_endpoint_dimensions_match_jpeg(client, mock_service):
    """Decoded JPEG image dimensions match X-Frame-Width and X-Frame-Height headers."""
    mock_service._running = True

    res = client.get("/api/v1/frame")
    assert res.status_code == 200

    np_buf = np.frombuffer(res.content, dtype=np.uint8)
    decoded = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
    assert decoded is not None
    h, w = decoded.shape[:2]

    assert w == int(res.headers["x-frame-width"])
    assert h == int(res.headers["x-frame-height"])
    assert w == 640
    assert h == 480


def test_frame_endpoint_503_when_pipeline_not_running(client, mock_service):
    """Returns clean 503 ErrorResponse when CV pipeline is stopped / not running."""
    mock_service._running = False

    res = client.get("/api/v1/frame")
    assert res.status_code == 503
    assert "detail" in res.json()
    assert "not running" in res.json()["detail"].lower()


def test_frame_endpoint_503_when_camera_offline(client, mock_service):
    """Returns clean 503 ErrorResponse when camera is offline or stopped."""
    mock_service._running = True
    mock_service.pipeline.camera.is_running = False

    res = client.get("/api/v1/frame")
    assert res.status_code == 503
    assert "detail" in res.json()
    assert "camera" in res.json()["detail"].lower() or "offline" in res.json()["detail"].lower()


def test_frame_endpoint_503_when_no_frame_captured(client, mock_service):
    """Returns clean 503 ErrorResponse when camera has not yet captured a frame."""
    mock_service._running = True
    mock_service.pipeline.camera.is_running = True
    mock_service.pipeline.camera.get_latest_frame.return_value = None

    res = client.get("/api/v1/frame")
    assert res.status_code == 503
    assert "detail" in res.json()
    assert "no usable" in res.json()["detail"].lower()


def test_frame_endpoint_does_not_instantiate_videocapture(client, mock_service):
    """Endpoint must NEVER instantiate cv2.VideoCapture or open a second camera stream."""
    mock_service._running = True

    with patch("cv2.VideoCapture") as mock_vcap:
        res = client.get("/api/v1/frame")
        assert res.status_code == 200
        assert mock_vcap.call_count == 0


def test_frame_endpoint_monotonic_and_duplicate_frame_ids(client, mock_service, dummy_frame):
    """Repeated calls return monotonically non-decreasing frame IDs and allow duplicates."""
    mock_service._running = True

    # 1. Call at frame_id 10
    mock_service.pipeline.camera.get_latest_frame.return_value = FrameData(
        frame=dummy_frame,
        timestamp=1726000001.0,
        frame_id=10,
        width=640,
        height=480,
        source_state=SourceState.RUNNING,
        fps=30.0,
    )
    res1 = client.get("/api/v1/frame")
    assert res1.status_code == 200
    assert res1.headers["x-frame-id"] == "10"

    # 2. Call again before camera produces a newer frame — duplicate frame ID returned
    res2 = client.get("/api/v1/frame")
    assert res2.status_code == 200
    assert res2.headers["x-frame-id"] == "10"

    # 3. Camera advances to frame_id 11
    mock_service.pipeline.camera.get_latest_frame.return_value = FrameData(
        frame=dummy_frame,
        timestamp=1726000001.033,
        frame_id=11,
        width=640,
        height=480,
        source_state=SourceState.RUNNING,
        fps=30.0,
    )
    res3 = client.get("/api/v1/frame")
    assert res3.status_code == 200
    assert res3.headers["x-frame-id"] == "11"

    # 4. Camera skips a dropped frame and advances to frame_id 15
    mock_service.pipeline.camera.get_latest_frame.return_value = FrameData(
        frame=dummy_frame,
        timestamp=1726000001.166,
        frame_id=15,
        width=640,
        height=480,
        source_state=SourceState.RUNNING,
        fps=30.0,
    )
    res4 = client.get("/api/v1/frame")
    assert res4.status_code == 200
    assert res4.headers["x-frame-id"] == "15"

    frame_ids = [
        int(res1.headers["x-frame-id"]),
        int(res2.headers["x-frame-id"]),
        int(res3.headers["x-frame-id"]),
        int(res4.headers["x-frame-id"]),
    ]
    # Check monotonicity
    assert frame_ids == sorted(frame_ids)
    assert frame_ids == [10, 10, 11, 15]


def test_jpeg_encoding_runs_off_pipeline_thread(client, mock_service):
    """JPEG encoding must NOT execute on the CV pipeline worker thread."""
    mock_service._running = True

    encoding_threads = []
    original_imencode = cv2.imencode

    def recording_imencode(*args, **kwargs):
        encoding_threads.append(threading.current_thread().name)
        return original_imencode(*args, **kwargs)

    with patch("visionqueue.api.encoder.cv2.imencode", side_effect=recording_imencode):
        res = client.get("/api/v1/frame")
        assert res.status_code == 200

    assert len(encoding_threads) >= 1
    for t_name in encoding_threads:
        assert "CVService-Worker" not in t_name
        assert "VisionQueue-FrameEncoder" in t_name


def test_concurrency_and_storm_protection(client, mock_service):
    """Concurrent requests for the same frame reuse cached encoded bytes without re-encoding."""
    mock_service._running = True

    encode_call_count = 0
    encode_lock = threading.Lock()
    original_imencode = cv2.imencode

    def counting_imencode(*args, **kwargs):
        nonlocal encode_call_count
        with encode_lock:
            encode_call_count += 1
        return original_imencode(*args, **kwargs)

    with patch("visionqueue.api.encoder.cv2.imencode", side_effect=counting_imencode):
        def make_request():
            return client.get("/api/v1/frame")

        with ThreadPoolExecutor(max_workers=8) as executor:
            futures = [executor.submit(make_request) for _ in range(16)]
            results = [f.result() for f in futures]

    for res in results:
        assert res.status_code == 200
        assert res.headers["x-frame-id"] == "1"
        assert res.content[:3] == b"\xff\xd8\xff"

    # Encoding storm prevented: for 16 concurrent requests on the same frame,
    # cv2.imencode is called exactly once!
    assert encode_call_count == 1
