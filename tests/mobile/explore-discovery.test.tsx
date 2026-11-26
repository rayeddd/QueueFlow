import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  fetchDiscoveryEvents,
  deduplicateEvents,
  isAppointmentEvent,
  isLiveQueueEvent,
  type DiscoveryEventItem,
} from '../../mobile/src/lib/api';
import { EVENT_CATEGORIES, EVENT_CATEGORY_VALUES } from '../../mobile/src/lib/categories';
import { EventCard } from '../../mobile/src/components/events/EventCard';
import { EventCardSkeleton } from '../../mobile/src/components/events/EventCardSkeleton';
import { ActiveTicketBanner } from '../../mobile/src/components/events/ActiveTicketBanner';
import {
  ExploreScreen,
  discoveryReducer,
  type DiscoveryState,
} from '../../mobile/src/screens/ExploreScreen';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as NavContext from '../../mobile/src/context/NavigationContext';

// Mock Navigation Context
vi.mock('../../mobile/src/context/NavigationContext', () => ({
  useNavigation: vi.fn().mockReturnValue({
    activeTab: 'explore',
    activeDetail: null,
    currentRoute: null,
    tabStacks: { explore: [], activity: [], host: [], profile: [] },
    selectTab: vi.fn(),
    openTicketDetail: vi.fn(),
    openAppointmentDetail: vi.fn(),
    pushRoute: vi.fn(),
    popRoute: vi.fn(),
    replaceRoute: vi.fn(),
    returnToTab: vi.fn(),
    goBack: vi.fn(),
    registerModal: vi.fn(() => () => {}),
  }),
  useOptionalNavigation: vi.fn().mockReturnValue({
    pushRoute: vi.fn(),
  }),
}));

// Mock useMyTickets
vi.mock('../../mobile/src/hooks/useMyTickets', () => ({
  useMyTickets: vi.fn().mockReturnValue({
    activeTickets: [],
    historyTickets: [],
    appointments: [],
    loading: false,
    isRefreshing: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

// Helper mock factory for events
function createMockEvent(id: string, overrides: Partial<DiscoveryEventItem> = {}): DiscoveryEventItem {
  return {
    id,
    title: `Event ${id}`,
    hostDisplayName: 'Metro Health Host',
    description: `Comprehensive description for event ${id}`,
    category: 'CLINIC',
    status: 'ACTIVE',
    coverImageUrl: 'https://storage.googleapis.com/queueflow-test/banner.jpg',
    youtubeVideoUrl: null,
    supportedModes: ['LIVE_QUEUE'],
    location: {
      placeName: 'Main Campus Suite 101',
      address: '100 Medical Blvd',
      lat: 37.77,
      lng: -122.42,
    },
    schedule: {
      type: 'WEEKLY',
      timezone: 'America/New_York',
    },
    ratingMetrics: {
      average: 4.8,
      count: 15,
    },
    createdAt: '2026-10-23T12:00:00.000Z',
    ...overrides,
  };
}

describe('Task 10.4.5 Stage 6.3.5: Explore Screen Discovery Feed Parity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useMyTicketsModule.useMyTickets).mockReturnValue({
      activeTickets: [],
      historyTickets: [],
      appointments: [],
      loading: false,
      isRefreshing: false,
      error: null,
      refresh: vi.fn(),
    });
    vi.mocked(NavContext.useNavigation).mockReturnValue({
      activeTab: 'explore',
      activeDetail: null,
      currentRoute: null,
      tabStacks: { explore: [], activity: [], host: [], profile: [] },
      selectTab: vi.fn(),
      openTicketDetail: vi.fn(),
      openAppointmentDetail: vi.fn(),
      pushRoute: vi.fn(),
      popRoute: vi.fn(),
      replaceRoute: vi.fn(),
      returnToTab: vi.fn(),
      goBack: vi.fn(),
      registerModal: vi.fn(() => () => {}),
    });
  });

  describe('1. API Client — fetchDiscoveryEvents()', () => {
    it('constructs correct URL and query parameters for category, limit, and cursor', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');
      let capturedUrl = '';

      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (input) => {
        capturedUrl = String(input);
        return new Response(
          JSON.stringify({
            data: [createMockEvent('ev-1')],
            metadata: { nextCursor: 'ev-cursor-1', count: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await fetchDiscoveryEvents({
        category: 'CLINIC',
        limit: 15,
        cursor: 'cursor-doc-99',
      });

      expect(capturedUrl).toContain('http://10.0.2.2:3000/api/v1/events?');
      expect(capturedUrl).toContain('category=CLINIC');
      expect(capturedUrl).toContain('limit=15');
      expect(capturedUrl).toContain('cursor=cursor-doc-99');
      expect(result.items).toHaveLength(1);
      expect(result.nextCursor).toBe('ev-cursor-1');
      expect(result.count).toBe(1);
    });

    it('safely handles missing or null metadata and optional fields without fabrication', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');

      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'ev-minimal',
                title: 'Minimal Event',
                status: 'ACTIVE',
                supportedModes: ['APPOINTMENT'],
                // All optional/nullable fields missing or null
                hostDisplayName: null,
                description: null,
                category: null,
                coverImageUrl: null,
                location: null,
                schedule: null,
                ratingMetrics: null,
                createdAt: null,
              },
            ],
            metadata: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await fetchDiscoveryEvents();
      expect(result.items).toHaveLength(1);
      const ev = result.items[0];
      expect(ev.id).toBe('ev-minimal');
      expect(ev.title).toBe('Minimal Event');
      expect(ev.hostDisplayName).toBe('Unknown Host');
      expect(ev.coverImageUrl).toBeNull();
      expect(ev.location).toBeNull();
      expect(ev.schedule).toBeNull();
      expect(ev.ratingMetrics).toBeNull();
      expect(result.nextCursor).toBeNull();
      expect(result.count).toBe(1);
    });

    it('handles HTTP 400 error cleanly preserving server error message', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Incompatible cursor: category mismatch' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      await expect(fetchDiscoveryEvents({ category: 'CLINIC', cursor: 'bad-cursor' })).rejects.toThrow(
        'Incompatible cursor: category mismatch'
      );
    });

    it('handles HTTP 500 internal server error safely', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Internal server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      await expect(fetchDiscoveryEvents()).rejects.toThrow('Internal server error');
    });

    it('handles network connection failure gracefully', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');

      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await expect(fetchDiscoveryEvents()).rejects.toThrow('Network connection failed: Failed to fetch');
    });

    it('deduplicates events across paginated cursor loads preserving existing order', () => {
      const page1: DiscoveryEventItem[] = [
        createMockEvent('1'),
        createMockEvent('2'),
        createMockEvent('3'),
      ];
      const page2: DiscoveryEventItem[] = [
        createMockEvent('2'), // Duplicate
        createMockEvent('4'),
        createMockEvent('3'), // Duplicate
        createMockEvent('5'),
      ];

      const combined = deduplicateEvents(page1, page2);
      expect(combined.map((e) => e.id)).toEqual(['1', '2', '3', '4', '5']);
    });
  });

  describe('2. Single-Mode & Filtering Logic', () => {
    it('isAppointmentEvent identifies appointment-only events strictly', () => {
      expect(isAppointmentEvent({ supportedModes: ['APPOINTMENT'] })).toBe(true);
      expect(isAppointmentEvent({ supportedModes: ['LIVE_QUEUE'] })).toBe(false);
      expect(isAppointmentEvent({ supportedModes: ['LIVE_QUEUE', 'APPOINTMENT'] })).toBe(false);
      expect(isAppointmentEvent({ supportedModes: ['UNKNOWN_MODE'] })).toBe(false);
      expect(isAppointmentEvent({})).toBe(false);
    });

    it('isLiveQueueEvent identifies live queue events strictly', () => {
      expect(isLiveQueueEvent({ supportedModes: ['LIVE_QUEUE'] })).toBe(true);
      expect(isLiveQueueEvent({ supportedModes: ['APPOINTMENT'] })).toBe(false);
      expect(isLiveQueueEvent({ supportedModes: ['LIVE_QUEUE', 'APPOINTMENT'] })).toBe(false);
      expect(isLiveQueueEvent({ supportedModes: ['OTHER'] })).toBe(false);
      expect(isLiveQueueEvent({})).toBe(false);
    });

    it('contains all 6 canonical categories matching web discovery', () => {
      expect(EVENT_CATEGORY_VALUES).toEqual([
        'CLINIC',
        'RETAIL',
        'OFFICE',
        'EDUCATION',
        'EVENT',
        'OTHER',
      ]);
      expect(EVENT_CATEGORIES).toHaveLength(6);
    });

    it('filters events across title, description, host, and location place name', () => {
      const events: DiscoveryEventItem[] = [
        createMockEvent('1', { title: 'Cardiology Walk-in', description: 'General clinic' }),
        createMockEvent('2', { title: 'General Service', description: 'Pediatric care clinic' }),
        createMockEvent('3', { hostDisplayName: 'Dr. Henderson' }),
        createMockEvent('4', { location: { placeName: 'Annex North Wing' } }),
      ];

      function filterByQuery(q: string) {
        const query = q.toLowerCase().trim();
        return events.filter(
          (ev) =>
            ev.title.toLowerCase().includes(query) ||
            ev.description.toLowerCase().includes(query) ||
            ev.hostDisplayName.toLowerCase().includes(query) ||
            ev.location?.placeName?.toLowerCase().includes(query)
        );
      }

      expect(filterByQuery('cardiology')).toHaveLength(1);
      expect(filterByQuery('pediatric')).toHaveLength(1);
      expect(filterByQuery('henderson')).toHaveLength(1);
      expect(filterByQuery('annex north')).toHaveLength(1);
      expect(filterByQuery('nonexistent')).toHaveLength(0);
    });

    it('mode filtering isolates live queues and appointments without classifying unknown modes as live queues', () => {
      const events: DiscoveryEventItem[] = [
        createMockEvent('1', { supportedModes: ['LIVE_QUEUE'] }),
        createMockEvent('2', { supportedModes: ['APPOINTMENT'] }),
        createMockEvent('3', { supportedModes: ['UNKNOWN_CUSTOM'] }),
      ];

      const walkInEvents = events.filter((e) => isLiveQueueEvent(e));
      const apptEvents = events.filter((e) => isAppointmentEvent(e));

      expect(walkInEvents.map((e) => e.id)).toEqual(['1']);
      expect(apptEvents.map((e) => e.id)).toEqual(['2']);
      expect(walkInEvents.some((e) => e.id === '3')).toBe(false);
      expect(apptEvents.some((e) => e.id === '3')).toBe(false);
    });
  });

  describe('3. Component Presentation — EventCard', () => {
    it('renders single-column card with title, host, category, status, and metadata', () => {
      const event = createMockEvent('ev-test-1', {
        title: 'Walk-in Triage Center',
        category: 'CLINIC',
        hostDisplayName: 'Dr. Johnson',
        description: 'Rapid drop-in assessment clinic.',
        location: { placeName: 'Building C Room 4' },
        schedule: { timezone: 'America/Chicago' },
        ratingMetrics: { average: 4.9, count: 42 },
      });

      const html = renderToStaticMarkup(<EventCard event={event} />);

      expect(html).toContain('Walk-in Triage Center');
      expect(html).toContain('Hosted by Dr. Johnson');
      expect(html).toContain('CLINIC');
      expect(html).toContain('Active');
      expect(html).toContain('Rapid drop-in assessment clinic.');
      expect(html).toContain('Building C Room 4');
      expect(html).toContain('Timezone: America/Chicago');
      expect(html).toContain('4.9');
      expect(html).toContain('(42)');
      expect(html).toContain('Live Queue');
      expect(html).toContain('View Event Details');
    });

    it('renders appointment badge and View Event Details button for appointment events', () => {
      const event = createMockEvent('ev-test-appt', {
        title: 'Specialist Consultation',
        supportedModes: ['APPOINTMENT'],
      });

      const html = renderToStaticMarkup(<EventCard event={event} />);

      expect(html).toContain('Appointment');
      expect(html).toContain('View Event Details');
      expect(html).not.toContain('Coming Soon');
      expect(html).not.toContain('Live Queue');
    });

    it('renders fallback QueueFlowLogo when coverImageUrl is null or empty', () => {
      const event = createMockEvent('ev-test-noimg', {
        coverImageUrl: null,
      });

      const html = renderToStaticMarkup(<EventCard event={event} />);

      expect(html).toContain('data-testid="event-card-fallback-ev-test-noimg"');
      expect(html).toContain('viewBox="0 0 512 512"'); // Canonical QueueFlow icon
      expect(html).not.toContain('<img');
    });

    it('renders img element when coverImageUrl is provided', () => {
      const event = createMockEvent('ev-test-img', {
        coverImageUrl: 'https://example.com/banner.png',
      });

      const html = renderToStaticMarkup(<EventCard event={event} />);

      expect(html).toContain('<img');
      expect(html).toContain('src="https://example.com/banner.png"');
    });
  });

  describe('4. Component Presentation — EventCardSkeleton', () => {
    it('renders skeleton loader with pulse animation and accessible hidden attribute', () => {
      const html = renderToStaticMarkup(<EventCardSkeleton />);

      expect(html).toContain('data-testid="event-card-skeleton"');
      expect(html).toContain('animate-pulse');
      expect(html).toContain('aria-hidden="true"');
    });
  });

  describe('5. ActiveTicketBanner Integration', () => {
    it('renders banner when user has an active ticket', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [
          {
            id: 'tkt-live-101',
            eventId: 'ev-live-99',
            eventTitle: 'General Registration',
            eventCategory: 'OFFICE',
            status: 'WAITING',
            displayToken: 'A-42',
            tokenSequence: 42,
            sessionId: 'ses-1',
            type: 'QUEUE',
            createdAt: '2026-10-23T12:00:00.000Z',
          },
        ],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const html = renderToStaticMarkup(<ActiveTicketBanner />);

      expect(html).toContain('data-testid="active-ticket-banner"');
      expect(html).toContain('Live Ticket in Progress');
      expect(html).toContain('A-42');
      expect(html).toContain('General Registration');
      expect(html).toContain('View Ticket');
    });

    it('renders null when there are no active tickets', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const html = renderToStaticMarkup(<ActiveTicketBanner />);

      expect(html).toBe('');
    });
  });

  describe('6. ExploreScreen Shell & Content', () => {
    it('renders header hero, search bar, mode controls, and category filters', () => {
      const html = renderToStaticMarkup(<ExploreScreen />);

      // Hero
      expect(html).toContain('Intelligent Virtual Queues');
      expect(html).toContain('A queue should not feel like waiting.');
      expect(html).toContain('It should feel like progress.');

      // Search input
      expect(html).toContain('id="mobile-event-search"');
      expect(html).toContain('Search by name, place, or host...');

      // Mode filters
      expect(html).toContain('All Modes');
      expect(html).toContain('Walk-in');
      expect(html).toContain('Appointments');

      // Category carousel
      expect(html).toContain('All Categories');
      expect(html).toContain('Clinic');
      expect(html).toContain('Retail');
      expect(html).toContain('Office');
      expect(html).toContain('Education');
      expect(html).toContain('Event');
      expect(html).toContain('Other');

      // Does NOT render old mock cards or backend connectivity card
      expect(html).not.toContain('Academic Advising');
      expect(html).not.toContain('Financial Aid Desk');
      expect(html).not.toContain('Backend Probes');
      expect(html).not.toContain('Next.js Backend Probes');
    });

    it('renders loading skeletons during initial state', () => {
      const html = renderToStaticMarkup(<ExploreScreen />);
      expect(html).toContain('data-testid="discovery-loading-skeletons"');
    });

    it('renders "No Matches in Loaded Events" and Load More button when filters match 0 but nextCursor exists', () => {
      const html = renderToStaticMarkup(
        <ExploreScreen
          initialStateOverride={{
            events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
            nextCursor: 'cursor_page_2',
            loading: false,
            isLoadingMore: false,
            error: null,
            loadMoreError: null,
          }}
          initialSearchQuery="cardiology"
        />
      );
      expect(html).toContain('No Matches in Loaded Events');
      expect(html).toContain(
        'No matching events found in the items loaded so far. Load more events or adjust your filters.'
      );
      expect(html).toContain('data-testid="load-more-button"');
      expect(html).toContain('Load More Events');
    });
  });

  describe('7. Search-Aware Pagination & Deduplication (Stage 6.3.5 Final Correction)', () => {
    describe('Scenario 5: Intra-page and cross-page deduplication', () => {
      it('eliminates duplicates occurring within the incoming page itself', () => {
        const existing: DiscoveryEventItem[] = [createMockEvent('ev-1')];
        const incoming: DiscoveryEventItem[] = [
          createMockEvent('ev-2', { title: 'Cardiology 1' }),
          createMockEvent('ev-2', { title: 'Cardiology 1 Duplicate' }),
          createMockEvent('ev-3', { title: 'Dermatology' }),
          createMockEvent('ev-3', { title: 'Dermatology Duplicate' }),
        ];

        const result = deduplicateEvents(existing, incoming);
        expect(result.map((e) => e.id)).toEqual(['ev-1', 'ev-2', 'ev-3']);
      });

      it('eliminates cross-page duplicates while preserving existing items and order', () => {
        const existing: DiscoveryEventItem[] = [
          createMockEvent('ev-1'),
          createMockEvent('ev-2'),
        ];
        const incoming: DiscoveryEventItem[] = [
          createMockEvent('ev-2'), // cross-page dup
          createMockEvent('ev-3'),
          createMockEvent('ev-1'), // cross-page dup
          createMockEvent('ev-3'), // intra-page dup
          createMockEvent('ev-4'),
        ];

        const result = deduplicateEvents(existing, incoming);
        expect(result.map((e) => e.id)).toEqual(['ev-1', 'ev-2', 'ev-3', 'ev-4']);
      });
    });

    describe('Scenario 1: Search with 0 matches on page 1 displays Load More when nextCursor exists', () => {
      it('shows "No Matches in Loaded Events", explanation, clear-filters, and Load More action', () => {
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={{
              events: [
                createMockEvent('ev-1', { title: 'Pediatric Care' }),
                createMockEvent('ev-2', { title: 'General Dentistry' }),
              ],
              nextCursor: 'cursor_p2',
              loading: false,
              isLoadingMore: false,
              error: null,
              loadMoreError: null,
            }}
            initialSearchQuery="ophthalmology"
          />
        );

        expect(html).toContain('data-testid="discovery-empty-filter"');
        expect(html).toContain('No Matches in Loaded Events');
        expect(html).toContain(
          'No matching events found in the items loaded so far. Load more events or adjust your filters.'
        );
        expect(html).toContain('Clear All Filters');
        expect(html).toContain('data-testid="load-more-button"');
        expect(html).toContain('Load More Events');
        expect(html).not.toContain('No Matching Queues Found');
      });
    });

    describe('Scenario 2: Preserving search query across pagination and displaying matching event on next page', () => {
      it('evaluates newly appended events against preserved search query immediately', () => {
        // Page 1 loaded with no match for 'cardiology'
        const stateP1: DiscoveryState = {
          events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
          nextCursor: 'cur-p2',
          loading: false,
          isLoadingMore: false,
          error: null,
          loadMoreError: null,
        };

        // Page 2 loaded via LOAD_MORE_SUCCESS brings Cardiology Clinic
        const stateP2 = discoveryReducer(stateP1, {
          type: 'LOAD_MORE_SUCCESS',
          payload: {
            events: [createMockEvent('ev-2', { title: 'Cardiology Center' })],
            nextCursor: null,
          },
        });

        expect(stateP2.events).toHaveLength(2);
        expect(stateP2.nextCursor).toBeNull();

        // Render with preserved search query 'cardiology'
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={stateP2}
            initialSearchQuery="cardiology"
          />
        );

        // Matching event from page 2 is immediately displayed
        expect(html).toContain('data-testid="discovery-events-list"');
        expect(html).toContain('Cardiology Center');
        expect(html).not.toContain('Dental Clinic');
        expect(html).not.toContain('data-testid="discovery-empty-filter"');
        expect(html).not.toContain('No Matches in Loaded Events');
      });
    });

    describe('Scenario 3: Pagination disappears when no next cursor', () => {
      it('retains final empty-search state and hides Load More button when nextCursor is null', () => {
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={{
              events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
              nextCursor: null, // No more pages
              loading: false,
              isLoadingMore: false,
              error: null,
              loadMoreError: null,
            }}
            initialSearchQuery="nonexistent-query"
          />
        );

        expect(html).toContain('data-testid="discovery-empty-filter"');
        expect(html).toContain('No Matching Queues Found');
        expect(html).toContain(
          'No active services match your current filters. Try searching with a different term or clearing your filters.'
        );
        expect(html).toContain('Clear All Filters');
        expect(html).not.toContain('No Matches in Loaded Events');
        expect(html).not.toContain('data-testid="load-more-button"');
      });

      it('hides Load More button on populated list when nextCursor is null', () => {
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={{
              events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
              nextCursor: null,
              loading: false,
              isLoadingMore: false,
              error: null,
              loadMoreError: null,
            }}
          />
        );

        expect(html).toContain('data-testid="discovery-events-list"');
        expect(html).toContain('Dental Clinic');
        expect(html).not.toContain('data-testid="load-more-button"');
      });
    });

    describe('Scenario 4: Loading, error, retry, and category behavior intact', () => {
      it('manages loading more state and renders loading indicator', () => {
        const baseState: DiscoveryState = {
          events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
          nextCursor: 'cur-2',
          loading: false,
          isLoadingMore: false,
          error: null,
          loadMoreError: null,
        };

        const loadingState = discoveryReducer(baseState, { type: 'LOAD_MORE_START' });
        expect(loadingState.isLoadingMore).toBe(true);
        expect(loadingState.loadMoreError).toBeNull();

        const html = renderToStaticMarkup(
          <ExploreScreen initialStateOverride={loadingState} />
        );

        expect(html).toContain('data-testid="load-more-button"');
        expect(html).toContain('Loading more events...');
        expect(html).toContain('disabled=""');
      });

      it('manages load more error state and preserves Load More button for retry', () => {
        const baseState: DiscoveryState = {
          events: [createMockEvent('ev-1', { title: 'Dental Clinic' })],
          nextCursor: 'cur-2',
          loading: false,
          isLoadingMore: true,
          error: null,
          loadMoreError: null,
        };

        const errorState = discoveryReducer(baseState, {
          type: 'LOAD_MORE_ERROR',
          payload: { error: 'Connection timeout. Tap to retry.' },
        });

        expect(errorState.isLoadingMore).toBe(false);
        expect(errorState.loadMoreError).toBe('Connection timeout. Tap to retry.');

        const html = renderToStaticMarkup(
          <ExploreScreen initialStateOverride={errorState} />
        );

        expect(html).toContain('data-testid="load-more-error"');
        expect(html).toContain('Connection timeout. Tap to retry.');
        expect(html).toContain('data-testid="load-more-button"');
        expect(html).toContain('Load More Events');
      });

      it('resets state properly when switching category', () => {
        const populatedState: DiscoveryState = {
          events: [createMockEvent('ev-1'), createMockEvent('ev-2')],
          nextCursor: 'cur-3',
          loading: false,
          isLoadingMore: false,
          error: 'old error',
          loadMoreError: 'old load more error',
        };

        const resetState = discoveryReducer(populatedState, { type: 'RESET_FOR_CATEGORY' });
        expect(resetState.loading).toBe(true);
        expect(resetState.events).toEqual([]);
        expect(resetState.nextCursor).toBeNull();
        expect(resetState.error).toBeNull();
        expect(resetState.loadMoreError).toBeNull();
      });

      it('renders empty catalogue view when server returns 0 events for category', () => {
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={{
              events: [],
              nextCursor: null,
              loading: false,
              isLoadingMore: false,
              error: null,
              loadMoreError: null,
            }}
            initialCategory="CLINIC"
          />
        );

        expect(html).toContain('data-testid="discovery-empty-catalogue"');
        expect(html).toContain('No Active Queues Found');
        expect(html).toContain('View All Categories');
      });

      it('renders error view with retry action when initial fetch fails', () => {
        const html = renderToStaticMarkup(
          <ExploreScreen
            initialStateOverride={{
              events: [],
              nextCursor: null,
              loading: false,
              isLoadingMore: false,
              error: 'Failed to fetch discovery events',
              loadMoreError: null,
            }}
          />
        );

        expect(html).toContain('data-testid="discovery-error-state"');
        expect(html).toContain('Unable to Load Events');
        expect(html).toContain('Failed to fetch discovery events');
        expect(html).toContain('Try Again');
      });
    });
  });
});
