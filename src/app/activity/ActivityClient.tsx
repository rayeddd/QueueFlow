"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Ticket,
  Calendar,
  History,
  AlertCircle,
  RefreshCw,
  ChevronRight,
  Clock,
  MapPin,
  Sparkles,
  ArrowRight,
  Compass,
  Globe,
} from "lucide-react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";
import { getTicketTimezoneDetails } from "@/lib/appointments/schedule";

type TabType = "active" | "appointments" | "history";

interface ActiveTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  location?: { placeName?: string; address?: string; lat?: number; lng?: number };
  status: "WAITING" | "NEXT" | "CALLED";
  displayToken: string | null;
  tokenSequence: number | null;
  sessionId: string;
  type: string;
  createdAt: string | null;
}

interface HistoryTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  status: "COMPLETED" | "SKIPPED" | "NO_SHOW" | "CANCELLED";
  displayToken: string | null;
  tokenSequence: number | null;
  sessionId: string;
  type: string;
  createdAt: string | null;
  completedAt?: string | null;
}

interface AppointmentTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  location?: { placeName?: string; address?: string; lat?: number; lng?: number };
  status: string;
  type: string;
  sessionId: string;
  apptData?: {
    slotId: string;
    startTime: string;
    endTime: string;
    displayTime: string;
    date: string;
    timezone: string;
  } | null;
  createdAt: string | null;
}

export default function ActivityClient() {
  const [activeTab, setActiveTab] = useState<TabType>("active");
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTickets, setActiveTickets] = useState<ActiveTicketItem[]>([]);
  const [historyTickets, setHistoryTickets] = useState<HistoryTicketItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentTicketItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);

  const handleRefresh = async () => {
    setIsFetching(true);
    setIsError(false);
    setErrorMessage(null);
    try {
      const data = await trpc.tickets.getMyTickets.query();
      setActiveTickets(data.active);
      setHistoryTickets(data.history);
      setAppointments(data.appointments);
    } catch (err: unknown) {
      console.error("Failed to fetch activity", err);
      setIsError(true);
      setErrorMessage(err instanceof Error ? err.message : "Failed to load activity");
    } finally {
      setIsFetching(false);
    }
  };

  // Authenticate user anonymously if not already signed in and load tickets
  useEffect(() => {
    let active = true;
    const { auth } = getFirebaseClient();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      let authedUser = user;
      if (!authedUser) {
        try {
          const cred = await signInAnonymously(auth);
          authedUser = cred.user;
        } catch (err) {
          console.error("Failed to authenticate attendee", err);
          if (active) {
            setAuthError("Unable to initialize session. Please check your connection and retry.");
            setIsLoading(false);
          }
          return;
        }
      }

      if (!active) return;
      setAuthReady(true);

      try {
        const data = await trpc.tickets.getMyTickets.query();
        if (active) {
          setActiveTickets(data.active);
          setHistoryTickets(data.history);
          setAppointments(data.appointments);
        }
      } catch (err: unknown) {
        console.error("Failed to fetch activity", err);
        if (active) {
          setIsError(true);
          setErrorMessage(err instanceof Error ? err.message : "Failed to load activity");
        }
      } finally {
        if (active) {
          setIsLoading(false);
          setIsFetching(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background Ambient Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/host"
              className="text-xs sm:text-sm font-semibold text-slate-300 hover:text-white px-3 py-2 min-h-[44px] flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span className="hidden sm:inline">Host Hub</span>
            </Link>
            <Link
              href="/events"
              className="text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 px-3.5 sm:px-4 py-2 min-h-[44px] flex items-center gap-1.5 rounded-xl transition-all shadow-lg shadow-cyan-900/20 active:scale-95"
            >
              <Compass className="w-4 h-4" />
              <span>Explore</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6 pb-28 md:pb-12">
        {/* Title and Intro */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              My Activity
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xl">
              Track your live tickets, view upcoming appointments, and access your service history.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              onClick={() => handleRefresh()}
              disabled={isFetching || !authReady}
              aria-label="Refresh activity"
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-slate-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin text-cyan-400" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Dual-Role Banner: Host & Attendee Unified Model */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-[#131127]/60 border border-white/5 flex items-center justify-between gap-3 text-xs sm:text-sm text-slate-300">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-indigo-400" />
            </div>
            <div>
              <span className="font-semibold text-white">Hosting your own events?</span>
              <p className="text-xs text-slate-400">
                Switch to Host Hub anytime to manage your queues and call visitors.
              </p>
            </div>
          </div>
          <Link
            href="/host"
            className="shrink-0 min-h-[44px] px-3 py-2 text-xs font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 transition-colors"
          >
            <span>Host Hub</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Navigation Tabs (3 Sections: Active Tickets, Upcoming Appointments, History) */}
        <div
          role="tablist"
          aria-label="Activity Categories"
          className="grid grid-cols-3 p-1 rounded-2xl bg-[#131127]/80 border border-white/10 max-w-md mx-auto sm:mx-0 w-full"
        >
          <button
            role="tab"
            aria-selected={activeTab === "active"}
            onClick={() => setActiveTab("active")}
            className={`min-h-[44px] py-2 px-2 sm:px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors relative ${
              activeTab === "active"
                ? "text-cyan-950 font-bold"
                : "text-slate-400 hover:text-white"
            }`}
          >
            {activeTab === "active" && (
              <motion.span
                layoutId="activity-tab-pill"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="absolute inset-0 rounded-xl bg-cyan-500 shadow-md shadow-cyan-500/30"
                aria-hidden="true"
              />
            )}
            <Ticket className="w-4 h-4 shrink-0 relative z-10" />
            <span className="relative z-10">Active</span>
            {activeTickets.length > 0 && (
              <span
                className={`relative z-10 ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  activeTab === "active" ? "bg-cyan-950 text-cyan-200" : "bg-cyan-500/20 text-cyan-300"
                }`}
              >
                {activeTickets.length}
              </span>
            )}
          </button>

          <button
            role="tab"
            aria-selected={activeTab === "appointments"}
            onClick={() => setActiveTab("appointments")}
            className={`min-h-[44px] py-2 px-2 sm:px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors relative ${
              activeTab === "appointments"
                ? "text-cyan-950 font-bold"
                : "text-slate-400 hover:text-white"
            }`}
          >
            {activeTab === "appointments" && (
              <motion.span
                layoutId="activity-tab-pill"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="absolute inset-0 rounded-xl bg-cyan-500 shadow-md shadow-cyan-500/30"
                aria-hidden="true"
              />
            )}
            <Calendar className="w-4 h-4 shrink-0 relative z-10" />
            <span className="relative z-10">Appointments</span>
            {appointments.length > 0 && (
              <span
                className={`relative z-10 ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  activeTab === "appointments" ? "bg-cyan-950 text-cyan-200" : "bg-indigo-500/20 text-indigo-300"
                }`}
              >
                {appointments.length}
              </span>
            )}
          </button>

          <button
            role="tab"
            aria-selected={activeTab === "history"}
            onClick={() => setActiveTab("history")}
            className={`min-h-[44px] py-2 px-2 sm:px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors relative ${
              activeTab === "history"
                ? "text-cyan-950 font-bold"
                : "text-slate-400 hover:text-white"
            }`}
          >
            {activeTab === "history" && (
              <motion.span
                layoutId="activity-tab-pill"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="absolute inset-0 rounded-xl bg-cyan-500 shadow-md shadow-cyan-500/30"
                aria-hidden="true"
              />
            )}
            <History className="w-4 h-4 shrink-0 relative z-10" />
            <span className="relative z-10">History</span>
            {historyTickets.length > 0 && (
              <span
                className={`relative z-10 ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  activeTab === "history" ? "bg-cyan-950 text-cyan-200" : "bg-white/10 text-slate-300"
                }`}
              >
                {historyTickets.length}
              </span>
            )}
          </button>
        </div>

        {/* Server / Auth Error State */}
        {(authError || isError) && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/30 text-rose-200 flex items-start gap-3 text-sm">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to load activity</p>
              <p className="text-xs text-rose-300/90 mt-1">
                {authError || errorMessage || "An unexpected error occurred while fetching your activity."}
              </p>
              <button
                onClick={() => handleRefresh()}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-medium text-rose-200 min-h-[44px] flex items-center"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {/* Loading Skeletons */}
        {(isLoading || !authReady) && !authError && !isError && (
          <div className="flex flex-col gap-3">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="p-5 rounded-2xl bg-[#131127]/60 border border-white/5 flex flex-col gap-3 animate-pulse"
              >
                <div className="flex justify-between items-center">
                  <div className="h-4 w-28 bg-white/10 rounded-full" />
                  <div className="h-6 w-12 bg-white/10 rounded-lg" />
                </div>
                <div className="h-6 w-1/2 bg-white/10 rounded-lg" />
                <div className="h-4 w-1/3 bg-white/10 rounded-md" />
              </div>
            ))}
          </div>
        )}

        <AnimatePresence mode="wait">
        {/* Tab 1: Active Tickets */}
        {!isLoading && authReady && activeTab === "active" && (
          activeTickets.length === 0 ? (
              <motion.div
                key="empty-active"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-3xl bg-[#131127]/50 border border-white/5 shadow-xl max-w-lg mx-auto w-full my-4"
              >
                <div className="w-16 h-16 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-4 shadow-lg shadow-cyan-950/40">
                  <Ticket className="w-8 h-8 text-cyan-400" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-white mb-2">No Active Tickets</h2>
                <p className="text-xs sm:text-sm text-slate-400 mb-6 leading-relaxed">
                  You are not currently waiting in any queues. Explore public events and join a queue or get an instant ticket.
                </p>
                <Link
                  href="/events"
                  className="min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-white text-sm bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2"
                >
                  <Compass className="w-4 h-4" />
                  <span>Discover Events</span>
                </Link>
              </motion.div>
            ) : (
              <motion.div
                key="list-active"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col gap-4"
              >
                <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                  <span>
                    {activeTickets.length} {activeTickets.length === 1 ? "active ticket" : "active tickets"} across events
                  </span>
                  <span className="text-cyan-400 font-medium">Real-time queue tracking</span>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  {activeTickets.map((ticket) => {
                    const isCalled = ticket.status === "CALLED";
                    const isNext = ticket.status === "NEXT";

                    return (
                      <div
                        key={ticket.id}
                        className={`p-5 rounded-2xl bg-[#131127]/90 border transition-all shadow-lg shadow-black/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                          isCalled
                            ? "border-emerald-500/40 bg-emerald-950/15 ring-1 ring-emerald-500/30"
                            : isNext
                            ? "border-amber-500/40 bg-amber-950/15"
                            : "border-cyan-500/25 hover:border-cyan-500/40"
                        }`}
                      >
                        <div className="flex items-start gap-4">
                          {/* Prominent Token Badge */}
                          <div
                            className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border font-mono font-extrabold ${
                              isCalled
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.25)]"
                                : isNext
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.25)]"
                                : "bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.25)]"
                            }`}
                          >
                            <span className="text-xs uppercase font-medium tracking-tight text-slate-400">Token</span>
                            <span className="text-xl leading-none">{ticket.displayToken || "—"}</span>
                          </div>

                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/5 text-slate-300 border border-white/10">
                                {ticket.eventCategory.replace(/_/g, " ")}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                  isCalled
                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 animate-pulse"
                                    : isNext
                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                                    : "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                                }`}
                              >
                                {isCalled && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                                <span>{ticket.status}</span>
                              </span>
                            </div>

                            <h2 className="text-base sm:text-lg font-bold text-white line-clamp-1">
                              {ticket.eventTitle}
                            </h2>

                            <div className="flex items-center gap-2 text-xs text-slate-400">
                              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              <span className="truncate">{ticket.location?.placeName || "Venue"}</span>
                            </div>
                          </div>
                        </div>

                        <div className="w-full sm:w-auto flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-white/5">
                          {ticket.createdAt && (
                            <div className="text-[11px] text-slate-400 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-500" />
                              <span>Joined {new Date(ticket.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                          )}

                          <Link
                            href={`/ticket/${ticket.eventId}/${ticket.id}`}
                            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 shadow-md shadow-cyan-950/40 flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                          >
                            <span>View Live Ticket</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            ))}

        {/* Tab 2: Upcoming Appointments */}
        {!isLoading && authReady && activeTab === "appointments" && (
          appointments.length === 0 ? (
            <motion.div
              key="tab-appointments-empty"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
              className="flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-3xl bg-[#131127]/50 border border-white/5 shadow-xl max-w-lg mx-auto w-full my-4"
            >
              <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-4 shadow-lg shadow-indigo-950/40">
                <Calendar className="w-8 h-8 text-indigo-400" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white mb-2">
                No Scheduled Appointments
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mb-6 leading-relaxed">
                You do not have any upcoming appointments. Explore public services and choose an available appointment date and time slot.
              </p>
              <Link
                href="/events"
                className="min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-white text-sm bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2"
              >
                <Compass className="w-4 h-4" />
                <span>Explore Events</span>
              </Link>
            </motion.div>
          ) : (
            <motion.div
              key="tab-appointments-list"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
              className="flex flex-col gap-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                <span>
                  {appointments.length} {appointments.length === 1 ? "upcoming appointment" : "upcoming appointments"}
                </span>
                <span className="text-indigo-400 font-medium">Scheduled services</span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {appointments.map((apt) => {
                  const tzDetails = getTicketTimezoneDetails(apt.apptData);

                  return (
                    <div
                      key={apt.id}
                      className="p-5 rounded-2xl bg-[#131127]/90 border border-indigo-500/25 hover:border-indigo-500/40 transition-all shadow-lg shadow-black/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4">
                        <div className="w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border border-indigo-500/30 bg-indigo-500/20 text-indigo-300 font-mono font-bold shadow-[0_0_15px_rgba(99,102,241,0.2)]">
                          <Clock className="w-5 h-5 text-indigo-400 mb-0.5" />
                          <span className="text-[10px] leading-none">{apt.apptData?.slotId || "APPT"}</span>
                        </div>

                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/5 text-slate-300 border border-white/10">
                              {apt.eventCategory?.replace(/_/g, " ") || "EVENT"}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                apt.status === "CHECKED_IN"
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                  : apt.status === "COMPLETED"
                                  ? "bg-teal-500/15 text-teal-300 border border-teal-500/30"
                                  : apt.status === "NO_SHOW"
                                  ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                                  : apt.status === "CANCELLED"
                                  ? "bg-slate-500/15 text-slate-400 border border-slate-500/30"
                                  : apt.status === "RESCHEDULED"
                                  ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                  : "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                              }`}
                            >
                              {apt.status === "CHECKED_IN" && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              )}
                              <span>{apt.status || "CONFIRMED"}</span>
                            </span>
                          </div>

                          <h2 className="text-base sm:text-lg font-bold text-white line-clamp-1">
                            {apt.eventTitle}
                          </h2>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                            {apt.apptData?.date && (
                              <div className="flex items-center gap-1.5 text-cyan-300 font-medium">
                                <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                <span>{apt.apptData.date}</span>
                              </div>
                            )}
                            {apt.apptData?.displayTime && (
                              <div className="flex items-center gap-1.5 text-slate-300">
                                <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                                <span>{apt.apptData.displayTime}</span>
                                {tzDetails?.eventTzName && (
                                  <span className="text-[11px] text-slate-400 font-normal">
                                    ({tzDetails.eventTzName})
                                  </span>
                                )}
                              </div>
                            )}
                            {apt.location?.placeName && (
                              <div className="flex items-center gap-1.5 text-slate-400">
                                <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span className="truncate">{apt.location.placeName}</span>
                              </div>
                            )}
                          </div>

                          {tzDetails?.isDifferentTz && tzDetails.localSummary && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-cyan-300 font-medium bg-cyan-950/40 border border-cyan-800/40 px-2.5 py-1 rounded-lg mt-1 w-fit">
                              <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
                              <span>Your time: {tzDetails.localSummary}</span>
                            </div>
                          )}
                        </div>
                      </div>

                    <div className="w-full sm:w-auto flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-white/5">
                      <Link
                        href={`/ticket/${apt.eventId}/${apt.id}`}
                        className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 shadow-md shadow-cyan-950/40 flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                      >
                        <span>View Details</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
              </div>
            </motion.div>
          )
        )}

        {/* Tab 3: History */}
        {!isLoading && authReady && activeTab === "history" && (
          <motion.div
            key="tab-history"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="flex flex-col gap-4"
          >
            {historyTickets.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-3xl bg-[#131127]/50 border border-white/5 max-w-lg mx-auto w-full my-4">
                <History className="w-10 h-10 text-slate-500 mb-3" />
                <h2 className="text-base sm:text-lg font-bold text-white mb-1">No Past Tickets</h2>
                <p className="text-xs sm:text-sm text-slate-400">
                  When you complete, skip, or cancel queue visits, they will be archived here.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="text-xs text-slate-400 px-1">
                  <span>{historyTickets.length} past {historyTickets.length === 1 ? "record" : "records"}</span>
                </div>

                {historyTickets.map((ticket) => {
                  const isCompleted = ticket.status === "COMPLETED";
                  const isCancelled = ticket.status === "CANCELLED";
                  const isSkipped = ticket.status === "SKIPPED";
                  const isNoShow = ticket.status === "NO_SHOW";

                  return (
                    <div
                      key={ticket.id}
                      className="p-4 sm:p-5 rounded-2xl bg-[#131127]/60 border border-white/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0 font-mono font-bold text-slate-300">
                          {ticket.displayToken || "—"}
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{ticket.eventTitle}</span>
                            <span
                              className={`px-2 py-0.2 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isCompleted
                                  ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                                  : isCancelled
                                  ? "bg-slate-500/15 text-slate-400 border border-slate-500/20"
                                  : isSkipped
                                  ? "bg-amber-500/10 text-amber-300 border border-amber-500/20"
                                  : isNoShow
                                  ? "bg-rose-500/10 text-rose-300 border border-rose-500/20"
                                  : "bg-white/10 text-slate-300"
                              }`}
                            >
                              {ticket.status}
                            </span>
                          </div>

                          <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                            <span>{ticket.eventCategory.replace(/_/g, " ")}</span>
                            {ticket.createdAt && (
                              <>
                                <span>•</span>
                                <span>{new Date(ticket.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <Link
                        href={`/ticket/${ticket.eventId}/${ticket.id}`}
                        className="text-xs text-slate-400 hover:text-cyan-300 min-h-[44px] px-3 py-2 flex items-center gap-1 self-end sm:self-auto transition-colors"
                      >
                        <span>View Details</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
          </AnimatePresence>
      </main>

      {/* Global Bottom Navigation */}
      <BottomNav />
    </div>
  );
}
