import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseYouTubeUrl } from '../../mobile/src/lib/youtube';
import { buildVenueDirectionsUrl } from '../../mobile/src/lib/directions';
import { EventCard } from '../../mobile/src/components/events/EventCard';
import { EventDetailScreen } from '../../mobile/src/screens/EventDetailScreen';
import {
  NavigationProvider,
  transitionPushRoute,
  transitionBack,
  createEmptyTabStacks,
  type NavigationState,
} from '../../mobile/src/context/NavigationContext';
import * as AuthContextModule from '../../mobile/src/context/AuthContext';
import * as ApiModule from '../../mobile/src/lib/api';

vi.mock('../../mobile/src/hooks/useEventRatings', () => ({
  RATING_COMMENT_MAX_LENGTH: 500,
  useEventRatings: vi.fn().mockReturnValue({
    summary: { eventId: 'evt-1', average: 4.5, count: 2, userRating: null, canRate: false, eligibleTicketId: null },
    reviews: [],
    nextCursor: null,
    loadingSummary: false,
    loadingReviews: false,
    loadingMore: false,
    submitting: false,
    error: null,
    submitError: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
    submitRating: vi.fn(),
    clearSubmitError: vi.fn(),
  }),
}));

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

describe('R2: Android Event Details, YouTube, Venue Directions & Social Feeds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('YouTube URL validation', () => {
    it('accepts watch, youtu.be, shorts, and embed URLs and normalizes to privacy-enhanced embed', () => {
      const watch = parseYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
      expect(watch.valid).toBe(true);
      expect(watch.videoId).toBe('aqz-KE-bpKQ');
      expect(watch.embedUrl).toBe('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0');

      const short = parseYouTubeUrl('https://youtu.be/aqz-KE-bpKQ');
      expect(short.valid).toBe(true);
      expect(short.videoId).toBe('aqz-KE-bpKQ');
    });

    it('rejects non-YouTube hosts and javascript schemes', () => {
      expect(parseYouTubeUrl('https://vimeo.com/123456').valid).toBe(false);
      expect(parseYouTubeUrl('javascript:alert(1)').valid).toBe(false);
    });
  });

  describe('Venue directions URL construction', () => {
    it('uses exact coordinate destination when valid lat/lng exist', () => {
      expect(
        buildVenueDirectionsUrl({ placeName: 'Clinic', lat: 23.8103, lng: 90.4125 })
      ).toBe('https://www.google.com/maps/dir/?api=1&destination=23.8103,90.4125');
    });

    it('falls back to safe encoded search query when only placeName/address exist', () => {
      expect(
        buildVenueDirectionsUrl({ placeName: 'Verification Studio', address: '123 Main St' })
      ).toBe('https://www.google.com/maps/search/?api=1&query=Verification%20Studio%2C%20123%20Main%20St');
    });

    it('returns null when location data is missing or empty', () => {
      expect(buildVenueDirectionsUrl(null)).toBeNull();
      expect(buildVenueDirectionsUrl({})).toBeNull();
    });
  });

  describe('EventCard navigation & EventDetailScreen rendering', () => {
    const sampleEvent: ApiModule.DiscoveryEventItem = {
      id: 'evt-detail-1',
      hostDisplayName: 'Dr. Rivera',
      title: 'City Health Walk-in',
      description: 'Same-day walk-in consultations.',
      category: 'CLINIC',
      coverImageUrl: null,
      youtubeVideoUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      status: 'ACTIVE',
      supportedModes: ['LIVE_QUEUE'],
      location: { placeName: 'Downtown Clinic', address: '100 Main St', lat: 23.8, lng: 90.4 },
      schedule: { type: 'RECURRING', timezone: 'Asia/Dhaka', rules: [] },
      ratingMetrics: { average: 4.5, count: 2 },
      createdAt: '2026-11-01T10:00:00Z',
    };

    it('renders interactive View Event Details button on EventCard without Coming Soon', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <EventCard event={sampleEvent} />
        </NavigationProvider>
      );

      expect(markup).toContain('View Event Details');
      expect(markup).toContain('data-testid="event-card-open-evt-detail-1"');
      expect(markup).not.toContain('Coming Soon');
    });

    it('renders loading state on initial EventDetailScreen mount', () => {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        user: { uid: 'guest-1', isAnonymous: true } as never,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInAnonymously: vi.fn(),
        ensureAnonymousUser: vi.fn(),
        signInWithEmail: vi.fn(),
        registerWithEmail: vi.fn(),
        signOutUser: vi.fn(),
        getIdToken: vi.fn(),
        clearError: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <EventDetailScreen eventId="evt-detail-1" originatingTab="explore" />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="event-detail-loading"');
      expect(markup).toContain('From Explore');
    });

    it('pushes event-detail route and returns to originating tab cleanly via Back', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-detail-1' });
      expect(state.tabStacks?.explore).toEqual([{ name: 'event-detail', eventId: 'evt-detail-1' }]);

      const back = transitionBack(state);
      expect(back.shouldMinimize).toBe(false);
      expect(back.nextState.activeTab).toBe('explore');
      expect(back.nextState.tabStacks?.explore).toHaveLength(0);
    });
  });
});

