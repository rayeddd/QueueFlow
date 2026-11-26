import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import {
  HostAppointmentsPanel,
  getAllowedHostAppointmentActions,
  sortAndGroupAppointments,
} from '../../mobile/src/components/host/HostAppointmentsPanel';
import {
  HostAnnouncementPanel,
  validateAnnouncementContent,
  MAX_ANNOUNCEMENT_LENGTH,
} from '../../mobile/src/components/host/HostAnnouncementPanel';
import {
  HostFeedbackPanel,
  mergeHostReviews,
} from '../../mobile/src/components/host/HostFeedbackPanel';
import {
  subscribeToHostAppointments,
  subscribeToHostAnnouncements,
  type HostAppointmentTicket,
} from '../../mobile/src/lib/host-queue-subscriptions';
import * as apiModule from '../../mobile/src/lib/api';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) },
}));

const onSnapshotMock = vi.fn();
const collectionMock = vi.fn((_fs, ...segments: string[]) => ({ path: segments.join('/') }));
const queryMock = vi.fn((ref, ...constraints: unknown[]) => ({ ref, constraints }));
const whereMock = vi.fn((field: string, op: string, val: unknown) => ({ field, op, val }));
const orderByMock = vi.fn((field: string, dir: string) => ({ field, dir }));
const limitMock = vi.fn((n: number) => ({ n }));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  collection: (...args: unknown[]) => collectionMock(...(args as [unknown, ...string[]])),
  query: (...args: unknown[]) => queryMock(...(args as [unknown, ...unknown[]])),
  where: (...args: unknown[]) => whereMock(...(args as [string, string, unknown])),
  orderBy: (...args: unknown[]) => orderByMock(...(args as [string, string])),
  limit: (...args: unknown[]) => limitMock(...(args as [number])),
  onSnapshot: (...args: unknown[]) => onSnapshotMock(...args),
}));

describe('R7 — Android Host Appointment Operations, Announcements & Feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. R7-A — Host Appointment Operations', () => {
    it('enforces exact allowed actions per appointment status', () => {
      expect(getAllowedHostAppointmentActions('BOOKED')).toEqual({
        canCheckIn: true,
        canComplete: false,
        canNoShow: true,
        canCancel: true,
      });
      expect(getAllowedHostAppointmentActions('CHECKED_IN')).toEqual({
        canCheckIn: false,
        canComplete: true,
        canNoShow: false,
        canCancel: false,
      });
      for (const terminal of ['COMPLETED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED']) {
        expect(getAllowedHostAppointmentActions(terminal)).toEqual({
          canCheckIn: false,
          canComplete: false,
          canNoShow: false,
          canCancel: false,
        });
      }
    });

    it('sorts appointments chronologically, groups by date, and filters by status & date', () => {
      const list: HostAppointmentTicket[] = [
        {
          id: 'a2',
          type: 'APPOINTMENT',
          status: 'BOOKED',
          apptData: {
            slotId: '1030',
            startTime: '10:30',
            endTime: '11:00',
            displayTime: '10:30 AM – 11:00 AM',
            date: '2026-11-28',
            timezone: 'UTC',
          },
        },
        {
          id: 'a1',
          type: 'APPOINTMENT',
          status: 'CHECKED_IN',
          apptData: {
            slotId: '0900',
            startTime: '09:00',
            endTime: '09:30',
            displayTime: '9:00 AM – 9:30 AM',
            date: '2026-11-27',
            timezone: 'UTC',
          },
        },
        {
          id: 'a0',
          type: 'APPOINTMENT',
          status: 'BOOKED',
          apptData: {
            slotId: '0830',
            startTime: '08:30',
            endTime: '09:00',
            displayTime: '8:30 AM – 9:00 AM',
            date: '2026-11-27',
            timezone: 'UTC',
          },
        },
      ];

      const allGrouped = sortAndGroupAppointments(list, 'ALL', 'ALL');
      expect(Object.keys(allGrouped)).toEqual(['2026-11-27', '2026-11-28']);
      expect(allGrouped['2026-11-27'].map((x) => x.id)).toEqual(['a0', 'a1']);

      const bookedOnly = sortAndGroupAppointments(list, 'BOOKED', '2026-11-27');
      expect(bookedOnly['2026-11-27'].map((x) => x.id)).toEqual(['a0']);
      expect(bookedOnly['2026-11-28']).toBeUndefined();
    });

    it('subscribes to appointments, strips private attendee.userId, forwards errors, and cleans up', () => {
      const unsub = vi.fn();
      let nextCb!: (snap: unknown) => void;
      let errCb!: (err: Error) => void;

      onSnapshotMock.mockImplementation((_q, onNext, onErr) => {
        nextCb = onNext;
        errCb = onErr;
        return unsub;
      });

      const onUpdate = vi.fn();
      const onError = vi.fn();
      const cleanup = subscribeToHostAppointments({} as never, 'evt_appt_1', {
        onUpdate,
        onError,
      });

      nextCb({
        docs: [
          {
            id: 'appt_1',
            data: () => ({
              type: 'APPOINTMENT',
              status: 'BOOKED',
              attendee: { userId: 'secret_uid_123', name: 'Alice', phone: '+15550001' },
            }),
          },
        ],
      });

      expect(onUpdate).toHaveBeenCalledTimes(1);
      const emitted = onUpdate.mock.calls[0][0][0];
      expect(emitted.attendee).toEqual({ name: 'Alice', phone: '+15550001', email: null });
      expect((emitted.attendee as Record<string, unknown>).userId).toBeUndefined();

      errCb(new Error('Permission denied'));
      expect(onError).toHaveBeenCalledWith('Permission denied');

      cleanup();
      expect(unsub).toHaveBeenCalledTimes(1);
      nextCb({ docs: [] });
      expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    it('exposes typed appointment host procedures and renders loading shell', () => {
      expect(typeof apiModule.trpc.tickets.checkInAppointment).toBe('function');
      expect(typeof apiModule.trpc.tickets.completeAppointment).toBe('function');
      expect(typeof apiModule.trpc.tickets.markAppointmentNoShow).toBe('function');
      expect(typeof apiModule.trpc.tickets.cancelAppointment).toBe('function');

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostAppointmentsPanel eventId="evt_appt_1" eventTimezone="UTC" />
        </NavigationProvider>
      );
      expect(markup).toContain('data-testid="host-appointments-loading"');
    });
  });

  describe('2. R7-B — Host Announcements', () => {
    it('validates announcement content length and empty/whitespace input', () => {
      expect(validateAnnouncementContent('')).toContain('cannot be empty');
      expect(validateAnnouncementContent('   \n  ')).toContain('cannot be empty');
      expect(validateAnnouncementContent('a'.repeat(MAX_ANNOUNCEMENT_LENGTH + 1))).toContain('1000');
      expect(validateAnnouncementContent('Queue moving fast!')).toBeNull();
    });

    it('renders announcement composer without unsupported edit/delete actions', () => {
      const markup = renderToStaticMarkup(<HostAnnouncementPanel eventId="evt_1" />);
      expect(markup).toContain('data-testid="host-announcement-panel"');
      expect(markup).toContain('data-testid="host-announcement-input"');
      expect(markup).toContain('data-testid="publish-announcement-btn"');
      expect(markup).toContain('1000 characters left');
      expect(markup).not.toContain('Delete Announcement');
      expect(markup).not.toContain('Edit Announcement');
    });

    it('subscribes to recent announcements and cleans up listener on unmount', () => {
      const unsub = vi.fn();
      let nextCb!: (snap: unknown) => void;
      onSnapshotMock.mockImplementation((_q, onNext) => {
        nextCb = onNext;
        return unsub;
      });

      const onUpdate = vi.fn();
      const cleanup = subscribeToHostAnnouncements({} as never, 'evt_1', { onUpdate });

      nextCb({
        docs: [
          {
            id: 'ann_1',
            data: () => ({
              content: 'Room changed to 204',
              metrics: { likeCount: 3, dislikeCount: 0 },
              createdAt: '2026-11-26T10:00:00.000Z',
            }),
          },
        ],
      });

      expect(onUpdate).toHaveBeenCalledWith([
        {
          id: 'ann_1',
          content: 'Room changed to 204',
          metrics: { likeCount: 3, dislikeCount: 0 },
          createdAt: '2026-11-26T10:00:00.000Z',
        },
      ]);

      cleanup();
      expect(unsub).toHaveBeenCalledTimes(1);
    });

    it('exposes typed announcements.post procedure', () => {
      expect(typeof apiModule.trpc.announcements.post).toBe('function');
    });
  });

  describe('3. R7-C — Host Feedback & Ratings', () => {
    it('deduplicates paginated reviews cleanly across cursors', () => {
      const page1: apiModule.ReviewItem[] = [
        { id: 'r1', score: 5, comment: 'Great!', createdAt: '2026-11-25T10:00:00.000Z' },
        { id: 'r2', score: 4, comment: null, createdAt: '2026-11-24T10:00:00.000Z' },
      ];
      const page2: apiModule.ReviewItem[] = [
        { id: 'r2', score: 4, comment: null, createdAt: '2026-11-24T10:00:00.000Z' },
        { id: 'r3', score: 5, comment: 'Fast queue.', createdAt: '2026-11-23T10:00:00.000Z' },
      ];

      const merged = mergeHostReviews(page1, page2);
      expect(merged.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    });

    it('renders HostFeedbackPanel without exposing private attendee identifiers', () => {
      const markup = renderToStaticMarkup(<HostFeedbackPanel eventId="evt_1" />);
      expect(markup).toContain('data-testid="host-feedback-panel"');
      expect(markup).toContain('Attendee Feedback');
      expect(markup).toContain('data-testid="host-feedback-average"');
      expect(markup).not.toContain('userId');
    });

    it('exposes typed ratings.getSummary and ratings.listReviews procedures', () => {
      expect(typeof apiModule.trpc.ratings.getSummary).toBe('function');
      expect(typeof apiModule.trpc.ratings.listReviews).toBe('function');
    });
  });
});

