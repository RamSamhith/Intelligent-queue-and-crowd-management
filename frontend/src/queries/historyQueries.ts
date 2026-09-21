/**
 * historyQueries.ts
 *
 * Lane 4 — Slow Data.
 * TanStack Query hooks for session exploration and historical telemetry.
 * Strictly decoupled from hot live streams.
 */

import { useQuery } from '@tanstack/react-query';
import {
  SessionRecord,
  MeasurementHistoryRecord,
  EventRecord,
  AlertHistoryRecord,
} from '../types/contracts';

export function useSessionsQuery(limit: number = 50) {
  return useQuery<SessionRecord[]>({
    queryKey: ['sessions', limit],
    queryFn: async () => {
      const res = await fetch(`/api/v1/sessions?limit=${limit}`);
      if (!res.ok) {
        throw new Error(`Failed to fetch sessions: ${res.statusText}`);
      }
      return res.json();
    },
    staleTime: 30000,
  });
}

export function useHistoryQuery(sessionId: string | null, limit: number = 300) {
  return useQuery<MeasurementHistoryRecord[]>({
    queryKey: ['history', sessionId, limit],
    queryFn: async () => {
      if (!sessionId) return [];
      const res = await fetch(`/api/v1/history?session_id=${sessionId}&limit=${limit}`);
      if (!res.ok) {
        throw new Error(`Failed to fetch history: ${res.statusText}`);
      }
      return res.json();
    },
    enabled: Boolean(sessionId),
    staleTime: 60000,
  });
}

export function useEventsQuery(sessionId: string | null, limit: number = 100) {
  return useQuery<EventRecord[]>({
    queryKey: ['history_events', sessionId, limit],
    queryFn: async () => {
      if (!sessionId) return [];
      const res = await fetch(`/api/v1/history/events?session_id=${sessionId}&limit=${limit}`);
      if (!res.ok) {
        throw new Error(`Failed to fetch history events: ${res.statusText}`);
      }
      return res.json();
    },
    enabled: Boolean(sessionId),
    staleTime: 60000,
  });
}

export function useAlertsHistoryQuery(sessionId: string | null, limit: number = 100) {
  return useQuery<AlertHistoryRecord[]>({
    queryKey: ['history_alerts', sessionId, limit],
    queryFn: async () => {
      if (!sessionId) return [];
      const res = await fetch(`/api/v1/history/alerts?session_id=${sessionId}&limit=${limit}`);
      if (!res.ok) {
        throw new Error(`Failed to fetch alert history: ${res.statusText}`);
      }
      return res.json();
    },
    enabled: Boolean(sessionId),
    staleTime: 60000,
  });
}
