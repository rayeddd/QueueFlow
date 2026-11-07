import { useState, useEffect, useCallback, useRef } from 'react';
import { trpc } from '../lib/api';

export interface UseWaitPositionResult {
  peopleAhead: number | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<number | null>;
}

/**
 * Reusable data hook for retrieving authoritative wait position through `tickets.getWaitPosition`.
 *
 * Guarantees:
 * - Uses authoritative backend calculation (`peopleAhead` aggregate count).
 * - Immediate 0 count for 'NEXT' tickets without redundant backend roundtrips.
 * - Stale response protection when user switches tickets while query is in-flight.
 * - Deduplication of simultaneous queries for the same ticket.
 */
export function useWaitPosition(
  eventId?: string | null,
  ticketId?: string | null,
  status?: string | null
): UseWaitPositionResult {
  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const activeKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<Promise<{ peopleAhead: number }> | null>(null);

  const fetchPosition = useCallback(async (): Promise<number | null> => {
    if (!eventId || !ticketId) {
      setPeopleAhead(null);
      setLoading(false);
      setError(null);
      return null;
    }

    // Status-specific authoritative resolution
    if (status === 'NEXT') {
      setPeopleAhead(0);
      setLoading(false);
      setError(null);
      return 0;
    }

    if (status && status !== 'WAITING') {
      setPeopleAhead(null);
      setLoading(false);
      setError(null);
      return null;
    }

    const targetKey = `${eventId}:${ticketId}`;
    activeKeyRef.current = targetKey;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      let fetchPromise = inFlightRef.current;
      if (!fetchPromise) {
        fetchPromise = trpc.tickets.getWaitPosition.query({ eventId, ticketId });
        inFlightRef.current = fetchPromise;
      }

      const res = await fetchPromise;

      // Discard stale response if active ticket changed
      if (requestId !== requestIdRef.current || activeKeyRef.current !== targetKey) {
        return null;
      }

      setPeopleAhead(res.peopleAhead);
      setError(null);
      return res.peopleAhead;
    } catch (err: unknown) {
      if (requestId !== requestIdRef.current || activeKeyRef.current !== targetKey) {
        return null;
      }
      const msg = err instanceof Error ? err.message : 'Failed to retrieve queue position';
      console.warn('[QueueFlow Mobile] useWaitPosition error:', msg);
      setError(msg);
      return null;
    } finally {
      inFlightRef.current = null;
      if (requestId === requestIdRef.current && activeKeyRef.current === targetKey) {
        setLoading(false);
      }
    }
  }, [eventId, ticketId, status]);

  useEffect(() => {
    const currentKey = eventId && ticketId ? `${eventId}:${ticketId}` : null;

    if (currentKey !== activeKeyRef.current) {
      activeKeyRef.current = currentKey;
      setPeopleAhead(null);
      setError(null);

      if (currentKey && status === 'WAITING') {
        fetchPosition();
      } else if (status === 'NEXT') {
        setPeopleAhead(0);
        setLoading(false);
      } else {
        setLoading(false);
      }
    }
  }, [eventId, ticketId, status, fetchPosition]);

  return {
    peopleAhead,
    loading,
    error,
    refresh: fetchPosition,
  };
}

