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
  } = useUiStore();

  // Fullscreen toggle handler
  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => { });
        setFullscreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => { });
        setFullscreen(false);
      }
    }
  }, [setFullscreen]);

  // Sync fullscreen change events from browser
  useEffect(() => {
    const onFullscreenChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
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
    isDiagnosticsOpen,
    setDiagnosticsOpen,
  ]);

  return (
    <div
      ref={containerRef}
      className="min-h-screen h-screen flex flex-col bg-[#121110] text-[#E8E4DD]"
    >
      {/* Screen-reader live region */}
      <AccessibleAnnouncer />

      {/* Main header bar */}
      <Header currentRoute={currentRoute} onNavigate={setCurrentRoute} onToggleFullscreen={handleToggleFullscreen} />

      {/* Primary Observation / History Screen */}
      <div className="flex-1 flex flex-col min-h-0 relative">
        {currentRoute === 'live' ? <LiveView /> : <HistoryView />}
      </div>
    </div>
  );
};
