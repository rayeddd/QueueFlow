import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("eventsRouter.create", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockGet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockUpdate: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockDoc: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockGetUser: any;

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
    mockGet = vi.fn();
    mockUpdate = vi.fn().mockResolvedValue(undefined);
    mockDoc = vi.fn((id?: string) => ({
      id: id || "new-event-123",
      set: mockSet,
      get: mockGet,
      update: mockUpdate,
    }));
    mockCollection = vi.fn(() => ({ doc: mockDoc }));
    mockGetUser = vi.fn(async (uid: string) => ({
      uid,
      email: "host@example.com",
      emailVerified: true,
      phoneNumber: "+15551234567",
      providerData: [{ providerId: "password" }],
    }));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: { collection: mockCollection },
      adminAuth: { getUser: mockGetUser },
    });
  });

  const createCaller = (
    uid: string | null,
    overrides?: Partial<AuthenticatedUser>
  ) =>
    appRouter.createCaller({
      user: uid
        ? {
            uid,
            email: "host@example.com",
            emailVerified: true,
            phoneNumber: "+15551234567",
            isAnonymous: false,
            ...overrides,
          }
        : null,
      req: new Request("http://localhost"),
    });

  it("rejects unauthenticated callers and writes nothing", async () => {
    const caller = createCaller(null);

    await expect(caller.events.create(validInput)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("rejects anonymous callers attempting to create events", async () => {
    const caller = createCaller("anon-user", { isAnonymous: true });

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Guest sessions cannot perform this action.",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("rejects callers with unverified email according to authoritative Admin Auth", async () => {
    mockGetUser.mockResolvedValueOnce({
      uid: "unverified-email-user",
      email: "host@example.com",
      emailVerified: false,
      phoneNumber: "+15551234567",
      providerData: [{ providerId: "password" }],
    });
    const caller = createCaller("unverified-email-user", { emailVerified: false });

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Email verification required. Please verify your email before proceeding.",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("rejects callers with unverified phone number according to authoritative Admin Auth", async () => {
    mockGetUser.mockResolvedValueOnce({
      uid: "unverified-phone-user",
      email: "host@example.com",
      emailVerified: true,
      phoneNumber: null,
      providerData: [{ providerId: "password" }],
    });
    const caller = createCaller("unverified-phone-user", { phoneNumber: undefined });

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("rejects creation if token claims phone/email verified but authoritative Admin Auth record is unverified (stale token)", async () => {
    // Client token presents verified claims:
    const caller = createCaller("stale-token-user", {
      emailVerified: true,
      phoneNumber: "+15551234567",
    });

    // Authoritative Admin record shows phone was unlinked:
    mockGetUser.mockResolvedValueOnce({
      uid: "stale-token-user",
      email: "host@example.com",
      emailVerified: true,
      phoneNumber: null,
      providerData: [{ providerId: "password" }],
    });

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
    });
    expect(mockSet).not.toHaveBeenCalled();

    // Authoritative Admin record shows email verification was revoked:
    mockGetUser.mockResolvedValueOnce({
      uid: "stale-token-user",
      email: "host@example.com",
      emailVerified: false,
      phoneNumber: "+15551234567",
      providerData: [{ providerId: "password" }],
    });

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Email verification required. Please verify your email before proceeding.",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("fails closed with INTERNAL_SERVER_ERROR when authoritative Admin Auth lookup fails", async () => {
    mockGetUser.mockRejectedValueOnce(new Error("Firebase Auth service unavailable"));
    const caller = createCaller("auth-failure-user");

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "An internal authorization error occurred while verifying host status.",
    });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("rejects callers whose authoritative record is anonymous", async () => {
    mockGetUser.mockResolvedValueOnce({
      uid: "authoritative-anon",
      email: "",
      emailVerified: false,
      phoneNumber: null,
      providerData: [],
    });
    const caller = createCaller("authoritative-anon");

    await expect(caller.events.create(validInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Guest sessions cannot perform this action.",
    });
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
    expect(written.ratingMetrics).toEqual({
      average: 0,
      count: 0,
      totalScore: 0,
    });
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
    expect(written.ratingMetrics).toEqual({
      average: 0,
      count: 0,
      totalScore: 0,
    });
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

  describe("Phase 6.2 Stage 1: Location Coordinates Validation & Persistence", () => {
    it("persists valid coordinates for LIVE_QUEUE events", async () => {
      const caller = createCaller("host-uid-coords-1");

      await caller.events.create({
        ...validInput,
        location: {
          placeName: "San Francisco Clinic",
          address: "100 Market St",
          lat: 37.7749,
          lng: -122.4194,
        },
      });

      expect(mockSet).toHaveBeenCalledTimes(1);
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "San Francisco Clinic",
        address: "100 Market St",
        lat: 37.7749,
        lng: -122.4194,
      });
    });

    it("persists valid coordinates for APPOINTMENT events", async () => {
      const caller = createCaller("host-uid-coords-2");

      await caller.events.create({
        ...validInput,
        mode: "APPOINTMENT",
        appointmentConfig: {
          operatingDays: [1, 2, 3, 4, 5],
          startTime: "09:00",
          endTime: "17:00",
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
          allowCancellation: true,
          allowRescheduling: true,
        },
        location: {
          placeName: "NYC Advising Center",
          address: "350 5th Ave",
          lat: 40.7484,
          lng: -73.9857,
        },
      });

      expect(mockSet).toHaveBeenCalledTimes(1);
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "NYC Advising Center",
        address: "350 5th Ave",
        lat: 40.7484,
        lng: -73.9857,
      });
    });

    it("accepts boundary coordinates (-90, -180 and 90, 180)", async () => {
      const caller = createCaller("host-uid-boundary");

      // Lower boundary
      await caller.events.create({
        ...validInput,
        location: {
          placeName: "South Pole",
          lat: -90,
          lng: -180,
        },
      });
      expect(mockSet.mock.calls[0][0].location).toEqual({
        placeName: "South Pole",
        lat: -90,
        lng: -180,
      });

      // Upper boundary
      await caller.events.create({
        ...validInput,
        location: {
          placeName: "North Pole",
          lat: 90,
          lng: 180,
        },
      });
      expect(mockSet.mock.calls[1][0].location).toEqual({
        placeName: "North Pole",
        lat: 90,
        lng: 180,
      });
    });

    it("accepts zero coordinates (0, 0 / Null Island)", async () => {
      const caller = createCaller("host-uid-zero");

      await caller.events.create({
        ...validInput,
        location: {
          placeName: "Gulf of Guinea",
          lat: 0,
          lng: 0,
        },
      });

      expect(mockSet).toHaveBeenCalledTimes(1);
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Gulf of Guinea",
        lat: 0,
        lng: 0,
      });
    });

    it("omits lat and lng when creating legacy events without coordinates", async () => {
      const caller = createCaller("host-uid-legacy");

      await caller.events.create({
        ...validInput,
        location: {
          placeName: "Legacy Community Hall",
          address: "456 Oak Lane",
        },
      });

      expect(mockSet).toHaveBeenCalledTimes(1);
      const written = mockSet.mock.calls[0][0];
      expect(written.location).toEqual({
        placeName: "Legacy Community Hall",
        address: "456 Oak Lane",
      });
      expect(written.location.lat).toBeUndefined();
      expect(written.location.lng).toBeUndefined();
    });

    it("rejects latitude greater than 90", async () => {
      const caller = createCaller("host-uid-inv-lat-1");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Lat",
            lat: 90.001,
            lng: 0,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects latitude less than -90", async () => {
      const caller = createCaller("host-uid-inv-lat-2");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Lat",
            lat: -90.1,
            lng: 0,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects longitude greater than 180", async () => {
      const caller = createCaller("host-uid-inv-lng-1");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Lng",
            lat: 0,
            lng: 180.001,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects longitude less than -180", async () => {
      const caller = createCaller("host-uid-inv-lng-2");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Lng",
            lat: 0,
            lng: -180.1,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects non-finite coordinate values (NaN, Infinity)", async () => {
      const caller = createCaller("host-uid-inv-finite");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Coordinates",
            lat: NaN,
            lng: 0,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Bad Coordinates",
            lat: 0,
            lng: Infinity,
          },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects when only latitude is supplied (missing longitude)", async () => {
      const caller = createCaller("host-uid-only-lat");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Missing Lng",
            lat: 37.7749,
          } as unknown as { placeName: string; lat: number; lng: number },
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Both latitude and longitude must be provided together, or neither"),
      });
      expect(mockSet).not.toHaveBeenCalled();
    });

    it("rejects when only longitude is supplied (missing latitude)", async () => {
      const caller = createCaller("host-uid-only-lng");

      await expect(
        caller.events.create({
          ...validInput,
          location: {
            placeName: "Missing Lat",
            lng: -122.4194,
          } as unknown as { placeName: string; lat: number; lng: number },
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Both latitude and longitude must be provided together, or neither"),
      });
      expect(mockSet).not.toHaveBeenCalled();
    });
  });

  describe("Task 5.5: Cloud Storage Cover Image Validation & Persistence", () => {
    it("persists valid coverImageUrl under host's storage directory in events.create", async () => {
      const caller = createCaller("host-uid-1");
      const coverUrl =
        "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fhost-uid-1%2Fbanner.jpg?alt=media";

      await caller.events.create({
        ...validInput,
        coverImageUrl: coverUrl,
      });

      expect(mockSet).toHaveBeenCalledTimes(1);
      const written = mockSet.mock.calls[0][0];
      expect(written.coverImageUrl).toBe(coverUrl);
    });

    it("rejects coverImageUrl pointing to another user's storage path with FORBIDDEN in events.create", async () => {
      const caller = createCaller("host-uid-1");
      const victimCoverUrl =
        "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fvictim-host-uid%2Fbanner.jpg?alt=media";

      await expect(
        caller.events.create({
          ...validInput,
          coverImageUrl: victimCoverUrl,
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Cannot reference an event image"),
      });
      expect(mockSet).not.toHaveBeenCalled();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Task 5.1: eventsRouter.getForEdit                                          */
  /* -------------------------------------------------------------------------- */
  describe("eventsRouter.getForEdit", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(caller.events.getForEdit({ eventId: "evt-123" })).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("throws NOT_FOUND when event does not exist", async () => {
      mockGet.mockResolvedValueOnce({ exists: false });
      const caller = createCaller("host-user-1");
      await expect(caller.events.getForEdit({ eventId: "nonexistent-evt" })).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Event not found",
      });
    });

    it("throws FORBIDDEN when authenticated caller is not the event host", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "different-host-uid",
          title: "Secret Event",
        }),
      });
      const caller = createCaller("impostor-user");
      await expect(caller.events.getForEdit({ eventId: "evt-123" })).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "You are not authorized to edit this event.",
      });
    });

    it("returns full event data when caller is authoritative host", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          hostDisplayName: "Dr. Host",
          title: "Dentistry Care",
          description: "General checkups",
          category: "CLINIC",
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          location: { placeName: "Dental Wing", address: "Room 101", lat: 23.8103, lng: 90.4125 },
          schedule: { timezone: "Asia/Dhaka", rules: [], exceptions: [] },
          defaultQueueConfig: { tokenPrefix: "D", defaultServiceTimeMins: 15 },
          intakeSchema: [{ id: "q1", type: "TEXT", label: "Patient Reason", required: true }],
          createdAt: { toDate: () => new Date("2026-10-01T10:00:00Z") },
          updatedAt: { toDate: () => new Date("2026-10-02T12:00:00Z") },
        }),
      });

      const caller = createCaller("host-user-1");
      const result = await caller.events.getForEdit({ eventId: "evt-123" });

      expect(result).toMatchObject({
        id: "evt-123",
        hostUserId: "host-user-1",
        hostDisplayName: "Dr. Host",
        title: "Dentistry Care",
        description: "General checkups",
        category: "CLINIC",
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        location: { placeName: "Dental Wing", address: "Room 101", lat: 23.8103, lng: 90.4125 },
        timezone: "Asia/Dhaka",
        defaultQueueConfig: { tokenPrefix: "D", defaultServiceTimeMins: 15 },
      });
      expect(result.intakeSchema).toHaveLength(1);
    });

    it("returns coverImageUrl when populated on the event document", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Existing Event",
          coverImageUrl:
            "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fhost-user-1%2Fbanner.jpg?alt=media",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
          status: "ACTIVE",
          location: { placeName: "Suite 101" },
          timezone: "UTC",
        }),
      });

      const caller = createCaller("host-user-1");
      const event = await caller.events.getForEdit({ eventId: "evt-123" });
      expect(event.coverImageUrl).toBe(
        "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fhost-user-1%2Fbanner.jpg?alt=media"
      );
      expect(event.ratingMetrics).toEqual({ average: 0, count: 0 });
    });

    it("returns normalized ratingMetrics on getForEdit without exposing totalScore", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-rated-edit",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Rated Event",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
          status: "ACTIVE",
          location: { placeName: "Main Hall" },
          timezone: "UTC",
          ratingMetrics: {
            average: 4.3333,
            count: 3,
            totalScore: 13,
          },
        }),
      });

      const caller = createCaller("host-user-1");
      const event = await caller.events.getForEdit({ eventId: "evt-rated-edit" });
      expect(event.ratingMetrics).toEqual({ average: 4.33, count: 3 });
      expect((event.ratingMetrics as unknown as Record<string, unknown>).totalScore).toBeUndefined();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Task 5.1: eventsRouter.update                                              */
  /* -------------------------------------------------------------------------- */
  describe("eventsRouter.update", () => {
    const validUpdateInput = {
      eventId: "evt-123",
      title: "Updated Event Title",
      description: "Updated description for the event.",
      category: "CLINIC" as const,
      location: {
        placeName: "Updated Place",
        address: "123 New Address",
        lat: 23.8103,
        lng: 90.4125,
      },
      timezone: "Asia/Dhaka",
      defaultServiceTimeMins: 12,
    };

    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(caller.events.update(validUpdateInput)).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("throws NOT_FOUND when event does not exist", async () => {
      mockGet.mockResolvedValueOnce({ exists: false });
      const caller = createCaller("host-user-1");
      await expect(caller.events.update(validUpdateInput)).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Event not found",
      });
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("throws FORBIDDEN when authenticated caller is not the event host", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "owner-uid-456",
          supportedModes: ["LIVE_QUEUE"],
        }),
      });
      const caller = createCaller("unauthorized-user");
      await expect(caller.events.update(validUpdateInput)).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "You are not authorized to edit this event.",
      });
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects invalid input validation (empty title, invalid timezone, unpaired coords)", async () => {
      const caller = createCaller("host-user-1");

      // Empty title
      await expect(
        caller.events.update({ ...validUpdateInput, title: "   " })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      // Invalid timezone
      await expect(
        caller.events.update({ ...validUpdateInput, timezone: "Invalid/TZ" })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      // Unpaired coords (lat without lng)
      await expect(
        caller.events.update({
          ...validUpdateInput,
          location: { placeName: "Venue", lat: 23.8 },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("successfully updates a Live Queue event and preserves immutable fields", async () => {
      const existingDocData = {
        hostUserId: "host-user-1",
        hostDisplayName: "Immutable Host Name",
        title: "Old Title",
        description: "Old Description",
        category: "OTHER",
        supportedModes: ["LIVE_QUEUE"],
        status: "ACTIVE",
        location: { placeName: "Old Place" },
        schedule: { type: "RECURRING", timezone: "UTC", rules: [], exceptions: [] },
        defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
        intakeSchema: [{ id: "q1", type: "TEXT", label: "Initial Question" }],
        createdAt: { toDate: () => new Date("2026-01-01T00:00:00Z") },
      };

      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => existingDocData,
      });

      const caller = createCaller("host-user-1");
      const res = await caller.events.update({
        eventId: "evt-123",
        title: "New Fresh Title",
        description: "New detailed description",
        category: "EDUCATION",
        location: {
          placeName: "New Campus Hall",
          address: "456 University Rd",
          lat: 23.7275,
          lng: 90.3892,
        },
        timezone: "Asia/Dhaka",
        defaultServiceTimeMins: 15,
      });

      expect(res).toEqual({ success: true, eventId: "evt-123" });
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "New Fresh Title",
          description: "New detailed description",
          category: "EDUCATION",
          location: {
            placeName: "New Campus Hall",
            address: "456 University Rd",
            lat: 23.7275,
            lng: 90.3892,
          },
          schedule: expect.objectContaining({
            type: "RECURRING",
            timezone: "Asia/Dhaka",
          }),
          defaultQueueConfig: {
            tokenPrefix: "A",
            startingSequence: 1,
            defaultServiceTimeMins: 15,
          },
          updatedAt: expect.anything(),
        })
      );
    });

    it("successfully updates an Appointment event with new operating schedule and appointment config", async () => {
      const existingDocData = {
        hostUserId: "host-user-1",
        hostDisplayName: "Dr. Specialist",
        title: "Specialist Clinic",
        description: "Old Appt Description",
        category: "CLINIC",
        supportedModes: ["APPOINTMENT"],
        status: "ACTIVE",
        location: { placeName: "Health Suite" },
        schedule: {
          type: "RECURRING",
          timezone: "America/New_York",
          rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "12:00" }],
          exceptions: [],
        },
        defaultApptConfig: {
          slotDurationMins: 30,
          capacityPerSlot: 1,
          advanceBookingDays: 7,
          allowCancellation: true,
          allowRescheduling: true,
        },
        intakeSchema: [],
      };

      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-appt-123",
        data: () => existingDocData,
      });

      const caller = createCaller("host-user-1");
      const res = await caller.events.update({
        eventId: "evt-appt-123",
        title: "Expanded Specialist Clinic",
        description: "Now open afternoons",
        category: "CLINIC",
        location: { placeName: "Health Suite Pavilion" },
        timezone: "America/New_York",
        appointmentConfig: {
          operatingDays: [1, 2, 3],
          startTime: "10:00",
          endTime: "16:00",
          slotDurationMins: 45,
          capacityPerSlot: 2,
          advanceBookingDays: 14,
          allowCancellation: false,
          allowRescheduling: true,
        },
      });

      expect(res).toEqual({ success: true, eventId: "evt-appt-123" });
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Expanded Specialist Clinic",
          schedule: expect.objectContaining({
            timezone: "America/New_York",
            rules: [
              { dayOfWeek: 1, startTime: "10:00", endTime: "16:00" },
              { dayOfWeek: 2, startTime: "10:00", endTime: "16:00" },
              { dayOfWeek: 3, startTime: "10:00", endTime: "16:00" },
            ],
          }),
          defaultApptConfig: {
            slotDurationMins: 45,
            capacityPerSlot: 2,
            advanceBookingDays: 14,
            allowCancellation: false,
            allowRescheduling: true,
          },
          updatedAt: expect.anything(),
        })
      );
    });

    it("updates coverImageUrl when pointing to caller's storage directory", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Existing Event",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
        }),
      });

      const caller = createCaller("host-user-1");
      const coverUrl =
        "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fhost-user-1%2Fnew-banner.jpg?alt=media";

      await caller.events.update({
        eventId: "evt-123",
        title: "Existing Event",
        description: "Updated description",
        category: "CLINIC",
        location: { placeName: "Updated Place" },
        timezone: "UTC",
        coverImageUrl: coverUrl,
      });

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          coverImageUrl: coverUrl,
        })
      );
    });

    it("rejects coverImageUrl update pointing to another host's directory with FORBIDDEN", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Existing Event",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
        }),
      });

      const caller = createCaller("host-user-1");
      const maliciousUrl =
        "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fother-host%2Fstolen.jpg?alt=media";

      await expect(
        caller.events.update({
          eventId: "evt-123",
          title: "Existing Event",
          description: "Updated description",
          category: "CLINIC",
          location: { placeName: "Updated Place" },
          timezone: "UTC",
          coverImageUrl: maliciousUrl,
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringContaining("Cannot reference an event image"),
      });
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("allows clearing coverImageUrl to null on update", async () => {
      mockGet.mockResolvedValueOnce({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Existing Event",
          coverImageUrl:
            "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Fhost-user-1%2Fold.jpg?alt=media",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
        }),
      });

      const caller = createCaller("host-user-1");

      await caller.events.update({
        eventId: "evt-123",
        title: "Existing Event",
        description: "Updated description",
        category: "CLINIC",
        location: { placeName: "Updated Place" },
        timezone: "UTC",
        coverImageUrl: null,
      });

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          coverImageUrl: null,
        })
      );
    });

    it("stores normalized youtubeVideoUrl on update and allows clearing to null", async () => {
      mockGet.mockResolvedValue({
        exists: true,
        id: "evt-123",
        data: () => ({
          hostUserId: "host-user-1",
          title: "Existing Event",
          supportedModes: ["LIVE_QUEUE"],
          intakeSchema: [],
        }),
      });

      const caller = createCaller("host-user-1");

      await caller.events.update({
        eventId: "evt-123",
        title: "Existing Event",
        description: "Updated description",
        category: "CLINIC",
        location: { placeName: "Updated Place" },
        timezone: "UTC",
        youtubeVideoUrl: "https://youtu.be/dQw4w9WgXcQ?si=share123",
      });

      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          youtubeVideoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        })
      );

      await caller.events.update({
        eventId: "evt-123",
        title: "Existing Event",
        description: "Updated description",
        category: "CLINIC",
        location: { placeName: "Updated Place" },
        timezone: "UTC",
        youtubeVideoUrl: "",
      });

      expect(mockUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          youtubeVideoUrl: null,
        })
      );
    });

    it("rejects invalid youtubeVideoUrl on create and update", async () => {
      const caller = createCaller("host-user-1");

      await expect(
        caller.events.create({
          hostDisplayName: "Downtown Clinic",
          title: "Walk-in Consultations",
          description: "General walk-in consultations.",
          category: "CLINIC" as const,
          location: { placeName: "Main Street Clinic" },
          timezone: "UTC",
          youtubeVideoUrl: "https://vimeo.com/123456",
        })
      ).rejects.toThrow();

      await expect(
        caller.events.update({
          eventId: "evt-123",
          title: "Existing Event",
          description: "Updated description",
          category: "CLINIC",
          location: { placeName: "Updated Place" },
          timezone: "UTC",
          youtubeVideoUrl: "javascript:alert(1)",
        })
      ).rejects.toThrow();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("normalizes valid youtubeVideoUrl and persists null when omitted on create", async () => {
      const caller = createCaller("host-user-1");

      await caller.events.create({
        hostDisplayName: "Downtown Clinic",
        title: "Walk-in with Video",
        description: "Walk-in consultations.",
        category: "CLINIC" as const,
        location: { placeName: "Main Street Clinic" },
        timezone: "UTC",
        youtubeVideoUrl: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      });

      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          youtubeVideoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        })
      );

      await caller.events.create({
        hostDisplayName: "Downtown Clinic",
        title: "Walk-in without Video",
        description: "Walk-in consultations.",
        category: "CLINIC" as const,
        location: { placeName: "Main Street Clinic" },
        timezone: "UTC",
      });

      expect(mockSet).toHaveBeenLastCalledWith(
        expect.objectContaining({
          youtubeVideoUrl: null,
        })
      );
    });
  });
});
