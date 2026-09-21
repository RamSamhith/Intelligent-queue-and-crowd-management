/**
 * AlertRail.tsx
 *
 * Restrained alert rail displaying active alerts.
 * Backend types only: CRITICAL_OCCUPANCY, CAMERA_OR_DETECTION_FAILURE.
 * Local mute only — never implies backend acknowledgement.
 */

import React from 'react';
import { AlertRecord } from '../types/contracts';
import { useUiStore } from '../state/uiStore';
import { AlertTriangle, AlertOctagon, VolumeX } from 'lucide-react';

interface AlertRailProps {
  alerts: AlertRecord[];
}

export const AlertRail: React.FC<AlertRailProps> = ({ alerts }) => {
  const { isAlertMuted } = useUiStore();

  const activeAlerts = alerts.filter((a) => a.status === 'ACTIVE');

  if (activeAlerts.length === 0) {
    return null;
  }

  return (
    <div className="w-full space-y-2 mb-3" data-testid="alert-rail">
      {activeAlerts.map((alert) => {
        const isCritical = alert.severity === 'CRITICAL';
        const borderStyle: React.CSSProperties = isCritical
          ? {
              borderColor: 'color-mix(in srgb, var(--color-critical) 60%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--color-critical) 10%, transparent)',
              color: 'var(--color-critical)',
            }
          : {
              borderColor: 'color-mix(in srgb, var(--color-observation) 60%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)',
              color: 'var(--color-observation)',
            };

        return (
          <div
            key={alert.id}
            className="flex items-center justify-between px-3.5 py-2.5 rounded border text-xs select-none"
            style={borderStyle}
            role="alert"
          >
            <div className="flex items-center space-x-2.5">
              {isCritical ? (
                <AlertOctagon className="w-4 h-4 shrink-0" style={{ color: 'var(--color-critical)' }} />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--color-observation)' }} />
              )}
              <div>
                <span className="font-mono font-semibold tracking-wide uppercase mr-2">
                  [{alert.type.replace(/_/g, ' ')}]
                </span>
                <span style={{ color: 'var(--color-text-primary)' }}>{alert.reason}</span>
              </div>
            </div>

            {isAlertMuted && (
              <div className="flex items-center space-x-1 text-[11px] font-mono shrink-0 ml-4" style={{ color: 'var(--color-text-secondary)' }}>
                <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
                <span>Muted locally</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
