"""Off-pipeline bounded JPEG frame encoder for VisionQueue.

Ensures that:
1. JPEG compression (cv2.imencode) never runs on the critical CV pipeline
   worker thread or the camera capture thread.
2. Concurrency is bounded to a single background worker to prevent CPU spikes.
3. Rapid or concurrent requests for the same latest frame reuse the cached JPEG
   bytes, preventing encoding storms.
"""

from __future__ import annotations

import concurrent.futures
from dataclasses import dataclass
import logging
import threading
from typing import Optional

import cv2
import numpy as np

from visionqueue.camera.types import FrameData

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EncodedFrame:
    """Immutable container for an encoded JPEG frame and its metadata."""

    frame_id: int
    timestamp: float
    width: int
    height: int
    jpeg_bytes: bytes


class FrameEncoder:
    """Bounded, thread-safe JPEG encoder with latest-frame cache."""

    def __init__(self, quality: int = 80) -> None:
        self._quality = max(1, min(100, int(quality)))
        self._lock = threading.Lock()
        self._latest_encoded: Optional[EncodedFrame] = None
        self._executor = concurrent.futures.ThreadPoolExecutor(
            max_workers=1,
            thread_name_prefix="VisionQueue-FrameEncoder",
        )
        self._closed = False

    @property
    def quality(self) -> int:
        return self._quality

    @property
    def latest_encoded(self) -> Optional[EncodedFrame]:
        with self._lock:
            return self._latest_encoded

    def get_or_encode(self, frame_data: FrameData) -> EncodedFrame:
        """Retrieve cached JPEG bytes if already encoded, or encode off the calling thread.

        Thread-safe and storm-resistant: concurrent callers for the same frame_id
        wait on or reuse the same encoding output.
        """
        # Fast path: check without acquiring the lock if latest encoded matches
        cached = self._latest_encoded
        if cached is not None and cached.frame_id == frame_data.frame_id:
            return cached

        with self._lock:
            # Double check under lock
            if self._latest_encoded is not None and self._latest_encoded.frame_id >= frame_data.frame_id:
                return self._latest_encoded

            if self._closed:
                raise RuntimeError("FrameEncoder is stopped")

            # Submit encoding job to single-worker executor
            future = self._executor.submit(self._do_encode, frame_data, self._quality)
            encoded = future.result()
            self._latest_encoded = encoded
            return encoded

    @staticmethod
    def _do_encode(frame_data: FrameData, quality: int) -> EncodedFrame:
        """Worker function executed inside the dedicated encoder thread."""
        frame = frame_data.frame
        if frame is None:
            raise ValueError("FrameData contains no image array")

        # Safely copy frame to avoid race conditions with camera buffer reuse
        frame_copy = frame.copy()
        h, w = frame_copy.shape[:2]

        encode_params = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
        success, buffer = cv2.imencode(".jpg", frame_copy, encode_params)
        if not success or buffer is None:
            raise RuntimeError(f"cv2.imencode failed for frame_id {frame_data.frame_id}")

        return EncodedFrame(
            frame_id=frame_data.frame_id,
            timestamp=frame_data.timestamp,
            width=w,
            height=h,
            jpeg_bytes=buffer.tobytes(),
        )

    def stop(self) -> None:
        """Shut down the background executor."""
        with self._lock:
            self._closed = True
            self._executor.shutdown(wait=False)
