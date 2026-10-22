/**
 * Appointment Scheduling & Date Utility (Phase 8.1)
 *
 * Implements authoritative timezone-aware date eligibility, operating-window
 * resolution, and discrete appointment slot calculation based strictly on the
 * event's actual Firestore schedule and appointment configuration.
 */

export interface ScheduleRule {
  dayOfWeek: number; // 0 = Sunday ... 6 = Saturday (7 also accepted as Sunday)
  startTime: string; // "HH:mm" 24h
  endTime: string; // "HH:mm" 24h
}

export interface ScheduleException {
  date: string; // "YYYY-MM-DD"
  isClosed: boolean;
  operatingHours?: {
    start: string; // "HH:mm"
    end: string; // "HH:mm"
  };
}

export interface EventSchedule {
  type: "ONE_TIME" | "RECURRING";
  timezone: string; // IANA
  rules?: ScheduleRule[];
  exceptions?: ScheduleException[];
  oneTimeDate?: string; // "YYYY-MM-DD" for ONE_TIME events
  date?: string; // Alternative alias for ONE_TIME event date
  startTime?: string;
  endTime?: string;
}

export interface DefaultApptConfig {
  slotDurationMins?: number;
  capacityPerSlot?: number;
  advanceBookingDays?: number;
  allowCancellation?: boolean;
  allowRescheduling?: boolean;
}

export interface AppointmentSlot {
  slotId: string; // e.g. "09:00" or "0900"
  startTime: string; // "09:00"
  endTime: string; // "09:30"
  displayTime: string; // "9:00 AM – 9:30 AM"
  startMinutes: number;
  endMinutes: number;
  status: "AVAILABLE" | "PAST" | "UNAVAILABLE";
  localDisplayTime?: string;
  crossesDateBoundary?: boolean;
  localDateDisplayShort?: string;
}

export interface SlotTimezoneDetails {
  isDifferentTz: boolean;
  eventTimezone: string;
  attendeeTimezone: string;
  eventTimeDisplay: string;
  eventDateDisplay: string;
  eventTzName: string;
  localTimeDisplay?: string;
  localDateDisplay?: string;
  localDateDisplayShort?: string;
  localTzName?: string;
  crossesDateBoundary: boolean;
  dateBoundaryLabel?: string;
  localSummary?: string;
}

export interface DateEligibilityResult {
  eligible: boolean;
  reason?: string;
  isPast?: boolean;
  isClosed?: boolean;
  isNonOperating?: boolean;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

/**
 * Returns local time components in the specified IANA timezone.
 * Uses event timezone explicitly so browser local time differences do not skew dates.
 */
export function getEventLocalTime(
  timezone: string = "UTC",
  now: Date = new Date()
): {
  dateId: string; // "YYYY-MM-DD"
  year: number;
  month: number; // 1-12
  day: number;
  dayOfWeek: number; // 0-6
  minutes: number;
} {
  const tz = timezone || "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

  return {
    dateId: `${year}-${pad(month)}-${pad(day)}`,
    year,
    month,
    day,
    dayOfWeek: weekdayMap[get("weekday")] ?? 0,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/**
 * Converts a "YYYY-MM-DD" dateId into its calendar weekday index (0 = Sunday ... 6 = Saturday).
 * Calculated deterministically in standard Gregorian calendar without timezone skew.
 */
export function getDayOfWeekFromDateId(dateId: string): number {
  const [year, month, day] = dateId.split("-").map(Number);
  // UTC Date constructor avoids local browser timezone offset shifting the day
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return d.getUTCDay();
}

/**
 * Parses "HH:mm" clock time to minutes since midnight.
 */
export function parseClockTime(val: unknown): number | null {
  if (typeof val !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Formats minutes from midnight to a 12-hour AM/PM string (e.g. 540 -> "9:00 AM", 810 -> "1:30 PM").
 */
export function formatMinutesToTime(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${h12}:${pad(m)} ${ampm}`;
}

/**
 * Formats a dateId ("YYYY-MM-DD") into human-friendly text (e.g. "Thursday, Oct 22, 2026").
 */
export function formatDateDisplay(dateId: string, withWeekday: boolean = true): string {
  const [year, month, day] = dateId.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = WEEKDAY_NAMES[d.getUTCDay()];
  const monthName = MONTH_NAMES[d.getUTCMonth()].slice(0, 3);
  if (withWeekday) {
    return `${weekday}, ${monthName} ${day}, ${year}`;
  }
  return `${monthName} ${day}, ${year}`;
}

/**
 * Checks whether a specific calendar date ("YYYY-MM-DD") is eligible for appointments
 * according to the event's timezone, schedule type, operating rules, and exceptions.
 */
export function isDateEligible(
  dateId: string,
  schedule: EventSchedule | null | undefined,
  defaultApptConfig: DefaultApptConfig | null | undefined,
  now: Date = new Date()
): DateEligibilityResult {
  const local = getEventLocalTime(schedule?.timezone || "UTC", now);

  // 1. Past Date Check: evaluated against event's local date
  if (dateId < local.dateId) {
    return { eligible: false, reason: "Past date", isPast: true };
  }

  // 2. Advance Booking Days limit
  if (defaultApptConfig?.advanceBookingDays && defaultApptConfig.advanceBookingDays > 0) {
    // Add advance days to current event local date
    const [ly, lm, ld] = local.dateId.split("-").map(Number);
    const maxDate = new Date(Date.UTC(ly, lm - 1, ld + defaultApptConfig.advanceBookingDays, 12, 0, 0));
    const maxYear = maxDate.getUTCFullYear();
    const maxMonth = maxDate.getUTCMonth() + 1;
    const maxDay = maxDate.getUTCDate();
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const maxDateId = `${maxYear}-${pad(maxMonth)}-${pad(maxDay)}`;

    if (dateId > maxDateId) {
      return { eligible: false, reason: `Booking only opens ${defaultApptConfig.advanceBookingDays} days in advance` };
    }
  }

  // 3. One-Time Event Check
  if (schedule?.type === "ONE_TIME") {
    const configuredDate =
      schedule.oneTimeDate ||
      schedule.date ||
      (Array.isArray(schedule.exceptions) && schedule.exceptions[0]?.date);

    if (configuredDate && dateId !== configuredDate) {
      return { eligible: false, reason: `Only available on event date (${formatDateDisplay(configuredDate, false)})` };
    }
  }

  // 4. Exceptions Check (Closures or Overrides)
  const exceptions = Array.isArray(schedule?.exceptions) ? schedule.exceptions : [];
  const exception = exceptions.find((ex) => ex.date === dateId);

  if (exception) {
    if (exception.isClosed) {
      return { eligible: false, reason: "Closed on this date", isClosed: true };
    }
    if (exception.operatingHours) {
      return { eligible: true };
    }
  }

  // 5. Operating Rules Check
  const rules = Array.isArray(schedule?.rules) ? schedule.rules : [];
  const hasDirectOneTimeHours =
    schedule?.type === "ONE_TIME" &&
    Boolean(schedule.startTime && schedule.endTime);

  if (rules.length === 0 && !hasDirectOneTimeHours) {
    // Missing schedule / no rules: cannot fabricate availability
    return { eligible: false, reason: "No operating schedule configured for appointments", isNonOperating: true };
  }

  if (hasDirectOneTimeHours) {
    return { eligible: true };
  }

  const dayOfWeek = getDayOfWeekFromDateId(dateId);
  const matchingRules = rules.filter((r) => typeof r.dayOfWeek === "number" && r.dayOfWeek % 7 === dayOfWeek);

  if (matchingRules.length === 0) {
    return { eligible: false, reason: `Closed on ${WEEKDAY_NAMES[dayOfWeek]}s`, isNonOperating: true };
  }

  return { eligible: true };
}

/**
 * Generates available, past, and unavailable appointment slots for a selected dateId.
 * Adheres strictly to configured operating windows and slotDurationMins without fabricating.
 */
export function getSlotsForDate(
  dateId: string,
  schedule: EventSchedule | null | undefined,
  defaultApptConfig: DefaultApptConfig | null | undefined,
  now: Date = new Date(),
  attendeeTimezone?: string
): {
  slots: AppointmentSlot[];
  message?: string;
  hasConfiguredSlots: boolean;
} {
  const eligibility = isDateEligible(dateId, schedule, defaultApptConfig, now);
  if (!eligibility.eligible) {
    return {
      slots: [],
      message: eligibility.reason || "Date not eligible for appointments",
      hasConfiguredSlots: false,
    };
  }

  // Check slot duration
  const slotDuration = defaultApptConfig?.slotDurationMins;
  if (!slotDuration || typeof slotDuration !== "number" || slotDuration <= 0) {
    return {
      slots: [],
      message: "Appointment slot duration is not configured for this event.",
      hasConfiguredSlots: false,
    };
  }

  // Resolve operating windows for this date
  const windows: Array<{ start: number; end: number }> = [];

  const exceptions = Array.isArray(schedule?.exceptions) ? schedule.exceptions : [];
  const exception = exceptions.find((ex) => ex.date === dateId);

  if (exception && exception.operatingHours) {
    const s = parseClockTime(exception.operatingHours.start);
    const e = parseClockTime(exception.operatingHours.end);
    if (s !== null && e !== null && e > s) {
      windows.push({ start: s, end: e });
    }
  } else {
    const dayOfWeek = getDayOfWeekFromDateId(dateId);
    const rules = Array.isArray(schedule?.rules) ? schedule.rules : [];
    let matchingRules = rules.filter((r) => typeof r.dayOfWeek === "number" && r.dayOfWeek % 7 === dayOfWeek);

    if (matchingRules.length === 0 && schedule?.type === "ONE_TIME" && schedule.startTime && schedule.endTime) {
      matchingRules = [{
        dayOfWeek,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
      }];
    }

    for (const rule of matchingRules) {
      const s = parseClockTime(rule.startTime);
      const e = parseClockTime(rule.endTime);
      if (s !== null && e !== null && e > s) {
        windows.push({ start: s, end: e });
      }
    }
  }

  if (windows.length === 0) {
    return {
      slots: [],
      message: "No operating hours configured for this date.",
      hasConfiguredSlots: false,
    };
  }

  // Event local time to determine if slots for today have already passed
  const eventTimezone = schedule?.timezone || "UTC";
  const local = getEventLocalTime(eventTimezone, now);
  const isToday = dateId === local.dateId;

  const slots: AppointmentSlot[] = [];

  for (const win of windows) {
    for (let m = win.start; m + slotDuration <= win.end; m += slotDuration) {
      const startMin = m;
      const endMin = m + slotDuration;

      const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
      const startTimeStr = `${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`;
      const endTimeStr = `${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`;

      const displayTime = `${formatMinutesToTime(startMin)} – ${formatMinutesToTime(endMin)}`;
      const slotId = startTimeStr.replace(":", "");

      // If date is today and slot has already started/passed, mark PAST
      let status: "AVAILABLE" | "PAST" | "UNAVAILABLE" = "AVAILABLE";
      if (isToday && startMin <= local.minutes) {
        status = "PAST";
      }

      let localDisplayTime: string | undefined;
      let crossesDateBoundary: boolean | undefined;
      let localDateDisplayShort: string | undefined;

      if (attendeeTimezone) {
        const tzInfo = getSlotTimezoneDetails(
          dateId,
          startTimeStr,
          endTimeStr,
          eventTimezone,
          attendeeTimezone
        );
        if (tzInfo.isDifferentTz) {
          localDisplayTime = tzInfo.localTimeDisplay;
          crossesDateBoundary = tzInfo.crossesDateBoundary;
          localDateDisplayShort = tzInfo.localDateDisplayShort;
        }
      }

      slots.push({
        slotId,
        startTime: startTimeStr,
        endTime: endTimeStr,
        displayTime,
        startMinutes: startMin,
        endMinutes: endMin,
        status,
        ...(localDisplayTime ? { localDisplayTime, crossesDateBoundary, localDateDisplayShort } : {}),
      });
    }
  }

  return {
    slots,
    hasConfiguredSlots: slots.length > 0,
  };
}

/**
 * Resolves the attendee's browser/system IANA timezone safely.
 * Falls back to "UTC" on the server or in unsupported environments.
 */
export function getAttendeeTimezone(): string {
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && typeof tz === "string") return tz;
    }
  } catch {
    // fallback
  }
  return "UTC";
}

/**
 * Formats a friendly human-readable name for an IANA timezone (e.g. "Dhaka time", "New York time (EDT)").
 */
export function getFriendlyTimezoneName(timezone: string, atDate: Date = new Date()): string {
  if (!timezone || timezone === "UTC") return "UTC";
  const city = timezone.split("/").pop()?.replace(/_/g, " ") || timezone;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "short",
    }).formatToParts(atDate);
    const shortName = parts.find((p) => p.type === "timeZoneName")?.value;
    if (shortName && shortName !== timezone && !shortName.startsWith("GMT") && !shortName.startsWith("UTC")) {
      return `${city} time (${shortName})`;
    }
  } catch {
    // fallback
  }
  return `${city} time`;
}

/**
 * Converts an event-local calendar date ("YYYY-MM-DD") and clock time ("HH:mm") in a given
 * IANA timezone to a JavaScript UTC Date object with full mathematical precision, adhering
 * to daylight-saving transitions and calendar rules without external dependencies.
 */
export function getZonedUtcDate(dateId: string, timeStr: string, timezone: string = "UTC"): Date {
  const [year, month, day] = dateId.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const tz = timezone || "UTC";

  // Iteratively converge to account for timezone offset
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc));

    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const cur = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    const diff = Date.UTC(year, month - 1, day, hour, minute, 0) - cur;
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

/**
 * Checks whether two timezones have equivalent offsets and rules at a given reference time.
 */
export function areTimezonesEquivalent(tz1: string, tz2: string, atDate: Date = new Date()): boolean {
  if (tz1 === tz2) return true;
  try {
    const fmt1 = new Intl.DateTimeFormat("en-US", { timeZone: tz1, timeZoneName: "shortOffset" }).format(atDate);
    const fmt2 = new Intl.DateTimeFormat("en-US", { timeZone: tz2, timeZoneName: "shortOffset" }).format(atDate);
    return fmt1 === fmt2;
  } catch {
    return false;
  }
}

/**
 * Detailed timezone conversion analysis comparing an event slot's authoritative time
 * against the attendee's local device timezone.
 */
export function getSlotTimezoneDetails(
  dateId: string,
  startTimeStr: string,
  endTimeStr: string,
  eventTimezone: string = "UTC",
  attendeeTimezone: string = getAttendeeTimezone()
): SlotTimezoneDetails {
  const eventTz = eventTimezone || "UTC";
  const attendeeTz = attendeeTimezone || "UTC";

  const startUtc = getZonedUtcDate(dateId, startTimeStr, eventTz);
  const endUtc = getZonedUtcDate(dateId, endTimeStr, eventTz);

  const eventTzName = getFriendlyTimezoneName(eventTz, startUtc);
  const eventDateDisplay = formatDateDisplay(dateId, true);
  const startMin = parseClockTime(startTimeStr) ?? 0;
  const endMin = parseClockTime(endTimeStr) ?? 0;
  const eventTimeDisplay = `${formatMinutesToTime(startMin)} – ${formatMinutesToTime(endMin)}`;

  if (areTimezonesEquivalent(eventTz, attendeeTz, startUtc)) {
    return {
      isDifferentTz: false,
      eventTimezone: eventTz,
      attendeeTimezone: attendeeTz,
      eventTimeDisplay,
      eventDateDisplay,
      eventTzName,
      crossesDateBoundary: false,
    };
  }

  const localTzName = getFriendlyTimezoneName(attendeeTz, startUtc);

  const localTimeFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: attendeeTz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const localTimeStart = localTimeFmt.format(startUtc);
  const localTimeEnd = localTimeFmt.format(endUtc);
  const localTimeDisplay = `${localTimeStart} – ${localTimeEnd}`;

  const localDateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: attendeeTz,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const localDateFmtShort = new Intl.DateTimeFormat("en-US", {
    timeZone: attendeeTz,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const localDateDisplay = localDateFmt.format(startUtc);
  const localDateDisplayShort = localDateFmtShort.format(startUtc);

  const eventLocalParts = getEventLocalTime(eventTz, startUtc);
  const attendeeLocalParts = getEventLocalTime(attendeeTz, startUtc);

  const crossesDateBoundary = eventLocalParts.dateId !== attendeeLocalParts.dateId;
  let dateBoundaryLabel = "";
  if (crossesDateBoundary) {
    dateBoundaryLabel = attendeeLocalParts.dateId < eventLocalParts.dateId ? "(Previous day)" : "(Next day)";
  }

  let localSummary = `${localTimeDisplay} · ${localTzName}`;
  if (crossesDateBoundary) {
    localSummary = `${localDateDisplayShort} at ${localTimeDisplay} · ${localTzName} ${dateBoundaryLabel}`;
  }

  return {
    isDifferentTz: true,
    eventTimezone: eventTz,
    attendeeTimezone: attendeeTz,
    eventTimeDisplay,
    eventDateDisplay,
    eventTzName,
    localTimeDisplay,
    localDateDisplay,
    localDateDisplayShort,
    localTzName,
    crossesDateBoundary,
    dateBoundaryLabel,
    localSummary,
  };
}

/**
 * Resolves timezone comparison details from stored ticket appointment data.
 */
export function getTicketTimezoneDetails(
  apptData: {
    date: string;
    slotTime?: string;
    startTime?: string;
    endTime?: string;
    displayTime?: string;
    slotId?: string;
    timezone?: string;
  } | null | undefined,
  attendeeTimezone: string = getAttendeeTimezone()
): SlotTimezoneDetails | null {
  if (!apptData || !apptData.date) return null;

  const dateId = apptData.date;
  let startTime = apptData.startTime;
  let endTime = apptData.endTime;

  if (!startTime && apptData.slotId && apptData.slotId.length === 4) {
    startTime = `${apptData.slotId.slice(0, 2)}:${apptData.slotId.slice(2, 4)}`;
  }
  if (!startTime && apptData.slotTime) {
    startTime = apptData.slotTime;
  }
  if (!endTime && startTime) {
    const sMin = parseClockTime(startTime);
    if (sMin !== null) {
      const eMin = sMin + 30; // standard default duration
      const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
      endTime = `${pad(Math.floor(eMin / 60))}:${pad(eMin % 60)}`;
    }
  }

  if (!startTime || !endTime) return null;

  return getSlotTimezoneDetails(dateId, startTime, endTime, apptData.timezone || "UTC", attendeeTimezone);
}
