/**
 * FreshnessIndicator.tsx
 *
 * Single authoritative LIVE status indicator.
 * Displays: session identity, elapsed time, image/track freshness, and live status.
 * Never renders as a decorative graph.
 *
 * Supports decoupled local timer via getEvaluation to prevent parent LiveView re-renders.
 */

import React, { useState, useEffect, useRef } from 'react';
import { FreshnessEvaluation } from '../transport/freshnessGate';

export interface FreshnessIndicatorProps {
  evaluation?: FreshnessEvaluation | null;
  getEvaluation?: () => FreshnessEvaluation | null;
  isFrozen: boolean;
  sessionId?: string | null;
}

export const FreshnessIndicator: React.FC<FreshnessIndicatorProps> = ({
  evaluation: propEval,
  getEvaluation,
  isFrozen,
  sessionId,
}) => {
  const [localEval, setLocalEval] = useState<FreshnessEvaluation | null>(
    () => propEval ?? (getEvaluation ? getEvaluation() : null)
  );
  const [elapsedTime, setElapsedTime] = useState<string>('');
  const sessionStartRef = useRef<number>(Date.now());
  const lastSessionIdRef = useRef<string | null>(null);

  // Track session start time
  useEffect(() => {
    if (sessionId && sessionId !== lastSessionIdRef.current) {
      sessionStartRef.current = Date.now();
      lastSessionIdRef.current = sessionId;
    }
  }, [sessionId]);

  // Update elapsed time every second
  useEffect(() => {
    const updateElapsedTime = () => {
      const elapsed = Math.floor((Date.now() - sessionStartRef.current) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      setElapsedTime(
        minutes > 0
          ? `${minutes}m ${seconds.toString().padStart(2, '0')}s`
          : `${seconds}s`
      );
    };

    updateElapsedTime();
    const timer = setInterval(updateElapsedTime, 1000);
    return () => clearInterval(timer);
  }, [sessionId]);

  useEffect(() => {
    if (propEval !== undefined) {
      setLocalEval(propEval);
      return;
    }
    if (!getEvaluation) return;

    const timer = setInterval(() => {
      setLocalEval(getEvaluation());
    }, 250);

    return () => clearInterval(timer);
  }, [propEval, getEvaluation]);

  const evaluation = propEval !== undefined ? propEval : localEval;

  if (isFrozen) {
    return (
      <div
        className="flex items-center space-x-2.5 text-xs font-mono px-2.5 py-1 rounded"
        style={{
          color: 'var(--color-observation)',
          backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)',
          border: '1px solid color-mix(in srgb, var(--color-observation) 30%, transparent)',
        }}
      >
        <div className="flex items-center space-x-1.5">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: 'var(--color-observation)' }}
          />
          <span className="font-semibold tracking-wider">HOLDING</span>
        </div>
        {sessionId && (
          <>
            <span style={{ opacity: 0.4 }}>·</span>
            <span style={{ opacity: 0.8 }}>{sessionId.slice(0, 8)}</span>
          </>
        )}
        {elapsedTime && (
          <>
            <span style={{ opacity: 0.4 }}>·</span>
            <span className="tabular-nums">{elapsedTime}</span>
          </>
        )}
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div
        className="flex items-center space-x-2 text-xs font-mono"
        style={{ color: 'var(--color-text-muted)' }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full animate-pulse"
          style={{ backgroundColor: 'var(--color-text-muted)' }}
        />
        <span>INITIALIZING…</span>
      </div>
    );
  }

  const { status, frameAgeSec, trackAgeSec } = evaluation;

  const formattedFrameAge = Number.isFinite(frameAgeSec)
    ? `${frameAgeSec.toFixed(1)}s`
    : '—';
  const formattedTrackAge = Number.isFinite(trackAgeSec)
    ? `${trackAgeSec.toFixed(1)}s`
    : '—';

  let statusLabel = 'LIVE';
  let badgeColorVar = 'var(--color-sage)';
  let dotColorVar = 'var(--color-sage)';

  if (status === 'STALE_TRACKS') {
    statusLabel = 'TRACKING STALE';
    badgeColorVar = 'var(--color-observation)';
    dotColorVar = 'var(--color-observation)';
  } else if (status === 'STALE_FRAME') {
    statusLabel = 'FEED DELAYED';
    badgeColorVar = 'var(--color-critical)';
    dotColorVar = 'var(--color-critical)';
  } else if (status === 'NO_FRAME') {
    statusLabel = 'FEED OFFLINE';
    badgeColorVar = 'var(--color-text-secondary)';
    dotColorVar = 'var(--color-text-secondary)';
  } else if (status === 'SYSTEM_NOT_READY') {
    statusLabel = evaluation.message.toUpperCase();
    badgeColorVar = 'var(--color-observation)';
    dotColorVar = 'var(--color-observation)';
  } else if (status === 'SESSION_MISMATCH') {
    statusLabel = 'SESSION MISMATCH';
    badgeColorVar = 'var(--color-observation)';
    dotColorVar = 'var(--color-observation)';
  } else if (!Number.isFinite(trackAgeSec)) {
    statusLabel = 'AWAITING TRACKS';
    badgeColorVar = 'var(--color-text-secondary)';
    dotColorVar = 'var(--color-text-secondary)';
  }

  return (
    <div
      className="max-w-full flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs font-mono px-2 sm:px-2.5 py-1 rounded overflow-x-auto sm:whitespace-nowrap session-strip-scroll"
      style={{
        color: 'var(--color-text-secondary)',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
      }}
    >
      {sessionId && (
        <>
          <div className="flex items-center space-x-1.5 shrink-0">
            <span style={{ color: 'var(--color-text-muted)' }}>SESS</span>
            <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{sessionId.slice(0, 8)}</span>
          </div>
          <span style={{ color: 'var(--color-border)' }}>·</span>
        </>
      )}
      {elapsedTime && (
        <>
          <div className="flex items-center space-x-1.5 shrink-0">
            <span style={{ color: 'var(--color-text-muted)' }}>TIME</span>
            <span className="tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{elapsedTime}</span>
          </div>
          <span style={{ color: 'var(--color-border)' }}>·</span>
        </>
      )}
      <div className="flex items-center space-x-1.5 shrink-0">
        <span style={{ color: 'var(--color-text-muted)' }}>IMG</span>
        <span className="tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{formattedFrameAge}</span>
      </div>
      <span style={{ color: 'var(--color-border)' }}>·</span>
      <div className="flex items-center space-x-1.5 shrink-0">
        <span style={{ color: 'var(--color-text-muted)' }}>TRK</span>
        <span className="tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{formattedTrackAge}</span>
      </div>
      <span style={{ color: 'var(--color-border)' }}>·</span>
      <div className="flex items-center space-x-1.5 font-semibold tracking-wider shrink-0" style={{ color: badgeColorVar }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dotColorVar }} />
        <span>{statusLabel}</span>
      </div>
    </div>
  );
};
