import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createMobileTrpcClient,
  type ReviewItem,
  type DiscoveryEventItem,
} from '../../mobile/src/lib/api';
import {
  RATING_COMMENT_MAX_LENGTH,
  mergePaginatedReviews,
  formatRatingError,
} from '../../mobile/src/hooks/useEventRatings';
import {
  StarSelector,
  RatingSummaryCard,
  ReviewCardItem,
  RatingFormFields,
  RatingFormModal,
  EventRatingSection,
  EventRatingsModal,
} from '../../mobile/src/components/ratings/EventRatingSection';
import { EventCard } from '../../mobile/src/components/events/EventCard';
import { TicketDetailScreen } from '../../mobile/src/screens/TicketDetailScreen';
import { AppointmentDetailScreen } from '../../mobile/src/screens/AppointmentDetailScreen';
import { MyActivityScreen } from '../../mobile/src/screens/MyActivityScreen';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import * as mobileFirebase from '../../mobile/src/lib/firebase';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: vi.fn().mockReturnValue({
    user: { uid: 'usr_attendee_mobile', isAnonymous: false },
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: true,
    ensureAnonymousUser: vi.fn(),
    getIdToken: vi.fn().mockResolvedValue('mock-id-token'),
  }),
}));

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

describe('Stage C — Mobile Rating, Review & Completed-Visit Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('1. Mobile API Client & Bearer Authentication', () => {
    it('sends Bearer ID token for authenticated Firebase users across rating queries and mutations', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');
      const getIdTokenMock = vi.fn().mockResolvedValue('firebase-jwt-registered');

      vi.spyOn(mobileFirebase, 'getMobileFirebaseClient').mockReturnValue({
        isConfigured: true,
        app: {} as never,
        firestore: null,
        auth: {
          currentUser: {
            uid: 'uid_registered',
            isAnonymous: false,
            getIdToken: getIdTokenMock,
          },
        } as never,
      });

      let capturedUrl = '';
      let capturedHeaders: HeadersInit | undefined;
      let capturedBody = '';

      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = init?.headers;
        capturedBody = String(init?.body || '');
        return new Response(
          JSON.stringify([
            {
              result: {
                data: {
                  eventId: 'evt-1',
                  score: 5,
                  comment: 'Smooth check-in',
                  isUpdate: false,
                  metrics: { average: 5, count: 1 },
                },
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const client = createMobileTrpcClient();
      const res = await client.ratings.submit.mutate({
        eventId: 'evt-1',
        score: 5,
        comment: 'Smooth check-in',
      });

      expect(getIdTokenMock).toHaveBeenCalledTimes(1);
      expect(capturedUrl).toContain('http://10.0.2.2:3000/api/trpc/ratings.submit');
      expect((capturedHeaders as Record<string, string>)['authorization'] || (capturedHeaders as Record<string, string>)['Authorization']).toBe(
        'Bearer firebase-jwt-registered'
      );
      expect(capturedBody).toContain('"eventId":"evt-1"');
      expect(capturedBody).toContain('"score":5');
      expect(res.metrics).toEqual({ average: 5, count: 1 });
    });

    it('preserves anonymous Firebase user Bearer authentication and handles cursor pagination', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');
      const getIdTokenMock = vi.fn().mockResolvedValue('firebase-jwt-anon');

      vi.spyOn(mobileFirebase, 'getMobileFirebaseClient').mockReturnValue({
        isConfigured: true,
        app: {} as never,
        firestore: null,
        auth: {
          currentUser: {
            uid: 'uid_anon_789',
            isAnonymous: true,
            getIdToken: getIdTokenMock,
          },
        } as never,
      });

      let capturedUrl = '';
      let capturedAuthHeader = '';

      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (input, init) => {
        capturedUrl = String(input);
        const h = init?.headers as Record<string, string> | undefined;
        capturedAuthHeader = h?.['Authorization'] || h?.['authorization'] || '';
        return new Response(
          JSON.stringify([
            {
              result: {
                data: {
                  reviews: [
                    {
                      id: 'rev_abc',
                      score: 4,
                      comment: null,
                      createdAt: '2026-11-20T12:00:00.000Z',
                    },
                  ],
                  nextCursor: 'encrypted-cursor-page-2',
                },
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const client = createMobileTrpcClient();
      const page = await client.ratings.listReviews.query({
        eventId: 'evt-anon',
        limit: 10,
        cursor: 'encrypted-cursor-page-1',
      });

      expect(getIdTokenMock).toHaveBeenCalledTimes(1);
      expect(capturedUrl).toContain('ratings.listReviews');
      expect(decodeURIComponent(capturedUrl)).toContain('encrypted-cursor-page-1');
      expect(capturedAuthHeader).toBe('Bearer firebase-jwt-anon');
      expect(page.reviews).toHaveLength(1);
      expect(page.nextCursor).toBe('encrypted-cursor-page-2');
    });

    it('propagates backend tRPC errors such as host self-rating restriction cleanly', async () => {
      vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');

      vi.spyOn(mobileFirebase, 'getMobileFirebaseClient').mockReturnValue({
        isConfigured: true,
        app: {} as never,
        firestore: null,
        auth: {
          currentUser: {
            uid: 'uid_host',
            isAnonymous: false,
            getIdToken: vi.fn().mockResolvedValue('host-token'),
          },
        } as never,
      });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              error: {
                message: 'Event hosts cannot rate their own event.',
                code: -32003,
                data: { code: 'FORBIDDEN', httpStatus: 403, path: 'ratings.submit' },
              },
            },
          ]),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const client = createMobileTrpcClient();
      await expect(
        client.ratings.submit.mutate({ eventId: 'evt-host', score: 5 })
      ).rejects.toThrow('Event hosts cannot rate their own event.');
    });
  });

  describe('2. Reusable Rating Components & Helpers', () => {
    it('renders accessible 1-5 StarSelector buttons with radiogroup semantics', () => {
      const html = renderToStaticMarkup(
        <StarSelector value={4} onChange={vi.fn()} />
      );

      expect(html).toContain('role="radiogroup"');
      expect(html).toContain('data-testid="star-option-1"');
      expect(html).toContain('data-testid="star-option-5"');
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain('4/5 · Very Good');
      expect(html).toContain('min-w-[44px] min-h-[44px]');
    });

    it('renders optional written comment textarea with 500-char limit indicator and submit error alert', () => {
      const html = renderToStaticMarkup(
        <RatingFormFields
          initialScore={5}
          initialComment="Fast service"
          isEditing={true}
          submitting={false}
          submitError="Event hosts cannot rate their own event."
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
        />
      );

      expect(RATING_COMMENT_MAX_LENGTH).toBe(500);
      expect(html).toContain('maxLength="500"');
      expect(html).toContain('12/500');
      expect(html).toContain('Fast service');
      expect(html).toContain('Update Rating');
      expect(html).toContain('Event hosts cannot rate their own event.');
      expect(html).toContain('role="alert"');
    });

    it('renders written reviews vs star-only reviews cleanly with anonymized Verified Attendee label', () => {
      const writtenHtml = renderToStaticMarkup(
        <ReviewCardItem
          review={{
            id: 'rev_written',
            score: 5,
            comment: 'Friendly staff and accurate wait estimate.',
            createdAt: '2026-11-20T10:00:00.000Z',
          }}
        />
      );
      expect(writtenHtml).toContain('Friendly staff and accurate wait estimate.');
      expect(writtenHtml).toContain('Verified Attendee');
      expect(writtenHtml).not.toContain('Star rating only');

      const starOnlyHtml = renderToStaticMarkup(
        <ReviewCardItem
          review={{
            id: 'rev_star_only',
            score: 4,
            comment: null,
            createdAt: '2026-11-20T10:00:00.000Z',
          }}
        />
      );
      expect(starOnlyHtml).toContain('Star rating only');
      expect(starOnlyHtml).toContain('Verified Attendee');
      expect(starOnlyHtml).not.toContain('uid');
    });

    it('renders summary card unrated vs rated states accurately', () => {
      const emptyHtml = renderToStaticMarkup(<RatingSummaryCard average={0} count={0} />);
      expect(emptyHtml).toContain('No ratings yet');
      expect(emptyHtml).toContain('—');

      const ratedHtml = renderToStaticMarkup(<RatingSummaryCard average={4.7} count={14} />);
      expect(ratedHtml).toContain('4.7');
      expect(ratedHtml).toContain('14 ratings');
    });

    it('renders loading, summary error, empty reviews, and Load More pagination button', () => {
      const loadingHtml = renderToStaticMarkup(
        <EventRatingSection eventId="evt-load" initialLoading={true} />
      );
      expect(loadingHtml).toContain('data-testid="mobile-rating-loading"');
      expect(loadingHtml).toContain('Loading rating summary...');

      const errorHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt-err"
          initialSummaryError="Network connection error. Please check your connection and try again."
        />
      );
      expect(errorHtml).toContain('data-testid="mobile-rating-summary-error"');
      expect(errorHtml).toContain('Retry');

      const paginatedHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt-paginated"
          initialSummary={{
            eventId: 'evt-paginated',
            average: 4.5,
            count: 2,
            userRating: null,
            canRate: false,
            eligibleTicketId: null,
          }}
          initialReviews={[
            { id: 'rev_1', score: 5, comment: 'Great!', createdAt: '2026-11-20T10:00:00Z' },
          ]}
          initialNextCursor="opaque-cursor-2"
        />
      );
      expect(paginatedHtml).toContain('data-testid="mobile-reviews-load-more"');
      expect(paginatedHtml).toContain('Load More Reviews');
    });

    it('deduplicates paginated reviews via mergePaginatedReviews and formats rating errors safely', () => {
      const page1: ReviewItem[] = [
        { id: 'rev_1', score: 5, comment: 'One', createdAt: '2026-11-20T10:00:00Z' },
        { id: 'rev_2', score: 4, comment: null, createdAt: '2026-11-19T10:00:00Z' },
      ];
      const page2: ReviewItem[] = [
        { id: 'rev_2', score: 4, comment: null, createdAt: '2026-11-19T10:00:00Z' },
        { id: 'rev_3', score: 5, comment: 'Three', createdAt: '2026-11-18T10:00:00Z' },
      ];

      expect(mergePaginatedReviews(page1, page2).map((r) => r.id)).toEqual([
        'rev_1',
        'rev_2',
        'rev_3',
      ]);

      expect(formatRatingError(new Error('Event hosts cannot rate their own event.'))).toBe(
        'Event hosts cannot rate their own event.'
      );
      expect(formatRatingError(new Error('Invalid reviews cursor.'))).toContain(
        'Unable to load older reviews'
      );
      expect(formatRatingError(new Error('TypeError: Failed to fetch'))).toContain(
        'Network connection error'
      );
    });

    it('renders RatingFormModal and EventRatingsModal when open', () => {
      const formModalHtml = renderToStaticMarkup(
        <RatingFormModal
          isOpen={true}
          eventTitle="Advising Desk"
          existingRating={null}
          submitting={false}
          submitError={null}
          onSubmit={vi.fn()}
          onClose={vi.fn()}
        />
      );
      expect(formModalHtml).toContain('data-testid="rating-form-modal"');
      expect(formModalHtml).toContain('Rate Your Visit');
      expect(formModalHtml).toContain('Advising Desk');

      const sheetModalHtml = renderToStaticMarkup(
        <EventRatingsModal
          isOpen={true}
          eventId="evt-modal"
          eventTitle="Campus Clinic"
          allowSubmit={false}
          onClose={vi.fn()}
        />
      );
      expect(sheetModalHtml).toContain('data-testid="mobile-event-ratings-modal"');
      expect(sheetModalHtml).toContain('Campus Clinic');
    });
  });

  describe('3. TicketDetailScreen Integration', () => {
    const setupTicketMocks = (status: string) => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: status === 'WAITING' ? [{
          id: 'tkt_1',
          eventId: 'evt_health',
          eventTitle: 'Campus Health Clinic',
          eventCategory: 'CLINIC',
          status: 'WAITING',
          displayToken: 'A-12',
          tokenSequence: 12,
          sessionId: 'sess_1',
          type: 'LIVE_QUEUE',
          createdAt: '2026-11-20T09:00:00Z',
        }] : [],
        historyTickets: status !== 'WAITING' ? [{
          id: 'tkt_1',
          eventId: 'evt_health',
          eventTitle: 'Campus Health Clinic',
          eventCategory: 'CLINIC',
          status: status as 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'SKIPPED',
          displayToken: 'A-12',
          tokenSequence: 12,
          sessionId: 'sess_1',
          type: 'LIVE_QUEUE',
          createdAt: '2026-11-20T09:00:00Z',
        }] : [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt_1',
          status,
          queueData: { tokenSequence: 12, displayToken: 'A-12' },
        },
        session: null,
        peopleAhead: status === 'WAITING' ? 2 : null,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn().mockResolvedValue(undefined),
      });
    };

    it('mounts ratings section on COMPLETED ticket details and supports rating CTA when eligible vs edit vs host block', () => {
      setupTicketMocks('COMPLETED');
      const ticketHtml = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt_health"
            ticketId="tkt_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );
      expect(ticketHtml).toContain('data-testid="mobile-event-ratings-section"');

      // Eligible unrated state
      const eligibleHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt_health"
          isVisitCompleted={true}
          initialSummary={{
            eventId: 'evt_health',
            average: 4.5,
            count: 2,
            userRating: null,
            canRate: true,
            eligibleTicketId: 'tkt_1',
          }}
        />
      );
      expect(eligibleHtml).toContain('data-testid="rate-your-visit-button"');
      expect(eligibleHtml).toContain('Rate your visit');

      // Existing rating editable state
      const editHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt_health"
          isVisitCompleted={true}
          initialSummary={{
            eventId: 'evt_health',
            average: 4.5,
            count: 2,
            userRating: {
              score: 5,
              comment: 'Very quick!',
              createdAt: '2026-11-20T10:00:00Z',
              updatedAt: null,
            },
            canRate: true,
            eligibleTicketId: 'tkt_1',
          }}
        />
      );
      expect(editHtml).toContain('data-testid="edit-rating-button"');
      expect(editHtml).toContain('Edit Rating');
      expect(editHtml).toContain('Very quick!');

      // Host / ineligible state blocks rating CTA gracefully
      const hostIneligibleHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt_health"
          isVisitCompleted={true}
          initialSummary={{
            eventId: 'evt_health',
            average: 4.5,
            count: 2,
            userRating: null,
            canRate: false,
            eligibleTicketId: null,
          }}
        />
      );
      expect(hostIneligibleHtml).not.toContain('data-testid="rate-your-visit-button"');
      expect(hostIneligibleHtml).toContain('data-testid="mobile-rating-ineligible-notice"');
    });

    it('never shows Rate your visit action for WAITING, CANCELLED, SKIPPED, or NO_SHOW queue tickets', () => {
      for (const nonCompleted of ['WAITING', 'NEXT', 'CALLED', 'CANCELLED', 'SKIPPED', 'NO_SHOW']) {
        setupTicketMocks(nonCompleted);
        const html = renderToStaticMarkup(
          <NavigationProvider initialTab="activity">
            <TicketDetailScreen
              eventId="evt_health"
              ticketId="tkt_1"
              originatingTab="activity"
            />
          </NavigationProvider>
        );
        expect(html).not.toContain('data-testid="rate-your-visit-button"');
        expect(html).not.toContain('data-testid="edit-rating-button"');
      }

      const sectionBlockedHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt_health"
          isVisitCompleted={false}
          initialSummary={{
            eventId: 'evt_health',
            average: 4.5,
            count: 2,
            userRating: null,
            canRate: true,
            eligibleTicketId: 'tkt_1',
          }}
        />
      );
      expect(sectionBlockedHtml).not.toContain('data-testid="rate-your-visit-button"');
    });
  });

  describe('4. AppointmentDetailScreen Integration', () => {
    const setupApptMocks = (status: string) => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [],
        appointments: [
          {
            id: 'apt_1',
            eventId: 'evt_advising',
            eventTitle: 'Academic Advising',
            eventCategory: 'OFFICE',
            status,
            type: 'APPOINTMENT',
            sessionId: 'sess_apt',
            apptData: {
              slotId: '1000',
              startTime: '10:00',
              endTime: '10:30',
              displayTime: '10:00 AM - 10:30 AM',
              date: '2026-11-20',
              timezone: 'UTC',
            },
            createdAt: '2026-11-20T09:00:00Z',
          },
        ],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'apt_1',
          status,
          apptData: {
            slotId: '1000',
            startTime: '10:00',
            endTime: '10:30',
            displayTime: '10:00 AM - 10:30 AM',
            date: '2026-11-20',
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
    };

    it('mounts ratings section on COMPLETED appointments and omits rating CTA on incomplete/cancelled/rescheduled/no-show', () => {
      setupApptMocks('COMPLETED');
      const completedHtml = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt_advising"
            ticketId="apt_1"
            originatingTab="activity"
          />
        </NavigationProvider>
      );
      expect(completedHtml).toContain('data-testid="mobile-event-ratings-section"');
      expect(completedHtml).toContain('Appointment Concluded');

      for (const nonCompleted of ['BOOKED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED']) {
        setupApptMocks(nonCompleted);
        const html = renderToStaticMarkup(
          <NavigationProvider initialTab="activity">
            <AppointmentDetailScreen
              eventId="evt_advising"
              ticketId="apt_1"
              originatingTab="activity"
            />
          </NavigationProvider>
        );
        expect(html).not.toContain('data-testid="rate-your-visit-button"');
        expect(html).not.toContain('data-testid="edit-rating-button"');
      }
    });
  });

  describe('5. MyActivityScreen History & Explore EventCard Integration', () => {
    it('shows compact Rate visit affordance strictly for COMPLETED history items without disturbing non-completed history', () => {
      vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
        activeTickets: [],
        historyTickets: [
          {
            id: 'tkt_comp',
            eventId: 'evt_q',
            eventTitle: 'Completed Queue',
            eventCategory: 'CLINIC',
            status: 'COMPLETED',
            displayToken: 'A-1',
            tokenSequence: 1,
            sessionId: 'sess_1',
            type: 'LIVE_QUEUE',
            createdAt: '2026-11-20T09:00:00Z',
            completedAt: '2026-11-20T09:20:00Z',
          },
          {
            id: 'tkt_canc',
            eventId: 'evt_q2',
            eventTitle: 'Cancelled Queue',
            eventCategory: 'CLINIC',
            status: 'CANCELLED',
            displayToken: 'A-2',
            tokenSequence: 2,
            sessionId: 'sess_2',
            type: 'LIVE_QUEUE',
            createdAt: '2026-11-19T09:00:00Z',
          },
        ],
        appointments: [
          {
            id: 'apt_comp',
            eventId: 'evt_a',
            eventTitle: 'Completed Appointment',
            eventCategory: 'OFFICE',
            status: 'COMPLETED',
            type: 'APPOINTMENT',
            sessionId: 'sess_a',
            apptData: null,
            createdAt: '2026-11-18T09:00:00Z',
            completedAt: '2026-11-18T10:00:00Z',
          },
          {
            id: 'apt_noshow',
            eventId: 'evt_a2',
            eventTitle: 'Missed Appointment',
            eventCategory: 'OFFICE',
            status: 'NO_SHOW',
            type: 'APPOINTMENT',
            sessionId: 'sess_a2',
            apptData: null,
            createdAt: '2026-11-17T09:00:00Z',
          },
        ],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn().mockResolvedValue(undefined),
      });

      const html = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen initialSegment="history" />
        </NavigationProvider>
      );

      expect(html).toContain('data-testid="history-rate-visit-tkt_comp"');
      expect(html).toContain('data-testid="history-rate-visit-apt_comp"');
      expect(html).not.toContain('data-testid="history-rate-visit-tkt_canc"');
      expect(html).not.toContain('data-testid="history-rate-visit-apt_noshow"');
      expect(html).toContain('View History Details');
    });

    it('renders interactive rating reviews trigger on Explore EventCard for rated and unrated events while preserving Join Queue CTA', () => {
      const ratedEvent: DiscoveryEventItem = {
        id: 'ev-rated',
        title: 'Rated Walk-in Desk',
        hostDisplayName: 'Host One',
        description: 'Fast service',
        category: 'CLINIC',
        status: 'ACTIVE',
        coverImageUrl: null,
        youtubeVideoUrl: null,
        supportedModes: ['LIVE_QUEUE'],
        location: { placeName: 'Room 101' },
        schedule: { timezone: 'UTC' },
        ratingMetrics: { average: 4.8, count: 19 },
        createdAt: '2026-11-20T08:00:00Z',
      };

      const ratedHtml = renderToStaticMarkup(<EventCard event={ratedEvent} />);
      expect(ratedHtml).toContain('<button');
      expect(ratedHtml).toContain('data-testid="event-card-rating-ev-rated"');
      expect(ratedHtml).toContain('aria-label="View ratings and reviews for Rated Walk-in Desk"');
      expect(ratedHtml).toContain('4.8');
      expect(ratedHtml).toContain('(19)');
      expect(ratedHtml).toContain('View Event Details');

      const unratedEvent: DiscoveryEventItem = {
        ...ratedEvent,
        id: 'ev-unrated',
        title: 'New Office Desk',
        ratingMetrics: null,
      };
      const unratedHtml = renderToStaticMarkup(<EventCard event={unratedEvent} />);
      expect(unratedHtml).toContain('data-testid="event-card-rating-ev-unrated"');
      expect(unratedHtml).toContain('Reviews');
      expect(unratedHtml).toContain('View Event Details');
    });

    it('renders EventRatingsModal with top-level z-50 layer and Android safe-area bottom spacing', () => {
      const modalHtml = renderToStaticMarkup(
        <EventRatingsModal
          isOpen={true}
          eventId="ev-modal-stack"
          eventTitle="Stacking Verification"
          allowSubmit={false}
          onClose={vi.fn()}
        />
      );
      expect(modalHtml).toContain('z-50');
      expect(modalHtml).toContain('pb-[max(1.25rem,env(safe-area-inset-bottom))]');
      expect(modalHtml).toContain('overflow-y-auto');
    });
  });
});

