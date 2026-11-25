import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HostDashboardContent } from "@/app/host/[eventId]/HostDashboardClient";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Navigation mocks
const currentPathname = "/host/evt-101";
const currentParams = { eventId: "evt-101" };
const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => currentParams,
}));

// AuthContext mock
const HOST_UID = "host-user-authoritative";
const mockAuthValue: AuthContextValue = {
  user: {
    uid: HOST_UID,
    email: "host@example.com",
    displayName: "Authoritative Host",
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

// Firebase Client Firestore mock
let mockSessionDocData: Record<string, unknown> | null = null;

vi.mock("firebase/firestore", () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
  onSnapshot: vi.fn((_refOrQuery, callback) => {
    // When called for session doc, invoke with mockSessionDocData
    if (typeof callback === "function") {
      callback({
        exists: () => mockSessionDocData !== null,
        data: () => mockSessionDocData,
      });
    }
    return vi.fn(); // Unsubscribe mock
  }),
}));

const liveQueueEvent = {
  id: "evt-101",
  hostUserId: HOST_UID,
  title: "Live Queue Counter",
  description: "Walk-in service counter",
  category: "OFFICE",
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  location: { placeName: "Building A, Room 101" },
  schedule: { timezone: "UTC", rules: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 10 },
};

const appointmentEvent = {
  id: "evt-202",
  hostUserId: HOST_UID,
  title: "Scheduled Clinic",
  description: "Appointment-only clinic",
  category: "CLINIC",
  status: "ACTIVE",
  supportedModes: ["APPOINTMENT"],
  location: { placeName: "Health Center Room 3" },
  schedule: { timezone: "UTC", rules: [] },
  defaultApptConfig: {
    slotDurationMins: 30,
    capacityPerSlot: 1,
    advanceBookingDays: 14,
    allowCancellation: true,
    allowRescheduling: true,
  },
};

describe("Host Dashboard Queue Session Controls (Task 7.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSessionDocData = null;
  });

  it("renders 'Start Queue Session' when no session document exists", () => {
    mockSessionDocData = null;

    const html = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    expect(html).toContain('data-testid="session-status-badge"');
    expect(html).toContain("Session INACTIVE");
    expect(html).toContain('data-testid="start-session-button"');
    expect(html).toContain("Start Queue Session");

    // Pause, Resume, and End buttons must be hidden
    expect(html).not.toContain('data-testid="pause-session-button"');
    expect(html).not.toContain('data-testid="resume-session-button"');
    expect(html).not.toContain('data-testid="open-end-session-modal-button"');
    expect(html).not.toContain('data-testid="session-ended-notice"');
  });

  it("renders 'Pause Queue' and 'End Session' when session is ACTIVE", () => {
    mockSessionDocData = {
      date: "2026-10-19",
      status: "ACTIVE",
      queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 2 },
    };

    const html = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    expect(html).toContain('data-testid="session-status-badge"');
    expect(html).toContain("Session ACTIVE");
    expect(html).toContain('data-testid="pause-session-button"');
    expect(html).toContain("Pause Queue");
    expect(html).toContain('data-testid="open-end-session-modal-button"');
    expect(html).toContain("End Session");

    // Start, Resume, and Pause banner must not appear
    expect(html).not.toContain('data-testid="start-session-button"');
    expect(html).not.toContain('data-testid="resume-session-button"');
    expect(html).not.toContain('data-testid="host-queue-paused-banner"');
    expect(html).not.toContain('data-testid="session-ended-notice"');
  });

  it("renders 'Resume Queue', 'End Session', and Pause Banner when session is PAUSED", () => {
    mockSessionDocData = {
      date: "2026-10-19",
      status: "PAUSED",
      queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 2 },
    };

    const html = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    expect(html).toContain('data-testid="session-status-badge"');
    expect(html).toContain("Session PAUSED");
    expect(html).toContain('data-testid="host-queue-paused-banner"');
    expect(html).toContain("Queue Calling Paused");
    expect(html).toContain('data-testid="resume-session-button"');
    expect(html).toContain("Resume Queue");
    expect(html).toContain('data-testid="open-end-session-modal-button"');
    expect(html).toContain("End Session");

    // Start and Pause buttons must not appear
    expect(html).not.toContain('data-testid="start-session-button"');
    expect(html).not.toContain('data-testid="pause-session-button"');
    expect(html).not.toContain('data-testid="session-ended-notice"');
  });

  it("renders 'Session Ended for Today' notice and no control buttons when session is ENDED", () => {
    mockSessionDocData = {
      date: "2026-10-19",
      status: "ENDED",
      queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 0 },
    };

    const html = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    expect(html).toContain('data-testid="session-status-badge"');
    expect(html).toContain("Session ENDED");
    expect(html).toContain('data-testid="session-ended-notice"');
    expect(html).toContain("Session Ended for Today");

    // All active control buttons must be absent
    expect(html).not.toContain('data-testid="start-session-button"');
    expect(html).not.toContain('data-testid="pause-session-button"');
    expect(html).not.toContain('data-testid="resume-session-button"');
    expect(html).not.toContain('data-testid="open-end-session-modal-button"');
  });

  it("does not render queue session controls in APPOINTMENT mode", () => {
    mockSessionDocData = {
      date: "2026-10-19",
      status: "ACTIVE",
    };

    const html = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-202"
        initialEventData={appointmentEvent}
        initialIsHost={true}
      />
    );

    // Appointment mode renders tabs (Schedule, Checked-In, Completed, All Bookings)
    expect(html).toContain("Schedule");
    expect(html).toContain("Scheduled Clinic");

    // Live Queue controls must never leak into Appointment mode
    expect(html).not.toContain('data-testid="start-session-button"');
    expect(html).not.toContain('data-testid="pause-session-button"');
    expect(html).not.toContain('data-testid="resume-session-button"');
    expect(html).not.toContain('data-testid="open-end-session-modal-button"');
  });

  it("disables Call Next button when session is not ACTIVE", () => {
    // 1. When session is PAUSED
    mockSessionDocData = {
      date: "2026-10-19",
      status: "PAUSED",
      queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 },
    };

    const pausedHtml = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    // Call Next button has disabled attribute
    expect(pausedHtml).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Call Next Ticket/);

    // 2. When session is INACTIVE (no session)
    mockSessionDocData = null;

    const inactiveHtml = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={liveQueueEvent}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );

    expect(inactiveHtml).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Call Next Ticket/);
  });

  it("renders Attendee Feedback section in both LIVE_QUEUE and APPOINTMENT host views and hides it when unauthorized", () => {
    mockSessionDocData = {
      date: "2026-10-19",
      status: "ACTIVE",
      queueState: { nextSequence: 2, currentlyServingSequence: 1, activeWaitingCount: 1 },
    };

    const liveHtml = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={{ ...liveQueueEvent, ratingMetrics: { average: 4.6, count: 5 } }}
        initialIsHost={true}
        initialSessionData={mockSessionDocData}
      />
    );
    expect(liveHtml).toContain('data-testid="host-feedback-section"');
    expect(liveHtml).toContain("Attendee Feedback");
    expect(liveHtml).toContain("4.6");
    expect(liveHtml).toContain("5 ratings");

    const apptHtml = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-202"
        initialEventData={{ ...appointmentEvent, ratingMetrics: { average: 0, count: 0 } }}
        initialIsHost={true}
      />
    );
    expect(apptHtml).toContain('data-testid="host-feedback-section"');
    expect(apptHtml).toContain("No ratings yet");

    const unauthorizedHtml = renderToStaticMarkup(
      <HostDashboardContent
        eventId="evt-101"
        initialEventData={{ ...liveQueueEvent, ratingMetrics: { average: 4.6, count: 5 } }}
        initialIsHost={false}
        initialSessionData={mockSessionDocData}
      />
    );
    expect(unauthorizedHtml).toContain("You are not authorized to view this dashboard.");
    expect(unauthorizedHtml).not.toContain('data-testid="host-feedback-section"');
  });
});
