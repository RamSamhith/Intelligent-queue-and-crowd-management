/**
 * uiStore.ts
 *
 * Zustand store strictly for UI preferences and transient operator interaction.
 * NEVER stores frame data, track arrays, or full LiveState packets.
 */

import { create } from 'zustand';
import { UiState } from '../types/ui';

export const useUiStore = create<UiState>((set) => ({
  isDiagnosticsOpen: false,
  isFullscreen: false,
  isAlertMuted: false,
  selectedTrackId: null,

  toggleDiagnostics: () =>
    set((state) => ({ isDiagnosticsOpen: !state.isDiagnosticsOpen })),
  setDiagnosticsOpen: (open: boolean) =>
    set({ isDiagnosticsOpen: open }),
  toggleFullscreen: () =>
    set((state) => ({ isFullscreen: !state.isFullscreen })),
  setFullscreen: (fullscreen: boolean) =>
    set({ isFullscreen: fullscreen }),
  toggleAlertMute: () =>
    set((state) => ({ isAlertMuted: !state.isAlertMuted })),
  setSelectedTrackId: (id: number | null) =>
    set({ selectedTrackId: id }),
}));
