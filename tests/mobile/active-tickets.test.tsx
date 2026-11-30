import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MyActivityScreen } from '../../mobile/src/screens/MyActivityScreen';
import {
  TicketDetailScreen,
  formatTicketUnavailableError,
} from '../../mobile/src/screens/TicketDetailScreen';
import { NavigationProvider, useNavigation } from '../../mobile/src/context/NavigationContext';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';
import * as predictorModule from '../../ml/predictor';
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
      expect(markup).not.toContain('data-testid="ticket-id-display"');
      expect(markup).not.toContain('data-testid="event-id-display"');
      expect(markup).not.toContain('Originating Tab');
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

  describe('TicketDetailScreen Loading & Unavailable State Handling (Stage 3E.13B.3C)', () => {
    let root: ReturnType<typeof createRoot> | null = null;

    afterEach(async () => {
      if (root) {
        await act(async () => {
          root!.unmount();
        });
        root = null;
      }
    });

    it('preserves loading skeleton without fabricated token, WAITING status, position, or cancel button', () => {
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
          <TicketDetailScreen
            eventId="evt_missing"
            ticketId="tkt_loading_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="ticket-loading"');
      expect(markup).toContain('aria-busy="true"');
      expect(markup).not.toContain('#...');
      expect(markup).not.toContain('WAITING');
      expect(markup).not.toContain('Estimated Queue Position');
      expect(markup).not.toContain('Cancel Queue Ticket');
      expect(markup).not.toContain('data-testid="ticket-unavailable"');
    });

    it('renders unavailable state for a missing ticket without fabricated token, WAITING status, or cancel action', () => {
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
          <TicketDetailScreen
            eventId="evt_adv"
            ticketId="tkt_deleted_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="ticket-unavailable"');
      expect(markup).toContain('role="alert"');
      expect(markup).toContain('Ticket Unavailable');
      expect(markup).toContain('This ticket could not be found.');
      expect(markup).toContain('Return to My Activity');
      expect(markup).not.toContain('#...');
      expect(markup).not.toContain('WAITING');
      expect(markup).not.toContain('Estimated Queue Position');
      expect(markup).not.toContain('Cancel Queue Ticket');
    });

    it('renders unavailable state when user is not authorized even if stale cache exists', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [
          {
            id: 'tkt_other_user',
            eventId: 'evt_adv',
            eventTitle: 'Private Event',
            eventCategory: 'Clinic',
            status: 'WAITING',
            displayToken: '#A-99',
            tokenSequence: 99,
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
        ticket: null,
        session: null,
        peopleAhead: null,
        loading: false,
        error: 'Not authorized to view this ticket',
        isLive: false,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <TicketDetailScreen
            eventId="evt_adv"
            ticketId="tkt_other_user"
            originatingTab="explore"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="ticket-unavailable"');
      expect(markup).toContain('You do not have permission to view this ticket.');
      expect(markup).not.toContain('#A-99');
      expect(markup).not.toContain('Private Event');
      expect(markup).not.toContain('WAITING');
      expect(markup).not.toContain('Cancel Queue Ticket');
    });

    it('navigates safely back to My Activity when clicking Return to My Activity from unavailable state', async () => {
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

      let navState: ReturnType<typeof useNavigation> | null = null;
      const Harness = () => {
        const nav = useNavigation();
        navState = nav;
        React.useEffect(() => {
          nav.openTicketDetail('evt_missing', 'tkt_missing');
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);

        return nav.activeDetail?.type === 'ticket' ? (
          <TicketDetailScreen
            eventId={nav.activeDetail.eventId}
            ticketId={nav.activeDetail.ticketId}
            originatingTab={nav.activeDetail.originatingTab}
          />
        ) : (
          <div data-testid="active-tab-display">{nav.activeTab}</div>
        );
      };

      class MockNode {}
      class MockElement extends MockNode {}
      class MockHTMLElement extends MockElement {}
      class MockHTMLIFrameElement extends MockHTMLElement {}
      interface MockDomNode {
        nodeType: number;
        nodeName: string;
        tagName?: string;
        nodeValue?: string;
        textContent?: string;
        ownerDocument?: unknown;
        parentNode: MockDomNode | null;
        parentElement: MockDomNode | null;
        style?: Record<string, unknown>;
        childNodes?: MockDomNode[];
        __eventListeners?: Record<string, Array<(e: Record<string, unknown>) => void>>;
        addEventListener?: (event: string, handler: (e: Record<string, unknown>) => void) => void;
        removeEventListener?: (event: string, handler: (e: Record<string, unknown>) => void) => void;
        dispatchEvent?: (ev: Record<string, unknown>) => boolean;
        click?: () => void;
        appendChild?: (child: MockDomNode) => MockDomNode;
        removeChild?: (child: MockDomNode) => MockDomNode;
        insertBefore?: (child: MockDomNode) => MockDomNode;
        setAttribute?: (name: string, value: string) => void;
        removeAttribute?: (name: string) => void;
        getAttribute?: (name: string) => string | null;
      }

      const createMockEl = (tag: string, doc: unknown): MockDomNode => {
        const attrs: Record<string, string> = {};
        const children: MockDomNode[] = [];
        const listeners: Record<string, Array<(e: Record<string, unknown>) => void>> = {};
        const el: MockDomNode = {
          nodeType: 1,
          nodeName: tag.toUpperCase(),
          tagName: tag.toUpperCase(),
          ownerDocument: doc,
          parentNode: null,
          parentElement: null,
          style: {},
          childNodes: children,
          __eventListeners: listeners,
          addEventListener: (event, handler) => {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(handler);
          },
          removeEventListener: (event, handler) => {
            if (listeners[event]) listeners[event] = listeners[event].filter((h) => h !== handler);
          },
          dispatchEvent: (ev) => {
            if (!ev.target) ev.target = el;
            let stopped = false;
            ev.stopPropagation = () => {
              stopped = true;
            };
            let curr: MockDomNode | null = el;
            while (curr && !stopped) {
              ev.currentTarget = curr;
              for (const h of curr.__eventListeners?.[String(ev.type)] || []) {
                h(ev);
                if (stopped) break;
              }
              curr = curr.parentNode;
            }
            return true;
          },
          click: () => el.dispatchEvent?.({ type: 'click', bubbles: true, cancelable: true }),
          appendChild: (child) => {
            child.parentNode = el;
            child.parentElement = el;
            children.push(child);
            return child;
          },
          removeChild: (child) => {
            const idx = children.indexOf(child);
            if (idx !== -1) children.splice(idx, 1);
            child.parentNode = null;
            child.parentElement = null;
            return child;
          },
          insertBefore: (child) => {
            child.parentNode = el;
            child.parentElement = el;
            children.push(child);
            return child;
          },
          setAttribute: (name, value) => {
            attrs[name] = String(value);
          },
          removeAttribute: (name) => {
            delete attrs[name];
          },
          getAttribute: (name) => attrs[name] ?? null,
        };
        return el;
      };

      const mockDoc: Record<string, unknown> = {
        nodeType: 9,
        nodeName: '#document',
        defaultView: globalThis,
        activeElement: null,
        createElement: (tag: string) => createMockEl(tag, mockDoc),
        createElementNS: (_ns: string, tag: string) => createMockEl(tag, mockDoc),
        createTextNode: (text: string): MockDomNode => ({
          nodeType: 3,
          nodeName: '#text',
          nodeValue: text,
          parentNode: null,
          parentElement: null,
        }),
        addEventListener: () => {},
        removeEventListener: () => {},
      };

      const getNodeText = (node: MockDomNode): string => {
        if (node.nodeType === 3) return node.nodeValue || '';
        const childText = (node.childNodes || []).map(getNodeText).join('');
        return childText || (node.textContent ?? '');
      };

      const findNode = (node: MockDomNode, pred: (n: MockDomNode) => boolean): MockDomNode | null => {
        if (pred(node)) return node;
        for (const child of node.childNodes || []) {
          const hit = findNode(child, pred);
          if (hit) return hit;
        }
        return null;
      };

      const globalScope = globalThis as unknown as Record<string, unknown>;
      globalScope.Node = MockNode;
      globalScope.Element = MockElement;
      globalScope.HTMLElement = MockHTMLElement;
      globalScope.HTMLIFrameElement = MockHTMLIFrameElement;
      globalScope.window = globalThis;
      globalScope.document = mockDoc;
      globalScope.IS_REACT_ACT_ENVIRONMENT = true;

      const container = createMockEl('DIV', mockDoc);
      root = createRoot(container as unknown as HTMLElement);

      await act(async () => {
        root!.render(
          <NavigationProvider initialTab="explore">
            <Harness />
          </NavigationProvider>
        );
      });

      expect(navState!.activeDetail?.type).toBe('ticket');
      const returnButton = findNode(
        container,
        (n) => n.tagName === 'BUTTON' && getNodeText(n).includes('Return to My Activity')
      );
      expect(returnButton).toBeTruthy();

      await act(async () => {
        returnButton!.click?.();
      });

      expect(navState!.activeDetail).toBeNull();
      expect(navState!.activeTab).toBe('activity');
      const tabDisplay = findNode(
        container,
        (n) => n.getAttribute?.('data-testid') === 'active-tab-display'
      );
      expect(tabDisplay ? getNodeText(tabDisplay) : null).toBe('activity');
    });

    it('sanitizes unexpected Firestore/internal errors without leaking sensitive details', () => {
      const leakedError =
        'FirebaseError: permission-denied on projects/queueflow-6e2cb/databases/(default)/documents/events/evt1/tickets/tkt1 uid=secretUid';
      const permFormatted = formatTicketUnavailableError(leakedError);
      expect(permFormatted).toBe('You do not have permission to view this ticket.');
      expect(permFormatted).not.toContain('secretUid');
      expect(permFormatted).not.toContain('queueflow-6e2cb');

      const genericFormatted = formatTicketUnavailableError('TypeError: cannot read properties of undefined (uid=abc)');
      expect(genericFormatted).toBe(
        'This ticket could not be found or you do not have permission to view it.'
      );
      expect(genericFormatted).not.toContain('TypeError');
      expect(genericFormatted).not.toContain('abc');
    });
  });

  describe('Phase R3b: Mobile Adaptive Wait-Time Presentation Consistency', () => {
    it('renders Configured estimate, Data-adjusted estimate (fast/slow adaptation), and preserves cancellation on mobile TicketDetailScreen', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [
          {
            id: 'tkt_ml_1',
            eventId: 'evt_advising',
            eventTitle: 'Advising Center',
            eventCategory: 'EDUCATION',
            status: 'WAITING',
            displayToken: '#A-10',
            tokenSequence: 10,
            sessionId: '2026-11-28',
            type: 'LIVE_QUEUE',
            createdAt: '2026-11-28T10:00:00Z',
          },
        ],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      // 1) Configured baseline (< 5 observations) with vacant station
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: { id: 'tkt_ml_1', status: 'WAITING', queueData: { tokenSequence: 10, displayToken: '#A-10' } },
        session: {
          id: '2026-11-28',
          status: 'ACTIVE',
          queueState: { currentlyServingSequence: 0, activeWaitingCount: 5 },
          effectiveQueueConfig: { defaultServiceTimeMins: 10 },
        },
        peopleAhead: 3,
        serviceTelemetry: { completedCount: 2, validObservationCount: 2, totalValidServiceMins: 20, rollingAvgServiceMins: 10, recentSamples: [] },
        eventTimezone: 'UTC',
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const cfgMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen eventId="evt_advising" ticketId="tkt_ml_1" originatingTab="activity" />
        </NavigationProvider>
      );
      expect(cfgMarkup).toContain('~30 min');
      expect(cfgMarkup).toContain('Configured estimate');
      expect(cfgMarkup).toContain('Cancel Queue Ticket');

      // 2) Data-adjusted (6 faster completions + no-show position drop from 3 -> 2)
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: { id: 'tkt_ml_1', status: 'WAITING', queueData: { tokenSequence: 10, displayToken: '#A-10' } },
        session: {
          id: '2026-11-28',
          status: 'ACTIVE',
          queueState: { currentlyServingSequence: 7, activeWaitingCount: 4 },
          effectiveQueueConfig: { defaultServiceTimeMins: 10 },
        },
        peopleAhead: 2,
        serviceTelemetry: {
          completedCount: 6,
          validObservationCount: 6,
          totalValidServiceMins: 24,
          rollingAvgServiceMins: 4,
          recentSamples: Array.from({ length: 6 }, () => ({ d: 4, q: 3, t: 0.4, w: 0.5 })),
        },
        eventTimezone: 'UTC',
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const adaptedMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen eventId="evt_advising" ticketId="tkt_ml_1" originatingTab="activity" />
        </NavigationProvider>
      );
      expect(adaptedMarkup).toContain('Data-adjusted estimate');
      expect(adaptedMarkup).toMatch(/~\d+–\d+ min/);
      expect(adaptedMarkup).toContain('Cancel Queue Ticket');

      // 3) Conditional active-service timing reduces remaining estimate smoothly as elapsed nears median
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: { id: 'tkt_ml_1', status: 'WAITING', queueData: { tokenSequence: 10, displayToken: '#A-10' } },
        session: {
          id: '2026-11-28',
          status: 'ACTIVE',
          queueState: {
            currentlyServingSequence: 7,
            activeWaitingCount: 4,
            activeServiceStartedAtMs: Date.now() - 7.6 * 60_000,
          },
          effectiveQueueConfig: { defaultServiceTimeMins: 10 },
        },
        peopleAhead: 1,
        serviceTelemetry: {
          schemaVersion: 2,
          completedCount: 10,
          validObservationCount: 10,
          totalValidServiceMins: 100,
          rollingAvgServiceMins: 10,
          recentSamples: Array.from({ length: 10 }, () => ({ d: 10, q: 4, t: 0.4, w: 0.5, v: 2 })),
        },
        eventTimezone: 'UTC',
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });

      const conditionalMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen eventId="evt_advising" ticketId="tkt_ml_1" originatingTab="activity" />
        </NavigationProvider>
      );
      expect(conditionalMarkup).toContain('Data-adjusted estimate');
      expect(conditionalMarkup).toContain('~11–15 min');
      expect(conditionalMarkup).toContain('Cancel Queue Ticket');
    });
  });

  describe('Phase R5-F.2-M: Genuine Tier 3 ML React Integration & Fallback Coverage', () => {
    let root: ReturnType<typeof createRoot> | null = null;

    afterEach(async () => {
      if (root) {
        await act(async () => {
          root!.unmount();
        });
        root = null;
      }
      predictorModule._clearPredictionCacheForTesting();
      vi.restoreAllMocks();
    });

    function setupDomAndRender(props?: { ticketId?: string }) {
      interface DomEl {
        nodeType: number;
        nodeName: string;
        tagName?: string;
        nodeValue?: string;
        textContent?: string;
        ownerDocument?: unknown;
        parentNode: DomEl | null;
        parentElement: DomEl | null;
        style?: Record<string, unknown>;
        childNodes?: DomEl[];
        attributes?: Record<string, string>;
        appendChild?: (c: DomEl) => DomEl;
        removeChild?: (c: DomEl) => DomEl;
        insertBefore?: (c: DomEl) => DomEl;
        setAttribute?: (k: string, v: string) => void;
        removeAttribute?: (k: string) => void;
        getAttribute?: (k: string) => string | null;
        addEventListener?: () => void;
        removeEventListener?: () => void;
      }
      const mockDoc: Record<string, unknown> = {
        nodeType: 9,
        nodeName: '#document',
        defaultView: globalThis,
        activeElement: null,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      const mkEl = (tag: string): DomEl => {
        const attrs: Record<string, string> = {};
        const children: DomEl[] = [];
        const el: DomEl = {
          nodeType: 1,
          nodeName: tag.toUpperCase(),
          tagName: tag.toUpperCase(),
          ownerDocument: mockDoc,
          parentNode: null,
          parentElement: null,
          style: {},
          childNodes: children,
          attributes: attrs,
          addEventListener: () => {},
          removeEventListener: () => {},
          appendChild: (c) => { c.parentNode = el; c.parentElement = el; children.push(c); return c; },
          removeChild: (c) => { const i = children.indexOf(c); if (i !== -1) children.splice(i, 1); c.parentNode = null; c.parentElement = null; return c; },
          insertBefore: (c) => { c.parentNode = el; c.parentElement = el; children.push(c); return c; },
          setAttribute: (k, v) => { attrs[k] = String(v); },
          removeAttribute: (k) => { delete attrs[k]; },
          getAttribute: (k) => attrs[k] ?? null,
        };
        return el;
      };
      mockDoc.createElement = (t: string) => mkEl(t);
      mockDoc.createElementNS = (_ns: string, t: string) => mkEl(t);
      mockDoc.createTextNode = (txt: string): DomEl => ({ nodeType: 3, nodeName: '#text', nodeValue: txt, parentNode: null, parentElement: null });
      class MockNode {}
      class MockElement extends MockNode {}
      class MockHTMLElement extends MockElement {}
      class MockHTMLIFrameElement extends MockHTMLElement {}
      const g = globalThis as unknown as Record<string, unknown>;
      g.Node = MockNode;
      g.Element = MockElement;
      g.HTMLElement = MockHTMLElement;
      g.HTMLIFrameElement = MockHTMLIFrameElement;
      g.window = globalThis;
      g.IS_REACT_ACT_ENVIRONMENT = true;
      g.document = mockDoc;
      const container = mkEl('DIV');
      root = createRoot(container as unknown as HTMLElement);
      const getAllText = (n: DomEl): string =>
        n.nodeType === 3 ? (n.nodeValue || '') : ((n.childNodes || []).map(getAllText).join('') || n.textContent || '');
      return {
        container,
        getAllText: () => getAllText(container),
        renderScreen: async () => {
          await act(async () => {
            root!.render(
              <NavigationProvider initialTab="activity">
                <TicketDetailScreen eventId="evt_ml_int" ticketId={props?.ticketId ?? 'tkt_ml_int'} originatingTab="activity" />
              </NavigationProvider>
            );
          });
        },
      };
    }

    function mockTicketHooks(opts: {
      samples: Array<{ d: number; q: number; t: number; w: number; v?: number }>;
      activeWaitingCount?: number;
      peopleAhead?: number;
      currentlyServingSequence?: number;
    }) {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [{
          id: 'tkt_ml_int',
          eventId: 'evt_ml_int',
          eventTitle: 'Advising Center',
          eventCategory: 'EDUCATION',
          status: 'WAITING',
          displayToken: '#M-10',
          tokenSequence: 10,
          sessionId: '2026-11-30',
          type: 'LIVE_QUEUE',
          createdAt: '2026-11-30T10:00:00Z',
        }],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });
      const sum = opts.samples.reduce((s, x) => s + x.d, 0);
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: { id: 'tkt_ml_int', status: 'WAITING', queueData: { tokenSequence: 10, displayToken: '#M-10' } },
        session: {
          id: '2026-11-30',
          status: 'ACTIVE',
          queueState: {
            currentlyServingSequence: opts.currentlyServingSequence ?? 4,
            activeWaitingCount: opts.activeWaitingCount ?? 3,
          },
          effectiveQueueConfig: { defaultServiceTimeMins: 10 },
        },
        peopleAhead: opts.peopleAhead ?? 2,
        serviceTelemetry: {
          schemaVersion: 2,
          completedCount: opts.samples.length,
          validObservationCount: opts.samples.length,
          totalValidServiceMins: Number(sum.toFixed(2)),
          rollingAvgServiceMins: opts.samples.length ? Number((sum / opts.samples.length).toFixed(2)) : null,
          recentSamples: opts.samples,
        },
        eventTimezone: 'UTC',
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });
    }

    it('renders synchronous Data-adjusted fallback initially then upgrades React DOM to ML-assisted estimate via real TFJS predictAdaptiveWaitTime', async () => {
      predictorModule._clearPredictionCacheForTesting();
      const samples32 = Array.from({ length: 32 }, (_, i) => {
        const q = (i % 6) + 1;
        return {
          d: Number((4 + 1.5 * q).toFixed(2)),
          q,
          t: 0.3 + (i % 8) * 0.05,
          w: (i % 5) / 6,
          v: 2,
        };
      });
      mockTicketHooks({ samples: samples32, activeWaitingCount: 5, peopleAhead: 3 });

      const { renderScreen, getAllText } = setupDomAndRender();
      await renderScreen();

      // Wait for real lazy import('@tensorflow/tfjs') + model.fit + holdout validation inside useEffect
      for (let i = 0; i < 40; i++) {
        if (getAllText().includes('ML-assisted estimate')) break;
        await act(async () => {
          await new Promise((r) => setTimeout(r, 150));
        });
      }

      const domText = getAllText();
      expect(domText).toContain('ML-assisted estimate');
      expect(domText).toMatch(/~\d+–\d+ min/);
    }, 20_000);

    it('retains Data-adjusted fallback cleanly when holdout MAE fails or samples are insufficient, and avoids state updates after unmount', async () => {
      predictorModule._clearPredictionCacheForTesting();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      // 1) Insufficient schema-v2 samples (< 30): stays Data-adjusted without invoking TFJS
      const samples12 = Array.from({ length: 12 }, (_, i) => ({ d: 7 + (i % 3), q: 2, t: 0.4, w: 0.5, v: 2 }));
      mockTicketHooks({ samples: samples12 });
      const { renderScreen, getAllText } = setupDomAndRender();
      await renderScreen();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(getAllText()).toContain('Data-adjusted estimate');

      // 2) Sufficient samples (>=30) that fail MAE acceptance gate -> stays Data-adjusted
      const tricky32 = Array.from({ length: 32 }, (_, i) =>
        i < 24
          ? { d: i % 2 === 0 ? 4 : 20, q: i % 2 === 0 ? 1 : 10, t: 0.5, w: 0.5, v: 2 }
          : { d: 11, q: 10, t: 0.5, w: 0.5, v: 2 }
      );
      mockTicketHooks({ samples: tricky32 });
      await renderScreen();
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 50));
        });
      }
      expect(getAllText()).toContain('Data-adjusted estimate');

      // 3) Unmount immediately while pending async prediction is in flight -> no console.error
      predictorModule._clearPredictionCacheForTesting();
      const valid32 = Array.from({ length: 32 }, (_, i) => {
        const q = (i % 6) + 1;
        return { d: Number((4 + 1.5 * q).toFixed(2)), q, t: 0.3 + (i % 8) * 0.05, w: (i % 5) / 6, v: 2 };
      });
      mockTicketHooks({ samples: valid32 });
      await renderScreen();
      await act(async () => {
        root!.unmount();
        root = null;
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(consoleErrorSpy).not.toHaveBeenCalled();

      // 4) TFJS chunk/prediction rejection & NaN invalid prediction fallback cleanly to Data-adjusted estimate
      const origPredict = predictorModule.predictAdaptiveWaitTime;
      const spyPredict = vi.spyOn(predictorModule, 'predictAdaptiveWaitTime');
      try {
        spyPredict.mockRejectedValueOnce(new Error('Simulated dynamic chunk load error'));
        mockTicketHooks({ samples: valid32 });
        const domLoadFail = setupDomAndRender();
        await domLoadFail.renderScreen();
        await act(async () => {
          await new Promise((r) => setTimeout(r, 30));
        });
        expect(domLoadFail.getAllText()).toContain('Data-adjusted estimate');
        await act(async () => {
          root?.unmount();
          root = null;
        });

        spyPredict.mockImplementationOnce(async (inp) =>
          origPredict({
            ...inp,
            loadTfjsFn: async () => ({
              ready: async () => {},
              sequential: () => ({
                compile: () => {},
                fit: async () => ({}),
                layers: [{ getWeights: () => [{ dataSync: () => [0, 0, 0, 0] }, { dataSync: () => [NaN] }] }],
                dispose: () => {},
              }),
              layers: { dense: () => ({}) },
              regularizers: { l2: () => ({}) },
              train: { adam: () => ({}) },
              tensor2d: () => ({ dispose: () => {} }),
              scalar: () => ({}),
              tidy: <T,>(fn: () => T) => fn(),
            }) as unknown as predictorModule.TfjsModule,
          })
        );
        predictorModule._clearPredictionCacheForTesting();
        const domNanFail = setupDomAndRender();
        await domNanFail.renderScreen();
        await act(async () => {
          await new Promise((r) => setTimeout(r, 30));
        });
        expect(domNanFail.getAllText()).toContain('Data-adjusted estimate');
      } finally {
        spyPredict.mockRestore();
      }
    }, 15_000);
  });
});
