import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../../helpers/fake-firestore";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("users router (Phase 4.7 — Stage 1: Profile Schema & Storage)", () => {
  let db: FakeFirestore;
  let mockAdminAuth: {
    getUser: ReturnType<typeof vi.fn>;
    updateUser: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    db = new FakeFirestore();
    mockAdminAuth = {
      getUser: vi.fn(async (uid: string) => ({
        uid,
        email: `${uid}@example.com`,
        displayName: `Auth User ${uid}`,
        phoneNumber: "+15551234567",
        providerData: [{ providerId: "password" }],
      })),
      updateUser: vi.fn(async (uid: string, data: { displayName?: string }) => ({
        uid,
        displayName: data.displayName,
      })),
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: db,
      adminAuth: mockAdminAuth,
    });
  });

  const createCaller = (user: AuthenticatedUser | null) =>
    appRouter.createCaller({
      user,
      req: new Request("http://localhost"),
    });

  /* -------------------------------------------------------------------------- */
  /* 1. Unauthenticated & Anonymous Access Rejection                             */
  /* -------------------------------------------------------------------------- */
  describe("access control and anonymous rejection", () => {
    it("rejects unauthenticated callers calling getProfile with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(caller.users.getProfile()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects unauthenticated callers calling updateProfile with UNAUTHORIZED", async () => {
      const caller = createCaller(null);
      await expect(
        caller.users.updateProfile({ displayName: "Test User" })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });

    it("rejects anonymous callers calling getProfile with UNAUTHORIZED", async () => {
      const caller = createCaller({
        uid: "anon-guest-1",
        isAnonymous: true,
      });
      await expect(caller.users.getProfile()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      expect(db.getData("users/anon-guest-1")).toBeUndefined();
    });

    it("rejects anonymous callers calling updateProfile with UNAUTHORIZED", async () => {
      const caller = createCaller({
        uid: "anon-guest-2",
        isAnonymous: true,
      });
      await expect(
        caller.users.updateProfile({ displayName: "Hacker Guest" })
      ).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      expect(db.getData("users/anon-guest-2")).toBeUndefined();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Authenticated Profile Retrieval & Auto-Initialization                    */
  /* -------------------------------------------------------------------------- */
  describe("users.getProfile", () => {
    it("auto-initializes profile in Firestore when document does not exist", async () => {
      const caller = createCaller({
        uid: "user-new-1",
        email: "user-new-1@example.com",
        isAnonymous: false,
      });

      expect(db.getData("users/user-new-1")).toBeUndefined();

      const profile = await caller.users.getProfile();

      expect(profile).toMatchObject({
        uid: "user-new-1",
        displayName: "Auth User user-new-1",
        email: "user-new-1@example.com",
        phoneNumber: "+15551234567",
      });
      expect(profile.createdAt).toBeDefined();
      expect(profile.updatedAt).toBeDefined();

      // Verify document was written to Firestore
      const stored = db.getData("users/user-new-1");
      expect(stored).toBeDefined();
      expect(stored?.displayName).toBe("Auth User user-new-1");
      expect(stored?.email).toBe("user-new-1@example.com");
      expect(stored?.createdAt).toBeDefined();
      expect(stored?.updatedAt).toBeDefined();
    });

    it("retrieves existing profile from Firestore without overwriting", async () => {
      const existingDate = new Date("2026-05-01T12:00:00Z");
      db.seed("users/user-existing", {
        displayName: "Dr. Evelyn Reed",
        email: "evelyn@queueflow.dev",
        phoneNumber: "+15559876543",
        createdAt: { toDate: () => existingDate },
        updatedAt: { toDate: () => existingDate },
      });

      const caller = createCaller({
        uid: "user-existing",
        email: "evelyn@queueflow.dev",
        isAnonymous: false,
      });

      const profile = await caller.users.getProfile();

      expect(profile).toEqual({
        uid: "user-existing",
        displayName: "Dr. Evelyn Reed",
        email: "evelyn@queueflow.dev",
        phoneNumber: "+15559876543",
        createdAt: existingDate.toISOString(),
        updatedAt: existingDate.toISOString(),
      });

      // AdminAuth.getUser should NOT have been called because Firestore doc existed
      expect(mockAdminAuth.getUser).not.toHaveBeenCalled();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Input Validation for updateProfile                                      */
  /* -------------------------------------------------------------------------- */
  describe("users.updateProfile validation", () => {
    it("rejects an empty displayName with BAD_REQUEST", async () => {
      const caller = createCaller({ uid: "user-val-1", isAnonymous: false });
      await expect(
        caller.users.updateProfile({ displayName: "" })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects a whitespace-only displayName with BAD_REQUEST", async () => {
      const caller = createCaller({ uid: "user-val-2", isAnonymous: false });
      await expect(
        caller.users.updateProfile({ displayName: "    " })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects a displayName exceeding 100 characters with BAD_REQUEST", async () => {
      const caller = createCaller({ uid: "user-val-3", isAnonymous: false });
      const tooLongName = "A".repeat(101);
      await expect(
        caller.users.updateProfile({ displayName: tooLongName })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Valid Profile Update, Persistence & Auth Sync                            */
  /* -------------------------------------------------------------------------- */
  describe("users.updateProfile execution", () => {
    it("updates profile fields, maintains updatedAt, and syncs displayName to Firebase Auth", async () => {
      const createdAtDate = new Date("2026-06-01T08:00:00Z");
      db.seed("users/user-update-1", {
        displayName: "Initial Name",
        email: "update1@queueflow.dev",
        phoneNumber: null,
        createdAt: { toDate: () => createdAtDate },
        updatedAt: { toDate: () => createdAtDate },
      });

      const caller = createCaller({
        uid: "user-update-1",
        email: "update1@queueflow.dev",
        isAnonymous: false,
      });

      const result = await caller.users.updateProfile({
        displayName: "  Prof. Jonathan Davis  ",
        phoneNumber: "+15554443322",
      });

      expect(result.displayName).toBe("Prof. Jonathan Davis");
      expect(result.phoneNumber).toBe("+15554443322");
      expect(result.email).toBe("update1@queueflow.dev");
      expect(result.createdAt).toBe(createdAtDate.toISOString());

      // Check Firestore document
      const doc = db.getData("users/user-update-1");
      expect(doc?.displayName).toBe("Prof. Jonathan Davis");
      expect(doc?.phoneNumber).toBe("+15554443322");
      expect(doc?.updatedAt).toBeDefined();

      // Check Firebase Auth synchronization
      expect(mockAdminAuth.updateUser).toHaveBeenCalledWith("user-update-1", {
        displayName: "Prof. Jonathan Davis",
      });
    });

    it("preserves existing phoneNumber if input.phoneNumber is undefined", async () => {
      db.seed("users/user-preserve-phone", {
        displayName: "Old Name",
        email: "preserve@queueflow.dev",
        phoneNumber: "+15559998877",
        createdAt: { toDate: () => new Date("2026-01-01T00:00:00Z") },
        updatedAt: { toDate: () => new Date("2026-01-01T00:00:00Z") },
      });

      const caller = createCaller({
        uid: "user-preserve-phone",
        email: "preserve@queueflow.dev",
        isAnonymous: false,
      });

      const result = await caller.users.updateProfile({
        displayName: "New Preserved Name",
      });

      expect(result.displayName).toBe("New Preserved Name");
      expect(result.phoneNumber).toBe("+15559998877");

      const doc = db.getData("users/user-preserve-phone");
      expect(doc?.displayName).toBe("New Preserved Name");
      expect(doc?.phoneNumber).toBe("+15559998877");
    });

    it("clears phoneNumber when set to null", async () => {
      db.seed("users/user-clear-phone", {
        displayName: "User Clear",
        email: "clear@queueflow.dev",
        phoneNumber: "+15551112233",
        createdAt: { toDate: () => new Date("2026-01-01T00:00:00Z") },
        updatedAt: { toDate: () => new Date("2026-01-01T00:00:00Z") },
      });

      const caller = createCaller({
        uid: "user-clear-phone",
        email: "clear@queueflow.dev",
        isAnonymous: false,
      });

      const result = await caller.users.updateProfile({
        displayName: "User Clear",
        phoneNumber: null,
      });

      expect(result.phoneNumber).toBeNull();
      const doc = db.getData("users/user-clear-phone");
      expect(doc?.phoneNumber).toBeNull();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. UID Scoping (Isolation Between Users)                                    */
  /* -------------------------------------------------------------------------- */
  describe("UID scoping and tenant isolation", () => {
    it("ensures User A cannot read User B's profile", async () => {
      db.seed("users/user-alice", {
        displayName: "Alice Wonderland",
        email: "alice@queueflow.dev",
        phoneNumber: "+111",
      });
      db.seed("users/user-bob", {
        displayName: "Bob Builder",
        email: "bob@queueflow.dev",
        phoneNumber: "+222",
      });

      const callerAlice = createCaller({
        uid: "user-alice",
        email: "alice@queueflow.dev",
        isAnonymous: false,
      });

      const profileAlice = await callerAlice.users.getProfile();
      expect(profileAlice.uid).toBe("user-alice");
      expect(profileAlice.displayName).toBe("Alice Wonderland");
      expect(profileAlice.email).toBe("alice@queueflow.dev");
    });

    it("ensures User A cannot mutate User B's profile", async () => {
      db.seed("users/user-bob", {
        displayName: "Bob Original",
        email: "bob@queueflow.dev",
      });

      const callerAlice = createCaller({
        uid: "user-alice",
        email: "alice@queueflow.dev",
        isAnonymous: false,
      });

      await callerAlice.users.updateProfile({
        displayName: "Alice New Name",
      });

      // Bob's profile remains untouched
      const bobDoc = db.getData("users/user-bob");
      expect(bobDoc?.displayName).toBe("Bob Original");

      // Alice's profile was updated under user-alice
      const aliceDoc = db.getData("users/user-alice");
      expect(aliceDoc?.displayName).toBe("Alice New Name");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 6. Verification Status & Fallback Hardening                                */
  /* -------------------------------------------------------------------------- */
  describe("users.getVerificationStatus", () => {
    it("returns authoritative status from Admin SDK when lookup succeeds", async () => {
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: "verified-user",
        email: "verified@example.com",
        emailVerified: true,
        phoneNumber: "+15559998888",
      });

      const caller = createCaller({
        uid: "verified-user",
        email: "verified@example.com",
        isAnonymous: false,
        emailVerified: false, // Token claims unverified, but Admin Auth is verified
      });

      const status = await caller.users.getVerificationStatus();
      expect(status).toEqual({
        isAnonymous: false,
        email: "verified@example.com",
        emailVerified: true,
        phoneNumber: "+15559998888",
        phoneVerified: true,
      });
    });

    it("fails closed without claiming verification when Admin SDK lookup throws", async () => {
      // Mock Admin Auth to fail (outage, network partition, or API rejection)
      mockAdminAuth.getUser.mockRejectedValueOnce(
        new Error("Firebase Admin SDK connection timeout")
      );

      // Caller presents a token that claims to be verified
      const caller = createCaller({
        uid: "stale-token-user",
        email: "stale@example.com",
        isAnonymous: false,
        emailVerified: true, // Cached token claim
        phoneNumber: "+15550001111", // Cached token claim
      });

      const status = await caller.users.getVerificationStatus();

      // Must NOT fall back to the token claims!
      expect(status).toEqual({
        isAnonymous: false,
        email: "stale@example.com",
        emailVerified: false,
        phoneNumber: null,
        phoneVerified: false,
      });
    });

    it("returns unverified guest status immediately for anonymous sessions", async () => {
      const caller = createCaller({
        uid: "anon-visitor",
        isAnonymous: true,
      });

      const status = await caller.users.getVerificationStatus();
      expect(status).toEqual({
        isAnonymous: true,
        emailVerified: false,
        email: "",
        phoneNumber: null,
        phoneVerified: false,
      });
      expect(mockAdminAuth.getUser).not.toHaveBeenCalled();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. Task 4.6: Real-time unique-username validation & race-condition handling */
  /* -------------------------------------------------------------------------- */
  describe("Task 4.6: Username validation, availability, and atomic claims (REQ-04)", () => {
    describe("checkUsernameAvailability", () => {
      it("returns available: true for an unreserved, unclaimed valid username", async () => {
        const caller = createCaller(null); // Public/unauthenticated caller
        const result = await caller.users.checkUsernameAvailability({ username: "alex_morgan99" });
        expect(result).toEqual({
          available: true,
          normalized: "alex_morgan99",
          isCurrent: false,
        });
      });

      it("rejects invalid formats (too short, too long, invalid characters, leading hyphen)", async () => {
        const caller = createCaller(null);

        const shortResult = await caller.users.checkUsernameAvailability({ username: "al" });
        expect(shortResult.available).toBe(false);
        expect(shortResult.reason).toContain("at least 3 characters");

        const longResult = await caller.users.checkUsernameAvailability({
          username: "a".repeat(31),
        });
        expect(longResult.available).toBe(false);
        expect(longResult.reason).toContain("not exceed 30 characters");

        const specialResult = await caller.users.checkUsernameAvailability({
          username: "alex!morgan",
        });
        expect(specialResult.available).toBe(false);
        expect(specialResult.reason).toContain("only contain letters, numbers, underscores, and hyphens");

        const leadingHyphen = await caller.users.checkUsernameAvailability({
          username: "-alexmorgan",
        });
        expect(leadingHyphen.available).toBe(false);
        expect(leadingHyphen.reason).toContain("cannot start or end with an underscore or hyphen");
      });

      it("rejects reserved system usernames (e.g. admin, queueflow, root)", async () => {
        const caller = createCaller(null);
        const result = await caller.users.checkUsernameAvailability({ username: "QueueFlow" });
        expect(result.available).toBe(false);
        expect(result.reason).toContain("reserved and cannot be claimed");
      });

      it("returns available: false when a username is already taken by another user", async () => {
        db.seed("usernames/taken_user", { uid: "existing-user-1", createdAt: new Date() });
        const caller = createCaller({ uid: "caller-user-2", isAnonymous: false });
        const result = await caller.users.checkUsernameAvailability({ username: "Taken_User" });
        expect(result.available).toBe(false);
        expect(result.reason).toBe("This username is already taken.");
      });

      it("returns available: true with isCurrent: true when the caller already owns the username", async () => {
        db.seed("usernames/my_own_name", { uid: "user-owner-1", createdAt: new Date() });
        const caller = createCaller({ uid: "user-owner-1", isAnonymous: false });
        const result = await caller.users.checkUsernameAvailability({ username: "My_Own_Name" });
        expect(result).toEqual({
          available: true,
          normalized: "my_own_name",
          isCurrent: true,
        });
      });
    });

    describe("claimUsername", () => {
      it("rejects anonymous callers with UNAUTHORIZED", async () => {
        const caller = createCaller({ uid: "anon-guest", isAnonymous: true });
        await expect(
          caller.users.claimUsername({ username: "cool_user" })
        ).rejects.toMatchObject({
          code: "UNAUTHORIZED",
        });
      });

      it("rejects invalid usernames with validation errors", async () => {
        const caller = createCaller({ uid: "reg-user-1", isAnonymous: false });
        await expect(
          caller.users.claimUsername({ username: "ab" })
        ).rejects.toThrow();
      });

      it("successfully claims an available username in a transaction", async () => {
        const caller = createCaller({ uid: "reg-user-1", isAnonymous: false });
        const result = await caller.users.claimUsername({ username: "AwesomeHost" });

        expect(result).toEqual({
          success: true,
          username: "AwesomeHost",
          normalized: "awesomehost",
        });

        const registryDoc = db.getData("usernames/awesomehost");
        expect(registryDoc?.uid).toBe("reg-user-1");

        const userDoc = db.getData("users/reg-user-1");
        expect(userDoc?.username).toBe("AwesomeHost");
        expect(userDoc?.normalizedUsername).toBe("awesomehost");
      });

      it("frees old username when changing to a new username", async () => {
        const caller = createCaller({ uid: "reg-user-1", isAnonymous: false });
        await caller.users.claimUsername({ username: "FirstHandle" });
        expect(db.getData("usernames/firsthandle")?.uid).toBe("reg-user-1");

        // Change to a new handle
        await caller.users.claimUsername({ username: "SecondHandle" });
        expect(db.getData("usernames/firsthandle")).toBeUndefined();
        expect(db.getData("usernames/secondhandle")?.uid).toBe("reg-user-1");
        expect(db.getData("users/reg-user-1")?.username).toBe("SecondHandle");
      });

      it("enforces race-condition safety: two concurrent claims of the same username result in 1 success and 1 failure", async () => {
        const callerA = createCaller({ uid: "user-alice", isAnonymous: false });
        const callerB = createCaller({ uid: "user-bob", isAnonymous: false });

        const [resA, resB] = await Promise.allSettled([
          callerA.users.claimUsername({ username: "UniquePioneer" }),
          callerB.users.claimUsername({ username: "UniquePioneer" }),
        ]);

        const successes = [resA, resB].filter((r) => r.status === "fulfilled");
        const failures = [resA, resB].filter((r) => r.status === "rejected");

        expect(successes).toHaveLength(1);
        expect(failures).toHaveLength(1);

        const failure = failures[0] as PromiseRejectedResult;
        expect(failure.reason).toMatchObject({
          code: "CONFLICT",
          message: "Username is already taken.",
        });

        // The winner is stored authoritatively
        const ownerUid = (successes[0] as PromiseFulfilledResult<{ success: boolean }>).status === "fulfilled"
          ? db.getData("usernames/uniquepioneer")?.uid
          : null;
        expect(["user-alice", "user-bob"]).toContain(ownerUid);
      });
    });

    describe("updateProfile integration with username", () => {
      it("returns username in getProfile and allows setting username via updateProfile", async () => {
        const caller = createCaller({ uid: "user-profile-test", isAnonymous: false });

        const initialProfile = await caller.users.getProfile();
        expect(initialProfile.username).toBeFalsy();

        const updated = await caller.users.updateProfile({
          displayName: "Profile Tester",
          username: "tester_handle",
        });

        expect(updated.username).toBe("tester_handle");
        expect(db.getData("usernames/tester_handle")?.uid).toBe("user-profile-test");

        const refetched = await caller.users.getProfile();
        expect(refetched.username).toBe("tester_handle");
      });

      it("allows releasing username by passing username: null in updateProfile", async () => {
        const caller = createCaller({ uid: "user-release-test", isAnonymous: false });

        await caller.users.claimUsername({ username: "temporary_name" });
        expect(db.getData("usernames/temporary_name")?.uid).toBe("user-release-test");

        const updated = await caller.users.updateProfile({
          displayName: "User Release",
          username: null,
        });

        expect(updated.username).toBeNull();
        expect(db.getData("usernames/temporary_name")).toBeUndefined();
      });
    });
  });
});
