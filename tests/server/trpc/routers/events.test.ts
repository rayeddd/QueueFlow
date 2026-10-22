import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("eventsRouter.create", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockDoc: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;

  const validInput = {
    hostDisplayName: "Downtown Clinic",
    title: "Walk-in Consultations",
    description: "General walk-in consultations.",
    category: "CLINIC" as const,
    location: { placeName: "Main Street Clinic", address: "1 Main St" },
    timezone: "Asia/Dhaka",
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockSet = vi.fn().mockResolvedValue(undefined);
    mockDoc = vi.fn(() => ({ id: "new-event-123", set: mockSet }));
    mockCollection = vi.fn(() => ({ doc: mockDoc }));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: { collection: mockCollection },
    });
  });

  const createCaller = (uid: string | null) =>
    appRouter.createCaller({
      user: uid ? { uid } : null,
      req: new Request("http://localhost"),
    });

  it("rejects unauthenticated callers and writes nothing", async () => {
    const caller = createCaller(null);

    await expect(caller.events.create(validInput)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("creates an event owned by the authenticated user in the events collection", async () => {
    const caller = createCaller("host-uid-1");

    const result = await caller.events.create(validInput);

    expect(result).toEqual({ eventId: "new-event-123" });
    expect(mockCollection).toHaveBeenCalledWith("events");
    expect(mockSet).toHaveBeenCalledTimes(1);

    const written = mockSet.mock.calls[0][0];
    expect(written.hostUserId).toBe("host-uid-1");
    expect(written.hostDisplayName).toBe("Downtown Clinic");
    expect(written.title).toBe("Walk-in Consultations");
    expect(written.category).toBe("CLINIC");
    expect(written.status).toBe("ACTIVE");
    expect(written.supportedModes).toEqual(["LIVE_QUEUE"]);
    expect(written.location).toEqual({ placeName: "Main Street Clinic", address: "1 Main St" });
    expect(written.schedule).toEqual({
      type: "RECURRING",
      timezone: "Asia/Dhaka",
      rules: [],
      exceptions: [],
    });
    expect(written.defaultQueueConfig).toEqual({
      tokenPrefix: "A",
      startingSequence: 1,
      defaultServiceTimeMins: 8,
    });
    expect(written.intakeSchema).toEqual([]);
    expect(written.createdAt).toBeDefined();
    expect(written.updatedAt).toBeDefined();
  });

  it("ignores a client-supplied hostUserId/status and cannot create on behalf of another user", async () => {
    const caller = createCaller("host-uid-1");

    await caller.events.create({
      ...validInput,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...({ hostUserId: "victim-uid", status: "ARCHIVED", supportedModes: ["APPOINTMENT"] } as any),
    });

    const written = mockSet.mock.calls[0][0];
    expect(written.hostUserId).toBe("host-uid-1");
    expect(written.status).toBe("ACTIVE");
    expect(written.supportedModes).toEqual(["LIVE_QUEUE"]);
  });

  it("omits address when it is blank", async () => {
    const caller = createCaller("host-uid-1");

    await caller.events.create({ ...validInput, location: { placeName: "Main Street Clinic", address: "   " } });

    const written = mockSet.mock.calls[0][0];
    expect(written.location).toEqual({ placeName: "Main Street Clinic" });
  });

  it("trims text fields", async () => {
    const caller = createCaller("host-uid-1");

    await caller.events.create({ ...validInput, title: "  Padded Title  " });

    expect(mockSet.mock.calls[0][0].title).toBe("Padded Title");
  });

  it("creates an appointment event with canonical schedule rules and defaultApptConfig", async () => {
    const caller = createCaller("host-uid-1");

    const appointmentInput = {
      ...validInput,
      mode: "APPOINTMENT" as const,
      appointmentConfig: {
        operatingDays: [1, 2, 3, 4, 5],
        startTime: "09:00",
        endTime: "17:00",
        slotDurationMins: 30 as const,
        capacityPerSlot: 2,
        advanceBookingDays: 14,
        allowCancellation: true,
        allowRescheduling: false,
      },
    };

    const result = await caller.events.create(appointmentInput);

    expect(result).toEqual({ eventId: "new-event-123" });
    expect(mockSet).toHaveBeenCalledTimes(1);

    const written = mockSet.mock.calls[0][0];
    expect(written.hostUserId).toBe("host-uid-1");
    expect(written.hostDisplayName).toBe("Downtown Clinic");
    expect(written.title).toBe("Walk-in Consultations");
    expect(written.category).toBe("CLINIC");
    expect(written.status).toBe("ACTIVE");
    expect(written.supportedModes).toEqual(["APPOINTMENT"]);
    expect(written.supportedModes).not.toContain("LIVE_QUEUE");
    expect(written.location).toEqual({ placeName: "Main Street Clinic", address: "1 Main St" });
    expect(written.schedule).toEqual({
      type: "RECURRING",
      timezone: "Asia/Dhaka",
      rules: [
        { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 2, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 3, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 4, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 5, startTime: "09:00", endTime: "17:00" },
      ],
      exceptions: [],
    });
    expect(written.defaultApptConfig).toEqual({
      slotDurationMins: 30,
      capacityPerSlot: 2,
      advanceBookingDays: 14,
      allowCancellation: true,
      allowRescheduling: false,
    });
    expect(written.defaultQueueConfig).toBeUndefined();
    expect(written.intakeSchema).toEqual([]);
    expect(written.createdAt).toBeDefined();
    expect(written.updatedAt).toBeDefined();
  });

  it.each([
    ["missing appointmentConfig when mode is APPOINTMENT", { mode: "APPOINTMENT" }],
    [
      "empty operatingDays",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "invalid day number (> 6)",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [7],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "invalid day number (< 0)",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [-1],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "invalid start time format",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "9:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "invalid end time format",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "09:00",
          endTime: "25:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "endTime earlier than startTime",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "17:00",
          endTime: "09:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "endTime equal to startTime",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "10:00",
          endTime: "10:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "invalid slotDurationMins",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 20,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "capacityPerSlot <= 0",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 0,
          advanceBookingDays: 14,
        },
      },
    ],
    [
      "advanceBookingDays <= 0",
      {
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 0,
        },
      },
    ],
  ])("rejects invalid appointment configuration: %s", async (_label, override) => {
    const caller = createCaller("host-uid-1");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(caller.events.create({ ...validInput, ...(override as any) })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it.each([
    ["blank title", { title: "   " }],
    ["blank description", { description: "" }],
    ["blank host display name", { hostDisplayName: "  " }],
    ["unknown category", { category: "NOT_A_CATEGORY" }],
    ["invalid timezone", { timezone: "Mars/Olympus" }],
    ["overlong title", { title: "x".repeat(121) }],
    ["blank place name", { location: { placeName: " " } }],
  ])("rejects invalid input: %s", async (_label, override) => {
    const caller = createCaller("host-uid-1");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(caller.events.create({ ...validInput, ...(override as any) })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("persists valid intakeSchema for LIVE_QUEUE events", async () => {
    const caller = createCaller("host-uid-1");
    const intake = [
      { id: "q1", type: "TEXT" as const, label: "Reason for visit", required: true },
      { id: "q2", type: "DROPDOWN" as const, label: "Urgency", required: false, options: ["Routine", "Urgent"] },
    ];

    const result = await caller.events.create({
      ...validInput,
      intakeSchema: intake,
    });

    expect(result).toEqual({ eventId: "new-event-123" });
    const written = mockSet.mock.calls[0][0];
    expect(written.intakeSchema).toEqual([
      { id: "q1", type: "TEXT", label: "Reason for visit", required: true },
      { id: "q2", type: "DROPDOWN", label: "Urgency", required: false, options: ["Routine", "Urgent"] },
    ]);
  });

  it("persists valid intakeSchema for APPOINTMENT events", async () => {
    const caller = createCaller("host-uid-1");
    const intake = [
      { id: "q_student_id", type: "TEXT" as const, label: "Student ID", required: true },
      { id: "q_topic", type: "DROPDOWN" as const, label: "Advising Topic", required: true, options: ["Academics", "Career", "Graduation"] },
    ];

    const result = await caller.events.create({
      ...validInput,
      mode: "APPOINTMENT",
      appointmentConfig: {
        operatingDays: [1, 2, 3],
        startTime: "10:00",
        endTime: "16:00",
        slotDurationMins: 30,
        capacityPerSlot: 1,
        advanceBookingDays: 7,
      },
      intakeSchema: intake,
    });

    expect(result).toEqual({ eventId: "new-event-123" });
    const written = mockSet.mock.calls[0][0];
    expect(written.supportedModes).toEqual(["APPOINTMENT"]);
    expect(written.intakeSchema).toEqual([
      { id: "q_student_id", type: "TEXT", label: "Student ID", required: true },
      { id: "q_topic", type: "DROPDOWN", label: "Advising Topic", required: true, options: ["Academics", "Career", "Graduation"] },
    ]);
  });

  it("sanitizes intakeSchema by trimming strings and removing options from TEXT questions", async () => {
    const caller = createCaller("host-uid-1");
    const intake = [
      { id: "  q1  ", type: "TEXT" as const, label: "  Symptoms  ", required: true },
      { id: "  q2  ", type: "DROPDOWN" as const, label: "  Dept  ", required: false, options: ["  Cardio  ", "  General  "] },
    ];

    await caller.events.create({
      ...validInput,
      intakeSchema: intake,
    });

    const written = mockSet.mock.calls[0][0];
    expect(written.intakeSchema).toEqual([
      { id: "q1", type: "TEXT", label: "Symptoms", required: true },
      { id: "q2", type: "DROPDOWN", label: "Dept", required: false, options: ["Cardio", "General"] },
    ]);
  });

  it.each([
    [
      "more than 10 questions",
      {
        intakeSchema: Array.from({ length: 11 }, (_, i) => ({
          id: `q_${i}`,
          type: "TEXT",
          label: `Question ${i}`,
          required: false,
        })),
      },
    ],
    [
      "duplicate question IDs",
      {
        intakeSchema: [
          { id: "dup", type: "TEXT", label: "Question 1", required: false },
          { id: "dup", type: "TEXT", label: "Question 2", required: false },
        ],
      },
    ],
    [
      "blank question ID",
      {
        intakeSchema: [{ id: "   ", type: "TEXT", label: "Question", required: false }],
      },
    ],
    [
      "blank question label",
      {
        intakeSchema: [{ id: "q1", type: "TEXT", label: "   ", required: false }],
      },
    ],
    [
      "overlong question label (> 120 chars)",
      {
        intakeSchema: [{ id: "q1", type: "TEXT", label: "x".repeat(121), required: false }],
      },
    ],
    [
      "unsupported question type",
      {
        intakeSchema: [{ id: "q1", type: "CHECKBOX", label: "Are you ready?", required: false }],
      },
    ],
    [
      "dropdown with no options",
      {
        intakeSchema: [{ id: "q1", type: "DROPDOWN", label: "Pick one", required: false }],
      },
    ],
    [
      "dropdown with fewer than 2 options",
      {
        intakeSchema: [{ id: "q1", type: "DROPDOWN", label: "Pick one", required: false, options: ["Only One"] }],
      },
    ],
    [
      "dropdown with more than 10 options",
      {
        intakeSchema: [
          {
            id: "q1",
            type: "DROPDOWN",
            label: "Pick one",
            required: false,
            options: Array.from({ length: 11 }, (_, i) => `Option ${i + 1}`),
          },
        ],
      },
    ],
    [
      "dropdown with duplicate options",
      {
        intakeSchema: [
          { id: "q1", type: "DROPDOWN", label: "Pick one", required: false, options: ["Yes", "yes"] },
        ],
      },
    ],
    [
      "dropdown with blank option",
      {
        intakeSchema: [
          { id: "q1", type: "DROPDOWN", label: "Pick one", required: false, options: ["Valid Option", "   "] },
        ],
      },
    ],
    [
      "dropdown with overlong option (> 60 chars)",
      {
        intakeSchema: [
          { id: "q1", type: "DROPDOWN", label: "Pick one", required: false, options: ["Valid Option", "o".repeat(61)] },
        ],
      },
    ],
    [
      "text question with dropdown options provided",
      {
        intakeSchema: [
          { id: "q1", type: "TEXT", label: "Your name", required: false, options: ["Alice", "Bob"] },
        ],
      },
    ],
  ])("rejects invalid intake schema: %s", async (_label, override) => {
    const caller = createCaller("host-uid-1");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(caller.events.create({ ...validInput, ...(override as any) })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });
});
