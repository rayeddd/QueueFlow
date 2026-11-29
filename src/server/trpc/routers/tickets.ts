import { z } from "zod";
import { router, protectedProcedure, hostProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue, type DocumentData, type DocumentReference } from "firebase-admin/firestore";
import { checkOperatingHours, ensureSession, getSessionDateId } from "@/server/queue/sessions";
import {
  RATE_LIMIT_POLICIES,
  enforceTrpcRateLimit,
  extractClientIp,
} from "@/server/rate-limit";
import {
  isDateEligible,
  getSlotsForDate,
  getEventLocalTime,
  type EventSchedule,
  type DefaultApptConfig,
} from "@/lib/appointments/schedule";
import {
  createEmptyServiceTelemetry,
  MAX_RECENT_TELEMETRY_SAMPLES,
  MAX_VALID_SERVICE_MINS,
  MIN_VALID_SERVICE_MINS,
  parseServiceTelemetry,
  resolveSafeTimezone,
  TELEMETRY_SCHEMA_VERSION,
} from "../../../../ml/features";
import {
  intakeResponsesInputSchema,
  validateAndSnapshotIntakeResponses,
  type IntakeResponseSnapshot,
} from "@/lib/events/intake";
import { dispatchQueueProximityPush } from "@/server/notifications/dispatcher";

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
        const eventRef = adminFirestore.collection("events").doc(input.eventId);
        const eventSnap = await eventRef.get();
        if (!eventSnap.exists || eventSnap.data()?.hostUserId !== uid) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Not authorized to view this ticket" });
        }
      }

      // Safe fields
      return {
        id: ticketSnap.id,
        type: ticketData.type,
        status: ticketData.status,
        sessionId: ticketData.sessionId || null,
        queueData: ticketData.queueData || null,
        apptData: ticketData.apptData || null,
        attendee: ticketData.attendee || null,
        notes: ticketData.notes || null,
        intakeResponses: Array.isArray(ticketData.intakeResponses) ? ticketData.intakeResponses : [],
        createdAt: ticketData.createdAt?.toDate ? ticketData.createdAt.toDate().toISOString() : null,
        calledAt: ticketData.calledAt?.toDate ? ticketData.calledAt.toDate().toISOString() : null,
        checkedInAt: ticketData.checkedInAt?.toDate ? ticketData.checkedInAt.toDate().toISOString() : null,
        completedAt: ticketData.completedAt?.toDate ? ticketData.completedAt.toDate().toISOString() : null,
        noShowAt: ticketData.noShowAt?.toDate ? ticketData.noShowAt.toDate().toISOString() : null,
        cancelledAt: ticketData.cancelledAt?.toDate ? ticketData.cancelledAt.toDate().toISOString() : null,
        resolvedAt: ticketData.resolvedAt?.toDate ? ticketData.resolvedAt.toDate().toISOString() : null,
        rescheduledFromTicketId: ticketData.rescheduledFromTicketId || null,
        rescheduledToTicketId: ticketData.rescheduledToTicketId || null,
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
        location?: { placeName?: string; address?: string; lat?: number; lng?: number };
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
            location: d.location as { placeName?: string; address?: string; lat?: number; lng?: number } | undefined,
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
      location?: { placeName?: string; address?: string; lat?: number; lng?: number };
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
      hostDisplayName?: string;
      location?: { placeName?: string; address?: string; lat?: number; lng?: number };
      status: string;
      type: string;
      sessionId: string;
      apptData: {
        slotId: string;
        startTime: string;
        endTime: string;
        displayTime: string;
        date: string;
        timezone: string;
      } | null;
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
          hostDisplayName: event.hostDisplayName,
          location: event.location,
          status: d.status,
          type: d.type,
          sessionId: d.sessionId || "",
          apptData: d.apptData || null,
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
  getServiceTelemetry: protectedProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1).optional() }))
    .query(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const eventSnap = await eventRef.get();

      if (!eventSnap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
      }
      const eventData = eventSnap.data()!;
      const isHost = eventData.hostUserId === uid;

      if (!isHost) {
        if (input.ticketId) {
          const ticketSnap = await eventRef.collection("tickets").doc(input.ticketId).get();
          if (!ticketSnap.exists || ticketSnap.data()?.attendee?.userId !== uid) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Not authorized to access service telemetry for this ticket",
            });
          }
        } else {
          const attendeeSnap = await eventRef
            .collection("tickets")
            .where("attendee.userId", "==", uid)
            .limit(1)
            .get();
          if (attendeeSnap.empty) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Not authorized to access service telemetry for this event",
            });
          }
        }
      }

      const telemetrySnap = await eventRef.collection("telemetry").doc("service").get();
      return {
        telemetry: telemetrySnap.exists
          ? parseServiceTelemetry(telemetrySnap.data())
          : createEmptyServiceTelemetry(),
        timezone: resolveSafeTimezone(eventData.schedule?.timezone),
      };
    }),
  joinQueue: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        name: z.string().trim().min(1, "Name is required").max(100),
        phone: z.string().trim().max(20).optional(),
        intakeResponses: intakeResponsesInputSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      enforceTrpcRateLimit({
        ...RATE_LIMIT_POLICIES.ticketsJoin,
        uid: ctx.user.uid,
        clientIp: extractClientIp(ctx.req),
      });

      const { eventId, name, phone, intakeResponses } = input;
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

        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("LIVE_QUEUE") ||
          eventData.supportedModes.includes("APPOINTMENT")
        ) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event does not support live queues" });
        }

        // 1b. Validate intake responses against authoritative event schema before any state mutation
        let validatedIntakeSnapshots: IntakeResponseSnapshot[] = [];
        try {
          validatedIntakeSnapshots = validateAndSnapshotIntakeResponses(
            eventData.intakeSchema,
            intakeResponses
          );
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "Invalid intake responses",
          });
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
          const hours = checkOperatingHours(eventData.schedule, now);
          if (!hours.open) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: OUTSIDE_HOURS_MESSAGE });
          }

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
          intakeResponses: validatedIntakeSnapshots,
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

  bookAppointment: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        dateId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
        slotId: z.string().regex(/^\d{4}$/, "Invalid slot format (HHmm)"),
        name: z.string().trim().min(1, "Name is required").max(100),
        phone: z.string().trim().max(20).optional(),
        email: z.string().email().optional(),
        notes: z.string().max(500).optional(),
        intakeResponses: intakeResponsesInputSchema.optional(),
        idempotencyKey: z.string().max(64).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { eventId, dateId, slotId, name, phone, email, notes, intakeResponses, idempotencyKey } = input;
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

        // Strict single-mode invariant
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointment bookings.",
          });
        }

        // 1b. Validate intake responses against authoritative event schema before any state or capacity mutation
        let validatedIntakeSnapshots: IntakeResponseSnapshot[] = [];
        try {
          validatedIntakeSnapshots = validateAndSnapshotIntakeResponses(
            eventData.intakeSchema,
            intakeResponses
          );
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "Invalid intake responses",
          });
        }

        // 2. Validate Schedule and Config
        if (!eventData.schedule) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event schedule is not configured." });
        }

        const apptConfig = eventData.defaultApptConfig as DefaultApptConfig | undefined;
        if (!apptConfig || typeof apptConfig.slotDurationMins !== "number" || apptConfig.slotDurationMins <= 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Event appointment slot duration is not configured.",
          });
        }

        const capacityPerSlot = apptConfig.capacityPerSlot;
        if (typeof capacityPerSlot !== "number" || capacityPerSlot <= 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Event appointment capacity is not configured.",
          });
        }

        // 3. Server-side Date and Slot Validation
        const now = new Date();
        const eligibility = isDateEligible(dateId, eventData.schedule as EventSchedule, apptConfig, now);
        if (!eligibility.eligible) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: eligibility.reason || "Selected date is not available for appointments.",
          });
        }

        const slotsResult = getSlotsForDate(dateId, eventData.schedule as EventSchedule, apptConfig, now);
        const slot = slotsResult.slots.find((s) => s.slotId === slotId);

        if (!slot) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid appointment slot for this date.",
          });
        }

        if (slot.status === "PAST") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This appointment time slot has already passed.",
          });
        }

        if (slot.status !== "AVAILABLE") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Selected time slot is unavailable.",
          });
        }

        // 4. Session & Slot References
        const sessionRef = eventRef.collection("sessions").doc(dateId);
        const sessionSnap = await transaction.get(sessionRef);

        const slotRef = sessionRef.collection("slots").doc(slotId);
        const slotSnap = await transaction.get(slotRef);

        // 5. Idempotency & Duplicate Submission Prevention
        const ticketsRef = eventRef.collection("tickets");
        const existingTicketsSnap = await transaction.get(
          ticketsRef
            .where("attendee.userId", "==", uid)
            .where("sessionId", "==", dateId)
            .where("type", "==", "APPOINTMENT")
            .where("status", "==", "BOOKED")
            .limit(10)
        );

        const existingMatch = existingTicketsSnap.docs.find((d) => {
          const tData = d.data();
          if (idempotencyKey && tData.idempotencyKey === idempotencyKey) return true;
          return tData.apptData?.slotId === slotId;
        });

        if (existingMatch) {
          const matchData = existingMatch.data();
          return {
            ticketId: existingMatch.id,
            eventId,
            sessionId: dateId,
            slotId,
            displayTime: matchData.apptData?.displayTime || slot.displayTime,
            date: dateId,
            status: "BOOKED" as const,
            attendeeName: matchData.attendee?.name || name.trim(),
            alreadyBooked: true,
          };
        }

        // 6. Slot Capacity Check
        const currentOccupancy = slotSnap.exists ? (slotSnap.data()!.currentOccupancy ?? 0) : 0;
        const maxCapacity = slotSnap.exists ? (slotSnap.data()!.capacity ?? capacityPerSlot) : capacityPerSlot;

        if (currentOccupancy >= maxCapacity) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This appointment slot is fully booked. Please choose another slot.",
          });
        }

        // 7. Atomic Writes (Session, Slot Capacity, Ticket)
        if (!sessionSnap.exists) {
          transaction.set(sessionRef, {
            eventId,
            date: dateId,
            status: "ACTIVE",
            effectiveApptConfig: apptConfig,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          transaction.update(sessionRef, {
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        if (!slotSnap.exists) {
          transaction.set(slotRef, {
            slotId,
            startTime: slot.startTime,
            endTime: slot.endTime,
            displayTime: slot.displayTime,
            capacity: maxCapacity,
            currentOccupancy: 1,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          transaction.update(slotRef, {
            currentOccupancy: currentOccupancy + 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        const newTicketRef = ticketsRef.doc();
        const ticketData = {
          type: "APPOINTMENT",
          sessionId: dateId,
          attendee: {
            userId: uid,
            name: name.trim(),
            phone: phone?.trim() || null,
            email: email?.trim() || ctx.user.email || null,
          },
          intakeResponses: validatedIntakeSnapshots,
          status: "BOOKED",
          apptData: {
            slotId,
            startTime: slot.startTime,
            endTime: slot.endTime,
            displayTime: slot.displayTime,
            date: dateId,
            timezone: eventData.schedule?.timezone || "UTC",
          },
          notes: notes?.trim() || null,
          idempotencyKey: idempotencyKey || null,
          createdAt: FieldValue.serverTimestamp(),
          calledAt: null,
          checkedInAt: null,
          resolvedAt: null,
        };

        transaction.set(newTicketRef, ticketData);

        return {
          ticketId: newTicketRef.id,
          eventId,
          sessionId: dateId,
          slotId,
          displayTime: slot.displayTime,
          date: dateId,
          status: "BOOKED" as const,
          attendeeName: name.trim(),
          alreadyBooked: false,
        };
      });
    }),

  startSession: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (eventData.status !== "ACTIVE") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event is not active" });
        }
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("LIVE_QUEUE") ||
          eventData.supportedModes.includes("APPOINTMENT")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support live queue sessions",
          });
        }

        const now = new Date();
        const hours = checkOperatingHours(eventData.schedule, now);
        if (!hours.open) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: OUTSIDE_HOURS_MESSAGE });
        }

        const sessionId = getSessionDateId(eventData.schedule?.timezone, now);
        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists) {
          const queueConfig: DocumentData = { ...(eventData.defaultQueueConfig ?? {}) };
          const startingSequence =
            Number.isInteger(queueConfig.startingSequence) && queueConfig.startingSequence >= 1
              ? queueConfig.startingSequence
              : 1;

          const sessionData: DocumentData = {
            eventId,
            date: sessionId,
            status: "ACTIVE",
            effectiveQueueConfig: queueConfig,
            queueState: {
              nextSequence: startingSequence,
              currentlyServingSequence: 0,
              activeWaitingCount: 0,
            },
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };

          transaction.create(sessionRef, sessionData);
          return { sessionId, status: "ACTIVE" as const, message: "Queue session started" };
        }

        const sessionData = sessionSnap.data()!;
        if (sessionData.status === "ACTIVE") {
          return { sessionId, status: "ACTIVE" as const, message: "Queue session is already active" };
        }

        if (sessionData.status === "SCHEDULED") {
          transaction.update(sessionRef, {
            status: "ACTIVE",
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { sessionId, status: "ACTIVE" as const, message: "Queue session started" };
        }

        if (sessionData.status === "PAUSED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Session is currently paused. Use resume to continue.",
          });
        }

        if (sessionData.status === "ENDED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This session has already ended and cannot be restarted.",
          });
        }

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Cannot start session with status '${sessionData.status}'`,
        });
      });
    }),

  pauseSession: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("LIVE_QUEUE") ||
          eventData.supportedModes.includes("APPOINTMENT")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support live queue sessions",
          });
        }

        const now = new Date();
        const sessionId = getSessionDateId(eventData.schedule?.timezone, now);
        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "No queue session found for today.",
          });
        }

        const sessionData = sessionSnap.data()!;
        if (sessionData.status === "PAUSED") {
          return { sessionId, status: "PAUSED" as const, message: "Queue is already paused" };
        }

        if (sessionData.status === "ACTIVE") {
          transaction.update(sessionRef, {
            status: "PAUSED",
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { sessionId, status: "PAUSED" as const, message: "Queue paused successfully" };
        }

        if (sessionData.status === "ENDED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot pause an ended session.",
          });
        }

        if (sessionData.status === "SCHEDULED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot pause a session that has not started.",
          });
        }

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Cannot pause session with status '${sessionData.status}'`,
        });
      });
    }),

  resumeSession: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("LIVE_QUEUE") ||
          eventData.supportedModes.includes("APPOINTMENT")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support live queue sessions",
          });
        }

        const now = new Date();
        const sessionId = getSessionDateId(eventData.schedule?.timezone, now);
        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "No queue session found for today.",
          });
        }

        const sessionData = sessionSnap.data()!;
        if (sessionData.status === "ACTIVE") {
          return { sessionId, status: "ACTIVE" as const, message: "Queue is already active" };
        }

        if (sessionData.status === "PAUSED") {
          transaction.update(sessionRef, {
            status: "ACTIVE",
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { sessionId, status: "ACTIVE" as const, message: "Queue resumed successfully" };
        }

        if (sessionData.status === "ENDED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "An ended session cannot be resumed.",
          });
        }

        if (sessionData.status === "SCHEDULED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot resume a session that has not started.",
          });
        }

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Cannot resume session with status '${sessionData.status}'`,
        });
      });
    }),

  endSession: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);

        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("LIVE_QUEUE") ||
          eventData.supportedModes.includes("APPOINTMENT")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support live queue sessions",
          });
        }

        const now = new Date();
        const sessionId = getSessionDateId(eventData.schedule?.timezone, now);
        const sessionRef = eventRef.collection("sessions").doc(sessionId);
        const sessionSnap = await transaction.get(sessionRef);

        if (!sessionSnap.exists) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "No queue session found for today.",
          });
        }

        const sessionData = sessionSnap.data()!;
        if (sessionData.status === "ENDED") {
          return { sessionId, status: "ENDED" as const, message: "Queue session is already ended" };
        }

        if (sessionData.status === "ACTIVE" || sessionData.status === "PAUSED") {
          transaction.update(sessionRef, {
            status: "ENDED",
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { sessionId, status: "ENDED" as const, message: "Queue session ended successfully" };
        }

        if (sessionData.status === "SCHEDULED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot end a session that has not started.",
          });
        }

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Cannot end session with status '${sessionData.status}'`,
        });
      });
    }),

  callNext: hostProcedure
    .input(z.object({ eventId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      const result = await adminFirestore.runTransaction(async (transaction) => {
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

        // 3. Enforce single active CALLED ticket per session before advancing
        const ticketsRef = eventRef.collection("tickets");
        const calledTicketQuery = ticketsRef
          .where("sessionId", "==", sessionId)
          .where("status", "==", "CALLED")
          .limit(1);
        const calledTicketSnap = await transaction.get(calledTicketQuery);

        if (
          !calledTicketSnap.empty ||
          (sessionData.queueState?.currentlyServingSequence ?? 0) > 0
        ) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "Please complete, skip, or mark no-show for the currently called ticket before calling next.",
          });
        }

        // 4. Find the oldest WAITING ticket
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

        // Capture remaining session WAITING depth and non-PII service-start timing atomically
        const callNow = new Date();
        const eventTimezone = resolveSafeTimezone(eventData.schedule?.timezone);
        const localCallTime = getEventLocalTime(eventTimezone, callNow);
        const queueState = sessionData.queueState || {
          nextSequence: 1,
          currentlyServingSequence: 0,
          activeWaitingCount: 1,
        };
        const preCallWaiting =
          typeof queueState.activeWaitingCount === "number" && queueState.activeWaitingCount > 0
            ? Math.floor(queueState.activeWaitingCount)
            : 0;
        const remainingWaitingCount = Math.max(0, preCallWaiting - 1);
        const serviceStartedAtMs = callNow.getTime();

        // 5. Update Ticket (single CALLED ticket invariant enforced above)
        transaction.update(nextTicketDoc.ref, {
          status: "CALLED",
          calledAt: FieldValue.serverTimestamp(),
          serviceContext: {
            featureVersion: TELEMETRY_SCHEMA_VERSION,
            queueDepthAtCall: remainingWaitingCount,
            timeOfDayFractionAtCall: Number((localCallTime.minutes / 1440).toFixed(4)),
            dayOfWeekFractionAtCall: Number((localCallTime.dayOfWeek / 6).toFixed(4)),
            timezone: eventTimezone,
            calledAtEpochMs: serviceStartedAtMs,
          },
        });

        const tokenSequence: number =
          typeof nextTicketData.queueData?.tokenSequence === "number"
            ? nextTicketData.queueData.tokenSequence
            : Number(nextTicketData.queueData?.tokenSequence ?? 0);
        const displayToken: string =
          typeof nextTicketData.queueData?.displayToken === "string"
            ? nextTicketData.queueData.displayToken
            : String(nextTicketData.queueData?.displayToken ?? "");

        // 6. Update Session State (including non-PII activeServiceStartedAtMs)
        const updatedQueueState = {
          ...queueState,
          currentlyServingSequence: tokenSequence,
          activeWaitingCount: remainingWaitingCount,
          activeServiceStartedAtMs: serviceStartedAtMs,
        };

        transaction.update(sessionRef, { queueState: updatedQueueState });

        return {
          ticketId: nextTicketDoc.id,
          displayToken,
          tokenSequence,
          userId: nextTicketData.attendee?.userId,
          eventTitle: eventData.title,
          location: eventData.location?.placeName,
          sessionId,
        };
      });

      // Post-transaction FCM push dispatch (strictly outside transaction callback)
      try {
        await dispatchQueueProximityPush(eventId, result.sessionId, {
          calledTicket: {
            ticketId: result.ticketId,
            userId: result.userId,
            displayToken: result.displayToken,
            eventTitle: result.eventTitle,
            location: result.location,
          },
        });
      } catch (err) {
        console.error("Post-callNext push failed:", err);
      }

      return {
        ticketId: result.ticketId,
        displayToken: result.displayToken,
        tokenSequence: result.tokenSequence,
      };
    }),

  cancelTicket: protectedProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();
      const uid = ctx.user.uid;

      const cancelResult = await adminFirestore.runTransaction(async (transaction) => {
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
          return { ticketId, status: "CANCELLED", alreadyCancelled: true, sessionId: null };
        }

        // Mode isolation guard
        if (ticketData.type === "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Walk-in queue ticket cancellation only applies to live queue tickets. Use cancelAppointment for appointment tickets.",
          });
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

        return { ticketId, status: "CANCELLED", alreadyCancelled: false, sessionId: ticketData.sessionId };
      });

      // Post-transaction FCM push dispatch for downstream queue position shifts
      if (!cancelResult.alreadyCancelled && cancelResult.sessionId) {
        try {
          await dispatchQueueProximityPush(eventId, cancelResult.sessionId);
        } catch (err) {
          console.error("Post-cancelTicket push failed:", err);
        }
      }

      return {
        ticketId: cancelResult.ticketId,
        status: cancelResult.status,
        alreadyCancelled: cancelResult.alreadyCancelled,
      };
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

  listEventAppointments: hostProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        date: z.string().optional(),
        status: z.enum(["ALL", "BOOKED", "CHECKED_IN", "COMPLETED", "NO_SHOW", "CANCELLED", "RESCHEDULED"]).optional(),
      })
    )
    .query(async ({ input }) => {
      const { eventId, date, status } = input;
      const { adminFirestore } = getFirebaseAdmin();

      const eventRef = adminFirestore.collection("events").doc(eventId);
      const eventSnap = await eventRef.get();
      if (!eventSnap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
      }
      const eventData = eventSnap.data()!;
      if (
        !Array.isArray(eventData.supportedModes) ||
        !eventData.supportedModes.includes("APPOINTMENT") ||
        eventData.supportedModes.includes("LIVE_QUEUE")
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Event does not support appointments",
        });
      }

      const ticketsRef = eventRef.collection("tickets");
      let q = ticketsRef.where("type", "==", "APPOINTMENT");
      if (date) {
        q = q.where("apptData.date", "==", date);
      }

      interface AppointmentTicketDoc {
        id: string;
        sessionId?: string;
        status: string;
        apptData?: {
          slotId: string;
          startTime: string;
          endTime: string;
          displayTime: string;
          date: string;
          timezone: string;
        };
        attendee?: {
          userId: string;
          name: string;
          phone?: string | null;
          email?: string | null;
        };
        notes?: string | null;
        intakeResponses?: IntakeResponseSnapshot[];
        createdAt?: { toDate?: () => Date };
        checkedInAt?: { toDate?: () => Date };
        completedAt?: { toDate?: () => Date };
        noShowAt?: { toDate?: () => Date };
        cancelledAt?: { toDate?: () => Date };
        resolvedAt?: { toDate?: () => Date };
        rescheduledFromTicketId?: string | null;
        rescheduledToTicketId?: string | null;
      }

      const snap = await q.get();
      let docs: AppointmentTicketDoc[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as AppointmentTicketDoc));

      if (status && status !== "ALL") {
        docs = docs.filter((d) => d.status === status);
      }

      // Chronological sort: event-local date, then startTime, then createdAt
      docs.sort((a, b) => {
        const dateA = a.apptData?.date || "";
        const dateB = b.apptData?.date || "";
        if (dateA !== dateB) return dateA.localeCompare(dateB);

        const timeA = a.apptData?.startTime || "";
        const timeB = b.apptData?.startTime || "";
        if (timeA !== timeB) return timeA.localeCompare(timeB);

        const createdA = a.createdAt?.toDate ? a.createdAt.toDate().toISOString() : "";
        const createdB = b.createdAt?.toDate ? b.createdAt.toDate().toISOString() : "";
        return createdA.localeCompare(createdB);
      });

      return docs.map((d) => ({
        id: d.id,
        eventId,
        sessionId: d.sessionId || null,
        status: d.status,
        apptData: d.apptData
          ? {
              slotId: d.apptData.slotId,
              startTime: d.apptData.startTime,
              endTime: d.apptData.endTime,
              displayTime: d.apptData.displayTime,
              date: d.apptData.date,
              timezone: d.apptData.timezone,
            }
          : null,
        attendee: d.attendee
          ? {
              userId: d.attendee.userId,
              name: d.attendee.name,
              phone: d.attendee.phone || null,
              email: d.attendee.email || null,
            }
          : null,
        notes: d.notes || null,
        intakeResponses: Array.isArray(d.intakeResponses) ? d.intakeResponses : [],
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : null,
        checkedInAt: d.checkedInAt?.toDate ? d.checkedInAt.toDate().toISOString() : null,
        completedAt: d.completedAt?.toDate ? d.completedAt.toDate().toISOString() : null,
        noShowAt: d.noShowAt?.toDate ? d.noShowAt.toDate().toISOString() : null,
        cancelledAt: d.cancelledAt?.toDate ? d.cancelledAt.toDate().toISOString() : null,
        resolvedAt: d.resolvedAt?.toDate ? d.resolvedAt.toDate().toISOString() : null,
        rescheduledFromTicketId: d.rescheduledFromTicketId || null,
        rescheduledToTicketId: d.rescheduledToTicketId || null,
      }));
    }),

  checkInAppointment: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);
        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointments",
          });
        }

        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const ticketData = ticketSnap.data()!;

        if (ticketData.type !== "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ticket is not an appointment ticket",
          });
        }

        // Idempotent return if already in target state
        if (ticketData.status === "CHECKED_IN") {
          return { ticketId, status: "CHECKED_IN" as const, alreadyCheckedIn: true };
        }

        // State guard: only BOOKED can transition to CHECKED_IN
        if (ticketData.status !== "BOOKED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot check in appointment with status '${ticketData.status}'. Only BOOKED appointments can be checked in.`,
          });
        }

        transaction.update(ticketRef, {
          status: "CHECKED_IN",
          checkedInAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return { ticketId, status: "CHECKED_IN" as const };
      });
    }),

  completeAppointment: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);
        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointments",
          });
        }

        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const ticketData = ticketSnap.data()!;

        if (ticketData.type !== "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ticket is not an appointment ticket",
          });
        }

        // Idempotent return if already in target state
        if (ticketData.status === "COMPLETED") {
          return { ticketId, status: "COMPLETED" as const, alreadyCompleted: true };
        }

        // State guard: only CHECKED_IN can transition to COMPLETED
        if (ticketData.status !== "CHECKED_IN") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot complete appointment with status '${ticketData.status}'. Appointment must be CHECKED_IN before completion.`,
          });
        }

        transaction.update(ticketRef, {
          status: "COMPLETED",
          completedAt: FieldValue.serverTimestamp(),
          resolvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return { ticketId, status: "COMPLETED" as const };
      });
    }),

  markAppointmentNoShow: hostProcedure
    .input(z.object({ eventId: z.string().min(1), ticketId: z.string().min(1) }))
    .mutation(async ({ input }) => {
      const { eventId, ticketId } = input;
      const { adminFirestore } = getFirebaseAdmin();

      return await adminFirestore.runTransaction(async (transaction) => {
        const eventRef = adminFirestore.collection("events").doc(eventId);
        const eventSnap = await transaction.get(eventRef);
        if (!eventSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
        }
        const eventData = eventSnap.data()!;
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointments",
          });
        }

        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const ticketData = ticketSnap.data()!;

        if (ticketData.type !== "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ticket is not an appointment ticket",
          });
        }

        // Idempotent return if already in target state
        if (ticketData.status === "NO_SHOW") {
          return { ticketId, status: "NO_SHOW" as const, alreadyNoShow: true };
        }

        // State guard: only BOOKED can transition to NO_SHOW
        if (ticketData.status !== "BOOKED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot mark appointment as no-show with status '${ticketData.status}'. Only BOOKED appointments can be marked as no-show.`,
          });
        }

        transaction.update(ticketRef, {
          status: "NO_SHOW",
          noShowAt: FieldValue.serverTimestamp(),
          resolvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return { ticketId, status: "NO_SHOW" as const };
      });
    }),

  cancelAppointment: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        ticketId: z.string().min(1),
        reason: z.string().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { eventId, ticketId, reason } = input;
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
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointments",
          });
        }

        // 2. Fetch Ticket
        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const ticketData = ticketSnap.data()!;

        if (ticketData.type !== "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ticket is not an appointment ticket",
          });
        }

        // 3. Authorization: ticket owner or event host
        const isOwner = ticketData.attendee?.userId === uid;
        const isHost = eventData.hostUserId === uid;
        if (!isOwner && !isHost) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Not authorized to cancel this appointment",
          });
        }

        // 4. Policy check: allowCancellation (attendee only)
        if (!isHost) {
          const apptConfig = eventData.defaultApptConfig as DefaultApptConfig | undefined;
          if (apptConfig && apptConfig.allowCancellation === false) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Cancellation is not permitted for this event's appointments.",
            });
          }
        }

        // 5. Idempotent return if already CANCELLED
        if (ticketData.status === "CANCELLED") {
          return { ticketId, status: "CANCELLED" as const, alreadyCancelled: true };
        }

        // 6. State guards
        if (ticketData.status === "COMPLETED" || ticketData.status === "NO_SHOW") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot cancel appointment with terminal status '${ticketData.status}'.`,
          });
        }

        if (ticketData.status === "RESCHEDULED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot cancel an appointment that has already been rescheduled.",
          });
        }

        if (ticketData.status === "CHECKED_IN") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot cancel an appointment that has already checked in.",
          });
        }

        if (ticketData.status !== "BOOKED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot cancel appointment with status '${ticketData.status}'. Only BOOKED appointments can be cancelled.`,
          });
        }

        // 7. Reads: Fetch slot to release capacity (all reads must precede all writes)
        const dateId = ticketData.apptData?.date || ticketData.sessionId;
        const slotId = ticketData.apptData?.slotId;
        const slotRef = (dateId && slotId)
          ? eventRef.collection("sessions").doc(dateId).collection("slots").doc(slotId)
          : null;
        const slotSnap = slotRef ? await transaction.get(slotRef) : null;

        // 8. Writes: Update ticket
        transaction.update(ticketRef, {
          status: "CANCELLED",
          cancelledAt: FieldValue.serverTimestamp(),
          resolvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          cancellationReason: reason?.trim() || null,
          cancelledBy: isHost ? "HOST" : "ATTENDEE",
        });

        // Release slot capacity if slot exists
        if (slotRef && slotSnap && slotSnap.exists) {
          const currentOccupancy = slotSnap.data()?.currentOccupancy ?? 1;
          transaction.update(slotRef, {
            currentOccupancy: Math.max(0, currentOccupancy - 1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        return { ticketId, status: "CANCELLED" as const };
      });
    }),

  rescheduleAppointment: protectedProcedure
    .input(
      z.object({
        eventId: z.string().min(1),
        ticketId: z.string().min(1),
        newDateId: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
        newSlotId: z.string().regex(/^\d{4}$/, "Invalid slot format (HHmm)"),
        notes: z.string().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { eventId, ticketId, newDateId, newSlotId, notes } = input;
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
        if (
          !Array.isArray(eventData.supportedModes) ||
          !eventData.supportedModes.includes("APPOINTMENT") ||
          eventData.supportedModes.includes("LIVE_QUEUE")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Event does not support appointments",
          });
        }

        // 2. Fetch Old Ticket
        const ticketRef = eventRef.collection("tickets").doc(ticketId);
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
        }
        const oldTicketData = ticketSnap.data()!;
        if (oldTicketData.type !== "APPOINTMENT") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ticket is not an appointment ticket",
          });
        }

        // 3. Authorization: ticket owner or event host
        const isOwner = oldTicketData.attendee?.userId === uid;
        const isHost = eventData.hostUserId === uid;
        if (!isOwner && !isHost) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Not authorized to reschedule this appointment",
          });
        }

        // 4. Policy check: allowRescheduling (attendee only)
        const apptConfig = eventData.defaultApptConfig as DefaultApptConfig | undefined;
        if (!isHost && apptConfig && apptConfig.allowRescheduling === false) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Rescheduling is not permitted for this event's appointments.",
          });
        }

        // 5. Idempotent return if already RESCHEDULED to target slot
        if (oldTicketData.status === "RESCHEDULED" && oldTicketData.rescheduledToTicketId) {
          const reschedRef = eventRef.collection("tickets").doc(oldTicketData.rescheduledToTicketId);
          const reschedSnap = await transaction.get(reschedRef);
          if (reschedSnap.exists) {
            const reschedData = reschedSnap.data()!;
            if (
              reschedData.apptData?.date === newDateId &&
              reschedData.apptData?.slotId === newSlotId
            ) {
              return {
                oldTicketId: ticketId,
                newTicketId: oldTicketData.rescheduledToTicketId,
                status: "BOOKED" as const,
                date: newDateId,
                slotId: newSlotId,
                displayTime: reschedData.apptData.displayTime,
                alreadyRescheduled: true,
              };
            }
          }
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This appointment has already been rescheduled.",
          });
        }

        // 6. State guard: only BOOKED can be rescheduled
        if (oldTicketData.status !== "BOOKED") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Cannot reschedule appointment with status '${oldTicketData.status}'. Only BOOKED appointments can be rescheduled.`,
          });
        }

        // 7. Ensure target slot is not identical to current booking
        const oldDateId = oldTicketData.apptData?.date || oldTicketData.sessionId;
        const oldSlotId = oldTicketData.apptData?.slotId;
        if (oldDateId === newDateId && oldSlotId === newSlotId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "New appointment slot must be different from current slot.",
          });
        }

        // 8. Schedule and Config Validation for target slot
        if (!eventData.schedule) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Event schedule is not configured." });
        }
        if (!apptConfig || typeof apptConfig.slotDurationMins !== "number" || apptConfig.slotDurationMins <= 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Event appointment slot duration is not configured.",
          });
        }
        const capacityPerSlot = apptConfig.capacityPerSlot;
        if (typeof capacityPerSlot !== "number" || capacityPerSlot <= 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Event appointment capacity is not configured.",
          });
        }

        const now = new Date();
        const eligibility = isDateEligible(newDateId, eventData.schedule as EventSchedule, apptConfig, now);
        if (!eligibility.eligible) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: eligibility.reason || "Selected date is not available for appointments.",
          });
        }

        const slotsResult = getSlotsForDate(newDateId, eventData.schedule as EventSchedule, apptConfig, now);
        const newSlot = slotsResult.slots.find((s) => s.slotId === newSlotId);
        if (!newSlot) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid appointment slot for this date.",
          });
        }
        if (newSlot.status === "PAST") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This appointment time slot has already passed.",
          });
        }
        if (newSlot.status !== "AVAILABLE") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Selected time slot is unavailable.",
          });
        }

        // 9. Prevent Duplicate Active Booking on Target Slot
        const attendeeUserId = oldTicketData.attendee?.userId;
        const ticketsRef = eventRef.collection("tickets");
        const existingTicketsSnap = await transaction.get(
          ticketsRef
            .where("attendee.userId", "==", attendeeUserId)
            .where("sessionId", "==", newDateId)
            .where("type", "==", "APPOINTMENT")
            .where("status", "==", "BOOKED")
            .limit(10)
        );
        const hasDuplicate = existingTicketsSnap.docs.some((d) => {
          if (d.id === ticketId) return false;
          return d.data().apptData?.slotId === newSlotId;
        });
        if (hasDuplicate) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "You already have an appointment booked for this slot.",
          });
        }

        // 10. References & Reads (All reads precede all writes)
        const oldSlotRef = (oldDateId && oldSlotId)
          ? eventRef.collection("sessions").doc(oldDateId).collection("slots").doc(oldSlotId)
          : null;
        const oldSlotSnap = oldSlotRef ? await transaction.get(oldSlotRef) : null;

        const newSessionRef = eventRef.collection("sessions").doc(newDateId);
        const newSessionSnap = await transaction.get(newSessionRef);

        const newSlotRef = newSessionRef.collection("slots").doc(newSlotId);
        const newSlotSnap = await transaction.get(newSlotRef);

        // 11. Capacity Check on New Slot
        const currentOccupancy = newSlotSnap.exists ? (newSlotSnap.data()!.currentOccupancy ?? 0) : 0;
        const maxCapacity = newSlotSnap.exists ? (newSlotSnap.data()!.capacity ?? capacityPerSlot) : capacityPerSlot;
        if (currentOccupancy >= maxCapacity) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This appointment slot is fully booked. Please choose another slot.",
          });
        }

        // 12. Atomic Writes:
        // A. Release old slot capacity
        if (oldSlotRef && oldSlotSnap && oldSlotSnap.exists) {
          const oldOccupancy = oldSlotSnap.data()?.currentOccupancy ?? 1;
          transaction.update(oldSlotRef, {
            currentOccupancy: Math.max(0, oldOccupancy - 1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // B. Ensure new session
        if (!newSessionSnap.exists) {
          transaction.set(newSessionRef, {
            eventId,
            date: newDateId,
            status: "ACTIVE",
            effectiveApptConfig: apptConfig,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          transaction.update(newSessionRef, {
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // C. Reserve new slot
        if (!newSlotSnap.exists) {
          transaction.set(newSlotRef, {
            slotId: newSlotId,
            startTime: newSlot.startTime,
            endTime: newSlot.endTime,
            displayTime: newSlot.displayTime,
            capacity: maxCapacity,
            currentOccupancy: 1,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          transaction.update(newSlotRef, {
            currentOccupancy: currentOccupancy + 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // D. Create new Ticket
        const newTicketRef = ticketsRef.doc();
        transaction.set(newTicketRef, {
          type: "APPOINTMENT",
          sessionId: newDateId,
          attendee: oldTicketData.attendee,
          intakeResponses: Array.isArray(oldTicketData.intakeResponses) ? oldTicketData.intakeResponses : [],
          status: "BOOKED",
          apptData: {
            slotId: newSlotId,
            startTime: newSlot.startTime,
            endTime: newSlot.endTime,
            displayTime: newSlot.displayTime,
            date: newDateId,
            timezone: eventData.schedule?.timezone || "UTC",
          },
          notes: notes?.trim() || oldTicketData.notes || null,
          rescheduledFromTicketId: ticketId,
          createdAt: FieldValue.serverTimestamp(),
          calledAt: null,
          checkedInAt: null,
          completedAt: null,
          noShowAt: null,
          resolvedAt: null,
        });

        // E. Transition old ticket to RESCHEDULED
        transaction.update(ticketRef, {
          status: "RESCHEDULED",
          rescheduledToTicketId: newTicketRef.id,
          resolvedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          oldTicketId: ticketId,
          newTicketId: newTicketRef.id,
          status: "BOOKED" as const,
          date: newDateId,
          slotId: newSlotId,
          displayTime: newSlot.displayTime,
        };
      });
    }),
});

function toEpochMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "string") {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value === "object") {
    const obj = value as { toMillis?: () => number; toDate?: () => Date; seconds?: unknown; nanoseconds?: unknown };
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === "function") {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === "number" && Number.isFinite(obj.seconds)) {
      const nanos = typeof obj.nanoseconds === "number" && Number.isFinite(obj.nanoseconds) ? obj.nanoseconds : 0;
      return obj.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return null;
}

/**
 * Shared transactional helper to resolve a CALLED ticket as COMPLETED, SKIPPED, or NO_SHOW.
 * Enforces:
 * - Event must be in LIVE_QUEUE mode.
 * - Ticket must be LIVE_QUEUE and currently in 'CALLED' state.
 * - Sets 'status' and 'resolvedAt'.
 * - Sets 'Session.queueState.currentlyServingSequence = 0' (station vacant, ready for next call).
 * - Leaves 'activeWaitingCount' unchanged (it was already decremented by callNext).
 * - Idempotently returns if the ticket is already in the target terminal state.
 */
async function resolveCalledTicket<TStatus extends "COMPLETED" | "SKIPPED" | "NO_SHOW">(
  adminFirestore: FirebaseFirestore.Firestore,
  eventId: string,
  ticketId: string,
  targetStatus: TStatus
): Promise<{ ticketId: string; status: TStatus; alreadyResolved: boolean }> {
  const result = await adminFirestore.runTransaction(async (transaction) => {
    const eventRef = adminFirestore.collection("events").doc(eventId);
    const eventSnap = await transaction.get(eventRef);
    if (!eventSnap.exists) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
    }
    const eventData = eventSnap.data()!;
    if (!Array.isArray(eventData.supportedModes) || !eventData.supportedModes.includes("LIVE_QUEUE")) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Event does not support live queues" });
    }

    const ticketRef = eventRef.collection("tickets").doc(ticketId);
    const ticketSnap = await transaction.get(ticketRef);
    if (!ticketSnap.exists) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
    }
    const ticketData = ticketSnap.data()!;

    if (ticketData.type && ticketData.type !== "LIVE_QUEUE") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Live queue operations only apply to live queue tickets",
      });
    }

    // Idempotent return if already in target state
    if (ticketData.status === targetStatus) {
      return { ticketId, status: targetStatus, alreadyResolved: true, sessionId: null };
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
    const calledSnap = ticketData.sessionId
      ? await transaction.get(
          eventRef
            .collection("tickets")
            .where("sessionId", "==", ticketData.sessionId)
            .where("status", "==", "CALLED")
            .orderBy("queueData.tokenSequence", "asc")
        )
      : null;

    // Only genuine CALLED -> COMPLETED transitions record anonymized service telemetry
    const telemetryRef =
      targetStatus === "COMPLETED" ? eventRef.collection("telemetry").doc("service") : null;
    const telemetrySnap = telemetryRef ? await transaction.get(telemetryRef) : null;

    const remainingCalled = (calledSnap?.docs ?? [])
      .filter((doc) => doc.id !== ticketId)
      .sort(
        (a, b) =>
          ((a.data()?.queueData?.tokenSequence as number | undefined) ?? Number.MAX_SAFE_INTEGER) -
          ((b.data()?.queueData?.tokenSequence as number | undefined) ?? Number.MAX_SAFE_INTEGER)
      );
    const nextServingSequence =
      (remainingCalled[0]?.data()?.queueData?.tokenSequence as number | undefined) ?? 0;

    // Perform writes:
    transaction.update(ticketRef, {
      status: targetStatus,
      resolvedAt: FieldValue.serverTimestamp(),
    });

    if (telemetryRef && telemetrySnap) {
      const prev = telemetrySnap.exists
        ? parseServiceTelemetry(telemetrySnap.data())
        : createEmptyServiceTelemetry();

      const rawContext =
        ticketData.serviceContext && typeof ticketData.serviceContext === "object"
          ? (ticketData.serviceContext as Record<string, unknown>)
          : null;

      // Authoritative Firestore calledAt Timestamp takes precedence; calledAtEpochMs serves as deterministic fallback
      const calledMs =
        toEpochMs(ticketData.calledAt) ??
        (rawContext ? toEpochMs(rawContext.calledAtEpochMs) : null);
      const resolvedMs = Date.now();
      const durationMins = calledMs !== null ? (resolvedMs - calledMs) / 60_000 : null;

      const queueDepthAtCall =
        rawContext && typeof rawContext.queueDepthAtCall === "number" ? rawContext.queueDepthAtCall : null;
      const timeOfDayFraction =
        rawContext && typeof rawContext.timeOfDayFractionAtCall === "number"
          ? rawContext.timeOfDayFractionAtCall
          : null;
      const dayOfWeekFraction =
        rawContext && typeof rawContext.dayOfWeekFractionAtCall === "number"
          ? rawContext.dayOfWeekFractionAtCall
          : null;

      const isValidObservation =
        durationMins !== null &&
        Number.isFinite(durationMins) &&
        durationMins >= MIN_VALID_SERVICE_MINS &&
        durationMins <= MAX_VALID_SERVICE_MINS &&
        queueDepthAtCall !== null &&
        Number.isFinite(queueDepthAtCall) &&
        queueDepthAtCall >= 0 &&
        timeOfDayFraction !== null &&
        Number.isFinite(timeOfDayFraction) &&
        timeOfDayFraction >= 0 &&
        timeOfDayFraction <= 1 &&
        dayOfWeekFraction !== null &&
        Number.isFinite(dayOfWeekFraction) &&
        dayOfWeekFraction >= 0 &&
        dayOfWeekFraction <= 1;

      let nextValidCount = prev.validObservationCount;
      let nextTotalValidMins = prev.totalValidServiceMins;
      let nextRollingAvg = prev.rollingAvgServiceMins;
      let nextRecentSamples = prev.recentSamples;

      const sampleVersion =
        rawContext && typeof rawContext.featureVersion === "number" && Number.isInteger(rawContext.featureVersion)
          ? rawContext.featureVersion
          : 1;

      if (isValidObservation && durationMins !== null) {
        const roundedDuration = Number(durationMins.toFixed(2));
        nextValidCount += 1;
        nextTotalValidMins = Number((prev.totalValidServiceMins + roundedDuration).toFixed(2));
        nextRecentSamples = [
          ...prev.recentSamples,
          {
            d: roundedDuration,
            q: Math.max(0, Math.round(queueDepthAtCall!)),
            t: Number(timeOfDayFraction!.toFixed(4)),
            w: Number(dayOfWeekFraction!.toFixed(4)),
            v: sampleVersion,
          },
        ].slice(-MAX_RECENT_TELEMETRY_SAMPLES);
        const rollingSum = nextRecentSamples.reduce((acc, s) => acc + s.d, 0);
        nextRollingAvg = Number((rollingSum / nextRecentSamples.length).toFixed(2));
      }

      transaction.set(telemetryRef, {
        schemaVersion: TELEMETRY_SCHEMA_VERSION,
        completedCount: prev.completedCount + 1,
        validObservationCount: nextValidCount,
        totalValidServiceMins: nextTotalValidMins,
        rollingAvgServiceMins: nextRollingAvg,
        recentSamples: nextRecentSamples,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Update Session: currentlyServingSequence clears to 0 and clears activeServiceStartedAtMs unless another CALLED ticket remains
    if (sessionRef && sessionSnap && sessionSnap.exists) {
      const queueState = sessionSnap.data()?.queueState || {};
      const remainingCalledData = remainingCalled[0]?.data();
      const remainingStartedAtMs =
        nextServingSequence > 0 && remainingCalledData
          ? toEpochMs(remainingCalledData.calledAt) ??
            toEpochMs(remainingCalledData.serviceContext?.calledAtEpochMs) ??
            null
          : null;
      transaction.update(sessionRef, {
        queueState: {
          ...queueState,
          currentlyServingSequence: nextServingSequence,
          activeServiceStartedAtMs: remainingStartedAtMs,
        },
      });
    }

    return { ticketId, status: targetStatus, alreadyResolved: false, sessionId: ticketData.sessionId };
  });

  // Post-transaction FCM proximity dispatch for downstream queue attendees
  if (!result.alreadyResolved && result.sessionId) {
    try {
      await dispatchQueueProximityPush(eventId, result.sessionId);
    } catch (err) {
      console.error(`Post-${targetStatus} push failed:`, err);
    }
  }

  return { ticketId: result.ticketId, status: result.status, alreadyResolved: result.alreadyResolved };
}
