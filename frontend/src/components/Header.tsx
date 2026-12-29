/**
 * Header.tsx
 *
 * Quiet Broadcast header bar.
 * Restrained, high-clarity status, navigation, and accessibility controls.
 *
 * Responsive behavior:
 *   >= 768px: Full brand + subtitle + system badge + camera badge
 *   640–767px: "VISIONQUEUE" (no subtitle) + system badge + camera badge
 *   < 640px: "VQ" mark only + system badge
 *
 * Theme: Light/Dark toggle via CSS variables.
 * Overflow: On < 768px, control buttons collapse into a "..." dropdown.
 */

import React, { useEffect, useRef } from 'react';
import { useUiStore } from '../state/uiStore';
import { useSemanticState } from '../state/semanticStore';
import { SystemState, CameraHealthState } from '../types/contracts';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Moon,
  Sliders,
  Sun,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { ShortcutHelp } from './ShortcutHelp';

interface HeaderProps {
  currentRoute: 'live' | 'history';
  onNavigate: (route: 'live' | 'history') => void;
  onToggleFullscreen: () => void;
}

/* -------------------------------------------------------------------------- */
/*  Badge helpers                                                              */
/* -------------------------------------------------------------------------- */

function getSystemStateBadge(state: SystemState = 'STARTING') {
  switch (state) {
    case 'LIVE':
      return {
        label: 'LIVE',
        icon: <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />,
        borderStyle: { borderColor: 'var(--color-sage)', backgroundColor: 'color-mix(in srgb, var(--color-sage) 10%, transparent)', color: 'var(--color-sage)' },
      };
    case 'DEGRADED':
      return {
        label: 'DEGRADED',
        icon: <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />,
        borderStyle: { borderColor: 'var(--color-observation)', backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)', color: 'var(--color-observation)' },
      };
    case 'UNSTABLE':
      return {
        label: 'UNSTABLE',
        icon: <Activity className="w-3.5 h-3.5" style={{ color: 'var(--color-critical)' }} />,
        borderStyle: { borderColor: 'var(--color-critical)', backgroundColor: 'color-mix(in srgb, var(--color-critical) 10%, transparent)', color: 'var(--color-critical)' },
      };
    case 'STARTING':
      return {
        label: 'STARTING',
        icon: <Activity className="w-3.5 h-3.5 animate-pulse" style={{ color: 'var(--color-observation)' }} />,
        borderStyle: { borderColor: 'var(--color-observation)', backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)', color: 'var(--color-observation)' },
      };
    case 'STOPPING':
      return {
        label: 'STOPPING',
        icon: <XCircle className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />,
        borderStyle: { borderColor: 'var(--color-text-muted)', backgroundColor: 'color-mix(in srgb, var(--color-text-muted) 10%, transparent)', color: 'var(--color-text-muted)' },
      };
    case 'OFFLINE':
    default:
      return {
        label: 'OFFLINE',
        icon: <XCircle className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />,
        borderStyle: { borderColor: 'var(--color-text-muted)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-muted)' },
      };
  }
}

function getCameraStateBadge(state: CameraHealthState = 'OFFLINE') {
  switch (state) {
    case 'CONNECTED':
      return {
        label: 'CAM OK',
        icon: <Camera className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />,
        color: 'var(--color-sage)',
      };
    case 'RECONNECTING':
      return {
        label: 'CAM RECONNECT',
        icon: <Camera className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />,
        color: 'var(--color-observation)',
      };
    case 'OFFLINE':
    default:
      return {
        label: 'CAM OFFLINE',
        icon: <Camera className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />,
        color: 'var(--color-text-muted)',
      };
  }
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export const Header: React.FC<HeaderProps> = ({ currentRoute, onNavigate, onToggleFullscreen }) => {
  const semanticState = useSemanticState();
  const {
    isDiagnosticsOpen,
    toggleDiagnostics,
    isFullscreen,
    isAlertMuted,
    toggleAlertMute,
    isAlertSoundEnabled,
    toggleAlertSound,
    isOverlayVisible,
    toggleOverlay,
    theme,
    toggleTheme,
    isOverflowOpen,
    toggleOverflow,
    closeOverflow,
  } = useUiStore();

  const overflowRef = useRef<HTMLDivElement>(null);

  const sysBadge = getSystemStateBadge(semanticState?.system_state);
  const camBadge = getCameraStateBadge(semanticState?.camera_state);

  /* Close overflow menu on outside click or Escape */
  useEffect(() => {
    if (!isOverflowOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        closeOverflow();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeOverflow();
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOverflowOpen, closeOverflow]);

  const closeOverflowMenu = () => closeOverflow();

  return (
    <header
      className="h-14 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 sm:px-4 flex items-center justify-between gap-2 select-none"
    >
      {/* ------------------------------------------------------------------ */}
      {/*  Brand & State badges                                               */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex items-center space-x-2 sm:space-x-4 min-w-0">
        {/* Brand */}
        <div className="flex items-center space-x-2">
          <Eye className="w-5 h-5" style={{ color: 'var(--color-observation)' }} />

          {/* Full brand: >= 768px */}
          <span className="hidden md:inline font-semibold tracking-wider text-sm text-[var(--color-text-primary)]">
            VISIONQUEUE
          </span>
          <span className="hidden lg:inline text-xs text-[var(--color-text-muted)] font-mono tracking-widest pl-1 border-l border-[var(--color-border)]">
            OBSERVATION
          </span>

          {/* Mid brand: 640–767px — "VISIONQUEUE" no subtitle */}
          <span className="hidden sm:inline md:hidden font-semibold tracking-wider text-sm text-[var(--color-text-primary)]">
            VISIONQUEUE
          </span>

          {/* Tiny brand: < 640px — "VQ" mark only */}
          <span className="inline sm:hidden font-bold tracking-wide text-sm text-[var(--color-text-primary)]">
            VQ
          </span>
        </div>

        {/* System state badge — always visible */}
        <div
          className="flex items-center space-x-1.5 px-2.5 py-1 rounded border text-xs font-mono tracking-wider"
          style={{ ...sysBadge.borderStyle, borderWidth: 1 }}
          title={`System State: ${sysBadge.label}`}
        >
          {sysBadge.icon}
          <span>{sysBadge.label}</span>
        </div>

        {/* Camera state badge — hidden below 640px */}
        <div
          className="hidden sm:flex items-center space-x-1.5 px-2 py-0.5 rounded border text-xs font-mono"
          style={{ borderColor: 'var(--color-border)', color: camBadge.color, borderWidth: 1 }}
          title={`Camera State: ${camBadge.label}`}
        >
          {camBadge.icon}
          <span>{camBadge.label}</span>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/*  Route navigation                                                   */}
      {/* ------------------------------------------------------------------ */}
      <nav
        role="navigation"
        aria-label="Main navigation"
        className="flex items-center space-x-1 bg-[var(--color-surface)] p-1 rounded-md border border-[var(--color-border)] shrink-0"
      >
        <button
          onClick={() => onNavigate('live')}
          className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded text-xs font-medium transition-colors min-h-[36px] sm:min-h-[44px] ${
            currentRoute === 'live'
              ? 'bg-[var(--color-border)] text-[var(--color-text-primary)]'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
          }`}
          aria-label="Switch to Live View"
        >
          Live
        </button>
        <button
          onClick={() => onNavigate('history')}
          className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded text-xs font-medium transition-colors min-h-[36px] sm:min-h-[44px] ${
            currentRoute === 'history'
              ? 'bg-[var(--color-border)] text-[var(--color-text-primary)]'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
          }`}
          aria-label="Switch to History"
        >
          History
        </button>
      </nav>

      {/* ------------------------------------------------------------------ */}
      {/*  Operator controls                                                  */}
      {/* ------------------------------------------------------------------ */}

      {/* Desktop controls (>= 768px) */}
      <div className="hidden md:flex items-center space-x-2">
        <ShortcutHelp />

        {/* Local alert mute */}
        <button
          onClick={toggleAlertMute}
          className={`p-2.5 rounded border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center ${
            isAlertMuted
              ? 'border-[var(--color-observation)] text-[var(--color-observation)]'
              : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'
          }`}
          style={isAlertMuted ? { backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)' } : undefined}
          title={isAlertMuted ? 'Alerts muted locally [M]' : 'Mute alerts locally [M]'}
          aria-label="Toggle local alert mute"
        >
          {isAlertMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* Alert notification sound toggle */}
        <button
          onClick={toggleAlertSound}
          className={`p-2.5 rounded border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center ${
            isAlertSoundEnabled
              ? 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'
              : 'border-[var(--color-observation)] text-[var(--color-observation)]'
          }`}
          style={!isAlertSoundEnabled ? { backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)' } : undefined}
          title={isAlertSoundEnabled ? 'Alert sound on' : 'Alert sound off'}
          aria-label="Toggle alert notification sound"
        >
          {isAlertSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>

        {/* Diagnostics Drawer toggle */}
        <button
          onClick={toggleDiagnostics}
          className={`p-2.5 rounded border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center ${
            isDiagnosticsOpen
              ? 'border-[var(--color-observation)] text-[var(--color-observation)]'
              : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'
          }`}
          style={isDiagnosticsOpen ? { backgroundColor: 'var(--color-border)' } : undefined}
          title="Toggle Diagnostics [D]"
          aria-label="Toggle Diagnostics Drawer"
        >
          <Sliders className="w-4 h-4" />
        </button>

        {/* Overlay visibility toggle */}
        <button
          onClick={toggleOverlay}
          className={`p-2.5 rounded border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center ${
            !isOverlayVisible
              ? 'border-[var(--color-observation)] text-[var(--color-observation)]'
              : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'
          }`}
          style={!isOverlayVisible ? { backgroundColor: 'var(--color-border)' } : undefined}
          title={isOverlayVisible ? 'Hide bounding boxes [O]' : 'Show bounding boxes [O]'}
          aria-label="Toggle overlay bounding boxes"
        >
          {isOverlayVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>

        {/* Fullscreen toggle */}
        <button
          onClick={onToggleFullscreen}
          className="p-2.5 rounded border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
          title="Toggle Fullscreen [F]"
          aria-label="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="p-2.5 rounded border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      {/* Mobile overflow menu (< 768px) */}
      <div className="flex md:hidden items-center" ref={overflowRef}>
        <button
          onClick={toggleOverflow}
          className="p-2.5 rounded border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
          title="More controls"
          aria-label="More controls"
          aria-expanded={isOverflowOpen}
          aria-haspopup="true"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {isOverflowOpen && (
          <div
            className="absolute top-14 right-4 w-56 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] shadow-lg z-50 py-1"
            role="menu"
            aria-label="Overflow controls"
          >
            {/* Keyboard shortcuts */}
            <div className="px-2 py-1">
              <ShortcutHelp />
            </div>

            {/* Theme toggle */}
            <button
              onClick={() => { toggleTheme(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
            </button>

            {/* Alert mute */}
            <button
              onClick={() => { toggleAlertMute(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              {isAlertMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span>{isAlertMuted ? 'Unmute alerts' : 'Mute alerts'}</span>
            </button>

            {/* Alert notification sound */}
            <button
              onClick={() => { toggleAlertSound(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              {isAlertSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{isAlertSoundEnabled ? 'Alert sound on' : 'Alert sound off'}</span>
            </button>

            {/* Diagnostics */}
            <button
              onClick={() => { toggleDiagnostics(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              <Sliders className="w-4 h-4" />
              <span>{isDiagnosticsOpen ? 'Hide diagnostics' : 'Show diagnostics'}</span>
            </button>

            {/* Overlay */}
            <button
              onClick={() => { toggleOverlay(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              {isOverlayVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span>{isOverlayVisible ? 'Hide overlay' : 'Show overlay'}</span>
            </button>

            {/* Fullscreen */}
            <button
              onClick={() => { onToggleFullscreen(); closeOverflowMenu(); }}
              className="w-full flex items-center space-x-3 px-3 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)] transition-colors min-h-[44px]"
              role="menuitem"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
