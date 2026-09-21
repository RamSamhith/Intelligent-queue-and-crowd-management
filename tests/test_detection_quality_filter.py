"""Unit tests for DetectionQualityFilter.

Tests the six required scenarios:
1. Small bottom-edge weak detection -> rejected
2. Normal full-body detection -> accepted
3. Legitimate edge-touching person with adequate size/confidence -> accepted
4. Small but high-confidence person -> accepted
5. Multi-person close/overlapping detections -> preserved
6. Zero-person scene -> unchanged
"""

from __future__ import annotations

import pytest

from visionqueue.detection.types import Detection
from visionqueue.detection.quality_filter import DetectionQualityConfig, DetectionQualityFilter


# ------------------------------------------------------------------
# Fixtures
# ------------------------------------------------------------------

@pytest.fixture
def filt() -> DetectionQualityFilter:
    """Default filter with standard thresholds."""
    return DetectionQualityFilter(DetectionQualityConfig())


@pytest.fixture
def frame_640x480() -> tuple[int, int]:
    """Standard frame dimensions."""
    return (640, 480)


# ------------------------------------------------------------------
# Scenario 1: Small bottom-edge weak detection -> REJECTED
# ------------------------------------------------------------------

class TestRejectSmallBottomEdgeWeak:
    """The captured false-positive pattern must be rejected."""

    def test_captured_fp_is_rejected(self, filt, frame_640x480):
        """The exact FP from the bug report: tiny, bottom-clipped, conf=0.525."""
        fp = Detection(
            bbox=(65.49, 442.37, 120.58, 479.93),
            confidence=0.525,
            class_id=0,
        )
        result = filt.filter([fp], *frame_640x480)
        assert result == [], f"Expected rejection, got {len(result)} detections"

    def test_tiny_bottom_edge_low_conf_rejected(self, filt, frame_640x480):
        """Any tiny bottom-edge low-confidence detection should be rejected."""
        det = Detection(
            bbox=(100.0, 470.0, 130.0, 479.0),
            confidence=0.45,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert result == []

    def test_tiny_left_edge_low_conf_rejected(self, filt, frame_640x480):
        """Tiny left-edge low-confidence detection should also be rejected."""
        det = Detection(
            bbox=(0.0, 200.0, 10.0, 230.0),
            confidence=0.50,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert result == []

    def test_tiny_right_edge_low_conf_rejected(self, filt, frame_640x480):
        """Tiny right-edge low-confidence detection should also be rejected."""
        det = Detection(
            bbox=(635.0, 100.0, 640.0, 130.0),
            confidence=0.50,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert result == []

    def test_tiny_top_edge_low_conf_rejected(self, filt, frame_640x480):
        """Tiny top-edge low-confidence detection should also be rejected."""
        det = Detection(
            bbox=(300.0, 0.0, 330.0, 10.0),
            confidence=0.50,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert result == []


# ------------------------------------------------------------------
# Scenario 2: Normal full-body detection -> ACCEPTED
# ------------------------------------------------------------------

class TestAcceptNormalFullBody:
    """Normal full-body person detections must always be accepted."""

    def test_full_body_center(self, filt, frame_640x480):
        """Standard person detection in the center of the frame."""
        det = Detection(
            bbox=(200.0, 100.0, 350.0, 400.0),
            confidence=0.90,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1
        assert result[0] == det

    def test_full_body_near_edge(self, filt, frame_640x480):
        """Full-body person near but not clipped by an edge."""
        det = Detection(
            bbox=(5.0, 50.0, 150.0, 400.0),
            confidence=0.85,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_medium_person(self, filt, frame_640x480):
        """Medium-sized person (e.g. sitting at a desk)."""
        det = Detection(
            bbox=(300.0, 150.0, 400.0, 350.0),
            confidence=0.80,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1


# ------------------------------------------------------------------
# Scenario 3: Legitimate edge-touching person with adequate
#             size/confidence -> ACCEPTED
# ------------------------------------------------------------------

class TestAcceptEdgeTouchingPerson:
    """A person who happens to touch an edge but is large enough must
    not be rejected."""

    def test_large_person_touching_bottom(self, filt, frame_640x480):
        """Large person whose feet are at the bottom edge."""
        det = Detection(
            bbox=(100.0, 50.0, 300.0, 480.0),
            confidence=0.88,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_large_person_touching_left(self, filt, frame_640x480):
        """Large person whose left side touches the frame boundary."""
        det = Detection(
            bbox=(0.0, 80.0, 200.0, 400.0),
            confidence=0.82,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_person_touching_right(self, filt, frame_640x480):
        """Person touching the right edge."""
        det = Detection(
            bbox=(450.0, 100.0, 640.0, 400.0),
            confidence=0.78,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_person_touching_top(self, filt, frame_640x480):
        """Person touching the top edge (e.g. tall person, overhead camera)."""
        det = Detection(
            bbox=(200.0, 0.0, 400.0, 300.0),
            confidence=0.91,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1


# ------------------------------------------------------------------
# Scenario 4: Small but high-confidence person -> ACCEPTED
# ------------------------------------------------------------------

class TestAcceptSmallHighConf:
    """A small but high-confidence detection (e.g. distant person)
    must be accepted regardless of edge contact."""

    def test_small_high_conf_center(self, filt, frame_640x480):
        """Small person far from any edge, high confidence."""
        det = Detection(
            bbox=(300.0, 200.0, 320.0, 230.0),
            confidence=0.85,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_small_high_conf_at_edge(self, filt, frame_640x480):
        """Small person at the bottom edge but with high confidence.
        Should be accepted because confidence >= threshold."""
        det = Detection(
            bbox=(100.0, 460.0, 130.0, 479.0),
            confidence=0.80,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_small_medium_conf_not_at_edge(self, filt, frame_640x480):
        """Small person with medium confidence but NOT at an edge.
        Should be accepted because edge condition is not met."""
        det = Detection(
            bbox=(300.0, 200.0, 315.0, 220.0),
            confidence=0.50,
            class_id=0,
        )
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1


# ------------------------------------------------------------------
# Scenario 5: Multi-person close/overlapping detections -> PRESERVED
# ------------------------------------------------------------------

class TestPreserveMultiPerson:
    """Overlapping or close-proximity multi-person detections must
    not be rejected by the filter."""

    def test_two_overlapping_persons(self, filt, frame_640x480):
        """Two persons standing close together with overlapping bboxes."""
        det1 = Detection(bbox=(150.0, 100.0, 280.0, 400.0), confidence=0.90, class_id=0)
        det2 = Detection(bbox=(200.0, 120.0, 330.0, 410.0), confidence=0.87, class_id=0)
        result = filt.filter([det1, det2], *frame_640x480)
        assert len(result) == 2

    def test_three_persons_close(self, filt, frame_640x480):
        """Three persons in close proximity."""
        det1 = Detection(bbox=(100.0, 100.0, 200.0, 400.0), confidence=0.92, class_id=0)
        det2 = Detection(bbox=(180.0, 110.0, 280.0, 400.0), confidence=0.88, class_id=0)
        det3 = Detection(bbox=(250.0, 105.0, 350.0, 395.0), confidence=0.85, class_id=0)
        result = filt.filter([det1, det2, det3], *frame_640x480)
        assert len(result) == 3

    def test_real_person_with_large_companion(self, filt, frame_640x480):
        """The documented scenario: one real person + one large detection.
        Both should be preserved (the FP filter only targets small+weak+edge)."""
        real = Detection(bbox=(116.73, 235.24, 380.14, 476.73), confidence=0.926, class_id=0)
        other = Detection(bbox=(400.0, 100.0, 500.0, 350.0), confidence=0.75, class_id=0)
        result = filt.filter([real, other], *frame_640x480)
        assert len(result) == 2


# ------------------------------------------------------------------
# Scenario 6: Zero-person scene -> UNCHANGED
# ------------------------------------------------------------------

class TestZeroPersonUnchanged:
    """Empty detection lists must pass through unchanged."""

    def test_empty_list(self, filt, frame_640x480):
        result = filt.filter([], *frame_640x480)
        assert result == []

    def test_none_returns_empty(self, filt, frame_640x480):
        result = filt.filter(None, *frame_640x480)
        assert result == []


# ------------------------------------------------------------------
# Edge cases
# ------------------------------------------------------------------

class TestEdgeCases:
    """Additional edge cases for robustness."""

    def test_zero_frame_dimensions_returns_all(self, filt):
        """Zero frame dimensions should not crash; return all detections."""
        det = Detection(bbox=(10.0, 10.0, 50.0, 50.0), confidence=0.5, class_id=0)
        result = filt.filter([det], 0, 0)
        assert len(result) == 1

    def test_mixed_rejected_and_accepted(self, filt, frame_640x480):
        """A mix of rejectable and acceptable detections in the same frame."""
        good = Detection(bbox=(100.0, 50.0, 300.0, 400.0), confidence=0.90, class_id=0)
        bad = Detection(bbox=(50.0, 470.0, 80.0, 479.0), confidence=0.45, class_id=0)
        result = filt.filter([good, bad], *frame_640x480)
        assert len(result) == 1
        assert result[0] == good

    def test_confidence_exactly_at_threshold_accepted(self, filt, frame_640x480):
        """Detection with confidence exactly at the threshold is accepted
        (threshold is exclusive for rejection)."""
        det = Detection(bbox=(50.0, 470.0, 80.0, 479.0), confidence=0.55, class_id=0)
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_area_exactly_at_threshold_accepted(self, filt, frame_640x480):
        """Detection with area exactly at the threshold is accepted."""
        # 640*480 * 0.007 = 2150.4 px^2.  A bbox of 40x53 = 2120 < 2150 (rejectable).
        # A bbox of 40x54 = 2160 > 2150 (accepted).
        det = Detection(bbox=(300.0, 200.0, 340.0, 254.0), confidence=0.50, class_id=0)
        result = filt.filter([det], *frame_640x480)
        assert len(result) == 1

    def test_custom_config_overrides(self, frame_640x480):
        """Custom config values are respected."""
        strict = DetectionQualityConfig(
            min_area_ratio=0.01,
            low_confidence=0.70,
            edge_margin_ratio=0.05,
        )
        f = DetectionQualityFilter(strict)
        # Would pass with default config but fails with strict
        det = Detection(bbox=(10.0, 10.0, 30.0, 30.0), confidence=0.60, class_id=0)
        result = f.filter([det], *frame_640x480)
        assert result == []

    def test_filter_does_not_modify_original_list(self, filt, frame_640x480):
        """The original detection list must not be mutated."""
        good = Detection(bbox=(100.0, 50.0, 300.0, 400.0), confidence=0.90, class_id=0)
        bad = Detection(bbox=(50.0, 470.0, 80.0, 479.0), confidence=0.45, class_id=0)
        original = [good, bad]
        result = filt.filter(original, *frame_640x480)
        assert len(original) == 2
        assert len(result) == 1
