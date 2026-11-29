import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, protectedProcedure } from "../trpc";
import { updateProfileSchema, type UserProfile } from "@/lib/auth/profile-schema";
import { validateUsername, normalizeUsername, usernameZodSchema } from "@/lib/auth/username";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  RATE_LIMIT_POLICIES,
  enforceTrpcRateLimit,
  extractClientIp,
} from "@/server/rate-limit";

type UsernameAction =
  | { kind: "preserve" }
  | { kind: "release" }
  | { kind: "claim"; trimmed: string; normalized: string };

/**
 * Resolves the stored normalized username on a user document, falling back to legacy `username`.
 */
function resolveStoredNormalizedUsername(
  userData: FirebaseFirestore.DocumentData | undefined
): string | null {
  if (!userData) return null;
  if (typeof userData.normalizedUsername === "string" && userData.normalizedUsername.trim()) {
    return normalizeUsername(userData.normalizedUsername);
  }
  if (typeof userData.username === "string" && userData.username.trim()) {
    return normalizeUsername(userData.username);
  }
  return null;
}

/**
 * Shared transactional helper keeping /users/{uid} and /usernames/{normalized} atomic and consistent.
 * Performs all Firestore reads before issuing any writes.
 */
async function executeAtomicProfileMutation(params: {
  adminFirestore: FirebaseFirestore.Firestore;
  uid: string;
  usernameAction: UsernameAction;
  buildInitialUserDoc: () => {
    displayName: string;
    email: string;
    phoneNumber: string | null;
  };
  existingUpdates?: (existingData: FirebaseFirestore.DocumentData) => Record<string, unknown>;
}): Promise<{
  displayName: string;
  email: string;
  phoneNumber: string | null;
  username: string | null;
  createdAtIso: string;
  nowIso: string;
}> {
  const { adminFirestore, uid, usernameAction, buildInitialUserDoc, existingUpdates } = params;
  const userRef = adminFirestore.collection("users").doc(uid);

  return adminFirestore.runTransaction(async (tx) => {
    const nowIso = new Date().toISOString();

    // 1. Complete ALL transaction reads before any write
    const userSnap = await tx.get(userRef);
    const existingData = userSnap.exists ? userSnap.data()! : undefined;
    const currentNorm = resolveStoredNormalizedUsername(existingData);

    const targetRef =
      usernameAction.kind === "claim"
        ? adminFirestore.collection("usernames").doc(usernameAction.normalized)
        : null;
    const targetSnap = targetRef ? await tx.get(targetRef) : null;

    if (
      usernameAction.kind === "claim" &&
      targetSnap?.exists &&
      targetSnap.data()?.uid !== uid
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Username is already taken.",
      });
    }

    const shouldReadOldRegistry =
      Boolean(currentNorm) &&
      (usernameAction.kind === "release" ||
        (usernameAction.kind === "claim" && currentNorm !== usernameAction.normalized));
    const oldRef = shouldReadOldRegistry
      ? adminFirestore.collection("usernames").doc(currentNorm!)
      : null;
    const oldSnap = oldRef ? await tx.get(oldRef) : null;

    // 2. Compute authoritative post-transaction user fields
    let finalUsername: string | null = (existingData?.username as string | null) ?? null;
    let finalNormalized: string | null = currentNorm;
    if (usernameAction.kind === "release") {
      finalUsername = null;
      finalNormalized = null;
    } else if (usernameAction.kind === "claim") {
      finalUsername = usernameAction.trimmed;
      finalNormalized = usernameAction.normalized;
    }

    // 3. Issue ALL writes after reads complete
    if (
      oldRef &&
      oldSnap?.exists &&
      (!oldSnap.data()?.uid || oldSnap.data()?.uid === uid)
    ) {
      tx.delete(oldRef);
    }

    if (targetRef && usernameAction.kind === "claim") {
      tx.set(targetRef, {
        uid,
        createdAt: targetSnap?.exists
          ? (targetSnap.data()?.createdAt ?? FieldValue.serverTimestamp())
          : FieldValue.serverTimestamp(),
      });
    }

    if (userSnap.exists && existingData) {
      const updates: Record<string, unknown> = {
        ...(existingUpdates ? existingUpdates(existingData) : {}),
        ...(usernameAction.kind !== "preserve"
          ? { username: finalUsername, normalizedUsername: finalNormalized }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      };
      tx.update(userRef, updates);

      const resolvedDisplayName =
        typeof updates.displayName === "string"
          ? updates.displayName
          : ((existingData.displayName as string) ?? "User");
      const resolvedEmail =
        typeof existingData.email === "string"
          ? existingData.email
          : buildInitialUserDoc().email;
      const resolvedPhoneNumber =
        updates.phoneNumber !== undefined
          ? (updates.phoneNumber as string | null)
          : ((existingData.phoneNumber as string | null) ?? null);
      const resolvedCreatedAtIso = formatTimestamp(existingData.createdAt) ?? nowIso;

      return {
        displayName: resolvedDisplayName,
        email: resolvedEmail,
        phoneNumber: resolvedPhoneNumber,
        username: finalUsername,
        createdAtIso: resolvedCreatedAtIso,
        nowIso,
      };
    }

    const initDoc = buildInitialUserDoc();
    tx.set(userRef, {
      displayName: initDoc.displayName,
      email: initDoc.email,
      phoneNumber: initDoc.phoneNumber,
      username: finalUsername,
      normalizedUsername: finalNormalized,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      displayName: initDoc.displayName,
      email: initDoc.email,
      phoneNumber: initDoc.phoneNumber,
      username: finalUsername,
      createdAtIso: nowIso,
      nowIso,
    };
  });
}

/**
 * Normalizes Firestore timestamps, Date instances, or strings into ISO strings.
 */
function formatTimestamp(ts: unknown): string | null {
  if (!ts) return null;
  if (
    typeof ts === "object" &&
    ts !== null &&
    "toDate" in ts &&
    typeof (ts as { toDate: unknown }).toDate === "function"
  ) {
    try {
      return (ts as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (ts instanceof Date) {
    return ts.toISOString();
  }
  if (typeof ts === "string") {
    return ts;
  }
  return null;
}

export const usersRouter = router({
  /**
   * Real-time availability check for a desired username (REQ-04).
   * Accessible by public callers (e.g. registration screen) without authentication.
   */
  checkUsernameAvailability: publicProcedure
    .input(z.object({ username: z.string() }))
    .query(async ({ ctx, input }) => {
      enforceTrpcRateLimit({
        ...RATE_LIMIT_POLICIES.usernameCheck,
        uid: ctx.user?.uid ?? null,
        clientIp: extractClientIp(ctx.req),
      });

      const validation = validateUsername(input.username);
      if (!validation.valid) {
        return {
          available: false,
          normalized: validation.normalized,
          reason: validation.error || "Invalid username format.",
          isCurrent: false,
        };
      }

      const { adminFirestore } = getFirebaseAdmin();
      const usernameRef = adminFirestore.collection("usernames").doc(validation.normalized);
      const docSnap = await usernameRef.get();

      if (!docSnap.exists) {
        return {
          available: true,
          normalized: validation.normalized,
          isCurrent: false,
          reason: undefined,
        };
      }

      const data = docSnap.data();
      const isCurrent = Boolean(ctx.user && data?.uid === ctx.user.uid);

      if (isCurrent) {
        return {
          available: true,
          normalized: validation.normalized,
          isCurrent: true,
          reason: undefined,
        };
      }

      return {
        available: false,
        normalized: validation.normalized,
        reason: "This username is already taken.",
        isCurrent: false,
      };
    }),

  /**
   * Concurrency-safe username claim / reservation (REQ-04).
   * Runs in an atomic Firestore transaction against /usernames/{normalizedUsername}
   * and synchronizes the claim to /users/{uid}.
   */
  claimUsername: protectedProcedure
    .input(z.object({ username: usernameZodSchema }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.isAnonymous) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Anonymous users cannot claim a username. Please register or sign in.",
        });
      }

      const validation = validateUsername(input.username);
      if (!validation.valid) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: validation.error || "Invalid username format.",
        });
      }

      const { adminFirestore } = getFirebaseAdmin();
      const targetNormalized = validation.normalized;
      const trimmedUsername = input.username.trim();

      await executeAtomicProfileMutation({
        adminFirestore,
        uid: ctx.user.uid,
        usernameAction: {
          kind: "claim",
          trimmed: trimmedUsername,
          normalized: targetNormalized,
        },
        buildInitialUserDoc: () => ({
          displayName: (ctx.user.email ? ctx.user.email.split("@")[0] : null) || "User",
          email: ctx.user.email || "",
          phoneNumber: ctx.user.phoneNumber || null,
        }),
      });

      return {
        success: true,
        username: trimmedUsername,
        normalized: targetNormalized,
      };
    }),

  /**
   * Retrieves the authenticated user's profile from Firestore (/users/{userId}).
   * If the document does not exist, auto-initializes it from Firebase Auth.
   * Anonymous sessions are rejected.
   */
  getProfile: protectedProcedure.query(async ({ ctx }): Promise<UserProfile> => {
    // Anonymous users cannot hold a registered profile
    if (ctx.user.isAnonymous) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "Anonymous users cannot have a user profile. Please register or sign in.",
      });
    }

    const { adminFirestore, adminAuth } = getFirebaseAdmin();
    const userRef = adminFirestore.collection("users").doc(ctx.user.uid);
    const docSnap = await userRef.get();

    if (docSnap.exists) {
      const data = docSnap.data()!;
      return {
        uid: ctx.user.uid,
        displayName: (data.displayName as string) ?? "",
        ...(data.username !== undefined ? { username: data.username as string | null } : {}),
        email: (data.email as string) ?? ctx.user.email ?? "",
        phoneNumber: (data.phoneNumber as string | null) ?? null,
        createdAt: formatTimestamp(data.createdAt),
        updatedAt: formatTimestamp(data.updatedAt),
      };
    }

    // Auto-initialize profile document if missing
    let authUserRecord;
    try {
      authUserRecord = await adminAuth.getUser(ctx.user.uid);
    } catch (err) {
      console.warn("Could not retrieve Firebase Auth record during profile auto-initialization:", err);
    }

    // Check if the user is anonymous according to Auth provider data
    if (authUserRecord && authUserRecord.providerData.length === 0 && !authUserRecord.email) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "Anonymous users cannot have a user profile.",
      });
    }

    const displayName =
      authUserRecord?.displayName?.trim() ||
      (authUserRecord?.email ? authUserRecord.email.split("@")[0] : "") ||
      (ctx.user.email ? ctx.user.email.split("@")[0] : "") ||
      "User";

    const email = authUserRecord?.email || ctx.user.email || "";
    const phoneNumber = authUserRecord?.phoneNumber || ctx.user.phoneNumber || null;
    const nowIso = new Date().toISOString();

    await userRef.set({
      displayName,
      email,
      phoneNumber,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      uid: ctx.user.uid,
      displayName,
      email,
      phoneNumber,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }),

  /**
   * Updates the authenticated user's profile document (/users/{userId}).
   * Input is validated strictly through updateProfileSchema.
   * Synchronizes the new displayName with Firebase Auth.
   * Anonymous sessions are rejected.
   */
  updateProfile: protectedProcedure
    .input(updateProfileSchema)
    .mutation(async ({ ctx, input }): Promise<UserProfile> => {
      // Anonymous users cannot hold or update a registered profile
      if (ctx.user.isAnonymous) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Anonymous users cannot update a user profile.",
        });
      }

      let usernameAction: UsernameAction = { kind: "preserve" };
      if (input.username === null) {
        usernameAction = { kind: "release" };
      } else if (input.username !== undefined) {
        const validation = validateUsername(input.username);
        if (!validation.valid) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: validation.error || "Invalid username format.",
          });
        }
        usernameAction = {
          kind: "claim",
          trimmed: input.username.trim(),
          normalized: validation.normalized,
        };
      }

      const { adminFirestore, adminAuth } = getFirebaseAdmin();
      const trimmedDisplayName = input.displayName.trim();

      let fallbackEmail = ctx.user.email ?? "";
      if (!fallbackEmail) {
        try {
          const authUser = await adminAuth.getUser(ctx.user.uid);
          if (authUser.email) fallbackEmail = authUser.email;
        } catch {
          // Fallback to empty string when Auth lookup unavailable
        }
      }

      const txResult = await executeAtomicProfileMutation({
        adminFirestore,
        uid: ctx.user.uid,
        usernameAction,
        buildInitialUserDoc: () => ({
          displayName: trimmedDisplayName,
          email: fallbackEmail,
          phoneNumber:
            input.phoneNumber !== undefined
              ? input.phoneNumber
                ? input.phoneNumber.trim()
                : null
              : null,
        }),
        existingUpdates: () => ({
          displayName: trimmedDisplayName,
          ...(input.phoneNumber !== undefined
            ? { phoneNumber: input.phoneNumber ? input.phoneNumber.trim() : null }
            : {}),
        }),
      });

      // Synchronize displayName to Firebase Auth outside transaction callbacks
      try {
        await adminAuth.updateUser(ctx.user.uid, {
          displayName: trimmedDisplayName,
        });
      } catch (authErr) {
        console.error("Failed to synchronize displayName to Firebase Auth:", authErr);
      }

      return {
        uid: ctx.user.uid,
        displayName: txResult.displayName,
        username: txResult.username,
        email: txResult.email,
        phoneNumber: txResult.phoneNumber,
        createdAt: txResult.createdAtIso,
        updatedAt: txResult.nowIso,
      };
    }),

  /**
   * Authoritatively checks the user's email and phone verification status against Firebase Auth.
   */
  getVerificationStatus: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.isAnonymous) {
      return {
        isAnonymous: true,
        emailVerified: false,
        email: "",
        phoneNumber: null,
        phoneVerified: false,
      };
    }

    let email = ctx.user.email ?? "";
    let emailVerified = false;
    let phoneNumber: string | null = null;
    let phoneVerified = false;

    try {
      const userRecord = ctx._getAuthUserRecord
        ? await ctx._getAuthUserRecord(ctx.user.uid)
        : await getFirebaseAdmin().adminAuth.getUser(ctx.user.uid);

      if (userRecord) {
        emailVerified = Boolean(userRecord.emailVerified);
        if (userRecord.email) email = userRecord.email;
        if (userRecord.phoneNumber) {
          phoneNumber = userRecord.phoneNumber;
          phoneVerified = Boolean(phoneNumber && phoneNumber.trim().length > 0);
        }
      }
    } catch (err) {
      console.warn("Could not fetch user record from Firebase Admin:", err);
      // Fail closed: do not fall back to stale or unverified token claims
      emailVerified = false;
      phoneNumber = null;
      phoneVerified = false;
    }

    return {
      isAnonymous: false,
      email,
      emailVerified,
      phoneNumber,
      phoneVerified,
    };
  }),
});
