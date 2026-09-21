"""VisionQueue detection subsystem.

Provides:
- PersonDetector (YOLO26m ONNX Runtime person detector)
- FaceDetector (YuNet ONNX face presence detector)
- Detection & FaceDetection contract models
"""

from visionqueue.detection.types import Detection, DetectorConfig
from visionqueue.detection.detector import PersonDetector
from visionqueue.detection.face_detector import FaceDetection, FaceDetectorConfig, FaceDetector
from visionqueue.detection.quality_filter import DetectionQualityConfig, DetectionQualityFilter

__all__ = [
    "Detection",
    "DetectorConfig",
    "PersonDetector",
    "FaceDetection",
    "FaceDetectorConfig",
    "FaceDetector",
    "DetectionQualityConfig",
    "DetectionQualityFilter",
]
