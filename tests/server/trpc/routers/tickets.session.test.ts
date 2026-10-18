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

const baseEvent = {
  status: "ACTIVE",
  supportedModes: ["LIVE_QUEUE"],
  schedule: { type: "RECURRING", timezone: "Asia/Dhaka", rules: [], exceptions: [] },
  defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
};

describe("tickets.joinQueue — Session v1 (DEC-09)", () => {
  let db: FakeFirestore;

  const join = (uid: string, eventId = "evt1") =>
    appRouter
      .createCaller({ user: { uid }, req: new Request("http://localhost") })
      .tickets.joinQueue({ eventId, name: `Guest ${uid}` });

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

  describe("lazy Session creation", () => {
    it("first join creates today's Session from the Event defaults and issues the starting token", async () => {
      seedEvent();

      const result = await join("u1");

      expect(result.displayToken).toBe("A1");
      expect(db.createdPaths).toEqual([SESSION_PATH]);

      const session = db.getData(SESSION_PATH)!;
      expect(session).toMatchObject({
        eventId: "evt1",
        date: "2026-10-19",
        status: "ACTIVE",
        effectiveQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
        // The Session is born with the post-join state: token 1 issued, one waiting.
        queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 },
      });
      expect(session.createdAt).toBeDefined();
      expect(session.updatedAt).toBeDefined();
      expect(session).not.toHaveProperty("effectiveApptConfig");

      const ticketPaths = db.listPaths(TICKETS_PATH);
      expect(ticketPaths).toHaveLength(1);
      expect(db.getData(ticketPaths[0])).toMatchObject({
        type: "LIVE_QUEUE",
        sessionId: "2026-10-19",
        status: "WAITING",
        attendee: { userId: "u1" },
        queueData: { tokenSequence: 1, displayToken: "A1" },
      });
    });

    it("honors the Event's startingSequence and tokenPrefix", async () => {
      seedEvent({ defaultQueueConfig: { tokenPrefix: "Q", startingSequence: 5, defaultServiceTimeMins: 8 } });

      const result = await join("u1");

      expect(result.displayToken).toBe("Q5");
      expect(db.getData(SESSION_PATH)!.queueState).toMatchObject({ nextSequence: 6 });
    });

    it("snapshots appointment config only when the Event defines one", async () => {
      seedEvent({ defaultApptConfig: { slotDurationMins: 15, capacityPerSlot: 1 } });

      await join("u1");

      expect(db.getData(SESSION_PATH)!.effectiveApptConfig).toEqual({ slotDurationMins: 15, capacityPerSlot: 1 });
    });

    it("second join does not recreate the Session or reset the sequence", async () => {
      seedEvent();

      const first = await join("u1");
      const second = await join("u2");

      expect(first.displayToken).toBe("A1");
      expect(second.displayToken).toBe("A2");
      expect(db.createdPaths).toEqual([SESSION_PATH]); // created exactly once
      expect(db.getData(SESSION_PATH)!.queueState).toEqual({
        nextSequence: 3,
        currentlyServingSequence: 0,
        activeWaitingCount: 2,
      });
    });

    it("never overwrites an existing Session and preserves all queue state", async () => {
      seedEvent();
      db.seed(SESSION_PATH, {
        eventId: "evt1",
        date: "2026-10-19",
        status: "ACTIVE",
        createdAt: "original-created-at",
        effectiveQueueConfig: { tokenPrefix: "Z" },
        queueState: { nextSequence: 7, currentlyServingSequence: 4, activeWaitingCount: 3 },
      });

      const result = await join("u1");

      expect(result.displayToken).toBe("Z7"); // prefix comes from the existing Session snapshot
      expect(db.createdPaths).toEqual([]);
      expect(db.getData(SESSION_PATH)).toMatchObject({
        createdAt: "original-created-at",
        effectiveQueueConfig: { tokenPrefix: "Z" },
        queueState: { nextSequence: 8, currentlyServingSequence: 4, activeWaitingCount: 4 },
      });
    });

    it("still rejects a duplicate join by the same user without changing the sequence", async () => {
      seedEvent();
      await join("u1");

      await expect(join("u1")).rejects.toMatchObject({ code: "CONFLICT" });

      expect(db.getData(SESSION_PATH)!.queueState).toMatchObject({ nextSequence: 2, activeWaitingCount: 1 });
    });
  });

  describe("concurrent first joins", () => {
    it("create the Session once, issue unique sequential tokens, and never reset state", async () => {
      seedEvent();

      const results = await Promise.all(["u1", "u2", "u3", "u4", "u5"].map((uid) => join(uid)));

      const tokens = results.map((r) => r.displayToken).sort();
      expect(tokens).toEqual(["A1", "A2", "A3", "A4", "A5"]);
      expect(new Set(tokens).size).toBe(5);

      expect(db.createdPaths).toEqual([SESSION_PATH]); // exactly one creation
      expect(db.retries).toBeGreaterThan(0); // the losers really did conflict and retry
      expect(db.getData(SESSION_PATH)!.queueState).toEqual({
        nextSequence: 6,
        currentlyServingSequence: 0,
        activeWaitingCount: 5,
      });
      expect(db.listPaths(TICKETS_PATH)).toHaveLength(5);
    });
  });

  describe("operating hours gating", () => {
    const mondayRules = [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }];

    it("allows a join inside the operating window", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });

      await expect(join("u1")).resolves.toMatchObject({ displayToken: "A1" });
    });

    it("rejects outside the window: no Session, no ticket, Event untouched", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });
      vi.setSystemTime(new Date("2026-10-19T12:00:00Z")); // 18:00 Dhaka

      await expect(join("u1")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/operating hours/i),
      });

      expect(db.getData(SESSION_PATH)).toBeUndefined();
      expect(db.listPaths(TICKETS_PATH)).toHaveLength(0);
      expect(db.createdPaths).toEqual([]);
      expect(db.getData(EVENT_PATH)!.status).toBe("ACTIVE");
    });

    it("rejects on a non-operating day", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });
      vi.setSystemTime(new Date("2026-10-20T04:00:00Z")); // Tuesday 10:00 Dhaka

      await expect(join("u1")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/operating hours/i),
      });

      expect(db.getData("events/evt1/sessions/2026-10-20")).toBeUndefined();
      expect(db.listPaths(TICKETS_PATH)).toHaveLength(0);
    });

    it("rejects during a closed exception", async () => {
      seedEvent({
        schedule: { ...baseEvent.schedule, rules: mondayRules, exceptions: [{ date: "2026-10-19", isClosed: true }] },
      });

      await expect(join("u1")).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

      expect(db.getData(SESSION_PATH)).toBeUndefined();
    });

    it("rejects new joins outside hours even when today's Session already exists, leaving it and its tickets untouched", async () => {
      seedEvent({ schedule: { ...baseEvent.schedule, rules: mondayRules } });
      db.seed(SESSION_PATH, {
        status: "ACTIVE",
        queueState: { nextSequence: 3, currentlyServingSequence: 0, activeWaitingCount: 2 },
      });
      db.seed(`${TICKETS_PATH}/existing`, { status: "WAITING", sessionId: "2026-10-19", attendee: { userId: "other" } });
      vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));

      await expect(join("u1")).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

      expect(db.getData(SESSION_PATH)).toMatchObject({
        status: "ACTIVE",
        queueState: { nextSequence: 3, activeWaitingCount: 2 },
      });
      expect(db.getData(`${TICKETS_PATH}/existing`)).toMatchObject({ status: "WAITING" });
    });

    it("treats empty rules as no operating-hours restriction at any time", async () => {
      seedEvent();
      vi.setSystemTime(new Date("2026-10-19T21:30:00Z")); // 03:30 Tuesday in Dhaka; session id changes accordingly

      const result = await join("u1");

      expect(result.displayToken).toBe("A1");
      expect(db.getData("events/evt1/sessions/2026-10-20")).toBeDefined();
    });
  });

  describe("queue-level session status", () => {
    const seedSession = (status: string) =>
      db.seed(SESSION_PATH, {
        status,
        effectiveQueueConfig: { tokenPrefix: "A" },
        queueState: { nextSequence: 4, currentlyServingSequence: 1, activeWaitingCount: 2 },
      });

    it("rejects with a distinct message when the Session is PAUSED, leaving state unchanged", async () => {
      seedEvent();
      seedSession("PAUSED");

      await expect(join("u1")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/paused/i),
      });

      expect(db.getData(SESSION_PATH)!.queueState).toEqual({
        nextSequence: 4,
        currentlyServingSequence: 1,
        activeWaitingCount: 2,
      });
      expect(db.listPaths(TICKETS_PATH)).toHaveLength(0);
    });

    it("rejects with a distinct message when the Session is ENDED, leaving state unchanged", async () => {
      seedEvent();
      seedSession("ENDED");

      await expect(join("u1")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: expect.stringMatching(/ended/i),
      });

      expect(db.getData(SESSION_PATH)!.queueState).toMatchObject({ nextSequence: 4 });
      expect(db.listPaths(TICKETS_PATH)).toHaveLength(0);
    });

    it("uses three different messages for paused, ended and outside-hours", async () => {
      const messages = new Set<string>();

      seedEvent();
      seedSession("PAUSED");
      await join("u1").catch((e) => messages.add(e.message));
      seedSession("ENDED");
      await join("u1").catch((e) => messages.add(e.message));
      seedEvent({ schedule: { ...baseEvent.schedule, rules: [{ dayOfWeek: 2, startTime: "09:00", endTime: "17:00" }] } });
      await join("u1").catch((e) => messages.add(e.message));

      expect(messages.size).toBe(3);
    });

    it("keeps the generic error for an unrecognized Session status", async () => {
      seedEvent();
      seedSession("SCHEDULED");

      await expect(join("u1")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "The queue is not currently active for this event today.",
      });
    });
  });

  describe("scope limits (non-RECURRING schedules keep previous behavior)", () => {
    it.each([
      ["no schedule type", { timezone: "Asia/Dhaka" }],
      ["ONE_TIME", { type: "ONE_TIME", timezone: "Asia/Dhaka" }],
    ])("does not create a Session for %s events", async (_label, schedule) => {
      seedEvent({ schedule });

      await expect(join("u1")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "The queue is not currently active for this event today.",
      });

      expect(db.getData(SESSION_PATH)).toBeUndefined();
      expect(db.createdPaths).toEqual([]);
    });

    it("still joins an existing ACTIVE Session for a non-RECURRING event", async () => {
      seedEvent({ schedule: { timezone: "Asia/Dhaka" } });
      db.seed(SESSION_PATH, {
        status: "ACTIVE",
        effectiveQueueConfig: { tokenPrefix: "A" },
        queueState: { nextSequence: 1, currentlyServingSequence: 0, activeWaitingCount: 0 },
      });

      await expect(join("u1")).resolves.toMatchObject({ displayToken: "A1" });
    });

    it("does not change the pre-existing event guards", async () => {
      seedEvent({ status: "ARCHIVED" });
      await expect(join("u1")).rejects.toMatchObject({ message: "Event is not active" });

      seedEvent({ supportedModes: ["APPOINTMENT"] });
      await expect(join("u1")).rejects.toMatchObject({ message: "Event does not support live queues" });
    });
  });
});
