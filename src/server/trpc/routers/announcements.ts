import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, registeredProcedure, protectedProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { dispatchAnnouncementPush } from "@/server/notifications/dispatcher";

export type ReactionType = "LIKE" | "DISLIKE";

export interface AnnouncementItemOutput {
  id: string;
  eventId: string;
  authorId: string;
  authorDisplayName: string;
  content: string;
  metrics: {
    likeCount: number;
    dislikeCount: number;
  };
  userReaction: ReactionType | null;
  createdAt: string;
}

function formatTimestamp(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  if (
    typeof ts === "object" &&
    ts !== null &&
    "toDate" in ts &&
    typeof (ts as { toDate: unknown }).toDate === "function"
  ) {
    try {
      return (ts as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (ts instanceof Date) {
    return ts.toISOString();
  }
  if (typeof ts === "string") {
    return ts;
  }
  return new Date().toISOString();
}

export const announcementsRouter = router({
  /**
   * Public list of event announcements (REQ-03).
   * Accessible by public visitors, guests, and registered users.
   * If caller is authenticated, returns their active reaction (LIKE, DISLIKE, or null).
   */
  list: publicProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        limit: z.number().int().min(1).max(50).default(20),
      })
    )
    .query(async ({ ctx, input }): Promise<{ announcements: AnnouncementItemOutput[] }> => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Event not found.",
        });
      }

      const announcementsSnap = await eventRef
        .collection("announcements")
        .orderBy("createdAt", "desc")
        .limit(input.limit)
        .get();

      // Retrieve caller's existing reactions if authenticated
      const userReactionsMap = new Map<string, ReactionType>();
      if (ctx.user?.uid) {
        const callerUid = ctx.user.uid;
        const reactionPromises = announcementsSnap.docs.map(async (doc) => {
          try {
            const reactionSnap = await doc.ref.collection("reactions").doc(callerUid).get();
            if (reactionSnap.exists) {
              const data = reactionSnap.data();
              if (data?.type === "LIKE" || data?.type === "DISLIKE") {
                userReactionsMap.set(doc.id, data.type);
              }
            }
          } catch (err) {
            console.warn(`Could not fetch reaction for announcement ${doc.id}:`, err);
          }
        });
        await Promise.all(reactionPromises);
      }

      const announcements: AnnouncementItemOutput[] = announcementsSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        const metrics = data.metrics || {};
        const likeCount = Math.max(0, Number(metrics.likeCount) || 0);
        const dislikeCount = Math.max(0, Number(metrics.dislikeCount) || 0);

        return {
          id: docSnap.id,
          eventId: input.eventId,
          authorId: data.authorId || "",
          authorDisplayName: data.authorDisplayName || "Event Host",
          content: data.content || data.text || "",
          metrics: {
            likeCount,
            dislikeCount,
          },
          userReaction: userReactionsMap.get(docSnap.id) || null,
          createdAt: formatTimestamp(data.createdAt),
        };
      });

      return { announcements };
    }),

  /**
   * Post a new announcement on an event.
   * Strictly authorized for the event host (`event.hostUserId === ctx.user.uid`).
   */
  post: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        content: z
          .string()
          .trim()
          .min(1, "Announcement content cannot be empty.")
          .max(1000, "Announcement content cannot exceed 1000 characters."),
      })
    )
    .mutation(async ({ ctx, input }): Promise<AnnouncementItemOutput> => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Event not found.",
        });
      }

      const eventData = eventSnap.data();
      if (!eventData?.hostUserId || eventData.hostUserId !== ctx.user.uid) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the event host can publish announcements.",
        });
      }

      // Fetch host public display name
      let authorDisplayName = "Event Host";
      try {
        const hostProfileSnap = await adminFirestore.collection("users").doc(ctx.user.uid).get();
        if (hostProfileSnap.exists) {
          const profileData = hostProfileSnap.data();
          if (profileData?.displayName && typeof profileData.displayName === "string") {
            authorDisplayName = profileData.displayName.trim();
          }
        }
      } catch (err) {
        console.warn("Could not fetch host profile for announcement author:", err);
      }

      const announcementRef = eventRef.collection("announcements").doc();
      const now = new Date().toISOString();

      await announcementRef.set({
        eventId: input.eventId,
        authorId: ctx.user.uid,
        authorDisplayName,
        content: input.content,
        text: input.content,
        metrics: {
          likeCount: 0,
          dislikeCount: 0,
        },
        createdAt: FieldValue.serverTimestamp(),
      });

      // Post-announcement FCM push dispatch to active ticket holders (awaited non-fatally for serverless reliability)
      try {
        await dispatchAnnouncementPush(input.eventId, eventData.title || "QueueFlow", {
          id: announcementRef.id,
          content: input.content,
          authorId: ctx.user.uid,
        });
      } catch (err) {
        console.error("Post-announcement push failed:", err);
      }

      return {
        id: announcementRef.id,
        eventId: input.eventId,
        authorId: ctx.user.uid,
        authorDisplayName,
        content: input.content,
        metrics: {
          likeCount: 0,
          dislikeCount: 0,
        },
        userReaction: null,
        createdAt: now,
      };
    }),

  /**
   * React (LIKE or DISLIKE) to an announcement (REQ-03).
   * Strictly requires a registered QueueFlow account (DEC-03) to prevent anonymous vote stuffing.
   * Atomic Firestore transaction prevents race conditions and negative counts.
   * If the user sends the same reaction type, it toggles off (removes reaction).
   */
  react: registeredProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        announcementId: z.string().min(1, "Announcement ID is required"),
        type: z.enum(["LIKE", "DISLIKE"]),
      })
    )
    .mutation(
      async ({
        ctx,
        input,
      }): Promise<{
        announcementId: string;
        userReaction: ReactionType | null;
        metrics: { likeCount: number; dislikeCount: number };
      }> => {
        const { adminFirestore } = getFirebaseAdmin();
        const eventRef = adminFirestore.collection("events").doc(input.eventId);
        const announcementRef = eventRef.collection("announcements").doc(input.announcementId);
        const reactionRef = announcementRef.collection("reactions").doc(ctx.user.uid);

        return await adminFirestore.runTransaction(async (t) => {
          // 1. Reads must come before all writes in Firestore transactions
          const [eventSnap, announcementSnap, reactionSnap] = await Promise.all([
            t.get(eventRef),
            t.get(announcementRef),
            t.get(reactionRef),
          ]);

          if (!eventSnap.exists) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Event not found.",
            });
          }

          if (!announcementSnap.exists) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Announcement not found.",
            });
          }

          const announcementData = announcementSnap.data();
          const currentMetrics = announcementData?.metrics || {};
          let currentLikes = Math.max(0, Number(currentMetrics.likeCount) || 0);
          let currentDislikes = Math.max(0, Number(currentMetrics.dislikeCount) || 0);

          let currentReaction: ReactionType | null = null;
          if (reactionSnap.exists) {
            const rData = reactionSnap.data();
            if (rData?.type === "LIKE" || rData?.type === "DISLIKE") {
              currentReaction = rData.type;
            }
          }

          let nextReaction: ReactionType | null = null;

          // 2. Evaluate state transition
          if (currentReaction === input.type) {
            // Case A: User clicked their current active reaction -> Toggle Off (Remove)
            nextReaction = null;
            if (input.type === "LIKE") {
              currentLikes = Math.max(0, currentLikes - 1);
            } else {
              currentDislikes = Math.max(0, currentDislikes - 1);
            }
            t.delete(reactionRef);
          } else if (currentReaction === null) {
            // Case B: User has no active reaction -> Add new reaction
            nextReaction = input.type;
            if (input.type === "LIKE") {
              currentLikes += 1;
            } else {
              currentDislikes += 1;
            }
            t.set(reactionRef, {
              userId: ctx.user.uid,
              type: input.type,
              updatedAt: FieldValue.serverTimestamp(),
            });
          } else {
            // Case C: User is switching reaction (LIKE -> DISLIKE or DISLIKE -> LIKE)
            nextReaction = input.type;
            if (input.type === "LIKE") {
              currentLikes += 1;
              currentDislikes = Math.max(0, currentDislikes - 1);
            } else {
              currentDislikes += 1;
              currentLikes = Math.max(0, currentLikes - 1);
            }
            t.set(reactionRef, {
              userId: ctx.user.uid,
              type: input.type,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          // 3. Atomically update metrics on announcement document
          const updatedMetrics = {
            likeCount: currentLikes,
            dislikeCount: currentDislikes,
          };

          t.update(announcementRef, {
            metrics: updatedMetrics,
          });

          return {
            announcementId: input.announcementId,
            userReaction: nextReaction,
            metrics: updatedMetrics,
          };
        });
      }
    ),
});

