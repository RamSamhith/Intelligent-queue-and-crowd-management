/**
 * BrowserCameraControls.tsx
 *
 * Compact Quiet-Broadcast camera control bar rendered only in Browser Mode
 * (public static web deployment). Allows first-time visitors to select a
 * camera, start/stop monitoring, reset the session, and see clear loading,
 * privacy, execution-provider, and error feedback.
 */

import React from 'react';
import {
  AlertTriangle,
  Camera,
  Cpu,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { BrowserCameraSnapshot } from '../browser/types';

interface BrowserCameraControlsProps {
  snapshot: BrowserCameraSnapshot;
  onStart: () => void;
  onStop: () => void;
  onReset: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices: () => void;
}

export const BrowserCameraControls: React.FC<BrowserCameraControlsProps> = ({
  snapshot,
  onStart,
  onStop,
  onReset,
  onSelectDevice,
  onRefreshDevices,
}) => {
  const isBusy =
    snapshot.phase === 'loading_model' ||
    snapshot.phase === 'requesting_camera' ||
    snapshot.phase === 'stopping';

  return (
    <section
      aria-label="Browser camera controls"
      className="mb-3 rounded-md border px-3 py-2.5 flex flex-col gap-2"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
      }}
    >
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
        {/* Left: camera selector + Start / Stop / Reset */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
            <Camera
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: 'var(--color-text-muted)' }}
              aria-hidden="true"
            />
            <select
              aria-label="Select camera device"
              value={snapshot.selectedDeviceId}
              onChange={(e) => onSelectDevice(e.target.value)}
              onFocus={onRefreshDevices}
              disabled={isBusy}
              className="text-xs font-mono px-2.5 py-2 sm:py-1.5 rounded border w-full sm:w-auto sm:max-w-[220px] min-h-[40px] sm:min-h-0 truncate"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-text-primary)',
              }}
            >
              {snapshot.devices.length === 0 ? (
                <option value="">Default camera</option>
              ) : (
                snapshot.devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))
              )}
            </select>
          </div>

          {!snapshot.isMonitoring ? (
            <button
              type="button"
              onClick={onStart}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-medium transition-opacity disabled:opacity-60 min-h-[40px] sm:min-h-[34px] flex-1 sm:flex-none"
              style={{
                backgroundColor: 'var(--color-observation)',
                color: '#111111',
              }}
              aria-label="Start Monitoring"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {snapshot.phase === 'loading_model'
                  ? 'Loading AI Model…'
                  : snapshot.phase === 'requesting_camera'
                  ? 'Allow Camera…'
                  : 'Start Monitoring'}
              </span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border text-xs font-mono font-medium min-h-[40px] sm:min-h-[34px] flex-1 sm:flex-none"
                style={{
                  borderColor: 'color-mix(in srgb, var(--color-critical) 50%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--color-critical) 12%, transparent)',
                  color: 'var(--color-critical)',
                }}
                aria-label="Stop Monitoring"
              >
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Stop Monitoring</span>
              </button>

              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-2.5 py-1.5 rounded border text-xs font-mono min-h-[40px] sm:min-h-[34px]"
                style={{
                  borderColor: 'var(--color-border)',
                  backgroundColor: 'var(--color-bg)',
                  color: 'var(--color-text-secondary)',
                }}
                title="Reset current session counts and tracks"
                aria-label="Reset Session"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="sm:inline">Reset</span>
              </button>
            </>
          )}
        </div>

        {/* Right: privacy notice + runtime provider badge */}
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          {snapshot.executionProvider !== 'none' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border uppercase"
              style={{
                borderColor: 'var(--color-border)',
                color: 'var(--color-sage)',
                backgroundColor: 'color-mix(in srgb, var(--color-sage) 8%, transparent)',
              }}
              title={`Active model: ${snapshot.activeModel}`}
            >
              <Cpu className="w-3 h-3" aria-hidden="true" />
              <span>
                {snapshot.activeModel} · {snapshot.executionProvider}
                {snapshot.isMonitoring && snapshot.lastInferenceMs > 0
                  ? ` · ${snapshot.lastInferenceMs}ms`
                  : ''}
              </span>
            </span>
          )}
          <span
            className="inline-flex items-center gap-1"
            style={{ color: 'var(--color-text-muted)' }}
            title="Video frames are processed locally inside your browser and are never uploaded to a server."
          >
            <ShieldCheck className="w-3 h-3 shrink-0" style={{ color: 'var(--color-sage)' }} aria-hidden="true" />
            <span>On-device AI · Video stays private</span>
          </span>
        </div>
      </div>

      {/* Status or error line */}
      {snapshot.errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded border px-2.5 py-1.5 text-[11px] font-mono"
          style={{
            borderColor: 'color-mix(in srgb, var(--color-critical) 40%, transparent)',
            backgroundColor: 'color-mix(in srgb, var(--color-critical) 10%, transparent)',
            color: 'var(--color-critical)',
          }}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{snapshot.errorMessage}</span>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          className="text-[11px] font-mono"
          style={{ color: 'var(--color-text-muted)' }}
        >
          {snapshot.statusMessage}
        </div>
      )}
    </section>
  );
};
