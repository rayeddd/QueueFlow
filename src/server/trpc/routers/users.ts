import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, protectedProcedure } from "../trpc";
import { updateProfileSchema, type UserProfile } from "@/lib/auth/profile-schema";
import { validateUsername, usernameZodSchema } from "@/lib/auth/username";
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
   * Real-time availability check for a desired username (REQ-04).
   * Accessible by public callers (e.g. registration screen) without authentication.
   */
  checkUsernameAvailability: publicProcedure
    .input(z.object({ username: z.string() }))
    .query(async ({ ctx, input }) => {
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
      const userRef = adminFirestore.collection("users").doc(ctx.user.uid);
      const targetUsernameRef = adminFirestore.collection("usernames").doc(targetNormalized);

      await adminFirestore.runTransaction(async (tx) => {
        const usernameSnap = await tx.get(targetUsernameRef);
        if (usernameSnap.exists) {
          const ownerUid = usernameSnap.data()?.uid;
          if (ownerUid !== ctx.user.uid) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Username is already taken.",
            });
          }
        }

        const userSnap = await tx.get(userRef);
        const existingData = userSnap.data();
        const currentNormalized = existingData?.normalizedUsername;

        if (currentNormalized && currentNormalized !== targetNormalized) {
          const oldUsernameRef = adminFirestore.collection("usernames").doc(currentNormalized);
          tx.delete(oldUsernameRef);
        }

        tx.set(targetUsernameRef, {
          uid: ctx.user.uid,
          createdAt: FieldValue.serverTimestamp(),
        });

        if (userSnap.exists) {
          tx.update(userRef, {
            username: trimmedUsername,
            normalizedUsername: targetNormalized,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.set(userRef, {
            displayName: (ctx.user.email ? ctx.user.email.split("@")[0] : null) || "User",
            email: ctx.user.email || "",
            phoneNumber: ctx.user.phoneNumber || null,
            username: trimmedUsername,
            normalizedUsername: targetNormalized,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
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
      let finalUsername: string | null = (docSnap.data()?.username as string | null) ?? null;

      // Handle username update if specified
      if (input.username !== undefined) {
        if (input.username === null) {
          const currentNorm = docSnap.data()?.normalizedUsername;
          if (currentNorm) {
            const oldRef = adminFirestore.collection("usernames").doc(currentNorm);
            await oldRef.delete();
          }
          updatePayload.username = null;
          updatePayload.normalizedUsername = null;
          finalUsername = null;
        } else {
          const validation = validateUsername(input.username);
          if (!validation.valid) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: validation.error || "Invalid username format.",
            });
          }
          const targetNormalized = validation.normalized;
          const trimmedUsername = input.username.trim();
          const targetRef = adminFirestore.collection("usernames").doc(targetNormalized);

          await adminFirestore.runTransaction(async (tx) => {
            const unameSnap = await tx.get(targetRef);
            if (unameSnap.exists && unameSnap.data()?.uid !== ctx.user.uid) {
              throw new TRPCError({
                code: "CONFLICT",
                message: "Username is already taken.",
              });
            }

            const currentSnap = await tx.get(userRef);
            const currentNorm = currentSnap.data()?.normalizedUsername;
            if (currentNorm && currentNorm !== targetNormalized) {
              const oldRef = adminFirestore.collection("usernames").doc(currentNorm);
              tx.delete(oldRef);
            }

            tx.set(targetRef, {
              uid: ctx.user.uid,
              createdAt: FieldValue.serverTimestamp(),
            });

            tx.set(
              userRef,
              {
                ...updatePayload,
                username: trimmedUsername,
                normalizedUsername: targetNormalized,
              },
              { merge: true }
            );
          });

          finalUsername = trimmedUsername;
        }
      }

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
          username: finalUsername,
          normalizedUsername: finalUsername ? validateUsername(finalUsername).normalized : null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (input.username === undefined || input.username === null) {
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
        username: finalUsername,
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
