import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { getMobileFirestore } from '../lib/firebase';
import { trpc } from '../lib/api';
import {
  subscribeToLiveTicket,
  type LiveTicketSnapshot,
  type LiveSessionSnapshot,
} from '../lib/ticket-subscriptions';

export interface UseLiveTicketResult {
  ticket: LiveTicketSnapshot | null;
  session: LiveSessionSnapshot | null;
  peopleAhead: number | null;
  loading: boolean;
  error: string | null;
  isLive: boolean;
  refreshWaitPosition: () => Promise<void>;
}

/**
 * Reusable hook coordinating live Firestore snapshot subscriptions for an attendee's ticket
 * and its session, coupled with authoritative wait position calculation.
 *
 * Guarantees:
 * - Subscribes to real-time ticket updates and relevant session updates.
 * - When session advances (queue state changes), triggers an authoritative `tickets.getWaitPosition` query.
 * - Automatic listener cleanup when ticketId or eventId changes or on component unmount.
 * - Ownership verification matching `firestore.rules`.
 * - Safe error capture without unhandled rejections.
 */
export function useLiveTicket(
  eventId?: string | null,
  ticketId?: string | null
): UseLiveTicketResult {
  const { user } = useAuth();
  const [ticket, setTicket] = useState<LiveTicketSnapshot | null>(null);
  const [session, setSession] = useState<LiveSessionSnapshot | null>(null);
  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isLive, setIsLive] = useState<boolean>(false);

  const activeTicketKeyRef = useRef<string | null>(null);
  const currentTicketStatusRef = useRef<string | null>(null);
  const waitPosRequestIdRef = useRef<number>(0);

  const queryWaitPosition = useCallback(async (evId: string, tkId: string): Promise<void> => {
    const requestId = ++waitPosRequestIdRef.current;
    const targetKey = `${evId}:${tkId}`;

    try {
      const res = await trpc.tickets.getWaitPosition.query({
        eventId: evId,
        ticketId: tkId,
      });

      if (requestId === waitPosRequestIdRef.current && activeTicketKeyRef.current === targetKey) {
        setPeopleAhead(res.peopleAhead);
      }
    } catch (err: unknown) {
      if (requestId === waitPosRequestIdRef.current && activeTicketKeyRef.current === targetKey) {
        console.warn('[QueueFlow Mobile] Failed to query authoritative wait position:', err);
      }
    }
  }, []);

  const refreshWaitPosition = useCallback(async (): Promise<void> => {
    if (!eventId || !ticketId) return;
    if (currentTicketStatusRef.current === 'WAITING') {
      await queryWaitPosition(eventId, ticketId);
    } else if (currentTicketStatusRef.current === 'NEXT') {
      setPeopleAhead(0);
    } else {
      setPeopleAhead(null);
    }
  }, [eventId, ticketId, queryWaitPosition]);

  useEffect(() => {
    if (!eventId || !ticketId) {
      setTicket(null);
      setSession(null);
      setPeopleAhead(null);
      setLoading(false);
      setIsLive(false);
      setError(null);
      return;
    }

    const firestore = getMobileFirestore();
    if (!firestore) {
      setError('Firestore client is not configured');
      setLoading(false);
      setIsLive(false);
      return;
    }

    const targetKey = `${eventId}:${ticketId}`;
    activeTicketKeyRef.current = targetKey;
    setLoading(true);
    setError(null);

    const unsubscribe = subscribeToLiveTicket(
      firestore,
      eventId,
      ticketId,
      user?.uid,
      {
        onTicketUpdate: (updatedTicket) => {
          if (activeTicketKeyRef.current !== targetKey) return;

          currentTicketStatusRef.current = updatedTicket.status;
          setTicket(updatedTicket);
          setLoading(false);
          setIsLive(true);
          setError(null);

          // Update people ahead based on authoritative status
          if (updatedTicket.status === 'WAITING') {
            queryWaitPosition(eventId, ticketId);
          } else if (updatedTicket.status === 'NEXT') {
            setPeopleAhead(0);
          } else {
            setPeopleAhead(null);
          }
        },
        onSessionUpdate: (updatedSession) => {
          if (activeTicketKeyRef.current !== targetKey) return;
          setSession(updatedSession);
        },
        onSessionQueueProgress: () => {
          if (activeTicketKeyRef.current !== targetKey) return;
          if (currentTicketStatusRef.current === 'WAITING') {
            queryWaitPosition(eventId, ticketId);
          }
        },
        onError: (errMsg) => {
          if (activeTicketKeyRef.current !== targetKey) return;
          setError(errMsg);
          setLoading(false);
          setIsLive(false);
        },
      }
    );

    return () => {
      activeTicketKeyRef.current = null;
      unsubscribe();
    };
  }, [eventId, ticketId, user?.uid, queryWaitPosition]);

  return {
    ticket,
    session,
    peopleAhead,
    loading,
    error,
    isLive,
    refreshWaitPosition,
  };
}

