import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, registeredProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export interface EventCommentOutput {
  id: string;
  eventId: string;
  userId: string;
  authorId: string;
  authorDisplayName: string;
  authorUsername: string | null;
  content: string;
  text: string;
  createdAt: string;
  isHost: boolean;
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

export const commentsRouter = router({
  /**
   * Publicly readable list of event comments (DEC-03).
   * Accessible by both anonymous and registered visitors.
   */
  list: publicProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        limit: z.number().int().min(1).max(100).default(50),
      })
    )
    .query(async ({ input }): Promise<{ comments: EventCommentOutput[] }> => {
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
      const hostUserId = eventData?.hostUserId;

      const commentsSnap = await eventRef
        .collection("comments")
        .orderBy("createdAt", "asc")
        .limit(input.limit)
        .get();

      const comments: EventCommentOutput[] = commentsSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        const authorUid = data.userId || data.authorId || "";
        return {
          id: docSnap.id,
          eventId: input.eventId,
          userId: authorUid,
          authorId: authorUid,
          authorDisplayName: data.authorDisplayName || "QueueFlow User",
          authorUsername: data.authorUsername || null,
          content: data.content || data.text || "",
          text: data.text || data.content || "",
          createdAt: formatTimestamp(data.createdAt),
          isHost: Boolean(hostUserId && authorUid === hostUserId),
        };
      });

      return { comments };
    }),

  /**
   * Post a new comment on an event (REQ-02 / DEC-03).
   * Strictly requires a registered QueueFlow account. Anonymous sessions are rejected.
   */
  post: registeredProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        content: z
          .string()
          .trim()
          .min(1, "Comment cannot be empty.")
          .max(500, "Comment cannot exceed 500 characters."),
      })
    )
    .mutation(async ({ ctx, input }): Promise<EventCommentOutput> => {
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
      const isHost = Boolean(eventData?.hostUserId && eventData.hostUserId === ctx.user.uid);

      // Fetch author profile from /users/{userId} to securely derive public display name & username
      // Never fall back to or expose user email addresses in public comment data
      let authorDisplayName = isHost ? "Event Host" : "QueueFlow User";
      let authorUsername: string | null = null;

      try {
        const userSnap = await adminFirestore.collection("users").doc(ctx.user.uid).get();
        if (userSnap.exists) {
          const userData = userSnap.data();
          if (userData?.displayName && typeof userData.displayName === "string" && userData.displayName.trim().length > 0) {
            authorDisplayName = userData.displayName.trim();
          } else if (userData?.username && typeof userData.username === "string" && userData.username.trim().length > 0) {
            authorDisplayName = userData.username.trim();
          }
          if (userData?.username && typeof userData.username === "string") {
            authorUsername = userData.username.trim();
          }
        }
      } catch (err) {
        console.warn("Could not fetch user profile for comment author:", err);
      }

      const commentRef = eventRef.collection("comments").doc();
      const now = new Date().toISOString();

      await commentRef.set({
        eventId: input.eventId,
        userId: ctx.user.uid,
        authorId: ctx.user.uid,
        authorDisplayName,
        authorUsername,
        content: input.content,
        text: input.content,
        isHost,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        id: commentRef.id,
        eventId: input.eventId,
        userId: ctx.user.uid,
        authorId: ctx.user.uid,
        authorDisplayName,
        authorUsername,
        content: input.content,
        text: input.content,
        createdAt: now,
        isHost,
      };
    }),
});

