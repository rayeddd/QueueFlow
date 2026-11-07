import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  trpc,
  type ActiveTicketItem,
  type HistoryTicketItem,
  type AppointmentTicketItem,
  type MyTicketsResult,
} from '../lib/api';

export interface UseMyTicketsResult {
  activeTickets: ActiveTicketItem[];
  historyTickets: HistoryTicketItem[];
  appointments: AppointmentTicketItem[];
  loading: boolean;
  isRefreshing: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/**
 * Reusable data hook for fetching and refreshing the attendee's tickets, history, and appointments.
 *
 * Guarantees:
 * - Stale response protection via request ID and UID checking.
 * - Automatic data clearing on user sign-out or account switch.
 * - Deduplication of simultaneous requests.
 * - Graceful error handling without data corruption.
 */
export function useMyTickets(): UseMyTicketsResult {
  const { user, loading: authLoading } = useAuth();

  const [activeTickets, setActiveTickets] = useState<ActiveTicketItem[]>([]);
  const [historyTickets, setHistoryTickets] = useState<HistoryTicketItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentTicketItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const activeUidRef = useRef<string | null>(null);
  const inFlightPromiseRef = useRef<Promise<MyTicketsResult> | null>(null);

  const fetchTickets = useCallback(
    async (isManualRefresh = false): Promise<void> => {
      const currentUid = user?.uid;

      if (!currentUid) {
        setActiveTickets([]);
        setHistoryTickets([]);
        setAppointments([]);
        setLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (isManualRefresh) {
        setIsRefreshing(true);
      } else if (!activeUidRef.current) {
        setLoading(true);
      }

      setError(null);
      const requestId = ++requestIdRef.current;

      try {
        let fetchPromise = inFlightPromiseRef.current;
        if (!fetchPromise) {
          fetchPromise = trpc.tickets.getMyTickets.query();
          inFlightPromiseRef.current = fetchPromise;
        }

        const data = await fetchPromise;

        // Discard stale response if a newer request was dispatched or user switched
        if (requestId !== requestIdRef.current || user?.uid !== currentUid) {
          return;
        }

        setActiveTickets(data.active || []);
        setHistoryTickets(data.history || []);
        setAppointments(data.appointments || []);
        setError(null);
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current || user?.uid !== currentUid) {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Failed to retrieve tickets';
        console.warn('[QueueFlow Mobile] useMyTickets fetch error:', msg);
        setError(msg);
      } finally {
        inFlightPromiseRef.current = null;
        if (requestId === requestIdRef.current && user?.uid === currentUid) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [user?.uid]
  );

  // Sync with auth state and handle UID changes / linking
  useEffect(() => {
    if (authLoading) return;

    const currentUid = user?.uid ?? null;

    if (currentUid !== activeUidRef.current) {
      // User switched or signed out: clear data immediately to prevent cross-account leakage
      activeUidRef.current = currentUid;
      setActiveTickets([]);
      setHistoryTickets([]);
      setAppointments([]);
      setError(null);

      if (currentUid) {
        fetchTickets(false);
      } else {
        setLoading(false);
      }
    } else if (currentUid && activeTickets.length === 0 && !error && loading) {
      // Initial load for current user
      fetchTickets(false);
    }
  }, [user?.uid, authLoading, fetchTickets, activeTickets.length, error, loading]);

  const refresh = useCallback(async (): Promise<void> => {
    await fetchTickets(true);
  }, [fetchTickets]);

  return {
    activeTickets,
    historyTickets,
    appointments,
    loading: authLoading || loading,
    isRefreshing,
    error,
    refresh,
  };
}

