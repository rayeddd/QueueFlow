import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, verifiedHostProcedure } from "../trpc";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import { EVENT_CATEGORY_VALUES } from "@/lib/events/categories";
import { isHostStorageUrl } from "@/lib/events/image-validation";
import { youtubeVideoUrlSchema } from "@/lib/events/youtube";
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
    coverImageUrl: z
      .string()
      .trim()
      .url("Cover image must be a valid URL")
      .max(1000)
      .nullable()
      .optional(),
    youtubeVideoUrl: youtubeVideoUrlSchema.optional(),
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

/**
 * Input for `events.update`.
 *
 * Scoped to updating event metadata, location, and mode-specific scheduling.
 * `hostUserId`, `supportedModes`, `createdAt`, and `intakeSchema` remain immutable.
 */
const updateEventInput = z
  .object({
    eventId: z.string().trim().min(1, "Event ID is required"),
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
    coverImageUrl: z
      .string()
      .trim()
      .url("Cover image must be a valid URL")
      .max(1000)
      .nullable()
      .optional(),
    youtubeVideoUrl: youtubeVideoUrlSchema.optional(),
    defaultServiceTimeMins: z
      .number()
      .int("Service time must be an integer")
      .min(1, "Service time must be at least 1 minute")
      .max(120, "Service time cannot exceed 120 minutes")
      .optional(),
    appointmentConfig: appointmentConfigInput.optional(),
  });

export interface PublicRatingMetrics {
  average: number;
  count: number;
}

function normalizePublicRatingMetrics(raw: unknown): PublicRatingMetrics {
  if (!raw || typeof raw !== "object") {
    return { average: 0, count: 0 };
  }
  const record = raw as Record<string, unknown>;
  const count =
    typeof record.count === "number" && Number.isFinite(record.count) && record.count > 0
      ? Math.floor(record.count)
      : 0;
  const average =
    count > 0 &&
    typeof record.average === "number" &&
    Number.isFinite(record.average) &&
    record.average > 0
      ? Math.round(record.average * 100) / 100
      : 0;
  return { average, count };
}

export const eventsRouter = router({
  /**
   * Creates an event owned by the authenticated user (roadmap 5.1 / architecture §3.2 `events.create`).
   *
   * The Admin SDK bypasses Firestore rules, so authentication is enforced by
   * `protectedProcedure` and ownership (`hostUserId`) is derived from the
   * verified ID token, never from client input.
   */
  create: verifiedHostProcedure.input(createEventInput).mutation(async ({ ctx, input }) => {
    if (input.coverImageUrl && !isHostStorageUrl(input.coverImageUrl, ctx.user.uid)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Cannot reference an event image belonging to another user.",
      });
    }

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
        coverImageUrl: input.coverImageUrl ?? null,
        youtubeVideoUrl: input.youtubeVideoUrl ?? null,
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
        ratingMetrics: {
          average: 0,
          count: 0,
          totalScore: 0,
        },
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
        coverImageUrl: input.coverImageUrl ?? null,
        youtubeVideoUrl: input.youtubeVideoUrl ?? null,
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
        ratingMetrics: {
          average: 0,
          count: 0,
          totalScore: 0,
        },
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
        coverImageUrl: (data.coverImageUrl as string) ?? null,
        youtubeVideoUrl: (data.youtubeVideoUrl as string) ?? null,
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
        ratingMetrics: normalizePublicRatingMetrics(data.ratingMetrics),
        createdAt: (typeof data.createdAt?.toDate === "function"
          ? data.createdAt.toDate().toISOString()
          : null) as string | null,
        updatedAt: (typeof data.updatedAt?.toDate === "function"
          ? data.updatedAt.toDate().toISOString()
          : null) as string | null,
      };
    });

    events.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });

    return events;
  }),

  /**
   * Retrieves an event for host editing, authoritatively verifying host ownership.
   */
  getForEdit: protectedProcedure
    .input(z.object({ eventId: z.string().trim().min(1, "Event ID is required") }))
    .query(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const snap = await eventRef.get();

      if (!snap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
      }

      const data = snap.data()!;
      if (data.hostUserId !== ctx.user.uid) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not authorized to edit this event.",
        });
      }

      return {
        id: snap.id,
        hostUserId: data.hostUserId as string,
        hostDisplayName: (data.hostDisplayName as string) ?? "Host",
        title: (data.title as string) ?? "",
        description: (data.description as string) ?? "",
        category: (data.category as string) ?? "OTHER",
        status: (data.status as string) ?? "ACTIVE",
        coverImageUrl: (data.coverImageUrl as string) ?? null,
        youtubeVideoUrl: (data.youtubeVideoUrl as string) ?? null,
        supportedModes: (data.supportedModes as string[]) ?? ["LIVE_QUEUE"],
        location: (data.location as { placeName?: string; address?: string; lat?: number; lng?: number }) ?? {
          placeName: "",
        },
        timezone: (data.schedule?.timezone as string) ?? "UTC",
        schedule: (data.schedule as {
          type?: string;
          timezone?: string;
          rules?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
          exceptions?: unknown[];
        }) ?? null,
        defaultQueueConfig: (data.defaultQueueConfig as { tokenPrefix?: string; defaultServiceTimeMins?: number }) ?? null,
        defaultApptConfig: (data.defaultApptConfig as {
          slotDurationMins?: number;
          capacityPerSlot?: number;
          advanceBookingDays?: number;
          allowCancellation?: boolean;
          allowRescheduling?: boolean;
        }) ?? null,
        intakeSchema: Array.isArray(data.intakeSchema) ? data.intakeSchema : [],
        ratingMetrics: normalizePublicRatingMetrics(data.ratingMetrics),
        createdAt: (typeof data.createdAt?.toDate === "function"
          ? data.createdAt.toDate().toISOString()
          : null) as string | null,
        updatedAt: (typeof data.updatedAt?.toDate === "function"
          ? data.updatedAt.toDate().toISOString()
          : null) as string | null,
      };
    }),

  /**
   * Updates an existing event's details.
   *
   * Scoped strictly to the event host: `event.hostUserId == ctx.user.uid`.
   * Preserves immutable fields: `hostUserId`, `supportedModes`, `createdAt`, `intakeSchema`.
   */
  update: protectedProcedure
    .input(updateEventInput)
    .mutation(async ({ ctx, input }) => {
      const { adminFirestore } = getFirebaseAdmin();
      const eventRef = adminFirestore.collection("events").doc(input.eventId);
      const snap = await eventRef.get();

      if (!snap.exists) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
      }

      const existing = snap.data()!;
      if (existing.hostUserId !== ctx.user.uid) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not authorized to edit this event.",
        });
      }

      if (input.coverImageUrl && !isHostStorageUrl(input.coverImageUrl, ctx.user.uid)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Cannot reference an event image belonging to another user.",
        });
      }

      const supportedModes: string[] = Array.isArray(existing.supportedModes)
        ? existing.supportedModes
        : ["LIVE_QUEUE"];
      const isAppointmentMode =
        supportedModes.includes("APPOINTMENT") && !supportedModes.includes("LIVE_QUEUE");

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updateData: Record<string, any> = {
        title: input.title,
        description: input.description,
        category: input.category,
        location: {
          placeName: input.location.placeName,
          ...(input.location.address ? { address: input.location.address } : {}),
          ...(typeof input.location.lat === "number" && typeof input.location.lng === "number"
            ? { lat: input.location.lat, lng: input.location.lng }
            : {}),
        },
        schedule: {
          type: existing.schedule?.type ?? "RECURRING",
          timezone: input.timezone,
          rules:
            isAppointmentMode && input.appointmentConfig
              ? input.appointmentConfig.operatingDays.map((dayOfWeek) => ({
                  dayOfWeek,
                  startTime: input.appointmentConfig!.startTime,
                  endTime: input.appointmentConfig!.endTime,
                }))
              : (existing.schedule?.rules ?? []),
          exceptions: existing.schedule?.exceptions ?? [],
        },
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (input.coverImageUrl !== undefined) {
        updateData.coverImageUrl = input.coverImageUrl ?? null;
      }
      if (input.youtubeVideoUrl !== undefined) {
        updateData.youtubeVideoUrl = input.youtubeVideoUrl ?? null;
      }

      if (isAppointmentMode && input.appointmentConfig) {
        updateData.defaultApptConfig = {
          slotDurationMins: input.appointmentConfig.slotDurationMins,
          capacityPerSlot: input.appointmentConfig.capacityPerSlot,
          advanceBookingDays: input.appointmentConfig.advanceBookingDays,
          allowCancellation: input.appointmentConfig.allowCancellation,
          allowRescheduling: input.appointmentConfig.allowRescheduling,
        };
      } else if (!isAppointmentMode) {
        updateData.defaultQueueConfig = {
          tokenPrefix: existing.defaultQueueConfig?.tokenPrefix ?? "A",
          startingSequence: existing.defaultQueueConfig?.startingSequence ?? 1,
          defaultServiceTimeMins:
            typeof input.defaultServiceTimeMins === "number"
              ? input.defaultServiceTimeMins
              : existing.defaultQueueConfig?.defaultServiceTimeMins ?? 8,
        };
      }

      await eventRef.update(updateData);

      return {
        success: true,
        eventId: input.eventId,
      };
    }),
});
