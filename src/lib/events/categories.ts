/**
 * Event categories. These match the category filter values already used by the
 * discovery page (`/events`) and the `category` filter of `GET /api/v1/events`.
 * Shared (no server-only imports) so both the create-event form and the tRPC
 * validation use the same list.
 */
export const EVENT_CATEGORIES = [
  { value: "CLINIC", label: "Clinic" },
  { value: "RETAIL", label: "Retail" },
  { value: "OFFICE", label: "Office" },
  { value: "EDUCATION", label: "Education" },
  { value: "EVENT", label: "Event" },
  { value: "OTHER", label: "Other" },
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number]["value"];

export const EVENT_CATEGORY_VALUES = EVENT_CATEGORIES.map((c) => c.value) as [
  EventCategory,
  ...EventCategory[],
];
