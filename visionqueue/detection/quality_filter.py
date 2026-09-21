"""Detection quality filter for VisionQueue.

Rejects detector output that is likely a false positive based on a
combination of boundary contact, small relative area, and low confidence.

This filter sits between PersonDetector and ByteTrack.  It is designed
to catch the specific failure mode where the detector produces a tiny,
low-confidence, bottom-edge-clipped bbox on furniture or background
clutter while a real person is also present.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import List, Tuple

from visionqueue.detection.types import Detection

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DetectionQualityConfig:
    """Thresholds for the detection quality filter.

    All thresholds are tuned to reject the documented false-positive pattern
    (tiny bottom-edge low-confidence bbox) while preserving legitimate
    partial/occluded people.

    Attributes:
        min_area_ratio: Minimum bbox area as fraction of frame area.
            Bboxes smaller than this AND touching an edge AND below
            ``low_confidence`` are rejected.  Default 0.5 % catches
            the documented FP (0.66 %) while keeping all real persons
            (>5 %).
        low_confidence: Confidence below which a detection is considered
            weak.  Weak detections are only rejected when they ALSO
            satisfy the area and edge criteria.  Default 0.55 sits
            between the FP (0.525) and the lowest legitimate detection
            observed in production (0.89).
        edge_margin_ratio: Fraction of frame dimension that defines
            ``near an edge''.  A bbox whose nearest edge is within
            this ratio of the frame width/height is considered edge-
            touching.  Default 0.02 (2 %) covers the documented FP
            that was clipped to within 0.01 % of the bottom boundary.
    """

    min_area_ratio: float = 0.007
    low_confidence: float = 0.55
    edge_margin_ratio: float = 0.02


class DetectionQualityFilter:
    """Post-detection, pre-tracking quality filter.

    Rejects a detection only when ALL THREE conditions are met:
    1. bbox area < min_area_ratio * frame_area
    2. bbox touches or is within edge_margin_ratio of a frame boundary
    3. confidence < low_confidence

    This combination ensures:
    - Normal full-body detections are always accepted (large area).
    - Legitimate edge-touching people with adequate size are accepted.
    - Small but high-confidence detections (e.g. distant person) are accepted.
    - Multi-person close/overlapping detections are preserved.
    - Zero-person scenes are unchanged.
    """

    def __init__(self, config: DetectionQualityConfig | None = None) -> None:
        self._config = config or DetectionQualityConfig()

    @property
    def config(self) -> DetectionQualityConfig:
        return self._config

    def filter(
        self,
        detections: List[Detection],
        frame_width: int,
        frame_height: int,
    ) -> List[Detection]:
        """Filter detections, returning only those that pass quality checks.

        Args:
            detections: Raw detections from PersonDetector.
            frame_width: Frame width in pixels.
            frame_height: Frame height in pixels.

        Returns:
            Filtered list of detections.  Empty input returns empty list.
        """
        if not detections:
            return []

        if frame_width <= 0 or frame_height <= 0:
            return list(detections)

        frame_area = float(frame_width * frame_height)
        margin_x = frame_width * self._config.edge_margin_ratio
        margin_y = frame_height * self._config.edge_margin_ratio

        accepted: List[Detection] = []
        rejected = 0

        for det in detections:
            x1, y1, x2, y2 = det.bbox
            bbox_area = max(0.0, x2 - x1) * max(0.0, y2 - y1)
            area_ratio = bbox_area / frame_area

            # Check edge contact: is any bbox edge within margin of a frame boundary?
            touches_edge = (
                x1 <= margin_x
                or y1 <= margin_y
                or x2 >= frame_width - margin_x
                or y2 >= frame_height - margin_y
            )

            # Reject only when ALL THREE conditions are met
            if (
                area_ratio < self._config.min_area_ratio
                and touches_edge
                and det.confidence < self._config.low_confidence
            ):
                rejected += 1
                logger.debug(
                    "Quality filter rejected: bbox=(%.1f,%.1f,%.1f,%.1f) "
                    "conf=%.3f area_ratio=%.4f (edge+small+weak)",
                    x1, y1, x2, y2,
                    det.confidence,
                    area_ratio,
                )
                continue

            accepted.append(det)

        if rejected > 0:
            logger.info(
                "DetectionQualityFilter: %d/%d rejected (edge+small+weak)",
                rejected,
                len(detections),
            )

        return accepted
