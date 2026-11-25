import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CreateEventClient, {
  DAYS_OF_WEEK,
  SLOT_DURATIONS,
  ADVANCE_BOOKING_OPTIONS,
  createIntakeQuestionDraft,
  switchQuestionType,
  addDropdownOption,
  updateDropdownOption,
  removeDropdownOption,
  reorderQuestions,
  validateIntakeQuestion,
  MAX_INTAKE_QUESTIONS,
  MIN_DROPDOWN_OPTIONS,
  MAX_DROPDOWN_OPTIONS,
  MAX_QUESTION_LABEL_LENGTH,
  MAX_DROPDOWN_OPTION_LENGTH,
} from "@/app/host/new/CreateEventClient";
import { appRouter } from "@/server/trpc/router";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/host/new",
  useSearchParams: () => new URLSearchParams(),
}));

// Mock AuthContext
vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { uid: "test-host-uid", displayName: "Test Host", isAnonymous: false, phoneNumber: "+15551234567" },
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: true,
    emailVerified: true,
    phoneVerified: true,
    phoneNumber: "+15551234567",
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    sendVerificationEmail: vi.fn(),
    clearError: vi.fn(),
    ensureAnonymousUser: vi.fn(),
  }),
}));

// Mock trpc client
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    users: {
      getProfile: {
        query: vi.fn().mockResolvedValue({
          uid: "test-host-uid",
          displayName: "Test Host",
          email: "host@example.com",
        }),
      },
    },
    events: {
      create: {
        mutate: vi.fn(),
      },
    },
  },
}));

// Mock firebase/auth and client
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({
    auth: { currentUser: { uid: "test-host-uid" } },
    firestore: {},
  }),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: (user: unknown) => void) => {
    callback({ uid: "test-host-uid" });
    return () => {};
  },
  signInAnonymously: vi.fn(),
}));

// Mock firebase/admin
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("CreateEventClient Component & Mode Selection (Phase 8 Host Integration)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockDoc: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSet = vi.fn().mockResolvedValue(undefined);
    mockDoc = vi.fn(() => ({ id: "created-event-999", set: mockSet }));
    mockCollection = vi.fn(() => ({ doc: mockDoc }));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: { collection: mockCollection },
      adminAuth: {
        getUser: vi.fn().mockImplementation(async (uid: string) => ({
          uid,
          email: "host@example.com",
          emailVerified: true,
          phoneNumber: "+15551234567",
          providerData: [{ providerId: "password" }],
        })),
      },
    });
  });

  const createCaller = (uid: string = "host-uid-1") =>
    appRouter.createCaller({
      user: {
        uid,
        email: "host@example.com",
        emailVerified: true,
        phoneNumber: "+15551234567",
        isAnonymous: false,
      },
      req: new Request("http://localhost"),
    });

  it("renders with LIVE_QUEUE selected by default and appointment configuration hidden", () => {
    const html = renderToStaticMarkup(<CreateEventClient />);

    // Verify mode selector presence
    expect(html).toContain("Event Operating Mode");
    expect(html).toContain("Sequential Queue");
    expect(html).toContain("Scheduled Appointments");
    expect(html).toContain("Event video");
    expect(html).toContain("(optional)");

    // Default selection: LIVE_QUEUE is checked
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("Walk-in visitors join a live sequential queue and are served in order.");
    expect(html).toContain("Visitors choose an available date and time slot in advance.");

    // Appointment schedule & rules section must NOT be visible by default
    expect(html).not.toContain("Appointment Schedule &amp; Rules");
    expect(html).not.toContain("Operating Days");
    expect(html).not.toContain("Daily Operating Hours");
    expect(html).not.toContain("Slot Duration");
    expect(html).not.toContain("Capacity Per Slot");
    expect(html).not.toContain("Advance Booking Horizon");
  });

  it("defines standard appointment constants adhering to the data model", () => {
    // 7 days of the week, Sunday is 0, Monday is 1
    expect(DAYS_OF_WEEK).toHaveLength(7);
    expect(DAYS_OF_WEEK.find((d) => d.full === "Sunday")?.value).toBe(0);
    expect(DAYS_OF_WEEK.find((d) => d.full === "Monday")?.value).toBe(1);

    // Slot duration options: 15, 30, 45, 60 mins
    expect(SLOT_DURATIONS.map((s) => s.value)).toEqual([15, 30, 45, 60]);

    // Advance booking options include standard horizons
    expect(ADVANCE_BOOKING_OPTIONS.map((a) => a.value)).toContain(14);
    expect(ADVANCE_BOOKING_OPTIONS.map((a) => a.value)).toContain(30);
  });

  it("submits LIVE_QUEUE payload without appointment configuration", async () => {
    const caller = createCaller("host-uid-1");

    const liveQueuePayload = {
      hostDisplayName: "Clinic Staff",
      title: "Walk-in Triage",
      description: "Fast triage service.",
      category: "CLINIC" as const,
      location: { placeName: "Main Entrance", address: "100 Hospital Rd" },
      timezone: "America/New_York",
      mode: "LIVE_QUEUE" as const,
    };

    const res = await caller.events.create(liveQueuePayload);
    expect(res).toEqual({ eventId: "created-event-999" });

    const written = mockSet.mock.calls[0][0];
    expect(written.supportedModes).toEqual(["LIVE_QUEUE"]);
    expect(written.defaultQueueConfig).toBeDefined();
    expect(written.defaultQueueConfig.tokenPrefix).toBe("A");
    expect(written.defaultApptConfig).toBeUndefined();
    expect(written.schedule.rules).toEqual([]);
  });

  it("submits APPOINTMENT payload with structured appointmentConfig", async () => {
    const caller = createCaller("host-uid-1");

    const appointmentPayload = {
      hostDisplayName: "Dr. Sarah Mitchell",
      title: "Specialist Consultation",
      description: "One-on-one medical consultation.",
      category: "CLINIC" as const,
      location: { placeName: "Mercy Health Pavilion", address: "500 University Ave" },
      timezone: "America/New_York",
      mode: "APPOINTMENT" as const,
      appointmentConfig: {
        operatingDays: [1, 2, 3, 4, 5],
        startTime: "09:00",
        endTime: "17:00",
        slotDurationMins: 30 as const,
        capacityPerSlot: 1,
        advanceBookingDays: 14,
        allowCancellation: true,
        allowRescheduling: true,
      },
    };

    const res = await caller.events.create(appointmentPayload);
    expect(res).toEqual({ eventId: "created-event-999" });

    const written = mockSet.mock.calls[0][0];
    expect(written.supportedModes).toEqual(["APPOINTMENT"]);
    expect(written.supportedModes).not.toContain("LIVE_QUEUE");
    expect(written.defaultQueueConfig).toBeUndefined();
    expect(written.defaultApptConfig).toEqual({
      slotDurationMins: 30,
      capacityPerSlot: 1,
      advanceBookingDays: 14,
      allowCancellation: true,
      allowRescheduling: true,
    });
    expect(written.schedule.rules).toHaveLength(5);
    expect(written.schedule.rules[0]).toEqual({
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "17:00",
    });
  });

  it("enforces operating hours constraint (endTime > startTime)", async () => {
    const caller = createCaller("host-uid-1");

    await expect(
      caller.events.create({
        hostDisplayName: "Dr. Sarah Mitchell",
        title: "Specialist Consultation",
        description: "One-on-one medical consultation.",
        category: "CLINIC" as const,
        location: { placeName: "Mercy Health Pavilion" },
        timezone: "America/New_York",
        mode: "APPOINTMENT" as const,
        appointmentConfig: {
          operatingDays: [1, 2, 3],
          startTime: "17:00",
          endTime: "09:00", // Invalid: end before start
          slotDurationMins: 30 as const,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
          allowCancellation: true,
          allowRescheduling: true,
        },
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    expect(mockSet).not.toHaveBeenCalled();
  });

  /* -------------------------------------------------------------------------- */
  /* Phase 5.3 Stage 3: Host Intake Form Builder UI & Submission Tests           */
  /* -------------------------------------------------------------------------- */
  describe("Phase 5.3 Stage 3: Host Intake Form Builder", () => {
    it("renders Intake Questions section with empty state in initial markup", () => {
      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Intake Questions");
      expect(html).toContain("0/10");
      expect(html).toContain("No intake questions added");
      expect(html).toContain("Add First Question");
      expect(html).toContain(
        "Attendees will answer these questions when joining the queue or booking an appointment."
      );
    });

    it("1. creates an event with empty intakeSchema when no questions are configured", async () => {
      const caller = createCaller("host-uid-1");

      const res = await caller.events.create({
        hostDisplayName: "Clinic Staff",
        title: "No Questions Queue",
        description: "Standard service.",
        category: "CLINIC" as const,
        location: { placeName: "Front Desk" },
        timezone: "America/New_York",
        mode: "LIVE_QUEUE" as const,
        intakeSchema: [],
      });

      expect(res.eventId).toBe("created-event-999");
      const written = mockSet.mock.calls[0][0];
      expect(written.intakeSchema).toEqual([]);
    });

    it("2. adds, edits, and removes questions with stable question IDs", () => {
      // Add Question
      const q1 = createIntakeQuestionDraft();
      expect(q1.id).toBeDefined();
      expect(q1.id.startsWith("q_")).toBe(true);
      expect(q1.type).toBe("TEXT");
      expect(q1.label).toBe("");
      expect(q1.required).toBe(false);

      // Edit Label
      const originalId = q1.id;
      const editedQ1 = { ...q1, label: "Reason for visit" };
      expect(editedQ1.id).toBe(originalId); // Stable ID preserved
      expect(editedQ1.label).toBe("Reason for visit");

      // Add second question
      const q2 = createIntakeQuestionDraft();
      expect(q2.id).not.toBe(q1.id);

      // List management (simulate remove)
      let list = [editedQ1, q2];
      expect(list).toHaveLength(2);
      list = list.filter((q) => q.id !== editedQ1.id);
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(q2.id);
    });

    it("3. toggles the required flag without changing question ID or other fields", () => {
      const q = createIntakeQuestionDraft();
      const initialId = q.id;

      const updated = { ...q, required: true };
      expect(updated.required).toBe(true);
      expect(updated.id).toBe(initialId);

      const untoggled = { ...updated, required: false };
      expect(untoggled.required).toBe(false);
      expect(untoggled.id).toBe(initialId);
    });

    it("4. switches between TEXT and DROPDOWN, properly initializing and stripping options", () => {
      const q = createIntakeQuestionDraft();
      const initialId = q.id;
      q.label = "Category of Inquiry";

      // Switch to DROPDOWN: initializes 2 sensible default options
      const dropdownQ = switchQuestionType(q, "DROPDOWN");
      expect(dropdownQ.id).toBe(initialId); // ID preserved
      expect(dropdownQ.label).toBe("Category of Inquiry");
      expect(dropdownQ.type).toBe("DROPDOWN");
      expect(dropdownQ.options).toEqual(["Option 1", "Option 2"]);

      // Switch back to TEXT: removes options field cleanly
      const textQ = switchQuestionType(dropdownQ, "TEXT");
      expect(textQ.id).toBe(initialId); // ID preserved
      expect(textQ.label).toBe("Category of Inquiry");
      expect(textQ.type).toBe("TEXT");
      expect(textQ.options).toBeUndefined();
    });

    it("5. adds, edits, and removes dropdown options", () => {
      let q = switchQuestionType(createIntakeQuestionDraft(), "DROPDOWN");
      expect(q.options).toEqual(["Option 1", "Option 2"]);

      // Edit first option
      q = updateDropdownOption(q, 0, "General Consultation");
      expect(q.options?.[0]).toBe("General Consultation");

      // Add 3rd option
      q = addDropdownOption(q);
      expect(q.options).toHaveLength(3);
      expect(q.options?.[2]).toBe("Option 3");

      // Edit 3rd option
      q = updateDropdownOption(q, 2, "Follow-up Visit");
      expect(q.options?.[2]).toBe("Follow-up Visit");

      // Remove 2nd option
      q = removeDropdownOption(q, 1);
      expect(q.options).toHaveLength(2);
      expect(q.options).toEqual(["General Consultation", "Follow-up Visit"]);
    });

    it("6. guarantees stable question IDs after edits and reordering", () => {
      const q1 = { ...createIntakeQuestionDraft(), label: "First Question" };
      const q2 = { ...createIntakeQuestionDraft(), label: "Second Question" };
      const q3 = { ...createIntakeQuestionDraft(), label: "Third Question" };

      const id1 = q1.id;
      const id2 = q2.id;
      const id3 = q3.id;

      let questions = [q1, q2, q3];

      // Move question 0 to position 2
      questions = reorderQuestions(questions, 0, 2);
      expect(questions.map((q) => q.label)).toEqual([
        "Second Question",
        "Third Question",
        "First Question",
      ]);

      // Verify all IDs remained completely stable
      expect(questions[0].id).toBe(id2);
      expect(questions[1].id).toBe(id3);
      expect(questions[2].id).toBe(id1);
    });

    it("7. enforces question and option limits", () => {
      // Question limit (max 10)
      expect(MAX_INTAKE_QUESTIONS).toBe(10);
      expect(MIN_DROPDOWN_OPTIONS).toBe(2);
      expect(MAX_DROPDOWN_OPTIONS).toBe(10);
      expect(MAX_QUESTION_LABEL_LENGTH).toBe(120);
      expect(MAX_DROPDOWN_OPTION_LENGTH).toBe(60);

      // Option addition stops at MAX_DROPDOWN_OPTIONS
      let q = switchQuestionType(createIntakeQuestionDraft(), "DROPDOWN");
      for (let i = 2; i < MAX_DROPDOWN_OPTIONS + 5; i++) {
        q = addDropdownOption(q);
      }
      expect(q.options).toHaveLength(MAX_DROPDOWN_OPTIONS);

      // Option removal stops at MIN_DROPDOWN_OPTIONS (2)
      for (let i = 0; i < 20; i++) {
        q = removeDropdownOption(q, 0);
      }
      expect(q.options).toHaveLength(MIN_DROPDOWN_OPTIONS);
    });

    it("8. validates question labels and options with clear, actionable error messages", () => {
      // Empty label
      const blankQ: typeof createIntakeQuestionDraft extends () => infer T ? T : never = {
        id: "q1",
        type: "TEXT",
        label: "   ",
        required: true,
      };
      expect(validateIntakeQuestion(blankQ)).toBe("Question label is required");

      // Label > 120 chars
      const longLabelQ = {
        ...blankQ,
        label: "A".repeat(121),
      };
      expect(validateIntakeQuestion(longLabelQ)).toContain("cannot exceed 120 characters");

      // Dropdown with blank option
      const blankOptQ = {
        id: "q2",
        type: "DROPDOWN" as const,
        label: "Select One",
        required: false,
        options: ["Valid Option", "   "],
      };
      expect(validateIntakeQuestion(blankOptQ)).toBe("Option 2 cannot be blank");

      // Dropdown with option > 60 chars
      const longOptQ = {
        id: "q3",
        type: "DROPDOWN" as const,
        label: "Select One",
        required: false,
        options: ["Valid", "B".repeat(61)],
      };
      expect(validateIntakeQuestion(longOptQ)).toContain("cannot exceed 60 characters");

      // Dropdown with duplicate options (case-insensitive)
      const duplicateOptQ = {
        id: "q4",
        type: "DROPDOWN" as const,
        label: "Select One",
        required: false,
        options: ["Option A", "option a"],
      };
      expect(validateIntakeQuestion(duplicateOptQ)).toContain("Dropdown options must be unique");

      // Valid question returns null
      const validQ = {
        id: "q5",
        type: "DROPDOWN" as const,
        label: "What is your major?",
        required: true,
        options: ["Computer Science", "Biology", "Economics"],
      };
      expect(validateIntakeQuestion(validQ)).toBeNull();
    });

    it("9. submits configured intakeSchema definitions through events.create mutation", async () => {
      const caller = createCaller("host-uid-1");

      const questions = [
        {
          id: "q_student_id",
          type: "TEXT" as const,
          label: "Student ID",
          required: true,
        },
        {
          id: "q_department",
          type: "DROPDOWN" as const,
          label: "Academic Department",
          required: false,
          options: ["Science", "Engineering", "Arts"],
        },
      ];

      const res = await caller.events.create({
        hostDisplayName: "Registrar Office",
        title: "Course Add/Drop",
        description: "Assistance with course registration.",
        category: "EDUCATION" as const,
        location: { placeName: "Hall 101" },
        timezone: "America/New_York",
        mode: "LIVE_QUEUE" as const,
        intakeSchema: questions,
      });

      expect(res.eventId).toBe("created-event-999");
      const written = mockSet.mock.calls[0][0];
      expect(written.intakeSchema).toEqual(questions);
    });

    it("10. submits the same intakeSchema across both LIVE_QUEUE and APPOINTMENT modes", async () => {
      const caller = createCaller("host-uid-1");

      const intakeSchema = [
        {
          id: "q_reason",
          type: "TEXT" as const,
          label: "Reason for visit",
          required: true,
        },
      ];

      // LIVE_QUEUE mode
      await caller.events.create({
        hostDisplayName: "Clinic Staff",
        title: "Walk-in Desk",
        description: "General queue.",
        category: "CLINIC" as const,
        location: { placeName: "Desk A" },
        timezone: "America/New_York",
        mode: "LIVE_QUEUE" as const,
        intakeSchema,
      });

      const liveWritten = mockSet.mock.calls[0][0];
      expect(liveWritten.intakeSchema).toEqual(intakeSchema);

      mockSet.mockClear();

      // APPOINTMENT mode
      await caller.events.create({
        hostDisplayName: "Clinic Staff",
        title: "Appointment Booking",
        description: "Scheduled consultation.",
        category: "CLINIC" as const,
        location: { placeName: "Room 102" },
        timezone: "America/New_York",
        mode: "APPOINTMENT" as const,
        appointmentConfig: {
          operatingDays: [1, 2, 3],
          startTime: "09:00",
          endTime: "12:00",
          slotDurationMins: 30 as const,
          capacityPerSlot: 1,
          advanceBookingDays: 7,
          allowCancellation: true,
          allowRescheduling: true,
        },
        intakeSchema,
      });

      const apptWritten = mockSet.mock.calls[0][0];
      expect(apptWritten.intakeSchema).toEqual(intakeSchema);
    });

    it("11. rejects invalid intakeSchema during event creation", async () => {
      const caller = createCaller("host-uid-1");

      await expect(
        caller.events.create({
          hostDisplayName: "Test Host",
          title: "Invalid Intake Event",
          description: "Testing schema rejection.",
          category: "OTHER" as const,
          location: { placeName: "Test Location" },
          timezone: "America/New_York",
          mode: "LIVE_QUEUE" as const,
          intakeSchema: [
            {
              id: "q_invalid",
              type: "DROPDOWN" as const,
              label: "Missing Options Dropdown",
              required: true,
              options: ["OnlyOneOption"], // Invalid: minimum 2 required
            },
          ],
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });

      expect(mockSet).not.toHaveBeenCalled();
    });
  });

  describe("Phase 6.2 Stage 2: Location Picker Integration in CreateEventClient", () => {
    it("12. renders the location picker section inside CreateEventClient form", () => {
      const html = renderToStaticMarkup(<CreateEventClient />);

      // Verify location picker section presence
      expect(html).toContain("location-picker-map");
      expect(html).toContain("Event Map Pin");
      expect(html).toContain("Not pinned");
      expect(html).toContain("Map Preview Unavailable");
      expect(html).toContain("Google Maps API key is not configured in this environment");
    });

    it("13. creates LIVE_QUEUE event with coordinates in payload when selected", async () => {
      const caller = createCaller("host-uid-1");

      const res = await caller.events.create({
        hostDisplayName: "Bay Area Clinic",
        title: "Flu Vaccination",
        description: "Seasonal vaccinations.",
        category: "CLINIC" as const,
        location: {
          placeName: "Civic Health Hub",
          address: "500 Grove St, San Francisco, CA",
          lat: 37.778519,
          lng: -122.421633,
        },
        timezone: "America/Los_Angeles",
        mode: "LIVE_QUEUE" as const,
      });

      expect(res.eventId).toBe("created-event-999");
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Civic Health Hub",
        address: "500 Grove St, San Francisco, CA",
        lat: 37.778519,
        lng: -122.421633,
      });
    });

    it("14. creates APPOINTMENT event with coordinates in payload when selected", async () => {
      const caller = createCaller("host-uid-1");

      const res = await caller.events.create({
        hostDisplayName: "Dental Care Center",
        title: "Dental Cleaning",
        description: "Routine cleaning appointments.",
        category: "CLINIC" as const,
        location: {
          placeName: "Suite 400",
          lat: 40.712776,
          lng: -74.005974,
        },
        timezone: "America/New_York",
        mode: "APPOINTMENT" as const,
        appointmentConfig: {
          operatingDays: [1, 2, 3, 4],
          startTime: "09:00",
          endTime: "16:00",
          slotDurationMins: 30 as const,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
          allowCancellation: true,
          allowRescheduling: true,
        },
      });

      expect(res.eventId).toBe("created-event-999");
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Suite 400",
        lat: 40.712776,
        lng: -74.005974,
      });
    });

    it("15. omits lat and lng keys cleanly from written payload when no coordinates are selected", async () => {
      const caller = createCaller("host-uid-1");

      await caller.events.create({
        hostDisplayName: "Tech Lab",
        title: "Hardware Demo",
        description: "Walk-in equipment test.",
        category: "OFFICE" as const,
        location: {
          placeName: "Building 3 Lab",
          address: "100 Innovation Way",
        },
        timezone: "America/Los_Angeles",
        mode: "LIVE_QUEUE" as const,
      });

      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Building 3 Lab",
        address: "100 Innovation Way",
      });
      expect(written.location).not.toHaveProperty("lat");
      expect(written.location).not.toHaveProperty("lng");
    });

    it("16. text-only location remains usable when map service is unconfigured", async () => {
      const caller = createCaller("host-uid-1");

      const res = await caller.events.create({
        hostDisplayName: "Remote / Offline Host",
        title: "Advising Session",
        description: "Drop-in advising.",
        category: "EDUCATION" as const,
        location: {
          placeName: "Campus Center Room 12",
        },
        timezone: "America/Chicago",
        mode: "LIVE_QUEUE" as const,
      });

      expect(res.eventId).toBe("created-event-999");
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Campus Center Room 12",
      });
      expect(written.location.lat).toBeUndefined();
      expect(written.location.lng).toBeUndefined();
    });
  });
});
