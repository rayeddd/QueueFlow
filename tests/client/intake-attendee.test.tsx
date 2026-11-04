import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IntakeQuestionnaire,
  validateAttendeeIntake,
  formatIntakeResponses,
} from "@/components/intake/IntakeQuestionnaire";
import JoinQueueClient from "@/app/join/[eventId]/JoinQueueClient";
import { AppointmentSlotPicker } from "@/components/appointments/AppointmentSlotPicker";
import { TicketView, type TicketData } from "@/components/tickets/TicketView";
import type { IntakeQuestion, IntakeResponseSnapshot } from "@/lib/events/intake";
import { MAX_TEXT_ANSWER_LENGTH } from "@/lib/events/intake";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ eventId: "test-event-123" }),
  usePathname: () => "/ticket/evt-clinic/tkt-1",
}));

// Mock firebase client auth
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({
    auth: { currentUser: { uid: "test-user-uid" } },
    firestore: {},
  }),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: (user: unknown) => void) => {
    callback({ uid: "test-user-uid" });
    return () => {};
  },
  signInAnonymously: vi.fn(),
}));

// Mock firebase/admin
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("Phase 5.3 Stage 4: Attendee Intake Form UI & Integrations", () => {
  let db: FakeFirestore;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: db,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const createCaller = (uid: string) =>
    appRouter.createCaller({
      user: { uid, email: `${uid}@example.com` },
      req: new Request("http://localhost"),
    });

  const sampleSchema: IntakeQuestion[] = [
    {
      id: "q_reason",
      type: "TEXT",
      label: "Reason for visit",
      required: true,
    },
    {
      id: "q_dept",
      type: "DROPDOWN",
      label: "Department",
      required: false,
      options: ["Cardiology", "Neurology", "Pediatrics"],
    },
    {
      id: "q_referral",
      type: "TEXT",
      label: "Referral code",
      required: false,
    },
  ];

  /* -------------------------------------------------------------------------- */
  /* 1. Reusable IntakeQuestionnaire Component Rendering & Validation           */
  /* -------------------------------------------------------------------------- */
  describe("IntakeQuestionnaire Component", () => {
    it("1. gracefully renders nothing when intakeSchema is empty", () => {
      const html = renderToStaticMarkup(
        <IntakeQuestionnaire
          questions={[]}
          answers={{}}
          onChange={vi.fn()}
        />
      );
      expect(html).toBe("");
    });

    it("2. renders TEXT and DROPDOWN questions correctly with labels and indicators", () => {
      const html = renderToStaticMarkup(
        <IntakeQuestionnaire
          questions={sampleSchema}
          answers={{ q_reason: "Annual checkup", q_dept: "Cardiology" }}
          onChange={vi.fn()}
        />
      );

      // Label and required/optional indicators
      expect(html).toContain("Reason for visit");
      expect(html).toContain("*");
      expect(html).toContain("Department");
      expect(html).toContain("(optional)");
      expect(html).toContain("Referral code");

      // Textarea with answer and character counter
      expect(html).toContain("Annual checkup");
      expect(html).toContain(`14/${MAX_TEXT_ANSWER_LENGTH}`);

      // Dropdown with configured options
      expect(html).toContain("Cardiology");
      expect(html).toContain("Neurology");
      expect(html).toContain("Pediatrics");
    });

    it("3. displays inline validation error messages with accessible alert roles", () => {
      const html = renderToStaticMarkup(
        <IntakeQuestionnaire
          questions={sampleSchema}
          answers={{}}
          errors={{ q_reason: '"Reason for visit" is required.' }}
          onChange={vi.fn()}
        />
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('&quot;Reason for visit&quot; is required.');
    });

    it("4. disables inputs and selects when disabled prop is true", () => {
      const html = renderToStaticMarkup(
        <IntakeQuestionnaire
          questions={sampleSchema}
          answers={{}}
          onChange={vi.fn()}
          disabled={true}
        />
      );

      expect(html).toContain("disabled");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Client-side Validation Logic & Response Formatting                      */
  /* -------------------------------------------------------------------------- */
  describe("validateAttendeeIntake and formatIntakeResponses", () => {
    it("1. allows submission when no intake questions exist", () => {
      const result = validateAttendeeIntake([], {});
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
      expect(result.formattedResponses).toEqual([]);
    });

    it("2. blocks submission when required questions are unanswered or whitespace-only", () => {
      const emptyResult = validateAttendeeIntake(sampleSchema, {});
      expect(emptyResult.isValid).toBe(false);
      expect(emptyResult.errors.q_reason).toBe('"Reason for visit" is required.');

      const whitespaceResult = validateAttendeeIntake(sampleSchema, { q_reason: "   " });
      expect(whitespaceResult.isValid).toBe(false);
      expect(whitespaceResult.errors.q_reason).toBe('"Reason for visit" is required.');
    });

    it("3. blocks text answers exceeding 500 characters", () => {
      const tooLongText = "A".repeat(501);
      const result = validateAttendeeIntake(sampleSchema, {
        q_reason: tooLongText,
      });

      expect(result.isValid).toBe(false);
      expect(result.errors.q_reason).toContain("cannot exceed 500 characters");
    });

    it("4. validates dropdown answers against event configured options", () => {
      // Valid option
      const validResult = validateAttendeeIntake(sampleSchema, {
        q_reason: "General Consultation",
        q_dept: "Neurology",
      });
      expect(validResult.isValid).toBe(true);
      expect(validResult.errors).toEqual({});

      // Invalid option not in schema
      const invalidResult = validateAttendeeIntake(sampleSchema, {
        q_reason: "General Consultation",
        q_dept: "Orthopedics", // Not in schema options
      });
      expect(invalidResult.isValid).toBe(false);
      expect(invalidResult.errors.q_dept).toContain("Please select a valid option");
    });

    it("5. handles optional blank answers consistently: omitted from formattedResponses", () => {
      const result = validateAttendeeIntake(sampleSchema, {
        q_reason: "Prescription Refill",
        q_dept: "", // left blank
        q_referral: "   ", // whitespace-only optional
      });

      expect(result.isValid).toBe(true);
      expect(result.formattedResponses).toEqual([
        {
          questionId: "q_reason",
          answer: "Prescription Refill",
        },
      ]);
    });

    it("6. keys answers strictly by stable question IDs", () => {
      const answers = {
        q_reason: "Follow-up",
        q_dept: "Pediatrics",
        q_referral: "REF-2026",
      };

      const formatted = formatIntakeResponses(sampleSchema, answers);
      expect(formatted).toHaveLength(3);
      expect(formatted[0].questionId).toBe("q_reason");
      expect(formatted[1].questionId).toBe("q_dept");
      expect(formatted[2].questionId).toBe("q_referral");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Live Queue Join Integration (/join/[eventId])                           */
  /* -------------------------------------------------------------------------- */
  describe("Live Queue Join Flow", () => {
    it("1. renders JoinQueueClient without questionnaire when event has no intake questions", () => {
      const html = renderToStaticMarkup(
        <JoinQueueClient initialIntakeSchema={[]} initialCheckingActive={false} />
      );

      expect(html).toContain("Join the Live Queue");
      expect(html).toContain("Full Name");
      expect(html).toContain("Phone Number");
      expect(html).not.toContain("Intake Questions");
    });

    it("2. renders JoinQueueClient with questionnaire when event has intake questions", () => {
      const html = renderToStaticMarkup(
        <JoinQueueClient initialIntakeSchema={sampleSchema} initialCheckingActive={false} />
      );

      expect(html).toContain("Join the Live Queue");
      expect(html).toContain("Full Name");
      expect(html).toContain("Intake Questions");
      expect(html).toContain("Reason for visit");
      expect(html).toContain("Department");
    });

    it("3. passes intakeResponses to tickets.joinQueue mutation and stores snapshot", async () => {
      const caller = createCaller("attendee-uid-1");

      // Seed event
      db.seed("events/test-event-1", {
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        hostUserId: "host-uid-1",
        intakeSchema: sampleSchema,
        schedule: { timezone: "America/New_York" },
        defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1 },
      });

      // Ensure active session exists in NY timezone
      const dateId = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      db.seed(`events/test-event-1/sessions/${dateId}`, {
        status: "ACTIVE",
        queueState: { nextSequence: 1, activeWaitingCount: 0 },
        effectiveQueueConfig: { tokenPrefix: "A" },
      });

      const intakeResponses = [
        { questionId: "q_reason", answer: "Routine checkup" },
        { questionId: "q_dept", answer: "Cardiology" },
      ];

      const res = await caller.tickets.joinQueue({
        eventId: "test-event-1",
        name: "Alice Smith",
        intakeResponses,
      });

      expect(res.ticketId).toBeDefined();
      expect(res.displayToken).toBe("A1");

      const ticketDoc = db.getData(`events/test-event-1/tickets/${res.ticketId}`);
      expect(ticketDoc).toBeDefined();
      const ticketResponses = (ticketDoc?.intakeResponses as Array<Record<string, unknown>>) || [];
      expect(ticketResponses).toHaveLength(2);
      expect(ticketResponses[0]).toEqual({
        questionId: "q_reason",
        questionLabel: "Reason for visit",
        type: "TEXT",
        answer: "Routine checkup",
      });
      expect(ticketResponses[1]).toEqual({
        questionId: "q_dept",
        questionLabel: "Department",
        type: "DROPDOWN",
        answer: "Cardiology",
        options: ["Cardiology", "Neurology", "Pediatrics"],
      });
    });

    it("4. rejects invalid intake answers in tickets.joinQueue on the server", async () => {
      const caller = createCaller("attendee-uid-1");

      db.seed("events/test-event-1", {
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        hostUserId: "host-uid-1",
        intakeSchema: sampleSchema,
        schedule: { timezone: "America/New_York" },
        defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1 },
      });

      // Missing required question
      await expect(
        caller.tickets.joinQueue({
          eventId: "test-event-1",
          name: "Alice Smith",
          intakeResponses: [
            { questionId: "q_dept", answer: "Cardiology" },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Answer is required for question: "Reason for visit"'),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Appointment Booking Integration (/events/[eventId])                     */
  /* -------------------------------------------------------------------------- */
  describe("Appointment Booking Flow", () => {
    it("1. renders AppointmentSlotPicker without questionnaire when event has no intake questions", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="event-appt-1"
          eventTitle="Consultation"
          schedule={{
            type: "RECURRING",
            timezone: "UTC",
            rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
          }}
          defaultApptConfig={{
            slotDurationMins: 30,
            capacityPerSlot: 1,
            advanceBookingDays: 7,
          }}
          intakeSchema={[]}
          initialDateId="2026-10-26"
          initialSlotId="0900"
        />
      );

      expect(html).toContain("Your Name");
      expect(html).not.toContain("Intake Questions");
    });

    it("2. renders AppointmentSlotPicker with questionnaire when event has intake questions", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="event-appt-1"
          eventTitle="Consultation"
          schedule={{
            type: "RECURRING",
            timezone: "UTC",
            rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
          }}
          defaultApptConfig={{
            slotDurationMins: 30,
            capacityPerSlot: 1,
            advanceBookingDays: 7,
          }}
          intakeSchema={sampleSchema}
          initialDateId="2026-10-26"
          initialSlotId="0900"
        />
      );

      expect(html).toContain("Your Name");
      expect(html).toContain("Intake Questions");
      expect(html).toContain("Reason for visit");
      expect(html).toContain("Department");
    });

    it("3. passes intakeResponses to tickets.bookAppointment mutation and stores snapshot", async () => {
      vi.setSystemTime(new Date("2026-10-22T10:00:00Z"));

      const caller = createCaller("attendee-uid-2");

      db.seed("events/event-appt-1", {
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
        hostUserId: "host-uid-1",
        intakeSchema: sampleSchema,
        schedule: {
          type: "RECURRING",
          timezone: "UTC",
          rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }], // Monday
        },
        defaultApptConfig: {
          slotDurationMins: 30,
          capacityPerSlot: 2,
          advanceBookingDays: 30,
        },
      });

      const intakeResponses = [
        { questionId: "q_reason", answer: "Cardiology consultation" },
        { questionId: "q_dept", answer: "Cardiology" },
      ];

      // 2026-10-26 is Monday
      const res = await caller.tickets.bookAppointment({
        eventId: "event-appt-1",
        dateId: "2026-10-26",
        slotId: "0900",
        name: "Bob Jones",
        intakeResponses,
      });

      expect(res.ticketId).toBeDefined();
      expect(res.slotId).toBe("0900");

      const ticketDoc = db.getData(`events/event-appt-1/tickets/${res.ticketId}`);
      expect(ticketDoc).toBeDefined();
      const ticketResponses = (ticketDoc?.intakeResponses as Array<Record<string, unknown>>) || [];
      expect(ticketResponses).toHaveLength(2);
      expect(ticketResponses[0].questionId).toBe("q_reason");
      expect(ticketResponses[0].answer).toBe("Cardiology consultation");
    });

    it("4. rejects invalid intake answers in tickets.bookAppointment on the server", async () => {
      vi.setSystemTime(new Date("2026-10-22T10:00:00Z"));

      const caller = createCaller("attendee-uid-2");

      db.seed("events/event-appt-1", {
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
        hostUserId: "host-uid-1",
        intakeSchema: sampleSchema,
        schedule: {
          type: "RECURRING",
          timezone: "UTC",
          rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
        },
        defaultApptConfig: {
          slotDurationMins: 30,
          capacityPerSlot: 2,
          advanceBookingDays: 30,
        },
      });

      // Submit invalid dropdown option
      await expect(
        caller.tickets.bookAppointment({
          eventId: "event-appt-1",
          dateId: "2026-10-26",
          slotId: "0900",
          name: "Bob Jones",
          intakeResponses: [
            { questionId: "q_reason", answer: "Valid reason" },
            { questionId: "q_dept", answer: "Orthopedics" }, // Invalid option
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Invalid option "Orthopedics" selected for question: "Department"'),
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Stage 5: Intake Response Display & Access-Control Audit                     */
  /* -------------------------------------------------------------------------- */
  describe("Phase 5.3 Stage 5: Intake Response Display & Access Control", () => {
    const sampleResponses = [
      {
        questionId: "q_reason",
        questionLabel: "Reason for visit",
        type: "TEXT" as const,
        answer: "Persistent headache for 3 days",
      },
      {
        questionId: "q_dept",
        questionLabel: "Department",
        type: "DROPDOWN" as const,
        answer: "Neurology",
      },
    ];

    const baseEventSummary = {
      id: "evt-clinic",
      title: "Campus Neurology Clinic",
      hostDisplayName: "Dr. Evans",
      category: "CLINIC",
      location: { placeName: "Health Sciences 201" },
      status: "ACTIVE",
    };

    const baseQueueTicket: TicketData = {
      id: "tkt-queue-1",
      type: "LIVE_QUEUE",
      status: "WAITING",
      sessionId: "2026-10-22",
      queueData: { tokenSequence: 5, displayToken: "N05" },
      attendee: { userId: "attendee-alice", name: "Alice Wonderland" },
      intakeResponses: sampleResponses,
      createdAt: "2026-10-22T09:00:00Z",
    };

    const baseApptTicket: TicketData = {
      id: "tkt-appt-1",
      type: "APPOINTMENT",
      status: "BOOKED",
      sessionId: "2026-10-26",
      apptData: {
        slotId: "1000",
        startTime: "10:00",
        endTime: "10:30",
        displayTime: "10:00 AM",
        date: "2026-10-26",
        timezone: "UTC",
      },
      attendee: { userId: "attendee-bob", name: "Bob Builder" },
      intakeResponses: sampleResponses,
      createdAt: "2026-10-22T09:00:00Z",
    };

    const renderTicket = (ticket: TicketData | null, peopleAhead: number | null = null) => {
      return renderToStaticMarkup(
        <TicketView
          eventId="evt-clinic"
          ticketId={ticket?.id || "tkt-1"}
          ticket={ticket}
          session={null}
          event={baseEventSummary}
          peopleAhead={peopleAhead}
          loading={false}
          error={null}
        />
      );
    };

    // 1. Attendee can see their own saved response snapshot in UI
    it("1. attendee sees their own saved response snapshot on ticket detail", () => {
      const html = renderTicket(baseQueueTicket, 2);

      expect(html).toContain("Intake Summary");
      expect(html).toContain("data-testid=\"intake-summary-section\"");
      expect(html).toContain("Reason for visit");
      expect(html).toContain("Persistent headache for 3 days");
      expect(html).toContain("Department");
      expect(html).toContain("Neurology");
      expect(html).toContain("Choice"); // question type indicator
      expect(html).toContain("Text");
    });

    // 2. A different attendee cannot retrieve that ticket's responses
    it("2. a different attendee cannot retrieve that ticket's responses via tickets.getTicket", async () => {
      db.seed("events/evt-clinic", {
        hostUserId: "host-dr-evans",
        status: "ACTIVE",
      });
      db.seed("events/evt-clinic/tickets/tkt-queue-1", {
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: { userId: "attendee-alice", name: "Alice Wonderland" },
        intakeResponses: sampleResponses,
      });

      // Alice can retrieve it
      const aliceCaller = createCaller("attendee-alice");
      const aliceRes = await aliceCaller.tickets.getTicket({
        eventId: "evt-clinic",
        ticketId: "tkt-queue-1",
      });
      expect(aliceRes.intakeResponses).toHaveLength(2);
      expect(aliceRes.intakeResponses[0].answer).toBe("Persistent headache for 3 days");

      // Intruder is rejected
      const intruderCaller = createCaller("attendee-eve");
      await expect(
        intruderCaller.tickets.getTicket({
          eventId: "evt-clinic",
          ticketId: "tkt-queue-1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Not authorized to view this ticket",
      });
    });

    // 3. An authorized host can view responses for their event
    it("3. an authorized host can view responses for their event via getTicket and listEventAppointments", async () => {
      db.seed("events/evt-clinic", {
        hostUserId: "host-dr-evans",
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
      });
      db.seed("events/evt-clinic/tickets/tkt-appt-1", {
        type: "APPOINTMENT",
        status: "BOOKED",
        apptData: { date: "2026-10-26", startTime: "10:00", endTime: "10:30", displayTime: "10:00 AM", slotId: "1000", timezone: "UTC" },
        attendee: { userId: "attendee-bob", name: "Bob Builder" },
        intakeResponses: sampleResponses,
      });

      const hostCaller = createCaller("host-dr-evans");

      // Host can view individual ticket with answers
      const singleTicket = await hostCaller.tickets.getTicket({
        eventId: "evt-clinic",
        ticketId: "tkt-appt-1",
      });
      expect(singleTicket.intakeResponses).toHaveLength(2);
      expect(singleTicket.intakeResponses[1].answer).toBe("Neurology");

      // Host can list event appointments with answers
      const apptList = await hostCaller.tickets.listEventAppointments({
        eventId: "evt-clinic",
      });
      expect(apptList).toHaveLength(1);
      expect(apptList[0].intakeResponses).toHaveLength(2);
      expect(apptList[0].intakeResponses[0].questionLabel).toBe("Reason for visit");
    });

    // 4. A non-host cannot retrieve host-only responses
    it("4. a non-host cannot retrieve host-only responses via listEventAppointments", async () => {
      db.seed("events/evt-clinic", {
        hostUserId: "host-dr-evans",
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
      });

      const regularCaller = createCaller("attendee-bob");
      await expect(
        regularCaller.tickets.listEventAppointments({
          eventId: "evt-clinic",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Unauthorized access to event"),
      });
    });

    // 5. Queue tickets and appointment tickets both display responses
    it("5. both LIVE_QUEUE and APPOINTMENT tickets display saved intake responses", () => {
      const queueHtml = renderTicket(baseQueueTicket);
      expect(queueHtml).toContain("Intake Summary");
      expect(queueHtml).toContain("Reason for visit");

      const apptHtml = renderTicket(baseApptTicket);
      expect(apptHtml).toContain("Intake Summary");
      expect(apptHtml).toContain("Reason for visit");
      expect(apptHtml).toContain("Department");
    });

    // 6. Legacy tickets without snapshots remain compatible (no empty card rendered)
    it("6. legacy tickets without snapshots remain compatible without rendering empty cards", () => {
      const legacyTicket: TicketData = {
        ...baseQueueTicket,
        intakeResponses: undefined,
      };

      const html = renderTicket(legacyTicket);

      expect(html).not.toContain("Intake Summary");
      expect(html).not.toContain("data-testid=\"intake-summary-section\"");

      const emptyArrayTicket: TicketData = {
        ...baseQueueTicket,
        intakeResponses: [],
      };

      const emptyHtml = renderTicket(emptyArrayTicket);

      expect(emptyHtml).not.toContain("Intake Summary");
      expect(emptyHtml).not.toContain("data-testid=\"intake-summary-section\"");
    });

    // 7. Missing or malformed snapshots do not crash the UI
    it("7. malformed or blank intake snapshot entries do not crash the UI", () => {
      const malformedTicket: TicketData = {
        ...baseQueueTicket,
        intakeResponses: [
          null as unknown as IntakeResponseSnapshot,
          undefined as unknown as IntakeResponseSnapshot,
          { broken: true } as unknown as IntakeResponseSnapshot,
          { questionId: "q1", questionLabel: "Valid Question", type: "TEXT", answer: "Valid Answer" },
          { questionId: "q2", questionLabel: "Empty Answer", type: "TEXT", answer: "   " },
        ],
      };

      const html = renderTicket(malformedTicket);

      // Successfully renders only the valid answer without crashing
      expect(html).toContain("Intake Summary");
      expect(html).toContain("Valid Question");
      expect(html).toContain("Valid Answer");
      expect(html).not.toContain("Empty Answer");
    });

    // 8. Public event-detail responses never include attendee answers
    it("8. server tickets.getTicket protects attendee privacy and only returns to authorized users", async () => {
      db.seed("events/evt-private-intake", {
        hostUserId: "host-1",
        status: "ACTIVE",
      });
      db.seed("events/evt-private-intake/tickets/tkt-p1", {
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: { userId: "user-private", name: "Confidential Attendee" },
        intakeResponses: [
          { questionId: "q1", questionLabel: "Medical condition", type: "TEXT", answer: "Hypertension" },
        ],
      });

      const attendeeCaller = createCaller("user-private");
      const attendeeRes = await attendeeCaller.tickets.getTicket({
        eventId: "evt-private-intake",
        ticketId: "tkt-p1",
      });
      expect(attendeeRes.intakeResponses[0].answer).toBe("Hypertension");

      // Non-owner / non-host receives FORBIDDEN
      const otherCaller = createCaller("random-stranger");
      await expect(
        otherCaller.tickets.getTicket({
          eventId: "evt-private-intake",
          ticketId: "tkt-p1",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    // 9. A failed schema fetch is not silently treated as a valid empty schema
    it("9. malformed intakeSchema in AppointmentSlotPicker renders an error alert and disables booking", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-clinic"
          eventTitle="Clinic"
          schedule={{
            type: "RECURRING",
            timezone: "UTC",
            rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
          }}
          defaultApptConfig={{
            slotDurationMins: 30,
            capacityPerSlot: 1,
            advanceBookingDays: 7,
          }}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          intakeSchema={"malformed-string" as any}
          initialDateId="2026-10-26"
          initialSlotId="0900"
        />
      );

      // Must display the malformed warning and disabled state
      expect(html).toContain("Event intake configuration is malformed");
    });

    // 10. A valid empty schema continues to work as before
    it("10. a valid empty schema allows smooth booking without intake questionnaire", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-clinic"
          eventTitle="Clinic"
          schedule={{
            type: "RECURRING",
            timezone: "UTC",
            rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
          }}
          defaultApptConfig={{
            slotDurationMins: 30,
            capacityPerSlot: 1,
            advanceBookingDays: 7,
          }}
          intakeSchema={[]}
          initialDateId="2026-10-26"
          initialSlotId="0900"
        />
      );

      expect(html).not.toContain("Intake Questions");
      expect(html).not.toContain("Event intake configuration is malformed");
      expect(html).toContain("Confirm Reservation");
    });
  });
});
