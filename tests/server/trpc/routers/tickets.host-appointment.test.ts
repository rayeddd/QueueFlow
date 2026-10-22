import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

const FIXED_NOW = "2026-10-19T13:00:00Z";
const EVENT_ID = "evt-appt-host-1";
const EVENT_PATH = `events/${EVENT_ID}`;
const HOST_UID = "host-user-1";
const NON_HOST_UID = "attendee-user-2";

const baseAppointmentEvent = {
  hostUserId: HOST_UID,
  status: "ACTIVE",
  title: "Dr. Taylor Clinic",
  category: "HEALTHCARE",
  supportedModes: ["APPOINTMENT"],
  schedule: {
    type: "RECURRING",
    timezone: "America/New_York",
    rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
    exceptions: [],
  },
  defaultApptConfig: {
    slotDurationMins: 30,
    capacityPerSlot: 1,
    advanceBookingDays: 30,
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

describe("Phase 8.4: Host Appointment Management & Lifecycle Status", () => {
  let db: FakeFirestore;

  const createCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid, email: `${uid}@example.com` } : null,
      req: new Request("http://localhost"),
    });

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    db.seed(EVENT_PATH, { ...baseAppointmentEvent, ...overrides });

  const seedAppointmentTicket = (
    ticketId: string,
    status: "BOOKED" | "CHECKED_IN" | "COMPLETED" | "NO_SHOW" = "BOOKED",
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
        userId: "user-attendee-1",
        name: "Alice Smith",
        phone: "+1-555-0199",
        email: "alice@example.com",
      },
      notes: "First time visit",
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
  /* 1. Host Authorization Guards                                               */
  /* -------------------------------------------------------------------------- */
  describe("Host Authorization", () => {
    it("allows the authoritative event host to manage appointments", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const caller = createCaller(HOST_UID);
      const res = await caller.tickets.checkInAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      expect(res.status).toBe("CHECKED_IN");
      expect(res.ticketId).toBe("tkt-1");
    });

    it("rejects non-host caller with FORBIDDEN", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const caller = createCaller(NON_HOST_UID);

      await expect(
        caller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(
        caller.tickets.completeAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(
        caller.tickets.markAppointmentNoShow({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(
        caller.tickets.listEventAppointments({
          eventId: EVENT_ID,
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("rejects unauthenticated caller with UNAUTHORIZED", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const caller = createCaller(null);

      await expect(
        caller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });

      await expect(
        caller.tickets.listEventAppointments({
          eventId: EVENT_ID,
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("allows host to view ticket details via getTicket even if attendee is someone else", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);
      const ticket = await hostCaller.tickets.getTicket({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      expect(ticket.id).toBe("tkt-1");
      expect(ticket.status).toBe("BOOKED");
      expect(ticket.attendee?.name).toBe("Alice Smith");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Mode Isolation                                                          */
  /* -------------------------------------------------------------------------- */
  describe("Mode Isolation", () => {
    it("appointment procedures reject events that are LIVE_QUEUE mode", async () => {
      db.seed(EVENT_PATH, baseLiveQueueEvent);
      seedAppointmentTicket("tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);

      await expect(
        hostCaller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointments",
      });

      await expect(
        hostCaller.tickets.completeAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointments",
      });

      await expect(
        hostCaller.tickets.markAppointmentNoShow({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointments",
      });

      await expect(
        hostCaller.tickets.listEventAppointments({
          eventId: EVENT_ID,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Event does not support appointments",
      });
    });

    it("appointment procedures reject tickets with type !== 'APPOINTMENT'", async () => {
      seedEvent();
      db.seed(`${EVENT_PATH}/tickets/walk-in-1`, {
        eventId: EVENT_ID,
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: { userId: "user-1", name: "Bob" },
      });

      const hostCaller = createCaller(HOST_UID);

      await expect(
        hostCaller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "walk-in-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Ticket is not an appointment ticket",
      });
    });

    it("walk-in procedures (cancelTicket, completeTicket, markNoShowTicket) reject APPOINTMENT tickets", async () => {
      seedEvent();
      seedAppointmentTicket("appt-tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);

      // cancelTicket
      await expect(
        hostCaller.tickets.cancelTicket({
          eventId: EVENT_ID,
          ticketId: "appt-tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("only applies to live queue tickets"),
      });

      // completeTicket (walk-in resolver)
      await expect(
        hostCaller.tickets.completeTicket({
          eventId: EVENT_ID,
          ticketId: "appt-tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      // markNoShowTicket (walk-in resolver)
      await expect(
        hostCaller.tickets.markNoShowTicket({
          eventId: EVENT_ID,
          ticketId: "appt-tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. State Transitions & Guards                                              */
  /* -------------------------------------------------------------------------- */
  describe("State Transitions & Guards", () => {
    it("transitions BOOKED → CHECKED_IN successfully", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.checkInAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      expect(res.status).toBe("CHECKED_IN");
      const updated = db.getData(`${EVENT_PATH}/tickets/tkt-1`);
      expect(updated?.status).toBe("CHECKED_IN");
      expect(updated?.checkedInAt).toBeDefined();
    });

    it("transitions BOOKED → NO_SHOW successfully", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.markAppointmentNoShow({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      expect(res.status).toBe("NO_SHOW");
      const updated = db.getData(`${EVENT_PATH}/tickets/tkt-1`);
      expect(updated?.status).toBe("NO_SHOW");
      expect(updated?.noShowAt).toBeDefined();
      expect(updated?.resolvedAt).toBeDefined();
    });

    it("transitions CHECKED_IN → COMPLETED successfully", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "CHECKED_IN");

      const hostCaller = createCaller(HOST_UID);
      const res = await hostCaller.tickets.completeAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      expect(res.status).toBe("COMPLETED");
      const updated = db.getData(`${EVENT_PATH}/tickets/tkt-1`);
      expect(updated?.status).toBe("COMPLETED");
      expect(updated?.completedAt).toBeDefined();
      expect(updated?.resolvedAt).toBeDefined();
    });

    it("disallows direct transition from BOOKED → COMPLETED", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "BOOKED");

      const hostCaller = createCaller(HOST_UID);
      await expect(
        hostCaller.tickets.completeAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("must be CHECKED_IN before completion"),
      });
    });

    it("disallows transition from CHECKED_IN → NO_SHOW", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "CHECKED_IN");

      const hostCaller = createCaller(HOST_UID);
      await expect(
        hostCaller.tickets.markAppointmentNoShow({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Only BOOKED appointments can be marked as no-show"),
      });
    });

    it("COMPLETED is terminal and rejects any further mutations", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "COMPLETED");

      const hostCaller = createCaller(HOST_UID);

      await expect(
        hostCaller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      await expect(
        hostCaller.tickets.markAppointmentNoShow({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("NO_SHOW is terminal and rejects any further mutations", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "NO_SHOW");

      const hostCaller = createCaller(HOST_UID);

      await expect(
        hostCaller.tickets.checkInAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      await expect(
        hostCaller.tickets.completeAppointment({
          eventId: EVENT_ID,
          ticketId: "tkt-1",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("supports idempotent repeated calls for already-applied target states", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-1", "CHECKED_IN");
      seedAppointmentTicket("tkt-2", "COMPLETED");
      seedAppointmentTicket("tkt-3", "NO_SHOW");

      const hostCaller = createCaller(HOST_UID);

      const checkInRes = await hostCaller.tickets.checkInAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });
      expect(checkInRes).toEqual({
        ticketId: "tkt-1",
        status: "CHECKED_IN",
        alreadyCheckedIn: true,
      });

      const completeRes = await hostCaller.tickets.completeAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-2",
      });
      expect(completeRes).toEqual({
        ticketId: "tkt-2",
        status: "COMPLETED",
        alreadyCompleted: true,
      });

      const noShowRes = await hostCaller.tickets.markAppointmentNoShow({
        eventId: EVENT_ID,
        ticketId: "tkt-3",
      });
      expect(noShowRes).toEqual({
        ticketId: "tkt-3",
        status: "NO_SHOW",
        alreadyNoShow: true,
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Timestamp Behavior & Immutability of CreatedAt                           */
  /* -------------------------------------------------------------------------- */
  describe("Timestamp Behavior", () => {
    it("preserves createdAt and does not overwrite it on state transitions", async () => {
      seedEvent();
      const originalCreatedAt = new Date("2026-10-15T08:00:00Z");
      seedAppointmentTicket("tkt-1", "BOOKED", {
        createdAt: { toDate: () => originalCreatedAt },
      });

      const hostCaller = createCaller(HOST_UID);

      // Step 1: Check in
      await hostCaller.tickets.checkInAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      let stored = db.getData(`${EVENT_PATH}/tickets/tkt-1`);
      expect(stored?.checkedInAt).toBeDefined();
      expect(stored?.createdAt).toEqual({ toDate: expect.any(Function) });
      expect((stored?.createdAt as { toDate: () => Date }).toDate()).toEqual(originalCreatedAt);

      // Step 2: Complete
      await hostCaller.tickets.completeAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-1",
      });

      stored = db.getData(`${EVENT_PATH}/tickets/tkt-1`);
      expect(stored?.completedAt).toBeDefined();
      expect(stored?.resolvedAt).toBeDefined();
      expect((stored?.createdAt as { toDate: () => Date }).toDate()).toEqual(originalCreatedAt);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. Host Appointment Listing & Chronological Sorting                         */
  /* -------------------------------------------------------------------------- */
  describe("Host Appointment Listing", () => {
    it("returns appointments chronologically by event-local date and start time", async () => {
      seedEvent();

      // Seed 3 appointments on different days and times out of order
      seedAppointmentTicket("tkt-later-day", "BOOKED", {
        apptData: {
          slotId: "0900",
          startTime: "09:00",
          endTime: "09:30",
          displayTime: "9:00 AM – 9:30 AM",
          date: "2026-10-27",
          timezone: "America/New_York",
        },
      });

      seedAppointmentTicket("tkt-early-time", "BOOKED", {
        apptData: {
          slotId: "0900",
          startTime: "09:00",
          endTime: "09:30",
          displayTime: "9:00 AM – 9:30 AM",
          date: "2026-10-26",
          timezone: "America/New_York",
        },
      });

      seedAppointmentTicket("tkt-later-time", "CHECKED_IN", {
        apptData: {
          slotId: "1030",
          startTime: "10:30",
          endTime: "11:00",
          displayTime: "10:30 AM – 11:00 AM",
          date: "2026-10-26",
          timezone: "America/New_York",
        },
      });

      const hostCaller = createCaller(HOST_UID);
      const list = await hostCaller.tickets.listEventAppointments({
        eventId: EVENT_ID,
      });

      expect(list).toHaveLength(3);
      expect(list.map((t) => t.id)).toEqual([
        "tkt-early-time", // 2026-10-26 09:00
        "tkt-later-time", // 2026-10-26 10:30
        "tkt-later-day",  // 2026-10-27 09:00
      ]);
    });

    it("filters accurately by date", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-day1", "BOOKED", {
        apptData: { date: "2026-10-26", startTime: "09:00", displayTime: "9:00 AM" },
      });
      seedAppointmentTicket("tkt-day2", "BOOKED", {
        apptData: { date: "2026-10-27", startTime: "09:00", displayTime: "9:00 AM" },
      });

      const hostCaller = createCaller(HOST_UID);
      const list = await hostCaller.tickets.listEventAppointments({
        eventId: EVENT_ID,
        date: "2026-10-26",
      });

      expect(list).toHaveLength(1);
      expect(list[0].id).toBe("tkt-day1");
    });

    it("filters accurately by status", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-booked", "BOOKED");
      seedAppointmentTicket("tkt-checkedin", "CHECKED_IN");
      seedAppointmentTicket("tkt-completed", "COMPLETED");

      const hostCaller = createCaller(HOST_UID);
      const list = await hostCaller.tickets.listEventAppointments({
        eventId: EVENT_ID,
        status: "CHECKED_IN",
      });

      expect(list).toHaveLength(1);
      expect(list[0].id).toBe("tkt-checkedin");
    });

    it("does not return appointments from other events", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-evt1", "BOOKED");

      // Seed another event and ticket
      db.seed("events/other-evt", {
        ...baseAppointmentEvent,
        hostUserId: HOST_UID,
      });
      db.seed("events/other-evt/tickets/tkt-other", {
        eventId: "other-evt",
        type: "APPOINTMENT",
        status: "BOOKED",
        apptData: { date: "2026-10-26", startTime: "09:00" },
      });

      const hostCaller = createCaller(HOST_UID);
      const list = await hostCaller.tickets.listEventAppointments({
        eventId: EVENT_ID,
      });

      expect(list).toHaveLength(1);
      expect(list[0].id).toBe("tkt-evt1");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 6. Timezone Invariants (Phase 8.3 Preservation)                             */
  /* -------------------------------------------------------------------------- */
  describe("Timezone Invariants", () => {
    it("preserves event-local appointment date and slot IDs across status mutations", async () => {
      seedEvent();
      seedAppointmentTicket("tkt-tz-1", "BOOKED", {
        apptData: {
          slotId: "2330",
          startTime: "23:30",
          endTime: "00:00",
          displayTime: "11:30 PM – 12:00 AM",
          date: "2026-10-26",
          timezone: "America/New_York",
        },
      });

      const hostCaller = createCaller(HOST_UID);

      await hostCaller.tickets.checkInAppointment({
        eventId: EVENT_ID,
        ticketId: "tkt-tz-1",
      });

      const stored = db.getData(`${EVENT_PATH}/tickets/tkt-tz-1`);
      expect(stored?.apptData).toMatchObject({
        slotId: "2330",
        startTime: "23:30",
        date: "2026-10-26",
        timezone: "America/New_York",
      });
      expect(stored?.status).toBe("CHECKED_IN");
    });
  });
});
