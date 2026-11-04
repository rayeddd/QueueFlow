import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// 2026-10-19 is a Monday. Asia/Dhaka is UTC+6 with no DST.
const MON_10_00_DHAKA = "2026-10-19T04:00:00Z";
const EVENT_PATH = "events/evt1";
const SESSION_PATH = `${EVENT_PATH}/sessions/2026-10-19`;
const TICKETS_PATH = `${EVENT_PATH}/tickets`;

const mondayRules = [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }];

const baseEvent = {
  hostUserId: "host_1",
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  schedule: { type: "RECURRING", timezone: "Asia/Dhaka", rules: [], exceptions: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
};

describe("Live Queue Session Lifecycle (Task 7.1)", () => {
  let db: FakeFirestore;

  const caller = (uid: string) =>
    appRouter.createCaller({ user: { uid }, req: new Request("http://localhost") });

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    db.seed(EVENT_PATH, { ...baseEvent, ...overrides });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(MON_10_00_DHAKA));

    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Host Authorization and Ownership Guards                                 */
  /* -------------------------------------------------------------------------- */
  describe("Host Authorization & Ownership", () => {
    beforeEach(() => {
      seedEvent();
    });

    it("rejects non-owner callers with FORBIDDEN on all session control procedures", async () => {
      const nonHost = caller("intruder_uid");

      await expect(nonHost.tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(nonHost.tickets.pauseSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(nonHost.tickets.resumeSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(nonHost.tickets.endSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("rejects when event does not exist", async () => {
      await expect(
        caller("host_1").tickets.startSession({ eventId: "nonexistent" })
      ).rejects.toMatchObject({
        code: "FORBIDDEN", // hostProcedure checks authorizeEventHost first
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Mode Isolation (DEC-12)                                                 */
  /* -------------------------------------------------------------------------- */
  describe("Operating Mode Enforcement", () => {
    it("rejects all session operations on APPOINTMENT-only events", async () => {
      seedEvent({ supportedModes: ["APPOINTMENT"] });

      const host = caller("host_1");

      await expect(host.tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/does not support live queue/i),
      });

      await expect(host.tickets.pauseSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/does not support live queue/i),
      });

      await expect(host.tickets.resumeSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/does not support live queue/i),
      });

      await expect(host.tickets.endSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/does not support live queue/i),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. startSession                                                            */
  /* -------------------------------------------------------------------------- */
  describe("startSession", () => {
    it("proactively creates today's session with status ACTIVE and initial queueState", async () => {
      seedEvent();

      const res = await caller("host_1").tickets.startSession({ eventId: "evt1" });

      expect(res.status).toBe("ACTIVE");
      expect(res.sessionId).toBe("2026-10-19");

      const session = db.getData(SESSION_PATH);
      expect(session).toBeDefined();
      expect(session!.status).toBe("ACTIVE");
      expect(session!.date).toBe("2026-10-19");
      expect(session!.queueState).toEqual({
        nextSequence: 1,
        currentlyServingSequence: 0,
        activeWaitingCount: 0,
      });
      expect(session!.effectiveQueueConfig).toEqual(baseEvent.defaultQueueConfig);
    });

    it("supports non-recurring LIVE_QUEUE events", async () => {
      seedEvent({ schedule: { type: "ONE_TIME", timezone: "Asia/Dhaka" } });

      const res = await caller("host_1").tickets.startSession({ eventId: "evt1" });

      expect(res.status).toBe("ACTIVE");
      expect(db.getData(SESSION_PATH)?.status).toBe("ACTIVE");
    });

    it("activates an existing SCHEDULED session", async () => {
      seedEvent();
      db.seed(SESSION_PATH, {
        status: "SCHEDULED",
        queueState: { nextSequence: 1, currentlyServingSequence: 0, activeWaitingCount: 0 },
      });

      const res = await caller("host_1").tickets.startSession({ eventId: "evt1" });

      expect(res.status).toBe("ACTIVE");
      expect(db.getData(SESSION_PATH)?.status).toBe("ACTIVE");
    });

    it("is idempotent when session is already ACTIVE", async () => {
      seedEvent();
      db.seed(SESSION_PATH, {
        status: "ACTIVE",
        queueState: { nextSequence: 5, currentlyServingSequence: 2, activeWaitingCount: 3 },
      });

      const res = await caller("host_1").tickets.startSession({ eventId: "evt1" });

      expect(res.status).toBe("ACTIVE");
      // State and sequences MUST NOT be reset
      expect(db.getData(SESSION_PATH)?.queueState).toEqual({
        nextSequence: 5,
        currentlyServingSequence: 2,
        activeWaitingCount: 3,
      });
    });

    it("rejects if session is PAUSED, pointing to resume", async () => {
      seedEvent();
      db.seed(SESSION_PATH, { status: "PAUSED" });

      await expect(caller("host_1").tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/currently paused.*resume/i),
      });
    });

    it("rejects if session has already ENDED", async () => {
      seedEvent();
      db.seed(SESSION_PATH, { status: "ENDED" });

      await expect(caller("host_1").tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/already ended/i),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. pauseSession & resumeSession                                            */
  /* -------------------------------------------------------------------------- */
  describe("pauseSession & resumeSession", () => {
    beforeEach(() => {
      seedEvent();
    });

    it("pauseSession transitions ACTIVE to PAUSED without altering queueState or tickets", async () => {
      db.seed(SESSION_PATH, {
        status: "ACTIVE",
        queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 2 },
      });
      db.seed(`${TICKETS_PATH}/t1`, {
        sessionId: "2026-10-19",
        status: "WAITING",
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      const res = await caller("host_1").tickets.pauseSession({ eventId: "evt1" });

      expect(res.status).toBe("PAUSED");
      const session = db.getData(SESSION_PATH)!;
      expect(session.status).toBe("PAUSED");
      expect(session.queueState).toEqual({
        nextSequence: 4,
        currentlyServingSequence: 1,
        activeWaitingCount: 2,
      });

      // Ticket order and state preserved
      expect(db.getData(`${TICKETS_PATH}/t1`)?.status).toBe("WAITING");
    });

    it("pauseSession is idempotent when already PAUSED", async () => {
      db.seed(SESSION_PATH, { status: "PAUSED" });

      const res = await caller("host_1").tickets.pauseSession({ eventId: "evt1" });
      expect(res.status).toBe("PAUSED");
    });

    it("pauseSession fails if no session exists today", async () => {
      await expect(caller("host_1").tickets.pauseSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("pauseSession rejects pausing an ENDED session", async () => {
      db.seed(SESSION_PATH, { status: "ENDED" });

      await expect(caller("host_1").tickets.pauseSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/cannot pause an ended session/i),
      });
    });

    it("resumeSession transitions PAUSED to ACTIVE without altering queueState or sequence", async () => {
      db.seed(SESSION_PATH, {
        status: "PAUSED",
        queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 2 },
      });

      const res = await caller("host_1").tickets.resumeSession({ eventId: "evt1" });

      expect(res.status).toBe("ACTIVE");
      const session = db.getData(SESSION_PATH)!;
      expect(session.status).toBe("ACTIVE");
      expect(session.queueState).toEqual({
        nextSequence: 4,
        currentlyServingSequence: 1,
        activeWaitingCount: 2,
      });
    });

    it("resumeSession is idempotent when already ACTIVE", async () => {
      db.seed(SESSION_PATH, { status: "ACTIVE" });

      const res = await caller("host_1").tickets.resumeSession({ eventId: "evt1" });
      expect(res.status).toBe("ACTIVE");
    });

    it("resumeSession rejects resuming an ENDED session", async () => {
      db.seed(SESSION_PATH, { status: "ENDED" });

      await expect(caller("host_1").tickets.resumeSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/ended session cannot be resumed/i),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. endSession                                                              */
  /* -------------------------------------------------------------------------- */
  describe("endSession", () => {
    beforeEach(() => {
      seedEvent();
    });

    it("endSession transitions ACTIVE to ENDED, preserving queueState and tickets", async () => {
      db.seed(SESSION_PATH, {
        status: "ACTIVE",
        queueState: { nextSequence: 3, currentlyServingSequence: 1, activeWaitingCount: 1 },
      });
      db.seed(`${TICKETS_PATH}/t2`, {
        sessionId: "2026-10-19",
        status: "WAITING",
        queueData: { tokenSequence: 2, displayToken: "A2" },
      });

      const res = await caller("host_1").tickets.endSession({ eventId: "evt1" });

      expect(res.status).toBe("ENDED");
      const session = db.getData(SESSION_PATH)!;
      expect(session.status).toBe("ENDED");
      expect(session.queueState).toEqual({
        nextSequence: 3,
        currentlyServingSequence: 1,
        activeWaitingCount: 1,
      });

      // Ticket preserved for historical audit
      expect(db.getData(`${TICKETS_PATH}/t2`)?.status).toBe("WAITING");
    });

    it("endSession transitions PAUSED to ENDED", async () => {
      db.seed(SESSION_PATH, { status: "PAUSED" });

      const res = await caller("host_1").tickets.endSession({ eventId: "evt1" });

      expect(res.status).toBe("ENDED");
      expect(db.getData(SESSION_PATH)?.status).toBe("ENDED");
    });

    it("endSession is idempotent when already ENDED", async () => {
      db.seed(SESSION_PATH, { status: "ENDED" });

      const res = await caller("host_1").tickets.endSession({ eventId: "evt1" });
      expect(res.status).toBe("ENDED");
    });

    it("endSession fails if no session exists", async () => {
      await expect(caller("host_1").tickets.endSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 6. Lifecycle Interaction with joinQueue and callNext                       */
  /* -------------------------------------------------------------------------- */
  describe("Lifecycle Effects on joinQueue & callNext", () => {
    beforeEach(() => {
      seedEvent();
    });

    it("when PAUSED: rejects new joins and callNext, preserving queue order", async () => {
      db.seed(SESSION_PATH, {
        status: "PAUSED",
        queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 },
      });
      db.seed(`${TICKETS_PATH}/t1`, {
        sessionId: "2026-10-19",
        status: "WAITING",
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });

      // Join fails with PAUSED message
      await expect(
        caller("guest1").tickets.joinQueue({ eventId: "evt1", name: "Guest One" })
      ).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/queue is currently paused/i),
      });

      // Call next fails with not active message
      await expect(caller("host_1").tickets.callNext({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/not currently active/i),
      });

      // Resumed: callNext immediately calls the oldest waiting ticket (A1)
      await caller("host_1").tickets.resumeSession({ eventId: "evt1" });

      const callRes = await caller("host_1").tickets.callNext({ eventId: "evt1" });
      expect(callRes.displayToken).toBe("A1");
      expect(db.getData(`${TICKETS_PATH}/t1`)?.status).toBe("CALLED");
    });

    it("when ENDED: permanently blocks new joins and calls", async () => {
      db.seed(SESSION_PATH, {
        status: "ENDED",
        queueState: { nextSequence: 2, currentlyServingSequence: 1, activeWaitingCount: 0 },
      });

      await expect(
        caller("guest1").tickets.joinQueue({ eventId: "evt1", name: "Guest One" })
      ).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/queue has ended for today/i),
      });

      await expect(caller("host_1").tickets.callNext({ eventId: "evt1" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/not currently active/i),
      });
    });

    it("manually started session enables guest joins and does NOT get overwritten by ensureSession", async () => {
      // 1. Host starts session proactively
      await caller("host_1").tickets.startSession({ eventId: "evt1" });

      const initialSession = db.getData(SESSION_PATH)!;
      expect(initialSession.status).toBe("ACTIVE");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((initialSession.queueState as any).nextSequence).toBe(1);

      // 2. Guest 1 joins
      const j1 = await caller("guest1").tickets.joinQueue({ eventId: "evt1", name: "Alice" });
      expect(j1.displayToken).toBe("A1");

      // 3. Guest 2 joins
      const j2 = await caller("guest2").tickets.joinQueue({ eventId: "evt1", name: "Bob" });
      expect(j2.displayToken).toBe("A2");

      const postJoinSession = db.getData(SESSION_PATH)!;
      expect(postJoinSession.status).toBe("ACTIVE");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((postJoinSession.queueState as any).nextSequence).toBe(3);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((postJoinSession.queueState as any).activeWaitingCount).toBe(2);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 7. Operating Hours and Schedule Exceptions                                 */
  /* -------------------------------------------------------------------------- */
  describe("Operating Hours & Exceptions", () => {
    it("rejects startSession when current time is outside operating hours", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });
      // Monday 08:30 (outside 09:00 - 17:00) -> 02:30 UTC
      vi.setSystemTime(new Date("2026-10-19T02:30:00Z"));

      await expect(caller("host_1").tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/operating hours/i),
      });

      expect(db.getData(SESSION_PATH)).toBeUndefined();
    });

    it("rejects startSession when today is a closed exception", async () => {
      seedEvent({
        schedule: {
          ...baseEvent.schedule,
          rules: mondayRules,
          exceptions: [{ date: "2026-10-19", isClosed: true }],
        },
      });

      await expect(caller("host_1").tickets.startSession({ eventId: "evt1" })).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/operating hours/i),
      });

      expect(db.getData(SESSION_PATH)).toBeUndefined();
    });

    it("allows startSession inside operating hours", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });
      // Monday 10:00 (inside 09:00 - 17:00) -> 04:00 UTC
      vi.setSystemTime(new Date("2026-10-19T04:00:00Z"));

      const res = await caller("host_1").tickets.startSession({ eventId: "evt1" });
      expect(res.status).toBe("ACTIVE");
      expect(db.getData(SESSION_PATH)?.status).toBe("ACTIVE");
    });
  });
});
