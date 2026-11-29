import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { _resetAllRateLimitsForTesting, RATE_LIMIT_POLICIES } from "@/server/rate-limit";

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
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.ticketsJoin.namespace);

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
  const createCaller = (uid: string, authHostFn?: any, options?: { ip?: string; isAnonymous?: boolean }) => {
    return appRouter.createCaller({
      user: { uid, isAnonymous: options?.isAnonymous },
      req: new Request("http://localhost", {
        headers: options?.ip ? { "x-vercel-forwarded-for": options.ip } : undefined,
      }),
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

  it("AUD-15b: trims attendee name and phone, rejects whitespace-only names, and preserves optional phone semantics", async () => {
    const caller = createCaller("test-user-trim");

    // Whitespace-only name is rejected before touching Firestore
    await expect(
      caller.tickets.joinQueue({ eventId: "event-1", name: "   " })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mockRunTransaction).not.toHaveBeenCalled();

    // Valid name/phone with outer whitespace are persisted trimmed
    mockGet
      .mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
        }),
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          queueState: { nextSequence: 1, activeWaitingCount: 0 },
          effectiveQueueConfig: { tokenPrefix: "A" },
        }),
      })
      .mockResolvedValueOnce({ empty: true });

    await caller.tickets.joinQueue({
      eventId: "event-1",
      name: "  Ada  ",
      phone: "  +1 555-0100  ",
    });

    expect(mockSet).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        attendee: {
          userId: "test-user-trim",
          name: "Ada",
          phone: "+1 555-0100",
        },
      })
    );

    // Whitespace-only phone normalizes to null cleanly
    mockGet
      .mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
        }),
      })
      .mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          queueState: { nextSequence: 2, activeWaitingCount: 1 },
          effectiveQueueConfig: { tokenPrefix: "A" },
        }),
      })
      .mockResolvedValueOnce({ empty: true });

    await caller.tickets.joinQueue({
      eventId: "event-2",
      name: "Grace",
      phone: "   ",
    });

    expect(mockSet).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        attendee: {
          userId: "test-user-trim",
          name: "Grace",
          phone: null,
        },
      })
    );
  });

  it("AUD-12a: throttles abusive UID bursts (including anonymous guests) without blocking shared-NAT classmates", async () => {
    vi.stubEnv("VERCEL", "1");
    const sharedNatIp = "198.51.100.42";
    const noisyAnon = createCaller("anon-noisy-uid", undefined, {
      ip: sharedNatIp,
      isAnonymous: true,
    });

    // User can retry failed requests or join up to uidLimit (15) cleanly
    for (let i = 0; i < RATE_LIMIT_POLICIES.ticketsJoin.uidLimit; i++) {
      mockGet.mockResolvedValueOnce({ exists: false });
      await expect(
        noisyAnon.tickets.joinQueue({ eventId: `missing-${i}`, name: "Guest" })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }

    // 16th call for same anonymous UID triggers TOO_MANY_REQUESTS
    await expect(
      noisyAnon.tickets.joinQueue({ eventId: "event-1", name: "Guest" })
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    // Even after 5 blocked retries from noisy UID, distinct classmates behind the same university NAT IP
    // can still join without hitting an aggressive low IP cap
    for (let extra = 0; extra < 5; extra++) {
      await expect(
        noisyAnon.tickets.joinQueue({ eventId: "event-1", name: "Guest" })
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    }

    const peerCount = RATE_LIMIT_POLICIES.ticketsJoin.ipLimit - RATE_LIMIT_POLICIES.ticketsJoin.uidLimit;
    for (let u = 0; u < peerCount; u++) {
      const classmate = createCaller(`classmate-uid-${u}`, undefined, {
        ip: sharedNatIp,
        isAnonymous: u % 2 === 0,
      });
      mockGet.mockResolvedValueOnce({ exists: false });
      await expect(
        classmate.tickets.joinQueue({ eventId: "event-1", name: "Student" })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }

    // Only after full shared ipLimit (120) is reached is a brand-new UID on that IP throttled
    const overflowPeer = createCaller("classmate-overflow", undefined, { ip: sharedNatIp });
    await expect(
      overflowPeer.tickets.joinQueue({ eventId: "event-1", name: "Student" })
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    // Without Vercel/trusted proxy (IP === "unknown"), >120 distinct authenticated UIDs still never starve one another
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.ticketsJoin.namespace);
    for (let u = 0; u < RATE_LIMIT_POLICIES.ticketsJoin.ipLimit + 10; u++) {
      const caller = createCaller(`docker-uid-${u}`, undefined, { isAnonymous: u % 2 === 0 });
      mockGet.mockResolvedValueOnce({ exists: false });
      await expect(
        caller.tickets.joinQueue({ eventId: "event-1", name: "Guest" })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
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

  describe("Phase 5.3 Stage 2: Intake Response Validation & Persistence", () => {
    const intakeSchema = [
      {
        id: "q_reason",
        type: "TEXT" as const,
        label: "Reason for Visit",
        required: true,
      },
      {
        id: "q_notes",
        type: "TEXT" as const,
        label: "Additional Notes",
        required: false,
      },
      {
        id: "q_urgency",
        type: "DROPDOWN" as const,
        label: "Urgency Level",
        required: true,
        options: ["Low", "Medium", "High"],
      },
    ];

    it("accepts omitted responses for legacy events with no intakeSchema", async () => {
      const caller = createCaller("test-user-legacy");

      // Event doc without intakeSchema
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
        }),
      });

      // Existing tickets query (empty)
      mockGet.mockResolvedValueOnce({ empty: true });

      const result = await caller.tickets.joinQueue({
        eventId: "event-legacy",
        name: "Legacy Attendee",
      });

      expect(result.ticketId).toBe("new-ticket-123");
      expect(mockSet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          intakeResponses: [],
        })
      );
    });

    it("rejects non-empty responses for legacy events with no intakeSchema", async () => {
      const caller = createCaller("test-user-legacy-fail");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-legacy",
          name: "Attacker",
          intakeResponses: [{ questionId: "nonexistent", answer: "Sneaky" }],
        })
      ).rejects.toThrowError(/Unknown question ID: "nonexistent"/);

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("validates and persists authoritative answer snapshots for valid required, optional, and dropdown responses", async () => {
      const caller = createCaller("test-user-valid");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          queueState: { nextSequence: 5, activeWaitingCount: 2 },
        }),
      });

      mockGet.mockResolvedValueOnce({ empty: true });

      const result = await caller.tickets.joinQueue({
        eventId: "event-1",
        name: "Valid Attendee",
        intakeResponses: [
          { questionId: "q_reason", answer: "  Annual Checkup  " },
          { questionId: "q_notes", answer: "First time at this clinic" },
          { questionId: "q_urgency", answer: "Medium" },
        ],
      });

      expect(result.ticketId).toBe("new-ticket-123");
      expect(mockSet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          intakeResponses: [
            {
              questionId: "q_reason",
              questionLabel: "Reason for Visit",
              type: "TEXT",
              answer: "Annual Checkup",
            },
            {
              questionId: "q_notes",
              questionLabel: "Additional Notes",
              type: "TEXT",
              answer: "First time at this clinic",
            },
            {
              questionId: "q_urgency",
              questionLabel: "Urgency Level",
              type: "DROPDOWN",
              answer: "Medium",
              options: ["Low", "Medium", "High"],
            },
          ],
        })
      );
    });

    it("omits empty/whitespace-only optional responses from the snapshot", async () => {
      const caller = createCaller("test-user-opt");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          queueState: { nextSequence: 1, activeWaitingCount: 0 },
        }),
      });

      mockGet.mockResolvedValueOnce({ empty: true });

      await caller.tickets.joinQueue({
        eventId: "event-1",
        name: "Optional Attendee",
        intakeResponses: [
          { questionId: "q_reason", answer: "Need assistance" },
          { questionId: "q_notes", answer: "   " }, // Blank optional
          { questionId: "q_urgency", answer: "Low" },
        ],
      });

      expect(mockSet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          intakeResponses: [
            {
              questionId: "q_reason",
              questionLabel: "Reason for Visit",
              type: "TEXT",
              answer: "Need assistance",
            },
            {
              questionId: "q_urgency",
              questionLabel: "Urgency Level",
              type: "DROPDOWN",
              answer: "Low",
              options: ["Low", "Medium", "High"],
            },
          ],
        })
      );
    });

    it("rejects missing required answer and leaves queue state untouched", async () => {
      const caller = createCaller("test-user-missing");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Missing Attendee",
          intakeResponses: [{ questionId: "q_urgency", answer: "Low" }],
        })
      ).rejects.toThrowError(/Answer is required for question: "Reason for Visit"/);

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects whitespace-only required answer and leaves queue state untouched", async () => {
      const caller = createCaller("test-user-whitespace");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Whitespace Attendee",
          intakeResponses: [
            { questionId: "q_reason", answer: "    \t\n  " },
            { questionId: "q_urgency", answer: "Low" },
          ],
        })
      ).rejects.toThrowError(/Answer is required for question: "Reason for Visit"/);

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects unknown question ID and leaves queue state untouched", async () => {
      const caller = createCaller("test-user-unknown");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Unknown Attendee",
          intakeResponses: [
            { questionId: "q_reason", answer: "Checkup" },
            { questionId: "q_urgency", answer: "Low" },
            { questionId: "q_forged_question", answer: "Hacked" },
          ],
        })
      ).rejects.toThrowError(/Unknown question ID: "q_forged_question"/);

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects duplicate response IDs and leaves queue state untouched", async () => {
      const caller = createCaller("test-user-duplicate");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Duplicate Attendee",
          intakeResponses: [
            { questionId: "q_reason", answer: "Answer 1" },
            { questionId: "q_reason", answer: "Answer 2" },
            { questionId: "q_urgency", answer: "Low" },
          ],
        })
      ).rejects.toThrow();

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects invalid dropdown option and leaves queue state untouched", async () => {
      const caller = createCaller("test-user-invalid-dropdown");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Invalid Option Attendee",
          intakeResponses: [
            { questionId: "q_reason", answer: "Checkup" },
            { questionId: "q_urgency", answer: "UltraExtreme" }, // Not in Low, Medium, High
          ],
        })
      ).rejects.toThrowError(/Invalid option "UltraExtreme" selected for question: "Urgency Level"/);

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects text answer over 500 characters", async () => {
      const caller = createCaller("test-user-long");

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Long Attendee",
          intakeResponses: [
            { questionId: "q_reason", answer: "A".repeat(501) },
            { questionId: "q_urgency", answer: "Low" },
          ],
        })
      ).rejects.toThrow();

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("rejects malformed response structure or wrong answer type", async () => {
      const caller = createCaller("test-user-malformed");

      await expect(
        caller.tickets.joinQueue({
          eventId: "event-1",
          name: "Malformed Attendee",
          intakeResponses: [{ questionId: "q_reason", answer: 12345 as unknown as string }],
        })
      ).rejects.toThrow();

      expect(mockSet).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("ignores forged client-supplied question labels or types and uses server authoritative definitions", async () => {
      const caller = createCaller("test-user-forged-meta");

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          supportedModes: ["LIVE_QUEUE"],
          schedule: { timezone: "UTC" },
          intakeSchema,
        }),
      });

      mockGet.mockResolvedValueOnce({
        exists: true,
        data: () => ({
          status: "ACTIVE",
          queueState: { nextSequence: 1, activeWaitingCount: 0 },
        }),
      });

      mockGet.mockResolvedValueOnce({ empty: true });

      await caller.tickets.joinQueue({
        eventId: "event-1",
        name: "Forged Meta Attendee",
        intakeResponses: [
          {
            questionId: "q_reason",
            answer: "Checkup",
            questionLabel: "Forged Label",
            type: "DROPDOWN",
            options: ["Forged Option"],
          } as unknown as { questionId: string; answer: string },
          { questionId: "q_urgency", answer: "High" },
        ],
      });

      expect(mockSet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          intakeResponses: [
            {
              questionId: "q_reason",
              questionLabel: "Reason for Visit", // Authoritative server label
              type: "TEXT", // Authoritative server type
              answer: "Checkup",
            },
            {
              questionId: "q_urgency",
              questionLabel: "Urgency Level",
              type: "DROPDOWN",
              answer: "High",
              options: ["Low", "Medium", "High"],
            },
          ],
        })
      );
    });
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
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.ticketsJoin.namespace);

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
  const createCaller = (uid: string, authHostFn?: any, options?: { ip?: string; isAnonymous?: boolean }) => {
    return appRouter.createCaller({
      user: { uid, isAnonymous: options?.isAnonymous },
      req: new Request("http://localhost", {
        headers: options?.ip ? { "x-vercel-forwarded-for": options.ip } : undefined,
      }),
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

    // 3. Active CALLED ticket check (none)
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });

    // 4. Tickets query (next ticket)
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

  it("should reject if a ticket is already currently called", async () => {
    const authFn = vi.fn().mockResolvedValue(undefined);
    const caller = createCaller("host-user-1", authFn);

    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE", supportedModes: ["LIVE_QUEUE"], schedule: { timezone: "UTC" } }),
    });
    mockGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ status: "ACTIVE", queueState: { currentlyServingSequence: 1 } }),
    });
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: "called-1", data: () => ({ status: "CALLED" }) }],
    });

    await expect(caller.tickets.callNext({ eventId: "event-1" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(mockUpdate).not.toHaveBeenCalled();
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
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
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
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting(RATE_LIMIT_POLICIES.ticketsJoin.namespace);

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
