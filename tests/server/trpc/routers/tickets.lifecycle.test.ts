import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

interface QueueState {
  nextSequence?: number;
  currentlyServingSequence?: number;
  activeWaitingCount?: number;
}

interface LifecycleResult {
  ticketId: string;
  status: string;
  alreadyCancelled?: boolean;
  alreadyResolved?: boolean;
}

const EVENT_PATH = "events/evt1";
const SESSION_PATH = `${EVENT_PATH}/sessions/2026-10-19`;
const TICKET_PATH = (id: string) => `${EVENT_PATH}/tickets/${id}`;

const baseEvent = {
  hostUserId: "host_uid",
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  schedule: { type: "RECURRING", timezone: "UTC", rules: [], exceptions: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
};

const baseSession = {
  eventId: "evt1",
  date: "2026-10-19",
  status: "ACTIVE",
  queueState: {
    nextSequence: 3,
    currentlyServingSequence: 0,
    activeWaitingCount: 2,
  },
};

describe("tickets lifecycle mutations (Task 7.5)", () => {
  let db: FakeFirestore;

  const caller = (uid: string) =>
    appRouter.createCaller({ user: { uid }, req: new Request("http://localhost") });

  const getQueueState = (): QueueState =>
    (db.getData(SESSION_PATH)?.queueState as QueueState) || {};

  beforeEach(() => {
    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    db.seed(EVENT_PATH, baseEvent);
    db.seed(SESSION_PATH, baseSession);
  });

  describe("cancelTicket", () => {
    it("attendee can cancel their own WAITING ticket and activeWaitingCount decrements", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await caller("user1").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" });

      expect(res.status).toBe("CANCELLED");
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(ticket.status).toBe("CANCELLED");
      expect(ticket.resolvedAt).toBeDefined();
      expect(ticket.attendee).toEqual({ userId: "user1", name: "Alice" }); // Preserved

      expect(getQueueState().activeWaitingCount).toBe(1);
    });

    it("attendee cannot cancel another user's ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("user2").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Not authorized to cancel this ticket/);

      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("WAITING");
      expect(getQueueState().activeWaitingCount).toBe(2);
    });

    it("attendee cannot cancel a CALLED ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("user1").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Cannot cancel ticket with status 'CALLED'/);

      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("CALLED");
    });

    it("host can cancel a WAITING ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await caller("host_uid").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" });
      expect(res.status).toBe("CANCELLED");
      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("CANCELLED");
      expect(getQueueState().activeWaitingCount).toBe(1);
    });

    it("host cannot cancel a CALLED ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("host_uid").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Cannot cancel ticket with status 'CALLED'/);

      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("CALLED");
    });

    it("repeated cancel calls are idempotent and do not double-decrement waiting count", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await caller("user1").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" });
      expect(getQueueState().activeWaitingCount).toBe(1);

      const repeat = (await caller("user1").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" })) as LifecycleResult;
      expect(repeat.status).toBe("CANCELLED");
      expect(repeat.alreadyCancelled).toBe(true);
      expect(getQueueState().activeWaitingCount).toBe(1); // Not decremented again
    });
  });

  describe("completeTicket", () => {
    it("host completes CALLED ticket, sets currentlyServingSequence to 0, activeWaitingCount unchanged", async () => {
      db.seed(SESSION_PATH, {
        ...baseSession,
        queueState: { nextSequence: 3, currentlyServingSequence: 1, activeWaitingCount: 1 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" });

      expect(res.status).toBe("COMPLETED");
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(ticket.status).toBe("COMPLETED");
      expect(ticket.resolvedAt).toBeDefined();

      expect(getQueueState().currentlyServingSequence).toBe(0);
      expect(getQueueState().activeWaitingCount).toBe(1); // Unchanged
    });

    it("non-host cannot complete ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("user1").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow();

      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("CALLED");
    });

    it("rejects completion of WAITING ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Cannot transition ticket from status 'WAITING' to 'COMPLETED'/);
    });

    it("repeated complete calls are idempotent", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" });
      const repeat = (await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" })) as LifecycleResult;

      expect(repeat.status).toBe("COMPLETED");
      expect(repeat.alreadyResolved).toBe(true);
    });
  });

  describe("skipTicket", () => {
    it("host skips CALLED ticket, sets currentlyServingSequence to 0", async () => {
      db.seed(SESSION_PATH, {
        ...baseSession,
        queueState: { nextSequence: 3, currentlyServingSequence: 1, activeWaitingCount: 1 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await caller("host_uid").tickets.skipTicket({ eventId: "evt1", ticketId: "t1" });

      expect(res.status).toBe("SKIPPED");
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(ticket.status).toBe("SKIPPED");
      expect(ticket.resolvedAt).toBeDefined();

      expect(getQueueState().currentlyServingSequence).toBe(0);
    });

    it("rejects skip on WAITING ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("host_uid").tickets.skipTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Cannot transition ticket from status 'WAITING' to 'SKIPPED'/);
    });
  });

  describe("markNoShowTicket", () => {
    it("host marks CALLED ticket as NO_SHOW, sets currentlyServingSequence to 0", async () => {
      db.seed(SESSION_PATH, {
        ...baseSession,
        queueState: { nextSequence: 3, currentlyServingSequence: 1, activeWaitingCount: 1 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const res = await caller("host_uid").tickets.markNoShowTicket({ eventId: "evt1", ticketId: "t1" });

      expect(res.status).toBe("NO_SHOW");
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(ticket.status).toBe("NO_SHOW");
      expect(ticket.resolvedAt).toBeDefined();

      expect(getQueueState().currentlyServingSequence).toBe(0);
    });

    it("rejects markNoShow on WAITING ticket", async () => {
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      await expect(
        caller("host_uid").tickets.markNoShowTicket({ eventId: "evt1", ticketId: "t1" })
      ).rejects.toThrow(/Cannot transition ticket from status 'WAITING' to 'NO_SHOW'/);
    });
  });

  describe("concurrency and transactional safety", () => {
    it("concurrent callNext vs cancelTicket: exactly one operation succeeds first", async () => {
      db.seed(SESSION_PATH, {
        ...baseSession,
        queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      // Launch callNext and cancelTicket concurrently
      const [callResult, cancelResult] = await Promise.allSettled([
        caller("host_uid").tickets.callNext({ eventId: "evt1" }),
        caller("user1").tickets.cancelTicket({ eventId: "evt1", ticketId: "t1" }),
      ]);

      // Exactly one succeeds and the other either fails state guard or handles empty queue
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(["CALLED", "CANCELLED"]).toContain(ticket.status);
      expect(callResult.status === "fulfilled" || cancelResult.status === "fulfilled").toBe(true);
    });

    it("concurrent resolution attempts on CALLED ticket (complete vs skip)", async () => {
      db.seed(SESSION_PATH, {
        ...baseSession,
        queueState: { nextSequence: 2, currentlyServingSequence: 1, activeWaitingCount: 0 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: "2026-10-19",
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      const [res1, res2] = await Promise.allSettled([
        caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" }),
        caller("host_uid").tickets.skipTicket({ eventId: "evt1", ticketId: "t1" }),
      ]);

      // One of the two succeeded first and set the terminal state
      const ticket = db.getData(TICKET_PATH("t1"))!;
      expect(["COMPLETED", "SKIPPED"]).toContain(ticket.status);
      expect(getQueueState().currentlyServingSequence).toBe(0);

      // And at least one was rejected due to conflicting source state
      const rejected = [res1, res2].filter((r) => r.status === "rejected");
      expect(rejected.length).toBeGreaterThanOrEqual(1);
    });
  });
});
