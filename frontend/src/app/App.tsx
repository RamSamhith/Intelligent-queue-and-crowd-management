/**
 * App.tsx
 *
 * Root layout and route controller for VisionQueue Observation.
 * Handles primary keyboard shortcuts (F, D, M, Esc).
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from '../components/Header';
import { LiveView } from '../components/LiveView';
import { HistoryView } from '../components/HistoryView';
import { AccessibleAnnouncer } from '../components/AccessibleAnnouncer';
import { useUiStore } from '../state/uiStore';

export const App: React.FC = () => {
  const [currentRoute, setCurrentRoute] = useState<'live' | 'history'>('live');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const {
    setFullscreen,
    toggleDiagnostics,
    setDiagnosticsOpen,
    isDiagnosticsOpen,
    toggleAlertMute,
    toggleOverlay,
  } = useUiStore();

  // Fullscreen toggle handler — no optimistic updates; browser event listener is the source of truth
  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => { });
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => { });
      }
    }
  }, []);

  // Sync fullscreen state exclusively from browser events
  useEffect(() => {
    const onFullscreenChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    const onFullscreenError = () => {
      // Re-sync state after a failed fullscreen request so UI doesn't get stuck
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('fullscreenerror', onFullscreenError);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('fullscreenerror', onFullscreenError);
    };
  }, [setFullscreen]);

  // Global Keyboard Shortcuts (F, D, M, Esc)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore when focusing input or textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'f':
          e.preventDefault();
          handleToggleFullscreen();
          break;
        case 'd':
          e.preventDefault();
          toggleDiagnostics();
          break;
        case 'm':
          e.preventDefault();
          toggleAlertMute();
          break;
        case 'o':
          e.preventDefault();
          toggleOverlay();
          break;
        case 'escape':
          if (isDiagnosticsOpen) {
            e.preventDefault();
            setDiagnosticsOpen(false);
          } else if (document.fullscreenElement) {
            e.preventDefault();
            if (document.exitFullscreen) {
              document.exitFullscreen().catch(() => { });
            }
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    handleToggleFullscreen,
    toggleDiagnostics,
    toggleAlertMute,
    toggleOverlay,
    isDiagnosticsOpen,
    setDiagnosticsOpen,
  ]);

  return (
    <div
      ref={containerRef}
      className="block min-h-screen lg:h-screen lg:flex lg:flex-col bg-[var(--color-bg)] text-[var(--color-text-primary)]"
    >
      {/* Screen-reader live region */}
      <AccessibleAnnouncer />

      {/* Main header bar */}
      <Header currentRoute={currentRoute} onNavigate={setCurrentRoute} onToggleFullscreen={handleToggleFullscreen} />

      {/* Primary Observation / History Screen */}
      <div className="block lg:flex-1 lg:flex lg:flex-col lg:min-h-0 relative">
        {currentRoute === 'live' ? <LiveView /> : <HistoryView />}
      </div>
    </div>
  );
};
