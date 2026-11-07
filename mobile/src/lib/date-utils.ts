/**
 * Date and time formatting utilities for QueueFlow mobile application.
 *
 * Guarantees:
 * - Deterministic parsing of "YYYY-MM-DD" calendar date identifiers without local timezone day-shift.
 * - Clear labeling of timezones to prevent attendee confusion.
 * - Safe fallback formatting for unexpected or missing date strings.
 */

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Formats a "YYYY-MM-DD" date string into a user-friendly display string
 * (e.g. "Mon, Nov 16, 2026" or "Nov 16, 2026").
 * Constructs UTC noon date to prevent timezone offsets from shifting calendar day.
 */
export function formatAppointmentDate(dateId?: string | null, withWeekday = true): string {
  if (!dateId) return 'Scheduled Date';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateId)) return dateId;

  const [yearStr, monthStr, dayStr] = dateId.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return dateId;

  const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = WEEKDAY_NAMES[utcNoon.getUTCDay()];
  const monthName = MONTH_NAMES[utcNoon.getUTCMonth()];

  return withWeekday
    ? `${weekday}, ${monthName} ${day}, ${year}`
    : `${monthName} ${day}, ${year}`;
}

/**
 * Formats an ISO createdAt timestamp string into a readable short date (e.g. "Nov 7, 2026").
 */
export function formatShortDate(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    const month = MONTH_NAMES[d.getMonth()];
    const day = d.getDate();
    const year = d.getFullYear();
    return `${month} ${day}, ${year}`;
  } catch {
    return '';
  }
}

/**
 * Resolves the authoritative chronological timestamp (in epoch milliseconds)
 * for an appointment in historical visit logs.
 *
 * Precedence:
 * 1. For completed visits: trustworthy completion timestamp if present and valid.
 * 2. Primary: actual scheduled appointment date & slot start time.
 * 3. Fallback: booking creation timestamp (createdAt).
 * 4. Fallback: 0 if all timestamps are missing or invalid.
 */
export function getAppointmentHistoryTimestamp(appt: {
  status: string;
  apptData?: { date?: string | null; startTime?: string | null } | null;
  createdAt?: string | null;
  completedAt?: string | null;
}): number {
  // 1. Completed visits: use trustworthy completedAt if present and valid
  if (appt.status === 'COMPLETED' && appt.completedAt) {
    const t = new Date(appt.completedAt).getTime();
    if (!isNaN(t)) return t;
  }

  // 2. Primary: actual scheduled appointment date & slot start time
  if (appt.apptData?.date) {
    const dateStr = appt.apptData.date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [yearStr, monthStr, dayStr] = dateStr.split('-');
      const year = Number(yearStr);
      const month = Number(monthStr);
      const day = Number(dayStr);

      if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
        let hours = 12; // default to noon UTC if startTime is missing to avoid day rollover
        let minutes = 0;

        if (appt.apptData.startTime && /^\d{1,2}:\d{2}/.test(appt.apptData.startTime)) {
          const [hStr, mStr] = appt.apptData.startTime.split(':');
          const h = Number(hStr);
          const m = Number(mStr);
          if (!isNaN(h) && !isNaN(m)) {
            hours = h;
            minutes = m;
          }
        }

        const scheduledTime = Date.UTC(year, month - 1, day, hours, minutes, 0);
        if (!isNaN(scheduledTime)) return scheduledTime;
      }
    } else {
      const t = new Date(dateStr).getTime();
      if (!isNaN(t)) return t;
    }
  }

  // 3. Sensible fallback for cancelled, no-show, rescheduled, or incomplete records
  if (appt.createdAt) {
    const t = new Date(appt.createdAt).getTime();
    if (!isNaN(t)) return t;
  }

  return 0;
}

/**
 * Resolves the authoritative chronological timestamp (in epoch milliseconds)
 * for a queue ticket in historical visit logs.
 *
 * Precedence:
 * 1. Primary: completion/resolution timestamp (completedAt).
 * 2. Fallback: ticket creation timestamp (createdAt).
 * 3. Fallback: 0 if missing or invalid.
 */
export function getQueueTicketHistoryTimestamp(ticket: {
  completedAt?: string | null;
  createdAt?: string | null;
}): number {
  if (ticket.completedAt) {
    const t = new Date(ticket.completedAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (ticket.createdAt) {
    const t = new Date(ticket.createdAt).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

