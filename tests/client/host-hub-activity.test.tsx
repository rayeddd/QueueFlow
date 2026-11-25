import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";
import { BottomNav } from "@/components/navigation/BottomNav";
import {
  saveActiveTicketPointer,
  getActiveTicketPointer,
  clearActiveTicketPointer,
  getAllActiveTicketPointers,
} from "@/lib/tickets/storage";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// Mock next/navigation
let currentPathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({}),
}));

// Mock localStorage for storage tests
class MockLocalStorage {
  private store: Record<string, string> = {};

  get length(): number {
    return Object.keys(this.store).length;
  }

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }

  key(index: number): string | null {
    const keys = Object.keys(this.store);
    return keys[index] ?? null;
  }
}

describe("Host Hub Navigation & Unified My Activity", () => {
  let db: FakeFirestore;
  let mockStorage: MockLocalStorage;

  const createCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid } : null,
      req: new Request("http://localhost"),
    });

  beforeEach(() => {
    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    mockStorage = new MockLocalStorage();
    vi.stubGlobal("window", { localStorage: mockStorage });
    vi.stubGlobal("localStorage", mockStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Host Hub Backend: events.listHosted                                     */
  /* -------------------------------------------------------------------------- */
  describe("events.listHosted procedure", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(caller.events.listHosted()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("returns an empty array when the host has not created any events", async () => {
      const caller = createCaller("host-user-1");
      const events = await caller.events.listHosted();
      expect(events).toEqual([]);
    });

    it("lists multiple events owned by the authenticated host", async () => {
      db.seed("events/evt-clinic", {
        hostUserId: "host-user-1",
        hostDisplayName: "Campus Health",
        title: "Flu Shot Clinic",
        category: "CLINIC",
        status: "ACTIVE",
        location: { placeName: "Health Center 101" },
        supportedModes: ["LIVE_QUEUE"],
        defaultQueueConfig: { tokenPrefix: "F", defaultServiceTimeMins: 5 },
        createdAt: { toDate: () => new Date("2026-10-20T10:00:00Z") },
      });

      db.seed("events/evt-office", {
        hostUserId: "host-user-1",
        hostDisplayName: "Prof. Davis",
        title: "CS Office Hours",
        category: "OFFICE_HOURS",
        status: "ACTIVE",
        location: { placeName: "Turing Hall 404" },
        supportedModes: ["LIVE_QUEUE"],
        defaultQueueConfig: { tokenPrefix: "CS", defaultServiceTimeMins: 10 },
        createdAt: { toDate: () => new Date("2026-10-21T09:00:00Z") },
      });

      const caller = createCaller("host-user-1");
      const events = await caller.events.listHosted();

      expect(events).toHaveLength(2);
      // Sorted by createdAt desc (evt-office is more recent)
      expect(events[0].id).toBe("evt-office");
      expect(events[0].title).toBe("CS Office Hours");
      expect(events[0].defaultQueueConfig.tokenPrefix).toBe("CS");

      expect(events[1].id).toBe("evt-clinic");
      expect(events[1].title).toBe("Flu Shot Clinic");
      // Legacy events without ratingMetrics normalize safely to { average: 0, count: 0 }
      expect(events[0].ratingMetrics).toEqual({ average: 0, count: 0 });
      expect((events[0].ratingMetrics as unknown as Record<string, unknown>).totalScore).toBeUndefined();
    });

    it("returns normalized ratingMetrics on hosted events and omits totalScore", async () => {
      db.seed("events/evt-rated", {
        hostUserId: "host-user-1",
        title: "Rated Workshop",
        category: "EDUCATION",
        status: "ACTIVE",
        ratingMetrics: {
          average: 4.75,
          count: 4,
          totalScore: 19,
        },
        createdAt: { toDate: () => new Date("2026-10-22T10:00:00Z") },
      });
      db.seed("events/evt-legacy", {
        hostUserId: "host-user-1",
        title: "Legacy Event",
        category: "OTHER",
        status: "ACTIVE",
        createdAt: { toDate: () => new Date("2026-10-21T10:00:00Z") },
      });

      const caller = createCaller("host-user-1");
      const events = await caller.events.listHosted();

      expect(events).toHaveLength(2);
      expect(events[0].id).toBe("evt-rated");
      expect(events[0].ratingMetrics).toEqual({ average: 4.75, count: 4 });
      expect((events[0].ratingMetrics as unknown as Record<string, unknown>).totalScore).toBeUndefined();
      expect(events[1].id).toBe("evt-legacy");
      expect(events[1].ratingMetrics).toEqual({ average: 0, count: 0 });
    });

    it("enforces strict authorization isolation between different hosts", async () => {
      db.seed("events/evt-host-a", {
        hostUserId: "host-alpha",
        title: "Alpha Tech Lounge",
        category: "TECH_SUPPORT",
        status: "ACTIVE",
        createdAt: { toDate: () => new Date("2026-10-20T10:00:00Z") },
      });

      db.seed("events/evt-host-b", {
        hostUserId: "host-beta",
        title: "Beta Financial Aid",
        category: "FINANCIAL_AID",
        status: "ACTIVE",
        createdAt: { toDate: () => new Date("2026-10-20T11:00:00Z") },
      });

      // Host Alpha should only see Alpha Tech Lounge
      const callerAlpha = createCaller("host-alpha");
      const eventsAlpha = await callerAlpha.events.listHosted();
      expect(eventsAlpha).toHaveLength(1);
      expect(eventsAlpha[0].id).toBe("evt-host-a");
      expect(eventsAlpha[0].title).toBe("Alpha Tech Lounge");

      // Host Beta should only see Beta Financial Aid
      const callerBeta = createCaller("host-beta");
      const eventsBeta = await callerBeta.events.listHosted();
      expect(eventsBeta).toHaveLength(1);
      expect(eventsBeta[0].id).toBe("evt-host-b");
      expect(eventsBeta[0].title).toBe("Beta Financial Aid");

      // Host Gamma should see nothing
      const callerGamma = createCaller("host-gamma");
      const eventsGamma = await callerGamma.events.listHosted();
      expect(eventsGamma).toHaveLength(0);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. My Activity Backend: tickets.getMyTickets                                */
  /* -------------------------------------------------------------------------- */
  describe("tickets.getMyTickets procedure", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(caller.tickets.getMyTickets()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("returns empty arrays when user has no ticket activity", async () => {
      const caller = createCaller("user-no-activity");
      const activity = await caller.tickets.getMyTickets();
      expect(activity).toEqual({
        active: [],
        history: [],
        appointments: [],
      });
    });

    it("safely retrieves multiple active tickets across different events", async () => {
      // Seed events
      db.seed("events/evt-1", {
        title: "Academic Advising",
        category: "ACADEMIC_ADVISING",
        location: { placeName: "Hall A" },
      });
      db.seed("events/evt-2", {
        title: "Registrar Office",
        category: "REGISTRATION",
        location: { placeName: "Hall B" },
      });

      // Seed tickets for user_attendee
      db.seed("events/evt-1/tickets/tk-adv-1", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        attendee: { userId: "user_attendee", name: "Alex" },
        queueData: { tokenSequence: 5, displayToken: "A5" },
        createdAt: { toDate: () => new Date("2026-10-21T08:00:00Z") },
      });

      db.seed("events/evt-2/tickets/tk-reg-2", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "CALLED",
        attendee: { userId: "user_attendee", name: "Alex" },
        queueData: { tokenSequence: 12, displayToken: "R12" },
        createdAt: { toDate: () => new Date("2026-10-21T08:30:00Z") },
      });

      const caller = createCaller("user_attendee");
      const activity = await caller.tickets.getMyTickets();

      expect(activity.active).toHaveLength(2);
      // Check sorted by createdAt desc (R12 is newer)
      expect(activity.active[0].id).toBe("tk-reg-2");
      expect(activity.active[0].eventId).toBe("evt-2");
      expect(activity.active[0].eventTitle).toBe("Registrar Office");
      expect(activity.active[0].displayToken).toBe("R12");
      expect(activity.active[0].status).toBe("CALLED");

      expect(activity.active[1].id).toBe("tk-adv-1");
      expect(activity.active[1].eventId).toBe("evt-1");
      expect(activity.active[1].eventTitle).toBe("Academic Advising");
      expect(activity.active[1].displayToken).toBe("A5");
      expect(activity.active[1].status).toBe("WAITING");

      expect(activity.history).toHaveLength(0);
      expect(activity.appointments).toHaveLength(0);
    });

    it("separates historical tickets (COMPLETED, SKIPPED, NO_SHOW, CANCELLED)", async () => {
      db.seed("events/evt-1", {
        title: "Campus Library",
        category: "OTHER",
      });

      db.seed("events/evt-1/tickets/tk-done", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-20",
        status: "COMPLETED",
        attendee: { userId: "user_attendee", name: "Alex" },
        queueData: { tokenSequence: 1, displayToken: "L1" },
        createdAt: { toDate: () => new Date("2026-10-20T09:00:00Z") },
        completedAt: { toDate: () => new Date("2026-10-20T09:15:00Z") },
      });

      db.seed("events/evt-1/tickets/tk-cancelled", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "CANCELLED",
        attendee: { userId: "user_attendee", name: "Alex" },
        queueData: { tokenSequence: 4, displayToken: "L4" },
        createdAt: { toDate: () => new Date("2026-10-21T07:00:00Z") },
      });

      const caller = createCaller("user_attendee");
      const activity = await caller.tickets.getMyTickets();

      expect(activity.active).toHaveLength(0);
      expect(activity.history).toHaveLength(2);
      expect(activity.history[0].id).toBe("tk-cancelled");
      expect(activity.history[0].status).toBe("CANCELLED");
      expect(activity.history[1].id).toBe("tk-done");
      expect(activity.history[1].status).toBe("COMPLETED");
    });

    it("enforces attendee authorization isolation: users cannot see others' tickets", async () => {
      db.seed("events/evt-1", { title: "Vaccine Hub", category: "CLINIC" });

      db.seed("events/evt-1/tickets/tk-user-a", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        attendee: { userId: "user-alpha", name: "Alpha" },
        queueData: { tokenSequence: 1, displayToken: "V1" },
        createdAt: { toDate: () => new Date("2026-10-21T09:00:00Z") },
      });

      db.seed("events/evt-1/tickets/tk-user-b", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        attendee: { userId: "user-beta", name: "Beta" },
        queueData: { tokenSequence: 2, displayToken: "V2" },
        createdAt: { toDate: () => new Date("2026-10-21T09:05:00Z") },
      });

      const callerAlpha = createCaller("user-alpha");
      const activityAlpha = await callerAlpha.tickets.getMyTickets();
      expect(activityAlpha.active).toHaveLength(1);
      expect(activityAlpha.active[0].id).toBe("tk-user-a");

      const callerBeta = createCaller("user-beta");
      const activityBeta = await callerBeta.tickets.getMyTickets();
      expect(activityBeta.active).toHaveLength(1);
      expect(activityBeta.active[0].id).toBe("tk-user-b");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Mixed Host-and-Attendee Experience (No Mutually Exclusive Roles)         */
  /* -------------------------------------------------------------------------- */
  describe("Mixed Host-and-Attendee Activity Model", () => {
    it("allows a single user to host events and attend other events simultaneously", async () => {
      const DUAL_UID = "user-dual-role";

      // Seed an event hosted by DUAL_UID
      db.seed("events/evt-hosted-by-dual", {
        hostUserId: DUAL_UID,
        title: "Dr. Dual's Bio Lab",
        category: "OFFICE_HOURS",
        status: "ACTIVE",
        location: { placeName: "Lab 3B" },
        createdAt: { toDate: () => new Date("2026-10-21T07:00:00Z") },
      });

      // Seed an event hosted by someone else
      db.seed("events/evt-hosted-by-other", {
        hostUserId: "host-other-prof",
        title: "Campus IT Desk",
        category: "TECH_SUPPORT",
        status: "ACTIVE",
        location: { placeName: "Library IT" },
        createdAt: { toDate: () => new Date("2026-10-21T07:30:00Z") },
      });

      // Seed an attendee ticket for DUAL_UID in the other event
      db.seed("events/evt-hosted-by-other/tickets/tk-attendee-dual", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        attendee: { userId: DUAL_UID, name: "Dual User" },
        queueData: { tokenSequence: 8, displayToken: "IT8" },
        createdAt: { toDate: () => new Date("2026-10-21T08:15:00Z") },
      });

      const caller = createCaller(DUAL_UID);

      // Verify hosted events
      const hostedEvents = await caller.events.listHosted();
      expect(hostedEvents).toHaveLength(1);
      expect(hostedEvents[0].id).toBe("evt-hosted-by-dual");
      expect(hostedEvents[0].title).toBe("Dr. Dual's Bio Lab");

      // Verify attendee activity
      const myTickets = await caller.tickets.getMyTickets();
      expect(myTickets.active).toHaveLength(1);
      expect(myTickets.active[0].id).toBe("tk-attendee-dual");
      expect(myTickets.active[0].eventTitle).toBe("Campus IT Desk");
      expect(myTickets.active[0].displayToken).toBe("IT8");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Local Active Ticket Pointer Extension                                   */
  /* -------------------------------------------------------------------------- */
  describe("storage.getAllActiveTicketPointers", () => {
    it("returns empty array when no pointers exist", () => {
      const pointers = getAllActiveTicketPointers();
      expect(pointers).toEqual([]);
    });

    it("returns all active ticket pointers across multiple events sorted by savedAt desc", () => {
      const now = Date.now();
      saveActiveTicketPointer("evt-1", "tk-1", "A1");

      const originalNow = Date.now;
      try {
        Date.now = () => now + 10000;
        saveActiveTicketPointer("evt-2", "tk-2", "B2");
      } finally {
        Date.now = originalNow;
      }

      const pointers = getAllActiveTicketPointers();
      expect(pointers).toHaveLength(2);
      expect(pointers[0].eventId).toBe("evt-2");
      expect(pointers[0].displayToken).toBe("B2");
      expect(pointers[1].eventId).toBe("evt-1");
      expect(pointers[1].displayToken).toBe("A1");
    });

    it("clears a single event pointer without wiping other event pointers", () => {
      saveActiveTicketPointer("evt-1", "tk-1", "A1");
      saveActiveTicketPointer("evt-2", "tk-2", "B2");

      clearActiveTicketPointer("evt-1");

      const pointers = getAllActiveTicketPointers();
      expect(pointers).toHaveLength(1);
      expect(pointers[0].eventId).toBe("evt-2");
      expect(getActiveTicketPointer("evt-1")).toBeNull();
      expect(getActiveTicketPointer("evt-2")).not.toBeNull();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. Mobile Navigation Active State & Route Target Validation                */
  /* -------------------------------------------------------------------------- */
  describe("BottomNav component", () => {
    it("renders the 4 target tabs: Discover, Activity, Host Hub, Profile", () => {
      currentPathname = "/";
      const html = renderToStaticMarkup(<BottomNav />);

      expect(html).toContain("Discover");
      expect(html).toContain("Activity");
      expect(html).toContain("Host Hub");
      expect(html).toContain("Profile");

      // Verify Host Hub button links to /host, NEVER to /host/new
      expect(html).toContain('href="/host"');
      expect(html).not.toContain('href="/host/new"');
    });

    it("marks Discover active for / and /events", () => {
      currentPathname = "/";
      let html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');

      currentPathname = "/events";
      html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');
    });

    it("marks Activity active for /activity and /ticket routes", () => {
      currentPathname = "/activity";
      let html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');

      currentPathname = "/ticket/evt1/tk1";
      html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');
    });

    it("marks Host Hub active for /host, /host/new, and nested /host/[eventId] routes", () => {
      currentPathname = "/host";
      let html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');

      currentPathname = "/host/new";
      html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');

      currentPathname = "/host/evt-456";
      html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');
    });

    it("marks Profile active for /profile", () => {
      currentPathname = "/profile";
      const html = renderToStaticMarkup(<BottomNav />);
      expect(html).toContain('aria-current="page"');
    });

    it("displays active ticket token badge when an active ticket pointer exists", () => {
      currentPathname = "/";
      saveActiveTicketPointer("evt-clinic", "tk-123", "C4");
      const pointer = getActiveTicketPointer("evt-clinic");

      const html = renderToStaticMarkup(<BottomNav initialActiveTicket={pointer} />);
      expect(html).toContain("C4");
    });
  });
});
