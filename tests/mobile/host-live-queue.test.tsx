import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NavigationProvider,
  transitionPushRoute,
  transitionBack,
  transitionTab,
  createEmptyTabStacks,
  type NavigationState,
} from '../../mobile/src/context/NavigationContext';
import {
  HostDashboardScreen,
  formatHostQueueActionError,
} from '../../mobile/src/screens/HostDashboardScreen';
import {
  getSessionDateId,
  resolveCurrentCalledTicket,
  subscribeToHostLiveQueue,
  type HostQueueTicket,
} from '../../mobile/src/lib/host-queue-subscriptions';
import * as apiModule from '../../mobile/src/lib/api';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) },
}));

const onSnapshotMock = vi.fn();
const docMock = vi.fn((_fs, ...segments: string[]) => ({ path: segments.join('/') }));
const collectionMock = vi.fn((_fs, ...segments: string[]) => ({ path: segments.join('/') }));
const queryMock = vi.fn((ref, ...constraints: unknown[]) => ({ ref, constraints }));
const whereMock = vi.fn((field: string, op: string, val: unknown) => ({ field, op, val }));
const orderByMock = vi.fn((field: string, dir: string) => ({ field, dir }));

vi.mock('firebase/firestore', () => ({
  doc: (...args: unknown[]) => docMock(...(args as [unknown, ...string[]])),
  collection: (...args: unknown[]) => collectionMock(...(args as [unknown, ...string[]])),
  query: (...args: unknown[]) => queryMock(...(args as [unknown, ...unknown[]])),
  where: (...args: unknown[]) => whereMock(...(args as [string, string, unknown])),
  orderBy: (...args: unknown[]) => orderByMock(...(args as [string, string])),
  onSnapshot: (...args: unknown[]) => onSnapshotMock(...args),
}));

describe('R6 — Android Host Live Queue Operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Session Date & Current Serving Ticket Resolution', () => {
    it('computes YYYY-MM-DD session ID in the event timezone', () => {
      // 2026-11-26T22:00:00Z is already 2026-11-27 in Asia/Dhaka (+06:00)
      const now = new Date('2026-11-26T22:00:00.000Z');
      expect(getSessionDateId('UTC', now)).toBe('2026-11-26');
      expect(getSessionDateId('Asia/Dhaka', now)).toBe('2026-11-27');
    });

    it('resolves currently serving ticket from session.queueState.currentlyServingSequence', () => {
      const called: HostQueueTicket[] = [
        { id: 't1', status: 'CALLED', queueData: { tokenSequence: 1, displayToken: 'A-001' } },
        { id: 't2', status: 'CALLED', queueData: { tokenSequence: 2, displayToken: 'A-002' } },
      ];

      expect(
        resolveCurrentCalledTicket(
          { id: '2026-11-26', status: 'ACTIVE', queueState: { currentlyServingSequence: 2 } },
          called
        )?.id
      ).toBe('t2');

      expect(
        resolveCurrentCalledTicket(
          { id: '2026-11-26', status: 'ACTIVE', queueState: { currentlyServingSequence: 0 } },
          called
        )
      ).toBeNull();

      expect(resolveCurrentCalledTicket(null, called)).toBeNull();
    });
  });

  describe('2. Real-time Host Live Queue Subscriptions & Cleanup', () => {
    it('subscribes to session, waiting queue, and called tickets, sorts queue order, and cleans up all 3 listeners', () => {
      const unsubSession = vi.fn();
      const unsubWaiting = vi.fn();
      const unsubCalled = vi.fn();

      const callbacksByCall: Array<{
        next: (snap: unknown) => void;
        error: (err: Error) => void;
      }> = [];

      onSnapshotMock.mockImplementation((_target, onNext, onErr) => {
        callbacksByCall.push({ next: onNext, error: onErr });
        if (callbacksByCall.length === 1) return unsubSession;
        if (callbacksByCall.length === 2) return unsubWaiting;
        return unsubCalled;
      });

      const onSessionUpdate = vi.fn();
      const onWaitingUpdate = vi.fn();
      const onCalledUpdate = vi.fn();
      const onError = vi.fn();

      const unsubscribe = subscribeToHostLiveQueue(
        {} as never,
        'evt_live_1',
        '2026-11-26',
        { onSessionUpdate, onWaitingUpdate, onCalledUpdate, onError }
      );

      expect(onSnapshotMock).toHaveBeenCalledTimes(3);

      // Emit session snapshot
      callbacksByCall[0].next({
        exists: () => true,
        id: '2026-11-26',
        data: () => ({ status: 'ACTIVE', queueState: { currentlyServingSequence: 1, activeWaitingCount: 2 } }),
      });
      expect(onSessionUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: '2026-11-26', status: 'ACTIVE' })
      );

      // Emit out-of-order waiting docs; subscription must sort ascending by tokenSequence
      callbacksByCall[1].next({
        docs: [
          {
            id: 't_5',
            data: () => ({ status: 'WAITING', queueData: { tokenSequence: 5, displayToken: 'A-005' } }),
          },
          {
            id: 't_2',
            data: () => ({ status: 'WAITING', queueData: { tokenSequence: 2, displayToken: 'A-002' } }),
          },
        ],
      });
      expect(onWaitingUpdate).toHaveBeenCalledWith([
        expect.objectContaining({ id: 't_2' }),
        expect.objectContaining({ id: 't_5' }),
      ]);

      // Emit called docs
      callbacksByCall[2].next({
        docs: [
          {
            id: 't_1',
            data: () => ({ status: 'CALLED', queueData: { tokenSequence: 1, displayToken: 'A-001' } }),
          },
        ],
      });
      expect(onCalledUpdate).toHaveBeenCalledWith([expect.objectContaining({ id: 't_1' })]);

      // Emit subscription error
      callbacksByCall[1].error(new Error('Permission denied'));
      expect(onError).toHaveBeenCalledWith('Permission denied');

      // Unsubscribe cleans up all 3 listeners and ignores subsequent snapshots
      unsubscribe();
      expect(unsubSession).toHaveBeenCalledTimes(1);
      expect(unsubWaiting).toHaveBeenCalledTimes(1);
      expect(unsubCalled).toHaveBeenCalledTimes(1);

      callbacksByCall[0].next({ exists: () => false });
      expect(onSessionUpdate).toHaveBeenCalledTimes(1);
    });
  });

  describe('3. Dashboard Shell, Error Handling & Procedures', () => {
    it('renders loading shell cleanly with Back navigation and no raw UIDs', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostDashboardScreen eventId="evt_live_1" />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="host-dashboard-loading"');
      expect(markup).toContain('Loading live queue dashboard');
      expect(markup).toContain('From Host Hub');
      expect(markup).toContain('min-h-[48px]');
    });

    it('formats network, authorization, and backend errors safely', () => {
      expect(formatHostQueueActionError(new Error('Failed to fetch'))).toContain('Network connection error');
      expect(formatHostQueueActionError(new Error('Not authorized to manage this event'))).toContain(
        'not authorized'
      );
      expect(formatHostQueueActionError(new Error('Session is already PAUSED.'))).toContain(
        'already PAUSED'
      );
    });

    it('exposes typed session lifecycle and queue ticket procedures on MobileTRPCClient', () => {
      expect(typeof apiModule.trpc.tickets.startSession).toBe('function');
      expect(typeof apiModule.trpc.tickets.pauseSession).toBe('function');
      expect(typeof apiModule.trpc.tickets.resumeSession).toBe('function');
      expect(typeof apiModule.trpc.tickets.endSession).toBe('function');
      expect(typeof apiModule.trpc.tickets.callNext).toBe('function');
      expect(typeof apiModule.trpc.tickets.completeTicket).toBe('function');
      expect(typeof apiModule.trpc.tickets.skipTicket).toBe('function');
      expect(typeof apiModule.trpc.tickets.markNoShowTicket).toBe('function');
      expect(typeof apiModule.trpc.tickets.cancelTicket).toBe('function');
    });
  });

  describe('4. Navigation & Back Stack Preservation', () => {
    it('preserves host-dashboard -> host-edit-event -> Back and independent explore tab stack', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt_public_1' });
      state = transitionTab(state, 'host');
      state = transitionPushRoute(state, { name: 'host-dashboard', eventId: 'evt_live_1' });
      state = transitionPushRoute(state, { name: 'host-edit-event', eventId: 'evt_live_1' });

      state = transitionBack(state).nextState;
      expect(state.tabStacks?.host).toEqual([{ name: 'host-dashboard', eventId: 'evt_live_1' }]);

      state = transitionTab(state, 'explore');
      expect(state.tabStacks?.explore).toEqual([{ name: 'event-detail', eventId: 'evt_public_1' }]);

      state = transitionTab(state, 'host');
      state = transitionBack(state).nextState;
      expect(state.tabStacks?.host).toEqual([]);
    });
  });
});

