import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventComments, type EventComment } from "@/components/events/EventComments";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: () => "/events/test-event-123",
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
const mockCommentsQuery = vi.fn();
const mockPostMutate = vi.fn();

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    comments: {
      list: {
        query: (...args: unknown[]) => mockCommentsQuery(...args),
      },
      post: {
        mutate: (...args: unknown[]) => mockPostMutate(...args),
      },
    },
  },
}));

describe("EventComments Component (Task 9.1 / REQ-02 / DEC-03)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleComments: EventComment[] = [
    {
      id: "comment-1",
      eventId: "event-123",
      userId: "user-host-1",
      authorDisplayName: "Dr. Jane Smith",
      authorUsername: "drjanesmith",
      content: "Welcome everyone! The session begins promptly at 2 PM.",
      createdAt: "2026-11-05T10:00:00.000Z",
      isHost: true,
    },
    {
      id: "comment-2",
      eventId: "event-123",
      userId: "user-reg-2",
      authorDisplayName: "Alex Rivera",
      authorUsername: "alexr",
      content: "Do we need to bring any identification materials?",
      createdAt: "2026-11-05T10:05:00.000Z",
      isHost: false,
    },
  ];

  /* -------------------------------------------------------------------------- */
  /* 1. DEC-03 Access Control UI: Anonymous / Unauthenticated Visitors           */
  /* -------------------------------------------------------------------------- */
  describe("DEC-03 Visitor Access Control", () => {
    it("renders sign-in notice and hides composer for unauthenticated visitors", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      // Should render the explanation notice banner
      expect(html).toContain('data-testid="anonymous-comment-notice"');
      expect(html).toContain("Join the conversation");
      expect(html).toContain("A registered QueueFlow account is required to post comments");

      // Should provide a sign-in / registration CTA link
      expect(html).toContain('data-testid="sign-in-to-comment-link"');
      expect(html).toContain('href="/auth?redirect=%2Fevents%2Fevent-123"');

      // Should NOT render the composer input
      expect(html).not.toContain('data-testid="comment-input"');
      expect(html).not.toContain('data-testid="post-comment-button"');
    });

    it("renders sign-in notice and hides composer for anonymous walk-in visitors", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "anon-visitor-99", isAnonymous: true } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: true,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      // Must uphold DEC-03: anonymous visitors cannot post
      expect(html).toContain('data-testid="anonymous-comment-notice"');
      expect(html).toContain("A registered QueueFlow account is required to post comments");
      expect(html).toContain('data-testid="sign-in-to-comment-link"');
      expect(html).not.toContain('data-testid="comment-input"');
    });

    it("renders full comment composer for registered users", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "reg-user-123",
          displayName: "Taylor Jordan",
          email: "taylor@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      // Should NOT render the anonymous sign-in banner
      expect(html).not.toContain('data-testid="anonymous-comment-notice"');

      // Should render the composer form
      expect(html).toContain('data-testid="comment-input"');
      expect(html).toContain('data-testid="char-counter"');
      expect(html).toContain("500 characters left");
      expect(html).toContain('data-testid="post-comment-button"');
      expect(html).toContain("Posting as");
      expect(html).toContain("Taylor Jordan");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Real-Time Comments Feed & Badging                                       */
  /* -------------------------------------------------------------------------- */
  describe("Comments Feed & Host Badging", () => {
    it("renders public comments readable by anyone", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      // Both comments should be visible to public visitors
      expect(html).toContain('data-testid="comment-item-comment-1"');
      expect(html).toContain('data-testid="comment-item-comment-2"');
      expect(html).toContain("Welcome everyone! The session begins promptly at 2 PM.");
      expect(html).toContain("Do we need to bring any identification materials?");
      expect(html).toContain("Dr. Jane Smith");
      expect(html).toContain("@drjanesmith");
      expect(html).toContain("Alex Rivera");
      expect(html).toContain("@alexr");
    });

    it("displays the HOST badge only on verified host comments", () => {
      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      // Comment 1 is from the host
      expect(html).toContain('data-testid="host-badge-comment-1"');
      expect(html).toContain("HOST");

      // Comment 2 is from an attendee; must not have host badge
      expect(html).not.toContain('data-testid="host-badge-comment-2"');
    });

    it("displays the comment count badge accurately", () => {
      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      expect(html).toContain('data-testid="comments-count-badge"');
      expect(html).toContain("2");
    });

    it("renders empty state when there are no comments", () => {
      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={[]} />
      );

      expect(html).toContain('data-testid="comments-empty-state"');
      expect(html).toContain("No comments yet");
      expect(html).toContain("Be the first to ask a question");
      expect(html).not.toContain('data-testid="comments-list"');
    });

    it("renders loading skeleton when comments are initially loading", () => {
      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" />
      );

      expect(html).toContain('data-testid="comments-loading-skeleton"');
      expect(html).not.toContain('data-testid="comments-count-badge"');
    });

    it("renders disabled post button when comment input is empty", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "reg-user-123",
          displayName: "Taylor Jordan",
          email: "taylor@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        isAuthenticated: true,
        isAnonymous: false,
        loading: false,
      };

      const html = renderToStaticMarkup(
        <EventComments eventId="event-123" eventTitle="Campus Health Clinic" initialComments={sampleComments} />
      );

      expect(html).toContain('disabled=""');
      expect(html).toContain('data-testid="post-comment-button"');
    });
  });
});
