export {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_VALUES,
  type EventCategory,
} from '../../../src/lib/events/categories';

export {
  MAX_INTAKE_QUESTIONS,
  MIN_DROPDOWN_OPTIONS,
  MAX_DROPDOWN_OPTIONS,
  MAX_QUESTION_LABEL_LENGTH,
  MAX_DROPDOWN_OPTION_LENGTH,
  sanitizeIntakeSchema,
} from '../../../src/lib/events/intake';

export const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Dhaka',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;

export const DAYS_OF_WEEK = [
  { day: 0, label: 'Sun' },
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
] as const;

export const APPOINTMENT_SLOT_DURATIONS = [15, 30, 45, 60] as const;
export type AppointmentSlotDuration = (typeof APPOINTMENT_SLOT_DURATIONS)[number];

export function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

