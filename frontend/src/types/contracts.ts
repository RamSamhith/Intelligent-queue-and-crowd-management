/**
 * contracts.ts
 *
 * Strict TypeScript types reflecting authoritative backend schemas defined in
 * docs/API_CONTRACT.md and visionqueue/api/schemas.py.
 *
 * DO NOT use 'any'. DO NOT invent fields.
 */

export type SystemState =
  | "STARTING"
  | "LIVE"
  | "DEGRADED"
  | "UNSTABLE"
  | "OFFLINE"
  | "STOPPING";

export type CameraHealthState = "CONNECTED" | "RECONNECTING" | "OFFLINE";

export type VisionHealthState = "OK" | "DEGRADED" | "ERROR";

export type CapacityState = "SET" | "NOT_SET";

export type CrowdLevel = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export type CrowdTrend = "INCREASING" | "DECREASING" | "STABLE";

export type AlertSeverity = "WARNING" | "CRITICAL";

export type AlertType = "CRITICAL_OCCUPANCY" | "CAMERA_OR_DETECTION_FAILURE";

export type AlertStatus = "ACTIVE" | "CLEARED";

export interface PerformanceTelemetry {
  processing_fps: number;
  inference_latency_ms: number;
  frame_age_ms: number;
}

export interface VisionHealth {
  person_detection: VisionHealthState;
  face_detection: VisionHealthState;
  tracking: VisionHealthState;
}

export interface CountsTelemetry {
  current: number;
  track_instances: number;
  unique_session_approx: number;
  entries: number;
  exits: number;
  net_count: number;
}

export interface OccupancyTelemetry {
  capacity: number | null;
  capacity_state: CapacityState;
  percent: number | null;
}

export interface CrowdTelemetry {
  level: CrowdLevel;
  raw_level: CrowdLevel;
  trend: CrowdTrend;
  peak_count: number;
  peak_occupancy_percent: number | null;
  peak_timestamp: number | null;
}

export interface AlertRecord {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  fired_at: number;
  cleared_at: number | null;
  status: AlertStatus;
  reason: string;
}

export interface LiveStatePacket {
  schema_version: 1;
  timestamp: number;
  session_id: string;
  frame_id: number;
  system_state: SystemState;
  camera_state: CameraHealthState;
  performance: PerformanceTelemetry;
  vision: VisionHealth;
  counts: CountsTelemetry;
  occupancy: OccupancyTelemetry;
  crowd: CrowdTelemetry;
  alerts: AlertRecord[];
  status_reason: string;
  is_healthy: boolean;
  is_frozen: boolean;
  detections_count: number;
  tracks_count: number;
  faces_count: number;
  queue_people: number;
}

export interface TrackItem {
  track_id: number;
  bbox: [number, number, number, number]; // [x1, y1, x2, y2]
  confidence: number;
}

export interface TracksPacket {
  frame_id: number;
  timestamp: number;
  tracks: TrackItem[];
}

export interface FrameMetadata {
  captureId: number;
  captureTs: number;
  width: number;
  height: number;
  cacheControl: string;
  receivedAt: number;
}

export interface FrameDataStore extends FrameMetadata {
  bitmap: ImageBitmap;
}

export interface SessionRecord {
  id: string;
  camera_id: number;
  started_at: string;
  ended_at: string | null;
  status: string;
}

export interface MeasurementHistoryRecord {
  id: number;
  session_id: string;
  recorded_at: string;
  current_count: number;
  unique_count: number;
  entries: number;
  exits: number;
  net_count: number;
  occupancy_percent: number | null;
  crowd_level: CrowdLevel | null;
  crowd_trend: CrowdTrend | null;
  peak_count: number | null;
  peak_occupancy_percent: number | null;
  peak_timestamp: string | null;
  processing_latency_ms: number | null;
  system_state: SystemState | null;
  camera_state: CameraHealthState | null;
  queue_people: number | null;
}

export interface EventRecord {
  id: number;
  session_id: string;
  event_type: string;
  occurred_at: string;
  value: number | null;
  zone: string | null;
  metadata_json: string | null;
}

export interface AlertHistoryRecord {
  id: string;
  session_id: string;
  type: AlertType;
  severity: AlertSeverity;
  fired_at: string;
  cleared_at: string | null;
  status: AlertStatus;
  reason: string | null;
}

export interface StatusResponse {
  system_state: SystemState;
  camera_state: CameraHealthState;
  is_healthy: boolean;
  is_frozen: boolean;
  status_reason: string;
  performance: PerformanceTelemetry;
  vision: VisionHealth;
  active_model?: string | null;
  execution_provider?: string | null;
  is_gpu?: boolean | null;
  persistence_healthy?: boolean | null;
  pipeline_running?: boolean | null;
  last_frame_timestamp?: number | null;
}
