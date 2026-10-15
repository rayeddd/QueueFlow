import { z } from "zod";
import { router, protectedProcedure, hostProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";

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
        const tz = eventData.schedule?.timezone || "UTC";
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());

        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        const sessionId = `${year}-${month}-${day}`;

        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists || sessionSnap.data()?.status !== "ACTIVE") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The queue is not currently active for this event today.",
          });
        }

        const sessionData = sessionSnap.data()!;

        // 3. Prevent Duplicate Tickets
        // Firestore transactions allow querying as long as it's done before any writes.
        const ticketsRef = eventRef.collection("tickets");
        const existingTicketsQuery = ticketsRef
          .where("attendee.userId", "==", uid)
          .where("sessionId", "==", sessionId)
          .where("status", "in", ["WAITING", "NEXT"])
          .limit(1);

        const existingTicketsSnap = await transaction.get(existingTicketsQuery);
        if (!existingTicketsSnap.empty) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "You are already waiting in this queue.",
          });
        }

        // 4. Update Queue State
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

        transaction.update(sessionRef, { queueState: updatedQueueState });

        // 5. Create Ticket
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
        const tz = eventData.schedule?.timezone || "UTC";
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());

        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        const sessionId = `${year}-${month}-${day}`;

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
});
