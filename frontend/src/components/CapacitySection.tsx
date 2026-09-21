/**
 * CapacitySection.tsx
 *
 * Operator capacity limit control + readout for the telemetry rail.
 *
 * - Capacity limit is a USER PREFERENCE (uiStore, localStorage persisted).
 * - `current` always comes from the backend LiveState via props.
 * - Effective limit = operator preference ?? backend venue capacity ?? none.
 * - Values are never clamped: current > limit renders truthfully ("27 / 25").
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { useUiStore } from '../state/uiStore';
import {
  CAPACITY_NEAR_RATIO,
  getCapacityStatus,
  parseCapacityInput,
} from '../state/capacityLogic';

interface CapacitySectionProps {
  current: number;
  backendCapacity: number | null;
}

export const CapacitySection: React.FC<CapacitySectionProps> = ({
  current,
  backendCapacity,
}) => {
  const capacityLimit = useUiStore((s) => s.capacityLimit);
  const setCapacityLimit = useUiStore((s) => s.setCapacityLimit);
  const clearCapacityLimit = useUiStore((s) => s.clearCapacityLimit);

  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();

  const usingBackendDefault = capacityLimit === null;
  const effective =
    capacityLimit ?? (backendCapacity && backendCapacity > 0 ? backendCapacity : null);
  const status = getCapacityStatus(current, effective);

  // Focus the input whenever the editor opens; seed with current limit.
  useEffect(() => {
    if (editorOpen) {
      setDraft(capacityLimit !== null ? String(capacityLimit) : '');
      setError(null);
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editorOpen, capacityLimit]);

  const closeEditor = () => {
    setEditorOpen(false);
    setError(null);
  };

  const submit = () => {
    const parsed = parseCapacityInput(draft);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setCapacityLimit(parsed.value);
    closeEditor();
  };

  const valueColor =
    status === 'at'
      ? 'var(--color-critical)'
      : status === 'near'
        ? 'var(--color-observation)'
        : 'var(--color-text-primary)';

  const barColor =
    status === 'at'
      ? 'var(--color-critical)'
      : status === 'near'
        ? 'var(--color-observation)'
        : 'var(--color-sage)';

  return (
    <div className="relative p-3 sm:p-4 lg:p-5 space-y-1.5 sm:space-y-2">
      <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider uppercase">
        <span style={{ color: 'var(--color-text-secondary)' }}>Capacity</span>
        <button
          type="button"
          onClick={() => (editorOpen ? closeEditor() : setEditorOpen(true))}
          aria-expanded={editorOpen}
          aria-label={
            effective === null
              ? 'Set capacity limit'
              : `Change capacity limit (currently ${effective})`
          }
          className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider rounded px-1.5 py-0.5 focus-visible:outline-2"
          style={{
            color: 'var(--color-text-secondary)',
            outlineColor: 'var(--color-observation)',
          }}
        >
          {effective === null ? 'Set limit' : 'Change'}
        </button>
      </div>

      {effective === null ? (
        <div className="text-[10px] sm:text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>
          No limit
        </div>
      ) : (
        <div className="space-y-1 sm:space-y-1.5">
          <div
            className="flex items-baseline space-x-2"
            aria-live="off"
            aria-label={`${current} ${current === 1 ? 'person' : 'people'}, limit ${effective}`}
          >
            <span
              className="font-mono text-lg sm:text-xl font-bold tabular-nums"
              style={{ color: valueColor }}
              data-testid="capacity-value"
            >
              {current} / {effective}
            </span>
            <span className="text-[10px] sm:text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>
              {current === 1 ? 'person' : 'people'}
            </span>
          </div>
          {usingBackendDefault && (
            <div className="text-[10px] font-mono" style={{ color: 'var(--color-text-muted)' }}>
              venue default
            </div>
          )}
          <div
            className="w-full h-1 sm:h-1.5 rounded-full overflow-hidden"
            style={{
              backgroundColor: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
            }}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={effective}
            aria-valuenow={Math.min(current, effective)}
            aria-label={`Capacity utilization ${current} of ${effective}`}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.min(100, (current / effective) * 100)}%`,
                backgroundColor: barColor,
              }}
            />
          </div>
        </div>
      )}

      {editorOpen && (
        <div
          role="dialog"
          aria-label="Set capacity limit"
          className="absolute z-40 mt-1 right-3 left-3 sm:left-auto sm:w-60 rounded border p-3 space-y-2"
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              closeEditor();
            }
          }}
        >
          <label
            htmlFor={inputId}
            className="block text-[10px] sm:text-[11px] font-mono uppercase tracking-wider"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            Set capacity (people)
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="flex items-center gap-2"
          >
            <input
              id={inputId}
              ref={inputRef}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              placeholder="25"
              className="w-full min-w-0 rounded border px-2 py-1.5 font-mono text-sm tabular-nums focus-visible:outline-2"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: error ? 'var(--color-critical)' : 'var(--color-border)',
                color: 'var(--color-text-primary)',
                outlineColor: 'var(--color-observation)',
              }}
            />
          </form>
          {error && (
            <div
              id={errorId}
              role="alert"
              className="text-[11px] font-mono"
              style={{ color: 'var(--color-critical)' }}
            >
              {error}
            </div>
          )}
          <div className="text-[10px] font-mono" style={{ color: 'var(--color-text-muted)' }}>
            Alerts at {effective !== null ? effective : 'the new'} limit; approaching state from{' '}
            {Math.round(CAPACITY_NEAR_RATIO * 100)}%.
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div>
              {capacityLimit !== null && (
                <button
                  type="button"
                  onClick={() => {
                    clearCapacityLimit();
                    closeEditor();
                  }}
                  aria-label="Remove capacity limit"
                  className="font-mono text-[11px] uppercase tracking-wider rounded px-1.5 py-1"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeEditor}
                className="font-mono text-[11px] uppercase tracking-wider rounded px-2 py-1"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                className="font-mono text-[11px] uppercase tracking-wider rounded px-2.5 py-1 border"
                style={{
                  color: 'var(--color-text-primary)',
                  borderColor: 'var(--color-border)',
                  backgroundColor: 'var(--color-bg)',
                }}
              >
                Set
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
