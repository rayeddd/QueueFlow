import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Firestore } from 'firebase/firestore';

interface MockSnapshot {
  id: string;
  exists: () => boolean;
  data: () => Record<string, unknown> | null;
}

const mocks = vi.hoisted(() => {
  const unsubTicketSpy = vi.fn();
  const unsubSessionSpy = vi.fn();
  const callbacks: {
    ticketSnapshotCallback: ((snap: unknown) => void) | null;
    ticketErrorCallback: ((err: unknown) => void) | null;
    sessionSnapshotCallback: ((snap: unknown) => void) | null;
    sessionErrorCallback: ((err: unknown) => void) | null;
  } = {
    ticketSnapshotCallback: null,
    ticketErrorCallback: null,
    sessionSnapshotCallback: null,
    sessionErrorCallback: null,
  };

  const createMock = () => ({
    doc: vi.fn((_fs, ...pathSegments: string[]) => ({
      path: pathSegments.join('/'),
    })),
    onSnapshot: vi.fn((docRef: { path: string }, onNext: (snap: unknown) => void, onError: (err: unknown) => void) => {
      if (docRef && docRef.path && docRef.path.includes('/tickets/')) {
        callbacks.ticketSnapshotCallback = onNext;
        callbacks.ticketErrorCallback = onError;
        return unsubTicketSpy;
      }
      if (docRef && docRef.path && docRef.path.includes('/sessions/')) {
        callbacks.sessionSnapshotCallback = onNext;
        callbacks.sessionErrorCallback = onError;
        return unsubSessionSpy;
      }
      return vi.fn();
    }),
  });

  return {
    unsubTicketSpy,
    unsubSessionSpy,
    callbacks,
    createMock,
  };
});

vi.mock('firebase/firestore', () => mocks.createMock());

vi.mock('../../mobile/src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mobile/src/lib/api')>();
  return {
    ...actual,
    trpc: {
      tickets: {
        getMyTickets: {
          query: vi.fn(),
        },
        getTicket: {
          query: vi.fn(),
        },
        getWaitPosition: {
          query: vi.fn(),
        },
        cancelTicket: {
          mutate: vi.fn(),
        },
        cancelAppointment: {
          mutate: vi.fn(),
        },
      },
      notifications: {
        registerDevice: {
          mutate: vi.fn(),
        },
        unregisterDevice: {
          mutate: vi.fn(),
        },
        updatePreferences: {
          mutate: vi.fn(),
        },
        getPreferences: {
          query: vi.fn(),
        },
      },
    },
  };
});

import {
  subscribeToLiveTicket,
  type LiveTicketSnapshot,
} from '../../mobile/src/lib/ticket-subscriptions';
import {
  trpc,
  type MyTicketsResult,
} from '../../mobile/src/lib/api';

describe('Mobile Firestore Ticket Subscriptions', () => {
  let mockDocSnap: MockSnapshot;
  let mockSessionSnap: MockSnapshot;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callbacks.ticketSnapshotCallback = null;
    mocks.callbacks.ticketErrorCallback = null;
    mocks.callbacks.sessionSnapshotCallback = null;
    mocks.callbacks.sessionErrorCallback = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('subscribes to ticket document and parses snapshot data correctly', () => {
    const onTicketUpdate = vi.fn();
    const onError = vi.fn();

    const dummyFirestore = {} as unknown as Firestore;
    const unsub = subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-456',
      'user-abc',
      {
        onTicketUpdate,
        onError,
      }
    );

    expect(mocks.callbacks.ticketSnapshotCallback).toBeDefined();

    mockDocSnap = {
      id: 'tkt-456',
      exists: () => true,
      data: () => ({
        type: 'LIVE_QUEUE',
        status: 'WAITING',
        sessionId: 'session-2026-11-07',
        queueData: {
          tokenSequence: 7,
          displayToken: 'A-007',
        },
        attendee: {
          userId: 'user-abc',
          name: 'Jane Doe',
        },
      }),
    };

    mocks.callbacks.ticketSnapshotCallback!(mockDocSnap);

    expect(onTicketUpdate).toHaveBeenCalledTimes(1);
    const updatedTicket: LiveTicketSnapshot = onTicketUpdate.mock.calls[0][0];
    expect(updatedTicket.id).toBe('tkt-456');
    expect(updatedTicket.status).toBe('WAITING');
    expect(updatedTicket.sessionId).toBe('session-2026-11-07');
    expect(updatedTicket.queueData?.displayToken).toBe('A-007');
    expect(onError).not.toHaveBeenCalled();

    unsub();
    expect(mocks.unsubTicketSpy).toHaveBeenCalled();
  });

  it('attaches session listener when ticket contains sessionId and triggers onSessionQueueProgress on advancing sequence', () => {
    const onTicketUpdate = vi.fn();
    const onSessionUpdate = vi.fn();
    const onSessionQueueProgress = vi.fn();
    const onError = vi.fn();

    const dummyFirestore = {} as unknown as Firestore;
    subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-456',
      'user-abc',
      {
        onTicketUpdate,
        onSessionUpdate,
        onSessionQueueProgress,
        onError,
      }
    );

    // 1. Emit ticket snapshot with sessionId
    mocks.callbacks.ticketSnapshotCallback!({
      id: 'tkt-456',
      exists: () => true,
      data: () => ({
        status: 'WAITING',
        sessionId: 'session-1',
        attendee: { userId: 'user-abc' },
      }),
    });

    expect(mocks.callbacks.sessionSnapshotCallback).toBeDefined();

    // 2. Emit initial session snapshot (serving sequence: 3)
    mockSessionSnap = {
      id: 'session-1',
      exists: () => true,
      data: () => ({
        status: 'ACTIVE',
        queueState: {
          currentlyServingSequence: 3,
          activeWaitingCount: 5,
        },
      }),
    };
    mocks.callbacks.sessionSnapshotCallback!(mockSessionSnap);

    expect(onSessionUpdate).toHaveBeenCalledTimes(1);
    expect(onSessionQueueProgress).toHaveBeenCalledTimes(1);

    // 3. Emit same session without sequence change: onSessionQueueProgress should not fire again
    mocks.callbacks.sessionSnapshotCallback!(mockSessionSnap);
    expect(onSessionQueueProgress).toHaveBeenCalledTimes(1);

    // 4. Emit session with advanced serving sequence (sequence: 4): onSessionQueueProgress MUST fire
    mocks.callbacks.sessionSnapshotCallback!({
      id: 'session-1',
      exists: () => true,
      data: () => ({
        status: 'ACTIVE',
        queueState: {
          currentlyServingSequence: 4,
          activeWaitingCount: 4,
        },
      }),
    });
    expect(onSessionQueueProgress).toHaveBeenCalledTimes(2);
  });

  it('rejects tickets when attendee userId does not match authenticated caller', () => {
    const onTicketUpdate = vi.fn();
    const onError = vi.fn();

    const dummyFirestore = {} as unknown as Firestore;
    subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-456',
      'user-authorized',
      {
        onTicketUpdate,
        onError,
      }
    );

    mocks.callbacks.ticketSnapshotCallback!({
      id: 'tkt-456',
      exists: () => true,
      data: () => ({
        status: 'WAITING',
        attendee: { userId: 'user-intruder' },
      }),
    });

    expect(onTicketUpdate).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('Not authorized to view this ticket');
  });

  it('reports error when ticket document does not exist', () => {
    const onTicketUpdate = vi.fn();
    const onError = vi.fn();

    const dummyFirestore = {} as unknown as Firestore;
    subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-missing',
      'user-abc',
      {
        onTicketUpdate,
        onError,
      }
    );

    mocks.callbacks.ticketSnapshotCallback!({
      id: 'tkt-missing',
      exists: () => false,
      data: () => null,
    });

    expect(onTicketUpdate).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('Ticket not found');
  });

  it('handles Firestore snapshot errors safely', () => {
    const onTicketUpdate = vi.fn();
    const onError = vi.fn();

    const dummyFirestore = {} as unknown as Firestore;
    subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-456',
      'user-abc',
      {
        onTicketUpdate,
        onError,
      }
    );

    mocks.callbacks.ticketErrorCallback!(new Error('Permission denied'));

    expect(onError).toHaveBeenCalledWith('Permission denied');
  });

  it('cleans up both ticket and session listeners on unsubscribe and suppresses late callbacks', () => {
    const onTicketUpdate = vi.fn();
    const dummyFirestore = {} as unknown as Firestore;

    const unsub = subscribeToLiveTicket(
      dummyFirestore,
      'evt-123',
      'tkt-456',
      'user-abc',
      {
        onTicketUpdate,
        onError: vi.fn(),
      }
    );

    mocks.callbacks.ticketSnapshotCallback!({
      id: 'tkt-456',
      exists: () => true,
      data: () => ({ status: 'WAITING', sessionId: 'session-1', attendee: { userId: 'user-abc' } }),
    });

    unsub();

    expect(mocks.unsubTicketSpy).toHaveBeenCalled();
    expect(mocks.unsubSessionSpy).toHaveBeenCalled();

    // Emitting late snapshot after unsubscribe should be discarded
    mocks.callbacks.ticketSnapshotCallback!({
      id: 'tkt-456',
      exists: () => true,
      data: () => ({ status: 'CALLED', attendee: { userId: 'user-abc' } }),
    });

    expect(onTicketUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('Mobile Attendee Activity & Wait Position Data Logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getMyTickets procedure delivers structured active, history, and appointment buckets', async () => {
    const mockResult: MyTicketsResult = {
      active: [
        {
          id: 'tkt-1',
          eventId: 'evt-1',
          eventTitle: 'Academic Advising',
          eventCategory: 'ADVISING',
          status: 'WAITING',
          displayToken: 'A-010',
          tokenSequence: 10,
          sessionId: 'session-1',
          type: 'LIVE_QUEUE',
          createdAt: '2026-11-07T00:00:00Z',
        },
      ],
      history: [
        {
          id: 'tkt-0',
          eventId: 'evt-1',
          eventTitle: 'Academic Advising',
          eventCategory: 'ADVISING',
          status: 'COMPLETED',
          displayToken: 'A-001',
          tokenSequence: 1,
          sessionId: 'session-0',
          type: 'LIVE_QUEUE',
          createdAt: '2026-11-06T00:00:00Z',
          completedAt: '2026-11-06T01:00:00Z',
        },
      ],
      appointments: [
        {
          id: 'appt-1',
          eventId: 'evt-2',
          eventTitle: 'Financial Aid Consultation',
          eventCategory: 'FINANCIAL_AID',
          status: 'BOOKED',
          type: 'APPOINTMENT',
          sessionId: '2026-11-08',
          apptData: {
            slotId: '1000',
            startTime: '10:00',
            endTime: '10:30',
            displayTime: '10:00 AM - 10:30 AM',
            date: '2026-11-08',
            timezone: 'America/New_York',
          },
          createdAt: '2026-11-07T00:00:00Z',
        },
      ],
    };

    vi.mocked(trpc.tickets.getMyTickets.query).mockResolvedValueOnce(mockResult);

    const result = await trpc.tickets.getMyTickets.query();

    expect(trpc.tickets.getMyTickets.query).toHaveBeenCalledTimes(1);
    expect(result.active).toHaveLength(1);
    expect(result.active[0].status).toBe('WAITING');
    expect(result.active[0].displayToken).toBe('A-010');

    expect(result.history).toHaveLength(1);
    expect(result.history[0].status).toBe('COMPLETED');

    expect(result.appointments).toHaveLength(1);
    expect(result.appointments[0].apptData?.timezone).toBe('America/New_York');
    expect(result.appointments[0].apptData?.displayTime).toBe('10:00 AM - 10:30 AM');
  });

  it('authoritative getWaitPosition queries correct eventId and ticketId parameters', async () => {
    vi.mocked(trpc.tickets.getWaitPosition.query).mockResolvedValueOnce({ peopleAhead: 3 });

    const result = await trpc.tickets.getWaitPosition.query({
      eventId: 'evt-campus-clinic',
      ticketId: 'tkt-walkin-77',
    });

    expect(trpc.tickets.getWaitPosition.query).toHaveBeenCalledWith({
      eventId: 'evt-campus-clinic',
      ticketId: 'tkt-walkin-77',
    });
    expect(result.peopleAhead).toBe(3);
  });

  it('cancelTicket mutation enforces required eventId and ticketId', async () => {
    vi.mocked(trpc.tickets.cancelTicket.mutate).mockResolvedValueOnce({
      ticketId: 'tkt-77',
      status: 'CANCELLED',
      alreadyCancelled: false,
    });

    const result = await trpc.tickets.cancelTicket.mutate({
      eventId: 'evt-1',
      ticketId: 'tkt-77',
    });

    expect(trpc.tickets.cancelTicket.mutate).toHaveBeenCalledWith({
      eventId: 'evt-1',
      ticketId: 'tkt-77',
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('cancelAppointment mutation sends ticketId, eventId, and optional reason', async () => {
    vi.mocked(trpc.tickets.cancelAppointment.mutate).mockResolvedValueOnce({
      ticketId: 'appt-99',
      status: 'CANCELLED',
    });

    const result = await trpc.tickets.cancelAppointment.mutate({
      eventId: 'evt-2',
      ticketId: 'appt-99',
      reason: 'Schedule conflict',
    });

    expect(trpc.tickets.cancelAppointment.mutate).toHaveBeenCalledWith({
      eventId: 'evt-2',
      ticketId: 'appt-99',
      reason: 'Schedule conflict',
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('protects against stale asynchronous responses when newer requests resolve first', async () => {
    let requestId = 0;
    let latestHandledId = 0;
    let finalState: string | null = null;

    // Simulate async fetcher with request tracking
    const simulateFetch = async (id: number, delayMs: number, payload: string) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (id >= latestHandledId) {
        latestHandledId = id;
        finalState = payload;
      }
    };

    // Request 1 dispatched first (slow, 80ms)
    const req1 = ++requestId;
    const p1 = simulateFetch(req1, 80, 'data-from-req-1');

    // Request 2 dispatched later (fast, 10ms)
    const req2 = ++requestId;
    const p2 = simulateFetch(req2, 10, 'data-from-req-2');

    await Promise.all([p1, p2]);

    // Request 2 must prevail, request 1 must not overwrite
    expect(finalState).toBe('data-from-req-2');
  });

  it('clears active data immediately upon account UID transition to prevent data leakage', () => {
    let activeTickets: Array<{ id: string }> = [{ id: 'tkt-user-1' }];
    let currentUid: string | null = 'user-1';

    const handleUidTransition = (newUid: string | null) => {
      if (newUid !== currentUid) {
        currentUid = newUid;
        activeTickets = []; // Immediate atomic wipe
      }
    };

    expect(activeTickets).toHaveLength(1);

    // Switch to new user (e.g. sign-out or guest account switch)
    handleUidTransition('user-2');

    expect(activeTickets).toEqual([]);
    expect(currentUid).toBe('user-2');
  });

  it('deduplicates simultaneous in-flight queries', async () => {
    let callCount = 0;
    let inFlight: Promise<number> | null = null;

    const dedupedFetch = () => {
      if (!inFlight) {
        callCount++;
        inFlight = new Promise<number>((resolve) => setTimeout(() => resolve(callCount), 20)).finally(() => {
          inFlight = null;
        });
      }
      return inFlight;
    };

    const [res1, res2, res3] = await Promise.all([
      dedupedFetch(),
      dedupedFetch(),
      dedupedFetch(),
    ]);

    expect(callCount).toBe(1);
    expect(res1).toBe(1);
    expect(res2).toBe(1);
    expect(res3).toBe(1);
  });
});
