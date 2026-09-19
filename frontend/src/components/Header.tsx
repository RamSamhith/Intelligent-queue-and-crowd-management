/**
 * Header.tsx
 *
 * Quiet Broadcast header bar.
 * Restrained, high-clarity status, navigation, and accessibility controls.
 */

import React from 'react';
import { useUiStore } from '../state/uiStore';
import { useSemanticState } from '../state/semanticStore';
import { SystemState, CameraHealthState } from '../types/contracts';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Sliders,
  Volume2,
  VolumeX,
  XCircle,
  Eye,
} from 'lucide-react';

interface HeaderProps {
  currentRoute: 'live' | 'history';
  onNavigate: (route: 'live' | 'history') => void;
  onToggleFullscreen: () => void;
}

function getSystemStateBadge(state: SystemState = 'STARTING') {
  switch (state) {
    case 'LIVE':
      return {
        label: 'LIVE',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#8BA888]" />,
        borderClass: 'border-[#8BA888]/40 bg-[#8BA888]/10 text-[#8BA888]',
      };
    case 'DEGRADED':
      return {
        label: 'DEGRADED',
        icon: <AlertTriangle className="w-3.5 h-3.5 text-[#D9A441]" />,
        borderClass: 'border-[#D9A441]/40 bg-[#D9A441]/10 text-[#D9A441]',
      };
    case 'UNSTABLE':
      return {
        label: 'UNSTABLE',
        icon: <Activity className="w-3.5 h-3.5 text-[#C4553A]" />,
        borderClass: 'border-[#C4553A]/40 bg-[#C4553A]/10 text-[#C4553A]',
      };
    case 'STARTING':
      return {
        label: 'STARTING',
        icon: <Activity className="w-3.5 h-3.5 text-[#D9A441] animate-pulse" />,
        borderClass: 'border-[#D9A441]/40 bg-[#D9A441]/10 text-[#D9A441]',
      };
    case 'STOPPING':
      return {
        label: 'STOPPING',
        icon: <XCircle className="w-3.5 h-3.5 text-[#A7A29A]" />,
        borderClass: 'border-[#A7A29A]/40 bg-[#A7A29A]/10 text-[#A7A29A]',
      };
    case 'OFFLINE':
    default:
      return {
        label: 'OFFLINE',
        icon: <XCircle className="w-3.5 h-3.5 text-[#6B665E]" />,
        borderClass: 'border-[#6B665E]/40 bg-[#1E1D1B] text-[#A7A29A]',
      };
  }
}

function getCameraStateBadge(state: CameraHealthState = 'OFFLINE') {
  switch (state) {
    case 'CONNECTED':
      return {
        label: 'CAM OK',
        icon: <Camera className="w-3.5 h-3.5 text-[#8BA888]" />,
        textColor: 'text-[#8BA888]',
      };
    case 'RECONNECTING':
      return {
        label: 'CAM RECONNECT',
        icon: <Camera className="w-3.5 h-3.5 text-[#D9A441]" />,
        textColor: 'text-[#D9A441]',
      };
    case 'OFFLINE':
    default:
      return {
        label: 'CAM OFFLINE',
        icon: <Camera className="w-3.5 h-3.5 text-[#6B665E]" />,
        textColor: 'text-[#A7A29A]',
      };
  }
}

export const Header: React.FC<HeaderProps> = ({ currentRoute, onNavigate, onToggleFullscreen }) => {
  const semanticState = useSemanticState();
  const {
    isDiagnosticsOpen,
    toggleDiagnostics,
    isFullscreen,
    isAlertMuted,
    toggleAlertMute,
  } = useUiStore();

  const sysBadge = getSystemStateBadge(semanticState?.system_state);
  const camBadge = getCameraStateBadge(semanticState?.camera_state);

  return (
    <header className="h-14 border-b border-[#2A2825] bg-[#121110] px-4 flex items-center justify-between select-none">
      {/* Brand & State badges */}
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-2">
          <Eye className="w-5 h-5 text-[#D9A441]" />
          <span className="font-semibold tracking-wider text-sm text-[#E8E4DD]">
            VISIONQUEUE
          </span>
          <span className="text-xs text-[#6B665E] font-mono tracking-widest pl-1 border-l border-[#2A2825]">
            OBSERVATION
          </span>
        </div>

        {/* System state */}
        <div
          className={`flex items-center space-x-1.5 px-2.5 py-1 rounded border text-xs font-mono tracking-wider ${sysBadge.borderClass}`}
          title={`System State: ${sysBadge.label}`}
        >
          {sysBadge.icon}
          <span>{sysBadge.label}</span>
        </div>

        {/* Camera state */}
        <div
          className={`hidden sm:flex items-center space-x-1.5 px-2 py-0.5 rounded border border-[#2A2825] text-xs font-mono ${camBadge.textColor}`}
          title={`Camera State: ${camBadge.label}`}
        >
          {camBadge.icon}
          <span>{camBadge.label}</span>
        </div>
      </div>

      {/* Route navigation */}
      <nav className="flex items-center space-x-1 bg-[#1E1D1B] p-1 rounded-md border border-[#2A2825]">
        <button
          onClick={() => onNavigate('live')}
          className={`px-3 py-1 rounded text-xs font-medium transition-colors ${currentRoute === 'live'
              ? 'bg-[#2A2825] text-[#E8E4DD]'
              : 'text-[#A7A29A] hover:text-[#E8E4DD]'
            }`}
          aria-label="Switch to Live View"
        >
          Live
        </button>
        <button
          onClick={() => onNavigate('history')}
          className={`px-3 py-1 rounded text-xs font-medium transition-colors ${currentRoute === 'history'
              ? 'bg-[#2A2825] text-[#E8E4DD]'
              : 'text-[#A7A29A] hover:text-[#E8E4DD]'
            }`}
          aria-label="Switch to History"
        >
          History
        </button>
      </nav>

      {/* Operator controls */}
      <div className="flex items-center space-x-2">
        {/* Local alert mute */}
        <button
          onClick={toggleAlertMute}
          className={`p-2 rounded border transition-colors ${isAlertMuted
              ? 'bg-[#D9A441]/10 border-[#D9A441]/50 text-[#D9A441]'
              : 'border-[#2A2825] text-[#A7A29A] hover:text-[#E8E4DD] hover:bg-[#1E1D1B]'
            }`}
          title={isAlertMuted ? 'Alerts muted locally [M]' : 'Mute alerts locally [M]'}
          aria-label="Toggle local alert mute"
        >
          {isAlertMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* Diagnostics Drawer toggle */}
        <button
          onClick={toggleDiagnostics}
          className={`p-2 rounded border transition-colors ${isDiagnosticsOpen
              ? 'bg-[#2A2825] border-[#D9A441]/40 text-[#D9A441]'
              : 'border-[#2A2825] text-[#A7A29A] hover:text-[#E8E4DD] hover:bg-[#1E1D1B]'
            }`}
          title="Toggle Diagnostics [D]"
          aria-label="Toggle Diagnostics Drawer"
        >
          <Sliders className="w-4 h-4" />
        </button>

        {/* Fullscreen toggle */}
        <button
          onClick={onToggleFullscreen}
          className="p-2 rounded border border-[#2A2825] text-[#A7A29A] hover:text-[#E8E4DD] hover:bg-[#1E1D1B] transition-colors"
          title="Toggle Fullscreen [F]"
          aria-label="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
