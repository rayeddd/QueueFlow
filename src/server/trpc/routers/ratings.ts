import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { router, publicProcedure, protectedProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

const DEFAULT_REVIEWS_LIMIT = 10;
const MAX_REVIEWS_LIMIT = 50;
const MIN_CURSOR_SECRET_BYTES = 32;
const MIN_CURSOR_SECRET_UNIQUE_BYTES = 8;
const INVALID_CURSOR_SECRET_MESSAGE =
  "Ratings pagination cursor secret is missing or invalid on the server.";

/**
 * Generates an opaque, non-identifying review ID scoped to an event so public responses
 * never expose the underlying Firebase user UID.
 */
function toOpaqueReviewId(eventId: string, rawDocId: string): string {
  return `rev_${createHash("sha256").update(`${eventId}:${rawDocId}`).digest("hex").slice(0, 16)}`;
}

/**
 * Validates `RATINGS_CURSOR_SECRET` (minimum 32 bytes of non-trivial random material)
 * and derives a deterministic 256-bit AES-GCM key via HKDF-SHA256 without logging secrets.
 */
export function deriveRatingsCursorKey(secret: string | undefined): Buffer {
  if (typeof secret !== "string") {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: INVALID_CURSOR_SECRET_MESSAGE,
    });
  }

  const trimmed = secret.trim();
  if (
    trimmed.length === 0 ||
    /^(replace-with|your-|changeme|example)/i.test(trimmed)
  ) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: INVALID_CURSOR_SECRET_MESSAGE,
    });
  }

  let rawMaterial: Buffer;
  if (/^[0-9a-fA-F]+$/.test(trimmed)) {
    if (trimmed.length % 2 !== 0) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: INVALID_CURSOR_SECRET_MESSAGE,
      });
    }
    rawMaterial = Buffer.from(trimmed, "hex");
  } else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed) && trimmed.length % 4 !== 1) {
    const encoding = trimmed.includes("-") || trimmed.includes("_") ? "base64url" : "base64";
    rawMaterial = Buffer.from(trimmed, encoding);
  } else {
    rawMaterial = Buffer.from(trimmed, "utf8");
  }

  const distinctByteCount = new Set(rawMaterial).size;
  if (
    rawMaterial.length < MIN_CURSOR_SECRET_BYTES ||
    distinctByteCount < MIN_CURSOR_SECRET_UNIQUE_BYTES
  ) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: INVALID_CURSOR_SECRET_MESSAGE,
    });
  }

  return Buffer.from(
    hkdfSync(
      "sha256",
      rawMaterial,
      "queueflow-ratings-cursor-v1",
      "aes-256-gcm",
      MIN_CURSOR_SECRET_BYTES
    )
  );
}

function getCursorSecretKey(): Buffer {
  return deriveRatingsCursorKey(process.env.RATINGS_CURSOR_SECRET);
}

function encodeReviewCursor(eventId: string, docId: string): string {
  const key = getCursorSecretKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const payload = JSON.stringify({ e: eventId, d: docId });
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

function decodeReviewCursor(cursor: string, expectedEventId: string): string {
  // Resolve server secret outside cursor-parse catch so misconfiguration fails closed as INTERNAL_SERVER_ERROR.
  const key = getCursorSecretKey();
  try {
    const raw = Buffer.from(cursor, "base64url");
    if (raw.length < 29) {
      throw new Error("Cursor too short");
    }
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as { e?: unknown; d?: unknown };
    if (
      parsed.e !== expectedEventId ||
      typeof parsed.d !== "string" ||
      parsed.d.length === 0
    ) {
      throw new Error("Invalid cursor payload");
    }
    return parsed.d;
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid reviews cursor.",
    });
  }
}

function hasConsistentMetrics(
  metrics: Record<string, unknown> | undefined,
  isUpdate: boolean,
  oldScore: number
): boolean {
  if (!metrics || typeof metrics !== "object") {
    return false;
  }

  const count = metrics.count;
  const totalScore = metrics.totalScore;
  const average = metrics.average;

  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    return false;
  }

  if (count === 0) {
    return !isUpdate && (totalScore === undefined || totalScore === 0);
  }

  if (
    typeof totalScore !== "number" ||
    !Number.isFinite(totalScore) ||
    totalScore < count ||
    totalScore > count * 5
  ) {
    return false;
  }

  if (isUpdate) {
    if (!Number.isInteger(oldScore) || oldScore < 1 || oldScore > 5) {
      return false;
    }
    const remainingCount = count - 1;
    const remainingTotal = totalScore - oldScore;
    if (remainingTotal < remainingCount || remainingTotal > remainingCount * 5) {
      return false;
    }
  }

  if (typeof average === "number" && Number.isFinite(average)) {
    const expectedAvg = Math.round((totalScore / count) * 100) / 100;
    if (Math.abs(expectedAvg - average) > 0.02) {
      return false;
    }
  }

  return true;
}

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
        const isEventHost =
          typeof eventData?.hostUserId === "string" && eventData.hostUserId === callerUid;

        if (!isEventHost) {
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

          // 2. Check event-scoped ticket completion eligibility
          // Any visitor (anonymous or registered) with at least 1 COMPLETED ticket may rate
          const ticketsSnap = await eventRef
            .collection("tickets")
            .where("attendee.userId", "==", callerUid)
            .where("status", "==", "COMPLETED")
            .limit(1)
            .get();

          const completedTicket = ticketsSnap.docs[0];

          if (completedTicket) {
            canRate = true;
            eligibleTicketId = completedTicket.id;
          }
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

        const ratingRef = eventRef.collection("ratings").doc(callerUid);
        const eligibleTicketQuery = eventRef
          .collection("tickets")
          .where("attendee.userId", "==", callerUid)
          .where("status", "==", "COMPLETED")
          .limit(1);

        // Atomic transaction: read event, existing rating, and completed-ticket eligibility before writes
        return await adminFirestore.runTransaction(async (transaction) => {
          const [eventSnap, ratingSnap, eligibleTicketsSnap] = await Promise.all([
            transaction.get(eventRef),
            transaction.get(ratingRef),
            transaction.get(eligibleTicketQuery),
          ]);

          if (!eventSnap.exists) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Event not found.",
            });
          }

          const eventData = eventSnap.data();
          if (
            typeof eventData?.hostUserId === "string" &&
            eventData.hostUserId === callerUid
          ) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Event hosts cannot rate their own event.",
            });
          }

          const completedTicket = eligibleTicketsSnap.docs[0];
          if (!completedTicket) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message:
                "Only attendees with a completed ticket or appointment for this event are eligible to submit a rating.",
            });
          }

          const metricsRecord = eventData?.ratingMetrics as Record<string, unknown> | undefined;
          const isUpdate = ratingSnap.exists;
          const oldScore = isUpdate ? Number(ratingSnap.data()?.score) || 0 : 0;

          let nextCount: number;
          let nextTotalScore: number;

          if (hasConsistentMetrics(metricsRecord, isUpdate, oldScore)) {
            const currentCount = Number(metricsRecord!.count);
            const currentTotalScore = Number(metricsRecord!.totalScore ?? 0);

            if (isUpdate) {
              nextCount = currentCount;
              nextTotalScore = currentTotalScore - oldScore + input.score;
            } else {
              nextCount = currentCount + 1;
              nextTotalScore = currentTotalScore + input.score;
            }
          } else {
            // Recovery path for legacy events missing totalScore or with inconsistent aggregates
            const allRatingsSnap = await transaction.get(eventRef.collection("ratings"));
            let otherCount = 0;
            let otherTotal = 0;
            for (const docSnap of allRatingsSnap.docs) {
              if (docSnap.id === callerUid) continue;
              const docScore = Number(docSnap.data()?.score);
              if (Number.isInteger(docScore) && docScore >= 1 && docScore <= 5) {
                otherCount += 1;
                otherTotal += docScore;
              }
            }
            nextCount = otherCount + 1;
            nextTotalScore = otherTotal + input.score;
          }

          if (isUpdate) {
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
   * Public paginated list of attendee reviews with opaque non-identifying IDs (REQ-07).
   * Uses cursor pagination ordered by createdAt desc and __name__ desc tie-breaker.
   * Excludes Firebase UID, email, and ticketId for attendee privacy.
   */
  listReviews: publicProcedure
    .input(
      z.object({
        eventId: z.string().min(1, "Event ID is required"),
        limit: z.number().int().min(1).max(MAX_REVIEWS_LIMIT).default(DEFAULT_REVIEWS_LIMIT),
        cursor: z.string().min(1, "Cursor must not be empty").max(512, "Invalid reviews cursor").optional(),
      })
    )
    .query(async ({ input }): Promise<{ reviews: ReviewItemOutput[]; nextCursor: string | null }> => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Event not found.",
        });
      }

      let reviewsQuery = eventRef
        .collection("ratings")
        .orderBy("createdAt", "desc")
        .orderBy("__name__", "desc");

      if (input.cursor) {
        const cursorDocId = decodeReviewCursor(input.cursor, input.eventId);
        const cursorSnap = await eventRef.collection("ratings").doc(cursorDocId).get();
        const cursorData = cursorSnap.exists ? cursorSnap.data() : undefined;
        if (
          !cursorSnap.exists ||
          cursorData?.createdAt === undefined ||
          cursorData?.createdAt === null
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid reviews cursor.",
          });
        }
        try {
          reviewsQuery = reviewsQuery.startAfter(cursorSnap);
        } catch {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid reviews cursor.",
          });
        }
      }

      const ratingsSnap = await reviewsQuery.limit(input.limit + 1).get();
      const hasMore = ratingsSnap.docs.length > input.limit;
      const pageDocs = hasMore ? ratingsSnap.docs.slice(0, input.limit) : ratingsSnap.docs;

      const reviews: ReviewItemOutput[] = pageDocs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: toOpaqueReviewId(input.eventId, docSnap.id),
          score: Math.min(5, Math.max(1, Number(data.score) || 5)),
          comment: typeof data.comment === "string" ? data.comment : null,
          createdAt: formatTimestamp(data.createdAt),
        };
      });

      const lastDoc = pageDocs[pageDocs.length - 1];
      const nextCursor = hasMore && lastDoc ? encodeReviewCursor(input.eventId, lastDoc.id) : null;

      return { reviews, nextCursor };
    }),
});
