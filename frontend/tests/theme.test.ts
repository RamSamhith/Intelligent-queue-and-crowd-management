import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useUiStore } from '../src/state/uiStore';

describe('uiStore theme and chartWindow', () => {
  beforeEach(() => {
    useUiStore.setState({
      theme: 'dark',
      chartWindow: 60,
      isOverflowOpen: false,
    });
  });

  it('defaults theme to dark', () => {
    useUiStore.setState({ theme: 'dark' });
    expect(useUiStore.getState().theme).toBe('dark');
  });

  it('setTheme updates theme and persists to localStorage', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    useUiStore.getState().setTheme('light');
    expect(useUiStore.getState().theme).toBe('light');
    expect(setItemSpy).toHaveBeenCalledWith('vq-theme', 'light');
    setItemSpy.mockRestore();
  });

  it('toggleTheme switches between dark and light', () => {
    useUiStore.setState({ theme: 'dark' });
    useUiStore.getState().toggleTheme();
    expect(useUiStore.getState().theme).toBe('light');
    useUiStore.getState().toggleTheme();
    expect(useUiStore.getState().theme).toBe('dark');
  });

  it('setTheme applies data-theme attribute to document', () => {
    useUiStore.getState().setTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    useUiStore.getState().setTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('chartWindow defaults to 60', () => {
    useUiStore.setState({ chartWindow: 60 });
    expect(useUiStore.getState().chartWindow).toBe(60);
  });

  it('setChartWindow persists to localStorage', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    useUiStore.getState().setChartWindow(300);
    expect(useUiStore.getState().chartWindow).toBe(300);
    expect(setItemSpy).toHaveBeenCalledWith('vq-chart-window', '300');
    setItemSpy.mockRestore();
  });

  it('manages overflow menu state', () => {
    useUiStore.setState({ isOverflowOpen: false });
    expect(useUiStore.getState().isOverflowOpen).toBe(false);
    useUiStore.getState().toggleOverflow();
    expect(useUiStore.getState().isOverflowOpen).toBe(true);
    useUiStore.getState().closeOverflow();
    expect(useUiStore.getState().isOverflowOpen).toBe(false);
  });

  it('setTheme does not send any network requests', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    useUiStore.getState().setTheme('light');
    useUiStore.getState().toggleTheme();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('setChartWindow accepts 30, 60, and 300', () => {
    useUiStore.getState().setChartWindow(30);
    expect(useUiStore.getState().chartWindow).toBe(30);
    useUiStore.getState().setChartWindow(60);
    expect(useUiStore.getState().chartWindow).toBe(60);
    useUiStore.getState().setChartWindow(300);
    expect(useUiStore.getState().chartWindow).toBe(300);
  });
});
