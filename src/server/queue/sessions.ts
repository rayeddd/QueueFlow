import { FieldValue } from "firebase-admin/firestore";
import type { DocumentData, DocumentReference, Transaction } from "firebase-admin/firestore";

/**
 * Session v1 helpers (DEC-09).
 *
 * A Session is one occurrence of an Event on a calendar date, identified by
 * `YYYY-MM-DD` in the Event's IANA timezone (docs/data-model.md §5.3).
 * Sessions are materialized lazily on the first valid live-queue join of a day.
 */

export type OperatingHoursClosedReason = "NON_OPERATING_DAY" | "OUTSIDE_HOURS" | "CLOSED_EXCEPTION";

export type OperatingHoursResult =
  | { open: true }
  | { open: false; reason: OperatingHoursClosedReason };

interface LocalTimeParts {
  dateId: string; // YYYY-MM-DD
  dayOfWeek: number; // 0 = Sunday ... 6 = Saturday
  minutes: number; // minutes since local midnight
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function getLocalTimeParts(timezone: string, now: Date): LocalTimeParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";

  return {
    dateId: `${get("year")}-${get("month")}-${get("day")}`,
    dayOfWeek: WEEKDAY_INDEX[get("weekday")] ?? 0,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/**
 * Returns the Session ID (`YYYY-MM-DD`) for `now` in the given IANA timezone.
 * Falls back to UTC when no timezone is configured (matches pre-existing behavior).
 */
export function getSessionDateId(timezone: string | undefined, now: Date = new Date()): string {
  return getLocalTimeParts(timezone || "UTC", now).dateId;
}

function parseClockTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours > 23 || mins > 59) return null;
  return hours * 60 + mins;
}

/** A window is [start, end): valid only if both times parse and end is after start. */
function isWithinWindow(minutes: number, start: unknown, end: unknown): boolean {
  const s = parseClockTime(start);
  const e = parseClockTime(end);
  if (s === null || e === null || e <= s) return false; // malformed or overnight: fail closed
  return minutes >= s && minutes < e;
}

/**
 * Evaluates whether an Event accepts live-queue joins at `now` according to its schedule.
 *
 * Approved policy (DEC-09 B/C):
 * - Empty or missing `rules`: no operating-hours restriction (open).
 * - Otherwise a closed exception for today, a non-operating weekday, or a time
 *   outside every window for today closes the queue to new joins.
 * - An "overridden hours" exception for today replaces that day's window.
 *
 * `dayOfWeek` uses JS numbering (0 = Sunday ... 6 = Saturday); 7 is also accepted as Sunday.
 * Malformed rule entries never match (fail closed).
 */
export function checkOperatingHours(
  schedule: DocumentData | undefined | null,
  now: Date = new Date()
): OperatingHoursResult {
  const rules: unknown = schedule?.rules;
  if (!Array.isArray(rules) || rules.length === 0) {
    return { open: true };
  }

  const local = getLocalTimeParts(schedule?.timezone || "UTC", now);

  const exceptions: unknown[] = Array.isArray(schedule?.exceptions) ? schedule.exceptions : [];
  const todaysException = exceptions.find(
    (ex): ex is DocumentData => typeof ex === "object" && ex !== null && (ex as DocumentData).date === local.dateId
  );

  if (todaysException) {
    if (todaysException.isClosed === true) {
      return { open: false, reason: "CLOSED_EXCEPTION" };
    }
    const hours = todaysException.operatingHours;
    if (hours && typeof hours === "object") {
      return isWithinWindow(local.minutes, hours.start, hours.end)
        ? { open: true }
        : { open: false, reason: "OUTSIDE_HOURS" };
    }
  }

  const todaysRules = rules.filter(
    (rule): rule is DocumentData =>
      typeof rule === "object" &&
      rule !== null &&
      typeof (rule as DocumentData).dayOfWeek === "number" &&
      (rule as DocumentData).dayOfWeek % 7 === local.dayOfWeek
  );

  if (todaysRules.length === 0) {
    return { open: false, reason: "NON_OPERATING_DAY" };
  }

  return todaysRules.some((rule) => isWithinWindow(local.minutes, rule.startTime, rule.endTime))
    ? { open: true }
    : { open: false, reason: "OUTSIDE_HOURS" };
}

export interface EnsuredSession {
  sessionRef: DocumentReference;
  /** Existing session data, or the freshly materialized (not yet written) data when `isNew`. */
  sessionData: DocumentData;
  /** True when the session did not exist and the caller must write it with `transaction.create`. */
  isNew: boolean;
}

/**
 * Reads the Session for `dateId`, or materializes it in memory from the Event's defaults
 * if it does not exist.
 *
 * This helper only READS. Firestore transactions forbid reads after writes, and the caller
 * still has reads to perform (duplicate-ticket check), so the caller performs the single
 * write afterwards:
 *   - `isNew`  -> `transaction.create(sessionRef, { ...sessionData, queueState: <post-join> })`
 *   - otherwise -> `transaction.update(sessionRef, { queueState: <post-join> })`
 *
 * `create` fails if the document already exists and the transaction's read of a missing
 * document makes concurrent first joins conflict and retry, so an existing Session (and its
 * `nextSequence`) can never be overwritten or reset.
 */
export async function ensureSession(
  transaction: Transaction,
  eventRef: DocumentReference,
  eventData: DocumentData,
  dateId: string
): Promise<EnsuredSession> {
  const sessionRef = eventRef.collection("sessions").doc(dateId);
  const snap = await transaction.get(sessionRef);

  if (snap.exists) {
    return { sessionRef, sessionData: snap.data()!, isNew: false };
  }

  const queueConfig: DocumentData = { ...(eventData.defaultQueueConfig ?? {}) };
  const startingSequence =
    Number.isInteger(queueConfig.startingSequence) && queueConfig.startingSequence >= 1
      ? queueConfig.startingSequence
      : 1;

  const sessionData: DocumentData = {
    eventId: eventRef.id,
    date: dateId,
    status: "ACTIVE",
    effectiveQueueConfig: queueConfig,
    ...(eventData.defaultApptConfig ? { effectiveApptConfig: { ...eventData.defaultApptConfig } } : {}),
    queueState: {
      nextSequence: startingSequence,
      currentlyServingSequence: 0,
      activeWaitingCount: 0,
    },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  return { sessionRef, sessionData, isNew: true };
}
