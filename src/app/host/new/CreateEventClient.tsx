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
} from "lucide-react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { EVENT_CATEGORIES } from "@/lib/events/categories";

const inputClass =
  "w-full bg-[#0B0A1A] border border-white/10 rounded-xl py-3 pr-4 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all";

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

  const canSubmit = useMemo(
    () =>
      authReady &&
      !isSubmitting &&
      hostDisplayName.trim() &&
      title.trim() &&
      description.trim() &&
      placeName.trim() &&
      timezone,
    [authReady, isSubmitting, hostDisplayName, title, description, placeName, timezone]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await trpc.events.create.mutate({
        hostDisplayName: hostDisplayName.trim(),
        title: title.trim(),
        description: description.trim(),
        category: category as (typeof EVENT_CATEGORIES)[number]["value"],
        location: {
          placeName: placeName.trim(),
          address: address.trim() || undefined,
        },
        timezone,
      });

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

            <div className="flex items-center gap-3 p-4 bg-cyan-500/5 border border-cyan-500/20 rounded-xl text-sm text-slate-300">
              <Users className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>
                Mode: <strong className="text-white">Live Queue</strong>. Appointment booking is not available yet.
              </span>
            </div>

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
