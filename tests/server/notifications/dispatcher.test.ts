import { describe, it, expect, beforeEach, vi } from "vitest";
import { FakeFirestore } from "../../helpers/fake-firestore";
import {
  sendPushNotificationToUsers,
  dispatchQueueProximityPush,
  dispatchAnnouncementPush,
} from "@/server/notifications/dispatcher";
import { hashDeviceToken } from "@/server/trpc/routers/notifications";

let db: FakeFirestore;
let mockSendEachForMulticast: ReturnType<typeof vi.fn>;

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: () => ({
    adminFirestore: db,
    adminMessaging: {
      sendEachForMulticast: (...args: unknown[]) => mockSendEachForMulticast(...args),
    },
  }),
}));

describe("Phase 10 — Task 10.3: FCM Dispatcher & Queue Proximity Push", () => {
  beforeEach(() => {
    db = new FakeFirestore();
    mockSendEachForMulticast = vi.fn().mockResolvedValue({
      successCount: 1,
      failureCount: 0,
      responses: [{ success: true }],
    });
  });

  describe("sendPushNotificationToUsers", () => {
    it("returns early if recipient list is empty", async () => {
      await sendPushNotificationToUsers([], { title: "Test", body: "Hello" });
      expect(mockSendEachForMulticast).not.toHaveBeenCalled();
    });

    it("fetches device tokens for users and sends multicast FCM push", async () => {
      const token1 = "fcm_token_alice_123";
      const hash1 = hashDeviceToken(token1);
      db.seed(`device_installations/${hash1}`, {
        token: token1,
        tokenHash: hash1,
        userId: "user_alice",
        platform: "web",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      await sendPushNotificationToUsers(
        ["user_alice"],
        {
          title: "Queue Alert",
          body: "You are up next!",
          data: { eventId: "evt_1", type: "NEXT", url: "/ticket/evt_1" },
        },
        "queueProximity"
      );

      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
      const callArgs = mockSendEachForMulticast.mock.calls[0][0];
      expect(callArgs.tokens).toEqual([token1]);
      expect(callArgs.notification.title).toBe("Queue Alert");
      expect(callArgs.notification.body).toBe("You are up next!");
      expect(callArgs.webpush.fcmOptions.link).toBe("/ticket/evt_1");
      expect(callArgs.android).toEqual({
        notification: {
          channelId: "queueflow_alerts_v2",
          sound: "default",
        },
        priority: "high",
      });
    });

    it("respects category preferences and filters out opted-out users", async () => {
      const tokenAlice = "fcm_token_alice_proximity_off";
      const hashAlice = hashDeviceToken(tokenAlice);
      db.seed(`device_installations/${hashAlice}`, {
        token: tokenAlice,
        tokenHash: hashAlice,
        userId: "user_alice",
        categories: { queueProximity: false, announcements: true, appointmentReminders: true },
      });

      const tokenBob = "fcm_token_bob_proximity_on";
      const hashBob = hashDeviceToken(tokenBob);
      db.seed(`device_installations/${hashBob}`, {
        token: tokenBob,
        tokenHash: hashBob,
        userId: "user_bob",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      await sendPushNotificationToUsers(
        ["user_alice", "user_bob"],
        { title: "Turn alert", body: "Getting closer!" },
        "queueProximity"
      );

      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
      const callArgs = mockSendEachForMulticast.mock.calls[0][0];
      // Only Bob should receive queueProximity alert
      expect(callArgs.tokens).toEqual([tokenBob]);
    });

    it("prunes unregistered or invalid device tokens from Firestore", async () => {
      const deadToken = "fcm_token_stale_123";
      const deadHash = hashDeviceToken(deadToken);
      db.seed(`device_installations/${deadHash}`, {
        token: deadToken,
        tokenHash: deadHash,
        userId: "user_charlie",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      mockSendEachForMulticast.mockResolvedValueOnce({
        successCount: 0,
        failureCount: 1,
        responses: [
          {
            success: false,
            error: { code: "messaging/registration-token-not-registered" },
          },
        ],
      });

      await sendPushNotificationToUsers(["user_charlie"], { title: "Stale test", body: "Ping" });

      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
      // Dead token must be pruned from device_installations
      expect(db.getData(`device_installations/${deadHash}`)).toBeUndefined();
    });

    it("handles multicast sending failures gracefully without throwing", async () => {
      const token = "fcm_token_err";
      const hash = hashDeviceToken(token);
      db.seed(`device_installations/${hash}`, {
        token,
        tokenHash: hash,
        userId: "user_err",
      });

      mockSendEachForMulticast.mockRejectedValueOnce(new Error("FCM network error"));

      await expect(
        sendPushNotificationToUsers(["user_err"], { title: "Fail", body: "Fail" })
      ).resolves.not.toThrow();
    });
  });

  describe("dispatchQueueProximityPush", () => {
    const EVENT_ID = "evt_proximity_1";
    const SESSION_ID = "sess_proximity_1";

    beforeEach(() => {
      db.seed(`events/${EVENT_ID}`, {
        title: "Career Fair Expo",
      });
    });

    it("dispatches Level 3 CALLED push when calledTicket is provided and marks highestPushedTier 3", async () => {
      const userToken = "fcm_called_user";
      const userHash = hashDeviceToken(userToken);
      db.seed(`device_installations/${userHash}`, {
        token: userToken,
        tokenHash: userHash,
        userId: "user_called_uid",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      db.seed(`events/${EVENT_ID}/tickets/t_called`, {
        sessionId: SESSION_ID,
        status: "CALLED",
        attendee: { userId: "user_called_uid" },
        queueData: { displayToken: "A-001" },
        highestPushedTier: 2,
      });

      await dispatchQueueProximityPush(EVENT_ID, SESSION_ID, {
        calledTicket: {
          ticketId: "t_called",
          userId: "user_called_uid",
          displayToken: "A-001",
          eventTitle: "Career Fair Expo",
          location: "Hall B",
        },
      });

      expect(mockSendEachForMulticast).toHaveBeenCalled();
      const callArgs = mockSendEachForMulticast.mock.calls[0][0];
      expect(callArgs.tokens).toEqual([userToken]);
      expect(callArgs.notification.title).toBe("🚨 It's Your Turn! (A-001)");
      expect(callArgs.notification.body).toBe(
        "Your ticket is now being called at Hall B for Career Fair Expo. Please proceed immediately."
      );

      // Verify highestPushedTier is updated to 3 on the ticket
      const ticketData = db.getData(`events/${EVENT_ID}/tickets/t_called`);
      expect(ticketData?.highestPushedTier).toBe(3);
    });

    it("correctly handles progression: Level 1 (2 ahead), Level 2 (1 ahead), and NO push for 0 ahead WAITING", async () => {
      // Seed 3 waiting tickets in sequence
      // Index 0: Next to be called (0 people ahead) -> NO push (they already have Tier 2)
      // Index 1: 1 person ahead -> Level 2 Push ("You're up next!")
      // Index 2: 2 people ahead -> Level 1 Push ("You're getting closer!")

      const u0Token = "token_u0";
      const u1Token = "token_u1";
      const u2Token = "token_u2";

      db.seed(`device_installations/${hashDeviceToken(u0Token)}`, {
        token: u0Token,
        tokenHash: hashDeviceToken(u0Token),
        userId: "u0",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });
      db.seed(`device_installations/${hashDeviceToken(u1Token)}`, {
        token: u1Token,
        tokenHash: hashDeviceToken(u1Token),
        userId: "u1",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });
      db.seed(`device_installations/${hashDeviceToken(u2Token)}`, {
        token: u2Token,
        tokenHash: hashDeviceToken(u2Token),
        userId: "u2",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      db.seed(`events/${EVENT_ID}/tickets/t_u0`, {
        sessionId: SESSION_ID,
        status: "WAITING",
        attendee: { userId: "u0" },
        queueData: { displayToken: "A-010", tokenSequence: 10 },
        highestPushedTier: 2,
      });

      db.seed(`events/${EVENT_ID}/tickets/t_u1`, {
        sessionId: SESSION_ID,
        status: "WAITING",
        attendee: { userId: "u1" },
        queueData: { displayToken: "A-011", tokenSequence: 11 },
        highestPushedTier: 0,
      });

      db.seed(`events/${EVENT_ID}/tickets/t_u2`, {
        sessionId: SESSION_ID,
        status: "WAITING",
        attendee: { userId: "u2" },
        queueData: { displayToken: "A-012", tokenSequence: 12 },
        highestPushedTier: 0,
      });

      await dispatchQueueProximityPush(EVENT_ID, SESSION_ID);

      // We expect 2 pushes sent:
      // One for u1 (Level 2: You're up next!)
      // One for u2 (Level 1: You're getting closer!)
      // u0 should NOT receive any push
      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(2);

      const pushedTokens = mockSendEachForMulticast.mock.calls.map(
        (call: unknown[]) => (call[0] as { tokens: string[] }).tokens[0]
      );
      expect(pushedTokens).toContain(u1Token);
      expect(pushedTokens).toContain(u2Token);
      expect(pushedTokens).not.toContain(u0Token);

      // Verify highestPushedTier values updated
      expect(db.getData(`events/${EVENT_ID}/tickets/t_u1`)?.highestPushedTier).toBe(2);
      expect(db.getData(`events/${EVENT_ID}/tickets/t_u2`)?.highestPushedTier).toBe(1);
    });

    it("does not re-dispatch push if highestPushedTier is already at or above target tier", async () => {
      const u1Token = "token_u1_already_pushed";
      db.seed(`device_installations/${hashDeviceToken(u1Token)}`, {
        token: u1Token,
        tokenHash: hashDeviceToken(u1Token),
        userId: "u1",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      db.seed(`events/${EVENT_ID}/tickets/t_u0`, {
        sessionId: SESSION_ID,
        status: "WAITING",
        attendee: { userId: "u0" },
        queueData: { displayToken: "A-010", tokenSequence: 10 },
      });

      // u1 already has highestPushedTier: 2
      db.seed(`events/${EVENT_ID}/tickets/t_u1`, {
        sessionId: SESSION_ID,
        status: "WAITING",
        attendee: { userId: "u1" },
        queueData: { displayToken: "A-011", tokenSequence: 11 },
        highestPushedTier: 2,
      });

      await dispatchQueueProximityPush(EVENT_ID, SESSION_ID);

      expect(mockSendEachForMulticast).not.toHaveBeenCalled();
    });
  });

  describe("dispatchAnnouncementPush", () => {
    const EVENT_ID = "evt_announcement_push";

    it("dispatches announcement push to active ticket holders, excluding host, with 120-char truncation", async () => {
      const hostId = "host_999";
      const attendee1Id = "attendee_1";
      const attendee2Id = "attendee_2";

      const token1 = "token_att1";
      const token2 = "token_att2";

      db.seed(`device_installations/${hashDeviceToken(token1)}`, {
        token: token1,
        tokenHash: hashDeviceToken(token1),
        userId: attendee1Id,
        categories: { announcements: true },
      });
      db.seed(`device_installations/${hashDeviceToken(token2)}`, {
        token: token2,
        tokenHash: hashDeviceToken(token2),
        userId: attendee2Id,
        categories: { announcements: true },
      });

      // Active tickets (queue + appointment BOOKED / CHECKED_IN)
      db.seed(`events/${EVENT_ID}/tickets/t1`, {
        status: "WAITING",
        attendee: { userId: attendee1Id },
      });
      db.seed(`events/${EVENT_ID}/tickets/t2`, {
        status: "CALLED",
        attendee: { userId: attendee2Id },
      });
      const bookedUid = "attendee_booked_appt";
      const bookedToken = "token_booked_appt";
      db.seed(`device_installations/${hashDeviceToken(bookedToken)}`, {
        token: bookedToken,
        tokenHash: hashDeviceToken(bookedToken),
        userId: bookedUid,
        categories: { announcements: true },
      });
      db.seed(`events/${EVENT_ID}/tickets/t_booked`, {
        status: "BOOKED",
        type: "APPOINTMENT",
        attendee: { userId: bookedUid },
      });
      // Ticket belonging to host should be ignored
      db.seed(`events/${EVENT_ID}/tickets/t_host`, {
        status: "WAITING",
        attendee: { userId: hostId },
      });
      // Cancelled ticket should not receive announcement push
      db.seed(`events/${EVENT_ID}/tickets/t_cancelled`, {
        status: "CANCELLED",
        attendee: { userId: "cancelled_user" },
      });

      const longContent =
        "Important announcement! The keynote address has been moved to Hall C due to higher attendance than expected. Please proceed there immediately.";

      await dispatchAnnouncementPush(EVENT_ID, "Tech Expo 2026", {
        id: "ann_123",
        content: longContent,
        authorId: hostId,
      });

      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
      const callArgs = mockSendEachForMulticast.mock.calls[0][0];

      // Should target queue + BOOKED appointment attendees and deduplicate
      expect(callArgs.tokens.sort()).toEqual([token1, token2, bookedToken].sort());
      expect(callArgs.notification.title).toBe("📢 Update: Tech Expo 2026");
      // Must be truncated to 120 chars max (117 chars + "...")
      expect(callArgs.notification.body.length).toBeLessThanOrEqual(120);
      expect(callArgs.notification.body.endsWith("...")).toBe(true);
      expect(callArgs.data.url).toBe(`/events/${EVENT_ID}`);
      expect(callArgs.data.type).toBe("ANNOUNCEMENT");
    });
  });

  describe("AUD-02: Authoritative User Preferences Enforcement Across Multiple Installations", () => {
    it("delivers by default across multiple devices when user has no saved preferences doc", async () => {
      const uid = "user_no_prefs_doc";
      const tAndroid = "token_android_default_1";
      const tWeb = "token_web_default_2";
      db.seed(`device_installations/${hashDeviceToken(tAndroid)}`, {
        token: tAndroid,
        tokenHash: hashDeviceToken(tAndroid),
        userId: uid,
        platform: "android",
      });
      db.seed(`device_installations/${hashDeviceToken(tWeb)}`, {
        token: tWeb,
        tokenHash: hashDeviceToken(tWeb),
        userId: uid,
        platform: "web",
      });

      const res = await sendPushNotificationToUsers(
        [uid],
        { title: "Default Push", body: "Active" },
        "queueProximity"
      );

      expect(res.sentCount).toBe(1);
      const sentTokens = mockSendEachForMulticast.mock.calls[0][0].tokens as string[];
      expect(sentTokens.sort()).toEqual([tAndroid, tWeb].sort());
    });

    it("authoritative user preferences override stale installation categories on disable and re-enable across all devices", async () => {
      const uid = "user_multi_dev";
      const t1 = "token_android_stale_1";
      const t2 = "token_web_stale_2";

      // Seed installations with stale TRUE flags
      db.seed(`device_installations/${hashDeviceToken(t1)}`, {
        token: t1,
        tokenHash: hashDeviceToken(t1),
        userId: uid,
        platform: "android",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });
      db.seed(`device_installations/${hashDeviceToken(t2)}`, {
        token: t2,
        tokenHash: hashDeviceToken(t2),
        userId: uid,
        platform: "web",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      // Authoritative user preferences disable each category independently
      for (const category of ["queueProximity", "announcements", "appointmentReminders"] as const) {
        mockSendEachForMulticast.mockClear();
        db.seed(`users/${uid}/preferences/notifications`, {
          categories: {
            queueProximity: category !== "queueProximity",
            announcements: category !== "announcements",
            appointmentReminders: category !== "appointmentReminders",
          },
        });

        await sendPushNotificationToUsers([uid], { title: "Blocked", body: "Muted" }, category);
        expect(mockSendEachForMulticast).not.toHaveBeenCalled();
      }

      // Now seed stale FALSE on installations, re-enable in authoritative user prefs -> delivery must restore!
      db.seed(`device_installations/${hashDeviceToken(t1)}`, {
        token: t1,
        tokenHash: hashDeviceToken(t1),
        userId: uid,
        platform: "android",
        categories: { queueProximity: false, announcements: false, appointmentReminders: false },
      });
      db.seed(`users/${uid}/preferences/notifications`, {
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      await sendPushNotificationToUsers([uid], { title: "Restored", body: "Unmuted" }, "announcements");
      expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
      const sentTokens = mockSendEachForMulticast.mock.calls[0][0].tokens as string[];
      expect(sentTokens.sort()).toEqual([t1, t2].sort());
    });
  });
});
