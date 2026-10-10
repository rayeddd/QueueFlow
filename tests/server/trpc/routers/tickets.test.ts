import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("ticketsRouter.joinQueue", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockGet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockUpdate: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockRunTransaction: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockWhere: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockLimit: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockGet = vi.fn();
    mockSet = vi.fn();
    mockUpdate = vi.fn();

    mockLimit = vi.fn().mockReturnValue({ get: mockGet });
    const mockQueryObj = {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      where: (...args: any[]) => mockQueryObj,
      limit: mockLimit,
      get: mockGet
    };
    mockWhere = vi.fn(() => mockQueryObj);

    // We need both mockCollection and mockDoc to return circular/chainable references
    const mockDocObj = {
      id: "new-ticket-123",
      get: mockGet,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      collection: (...args: any[]) => mockCollectionObj
    };

    const mockCollectionObj = {
      doc: vi.fn(() => mockDocObj),
      where: mockWhere,
      limit: mockLimit,
      get: mockGet,
      add: vi.fn()
    };


    mockCollection = vi.fn(() => mockCollectionObj);

    mockRunTransaction = vi.fn(async (callback) => {
      return await callback({
        get: mockGet,
        set: mockSet,
        update: mockUpdate,
      });
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: {
        runTransaction: mockRunTransaction,
        collection: mockCollection,
      },
    });
  });

  const createCaller = (uid: string) => {
    return appRouter.createCaller({
      user: { uid },
      req: new Request("http://localhost"),
    });
  };

  it("should successfully create a ticket", async () => {
    const caller = createCaller("test-user-1");

    // Event doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        schedule: { timezone: "UTC" },
      }),
    });

    // Session doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "ACTIVE",
        queueState: { nextSequence: 1, activeWaitingCount: 0 },
        effectiveQueueConfig: { tokenPrefix: "A" }
      }),
    });

    // Existing tickets query (empty)
    mockGet.mockResolvedValueOnce({
      empty: true,
    });



    const result = await caller.tickets.joinQueue({
      eventId: "event-1",
      name: "John Doe",
    });

    expect(result.ticketId).toBe("new-ticket-123");
    expect(result.displayToken).toBe("A1");
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ id: "new-ticket-123" }),
      expect.objectContaining({
        type: "LIVE_QUEUE",
        status: "WAITING",
        attendee: expect.objectContaining({ name: "John Doe", userId: "test-user-1" })
      })
    );
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("should reject if event does not support LIVE_QUEUE", async () => {
    const caller = createCaller("test-user-1");

    // Event doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
      }),
    });

    await expect(caller.tickets.joinQueue({ eventId: "event-1", name: "John" }))
      .rejects.toThrowError("Event does not support live queues");
  });

  it("should reject if already in queue", async () => {
    const caller = createCaller("test-user-1");

    // Event doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        schedule: { timezone: "UTC" },
      }),
    });

    // Session doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        status: "ACTIVE",
      }),
    });

    // Existing tickets query (not empty)
    mockGet.mockResolvedValueOnce({
      empty: false,
    });

    await expect(caller.tickets.joinQueue({ eventId: "event-1", name: "John" }))
      .rejects.toThrowError("You are already waiting in this queue");
  });
});
