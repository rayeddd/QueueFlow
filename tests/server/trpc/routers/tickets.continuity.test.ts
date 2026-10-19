import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

const MON_10_00_DHAKA = "2026-10-19T04:00:00Z"; // 10:00 AM in Asia/Dhaka (UTC+6)
const EVENT_PATH = "events/evt1";
const SESSION_DATE = "2026-10-19";

const baseEvent = {
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  schedule: { type: "RECURRING", timezone: "Asia/Dhaka", rules: [], exceptions: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
};

describe("ticketsRouter.getMyActiveTicket & continuity (Task 7.6A)", () => {
  let db: FakeFirestore;

  const getCaller = (uid?: string) =>
    appRouter.createCaller({
      user: uid ? { uid } : null,
      req: new Request("http://localhost"),
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(MON_10_00_DHAKA));

    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    db.seed(EVENT_PATH, baseEvent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("active ticket retrieval", () => {
    it("returns active ticket when attendee has a WAITING ticket", async () => {
      db.seed(`${EVENT_PATH}/tickets/t_wait`, {
        sessionId: SESSION_DATE,
        status: "WAITING",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
        createdAt: { toDate: () => new Date("2026-10-19T04:01:00Z") },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });

      expect(res).not.toBeNull();
      expect(res).toEqual({
        ticketId: "t_wait",
        eventId: "evt1",
        sessionId: SESSION_DATE,
        status: "WAITING",
        displayToken: "A1",
        tokenSequence: 1,
        createdAt: "2026-10-19T04:01:00.000Z",
      });
    });

    it("returns active ticket when attendee has a NEXT ticket", async () => {
      db.seed(`${EVENT_PATH}/tickets/t_next`, {
        sessionId: SESSION_DATE,
        status: "NEXT",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });

      expect(res).not.toBeNull();
      expect(res?.ticketId).toBe("t_next");
      expect(res?.status).toBe("NEXT");
      expect(res?.displayToken).toBe("A2");
    });

    it("returns active ticket when attendee has a CALLED ticket", async () => {
      db.seed(`${EVENT_PATH}/tickets/t_called`, {
        sessionId: SESSION_DATE,
        status: "CALLED",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 3, displayToken: "A3" },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });

      expect(res).not.toBeNull();
      expect(res?.ticketId).toBe("t_called");
      expect(res?.status).toBe("CALLED");
      expect(res?.displayToken).toBe("A3");
    });

    it("returns null when user has no ticket for the event", async () => {
      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });
      expect(res).toBeNull();
    });
  });

  describe("terminal tickets excluded", () => {
    it.each(["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW"])(
      "returns null when ticket status is %s",
      async (terminalStatus) => {
        db.seed(`${EVENT_PATH}/tickets/t_term`, {
          sessionId: SESSION_DATE,
          status: terminalStatus,
          attendee: { userId: "user_1", name: "Alice" },
          queueData: { tokenSequence: 1, displayToken: "A1" },
        });

        const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });
        expect(res).toBeNull();
      }
    );
  });

  describe("security and scoping", () => {
    it("does not return another user's active ticket", async () => {
      db.seed(`${EVENT_PATH}/tickets/t_other`, {
        sessionId: SESSION_DATE,
        status: "WAITING",
        attendee: { userId: "user_2", name: "Bob" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });
      expect(res).toBeNull();
    });

    it("does not return a ticket from another event", async () => {
      db.seed("events/evt2", { ...baseEvent });
      db.seed("events/evt2/tickets/t_evt2", {
        sessionId: SESSION_DATE,
        status: "WAITING",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt1" });
      expect(res).toBeNull();
    });

    it("rejects unauthenticated caller with UNAUTHORIZED", async () => {
      try {
        await getCaller().tickets.getMyActiveTicket({ eventId: "evt1" });
        expect.unreachable("Should have thrown");
      } catch (err: unknown) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((err as any).code).toBe("UNAUTHORIZED");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((err as any).message).toBe("Not authenticated");
      }
    });

    it("throws NOT_FOUND if event does not exist", async () => {
      await expect(
        getCaller("user_1").tickets.getMyActiveTicket({ eventId: "nonexistent_evt" })
      ).rejects.toThrow(/Event not found/);
    });
  });

  describe("session and timezone resolution", () => {
    it("resolves session using the event's configured timezone, ignoring local date mismatch", async () => {
      // 2026-10-19T16:00:00Z:
      // In UTC / London, date is 2026-10-19.
      // In Asia/Tokyo (UTC+9), date is 2026-10-20 (01:00 AM on Oct 20).
      vi.setSystemTime(new Date("2026-10-19T16:00:00Z"));

      db.seed("events/evt_tokyo", {
        ...baseEvent,
        schedule: { type: "RECURRING", timezone: "Asia/Tokyo", rules: [], exceptions: [] },
      });

      // Ticket from previous session (2026-10-19)
      db.seed("events/evt_tokyo/tickets/t_yesterday", {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      // Ticket for today's Tokyo session (2026-10-20)
      db.seed("events/evt_tokyo/tickets/t_today_tokyo", {
        sessionId: "2026-10-20",
        status: "WAITING",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      const res = await getCaller("user_1").tickets.getMyActiveTicket({ eventId: "evt_tokyo" });

      expect(res).not.toBeNull();
      expect(res?.sessionId).toBe("2026-10-20");
      expect(res?.ticketId).toBe("t_today_tokyo");
    });
  });

  describe("duplicate join preservation", () => {
    it("rejects duplicate join when user already has an active WAITING ticket", async () => {
      db.seed(`${EVENT_PATH}/sessions/${SESSION_DATE}`, {
        eventId: "evt1",
        date: SESSION_DATE,
        status: "ACTIVE",
        queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 },
      });
      db.seed(`${EVENT_PATH}/tickets/t1`, {
        sessionId: SESSION_DATE,
        status: "WAITING",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        getCaller("user_1").tickets.joinQueue({ eventId: "evt1", name: "Alice" })
      ).rejects.toThrow(/You are already waiting in this queue/);
    });

    it("rejects duplicate join when user already has an active CALLED ticket", async () => {
      db.seed(`${EVENT_PATH}/sessions/${SESSION_DATE}`, {
        eventId: "evt1",
        date: SESSION_DATE,
        status: "ACTIVE",
        queueState: { nextSequence: 2, currentlyServingSequence: 1, activeWaitingCount: 0 },
      });
      db.seed(`${EVENT_PATH}/tickets/t1`, {
        sessionId: SESSION_DATE,
        status: "CALLED",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        getCaller("user_1").tickets.joinQueue({ eventId: "evt1", name: "Alice" })
      ).rejects.toThrow(/You are already waiting in this queue/);
    });

    it("allows join when previous ticket reached a terminal status (e.g. COMPLETED)", async () => {
      db.seed(`${EVENT_PATH}/sessions/${SESSION_DATE}`, {
        eventId: "evt1",
        date: SESSION_DATE,
        status: "ACTIVE",
        queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 0 },
      });
      db.seed(`${EVENT_PATH}/tickets/t1`, {
        sessionId: SESSION_DATE,
        status: "COMPLETED",
        attendee: { userId: "user_1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await getCaller("user_1").tickets.joinQueue({ eventId: "evt1", name: "Alice" });
      expect(res.displayToken).toBe("A2");
      expect(res.ticketId).toBeDefined();
    });
  });
});
