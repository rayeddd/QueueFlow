import "server-only";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { checkOperatingHours, getSessionDateId } from "@/server/queue/sessions";
import {
  getSlotsForDate,
  isDateEligible,
  type DefaultApptConfig,
  type EventSchedule,
} from "@/lib/appointments/schedule";
import { sanitizeUntrustedText } from "./prompt";

export interface GroundedEventRef {
  id: string;
  title: string;
  category: string;
  supportedModes: string[];
  placeName?: string;
  waitingCount?: number;
  currentlyServingSequence?: number;
  baselineWaitMins?: number | null;
  sessionStatus?: string;
}

interface BuiltAiContext {
  promptContextJson: string;
  groundedEvents: GroundedEventRef[];
  fallbackSummary: string;
  stats: {
    activeEventCount: number;
    callerTicketCount: number;
    callerHostedCount: number;
  };
}

const MAX_ACTIVE_EVENTS_SCAN = 25;
const MAX_CONTEXT_EVENTS = 6;
const MAX_ANNOUNCEMENTS_PER_EVENT = 2;

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function wrapUntrusted(text: unknown, maxLen: number): string {
  const sanitized = sanitizeUntrustedText(text, maxLen);
  if (!sanitized) return "";
  return `<untrusted_ugc>${sanitized}</untrusted_ugc>`;
}

function resolveEventTimezone(data: Record<string, unknown> | null | undefined): string {
  if (!data) return "UTC";
  if (typeof data.timezone === "string" && data.timezone.trim()) {
    return data.timezone.trim();
  }
  const schedule = data.schedule as Record<string, unknown> | null | undefined;
  if (typeof schedule?.timezone === "string" && schedule.timezone.trim()) {
    return schedule.timezone.trim();
  }
  return "UTC";
}

function addDaysToDateId(dateId: string, days: number): string {
  const [year, month, day] = dateId.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

interface MergedSlotAvailability {
  slotId: string;
  displayTime: string;
  status: "AVAILABLE" | "FULL" | "PAST" | "UNAVAILABLE";
  spotsLeft: number;
  capacity: number;
  occupied: number;
}

interface DateSlotSummary {
  date: string;
  eligible: boolean;
  reason?: string;
  availableSlotCount: number;
  slots: MergedSlotAvailability[];
}

async function resolveAppointmentAvailabilityContext(params: {
  eventRef: DocumentReference;
  scheduleRaw: Record<string, unknown> | null;
  apptConfigRaw: Record<string, unknown> | null;
  timezone: string;
  sessionDateId: string;
  now: Date;
}): Promise<{
  configValid: boolean;
  availabilityStatus: "AVAILABLE" | "FULL" | "UNAVAILABLE_CONFIG" | "CLOSED_OR_INELIGIBLE";
  configError?: string;
  advanceBookingDays: number | null;
  advanceBookingMaxDate?: string | null;
  todayAvailability: DateSlotSummary;
  upcomingEligibleDates: DateSlotSummary[];
}> {
  const cfg = params.apptConfigRaw as DefaultApptConfig | null;
  const slotDurationMins = cfg?.slotDurationMins;
  const capacityPerSlot = cfg?.capacityPerSlot;
  if (
    !cfg ||
    typeof slotDurationMins !== "number" ||
    slotDurationMins <= 0 ||
    typeof capacityPerSlot !== "number" ||
    capacityPerSlot <= 0
  ) {
    return {
      configValid: false,
      availabilityStatus: "UNAVAILABLE_CONFIG",
      configError: "Appointment slot duration or capacity is not configured.",
      advanceBookingDays: null,
      todayAvailability: {
        date: params.sessionDateId,
        eligible: false,
        reason: "Appointment configuration is missing or invalid.",
        availableSlotCount: 0,
        slots: [],
      },
      upcomingEligibleDates: [],
    };
  }

  const effectiveSchedule: EventSchedule = {
    ...(params.scheduleRaw as Partial<EventSchedule> | undefined),
    type: params.scheduleRaw?.type === "ONE_TIME" ? "ONE_TIME" : "RECURRING",
    timezone: params.timezone,
  };

  async function evaluateSingleDate(dateId: string): Promise<DateSlotSummary> {
    const generated = getSlotsForDate(dateId, effectiveSchedule, cfg, params.now);
    if (!generated.hasConfiguredSlots || generated.slots.length === 0) {
      return {
        date: dateId,
        eligible: false,
        reason: generated.message || "Date not eligible for appointments",
        availableSlotCount: 0,
        slots: [],
      };
    }

    const slotsSnap = await params.eventRef
      .collection("sessions")
      .doc(dateId)
      .collection("slots")
      .get();

    const persistedMap = new Map<string, { occupied: number; capacity: number }>();
    for (const slDoc of slotsSnap.docs) {
      const sd = slDoc.data();
      const occ = typeof sd.currentOccupancy === "number" ? Math.max(0, sd.currentOccupancy) : 0;
      const cap =
        typeof sd.capacity === "number" && sd.capacity > 0 ? sd.capacity : capacityPerSlot!;
      persistedMap.set(slDoc.id, { occupied: occ, capacity: cap });
    }

    const merged: MergedSlotAvailability[] = generated.slots.map((slot) => {
      const persisted = persistedMap.get(slot.slotId);
      const cap = persisted?.capacity ?? capacityPerSlot!;
      const occ = persisted?.occupied ?? 0;

      if (slot.status !== "AVAILABLE") {
        return {
          slotId: slot.slotId,
          displayTime: slot.displayTime,
          status: slot.status,
          spotsLeft: 0,
          capacity: cap,
          occupied: occ,
        };
      }

      const spotsLeft = Math.max(0, cap - occ);
      return {
        slotId: slot.slotId,
        displayTime: slot.displayTime,
        status: spotsLeft > 0 ? "AVAILABLE" : "FULL",
        spotsLeft,
        capacity: cap,
        occupied: occ,
      };
    });

    const openSlots = merged.filter((s) => s.status === "AVAILABLE");
    return {
      date: dateId,
      eligible: true,
      availableSlotCount: openSlots.length,
      slots: merged.slice(0, 8),
    };
  }

  const todayAvailability = await evaluateSingleDate(params.sessionDateId);

  const rawAdvanceDays =
    typeof cfg.advanceBookingDays === "number" && cfg.advanceBookingDays > 0
      ? Math.floor(cfg.advanceBookingDays)
      : null;
  const searchHorizon = rawAdvanceDays !== null ? Math.min(14, rawAdvanceDays) : 7;

  const upcomingEligibleDates: DateSlotSummary[] = [];
  for (let offset = 1; offset <= searchHorizon && upcomingEligibleDates.length < 2; offset++) {
    const candidateDate = addDaysToDateId(params.sessionDateId, offset);
    const eligibility = isDateEligible(candidateDate, effectiveSchedule, cfg, params.now);
    if (eligibility.eligible) {
      upcomingEligibleDates.push(await evaluateSingleDate(candidateDate));
    }
  }

  const totalOpenFound =
    todayAvailability.availableSlotCount +
    upcomingEligibleDates.reduce((sum, d) => sum + d.availableSlotCount, 0);

  const availabilityStatus =
    totalOpenFound > 0
      ? "AVAILABLE"
      : todayAvailability.eligible || upcomingEligibleDates.length > 0
      ? "FULL"
      : "CLOSED_OR_INELIGIBLE";

  return {
    configValid: true,
    availabilityStatus,
    advanceBookingDays: rawAdvanceDays,
    advanceBookingMaxDate:
      rawAdvanceDays !== null ? addDaysToDateId(params.sessionDateId, rawAdvanceDays) : null,
    todayAvailability,
    upcomingEligibleDates,
  };
}

function formatScheduleSummary(schedule: Record<string, unknown> | null | undefined): string[] {
  const rules = schedule?.rules;
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const summary: string[] = [];
  for (const r of rules) {
    if (!r || typeof r !== "object") continue;
    const rule = r as { dayOfWeek?: unknown; startTime?: unknown; endTime?: unknown };
    if (
      typeof rule.dayOfWeek === "number" &&
      rule.dayOfWeek >= 0 &&
      rule.dayOfWeek <= 6 &&
      typeof rule.startTime === "string" &&
      typeof rule.endTime === "string"
    ) {
      summary.push(`${WEEKDAY_LABELS[rule.dayOfWeek]} ${rule.startTime}-${rule.endTime}`);
    }
  }
  return summary;
}

function scoreEventRelevance(
  queryTokens: string[],
  eventId: string,
  data: Record<string, unknown>
): number {
  if (queryTokens.length === 0) return 0;
  const haystacks = [
    eventId,
    typeof data.title === "string" ? data.title : "",
    typeof data.category === "string" ? data.category : "",
    typeof data.description === "string" ? data.description : "",
    typeof data.hostDisplayName === "string" ? data.hostDisplayName : "",
    typeof (data.location as { placeName?: unknown } | undefined)?.placeName === "string"
      ? ((data.location as { placeName: string }).placeName)
      : "",
  ]
    .join(" ")
    .toLowerCase();

  let score = 0;
  for (const tok of queryTokens) {
    if (tok === eventId.toLowerCase()) score += 10;
    else if (haystacks.includes(tok)) score += 2;
  }
  return score;
}

/**
 * Builds authoritative, strictly scoped QueueFlow live context from Firestore Admin SDK.
 * - Never includes other users' private records, emails, phone numbers, or intake answers.
 * - Treats event descriptions and announcements strictly as sandboxed <untrusted_ugc> data.
 */
export async function buildQueueFlowAiContext(params: {
  db: Firestore;
  uid: string | null;
  query: string;
  now?: Date;
}): Promise<BuiltAiContext> {
  const now = params.now ?? new Date();
  const queryTokens = params.query
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);

  // 1. Fetch active public events
  const activeSnap = await params.db
    .collection("events")
    .where("status", "==", "ACTIVE")
    .limit(MAX_ACTIVE_EVENTS_SCAN)
    .get();

  const ranked = activeSnap.docs
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        data,
        score: scoreEventRelevance(queryTokens, doc.id, data),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CONTEXT_EVENTS);

  const groundedEvents: GroundedEventRef[] = [];
  const contextEvents: Array<Record<string, unknown>> = [];

  for (const item of ranked) {
    const d = item.data;
    const supportedModes = Array.isArray(d.supportedModes)
      ? (d.supportedModes as string[])
      : [];
    const schedule = (d.schedule as Record<string, unknown> | null) ?? null;
    const timezone = resolveEventTimezone(d);
    const sessionDateId = getSessionDateId(timezone, now);

    const eventRef = params.db.collection("events").doc(item.id);
    const [sessionSnap, annSnap, appointmentAvailability] = await Promise.all([
      eventRef.collection("sessions").doc(sessionDateId).get(),
      eventRef
        .collection("announcements")
        .orderBy("createdAt", "desc")
        .limit(MAX_ANNOUNCEMENTS_PER_EVENT)
        .get(),
      supportedModes.includes("APPOINTMENT")
        ? resolveAppointmentAvailabilityContext({
            eventRef,
            scheduleRaw: schedule,
            apptConfigRaw: (d.defaultApptConfig as Record<string, unknown> | null) ?? null,
            timezone,
            sessionDateId,
            now,
          })
        : Promise.resolve(null),
    ]);

    const defaultQueueConfig = (d.defaultQueueConfig as Record<string, unknown> | null) ?? null;
    const serviceTimeMins =
      typeof defaultQueueConfig?.defaultServiceTimeMins === "number" &&
      defaultQueueConfig.defaultServiceTimeMins > 0
        ? defaultQueueConfig.defaultServiceTimeMins
        : null;

    let sessionStatus = "NOT_STARTED_TODAY";
    let sessionDataAvailable = false;
    let waitingCount: number | undefined;
    let servingSequence: number | undefined;
    let baselineWaitMins: number | null = null;

    if (sessionSnap.exists) {
      const sData = sessionSnap.data()!;
      const qState = (sData.queueState as Record<string, unknown> | undefined) ?? {};
      sessionStatus = typeof sData.status === "string" ? sData.status : "ACTIVE";
      sessionDataAvailable = true;
      if (supportedModes.includes("LIVE_QUEUE")) {
        waitingCount =
          typeof qState.activeWaitingCount === "number" ? qState.activeWaitingCount : undefined;
        servingSequence =
          typeof qState.currentlyServingSequence === "number"
            ? qState.currentlyServingSequence
            : undefined;
        baselineWaitMins =
          serviceTimeMins !== null && typeof waitingCount === "number"
            ? Math.max(0, waitingCount * serviceTimeMins)
            : null;
      }
    }

    const opHours = checkOperatingHours(schedule, now);
    const location = (d.location as Record<string, unknown> | undefined) ?? {};
    const placeNameClean = sanitizeUntrustedText(location.placeName, 100);
    const ratingMetrics = (d.ratingMetrics as Record<string, unknown> | undefined) ?? {};
    const intakeSchema = Array.isArray(d.intakeSchema) ? d.intakeSchema : [];

    const announcements = annSnap.docs.map((aDoc) => {
      const a = aDoc.data();
      return {
        text: wrapUntrusted(a.content ?? a.text, 220),
      };
    });

    groundedEvents.push({
      id: item.id,
      title: sanitizeUntrustedText(d.title, 100) || "Untitled Event",
      category: typeof d.category === "string" ? d.category : "OTHER",
      supportedModes,
      ...(placeNameClean ? { placeName: placeNameClean } : {}),
      ...(waitingCount !== undefined ? { waitingCount } : {}),
      ...(servingSequence !== undefined ? { currentlyServingSequence: servingSequence } : {}),
      ...(baselineWaitMins !== null ? { baselineWaitMins } : {}),
      sessionStatus,
    });

    contextEvents.push({
      eventId: item.id,
      title: wrapUntrusted(d.title, 120),
      description: wrapUntrusted(d.description, 260),
      category: typeof d.category === "string" ? d.category : "OTHER",
      status: d.status,
      supportedModes,
      venueName: wrapUntrusted(location.placeName, 100),
      venueAddress: wrapUntrusted(location.address, 140),
      timezone,
      operatingStatusNow: opHours.open ? "OPEN" : `CLOSED (${opHours.reason})`,
      scheduleRules: formatScheduleSummary(schedule),
      sessionDateToday: sessionDateId,
      sessionStatus,
      sessionDataAvailable,
      ...(supportedModes.includes("LIVE_QUEUE")
        ? {
            liveQueue: {
              tokenPrefix:
                typeof defaultQueueConfig?.tokenPrefix === "string"
                  ? defaultQueueConfig.tokenPrefix
                  : "A",
              sessionDataAvailable,
              activeWaitingCount: waitingCount ?? null,
              currentlyServingSequence: servingSequence ?? null,
              defaultServiceTimeMins: serviceTimeMins,
              baselineEstimatedWaitMins: baselineWaitMins,
            },
          }
        : {}),
      ...(supportedModes.includes("APPOINTMENT")
        ? {
            appointmentConfig: d.defaultApptConfig ?? null,
            appointmentAvailability,
          }
        : {}),
      intakeQuestionCount: intakeSchema.length,
      ratingAverage: typeof ratingMetrics.average === "number" ? ratingMetrics.average : 0,
      ratingCount: typeof ratingMetrics.count === "number" ? ratingMetrics.count : 0,
      recentAnnouncements: announcements,
    });
  }

  // 2. Authenticated Caller Records (strictly scoped by verified Firebase UID; ZERO PII passed)
  const callerTickets: Array<Record<string, unknown>> = [];
  const callerAppointments: Array<Record<string, unknown>> = [];
  const callerHostedEvents: Array<Record<string, unknown>> = [];

  if (params.uid) {
    const [ticketsSnap, hostedSnap] = await Promise.all([
      params.db
        .collectionGroup("tickets")
        .where("attendee.userId", "==", params.uid)
        .get(),
      params.db
        .collection("events")
        .where("hostUserId", "==", params.uid)
        .limit(10)
        .get(),
    ]);

    // Filter to active ticket/appointment candidates BEFORE fetching parent events so completed/cancelled history does not incur wasted db.getAll reads.
    const activeTicketCandidates = ticketsSnap.docs
      .map((doc) => {
        const d = doc.data();
        const status = typeof d.status === "string" ? d.status : "";
        const type = typeof d.type === "string" ? d.type : "LIVE_QUEUE";
        const isActiveAppt =
          type === "APPOINTMENT" && (status === "BOOKED" || status === "CHECKED_IN");
        const isActiveQueue =
          type !== "APPOINTMENT" &&
          (status === "WAITING" || status === "NEXT" || status === "CALLED");
        if (!isActiveAppt && !isActiveQueue) return null;
        const parts = doc.ref.path.split("/");
        const eventId = parts.length >= 2 && parts[0] === "events" ? parts[1] : "";
        return { data: d, status, isActiveAppt, eventId };
      })
      .filter(
        (c): c is { data: Record<string, unknown>; status: string; isActiveAppt: boolean; eventId: string } =>
          c !== null
      );

    const relevantEventIds = new Set<string>();
    for (const candidate of activeTicketCandidates) {
      if (candidate.eventId) {
        relevantEventIds.add(candidate.eventId);
      }
    }

    const eventTitleLookup = new Map<string, string>();
    if (relevantEventIds.size > 0) {
      const refs = Array.from(relevantEventIds).map((eid) =>
        params.db.collection("events").doc(eid)
      );
      const evDocs = await params.db.getAll(...refs);
      for (const evDoc of evDocs) {
        if (evDoc.exists) {
          eventTitleLookup.set(evDoc.id, wrapUntrusted(evDoc.data()?.title, 100));
        }
      }
    }

    const queueResolutionPromises: Array<Promise<Record<string, unknown>>> = [];
    for (const candidate of activeTicketCandidates) {
      const { data: d, status, isActiveAppt, eventId } = candidate;
      const eventTitle = eventTitleLookup.get(eventId) || wrapUntrusted("QueueFlow Event", 40);

      if (isActiveAppt) {
        const apptData = (d.apptData as Record<string, unknown> | undefined) ?? {};
        callerAppointments.push({
          eventId,
          eventTitle,
          status,
          date: typeof apptData.date === "string" ? apptData.date : null,
          displayTime: typeof apptData.displayTime === "string" ? apptData.displayTime : null,
          timezone: typeof apptData.timezone === "string" ? apptData.timezone : null,
        });
      } else {
        const qData = (d.queueData as Record<string, unknown> | undefined) ?? {};
        const tokenSequence =
          typeof qData.tokenSequence === "number" ? qData.tokenSequence : null;
        const sessionId = typeof d.sessionId === "string" ? d.sessionId : null;

        queueResolutionPromises.push(
          (async () => {
            let peopleAhead: number | null = null;
            let sessionStatus = "UNAVAILABLE";
            let sessionDataAvailable = false;

            if (eventId && sessionId) {
              const sessSnap = await params.db
                .collection("events")
                .doc(eventId)
                .collection("sessions")
                .doc(sessionId)
                .get();
              if (sessSnap.exists) {
                sessionDataAvailable = true;
                sessionStatus =
                  typeof sessSnap.data()?.status === "string" ? sessSnap.data()!.status : "ACTIVE";
              }
            }

            // Authoritative queue-position semantics from tickets.ts (getWaitPosition):
            // CALLED & NEXT yield peopleAhead = 0; WAITING queries ahead count when session exists.
            if (status === "CALLED" || status === "NEXT") {
              peopleAhead = 0;
            } else if (
              status === "WAITING" &&
              sessionDataAvailable &&
              eventId &&
              sessionId &&
              tokenSequence !== null
            ) {
              const aheadSnap = await params.db
                .collection("events")
                .doc(eventId)
                .collection("tickets")
                .where("sessionId", "==", sessionId)
                .where("status", "==", "WAITING")
                .where("queueData.tokenSequence", "<", tokenSequence)
                .count()
                .get();
              peopleAhead = aheadSnap.data().count;
            }

            return {
              eventId,
              eventTitle,
              status,
              displayToken: typeof qData.displayToken === "string" ? qData.displayToken : null,
              peopleAhead,
              sessionId,
              sessionStatus,
              sessionDataAvailable,
            };
          })()
        );
      }
    }
    callerTickets.push(...(await Promise.all(queueResolutionPromises)));

    for (const hDoc of hostedSnap.docs) {
      const hd = hDoc.data();
      const timezone = resolveEventTimezone(hd);
      const sessionId = getSessionDateId(timezone, now);
      const sessSnap = await hDoc.ref.collection("sessions").doc(sessionId).get();
      const qState = (sessSnap.data()?.queueState as Record<string, unknown> | undefined) ?? {};

      callerHostedEvents.push({
        eventId: hDoc.id,
        title: wrapUntrusted(hd.title, 100),
        status: typeof hd.status === "string" ? hd.status : "ACTIVE",
        supportedModes: Array.isArray(hd.supportedModes) ? hd.supportedModes : [],
        timezone,
        todaySessionDate: sessionId,
        todaySessionStatus: sessSnap.exists
          ? ((sessSnap.data()?.status as string) ?? "ACTIVE")
          : "NOT_STARTED_TODAY",
        sessionDataAvailable: sessSnap.exists,
        activeWaitingCount:
          sessSnap.exists && typeof qState.activeWaitingCount === "number"
            ? qState.activeWaitingCount
            : null,
        currentlyServingSequence:
          sessSnap.exists && typeof qState.currentlyServingSequence === "number"
            ? qState.currentlyServingSequence
            : null,
      });
    }
  }

  const structuredPayload = {
    retrievedAtIso: now.toISOString(),
    callerAuthenticated: Boolean(params.uid),
    discoveryMetadata: {
      scannedActiveEventCount: activeSnap.docs.length,
      scanLimit: MAX_ACTIVE_EVENTS_SCAN,
      scanTruncated: activeSnap.docs.length >= MAX_ACTIVE_EVENTS_SCAN,
      returnedEventCount: contextEvents.length,
      note: "Discovery reflects up to 25 active events matched to this query; it is not an exhaustive QueueFlow catalog.",
    },
    activeEvents: contextEvents,
    ...(params.uid
      ? {
          callerActiveQueueTickets: callerTickets,
          callerUpcomingAppointments: callerAppointments,
          callerHostedEvents,
        }
      : {}),
  };

  const fallbackSummary =
    groundedEvents.length > 0
      ? `Found ${groundedEvents.length} active QueueFlow service(s): ${groundedEvents
          .slice(0, 3)
          .map((e) =>
            typeof e.waitingCount === "number"
              ? `${e.title} (${e.waitingCount} waiting)`
              : e.title
          )
          .join("; ")}. Open any event card to view live queue status or book.`
      : "No active events matched right now in QueueFlow. Browse Explore to inspect upcoming schedules.";

  return {
    promptContextJson: JSON.stringify(structuredPayload),
    groundedEvents,
    fallbackSummary,
    stats: {
      activeEventCount: activeSnap.docs.length,
      callerTicketCount: callerTickets.length + callerAppointments.length,
      callerHostedCount: callerHostedEvents.length,
    },
  };
}

