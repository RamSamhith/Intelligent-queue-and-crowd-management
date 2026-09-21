/**
 * main.tsx
 *
 * VisionQueue Frontend Entry Point.
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { useUiStore } from '../state/uiStore';
import '../styles/index.css';

// Initialize theme from localStorage before render (avoids flash)
const storedTheme = (() => {
  try {
    const v = localStorage.getItem('vq-theme');
    if (v === 'dark' || v === 'light') return v;
  } catch { /* noop */ }
  return 'dark';
})();
document.documentElement.setAttribute('data-theme', storedTheme);
// Sync store so toggle reflects persisted value
useUiStore.setState({ theme: storedTheme });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>
  );
}
