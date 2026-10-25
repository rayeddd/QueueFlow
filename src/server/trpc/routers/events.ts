import { z } from "zod";
import { router, protectedProcedure, verifiedHostProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import { EVENT_CATEGORY_VALUES } from "@/lib/events/categories";
import {
  intakeSchemaValidator,
  sanitizeIntakeSchema,
} from "@/lib/events/intake";

function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const appointmentConfigInput = z
  .object({
    operatingDays: z
      .array(
        z
          .number()
          .int("Day must be an integer")
          .min(0, "Day must be between 0 and 6")
          .max(6, "Day must be between 0 and 6")
      )
      .min(1, "Select at least one operating day"),
    startTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Start time must be HH:mm"),
    endTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "End time must be HH:mm"),
    slotDurationMins: z.union([
      z.literal(15),
      z.literal(30),
      z.literal(45),
      z.literal(60),
    ]),
    capacityPerSlot: z
      .number()
      .int("Capacity must be an integer")
      .min(1, "Capacity per slot must be at least 1"),
    advanceBookingDays: z
      .number()
      .int("Advance booking days must be an integer")
      .min(1, "Advance booking days must be at least 1"),
    allowCancellation: z.boolean().default(true),
    allowRescheduling: z.boolean().default(true),
  })
  .refine((cfg) => cfg.endTime > cfg.startTime, {
    message: "End time must be later than start time",
    path: ["endTime"],
  });

/**
 * Input for `events.create`.
 *
 * Deliberately excludes `hostUserId`, `status`, `supportedModes`, queue config,
 * and timestamps: those are derived/defaulted on the server and must never be
 * trusted from the client (docs/architecture.md §10.1).
 */
const createEventInput = z
  .object({
    hostDisplayName: z.string().trim().min(1, "Host display name is required").max(100),
    title: z.string().trim().min(1, "Title is required").max(120),
    description: z.string().trim().min(1, "Description is required").max(2000),
    category: z.enum(EVENT_CATEGORY_VALUES),
    location: z
      .object({
        placeName: z.string().trim().min(1, "Place name is required").max(120),
        address: z.string().trim().max(250).optional(),
        lat: z
          .number()
          .finite("Latitude must be a finite number")
          .min(-90, "Latitude must be between -90 and 90")
          .max(90, "Latitude must be between -90 and 90")
          .optional(),
        lng: z
          .number()
          .finite("Longitude must be a finite number")
          .min(-180, "Longitude must be between -180 and 180")
          .max(180, "Longitude must be between -180 and 180")
          .optional(),
      })
      .superRefine((val, ctx) => {
        const hasLat = typeof val.lat === "number";
        const hasLng = typeof val.lng === "number";
        if (hasLat !== hasLng) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Both latitude and longitude must be provided together, or neither",
            path: hasLat ? ["lng"] : ["lat"],
          });
        }
      }),
    timezone: z
      .string()
      .trim()
      .min(1, "Timezone is required")
      .refine(isValidIanaTimezone, "Timezone must be a valid IANA timezone"),
    mode: z.enum(["LIVE_QUEUE", "APPOINTMENT"]).default("LIVE_QUEUE"),
    appointmentConfig: appointmentConfigInput.optional(),
    intakeSchema: intakeSchemaValidator.optional().default([]),
  })
  .refine(
    (input) => input.mode !== "APPOINTMENT" || !!input.appointmentConfig,
    {
      message: "Appointment configuration is required for appointment events",
      path: ["appointmentConfig"],
    }
  );

export const eventsRouter = router({
  /**
   * Creates an event owned by the authenticated user (roadmap 5.1 / architecture §3.2 `events.create`).
   *
   * The Admin SDK bypasses Firestore rules, so authentication is enforced by
   * `protectedProcedure` and ownership (`hostUserId`) is derived from the
   * verified ID token, never from client input.
   */
  create: verifiedHostProcedure.input(createEventInput).mutation(async ({ ctx, input }) => {
    const { adminFirestore } = getFirebaseAdmin();

    const eventRef = adminFirestore.collection("events").doc();
    const sanitizedIntake = sanitizeIntakeSchema(input.intakeSchema ?? []);

    if (input.mode === "APPOINTMENT") {
      const apptConfig = input.appointmentConfig!;
      await eventRef.set({
        hostUserId: ctx.user.uid,
        hostDisplayName: input.hostDisplayName,
        title: input.title,
        description: input.description,
        category: input.category,
        status: "ACTIVE",
        supportedModes: ["APPOINTMENT"],
        location: {
          placeName: input.location.placeName,
          ...(input.location.address ? { address: input.location.address } : {}),
          ...(typeof input.location.lat === "number" && typeof input.location.lng === "number"
            ? { lat: input.location.lat, lng: input.location.lng }
            : {}),
        },
        schedule: {
          type: "RECURRING",
          timezone: input.timezone,
          rules: apptConfig.operatingDays.map((dayOfWeek) => ({
            dayOfWeek,
            startTime: apptConfig.startTime,
            endTime: apptConfig.endTime,
          })),
          exceptions: [],
        },
        defaultApptConfig: {
          slotDurationMins: apptConfig.slotDurationMins,
          capacityPerSlot: apptConfig.capacityPerSlot,
          advanceBookingDays: apptConfig.advanceBookingDays,
          allowCancellation: apptConfig.allowCancellation,
          allowRescheduling: apptConfig.allowRescheduling,
        },
        intakeSchema: sanitizedIntake,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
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
          ...(typeof input.location.lat === "number" && typeof input.location.lng === "number"
            ? { lat: input.location.lat, lng: input.location.lng }
            : {}),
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
        intakeSchema: sanitizedIntake,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { eventId: eventRef.id };
  }),

  /**
   * Lists events hosted by the currently authenticated user.
   *
   * Scoped strictly to `hostUserId == ctx.user.uid`.
   * Enforced server-side via `protectedProcedure` and Firebase ID token UID.
   */
  listHosted: protectedProcedure.query(async ({ ctx }) => {
    const { adminFirestore } = getFirebaseAdmin();
    const snap = await adminFirestore
      .collection("events")
      .where("hostUserId", "==", ctx.user.uid)
      .get();

    const events = snap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        title: (data.title as string) ?? "Untitled Event",
        description: (data.description as string) ?? "",
        category: (data.category as string) ?? "OTHER",
        status: (data.status as string) ?? "ACTIVE",
        location: (data.location as { placeName?: string; address?: string; lat?: number; lng?: number }) ?? { placeName: "Unspecified" },
        supportedModes: (data.supportedModes as string[]) ?? ["LIVE_QUEUE"],
        defaultQueueConfig: (data.defaultQueueConfig as { tokenPrefix?: string; defaultServiceTimeMins?: number }) ?? {
          tokenPrefix: "A",
          defaultServiceTimeMins: 8,
        },
        defaultApptConfig: (data.defaultApptConfig as {
          slotDurationMins?: number;
          capacityPerSlot?: number;
          advanceBookingDays?: number;
          allowCancellation?: boolean;
          allowRescheduling?: boolean;
        }) ?? null,
        createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : null,
        updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
      };
    });

    events.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });

    return events;
  }),
});
