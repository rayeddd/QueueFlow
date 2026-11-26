import {
  doc,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  type Unsubscribe,
  type Firestore,
} from 'firebase/firestore';
import type { LiveSessionSnapshot } from './ticket-subscriptions';
import type { AppointmentSlotData, IntakeResponseItem } from './api';

export interface HostQueueTicket {
  id: string;
  status: string;
  sessionId?: string;
  queueData?: {
    tokenSequence: number;
    displayToken: string;
  };
  attendee?: {
    name?: string;
    phone?: string | null;
  };
  intakeResponses?: IntakeResponseItem[];
  createdAt?: { seconds?: number } | unknown;
  calledAt?: { seconds?: number } | unknown;
}

export interface HostLiveQueueCallbacks {
  onSessionUpdate: (session: LiveSessionSnapshot | null) => void;
  onWaitingUpdate: (tickets: HostQueueTicket[]) => void;
  onCalledUpdate: (tickets: HostQueueTicket[]) => void;
  onError: (message: string) => void;
}

/**
 * Computes today's YYYY-MM-DD session ID in the event's configured IANA timezone,
 * matching the canonical web HostDashboardClient logic.
 */
export function getSessionDateId(timezone: string = 'UTC', now: Date = new Date()): string {
  const tz = timezone || 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Resolves the currently served ticket matching the session's `currentlyServingSequence`.
 */
export function resolveCurrentCalledTicket(
  session: LiveSessionSnapshot | null,
  calledTickets: HostQueueTicket[]
): HostQueueTicket | null {
  const servingSeq = session?.queueState?.currentlyServingSequence ?? 0;
  if (servingSeq <= 0) return null;
  return calledTickets.find((t) => t.queueData?.tokenSequence === servingSeq) ?? null;
}

/**
 * Subscribes to real-time session, waiting queue, and called tickets for a host's live queue event.
 * Returns a single atomic unsubscribe function that cleans up all 3 Firestore listeners.
 */
export function subscribeToHostLiveQueue(
  firestore: Firestore,
  eventId: string,
  sessionId: string,
  callbacks: HostLiveQueueCallbacks
): Unsubscribe {
  let isCancelled = false;

  const sessionRef = doc(firestore, 'events', eventId, 'sessions', sessionId);
  const ticketsRef = collection(firestore, 'events', eventId, 'tickets');

  const waitingQuery = query(
    ticketsRef,
    where('sessionId', '==', sessionId),
    where('status', '==', 'WAITING'),
    orderBy('queueData.tokenSequence', 'asc')
  );

  const calledQuery = query(
    ticketsRef,
    where('sessionId', '==', sessionId),
    where('status', '==', 'CALLED'),
    orderBy('calledAt', 'desc')
  );

  const unsubSession = onSnapshot(
    sessionRef,
    (snap) => {
      if (isCancelled) return;
      if (!snap.exists()) {
        callbacks.onSessionUpdate(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      callbacks.onSessionUpdate({
        id: snap.id,
        status: typeof data.status === 'string' ? data.status : undefined,
        queueState: data.queueState as LiveSessionSnapshot['queueState'],
        effectiveQueueConfig: data.effectiveQueueConfig as LiveSessionSnapshot['effectiveQueueConfig'],
      });
    },
    (err) => {
      if (isCancelled) return;
      callbacks.onError(err?.message || 'Unable to sync live session state.');
    }
  );

  const unsubWaiting = onSnapshot(
    waitingQuery,
    (snap) => {
      if (isCancelled) return;
      const list: HostQueueTicket[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<HostQueueTicket, 'id'>),
        }))
        .sort(
          (a, b) =>
            (a.queueData?.tokenSequence ?? Number.MAX_SAFE_INTEGER) -
            (b.queueData?.tokenSequence ?? Number.MAX_SAFE_INTEGER)
        );
      callbacks.onWaitingUpdate(list);
    },
    (err) => {
      if (isCancelled) return;
      callbacks.onError(err?.message || 'Unable to sync waiting queue.');
    }
  );

  const unsubCalled = onSnapshot(
    calledQuery,
    (snap) => {
      if (isCancelled) return;
      const list: HostQueueTicket[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<HostQueueTicket, 'id'>),
      }));
      callbacks.onCalledUpdate(list);
    },
    (err) => {
      if (isCancelled) return;
      callbacks.onError(err?.message || 'Unable to sync called tickets.');
    }
  );

  return () => {
    isCancelled = true;
    unsubSession();
    unsubWaiting();
    unsubCalled();
  };
}

export type HostAppointmentStatus =
  | 'BOOKED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'CANCELLED'
  | 'RESCHEDULED';

export interface HostAppointmentTicket {
  id: string;
  type: string;
  status: HostAppointmentStatus | string;
  sessionId?: string;
  apptData?: AppointmentSlotData | null;
  attendee?: {
    name?: string;
    phone?: string | null;
    email?: string | null;
  };
  notes?: string | null;
  intakeResponses?: IntakeResponseItem[];
  createdAt?: unknown;
}

export interface HostAnnouncementSnapshot {
  id: string;
  content: string;
  metrics: {
    likeCount: number;
    dislikeCount: number;
  };
  createdAt: string;
}

/**
 * Subscribes to all appointment tickets for an owned event in real time.
 */
export function subscribeToHostAppointments(
  firestore: Firestore,
  eventId: string,
  callbacks: {
    onUpdate: (appointments: HostAppointmentTicket[]) => void;
    onError: (message: string) => void;
  }
): Unsubscribe {
  let isCancelled = false;
  const ticketsRef = collection(firestore, 'events', eventId, 'tickets');
  const apptQuery = query(ticketsRef, where('type', '==', 'APPOINTMENT'));

  const unsub = onSnapshot(
    apptQuery,
    (snap) => {
      if (isCancelled) return;
      const list: HostAppointmentTicket[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawAttendee = data.attendee as Record<string, unknown> | undefined;
        return {
          id: d.id,
          type: typeof data.type === 'string' ? data.type : 'APPOINTMENT',
          status: typeof data.status === 'string' ? data.status : 'BOOKED',
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : undefined,
          apptData: (data.apptData as AppointmentSlotData) ?? null,
          attendee: rawAttendee
            ? {
                name: typeof rawAttendee.name === 'string' ? rawAttendee.name : undefined,
                phone: typeof rawAttendee.phone === 'string' ? rawAttendee.phone : null,
                email: typeof rawAttendee.email === 'string' ? rawAttendee.email : null,
              }
            : undefined,
          notes: typeof data.notes === 'string' ? data.notes : null,
          intakeResponses: Array.isArray(data.intakeResponses)
            ? (data.intakeResponses as IntakeResponseItem[])
            : undefined,
          createdAt: data.createdAt,
        };
      });
      callbacks.onUpdate(list);
    },
    (err) => {
      if (isCancelled) return;
      callbacks.onError(err?.message || 'Unable to sync appointments.');
    }
  );

  return () => {
    isCancelled = true;
    unsub();
  };
}

/**
 * Subscribes to the host's recent announcements (limit 5) for live reaction metrics.
 */
export function subscribeToHostAnnouncements(
  firestore: Firestore,
  eventId: string,
  callbacks: {
    onUpdate: (items: HostAnnouncementSnapshot[]) => void;
    onError?: (message: string) => void;
  }
): Unsubscribe {
  let isCancelled = false;
  const colRef = collection(firestore, 'events', eventId, 'announcements');
  const q = query(colRef, orderBy('createdAt', 'desc'), limit(5));

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (isCancelled) return;
      const items: HostAnnouncementSnapshot[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const metrics = (data.metrics || {}) as Record<string, unknown>;
        let createdAtStr = new Date().toISOString();
        const rawTs = data.createdAt as { toDate?: () => Date } | Date | string | undefined;
        if (rawTs) {
          if (typeof (rawTs as { toDate?: () => Date }).toDate === 'function') {
            createdAtStr = (rawTs as { toDate: () => Date }).toDate().toISOString();
          } else if (rawTs instanceof Date) {
            createdAtStr = rawTs.toISOString();
          } else if (typeof rawTs === 'string') {
            createdAtStr = rawTs;
          }
        }
        return {
          id: d.id,
          content: String(data.content || data.text || ''),
          metrics: {
            likeCount: Math.max(0, Number(metrics.likeCount) || 0),
            dislikeCount: Math.max(0, Number(metrics.dislikeCount) || 0),
          },
          createdAt: createdAtStr,
        };
      });
      callbacks.onUpdate(items);
    },
    (err) => {
      if (isCancelled) return;
      callbacks.onError?.(err?.message || 'Unable to sync recent announcements.');
    }
  );

  return () => {
    isCancelled = true;
    unsub();
  };
}

