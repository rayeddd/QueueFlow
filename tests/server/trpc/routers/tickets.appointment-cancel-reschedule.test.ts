import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// 2026-10-19 is a Monday. In America/New_York (EDT, UTC-4), 09:00 AM EDT is 13:00 UTC.
const FIXED_NOW = "2026-10-19T13:00:00Z";
const EVENT_ID = "evt-appt-test";
const EVENT_PATH = `events/${EVENT_ID}`;
const HOST_UID = "host-user-1";
const ATTENDEE_UID = "attendee-user-1";
const STRANGER_UID = "stranger-user-99";

const baseAppointmentEvent = {
  hostUserId: HOST_UID,
  status: "ACTIVE",
  title: "Specialist Health Services",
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
    capacityPerSlot: 1,
    advanceBookingDays: 30,
    allowCancellation: true,
    allowRescheduling: true,
  },
};

const baseLiveQueueEvent = {
  hostUserId: HOST_UID,
  status: "ACTIVE",
  title: "Walk-in Counter",
  category: "GENERAL",
  supportedModes: ["LIVE_QUEUE"],
  schedule: {
    type: "RECURRING",
    timezone: "America/New_York",
    rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
    exceptions: [],
  },
  defaultQueueConfig: {
    tokenPrefix: "A",
    startingSequence: 1,
    defaultServiceTimeMins: 10,
  },
};

describe("Phase 8.5: Appointment Cancellation & Rescheduling", () => {
  let db: FakeFirestore;

  const createCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid, email: `${uid}@example.com` } : null,
      req: new Request("http://localhost"),
    });

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    db.seed(EVENT_PATH, { ...baseAppointmentEvent, ...overrides });

  const seedAppointmentSlot = (dateId: string, slotId: string, currentOccupancy = 1) => {
    db.seed(`${EVENT_PATH}/sessions/${dateId}/slots/${slotId}`, {
      slotId,
      currentOccupancy,
      updatedAt: new Date(FIXED_NOW),
    });
  };

  const seedAppointmentTicket = (
    ticketId: string,
    status: "BOOKED" | "CHECKED_IN" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "RESCHEDULED" = "BOOKED",
    overrides: Record<string, unknown> = {}
  ) => {
    const createdAtDate = new Date("2026-10-19T10:00:00Z");
    db.seed(`${EVENT_PATH}/tickets/${ticketId}`, {
      eventId: EVENT_ID,
      type: "APPOINTMENT",
      status,
      sessionId: "2026-10-26",
      apptData: {
        slotId: "0900",
        startTime: "09:00",
        endTime: "09:30",
        displayTime: "9:00 AM – 9:30 AM",
        date: "2026-10-26",
        timezone: "America/New_York",
      },
      attendee: {
        userId: ATTENDEE_UID,
        name: "Alice Smith",
        phone: "+1-555-0199",
        email: "alice@example.com",
      },
      notes: "Routine check-up",
      createdAt: { toDate: () => createdAtDate },
      ...overrides,
    });
  };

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
  /* Part 1: Cancellation Flow                                                  */
  /* -------------------------------------------------------------------------- */
  describe("ticketsRouter.cancelAppointment", () => {
    it("allows the booking attendee to cancel their BOOKED appointment and releases slot capacity", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-cancel-1", "BOOKED");

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.cancelAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-cancel-1",
        reason: "Change of plans",
      });

      expect(res.status).toBe("CANCELLED");
      expect(res.ticketId).toBe("tkt-cancel-1");

      // Verify ticket state in Firestore
      const updatedTicket = db.docs.get(`${EVENT_PATH}/tickets/tkt-cancel-1`)?.data;
      expect(updatedTicket?.status).toBe("CANCELLED");
      expect(updatedTicket?.cancelledBy).toBe("ATTENDEE");
      expect(updatedTicket?.cancellationReason).toBe("Change of plans");
      expect(updatedTicket?.cancelledAt).toBeDefined();
      expect(updatedTicket?.resolvedAt).toBeDefined();

      // Verify slot occupancy was decremented
      const slot = db.docs.get(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`)?.data;
      expect(slot?.currentOccupancy).toBe(0);
    });

    it("allows authoritative event host to cancel an attendee's appointment", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-cancel-2", "BOOKED");

      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.cancelAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-cancel-2",
        reason: "Clinic closure due to emergency",
      });

      expect(res.status).toBe("CANCELLED");
      const updatedTicket = db.docs.get(`${EVENT_PATH}/tickets/tkt-cancel-2`)?.data;
      expect(updatedTicket?.status).toBe("CANCELLED");
      expect(updatedTicket?.cancelledBy).toBe("HOST");
      expect(updatedTicket?.cancellationReason).toBe("Clinic closure due to emergency");

      // Slot capacity released
      const slot = db.docs.get(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`)?.data;
      expect(slot?.currentOccupancy).toBe(0);
    });

    it("is safely idempotent when called repeatedly on already CANCELLED appointment", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 0);
      seedAppointmentTicket("tkt-cancel-3", "CANCELLED", {
        cancelledBy: "ATTENDEE",
      });

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.cancelAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-cancel-3",
      });

      expect(res.status).toBe("CANCELLED");
      expect(res.alreadyCancelled).toBe(true);

      // Slot capacity should remain 0 (not decremented below 0)
      const slot = db.docs.get(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`)?.data;
      expect(slot?.currentOccupancy).toBe(0);
    });

    it("rejects unauthenticated caller with UNAUTHORIZED", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const anonCaller = createCaller(null);
      await expect(
        anonCaller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects non-owner, non-host caller with FORBIDDEN", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const strangerCaller = createCaller(STRANGER_UID);
      await expect(
        strangerCaller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Not authorized"),
      });
    });

    it("rejects attendee cancellation if event policy allowCancellation is false", async () => {
      seedEvent({
        defaultApptConfig: {
          ...baseAppointmentEvent.defaultApptConfig,
          allowCancellation: false,
        },
      });
      seedAppointmentTicket("tkt-policy", "BOOKED");

      const attendeeCaller = createCaller(ATTENDEE_UID);
      await expect(
        attendeeCaller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-policy",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Cancellation is not permitted"),
      });

      // Host can still cancel even if attendee cancellation is disabled
      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.cancelAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-policy",
      });
      expect(res.status).toBe("CANCELLED");
    });

    it("rejects cancellation of CHECKED_IN appointment", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-checked", "CHECKED_IN");

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-checked",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Cannot cancel an appointment that has already checked in"),
      });
    });

    it("rejects cancellation of terminal COMPLETED appointment", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-completed", "COMPLETED");

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-completed",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Cannot cancel appointment with terminal status 'COMPLETED'"),
      });
    });

    it("rejects cancellation of terminal NO_SHOW appointment", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-noshow", "NO_SHOW");

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-noshow",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Cannot cancel appointment with terminal status 'NO_SHOW'"),
      });
    });

    it("rejects cancellation of RESCHEDULED appointment", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-resched", "RESCHEDULED", {
        rescheduledToTicketId: "tkt-new",
      });

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-resched",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Cannot cancel an appointment that has already been rescheduled"),
      });
    });

    it("enforces mode isolation: rejects live queue tickets in cancelAppointment", async () => {
      db.seed("events/evt-live", baseLiveQueueEvent);
      db.seed("events/evt-live/tickets/tkt-live", {
        eventId: "evt-live",
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: { userId: ATTENDEE_UID },
      });

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelAppointment({
          eventId: "evt-live",
          ticketId: "tkt-live",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Event does not support appointments"),
      });
    });

    it("enforces mode isolation: rejects appointment tickets in walk-in cancelTicket", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-appt", "BOOKED");

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.cancelTicket({
          eventId: EVENT_ID,
          ticketId: "tkt-appt",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("only applies to live queue tickets"),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Part 2: Rescheduling Flow                                                  */
  /* -------------------------------------------------------------------------- */
  describe("ticketsRouter.rescheduleAppointment", () => {
    it("successfully reschedules a BOOKED appointment to an eligible future slot", async () => {
      seedEvent();
      // Old slot: 2026-10-26 09:00
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-old", "BOOKED");

      // Target slot: 2026-10-26 10:00 (Mondays 9-12 are eligible)
      seedAppointmentSlot("2026-10-26", "1000", 0);

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-old",
        newDateId: "2026-10-26",
        newSlotId: "1000",
      });

      expect(res.oldTicketId).toBe("tkt-old");
      expect(res.newTicketId).toBeDefined();
      expect(res.status).toBe("BOOKED");
      expect(res.date).toBe("2026-10-26");
      expect(res.slotId).toBe("1000");

      // Verify old ticket transitioned to RESCHEDULED with rescheduledToTicketId
      const oldTicket = db.docs.get(`${EVENT_PATH}/tickets/tkt-old`)?.data;
      expect(oldTicket?.status).toBe("RESCHEDULED");
      expect(oldTicket?.rescheduledToTicketId).toBe(res.newTicketId);
      expect(oldTicket?.resolvedAt).toBeDefined();

      // Verify new ticket created as BOOKED with rescheduledFromTicketId
      const newTicket = db.docs.get(`${EVENT_PATH}/tickets/${res.newTicketId}`)?.data as
        | {
            status?: string;
            type?: string;
            rescheduledFromTicketId?: string;
            apptData?: { slotId?: string; date?: string };
            attendee?: { userId?: string };
          }
        | undefined;
      expect(newTicket?.status).toBe("BOOKED");
      expect(newTicket?.type).toBe("APPOINTMENT");
      expect(newTicket?.rescheduledFromTicketId).toBe("tkt-old");
      expect(newTicket?.apptData?.slotId).toBe("1000");
      expect(newTicket?.apptData?.date).toBe("2026-10-26");
      expect(newTicket?.attendee?.userId).toBe(ATTENDEE_UID);

      // Verify slot occupancy was updated atomically: old released (1 -> 0), new reserved (0 -> 1)
      const oldSlot = db.docs.get(`${EVENT_PATH}/sessions/2026-10-26/slots/0900`)?.data;
      expect(oldSlot?.currentOccupancy).toBe(0);

      const newSlot = db.docs.get(`${EVENT_PATH}/sessions/2026-10-26/slots/1000`)?.data;
      expect(newSlot?.currentOccupancy).toBe(1);
    });

    it("allows authoritative host to reschedule an attendee appointment", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-old-host", "BOOKED");
      seedAppointmentSlot("2026-10-26", "1100", 0);

      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-old-host",
        newDateId: "2026-10-26",
        newSlotId: "1100",
      });

      expect(res.status).toBe("BOOKED");
      expect(res.newTicketId).toBeDefined();
      const oldTicket = db.docs.get(`${EVENT_PATH}/tickets/tkt-old-host`)?.data;
      expect(oldTicket?.status).toBe("RESCHEDULED");
      expect(oldTicket?.rescheduledToTicketId).toBe(res.newTicketId);
    });

    it("rejects reschedule when target slot is identical to current booking", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-same", "BOOKED");

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.rescheduleAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-same",
          newDateId: "2026-10-26",
          newSlotId: "0900",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("New appointment slot must be different"),
      });
    });

    it("rejects reschedule when target slot is full (capacityPerSlot reached)", async () => {
      seedEvent({
        defaultApptConfig: {
          ...baseAppointmentEvent.defaultApptConfig,
          capacityPerSlot: 1,
        },
      });
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-full-old", "BOOKED");

      // Target slot already at capacity (1)
      seedAppointmentSlot("2026-10-26", "1000", 1);

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.rescheduleAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-full-old",
          newDateId: "2026-10-26",
          newSlotId: "1000",
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("fully booked"),
      });

      // Verify old ticket was NOT modified
      const oldTicket = db.docs.get(`${EVENT_PATH}/tickets/tkt-full-old`)?.data;
      expect(oldTicket?.status).toBe("BOOKED");
    });

    it("rejects reschedule if attendee already holds an active booking in the target slot", async () => {
      seedEvent({
        defaultApptConfig: {
          ...baseAppointmentEvent.defaultApptConfig,
          capacityPerSlot: 5, // high capacity so capacity check passes
        },
      });
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-dup-1", "BOOKED");

      // Seed another ticket for the same attendee at 10:00
      seedAppointmentTicket("tkt-dup-2", "BOOKED", {
        apptData: {
          slotId: "1000",
          startTime: "10:00",
          endTime: "10:30",
          displayTime: "10:00 AM – 10:30 AM",
          date: "2026-10-26",
          timezone: "America/New_York",
        },
      });
      seedAppointmentSlot("2026-10-26", "1000", 1);

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.rescheduleAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-dup-1",
          newDateId: "2026-10-26",
          newSlotId: "1000",
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("already have an appointment booked for this slot"),
      });
    });

    it("is idempotent when called repeatedly with the same target slot on already RESCHEDULED ticket", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 0);
      seedAppointmentSlot("2026-10-26", "1000", 1);

      // Old ticket already rescheduled to tkt-target
      seedAppointmentTicket("tkt-prev", "RESCHEDULED", {
        rescheduledToTicketId: "tkt-target",
      });
      db.seed(`${EVENT_PATH}/tickets/tkt-target`, {
        eventId: EVENT_ID,
        type: "APPOINTMENT",
        status: "BOOKED",
        apptData: {
          slotId: "1000",
          date: "2026-10-26",
          displayTime: "10:00 AM – 10:30 AM",
        },
        attendee: { userId: ATTENDEE_UID },
      });

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-prev",
        newDateId: "2026-10-26",
        newSlotId: "1000",
      });

      expect(res.alreadyRescheduled).toBe(true);
      expect(res.newTicketId).toBe("tkt-target");
      expect(res.status).toBe("BOOKED");
    });

    it("rejects reschedule for non-BOOKED appointment tickets (terminal states and checked in)", async () => {
      seedEvent();

      for (const invalidStatus of ["CHECKED_IN", "COMPLETED", "NO_SHOW", "CANCELLED"] as const) {
        seedAppointmentTicket(`tkt-${invalidStatus}`, invalidStatus);

        const caller = createCaller(ATTENDEE_UID);
        await expect(
          caller.tickets.rescheduleAppointment({
            eventId: EVENT_ID,
            ticketId: `tkt-${invalidStatus}`,
            newDateId: "2026-10-26",
            newSlotId: "1000",
          })
        ).rejects.toMatchObject({
          code: "BAD_REQUEST",
          message: expect.stringContaining("Only BOOKED appointments can be rescheduled"),
        });
      }
    });

    it("rejects reschedule if event policy allowRescheduling is false for attendees", async () => {
      seedEvent({
        defaultApptConfig: {
          ...baseAppointmentEvent.defaultApptConfig,
          allowRescheduling: false,
        },
      });
      seedAppointmentTicket("tkt-no-resched", "BOOKED");

      const attendeeCaller = createCaller(ATTENDEE_UID);
      await expect(
        attendeeCaller.tickets.rescheduleAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-no-resched",
          newDateId: "2026-10-26",
          newSlotId: "1000",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Rescheduling is not permitted"),
      });

      // Host is still permitted
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentSlot("2026-10-26", "1000", 0);
      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-no-resched",
        newDateId: "2026-10-26",
        newSlotId: "1000",
      });
      expect(res.status).toBe("BOOKED");
    });

    it("rejects reschedule for an ineligible date (e.g. Tuesday when rules only allow Monday)", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentTicket("tkt-ineligible", "BOOKED");

      // 2026-10-27 is Tuesday
      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.rescheduleAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-ineligible",
          newDateId: "2026-10-27",
          newSlotId: "1000",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Closed on Tuesdays"),
      });
    });

    it("enforces mode isolation: rejects live queue events and tickets in rescheduleAppointment", async () => {
      db.seed("events/evt-live", baseLiveQueueEvent);
      db.seed("events/evt-live/tickets/tkt-live", {
        eventId: "evt-live",
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: { userId: ATTENDEE_UID },
      });

      const caller = createCaller(ATTENDEE_UID);
      await expect(
        caller.tickets.rescheduleAppointment({
          eventId: "evt-live",
          ticketId: "tkt-live",
          newDateId: "2026-10-26",
          newSlotId: "1000",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Event does not support appointments"),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Phase 5.3 Stage 2: Intake Responses Carry-Forward on Rescheduling          */
  /* -------------------------------------------------------------------------- */
  describe("Phase 5.3 Stage 2: Carrying Forward Intake Responses on Rescheduling", () => {
    const intakeSnapshots = [
      {
        questionId: "q_student_id",
        questionLabel: "Student ID Number",
        type: "TEXT" as const,
        answer: "S98765432",
      },
      {
        questionId: "q_insurance",
        questionLabel: "Insurance Provider",
        type: "DROPDOWN" as const,
        answer: "University Health Plan",
        options: ["University Health Plan", "Private Insurance", "None / Self-pay"],
      },
    ];

    it("carries forward validated answer snapshots to the new ticket and preserves the original snapshots", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentSlot("2026-10-26", "1000", 0);

      // Seed old ticket with intake snapshots
      seedAppointmentTicket("tkt-with-intake", "BOOKED", {
        intakeResponses: intakeSnapshots,
      });

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-with-intake",
        newDateId: "2026-10-26",
        newSlotId: "1000",
      });

      expect(res.status).toBe("BOOKED");
      expect(res.oldTicketId).toBe("tkt-with-intake");
      expect(res.newTicketId).toBeDefined();

      // Verify new ticket carries forward exact intake snapshots
      const newTicketDoc = db.getData(`${EVENT_PATH}/tickets/${res.newTicketId}`);
      expect(newTicketDoc).toBeDefined();
      expect(newTicketDoc?.intakeResponses).toEqual(intakeSnapshots);

      // Verify original ticket's snapshots remain untouched and preserved
      const oldTicketDoc = db.getData(`${EVENT_PATH}/tickets/tkt-with-intake`);
      expect(oldTicketDoc).toBeDefined();
      expect(oldTicketDoc?.status).toBe("RESCHEDULED");
      expect(oldTicketDoc?.rescheduledToTicketId).toBe(res.newTicketId);
      expect(oldTicketDoc?.intakeResponses).toEqual(intakeSnapshots);

      // Verify getTicket on new ticket returns the carried-forward snapshots
      const readNewTicket = await caller.tickets.getTicket({
        eventId: EVENT_ID,
        ticketId: res.newTicketId,
      });
      expect(readNewTicket.intakeResponses).toEqual(intakeSnapshots);
    });

    it("handles legacy tickets without intakeResponses cleanly during rescheduling", async () => {
      seedEvent();
      seedAppointmentSlot("2026-10-26", "0900", 1);
      seedAppointmentSlot("2026-10-26", "1000", 0);

      // Seed legacy ticket with no intakeResponses field
      seedAppointmentTicket("tkt-legacy-resched", "BOOKED", {
        intakeResponses: undefined,
      });

      const caller = createCaller(ATTENDEE_UID);
      const res = await caller.tickets.rescheduleAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-legacy-resched",
        newDateId: "2026-10-26",
        newSlotId: "1000",
      });

      expect(res.status).toBe("BOOKED");
      const newTicketDoc = db.getData(`${EVENT_PATH}/tickets/${res.newTicketId}`);
      expect(newTicketDoc?.intakeResponses).toEqual([]);
    });
  });
});
