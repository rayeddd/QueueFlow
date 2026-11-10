import { describe, it, expect, beforeEach, vi } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore, FakeTransaction } from "../../../helpers/fake-firestore";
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

    it("does NOT mutate or create users/{uid}/preferences/notifications during registration", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);
      const token = "fcm_token_pref_isolation_test";
      const tokenHash = hashDeviceToken(token);

      // Verify no user preferences doc exists initially
      expect(db.getData(`users/${USER_A_UID}/preferences/notifications`)).toBeUndefined();

      await caller.notifications.registerDevice({
        token,
        platform: "android",
      });

      // Device installation was created
      expect(db.getData(`device_installations/${tokenHash}`)).toBeDefined();
      // Crucial: User preferences document was NOT created
      expect(db.getData(`users/${USER_A_UID}/preferences/notifications`)).toBeUndefined();
    });

    it("preserves existing user preferences unchanged when registering device", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      // Seed existing customized preferences with specific timestamp
      const existingPref = {
        categories: {
          queueProximity: false,
          announcements: true,
          appointmentReminders: false,
        },
        updatedAt: { seconds: 1700000000, nanoseconds: 0 },
      };
      db.seed(`users/${USER_A_UID}/preferences/notifications`, existingPref);

      const token = "fcm_token_preserve_pref";
      const tokenHash = hashDeviceToken(token);

      await caller.notifications.registerDevice({
        token,
        platform: "android",
      });

      // User preferences doc remained exactly unchanged
      const prefAfter = db.getData(`users/${USER_A_UID}/preferences/notifications`);
      expect(prefAfter).toEqual(existingPref);

      // Device installation inherited the user's custom preferences
      const installDoc = db.getData(`device_installations/${tokenHash}`);
      expect(installDoc?.categories).toEqual({
        queueProximity: false,
        announcements: true,
        appointmentReminders: false,
      });
    });

    it("rejects registration when expectedUid does not match ctx.user.uid with FORBIDDEN", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      await expect(
        caller.notifications.registerDevice({
          token: "fcm_token_mismatch_uid",
          expectedUid: "wrong_user_uid",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Authenticated identity does not match expected identity assertion.",
      });
    });

    it("accepts registration when expectedUid matches ctx.user.uid", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);
      const token = "fcm_token_matching_uid";

      const res = await caller.notifications.registerDevice({
        token,
        expectedUid: USER_A_UID,
      });
      expect(res.success).toBe(true);
    });

    it("prunes previousToken on refresh when owned by the same user", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const oldToken = "fcm_old_token_111111";
      const oldHash = hashDeviceToken(oldToken);
      db.seed(`device_installations/${oldHash}`, {
        token: oldToken,
        tokenHash: oldHash,
        userId: USER_A_UID,
        platform: "android",
      });

      const newToken = "fcm_new_token_222222";
      const newHash = hashDeviceToken(newToken);

      const res = await caller.notifications.registerDevice({
        token: newToken,
        platform: "android",
        previousToken: oldToken,
      });

      expect(res.success).toBe(true);
      // New installation exists
      expect(db.getData(`device_installations/${newHash}`)).toBeDefined();
      // Old installation was safely deleted
      expect(db.getData(`device_installations/${oldHash}`)).toBeUndefined();
    });

    it("does NOT prune previousToken if owned by a different user", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      const oldToken = "fcm_other_user_token_888";
      const oldHash = hashDeviceToken(oldToken);
      db.seed(`device_installations/${oldHash}`, {
        token: oldToken,
        tokenHash: oldHash,
        userId: USER_B_UID, // Owned by User B!
        platform: "android",
      });

      const newToken = "fcm_user_a_token_999";
      const newHash = hashDeviceToken(newToken);

      await callerA.notifications.registerDevice({
        token: newToken,
        platform: "android",
        previousToken: oldToken,
      });

      // User A's installation created
      expect(db.getData(`device_installations/${newHash}`)).toBeDefined();
      // User B's installation preserved
      expect(db.getData(`device_installations/${oldHash}`)).toBeDefined();
      expect(db.getData(`device_installations/${oldHash}`)?.userId).toBe(USER_B_UID);
    });

    it("handles missing previous installations safely during atomic replacement", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      const oldToken = "fcm_nonexistent_prev_token_777";
      const newToken = "fcm_fresh_replacement_token_888";
      const newHash = hashDeviceToken(newToken);

      const res = await callerA.notifications.registerDevice({
        token: newToken,
        platform: "android",
        previousToken: oldToken,
      });

      expect(res.success).toBe(true);
      expect(res.tokenHash).toBe(newHash);
      expect(db.getData(`device_installations/${newHash}`)).toBeDefined();
      expect(db.getData(`device_installations/${hashDeviceToken(oldToken)}`)).toBeUndefined();
    });

    it("preserves previous installation and does not create replacement if transaction fails", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      const oldToken = "fcm_existing_token_rollback_test";
      const oldHash = hashDeviceToken(oldToken);
      const oldDoc = {
        token: oldToken,
        tokenHash: oldHash,
        userId: USER_A_UID,
        platform: "android",
        categories: { queueProximity: true, announcements: true, appointmentReminders: true },
      };
      db.seed(`device_installations/${oldHash}`, oldDoc);

      const newToken = "fcm_replacement_that_will_fail";
      const newHash = hashDeviceToken(newToken);

      // Simulate a transaction failure/abort before commit
      vi.spyOn(db, "runTransaction").mockImplementationOnce(async (fn) => {
        const tx = new FakeTransaction(db);
        await fn(tx);
        throw new Error("Firestore simulated transaction conflict / abort");
      });

      await expect(
        callerA.notifications.registerDevice({
          token: newToken,
          platform: "android",
          previousToken: oldToken,
        })
      ).rejects.toThrow("Firestore simulated transaction conflict / abort");

      // Atomicity verified:
      // 1. Previous installation was NOT deleted
      expect(db.getData(`device_installations/${oldHash}`)).toEqual(oldDoc);
      // 2. Replacement installation was NOT created
      expect(db.getData(`device_installations/${newHash}`)).toBeUndefined();
    });

    it("same-token registration with previousToken equal to token remains idempotent", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      const token = "fcm_same_token_idempotent_12345";
      const tokenHash = hashDeviceToken(token);

      // Initial registration
      await callerA.notifications.registerDevice({
        token,
        platform: "android",
      });
      expect(db.getData(`device_installations/${tokenHash}`)).toBeDefined();

      // Re-register passing previousToken equal to the same token
      const res = await callerA.notifications.registerDevice({
        token,
        platform: "android",
        previousToken: token,
      });

      expect(res.success).toBe(true);
      expect(db.getData(`device_installations/${tokenHash}`)).toBeDefined();
      expect(db.getData(`device_installations/${tokenHash}`)?.userId).toBe(USER_A_UID);
    });

    it("atomic replacement preserves user notification preferences document untouched", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      // Custom preferences seeded
      const initialPrefs = {
        categories: { queueProximity: false, announcements: true, appointmentReminders: false },
        updatedAt: { seconds: 1700005555, nanoseconds: 0 },
      };
      db.seed(`users/${USER_A_UID}/preferences/notifications`, initialPrefs);

      const oldToken = "fcm_old_token_pref_check_11";
      const oldHash = hashDeviceToken(oldToken);
      db.seed(`device_installations/${oldHash}`, {
        token: oldToken,
        tokenHash: oldHash,
        userId: USER_A_UID,
        platform: "android",
      });

      const newToken = "fcm_new_token_pref_check_22";
      const newHash = hashDeviceToken(newToken);

      await callerA.notifications.registerDevice({
        token: newToken,
        platform: "android",
        previousToken: oldToken,
      });

      // Old token pruned, new token created
      expect(db.getData(`device_installations/${oldHash}`)).toBeUndefined();
      expect(db.getData(`device_installations/${newHash}`)).toBeDefined();

      // User preferences doc remained exactly identical
      expect(db.getData(`users/${USER_A_UID}/preferences/notifications`)).toEqual(initialPrefs);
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

    it("rejects unregistration when expectedUid does not match ctx.user.uid with FORBIDDEN", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      await expect(
        caller.notifications.unregisterDevice({
          token: "fcm_token_sample",
          expectedUid: "wrong_user_uid",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Authenticated identity does not match expected identity assertion.",
      });
    });

    it("throws FORBIDDEN when attempting to unregister a token owned by another user", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const callerA = createCaller(userA);

      const token = "victim_token_fcm_12345";
      const tokenHash = hashDeviceToken(token);

      // Seed doc belonging to User B
      db.seed(`device_installations/${tokenHash}`, {
        token,
        tokenHash,
        userId: USER_B_UID,
        platform: "android",
      });

      await expect(
        callerA.notifications.unregisterDevice({ token })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Not authorized to unregister device installation belonging to another user.",
      });

      // Installation remains intact
      expect(db.getData(`device_installations/${tokenHash}`)).toBeDefined();
    });

    it("returns success: true idempotently when token is already deleted or missing", async () => {
      const userA: AuthenticatedUser = {
        uid: USER_A_UID,
        email: "alice@example.com",
        emailVerified: true,
        isAnonymous: false,
      };
      const caller = createCaller(userA);

      const res = await caller.notifications.unregisterDevice({
        token: "non_existent_token_99999",
      });
      expect(res).toEqual({ success: true });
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
