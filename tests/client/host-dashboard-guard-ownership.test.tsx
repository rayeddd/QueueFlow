import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HostDashboardClient, {
  HostDashboardContent,
} from "@/app/host/[eventId]/HostDashboardClient";
import { appRouter } from "@/server/trpc/router";
import { getSessionDateId } from "@/server/queue/sessions";
import { FakeFirestore, FakeQuery } from "../helpers/fake-firestore";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Ensure FakeQuery supports orderBy chaining for queries like callNext
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(FakeQuery.prototype as any).orderBy = function () {
  return this;
};

// Navigation mocks
let currentPathname = "/host/evt-101";
let currentParams = { eventId: "evt-101" };
const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => currentParams,
}));

// Firebase Admin Mock for tRPC server testing
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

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

const HOST_UID = "host-user-authoritative";
const NON_HOST_UID = "different-registered-user";

const sampleLiveQueueEvent = {
  id: "evt-101",
  hostUserId: HOST_UID,
  title: "General Advising Counter",
  description: "Walk-in advising and academic consultations",
  category: "ACADEMIC_ADVISING",
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  location: { placeName: "Student Center 201" },
  schedule: { timezone: "UTC", rules: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 10 },
};

const sampleAppointmentEvent = {
  id: "evt-202",
  hostUserId: HOST_UID,
  title: "Specialist Health Services",
  description: "Scheduled medical appointments",
  category: "CLINIC",
  status: "ACTIVE",
  supportedModes: ["APPOINTMENT"],
  location: { placeName: "Health Pavilion Suite B" },
  schedule: { timezone: "America/New_York", rules: [] },
  defaultApptConfig: {
    slotDurationMins: 30,
    capacityPerSlot: 1,
    advanceBookingDays: 14,
    allowCancellation: true,
    allowRescheduling: true,
  },
};

describe("QueueFlow Phase 4.7 — Stage 4: Host Dashboard Authentication & Ownership", () => {
  let db: FakeFirestore;

  const createServerCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid, email: `${uid}@example.com` } : null,
      req: new Request("http://localhost"),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = "/host/evt-101";
    currentParams = { eventId: "evt-101" };

    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    mockAuthValue = {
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
      emailVerified: false,
      signInWithEmail: vi.fn(),
      registerWithEmail: vi.fn(),
      signOutUser: vi.fn(),
      sendVerificationEmail: vi.fn(),
      clearError: vi.fn(),
      ensureAnonymousUser: vi.fn(),
    };
  });

  /* -------------------------------------------------------------------------- */
  /* 1. RouteGuard Integration: /host/[eventId]                                 */
  /* -------------------------------------------------------------------------- */
  describe("RouteGuard integration for /host/[eventId]", () => {
    it("renders RouteGuardLoadingFallback and blocks dashboard render while auth is loading", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: true,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <HostDashboardClient
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={true}
        />
      );

      // Loading fallback should be visible
      expect(html).toContain("Checking authentication...");
      expect(html).toContain('role="status"');

      // Protected dashboard content must NOT be rendered
      expect(html).not.toContain("General Advising Counter");
      expect(html).not.toContain("Call Next");
      expect(html).not.toContain("Active Waiting");
    });

    it("blocks unauthenticated visitors and preserves redirect target /host/evt-101", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <HostDashboardClient
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={true}
        />
      );

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("General Advising Counter");
      expect(html).not.toContain("Call Next");
    });

    it("blocks anonymous guest sessions from viewing host dashboard", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: { uid: "anon-visitor-999", isAnonymous: true } as unknown as FirebaseUser,
        isAnonymous: true,
        isAuthenticated: false,
      };

      const html = renderToStaticMarkup(
        <HostDashboardClient
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={true}
        />
      );

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("General Advising Counter");
      expect(html).not.toContain("Call Next");
    });

    it("allows registered users through RouteGuard even if email is unverified", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: HOST_UID,
          email: "unverified-host@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: false,
      };

      const html = renderToStaticMarkup(
        <HostDashboardClient
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={true}
        />
      );

      expect(html).toContain("General Advising Counter");
      expect(html).toContain("Call Next");
      expect(html).not.toContain("Checking authentication...");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Frontend Event Ownership Authorization                                  */
  /* -------------------------------------------------------------------------- */
  describe("Frontend event ownership checks", () => {
    it("renders unauthorized banner when an authenticated user is NOT the event host", () => {
      const html = renderToStaticMarkup(
        <HostDashboardContent
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={false}
        />
      );

      expect(html).toContain("You are not authorized to view this dashboard.");
      expect(html).toContain("Return to Events");
      expect(html).toContain('href="/events"');

      // Real queue controls must be hidden
      expect(html).not.toContain("Call Next");
      expect(html).not.toContain("Currently Serving");
    });

    it("renders full Live Queue dashboard when authenticated user is the event host", () => {
      const html = renderToStaticMarkup(
        <HostDashboardContent
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
          initialIsHost={true}
        />
      );

      expect(html).toContain("General Advising Counter");
      expect(html).toContain("Call Next");
      expect(html).toContain("Currently Serving");
      expect(html).toContain("Waiting");
      expect(html).not.toContain("You are not authorized to view this dashboard.");
    });

    it("renders full Appointment dashboard when authenticated user is the appointment host", () => {
      const html = renderToStaticMarkup(
        <HostDashboardContent
          eventId="evt-202"
          initialEventData={sampleAppointmentEvent}
          initialIsHost={true}
        />
      );

      expect(html).toContain("Specialist Health Services");
      expect(html).toContain("Mode: Appointments");
      expect(html).toContain("Booked");
      expect(html).toContain("Checked In");
      expect(html).toContain("Authoritative venue scheduling");
      expect(html).not.toContain("You are not authorized to view this dashboard.");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Server-Side Ownership Enforcement: Host Procedures                       */
  /* -------------------------------------------------------------------------- */
  describe("Server-side host ownership enforcement across all operations", () => {
    beforeEach(() => {
      const todaySessionId = getSessionDateId(sampleLiveQueueEvent.schedule.timezone);
      db.seed("events/evt-101", sampleLiveQueueEvent);
      db.seed(`events/evt-101/sessions/${todaySessionId}`, {
        eventId: "evt-101",
        date: todaySessionId,
        status: "ACTIVE",
        queueState: {
          nextSequence: 3,
          currentlyServingSequence: 1,
          activeWaitingCount: 1,
        },
      });
      db.seed("events/evt-101/tickets/tkt-called", {
        sessionId: todaySessionId,
        status: "CALLED",
        type: "LIVE_QUEUE",
        attendee: { userId: "user-attendee-1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });
      db.seed("events/evt-101/tickets/tkt-waiting", {
        sessionId: todaySessionId,
        status: "WAITING",
        type: "LIVE_QUEUE",
        attendee: { userId: "user-attendee-2", name: "Bob" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      // Appointment event
      db.seed("events/evt-202", sampleAppointmentEvent);
      db.seed("events/evt-202/tickets/tkt-appt", {
        eventId: "evt-202",
        type: "APPOINTMENT",
        status: "BOOKED",
        sessionId: "2026-10-26",
        apptData: {
          slotId: "0900",
          startTime: "09:00",
          endTime: "09:30",
          date: "2026-10-26",
          timezone: "America/New_York",
        },
        attendee: { userId: "user-attendee-3", name: "Charlie" },
      });
    });

    it("callNext: allows authoritative host once active called ticket is resolved, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.callNext({ eventId: "evt-101" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      await expect(
        hostCaller.tickets.callNext({ eventId: "evt-101" })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

      await hostCaller.tickets.completeTicket({ eventId: "evt-101", ticketId: "tkt-called" });
      const res = await hostCaller.tickets.callNext({ eventId: "evt-101" });
      expect(res.ticketId).toBe("tkt-waiting");
      expect(res.displayToken).toBe("A2");
      expect(db.getData("events/evt-101/tickets/tkt-waiting")?.status).toBe("CALLED");
    });

    it("completeTicket: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.completeTicket({ eventId: "evt-101", ticketId: "tkt-called" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.completeTicket({ eventId: "evt-101", ticketId: "tkt-called" });
      expect(res.status).toBe("COMPLETED");
    });

    it("skipTicket: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.skipTicket({ eventId: "evt-101", ticketId: "tkt-called" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.skipTicket({ eventId: "evt-101", ticketId: "tkt-called" });
      expect(res.status).toBe("SKIPPED");
    });

    it("markNoShowTicket: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.markNoShowTicket({ eventId: "evt-101", ticketId: "tkt-called" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.markNoShowTicket({ eventId: "evt-101", ticketId: "tkt-called" });
      expect(res.status).toBe("NO_SHOW");
    });

    it("cancelTicket: allows host to cancel a waiting ticket, rejects unrelated user with FORBIDDEN", async () => {
      const unrelatedCaller = createServerCaller("stranger-user-4");
      await expect(
        unrelatedCaller.tickets.cancelTicket({ eventId: "evt-101", ticketId: "tkt-waiting" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.cancelTicket({ eventId: "evt-101", ticketId: "tkt-waiting" });
      expect(res.status).toBe("CANCELLED");
    });

    it("checkInAppointment: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.checkInAppointment({ eventId: "evt-202", ticketId: "tkt-appt" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.checkInAppointment({ eventId: "evt-202", ticketId: "tkt-appt" });
      expect(res.status).toBe("CHECKED_IN");
    });

    it("completeAppointment: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      // First check in
      db.seed("events/evt-202/tickets/tkt-appt", {
        eventId: "evt-202",
        type: "APPOINTMENT",
        status: "CHECKED_IN",
        apptData: { date: "2026-10-26", slotId: "0900", startTime: "09:00", endTime: "09:30" },
        attendee: { userId: "user-attendee-3" },
      });

      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.completeAppointment({ eventId: "evt-202", ticketId: "tkt-appt" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.completeAppointment({ eventId: "evt-202", ticketId: "tkt-appt" });
      expect(res.status).toBe("COMPLETED");
    });

    it("markAppointmentNoShow: allows authoritative host, rejects unauthorized user with FORBIDDEN", async () => {
      const nonHostCaller = createServerCaller(NON_HOST_UID);
      await expect(
        nonHostCaller.tickets.markAppointmentNoShow({ eventId: "evt-202", ticketId: "tkt-appt" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.markAppointmentNoShow({ eventId: "evt-202", ticketId: "tkt-appt" });
      expect(res.status).toBe("NO_SHOW");
    });

    it("cancelAppointment: allows host, rejects unrelated user with FORBIDDEN", async () => {
      const unrelatedCaller = createServerCaller("stranger-user-5");
      await expect(
        unrelatedCaller.tickets.cancelAppointment({ eventId: "evt-202", ticketId: "tkt-appt" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const hostCaller = createServerCaller(HOST_UID);
      const res = await hostCaller.tickets.cancelAppointment({ eventId: "evt-202", ticketId: "tkt-appt" });
      expect(res.status).toBe("CANCELLED");
    });
  });
});
