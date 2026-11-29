import { describe, it, expect, beforeEach, vi } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

const mockDispatchAnnouncementPush = vi.fn().mockResolvedValue(undefined);

vi.mock("@/server/notifications/dispatcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/notifications/dispatcher")>();
  return {
    ...actual,
    dispatchAnnouncementPush: (...args: unknown[]) => mockDispatchAnnouncementPush(...args),
  };
});

let db: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: () => ({
    adminFirestore: db,
    adminAuth: {},
  }),
}));

const HOST_UID = "host_tech_123";
const OTHER_USER_UID = "reg_user_456";
const ANON_UID = "anon_user_789";
const EVENT_ID = "evt_announcement_test";

function createCaller(user: AuthenticatedUser | null) {
  return appRouter.createCaller({
    user,
    req: new Request("http://localhost:3000/api/trpc"),
  });
}

describe("announcementsRouter (Phase 9.2 / REQ-03)", () => {
  beforeEach(() => {
    db = new FakeFirestore();

    // Seed the test event
    db.seed(`events/${EVENT_ID}`, {
      title: "Tech Innovation Summit",
      hostUserId: HOST_UID,
      status: "ACTIVE",
      createdAt: new Date().toISOString(),
    });

    // Seed host profile
    db.seed(`users/${HOST_UID}`, {
      displayName: "Summit Organizer",
      username: "summit_org",
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 1. announcements.post (Host Broadcast)                                    */
  /* -------------------------------------------------------------------------- */
  describe("announcements.post", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.announcements.post({
          eventId: EVENT_ID,
          content: "Welcome everyone!",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects non-host callers with FORBIDDEN", async () => {
      const nonHostCaller = createCaller({
        uid: OTHER_USER_UID,
        isAnonymous: false,
      });

      await expect(
        nonHostCaller.announcements.post({
          eventId: EVENT_ID,
          content: "Impersonated announcement attempt",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Only the event host can publish announcements.",
      });
    });

    it("allows the verified event host to publish an announcement", async () => {
      const hostCaller = createCaller({
        uid: HOST_UID,
        isAnonymous: false,
      });

      const res = await hostCaller.announcements.post({
        eventId: EVENT_ID,
        content: "Keynote presentation begins in 15 minutes in Hall A.",
      });

      expect(res).toBeDefined();
      expect(res.id).toBeDefined();
      expect(res.authorId).toBe(HOST_UID);
      expect(res.authorDisplayName).toBe("Summit Organizer");
      expect(res.content).toBe("Keynote presentation begins in 15 minutes in Hall A.");
      expect(res.metrics.likeCount).toBe(0);
      expect(res.metrics.dislikeCount).toBe(0);

      // Verify persistence in FakeFirestore
      const stored = await db.collection(`events/${EVENT_ID}/announcements`).doc(res.id).get();
      expect(stored.exists).toBe(true);
      const storedData = stored.data() as { content: string; metrics: { likeCount: number } } | undefined;
      expect(storedData?.content).toBe("Keynote presentation begins in 15 minutes in Hall A.");
      expect(storedData?.metrics.likeCount).toBe(0);
    });

    it("AUD-10: awaits announcement push dispatch before returning and remains non-fatal on push error", async () => {
      const hostCaller = createCaller({
        uid: HOST_UID,
        isAnonymous: false,
      });

      let resolvePush!: () => void;
      let pushCompleted = false;
      mockDispatchAnnouncementPush.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolvePush = () => {
              pushCompleted = true;
              resolve();
            };
          })
      );

      const postPromise = hostCaller.announcements.post({
        eventId: EVENT_ID,
        content: "Session moving to Main Stage.",
      });

      // Resolve after a tick and ensure post waits for push dispatch
      await new Promise((r) => setTimeout(r, 15));
      expect(pushCompleted).toBe(false);
      resolvePush();

      const posted = await postPromise;
      expect(pushCompleted).toBe(true);
      expect(posted.id).toBeDefined();
      expect(mockDispatchAnnouncementPush).toHaveBeenCalledWith(
        EVENT_ID,
        "Tech Innovation Summit",
        expect.objectContaining({
          id: posted.id,
          content: "Session moving to Main Stage.",
          authorId: HOST_UID,
        })
      );

      // Push failure must not fail the mutation response
      mockDispatchAnnouncementPush.mockRejectedValueOnce(new Error("FCM unavailable"));
      const resilient = await hostCaller.announcements.post({
        eventId: EVENT_ID,
        content: "Second update still persists even if push fails.",
      });
      expect(resilient.content).toBe("Second update still persists even if push fails.");
    });

    it("rejects empty or whitespace-only announcement content", async () => {
      const hostCaller = createCaller({
        uid: HOST_UID,
        isAnonymous: false,
      });

      await expect(
        hostCaller.announcements.post({
          eventId: EVENT_ID,
          content: "    ",
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects announcement content exceeding 1000 characters", async () => {
      const hostCaller = createCaller({
        uid: HOST_UID,
        isAnonymous: false,
      });

      await expect(
        hostCaller.announcements.post({
          eventId: EVENT_ID,
          content: "X".repeat(1001),
        })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. announcements.react (Like / Dislike Reaction Lifecycle)                */
  /* -------------------------------------------------------------------------- */
  describe("announcements.react", () => {
    let announcementId: string;

    beforeEach(async () => {
      // Seed an announcement
      announcementId = "ann_001";
      db.seed(`events/${EVENT_ID}/announcements/${announcementId}`, {
        eventId: EVENT_ID,
        authorId: HOST_UID,
        authorDisplayName: "Summit Organizer",
        content: "Workshop session doors are now open.",
        metrics: {
          likeCount: 0,
          dislikeCount: 0,
        },
        createdAt: new Date().toISOString(),
      });
    });

    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.announcements.react({
          eventId: EVENT_ID,
          announcementId,
          type: "LIKE",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects anonymous visitors with FORBIDDEN per DEC-03", async () => {
      const anonCaller = createCaller({
        uid: ANON_UID,
        isAnonymous: true,
      });

      await expect(
        anonCaller.announcements.react({
          eventId: EVENT_ID,
          announcementId,
          type: "LIKE",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "A registered QueueFlow account is required to post comments.",
      });
    });

    it("allows registered user to LIKE an announcement (first reaction)", async () => {
      const regCaller = createCaller({
        uid: OTHER_USER_UID,
        isAnonymous: false,
      });

      const res = await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      expect(res.userReaction).toBe("LIKE");
      expect(res.metrics.likeCount).toBe(1);
      expect(res.metrics.dislikeCount).toBe(0);

      // Verify stored reaction doc
      const reactionDoc = await db
        .collection(`events/${EVENT_ID}/announcements/${announcementId}/reactions`)
        .doc(OTHER_USER_UID)
        .get();
      expect(reactionDoc.exists).toBe(true);
      expect(reactionDoc.data()?.type).toBe("LIKE");
    });

    it("toggles off (removes reaction) when user clicks the same reaction again", async () => {
      const regCaller = createCaller({
        uid: OTHER_USER_UID,
        isAnonymous: false,
      });

      // 1. Initial LIKE
      await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      // 2. Toggle LIKE again -> should remove reaction
      const res = await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      expect(res.userReaction).toBeNull();
      expect(res.metrics.likeCount).toBe(0);
      expect(res.metrics.dislikeCount).toBe(0);

      // Verify reaction document is deleted
      const reactionDoc = await db
        .collection(`events/${EVENT_ID}/announcements/${announcementId}/reactions`)
        .doc(OTHER_USER_UID)
        .get();
      expect(reactionDoc.exists).toBe(false);
    });

    it("switches reaction from LIKE to DISLIKE atomically", async () => {
      const regCaller = createCaller({
        uid: OTHER_USER_UID,
        isAnonymous: false,
      });

      // 1. Initial LIKE
      await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      // 2. Switch to DISLIKE
      const res = await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "DISLIKE",
      });

      expect(res.userReaction).toBe("DISLIKE");
      expect(res.metrics.likeCount).toBe(0);
      expect(res.metrics.dislikeCount).toBe(1);

      // Verify reaction doc is updated to DISLIKE
      const reactionDoc = await db
        .collection(`events/${EVENT_ID}/announcements/${announcementId}/reactions`)
        .doc(OTHER_USER_UID)
        .get();
      expect(reactionDoc.exists).toBe(true);
      expect(reactionDoc.data()?.type).toBe("DISLIKE");
    });

    it("switches reaction from DISLIKE to LIKE atomically", async () => {
      const regCaller = createCaller({
        uid: OTHER_USER_UID,
        isAnonymous: false,
      });

      // 1. Initial DISLIKE
      await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "DISLIKE",
      });

      // 2. Switch to LIKE
      const res = await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      expect(res.userReaction).toBe("LIKE");
      expect(res.metrics.likeCount).toBe(1);
      expect(res.metrics.dislikeCount).toBe(0);
    });

    it("maintains accurate counts under multiple distinct users", async () => {
      const user1Caller = createCaller({ uid: "user_1", isAnonymous: false });
      const user2Caller = createCaller({ uid: "user_2", isAnonymous: false });
      const user3Caller = createCaller({ uid: "user_3", isAnonymous: false });

      // User 1 likes, User 2 likes, User 3 dislikes
      await user1Caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "LIKE" });
      await user2Caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "LIKE" });
      const res3 = await user3Caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "DISLIKE" });

      expect(res3.metrics.likeCount).toBe(2);
      expect(res3.metrics.dislikeCount).toBe(1);

      // User 2 toggles off their like
      const res2Toggle = await user2Caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "LIKE" });
      expect(res2Toggle.metrics.likeCount).toBe(1);
      expect(res2Toggle.metrics.dislikeCount).toBe(1);

      // User 3 switches from dislike to like
      const res3Switch = await user3Caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "LIKE" });
      expect(res3Switch.metrics.likeCount).toBe(2);
      expect(res3Switch.metrics.dislikeCount).toBe(0);
    });

    it("handles concurrent simultaneous reaction requests without losing updates (Promise.all race)", async () => {
      // 10 distinct callers reacting simultaneously
      const users = Array.from({ length: 10 }, (_, i) => ({
        id: `concurrent_user_${i + 1}`,
        type: (i < 6 ? "LIKE" : "DISLIKE") as "LIKE" | "DISLIKE",
        caller: createCaller({ uid: `concurrent_user_${i + 1}`, isAnonymous: false }),
      }));

      // Fire all 10 mutation requests concurrently
      await Promise.all(
        users.map((u) =>
          u.caller.announcements.react({
            eventId: EVENT_ID,
            announcementId,
            type: u.type,
          })
        )
      );

      // Verify the persisted metrics in Firestore
      const snap = await db
        .collection(`events/${EVENT_ID}/announcements`)
        .doc(announcementId)
        .get();
      const stored = snap.data() as { metrics: { likeCount: number; dislikeCount: number } };

      expect(stored.metrics.likeCount).toBe(6);
      expect(stored.metrics.dislikeCount).toBe(4);

      // Next phase: 2 LIKE users switch to DISLIKE, and 2 DISLIKE users toggle off concurrently
      const mutationBatch = [
        users[0].caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "DISLIKE" }), // switch to DISLIKE
        users[1].caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "DISLIKE" }), // switch to DISLIKE
        users[6].caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "DISLIKE" }), // toggle off DISLIKE
        users[7].caller.announcements.react({ eventId: EVENT_ID, announcementId, type: "DISLIKE" }), // toggle off DISLIKE
      ];

      await Promise.all(mutationBatch);

      const updatedSnap = await db
        .collection(`events/${EVENT_ID}/announcements`)
        .doc(announcementId)
        .get();
      const updated = updatedSnap.data() as { metrics: { likeCount: number; dislikeCount: number } };

      // Math: 6 likes - 2 switched = 4 likes
      // 4 dislikes + 2 switched - 2 toggled off = 4 dislikes
      expect(updated.metrics.likeCount).toBe(4);
      expect(updated.metrics.dislikeCount).toBe(4);
    });

    it("clamps metric counts so they never become negative", async () => {
      // Seed announcement with corrupted/0 count and existing reaction doc
      db.seed(`events/${EVENT_ID}/announcements/${announcementId}`, {
        eventId: EVENT_ID,
        metrics: { likeCount: 0, dislikeCount: 0 },
      });
      db.seed(`events/${EVENT_ID}/announcements/${announcementId}/reactions/${OTHER_USER_UID}`, {
        type: "LIKE",
      });

      const regCaller = createCaller({ uid: OTHER_USER_UID, isAnonymous: false });
      // Removing like when likeCount is already 0 should clamp at 0
      const res = await regCaller.announcements.react({
        eventId: EVENT_ID,
        announcementId,
        type: "LIKE",
      });

      expect(res.metrics.likeCount).toBe(0);
      expect(res.metrics.dislikeCount).toBe(0);
    });

    it("rejects non-existent announcement with NOT_FOUND", async () => {
      const regCaller = createCaller({ uid: OTHER_USER_UID, isAnonymous: false });
      await expect(
        regCaller.announcements.react({
          eventId: EVENT_ID,
          announcementId: "missing_announcement_id",
          type: "LIKE",
        })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "Announcement not found.",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. announcements.list                                                      */
  /* -------------------------------------------------------------------------- */
  describe("announcements.list", () => {
    beforeEach(() => {
      db.seed(`events/${EVENT_ID}/announcements/ann_1`, {
        eventId: EVENT_ID,
        authorId: HOST_UID,
        authorDisplayName: "Host Jane",
        content: "First announcement",
        metrics: { likeCount: 5, dislikeCount: 1 },
        createdAt: new Date("2026-11-01T10:00:00Z"),
      });

      db.seed(`events/${EVENT_ID}/announcements/ann_2`, {
        eventId: EVENT_ID,
        authorId: HOST_UID,
        authorDisplayName: "Host Jane",
        content: "Second announcement",
        metrics: { likeCount: 12, dislikeCount: 0 },
        createdAt: new Date("2026-11-01T11:00:00Z"),
      });

      // Seed reaction for registered user on ann_1
      db.seed(`events/${EVENT_ID}/announcements/ann_1/reactions/${OTHER_USER_UID}`, {
        userId: OTHER_USER_UID,
        type: "LIKE",
      });
    });

    it("allows public visitors to read announcements", async () => {
      const publicCaller = createCaller(null);
      const res = await publicCaller.announcements.list({ eventId: EVENT_ID });

      expect(res.announcements).toHaveLength(2);
      expect(res.announcements[0].content).toBe("Second announcement"); // Ordered desc
      expect(res.announcements[0].metrics.likeCount).toBe(12);
      expect(res.announcements[0].userReaction).toBeNull(); // Public caller has no reaction
      expect(res.announcements[1].content).toBe("First announcement");
    });

    it("returns caller's userReaction when authenticated", async () => {
      const regCaller = createCaller({ uid: OTHER_USER_UID, isAnonymous: false });
      const res = await regCaller.announcements.list({ eventId: EVENT_ID });

      expect(res.announcements).toHaveLength(2);
      expect(res.announcements[0].userReaction).toBeNull();
      expect(res.announcements[1].userReaction).toBe("LIKE");
    });

    it("rejects non-existent event with NOT_FOUND on list query", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.announcements.list({ eventId: "non_existent_event" })
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });
  });
});

