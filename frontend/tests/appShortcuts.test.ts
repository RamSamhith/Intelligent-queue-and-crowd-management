import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/app/App';
import { useUiStore } from '../src/state/uiStore';

describe('App keyboard shortcuts', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useUiStore.setState({
      isDiagnosticsOpen: false,
      isFullscreen: false,
      isAlertMuted: false,
      isOverlayVisible: true,
      selectedTrackId: null,
    });
  });

  it('toggles diagnostics drawer on pressing "d" key', () => {
    render(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(App)
      )
    );

    expect(useUiStore.getState().isDiagnosticsOpen).toBe(false);

    fireEvent.keyDown(window, { key: 'd' });
    expect(useUiStore.getState().isDiagnosticsOpen).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUiStore.getState().isDiagnosticsOpen).toBe(false);
  });

  it('toggles local alert mute on pressing "m" key', () => {
    render(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(App)
      )
    );

    expect(useUiStore.getState().isAlertMuted).toBe(false);

    fireEvent.keyDown(window, { key: 'm' });
    expect(useUiStore.getState().isAlertMuted).toBe(true);

    fireEvent.keyDown(window, { key: 'm' });
    expect(useUiStore.getState().isAlertMuted).toBe(false);
  });

  it('toggles overlay visibility on pressing "o" key', () => {
    render(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(App)
      )
    );

    expect(useUiStore.getState().isOverlayVisible).toBe(true);

    fireEvent.keyDown(window, { key: 'o' });
    expect(useUiStore.getState().isOverlayVisible).toBe(false);

    fireEvent.keyDown(window, { key: 'o' });
    expect(useUiStore.getState().isOverlayVisible).toBe(true);
  });
});
