import "server-only";
import { TRPCError } from "@trpc/server";
import { FieldValue } from "firebase-admin/firestore";
import { router, protectedProcedure } from "../trpc";
import { updateProfileSchema, type UserProfile } from "@/lib/auth/profile-schema";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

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

      const { adminFirestore, adminAuth } = getFirebaseAdmin();
      const userRef = adminFirestore.collection("users").doc(ctx.user.uid);
      const docSnap = await userRef.get();
      const nowIso = new Date().toISOString();

      const trimmedDisplayName = input.displayName.trim();
      const updatePayload: Record<string, unknown> = {
        displayName: trimmedDisplayName,
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (input.phoneNumber !== undefined) {
        updatePayload.phoneNumber = input.phoneNumber ? input.phoneNumber.trim() : null;
      }

      let email = ctx.user.email ?? "";
      let createdAtIso = nowIso;
      let finalPhoneNumber: string | null = (updatePayload.phoneNumber as string | null) ?? null;

      if (!docSnap.exists) {
        // Auto-initialize profile document with update payload
        try {
          const authUser = await adminAuth.getUser(ctx.user.uid);
          if (authUser.email) email = authUser.email;
        } catch {
          // Fallback to token email
        }

        await userRef.set({
          displayName: trimmedDisplayName,
          email,
          phoneNumber: finalPhoneNumber,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        const existing = docSnap.data()!;
        email = (existing.email as string) ?? email;
        createdAtIso = formatTimestamp(existing.createdAt) ?? nowIso;
        if (input.phoneNumber === undefined) {
          finalPhoneNumber = (existing.phoneNumber as string | null) ?? null;
        }

        await userRef.set(updatePayload, { merge: true });
      }

      // Synchronize displayName to Firebase Auth
      try {
        await adminAuth.updateUser(ctx.user.uid, {
          displayName: trimmedDisplayName,
        });
      } catch (authErr) {
        console.error("Failed to synchronize displayName to Firebase Auth:", authErr);
      }

      return {
        uid: ctx.user.uid,
        displayName: trimmedDisplayName,
        email,
        phoneNumber: finalPhoneNumber,
        createdAt: createdAtIso,
        updatedAt: nowIso,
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
