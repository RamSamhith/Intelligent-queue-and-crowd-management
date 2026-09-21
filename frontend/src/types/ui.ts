/**
 * ui.ts
 *
 * Types for UI preferences and transient operator interaction state.
 * Strictly limited per architectural constraints.
 */

export type ThemeMode = 'dark' | 'light';
export type ChartWindow = 30 | 60 | 300;

export interface UiState {
  isDiagnosticsOpen: boolean;
  isFullscreen: boolean;
  isAlertMuted: boolean; // Local mute only; never sends backend ACK!
  isAlertSoundEnabled: boolean; // Alert notification sound preference
  isOverlayVisible: boolean;
  selectedTrackId: number | null;
  theme: ThemeMode;
  chartWindow: ChartWindow;
  isOverflowOpen: boolean;
  /**
   * Operator-set capacity limit (people). User preference only — live
   * occupancy always comes from the backend LiveState. `null` = no limit.
   * Persisted to localStorage. Never sent to the backend.
   */
  capacityLimit: number | null;

  // Actions
  toggleDiagnostics: () => void;
  setDiagnosticsOpen: (open: boolean) => void;
  toggleFullscreen: () => void;
  setFullscreen: (fullscreen: boolean) => void;
  toggleAlertMute: () => void;
  toggleAlertSound: () => void;
  toggleOverlay: () => void;
  setSelectedTrackId: (id: number | null) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setChartWindow: (w: ChartWindow) => void;
  setCapacityLimit: (n: number) => void;
  clearCapacityLimit: () => void;
  toggleOverflow: () => void;
  closeOverflow: () => void;
}
