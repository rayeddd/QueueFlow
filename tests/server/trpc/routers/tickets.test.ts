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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const createCaller = (uid: string, authHostFn?: any) => {
    return appRouter.createCaller({
      user: { uid },
      req: new Request("http://localhost"),
      _authorizeEventHost: authHostFn,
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

describe("ticketsRouter.callNext", () => {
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockOrderBy: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockGet = vi.fn();
    mockSet = vi.fn();
    mockUpdate = vi.fn();

    mockLimit = vi.fn().mockReturnValue({ get: mockGet });
    const mockQueryObj = {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      where: (...args: any[]) => mockQueryObj,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      orderBy: (...args: any[]) => mockQueryObj,
      limit: mockLimit,
      get: mockGet
    };
    mockWhere = vi.fn(() => mockQueryObj);
    mockOrderBy = vi.fn(() => mockQueryObj);

    const mockDocObj = {
      id: "ticket-doc-123",
      ref: "ticket-ref-123",
      get: mockGet,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      collection: (...args: any[]) => mockCollectionObj
    };

    const mockCollectionObj = {
      doc: vi.fn(() => mockDocObj),
      where: mockWhere,
      orderBy: mockOrderBy,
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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const createCaller = (uid: string, authHostFn?: any) => {
    return appRouter.createCaller({
      user: { uid },
      req: new Request("http://localhost"),
      _authorizeEventHost: authHostFn,
    });
  };

  it("should successfully advance queue", async () => {
    const authFn = vi.fn().mockResolvedValue(undefined);
    const caller = createCaller("host-user-1", authFn);

    // 1. Event doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE", supportedModes: ["LIVE_QUEUE"], schedule: { timezone: "UTC" } }),
    });

    // 2. Session doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE", queueState: { nextSequence: 2, currentlyServingSequence: 0, activeWaitingCount: 1 } }),
    });

    // 3. Tickets query (next ticket)
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: "ticket-1",
          ref: "ticket-ref-1",
          data: () => ({
            queueData: { tokenSequence: 1, displayToken: "A1" }
          })
        }
      ]
    });

    const result = await caller.tickets.callNext({ eventId: "event-1" });

    expect(authFn).toHaveBeenCalledWith("event-1", "host-user-1");
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(result.ticketId).toBe("ticket-1");
    expect(result.displayToken).toBe("A1");
  });

  it("should reject unauthorized host", async () => {
    const authFn = vi.fn().mockRejectedValue(new Error("Not host"));
    const caller = createCaller("random-user-1", authFn);

    await expect(caller.tickets.callNext({ eventId: "event-1" }))
      .rejects.toThrowError("An internal authorization error occurred");
  });

  it("should reject if queue empty", async () => {
    const authFn = vi.fn().mockResolvedValue(undefined);
    const caller = createCaller("host-user-1", authFn);

    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE", supportedModes: ["LIVE_QUEUE"], schedule: { timezone: "UTC" } }),
    });
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE" }),
    });
    // empty queue
    mockGet.mockResolvedValueOnce({
      empty: true,
    });

    await expect(caller.tickets.callNext({ eventId: "event-1" }))
      .rejects.toThrowError("The queue is currently empty.");
  });
});

describe("ticketsRouter.getWaitPosition", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockGet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockGet = vi.fn();
    const mockQueryObj = {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      where: (...args: any[]) => mockQueryObj,
      count: () => mockQueryObj,
      get: mockGet,
    };

    const mockDocObj = {
      get: mockGet,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
      collection: (...args: any[]) => mockCollectionObj,
    };

    const mockCollectionObj = {
      doc: vi.fn(() => mockDocObj),
      where: vi.fn(() => mockQueryObj),
      get: mockGet,
    };

    mockCollection = vi.fn(() => mockCollectionObj);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: {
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

  it("should successfully return people ahead", async () => {
    const caller = createCaller("test-user-1");

    // 1. Ticket doc
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        attendee: { userId: "test-user-1" },
        status: "WAITING",
        sessionId: "sess-1",
        queueData: { tokenSequence: 10 },
      }),
    });

    // 2. Count query
    mockGet.mockResolvedValueOnce({
      data: () => ({ count: 4 }),
    });

    const result = await caller.tickets.getWaitPosition({ eventId: "event-1", ticketId: "ticket-1" });
    expect(result.peopleAhead).toBe(4);
  });

  it("should return 0 if ticket is not WAITING", async () => {
    const caller = createCaller("test-user-1");

    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        attendee: { userId: "test-user-1" },
        status: "CALLED",
        sessionId: "sess-1",
        queueData: { tokenSequence: 10 },
      }),
    });

    const result = await caller.tickets.getWaitPosition({ eventId: "event-1", ticketId: "ticket-1" });
    expect(result.peopleAhead).toBe(0);
  });

  it("should reject unauthorized user", async () => {
    const caller = createCaller("test-user-2");

    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        attendee: { userId: "test-user-1" },
        status: "WAITING",
      }),
    });

    await expect(caller.tickets.getWaitPosition({ eventId: "event-1", ticketId: "ticket-1" }))
      .rejects.toThrowError("Not authorized to view this ticket");
  });

  it("should reject if ticket missing", async () => {
    const caller = createCaller("test-user-1");

    mockGet.mockResolvedValueOnce({
      exists: false,
    });

    await expect(caller.tickets.getWaitPosition({ eventId: "event-1", ticketId: "ticket-1" }))
      .rejects.toThrowError("Ticket not found");
  });
});
