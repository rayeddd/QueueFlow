import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, protectedProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export interface UserRatingOutput {
  score: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface RatingSummaryOutput {
  eventId: string;
  average: number;
  count: number;
  userRating: UserRatingOutput | null;
  canRate: boolean;
  eligibleTicketId: string | null;
}

export interface ReviewItemOutput {
  id: string;
  score: number;
  comment: string | null;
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

export const ratingsRouter = router({
  /**
   * Public summary of event ratings (REQ-07).
   * Accessible by public visitors, guests, and registered users.
   * If caller is authenticated, checks for completed ticket eligibility
   * and returns the caller's active rating if already submitted.
   * Zero private ticket details of other users are ever exposed.
   */
  getSummary: publicProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
      })
    )
    .query(async ({ ctx, input }): Promise<RatingSummaryOutput> => {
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
      const metrics = eventData?.ratingMetrics || {};
      const average = Math.max(0, Number(metrics.average) || 0);
      const count = Math.max(0, Number(metrics.count) || 0);

      let userRating: UserRatingOutput | null = null;
      let canRate = false;
      let eligibleTicketId: string | null = null;

      if (ctx.user?.uid) {
        const callerUid = ctx.user.uid;

        // 1. Check for existing rating by this user
        const ratingSnap = await eventRef.collection("ratings").doc(callerUid).get();
        if (ratingSnap.exists) {
          const rData = ratingSnap.data();
          userRating = {
            score: Number(rData?.score) || 0,
            comment: typeof rData?.comment === "string" ? rData.comment : null,
            createdAt: formatTimestamp(rData?.createdAt),
            updatedAt: rData?.updatedAt ? formatTimestamp(rData.updatedAt) : null,
          };
        }

        // 2. Check ticket completion eligibility
        // Any visitor (anonymous or registered) with at least 1 COMPLETED ticket may rate
        const ticketsSnap = await adminFirestore
          .collectionGroup("tickets")
          .where("attendee.userId", "==", callerUid)
          .get();

        const completedTicket = ticketsSnap.docs.find((doc) => {
          const parts = doc.ref.path.split("/");
          const isSameEvent =
            parts.length >= 4 && parts[0] === "events" && parts[1] === input.eventId;
          return isSameEvent && doc.data()?.status === "COMPLETED";
        });

        if (completedTicket) {
          canRate = true;
          eligibleTicketId = completedTicket.id;
        }
      }

      return {
        eventId: input.eventId,
        average,
        count,
        userRating,
        canRate,
        eligibleTicketId,
      };
    }),

  /**
   * Submit or update an event rating (REQ-07).
   * Authenticated by Firebase UID (supports anonymous and registered users).
   * Strictly verifies server-side that the caller has at least one COMPLETED ticket for the event.
   * Atomically recalculates the event's aggregate average and count in a Firestore transaction.
   * Enforces at most one rating per user per event (updating previous score if already rated).
   */
  submit: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        score: z
          .number()
          .int("Rating score must be an integer between 1 and 5")
          .min(1, "Rating score must be at least 1 star")
          .max(5, "Rating score cannot exceed 5 stars"),
        comment: z
          .string()
          .max(500, "Feedback comment cannot exceed 500 characters")
          .optional(),
      })
    )
    .mutation(
      async ({
        ctx,
        input,
      }): Promise<{
        eventId: string;
        score: number;
        comment: string | null;
        isUpdate: boolean;
        metrics: {
          average: number;
          count: number;
        };
      }> => {
        const { adminFirestore } = getFirebaseAdmin();
        const eventRef = adminFirestore.collection("events").doc(input.eventId);
        const callerUid = ctx.user.uid;

        // 1. Verify caller has a COMPLETED ticket for this event
        const ticketsSnap = await adminFirestore
          .collectionGroup("tickets")
          .where("attendee.userId", "==", callerUid)
          .get();

        const completedTicket = ticketsSnap.docs.find((doc) => {
          const parts = doc.ref.path.split("/");
          const isSameEvent =
            parts.length >= 4 && parts[0] === "events" && parts[1] === input.eventId;
          return isSameEvent && doc.data()?.status === "COMPLETED";
        });

        if (!completedTicket) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message:
              "Only attendees with a completed ticket or appointment for this event are eligible to submit a rating.",
          });
        }

        const ratingRef = eventRef.collection("ratings").doc(callerUid);

        // 2. Atomic transaction to write rating and update event aggregates
        return await adminFirestore.runTransaction(async (transaction) => {
          // Reads must come before all writes in Firestore transactions
          const [eventSnap, ratingSnap] = await Promise.all([
            transaction.get(eventRef),
            transaction.get(ratingRef),
          ]);

          if (!eventSnap.exists) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Event not found.",
            });
          }

          const eventData = eventSnap.data();
          const currentMetrics = eventData?.ratingMetrics || {};
          const currentCount = Math.max(0, Number(currentMetrics.count) || 0);
          const currentTotalScore = Math.max(0, Number(currentMetrics.totalScore) || 0);

          let nextCount: number;
          let nextTotalScore: number;
          const isUpdate = ratingSnap.exists;

          if (isUpdate) {
            const existingData = ratingSnap.data();
            const oldScore = Number(existingData?.score) || 0;
            // Existing rating update: count stays the same, delta applied to total
            nextCount = Math.max(1, currentCount);
            nextTotalScore = Math.max(0, currentTotalScore - oldScore + input.score);

            transaction.set(
              ratingRef,
              {
                score: input.score,
                comment: input.comment?.trim() || null,
                ticketId: completedTicket.id,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          } else {
            // First rating by this user: increment count
            nextCount = currentCount + 1;
            nextTotalScore = currentTotalScore + input.score;

            transaction.set(ratingRef, {
              userId: callerUid,
              eventId: input.eventId,
              score: input.score,
              comment: input.comment?.trim() || null,
              ticketId: completedTicket.id,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          const rawAverage = nextCount > 0 ? nextTotalScore / nextCount : 0;
          const nextAverage = Math.round(rawAverage * 100) / 100;

          const updatedRatingMetrics = {
            average: nextAverage,
            count: nextCount,
            totalScore: nextTotalScore,
          };

          transaction.update(eventRef, {
            ratingMetrics: updatedRatingMetrics,
            updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            eventId: input.eventId,
            score: input.score,
            comment: input.comment?.trim() || null,
            isUpdate,
            metrics: {
              average: nextAverage,
              count: nextCount,
            },
          };
        });
      }
    ),

  /**
   * Public list of attendee reviews with feedback comments (REQ-07).
   * Excludes private attendee details (phone, email, ticketId) for privacy.
   */
  listReviews: publicProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        limit: z.number().int().min(1).max(50).default(10),
      })
    )
    .query(async ({ input }): Promise<{ reviews: ReviewItemOutput[] }> => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Event not found.",
        });
      }

      const ratingsSnap = await eventRef
        .collection("ratings")
        .orderBy("createdAt", "desc")
        .limit(input.limit)
        .get();

      const reviews: ReviewItemOutput[] = ratingsSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          score: Math.min(5, Math.max(1, Number(data.score) || 5)),
          comment: typeof data.comment === "string" ? data.comment : null,
          createdAt: formatTimestamp(data.createdAt),
        };
      });

      return { reviews };
    }),
});
