import { describe, it, expect } from "vitest";
import { checkOperatingHours, ensureSession, getSessionDateId } from "@/server/queue/sessions";
import { FakeFirestore } from "../../helpers/fake-firestore";

// 2026-10-19 is a Monday. Asia/Dhaka is UTC+6 with no DST.
const MON_10_00_DHAKA = new Date("2026-10-19T04:00:00Z");
const TZ = "Asia/Dhaka";

const mondayRule = { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" };
const at = (iso: string) => new Date(iso);

describe("getSessionDateId", () => {
  it("uses the event timezone calendar date, not UTC", () => {
    const instant = at("2026-10-18T19:00:00Z"); // 01:00 on the 19th in Dhaka, still the 18th in UTC
    expect(getSessionDateId("Asia/Dhaka", instant)).toBe("2026-10-19");
    expect(getSessionDateId("UTC", instant)).toBe("2026-10-18");
  });

  it("falls back to UTC when no timezone is configured", () => {
    expect(getSessionDateId(undefined, at("2026-10-18T19:00:00Z"))).toBe("2026-10-18");
  });
});

describe("checkOperatingHours", () => {
  it("treats missing schedule or empty/invalid rules as no restriction", () => {
    expect(checkOperatingHours(undefined, MON_10_00_DHAKA)).toEqual({ open: true });
    expect(checkOperatingHours({ timezone: TZ, rules: [] }, MON_10_00_DHAKA)).toEqual({ open: true });
    expect(checkOperatingHours({ timezone: TZ }, MON_10_00_DHAKA)).toEqual({ open: true });
    expect(checkOperatingHours({ timezone: TZ, rules: "nope" }, MON_10_00_DHAKA)).toEqual({ open: true });
  });

  it("is open inside a rule window (start inclusive, end exclusive)", () => {
    const schedule = { timezone: TZ, rules: [mondayRule] };
    expect(checkOperatingHours(schedule, MON_10_00_DHAKA)).toEqual({ open: true });
    expect(checkOperatingHours(schedule, at("2026-10-19T03:00:00Z"))).toEqual({ open: true }); // 09:00
    expect(checkOperatingHours(schedule, at("2026-10-19T10:59:00Z"))).toEqual({ open: true }); // 16:59
  });

  it("is closed outside the window on an operating day", () => {
    const schedule = { timezone: TZ, rules: [mondayRule] };
    expect(checkOperatingHours(schedule, at("2026-10-19T02:59:00Z"))).toEqual({ open: false, reason: "OUTSIDE_HOURS" }); // 08:59
    expect(checkOperatingHours(schedule, at("2026-10-19T11:00:00Z"))).toEqual({ open: false, reason: "OUTSIDE_HOURS" }); // 17:00
  });

  it("is closed on a non-operating weekday", () => {
    const schedule = { timezone: TZ, rules: [mondayRule] };
    expect(checkOperatingHours(schedule, at("2026-10-20T04:00:00Z"))).toEqual({
      open: false,
      reason: "NON_OPERATING_DAY",
    }); // Tuesday 10:00
  });

  it("evaluates the window in the event timezone", () => {
    const schedule = { rules: [mondayRule] };
    expect(checkOperatingHours({ ...schedule, timezone: "Asia/Dhaka" }, MON_10_00_DHAKA)).toEqual({ open: true });
    // Same instant is 00:00 Monday in New York: before opening.
    expect(checkOperatingHours({ ...schedule, timezone: "America/New_York" }, MON_10_00_DHAKA)).toEqual({
      open: false,
      reason: "OUTSIDE_HOURS",
    });
  });

  it("is closed on a closed-exception date even inside the regular window", () => {
    const schedule = { timezone: TZ, rules: [mondayRule], exceptions: [{ date: "2026-10-19", isClosed: true }] };
    expect(checkOperatingHours(schedule, MON_10_00_DHAKA)).toEqual({ open: false, reason: "CLOSED_EXCEPTION" });
  });

  it("applies an overridden-hours exception in place of the regular rules", () => {
    const schedule = {
      timezone: TZ,
      rules: [mondayRule],
      exceptions: [{ date: "2026-10-19", isClosed: false, operatingHours: { start: "10:00", end: "14:00" } }],
    };
    expect(checkOperatingHours(schedule, at("2026-10-19T03:30:00Z"))).toEqual({
      open: false,
      reason: "OUTSIDE_HOURS",
    }); // 09:30: inside the regular rule, outside the override
    expect(checkOperatingHours(schedule, at("2026-10-19T05:00:00Z"))).toEqual({ open: true }); // 11:00
  });

  it("accepts dayOfWeek 7 as Sunday as well as 0", () => {
    const sunday10 = at("2026-10-18T04:00:00Z"); // Sunday 10:00 Dhaka
    expect(checkOperatingHours({ timezone: TZ, rules: [{ ...mondayRule, dayOfWeek: 0 }] }, sunday10)).toEqual({ open: true });
    expect(checkOperatingHours({ timezone: TZ, rules: [{ ...mondayRule, dayOfWeek: 7 }] }, sunday10)).toEqual({ open: true });
  });

  it("fails closed on malformed rules", () => {
    expect(
      checkOperatingHours({ timezone: TZ, rules: [{ dayOfWeek: 1, startTime: "bad", endTime: "17:00" }] }, MON_10_00_DHAKA)
    ).toEqual({ open: false, reason: "OUTSIDE_HOURS" });
    expect(
      checkOperatingHours({ timezone: TZ, rules: [{ dayOfWeek: 1, startTime: "17:00", endTime: "09:00" }] }, MON_10_00_DHAKA)
    ).toEqual({ open: false, reason: "OUTSIDE_HOURS" });
    expect(checkOperatingHours({ timezone: TZ, rules: [{ startTime: "09:00", endTime: "17:00" }] }, MON_10_00_DHAKA)).toEqual({
      open: false,
      reason: "NON_OPERATING_DAY",
    });
  });
});

describe("ensureSession", () => {
  const eventData = {
    defaultQueueConfig: { tokenPrefix: "Q", startingSequence: 5, defaultServiceTimeMins: 8 },
  };

  it("materializes in memory (no write) from the event defaults when missing", async () => {
    const db = new FakeFirestore();
    const eventRef = db.collection("events").doc("evt1");

    const result = await db.runTransaction((tx) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ensureSession(tx as any, eventRef as any, eventData, "2026-10-19")
    );

    expect(result.isNew).toBe(true);
    expect(result.sessionRef.id).toBe("2026-10-19");
    expect(result.sessionData).toMatchObject({
      eventId: "evt1",
      date: "2026-10-19",
      status: "ACTIVE",
      effectiveQueueConfig: { tokenPrefix: "Q", startingSequence: 5, defaultServiceTimeMins: 8 },
      queueState: { nextSequence: 5, currentlyServingSequence: 0, activeWaitingCount: 0 },
    });
    expect(result.sessionData.createdAt).toBeDefined();
    expect(result.sessionData.updatedAt).toBeDefined();
    expect(result.sessionData).not.toHaveProperty("effectiveApptConfig");
    expect(db.docs.size).toBe(0); // helper only reads
  });

  it("returns the existing session untouched", async () => {
    const db = new FakeFirestore();
    const eventRef = db.collection("events").doc("evt1");
    db.seed("events/evt1/sessions/2026-10-19", {
      status: "PAUSED",
      queueState: { nextSequence: 9, currentlyServingSequence: 3, activeWaitingCount: 2 },
    });

    const result = await db.runTransaction((tx) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ensureSession(tx as any, eventRef as any, eventData, "2026-10-19")
    );

    expect(result.isNew).toBe(false);
    expect(result.sessionData.status).toBe("PAUSED");
    expect(result.sessionData.queueState.nextSequence).toBe(9);
  });

  it("defaults startingSequence to 1 and copies appointment config only when defined", async () => {
    const db = new FakeFirestore();
    const eventRef = db.collection("events").doc("evt1");

    const bare = await db.runTransaction((tx) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ensureSession(tx as any, eventRef as any, {}, "2026-10-19")
    );
    expect(bare.sessionData.queueState.nextSequence).toBe(1);

    const withAppt = await db.runTransaction((tx) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ensureSession(tx as any, eventRef as any, { ...eventData, defaultApptConfig: { slotDurationMins: 15 } }, "2026-10-19")
    );
    expect(withAppt.sessionData.effectiveApptConfig).toEqual({ slotDurationMins: 15 });
  });
});
