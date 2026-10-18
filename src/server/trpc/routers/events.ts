import { z } from "zod";
import { router, protectedProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import { EVENT_CATEGORY_VALUES } from "@/lib/events/categories";

function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Input for `events.create`.
 *
 * Deliberately excludes `hostUserId`, `status`, `supportedModes`, queue config,
 * and timestamps: those are derived/defaulted on the server and must never be
 * trusted from the client (docs/architecture.md §10.1).
 */
const createEventInput = z.object({
  hostDisplayName: z.string().trim().min(1, "Host display name is required").max(100),
  title: z.string().trim().min(1, "Title is required").max(120),
  description: z.string().trim().min(1, "Description is required").max(2000),
  category: z.enum(EVENT_CATEGORY_VALUES),
  location: z.object({
    placeName: z.string().trim().min(1, "Place name is required").max(120),
    address: z.string().trim().max(250).optional(),
  }),
  timezone: z
    .string()
    .trim()
    .min(1, "Timezone is required")
    .refine(isValidIanaTimezone, "Timezone must be a valid IANA timezone"),
});

export const eventsRouter = router({
  /**
   * Creates an event owned by the authenticated user (roadmap 5.1 / architecture §3.2 `events.create`).
   *
   * The Admin SDK bypasses Firestore rules, so authentication is enforced by
   * `protectedProcedure` and ownership (`hostUserId`) is derived from the
   * verified ID token, never from client input.
   */
  create: protectedProcedure.input(createEventInput).mutation(async ({ ctx, input }) => {
    const { adminFirestore } = getFirebaseAdmin();

    const eventRef = adminFirestore.collection("events").doc();

    await eventRef.set({
      hostUserId: ctx.user.uid,
      hostDisplayName: input.hostDisplayName,
      title: input.title,
      description: input.description,
      category: input.category,
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: input.location.placeName,
        ...(input.location.address ? { address: input.location.address } : {}),
      },
      schedule: {
        type: "RECURRING",
        timezone: input.timezone,
        rules: [],
        exceptions: [],
      },
      defaultQueueConfig: {
        tokenPrefix: "A",
        startingSequence: 1,
        defaultServiceTimeMins: 8,
      },
      intakeSchema: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { eventId: eventRef.id };
  }),
});
