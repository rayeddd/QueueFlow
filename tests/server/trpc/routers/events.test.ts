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
});
