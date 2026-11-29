"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  getCompatibleTelemetrySamples,
  parseServiceTelemetry,
  TFJS_MIN_OBSERVATIONS,
  type ServiceTelemetryData,
  type WaitTimePrediction,
} from "../../../ml/features";
import { predictAdaptiveWaitTime, predictWaitSynchronously } from "../../../ml/predictor";
import { 
  ChevronLeft, 
  Loader2, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  SkipForward, 
  UserX, 
  Users, 
  Radio, 
  Clock, 
  MapPin, 
  Building2,
  RotateCcw,
  User,
  Calendar,
  Globe,
  ArrowRight,
  ClipboardList,
  Pause,
  Volume2,
  VolumeX,
  Sliders,
  Star,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";
import { TicketStatusAlert } from "./TicketStatusAlert";
import { NotificationPreferences } from "@/components/notifications/NotificationPreferences";
import { getTicketTimezoneDetails } from "@/lib/appointments/schedule";
import type { IntakeResponseSnapshot } from "@/lib/events/intake";

export interface TicketData {
  id: string;
  type?: string;
  status: "WAITING" | "NEXT" | "CALLED" | "COMPLETED" | "SKIPPED" | "NO_SHOW" | "CANCELLED" | "BOOKED" | "CHECKED_IN" | "RESCHEDULED" | string;
  sessionId?: string;
  queueData?: {
    tokenSequence: number;
    displayToken: string;
  };
  apptData?: {
    slotId: string;
    startTime: string;
    endTime: string;
    displayTime: string;
    date: string;
    timezone: string;
  };
  attendee?: {
    userId: string;
    name: string;
    phone?: string | null;
  };
  intakeResponses?: IntakeResponseSnapshot[];
  createdAt?: string | { toDate?: () => Date } | null;
  calledAt?: string | { toDate?: () => Date } | null;
  checkedInAt?: string | { toDate?: () => Date } | null;
  completedAt?: string | { toDate?: () => Date } | null;
  noShowAt?: string | { toDate?: () => Date } | null;
  cancelledAt?: string | { toDate?: () => Date } | null;
  resolvedAt?: string | { toDate?: () => Date } | null;
  rescheduledFromTicketId?: string | null;
  rescheduledToTicketId?: string | null;
}

export interface SessionData {
  id?: string;
  status?: "ACTIVE" | "PAUSED" | "ENDED" | string;
  queueState?: {
    nextSequence?: number;
    currentlyServingSequence?: number;
    activeWaitingCount?: number;
    activeServiceStartedAtMs?: number | null;
  };
  effectiveQueueConfig?: {
    tokenPrefix?: string;
    startingSequence?: number;
    defaultServiceTimeMins?: number;
  };
}

export interface EventSummaryData {
  id: string;
  title: string;
  hostDisplayName: string;
  category?: string;
  location?: {
    placeName?: string;
    address?: string;
    lat?: number;
    lng?: number;
  } | null;
  status?: string;
  schedule?: {
    timezone?: string;
  };
  defaultQueueConfig?: {
    defaultServiceTimeMins?: number;
    tokenPrefix?: string;
  };
}

export interface TicketViewProps {
  eventId: string;
  ticketId: string;
  ticket: TicketData | null;
  session: SessionData | null;
  event: EventSummaryData | null;
  peopleAhead: number | null;
  serviceTelemetry?: ServiceTelemetryData | null;
  eventTimezone?: string | null;
  waitPredictionOverride?: WaitTimePrediction | null;
  loading: boolean;
  error: string | null;
  cancelling?: boolean;
  cancelError?: string | null;
  onCancelTicket?: () => Promise<void>;
  onRetry?: () => void;
  // Alert & Notification Props (Tasks 10.1 & 10.2)
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  vibrationEnabled?: boolean;
  onToggleVibration?: () => void;
  onDismissAlert?: () => void;
  isAlertDismissed?: boolean;
  activeAlertType?: "NONE" | "CLOSER" | "NEXT" | "CALLED";
}

export function formatTimestamp(ts: unknown): string | null {
  if (!ts) return null;
  try {
    if (typeof ts === "object" && ts !== null && "toDate" in ts && typeof (ts as { toDate: () => Date }).toDate === "function") {
      return (ts as { toDate: () => Date }).toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (typeof ts === "string") {
      const d = new Date(ts);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      }
    }
  } catch {
    // Ignore date parsing errors
  }
  return null;
}

export function TicketView({
  eventId,
  ticket,
  session,
  event,
  peopleAhead,
  serviceTelemetry = null,
  eventTimezone = null,
  waitPredictionOverride = null,
  loading,
  error,
  cancelling = false,
  cancelError = null,
  onCancelTicket,
  onRetry,
  soundEnabled = true,
  onToggleSound,
  vibrationEnabled = true,
  onToggleVibration,
  onDismissAlert,
  isAlertDismissed = false,
  activeAlertType,
}: TicketViewProps) {
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showPreferencesModal, setShowPreferencesModal] = useState(false);

  // Authoritative status resolution
  const isAppointment = ticket?.type === "APPOINTMENT";
  const isLiveQueue = !isAppointment;
  const apptTimezoneDetails =
    isAppointment && ticket?.apptData ? getTicketTimezoneDetails(ticket.apptData) : null;
  const status = ticket?.status;
  const isWaiting = !isAppointment && status === "WAITING";
  const isNext = !isAppointment && status === "NEXT";
  const isCalled = !isAppointment && status === "CALLED";
  const isCompleted = status === "COMPLETED";
  const isSkipped = status === "SKIPPED";
  const isNoShow = status === "NO_SHOW";
  const isCancelled = status === "CANCELLED";
  const isRescheduled = status === "RESCHEDULED";
  const isTerminal = isCompleted || isSkipped || isNoShow || isCancelled || isRescheduled;

  // Currently Serving derived token
  const currentlyServingSeq = session?.queueState?.currentlyServingSequence ?? 0;
  const prefix = session?.effectiveQueueConfig?.tokenPrefix || event?.defaultQueueConfig?.tokenPrefix || "A";
  const nowServingToken = currentlyServingSeq > 0 ? `${prefix}${currentlyServingSeq}` : null;

  // Estimated wait time derivation (Tier 1 configured -> Tier 2 statistical -> Tier 3 gated TFJS)
  const serviceTimeMins =
    session?.effectiveQueueConfig?.defaultServiceTimeMins ??
    event?.defaultQueueConfig?.defaultServiceTimeMins ??
    null;

  const resolvedTimezone = eventTimezone ?? event?.schedule?.timezone ?? "UTC";
  const currentlyServingSeqForPredict = session?.queueState?.currentlyServingSequence ?? 0;
  const activeWaitingCountForPredict =
    typeof session?.queueState?.activeWaitingCount === "number"
      ? session.queueState.activeWaitingCount
      : null;
  const activeServiceStartedAtMsForPredict =
    typeof session?.queueState?.activeServiceStartedAtMs === "number"
      ? session.queueState.activeServiceStartedAtMs
      : null;

  const syncPrediction = predictWaitSynchronously({
    eventId,
    ticketStatus: isAppointment ? "APPOINTMENT" : (status || "UNKNOWN"),
    peopleAhead: typeof peopleAhead === "number" ? peopleAhead : null,
    currentlyServingSequence: currentlyServingSeqForPredict,
    activeWaitingCount: activeWaitingCountForPredict,
    activeServiceStartedAtMs: activeServiceStartedAtMsForPredict,
    configuredServiceTimeMins: serviceTimeMins,
    timezone: resolvedTimezone,
    telemetry: serviceTelemetry,
  });

  const parsedTelemetryForKey = serviceTelemetry ? parseServiceTelemetry(serviceTelemetry) : null;
  const compatibleSampleCount = parsedTelemetryForKey
    ? getCompatibleTelemetrySamples(parsedTelemetryForKey).length
    : 0;
  const mlEligibilityKey =
    !waitPredictionOverride &&
    !isAppointment &&
    isWaiting &&
    typeof peopleAhead === "number" &&
    typeof activeWaitingCountForPredict === "number" &&
    compatibleSampleCount >= TFJS_MIN_OBSERVATIONS
      ? `${eventId}|p=${peopleAhead}|w=${activeWaitingCountForPredict}|s=${currentlyServingSeqForPredict}|a=${activeServiceStartedAtMsForPredict ?? ""}|n=${compatibleSampleCount}|t=${serviceTelemetry?.totalValidServiceMins ?? 0}|c=${serviceTimeMins ?? ""}`
      : null;

  const [mlPredictionState, setMlPredictionState] = useState<{
    key: string;
    prediction: WaitTimePrediction;
  } | null>(null);

  useEffect(() => {
    if (!mlEligibilityKey) return;
    let cancelled = false;
    void predictAdaptiveWaitTime({
      eventId,
      ticketStatus: "WAITING",
      peopleAhead: typeof peopleAhead === "number" ? peopleAhead : null,
      currentlyServingSequence: currentlyServingSeqForPredict,
      activeWaitingCount: activeWaitingCountForPredict,
      activeServiceStartedAtMs: activeServiceStartedAtMsForPredict,
      configuredServiceTimeMins: serviceTimeMins,
      timezone: resolvedTimezone,
      telemetry: serviceTelemetry,
    })
      .then((prediction) => {
        if (!cancelled) {
          setMlPredictionState({ key: mlEligibilityKey, prediction });
        }
      })
      .catch(() => {
        // Ignore prediction error cleanly; syncPrediction remains active
      });
    return () => {
      cancelled = true;
    };
  }, [
    mlEligibilityKey,
    eventId,
    peopleAhead,
    currentlyServingSeqForPredict,
    activeWaitingCountForPredict,
    activeServiceStartedAtMsForPredict,
    serviceTimeMins,
    resolvedTimezone,
    serviceTelemetry,
  ]);

  const effectivePrediction =
    waitPredictionOverride ??
    (mlEligibilityKey && mlPredictionState?.key === mlEligibilityKey
      ? mlPredictionState.prediction
      : syncPrediction);

  const estimatedWaitText = effectivePrediction.displayText;

  // Resolved timestamp formatting
  const resolvedTimeStr = formatTimestamp(ticket?.resolvedAt);

  // Loading Skeleton State
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 overflow-x-hidden flex flex-col justify-between">
        <div className="max-w-md mx-auto w-full px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <div className="h-5 w-24 bg-white/5 rounded-md animate-pulse" />
            <QueueFlowLogo variant="icon" size="sm" />
          </div>

          {/* Ticket Card Skeleton */}
          <div className="bg-[#131127]/80 border border-white/10 rounded-3xl p-6 sm:p-8 flex flex-col items-center gap-4 animate-pulse">
            <div className="h-4 w-32 bg-white/5 rounded-md" />
            <div className="h-20 w-44 bg-white/10 rounded-2xl my-2" />
            <div className="h-7 w-28 bg-white/5 rounded-full" />
            <div className="w-full grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-white/5">
              <div className="h-14 bg-white/5 rounded-xl" />
              <div className="h-14 bg-white/5 rounded-xl" />
              <div className="h-14 bg-white/5 rounded-xl" />
            </div>
          </div>

          {/* Event Card Skeleton */}
          <div className="bg-[#131127]/40 border border-white/5 rounded-2xl p-5 space-y-3 animate-pulse">
            <div className="h-5 w-3/4 bg-white/5 rounded-md" />
            <div className="h-4 w-1/2 bg-white/5 rounded-md" />
          </div>
        </div>
        <BottomNav />
      </div>
    );
  }

  // Error / Missing Ticket State
  if (error || !ticket) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 overflow-x-hidden flex flex-col justify-between">
        <div className="max-w-md mx-auto w-full px-4 sm:px-6 py-10 flex flex-col items-center text-center gap-6">
          <div className="w-full flex items-center justify-between mb-4">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors py-2"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back Home</span>
            </Link>
            <QueueFlowLogo variant="icon" size="sm" />
          </div>

          <div className="w-full bg-[#131127]/80 backdrop-blur-xl border border-rose-500/20 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mb-4">
              <AlertTriangle className="w-7 h-7 text-rose-400" />
            </div>
            <h2 className="text-lg font-bold text-white mb-2">
              {error === "Not authorized to view this ticket." ? "Access Restricted" : "Ticket Not Found"}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-xs mb-6 leading-relaxed">
              {error || "We couldn't retrieve the details for this ticket. It may have expired or belong to another session."}
            </p>

            <div className="flex flex-col sm:flex-row gap-3 w-full">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-white/10 hover:bg-white/15 text-white font-semibold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Try Again</span>
                </button>
              )}
              <Link
                href="/events"
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center shadow-lg shadow-cyan-950/40"
              >
                Browse Events
              </Link>
            </div>
          </div>
        </div>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30 selection:text-cyan-200 overflow-x-hidden flex flex-col justify-between">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className={`absolute -top-36 left-1/2 -translate-x-1/2 w-[550px] h-[380px] rounded-full blur-[130px] transition-colors duration-700 ${
          isCalled ? "bg-emerald-500/15" : isNext ? "bg-cyan-500/20" : "bg-cyan-500/10"
        }`} />
        <div className="absolute top-1/3 -left-36 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[130px]" />
      </div>

      {/* Main Content Area */}
      <main className="relative z-10 max-w-md mx-auto w-full px-4 sm:px-6 py-5 sm:py-8 flex flex-col gap-5 sm:gap-6 pb-28 md:pb-12">
        {/* Navigation Bar */}
        <header className="flex items-center justify-between">
          <Link
            href={`/events/${eventId}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-white transition-colors min-h-[44px] py-2"
            aria-label="Back to Event Details"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
            <span>Event Details</span>
          </Link>

          <div className="flex items-center gap-2.5">
            {isLiveQueue && !isTerminal && (
              <button
                type="button"
                onClick={() => setShowPreferencesModal(true)}
                aria-label="Alert settings"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-colors"
                title="Alert & notification settings"
              >
                <Sliders className="w-3 h-3 text-cyan-400" />
                <span className="hidden xs:inline">Alerts</span>
              </button>
            )}
            {isLiveQueue && !isTerminal && onToggleSound && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? "Mute alert audio" : "Unmute alert audio"}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-all border ${
                  soundEnabled
                    ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/20 hover:bg-cyan-500/20"
                    : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                }`}
                title={soundEnabled ? "Audio alerts enabled" : "Audio alerts muted"}
              >
                {soundEnabled ? (
                  <>
                    <Volume2 className="w-3 h-3 text-cyan-400" />
                    <span>Sound On</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3 h-3 text-slate-400" />
                    <span>Muted</span>
                  </>
                )}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              <span>Live Sync</span>
            </span>
            <QueueFlowLogo variant="icon" size="sm" />
          </div>
        </header>

        {/* Progressive Alert Banners (Tasks 10.1 & 10.2) */}
        {!isAlertDismissed && (
          <>
            {(activeAlertType === "CALLED" || (!activeAlertType && isCalled)) && (
              <TicketStatusAlert
                status="CALLED"
                displayToken={ticket?.queueData?.displayToken}
                calledAt={ticket?.calledAt}
                soundEnabled={soundEnabled}
                onToggleSound={onToggleSound || (() => {})}
                onOpenPreferences={() => setShowPreferencesModal(true)}
                onDismiss={onDismissAlert || (() => {})}
              />
            )}

            {(activeAlertType === "NEXT" || (!activeAlertType && isNext)) && (
              <TicketStatusAlert
                status="NEXT"
                displayToken={ticket?.queueData?.displayToken}
                calledAt={ticket?.calledAt}
                soundEnabled={soundEnabled}
                onToggleSound={onToggleSound || (() => {})}
                onOpenPreferences={() => setShowPreferencesModal(true)}
                onDismiss={onDismissAlert || (() => {})}
              />
            )}

            {activeAlertType === "CLOSER" && (
              <TicketStatusAlert
                status="CLOSER"
                peopleAhead={peopleAhead}
                displayToken={ticket?.queueData?.displayToken}
                calledAt={ticket?.calledAt}
                soundEnabled={soundEnabled}
                onToggleSound={onToggleSound || (() => {})}
                onOpenPreferences={() => setShowPreferencesModal(true)}
                onDismiss={onDismissAlert || (() => {})}
              />
            )}
          </>
        )}

        {/* Session PAUSED Alert Banner */}
        {isLiveQueue && (isWaiting || isNext) && session?.status === "PAUSED" && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            role="status"
            aria-live="polite"
            data-testid="ticket-session-paused-banner"
            className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 shadow-lg shadow-amber-950/20 text-left flex items-start gap-3.5"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
              <Pause className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Queue Temporarily Paused
              </div>
              <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                The host has temporarily paused ticket calling. Your place in line is preserved, and ticket calling will resume shortly.
              </p>
            </div>
          </motion.div>
        )}

        {/* Session ENDED Alert Banner */}
        {isLiveQueue && (isWaiting || isNext) && session?.status === "ENDED" && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            role="status"
            aria-live="polite"
            data-testid="ticket-session-ended-banner"
            className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 shadow-lg shadow-rose-950/20 text-left flex items-start gap-3.5"
          >
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-rose-300">
                Queue Ended for Today
              </div>
              <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                Today&apos;s queue session has ended. Calling for today has closed.
              </p>
            </div>
          </motion.div>
        )}

        {/* Session SCHEDULED Alert Banner */}
        {isLiveQueue && (isWaiting || isNext) && (session?.status === "SCHEDULED" || !session) && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            role="status"
            aria-live="polite"
            data-testid="ticket-session-scheduled-banner"
            className="p-4 rounded-2xl bg-slate-800/80 border border-white/10 shadow-lg text-left flex items-start gap-3.5"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-700/50 text-slate-300 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Queue Opening Soon
              </div>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                The host has not opened calling for this session yet. Your ticket is registered and you will be called once the queue begins.
              </p>
            </div>
          </motion.div>
        )}

        {/* Core Ticket Hero Card */}
        <article
          aria-label="Your Digital Queue Ticket"
          className="relative bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl text-center overflow-hidden flex flex-col items-center"
        >
          {/* Subtle ambient card backdrop */}
          <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] to-transparent pointer-events-none" />

          {/* Eyebrow State Heading */}
          <span className="text-[11px] font-bold tracking-widest text-slate-400 uppercase mb-2">
            {isAppointment ? (
              status === "CHECKED_IN" ? "You've checked in" :
              status === "COMPLETED" ? "Appointment completed" :
              status === "NO_SHOW" ? "Marked as no-show" :
              status === "CANCELLED" ? "Appointment cancelled" :
              status === "RESCHEDULED" ? "Appointment rescheduled" :
              "Your appointment is booked"
            ) :
             isCalled ? "Now Calling" :
             isNext ? "Up Next" :
             isWaiting ? "Your Queue Token" :
             isCompleted ? "Service Completed" :
             isSkipped ? "Ticket Skipped" :
             isNoShow ? "Missed Call" :
             "Cancelled Ticket"}
          </span>

          {/* Massive, Highly Legible Token / Slot Time (Visible from a distance) */}
          <div
            data-testid="ticket-token-display"
            className={`text-4xl sm:text-6xl font-black tracking-tight my-4 select-all ${
              isAppointment
                ? (isCancelled || isRescheduled
                  ? "text-slate-500 line-through font-mono"
                  : "bg-gradient-to-r from-cyan-300 via-teal-200 to-indigo-300 bg-clip-text text-transparent font-mono")
                : isCancelled
                ? "text-slate-500 line-through"
                : isCompleted
                ? "bg-gradient-to-r from-teal-300 via-emerald-400 to-cyan-400 bg-clip-text text-transparent"
                : isSkipped || isNoShow
                ? "bg-gradient-to-r from-amber-300 via-rose-400 to-slate-400 bg-clip-text text-transparent"
                : isCalled
                ? "bg-gradient-to-r from-emerald-300 via-teal-200 to-cyan-300 bg-clip-text text-transparent drop-shadow-[0_0_25px_rgba(16,185,129,0.35)]"
                : isNext
                ? "bg-gradient-to-r from-cyan-200 via-cyan-400 to-teal-300 bg-clip-text text-transparent drop-shadow-[0_0_20px_rgba(6,182,212,0.3)]"
                : "bg-gradient-to-r from-cyan-300 via-cyan-400 to-indigo-400 bg-clip-text text-transparent"
            }`}
          >
            {isAppointment ? (ticket.apptData?.displayTime || "Booked") : (ticket.queueData?.displayToken || "--")}
          </div>

          {/* Status Badge */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-semibold text-slate-200 mb-6">
            <span
              className={`w-2 h-2 rounded-full ${
                isAppointment ? (
                  status === "CHECKED_IN" ? "bg-emerald-400 animate-pulse" :
                  status === "COMPLETED" ? "bg-teal-400" :
                  status === "NO_SHOW" ? "bg-rose-400" :
                  status === "CANCELLED" ? "bg-slate-500" :
                  status === "RESCHEDULED" ? "bg-amber-400" :
                  "bg-cyan-400"
                ) :
                isWaiting ? "bg-amber-400" :
                isNext ? "bg-cyan-400 animate-ping" :
                isCalled ? "bg-emerald-400 animate-pulse" :
                isCompleted ? "bg-teal-400" :
                isCancelled ? "bg-rose-500" :
                isSkipped ? "bg-amber-500" :
                isNoShow ? "bg-rose-400" :
                "bg-slate-500"
              }`}
            />
            <span>
              {isAppointment ? (
                status === "CHECKED_IN" ? "Checked In" :
                status === "COMPLETED" ? "Completed" :
                status === "NO_SHOW" ? "No-Show" :
                status === "CANCELLED" ? "Cancelled" :
                status === "RESCHEDULED" ? "Rescheduled" :
                "Confirmed Reservation"
              ) :
               isWaiting ? "Waiting in Queue" :
               isNext ? "You're Next" :
               isCalled ? "Being Called Now" :
               isCompleted ? "Completed" :
               isCancelled ? "Cancelled" :
               isSkipped ? "Skipped" :
               isNoShow ? "No-Show" :
               status}
            </span>
          </div>

          {/* Appointment Details Card */}
          {isAppointment && (
            <div className="w-full bg-black/25 border border-white/5 rounded-2xl p-4 sm:p-5 text-left mb-6 flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Calendar className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Venue Date: <strong className="text-white">{ticket.apptData?.date || ticket.sessionId || "Scheduled Date"}</strong></span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>
                  Venue Time: <strong className="text-white">{ticket.apptData?.displayTime || "Scheduled Slot"}</strong> (<span className="font-mono text-cyan-300">{apptTimezoneDetails?.eventTzName || ticket.apptData?.timezone || "UTC"}</span>)
                </span>
              </div>
              {apptTimezoneDetails?.isDifferentTz && (
                <div className="flex items-start gap-2.5 text-xs text-indigo-200 pt-2 border-t border-white/5">
                  <Globe className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <div><strong>Your Local Time:</strong> {apptTimezoneDetails.localSummary}</div>
                    {apptTimezoneDetails.crossesDateBoundary && (
                      <p className="text-[11px] text-amber-300 mt-0.5">
                        Venue date is {ticket.apptData?.date}. Corresponds to {apptTimezoneDetails.dateBoundaryLabel} in your local timezone.
                      </p>
                    )}
                  </div>
                </div>
              )}
              {ticket.attendee?.name && (
                <div className="flex items-center gap-2 text-xs text-slate-300 pt-1">
                  <User className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>Attendee: <strong className="text-white">{ticket.attendee.name}</strong></span>
                </div>
              )}
              {ticket.rescheduledFromTicketId && (
                <div className="flex items-center gap-2 text-xs text-amber-300/90 pt-1 border-t border-white/5">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Rescheduled from previous booking</span>
                </div>
              )}
            </div>
          )}

          {/* Queue Metrics Card (Waiting & Next states for Live Queue) */}
          {!isAppointment && (isWaiting || isNext) && (
            <div className="w-full bg-black/25 border border-white/5 rounded-2xl p-4 sm:p-5 grid grid-cols-3 gap-2 text-left mb-6">
              {/* 1. People Ahead */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mb-1">
                  <Users className="w-3 h-3 text-cyan-400" />
                  <span>Ahead</span>
                </span>
                <span className="text-xl sm:text-2xl font-extrabold text-white">
                  {isNext ? "0" : (peopleAhead !== null ? peopleAhead : "--")}
                </span>
                <span className="text-[10px] text-slate-500">
                  {isNext ? "Up next" : (peopleAhead === 1 ? "1 person ahead" : `${peopleAhead ?? 0} people`)}
                </span>
              </div>

              {/* 2. Now Serving */}
              <div className="flex flex-col border-x border-white/5 px-2.5 sm:px-3">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mb-1">
                  <Radio className="w-3 h-3 text-emerald-400" />
                  <span>Serving</span>
                </span>
                <span className={`text-xl sm:text-2xl font-extrabold truncate ${
                  nowServingToken ? "text-emerald-300" : "text-slate-400"
                }`}>
                  {nowServingToken || "Standby"}
                </span>
                <span className="text-[10px] text-slate-500 truncate">
                  {nowServingToken ? "Station busy" : "Station ready"}
                </span>
              </div>

              {/* 3. Estimated Wait */}
              <div className="flex flex-col pl-1 sm:pl-2" data-testid="ticket-wait-estimate-block">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mb-1">
                  <Clock className="w-3 h-3 text-indigo-400" />
                  <span>Est. Wait</span>
                </span>
                <span className="text-xl sm:text-2xl font-extrabold text-white truncate">
                  {estimatedWaitText}
                </span>
                <span className="text-[10px] text-slate-500 truncate" data-testid="ticket-wait-source-label">
                  {isNext
                    ? "Imminent"
                    : effectivePrediction.sourceLabel
                    ? `${effectivePrediction.sourceLabel}`
                    : "Approximate"}
                </span>
              </div>
            </div>
          )}

          {/* Terminal State Outcome Cards */}
          {isCompleted && (
            <div className="w-full bg-teal-500/10 border border-teal-500/20 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isAppointment ? "Appointment Completed" : "Service Complete"}
                </h3>
                <p className="text-xs text-teal-200/90 mt-0.5">
                  {isAppointment
                    ? "Your appointment has concluded. Thank you for visiting!"
                    : "Thank you for visiting! We hope you enjoyed seamless queueing with QueueFlow."}
                </p>
                {resolvedTimeStr && (
                  <span className="inline-block mt-2 text-[10px] font-mono text-teal-300/80">
                    Completed at {resolvedTimeStr}
                  </span>
                )}
              </div>
            </div>
          )}

          {isCancelled && (
            <div className="w-full bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isAppointment ? "Appointment Cancelled" : "Ticket Cancelled"}
                </h3>
                <p className="text-xs text-rose-200/90 mt-0.5">
                  {isAppointment
                    ? "This appointment reservation has been cancelled."
                    : "You left this queue. This ticket is no longer active and your place has been released."}
                </p>
                {resolvedTimeStr && (
                  <span className="inline-block mt-2 text-[10px] font-mono text-rose-300/80">
                    Cancelled at {resolvedTimeStr}
                  </span>
                )}
              </div>
            </div>
          )}

          {isRescheduled && (
            <div className="w-full bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <RotateCcw className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="w-full">
                <h3 className="text-sm font-bold text-white">Appointment Rescheduled</h3>
                <p className="text-xs text-amber-200/90 mt-0.5">
                  This booking was moved to a new appointment slot.
                </p>
                {ticket.rescheduledToTicketId && (
                  <Link
                    href={`/ticket/${eventId}/${ticket.rescheduledToTicketId}`}
                    className="inline-flex items-center gap-1.5 mt-3 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold transition-colors min-h-[44px]"
                  >
                    <span>View New Appointment</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
                {resolvedTimeStr && (
                  <span className="block mt-2 text-[10px] font-mono text-amber-300/80">
                    Rescheduled at {resolvedTimeStr}
                  </span>
                )}
              </div>
            </div>
          )}

          {isSkipped && (
            <div className="w-full bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <SkipForward className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-white">Ticket Skipped</h3>
                <p className="text-xs text-amber-200/90 mt-0.5">
                  Your ticket was skipped by the host. Please speak directly with counter staff if you need assistance.
                </p>
                {resolvedTimeStr && (
                  <span className="inline-block mt-2 text-[10px] font-mono text-amber-300/80">
                    Recorded at {resolvedTimeStr}
                  </span>
                )}
              </div>
            </div>
          )}

          {isNoShow && (
            <div className="w-full bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <UserX className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isAppointment ? "Marked as No-Show" : "Missed Call (No-Show)"}
                </h3>
                <p className="text-xs text-rose-200/90 mt-0.5">
                  {isAppointment
                    ? "You were marked as a no-show for this appointment. If this was an error, please speak with the host."
                    : "You were called for service but were not present at the counter. This ticket is now closed."}
                </p>
                {resolvedTimeStr && (
                  <span className="inline-block mt-2 text-[10px] font-mono text-rose-300/80">
                    Recorded at {resolvedTimeStr}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Checked In Banner for Appointments */}
          {isAppointment && status === "CHECKED_IN" && (
            <div className="w-full bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-4 text-left flex items-start gap-3 mb-6">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-white">Checked In</h3>
                <p className="text-xs text-emerald-200/90 mt-0.5">
                  You are checked in and ready for your appointment.
                </p>
              </div>
            </div>
          )}

          {/* Realtime Assurance Text for Active Tickets */}
          {isAppointment && (
            <p className="text-xs text-slate-300 max-w-xs leading-relaxed">
              {status === "CHECKED_IN"
                ? "You've checked in. Please wait in the reception area to be greeted by the host."
                : status === "COMPLETED"
                ? "This appointment has been completed. Thank you for visiting!"
                : status === "NO_SHOW"
                ? "You were marked as a no-show for this appointment. Please contact the host if you need assistance."
                : status === "CANCELLED"
                ? "This appointment has been cancelled."
                : status === "RESCHEDULED"
                ? "This appointment has been rescheduled."
                : "Your appointment is confirmed. Please arrive at the venue a few minutes before your scheduled slot."}
            </p>
          )}
          {!isAppointment && !isTerminal && (
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              We&apos;ll update this screen automatically as the queue moves forward. You can keep this tab open or save the URL.
            </p>
          )}

          {/* Attendee Rating CTA (Strictly shown once service/appointment is COMPLETED) */}
          {status === "COMPLETED" && (
            <div className="w-full pt-2 flex justify-center">
              <Link
                href={`/events/${eventId}#ratings`}
                data-testid="rate-your-visit-link"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 hover:text-amber-200 text-xs font-semibold transition-all flex items-center justify-center gap-2 shadow-sm active:scale-[0.98]"
              >
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                <span>Rate your visit</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}

          {/* Attendee Cancellation Action (Strictly allowed for Live Queue while WAITING) */}
          {!isAppointment && isWaiting && (
            <div className="mt-6 pt-5 border-t border-white/5 w-full flex justify-center">
              <button
                type="button"
                onClick={() => setShowCancelModal(true)}
                className="min-h-[44px] py-2 px-4 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
              >
                Cancel Ticket &amp; Leave Queue
              </button>
            </div>
          )}

          {/* Attendee Appointment Actions (Cancel or Reschedule while BOOKED) */}
          {isAppointment && status === "BOOKED" && (
            <div className="mt-6 pt-5 border-t border-white/5 w-full flex flex-col sm:flex-row gap-2.5 justify-center">
              <Link
                href={`/events/${eventId}#appointment-booking`}
                className="min-h-[44px] py-2 px-4 rounded-xl text-xs font-semibold text-cyan-300 hover:text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 transition-colors flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reschedule Appointment</span>
              </Link>
              <button
                type="button"
                onClick={() => setShowCancelModal(true)}
                className="min-h-[44px] py-2 px-4 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
              >
                Cancel Reservation
              </button>
            </div>
          )}
        </article>

        {/* Intake Summary Section (Displays immutable saved response snapshot) */}
        {(() => {
          if (!Array.isArray(ticket.intakeResponses)) return null;
          const validResponses = ticket.intakeResponses.filter(
            (r) =>
              r &&
              typeof r === "object" &&
              typeof r.questionLabel === "string" &&
              typeof r.answer === "string" &&
              r.answer.trim().length > 0
          );
          if (validResponses.length === 0) return null;

          return (
            <section
              aria-label="Intake Summary"
              data-testid="intake-summary-section"
              className="bg-[#131127]/60 border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col gap-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-300 uppercase tracking-wider">
                <ClipboardList className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Intake Summary</span>
              </div>
              <dl className="space-y-3 text-xs">
                {validResponses.map((r, idx) => (
                  <div
                    key={r.questionId || idx}
                    className="pt-2.5 first:pt-0 border-t first:border-t-0 border-white/5"
                    data-testid={`intake-response-${r.questionId || idx}`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <dt className="text-[11px] font-medium text-slate-400">
                        {r.questionLabel || "Question"}
                      </dt>
                      {r.type && (
                        <span className="text-[10px] uppercase font-mono text-slate-500 bg-white/5 px-1.5 py-0.5 rounded">
                          {r.type === "DROPDOWN" ? "Choice" : "Text"}
                        </span>
                      )}
                    </div>
                    <dd className="text-white font-medium break-words whitespace-pre-wrap">
                      {r.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })()}

        {/* Event Information Card */}
        {event && (
          <section aria-label="Event Details" className="bg-[#131127]/60 border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
                {event.category || "Live Event"}
              </span>
              <span className="text-[10px] font-medium text-slate-400">
                {isAppointment ? "Scheduled Appointment" : "Live Queue"}
              </span>
            </div>

            <h2 className="text-base font-bold text-white leading-snug">
              {event.title}
            </h2>

            <div className="space-y-1.5 pt-1 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">Hosted by {event.hostDisplayName}</span>
              </div>
              {event.location?.placeName && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">{event.location.placeName}</span>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {showCancelModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#131127] border border-white/10 rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl text-center"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 flex items-center justify-center mx-auto mb-4 border border-rose-500/20">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white mb-2">
                {isAppointment ? "Cancel Appointment?" : "Leave Queue?"}
              </h3>
              <p className="text-xs sm:text-sm text-slate-400 mb-6 leading-relaxed">
                {isAppointment ? (
                  <>
                    Are you sure you want to cancel your appointment for{" "}
                    <strong className="text-white">{ticket.apptData?.date || "this date"}</strong> at{" "}
                    <strong className="text-white">{ticket.apptData?.displayTime || "this slot"}</strong>? Your reserved slot will be released.
                  </>
                ) : (
                  <>
                    Are you sure you want to cancel ticket{" "}
                    <span className="font-bold text-slate-200">{ticket.queueData?.displayToken}</span>? You will surrender your position in line.
                  </>
                )}
              </p>

              {cancelError && (
                <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400">
                  {cancelError}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  disabled={cancelling}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {isAppointment ? "Keep Booking" : "Keep Spot"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (onCancelTicket) {
                      await onCancelTicket();
                      setShowCancelModal(false);
                    }
                  }}
                  disabled={cancelling}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg shadow-rose-600/30"
                >
                  {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : "Yes, Cancel"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Notification & Alert Preferences Modal (Task 10.2) */}
      <NotificationPreferences
        isOpen={showPreferencesModal}
        onClose={() => setShowPreferencesModal(false)}
        soundEnabled={soundEnabled}
        onToggleSound={() => onToggleSound && onToggleSound()}
        vibrationEnabled={vibrationEnabled}
        onToggleVibration={() => onToggleVibration && onToggleVibration()}
      />

      {/* Mobile Bottom Navigation */}
      <BottomNav />
    </div>
  );
}
