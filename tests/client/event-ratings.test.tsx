import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EventRatingSection,
  getNextStarOnKey,
  mergePaginatedReviews,
  type ReviewItem,
  type UserRatingData,
} from "@/components/events/EventRatingSection";
import { EventCard, type EventData } from "@/components/events/EventCard";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Navigation mocks
vi.mock("next/navigation", () => ({
  usePathname: () => "/events/event-ux-summit",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// AuthContext mock
let mockAuthValue: AuthContextValue = {
  user: null,
  loading: false,
  error: null,
  isAnonymous: false,
  isAuthenticated: false,
  emailVerified: false,
  signInWithEmail: vi.fn(),
  registerWithEmail: vi.fn(),
  signOutUser: vi.fn(),
  sendVerificationEmail: vi.fn(),
  clearError: vi.fn(),
  ensureAnonymousUser: vi.fn(),
};

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockAuthValue,
}));

// Mock Firebase client
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => null,
}));

// Mock tRPC client
const mockGetSummaryQuery = vi.fn();
const mockSubmitMutate = vi.fn();
const mockListReviewsQuery = vi.fn();

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    ratings: {
      getSummary: {
        query: (...args: unknown[]) => mockGetSummaryQuery(...args),
      },
      submit: {
        mutate: (...args: unknown[]) => mockSubmitMutate(...args),
      },
      listReviews: {
        query: (...args: unknown[]) => mockListReviewsQuery(...args),
      },
    },
  },
}));

describe("EventRatingSection Component (Phase 9.3 / REQ-07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Public Aggregate Display                                                */
  /* -------------------------------------------------------------------------- */
  describe("Public Aggregate Display", () => {
    it("renders zero-ratings state when initial metrics are empty", () => {
      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={0}
          initialCount={0}
          initialReviews={[]}
        />
      );

      expect(html).toContain("Ratings &amp; Reviews");
      expect(html).toContain("data-testid=\"ratings-total-count\"");
      expect(html).toContain("No ratings yet");
      expect(html).toContain("Be the first attendee with a completed ticket to rate this event!");
    });

    it("renders aggregate score and count when ratings exist", () => {
      const sampleReviews: ReviewItem[] = [
        {
          id: "rev-1",
          score: 5,
          comment: "Phenomenal speaker lineup and flawless queue flow!",
          createdAt: "2026-11-05T12:00:00.000Z",
        },
      ];

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.8}
          initialCount={42}
          initialReviews={sampleReviews}
        />
      );

      expect(html).toContain("4.8");
      expect(html).toContain("42 ratings");
      expect(html).toContain("data-testid=\"ratings-count-badge\"");
      expect(html).toContain("Phenomenal speaker lineup and flawless queue flow!");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Access Control & Eligibility States                                     */
  /* -------------------------------------------------------------------------- */
  describe("Access Control & Eligibility States", () => {
    it("prompts unauthenticated visitors to sign in with their account to rate", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.5}
          initialCount={10}
          initialReviews={[]}
        />
      );

      expect(html).toContain("Have you attended this event?");
      expect(html).toContain("Sign In to Rate");
      expect(html).toContain("/auth?mode=signin&amp;redirect=/events/event-123");
    });

    it("displays informative ineligible notice for anonymous user without completed ticket without showing Sign In CTA", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "anon-visitor-1", isAnonymous: true } as unknown as FirebaseUser,
        isAuthenticated: false,
        isAnonymous: true,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.5}
          initialCount={10}
          initialCanRate={false}
          initialUserRating={null}
          initialReviews={[]}
        />
      );

      expect(html).toContain("Completed ticket required to rate");
      expect(html).toContain(
        "You are currently in an active guest session. Only attendees with a completed ticket or appointment for this event are eligible to submit a rating."
      );
      expect(html).not.toContain("data-testid=\"rating-signin-cta\"");
    });

    it("renders interactive rating form for anonymous attendee with completed ticket", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "anon-with-ticket", isAnonymous: true } as unknown as FirebaseUser,
        isAuthenticated: false,
        isAnonymous: true,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.5}
          initialCount={10}
          initialCanRate={true}
          initialUserRating={null}
          initialReviews={[]}
        />
      );

      expect(html).toContain("data-testid=\"rating-submission-form\"");
      expect(html).toContain("Rate Your Experience");
      expect(html).not.toContain("data-testid=\"rating-signin-cta\"");
    });

    it("displays informative ineligible notice for authenticated user without completed ticket", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "user-without-completed-ticket", isAnonymous: false } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.5}
          initialCount={10}
          initialCanRate={false}
          initialUserRating={null}
          initialReviews={[]}
        />
      );

      expect(html).toContain("Completed ticket required to rate");
      expect(html).toContain(
        "Only visitors who have completed an appointment or live-queue ticket for this event are eligible to submit a rating."
      );
      expect(html).not.toContain("data-testid=\"rating-submission-form\"");
      expect(html).not.toContain("data-testid=\"rating-signin-cta\"");
    });

    it("renders interactive rating form for eligible attendee with completed ticket", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "user-with-completed-ticket" } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={4.5}
          initialCount={10}
          initialCanRate={true}
          initialUserRating={null}
          initialReviews={[]}
        />
      );

      expect(html).toContain("data-testid=\"rating-submission-form\"");
      expect(html).toContain("Rate Your Experience");
      expect(html).toContain("data-testid=\"interactive-star-group\"");
      expect(html).toContain("data-testid=\"star-button-1\"");
      expect(html).toContain("data-testid=\"star-button-5\"");
      expect(html).toContain("data-testid=\"rating-comment-input\"");
      expect(html).toContain("data-testid=\"rating-char-counter\"");
      expect(html).toContain("500 characters left");
      expect(html).toContain("data-testid=\"submit-rating-button\"");
    });

    it("renders submitted rating card with Edit CTA when user already rated", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "user-who-already-rated" } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const userRating: UserRatingData = {
        score: 5,
        comment: "Flawless check-in and friendly staff!",
        createdAt: "2026-11-05T12:00:00.000Z",
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          eventTitle="UX Summit 2026"
          initialAverage={5.0}
          initialCount={1}
          initialCanRate={true}
          initialUserRating={userRating}
          initialReviews={[]}
        />
      );

      expect(html).toContain("data-testid=\"user-submitted-rating-card\"");
      expect(html).toContain("Your Verified Rating");
      expect(html).toContain("5 / 5");
      expect(html).toContain("Flawless check-in and friendly staff!");
      expect(html).toContain("data-testid=\"edit-rating-button\"");
      expect(html).toContain("Edit Rating");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. EventCard Ratings Integration                                           */
  /* -------------------------------------------------------------------------- */
  describe("EventCard Ratings Integration", () => {
    const baseEvent: EventData = {
      id: "evt-card-test",
      hostDisplayName: "Design Academy",
      title: "Interactive UX Masterclass",
      description: "Learn high-conversion UX.",
      category: "Education",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      createdAt: "2026-11-05T00:00:00.000Z",
    };

    it("renders rating badge on EventCard when ratingMetrics exist with count > 0", () => {
      const eventWithRatings: EventData = {
        ...baseEvent,
        ratingMetrics: {
          average: 4.9,
          count: 53,
          totalScore: 260,
        },
      };

      const html = renderToStaticMarkup(<EventCard event={eventWithRatings} />);

      expect(html).toContain("data-testid=\"event-card-rating-evt-card-test\"");
      expect(html).toContain("4.9");
      expect(html).toContain("(53)");
    });

    it("does not render rating badge on EventCard when count is 0 or absent", () => {
      const eventWithoutRatings: EventData = {
        ...baseEvent,
        ratingMetrics: {
          average: 0,
          count: 0,
          totalScore: 0,
        },
      };

      const html = renderToStaticMarkup(<EventCard event={eventWithoutRatings} />);

      expect(html).not.toContain("data-testid=\"event-card-rating-evt-card-test\"");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Pagination, Star-Only UX, Summary Error & Accessibility                 */
  /* -------------------------------------------------------------------------- */
  describe("Pagination, Star-Only UX, Summary Errors & Accessibility", () => {
    it("renders Load More Reviews button only when initialNextCursor is present", () => {
      const sampleReviews: ReviewItem[] = [
        {
          id: "rev_1",
          score: 5,
          comment: "Page 1 review",
          createdAt: "2026-11-05T12:00:00.000Z",
        },
      ];

      const withMoreHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialAverage={5}
          initialCount={2}
          initialReviews={sampleReviews}
          initialNextCursor="opaque-cursor-token"
        />
      );
      expect(withMoreHtml).toContain("data-testid=\"load-more-reviews-button\"");
      expect(withMoreHtml).toContain("Load More Reviews");

      const noMoreHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialAverage={5}
          initialCount={1}
          initialReviews={sampleReviews}
          initialNextCursor={null}
        />
      );
      expect(noMoreHtml).not.toContain("data-testid=\"load-more-reviews-button\"");
    });

    it("displays non-disruptive summary error notice without breaking reviews or aggregates", () => {
      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialAverage={4.6}
          initialCount={5}
          initialReviews={[
            {
              id: "rev_a",
              score: 5,
              comment: "Great event!",
              createdAt: "2026-11-05T12:00:00.000Z",
            },
          ]}
          initialSummaryError="Unable to load rating eligibility right now. Please refresh to try again."
        />
      );

      expect(html).toContain("data-testid=\"ratings-summary-error\"");
      expect(html).toContain("Unable to load rating eligibility right now.");
      expect(html).toContain("4.6");
      expect(html).toContain("Great event!");
    });

    it("handles star-only ratings without empty comment boxes and distinguishes total vs written counts", () => {
      const starOnlyHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialAverage={4.5}
          initialCount={2}
          initialReviews={[
            {
              id: "rev_star_1",
              score: 5,
              comment: null,
              createdAt: "2026-11-05T12:00:00.000Z",
            },
            {
              id: "rev_star_2",
              score: 4,
              comment: "   ",
              createdAt: "2026-11-05T11:00:00.000Z",
            },
          ]}
        />
      );

      expect(starOnlyHtml).toContain("2 total ratings • 0 written");
      expect(starOnlyHtml).toContain("No written feedback yet.");
      expect(starOnlyHtml).toContain("data-testid=\"star-only-label\"");
      expect(starOnlyHtml).toContain("Star rating only");
      expect(starOnlyHtml).not.toContain("data-testid=\"review-comment-text\"");

      const mixedHtml = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialAverage={4.5}
          initialCount={2}
          initialReviews={[
            {
              id: "rev_written",
              score: 5,
              comment: "Very organized!",
              createdAt: "2026-11-05T12:00:00.000Z",
            },
            {
              id: "rev_star_only",
              score: 4,
              comment: null,
              createdAt: "2026-11-05T11:00:00.000Z",
            },
          ]}
        />
      );

      expect(mixedHtml).toContain("2 total ratings • 1 written");
      expect(mixedHtml).not.toContain("No written feedback yet.");
      expect(mixedHtml).toContain("Very organized!");
    });

    it("renders article semantics inside review feed and keyboard-accessible star radio buttons", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "eligible-user" } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="event-123"
          initialCanRate={true}
          initialUserRating={null}
          initialReviews={[
            {
              id: "rev_article",
              score: 5,
              comment: "Semantic article item",
              createdAt: "2026-11-05T12:00:00.000Z",
            },
          ]}
        />
      );

      expect(html).toContain("<article");
      expect(html).toContain("role=\"article\"");
      expect(html).toContain("role=\"radiogroup\"");
      expect(html).toContain("role=\"radio\"");
      expect(html).not.toContain("tabindex=\"-1\"");
    });

    it("computes ArrowLeft and ArrowRight star navigation and deduplicates paginated reviews", () => {
      expect(getNextStarOnKey("ArrowRight", 1)).toBe(2);
      expect(getNextStarOnKey("ArrowRight", 5)).toBe(1);
      expect(getNextStarOnKey("ArrowDown", 3)).toBe(4);
      expect(getNextStarOnKey("ArrowLeft", 1)).toBe(5);
      expect(getNextStarOnKey("ArrowLeft", 4)).toBe(3);
      expect(getNextStarOnKey("ArrowUp", 2)).toBe(1);
      expect(getNextStarOnKey("Enter", 3)).toBeNull();

      const page1: ReviewItem[] = [
        { id: "rev_1", score: 5, comment: "A", createdAt: "2026-11-05T12:00:00.000Z" },
        { id: "rev_2", score: 4, comment: "B", createdAt: "2026-11-05T11:00:00.000Z" },
      ];
      const page2WithDup: ReviewItem[] = [
        { id: "rev_2", score: 4, comment: "B", createdAt: "2026-11-05T11:00:00.000Z" },
        { id: "rev_3", score: 3, comment: "C", createdAt: "2026-11-05T10:00:00.000Z" },
      ];

      expect(mergePaginatedReviews(page1, []).map((r) => r.id)).toEqual(["rev_1", "rev_2"]);
      expect(mergePaginatedReviews(page1, page2WithDup).map((r) => r.id)).toEqual([
        "rev_1",
        "rev_2",
        "rev_3",
      ]);
    });
  });
});
