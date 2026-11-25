"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { QF_FAST, TAP_SCALE, tabPanelVariants } from "@/lib/motion/presets";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Calendar as CalendarIcon,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ArrowRight,
  Loader2,
  User,
  Phone,
  Mail,
  FileText,
  Compass,
  Ticket,
  Globe,
} from "lucide-react";
import {
  getEventLocalTime,
  isDateEligible,
  getSlotsForDate,
  formatDateDisplay,
  getAttendeeTimezone,
  getFriendlyTimezoneName,
  getSlotTimezoneDetails,
  areTimezonesEquivalent,
  type EventSchedule,
  type DefaultApptConfig,
  type AppointmentSlot,
} from "@/lib/appointments/schedule";
import { trpc } from "@/lib/trpc/client";
import { getFirebaseClient } from "@/lib/firebase/client";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import type { IntakeQuestion } from "@/lib/events/intake";
import {
  IntakeQuestionnaire,
  validateAttendeeIntake,
} from "@/components/intake/IntakeQuestionnaire";

export interface AppointmentSlotPickerProps {
  eventId: string;
  eventTitle: string;
  schedule: EventSchedule | null | undefined;
  defaultApptConfig: DefaultApptConfig | null | undefined;
  intakeSchema?: IntakeQuestion[];
  onSlotSelected?: (selection: { dateId: string; slot: AppointmentSlot }) => void;
  onBookingConfirmed?: (booking: {
    ticketId: string;
    eventId: string;
    sessionId: string;
    slotId: string;
    displayTime: string;
    date: string;
  }) => void;
  initialDateId?: string;
  initialSlotId?: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export function AppointmentSlotPicker({
  eventId,
  eventTitle,
  schedule,
  defaultApptConfig,
  intakeSchema,
  onSlotSelected,
  onBookingConfirmed,
  initialDateId,
  initialSlotId,
}: AppointmentSlotPickerProps) {
  const prefersReducedMotion = useReducedMotion();
  const timezone = schedule?.timezone || "UTC";

  // Event local reference time
  const [now] = useState<Date>(() => new Date());
  const localTime = useMemo(() => getEventLocalTime(timezone, now), [timezone, now]);

  // Calendar view state: displayed year and month (1-12)
  const [viewYear, setViewYear] = useState<number>(() => {
    if (initialDateId) {
      const [y] = initialDateId.split("-").map(Number);
      return y;
    }
    return localTime.year;
  });

  const [viewMonth, setViewMonth] = useState<number>(() => {
    if (initialDateId) {
      const [, m] = initialDateId.split("-").map(Number);
      return m;
    }
    return localTime.month;
  });

  // Selected date and slot
  const [selectedDateId, setSelectedDateId] = useState<string | null>(initialDateId ?? null);

  // Attendee device timezone
  const attendeeTimezone = useMemo(() => getAttendeeTimezone(), []);
  const isDifferentTimezone = useMemo(() => {
    return !areTimezonesEquivalent(timezone, attendeeTimezone, now);
  }, [timezone, attendeeTimezone, now]);

  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(() => {
    if (initialDateId && initialSlotId) {
      const { slots } = getSlotsForDate(initialDateId, schedule, defaultApptConfig, now, attendeeTimezone);
      return slots.find((s) => s.slotId === initialSlotId && s.status === "AVAILABLE") ?? null;
    }
    return null;
  });

  // Attendee Form State (Phase 8.2)
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeePhone, setAttendeePhone] = useState("");
  const [attendeeEmail, setAttendeeEmail] = useState("");
  const [attendeeNotes, setAttendeeNotes] = useState("");
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [intakeErrors, setIntakeErrors] = useState<Record<string, string>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<{
    ticketId: string;
    eventId: string;
    sessionId: string;
    slotId: string;
    displayTime: string;
    date: string;
    attendeeName: string;
    alreadyBooked?: boolean;
  } | null>(null);

  // Client-side idempotency key generated once per booking session
  const idempotencyKeyRef = useRef<string>("");
  useEffect(() => {
    idempotencyKeyRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `idemp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  }, []);

  // Ensure Firebase Auth session exists for client mutations
  useEffect(() => {
    try {
      const { auth } = getFirebaseClient();
      const unsubscribe = onAuthStateChanged(auth, async (u) => {
        if (!u) {
          try {
            await signInAnonymously(auth);
          } catch (err) {
            console.error("Anonymous auth initialization failed:", err);
          }
        } else {
          if (u.displayName && !attendeeName) {
            setAttendeeName(u.displayName);
          }
          if (u.email && !attendeeEmail) {
            setAttendeeEmail(u.email);
          }
        }
      });
      return () => unsubscribe();
    } catch {
      // In SSR or test environments, client auth initialization might be mocked or absent
    }
  }, [attendeeName, attendeeEmail]);

  // If selected date changes, reset selected slot and error
  const handleDateSelect = (dateId: string) => {
    if (dateId === selectedDateId) return;
    setSelectedDateId(dateId);
    setSelectedSlot(null);
    setSubmitError(null);
    setConfirmedBooking(null);
  };

  const handleSlotSelect = (slot: AppointmentSlot) => {
    if (slot.status !== "AVAILABLE") return;
    setSelectedSlot(slot);
    setSubmitError(null);
    if (selectedDateId && onSlotSelected) {
      onSlotSelected({ dateId: selectedDateId, slot });
    }
  };

  // Month navigation guards
  const isCurrentMonthView = viewYear === localTime.year && viewMonth === localTime.month;
  const canGoPrevious = !isCurrentMonthView && (viewYear > localTime.year || viewMonth > localTime.month);

  const handlePreviousMonth = () => {
    if (!canGoPrevious) return;
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  // Build calendar matrix for displayed month
  const calendarDays = useMemo(() => {
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const firstDay = new Date(Date.UTC(viewYear, viewMonth - 1, 1, 12, 0, 0));
    const startingDayOfWeek = firstDay.getUTCDay();

    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0, 12, 0, 0)).getUTCDate();

    const days: Array<{
      dateId: string;
      dayNum: number;
      isToday: boolean;
      eligibility: ReturnType<typeof isDateEligible>;
    }> = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateId = `${viewYear}-${pad(viewMonth)}-${pad(day)}`;
      const isToday = dateId === localTime.dateId;
      const eligibility = isDateEligible(dateId, schedule, defaultApptConfig, now);
      days.push({
        dateId,
        dayNum: day,
        isToday,
        eligibility,
      });
    }

    return {
      startingDayOfWeek,
      days,
    };
  }, [viewYear, viewMonth, localTime.dateId, schedule, defaultApptConfig, now]);

  // Compute slots for currently selected date
  const selectedDateSlotsResult = useMemo(() => {
    if (!selectedDateId) return null;
    return getSlotsForDate(selectedDateId, schedule, defaultApptConfig, now, attendeeTimezone);
  }, [selectedDateId, schedule, defaultApptConfig, now, attendeeTimezone]);

  // Derived timezone comparison details for selected slot
  const slotTimezoneDetails = useMemo(() => {
    if (!selectedDateId || !selectedSlot) return null;
    return getSlotTimezoneDetails(
      selectedDateId,
      selectedSlot.startTime,
      selectedSlot.endTime,
      timezone,
      attendeeTimezone
    );
  }, [selectedDateId, selectedSlot, timezone, attendeeTimezone]);

  // Derived timezone comparison details for confirmed booking
  const confirmedTimezoneDetails = useMemo(() => {
    if (!confirmedBooking) return null;
    const slotId = confirmedBooking.slotId;
    const startTime = `${slotId.slice(0, 2)}:${slotId.slice(2, 4)}`;
    const sMin = Number(slotId.slice(0, 2)) * 60 + Number(slotId.slice(2, 4));
    const duration = defaultApptConfig?.slotDurationMins || 30;
    const eMin = sMin + duration;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const endTime = `${pad(Math.floor(eMin / 60))}:${pad(eMin % 60)}`;
    return getSlotTimezoneDetails(
      confirmedBooking.date,
      startTime,
      endTime,
      timezone,
      attendeeTimezone
    );
  }, [confirmedBooking, defaultApptConfig, timezone, attendeeTimezone]);

  // Form submission handler: Atomically reserves slot via tRPC
  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDateId || !selectedSlot) return;

    if (!attendeeName.trim()) {
      setSubmitError("Please enter your name to book this appointment.");
      return;
    }

    // Validate intake questionnaire
    const isSchemaMalformed = intakeSchema !== undefined && !Array.isArray(intakeSchema);
    if (isSchemaMalformed) {
      setSubmitError("Event intake configuration is malformed. Please reload the page.");
      return;
    }
    const questions = Array.isArray(intakeSchema) ? intakeSchema : [];
    const validation = validateAttendeeIntake(questions, intakeAnswers);
    if (!validation.isValid) {
      setIntakeErrors(validation.errors);
      return;
    }
    setIntakeErrors({});

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await trpc.tickets.bookAppointment.mutate({
        eventId,
        dateId: selectedDateId,
        slotId: selectedSlot.slotId,
        name: attendeeName.trim(),
        phone: attendeePhone.trim() || undefined,
        email: attendeeEmail.trim() || undefined,
        notes: attendeeNotes.trim() || undefined,
        intakeResponses: validation.formattedResponses.length > 0 ? validation.formattedResponses : undefined,
        idempotencyKey: idempotencyKeyRef.current || undefined,
      });

      setConfirmedBooking(result);
      if (onBookingConfirmed) {
        onBookingConfirmed(result);
      }
    } catch (err: unknown) {
      console.error("Appointment booking error:", err);
      const msg = err instanceof Error ? err.message : "Failed to book appointment. Please try again.";
      setSubmitError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset to book another appointment
  const handleResetBooking = () => {
    setSelectedSlot(null);
    setConfirmedBooking(null);
    setSubmitError(null);
    idempotencyKeyRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `idemp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  };

  return (
    <div
      aria-label="Appointment Date and Time Slot Picker"
      className="flex flex-col gap-6 w-full max-w-xl mx-auto"
    >
      {/* Step Header */}
      <div className="flex flex-col gap-1.5">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 self-start">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>
            {confirmedBooking
              ? "Appointment Confirmed"
              : selectedSlot
              ? "Step 2: Attendee Details & Confirmation"
              : "Step 1: Select Date & Time"}
          </span>
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
          {confirmedBooking
            ? "Your Appointment is Confirmed"
            : selectedSlot
            ? "Complete Your Reservation"
            : "Choose an Appointment Slot"}
        </h2>
        <div className="flex flex-col gap-0.5 text-xs sm:text-sm text-slate-400">
          <p>
            Showing times in event timezone: <strong className="text-cyan-400 font-mono">{timezone}</strong> ({getFriendlyTimezoneName(timezone, now)})
          </p>
          {isDifferentTimezone && (
            <p className="text-indigo-300 text-xs flex items-center gap-1.5 mt-0.5">
              <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Your device is in <strong className="text-indigo-200">{getFriendlyTimezoneName(attendeeTimezone, now)}</strong> ({attendeeTimezone})</span>
            </p>
          )}
        </div>
      </div>

      {/* Confirmation State (Phase 8.2 Server-Confirmed Success View) */}
      {confirmedBooking ? (
        <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-emerald-950/40 via-[#131127] to-cyan-950/40 border border-emerald-500/40 shadow-2xl backdrop-blur-xl flex flex-col gap-6 animate-in fade-in zoom-in-95 duration-300">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(16,185,129,0.25)]">
              <CheckCircle2 className="w-8 h-8 text-emerald-400" />
            </div>
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Confirmed Reservation
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-white mt-1">
                {eventTitle}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Reference: <span className="font-mono text-cyan-300 font-bold select-all">#{confirmedBooking.ticketId.slice(0, 8).toUpperCase()}</span>
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col gap-3">
            <div className="flex items-center gap-3 text-sm text-slate-200">
              <CalendarIcon className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{formatDateDisplay(confirmedBooking.date)}</span>
            </div>
            <div className="flex flex-col gap-1.5 text-sm text-slate-200">
              <div className="flex items-center gap-3">
                <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>
                  <strong>Event Time:</strong> {confirmedBooking.displayTime} · <span className="font-mono text-cyan-300">{timezone}</span> ({getFriendlyTimezoneName(timezone, now)})
                </span>
              </div>
              {confirmedTimezoneDetails?.isDifferentTz && (
                <div className="flex items-start gap-2.5 text-xs text-indigo-200 pl-7 pt-1.5 border-t border-white/5">
                  <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <span><strong>Your Local Time:</strong> {confirmedTimezoneDetails.localSummary}</span>
                    {confirmedTimezoneDetails.crossesDateBoundary && (
                      <p className="text-[11px] text-amber-300 mt-0.5">
                        Venue date is {formatDateDisplay(confirmedBooking.date)}. Corresponds to {confirmedTimezoneDetails.dateBoundaryLabel} in your local timezone.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-200">
              <User className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>{confirmedBooking.attendeeName}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 leading-relaxed">
            Your appointment has been securely recorded on the server. Please arrive at the venue a few minutes before your scheduled slot.
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Link
              href={`/ticket/${eventId}/${confirmedBooking.ticketId}`}
              className="flex-1 min-h-[48px] px-4 py-3 rounded-xl font-bold text-white text-xs sm:text-sm bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-lg shadow-cyan-950/30 flex items-center justify-center gap-2 active:scale-95"
            >
              <Ticket className="w-4 h-4" />
              <span>View Appointment Ticket</span>
            </Link>

            <Link
              href="/activity"
              className="flex-1 min-h-[48px] px-4 py-3 rounded-xl font-semibold text-slate-200 text-xs sm:text-sm bg-white/5 hover:bg-white/10 border border-white/10 transition-all flex items-center justify-center gap-2 active:scale-95"
            >
              <Compass className="w-4 h-4" />
              <span>My Activity</span>
            </Link>
          </div>

          <button
            type="button"
            onClick={handleResetBooking}
            className="text-xs text-slate-400 hover:text-white transition-colors underline underline-offset-4 self-center py-1"
          >
            Book another appointment
          </button>
        </div>
      ) : (
        <>
          {/* 1. Datepicker Calendar Card */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#131127]/90 border border-white/10 shadow-2xl backdrop-blur-xl flex flex-col gap-4">
            {/* Month Navigation */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-base sm:text-lg text-white">
                  {MONTH_NAMES[viewMonth - 1]} {viewYear}
                </h3>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePreviousMonth}
                  disabled={!canGoPrevious}
                  aria-label="Previous month"
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-all flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Next month"
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-slate-300 transition-all flex items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Weekday Column Headers */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="text-[11px] font-bold text-slate-400 py-1 uppercase tracking-wider">
                  {wd}
                </div>
              ))}
            </div>

            {/* Day Cells Grid */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${viewYear}-${viewMonth}`}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={QF_FAST}
                className="grid grid-cols-7 gap-1"
              >
                {Array.from({ length: calendarDays.startingDayOfWeek }).map((_, i) => (
                  <div key={`empty-${i}`} className="min-h-[44px] min-w-[44px]" />
                ))}

                {calendarDays.days.map(({ dateId, dayNum, isToday, eligibility }) => {
                  const isSelected = selectedDateId === dateId;
                  const isEligible = eligibility.eligible;

                  return (
                    <button
                      key={dateId}
                      type="button"
                      disabled={!isEligible}
                      onClick={() => handleDateSelect(dateId)}
                      aria-label={`${formatDateDisplay(dateId)}${isToday ? " (Today)" : ""}${!isEligible ? ` - ${eligibility.reason}` : ""}`}
                      aria-pressed={isSelected}
                      className={`min-h-[44px] min-w-[44px] p-1 rounded-xl text-sm font-semibold transition-all relative flex flex-col items-center justify-center ${
                        isSelected
                          ? "bg-cyan-500 text-cyan-950 font-extrabold shadow-[0_0_12px_rgba(6,182,212,0.5)] z-10 scale-105"
                          : isEligible
                          ? "text-white bg-white/5 hover:bg-cyan-500/15 hover:border-cyan-500/40 border border-white/5 active:scale-95"
                          : "text-slate-600 bg-transparent opacity-40 cursor-not-allowed"
                      }`}
                    >
                      <span>{dayNum}</span>
                      {isToday && (
                        <span
                          className={`w-1 h-1 rounded-full absolute bottom-1.5 ${
                            isSelected ? "bg-cyan-950" : "bg-cyan-400"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>

            {/* Calendar Legend / Info */}
            <div className="pt-3 border-t border-white/5 flex flex-wrap items-center justify-between text-[11px] text-slate-400 gap-2">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />
                  <span>Selected</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-white/20" />
                  <span>Available</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-700" />
                  <span>Unavailable</span>
                </div>
              </div>

              {schedule?.type === "ONE_TIME" && (
                <span className="text-cyan-300 font-medium">One-Time Event</span>
              )}
            </div>
          </div>

          {/* 2. Time Slots Section */}
          <AnimatePresence mode="wait">
            {selectedDateId && (
              <motion.div
                key={`slots-${selectedDateId}`}
                variants={tabPanelVariants}
                initial={prefersReducedMotion ? false : "hidden"}
                animate="visible"
                exit={prefersReducedMotion ? undefined : "exit"}
                className="p-4 sm:p-5 rounded-3xl bg-[#131127]/90 border border-white/10 shadow-2xl backdrop-blur-xl flex flex-col gap-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-cyan-400 shrink-0" />
                    <div>
                      <h3 className="font-bold text-base sm:text-lg text-white">
                        Available Slots
                      </h3>
                      <p className="text-xs text-slate-400">
                        {formatDateDisplay(selectedDateId)}
                      </p>
                    </div>
                  </div>

                  {defaultApptConfig?.slotDurationMins && (
                    <span className="text-xs text-slate-400 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 self-start sm:self-auto">
                      {defaultApptConfig.slotDurationMins} min slots
                    </span>
                  )}
                </div>

                {selectedDateSlotsResult ? (
                  !selectedDateSlotsResult.hasConfiguredSlots ? (
                    <div className="p-6 rounded-2xl bg-white/[0.02] border border-dashed border-white/10 text-center flex flex-col items-center justify-center gap-2">
                      <AlertCircle className="w-8 h-8 text-slate-500 mb-1" />
                      <p className="text-sm font-semibold text-slate-300">
                        No Available Slots
                      </p>
                      <p className="text-xs text-slate-400 max-w-sm">
                        {selectedDateSlotsResult.message || "There are no appointment slots configured for this date."}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {selectedDateSlotsResult.slots.map((slot) => {
                        const isSelected = selectedSlot?.slotId === slot.slotId;
                        const isAvailable = slot.status === "AVAILABLE";
                        const isPast = slot.status === "PAST";

                        return (
                          <motion.button
                            key={slot.slotId}
                            type="button"
                            disabled={!isAvailable}
                            whileTap={isAvailable && !prefersReducedMotion ? TAP_SCALE : undefined}
                            onClick={() => handleSlotSelect(slot)}
                            aria-label={`${slot.displayTime} - ${slot.status}`}
                            aria-pressed={isSelected}
                            className={`min-h-[48px] p-3 rounded-2xl border text-xs sm:text-sm font-semibold transition-all flex flex-col items-center justify-center gap-0.5 relative ${
                              isSelected
                                ? "bg-cyan-500/20 text-cyan-200 border-cyan-400 ring-2 ring-cyan-400 shadow-md shadow-cyan-500/20"
                                : isAvailable
                                ? "bg-[#131127] text-white border-white/10 hover:border-cyan-500/40 hover:bg-cyan-500/10 cursor-pointer"
                                : "bg-white/[0.02] text-slate-600 border-white/5 cursor-not-allowed line-through"
                            }`}
                          >
                            <span className="font-mono">{slot.displayTime}</span>
                            {slot.localDisplayTime && isAvailable && (
                              <span className="text-[10px] text-indigo-300 font-normal">
                                {slot.crossesDateBoundary ? `${slot.localDateDisplayShort} · ${slot.localDisplayTime}` : `${slot.localDisplayTime} local`}
                              </span>
                            )}
                            {isPast && (
                              <span className="text-[10px] text-slate-500 no-underline">
                                Passed
                              </span>
                            )}
                          </motion.button>
                        );
                      })}
                    </div>
                  )
                ) : null}
              </motion.div>
            )}
          </AnimatePresence>

          {/* 3. Attendee Intake Form & Booking Action (Phase 8.2) */}
          {selectedDateId && selectedSlot && (
            <form
              onSubmit={handleBookingSubmit}
              className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-cyan-950/40 via-[#131127] to-indigo-950/40 border border-cyan-500/40 shadow-xl flex flex-col gap-5 animate-in fade-in slide-in-from-bottom-3 duration-300"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5 text-cyan-400" />
                </div>
                <div className="flex-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400">
                    Selected Time Slot
                  </span>
                  <div className="flex flex-col gap-1 mt-1">
                    <div className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{selectedSlot.displayTime}</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-white/10 text-cyan-300 font-mono">
                        {timezone}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      Venue Date: <strong className="text-white">{formatDateDisplay(selectedDateId)}</strong> ({getFriendlyTimezoneName(timezone, now)})
                    </p>
                    {slotTimezoneDetails?.isDifferentTz && (
                      <div className="mt-2 p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-200 flex items-start gap-2">
                        <Globe className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                        <div>
                          <div>
                            <span className="font-bold text-white">Your Local Time: </span>
                            <span>{slotTimezoneDetails.localSummary}</span>
                          </div>
                          {slotTimezoneDetails.crossesDateBoundary && (
                            <p className="text-[11px] text-amber-300 mt-1 font-medium">
                              ⚠️ Note: The event takes place on <strong>{slotTimezoneDetails.eventDateDisplay}</strong> at the venue ({slotTimezoneDetails.eventTzName}).
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Attendee Input Fields */}
              <div className="flex flex-col gap-3.5 pt-2 border-t border-white/10">
                <div>
                  <label htmlFor="attendee-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Your Name <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="attendee-name"
                      type="text"
                      required
                      value={attendeeName}
                      onChange={(e) => setAttendeeName(e.target.value)}
                      placeholder="Jane Doe"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="attendee-phone" className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Phone Number <span className="text-slate-500 text-[10px]">(optional)</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="attendee-phone"
                        type="tel"
                        value={attendeePhone}
                        onChange={(e) => setAttendeePhone(e.target.value)}
                        placeholder="+1 (555) 000-0000"
                        className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="attendee-email" className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Email Address <span className="text-slate-500 text-[10px]">(optional)</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="attendee-email"
                        type="email"
                        value={attendeeEmail}
                        onChange={(e) => setAttendeeEmail(e.target.value)}
                        placeholder="jane@example.com"
                        className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition-all"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="attendee-notes" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Visit Notes or Reason <span className="text-slate-500 text-[10px]">(optional)</span>
                  </label>
                  <div className="relative">
                    <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
                    <textarea
                      id="attendee-notes"
                      rows={2}
                      value={attendeeNotes}
                      onChange={(e) => setAttendeeNotes(e.target.value)}
                      placeholder="e.g. Routine consultation, advising question"
                      className="w-full pl-10 pr-4 py-2 bg-black/40 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition-all resize-none"
                    />
                  </div>
                </div>

                {intakeSchema !== undefined && !Array.isArray(intakeSchema) && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <p>Event intake configuration is malformed. Please reload the page.</p>
                  </div>
                )}

                <IntakeQuestionnaire
                  questions={Array.isArray(intakeSchema) ? intakeSchema : []}
                  answers={intakeAnswers}
                  errors={intakeErrors}
                  onChange={(qId, val) => {
                    setIntakeAnswers((prev) => ({ ...prev, [qId]: val }));
                    setIntakeErrors((prev) => {
                      if (!prev[qId]) return prev;
                      const next = { ...prev };
                      delete next[qId];
                      return next;
                    });
                  }}
                  disabled={isSubmitting || (intakeSchema !== undefined && !Array.isArray(intakeSchema))}
                />
              </div>

              {/* Submit Error Banner */}
              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p>{submitError}</p>
                </div>
              )}

              {/* Action Button */}
              <button
                type="submit"
                disabled={isSubmitting || (intakeSchema !== undefined && !Array.isArray(intakeSchema))}
                className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-bold text-white text-sm bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 disabled:pointer-events-none transition-all shadow-lg shadow-cyan-950/30 flex items-center justify-center gap-2 active:scale-95"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>Reserving Slot...</span>
                  </>
                ) : (
                  <>
                    <span>Confirm Reservation</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
