import { z } from "zod";
import { router, protectedProcedure, hostProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue, type DocumentData, type DocumentReference } from "firebase-admin/firestore";
import { checkOperatingHours, ensureSession, getSessionDateId } from "@/server/queue/sessions";

const QUEUE_PAUSED_MESSAGE = "The queue is currently paused. Please try again shortly.";
const QUEUE_ENDED_MESSAGE = "The queue has ended for today.";
const OUTSIDE_HOURS_MESSAGE = "This event is not accepting queue joins outside its operating hours.";

export const ticketsRouter = router({
  getTicket: protectedProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      const ticketRef = adminFirestore.collection("events").doc(input.eventId).collection("tickets").doc(input.ticketId);
      const ticketSnap = await ticketRef.get();

      if (!ticketSnap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
      }

      const ticketData = ticketSnap.data()!;
      if (ticketData.attendee?.userId !== uid) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Not authorized to view this ticket" });
      }

      // Safe fields
      return {
        id: ticketSnap.id,
        type: ticketData.type,
        status: ticketData.status,
        queueData: ticketData.queueData || null,
        createdAt: ticketData.createdAt?.toDate ? ticketData.createdAt.toDate().toISOString() : null,
      };
    }),

  getMyActiveTicket: protectedProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      // 1. Fetch Event to resolve authoritative timezone and validate existence
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
      }

      const eventData = eventSnap.data()!;

      // 2. Authoritative date-resolution for current session in event timezone
      const sessionId = getSessionDateId(eventData.schedule?.timezone);

      // 3. Query caller's active tickets for this session
      // Active states are strictly WAITING, NEXT, and CALLED
      const ticketsRef = eventRef.collection("tickets");
      const activeTicketsSnap = await ticketsRef
        .where("attendee.userId", "==", uid)
        .where("sessionId", "==", sessionId)
        .where("status", "in", ["WAITING", "NEXT", "CALLED"])
        .limit(1)
        .get();

      if (activeTicketsSnap.empty) {
        return null;
      }

      const ticketDoc = activeTicketsSnap.docs[0];
      const ticketData = ticketDoc.data();

      return {
        ticketId: ticketDoc.id,
        eventId: input.eventId,
        sessionId: ticketData.sessionId,
        status: ticketData.status as "WAITING" | "NEXT" | "CALLED",
        displayToken: ticketData.queueData?.displayToken || null,
        tokenSequence: ticketData.queueData?.tokenSequence || null,
        createdAt: ticketData.createdAt?.toDate ? ticketData.createdAt.toDate().toISOString() : null,
      };
    }),

  getMyTickets: protectedProcedure.query(async ({ ctx }) => {
    const { adminFirestore } = getFirebaseAdmin();
    const uid = ctx.user.uid;

    const snap = await adminFirestore
      .collectionGroup("tickets")
      .where("attendee.userId", "==", uid)
      .get();

    if (snap.empty) {
      return {
        active: [],
        history: [],
        appointments: [],
      };
    }

    const eventRefs: DocumentReference[] = [];
    const seenEventIds = new Set<string>();

    for (const doc of snap.docs) {
      const parts = doc.ref.path.split("/");
      if (parts.length >= 2 && parts[0] === "events") {
        const eventId = parts[1];
        if (!seenEventIds.has(eventId)) {
          seenEventIds.add(eventId);
          eventRefs.push(adminFirestore.collection("events").doc(eventId));
        }
      }
    }

    const eventMeta = new Map<
      string,
      {
        title: string;
        category: string;
        hostDisplayName?: string;
        location?: { placeName?: string; address?: string };
      }
    >();

    if (eventRefs.length > 0) {
      const eventDocs = await adminFirestore.getAll(...eventRefs);
      for (const eventDoc of eventDocs) {
        if (eventDoc.exists) {
          const d = eventDoc.data()!;
          eventMeta.set(eventDoc.id, {
            title: (d.title as string) || "Untitled Event",
            category: (d.category as string) || "OTHER",
            hostDisplayName: d.hostDisplayName as string | undefined,
            location: d.location as { placeName?: string; address?: string } | undefined,
          });
        }
      }
    }

    const active: Array<{
      id: string;
      eventId: string;
      eventTitle: string;
      eventCategory: string;
      hostDisplayName?: string;
      location?: { placeName?: string; address?: string };
      status: "WAITING" | "NEXT" | "CALLED";
      displayToken: string | null;
      tokenSequence: number | null;
      sessionId: string;
      type: string;
      createdAt: string | null;
    }> = [];

    const history: Array<{
      id: string;
      eventId: string;
      eventTitle: string;
      eventCategory: string;
      hostDisplayName?: string;
      status: "COMPLETED" | "SKIPPED" | "NO_SHOW" | "CANCELLED";
      displayToken: string | null;
      tokenSequence: number | null;
      sessionId: string;
      type: string;
      createdAt: string | null;
      completedAt?: string | null;
    }> = [];

    const appointments: Array<{
      id: string;
      eventId: string;
      eventTitle: string;
      eventCategory: string;
      status: string;
      type: string;
      createdAt: string | null;
    }> = [];

    for (const doc of snap.docs) {
      const d = doc.data();
      const parts = doc.ref.path.split("/");
      const eventId = parts.length >= 2 && parts[0] === "events" ? parts[1] : "";
      const event = eventMeta.get(eventId) || {
        title: "Unknown Event",
        category: "OTHER",
      };

      const createdAt = d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : null;
      const completedAt = d.completedAt?.toDate ? d.completedAt.toDate().toISOString() : null;

      if (d.type === "APPOINTMENT") {
        appointments.push({
          id: doc.id,
          eventId,
          eventTitle: event.title,
          eventCategory: event.category,
          status: d.status,
          type: d.type,
          createdAt,
        });
      } else if (["WAITING", "NEXT", "CALLED"].includes(d.status)) {
        active.push({
          id: doc.id,
          eventId,
          eventTitle: event.title,
          eventCategory: event.category,
          hostDisplayName: event.hostDisplayName,
          location: event.location,
          status: d.status as "WAITING" | "NEXT" | "CALLED",
          displayToken: d.queueData?.displayToken || null,
          tokenSequence: d.queueData?.tokenSequence || null,
          sessionId: d.sessionId || "",
          type: d.type || "LIVE_QUEUE",
          createdAt,
        });
      } else {
        history.push({
          id: doc.id,
          eventId,
          eventTitle: event.title,
          eventCategory: event.category,
          hostDisplayName: event.hostDisplayName,
          status: d.status as "COMPLETED" | "SKIPPED" | "NO_SHOW" | "CANCELLED",
          displayToken: d.queueData?.displayToken || null,
          tokenSequence: d.queueData?.tokenSequence || null,
          sessionId: d.sessionId || "",
          type: d.type || "LIVE_QUEUE",
          createdAt,
          completedAt,
        });
      }
    }

    const sortByCreated = (a: { createdAt: string | null }, b: { createdAt: string | null }) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    };

    active.sort(sortByCreated);
    history.sort(sortByCreated);
    appointments.sort(sortByCreated);

    return {
      active,
      history,
      appointments,
    };
  }),

  getWaitPosition: protectedProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      const ticketRef = adminFirestore.collection("events").doc(eventId).collection("tickets").doc(ticketId);
      const ticketSnap = await ticketRef.get();

      if (!ticketSnap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
      }

      const ticketData = ticketSnap.data()!;
      if (ticketData.attendee?.userId !== uid) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Not authorized to view this ticket" });
      }

      if (ticketData.status !== "WAITING") {
        return { peopleAhead: 0 };
      }

      const ticketsRef = adminFirestore.collection("events").doc(eventId).collection("tickets");
      const q = ticketsRef
        .where("sessionId", "==", ticketData.sessionId)
        .where("status", "==", "WAITING")
        .where("queueData.tokenSequence", "<", ticketData.queueData.tokenSequence);

      const countSnap = await q.count().get();
      return { peopleAhead: countSnap.data().count };
    }),
  joinQueue: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        name: z.string().min(1, "Name is required").max(100),
        phone: z.string().max(20).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { eventId, name, phone } = input;
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      return await adminFirestore.runTransaction(async (transaction) => {
        // 1. Fetch Event
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }

        const eventData = eventSnap.data()!;
        if (eventData.status !== "ACTIVE") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event is not active" });
        }

        if (!Array.isArray(eventData.supportedModes) || !eventData.supportedModes.includes("LIVE_QUEUE")) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event does not support live queues" });
        }

        // 2. Determine Session ID (YYYY-MM-DD in event's timezone)
        const now = new Date();
        const sessionId = getSessionDateId(eventData.schedule?.timezone, now);

        // 3. Resolve the Session.
        // DEC-09 v1: RECURRING events gate joins on operating hours and lazily materialize
        // today's Session. Other schedule types keep the previous behavior (no creation).
        let sessionRef: DocumentReference;
        let sessionData: DocumentData;
        let isNewSession = false;

        if (eventData.schedule?.type === "RECURRING") {
          const hours = checkOperatingHours(eventData.schedule, now);
          if (!hours.open) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: OUTSIDE_HOURS_MESSAGE });
          }

          ({ sessionRef, sessionData, isNew: isNewSession } = await ensureSession(
            transaction,
            eventRef,
            eventData,
            sessionId
          ));
        } else {
          sessionRef = eventRef.collection("sessions").doc(sessionId);
          const sessionSnap = await transaction.get(sessionRef);

          if (!sessionSnap.exists) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "The queue is not currently active for this event today.",
            });
          }
          sessionData = sessionSnap.data()!;
        }

        // 4. Session status gate
        if (sessionData.status === "PAUSED") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: QUEUE_PAUSED_MESSAGE });
        }
        if (sessionData.status === "ENDED") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: QUEUE_ENDED_MESSAGE });
        }
        if (sessionData.status !== "ACTIVE") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The queue is not currently active for this event today.",
          });
        }

        // 5. Prevent Duplicate Tickets
        // Firestore transactions allow querying as long as it's done before any writes.
        const ticketsRef = eventRef.collection("tickets");
        const existingTicketsQuery = ticketsRef
          .where("attendee.userId", "==", uid)
          .where("sessionId", "==", sessionId)
          .where("status", "in", ["WAITING", "NEXT", "CALLED"])
          .limit(1);

        const existingTicketsSnap = await transaction.get(existingTicketsQuery);
        if (!existingTicketsSnap.empty) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "You are already waiting in this queue.",
          });
        }

        // 6. Update Queue State
        const queueState = sessionData.queueState || {
          nextSequence: 1,
          currentlyServingSequence: 0,
          activeWaitingCount: 0,
        };

        const nextSequence = queueState.nextSequence;
        const updatedQueueState = {
          ...queueState,
          nextSequence: nextSequence + 1,
          activeWaitingCount: queueState.activeWaitingCount + 1,
        };

        if (isNewSession) {
          // `create` fails if the Session already exists, so an existing Session can never be overwritten.
          transaction.create(sessionRef, { ...sessionData, queueState: updatedQueueState });
        } else {
          transaction.update(sessionRef, { queueState: updatedQueueState });
        }

        // 7. Create Ticket
        const newTicketRef = ticketsRef.doc();
        const prefix = sessionData.effectiveQueueConfig?.tokenPrefix || "A";
        const displayToken = `${prefix}${nextSequence}`;

        const ticketData = {
          type: "LIVE_QUEUE",
          sessionId,
          attendee: {
            userId: uid,
            name,
            phone: phone || null,
          },
          status: "WAITING",
          queueData: {
            tokenSequence: nextSequence,
            displayToken,
          },
          createdAt: FieldValue.serverTimestamp(),
        };

        transaction.set(newTicketRef, ticketData);

        return { ticketId: newTicketRef.id, displayToken };
      });
    }),

  callNext: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        // 1. Fetch Event
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (!Array.isArray(eventData.supportedModes) || !eventData.supportedModes.includes("LIVE_QUEUE")) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event does not support live queues" });
        }

        // 2. Determine Session ID
        const sessionId = getSessionDateId(eventData.schedule?.timezone);

        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists || sessionSnap.data()?.status !== "ACTIVE") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The queue is not currently active for this event today.",
          });
        }
        const sessionData = sessionSnap.data()!;

        // 3. Find the oldest WAITING ticket
        const ticketsRef = eventRef.collection("tickets");
        const nextTicketQuery = ticketsRef
          .where("sessionId", "==", sessionId)
          .where("status", "==", "WAITING")
          .orderBy("queueData.tokenSequence", "asc")
          .limit(1);

        const nextTicketSnap = await transaction.get(nextTicketQuery);

        if (nextTicketSnap.empty) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "The queue is currently empty.",
          });
        }

        const nextTicketDoc = nextTicketSnap.docs[0];
        const nextTicketData = nextTicketDoc.data();

        // 4. Note on unresolved policies:
        // Currently, we transition WAITING straight to CALLED.
        // We do not auto-complete or skip previously CALLED tickets because that policy (DEC-02, DEC-05, DEC-07)
        // is unresolved. We merely advance the next ticket in line.

        // 5. Update Ticket
        transaction.update(nextTicketDoc.ref, {
          status: "CALLED",
          calledAt: FieldValue.serverTimestamp(),
        });

        // 6. Update Session State
        const queueState = sessionData.queueState || {
          nextSequence: 1,
          currentlyServingSequence: 0,
          activeWaitingCount: 1,
        };

        const updatedQueueState = {
          ...queueState,
          currentlyServingSequence: nextTicketData.queueData.tokenSequence,
          activeWaitingCount: Math.max(0, queueState.activeWaitingCount - 1),
        };

        transaction.update(sessionRef, { queueState: updatedQueueState });

        return {
          ticketId: nextTicketDoc.id,
          displayToken: nextTicketData.queueData.displayToken,
          tokenSequence: nextTicketData.queueData.tokenSequence,
        };
      });
    }),

  cancelTicket: protectedProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);
        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;

        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const ticketData = ticketSnap.data()!;

        // Authorization: caller must be ticket owner or event host
        const isOwner = ticketData.attendee?.userId === uid;
        const isHost = eventData.hostUserId === uid;
        if (!isOwner && !isHost) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Not authorized to cancel this ticket" });
        }

        // Idempotent return if already CANCELLED
        if (ticketData.status === "CANCELLED") {
          return { ticketId, status: "CANCELLED", alreadyCancelled: true };
        }

        // Source state guard: only WAITING tickets may be cancelled
        if (ticketData.status !== "WAITING") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot cancel ticket with status '${ticketData.status}'. Only WAITING tickets can be cancelled.`,
          });
        }

        // Firestore transactional invariant: all reads must precede all writes.
        const sessionRef = ticketData.sessionId
          ? eventRef.collection("sessions").doc(ticketData.sessionId)
          : null;
        const sessionSnap = sessionRef ? await transaction.get(sessionRef) : null;

        // Perform writes:
        transaction.update(ticketRef, {
          status: "CANCELLED",
          resolvedAt: FieldValue.serverTimestamp(),
        });

        // Decrement activeWaitingCount on Session
        if (sessionRef && sessionSnap && sessionSnap.exists) {
          const queueState = sessionSnap.data()?.queueState || {};
          const currentCount = typeof queueState.activeWaitingCount === "number" ? queueState.activeWaitingCount : 1;
          transaction.update(sessionRef, {
            queueState: {
              ...queueState,
              activeWaitingCount: Math.max(0, currentCount - 1),
            },
          });
        }

        return { ticketId, status: "CANCELLED" };
      });
    }),

  completeTicket: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      return resolveCalledTicket(adminFirestore, input.eventId, input.ticketId, "COMPLETED");
    }),

  skipTicket: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      return resolveCalledTicket(adminFirestore, input.eventId, input.ticketId, "SKIPPED");
    }),

  markNoShowTicket: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      return resolveCalledTicket(adminFirestore, input.eventId, input.ticketId, "NO_SHOW");
    }),
});

/**
 * Shared transactional helper to resolve a CALLED ticket as COMPLETED, SKIPPED, or NO_SHOW.
 * Enforces:
 * - Ticket must be currently in 'CALLED' state.
 * - Sets 'status' and 'resolvedAt'.
 * - Sets 'Session.queueState.currentlyServingSequence = 0' (station vacant, ready for next call).
 * - Leaves 'activeWaitingCount' unchanged (it was already decremented by callNext).
 * - Idempotently returns if the ticket is already in the target terminal state.
 */
async function resolveCalledTicket(
  adminFirestore: FirebaseFirestore.Firestore,
  eventId: string,
  ticketId: string,
  targetStatus: "COMPLETED" | "SKIPPED" | "NO_SHOW"
) {
  return await adminFirestore.runTransaction(async (transaction) => {
    const eventRef = adminFirestore.collection("events").doc(eventId);
    const eventSnap = await transaction.get(eventRef);
    if (!eventSnap.exists) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
    }

    const ticketRef = eventRef.collection("tickets").doc(ticketId);
    const ticketSnap = await transaction.get(ticketRef);
    if (!ticketSnap.exists) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
    }
    const ticketData = ticketSnap.data()!;

    // Idempotent return if already in target state
    if (ticketData.status === targetStatus) {
      return { ticketId, status: targetStatus, alreadyResolved: true };
    }

    // Source state guard: only CALLED tickets can be resolved
    if (ticketData.status !== "CALLED") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Cannot transition ticket from status '${ticketData.status}' to '${targetStatus}'. Only CALLED tickets can be resolved.`,
      });
    }

    // Firestore transactional invariant: all reads must precede all writes.
    const sessionRef = ticketData.sessionId
      ? eventRef.collection("sessions").doc(ticketData.sessionId)
      : null;
    const sessionSnap = sessionRef ? await transaction.get(sessionRef) : null;

    // Perform writes:
    transaction.update(ticketRef, {
      status: targetStatus,
      resolvedAt: FieldValue.serverTimestamp(),
    });

    // Update Session: currentlyServingSequence becomes 0
    if (sessionRef && sessionSnap && sessionSnap.exists) {
      const queueState = sessionSnap.data()?.queueState || {};
      transaction.update(sessionRef, {
        queueState: {
          ...queueState,
          currentlyServingSequence: 0,
        },
      });
    }

    return { ticketId, status: targetStatus };
  });
}
