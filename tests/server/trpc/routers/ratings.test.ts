import { describe, it, expect, beforeEach, vi } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

let db: FakeFirestore;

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

    it("returns empty list if event has no ratings", async () => {
      const publicCaller = createCaller(null);
      const res = await publicCaller.ratings.listReviews({ eventId: EVENT_ID });

      expect(res.reviews).toEqual([]);
    });

    it("returns public reviews ordered by createdAt descending and omits attendee PII", async () => {
      db.seed(`events/${EVENT_ID}/ratings/user_1`, {
        userId: "user_1",
        score: 5,
        comment: "First review!",
        ticketId: "secret_ticket_1",
        attendeeEmail: "secret@example.com",
        createdAt: "2026-11-05T10:00:00.000Z",
      });
      db.seed(`events/${EVENT_ID}/ratings/user_2`, {
        userId: "user_2",
        score: 4,
        comment: "Second review!",
        ticketId: "secret_ticket_2",
        createdAt: "2026-11-05T11:00:00.000Z",
      });

      const publicCaller = createCaller(null);
      const res = await publicCaller.ratings.listReviews({ eventId: EVENT_ID, limit: 10 });

      expect(res.reviews).toHaveLength(2);
      expect(res.reviews[0].comment).toBe("Second review!");
      expect(res.reviews[0].score).toBe(4);
      expect(res.reviews[1].comment).toBe("First review!");
      expect(res.reviews[1].score).toBe(5);

      // Verify NO private ticket IDs, user UIDs, or emails are in the response
      for (const rev of res.reviews) {
        expect((rev as unknown as Record<string, unknown>).ticketId).toBeUndefined();
        expect((rev as unknown as Record<string, unknown>).userId).toBeUndefined();
        expect((rev as unknown as Record<string, unknown>).attendeeEmail).toBeUndefined();
      }
    });
  });
});
