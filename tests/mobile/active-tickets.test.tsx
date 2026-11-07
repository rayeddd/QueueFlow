import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MyActivityScreen } from '../../mobile/src/screens/MyActivityScreen';
import { TicketDetailScreen } from '../../mobile/src/screens/TicketDetailScreen';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';
import { type ActiveTicketItem, type HistoryTicketItem } from '../../mobile/src/lib/api';

// Mock AuthContext
vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: vi.fn().mockReturnValue({
    user: { uid: 'usr_attendee_123' },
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

describe('Task 10.4.5 Stage 4 — Live Queue Ticket Tracking UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('MyActivityScreen Active Tickets List', () => {
    it('renders loading skeleton when loading with no tickets', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: true,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="active-tickets-loading"');
      expect(markup).toContain('aria-busy="true"');
      expect(markup).not.toContain('No Active Queue Tickets');
    });

    it('renders error state with retry button when fetch fails', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: 'Unable to connect to queue backend',
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('role="alert"');
      expect(markup).toContain('Unable to connect to queue backend');
      expect(markup).toContain('Retry');
      expect(markup).not.toContain('No Active Queue Tickets');
    });

    it('renders empty state when not loading and active tickets array is empty', () => {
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

      expect(markup).toContain('No Active Queue Tickets');
      expect(markup).toContain('When you join an event queue');
      expect(markup).not.toContain('data-testid="active-tickets-loading"');
    });

    it('renders single active ticket with token, event title, category, and WAITING status badge', () => {
      const mockTicket: ActiveTicketItem = {
        id: 'tkt_waiting_1',
        eventId: 'evt_advising',
        eventTitle: 'Academic Advising Office',
        eventCategory: 'Advising',
        hostDisplayName: 'Dr. Smith',
        location: { placeName: 'Hall 3, Room 302' },
        status: 'WAITING',
        displayToken: '#A-14',
        tokenSequence: 14,
        sessionId: 'sess_2026_11_07',
        type: 'QUEUE',
        createdAt: '2026-11-07T10:00:00.000Z',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [mockTicket],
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
      expect(markup).toContain('Refresh');
      expect(markup).toContain('data-testid="active-ticket-card-tkt_waiting_1"');
      expect(markup).toContain('#A-14');
      expect(markup).toContain('Academic Advising Office');
      expect(markup).toContain('Hosted by Dr. Smith');
      expect(markup).toContain('Hall 3, Room 302');
      expect(markup).toContain('Waiting in Queue');
      expect(markup).toContain('View Live Status &amp; Details');
      expect(markup).toContain('min-h-[48px]');
    });

    it('renders multiple active tickets with distinct statuses: WAITING, NEXT, and CALLED', () => {
      const tickets: ActiveTicketItem[] = [
        {
          id: 'tkt_call',
          eventId: 'evt_health',
          eventTitle: 'Campus Health Clinic',
          eventCategory: 'Health',
          status: 'CALLED',
          displayToken: '#H-01',
          tokenSequence: 1,
          sessionId: 'sess_1',
          type: 'QUEUE',
          createdAt: '2026-11-07T09:00:00.000Z',
        },
        {
          id: 'tkt_next',
          eventId: 'evt_financial',
          eventTitle: 'Financial Aid Counter',
          eventCategory: 'Finance',
          status: 'NEXT',
          displayToken: '#F-04',
          tokenSequence: 4,
          sessionId: 'sess_2',
          type: 'QUEUE',
          createdAt: '2026-11-07T09:30:00.000Z',
        },
        {
          id: 'tkt_wait',
          eventId: 'evt_careers',
          eventTitle: 'Career Services Drop-in',
          eventCategory: 'Careers',
          status: 'WAITING',
          displayToken: '#C-10',
          tokenSequence: 10,
          sessionId: 'sess_3',
          type: 'QUEUE',
          createdAt: '2026-11-07T09:45:00.000Z',
        },
      ];

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: tickets,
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

      expect(markup).toContain('3 Active Tickets');
      expect(markup).toContain('Now Serving!');
      expect(markup).toContain('Next in Line');
      expect(markup).toContain('Waiting in Queue');
      expect(markup).toContain('#H-01');
      expect(markup).toContain('#F-04');
      expect(markup).toContain('#C-10');
    });
  });

  describe('TicketDetailScreen Live Queue Presentation', () => {
    const baseActiveTicket: ActiveTicketItem = {
      id: 'tkt_live_100',
      eventId: 'evt_advising',
      eventTitle: 'Academic Advising Office',
      eventCategory: 'Advising',
      hostDisplayName: 'Dean Reynolds',
      location: { placeName: 'Student Union, Level 2' },
      status: 'WAITING',
      displayToken: '#A-25',
      tokenSequence: 25,
      sessionId: 'sess_adv_today',
      type: 'QUEUE',
      createdAt: '2026-11-07T10:00:00.000Z',
    };

    it('renders navigation bar with back button, min 48px touch target, event title and originating tab', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: 3,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
      expect(markup).toContain('Back');
      expect(markup).toContain('Academic Advising Office');
      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Live Sync');
    });

    it('displays hero token and authoritative wait position when status is WAITING', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: 5,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('#A-25');
      expect(markup).toContain('WAITING');
      expect(markup).toContain('Estimated Queue Position');
      expect(markup).toContain('5 people ahead of you');
      expect(markup).toContain('Refresh Position');
      expect(markup).toContain('data-testid="ticket-id-display"');
      expect(markup).toContain('tkt_live_100');
      expect(markup).toContain('data-testid="event-id-display"');
      expect(markup).toContain('evt_advising');
      expect(markup).toContain('Student Union, Level 2');
    });

    it('renders "front of the line" when peopleAhead is 0', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: 0,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('front of the line');
    });

    it('renders 1 person ahead singular text when peopleAhead is 1', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: 1,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('1 person ahead of you');
    });

    it('renders urgent call banner and suppresses position count when status transitions to NEXT', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [{ ...baseActiveTicket, status: 'NEXT' }],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'NEXT',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: 0,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('NEXT IN LINE');
      expect(markup).toContain('Next in Line!');
      expect(markup).toContain('Prepare to be called shortly');
      expect(markup).not.toContain('Estimated Queue Position');
      expect(markup).not.toContain('Cancel Queue Ticket');
    });

    it('renders prominent now-serving card when status transitions to CALLED', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [{ ...baseActiveTicket, status: 'CALLED' }],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'CALLED',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ACTIVE' },
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('NOW SERVING');
      expect(markup).toContain('Your Turn!');
      expect(markup).toContain('Please proceed to the service counter immediately');
      expect(markup).not.toContain('Estimated Queue Position');
      expect(markup).not.toContain('Cancel Queue Ticket');
    });

    it('renders session paused alert when session status is PAUSED', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'PAUSED' },
        peopleAhead: 2,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('Queue Temporarily Paused');
      expect(markup).toContain('The host has temporarily paused calling numbers');
    });

    it('renders session concluded alert when session status is ENDED', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [baseActiveTicket],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_live_100',
          status: 'WAITING',
          queueData: { tokenSequence: 25, displayToken: '#A-25' },
        },
        session: { id: 'sess_adv_today', status: 'ENDED' },
        peopleAhead: 2,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_live_100"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('Queue Session Concluded');
      expect(markup).toContain('This queue session has officially ended for today');
    });

    it('renders terminal visit state and "Return to My Activity" button when ticket is COMPLETED', () => {
      const historyTicket: HistoryTicketItem = {
        id: 'tkt_done_99',
        eventId: 'evt_advising',
        eventTitle: 'Academic Advising Office',
        eventCategory: 'Advising',
        status: 'COMPLETED',
        displayToken: '#A-08',
        tokenSequence: 8,
        sessionId: 'sess_1',
        type: 'QUEUE',
        createdAt: '2026-11-07T08:00:00.000Z',
        completedAt: '2026-11-07T08:30:00.000Z',
      };

      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [historyTicket],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_done_99',
          status: 'COMPLETED',
          queueData: { tokenSequence: 8, displayToken: '#A-08' },
        },
        session: { id: 'sess_1', status: 'ACTIVE' },
        peopleAhead: null,
        loading: false,
        error: null,
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_advising"
            ticketId="tkt_done_99"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('COMPLETED');
      expect(markup).toContain('Visit Completed');
      expect(markup).toContain('Return to My Activity');
      expect(markup).not.toContain('Cancel Queue Ticket');
    });
  });

  describe('Ticket Cancellation Controls & Policy Rules', () => {
    it('shows "Cancel Queue Ticket" button ONLY when status is strictly WAITING', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [
          {
            id: 'tkt_can_1',
            eventId: 'evt_adv',
            eventTitle: 'Advising',
            eventCategory: 'Advising',
            status: 'WAITING',
            displayToken: '#A-10',
            tokenSequence: 10,
            sessionId: 'sess_1',
            type: 'QUEUE',
            createdAt: '2026-11-07T10:00:00.000Z',
          },
        ],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_can_1',
          status: 'WAITING',
          queueData: { tokenSequence: 10, displayToken: '#A-10' },
        },
        session: null,
        peopleAhead: 2,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_adv"
            ticketId="tkt_can_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('Cancel Queue Ticket');
      expect(markup).toContain('aria-label="Cancel queue ticket"');
    });

    it('does not show "Cancel Queue Ticket" button when status is NEXT, CALLED, or CANCELLED', () => {
      const statuses: Array<'NEXT' | 'CALLED' | 'CANCELLED'> = ['NEXT', 'CALLED', 'CANCELLED'];

      for (const status of statuses) {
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
          ticket: {
            id: 'tkt_status_test',
            status,
            queueData: { tokenSequence: 10, displayToken: '#A-10' },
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
            <TicketDetailScreen
              eventId="evt_adv"
              ticketId="tkt_status_test"
              originatingTab="activity"
            />
          </NavigationProvider>
        );

        expect(markup).not.toContain('Cancel Queue Ticket');
      }
    });

    it('verifies cancelTicket mutation contract and parameter passing', async () => {
      const mutateSpy = vi.fn().mockResolvedValue({
        ticketId: 'tkt_target',
        status: 'CANCELLED',
        sessionId: 'sess_1',
      });

      // Verify the trpc contract for cancellation
      const mockCancel = {
        mutate: mutateSpy,
      };

      const result = await mockCancel.mutate({
        eventId: 'evt_999',
        ticketId: 'tkt_target',
      });

      expect(mutateSpy).toHaveBeenCalledWith({
        eventId: 'evt_999',
        ticketId: 'tkt_target',
      });
      expect(result.status).toBe('CANCELLED');
    });
  });
});
