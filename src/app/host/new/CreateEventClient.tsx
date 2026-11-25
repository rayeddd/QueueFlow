"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronLeft,
  Loader2,
  PlusCircle,
  User,
  Type,
  Tag,
  MapPin,
  Globe,
  Users,
  Calendar,
  HelpCircle,
  Plus,
  Trash2,
  AlignLeft,
  List,
  Eye,
  AlertCircle,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/AuthContext";
import { RouteGuard } from "@/components/auth/RouteGuard";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { EVENT_CATEGORIES } from "@/lib/events/categories";
export {
  MAX_INTAKE_QUESTIONS,
  MIN_DROPDOWN_OPTIONS,
  MAX_DROPDOWN_OPTIONS,
  MAX_QUESTION_LABEL_LENGTH,
  MAX_DROPDOWN_OPTION_LENGTH,
};
import {
  type IntakeQuestion,
  MAX_INTAKE_QUESTIONS,
  MIN_DROPDOWN_OPTIONS,
  MAX_DROPDOWN_OPTIONS,
  MAX_QUESTION_LABEL_LENGTH,
  MAX_DROPDOWN_OPTION_LENGTH,
  generateQuestionId,
  sanitizeIntakeSchema,
} from "@/lib/events/intake";
import { LocationPickerMap, type Coordinates } from "@/components/maps/LocationPickerMap";
import { EventImageUploader } from "@/components/events/EventImageUploader";
import { EventVideoField } from "@/components/events/EventVideoField";
import { feedbackVariants, TAP_SCALE } from "@/lib/motion/presets";
import { parseYouTubeUrl } from "@/lib/events/youtube";
import { deleteEventImage } from "@/lib/storage/event-images";

/**
 * Creates a blank new draft intake question with a stable unique ID.
 */
export function createIntakeQuestionDraft(): IntakeQuestion {
  return {
    id: generateQuestionId(),
    type: "TEXT",
    label: "",
    required: false,
  };
}

/**
 * Pure helper to switch question type between TEXT and DROPDOWN.
 * Preserves question ID and label; removes options for TEXT,
 * and initializes a sensible editable set of 2 options for DROPDOWN if needed.
 */
export function switchQuestionType(
  question: IntakeQuestion,
  targetType: "TEXT" | "DROPDOWN"
): IntakeQuestion {
  if (targetType === "TEXT") {
    return {
      id: question.id,
      label: question.label,
      required: question.required,
      type: "TEXT",
      options: undefined,
    };
  }

  const currentOpts = question.options ?? [];
  const initialOpts =
    currentOpts.length >= MIN_DROPDOWN_OPTIONS
      ? currentOpts
      : ["Option 1", "Option 2"];

  return {
    id: question.id,
    label: question.label,
    required: question.required,
    type: "DROPDOWN",
    options: initialOpts,
  };
}

/**
 * Pure helper to add an option to a DROPDOWN question up to MAX_DROPDOWN_OPTIONS.
 */
export function addDropdownOption(question: IntakeQuestion): IntakeQuestion {
  const currentOpts = question.options ?? [];
  if (currentOpts.length >= MAX_DROPDOWN_OPTIONS) return question;
  return {
    ...question,
    options: [...currentOpts, `Option ${currentOpts.length + 1}`],
  };
}

/**
 * Pure helper to update a dropdown option value by index.
 */
export function updateDropdownOption(
  question: IntakeQuestion,
  index: number,
  value: string
): IntakeQuestion {
  const currentOpts = [...(question.options ?? [])];
  if (index < 0 || index >= currentOpts.length) return question;
  currentOpts[index] = value;
  return {
    ...question,
    options: currentOpts,
  };
}

/**
 * Pure helper to remove a dropdown option, stopping at MIN_DROPDOWN_OPTIONS (2).
 */
export function removeDropdownOption(
  question: IntakeQuestion,
  index: number
): IntakeQuestion {
  const currentOpts = question.options ?? [];
  if (currentOpts.length <= MIN_DROPDOWN_OPTIONS) return question;
  return {
    ...question,
    options: currentOpts.filter((_, i) => i !== index),
  };
}

/**
 * Pure helper to reorder questions in the list while keeping question IDs unchanged.
 */
export function reorderQuestions(
  questions: IntakeQuestion[],
  fromIndex: number,
  toIndex: number
): IntakeQuestion[] {
  if (
    fromIndex < 0 ||
    fromIndex >= questions.length ||
    toIndex < 0 ||
    toIndex >= questions.length ||
    fromIndex === toIndex
  ) {
    return questions;
  }
  const next = [...questions];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Validates a single question draft and returns an actionable error message if invalid.
 */
export function validateIntakeQuestion(q: IntakeQuestion): string | null {
  const trimmedLabel = q.label.trim();
  if (trimmedLabel.length === 0) {
    return "Question label is required";
  }
  if (trimmedLabel.length > MAX_QUESTION_LABEL_LENGTH) {
    return `Question label cannot exceed ${MAX_QUESTION_LABEL_LENGTH} characters`;
  }
  if (q.type === "DROPDOWN") {
    const opts = q.options ?? [];
    if (opts.length < MIN_DROPDOWN_OPTIONS) {
      return `Dropdown questions must have at least ${MIN_DROPDOWN_OPTIONS} options`;
    }
    if (opts.length > MAX_DROPDOWN_OPTIONS) {
      return `Dropdown questions cannot exceed ${MAX_DROPDOWN_OPTIONS} options`;
    }
    const seen = new Set<string>();
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i].trim();
      if (opt.length === 0) {
        return `Option ${i + 1} cannot be blank`;
      }
      if (opt.length > MAX_DROPDOWN_OPTION_LENGTH) {
        return `Option ${i + 1} cannot exceed ${MAX_DROPDOWN_OPTION_LENGTH} characters`;
      }
      const lower = opt.toLowerCase();
      if (seen.has(lower)) {
        return `Dropdown options must be unique ("${opt}" is repeated)`;
      }
      seen.add(lower);
    }
  }
  return null;
}

const inputClass =
  "w-full bg-[#0B0A1A] border border-white/10 rounded-xl py-3 pr-4 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all";

export const DAYS_OF_WEEK = [
  { label: "Mon", value: 1, full: "Monday" },
  { label: "Tue", value: 2, full: "Tuesday" },
  { label: "Wed", value: 3, full: "Wednesday" },
  { label: "Thu", value: 4, full: "Thursday" },
  { label: "Fri", value: 5, full: "Friday" },
  { label: "Sat", value: 6, full: "Saturday" },
  { label: "Sun", value: 0, full: "Sunday" },
];

export const SLOT_DURATIONS: Array<{ label: string; value: 15 | 30 | 45 | 60 }> = [
  { label: "15 minutes", value: 15 },
  { label: "30 minutes", value: 30 },
  { label: "45 minutes", value: 45 },
  { label: "60 minutes", value: 60 },
];

export const ADVANCE_BOOKING_OPTIONS = [
  { label: "7 days", value: 7 },
  { label: "14 days", value: 14 },
  { label: "30 days", value: 30 },
  { label: "60 days", value: 60 },
  { label: "90 days", value: 90 },
];

/**
 * tRPC surfaces Zod validation failures as a JSON array of issues in `message`.
 * Convert that into readable text; fall back to the raw message otherwise.
 */
function formatErrorMessage(err: unknown): string {
  const fallback = "Failed to create the event. Please try again.";
  if (!(err instanceof Error) || !err.message) return fallback;
  try {
    const parsed = JSON.parse(err.message);
    if (Array.isArray(parsed)) {
      const messages = parsed
        .map((issue) => (issue && typeof issue.message === "string" ? issue.message : null))
        .filter(Boolean);
      if (messages.length > 0) return messages.join(". ");
    }
  } catch {
    // Not JSON: use the message as-is.
  }
  return err.message;
}

/**
 * Browser-resolved timezone. The server snapshot is empty so SSR markup is stable;
 * the client snapshot is read after hydration. The value never changes, so no subscription is needed.
 */
const subscribeNoop = () => () => {};
const getBrowserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const getServerTimezone = () => "";

export interface CreateEventClientProps {
  initialHostDisplayName?: string;
  requireVerifiedHost?: boolean;
}

/**
 * Resolves the default host display name from authoritative profile or auth user.
 * Preserves user edits if the host has already typed an event-specific override.
 */
export function resolveDefaultHostDisplayName({
  profileDisplayName,
  authDisplayName,
  currentValue,
  hasUserEdited,
}: {
  profileDisplayName?: string | null;
  authDisplayName?: string | null;
  currentValue: string;
  hasUserEdited: boolean;
}): string {
  if (hasUserEdited && currentValue.trim()) {
    return currentValue;
  }
  const cleanProfile = profileDisplayName?.trim();
  if (cleanProfile) {
    return cleanProfile;
  }
  const cleanAuth = authDisplayName?.trim();
  if (cleanAuth) {
    return cleanAuth;
  }
  return currentValue;
}

export function CreateEventContent({ initialHostDisplayName = "" }: CreateEventClientProps) {
  const router = useRouter();
  const { user } = useAuth();

  const [hostDisplayName, setHostDisplayName] = useState(initialHostDisplayName);
  const userEditedRef = useRef(Boolean(initialHostDisplayName.trim()));
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>(EVENT_CATEGORIES[0].value);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState<string>("");
  const [placeName, setPlaceName] = useState("");
  const [address, setAddress] = useState("");
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [timezoneOverride, setTimezoneOverride] = useState<string | null>(null);
  const browserTimezone = useSyncExternalStore(subscribeNoop, getBrowserTimezone, getServerTimezone);
  const timezone = timezoneOverride ?? browserTimezone;
  const timezones = useMemo(() => {
    if (!browserTimezone) return [];
    const supported =
      typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return supported.includes(browserTimezone) ? supported : [browserTimezone, ...supported];
  }, [browserTimezone]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Operating Mode: LIVE_QUEUE vs APPOINTMENT
  const [mode, setMode] = useState<"LIVE_QUEUE" | "APPOINTMENT">("LIVE_QUEUE");

  // Appointment Configuration
  const [operatingDays, setOperatingDays] = useState<number[]>([1, 2, 3, 4, 5]); // Mon-Fri
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [slotDurationMins, setSlotDurationMins] = useState<15 | 30 | 45 | 60>(30);
  const [capacityPerSlot, setCapacityPerSlot] = useState(1);
  const [advanceBookingDays, setAdvanceBookingDays] = useState(14);
  const [allowCancellation, setAllowCancellation] = useState(true);
  const [allowRescheduling, setAllowRescheduling] = useState(true);

  // Intake Questions Configuration
  const [questions, setQuestions] = useState<IntakeQuestion[]>([]);

  const questionErrors = useMemo(() => {
    const errs: Record<string, string | null> = {};
    for (const q of questions) {
      errs[q.id] = validateIntakeQuestion(q);
    }
    return errs;
  }, [questions]);

  const isIntakeValid = useMemo(() => {
    return questions.every((q) => validateIntakeQuestion(q) === null);
  }, [questions]);

  const handleAddQuestion = () => {
    if (questions.length >= MAX_INTAKE_QUESTIONS) return;
    setQuestions((prev) => [...prev, createIntakeQuestionDraft()]);
  };

  const handleRemoveQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const handleUpdateQuestion = (id: string, updates: Partial<IntakeQuestion>) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, ...updates } : q))
    );
  };

  const handleTypeChange = (id: string, newType: "TEXT" | "DROPDOWN") => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? switchQuestionType(q, newType) : q))
    );
  };

  const handleAddOption = (questionId: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? addDropdownOption(q) : q))
    );
  };

  const handleUpdateOption = (questionId: string, index: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? updateDropdownOption(q, index, value) : q))
    );
  };

  const handleRemoveOption = (questionId: string, index: number) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? removeDropdownOption(q, index) : q))
    );
  };

  const handleMoveQuestion = (fromIndex: number, toIndex: number) => {
    setQuestions((prev) => reorderQuestions(prev, fromIndex, toIndex));
  };

  // Fetch the authoritative user profile to prefill the default host display name (DEC-11)
  useEffect(() => {
    let active = true;

    const loadProfile = async () => {
      try {
        const profile = await trpc.users.getProfile.query();
        if (active) {
          setHostDisplayName((prev) =>
            resolveDefaultHostDisplayName({
              profileDisplayName: profile?.displayName,
              authDisplayName: user?.displayName,
              currentValue: prev,
              hasUserEdited: userEditedRef.current,
            })
          );
        }
      } catch (err) {
        console.warn("Could not load user profile for host display name prefill:", err);
        if (active) {
          setHostDisplayName((prev) =>
            resolveDefaultHostDisplayName({
              profileDisplayName: null,
              authDisplayName: user?.displayName,
              currentValue: prev,
              hasUserEdited: userEditedRef.current,
            })
          );
        }
      }
    };

    loadProfile();

    return () => {
      active = false;
    };
  }, [user]);

  const toggleOperatingDay = (dayValue: number) => {
    setOperatingDays((prev) =>
      prev.includes(dayValue) ? prev.filter((d) => d !== dayValue) : [...prev, dayValue]
    );
  };

  const isOperatingHoursValid = useMemo(() => {
    if (!startTime || !endTime) return false;
    return endTime > startTime;
  }, [startTime, endTime]);

  const canSubmit = useMemo(() => {
    const baseValid =
      !isSubmitting &&
      hostDisplayName.trim() &&
      title.trim() &&
      description.trim() &&
      placeName.trim() &&
      timezone &&
      isIntakeValid;

    if (!baseValid || !parseYouTubeUrl(youtubeVideoUrl).valid) return false;

    if (mode === "APPOINTMENT") {
      return (
        operatingDays.length > 0 &&
        isOperatingHoursValid &&
        capacityPerSlot >= 1 &&
        advanceBookingDays >= 1
      );
    }

    return true;
  }, [
    isSubmitting,
    hostDisplayName,
    title,
    description,
    placeName,
    timezone,
    mode,
    operatingDays.length,
    isOperatingHoursValid,
    capacityPerSlot,
    advanceBookingDays,
    isIntakeValid,
    youtubeVideoUrl,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const parsedVideo = parseYouTubeUrl(youtubeVideoUrl);
    if (!parsedVideo.valid) {
      setError(parsedVideo.error || "Invalid YouTube video URL.");
      return;
    }

    if (questions.length > 0) {
      const invalid = questions.find((q) => validateIntakeQuestion(q) !== null);
      if (invalid) {
        setError(`Intake Question Error: ${validateIntakeQuestion(invalid)}`);
        return;
      }
    }

    setIsSubmitting(true);
    setError(null);

    const parsedVideoUrl = parsedVideo.watchUrl;
    const sanitizedIntake = questions.length > 0 ? sanitizeIntakeSchema(questions) : [];

    try {
      const payload =
        mode === "APPOINTMENT"
          ? {
              hostDisplayName: hostDisplayName.trim(),
              title: title.trim(),
              description: description.trim(),
              category: category as (typeof EVENT_CATEGORIES)[number]["value"],
              location: {
                placeName: placeName.trim(),
                address: address.trim() || undefined,
                ...(coordinates ? { lat: coordinates.lat, lng: coordinates.lng } : {}),
              },
              timezone,
              mode: "APPOINTMENT" as const,
              appointmentConfig: {
                operatingDays: [...operatingDays].sort((a, b) => a - b),
                startTime,
                endTime,
                slotDurationMins,
                capacityPerSlot,
                advanceBookingDays,
                allowCancellation,
                allowRescheduling,
              },
              intakeSchema: sanitizedIntake,
              ...(coverImageUrl ? { coverImageUrl } : {}),
              ...(parsedVideoUrl ? { youtubeVideoUrl: parsedVideoUrl } : {}),
            }
          : {
              hostDisplayName: hostDisplayName.trim(),
              title: title.trim(),
              description: description.trim(),
              category: category as (typeof EVENT_CATEGORIES)[number]["value"],
              location: {
                placeName: placeName.trim(),
                address: address.trim() || undefined,
                ...(coordinates ? { lat: coordinates.lat, lng: coordinates.lng } : {}),
              },
              timezone,
              mode: "LIVE_QUEUE" as const,
              intakeSchema: sanitizedIntake,
              ...(coverImageUrl ? { coverImageUrl } : {}),
              ...(parsedVideoUrl ? { youtubeVideoUrl: parsedVideoUrl } : {}),
            };

      const result = await trpc.events.create.mutate(payload);

      router.push(`/host/${result.eventId}`);
    } catch (err: unknown) {
      console.error("Failed to create event:", err);
      setError(formatErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      <div className="relative z-10 max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="flex items-center justify-between mb-8 sm:mb-12">
          <Link
            href="/events"
            className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            Back to Events
          </Link>
          <QueueFlowLogo />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="bg-[#131127]/60 backdrop-blur-xl border border-white/10 p-6 sm:p-8 rounded-3xl shadow-2xl"
        >
          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-3">Create an Event</h1>
            <p className="text-slate-400 text-sm sm:text-base">
              Set up your event. You will be its host and can open the dashboard as soon as it is created.
            </p>
          </div>

          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key="create-event-error"
                role="alert"
                variants={feedbackVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-sm text-rose-400"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="hostDisplayName" className="text-sm font-medium text-slate-300 ml-1">
                Host Display Name
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                  <User className="w-5 h-5" />
                </div>
                <input
                  id="hostDisplayName"
                  type="text"
                  required
                  maxLength={100}
                  value={hostDisplayName}
                  onChange={(e) => {
                    userEditedRef.current = true;
                    setHostDisplayName(e.target.value);
                  }}
                  placeholder="e.g. Downtown Health Clinic"
                  className={`${inputClass} pl-11`}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium text-slate-300 ml-1">
                Event Title
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                  <Type className="w-5 h-5" />
                </div>
                <input
                  id="title"
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Walk-in Consultations"
                  className={`${inputClass} pl-11`}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="description" className="text-sm font-medium text-slate-300 ml-1">
                Description
              </label>
              <textarea
                id="description"
                required
                rows={4}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is this event, and who is it for?"
                className={`${inputClass} pl-4 py-3 resize-y`}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="category" className="text-sm font-medium text-slate-300 ml-1">
                Category
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                  <Tag className="w-5 h-5" />
                </div>
                <select
                  id="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={`${inputClass} pl-11 appearance-none`}
                >
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-300 ml-1">
                Cover Image <span className="text-slate-500 text-xs font-normal">(Optional)</span>
              </label>
              <EventImageUploader
                userId={user?.uid ?? ""}
                value={coverImageUrl}
                onChange={setCoverImageUrl}
                disabled={isSubmitting || !user?.uid}
                onImageReplaced={(oldUrl) => {
                  deleteEventImage(oldUrl);
                }}
                onImageRemoved={(removedUrl) => {
                  deleteEventImage(removedUrl);
                }}
              />
            </div>

            <EventVideoField
              value={youtubeVideoUrl}
              onChange={setYoutubeVideoUrl}
              disabled={isSubmitting}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label htmlFor="placeName" className="text-sm font-medium text-slate-300 ml-1">
                  Place Name
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <input
                    id="placeName"
                    type="text"
                    required
                    maxLength={120}
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="e.g. Main Street Clinic"
                    className={`${inputClass} pl-11`}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="address" className="text-sm font-medium text-slate-300 ml-1">
                  Address <span className="text-slate-500 text-xs font-normal">(Optional)</span>
                </label>
                <input
                  id="address"
                  type="text"
                  maxLength={250}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, city"
                  className={`${inputClass} pl-4`}
                />
              </div>
            </div>

            <LocationPickerMap
              value={coordinates}
              onChange={setCoordinates}
              placeName={placeName}
              address={address}
              disabled={isSubmitting}
            />

            <div className="space-y-2">
              <label htmlFor="timezone" className="text-sm font-medium text-slate-300 ml-1">
                Timezone
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                  <Globe className="w-5 h-5" />
                </div>
                <select
                  id="timezone"
                  required
                  value={timezone}
                  onChange={(e) => setTimezoneOverride(e.target.value)}
                  className={`${inputClass} pl-11 appearance-none`}
                >
                  {timezones.length === 0 && <option value="">Detecting timezone...</option>}
                  {timezones.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-slate-500 ml-1">Queue sessions follow this timezone&apos;s calendar day.</p>
            </div>

            {/* Operating Mode Selector */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <label className="text-sm font-medium text-slate-300 ml-1">
                Event Operating Mode
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Event Operating Mode">
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "LIVE_QUEUE"}
                  onClick={() => setMode("LIVE_QUEUE")}
                  className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 ${
                    mode === "LIVE_QUEUE"
                      ? "bg-cyan-500/10 border-cyan-500/50 shadow-lg shadow-cyan-950/30"
                      : "bg-white/[0.02] border-white/10 hover:border-white/20 text-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                          mode === "LIVE_QUEUE"
                            ? "bg-cyan-500/20 text-cyan-400"
                            : "bg-white/5 text-slate-400"
                        }`}
                      >
                        <Users className="w-4 h-4" />
                      </div>
                      <span className="font-semibold text-sm text-white">Sequential Queue</span>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        mode === "LIVE_QUEUE"
                          ? "border-cyan-400 bg-cyan-400"
                          : "border-slate-600 bg-transparent"
                      }`}
                    >
                      {mode === "LIVE_QUEUE" && <div className="w-1.5 h-1.5 rounded-full bg-black" />}
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Walk-in visitors join a live sequential queue and are served in order.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "APPOINTMENT"}
                  onClick={() => setMode("APPOINTMENT")}
                  className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 ${
                    mode === "APPOINTMENT"
                      ? "bg-indigo-500/10 border-indigo-500/50 shadow-lg shadow-indigo-950/30"
                      : "bg-white/[0.02] border-white/10 hover:border-white/20 text-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                          mode === "APPOINTMENT"
                            ? "bg-indigo-500/20 text-indigo-400"
                            : "bg-white/5 text-slate-400"
                        }`}
                      >
                        <Calendar className="w-4 h-4" />
                      </div>
                      <span className="font-semibold text-sm text-white">Scheduled Appointments</span>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        mode === "APPOINTMENT"
                          ? "border-indigo-400 bg-indigo-400"
                          : "border-slate-600 bg-transparent"
                      }`}
                    >
                      {mode === "APPOINTMENT" && <div className="w-1.5 h-1.5 rounded-full bg-black" />}
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Visitors choose an available date and time slot in advance.
                  </p>
                </button>
              </div>
            </div>

            {/* Conditional Appointment Configuration */}
            {mode === "APPOINTMENT" && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25 }}
                className="space-y-5 p-5 sm:p-6 bg-[#0E0C22] border border-indigo-500/20 rounded-2xl mt-4"
              >
                <div className="flex items-center gap-2 pb-3 border-b border-white/5">
                  <Calendar className="w-4 h-4 text-indigo-400" />
                  <span className="text-sm font-bold text-white tracking-wide">
                    Appointment Schedule & Rules
                  </span>
                </div>

                {/* Operating Days */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Operating Days
                    </label>
                    {operatingDays.length === 0 && (
                      <span className="text-xs text-rose-400 font-medium">Select at least one day</span>
                    )}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                    {DAYS_OF_WEEK.map((day) => {
                      const selected = operatingDays.includes(day.value);
                      return (
                        <button
                          key={day.value}
                          type="button"
                          onClick={() => toggleOperatingDay(day.value)}
                          className={`py-2 px-1 text-xs font-semibold rounded-xl border transition-all text-center ${
                            selected
                              ? "bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-950/40"
                              : "bg-white/5 text-slate-400 border-white/10 hover:border-white/20 hover:text-white"
                          }`}
                          title={day.full}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Operating Hours */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Daily Operating Hours
                    </label>
                    {!isOperatingHoursValid && (
                      <span className="text-xs text-rose-400 font-medium">End time must be after start time</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] text-slate-400 ml-1">Opens at</span>
                      <div className="relative">
                        <input
                          id="startTime"
                          type="time"
                          required
                          value={startTime}
                          onChange={(e) => setStartTime(e.target.value)}
                          className={`${inputClass} px-3 py-2 text-sm`}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] text-slate-400 ml-1">Closes at</span>
                      <div className="relative">
                        <input
                          id="endTime"
                          type="time"
                          required
                          value={endTime}
                          onChange={(e) => setEndTime(e.target.value)}
                          className={`${inputClass} px-3 py-2 text-sm ${
                            !isOperatingHoursValid ? "border-rose-500/50 ring-1 ring-rose-500/50" : ""
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Slot Duration & Capacity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label htmlFor="slotDuration" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Slot Duration
                    </label>
                    <select
                      id="slotDuration"
                      value={slotDurationMins}
                      onChange={(e) => setSlotDurationMins(Number(e.target.value) as 15 | 30 | 45 | 60)}
                      className={`${inputClass} px-3 py-2.5 text-sm appearance-none`}
                    >
                      {SLOT_DURATIONS.map((dur) => (
                        <option key={dur.value} value={dur.value}>
                          {dur.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="capacityPerSlot" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Capacity Per Slot
                    </label>
                    <input
                      id="capacityPerSlot"
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={capacityPerSlot}
                      onChange={(e) => setCapacityPerSlot(Math.max(1, parseInt(e.target.value) || 1))}
                      className={`${inputClass} px-3 py-2 text-sm`}
                    />
                    <p className="text-[11px] text-slate-500 ml-1">Simultaneous attendees per slot.</p>
                  </div>
                </div>

                {/* Advance Booking Horizon */}
                <div className="space-y-2">
                  <label htmlFor="advanceBookingDays" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Advance Booking Horizon
                  </label>
                  <select
                    id="advanceBookingDays"
                    value={advanceBookingDays}
                    onChange={(e) => setAdvanceBookingDays(Number(e.target.value))}
                    className={`${inputClass} px-3 py-2.5 text-sm appearance-none`}
                  >
                    {ADVANCE_BOOKING_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 ml-1">How far in advance visitors can book appointments.</p>
                </div>

                {/* Attendee Policies */}
                <div className="space-y-3 pt-3 border-t border-white/5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Attendee Policies
                  </label>

                  <label className="flex items-center gap-3 p-3 bg-white/[0.02] border border-white/5 rounded-xl cursor-pointer hover:bg-white/[0.04] transition-colors">
                    <input
                      type="checkbox"
                      checked={allowCancellation}
                      onChange={(e) => setAllowCancellation(e.target.checked)}
                      className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-white/20 bg-[#0B0A1A]"
                    />
                    <span className="text-xs text-slate-300 select-none">
                      Allow attendees to cancel their appointments
                    </span>
                  </label>

                  <label className="flex items-center gap-3 p-3 bg-white/[0.02] border border-white/5 rounded-xl cursor-pointer hover:bg-white/[0.04] transition-colors">
                    <input
                      type="checkbox"
                      checked={allowRescheduling}
                      onChange={(e) => setAllowRescheduling(e.target.checked)}
                      className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-white/20 bg-[#0B0A1A]"
                    />
                    <span className="text-xs text-slate-300 select-none">
                      Allow attendees to reschedule their appointments
                    </span>
                  </label>
                </div>
              </motion.div>
            )}

            {/* Custom Intake Questions Section */}
            <div className="space-y-4 pt-4 border-t border-white/10" data-testid="intake-questions-section">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <label className="text-sm font-semibold text-slate-200">
                      Intake Questions
                    </label>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                      {questions.length}/{MAX_INTAKE_QUESTIONS}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Attendees will answer these questions when joining the queue or booking an appointment.
                  </p>
                </div>
                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    disabled={questions.length >= MAX_INTAKE_QUESTIONS}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    aria-label={
                      questions.length >= MAX_INTAKE_QUESTIONS
                        ? `Maximum question limit reached (${MAX_INTAKE_QUESTIONS})`
                        : "Add another intake question"
                    }
                    title={
                      questions.length >= MAX_INTAKE_QUESTIONS
                        ? `Maximum of ${MAX_INTAKE_QUESTIONS} questions reached`
                        : undefined
                    }
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Question
                  </button>
                )}
              </div>

              {questions.length === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-white/10 bg-white/[0.01] text-center">
                  <div className="w-10 h-10 rounded-full bg-cyan-500/10 text-cyan-400 flex items-center justify-center mx-auto mb-3">
                    <HelpCircle className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-slate-300 mb-1">No intake questions added</p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto mb-4">
                    Add optional questions if you need information from attendees when they join the queue or book an appointment.
                  </p>
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 rounded-xl text-xs font-semibold transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    Add First Question
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {questions.map((q, qIndex) => {
                    const qError = questionErrors[q.id];
                    return (
                      <div
                        key={q.id}
                        className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/10 space-y-4 focus-within:border-cyan-500/40 transition-colors"
                        data-testid={`intake-question-card-${qIndex}`}
                      >
                        {/* Question Card Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-300">
                              Question {qIndex + 1}
                            </span>

                            {/* Reordering controls */}
                            <div className="flex items-center gap-0.5 bg-[#0B0A1A] border border-white/10 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() => handleMoveQuestion(qIndex, qIndex - 1)}
                                disabled={qIndex === 0}
                                className="p-1 text-slate-400 hover:text-white disabled:opacity-20 disabled:hover:text-slate-400 transition-colors rounded"
                                aria-label={`Move question ${qIndex + 1} up`}
                                title="Move question up"
                              >
                                <ChevronUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveQuestion(qIndex, qIndex + 1)}
                                disabled={qIndex === questions.length - 1}
                                className="p-1 text-slate-400 hover:text-white disabled:opacity-20 disabled:hover:text-slate-400 transition-colors rounded"
                                aria-label={`Move question ${qIndex + 1} down`}
                                title="Move question down"
                              >
                                <ChevronDown className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Question Type Toggle */}
                            <div
                              className="flex items-center p-0.5 bg-[#0B0A1A] border border-white/10 rounded-lg text-xs"
                              role="radiogroup"
                              aria-label={`Question ${qIndex + 1} type`}
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={q.type === "TEXT"}
                                onClick={() => handleTypeChange(q.id, "TEXT")}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                                  q.type === "TEXT"
                                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-semibold"
                                    : "text-slate-400 hover:text-white"
                                }`}
                              >
                                <AlignLeft className="w-3 h-3" />
                                Text
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={q.type === "DROPDOWN"}
                                onClick={() => handleTypeChange(q.id, "DROPDOWN")}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                                  q.type === "DROPDOWN"
                                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-semibold"
                                    : "text-slate-400 hover:text-white"
                                }`}
                              >
                                <List className="w-3 h-3" />
                                Dropdown
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            {/* Required Checkbox Toggle */}
                            <label className="flex items-center gap-2 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={q.required}
                                onChange={(e) =>
                                  handleUpdateQuestion(q.id, { required: e.target.checked })
                                }
                                className="w-3.5 h-3.5 rounded text-cyan-600 focus:ring-cyan-500 border-white/20 bg-[#0B0A1A]"
                                aria-label={`Question ${qIndex + 1} required`}
                              />
                              <span className="text-xs text-slate-300 font-medium">Required</span>
                            </label>

                            {/* Remove Question Button */}
                            <button
                              type="button"
                              onClick={() => handleRemoveQuestion(q.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition-colors"
                              aria-label={`Remove question ${qIndex + 1}`}
                              title={`Remove question ${qIndex + 1}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Question Prompt Input */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <label htmlFor={`q-label-${q.id}`} className="font-medium text-slate-300">
                              Question Prompt / Label
                            </label>
                            <span className="text-slate-500 text-[11px]">
                              {q.label.length}/{MAX_QUESTION_LABEL_LENGTH}
                            </span>
                          </div>
                          <input
                            id={`q-label-${q.id}`}
                            type="text"
                            maxLength={MAX_QUESTION_LABEL_LENGTH}
                            value={q.label}
                            onChange={(e) => handleUpdateQuestion(q.id, { label: e.target.value })}
                            placeholder="e.g. Reason for consultation, Student ID number..."
                            className={`${inputClass} pl-3.5 text-sm`}
                          />
                        </div>

                        {/* Dropdown Options Manager (if DROPDOWN) */}
                        {q.type === "DROPDOWN" && (
                          <div className="space-y-3 pt-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-semibold text-slate-300">
                                Dropdown Options ({(q.options || []).length}/{MAX_DROPDOWN_OPTIONS})
                              </label>
                              <button
                                type="button"
                                onClick={() => handleAddOption(q.id)}
                                disabled={(q.options || []).length >= MAX_DROPDOWN_OPTIONS}
                                className="text-xs text-cyan-400 hover:text-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed font-medium inline-flex items-center gap-1"
                                aria-label={`Add option to question ${qIndex + 1}`}
                                title={
                                  (q.options || []).length >= MAX_DROPDOWN_OPTIONS
                                    ? `Maximum of ${MAX_DROPDOWN_OPTIONS} options reached`
                                    : undefined
                                }
                              >
                                <Plus className="w-3 h-3" />
                                Add Option
                              </button>
                            </div>

                            <div className="space-y-2">
                              {(q.options || []).map((opt, optIndex) => (
                                <div key={optIndex} className="flex items-center gap-2">
                                  <div className="relative flex-1">
                                    <input
                                      type="text"
                                      maxLength={MAX_DROPDOWN_OPTION_LENGTH}
                                      value={opt}
                                      onChange={(e) =>
                                        handleUpdateOption(q.id, optIndex, e.target.value)
                                      }
                                      placeholder={`Option ${optIndex + 1}`}
                                      aria-label={`Question ${qIndex + 1} option ${optIndex + 1}`}
                                      className={`${inputClass} pl-3 pr-14 py-2 text-xs`}
                                    />
                                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 pointer-events-none">
                                      {opt.length}/{MAX_DROPDOWN_OPTION_LENGTH}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveOption(q.id, optIndex)}
                                    disabled={(q.options || []).length <= MIN_DROPDOWN_OPTIONS}
                                    className="p-2 text-slate-400 hover:text-rose-400 disabled:opacity-30 disabled:hover:text-slate-400 disabled:cursor-not-allowed rounded-lg hover:bg-rose-500/10 transition-colors"
                                    aria-label={`Remove option ${optIndex + 1} from question ${qIndex + 1}`}
                                    title={
                                      (q.options || []).length <= MIN_DROPDOWN_OPTIONS
                                        ? `Dropdown requires at least ${MIN_DROPDOWN_OPTIONS} options`
                                        : undefined
                                    }
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Inline Validation Error for Question */}
                        {qError && (
                          <div
                            role="alert"
                            className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{qError}</span>
                          </div>
                        )}

                        {/* Live Attendee Preview Card */}
                        <div className="mt-3 p-3 bg-black/30 border border-white/5 rounded-xl space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="flex items-center gap-1 font-medium text-slate-400">
                              <Eye className="w-3 h-3 text-cyan-400" />
                              Attendee Preview
                            </span>
                            {q.required ? (
                              <span className="text-rose-400 font-semibold">* Required</span>
                            ) : (
                              <span className="text-slate-500 text-[10px]">Optional</span>
                            )}
                          </div>

                          <div className="text-xs font-medium text-slate-200">
                            {q.label.trim() || (
                              <span className="italic text-slate-500">(Untitled question)</span>
                            )}
                            {q.required && <span className="text-rose-400 ml-0.5">*</span>}
                          </div>

                          {q.type === "TEXT" ? (
                            <div className="w-full bg-[#0B0A1A]/80 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-500 select-none">
                              Attendee text answer (max 500 characters)
                            </div>
                          ) : (
                            <div className="w-full bg-[#0B0A1A]/80 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-300 flex items-center justify-between select-none">
                              <span>{(q.options || []).filter(Boolean)[0] || "Select an option..."}</span>
                              <span className="text-slate-500 text-[10px]">▼</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Informative limit notice */}
              {questions.length >= MAX_INTAKE_QUESTIONS && (
                <p className="text-xs text-amber-400/90 bg-amber-500/10 border border-amber-500/20 px-3 py-2 rounded-xl">
                  Maximum limit of {MAX_INTAKE_QUESTIONS} intake questions reached.
                </p>
              )}

              {/* Actionable notice if intake questions are invalid */}
              {!isIntakeValid && questions.length > 0 && (
                <p className="text-xs text-rose-400/90 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl">
                  Please resolve the question issues highlighted above before creating the event.
                </p>
              )}
            </div>

            <motion.button
              type="submit"
              disabled={!canSubmit}
              whileTap={!isSubmitting && canSubmit ? TAP_SCALE : undefined}
              className="w-full py-4 mt-4 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 border-0 rounded-xl text-base font-bold text-white transition-all shadow-lg shadow-cyan-900/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Creating Event...
                </>
              ) : (
                <>
                  <PlusCircle className="w-5 h-5" />
                  Create Event
                </>
              )}
            </motion.button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}

export default function CreateEventClient({
  requireVerifiedHost = true,
  ...props
}: CreateEventClientProps = {}) {
  return (
    <RouteGuard redirectTo="/host/new" requireVerifiedHost={requireVerifiedHost}>
      <CreateEventContent {...props} />
    </RouteGuard>
  );
}
