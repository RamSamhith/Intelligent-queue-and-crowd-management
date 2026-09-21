/**
 * AccessibleAnnouncer.tsx
 *
 * Screen-reader live region (aria-live="polite").
 * Announces ONLY significant events:
 * - System state transitions
 * - Alert fired / cleared (deduplicated by alert ID)
 * - Frozen / unfrozen state
 * - Chart inspection values (via announceToScreenReader)
 *
 * NEVER announces every single count update to avoid screen reader spam.
 * Deduplicates alerts by tracking announced alert IDs to prevent repeated announcements.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useSemanticState } from '../state/semanticStore';

/**
 * Standalone function to announce arbitrary text to screen readers.
 * Chart components and other interactive elements can import and call this
 * to announce values (e.g. when the inspection cursor moves on the chart).
 */
export function announceToScreenReader(text: string) {
  const el = document.querySelector('[data-testid="accessible-announcer"]');
  if (el) {
    el.textContent = text;
    // Clear after a delay so re-announcements with the same text work
    setTimeout(() => {
      el.textContent = '';
    }, 1000);
  }
}

export const AccessibleAnnouncer: React.FC = () => {
  const state = useSemanticState();
  const [announcement, setAnnouncement] = useState<string>('');

  const prevSystemState = useRef<string | null>(null);
  const prevIsFrozen = useRef<boolean | null>(null);
  const announcedAlertIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!state) return;

    const messages: string[] = [];

    // System state transition
    if (prevSystemState.current !== null && prevSystemState.current !== state.system_state) {
      messages.push(`System state changed to ${state.system_state}.`);
    }
    prevSystemState.current = state.system_state;

    // Frozen state transition
    if (prevIsFrozen.current !== null && prevIsFrozen.current !== state.is_frozen) {
      if (state.is_frozen) {
        messages.push('System is holding last reliable count — not live.');
      } else {
        messages.push('System live state resumed.');
      }
    }
    prevIsFrozen.current = state.is_frozen;

    // Active alert transitions — deduplicated by alert ID
    const activeAlerts = state.alerts.filter((a) => a.status === 'ACTIVE');
    const activeAlertIds = new Set(activeAlerts.map((a) => a.id));

    // Announce newly fired alerts (not previously announced)
    for (const alert of activeAlerts) {
      if (!announcedAlertIds.current.has(alert.id)) {
        messages.push(`Alert: ${alert.severity} - ${alert.reason}.`);
        announcedAlertIds.current.add(alert.id);
      }
    }

    // Announce cleared alerts that were previously announced
    for (const prevId of announcedAlertIds.current) {
      if (!activeAlertIds.has(prevId)) {
        messages.push('An alert has cleared.');
        announcedAlertIds.current.delete(prevId);
      }
    }

    if (messages.length > 0) {
      setAnnouncement(messages.join(' '));
    }
  }, [state]);

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
      data-testid="accessible-announcer"
    >
      {announcement}
    </div>
  );
};
