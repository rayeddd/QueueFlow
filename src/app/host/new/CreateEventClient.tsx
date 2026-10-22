"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { EVENT_CATEGORIES } from "@/lib/events/categories";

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

export default function CreateEventClient() {
  const router = useRouter();

  const [authReady, setAuthReady] = useState(false);
  const [hostDisplayName, setHostDisplayName] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>(EVENT_CATEGORIES[0].value);
  const [placeName, setPlaceName] = useState("");
  const [address, setAddress] = useState("");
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

  // Identity: reuse the existing Firebase Auth session, or provision an anonymous one.
  useEffect(() => {
    const { auth } = getFirebaseClient();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setAuthReady(true);
        return;
      }
      try {
        await signInAnonymously(auth);
      } catch (err) {
        console.error("Failed to authenticate", err);
        setError("Unable to authenticate. Please refresh and try again.");
      }
    });
    return unsubscribe;
  }, []);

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
      authReady &&
      !isSubmitting &&
      hostDisplayName.trim() &&
      title.trim() &&
      description.trim() &&
      placeName.trim() &&
      timezone;

    if (!baseValid) return false;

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
    authReady,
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
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setError(null);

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
            }
          : {
              hostDisplayName: hostDisplayName.trim(),
              title: title.trim(),
              description: description.trim(),
              category: category as (typeof EVENT_CATEGORIES)[number]["value"],
              location: {
                placeName: placeName.trim(),
                address: address.trim() || undefined,
              },
              timezone,
              mode: "LIVE_QUEUE" as const,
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

          {error && (
            <div
              role="alert"
              className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-sm text-rose-400"
            >
              {error}
            </div>
          )}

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
                  onChange={(e) => setHostDisplayName(e.target.value)}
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

            <button
              type="submit"
              disabled={!canSubmit}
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
            </button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
