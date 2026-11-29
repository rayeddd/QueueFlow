import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// 2026-10-19 is a Monday. In America/New_York (EDT, UTC-4), 09:00 AM EDT is 13:00 UTC.
const FIXED_NOW = "2026-10-19T13:00:00Z";
const EVENT_ID = "evt-appt-1";
const EVENT_PATH = `events/${EVENT_ID}`;

const baseAppointmentEvent = {
  status: "ACTIVE",
  title: "University Health Center",
  category: "HEALTHCARE",
  supportedModes: ["APPOINTMENT"],
  schedule: {
    type: "RECURRING",
    timezone: "America/New_York",
    rules: [
      { dayOfWeek: 1, startTime: "09:00", endTime: "12:00" }, // Mondays 9-12
    ],
    exceptions: [],
  },
  defaultApptConfig: {
    slotDurationMins: 30,
    capacityPerSlot: 2,
    advanceBookingDays: 30,
    allowCancellation: true,
  },
};

describe("Phase 8.2: ticketsRouter.bookAppointment", () => {
  let db: FakeFirestore;

  const createCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid, email: `${uid}@example.com` } : null,
      req: new Request("http://localhost"),
    });

  const book = (
    uid: string,
    slotId = "1000",
    dateId = "2026-10-26",
    overrides: Record<string, unknown> = {}
  ) =>
    createCaller(uid).tickets.bookAppointment({
      eventId: EVENT_ID,
      dateId,
      slotId,
      name: `Attendee ${uid}`,
      phone: "+1-555-0100",
      ...overrides,
    });

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    db.seed(EVENT_PATH, { ...baseAppointmentEvent, ...overrides });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(FIXED_NOW));

    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Successful Booking & Atomic Persistence                                 */
  /* -------------------------------------------------------------------------- */
  describe("Successful Booking & Persistence", () => {
    it("atomically materializes session, reserves slot capacity, and creates appointment ticket", async () => {
      seedEvent();

      const result = await book("user-1", "0900", "2026-10-26");

      expect(result.status).toBe("BOOKED");
      expect(result.slotId).toBe("0900");
      expect(result.date).toBe("2026-10-26");
      expect(result.displayTime).toBe("9:00 AM – 9:30 AM");
      expect(result.alreadyBooked).toBe(false);

      // Verify Session document
      const sessionDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26`);
      expect(sessionDoc).toBeDefined();
      expect(sessionDoc?.status).toBe("ACTIVE");
      expect(sessionDoc?.effectiveApptConfig).toMatchObject({
        slotDurationMins: 30,
        capacityPerSlot: 2,
      });

      // Verify Slot document capacity and occupancy
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeDefined();
      expect(slotDoc?.capacity).toBe(2);
      expect(slotDoc?.currentOccupancy).toBe(1);
      expect(slotDoc?.displayTime).toBe("9:00 AM – 9:30 AM");

      // Verify Ticket document
      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${result.ticketId}`);
      expect(ticketDoc).toBeDefined();
      expect(ticketDoc?.type).toBe("APPOINTMENT");
      expect(ticketDoc?.status).toBe("BOOKED");
      expect(ticketDoc?.attendee).toMatchObject({
        userId: "user-1",
        name: "Attendee user-1",
      });
      expect(ticketDoc?.apptData).toMatchObject({
        slotId: "0900",
        startTime: "09:00",
        endTime: "09:30",
        date: "2026-10-26",
        timezone: "America/New_York",
      });
    });

    it("conforms to canonical session schema: does not inject walk-in queueState or effectiveQueueConfig into appointment sessions", async () => {
      seedEvent();

      await book("user-1", "0900", "2026-10-26");

      const sessionDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26`);
      expect(sessionDoc).toBeDefined();
      expect(sessionDoc?.eventId).toBe(EVENT_ID);
      expect(sessionDoc?.date).toBe("2026-10-26");
      expect(sessionDoc?.status).toBe("ACTIVE");
      expect(sessionDoc?.effectiveApptConfig).toBeDefined();
      // Walk-in queue state must be strictly omitted
      expect(sessionDoc?.queueState).toBeUndefined();
      expect(sessionDoc?.effectiveQueueConfig).toBeUndefined();
      expect(sessionDoc?.createdAt).toBeDefined();
      expect(sessionDoc?.updatedAt).toBeDefined();
    });

    it("preserves existing session data and does not reset state or double-increment during repeat bookings", async () => {
      seedEvent();

      // Pre-seed an existing appointment session with custom metadata
      const initialCreatedAt = new Date("2026-10-15T12:00:00Z");
      db.seed(`${EVENT_PATH}/sessions/2026-10-26`, {
        eventId: EVENT_ID,
        date: "2026-10-26",
        status: "ACTIVE",
        effectiveApptConfig: baseAppointmentEvent.defaultApptConfig,
        customHostNote: "VIP Session Config",
        createdAt: initialCreatedAt,
      });

      // User 1 books slot 0900
      const res1 = await book("user-1", "0900", "2026-10-26");
      expect(res1.status).toBe("BOOKED");
      expect(res1.alreadyBooked).toBe(false);

      // Verify custom session data was not overwritten
      let sessionDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26`);
      expect(sessionDoc?.customHostNote).toBe("VIP Session Config");
      expect(sessionDoc?.createdAt).toEqual(initialCreatedAt);

      // User 2 books the same slot (capacity = 2)
      const res2 = await book("user-2", "0900", "2026-10-26");
      expect(res2.status).toBe("BOOKED");
      expect(res2.alreadyBooked).toBe(false);

      // Slot occupancy should be cleanly 2
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc?.currentOccupancy).toBe(2);

      // User 1 repeats booking attempt for the same slot
      const retry1 = await book("user-1", "0900", "2026-10-26");
      expect(retry1.alreadyBooked).toBe(true);
      expect(retry1.ticketId).toBe(res1.ticketId);

      // Slot occupancy must remain 2 (no double increment)
      const slotDocAfter = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDocAfter?.currentOccupancy).toBe(2);

      // Session custom data must remain intact
      sessionDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26`);
      expect(sessionDoc?.customHostNote).toBe("VIP Session Config");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Event-Mode Invariant Enforcement                                        */
  /* -------------------------------------------------------------------------- */
  describe("Event-Mode Invariant Enforcement", () => {
    it("rejects appointment booking for walk-in LIVE_QUEUE events", async () => {
      seedEvent({ supportedModes: ["LIVE_QUEUE"] });

      await expect(book("user-1")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointment bookings.",
      });
    });

    it("rejects appointment booking when event combines LIVE_QUEUE and APPOINTMENT modes", async () => {
      seedEvent({ supportedModes: ["LIVE_QUEUE", "APPOINTMENT"] });

      await expect(book("user-1")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointment bookings.",
      });
    });

    it("rejects walk-in join when event combines LIVE_QUEUE and APPOINTMENT modes", async () => {
      seedEvent({ supportedModes: ["LIVE_QUEUE", "APPOINTMENT"] });

      await expect(
        createCaller("user-1").tickets.joinQueue({
          eventId: EVENT_ID,
          name: "Test Attendee",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support live queues",
      });
    });

    it("rejects walk-in join for APPOINTMENT-only events", async () => {
      seedEvent({ supportedModes: ["APPOINTMENT"] });

      await expect(
        createCaller("user-1").tickets.joinQueue({
          eventId: EVENT_ID,
          name: "Test Attendee",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support live queues",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Schedule, Slot, & Date Restrictions                                     */
  /* -------------------------------------------------------------------------- */
  describe("Server-Side Schedule and Date Restrictions", () => {
    it("rejects booking on closed exception dates", async () => {
      seedEvent({
        schedule: {
          type: "RECURRING",
          timezone: "America/New_York",
          rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "12:00" }],
          exceptions: [{ date: "2026-10-26", isClosed: true }],
        },
      });

      await expect(book("user-1", "1000", "2026-10-26")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Closed on this date",
      });
    });

    it("rejects booking on non-operating weekdays", async () => {
      seedEvent();

      // 2026-10-27 is a Tuesday (only Mondays configured)
      await expect(book("user-1", "1000", "2026-10-27")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Closed on Tuesdays",
      });
    });

    it("rejects booking slots outside configured operating hours", async () => {
      seedEvent();

      // Configured hours are 09:00 - 12:00. "1400" is outside operating hours.
      await expect(book("user-1", "1400", "2026-10-26")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid appointment slot for this date.",
      });
    });

    it("rejects booking slots that have already passed earlier today", async () => {
      seedEvent();

      // At 13:00 UTC (09:00 AM EDT), set time to 10:15 AM EDT (14:15 UTC)
      vi.setSystemTime(new Date("2026-10-19T14:15:00Z"));

      // Slot 09:00 - 09:30 has passed today
      await expect(book("user-1", "0900", "2026-10-19")).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "This appointment time slot has already passed.",
      });
    });

    it("fails closed when defaultApptConfig is missing or slotDurationMins is absent", async () => {
      seedEvent({ defaultApptConfig: null });

      await expect(book("user-1", "1000", "2026-10-26")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: "Event appointment slot duration is not configured.",
      });
    });

    it("fails closed when capacityPerSlot is not configured or <= 0", async () => {
      seedEvent({
        defaultApptConfig: { slotDurationMins: 30, capacityPerSlot: 0 },
      });

      await expect(book("user-1", "1000", "2026-10-26")).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: "Event appointment capacity is not configured.",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Capacity Enforcement & Full-Slot Rejection                             */
  /* -------------------------------------------------------------------------- */
  describe("Capacity Enforcement", () => {
    it("rejects new reservations when the slot has reached maximum capacity", async () => {
      // Event with capacity = 1
      seedEvent({
        defaultApptConfig: {
          slotDurationMins: 30,
          capacityPerSlot: 1,
        },
      });

      // User 1 books the only seat
      const res1 = await book("user-1", "0900", "2026-10-26");
      expect(res1.status).toBe("BOOKED");

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc?.currentOccupancy).toBe(1);

      // User 2 attempts to book the same full slot
      await expect(book("user-2", "0900", "2026-10-26")).rejects.toMatchObject({
        code: "CONFLICT",
        message: "This appointment slot is fully booked. Please choose another slot.",
      });

      // Occupancy must strictly remain 1
      const slotAfter = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotAfter?.currentOccupancy).toBe(1);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. Concurrency at Capacity Boundary                                       */
  /* -------------------------------------------------------------------------- */
  describe("Concurrency at Capacity Boundary", () => {
    it("guarantees zero overbooking under concurrent requests via transaction optimistic locking", async () => {
      // Slot capacity strictly 2
      seedEvent({
        defaultApptConfig: {
          slotDurationMins: 30,
          capacityPerSlot: 2,
        },
      });

      // 4 concurrent users race to reserve the 2 available seats
      const attempts = await Promise.allSettled([
        book("user-1", "1000", "2026-10-26"),
        book("user-2", "1000", "2026-10-26"),
        book("user-3", "1000", "2026-10-26"),
        book("user-4", "1000", "2026-10-26"),
      ]);

      const successes = attempts.filter((r) => r.status === "fulfilled");
      const failures = attempts.filter((r) => r.status === "rejected");

      // Exactly 2 succeed, exactly 2 are rejected
      expect(successes).toHaveLength(2);
      expect(failures).toHaveLength(2);

      // The rejected errors must be CONFLICT (fully booked)
      failures.forEach((f) => {
        expect((f as PromiseRejectedResult).reason).toMatchObject({
          code: "CONFLICT",
          message: "This appointment slot is fully booked. Please choose another slot.",
        });
      });

      // Verify slot occupancy is exactly 2 (never exceeded)
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/1000`);
      expect(slotDoc?.currentOccupancy).toBe(2);

      // Verify exactly 2 tickets were persisted
      const tickets = db.listPaths(`${EVENT_PATH}/tickets`);
      expect(tickets).toHaveLength(2);

      // Verify that transaction retries actually occurred during race resolution
      expect(db.retries).toBeGreaterThan(0);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 6. Idempotency & Duplicate Submission Prevention                          */
  /* -------------------------------------------------------------------------- */
  describe("Idempotency & Duplicate Prevention", () => {
    it("returns existing reservation idempotently on duplicate submission with idempotencyKey", async () => {
      seedEvent();

      const key = "idemp-client-uuid-999";

      // First submission
      const first = await book("user-1", "0930", "2026-10-26", { idempotencyKey: key });
      expect(first.alreadyBooked).toBe(false);

      // Retry submission with the same idempotency key
      const second = await book("user-1", "0930", "2026-10-26", { idempotencyKey: key });
      expect(second.alreadyBooked).toBe(true);
      expect(second.ticketId).toBe(first.ticketId);

      // Occupancy is not incremented twice
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0930`);
      expect(slotDoc?.currentOccupancy).toBe(1);

      // Only 1 ticket exists
      expect(db.listPaths(`${EVENT_PATH}/tickets`)).toHaveLength(1);
    });

    it("prevents double-booking the same slot by the same attendee even without explicit idempotencyKey", async () => {
      seedEvent();

      // First submission
      const first = await book("user-1", "0930", "2026-10-26");
      expect(first.alreadyBooked).toBe(false);

      // Same user submits again for same slot
      const second = await book("user-1", "0930", "2026-10-26");
      expect(second.alreadyBooked).toBe(true);
      expect(second.ticketId).toBe(first.ticketId);

      // Occupancy remains 1
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0930`);
      expect(slotDoc?.currentOccupancy).toBe(1);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 7. Authorization & Isolation                                               */
  /* -------------------------------------------------------------------------- */
  describe("Authorization & Attendee Isolation", () => {
    it("rejects unauthenticated requests", async () => {
      seedEvent();

      await expect(
        createCaller(null).tickets.bookAppointment({
          eventId: EVENT_ID,
          dateId: "2026-10-26",
          slotId: "1000",
          name: "Unauthenticated Guest",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("prevents another attendee from reading an appointment ticket via getTicket", async () => {
      seedEvent();

      const booking = await book("user-owner", "1000", "2026-10-26");

      // Owner can read ticket
      const ownerRead = await createCaller("user-owner").tickets.getTicket({
        eventId: EVENT_ID,
        ticketId: booking.ticketId,
      });
      expect(ownerRead.id).toBe(booking.ticketId);
      expect(ownerRead.type).toBe("APPOINTMENT");
      expect(ownerRead.apptData?.slotId).toBe("1000");

      // Stranger cannot read ticket
      await expect(
        createCaller("user-stranger").tickets.getTicket({
          eventId: EVENT_ID,
          ticketId: booking.ticketId,
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("does not return appointment tickets in getMyActiveTicket (walk-in queue only)", async () => {
      seedEvent();

      // Book appointment for today (2026-10-19)
      await book("user-1", "1000", "2026-10-19");

      // getMyActiveTicket must return null because this is an appointment, not a live queue token
      const activeTicket = await createCaller("user-1").tickets.getMyActiveTicket({
        eventId: EVENT_ID,
      });
      expect(activeTicket).toBeNull();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 8. Phase 5.3 Stage 2: Custom Intake Responses                             */
  /* -------------------------------------------------------------------------- */
  describe("Phase 5.3 Stage 2: Custom Intake Responses", () => {
    const intakeSchema = [
      {
        id: "q_student_id",
        type: "TEXT" as const,
        label: "Student ID Number",
        required: true,
      },
      {
        id: "q_concerns",
        type: "TEXT" as const,
        label: "Primary Concerns",
        required: false,
      },
      {
        id: "q_insurance",
        type: "DROPDOWN" as const,
        label: "Insurance Provider",
        required: true,
        options: ["University Health Plan", "Private Insurance", "None / Self-pay"],
      },
    ];

    it("persists authoritative snapshots on appointment ticket and verifies via getTicket", async () => {
      seedEvent({ intakeSchema });

      const booking = await book("user-intake-1", "0900", "2026-10-26", {
        intakeResponses: [
          { questionId: "q_student_id", answer: "  S12345678  " },
          { questionId: "q_concerns", answer: "Routine checkup and blood pressure reading" },
          { questionId: "q_insurance", answer: "University Health Plan" },
        ],
      });

      expect(booking.status).toBe("BOOKED");

      // Verify ticket document in FakeFirestore
      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${booking.ticketId}`);
      expect(ticketDoc).toBeDefined();
      expect(ticketDoc?.intakeResponses).toEqual([
        {
          questionId: "q_student_id",
          questionLabel: "Student ID Number",
          type: "TEXT",
          answer: "S12345678",
        },
        {
          questionId: "q_concerns",
          questionLabel: "Primary Concerns",
          type: "TEXT",
          answer: "Routine checkup and blood pressure reading",
        },
        {
          questionId: "q_insurance",
          questionLabel: "Insurance Provider",
          type: "DROPDOWN",
          answer: "University Health Plan",
          options: ["University Health Plan", "Private Insurance", "None / Self-pay"],
        },
      ]);

      // Verify slot occupancy was incremented to 1
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc?.currentOccupancy).toBe(1);

      // Verify getTicket returns the intakeResponses snapshots
      const ticketRead = await createCaller("user-intake-1").tickets.getTicket({
        eventId: EVENT_ID,
        ticketId: booking.ticketId,
      });
      expect(ticketRead.intakeResponses).toEqual(ticketDoc?.intakeResponses);
    });

    it("accepts omitted intakeResponses for legacy events without intakeSchema", async () => {
      // Event without intakeSchema
      seedEvent();

      const booking = await book("user-legacy", "0900", "2026-10-26");
      expect(booking.status).toBe("BOOKED");

      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${booking.ticketId}`);
      expect(ticketDoc?.intakeResponses).toEqual([]);
    });

    it("rejects non-empty intakeResponses on legacy event without consuming slot capacity", async () => {
      seedEvent();

      await expect(
        book("user-legacy-fail", "0900", "2026-10-26", {
          intakeResponses: [{ questionId: "q_fake", answer: "value" }],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Unknown question ID: "q_fake"'),
      });

      // Slot document should not have been created or incremented
      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects missing required answer and does not consume slot capacity", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-missing", "0900", "2026-10-26", {
          intakeResponses: [
            // q_student_id missing
            { questionId: "q_insurance", answer: "Private Insurance" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Answer is required for question: "Student ID Number"'),
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects whitespace-only required answer and does not consume slot capacity", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-whitespace", "0900", "2026-10-26", {
          intakeResponses: [
            { questionId: "q_student_id", answer: "   \n\t  " },
            { questionId: "q_insurance", answer: "Private Insurance" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Answer is required for question: "Student ID Number"'),
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects unknown question ID and does not consume slot capacity", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-unknown-qid", "0900", "2026-10-26", {
          intakeResponses: [
            { questionId: "q_student_id", answer: "S123" },
            { questionId: "q_insurance", answer: "Private Insurance" },
            { questionId: "q_nonexistent", answer: "attack" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Unknown question ID: "q_nonexistent"'),
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects invalid dropdown option and does not consume slot capacity", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-invalid-opt", "0900", "2026-10-26", {
          intakeResponses: [
            { questionId: "q_student_id", answer: "S123" },
            { questionId: "q_insurance", answer: "Unapproved Provider" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Invalid option "Unapproved Provider" selected for question: "Insurance Provider"'),
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects text answer exceeding 500 characters", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-too-long", "0900", "2026-10-26", {
          intakeResponses: [
            { questionId: "q_student_id", answer: "A".repeat(501) },
            { questionId: "q_insurance", answer: "Private Insurance" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("rejects duplicate question IDs in intakeResponses", async () => {
      seedEvent({ intakeSchema });

      await expect(
        book("user-duplicate-qid", "0900", "2026-10-26", {
          intakeResponses: [
            { questionId: "q_student_id", answer: "S123" },
            { questionId: "q_student_id", answer: "S456" },
            { questionId: "q_insurance", answer: "Private Insurance" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      const slotDoc = db.getData(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`);
      expect(slotDoc).toBeUndefined();
    });

    it("retrying with idempotencyKey returns existing booking without overwriting answers", async () => {
      seedEvent({ intakeSchema });

      const idempotencyKey = "repeat-intake-key-1";

      const firstBooking = await book("user-repeat", "0900", "2026-10-26", {
        idempotencyKey,
        intakeResponses: [
          { questionId: "q_student_id", answer: "S99999" },
          { questionId: "q_insurance", answer: "Private Insurance" },
        ],
      });

      expect(firstBooking.alreadyBooked).toBe(false);

      // Repeat request with different intake responses attempted
      const secondBooking = await book("user-repeat", "0900", "2026-10-26", {
        idempotencyKey,
        intakeResponses: [
          { questionId: "q_student_id", answer: "SMODIFIED" },
          { questionId: "q_insurance", answer: "Private Insurance" },
        ],
      });

      expect(secondBooking.ticketId).toBe(firstBooking.ticketId);
      expect(secondBooking.alreadyBooked).toBe(true);

      // Verify the persisted ticket's intake responses were NOT overwritten
      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${firstBooking.ticketId}`);
      expect(ticketDoc?.intakeResponses).toEqual([
        {
          questionId: "q_student_id",
          questionLabel: "Student ID Number",
          type: "TEXT",
          answer: "S99999",
        },
        {
          questionId: "q_insurance",
          questionLabel: "Insurance Provider",
          type: "DROPDOWN",
          answer: "Private Insurance",
          options: ["University Health Plan", "Private Insurance", "None / Self-pay"],
        },
      ]);
    });

    it("ignores forged client-supplied labels or types and uses server authoritative definitions", async () => {
      seedEvent({ intakeSchema });

      const booking = await book("user-forged", "0900", "2026-10-26", {
        intakeResponses: [
          {
            questionId: "q_student_id",
            answer: "S12345",
            questionLabel: "Forged Student Label",
            type: "DROPDOWN",
            options: ["Evil Option"],
          } as unknown as { questionId: string; answer: string },
          { questionId: "q_insurance", answer: "None / Self-pay" },
        ],
      });

      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${booking.ticketId}`);
      const intakeList = Array.isArray(ticketDoc?.intakeResponses) ? ticketDoc.intakeResponses : [];
      expect(intakeList[0]).toEqual({
        questionId: "q_student_id",
        questionLabel: "Student ID Number", // From authoritative event schema
        type: "TEXT", // From authoritative event schema
        answer: "S12345",
      });
    });

    it("trims name and phone and rejects whitespace-only names on appointment booking", async () => {
      seedEvent();

      await expect(
        book("user-blank-name", "0900", "2026-10-26", { name: "   \t  " })
      ).rejects.toThrow(/Name is required/);

      const trimmedBooking = await book("user-trimmed", "0900", "2026-10-26", {
        name: "  Alex Morgan  ",
        phone: "  +1-555-0199  ",
      });
      const ticketDoc = db.getData(`${EVENT_PATH}/tickets/${trimmedBooking.ticketId}`);
      expect(ticketDoc?.attendee).toMatchObject({
        userId: "user-trimmed",
        name: "Alex Morgan",
        phone: "+1-555-0199",
      });
    });
  });
});
