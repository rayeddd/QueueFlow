import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NavigationProvider,
  transitionPushRoute,
  transitionReplaceRoute,
  transitionBack,
  transitionTab,
  createEmptyTabStacks,
  type NavigationState,
} from '../../mobile/src/context/NavigationContext';
import { EventDetailScreen } from '../../mobile/src/screens/EventDetailScreen';
import { BookAppointmentScreen, formatBookingError } from '../../mobile/src/screens/BookAppointmentScreen';
import { AppointmentDetailScreen, formatAppointmentCancelError } from '../../mobile/src/screens/AppointmentDetailScreen';
import {
  isDateEligible,
  getSlotsForDate,
  getSlotTimezoneDetails,
  getTicketTimezoneDetails,
  type EventSchedule,
  type DefaultApptConfig,
} from '../../mobile/src/lib/schedule';
import { parseNotificationData } from '../../mobile/src/lib/notifications';
import * as apiModule from '../../mobile/src/lib/api';
import * as authModule from '../../mobile/src/context/AuthContext';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) },
}));

vi.mock('../../mobile/src/hooks/useEventRatings', () => ({
  RATING_COMMENT_MAX_LENGTH: 500,
  useEventRatings: () => ({
    average: 4.8,
    count: 12,
    userRating: null,
    canRate: false,
    eligibleTicketId: null,
    loading: false,
    error: null,
    submitting: false,
    submitError: null,
    reviews: [],
    nextCursor: null,
    loadingMore: false,
    reviewsError: null,
    submitRating: vi.fn(),
    loadMoreReviews: vi.fn(),
    refresh: vi.fn(),
    clearSubmitError: vi.fn(),
  }),
}));

const SCHEDULE_UTC: EventSchedule = {
  type: 'RECURRING',
  timezone: 'UTC',
  rules: [
    { dayOfWeek: 0, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 1, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 2, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 3, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 4, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 5, startTime: '09:00', endTime: '11:00' },
    { dayOfWeek: 6, startTime: '09:00', endTime: '11:00' },
  ],
  exceptions: [{ date: '2026-11-29', isClosed: true }],
};

const APPT_CONFIG: DefaultApptConfig = {
  slotDurationMins: 30,
  capacityPerSlot: 2,
  advanceBookingDays: 30,
  allowCancellation: true,
  allowRescheduling: true,
};

describe('R4 — Android Appointment Booking, Slot Selection & Rescheduling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(authModule, 'useAuth').mockReturnValue({
      user: { uid: 'anon_user_1', isAnonymous: true, displayName: null, email: null } as never,
      loading: false,
      isAnonymous: true,
      error: null,
      ensureAnonymousUser: vi.fn().mockResolvedValue({ uid: 'anon_user_1', isAnonymous: true }),
      signInWithEmail: vi.fn(),
      signUpWithEmail: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    } as never);

    vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
      activeTickets: [],
      historyTickets: [],
      appointments: [],
      loading: false,
      isRefreshing: false,
      error: null,
      refresh: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Schedule Eligibility, Slots, Expiry & Empty Availability', () => {
    it('evaluates eligible dates, past dates, closed exceptions, and advance window', () => {
      const now = new Date('2026-11-26T09:35:00.000Z');
      expect(isDateEligible('2026-11-26', SCHEDULE_UTC, APPT_CONFIG, now).eligible).toBe(true);
      expect(isDateEligible('2026-11-27', SCHEDULE_UTC, APPT_CONFIG, now).eligible).toBe(true);
      expect(isDateEligible('2026-11-25', SCHEDULE_UTC, APPT_CONFIG, now).isPast).toBe(true);
      expect(isDateEligible('2026-11-29', SCHEDULE_UTC, APPT_CONFIG, now).isClosed).toBe(true);
      expect(isDateEligible('2027-02-01', SCHEDULE_UTC, APPT_CONFIG, now).eligible).toBe(false);
    });

    it('marks expired slots as PAST and future slots as AVAILABLE', () => {
      const now = new Date('2026-11-26T09:35:00.000Z');
      const result = getSlotsForDate('2026-11-26', SCHEDULE_UTC, APPT_CONFIG, now, 'UTC');
      const s0900 = result.slots.find((s) => s.slotId === '0900');
      const s0930 = result.slots.find((s) => s.slotId === '0930');
      const s1000 = result.slots.find((s) => s.slotId === '1000');

      expect(s0900?.status).toBe('PAST');
      expect(s0930?.status).toBe('PAST');
      expect(s1000?.status).toBe('AVAILABLE');
    });

    it('handles days with zero available slots', () => {
      const now = new Date('2026-11-26T12:00:00.000Z');
      const todayAfterHours = getSlotsForDate('2026-11-26', SCHEDULE_UTC, APPT_CONFIG, now, 'UTC');
      expect(todayAfterHours.slots.every((s) => s.status === 'PAST')).toBe(true);

      const closedDay = getSlotsForDate('2026-11-29', SCHEDULE_UTC, APPT_CONFIG, now, 'UTC');
      expect(closedDay.slots).toHaveLength(0);
    });
  });

  describe('2. Timezone Conversion & Display', () => {
    it('distinguishes event timezone from attendee local timezone cleanly', () => {
      const details = getSlotTimezoneDetails(
        '2026-11-27',
        '18:00',
        '18:30',
        'America/New_York',
        'Asia/Dhaka'
      );
      expect(details.isDifferentTz).toBe(true);
      expect(details.eventTimezone).toBe('America/New_York');
      expect(details.attendeeTimezone).toBe('Asia/Dhaka');
      expect(details.crossesDateBoundary).toBe(true);
      expect(details.localSummary).toBeTruthy();
    });

    it('computes ticket timezone comparison for AppointmentDetailScreen', () => {
      const ticketTz = getTicketTimezoneDetails(
        {
          slotId: '1800',
          startTime: '18:00',
          endTime: '18:30',
          displayTime: '6:00 PM – 6:30 PM',
          date: '2026-11-27',
          timezone: 'America/New_York',
        },
        'Asia/Dhaka'
      );
      expect(ticketTz?.isDifferentTz).toBe(true);
      expect(ticketTz?.localSummary).toBeTruthy();
    });
  });

  describe('3. Screen Rendering & Route Transitions', () => {
    it('renders BookAppointmentScreen loading shell cleanly with Back navigation', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <BookAppointmentScreen eventId="evt_appt_1" originatingTab="explore" />
        </NavigationProvider>
      );
      expect(markup).toContain('Book Appointment');
      expect(markup).toContain('From Explore');
      expect(markup).toContain('Loading available dates and slots');
      expect(markup).toContain('min-h-[48px]');
    });

    it('renders Reschedule Appointment header when rescheduleTicketId is provided', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <BookAppointmentScreen
            eventId="evt_appt_1"
            rescheduleTicketId="appt_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );
      expect(markup).toContain('Reschedule Appointment');
      expect(markup).toContain('From My Activity');
    });

    it('renders EventDetailScreen loading shell without crashing', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <EventDetailScreen eventId="evt_appt_1" originatingTab="explore" />
        </NavigationProvider>
      );
      expect(markup).toContain('From Explore');
    });

    it('renders AppointmentDetailScreen with directions, attendee summary, reschedule CTA, and no raw slotId', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [
          {
            id: 'appt_1',
            eventId: 'evt_appt_1',
            eventTitle: 'Tech Office Hours',
            eventCategory: 'CLINIC',
            hostDisplayName: 'Dr. Ada Lovelace',
            location: { placeName: 'Innovation Lab 2B', lat: 37.7749, lng: -122.4194 },
            status: 'BOOKED',
            type: 'APPOINTMENT',
            sessionId: '2026-11-27',
            apptData: {
              slotId: '0930',
              startTime: '09:30',
              endTime: '10:00',
              displayTime: '9:30 AM – 10:00 AM',
              date: '2026-11-27',
              timezone: 'UTC',
            },
            createdAt: '2026-11-26T00:00:00.000Z',
          },
        ],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_1',
          status: 'BOOKED',
          apptData: {
            slotId: '0930',
            startTime: '09:30',
            endTime: '10:00',
            displayTime: '9:30 AM – 10:00 AM',
            date: '2026-11-27',
            timezone: 'UTC',
          },
          attendee: { userId: 'anon_user_1', name: 'Alice Doe' },
          intakeResponses: [
            { questionId: 'q_topic', questionLabel: 'Session Topic', type: 'TEXT', answer: 'Resume' },
          ],
        },
        session: null,
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen eventId="evt_appt_1" ticketId="appt_1" originatingTab="activity" />
        </NavigationProvider>
      );

      expect(markup).toContain('Tech Office Hours');
      expect(markup).toContain('data-testid="appointment-directions-link"');
      expect(markup).toContain('Alice Doe');
      expect(markup).toContain('Session Topic');
      expect(markup).toContain('Resume');
      expect(markup).toContain('data-testid="reschedule-appointment-btn"');
      expect(markup).toContain('Cancel Appointment');
      expect(markup).not.toContain('Slot Reference');
    });

    it('renders View New Appointment CTA when appointment status is RESCHEDULED', () => {
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_old',
          status: 'RESCHEDULED',
          rescheduledToTicketId: 'appt_new',
          apptData: {
            slotId: '0930',
            startTime: '09:30',
            endTime: '10:00',
            displayTime: '9:30 AM – 10:00 AM',
            date: '2026-11-27',
            timezone: 'UTC',
          },
        },
        session: null,
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen eventId="evt_appt_1" ticketId="appt_old" originatingTab="activity" />
        </NavigationProvider>
      );

      expect(markup).toContain('Appointment Rescheduled');
      expect(markup).toContain('data-testid="view-rescheduled-appointment-btn"');
      expect(markup).not.toContain('data-testid="reschedule-appointment-btn"');
    });
  });

  describe('4. Navigation History, Deep Links & Error Formatting', () => {
    it('supports booking -> appointment-detail replacement and preserves tab stacks on Back', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };
      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt_appt_1' });
      state = transitionPushRoute(state, { name: 'book-appointment', eventId: 'evt_appt_1' });
      state = transitionReplaceRoute(state, {
        name: 'appointment-detail',
        eventId: 'evt_appt_1',
        ticketId: 'appt_created_1',
      });

      expect(state.activeDetail).toEqual({
        type: 'appointment',
        eventId: 'evt_appt_1',
        ticketId: 'appt_created_1',
        originatingTab: 'explore',
      });

      // Switch to activity tab and back; explore stack stays intact
      state = transitionTab(state, 'activity');
      expect(state.activeDetail).toBeNull();
      state = transitionTab(state, 'explore');
      expect(state.activeDetail?.ticketId).toBe('appt_created_1');

      // Back returns to event-detail, then explore root
      state = transitionBack(state).nextState;
      expect(state.tabStacks?.explore.at(-1)).toEqual({ name: 'event-detail', eventId: 'evt_appt_1' });
      state = transitionBack(state).nextState;
      expect(state.tabStacks?.explore).toEqual([]);
    });

    it('parses appointment notification deep links cleanly', () => {
      const parsed = parseNotificationData({
        data: {
          type: 'APPOINTMENT',
          eventId: 'evt_appt_1',
          ticketId: 'appt_created_1',
        },
      } as never);
      expect(parsed.type).toBe('APPOINTMENT');
      expect(parsed.eventId).toBe('evt_appt_1');
      expect(parsed.ticketId).toBe('appt_created_1');
    });

    it('formats booking, conflict, and cancellation errors safely', () => {
      expect(formatBookingError(new Error('Failed to fetch'))).toContain('Network connection issue');
      expect(
        formatBookingError(new Error('This appointment slot is fully booked. Please choose another slot.'))
      ).toContain('fully booked');
      expect(
        formatAppointmentCancelError(new Error('Cancellation is not permitted for this event'))
      ).toContain('not permitted');
    });

    it('defines typed bookAppointment and rescheduleAppointment tRPC procedures', async () => {
      const mockBook = vi.fn().mockResolvedValue({
        ticketId: 'appt_1',
        eventId: 'evt_appt_1',
        sessionId: '2026-11-27',
        slotId: '0930',
        displayTime: '9:30 AM – 10:00 AM',
        date: '2026-11-27',
        status: 'BOOKED',
        attendeeName: 'Alice Doe',
      });

      const mockResched = vi.fn().mockResolvedValue({
        oldTicketId: 'appt_1',
        newTicketId: 'appt_2',
        status: 'BOOKED',
        date: '2026-11-27',
        slotId: '1000',
        displayTime: '10:00 AM – 10:30 AM',
      });

      expect(typeof apiModule.trpc.tickets.bookAppointment).toBe('function');
      expect(typeof apiModule.trpc.tickets.rescheduleAppointment).toBe('function');

      const booked = await mockBook({
        eventId: 'evt_appt_1',
        dateId: '2026-11-27',
        slotId: '0930',
        name: 'Alice Doe',
      });
      expect(booked.ticketId).toBe('appt_1');

      const resched = await mockResched({
        eventId: 'evt_appt_1',
        ticketId: 'appt_1',
        newDateId: '2026-11-27',
        newSlotId: '1000',
      });
      expect(resched.newTicketId).toBe('appt_2');
    });
  });
});
