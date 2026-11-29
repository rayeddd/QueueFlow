import "server-only";
import crypto from "crypto";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { FieldValue } from "firebase-admin/firestore";
import { router, protectedProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export const notificationCategoriesSchema = z.object({
  queueProximity: z.boolean().default(true),
  announcements: z.boolean().default(true),
  appointmentReminders: z.boolean().default(true),
});

export type NotificationCategories = z.infer<typeof notificationCategoriesSchema>;

/**
 * Computes a deterministic SHA-256 hash for an FCM device token.
 * Used as the document ID in the server-side device_installations collection.
 */
export function hashDeviceToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export const tokenHashSchema = z.string().regex(/^[0-9a-f]{64}$/, "Valid token hash required");

export const notificationsRouter = router({
  /**
   * Registers or updates a device installation token.
   * Authoritative owner UID is strictly derived from the verified Firebase Auth context (ctx.user.uid).
   * Supports both anonymous guest attendees and registered users.
   * Atomically reassigns ownership if the same physical device token was previously registered to another account.
   */
  registerDevice: protectedProcedure
    .input(
      z.object({
        token: z.string().min(10, "Valid device token required").max(4096),
        platform: z.enum(["web", "android"]).default("web"),
        categories: notificationCategoriesSchema.optional(),
        expectedUid: z.string().optional(),
        previousToken: z.string().min(10).max(4096).optional(),
        previousTokenHash: tokenHashSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // 1. Expected identity assertion check (negative assertion against authenticated UID)
      if (input.expectedUid && input.expectedUid !== ctx.user.uid) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Authenticated identity does not match expected identity assertion.",
        });
      }

      const { adminFirestore } = getFirebaseAdmin();
      const tokenHash = hashDeviceToken(input.token);
      const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);

      const prevHashCandidate =
        input.previousToken && input.previousToken !== input.token
          ? hashDeviceToken(input.previousToken)
          : input.previousTokenHash && input.previousTokenHash !== tokenHash
          ? input.previousTokenHash
          : null;
      const prevRef = prevHashCandidate
        ? adminFirestore.collection("device_installations").doc(prevHashCandidate)
        : null;

      // 2. Inherit existing user preferences if categories not provided, but NEVER mutate user preferences doc
      let categories = input.categories;
      if (!categories) {
        const userPrefRef = adminFirestore
          .collection("users")
          .doc(ctx.user.uid)
          .collection("preferences")
          .doc("notifications");
        const prefSnap = await userPrefRef.get();
        if (prefSnap.exists && prefSnap.data()?.categories) {
          const prefData = prefSnap.data()!.categories;
          categories = {
            queueProximity: prefData.queueProximity !== false,
            announcements: prefData.announcements !== false,
            appointmentReminders: prefData.appointmentReminders !== false,
          };
        } else {
          categories = {
            queueProximity: true,
            announcements: true,
            appointmentReminders: true,
          };
        }
      }

      // 3. Atomically perform previous-token pruning and replacement registration
      await adminFirestore.runTransaction(async (tx) => {
        // Reads must precede writes in Firestore transactions
        const existingSnap = await tx.get(installationRef);

        let shouldDeletePrev = false;
        if (prevRef) {
          const prevSnap = await tx.get(prevRef);
          if (prevSnap.exists && prevSnap.data()?.userId === ctx.user.uid) {
            shouldDeletePrev = true;
          }
        }

        // Writes
        if (shouldDeletePrev && prevRef) {
          tx.delete(prevRef);
        }

        const dataToSet: Record<string, unknown> = {
          token: input.token,
          tokenHash,
          userId: ctx.user.uid,
          platform: input.platform,
          categories,
          updatedAt: FieldValue.serverTimestamp(),
          lastSeenAt: FieldValue.serverTimestamp(),
        };

        if (!existingSnap.exists) {
          dataToSet.createdAt = FieldValue.serverTimestamp();
        }

        tx.set(installationRef, dataToSet, { merge: true });
      });

      // NOTE: We DO NOT mutate users/{ctx.user.uid}/preferences/notifications here.
      // Device registration is strictly decoupled from user preference management per Stage 3D.2.

      return {
        success: true,
        tokenHash,
      };
    }),

  /**
   * Unregisters a device token (or opaque SHA-256 tokenHash) for the calling user
   * (e.g. when disabling push or logging out, even if the raw token is not yet in memory).
   * Only deletes the targeted installation if it currently belongs to ctx.user.uid.
   */
  unregisterDevice: protectedProcedure
    .input(
      z
        .object({
          token: z.string().min(10, "Valid device token required").max(4096).optional(),
          tokenHash: tokenHashSchema.optional(),
          expectedUid: z.string().optional(),
        })
        .refine((data) => Boolean(data.token || data.tokenHash), {
          message: "Valid device token or token hash required",
        })
    )
    .mutation(async ({ ctx, input }) => {
      // 1. Expected identity assertion check
      if (input.expectedUid && input.expectedUid !== ctx.user.uid) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Authenticated identity does not match expected identity assertion.",
        });
      }

      const { adminFirestore } = getFirebaseAdmin();
      const tokenHash = input.token ? hashDeviceToken(input.token) : input.tokenHash!;
      const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);

      const snap = await installationRef.get();
      if (snap.exists) {
        if (snap.data()?.userId !== ctx.user.uid) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Not authorized to unregister device installation belonging to another user.",
          });
        }
        await installationRef.delete();
      }

      return { success: true };
    }),

  /**
   * Updates authoritative notification category preferences for the calling user
   * and synchronizes all of their active device installations atomically/in batches.
   */
  updatePreferences: protectedProcedure
    .input(
      z.object({
        token: z.string().min(10).max(4096).optional(),
        categories: notificationCategoriesSchema,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();

      // If specific token is provided, verify caller owns it before updating
      if (input.token) {
        const tokenHash = hashDeviceToken(input.token);
        const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);
        const snap = await installationRef.get();
        if (snap.exists && snap.data()?.userId !== ctx.user.uid) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Not authorized to update preferences for this device.",
          });
        }
      }

      const userPrefRef = adminFirestore
        .collection("users")
        .doc(ctx.user.uid)
        .collection("preferences")
        .doc("notifications");

      const userDevicesSnap = await adminFirestore
        .collection("device_installations")
        .where("userId", "==", ctx.user.uid)
        .get();

      // Write authoritative user preferences and sync all user device installations
      const MAX_BATCH_OPS = 450;
      const firstBatch = adminFirestore.batch();
      firstBatch.set(
        userPrefRef,
        {
          categories: input.categories,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const firstChunk = userDevicesSnap.docs.slice(0, MAX_BATCH_OPS - 1);
      for (const devDoc of firstChunk) {
        firstBatch.update(devDoc.ref, {
          categories: input.categories,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await firstBatch.commit();

      for (let i = MAX_BATCH_OPS - 1; i < userDevicesSnap.docs.length; i += MAX_BATCH_OPS) {
        const chunk = userDevicesSnap.docs.slice(i, i + MAX_BATCH_OPS);
        const batch = adminFirestore.batch();
        for (const devDoc of chunk) {
          batch.update(devDoc.ref, {
            categories: input.categories,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        await batch.commit();
      }

      return { success: true, categories: input.categories };
    }),

  /**
   * Retrieves server-synchronized notification category preferences for the calling user.
   */
  getPreferences: protectedProcedure
    .input(
      z
        .object({
          token: z.string().min(10).max(4096).optional(),
        })
        .optional()
    )
    .query(async ({ ctx, input }): Promise<{ categories: NotificationCategories }> => {
      const { adminFirestore } = getFirebaseAdmin();

      // If token provided, enforce ownership before checking preferences
      let deviceCategories: NotificationCategories | null = null;
      if (input?.token) {
        const tokenHash = hashDeviceToken(input.token);
        const snap = await adminFirestore.collection("device_installations").doc(tokenHash).get();
        if (snap.exists) {
          const data = snap.data();
          if (data?.userId && data.userId !== ctx.user.uid) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Not authorized to view preferences for this device.",
            });
          }
          if (data?.categories) {
            deviceCategories = {
              queueProximity: data.categories.queueProximity !== false,
              announcements: data.categories.announcements !== false,
              appointmentReminders: data.categories.appointmentReminders !== false,
            };
          }
        }
      }

      const userPrefRef = adminFirestore
        .collection("users")
        .doc(ctx.user.uid)
        .collection("preferences")
        .doc("notifications");

      const snap = await userPrefRef.get();
      if (snap.exists) {
        const data = snap.data();
        if (data?.categories) {
          return {
            categories: {
              queueProximity: data.categories.queueProximity !== false,
              announcements: data.categories.announcements !== false,
              appointmentReminders: data.categories.appointmentReminders !== false,
            },
          };
        }
      }

      if (deviceCategories) {
        return { categories: deviceCategories };
      }

      return {
        categories: {
          queueProximity: true,
          announcements: true,
          appointmentReminders: true,
        },
      };
    }),
});
