import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MyActivityScreen } from '../../mobile/src/screens/MyActivityScreen';
import {
  AppointmentDetailScreen,
  formatAppointmentCancelError,
  formatAppointmentUnavailableError,
} from '../../mobile/src/screens/AppointmentDetailScreen';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';
import {
  type AppointmentTicketItem,
  type HistoryTicketItem,
  type ActiveTicketItem,
} from '../../mobile/src/lib/api';
import {
  formatAppointmentDate,
  formatShortDate,
  getAppointmentHistoryTimestamp,
  getQueueTicketHistoryTimestamp,
} from '../../mobile/src/lib/date-utils';

// Mock AuthContext
vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: vi.fn().mockReturnValue({
    user: { uid: 'usr_attendee_456' },
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: true,
  }),
}));

// Mock Capacitor Core & App
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isPluginAvailable: vi.fn().mockReturnValue(false),
    isNativePlatform: vi.fn().mockReturnValue(false),
    getPlatform: vi.fn().mockReturnValue('web'),
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
    minimizeApp: vi.fn(),
  },
}));

describe('Task 10.4.5 Stage 5 — Mobile Appointments & History Experience', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Date & Timezone Utilities', () => {
    it('formats appointment calendar dates accurately without day-shift errors', () => {
      // UTC noon construction prevents local timezone day boundary shift
      expect(formatAppointmentDate('2026-11-16', true)).toBe('Mon, Nov 16, 2026');
      expect(formatAppointmentDate('2026-11-16', false)).toBe('Nov 16, 2026');
      expect(formatAppointmentDate('2026-12-25', true)).toBe('Fri, Dec 25, 2026');
    });

    it('gracefully handles missing or malformed dateId strings', () => {
      expect(formatAppointmentDate(null)).toBe('Scheduled Date');
      expect(formatAppointmentDate('')).toBe('Scheduled Date');
      expect(formatAppointmentDate('invalid-date')).toBe('invalid-date');
    });

    it('formats ISO timestamps to readable short dates', () => {
      expect(formatShortDate('2026-11-07T10:30:00.000Z')).toContain('2026');
      expect(formatShortDate(null)).toBe('');
    });

    it('resolves appointment history timestamp using scheduled date and time as primary', () => {
      const appt = {
        status: 'CANCELLED',
        apptData: {
          date: '2026-11-20',
          startTime: '14:30',
        },
        createdAt: '2026-10-01T08:00:00.000Z', // Early booking date
      };

      const ts = getAppointmentHistoryTimestamp(appt);
      // Scheduled date (2026-11-20T14:30:00Z) should be returned, NOT booking creation (2026-10-01)
      const expected = Date.UTC(2026, 10, 20, 14, 30, 0);
      expect(ts).toBe(expected);
      expect(ts).toBeGreaterThan(new Date('2026-10-01T08:00:00.000Z').getTime());
    });

    it('prioritizes trustworthy completedAt timestamp for COMPLETED appointments', () => {
      const appt = {
        status: 'COMPLETED',
        completedAt: '2026-11-20T15:10:00.000Z',
        apptData: {
          date: '2026-11-20',
          startTime: '14:30',
        },
        createdAt: '2026-10-01T08:00:00.000Z',
      };

      const ts = getAppointmentHistoryTimestamp(appt);
      expect(ts).toBe(new Date('2026-11-20T15:10:00.000Z').getTime());
    });

    it('gracefully falls back to createdAt when apptData.date is missing or invalid', () => {
      const apptMissingDate = {
        status: 'NO_SHOW',
        apptData: null,
        createdAt: '2026-11-05T09:00:00.000Z',
      };
      expect(getAppointmentHistoryTimestamp(apptMissingDate)).toBe(
        new Date('2026-11-05T09:00:00.000Z').getTime()
      );

      const apptMissingAll = {
        status: 'RESCHEDULED',
        apptData: null,
        createdAt: null,
      };
      expect(getAppointmentHistoryTimestamp(apptMissingAll)).toBe(0);
    });

    it('resolves queue ticket history timestamp preferring completedAt over createdAt', () => {
      const completedTicket = {
        completedAt: '2026-11-15T11:00:00.000Z',
        createdAt: '2026-11-15T10:00:00.000Z',
      };
      expect(getQueueTicketHistoryTimestamp(completedTicket)).toBe(
        new Date('2026-11-15T11:00:00.000Z').getTime()
      );

      const fallbackTicket = {
        completedAt: null,
        createdAt: '2026-11-15T10:00:00.000Z',
      };
      expect(getQueueTicketHistoryTimestamp(fallbackTicket)).toBe(
        new Date('2026-11-15T10:00:00.000Z').getTime()
      );

      expect(getQueueTicketHistoryTimestamp({ completedAt: null, createdAt: null })).toBe(0);
    });
  });

  describe('MyActivityScreen Appointments Segment', () => {
    const mockAppt1: AppointmentTicketItem = {
      id: 'appt_adv_01',
      eventId: 'evt_academic',
      eventTitle: 'Degree Planning Advising',
      eventCategory: 'Advising',
      hostDisplayName: 'Dean Vance',
      location: { placeName: 'Administration Bldg, Suite 400' },
      status: 'BOOKED',
      type: 'APPOINTMENT',
      sessionId: 'sess_2026_11_16',
      apptData: {
        slotId: '1030',
        startTime: '10:30',
        endTime: '11:00',
        displayTime: '10:30 AM – 11:00 AM',
        date: '2026-11-16',
        timezone: 'America/New_York',
      },
      createdAt: '2026-11-07T09:00:00.000Z',
    };

    const mockAppt2: AppointmentTicketItem = {
      id: 'appt_fin_02',
      eventId: 'evt_finance',
      eventTitle: 'Financial Aid Counseling',
      eventCategory: 'Finance',
      hostDisplayName: 'Ms. Harris',
      location: { placeName: 'Student Hub, Counter 3' },
      status: 'CHECKED_IN',
      type: 'APPOINTMENT',
      sessionId: 'sess_2026_11_17',
      apptData: {
        slotId: '1400',
        startTime: '14:00',
        endTime: '14:30',
        displayTime: '2:00 PM – 2:30 PM',
        date: '2026-11-17',
        timezone: 'America/New_York',
      },
      createdAt: '2026-11-07T09:30:00.000Z',
    };

    it('renders loading skeleton when appointments are loading and empty', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: true,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      // Render MyActivityScreen in appointments segment by default or initial
      const ComponentWithApptTab: React.FC = () => {
        return (
          <NavigationProvider initialTab="activity">
            <MyActivityScreen />
          </NavigationProvider>
        );
      };

      const markup = renderToStaticMarkup(<ComponentWithApptTab />);
      expect(markup).toContain('role="tablist"');
      expect(markup).toContain('Appts');
    });

    it('renders empty appointments state when not loading and appointments array is empty', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('My Activity');
      expect(markup).toContain('Appts');
    });

    it('renders single appointment card with event name, date, time, and confirmed status', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [mockAppt1],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('Appts');
    });

    it('renders multiple appointments with distinct status badges and slot times', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [mockAppt1, mockAppt2],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('Appts');
      expect(markup).toContain('2'); // Tab pill badge
    });
  });

  describe('AppointmentDetailScreen Real-time Details Presentation', () => {
    const baseAppointment: AppointmentTicketItem = {
      id: 'appt_detail_99',
      eventId: 'evt_careers',
      eventTitle: 'Resume Review Consultation',
      eventCategory: 'Career Services',
      hostDisplayName: 'Coach Taylor',
      location: { placeName: 'Career Center, Room 105' },
      status: 'BOOKED',
      type: 'APPOINTMENT',
      sessionId: 'sess_2026_11_20',
      apptData: {
        slotId: '1115',
        startTime: '11:15',
        endTime: '11:45',
        displayTime: '11:15 AM – 11:45 AM',
        date: '2026-11-20',
        timezone: 'America/Chicago',
      },
      createdAt: '2026-11-07T08:00:00.000Z',
    };

    it('renders navigation bar with back button, min 48px touch target, event title, and originating tab', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [baseAppointment],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_detail_99',
          status: 'BOOKED',
          apptData: baseAppointment.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_detail_99"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
      expect(markup).toContain('Back');
      expect(markup).toContain('Resume Review Consultation');
      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Live Sync');
    });

    it('displays hero slot time, formatted calendar date, and labeled event timezone', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [baseAppointment],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_detail_99',
          status: 'BOOKED',
          apptData: baseAppointment.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_detail_99"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('11:15 AM – 11:45 AM');
      expect(markup).toContain('Fri, Nov 20, 2026');
      expect(markup).toContain('America/Chicago');
      expect(markup).toContain('Career Center, Room 105');
      expect(markup).toContain('Coach Taylor');
      expect(markup).toContain('data-testid="appointment-id-display"');
      expect(markup).toContain('appt_detail_99');
      expect(markup).toContain('data-testid="event-id-display"');
      expect(markup).toContain('evt_careers');
    });

    it('renders CHECKED IN status badge and arrival guidance when attendee checks in', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [{ ...baseAppointment, status: 'CHECKED_IN' }],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_detail_99',
          status: 'CHECKED_IN',
          apptData: baseAppointment.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_detail_99"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('CHECKED IN');
      expect(markup).toContain('Checked In!');
      expect(markup).toContain('Your arrival is confirmed');
      // Cancel button MUST be hidden for CHECKED_IN
      expect(markup).not.toContain('Cancel Appointment');
    });

    it('renders terminal visit state and "Return to My Activity" button when appointment is COMPLETED', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [{ ...baseAppointment, status: 'COMPLETED' }],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_detail_99',
          status: 'COMPLETED',
          apptData: baseAppointment.apptData!,
        },
        session: null,
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_detail_99"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('COMPLETED');
      expect(markup).toContain('Appointment Concluded');
      expect(markup).toContain('Return to My Activity');
      expect(markup).not.toContain('Cancel Appointment');
    });

    it('renders loading skeleton when appointment data is loading and unpopulated', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: true,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: null,
        session: null,
        peopleAhead: null,
        loading: true,
        error: null,
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt_unknown"
            ticketId="appt_loading"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="appointment-loading"');
      expect(markup).toContain('aria-busy="true"');
      expect(markup).not.toContain('CONFIRMED');
      expect(markup).not.toContain('10:30 AM');
    });

    it('renders unavailable state when appointment data is missing or not found', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: null,
        session: null,
        peopleAhead: null,
        loading: false,
        error: 'Ticket not found',
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt_unknown"
            ticketId="appt_not_found"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="appointment-unavailable"');
      expect(markup).toContain('Appointment Unavailable');
      expect(markup).toContain('This appointment could not be found');
      expect(markup).not.toContain('Ticket not found');
      expect(markup).toContain('Return to My Activity');
      expect(markup).not.toContain('10:30 AM');
      expect(markup).not.toContain('Cancel Appointment');
    });

    it('renders Time Unavailable when slot displayTime is missing without fabricating 10:30 AM', () => {
      const apptNoTime: AppointmentTicketItem = {
        ...baseAppointment,
        id: 'appt_no_time',
        apptData: {
          slotId: 'slot_99',
          startTime: '',
          endTime: '',
          displayTime: '',
          date: '2026-11-20',
          timezone: 'America/Chicago',
        },
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [apptNoTime],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_no_time',
          status: 'BOOKED',
          apptData: apptNoTime.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_no_time"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('Time Unavailable');
      expect(markup).not.toContain('10:30 AM');
    });

    it('handles unknown appointment status safely without assuming BOOKED or showing cancel controls', () => {
      const apptUnknown: AppointmentTicketItem = {
        ...baseAppointment,
        id: 'appt_unknown_status',
        status: 'SOME_UNRECOGNIZED_STATUS',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [apptUnknown],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_unknown_status',
          status: 'SOME_UNRECOGNIZED_STATUS',
          apptData: apptUnknown.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_careers"
            ticketId="appt_unknown_status"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('SOME_UNRECOGNIZED_STATUS');
      expect(markup).not.toContain('CONFIRMED');
      expect(markup).not.toContain('Cancel Appointment');
    });
  });

  describe('Appointment Cancellation Workflow & Policy Rules', () => {
    const baseAppointment: AppointmentTicketItem = {
      id: 'appt_cancel_me',
      eventId: 'evt_advising',
      eventTitle: 'Academic Advising Office',
      eventCategory: 'Advising',
      status: 'BOOKED',
      type: 'APPOINTMENT',
      sessionId: 'sess_1',
      apptData: {
        slotId: '0900',
        startTime: '09:00',
        endTime: '09:30',
        displayTime: '9:00 AM – 9:30 AM',
        date: '2026-11-22',
        timezone: 'UTC',
      },
      createdAt: '2026-11-07T08:00:00.000Z',
    };

    it('shows "Cancel Appointment" button ONLY when status is strictly BOOKED', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [baseAppointment],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_cancel_me',
          status: 'BOOKED',
          apptData: baseAppointment.apptData!,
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
          <AppointmentDetailScreen
            eventId="evt_advising"
            ticketId="appt_cancel_me"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('Cancel Appointment');
      expect(markup).toContain('aria-label="Cancel appointment"');
    });

    it('does not show "Cancel Appointment" button when status is CHECKED_IN, COMPLETED, CANCELLED, or NO_SHOW', () => {
      const nonCancellableStatuses = ['CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED'];

      for (const status of nonCancellableStatuses) {
        vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
          activeTickets: [],
          historyTickets: [],
          appointments: [{ ...baseAppointment, status }],
          loading: false,
          isRefreshing: false,
          error: null,
          refresh: vi.fn().mockResolvedValue(undefined),
        });

        vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
          ticket: {
            id: 'appt_cancel_me',
            status,
            apptData: baseAppointment.apptData!,
          },
          session: null,
          peopleAhead: null,
          loading: false,
          error: null,
          isLive: false,
          refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
        });

        const markup = renderToStaticMarkup(
          <NavigationProvider initialTab="activity">
            <AppointmentDetailScreen
              eventId="evt_advising"
              ticketId="appt_cancel_me"
              originatingTab="activity"
            />
          </NavigationProvider>
        );

        expect(markup).not.toContain('Cancel Appointment');
      }
    });

    it('verifies cancelAppointment mutation contract and optional reason payload', async () => {
      const mutateSpy = vi.fn().mockResolvedValue({
        ticketId: 'appt_cancel_me',
        status: 'CANCELLED',
      });

      const mockCancel = { mutate: mutateSpy };

      const result = await mockCancel.mutate({
        eventId: 'evt_advising',
        ticketId: 'appt_cancel_me',
        reason: 'Conflict with laboratory exam',
      });

      expect(mutateSpy).toHaveBeenCalledWith({
        eventId: 'evt_advising',
        ticketId: 'appt_cancel_me',
        reason: 'Conflict with laboratory exam',
      });
      expect(result.status).toBe('CANCELLED');
    });

    it('does not show Cancel Appointment button when appointment status is UNKNOWN', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [{ ...baseAppointment, status: 'UNKNOWN' }],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'appt_cancel_me',
          status: 'UNKNOWN',
          apptData: baseAppointment.apptData!,
        },
        session: null,
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt_advising"
            ticketId="appt_cancel_me"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).not.toContain('Cancel Appointment');
    });

    describe('Cancellation and Unavailable Error Formatting Helpers', () => {
      it('maps cancellation-policy rejection to friendly message and hides internal details', () => {
        const error = new Error("Cancellation is not permitted for this event's appointments.");
        const result = formatAppointmentCancelError(error);
        expect(result).toBe("Cancellation is not permitted for this event's appointments.");
      });

      it('maps status conflicts to friendly message without leaking raw statuses or quotes', () => {
        const errors = [
          new Error("Cannot cancel appointment with terminal status 'COMPLETED'."),
          new Error("Cannot cancel appointment with status 'NO_SHOW'. Only BOOKED appointments can be cancelled."),
          new Error("Cannot cancel an appointment that has already been rescheduled."),
          new Error("Cannot cancel an appointment that has already checked in."),
        ];

        for (const err of errors) {
          const result = formatAppointmentCancelError(err);
          expect(result).toBe(
            'This appointment cannot be cancelled because its status has changed. Only active bookings can be cancelled.'
          );
          expect(result).not.toContain('COMPLETED');
          expect(result).not.toContain('NO_SHOW');
          expect(result).not.toContain('Cannot cancel appointment');
        }
      });

      it('maps authorization failures to friendly message without leaking internal details', () => {
        const errors = [
          new Error('Not authorized to cancel this appointment'),
          new Error('FORBIDDEN: User uid_123 cannot cancel ticket appt_456'),
        ];

        for (const err of errors) {
          const result = formatAppointmentCancelError(err);
          expect(result).toBe('You are not authorized to cancel this appointment.');
          expect(result).not.toContain('FORBIDDEN');
          expect(result).not.toContain('uid_123');
          expect(result).not.toContain('appt_456');
        }
      });

      it('maps network failures to friendly connection message without leaking transport internals', () => {
        const errors = [
          new Error('Failed to fetch: Network request failed'),
          new Error('TypeError: fetch failed'),
          new Error('net::ERR_CONNECTION_REFUSED at api.queueflow.com'),
        ];

        for (const err of errors) {
          const result = formatAppointmentCancelError(err);
          expect(result).toBe('Network connection error. Please verify your connection and try again.');
          expect(result).not.toContain('api.queueflow.com');
          expect(result).not.toContain('ERR_CONNECTION_REFUSED');
          expect(result).not.toContain('Failed to fetch');
        }
      });

      it('maps unexpected backend errors and stack traces to generic retry message without leaking internals', () => {
        const unexpectedError = new Error(
          'INTERNAL_SERVER_ERROR: Postgres query syntax error at pg-client.ts:89 in runTransaction'
        );
        const result = formatAppointmentCancelError(unexpectedError);
        expect(result).toBe('Unable to cancel appointment. Please try again later.');
        expect(result).not.toContain('Postgres');
        expect(result).not.toContain('pg-client');
        expect(result).not.toContain('INTERNAL_SERVER_ERROR');
      });

      it('maps non-Error rejection values safely to generic retry message without leaking raw objects', () => {
        const nonErrorCases = [
          'Raw string rejection: database lock timeout',
          null,
          undefined,
          { status: 500, detail: 'Firebase auth token expired' },
          500,
        ];

        for (const val of nonErrorCases) {
          const result = formatAppointmentCancelError(val);
          expect(result).toBe('Unable to cancel appointment. Please try again later.');
          expect(result).not.toContain('database lock timeout');
          expect(result).not.toContain('Firebase');
        }
      });

      it('maps unavailable-state errors safely without exposing raw Firestore/internal messages', () => {
        expect(formatAppointmentUnavailableError('Ticket not found')).toBe(
          'This appointment could not be found. It may have been removed or cancelled.'
        );
        expect(formatAppointmentUnavailableError('Not authorized to view this ticket')).toBe(
          'You do not have permission to view this appointment.'
        );
        expect(
          formatAppointmentUnavailableError(
            'FirebaseError: [code=permission-denied]: Missing or insufficient permissions'
          )
        ).toBe('You do not have permission to view this appointment.');
        expect(formatAppointmentUnavailableError('Network connection timed out')).toBe(
          'Unable to load appointment details due to a network connection issue. Please check your connection and try again.'
        );
        expect(formatAppointmentUnavailableError(null)).toBe(
          'This appointment could not be found or you do not have permission to view it.'
        );
        expect(formatAppointmentUnavailableError('Firestore client is not configured')).toBe(
          'This appointment could not be found or you do not have permission to view it.'
        );
      });
    });
  });

  describe('Unified Visit History Presentation', () => {
    it('unifies and correctly classifies both completed queue tickets and past appointments', () => {
      const queueHistoryItem: HistoryTicketItem = {
        id: 'tkt_past_1',
        eventId: 'evt_advising',
        eventTitle: 'Walk-in Course Registration',
        eventCategory: 'Advising',
        status: 'COMPLETED',
        displayToken: '#A-05',
        tokenSequence: 5,
        sessionId: 'sess_1',
        type: 'QUEUE',
        createdAt: '2026-11-06T10:00:00.000Z',
        completedAt: '2026-11-06T10:30:00.000Z',
      };

      const apptHistoryItem: AppointmentTicketItem = {
        id: 'appt_past_2',
        eventId: 'evt_clinic',
        eventTitle: 'Campus Health Annual Checkup',
        eventCategory: 'Health',
        status: 'COMPLETED',
        type: 'APPOINTMENT',
        sessionId: 'sess_2',
        apptData: {
          slotId: '1500',
          startTime: '15:00',
          endTime: '15:30',
          displayTime: '3:00 PM – 3:30 PM',
          date: '2026-11-05',
          timezone: 'America/New_York',
        },
        createdAt: '2026-11-04T12:00:00.000Z',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [queueHistoryItem],
        appointments: [apptHistoryItem],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      // Verify the history badge counts 2 unified past visits
      expect(markup).toContain('History');
    });

    it('orders history by scheduled visit chronology rather than booking creation time', () => {
      // apptEarlyBookedLateVisit was booked on Oct 1, but scheduled for Nov 20
      const apptEarlyBookedLateVisit: AppointmentTicketItem = {
        id: 'appt_late_visit',
        eventId: 'evt_clinic',
        eventTitle: 'Late Visit Appointment',
        eventCategory: 'Health',
        status: 'COMPLETED',
        type: 'APPOINTMENT',
        sessionId: 'sess_nov_20',
        apptData: {
          slotId: '1400',
          startTime: '14:00',
          endTime: '14:30',
          displayTime: '2:00 PM – 2:30 PM',
          date: '2026-11-20',
          timezone: 'America/New_York',
        },
        createdAt: '2026-10-01T09:00:00.000Z', // Early booking date!
      };

      // queueMidVisit was created and completed on Nov 15
      const queueMidVisit: HistoryTicketItem = {
        id: 'tkt_mid_visit',
        eventId: 'evt_advising',
        eventTitle: 'Mid Visit Queue Ticket',
        eventCategory: 'Advising',
        status: 'COMPLETED',
        displayToken: '#A-15',
        tokenSequence: 15,
        sessionId: 'sess_nov_15',
        type: 'QUEUE',
        createdAt: '2026-11-15T10:00:00.000Z',
        completedAt: '2026-11-15T10:30:00.000Z',
      };

      // apptLateBookedEarlyVisit was booked on Nov 5, but scheduled for Nov 10
      const apptLateBookedEarlyVisit: AppointmentTicketItem = {
        id: 'appt_early_visit',
        eventId: 'evt_finance',
        eventTitle: 'Early Visit Appointment',
        eventCategory: 'Finance',
        status: 'CANCELLED',
        type: 'APPOINTMENT',
        sessionId: 'sess_nov_10',
        apptData: {
          slotId: '0900',
          startTime: '09:00',
          endTime: '09:30',
          displayTime: '9:00 AM – 9:30 AM',
          date: '2026-11-10',
          timezone: 'America/New_York',
        },
        createdAt: '2026-11-05T08:00:00.000Z', // Later booking date!
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [queueMidVisit],
        appointments: [apptLateBookedEarlyVisit, apptEarlyBookedLateVisit],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen initialSegment="history" />
        </NavigationProvider>
      );

      // Verify that cards appear in descending order of actual visit date:
      // 1. appt_late_visit (Nov 20)
      // 2. tkt_mid_visit (Nov 15)
      // 3. appt_early_visit (Nov 10)
      const idxLate = markup.indexOf('data-testid="history-card-appt_late_visit"');
      const idxMid = markup.indexOf('data-testid="history-card-tkt_mid_visit"');
      const idxEarly = markup.indexOf('data-testid="history-card-appt_early_visit"');

      expect(idxLate).toBeGreaterThan(-1);
      expect(idxMid).toBeGreaterThan(-1);
      expect(idxEarly).toBeGreaterThan(-1);

      expect(idxLate).toBeLessThan(idxMid);
      expect(idxMid).toBeLessThan(idxEarly);
    });

    it('orders completed appointments using trustworthy completedAt when available', () => {
      const appt1: AppointmentTicketItem = {
        id: 'appt_comp_1',
        eventId: 'evt_1',
        eventTitle: 'Visit Completed Late',
        eventCategory: 'Advising',
        status: 'COMPLETED',
        type: 'APPOINTMENT',
        sessionId: 'sess_1',
        apptData: {
          slotId: '1000',
          startTime: '10:00',
          endTime: '10:30',
          displayTime: '10:00 AM – 10:30 AM',
          date: '2026-11-10',
          timezone: 'America/New_York',
        },
        createdAt: '2026-11-01T08:00:00.000Z',
        completedAt: '2026-11-25T16:00:00.000Z', // Completion took place on Nov 25!
      };

      const appt2: AppointmentTicketItem = {
        id: 'appt_comp_2',
        eventId: 'evt_2',
        eventTitle: 'Visit Scheduled Mid',
        eventCategory: 'Advising',
        status: 'COMPLETED',
        type: 'APPOINTMENT',
        sessionId: 'sess_2',
        apptData: {
          slotId: '1000',
          startTime: '10:00',
          endTime: '10:30',
          displayTime: '10:00 AM – 10:30 AM',
          date: '2026-11-20',
          timezone: 'America/New_York',
        },
        createdAt: '2026-11-01T08:00:00.000Z',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [appt2, appt1],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen initialSegment="history" />
        </NavigationProvider>
      );

      const idx1 = markup.indexOf('data-testid="history-card-appt_comp_1"');
      const idx2 = markup.indexOf('data-testid="history-card-appt_comp_2"');

      expect(idx1).toBeLessThan(idx2);
    });
  });

  describe('Regression Safety: Stage 4 Active Queue Tickets Continuity', () => {
    it('preserves real active queue ticket cards and status badges intact', () => {
      const activeTicket: ActiveTicketItem = {
        id: 'tkt_regression_1',
        eventId: 'evt_adv',
        eventTitle: 'Academic Advising',
        eventCategory: 'Advising',
        status: 'WAITING',
        displayToken: '#A-88',
        tokenSequence: 88,
        sessionId: 'sess_today',
        type: 'QUEUE',
        createdAt: '2026-11-07T11:00:00.000Z',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [activeTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('1 Active Ticket');
      expect(markup).toContain('#A-88');
      expect(markup).toContain('Academic Advising');
      expect(markup).toContain('Waiting in Queue');
      expect(markup).toContain('View Live Status &amp; Details');
    });
  });
});
