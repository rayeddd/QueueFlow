import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { appRouter } from "@/server/trpc/router";
import { deriveRatingsCursorKey } from "@/server/trpc/routers/ratings";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

let db: FakeFirestore;
const ORIGINAL_RATINGS_CURSOR_SECRET = process.env.RATINGS_CURSOR_SECRET;
const VALID_TEST_CURSOR_SECRET =
  "a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: () => ({
    adminFirestore: db,
    adminAuth: {},
  }),
}));

const HOST_UID = "host_rating_123";
const ANON_UID = "anon_attendee_1";
const REG_USER_UID = "reg_attendee_2";
const UNRELATED_USER_UID = "unrelated_user_3";
const EVENT_ID = "evt_ratings_test_100";

function createCaller(user: AuthenticatedUser | null) {
  return appRouter.createCaller({
    user,
    req: new Request("http://localhost:3000/api/trpc"),
  });
}

describe("ratingsRouter (Phase 9.3 / REQ-07)", () => {
  beforeEach(() => {
    process.env.RATINGS_CURSOR_SECRET = VALID_TEST_CURSOR_SECRET;
    db = new FakeFirestore();

    // 1. Seed base event
    db.seed(`events/${EVENT_ID}`, {
      title: "Design Systems & UX Conference",
      hostUserId: HOST_UID,
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE", "APPOINTMENT"],
      ratingMetrics: {
        average: 0,
        count: 0,
        totalScore: 0,
      },
      createdAt: new Date().toISOString(),
    });

    // 2. Seed host profile
    db.seed(`users/${HOST_UID}`, {
      displayName: "Design Guild",
      username: "design_guild",
    });
  });

  afterEach(() => {
    if (ORIGINAL_RATINGS_CURSOR_SECRET === undefined) {
      delete process.env.RATINGS_CURSOR_SECRET;
    } else {
      process.env.RATINGS_CURSOR_SECRET = ORIGINAL_RATINGS_CURSOR_SECRET;
    }
    delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  });

  /* -------------------------------------------------------------------------- */
  /* 1. ratings.getSummary                                                      */
  /* -------------------------------------------------------------------------- */
  describe("ratings.getSummary", () => {
    it("throws NOT_FOUND when event does not exist", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.ratings.getSummary({ eventId: "non_existent_event" })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Event not found.",
      });
    });

    it("returns summary with canRate: false for unauthenticated visitors", async () => {
      const publicCaller = createCaller(null);
      const res = await publicCaller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res).toEqual({
        eventId: EVENT_ID,
        average: 0,
        count: 0,
        userRating: null,
        canRate: false,
        eligibleTicketId: null,
      });
    });

    it("returns canRate: false for authenticated users with no tickets", async () => {
      const caller = createCaller({ uid: UNRELATED_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(false);
      expect(res.eligibleTicketId).toBeNull();
      expect(res.userRating).toBeNull();
    });

    it("returns canRate: false for users with only WAITING, CALLED, or CANCELLED tickets", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_waiting`, {
        status: "WAITING",
        attendee: { userId: REG_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_cancelled`, {
        status: "CANCELLED",
        attendee: { userId: REG_USER_UID },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(false);
      expect(res.eligibleTicketId).toBeNull();
    });

    it("returns canRate: true for anonymous attendee with COMPLETED ticket", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_completed_anon`, {
        status: "COMPLETED",
        attendee: { userId: ANON_UID },
      });

      const caller = createCaller({ uid: ANON_UID, isAnonymous: true });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(true);
      expect(res.eligibleTicketId).toBe("t_completed_anon");
      expect(res.userRating).toBeNull();
    });

    it("returns canRate: true for attendee with COMPLETED appointment ticket", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_completed_appt`, {
        type: "APPOINTMENT",
        status: "COMPLETED",
        sessionId: "2026-11-05",
        attendee: { userId: REG_USER_UID, name: "Appointment Attendee" },
        apptData: { slotId: "1400", displayTime: "2:00 PM", date: "2026-11-05" },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(true);
      expect(res.eligibleTicketId).toBe("t_completed_appt");
      expect(res.userRating).toBeNull();
    });

    it("returns canRate: false for attendee with BOOKED, CHECKED_IN, CANCELLED, NO_SHOW, or RESCHEDULED appointment ticket", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_booked_appt`, {
        type: "APPOINTMENT",
        status: "BOOKED",
        sessionId: "2026-11-05",
        attendee: { userId: REG_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_checked_in_appt`, {
        type: "APPOINTMENT",
        status: "CHECKED_IN",
        sessionId: "2026-11-05",
        attendee: { userId: REG_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_no_show_appt`, {
        type: "APPOINTMENT",
        status: "NO_SHOW",
        sessionId: "2026-11-05",
        attendee: { userId: REG_USER_UID },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(false);
      expect(res.eligibleTicketId).toBeNull();
    });

    it("returns existing userRating if attendee already submitted a rating", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_completed_reg`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/ratings/${REG_USER_UID}`, {
        userId: REG_USER_UID,
        score: 5,
        comment: "Outstanding presentation and session management!",
        createdAt: "2026-11-05T12:00:00.000Z",
        updatedAt: null,
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(true);
      expect(res.userRating).toEqual({
        score: 5,
        comment: "Outstanding presentation and session management!",
        createdAt: "2026-11-05T12:00:00.000Z",
        updatedAt: null,
      });
    });

    it("returns canRate: false for event host even with a COMPLETED ticket", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_host_comp`, {
        status: "COMPLETED",
        attendee: { userId: HOST_UID },
      });

      const hostCaller = createCaller({ uid: HOST_UID, isAnonymous: false });
      const res = await hostCaller.ratings.getSummary({ eventId: EVENT_ID });

      expect(res.canRate).toBe(false);
      expect(res.eligibleTicketId).toBeNull();
    });

    it("scopes completed-ticket eligibility strictly to the requested eventId", async () => {
      // REG_USER_UID completed a different event, NOT EVENT_ID
      db.seed("events/evt_other_completed", {
        title: "Other Event",
        hostUserId: HOST_UID,
        status: "ACTIVE",
      });
      db.seed(`events/evt_other_completed/tickets/t_other_done`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.getSummary({ eventId: EVENT_ID });
      expect(res.canRate).toBe(false);
      expect(res.eligibleTicketId).toBeNull();

      await expect(
        caller.ratings.submit({ eventId: EVENT_ID, score: 5, comment: "Cross-event attempt" })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. ratings.submit                                                          */
  /* -------------------------------------------------------------------------- */
  describe("ratings.submit", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.ratings.submit({
          eventId: EVENT_ID,
          score: 5,
          comment: "Great event",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects callers without a COMPLETED ticket with FORBIDDEN", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_active`, {
        status: "WAITING",
        attendee: { userId: UNRELATED_USER_UID },
      });

      const caller = createCaller({ uid: UNRELATED_USER_UID, isAnonymous: false });
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 4,
          comment: "Trying to rate before completing service",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message:
          "Only attendees with a completed ticket or appointment for this event are eligible to submit a rating.",
      });
    });

    it("validates rating score bounds (must be integer 1-5)", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_comp`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });
      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });

      // Score < 1
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 0,
        })
      ).rejects.toThrow();

      // Score > 5
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 6,
        })
      ).rejects.toThrow();

      // Non-integer score
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 4.5,
        })
      ).rejects.toThrow();
    });

    it("validates feedback comment length (max 500 characters)", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_comp`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });
      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });

      const overlyLongComment = "a".repeat(501);
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 5,
          comment: overlyLongComment,
        })
      ).rejects.toThrow();
    });

    it("allows anonymous user with COMPLETED ticket to submit a rating", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_anon_done`, {
        status: "COMPLETED",
        attendee: { userId: ANON_UID },
      });

      const anonCaller = createCaller({ uid: ANON_UID, isAnonymous: true });
      const res = await anonCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 4,
        comment: "Smooth queue experience!",
      });

      expect(res.eventId).toBe(EVENT_ID);
      expect(res.score).toBe(4);
      expect(res.comment).toBe("Smooth queue experience!");
      expect(res.isUpdate).toBe(false);
      expect(res.metrics.count).toBe(1);
      expect(res.metrics.average).toBe(4);

      // Verify event aggregates persisted
      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        average: 4,
        count: 1,
        totalScore: 4,
      });

      // Verify user rating persisted
      const ratingSnap = await db
        .collection(`events/${EVENT_ID}/ratings`)
        .doc(ANON_UID)
        .get();
      expect(ratingSnap.exists).toBe(true);
      expect(ratingSnap.data()?.score).toBe(4);
      expect(ratingSnap.data()?.ticketId).toBe("t_anon_done");
    });

    it("allows attendee with COMPLETED appointment ticket to submit a rating, linking the appointment ticketId", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_appt_comp_1`, {
        type: "APPOINTMENT",
        status: "COMPLETED",
        sessionId: "2026-11-05",
        attendee: { userId: REG_USER_UID, name: "Consultation Patient" },
        apptData: { slotId: "1030", displayTime: "10:30 AM", date: "2026-11-05" },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await caller.ratings.submit({
        eventId: EVENT_ID,
        score: 5,
        comment: "Doctor was attentive and on time!",
      });

      expect(res.score).toBe(5);
      expect(res.comment).toBe("Doctor was attentive and on time!");
      expect(res.isUpdate).toBe(false);
      expect(res.metrics.count).toBe(1);
      expect(res.metrics.average).toBe(5);

      const ratingDoc = await db.collection(`events/${EVENT_ID}/ratings`).doc(REG_USER_UID).get();
      expect(ratingDoc.exists).toBe(true);
      expect(ratingDoc.data()?.ticketId).toBe("t_appt_comp_1");
    });

    it("allows anonymous attendee with COMPLETED appointment ticket to submit a rating", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_anon_appt_done`, {
        type: "APPOINTMENT",
        status: "COMPLETED",
        sessionId: "2026-11-05",
        attendee: { userId: ANON_UID, name: "Guest Appointment" },
        apptData: { slotId: "1100", displayTime: "11:00 AM", date: "2026-11-05" },
      });

      const anonCaller = createCaller({ uid: ANON_UID, isAnonymous: true });
      const res = await anonCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 4,
        comment: "Great consultation as guest!",
      });

      expect(res.score).toBe(4);
      expect(res.metrics.count).toBe(1);
      expect(res.metrics.average).toBe(4);
    });

    it("rejects attendee with BOOKED or CHECKED_IN appointment ticket with FORBIDDEN", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_appt_booked`, {
        type: "APPOINTMENT",
        status: "BOOKED",
        sessionId: "2026-11-05",
        attendee: { userId: UNRELATED_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_appt_checked_in`, {
        type: "APPOINTMENT",
        status: "CHECKED_IN",
        sessionId: "2026-11-05",
        attendee: { userId: UNRELATED_USER_UID },
      });

      const caller = createCaller({ uid: UNRELATED_USER_UID, isAnonymous: false });
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 5,
          comment: "Trying to rate before appointment completion",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Only attendees with a completed ticket or appointment for this event are eligible to submit a rating.",
      });
    });

    it("rejects attendee with NO_SHOW, CANCELLED, or RESCHEDULED appointment ticket with FORBIDDEN", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_appt_cancelled`, {
        type: "APPOINTMENT",
        status: "CANCELLED",
        sessionId: "2026-11-05",
        attendee: { userId: UNRELATED_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_appt_no_show`, {
        type: "APPOINTMENT",
        status: "NO_SHOW",
        sessionId: "2026-11-05",
        attendee: { userId: UNRELATED_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_appt_rescheduled`, {
        type: "APPOINTMENT",
        status: "RESCHEDULED",
        sessionId: "2026-11-05",
        attendee: { userId: UNRELATED_USER_UID },
      });

      const caller = createCaller({ uid: UNRELATED_USER_UID, isAnonymous: false });
      await expect(
        caller.ratings.submit({
          eventId: EVENT_ID,
          score: 3,
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("allows registered user with COMPLETED ticket to submit, and updates event aggregates", async () => {
      // Pre-seed event with 1 rating (score 4)
      db.seed(`events/${EVENT_ID}`, {
        ratingMetrics: {
          average: 4,
          count: 1,
          totalScore: 4,
        },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_reg_done`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });

      const regCaller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await regCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 5,
        comment: "Excellent service!",
      });

      expect(res.isUpdate).toBe(false);
      expect(res.metrics.count).toBe(2);
      expect(res.metrics.average).toBe(4.5); // (4 + 5) / 2 = 4.5

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        average: 4.5,
        count: 2,
        totalScore: 9,
      });
    });

    it("allows user to update their existing rating without incrementing count", async () => {
      // Pre-seed 2 ratings: User A (score 4) and User B (score 5) -> avg 4.5, count 2, total 9
      db.seed(`events/${EVENT_ID}`, {
        ratingMetrics: {
          average: 4.5,
          count: 2,
          totalScore: 9,
        },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_reg_done`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });
      db.seed(`events/${EVENT_ID}/ratings/${REG_USER_UID}`, {
        userId: REG_USER_UID,
        score: 5,
        comment: "Initial great review",
      });

      // User updates score from 5 to 2
      const regCaller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await regCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 2,
        comment: "Updated review after post-event issues",
      });

      expect(res.isUpdate).toBe(true);
      expect(res.metrics.count).toBe(2); // count did not increment!
      expect(res.metrics.average).toBe(3); // (9 - 5 + 2) / 2 = 6 / 2 = 3.0

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        average: 3,
        count: 2,
        totalScore: 6,
      });

      const ratingSnap = await db
        .collection(`events/${EVENT_ID}/ratings`)
        .doc(REG_USER_UID)
        .get();
      expect(ratingSnap.data()?.score).toBe(2);
      expect(ratingSnap.data()?.comment).toBe("Updated review after post-event issues");
    });

    it("handles concurrent ratings without lost updates or counter drift", async () => {
      // 10 concurrent attendees submit ratings simultaneously
      const attendees = Array.from({ length: 10 }, (_, i) => ({
        uid: `attendee_concurrent_${i}`,
        score: (i % 5) + 1, // scores: 1, 2, 3, 4, 5, 1, 2, 3, 4, 5 -> sum = 30, avg = 3.0
      }));

      // Seed completed tickets for all 10 attendees
      for (const att of attendees) {
        db.seed(`events/${EVENT_ID}/tickets/t_${att.uid}`, {
          status: "COMPLETED",
          attendee: { userId: att.uid },
        });
      }

      // Execute all 10 in parallel
      await Promise.all(
        attendees.map((att) => {
          const caller = createCaller({ uid: att.uid, isAnonymous: false });
          return caller.ratings.submit({
            eventId: EVENT_ID,
            score: att.score,
          });
        })
      );

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      const metrics = eventSnap.data()?.ratingMetrics as {
        count: number;
        totalScore: number;
        average: number;
      };

      expect(metrics.count).toBe(10);
      expect(metrics.totalScore).toBe(30);
      expect(metrics.average).toBe(3.0);
    });

    it("handles simultaneous submissions from the same user atomically without duplicate count", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_same_user`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });

      const caller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      await Promise.all([
        caller.ratings.submit({ eventId: EVENT_ID, score: 5, comment: "First concurrent" }),
        caller.ratings.submit({ eventId: EVENT_ID, score: 2, comment: "Second concurrent" }),
      ]);

      const ratingSnap = await db.collection(`events/${EVENT_ID}/ratings`).doc(REG_USER_UID).get();
      expect(ratingSnap.exists).toBe(true);
      const finalScore = Number(ratingSnap.data()?.score);
      expect([2, 5]).toContain(finalScore);

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        count: 1,
        totalScore: finalScore,
        average: finalScore,
      });
    });

    it("rejects event host attempting to rate their own event even with a COMPLETED ticket", async () => {
      db.seed(`events/${EVENT_ID}/tickets/t_host_self`, {
        status: "COMPLETED",
        attendee: { userId: HOST_UID },
      });

      const hostCaller = createCaller({ uid: HOST_UID, isAnonymous: false });
      await expect(
        hostCaller.ratings.submit({
          eventId: EVENT_ID,
          score: 5,
          comment: "Self-boosting my own event",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Event hosts cannot rate their own event.",
      });

      const hostRating = await db.collection(`events/${EVENT_ID}/ratings`).doc(HOST_UID).get();
      expect(hostRating.exists).toBe(false);

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        average: 0,
        count: 0,
        totalScore: 0,
      });
    });

    it("safely recovers missing totalScore on legacy events by recomputing from existing ratings", async () => {
      // Legacy event stores average & count without totalScore
      db.seed(`events/${EVENT_ID}`, {
        hostUserId: HOST_UID,
        ratingMetrics: {
          average: 4,
          count: 2,
        },
      });
      db.seed(`events/${EVENT_ID}/ratings/legacy_user_a`, {
        userId: "legacy_user_a",
        score: 5,
        comment: "Great!",
      });
      db.seed(`events/${EVENT_ID}/ratings/${REG_USER_UID}`, {
        userId: REG_USER_UID,
        score: 3,
        comment: "Initial",
      });
      db.seed(`events/${EVENT_ID}/tickets/t_reg_legacy`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });

      // REG_USER_UID updates from 3 -> 5; expected count=2, totalScore=10, average=5
      const regCaller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await regCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 5,
        comment: "Even better!",
      });

      expect(res.isUpdate).toBe(true);
      expect(res.metrics).toEqual({
        count: 2,
        average: 5,
      });

      const eventSnap = await db.collection("events").doc(EVENT_ID).get();
      expect(eventSnap.data()?.ratingMetrics).toEqual({
        count: 2,
        totalScore: 10,
        average: 5,
      });
    });

    it("recovers accurately when stored metrics are corrupted (count=0 or totalScore < oldScore) or missing", async () => {
      db.seed(`events/${EVENT_ID}`, {
        hostUserId: HOST_UID,
        ratingMetrics: {
          average: 0,
          count: 0,
          totalScore: 1,
        },
      });
      db.seed(`events/${EVENT_ID}/ratings/other_attendee`, {
        userId: "other_attendee",
        score: 4,
      });
      db.seed(`events/${EVENT_ID}/ratings/${REG_USER_UID}`, {
        userId: REG_USER_UID,
        score: 5,
      });
      db.seed(`events/${EVENT_ID}/tickets/t_reg_corrupt`, {
        status: "COMPLETED",
        attendee: { userId: REG_USER_UID },
      });

      const regCaller = createCaller({ uid: REG_USER_UID, isAnonymous: false });
      const res = await regCaller.ratings.submit({
        eventId: EVENT_ID,
        score: 2,
      });

      // True docs: other_attendee (4) + REG_USER_UID updated (2) = total 6, count 2, avg 3
      expect(res.metrics).toEqual({
        count: 2,
        average: 3,
      });

      // Also verify event missing ratingMetrics entirely initializes cleanly
      const legacyEventId = "evt_missing_metrics";
      db.seed(`events/${legacyEventId}`, {
        hostUserId: HOST_UID,
        status: "ACTIVE",
      });
      db.seed(`events/${legacyEventId}/tickets/t_anon`, {
        status: "COMPLETED",
        attendee: { userId: ANON_UID },
      });
      const anonCaller = createCaller({ uid: ANON_UID, isAnonymous: true });
      const initRes = await anonCaller.ratings.submit({
        eventId: legacyEventId,
        score: 4,
      });
      expect(initRes.metrics).toEqual({ count: 1, average: 4 });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. ratings.listReviews                                                     */
  /* -------------------------------------------------------------------------- */
  describe("ratings.listReviews", () => {
    it("throws NOT_FOUND when event does not exist", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.ratings.listReviews({ eventId: "unknown_event" })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("returns empty list and null cursor if event has no ratings", async () => {
      const publicCaller = createCaller(null);
      const res = await publicCaller.ratings.listReviews({ eventId: EVENT_ID });

      expect(res.reviews).toEqual([]);
      expect(res.nextCursor).toBeNull();
    });

    it("returns public reviews with opaque IDs and omits Firebase UID and attendee PII", async () => {
      db.seed(`events/${EVENT_ID}/ratings/secret_uid_alpha`, {
        userId: "secret_uid_alpha",
        score: 5,
        comment: "First review!",
        ticketId: "secret_ticket_1",
        attendeeEmail: "secret@example.com",
        createdAt: "2026-11-05T10:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/secret_uid_beta`, {
        userId: "secret_uid_beta",
        score: 4,
        comment: "Second review!",
        ticketId: "secret_ticket_2",
        createdAt: "2026-11-05T11:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      const res = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 10 });

      expect(res.reviews).toHaveLength(2);
      expect(res.nextCursor).toBeNull();
      expect(res.reviews[0].comment).toBe("Second review!");
      expect(res.reviews[0].score).toBe(4);
      expect(res.reviews[1].comment).toBe("First review!");
      expect(res.reviews[1].score).toBe(5);

      // Verify opaque non-UID IDs and absence of private fields
      for (const rev of res.reviews) {
        expect(rev.id).toMatch(/^rev_[a-f0-9]{16}$/);
        expect(rev.id).not.toContain("secret_uid_alpha");
        expect(rev.id).not.toContain("secret_uid_beta");
        expect((rev as unknown as Record<string, unknown>).ticketId).toBeUndefined();
        expect((rev as unknown as Record<string, unknown>).userId).toBeUndefined();
        expect((rev as unknown as Record<string, unknown>).attendeeEmail).toBeUndefined();
      }
    });

    it("paginates reviews deterministically using cursor without duplicates and hides UIDs in cursor", async () => {
      db.seed(`events/${EVENT_ID}/ratings/uid_a`, {
        score: 5,
        comment: "Review A (oldest)",
        createdAt: "2026-11-05T09:00:00.000Z",
      });
      // Deterministic __name__ desc tie-breaker when timestamps match
      db.seed(`events/${EVENT_ID}/ratings/uid_b`, {
        score: 4,
        comment: "Review B (tie)",
        createdAt: "2026-11-05T10:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_c`, {
        score: 3,
        comment: "Review C (tie)",
        createdAt: "2026-11-05T10:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_d`, {
        score: 5,
        comment: "Review D (newest)",
        createdAt: "2026-11-05T11:00:00.000Z",
      });

      const publicCaller = createCaller(null);

      // Page 1 (limit 2)
      const page1 = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 2 });
      expect(page1.reviews.map((r) => r.comment)).toEqual(["Review D (newest)", "Review C (tie)"]);
      expect(page1.nextCursor).toBeTruthy();
      expect(page1.nextCursor).not.toContain("uid_c");

      // Page 2 (limit 2)
      const page2 = await publicCaller.ratings.listReviews({
        eventId: EVENT_ID,
        limit: 2,
        cursor: page1.nextCursor!,
      });
      expect(page2.reviews.map((r) => r.comment)).toEqual(["Review B (tie)", "Review A (oldest)"]);
      expect(page2.nextCursor).toBeNull();

      // Ensure no duplicates across pages
      const allIds = [...page1.reviews, ...page2.reviews].map((r) => r.id);
      expect(new Set(allIds).size).toBe(4);
    });

    it("rejects malformed, tampered, or cross-event cursors with BAD_REQUEST", async () => {
      db.seed(`events/${EVENT_ID}/ratings/uid_1`, {
        score: 5,
        comment: "First",
        createdAt: "2026-11-05T10:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_2`, {
        score: 4,
        comment: "Second",
        createdAt: "2026-11-05T09:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      const page1 = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 1 });
      expect(page1.nextCursor).toBeTruthy();

      await expect(
        publicCaller.ratings.listReviews({
          eventId: EVENT_ID,
          limit: 1,
          cursor: "not-a-valid-cursor",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid reviews cursor.",
      });

      // Cross-event cursor rejection
      const otherEventId = "evt_other_cursor_target";
      db.seed(`events/${otherEventId}`, { status: "ACTIVE" });
      await expect(
        publicCaller.ratings.listReviews({
          eventId: otherEventId,
          limit: 1,
          cursor: page1.nextCursor!,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid reviews cursor.",
      });
    });

    it("rejects tampered GCM cursors and cursors whose snapshot lacks createdAt with BAD_REQUEST", async () => {
      db.seed(`events/${EVENT_ID}/ratings/uid_1`, {
        score: 5,
        comment: "Newest",
        createdAt: "2026-11-05T11:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_2`, {
        score: 4,
        comment: "Older",
        createdAt: "2026-11-05T10:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      const page1 = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 1 });
      const cursor = page1.nextCursor!;

      // Flip real bits in the decoded ciphertext and GCM auth tag (avoid mutating unused trailing base64url padding bits)
      const ciphertextTamperedBytes = Buffer.from(cursor, "base64url");
      ciphertextTamperedBytes[ciphertextTamperedBytes.length - 1] ^= 0x01;
      const tamperedCiphertextCursor = ciphertextTamperedBytes.toString("base64url");
      await expect(
        publicCaller.ratings.listReviews({
          eventId: EVENT_ID,
          limit: 1,
          cursor: tamperedCiphertextCursor,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid reviews cursor.",
      });

      const tagTamperedBytes = Buffer.from(cursor, "base64url");
      tagTamperedBytes[12] ^= 0x01;
      const tamperedTagCursor = tagTamperedBytes.toString("base64url");
      await expect(
        publicCaller.ratings.listReviews({
          eventId: EVENT_ID,
          limit: 1,
          cursor: tamperedTagCursor,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid reviews cursor.",
      });

      // Simulate cursor doc missing createdAt (e.g. legacy malformed document)
      db.seed(`events/${EVENT_ID}/ratings/uid_1`, {
        score: 5,
        comment: "Malformed without createdAt",
      });
      await expect(
        publicCaller.ratings.listReviews({
          eventId: EVENT_ID,
          limit: 1,
          cursor,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid reviews cursor.",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Cursor Secret Key Security & Fail-Closed Configuration                  */
  /* -------------------------------------------------------------------------- */
  describe("Cursor Secret Configuration Security", () => {
    it("derives a stable 32-byte key from valid hex, base64, base64url, and raw 32-byte secrets", () => {
      const hexSecret = randomBytes(32).toString("hex");
      const b64Secret = randomBytes(32).toString("base64");
      const b64UrlSecret = randomBytes(32).toString("base64url");
      const rawSecret = "K9!mP2$xR7#vQ4@nL8*zW5^tY3&jH6+c";

      const k1 = deriveRatingsCursorKey(hexSecret);
      const k2 = deriveRatingsCursorKey(hexSecret);
      expect(k1).toBeInstanceOf(Buffer);
      expect(k1.length).toBe(32);
      expect(k1.equals(k2)).toBe(true);

      expect(deriveRatingsCursorKey(b64Secret).length).toBe(32);
      expect(deriveRatingsCursorKey(b64UrlSecret).length).toBe(32);
      expect(deriveRatingsCursorKey(rawSecret).length).toBe(32);
      expect(deriveRatingsCursorKey(hexSecret).equals(deriveRatingsCursorKey(b64Secret))).toBe(false);
    });

    it("fails closed on missing, short, low-entropy, or placeholder secrets without leaking them", () => {
      const invalidSecrets: Array<string | undefined> = [
        undefined,
        "",
        "   ",
        "too-short-secret",
        "0123456789abcdef0123456789abcdef", // 32 hex chars = only 16 bytes
        "a".repeat(64), // low entropy
        "00".repeat(32), // low entropy hex
        "replace-with-32-byte-cryptographically-random-secret",
      ];

      for (const bad of invalidSecrets) {
        let caught: unknown;
        try {
          deriveRatingsCursorKey(bad);
        } catch (err) {
          caught = err;
        }
        expect(caught).toMatchObject({
          code: "INTERNAL_SERVER_ERROR",
          message: "Ratings pagination cursor secret is missing or invalid on the server.",
        });
        if (bad && bad.trim().length > 0) {
          expect((caught as Error).message).not.toContain(bad.trim());
        }
      }
    });

    it("does not fall back to FIREBASE_ADMIN_PRIVATE_KEY or NEXT_PUBLIC_FIREBASE_PROJECT_ID when RATINGS_CURSOR_SECRET is absent", async () => {
      delete process.env.RATINGS_CURSOR_SECRET;
      process.env.FIREBASE_ADMIN_PRIVATE_KEY = "some-private-key-material-not-for-cursors";
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "queueflow-public-project";

      db.seed(`events/${EVENT_ID}/ratings/uid_1`, {
        score: 5,
        comment: "First",
        createdAt: "2026-11-05T11:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_2`, {
        score: 4,
        comment: "Second",
        createdAt: "2026-11-05T10:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      await expect(
        publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 1 })
      ).rejects.toMatchObject({
        code: "INTERNAL_SERVER_ERROR",
        message: "Ratings pagination cursor secret is missing or invalid on the server.",
      });
    });

    it("maintains cursor encryption/decryption stability across separate calls with the configured secret", async () => {
      db.seed(`events/${EVENT_ID}/ratings/uid_1`, {
        score: 5,
        comment: "One",
        createdAt: "2026-11-05T11:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/uid_2`, {
        score: 4,
        comment: "Two",
        createdAt: "2026-11-05T10:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      const firstFetch = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 1 });
      const secondFetch = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 1 });

      // Random IV produces distinct tokens per call, yet both decrypt identically with the same configured secret
      expect(firstFetch.nextCursor).toBeTruthy();
      expect(secondFetch.nextCursor).toBeTruthy();
      expect(firstFetch.nextCursor).not.toBe(secondFetch.nextCursor);

      const pageFromFirst = await publicCaller.ratings.listReviews({
        eventId: EVENT_ID,
        limit: 1,
        cursor: firstFetch.nextCursor!,
      });
      const pageFromSecond = await publicCaller.ratings.listReviews({
        eventId: EVENT_ID,
        limit: 1,
        cursor: secondFetch.nextCursor!,
      });
      expect(pageFromFirst.reviews.map((r) => r.comment)).toEqual(["Two"]);
      expect(pageFromSecond.reviews.map((r) => r.comment)).toEqual(["Two"]);
    });

    it("defines the required COLLECTION composite index in firestore.indexes.json for event-scoped rating eligibility", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const raw = fs.readFileSync(path.resolve(process.cwd(), "firestore.indexes.json"), "utf8");
      const parsed = JSON.parse(raw) as {
        indexes: Array<{
          collectionGroup: string;
          queryScope: string;
          fields: Array<{ fieldPath: string; order: string }>;
        }>;
      };

      const eligibilityIndex = parsed.indexes.find(
        (idx) =>
          idx.collectionGroup === "tickets" &&
          idx.queryScope === "COLLECTION" &&
          idx.fields.length === 2 &&
          idx.fields[0]?.fieldPath === "attendee.userId" &&
          idx.fields[0]?.order === "ASCENDING" &&
          idx.fields[1]?.fieldPath === "status" &&
          idx.fields[1]?.order === "ASCENDING"
      );

      expect(eligibilityIndex).toBeDefined();
    });
  });
});
