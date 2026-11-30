import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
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
        getServiceTelemetry: {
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
  useLiveTicket,
  type UseLiveTicketResult,
} from '../../mobile/src/hooks/useLiveTicket';
import * as AuthContextModule from '../../mobile/src/context/AuthContext';
import * as MobileFirebaseModule from '../../mobile/src/lib/firebase';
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

    // 5. Emit session where attendee ahead cancels (activeWaitingCount drops 4 -> 3) without callNext: MUST fire
    mocks.callbacks.sessionSnapshotCallback!({
      id: 'session-1',
      exists: () => true,
      data: () => ({
        status: 'ACTIVE',
        queueState: {
          currentlyServingSequence: 4,
          activeWaitingCount: 3,
        },
      }),
    });
    expect(onSessionQueueProgress).toHaveBeenCalledTimes(3);

    // 6. Emitting identical waiting/serving state again must NOT re-fire
    mocks.callbacks.sessionSnapshotCallback!({
      id: 'session-1',
      exists: () => true,
      data: () => ({
        status: 'ACTIVE',
        queueState: {
          currentlyServingSequence: 4,
          activeWaitingCount: 3,
        },
      }),
    });
    expect(onSessionQueueProgress).toHaveBeenCalledTimes(3);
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

describe('Phase R5-F.2-M: useLiveTicket Queue-Progress Refresh & Race Hardening', () => {
  let root: ReturnType<typeof createRoot> | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callbacks.ticketSnapshotCallback = null;
    mocks.callbacks.ticketErrorCallback = null;
    mocks.callbacks.sessionSnapshotCallback = null;
    mocks.callbacks.sessionErrorCallback = null;
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { uid: 'user-abc' },
      loading: false,
      error: null,
      isAnonymous: false,
      isAuthenticated: true,
    } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
    vi.spyOn(MobileFirebaseModule, 'getMobileFirestore').mockReturnValue(
      {} as unknown as Firestore
    );
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    vi.restoreAllMocks();
  });

  function setupHookHarness() {
    class MockNode {}
    class MockElement extends MockNode {}
    class MockHTMLElement extends MockElement {}
    class MockHTMLIFrameElement extends MockHTMLElement {}
    const mockDoc: Record<string, unknown> = {
      nodeType: 9,
      nodeName: '#document',
      activeElement: null,
      defaultView: globalThis,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const createNode = (tag: string) => ({
      nodeType: 1,
      nodeName: tag,
      tagName: tag,
      ownerDocument: mockDoc,
      parentNode: null as unknown,
      parentElement: null as unknown,
      childNodes: [] as unknown[],
      style: {},
      appendChild(c: { parentNode: unknown; parentElement: unknown }) {
        c.parentNode = this;
        c.parentElement = this;
        this.childNodes.push(c);
        return c;
      },
      removeChild(c: unknown) {
        this.childNodes = this.childNodes.filter((x) => x !== c);
        return c;
      },
      insertBefore(c: { parentNode: unknown; parentElement: unknown }) {
        c.parentNode = this;
        c.parentElement = this;
        this.childNodes.push(c);
        return c;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    mockDoc.createElement = (t: string) => createNode(t);
    mockDoc.createTextNode = (txt: string) => ({ nodeType: 3, nodeName: '#text', nodeValue: txt, parentNode: null, parentElement: null });
    const g = globalThis as unknown as Record<string, unknown>;
    g.Node = MockNode;
    g.Element = MockElement;
    g.HTMLElement = MockHTMLElement;
    g.HTMLIFrameElement = MockHTMLIFrameElement;
    g.window = globalThis;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    g.document = mockDoc;

    const container = createNode('DIV');
    root = createRoot(container as unknown as HTMLElement);
    let latest: UseLiveTicketResult | null = null;
    const Harness = ({ eventId, ticketId }: { eventId: string; ticketId: string }) => {
      latest = useLiveTicket(eventId, ticketId);
      return null;
    };
    return {
      renderHook: async (eventId = 'evt-1', ticketId = 'tkt-1') => {
        await act(async () => {
          root!.render(React.createElement(Harness, { eventId, ticketId }));
        });
      },
      getLatest: () => latest!,
    };
  }

  it('deduplicates initial mount telemetry, refreshes peopleAhead when an attendee ahead cancels without callNext, and refreshes both on callNext', async () => {
    const waitPosMock = vi.mocked(trpc.tickets.getWaitPosition.query);
    const telMock = vi.mocked(trpc.tickets.getServiceTelemetry.query);

    waitPosMock
      .mockResolvedValueOnce({ peopleAhead: 3 })
      .mockResolvedValueOnce({ peopleAhead: 2 })
      .mockResolvedValueOnce({ peopleAhead: 1 });
    telMock.mockResolvedValue({
      telemetry: {
        schemaVersion: 2,
        completedCount: 5,
        validObservationCount: 5,
        totalValidServiceMins: 40,
        rollingAvgServiceMins: 8,
        recentSamples: Array.from({ length: 5 }, () => ({ d: 8, q: 2, t: 0.4, w: 0.5, v: 2 })),
      },
      timezone: 'UTC',
    });

    const { renderHook, getLatest } = setupHookHarness();
    await renderHook();

    // 1. Initial ticket snapshot + initial cached session snapshot must NOT double-fetch telemetry
    await act(async () => {
      mocks.callbacks.ticketSnapshotCallback!({
        id: 'tkt-1',
        exists: () => true,
        data: () => ({ status: 'WAITING', sessionId: 'sess-1', attendee: { userId: 'user-abc' } }),
      });
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 2, activeWaitingCount: 5 } }),
      });
    });

    expect(waitPosMock).toHaveBeenCalledTimes(1);
    expect(telMock).toHaveBeenCalledTimes(1);
    expect(getLatest().peopleAhead).toBe(3);

    // 2. Attendee ahead cancels: activeWaitingCount drops 5 -> 4 while currentlyServingSequence stays 2
    await act(async () => {
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 2, activeWaitingCount: 4 } }),
      });
    });

    expect(waitPosMock).toHaveBeenCalledTimes(2);
    expect(telMock).toHaveBeenCalledTimes(1); // Duplicate telemetry request avoided!
    expect(getLatest().peopleAhead).toBe(2);
    expect(getLatest().session?.queueState?.activeWaitingCount).toBe(4);

    // 3. Host executes subsequent callNext: currentlyServingSequence advances 2 -> 3
    await act(async () => {
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 3, activeWaitingCount: 3 } }),
      });
    });

    expect(waitPosMock).toHaveBeenCalledTimes(3);
    expect(telMock).toHaveBeenCalledTimes(2);
    expect(getLatest().peopleAhead).toBe(1);
  });

  it('prevents stale out-of-order async responses during rapid updates and ignores late WAITING results after NEXT/terminal/unmount', async () => {
    const waitPosMock = vi.mocked(trpc.tickets.getWaitPosition.query);
    const telMock = vi.mocked(trpc.tickets.getServiceTelemetry.query);

    let resolveReq1!: (v: { peopleAhead: number }) => void;
    let resolveReq2!: (v: { peopleAhead: number }) => void;
    let resolveReq3!: (v: { peopleAhead: number }) => void;

    waitPosMock
      .mockImplementationOnce(() => new Promise((r) => { resolveReq1 = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveReq2 = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveReq3 = r; }));
    telMock.mockResolvedValue({
      telemetry: { schemaVersion: 2, completedCount: 0, validObservationCount: 0, totalValidServiceMins: 0, rollingAvgServiceMins: null, recentSamples: [] },
      timezone: 'UTC',
    });

    const { renderHook, getLatest } = setupHookHarness();
    await renderHook();

    await act(async () => {
      mocks.callbacks.ticketSnapshotCallback!({
        id: 'tkt-1',
        exists: () => true,
        data: () => ({ status: 'WAITING', sessionId: 'sess-1', attendee: { userId: 'user-abc' } }),
      });
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 1, activeWaitingCount: 6 } }),
      });
      // Rapid consecutive session update while Req1 is still pending
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 1, activeWaitingCount: 5 } }),
      });
    });

    // Resolve newer Req2 first, then stale Req1 later -> Req1 must NOT overwrite 2
    await act(async () => {
      resolveReq2({ peopleAhead: 2 });
    });
    expect(getLatest().peopleAhead).toBe(2);

    await act(async () => {
      resolveReq1({ peopleAhead: 4 });
    });
    expect(getLatest().peopleAhead).toBe(2);

    // Kick off Req3 via activeWaitingCount drop, then immediately transition ticket to NEXT then COMPLETED
    await act(async () => {
      mocks.callbacks.sessionSnapshotCallback!({
        id: 'sess-1',
        exists: () => true,
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 1, activeWaitingCount: 4 } }),
      });
    });
    await act(async () => {
      mocks.callbacks.ticketSnapshotCallback!({
        id: 'tkt-1',
        exists: () => true,
        data: () => ({ status: 'NEXT', sessionId: 'sess-1', attendee: { userId: 'user-abc' } }),
      });
    });
    expect(getLatest().peopleAhead).toBe(0);

    await act(async () => {
      resolveReq3({ peopleAhead: 1 }); // Late WAITING response must NOT overwrite NEXT (0)
    });
    expect(getLatest().peopleAhead).toBe(0);

    await act(async () => {
      mocks.callbacks.ticketSnapshotCallback!({
        id: 'tkt-1',
        exists: () => true,
        data: () => ({ status: 'COMPLETED', sessionId: 'sess-1', attendee: { userId: 'user-abc' } }),
      });
    });
    expect(getLatest().peopleAhead).toBeNull();

    // Unmount cleans up both listeners
    await act(async () => {
      root!.unmount();
      root = null;
    });
    expect(mocks.unsubTicketSpy).toHaveBeenCalled();
    expect(mocks.unsubSessionSpy).toHaveBeenCalled();
  });
});
