import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useUiStore } from '../src/state/uiStore';

describe('uiStore', () => {
  beforeEach(() => {
    useUiStore.setState({
      isDiagnosticsOpen: false,
      isFullscreen: false,
      isAlertMuted: false,
      selectedTrackId: null,
    });
  });

  it('toggles local alert mute without invoking any network or backend fetch', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    expect(useUiStore.getState().isAlertMuted).toBe(false);
    useUiStore.getState().toggleAlertMute();
    expect(useUiStore.getState().isAlertMuted).toBe(true);

    // CRITICAL REQUIREMENT: Local alert mute MUST NEVER send backend ACK or request!
    expect(fetchSpy).not.toHaveBeenCalled();

    useUiStore.getState().toggleAlertMute();
    expect(useUiStore.getState().isAlertMuted).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  it('manages diagnostics drawer open state', () => {
    expect(useUiStore.getState().isDiagnosticsOpen).toBe(false);
    useUiStore.getState().toggleDiagnostics();
    expect(useUiStore.getState().isDiagnosticsOpen).toBe(true);
    useUiStore.getState().setDiagnosticsOpen(false);
    expect(useUiStore.getState().isDiagnosticsOpen).toBe(false);
  });

  it('stores selected track ID', () => {
    useUiStore.getState().setSelectedTrackId(104);
    expect(useUiStore.getState().selectedTrackId).toBe(104);

    useUiStore.getState().setSelectedTrackId(null);
    expect(useUiStore.getState().selectedTrackId).toBeNull();
  });
});
