import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HostHubContent, type HostedEvent } from "@/app/host/HostHubClient";
import { HostFeedbackSection } from "@/components/host/HostFeedbackSection";
import {
  EventRatingSection,
  mergePaginatedReviews,
  type ReviewItem,
} from "@/components/events/EventRatingSection";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

vi.mock("next/navigation", () => ({
  usePathname: () => "/host",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

const mockAuthValue: AuthContextValue = {
  user: {
    uid: "host-user-1",
    email: "host@example.com",
    displayName: "Host User",
    isAnonymous: false,
  } as unknown as FirebaseUser,
  loading: false,
  error: null,
  isAnonymous: false,
  isAuthenticated: true,
  emailVerified: true,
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

vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => null,
}));

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    events: {
      listHosted: {
        query: vi.fn(async () => []),
      },
    },
    ratings: {
      getSummary: {
        query: vi.fn(async () => ({
          eventId: "evt-1",
          average: 0,
          count: 0,
          userRating: null,
          canRate: false,
          eligibleTicketId: null,
        })),
      },
      listReviews: {
        query: vi.fn(async () => ({
          reviews: [],
          nextCursor: null,
        })),
      },
      submit: {
        mutate: vi.fn(),
      },
    },
  },
}));

describe("Stage B — Host Hub Ratings, Host Dashboard Feedback & Anchor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Host Hub rating summaries (HostHubContent)", () => {
    const baseEventFields = {
      description: "Walk-in academic advising desk",
      category: "OFFICE_HOURS",
      status: "ACTIVE",
      location: { placeName: "Advising Center Rm 12" },
      supportedModes: ["LIVE_QUEUE"],
      defaultQueueConfig: { tokenPrefix: "A", defaultServiceTimeMins: 10 },
      createdAt: "2026-10-01T08:00:00Z",
      updatedAt: "2026-10-01T09:00:00Z",
    };

    it("renders average and count for rated events, handles singular count, unrated, and legacy missing metrics without breaking actions", () => {
      const events: HostedEvent[] = [
        {
          id: "evt-rated",
          title: "Rated Office Hours",
          ratingMetrics: { average: 4.8, count: 12 },
          ...baseEventFields,
        },
        {
          id: "evt-single",
          title: "Single Rating Clinic",
          ratingMetrics: { average: 5, count: 1 },
          ...baseEventFields,
        },
        {
          id: "evt-zero",
          title: "Unrated Desk",
          ratingMetrics: { average: 0, count: 0 },
          ...baseEventFields,
        },
        {
          id: "evt-legacy",
          title: "Legacy Event Without Metrics",
          ...baseEventFields,
        },
      ];

      const html = renderToStaticMarkup(<HostHubContent initialEvents={events} />);

      expect(html).toContain('data-testid="hosted-event-rating-evt-rated"');
      expect(html).toContain("4.8");
      expect(html).toContain("(12 ratings)");

      expect(html).toContain('data-testid="hosted-event-rating-evt-single"');
      expect(html).toContain("5.0");
      expect(html).toContain("(1 rating)");

      expect(html).toContain('data-testid="hosted-event-rating-evt-zero"');
      expect(html).toContain('data-testid="hosted-event-rating-evt-legacy"');
      expect(html).toContain("No ratings yet");

      // Total raw score must never be exposed
      expect(html).not.toContain("totalScore");

      // Existing Edit & Manage Queue links remain intact
      expect(html).toContain('href="/host/evt-rated/edit"');
      expect(html).toContain('href="/host/evt-rated"');
      expect(html).toContain("Edit");
      expect(html).toContain("Manage Queue");
    });
  });

  describe("Host Dashboard Feedback section (HostFeedbackSection)", () => {
    it("renders aggregate average, count, written reviews, star-only reviews, and anonymized Verified Attendee labels", () => {
      const reviews: ReviewItem[] = [
        {
          id: "rev_1",
          score: 5,
          comment: "Super smooth check-in and helpful advisor.",
          createdAt: "2026-10-15T12:00:00Z",
        },
        {
          id: "rev_2",
          score: 4,
          comment: null,
          createdAt: "2026-10-14T12:00:00Z",
        },
      ];

      const html = renderToStaticMarkup(
        <HostFeedbackSection
          eventId="evt-rated"
          isAuthorized={true}
          initialAverage={4.5}
          initialCount={2}
          initialReviews={reviews}
          initialNextCursor="opaque-cursor-token"
        />
      );

      expect(html).toContain('data-testid="host-feedback-section"');
      expect(html).toContain("4.5");
      expect(html).toContain("2 ratings");
      expect(html).toContain("Super smooth check-in and helpful advisor.");
      expect(html).toContain('data-testid="host-feedback-review-star-only"');
      expect(html).toContain("Star rating only");
      expect(html).toContain("Verified Attendee");
      expect(html).toContain('data-testid="host-feedback-load-more"');
      expect(html).toContain("Load More Reviews");

      // Never render any private host-rating submission form
      expect(html).not.toContain("Submit Rating");
      expect(html).not.toContain("host-user-1");
    });

    it("renders unrated and empty review states cleanly", () => {
      const html = renderToStaticMarkup(
        <HostFeedbackSection
          eventId="evt-empty"
          isAuthorized={true}
          initialAverage={0}
          initialCount={0}
          initialReviews={[]}
          initialNextCursor={null}
        />
      );

      expect(html).toContain("No ratings yet");
      expect(html).toContain('data-testid="host-feedback-empty"');
      expect(html).toContain("No attendee reviews yet");
      expect(html).not.toContain('data-testid="host-feedback-load-more"');
    });

    it("renders loading and error states cleanly and hides everything if unauthorized", () => {
      const loadingHtml = renderToStaticMarkup(
        <HostFeedbackSection
          eventId="evt-loading"
          isAuthorized={true}
          initialLoading={true}
        />
      );
      expect(loadingHtml).toContain('data-testid="host-feedback-loading"');
      expect(loadingHtml).toContain("Loading attendee feedback...");

      const errorHtml = renderToStaticMarkup(
        <HostFeedbackSection
          eventId="evt-error"
          isAuthorized={true}
          initialError="Network error loading reviews."
        />
      );
      expect(errorHtml).toContain('data-testid="host-feedback-error"');
      expect(errorHtml).toContain("Network error loading reviews.");

      const unauthorizedHtml = renderToStaticMarkup(
        <HostFeedbackSection
          eventId="evt-secret"
          isAuthorized={false}
          initialAverage={4.9}
          initialCount={8}
        />
      );
      expect(unauthorizedHtml).toBe("");
    });

    it("deduplicates paginated reviews with mergePaginatedReviews", () => {
      const page1: ReviewItem[] = [
        { id: "rev_a", score: 5, comment: "Great", createdAt: "2026-10-15T12:00:00Z" },
        { id: "rev_b", score: 4, comment: null, createdAt: "2026-10-14T12:00:00Z" },
      ];
      const page2WithOverlap: ReviewItem[] = [
        { id: "rev_b", score: 4, comment: null, createdAt: "2026-10-14T12:00:00Z" },
        { id: "rev_c", score: 3, comment: "Okay", createdAt: "2026-10-13T12:00:00Z" },
      ];

      const merged = mergePaginatedReviews(page1, page2WithOverlap);
      expect(merged.map((r) => r.id)).toEqual(["rev_a", "rev_b", "rev_c"]);
    });
  });

  describe("Public event page ratings anchor & host data boundary", () => {
    it("renders id='ratings' on EventRatingSection so /events/{eventId}#ratings anchors directly", () => {
      const html = renderToStaticMarkup(
        <EventRatingSection
          eventId="evt-anchor"
          eventTitle="UX Summit"
          initialAverage={4.2}
          initialCount={3}
        />
      );
      expect(html).toContain('id="ratings"');
      expect(html).toContain('data-testid="event-ratings-section"');
    });

    it("returns normalized ratingMetrics on events.listHosted and omits totalScore", async () => {
      const db = new FakeFirestore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

      db.seed("events/evt-host-1", {
        hostUserId: "host-user-1",
        title: "Host Rated Event",
        category: "WORKSHOP",
        status: "ACTIVE",
        ratingMetrics: { average: 4.5, count: 4, totalScore: 18 },
      });

      db.seed("events/evt-host-legacy", {
        hostUserId: "host-user-1",
        title: "Legacy Event",
        category: "CLINIC",
        status: "ACTIVE",
      });

      const hostCaller = appRouter.createCaller({
        user: { uid: "host-user-1" },
        req: new Request("http://localhost"),
      });

      const list = await hostCaller.events.listHosted();
      const rated = list.find((e) => e.id === "evt-host-1");
      const legacy = list.find((e) => e.id === "evt-host-legacy");

      expect(rated?.ratingMetrics).toEqual({ average: 4.5, count: 4 });
      expect(Object.keys(rated?.ratingMetrics ?? {})).not.toContain("totalScore");
      expect(legacy?.ratingMetrics).toEqual({ average: 0, count: 0 });
    });
  });
});
