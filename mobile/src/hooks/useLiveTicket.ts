import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { getMobileFirestore } from '../lib/firebase';
import { trpc } from '../lib/api';
import {
  subscribeToLiveTicket,
  type LiveTicketSnapshot,
  type LiveSessionSnapshot,
} from '../lib/ticket-subscriptions';
import type { ServiceTelemetryData } from '../../../ml/features';

export interface UseLiveTicketResult {
  ticket: LiveTicketSnapshot | null;
  session: LiveSessionSnapshot | null;
  peopleAhead: number | null;
  serviceTelemetry?: ServiceTelemetryData | null;
  eventTimezone?: string | null;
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
  const [serviceTelemetry, setServiceTelemetry] = useState<ServiceTelemetryData | null>(null);
  const [eventTimezone, setEventTimezone] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isLive, setIsLive] = useState<boolean>(false);

  const activeTicketKeyRef = useRef<string | null>(null);
  const currentTicketStatusRef = useRef<string | null>(null);
  const currentTicketSessionIdRef = useRef<string | null>(null);
  const waitPosRequestIdRef = useRef<number>(0);
  const telemetryRequestIdRef = useRef<number>(0);
  const hasTelemetryForActiveServingRef = useRef<boolean>(false);
  const lastTelemetryServingSeqRef = useRef<number | null>(null);
  const initialWaitingFetchStartedRef = useRef<boolean>(false);
  const initialSessionProgressHandledRef = useRef<boolean>(false);

  const queryWaitPosition = useCallback(
    async (
      evId: string,
      tkId: string,
      options?: { includeTelemetry?: boolean }
    ): Promise<void> => {
      const targetKey = `${evId}:${tkId}`;
      const posRequestId = ++waitPosRequestIdRef.current;
      const shouldFetchTelemetry = options?.includeTelemetry ?? true;
      const telRequestId = shouldFetchTelemetry ? ++telemetryRequestIdRef.current : telemetryRequestIdRef.current;

      const telemetryQuery =
        shouldFetchTelemetry && typeof trpc.tickets.getServiceTelemetry?.query === 'function'
          ? trpc.tickets.getServiceTelemetry.query({ eventId: evId, ticketId: tkId })
          : null;

      const [posRes, telRes] = await Promise.allSettled([
        trpc.tickets.getWaitPosition.query({
          eventId: evId,
          ticketId: tkId,
        }),
        telemetryQuery ?? Promise.resolve(null),
      ]);

      if (activeTicketKeyRef.current !== targetKey || currentTicketStatusRef.current !== 'WAITING') {
        return;
      }

      if (posRequestId === waitPosRequestIdRef.current) {
        if (posRes.status === 'fulfilled') {
          setPeopleAhead(posRes.value.peopleAhead);
        } else {
          console.warn('[QueueFlow Mobile] Failed to query authoritative wait position:', posRes.reason);
        }
      }

      if (
        shouldFetchTelemetry &&
        telRequestId === telemetryRequestIdRef.current &&
        telRes.status === 'fulfilled' &&
        telRes.value
      ) {
        hasTelemetryForActiveServingRef.current = true;
        setServiceTelemetry(telRes.value.telemetry);
        setEventTimezone(telRes.value.timezone);
      }
    },
    []
  );

  const refreshWaitPosition = useCallback(async (): Promise<void> => {
    if (!eventId || !ticketId) return;
    if (currentTicketStatusRef.current === 'WAITING') {
      await queryWaitPosition(eventId, ticketId, { includeTelemetry: true });
    } else if (currentTicketStatusRef.current === 'NEXT') {
      ++waitPosRequestIdRef.current;
      ++telemetryRequestIdRef.current;
      setPeopleAhead(0);
    } else {
      ++waitPosRequestIdRef.current;
      ++telemetryRequestIdRef.current;
      setPeopleAhead(null);
    }
  }, [eventId, ticketId, queryWaitPosition]);

  useEffect(() => {
    if (!eventId || !ticketId) {
      activeTicketKeyRef.current = null;
      currentTicketStatusRef.current = null;
      currentTicketSessionIdRef.current = null;
      ++waitPosRequestIdRef.current;
      ++telemetryRequestIdRef.current;
      setTicket(null);
      setSession(null);
      setPeopleAhead(null);
      setServiceTelemetry(null);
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
    currentTicketStatusRef.current = null;
    currentTicketSessionIdRef.current = null;
    hasTelemetryForActiveServingRef.current = false;
    lastTelemetryServingSeqRef.current = null;
    initialWaitingFetchStartedRef.current = false;
    initialSessionProgressHandledRef.current = false;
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

          const prevStatus = currentTicketStatusRef.current;
          const prevSessionId = currentTicketSessionIdRef.current;
          currentTicketStatusRef.current = updatedTicket.status;
          currentTicketSessionIdRef.current = updatedTicket.sessionId ?? null;
          setTicket(updatedTicket);
          setLoading(false);
          setIsLive(true);
          setError(null);

          // Update people ahead based on authoritative status without triggering duplicate WAITING queries
          if (updatedTicket.status === 'WAITING') {
            if (prevStatus !== 'WAITING' || prevSessionId !== (updatedTicket.sessionId ?? null)) {
              initialWaitingFetchStartedRef.current = true;
              void queryWaitPosition(eventId, ticketId, { includeTelemetry: true });
            }
          } else {
            ++waitPosRequestIdRef.current;
            ++telemetryRequestIdRef.current;
            initialWaitingFetchStartedRef.current = false;
            if (updatedTicket.status === 'NEXT') {
              setPeopleAhead(0);
            } else {
              setPeopleAhead(null);
            }
          }
        },
        onSessionUpdate: (updatedSession) => {
          if (activeTicketKeyRef.current !== targetKey) return;
          setSession(updatedSession);
        },
        onSessionQueueProgress: (updatedSession) => {
          if (activeTicketKeyRef.current !== targetKey) return;
          if (currentTicketStatusRef.current !== 'WAITING') return;

          const newServingSeq =
            typeof updatedSession.queueState?.currentlyServingSequence === 'number'
              ? updatedSession.queueState.currentlyServingSequence
              : null;

          // Skip duplicate initial-mount query when onTicketUpdate already kicked off WAITING fetch
          if (!initialSessionProgressHandledRef.current) {
            initialSessionProgressHandledRef.current = true;
            lastTelemetryServingSeqRef.current = newServingSeq;
            if (initialWaitingFetchStartedRef.current) {
              return;
            }
          }

          const servingChanged = newServingSeq !== lastTelemetryServingSeqRef.current;
          lastTelemetryServingSeqRef.current = newServingSeq;
          const shouldFetchTelemetry =
            servingChanged || !hasTelemetryForActiveServingRef.current;

          void queryWaitPosition(eventId, ticketId, {
            includeTelemetry: shouldFetchTelemetry,
          });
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
      currentTicketStatusRef.current = null;
      currentTicketSessionIdRef.current = null;
      ++waitPosRequestIdRef.current;
      ++telemetryRequestIdRef.current;
      unsubscribe();
    };
  }, [eventId, ticketId, user?.uid, queryWaitPosition]);

  return {
    ticket,
    session,
    peopleAhead,
    serviceTelemetry,
    eventTimezone,
    loading,
    error,
    isLive,
    refreshWaitPosition,
  };
}

