import { describe, it, expect, beforeEach, vi } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";
import { hashDeviceToken } from "@/server/trpc/routers/notifications";

let db: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: () => ({
    adminFirestore: db,
    adminMessaging: {
      sendEachForMulticast: vi.fn(),
    },
  }),
}));

const USER_A_UID = "user_reg_alice_123";
const USER_B_UID = "user_reg_bob_456";
const ANON_UID = "user_anon_attendee_789";

function createCaller(user: AuthenticatedUser | null) {
  return appRouter.createCaller({
    user,
    req: new Request("http://localhost:3000/api/trpc"),
  });
}

describe("notificationsRouter (Phase 10 — Task 10.3: FCM Infrastructure)", () => {
  beforeEach(() => {
    db = new FakeFirestore();
  });

  describe("hashDeviceToken", () => {
    it("generates deterministic 64-character SHA-256 hex string", () => {
      const token = "sample_device_fcm_token_123456789";
      const hash1 = hashDeviceToken(token);
      const hash2 = hashDeviceToken(token);

      expect(hash1).toBe(hash2);
      expect(hash1.length).toBe(64);
      expect(/^[0-9a-f]{64}$/.test(hash1)).toBe(true);
    });
  });

  describe("notifications.registerDevice", () => {
    it("rejects unauthenticated callers with UNAUTHORIZED", async () => {
      const publicCaller = createCaller(null);
      await expect(
        publicCaller.notifications.registerDevice({
          token: "fcm_test_token_guest",
          platform: "web",
        })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("registers device token for anonymous user deriving userId strictly from context", async () => {
      const anonUser: AuthenticatedUser = {
        uid: ANON_UID,
        emailVerified: false,
        isAnonymous: true,
      };

      const caller = createCaller(anonUser);
      const token = "fcm_token_anon_device";
      const tokenHash = hashDeviceToken(token);

      const res = await caller.notifications.registerDevice({
        token,
        platform: "web",
        categories: {
          queueProximity: true,
          announcements: false,
          appointmentReminders: true,
        },
      });

      expect(res).toEqual({
        success: true,
        tokenHash,
      });

      const storedDoc = db.getData(`device_installations/${tokenHash}`);
      expect(storedDoc).toBeDefined();
      expect(storedDoc?.token).toBe(token);
      expect(storedDoc?.tokenHash).toBe(tokenHash);
      expect(storedDoc?.userId).toBe(ANON_UID);
      expect(storedDoc?.platform).toBe("web");
      expect(storedDoc?.categories).toEqual({
        queueProximity: true,
        announcements: false,
        appointmentReminders: true,
      });
    });

    it("handles account switching by safely reassigning token ownership without duplicates", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const userB: AuthenticatedUser = {
        uid: USER_B_UID,
        email: "bob@example.com",
        emailVerified: true,
        isAnonymous: false,
      };

      const callerA = createCaller(userA);
      const callerB = createCaller(userB);
      const sharedDeviceToken = "fcm_shared_tablet_token_999";
      const tokenHash = hashDeviceToken(sharedDeviceToken);

      // 1. User A registers the device
      await callerA.notifications.registerDevice({
        token: sharedDeviceToken,
        platform: "web",
      });
      expect(db.getData(`device_installations/${tokenHash}`)?.userId).toBe(USER_A_UID);

      // 2. User B logs in on the same browser/device and registers
      await callerB.notifications.registerDevice({
        token: sharedDeviceToken,
        platform: "web",
      });

      // The same doc should now belong to User B (atomic overwrite)
      expect(db.getData(`device_installations/${tokenHash}`)?.userId).toBe(USER_B_UID);
    });

    it("accepts platform: 'android' and stores it in device_installations", async () => {
      const anonUser: AuthenticatedUser = {
        uid: ANON_UID,
        emailVerified: false,
        isAnonymous: true,
      };
      const caller = createCaller(anonUser);
      const token = "fcm_token_android_device_12345";
      const tokenHash = hashDeviceToken(token);

      const res = await caller.notifications.registerDevice({
        token,
        platform: "android",
      });

      expect(res.success).toBe(true);
      const stored = db.getData(`device_installations/${tokenHash}`);
      expect(stored?.platform).toBe("android");
    });

    it("rejects unauthorized platforms such as 'ios' with validation error", async () => {
      const anonUser: AuthenticatedUser = {
        uid: ANON_UID,
        emailVerified: false,
        isAnonymous: true,
      };
      const caller = createCaller(anonUser);

      await expect(
        caller.notifications.registerDevice({
          token: "fcm_token_ios_device_12345",
          platform: "ios" as unknown as "web",
        })
      ).rejects.toThrow();
    });
  });

  describe("notifications.unregisterDevice", () => {
    it("deletes the device installation record from Firestore", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const token = "fcm_token_to_delete";
      const tokenHash = hashDeviceToken(token);

      db.seed(`device_installations/${tokenHash}`, {
        token,
        tokenHash,
        userId: USER_A_UID,
        platform: "web",
      });

      const res = await caller.notifications.unregisterDevice({ token });
      expect(res).toEqual({ success: true });
      expect(db.getData(`device_installations/${tokenHash}`)).toBeUndefined();
    });
  });

  describe("notifications.updatePreferences", () => {
    it("updates categories for authorized device owner", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const token = "fcm_token_pref_update";
      const tokenHash = hashDeviceToken(token);

      db.seed(`device_installations/${tokenHash}`, {
        token,
        tokenHash,
        userId: USER_A_UID,
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      });

      const res = await caller.notifications.updatePreferences({
        token,
        categories: {
          queueProximity: true,
          announcements: false,
          appointmentReminders: false,
        },
      });

      expect(res.success).toBe(true);
      expect(res.categories).toEqual({
        queueProximity: true,
        announcements: false,
        appointmentReminders: false,
      });

      const stored = db.getData(`device_installations/${tokenHash}`);
      expect(stored?.categories).toEqual({
        queueProximity: true,
        announcements: false,
        appointmentReminders: false,
      });
    });

    it("rejects preference updates if caller does not own the device token", async () => {
      const attacker: AuthenticatedUser = {
        uid: "attacker_uid",
        email: "eve@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(attacker);

      const token = "victim_token";
      const tokenHash = hashDeviceToken(token);

      db.seed(`device_installations/${tokenHash}`, {
        token,
        tokenHash,
        userId: USER_A_UID,
      });

      await expect(
        caller.notifications.updatePreferences({
          token,
          categories: { queueProximity: false, announcements: false, appointmentReminders: false },
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
  });

  describe("notifications.getPreferences", () => {
    it("returns default preferences if device registration is missing", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const res = await caller.notifications.getPreferences({
        token: "non_existent_token",
      });

      expect(res.categories).toEqual({
        queueProximity: true,
        announcements: true,
        appointmentReminders: true,
      });
    });

    it("returns stored preferences for device owner", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const token = "stored_pref_token";
      const tokenHash = hashDeviceToken(token);

      db.seed(`device_installations/${tokenHash}`, {
        token,
        tokenHash,
        userId: USER_A_UID,
        categories: { queueProximity: false, announcements: true, appointmentReminders: false },
      });

      const res = await caller.notifications.getPreferences({ token });
      expect(res.categories).toEqual({
        queueProximity: false,
        announcements: true,
        appointmentReminders: false,
      });
    });
  });
});
