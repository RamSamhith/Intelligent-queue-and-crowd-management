/**
 * ui.ts
 *
 * Types for UI preferences and transient operator interaction state.
 * Strictly limited per architectural constraints.
 */

export interface UiState {
  isDiagnosticsOpen: boolean;
  isFullscreen: boolean;
  isAlertMuted: boolean; // Local mute only; never sends backend ACK!
  selectedTrackId: number | null;

  // Actions
  toggleDiagnostics: () => void;
  setDiagnosticsOpen: (open: boolean) => void;
  toggleFullscreen: () => void;
  setFullscreen: (fullscreen: boolean) => void;
  toggleAlertMute: () => void;
  setSelectedTrackId: (id: number | null) => void;
}
