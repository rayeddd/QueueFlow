"use client";

import React, { useEffect, useState, useMemo, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronLeft,
  Loader2,
  CheckCircle2,
  AlertCircle,
  MapPin,
  Clock,
  Lock,
  Sparkles,
  Info,
  Save,
  ArrowLeft,
  Sliders,
  Check,
} from "lucide-react";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/AuthContext";
import { RouteGuard } from "@/components/auth/RouteGuard";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { EVENT_CATEGORIES, type EventCategory } from "@/lib/events/categories";
import { LocationPickerMap, type Coordinates } from "@/components/maps/LocationPickerMap";
import { EventImageUploader } from "@/components/events/EventImageUploader";
import { EventVideoField } from "@/components/events/EventVideoField";
import { parseYouTubeUrl } from "@/lib/events/youtube";
import { feedbackVariants } from "@/lib/motion/presets";
import { deleteEventImage } from "@/lib/storage/event-images";

export const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Dhaka",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export const DAYS_OF_WEEK = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
] as const;

export interface EditableEventData {
  id: string;
  hostUserId: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  coverImageUrl?: string | null;
  youtubeVideoUrl?: string | null;
  status: string;
  supportedModes: string[];
  location: { placeName?: string; address?: string; lat?: number; lng?: number };
  timezone: string;
  schedule?: {
    type?: string;
    timezone?: string;
    rules?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
    exceptions?: unknown[];
  } | null;
  defaultQueueConfig?: { tokenPrefix?: string; defaultServiceTimeMins?: number } | null;
  defaultApptConfig?: {
    slotDurationMins?: number;
    capacityPerSlot?: number;
    advanceBookingDays?: number;
    allowCancellation?: boolean;
    allowRescheduling?: boolean;
  } | null;
  intakeSchema?: unknown[];
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface EditEventContentProps {
  eventId?: string;
  initialEventData?: EditableEventData | null;
}

export function EditEventContent({
  eventId: propEventId,
  initialEventData,
}: EditEventContentProps) {
  const params = useParams<{ eventId: string }>();
  const eventId = propEventId ?? params?.eventId;

  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(!initialEventData);
  const [isUnauthorized, setIsUnauthorized] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form State
  const [title, setTitle] = useState(initialEventData?.title ?? "");
  const [description, setDescription] = useState(initialEventData?.description ?? "");
  const [category, setCategory] = useState<EventCategory>(
    (initialEventData?.category as EventCategory) ?? "CLINIC"
  );
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    initialEventData?.coverImageUrl ?? null
  );
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState<string>(
    initialEventData?.youtubeVideoUrl ?? ""
  );
  const initialCoverImageUrlRef = useRef<string | null>(
    initialEventData?.coverImageUrl ?? null
  );

  const handleImageReplaced = (oldUrl: string) => {
    if (oldUrl !== initialCoverImageUrlRef.current) {
      deleteEventImage(oldUrl);
    }
  };

  const handleImageRemoved = (removedUrl: string) => {
    if (removedUrl !== initialCoverImageUrlRef.current) {
      deleteEventImage(removedUrl);
    }
  };
  const [placeName, setPlaceName] = useState(initialEventData?.location?.placeName ?? "");
  const [address, setAddress] = useState(initialEventData?.location?.address ?? "");
  const [coordinates, setCoordinates] = useState<Coordinates | null>(
    typeof initialEventData?.location?.lat === "number" &&
      typeof initialEventData?.location?.lng === "number"
      ? { lat: initialEventData.location.lat, lng: initialEventData.location.lng }
      : null
  );
  const [timezone, setTimezone] = useState(initialEventData?.timezone ?? "UTC");

  // Mode & Configs
  const [supportedModes, setSupportedModes] = useState<string[]>(
    initialEventData?.supportedModes ?? ["LIVE_QUEUE"]
  );
  const [defaultServiceTimeMins, setDefaultServiceTimeMins] = useState<number>(
    initialEventData?.defaultQueueConfig?.defaultServiceTimeMins ?? 8
  );

  // Appointment Configuration
  const [operatingDays, setOperatingDays] = useState<number[]>(
    initialEventData?.schedule?.rules?.map((r) => r.dayOfWeek) ?? [1, 2, 3, 4, 5]
  );
  const [startTime, setStartTime] = useState<string>(
    initialEventData?.schedule?.rules?.[0]?.startTime ?? "09:00"
  );
  const [endTime, setEndTime] = useState<string>(
    initialEventData?.schedule?.rules?.[0]?.endTime ?? "17:00"
  );
  const [slotDurationMins, setSlotDurationMins] = useState<15 | 30 | 45 | 60>(
    (initialEventData?.defaultApptConfig?.slotDurationMins as 15 | 30 | 45 | 60) ?? 30
  );
  const [capacityPerSlot, setCapacityPerSlot] = useState<number>(
    initialEventData?.defaultApptConfig?.capacityPerSlot ?? 1
  );
  const [advanceBookingDays, setAdvanceBookingDays] = useState<number>(
    initialEventData?.defaultApptConfig?.advanceBookingDays ?? 14
  );
  const [allowCancellation, setAllowCancellation] = useState<boolean>(
    initialEventData?.defaultApptConfig?.allowCancellation ?? true
  );
  const [allowRescheduling, setAllowRescheduling] = useState<boolean>(
    initialEventData?.defaultApptConfig?.allowRescheduling ?? true
  );

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isAppointmentMode =
    supportedModes.includes("APPOINTMENT") && !supportedModes.includes("LIVE_QUEUE");

  // Fetch event data when not pre-supplied
  useEffect(() => {
    if (initialEventData !== undefined) return;
    if (!eventId) return;

    let active = true;

    const fetchEvent = async () => {
      try {
        const data = await trpc.events.getForEdit.query({ eventId });
        if (!active) return;

        setTitle(data.title);
        setDescription(data.description);
        setCategory((data.category as EventCategory) || "OTHER");
        setCoverImageUrl(data.coverImageUrl ?? null);
        setYoutubeVideoUrl(data.youtubeVideoUrl ?? "");
        initialCoverImageUrlRef.current = data.coverImageUrl ?? null;
        setPlaceName(data.location?.placeName || "");
        setAddress(data.location?.address || "");
        if (typeof data.location?.lat === "number" && typeof data.location?.lng === "number") {
          setCoordinates({ lat: data.location.lat, lng: data.location.lng });
        } else {
          setCoordinates(null);
        }
        setTimezone(data.timezone || "UTC");
        setSupportedModes(data.supportedModes);

        if (data.defaultQueueConfig?.defaultServiceTimeMins) {
          setDefaultServiceTimeMins(data.defaultQueueConfig.defaultServiceTimeMins);
        }

        if (data.schedule?.rules && data.schedule.rules.length > 0) {
          const days = Array.from(new Set(data.schedule.rules.map((r) => r.dayOfWeek))).sort(
            (a, b) => a - b
          );
          setOperatingDays(days);
          setStartTime(data.schedule.rules[0].startTime);
          setEndTime(data.schedule.rules[0].endTime);
        }

        if (data.defaultApptConfig) {
          if (data.defaultApptConfig.slotDurationMins) {
            setSlotDurationMins(data.defaultApptConfig.slotDurationMins as 15 | 30 | 45 | 60);
          }
          if (data.defaultApptConfig.capacityPerSlot) {
            setCapacityPerSlot(data.defaultApptConfig.capacityPerSlot);
          }
          if (data.defaultApptConfig.advanceBookingDays) {
            setAdvanceBookingDays(data.defaultApptConfig.advanceBookingDays);
          }
          if (typeof data.defaultApptConfig.allowCancellation === "boolean") {
            setAllowCancellation(data.defaultApptConfig.allowCancellation);
          }
          if (typeof data.defaultApptConfig.allowRescheduling === "boolean") {
            setAllowRescheduling(data.defaultApptConfig.allowRescheduling);
          }
        }
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : "Failed to load event details";
        if (msg.toLowerCase().includes("not authorized") || msg.toLowerCase().includes("forbidden")) {
          setIsUnauthorized(true);
        } else {
          setLoadError(msg);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    fetchEvent();

    return () => {
      active = false;
    };
  }, [eventId, initialEventData]);

  // Validation
  const parsedVideo = useMemo(
    () => parseYouTubeUrl(youtubeVideoUrl),
    [youtubeVideoUrl]
  );

  const validationError = useMemo(() => {
    if (!title.trim()) return "Event title is required.";
    if (title.trim().length > 120) return "Event title cannot exceed 120 characters.";
    if (!description.trim()) return "Event description is required.";
    if (description.trim().length > 2000) return "Description cannot exceed 2000 characters.";
    if (!parsedVideo.valid) return parsedVideo.error || "Invalid YouTube video URL.";
    if (!placeName.trim()) return "Venue / Place name is required.";
    if (isAppointmentMode) {
      if (operatingDays.length === 0) return "Please select at least one operating day.";
      if (endTime <= startTime) return "Operating end time must be later than start time.";
      if (capacityPerSlot < 1) return "Capacity per slot must be at least 1.";
      if (advanceBookingDays < 1) return "Advance booking days must be at least 1.";
    } else {
      if (defaultServiceTimeMins < 1 || defaultServiceTimeMins > 120) {
        return "Estimated service time must be between 1 and 120 minutes.";
      }
    }
    return null;
  }, [
    title,
    description,
    parsedVideo,
    placeName,
    isAppointmentMode,
    operatingDays,
    startTime,
    endTime,
    capacityPerSlot,
    advanceBookingDays,
    defaultServiceTimeMins,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validationError || !eventId) return;

    setIsSubmitting(true);
    setSubmitError(null);
    setSuccessMessage(null);

    try {
      await trpc.events.update.mutate({
        eventId,
        title: title.trim(),
        description: description.trim(),
        category,
        coverImageUrl: coverImageUrl ?? null,
        youtubeVideoUrl: parsedVideo.watchUrl ?? null,
        location: {
          placeName: placeName.trim(),
          ...(address.trim() ? { address: address.trim() } : {}),
          ...(coordinates ? { lat: coordinates.lat, lng: coordinates.lng } : {}),
        },
        timezone,
        ...(isAppointmentMode
          ? {
              appointmentConfig: {
                operatingDays,
                startTime,
                endTime,
                slotDurationMins,
                capacityPerSlot,
                advanceBookingDays,
                allowCancellation,
                allowRescheduling,
              },
            }
          : {
              defaultServiceTimeMins,
            }),
      });

      // If the cover image changed from the initial persisted image, delete the old persisted image
      if (initialCoverImageUrlRef.current && initialCoverImageUrlRef.current !== coverImageUrl) {
        deleteEventImage(initialCoverImageUrlRef.current);
        initialCoverImageUrlRef.current = coverImageUrl;
      }

      setSuccessMessage("Event details updated successfully!");
    } catch (err: unknown) {
      console.error("Failed to update event", err);
      setSubmitError(err instanceof Error ? err.message : "Failed to update event details");
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleDay = (day: number) => {
    setOperatingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400">
        <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
        <span className="text-sm font-medium">Loading Event Details...</span>
      </div>
    );
  }

  if (isUnauthorized) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400 px-6">
        <div className="bg-[#131127] border border-rose-500/20 p-8 rounded-3xl text-center shadow-2xl max-w-md w-full">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mx-auto mb-4 text-rose-400">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
          <p className="text-rose-400 text-sm mb-6 leading-relaxed">
            You are not authorized to edit this event. Only the event owner can modify its details.
          </p>
          <Link
            href="/host"
            className="w-full min-h-[44px] px-6 py-2.5 bg-white/5 hover:bg-white/10 rounded-xl text-sm font-semibold text-slate-300 hover:text-white transition-all inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Host Hub</span>
          </Link>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400 px-6">
        <div className="bg-[#131127] border border-white/10 p-8 rounded-3xl text-center shadow-2xl max-w-md w-full">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-white mb-2">Failed to Load Event</h2>
          <p className="text-slate-400 text-xs mb-6">{loadError}</p>
          <Link
            href="/host"
            className="min-h-[44px] px-6 py-2.5 bg-white/5 hover:bg-white/10 rounded-xl text-xs font-semibold text-slate-300 transition-colors inline-block"
          >
            Back to Host Hub
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30 pb-20">
      {/* Background Decorative Ambient Gradients */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-cyan-500/10 blur-[120px] rounded-full" />
        <div className="absolute top-1/3 -left-40 w-96 h-96 bg-indigo-500/10 blur-[120px] rounded-full" />
      </div>

      <div className="relative max-w-4xl mx-auto px-4 sm:px-6 py-8">
        {/* Navigation Header */}
        <div className="flex items-center justify-between mb-8">
          <Link
            href={`/host/${eventId}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            <span>Cancel & Return to Dashboard</span>
          </Link>
          <QueueFlowLogo />
        </div>

        {/* Page Title & Fixed Mode Badge */}
        <div className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Edit Event Details
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                isAppointmentMode
                  ? "bg-indigo-500/10 text-indigo-300 border-indigo-500/30"
                  : "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>{isAppointmentMode ? "Appointment Mode (Fixed)" : "Live Queue Mode (Fixed)"}</span>
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-2xl">
            Update your event details, venue information, and operating hours. The operating mode is
            locked to protect existing session data and attendee appointments.
          </p>
        </div>

        {/* Feedback Notifications */}
        <AnimatePresence>
          {successMessage && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mb-6 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-center justify-between gap-3 shadow-lg shadow-emerald-950/20"
              data-testid="edit-event-success-alert"
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span className="text-sm font-medium">{successMessage}</span>
              </div>
              <Link
                href={`/host/${eventId}`}
                className="px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 transition-colors shrink-0"
              >
                View Dashboard
              </Link>
            </motion.div>
          )}

          {submitError && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="mb-6 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-center justify-between gap-3 shadow-lg shadow-rose-950/20"
              data-testid="edit-event-error-alert"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
                <span className="text-sm">{submitError}</span>
              </div>
              <button
                type="button"
                onClick={() => setSubmitError(null)}
                className="text-xs text-slate-400 hover:text-white underline ml-4"
              >
                Dismiss
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Form Container */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-8">
          {/* Section 1: Basic Information */}
          <div className="p-6 sm:p-8 rounded-3xl bg-[#131127]/80 backdrop-blur-xl border border-white/10 shadow-xl flex flex-col gap-6">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>Event Overview</span>
            </h2>

            {/* Title */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="editTitle" className="font-semibold text-slate-300">
                  Event Title <span className="text-rose-400">*</span>
                </label>
                <span className="text-slate-500">{title.length} / 120</span>
              </div>
              <input
                id="editTitle"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. General Walk-In Advising"
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white placeholder-slate-500 transition-colors"
                data-testid="edit-title-input"
              />
            </div>

            {/* Category */}
            <div className="flex flex-col gap-2">
              <label htmlFor="editCategory" className="text-xs font-semibold text-slate-300">
                Category <span className="text-rose-400">*</span>
              </label>
              <select
                id="editCategory"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white transition-colors"
                data-testid="edit-category-select"
              >
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value} className="bg-[#131127] text-white">
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Cover Image */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-semibold text-slate-300">
                Cover Image <span className="text-slate-500 font-normal">(Optional)</span>
              </label>
              <EventImageUploader
                userId={user?.uid ?? initialEventData?.hostUserId ?? ""}
                value={coverImageUrl}
                onChange={setCoverImageUrl}
                disabled={isSubmitting}
                onImageReplaced={handleImageReplaced}
                onImageRemoved={handleImageRemoved}
              />
            </div>

            <EventVideoField
              value={youtubeVideoUrl}
              onChange={setYoutubeVideoUrl}
              disabled={isSubmitting}
            />

            {/* Description */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="editDescription" className="font-semibold text-slate-300">
                  Description <span className="text-rose-400">*</span>
                </label>
                <span className="text-slate-500">{description.length} / 2000</span>
              </div>
              <textarea
                id="editDescription"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={2000}
                placeholder="Describe your event, who it serves, and what visitors should prepare..."
                className="w-full px-4 py-3 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white placeholder-slate-500 transition-colors leading-relaxed"
                data-testid="edit-description-input"
              />
            </div>
          </div>

          {/* Section 2: Location & Coordinates */}
          <div className="p-6 sm:p-8 rounded-3xl bg-[#131127]/80 backdrop-blur-xl border border-white/10 shadow-xl flex flex-col gap-6">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <MapPin className="w-4 h-4 text-cyan-400" />
              <span>Location & Venue</span>
            </h2>

            {/* Place Name */}
            <div className="flex flex-col gap-2">
              <label htmlFor="editPlaceName" className="text-xs font-semibold text-slate-300">
                Venue or Place Name <span className="text-rose-400">*</span>
              </label>
              <input
                id="editPlaceName"
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                maxLength={120}
                placeholder="e.g. Student Center Room 204"
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white placeholder-slate-500 transition-colors"
                data-testid="edit-place-name-input"
              />
            </div>

            {/* Street Address */}
            <div className="flex flex-col gap-2">
              <label htmlFor="editAddress" className="text-xs font-semibold text-slate-300">
                Street Address <span className="text-slate-500 font-normal">(Optional)</span>
              </label>
              <input
                id="editAddress"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={250}
                placeholder="e.g. 100 University Avenue, Dhaka"
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white placeholder-slate-500 transition-colors"
                data-testid="edit-address-input"
              />
            </div>

            {/* Map Picker */}
            <div className="flex flex-col gap-2 pt-2 border-t border-white/5">
              <div className="flex items-center justify-between text-xs text-slate-300 font-semibold mb-1">
                <span>Interactive Venue Map Pin</span>
                {coordinates && (
                  <span className="text-[11px] text-cyan-400 font-normal">
                    {coordinates.lat.toFixed(4)}, {coordinates.lng.toFixed(4)}
                  </span>
                )}
              </div>
              <LocationPickerMap
                value={coordinates}
                onChange={setCoordinates}
                placeName={placeName}
                address={address}
              />
            </div>
          </div>

          {/* Section 3: Timezone & Scheduling */}
          <div className="p-6 sm:p-8 rounded-3xl bg-[#131127]/80 backdrop-blur-xl border border-white/10 shadow-xl flex flex-col gap-6">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              <span>Timezone & Schedule Configuration</span>
            </h2>

            {/* Timezone */}
            <div className="flex flex-col gap-2">
              <label htmlFor="editTimezone" className="text-xs font-semibold text-slate-300">
                Operating Timezone <span className="text-rose-400">*</span>
              </label>
              <select
                id="editTimezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white transition-colors"
                data-testid="edit-timezone-select"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} className="bg-[#131127] text-white">
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            {/* Mode-Specific Settings */}
            {!isAppointmentMode ? (
              /* Live Queue Service Time */
              <div className="flex flex-col gap-2 pt-4 border-t border-white/5">
                <label
                  htmlFor="editServiceTime"
                  className="text-xs font-semibold text-slate-300 flex items-center gap-2"
                >
                  <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Estimated Service Time (minutes per visitor)</span>
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="editServiceTime"
                    type="number"
                    min={1}
                    max={120}
                    value={defaultServiceTimeMins}
                    onChange={(e) => setDefaultServiceTimeMins(Number(e.target.value))}
                    className="min-h-[44px] w-32 px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 text-sm text-white font-mono transition-colors"
                    data-testid="edit-service-time-input"
                  />
                  <span className="text-xs text-slate-400">
                    Used to calculate estimated wait times on visitor tickets.
                  </span>
                </div>
              </div>
            ) : (
              /* Appointment Configuration */
              <div className="flex flex-col gap-6 pt-4 border-t border-white/5">
                {/* Operating Days */}
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-semibold text-slate-300">
                    Operating Days <span className="text-rose-400">*</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {DAYS_OF_WEEK.map(({ day, label }) => {
                      const isSelected = operatingDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleDay(day)}
                          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                            isSelected
                              ? "bg-indigo-600 text-white shadow-md shadow-indigo-950/40 border border-indigo-400"
                              : "bg-white/5 text-slate-400 hover:text-white border border-white/10 hover:bg-white/10"
                          }`}
                          data-testid={`edit-day-${day}`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Daily Operating Hours */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-2">
                    <label htmlFor="editStartTime" className="text-xs font-semibold text-slate-300">
                      Start Time (HH:mm) <span className="text-rose-400">*</span>
                    </label>
                    <input
                      id="editStartTime"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none text-sm text-white font-mono"
                      data-testid="edit-start-time-input"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="editEndTime" className="text-xs font-semibold text-slate-300">
                      End Time (HH:mm) <span className="text-rose-400">*</span>
                    </label>
                    <input
                      id="editEndTime"
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none text-sm text-white font-mono"
                      data-testid="edit-end-time-input"
                    />
                  </div>
                </div>

                {/* Slot Duration & Capacity */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="flex flex-col gap-2">
                    <label
                      htmlFor="editSlotDuration"
                      className="text-xs font-semibold text-slate-300"
                    >
                      Slot Duration
                    </label>
                    <select
                      id="editSlotDuration"
                      value={slotDurationMins}
                      onChange={(e) =>
                        setSlotDurationMins(Number(e.target.value) as 15 | 30 | 45 | 60)
                      }
                      className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none text-sm text-white"
                      data-testid="edit-slot-duration-select"
                    >
                      <option value={15} className="bg-[#131127]">
                        15 minutes
                      </option>
                      <option value={30} className="bg-[#131127]">
                        30 minutes
                      </option>
                      <option value={45} className="bg-[#131127]">
                        45 minutes
                      </option>
                      <option value={60} className="bg-[#131127]">
                        60 minutes
                      </option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="editCapacity" className="text-xs font-semibold text-slate-300">
                      Capacity per Slot
                    </label>
                    <input
                      id="editCapacity"
                      type="number"
                      min={1}
                      value={capacityPerSlot}
                      onChange={(e) => setCapacityPerSlot(Number(e.target.value))}
                      className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none text-sm text-white font-mono"
                      data-testid="edit-capacity-input"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="editHorizon" className="text-xs font-semibold text-slate-300">
                      Advance Horizon (days)
                    </label>
                    <input
                      id="editHorizon"
                      type="number"
                      min={1}
                      value={advanceBookingDays}
                      onChange={(e) => setAdvanceBookingDays(Number(e.target.value))}
                      className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500 focus:outline-none text-sm text-white font-mono"
                      data-testid="edit-horizon-input"
                    />
                  </div>
                </div>

                {/* Policies */}
                <div className="flex flex-col sm:flex-row gap-4 pt-2">
                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={allowCancellation}
                      onChange={(e) => setAllowCancellation(e.target.checked)}
                      className="w-4 h-4 rounded border-white/20 bg-black/40 text-indigo-500 focus:ring-0"
                      data-testid="edit-allow-cancel-checkbox"
                    />
                    <span>Allow attendees to cancel their appointments</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={allowRescheduling}
                      onChange={(e) => setAllowRescheduling(e.target.checked)}
                      className="w-4 h-4 rounded border-white/20 bg-black/40 text-indigo-500 focus:ring-0"
                      data-testid="edit-allow-reschedule-checkbox"
                    />
                    <span>Allow attendees to reschedule their appointments</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Intake Form Information (Read-Only Notice) */}
          <div className="p-6 rounded-3xl bg-[#131127]/50 border border-white/5 flex items-start gap-3.5 text-xs text-slate-400">
            <Info className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="text-slate-200 block mb-1">
                Custom Intake Questions are Locked
              </strong>
              Per architectural decision DEC-13, custom intake questions cannot be modified after
              event creation. This ensures that already-submitted attendee response snapshots on
              tickets remain immutable and historically accurate.
            </div>
          </div>

          {/* Submission Controls */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4 pt-4 border-t border-white/10">
            <Link
              href={`/host/${eventId}`}
              className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl font-medium text-slate-400 hover:text-white text-sm bg-white/5 hover:bg-white/10 border border-white/10 transition-all flex items-center justify-center gap-2"
            >
              Cancel
            </Link>

            <div className="w-full sm:w-auto flex flex-col sm:flex-row items-center gap-3">
              <AnimatePresence mode="wait">
                {validationError && (
                  <motion.span
                    key={validationError}
                    variants={feedbackVariants}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    className="text-xs text-amber-400 font-medium text-center sm:text-right"
                  >
                    {validationError}
                  </motion.span>
                )}
              </AnimatePresence>
              <button
                type="submit"
                disabled={isSubmitting || !!validationError}
                className="w-full sm:w-auto min-h-[48px] px-8 py-3 rounded-xl font-bold text-white text-sm bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-indigo-950/40 flex items-center justify-center gap-2 active:scale-95"
                data-testid="save-event-button"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function EditEventClient(props: EditEventContentProps) {
  const params = useParams<{ eventId: string }>();
  const eventId = props.eventId ?? params?.eventId ?? "";

  return (
    <RouteGuard redirectTo={`/host/${eventId}/edit`}>
      <EditEventContent {...props} />
    </RouteGuard>
  );
}
