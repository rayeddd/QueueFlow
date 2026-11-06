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
        token: z.string().min(10, "Valid device token required"),
        platform: z.enum(["web", "android"]).default("web"),
        categories: notificationCategoriesSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const tokenHash = hashDeviceToken(input.token);
      const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);

      const existingSnap = await installationRef.get();
      const categories = input.categories || {
        queueProximity: true,
        announcements: true,
        appointmentReminders: true,
      };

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

      await installationRef.set(dataToSet, { merge: true });

      // Synchronize to user preferences document
      const userPrefRef = adminFirestore
        .collection("users")
        .doc(ctx.user.uid)
        .collection("preferences")
        .doc("notifications");
      await userPrefRef.set(
        {
          categories,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return {
        success: true,
        tokenHash,
      };
    }),

  /**
   * Unregisters a device token for the calling user (e.g. when disabling push or logging out).
   * Only deletes the installation if it currently belongs to ctx.user.uid.
   */
  unregisterDevice: protectedProcedure
    .input(
      z.object({
        token: z.string().min(10, "Valid device token required"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const tokenHash = hashDeviceToken(input.token);
      const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);

      const snap = await installationRef.get();
      if (snap.exists && snap.data()?.userId === ctx.user.uid) {
        await installationRef.delete();
      }

      return { success: true };
    }),

  /**
   * Updates notification category preferences across the user's active device installations.
   */
  updatePreferences: protectedProcedure
    .input(
      z.object({
        token: z.string().min(10).optional(),
        categories: notificationCategoriesSchema,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();

      // If specific token is provided, update its installation doc
      if (input.token) {
        const tokenHash = hashDeviceToken(input.token);
        const installationRef = adminFirestore.collection("device_installations").doc(tokenHash);
        const snap = await installationRef.get();
        if (snap.exists) {
          if (snap.data()?.userId !== ctx.user.uid) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Not authorized to update preferences for this device.",
            });
          }
          await installationRef.update({
            categories: input.categories,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // Update user preferences doc
      const userPrefRef = adminFirestore
        .collection("users")
        .doc(ctx.user.uid)
        .collection("preferences")
        .doc("notifications");
      await userPrefRef.set(
        {
          categories: input.categories,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return { success: true, categories: input.categories };
    }),

  /**
   * Retrieves server-synchronized notification category preferences for the calling user.
   */
  getPreferences: protectedProcedure
    .input(
      z
        .object({
          token: z.string().min(10).optional(),
        })
        .optional()
    )
    .query(async ({ ctx, input }): Promise<{ categories: NotificationCategories }> => {
      const { adminFirestore } = getFirebaseAdmin();

      // If token provided, check device installation first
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
            return {
              categories: {
                queueProximity: data.categories.queueProximity !== false,
                announcements: data.categories.announcements !== false,
                appointmentReminders: data.categories.appointmentReminders !== false,
              },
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

      return {
        categories: {
          queueProximity: true,
          announcements: true,
          appointmentReminders: true,
        },
      };
    }),
});
