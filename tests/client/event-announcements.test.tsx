import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EventAnnouncements,
  type AnnouncementItem,
} from "@/components/events/EventAnnouncements";
import { HostAnnouncementComposer } from "@/components/host/HostAnnouncementComposer";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Navigation mocks
vi.mock("next/navigation", () => ({
  usePathname: () => "/events/event-123",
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

// Firebase client mock
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => null,
}));

// tRPC client mock
const mockListQuery = vi.fn();
const mockPostMutate = vi.fn();
const mockReactMutate = vi.fn();

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    announcements: {
      list: {
        query: (...args: unknown[]) => mockListQuery(...args),
      },
      post: {
        mutate: (...args: unknown[]) => mockPostMutate(...args),
      },
      react: {
        mutate: (...args: unknown[]) => mockReactMutate(...args),
      },
    },
  },
}));

describe("EventAnnouncements & Reactions (Task 9.2 / REQ-03)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleAnnouncements: AnnouncementItem[] = [
    {
      id: "ann-1",
      eventId: "event-123",
      authorId: "host-uid",
      authorDisplayName: "Dr. Angela Foster",
      content: "Main presentation will start in Room 101 at 10:30 AM.",
      metrics: {
        likeCount: 14,
        dislikeCount: 2,
      },
      userReaction: "LIKE",
      createdAt: "2026-11-05T10:00:00.000Z",
    },
    {
      id: "ann-2",
      eventId: "event-123",
      authorId: "host-uid",
      authorDisplayName: "Dr. Angela Foster",
      content: "Coffee and refreshments are available in the lobby.",
      metrics: {
        likeCount: 28,
        dislikeCount: 0,
      },
      userReaction: null,
      createdAt: "2026-11-05T09:30:00.000Z",
    },
    {
      id: "ann-3",
      eventId: "event-123",
      authorId: "host-uid",
      authorDisplayName: "Dr. Angela Foster",
      content: "Parking area B is currently full; please proceed to area C.",
      metrics: {
        likeCount: 3,
        dislikeCount: 8,
      },
      userReaction: "DISLIKE",
      createdAt: "2026-11-05T09:00:00.000Z",
    },
  ];

  /* -------------------------------------------------------------------------- */
  /* 1. Rendering Feed & Live Metric Counts                                     */
  /* -------------------------------------------------------------------------- */
  describe("Announcement Feed & Count Display", () => {
    it("renders public announcements with host badge and content", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          eventTitle="Tech Innovation Summit"
          initialAnnouncements={sampleAnnouncements}
        />
      );

      // Section and header
      expect(html).toContain('data-testid="event-announcements-section"');
      expect(html).toContain("Announcements");
      expect(html).toContain('data-testid="announcements-count-badge"');
      expect(html).toContain("3");

      // Items
      expect(html).toContain('data-testid="announcement-item-ann-1"');
      expect(html).toContain('data-testid="announcement-item-ann-2"');
      expect(html).toContain('data-testid="announcement-item-ann-3"');

      // Author & HOST badge
      expect(html).toContain("Dr. Angela Foster");
      expect(html).toContain("HOST");

      // Content
      expect(html).toContain("Main presentation will start in Room 101 at 10:30 AM.");
      expect(html).toContain("Coffee and refreshments are available in the lobby.");
    });

    it("displays live Like and Dislike counts accurately (REQ-03)", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          eventTitle="Tech Innovation Summit"
          initialAnnouncements={sampleAnnouncements}
        />
      );

      // ann-1: 14 likes, 2 dislikes
      expect(html).toContain('data-testid="like-count-ann-1"');
      expect(html).toContain("14");
      expect(html).toContain('data-testid="dislike-count-ann-1"');
      expect(html).toContain("2");

      // ann-2: 28 likes, 0 dislikes
      expect(html).toContain('data-testid="like-count-ann-2"');
      expect(html).toContain("28");
      expect(html).toContain('data-testid="dislike-count-ann-2"');
      expect(html).toContain("0");

      // ann-3: 3 likes, 8 dislikes
      expect(html).toContain('data-testid="like-count-ann-3"');
      expect(html).toContain("3");
      expect(html).toContain('data-testid="dislike-count-ann-3"');
      expect(html).toContain("8");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Visual Feedback for User Reaction State                                */
  /* -------------------------------------------------------------------------- */
  describe("User Reaction Visual Feedback", () => {
    beforeEach(() => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "reg-user-123", isAnonymous: false } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
      };
    });

    it("highlights LIKE button with aria-pressed='true' and active cyan styling when active", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          initialAnnouncements={[sampleAnnouncements[0]]}
        />
      );

      // ann-1 has userReaction: "LIKE"
      expect(html).toContain('data-testid="like-button-ann-1"');
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain("bg-cyan-500/20");

      // Dislike button on ann-1 should not be pressed
      expect(html).toContain('data-testid="dislike-button-ann-1"');
      expect(html).toContain('aria-pressed="false"');
    });

    it("highlights DISLIKE button with aria-pressed='true' and active rose styling when active", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          initialAnnouncements={[sampleAnnouncements[2]]}
        />
      );

      // ann-3 has userReaction: "DISLIKE"
      expect(html).toContain('data-testid="dislike-button-ann-3"');
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain("bg-rose-500/20");

      // Like button on ann-3 should not be pressed
      expect(html).toContain('data-testid="like-button-ann-3"');
      expect(html).toContain('aria-pressed="false"');
    });

    it("renders neutral default styling when user has no reaction", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          initialAnnouncements={[sampleAnnouncements[1]]}
        />
      );

      // ann-2 has userReaction: null
      expect(html).not.toContain('bg-cyan-500/20');
      expect(html).not.toContain('bg-rose-500/20');
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Anonymous & Guest Visitor Behavior (DEC-03)                             */
  /* -------------------------------------------------------------------------- */
  describe("Anonymous & Guest Visitor Access Control", () => {
    it("renders announcements with live counts for anonymous walk-in visitors", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "anon-guest-1", isAnonymous: true } as unknown as FirebaseUser,
        isAnonymous: true,
        isAuthenticated: true,
      };

      const html = renderToStaticMarkup(
        <EventAnnouncements
          eventId="event-123"
          initialAnnouncements={sampleAnnouncements}
        />
      );

      // Anonymous visitors must be able to view announcements and live counts (REQ-03 / DEC-03)
      expect(html).toContain('data-testid="announcement-item-ann-1"');
      expect(html).toContain('data-testid="like-count-ann-1"');
      expect(html).toContain("14");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Empty & Loading States                                                  */
  /* -------------------------------------------------------------------------- */
  describe("Empty & Loading States", () => {
    it("renders empty state when there are no announcements", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements eventId="event-123" initialAnnouncements={[]} />
      );

      expect(html).toContain('data-testid="announcements-empty-state"');
      expect(html).toContain("No announcements yet");
      expect(html).not.toContain('data-testid="announcements-list"');
    });

    it("renders loading skeleton when initially loading", () => {
      const html = renderToStaticMarkup(
        <EventAnnouncements eventId="event-123" />
      );

      expect(html).toContain('data-testid="announcements-loading-skeleton"');
      expect(html).not.toContain('data-testid="announcements-count-badge"');
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Host Announcement Composer Component                                    */
  /* -------------------------------------------------------------------------- */
  describe("HostAnnouncementComposer", () => {
    it("renders broadcast form with character counter and button", () => {
      const html = renderToStaticMarkup(
        <HostAnnouncementComposer eventId="event-123" />
      );

      expect(html).toContain('data-testid="host-announcement-composer"');
      expect(html).toContain("Broadcast Announcement");
      expect(html).toContain('data-testid="host-announcement-input"');
      expect(html).toContain('data-testid="host-announcement-char-counter"');
      expect(html).toContain("1000 characters left");
      expect(html).toContain('data-testid="publish-announcement-button"');
      expect(html).toContain("Broadcast");
    });
  });
});

