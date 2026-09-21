/**
 * uiStore.ts
 *
 * Zustand store strictly for UI preferences and transient operator interaction.
 * NEVER stores frame data, track arrays, or full LiveState packets.
 *
 * Theme, chart window, and capacity limit are persisted to localStorage.
 */

import { create } from 'zustand';
import { UiState, ThemeMode, ChartWindow } from '../types/ui';

const THEME_KEY = 'vq-theme';
const CHART_WINDOW_KEY = 'vq-chart-window';
const CAPACITY_LIMIT_KEY = 'vq-capacity-limit';
const ALERT_SOUND_KEY = 'vq-alert-sound';

function loadTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'dark' || v === 'light') return v;
  } catch { /* SSR or security error */ }
  return 'dark';
}

function loadCapacityLimit(): number | null {
  try {
    const v = localStorage.getItem(CAPACITY_LIMIT_KEY);
    if (v === null || v === '') return null;
    const n = Number(v);
    if (Number.isInteger(n) && n > 0) return n;
  } catch { /* SSR or security error */ }
  return null;
}

function loadChartWindow(): ChartWindow {
  try {
    const v = localStorage.getItem(CHART_WINDOW_KEY);
    const n = Number(v);
    if (n === 30 || n === 60 || n === 300) return n as ChartWindow;
  } catch { /* SSR or security error */ }
  return 60;
}

function loadAlertSound(): boolean {
  try {
    const v = localStorage.getItem(ALERT_SOUND_KEY);
    if (v === 'false') return false;
    if (v === 'true') return true;
  } catch { /* SSR or security error */ }
  return true;
}

export const useUiStore = create<UiState>((set, get) => ({
  isDiagnosticsOpen: false,
  isFullscreen: false,
  isAlertMuted: false,
  isAlertSoundEnabled: loadAlertSound(),
  isOverlayVisible: true,
  selectedTrackId: null,
  theme: loadTheme(),
  chartWindow: loadChartWindow(),
  capacityLimit: loadCapacityLimit(),
  isOverflowOpen: false,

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
  toggleAlertSound: () =>
    set((state) => {
      const next = !state.isAlertSoundEnabled;
      try { localStorage.setItem(ALERT_SOUND_KEY, String(next)); } catch { /* noop */ }
      return { isAlertSoundEnabled: next };
    }),
  toggleOverlay: () =>
    set((state) => ({ isOverlayVisible: !state.isOverlayVisible })),
  setSelectedTrackId: (id: number | null) =>
    set({ selectedTrackId: id }),

  setTheme: (theme: ThemeMode) => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* noop */ }
    set({ theme });
  },
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
  setChartWindow: (w: ChartWindow) => {
    try { localStorage.setItem(CHART_WINDOW_KEY, String(w)); } catch { /* noop */ }
    set({ chartWindow: w });
  },
  setCapacityLimit: (n: number) => {
    if (!Number.isInteger(n) || n <= 0) return;
    try { localStorage.setItem(CAPACITY_LIMIT_KEY, String(n)); } catch { /* noop */ }
    set({ capacityLimit: n });
  },
  clearCapacityLimit: () => {
    try { localStorage.removeItem(CAPACITY_LIMIT_KEY); } catch { /* noop */ }
    set({ capacityLimit: null });
  },
  toggleOverflow: () =>
    set((state) => ({ isOverflowOpen: !state.isOverflowOpen })),
  closeOverflow: () => set({ isOverflowOpen: false }),
}));
