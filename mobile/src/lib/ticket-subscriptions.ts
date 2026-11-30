import { doc, onSnapshot, type Unsubscribe, type Firestore } from 'firebase/firestore';

export interface LiveTicketSnapshot {
  id: string;
  type?: string;
  status: string;
  sessionId?: string;
  queueData?: {
    tokenSequence: number;
    displayToken: string;
  };
  apptData?: {
    slotId: string;
    startTime: string;
    endTime: string;
    displayTime: string;
    date: string;
    timezone: string;
  };
  attendee?: {
    userId: string;
    name: string;
    phone?: string | null;
  };
  intakeResponses?: Array<{
    questionId: string;
    questionLabel?: string;
    questionText?: string;
    type: string;
    answer?: string;
    value?: string | string[];
    options?: string[];
  }>;
  createdAt?: unknown;
  calledAt?: unknown;
  checkedInAt?: unknown;
  completedAt?: unknown;
  noShowAt?: unknown;
  cancelledAt?: unknown;
  resolvedAt?: unknown;
  rescheduledFromTicketId?: string | null;
  rescheduledToTicketId?: string | null;
}

export interface LiveSessionSnapshot {
  id: string;
  status?: 'ACTIVE' | 'PAUSED' | 'ENDED' | string;
  queueState?: {
    nextSequence?: number;
    currentlyServingSequence?: number;
    activeWaitingCount?: number;
    activeServiceStartedAtMs?: number | null;
  };
  effectiveQueueConfig?: {
    tokenPrefix?: string;
    startingSequence?: number;
    defaultServiceTimeMins?: number;
  };
}

export interface TicketSubscriptionCallbacks {
  onTicketUpdate: (ticket: LiveTicketSnapshot) => void;
  onSessionUpdate?: (session: LiveSessionSnapshot) => void;
  onSessionQueueProgress?: (session: LiveSessionSnapshot) => void;
  onError: (error: string) => void;
}

/**
 * Sets up coordinated Firestore live subscriptions for an attendee's ticket and its corresponding queue session.
 *
 * Behavior:
 * 1. Subscribes to `/events/{eventId}/tickets/{ticketId}`.
 * 2. When ticket snapshot arrives and contains `sessionId`, attaches listener to `/events/{eventId}/sessions/{sessionId}`.
 * 3. Notifies `onSessionQueueProgress` when session queue state advances (to trigger authoritative wait position query).
 * 4. Cleans up both subscriptions atomically on unsubscribe.
 */
export function subscribeToLiveTicket(
  firestore: Firestore,
  eventId: string,
  ticketId: string,
  expectedUserId: string | null | undefined,
  callbacks: TicketSubscriptionCallbacks
): Unsubscribe {
  let unsubTicket: Unsubscribe | null = null;
  let unsubSession: Unsubscribe | null = null;
  let currentSessionId: string | null = null;
  let hasSeenSessionProgress = false;
  let lastServingSequence: number | null = null;
  let lastWaitingCount: number | null = null;
  let lastServiceStartedAtMs: number | null = null;
  let isCancelled = false;

  const ticketRef = doc(firestore, 'events', eventId, 'tickets', ticketId);

  unsubTicket = onSnapshot(
    ticketRef,
    (ticketSnap) => {
      if (isCancelled) return;

      if (!ticketSnap.exists()) {
        callbacks.onError('Ticket not found');
        return;
      }

      const tData = ticketSnap.data() as Record<string, unknown>;

      // Verify attendee ownership if expected user ID is specified
      if (expectedUserId && tData.attendee && typeof tData.attendee === 'object') {
        const attendee = tData.attendee as { userId?: string };
        if (attendee.userId && attendee.userId !== expectedUserId) {
          callbacks.onError('Not authorized to view this ticket');
          return;
        }
      }

      const ticket: LiveTicketSnapshot = {
        id: ticketSnap.id,
        type: typeof tData.type === 'string' ? tData.type : undefined,
        status: typeof tData.status === 'string' ? tData.status : 'UNKNOWN',
        sessionId: typeof tData.sessionId === 'string' ? tData.sessionId : undefined,
        queueData: tData.queueData as LiveTicketSnapshot['queueData'],
        apptData: tData.apptData as LiveTicketSnapshot['apptData'],
        attendee: tData.attendee as LiveTicketSnapshot['attendee'],
        intakeResponses: Array.isArray(tData.intakeResponses) ? tData.intakeResponses : undefined,
        createdAt: tData.createdAt,
        calledAt: tData.calledAt,
        checkedInAt: tData.checkedInAt,
        completedAt: tData.completedAt,
        noShowAt: tData.noShowAt,
        cancelledAt: tData.cancelledAt,
        resolvedAt: tData.resolvedAt,
        rescheduledFromTicketId: typeof tData.rescheduledFromTicketId === 'string' ? tData.rescheduledFromTicketId : null,
        rescheduledToTicketId: typeof tData.rescheduledToTicketId === 'string' ? tData.rescheduledToTicketId : null,
      };

      callbacks.onTicketUpdate(ticket);

      // Subscribe to session if sessionId changed or not yet subscribed
      if (ticket.sessionId && ticket.sessionId !== currentSessionId) {
        if (unsubSession) {
          unsubSession();
          unsubSession = null;
        }

        currentSessionId = ticket.sessionId;
        hasSeenSessionProgress = false;
        lastServingSequence = null;
        lastWaitingCount = null;
        lastServiceStartedAtMs = null;
        const sessionRef = doc(firestore, 'events', eventId, 'sessions', ticket.sessionId);

        unsubSession = onSnapshot(
          sessionRef,
          (sessionSnap) => {
            if (isCancelled) return;

            if (sessionSnap.exists()) {
              const sData = sessionSnap.data() as Record<string, unknown>;
              const session: LiveSessionSnapshot = {
                id: sessionSnap.id,
                status: typeof sData.status === 'string' ? (sData.status as LiveSessionSnapshot['status']) : undefined,
                queueState: sData.queueState as LiveSessionSnapshot['queueState'],
                effectiveQueueConfig: sData.effectiveQueueConfig as LiveSessionSnapshot['effectiveQueueConfig'],
              };

              callbacks.onSessionUpdate?.(session);

              const newServingSeq =
                typeof session.queueState?.currentlyServingSequence === 'number'
                  ? session.queueState.currentlyServingSequence
                  : null;
              const newWaitingCount =
                typeof session.queueState?.activeWaitingCount === 'number'
                  ? session.queueState.activeWaitingCount
                  : null;
              const newStartedAtMs =
                typeof session.queueState?.activeServiceStartedAtMs === 'number'
                  ? session.queueState.activeServiceStartedAtMs
                  : null;

              const queueProgressChanged =
                !hasSeenSessionProgress ||
                newServingSeq !== lastServingSequence ||
                newWaitingCount !== lastWaitingCount ||
                newStartedAtMs !== lastServiceStartedAtMs;

              if (queueProgressChanged) {
                hasSeenSessionProgress = true;
                lastServingSequence = newServingSeq;
                lastWaitingCount = newWaitingCount;
                lastServiceStartedAtMs = newStartedAtMs;
                callbacks.onSessionQueueProgress?.(session);
              }
            }
          },
          (sessionErr) => {
            if (!isCancelled) {
              console.warn('[QueueFlow Mobile] Session snapshot error:', sessionErr);
            }
          }
        );
      }
    },
    (ticketErr) => {
      if (!isCancelled) {
        callbacks.onError(ticketErr.message || 'Unable to connect to live ticket updates');
      }
    }
  );

  return () => {
    isCancelled = true;
    if (unsubTicket) {
      unsubTicket();
      unsubTicket = null;
    }
    if (unsubSession) {
      unsubSession();
      unsubSession = null;
    }
  };
}

