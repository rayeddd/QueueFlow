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

    it("AUD-08: blocks callNext with PRECONDITION_FAILED while another ticket is CALLED (and under concurrent callNext calls)", async () => {
      const todaySessionId = new Date().toISOString().slice(0, 10);
      const todaySessionPath = `${EVENT_PATH}/sessions/${todaySessionId}`;
      const getTodayQueueState = (): QueueState =>
        (db.getData(todaySessionPath)?.queueState as QueueState) || {};

      db.seed(todaySessionPath, {
        eventId: "evt1",
        date: todaySessionId,
        status: "ACTIVE",
        queueState: { nextSequence: 3, currentlyServingSequence: 0, activeWaitingCount: 2 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: todaySessionId,
        status: "WAITING",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });
      db.seed(TICKET_PATH("t2"), {
        sessionId: todaySessionId,
        status: "WAITING",
        attendee: { userId: "user2", name: "Bob" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      const [r1, r2] = await Promise.allSettled([
        caller("host_uid").tickets.callNext({ eventId: "evt1" }),
        caller("host_uid").tickets.callNext({ eventId: "evt1" }),
      ]);

      const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
      const rejected = [r1, r2].filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        code: "PRECONDITION_FAILED",
      });

      expect(db.getData(TICKET_PATH("t1"))?.status).toBe("CALLED");
      expect(db.getData(TICKET_PATH("t2"))?.status).toBe("WAITING");
      expect(getTodayQueueState().currentlyServingSequence).toBe(1);
      expect(getTodayQueueState().activeWaitingCount).toBe(1);

      // Resolving t1 unlocks the next callNext cleanly
      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" });
      expect(getTodayQueueState().currentlyServingSequence).toBe(0);

      const nextRes = await caller("host_uid").tickets.callNext({ eventId: "evt1" });
      expect(nextRes.ticketId).toBe("t2");
      expect(db.getData(TICKET_PATH("t2"))?.status).toBe("CALLED");
      expect(getTodayQueueState().currentlyServingSequence).toBe(2);
    });

    it("AUD-08: blocks callNext even when session currentlyServingSequence is stale at 0 if a CALLED ticket exists, and restores remaining sequence on resolve", async () => {
      const todaySessionId = new Date().toISOString().slice(0, 10);
      const todaySessionPath = `${EVENT_PATH}/sessions/${todaySessionId}`;
      const getTodayQueueState = (): QueueState =>
        (db.getData(todaySessionPath)?.queueState as QueueState) || {};

      db.seed(todaySessionPath, {
        eventId: "evt1",
        date: todaySessionId,
        status: "ACTIVE",
        queueState: { nextSequence: 4, currentlyServingSequence: 0, activeWaitingCount: 1 },
      });
      db.seed(TICKET_PATH("t1"), {
        sessionId: todaySessionId,
        status: "CALLED",
        attendee: { userId: "user1", name: "Alice" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });
      db.seed(TICKET_PATH("t2"), {
        sessionId: todaySessionId,
        status: "CALLED",
        attendee: { userId: "user2", name: "Bob" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });
      db.seed(TICKET_PATH("t3"), {
        sessionId: todaySessionId,
        status: "WAITING",
        attendee: { userId: "user3", name: "Carol" },
        queueData: { tokenSequence: 3, displayToken: "A3" },
      });

      await expect(
        caller("host_uid").tickets.callNext({ eventId: "evt1" })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

      // Completing one of two legacy CALLED tickets keeps currentlyServingSequence pointed at the remaining one
      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "t1" });
      expect(getTodayQueueState().currentlyServingSequence).toBe(2);

      // Resolving the final CALLED ticket clears currentlyServingSequence to 0 and unblocks callNext
      await caller("host_uid").tickets.skipTicket({ eventId: "evt1", ticketId: "t2" });
      expect(getTodayQueueState().currentlyServingSequence).toBe(0);

      const thirdRes = await caller("host_uid").tickets.callNext({ eventId: "evt1" });
      expect(thirdRes.ticketId).toBe("t3");
    });
  });

  describe("R3-B: Service Telemetry Capture, Exclusions & Aggregation", () => {
    it("captures serviceContext at callNext in event timezone and aggregates valid COMPLETED observations without PII", async () => {
      vi.useFakeTimers();
      // 2026-11-28T20:00:00Z = 2026-11-29 02:00 AM in Asia/Dhaka (Sunday, dayOfWeek 0)
      vi.setSystemTime(new Date("2026-11-28T20:00:00.000Z"));

      try {
        db.seed("events/evt_dhaka", {
          hostUserId: "host_uid",
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { type: "RECURRING", timezone: "Asia/Dhaka", rules: [], exceptions: [] },
          defaultQueueConfig: { tokenPrefix: "D", startingSequence: 1, defaultServiceTimeMins: 10 },
        });
        db.seed("events/evt_dhaka/sessions/2026-11-29", {
          eventId: "evt_dhaka",
          date: "2026-11-29",
          status: "ACTIVE",
          queueState: { nextSequence: 4, currentlyServingSequence: 0, activeWaitingCount: 3 },
        });
        db.seed("events/evt_dhaka/tickets/tk_d1", {
          sessionId: "2026-11-29",
          type: "LIVE_QUEUE",
          status: "WAITING",
          attendee: { userId: "attendee_p1", name: "Secret Attendee", phone: "+8801700000000" },
          queueData: { tokenSequence: 1, displayToken: "D1" },
        });
        db.seed("events/evt_dhaka/tickets/tk_d2", {
          sessionId: "2026-11-29",
          type: "LIVE_QUEUE",
          status: "WAITING",
          attendee: { userId: "attendee_p2", name: "Second Attendee" },
          queueData: { tokenSequence: 2, displayToken: "D2" },
        });

        await caller("host_uid").tickets.callNext({ eventId: "evt_dhaka" });
        const calledTk = db.getData("events/evt_dhaka/tickets/tk_d1")!;
        const activeSession = db.getData("events/evt_dhaka/sessions/2026-11-29")!;
        const activeQueueState = activeSession.queueState as {
          activeWaitingCount: number;
          activeServiceStartedAtMs: number | null;
        };
        expect(calledTk.serviceContext).toMatchObject({
          featureVersion: 2,
          queueDepthAtCall: 2, // remaining WAITING depth (3 - 1) aligned with live session.activeWaitingCount
          timezone: "Asia/Dhaka",
          dayOfWeekFractionAtCall: 0, // Sunday in Asia/Dhaka despite Saturday in UTC
        });
        expect(activeQueueState.activeWaitingCount).toBe(2);
        expect(activeQueueState.activeServiceStartedAtMs).toBe(
          (calledTk.serviceContext as { calledAtEpochMs: number }).calledAtEpochMs
        );

        // Simulate 6.5 minutes of real active service
        vi.setSystemTime(new Date("2026-11-28T20:06:30.000Z"));
        await caller("host_uid").tickets.completeTicket({ eventId: "evt_dhaka", ticketId: "tk_d1" });

        // Active service resolution must atomically clear activeServiceStartedAtMs alongside currentlyServingSequence
        const resolvedSession = db.getData("events/evt_dhaka/sessions/2026-11-29")!;
        const resolvedQueueState = resolvedSession.queueState as {
          currentlyServingSequence: number;
          activeServiceStartedAtMs: number | null;
        };
        expect(resolvedQueueState.currentlyServingSequence).toBe(0);
        expect(resolvedQueueState.activeServiceStartedAtMs).toBeNull();

        // Duplicate completeTicket call must be idempotent and never double-count
        const dup = await caller("host_uid").tickets.completeTicket({
          eventId: "evt_dhaka",
          ticketId: "tk_d1",
        });
        expect(dup.alreadyResolved).toBe(true);

        const telDoc = db.getData("events/evt_dhaka/telemetry/service")!;
        expect(telDoc.schemaVersion).toBe(2);
        expect(telDoc.completedCount).toBe(1);
        expect(telDoc.validObservationCount).toBe(1);
        expect(telDoc.totalValidServiceMins).toBe(6.5);
        expect(telDoc.rollingAvgServiceMins).toBe(6.5);
        expect(telDoc.recentSamples).toHaveLength(1);
        expect(telDoc.recentSamples).toEqual([
          expect.objectContaining({ d: 6.5, q: 2, w: 0, v: 2 }),
        ]);

        // Ensure zero PII in telemetry doc
        const serializedTel = JSON.stringify(telDoc);
        expect(serializedTel).not.toContain("Secret Attendee");
        expect(serializedTel).not.toContain("attendee_p1");
        expect(serializedTel).not.toContain("+8801700000000");
        expect(serializedTel).not.toContain("tk_d1");

        // Independent events do not share telemetry
        expect(db.getData("events/evt1/telemetry/service")).toBeUndefined();

        // Telemetry authorization: ticket holder & host succeed; outsider forbidden
        const holderView = await caller("attendee_p2").tickets.getServiceTelemetry({
          eventId: "evt_dhaka",
          ticketId: "tk_d2",
        });
        expect(holderView.telemetry.completedCount).toBe(1);
        await expect(
          caller("stranger_uid").tickets.getServiceTelemetry({ eventId: "evt_dhaka", ticketId: "tk_d2" })
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      } finally {
        vi.useRealTimers();
      }
    });

    it("excludes NO_SHOW, SKIPPED, CANCELLED, invalid durations (<0.25 or >180m), missing context, and appointment paths", async () => {
      const today = new Date().toISOString().slice(0, 10);
      db.seed(`${EVENT_PATH}/sessions/${today}`, {
        eventId: "evt1",
        date: today,
        status: "ACTIVE",
        queueState: { nextSequence: 8, currentlyServingSequence: 0, activeWaitingCount: 5 },
      });

      // 1) NO_SHOW & SKIPPED must not record observations
      db.seed(TICKET_PATH("tk_ns"), {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u1", name: "U1" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
        serviceContext: { queueDepthAtCall: 2, timeOfDayFractionAtCall: 0.4, dayOfWeekFractionAtCall: 0.5, calledAtEpochMs: Date.now() - 120_000 },
      });
      await caller("host_uid").tickets.markNoShowTicket({ eventId: "evt1", ticketId: "tk_ns" });
      expect(db.getData("events/evt1/telemetry/service")).toBeUndefined();
      const nsSessionQueueState = db.getData(`${EVENT_PATH}/sessions/${today}`)?.queueState as
        | { activeServiceStartedAtMs?: number | null }
        | undefined;
      expect(nsSessionQueueState?.activeServiceStartedAtMs).toBeNull();

      db.seed(TICKET_PATH("tk_sk"), {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u2", name: "U2" },
        queueData: { tokenSequence: 2, displayToken: "A2" },
        serviceContext: { queueDepthAtCall: 2, timeOfDayFractionAtCall: 0.4, dayOfWeekFractionAtCall: 0.5, calledAtEpochMs: Date.now() - 120_000 },
      });
      await caller("host_uid").tickets.skipTicket({ eventId: "evt1", ticketId: "tk_sk" });
      expect(db.getData("events/evt1/telemetry/service")).toBeUndefined();

      // 2) Implausibly short (< 0.25m), implausibly long (> 180m), & missing serviceContext complete cleanly without polluting samples
      db.seed(TICKET_PATH("tk_short"), {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u3", name: "U3" },
        queueData: { tokenSequence: 3, displayToken: "A3" },
        serviceContext: { queueDepthAtCall: 1, timeOfDayFractionAtCall: 0.4, dayOfWeekFractionAtCall: 0.5, calledAtEpochMs: Date.now() - 2_000 },
      });
      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "tk_short" });

      db.seed(TICKET_PATH("tk_long"), {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u4", name: "U4" },
        queueData: { tokenSequence: 4, displayToken: "A4" },
        serviceContext: { queueDepthAtCall: 1, timeOfDayFractionAtCall: 0.4, dayOfWeekFractionAtCall: 0.5, calledAtEpochMs: Date.now() - 240 * 60_000 },
      });
      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "tk_long" });

      db.seed(TICKET_PATH("tk_noctx"), {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u5", name: "U5" },
        queueData: { tokenSequence: 5, displayToken: "A5" },
      });
      await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: "tk_noctx" });

      const tel = db.getData("events/evt1/telemetry/service")!;
      expect(tel.completedCount).toBe(3);
      expect(tel.validObservationCount).toBe(0);
      expect(tel.recentSamples).toEqual([]);

      // 3) Appointments complete without service-start timestamps -> no telemetry recorded
      db.seed("events/evt_appt", {
        hostUserId: "host_uid",
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
        defaultApptConfig: { slotDurationMins: 30, capacityPerSlot: 1 },
      });
      db.seed("events/evt_appt/tickets/appt_1", {
        type: "APPOINTMENT",
        status: "BOOKED",
        attendee: { userId: "u6", name: "Appt Guest" },
      });
      await caller("host_uid").tickets.checkInAppointment({ eventId: "evt_appt", ticketId: "appt_1" });
      await caller("host_uid").tickets.completeAppointment({ eventId: "evt_appt", ticketId: "appt_1" });
      expect(db.getData("events/evt_appt/telemetry/service")).toBeUndefined();

      // 4) Legacy v1 ticket/telemetry samples preserve v:1 tag rather than being silently promoted to v:2
      db.seed("events/evt_legacy/hosts", {});
      db.seed("events/evt_legacy", {
        hostUserId: "host_uid",
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
      });
      db.seed(`events/evt_legacy/sessions/${today}`, {
        eventId: "evt_legacy",
        date: today,
        status: "ACTIVE",
        queueState: { nextSequence: 5, currentlyServingSequence: 1, activeWaitingCount: 2 },
      });
      db.seed("events/evt_legacy/telemetry/service", {
        completedCount: 1,
        validObservationCount: 1,
        totalValidServiceMins: 7,
        rollingAvgServiceMins: 7,
        recentSamples: [{ d: 7, q: 4, t: 0.4, w: 0.5 }],
      });
      db.seed("events/evt_legacy/tickets/tk_legacy_inflight", {
        sessionId: today,
        status: "CALLED",
        attendee: { userId: "u_leg", name: "Legacy" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
        serviceContext: { queueDepthAtCall: 3, timeOfDayFractionAtCall: 0.4, dayOfWeekFractionAtCall: 0.5, calledAtEpochMs: Date.now() - 180_000 },
      });
      await caller("host_uid").tickets.completeTicket({ eventId: "evt_legacy", ticketId: "tk_legacy_inflight" });
      const upgradedTel = db.getData("events/evt_legacy/telemetry/service")!;
      const upgradedSamples = upgradedTel.recentSamples as Array<{ v?: number }>;
      expect(upgradedTel.schemaVersion).toBe(2);
      expect(upgradedSamples[0].v).toBe(1);
      expect(upgradedSamples[1].v).toBe(1);
    });

    it("caps recentSamples ring buffer strictly at 40 while keeping lifetime aggregates accurate", async () => {
      const today = new Date().toISOString().slice(0, 10);
      db.seed(`${EVENT_PATH}/sessions/${today}`, {
        eventId: "evt1",
        date: today,
        status: "ACTIVE",
        queueState: { nextSequence: 60, currentlyServingSequence: 0, activeWaitingCount: 5 },
      });

      const baseNow = Date.now();
      for (let i = 1; i <= 45; i++) {
        db.seed(TICKET_PATH(`tk_${i}`), {
          sessionId: today,
          status: "CALLED",
          attendee: { userId: `u_${i}`, name: `User ${i}` },
          queueData: { tokenSequence: i, displayToken: `A${i}` },
          serviceContext: {
            queueDepthAtCall: 2,
            timeOfDayFractionAtCall: 0.5,
            dayOfWeekFractionAtCall: 0.3,
            calledAtEpochMs: baseNow - 5 * 60_000,
          },
        });
        await caller("host_uid").tickets.completeTicket({ eventId: "evt1", ticketId: `tk_${i}` });
      }

      const tel = db.getData("events/evt1/telemetry/service")!;
      expect(tel.completedCount).toBe(45);
      expect(tel.validObservationCount).toBe(45);
      expect((tel.recentSamples as unknown[]).length).toBe(40);
      expect(tel.totalValidServiceMins).toBeGreaterThan(200);
    });
  });
});
