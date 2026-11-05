import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("commentsRouter (Phase 9.1 / REQ-02 / DEC-03)", () => {
  let db: FakeFirestore;

  const EVENT_ID = "evt_comments_1";
  const EVENT_PATH = `events/${EVENT_ID}`;
  const HOST_UID = "host_user_123";
  const REGISTERED_UID = "reg_user_456";
  const ANONYMOUS_UID = "anon_guest_789";

  const createCaller = (user: AuthenticatedUser | null) =>
    appRouter.createCaller({ user, req: new Request("http://localhost") });

  beforeEach(() => {
    db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: db,
    });

    // Seed test event
    db.seed(EVENT_PATH, {
      title: "Tech Conference 2026",
      hostUserId: HOST_UID,
      hostDisplayName: "TechOrg Host",
      status: "ACTIVE",
      category: "EVENT",
      supportedModes: ["LIVE_QUEUE"],
      createdAt: new Date("2026-10-01T10:00:00Z"),
    });

    // Seed registered user profile
    db.seed(`users/${REGISTERED_UID}`, {
      displayName: "Alice Developer",
      username: "alicedev",
      normalizedUsername: "alicedev",
      email: "alice@example.com",
    });

    // Seed host profile
    db.seed(`users/${HOST_UID}`, {
      displayName: "TechOrg Lead",
      username: "techorg",
      normalizedUsername: "techorg",
      email: "host@example.com",
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Authorization & Identity Guards (DEC-03)                                */
  /* -------------------------------------------------------------------------- */
  describe("comments.post Authorization", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const unauthedCaller = createCaller(null);

      await expect(
        unauthedCaller.comments.post({
          eventId: EVENT_ID,
          content: "Hello from guest",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects anonymous visitors with FORBIDDEN per DEC-03", async () => {
      const anonCaller = createCaller({
        uid: ANONYMOUS_UID,
        isAnonymous: true,
      });

      await expect(
        anonCaller.comments.post({
          eventId: EVENT_ID,
          content: "Anonymous comment attempt",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "A registered QueueFlow account is required to post comments.",
      });
    });

    it("allows registered non-anonymous users to post comments", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        email: "alice@example.com",
        isAnonymous: false,
      });

      const res = await regCaller.comments.post({
        eventId: EVENT_ID,
        content: "Looking forward to this event!",
      });

      expect(res).toBeDefined();
      expect(res.userId).toBe(REGISTERED_UID);
      expect(res.authorDisplayName).toBe("Alice Developer");
      expect(res.authorUsername).toBe("alicedev");
      expect(res.content).toBe("Looking forward to this event!");
      expect(res.isHost).toBe(false);

      // Verify persistence in FakeFirestore
      const comments = await db.collection(`events/${EVENT_ID}/comments`).get();
      expect(comments.docs).toHaveLength(1);
      const saved = comments.docs[0]?.data();
      expect(saved).toBeDefined();
      expect(saved?.content).toBe("Looking forward to this event!");
      expect(saved?.userId).toBe(REGISTERED_UID);
      expect(saved?.isHost).toBe(false);
    });

    it("allows registered event hosts to comment with isHost: true", async () => {
      const hostCaller = createCaller({
        uid: HOST_UID,
        email: "host@example.com",
        isAnonymous: false,
      });

      const res = await hostCaller.comments.post({
        eventId: EVENT_ID,
        content: "Welcome everyone! Registration starts at 9am.",
      });

      expect(res.userId).toBe(HOST_UID);
      expect(res.authorDisplayName).toBe("TechOrg Lead");
      expect(res.authorUsername).toBe("techorg");
      expect(res.isHost).toBe(true);
    });

    it("allows registered users with unverified email and no phone OTP to post comments (no unnecessary gating)", async () => {
      const unverifiedCaller = createCaller({
        uid: REGISTERED_UID,
        email: "unverified@example.com",
        emailVerified: false,
        phoneNumber: undefined,
        isAnonymous: false,
      });

      const res = await unverifiedCaller.comments.post({
        eventId: EVENT_ID,
        content: "Posting without email verification or phone OTP.",
      });

      expect(res).toBeDefined();
      expect(res.userId).toBe(REGISTERED_UID);
      expect(res.content).toBe("Posting without email verification or phone OTP.");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Validation & Boundary Enforcement                                       */
  /* -------------------------------------------------------------------------- */
  describe("comments.post Validation", () => {
    it("rejects non-existent event with NOT_FOUND", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        isAnonymous: false,
      });

      await expect(
        regCaller.comments.post({
          eventId: "non_existent_event_999",
          content: "Valid comment text",
        })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Event not found.",
      });
    });

    it("rejects empty comment string with BAD_REQUEST", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        isAnonymous: false,
      });

      await expect(
        regCaller.comments.post({
          eventId: EVENT_ID,
          content: "",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects whitespace-only comment with BAD_REQUEST", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        isAnonymous: false,
      });

      await expect(
        regCaller.comments.post({
          eventId: EVENT_ID,
          content: "    \n   \t  ",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects comment exceeding 500 characters with BAD_REQUEST", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        isAnonymous: false,
      });

      const oversized = "A".repeat(501);

      await expect(
        regCaller.comments.post({
          eventId: EVENT_ID,
          content: oversized,
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("accepts comment of exactly 500 characters", async () => {
      const regCaller = createCaller({
        uid: REGISTERED_UID,
        isAnonymous: false,
      });

      const exact500 = "B".repeat(500);

      const res = await regCaller.comments.post({
        eventId: EVENT_ID,
        content: exact500,
      });

      expect(res.content).toBe(exact500);
      expect(res.content.length).toBe(500);
    });

    it("falls back to safe QueueFlow User display name without leaking email or PII when user document does not exist", async () => {
      const userWithoutDoc = "user_no_doc_999";
      const caller = createCaller({
        uid: userWithoutDoc,
        email: "bob.smith@example.com",
        isAnonymous: false,
      });

      const res = await caller.comments.post({
        eventId: EVENT_ID,
        content: "Checking in without profile doc",
      });

      expect(res.userId).toBe(userWithoutDoc);
      expect(res.authorDisplayName).toBe("QueueFlow User");
      expect(res.authorDisplayName).not.toContain("bob");
      expect(res.authorDisplayName).not.toContain("@");
      expect(res.authorUsername).toBeNull();

      // Ensure no private profile fields or auth metadata are exposed
      const untyped = res as unknown as Record<string, unknown>;
      expect(untyped.email).toBeUndefined();
      expect(untyped.phoneNumber).toBeUndefined();
      expect(untyped.token).toBeUndefined();
      expect(untyped.firebase).toBeUndefined();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Public Listing & Ordering (comments.list)                               */
  /* -------------------------------------------------------------------------- */
  describe("comments.list", () => {
    beforeEach(() => {
      // Seed comments directly into FakeFirestore
      db.seed(`events/${EVENT_ID}/comments/c1`, {
        eventId: EVENT_ID,
        userId: "user_a",
        authorDisplayName: "Attendee Alpha",
        authorUsername: "alpha",
        content: "First comment",
        createdAt: new Date("2026-10-10T10:00:00Z"),
      });

      db.seed(`events/${EVENT_ID}/comments/c2`, {
        eventId: EVENT_ID,
        userId: HOST_UID,
        authorDisplayName: "TechOrg Lead",
        authorUsername: "techorg",
        content: "Host response",
        isHost: true,
        createdAt: new Date("2026-10-10T10:05:00Z"),
      });

      db.seed(`events/${EVENT_ID}/comments/c3`, {
        eventId: EVENT_ID,
        userId: "user_b",
        authorDisplayName: "Attendee Beta",
        authorUsername: null,
        content: "Second question",
        createdAt: new Date("2026-10-10T10:10:00Z"),
      });
    });

    it("allows public unauthenticated visitors to read comments", async () => {
      const publicCaller = createCaller(null);

      const res = await publicCaller.comments.list({ eventId: EVENT_ID });
      expect(res.comments).toHaveLength(3);
      expect(res.comments[0].content).toBe("First comment");
      expect(res.comments[0].authorDisplayName).toBe("Attendee Alpha");
      expect(res.comments[0].isHost).toBe(false);

      expect(res.comments[1].content).toBe("Host response");
      expect(res.comments[1].isHost).toBe(true);

      expect(res.comments[2].content).toBe("Second question");
      expect(res.comments[2].isHost).toBe(false);

      // Verify no PII (email, phone, tokens) is leaked in public comment listings
      for (const c of res.comments) {
        const untyped = c as unknown as Record<string, unknown>;
        expect(untyped.email).toBeUndefined();
        expect(untyped.phoneNumber).toBeUndefined();
        expect(untyped.token).toBeUndefined();
        expect(untyped.firebase).toBeUndefined();
      }
    });

    it("allows anonymous visitors to read comments (DEC-03)", async () => {
      const anonCaller = createCaller({
        uid: ANONYMOUS_UID,
        isAnonymous: true,
      });

      const res = await anonCaller.comments.list({ eventId: EVENT_ID });
      expect(res.comments).toHaveLength(3);
    });

    it("rejects non-existent event with NOT_FOUND on list query", async () => {
      const publicCaller = createCaller(null);

      await expect(
        publicCaller.comments.list({ eventId: "missing_event_404" })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Event not found.",
      });
    });

    it("respects the limit parameter", async () => {
      const publicCaller = createCaller(null);

      const res = await publicCaller.comments.list({
        eventId: EVENT_ID,
        limit: 2,
      });

      expect(res.comments).toHaveLength(2);
      expect(res.comments[0].id).toBe("c1");
      expect(res.comments[1].id).toBe("c2");
    });
  });
});
