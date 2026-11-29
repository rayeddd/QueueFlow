"use client";

import { useEffect, useState, useMemo } from "react";
import { useParams } from "next/navigation";
import { getFirebaseClient } from "@/lib/firebase/client";
import { doc, onSnapshot, collection, query, where, orderBy, getDoc } from "firebase/firestore";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/AuthContext";
import { RouteGuard } from "@/components/auth/RouteGuard";
import {
  ChevronLeft,
  ChevronDown,
  Loader2,
  Play,
  Users,
  CheckCircle2,
  SkipForward,
  UserX,
  X,
  Calendar,
  Clock,
  Phone,
  Mail,
  Check,
  CalendarDays,
  RotateCcw,
  ClipboardList,
  Pencil,
  Pause,
  Square,
} from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { modalBackdropVariants, modalPanelVariants } from "@/lib/motion/presets";
import {
  formatDateDisplay,
  getEventLocalTime,
  getFriendlyTimezoneName,
} from "@/lib/appointments/schedule";
import type { IntakeResponseSnapshot } from "@/lib/events/intake";
import { HostAnnouncementComposer } from "@/components/host/HostAnnouncementComposer";
import { HostFeedbackSection } from "@/components/host/HostFeedbackSection";

type ApptFilterStatus = "ALL" | "BOOKED" | "CHECKED_IN" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "RESCHEDULED";

interface AppointmentTicket {
  id: string;
  type: string;
  status: "BOOKED" | "CHECKED_IN" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "RESCHEDULED";
  sessionId?: string;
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
    email?: string | null;
  };
  notes?: string | null;
  intakeResponses?: IntakeResponseSnapshot[];
  createdAt?: unknown;
  checkedInAt?: unknown;
  completedAt?: unknown;
  noShowAt?: unknown;
  cancelledAt?: unknown;
  resolvedAt?: unknown;
  rescheduledFromTicketId?: string | null;
  rescheduledToTicketId?: string | null;
}

export interface HostDashboardContentProps {
  eventId?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialEventData?: any;
  initialIsHost?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialSessionData?: any;
}

export function HostDashboardContent({
  eventId: propEventId,
  initialEventData,
  initialIsHost,
  initialSessionData,
}: HostDashboardContentProps) {
  const params = useParams<{ eventId: string }>();
  const eventId = propEventId ?? params?.eventId;
  const { user } = useAuth();

  const [isHost, setIsHost] = useState(initialIsHost ?? false);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [eventData, setEventData] = useState<any>(initialEventData ?? null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sessionData, setSessionData] = useState<any>(initialSessionData ?? null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [waitingTickets, setWaitingTickets] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [calledTickets, setCalledTickets] = useState<any[]>([]);

  // Appointment mode state
  const [appointmentTickets, setAppointmentTickets] = useState<AppointmentTicket[]>([]);
  const [apptStatusFilter, setApptStatusFilter] = useState<ApptFilterStatus>("ALL");
  const [apptDateFilter, setApptDateFilter] = useState<string>("ALL");
  const [apptActionTicketId, setApptActionTicketId] = useState<string | null>(null);

  const [loading, setLoading] = useState(!initialEventData);
  const [error, setError] = useState<string | null>(null);
  const [callingNext, setCallingNext] = useState(false);
  const [resolvingAction, setResolvingAction] = useState<string | null>(null);
  const [cancellingTicketId, setCancellingTicketId] = useState<string | null>(null);
  const [expandedIntakeTicketId, setExpandedIntakeTicketId] = useState<string | null>(null);
  const [sessionActionLoading, setSessionActionLoading] = useState<string | null>(null);
  const [showEndSessionModal, setShowEndSessionModal] = useState<boolean>(false);

  const toggleIntakeExpand = (ticketId: string) => {
    setExpandedIntakeTicketId((prev) => (prev === ticketId ? null : ticketId));
  };

  const isAppointmentMode = useMemo(() => {
    return (
      Array.isArray(eventData?.supportedModes) &&
      eventData.supportedModes.includes("APPOINTMENT") &&
      !eventData.supportedModes.includes("LIVE_QUEUE")
    );
  }, [eventData]);

  useEffect(() => {
    if (initialEventData !== undefined) return;

    let active = true;
    let unsubAppt: (() => void) | undefined;
    let unsubSession: (() => void) | undefined;
    let unsubWaiting: (() => void) | undefined;
    let unsubCalled: (() => void) | undefined;

    const initDashboard = async () => {
      if (!eventId) {
        if (active) {
          setLoading(false);
          setError("Event ID is missing");
        }
        return;
      }

      if (!user?.uid) {
        if (active) {
          setIsHost(false);
          setLoading(false);
        }
        return;
      }

      const { firestore } = getFirebaseClient();
      try {
        const eventRef = doc(firestore, "events", eventId);
        let eventSnap;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            eventSnap = await getDoc(eventRef);
            break;
          } catch (e) {
            if (attempt === 2) throw e;
            await new Promise((r) => setTimeout(r, 2000));
          }
        }

        if (!active) return;

        if (!eventSnap || !eventSnap.exists()) {
          setError("Event not found");
          setLoading(false);
          return;
        }

        const data = eventSnap.data();
        if (data.hostUserId !== user.uid) {
          setIsHost(false);
          setLoading(false);
          return;
        }

        setEventData(data);
        setIsHost(true);

        const ticketsRef = collection(firestore, `events/${eventId}/tickets`);
        const eventTz = data.schedule?.timezone || "UTC";

        // MODE 1: APPOINTMENT MODE
        if (
          Array.isArray(data.supportedModes) &&
          data.supportedModes.includes("APPOINTMENT") &&
          !data.supportedModes.includes("LIVE_QUEUE")
        ) {
          const apptQuery = query(ticketsRef, where("type", "==", "APPOINTMENT"));
          unsubAppt = onSnapshot(apptQuery, (snap) => {
            if (!active) return;
            const list: AppointmentTicket[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<AppointmentTicket, "id">),
            }));
            setAppointmentTickets(list);
            setLoading(false);
          });
          return;
        }

        // MODE 2: LIVE_QUEUE MODE
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: eventTz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());

        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        const sessionId = `${year}-${month}-${day}`;

        // Subscriptions
        const sessionRef = doc(firestore, `events/${eventId}/sessions/${sessionId}`);
        unsubSession = onSnapshot(sessionRef, (snap) => {
          if (!active) return;
          if (snap.exists()) {
            setSessionData(snap.data());
          } else {
            setSessionData(null);
          }
          setLoading(false);
        });

        // Waiting tickets
        const waitingQuery = query(
          ticketsRef,
          where("sessionId", "==", sessionId),
          where("status", "==", "WAITING"),
          orderBy("queueData.tokenSequence", "asc")
        );
        unsubWaiting = onSnapshot(waitingQuery, (snap) => {
          if (!active) return;
          setWaitingTickets(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        });

        // Called tickets (for recently called/current ticket)
        const calledQuery = query(
          ticketsRef,
          where("sessionId", "==", sessionId),
          where("status", "==", "CALLED"),
          orderBy("calledAt", "desc")
        );
        unsubCalled = onSnapshot(calledQuery, (snap) => {
          if (!active) return;
          setCalledTickets(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        });
      } catch (err: unknown) {
        console.error(err);
        if (active) {
          setError("Failed to initialize dashboard.");
          setLoading(false);
        }
      }
    };

    initDashboard();

    return () => {
      active = false;
      if (unsubAppt) unsubAppt();
      if (unsubSession) unsubSession();
      if (unsubWaiting) unsubWaiting();
      if (unsubCalled) unsubCalled();
    };
  }, [eventId, user?.uid, initialEventData]);

  /* -------------------------------------------------------------------------- */
  /* Appointment Actions                                                        */
  /* -------------------------------------------------------------------------- */
  const handleCheckIn = async (ticketId: string) => {
    if (!eventId || apptActionTicketId) return;
    setApptActionTicketId(ticketId);
    setError(null);
    try {
      await trpc.tickets.checkInAppointment.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to check in appointment.");
    } finally {
      setApptActionTicketId(null);
    }
  };

  const handleCompleteAppt = async (ticketId: string) => {
    if (!eventId || apptActionTicketId) return;
    setApptActionTicketId(ticketId);
    setError(null);
    try {
      await trpc.tickets.completeAppointment.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to complete appointment.");
    } finally {
      setApptActionTicketId(null);
    }
  };

  const handleMarkNoShow = async (ticketId: string, attendeeName?: string) => {
    if (!eventId || apptActionTicketId) return;
    const confirmed = window.confirm(
      `Mark ${attendeeName || "this attendee"} as No-Show? This is a terminal action.`
    );
    if (!confirmed) return;
    setApptActionTicketId(ticketId);
    setError(null);
    try {
      await trpc.tickets.markAppointmentNoShow.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to mark appointment as no-show.");
    } finally {
      setApptActionTicketId(null);
    }
  };

  const handleCancelAppointment = async (ticketId: string, attendeeName?: string) => {
    if (!eventId || apptActionTicketId) return;
    const confirmed = window.confirm(
      `Cancel appointment for ${attendeeName || "this attendee"}? This will release their reserved slot.`
    );
    if (!confirmed) return;
    setApptActionTicketId(ticketId);
    setError(null);
    try {
      await trpc.tickets.cancelAppointment.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to cancel appointment.");
    } finally {
      setApptActionTicketId(null);
    }
  };

  /* -------------------------------------------------------------------------- */
  /* Live Queue Actions                                                         */
  /* -------------------------------------------------------------------------- */
  const handleStartSession = async () => {
    if (!eventId || sessionActionLoading) return;
    setSessionActionLoading("start");
    setError(null);
    try {
      await trpc.tickets.startSession.mutate({ eventId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to start queue session.");
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handlePauseSession = async () => {
    if (!eventId || sessionActionLoading) return;
    setSessionActionLoading("pause");
    setError(null);
    try {
      await trpc.tickets.pauseSession.mutate({ eventId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to pause queue.");
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handleResumeSession = async () => {
    if (!eventId || sessionActionLoading) return;
    setSessionActionLoading("resume");
    setError(null);
    try {
      await trpc.tickets.resumeSession.mutate({ eventId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to resume queue.");
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handleEndSession = async () => {
    if (!eventId || sessionActionLoading) return;
    setSessionActionLoading("end");
    setError(null);
    try {
      await trpc.tickets.endSession.mutate({ eventId });
      setShowEndSessionModal(false);
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to end queue session.");
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handleCallNext = async () => {
    if (!eventId || callingNext) return;
    setCallingNext(true);
    setError(null);
    try {
      await trpc.tickets.callNext.mutate({ eventId });
    } catch (err: unknown) {
      console.error(err);
      if (err instanceof Error) {
        setError(err.message || "Failed to call next ticket.");
      } else {
        setError("Failed to call next ticket.");
      }
    } finally {
      setCallingNext(false);
    }
  };

  const handleComplete = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("complete");
    setError(null);
    try {
      await trpc.tickets.completeTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to complete ticket.");
    } finally {
      setResolvingAction(null);
    }
  };

  const handleSkip = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("skip");
    setError(null);
    try {
      await trpc.tickets.skipTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to skip ticket.");
    } finally {
      setResolvingAction(null);
    }
  };

  const handleNoShow = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("noshow");
    setError(null);
    try {
      await trpc.tickets.markNoShowTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to mark ticket as no-show.");
    } finally {
      setResolvingAction(null);
    }
  };

  const handleCancelWaitingTicket = async (ticket: {
    id: string;
    queueData?: { displayToken?: string };
    attendee?: { name?: string };
  }) => {
    if (!eventId || cancellingTicketId) return;
    const confirmed = window.confirm(
      `Cancel waiting ticket ${ticket.queueData?.displayToken || ""} (${ticket.attendee?.name || "Attendee"})?`
    );
    if (!confirmed) return;
    setCancellingTicketId(ticket.id);
    setError(null);
    try {
      await trpc.tickets.cancelTicket.mutate({ eventId, ticketId: ticket.id });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to cancel ticket.");
    } finally {
      setCancellingTicketId(null);
    }
  };

  /* -------------------------------------------------------------------------- */
  /* Computed Data for Appointments                                             */
  /* -------------------------------------------------------------------------- */
  const eventTimezone = eventData?.schedule?.timezone || "UTC";
  const friendlyEventTz = useMemo(() => getFriendlyTimezoneName(eventTimezone), [eventTimezone]);

  const todayDateId = useMemo(() => {
    return getEventLocalTime(eventTimezone, new Date()).dateId;
  }, [eventTimezone]);

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    for (const t of appointmentTickets) {
      if (t.apptData?.date) dates.add(t.apptData.date);
    }
    return Array.from(dates).sort();
  }, [appointmentTickets]);

  const apptCounts = useMemo(() => {
    let booked = 0;
    let checkedIn = 0;
    let completed = 0;
    let noShow = 0;
    let cancelled = 0;
    let rescheduled = 0;

    for (const t of appointmentTickets) {
      if (t.status === "BOOKED") booked++;
      else if (t.status === "CHECKED_IN") checkedIn++;
      else if (t.status === "COMPLETED") completed++;
      else if (t.status === "NO_SHOW") noShow++;
      else if (t.status === "CANCELLED") cancelled++;
      else if (t.status === "RESCHEDULED") rescheduled++;
    }

    return {
      total: appointmentTickets.length,
      booked,
      checkedIn,
      completed,
      noShow,
      cancelled,
      rescheduled,
    };
  }, [appointmentTickets]);

  const groupedAppointments = useMemo(() => {
    let filtered = appointmentTickets;
    if (apptStatusFilter !== "ALL") {
      filtered = filtered.filter((t) => t.status === apptStatusFilter);
    }
    if (apptDateFilter !== "ALL") {
      filtered = filtered.filter((t) => t.apptData?.date === apptDateFilter);
    }

    // Chronological sort: event-local date, then startTime, then createdAt
    const sorted = [...filtered].sort((a, b) => {
      const dateA = a.apptData?.date || "";
      const dateB = b.apptData?.date || "";
      if (dateA !== dateB) return dateA.localeCompare(dateB);

      const timeA = a.apptData?.startTime || "";
      const timeB = b.apptData?.startTime || "";
      if (timeA !== timeB) return timeA.localeCompare(timeB);

      return (a.id || "").localeCompare(b.id || "");
    });

    // Group by date
    const groups: { [date: string]: AppointmentTicket[] } = {};
    for (const appt of sorted) {
      const d = appt.apptData?.date || "Unscheduled";
      if (!groups[d]) groups[d] = [];
      groups[d].push(appt);
    }

    return groups;
  }, [appointmentTickets, apptStatusFilter, apptDateFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400">
        <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
        Loading Dashboard...
      </div>
    );
  }

  if (!isHost) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400 px-6">
        <div className="bg-[#131127] border border-rose-500/20 p-8 rounded-3xl text-center shadow-2xl max-w-md w-full">
          <p className="text-rose-400 font-medium mb-4">You are not authorized to view this dashboard.</p>
          <Link
            href="/events"
            className="px-6 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm text-slate-300 transition-colors inline-block"
          >
            Return to Events
          </Link>
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------------------- */
  /* RENDER: APPOINTMENT MODE DASHBOARD                                         */
  /* -------------------------------------------------------------------------- */
  if (isAppointmentMode) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30 pb-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
          {/* Header */}
          <div className="flex items-center justify-between mb-8">
            <Link
              href={`/events/${eventId}`}
              className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
            >
              <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
              Back to Event
            </Link>
            <div className="flex items-center gap-3">
              <Link
                href={`/host/${eventId}/edit`}
                data-testid="host-dashboard-edit-button"
                className="min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 flex items-center gap-1.5 transition-all active:scale-95"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Event</span>
              </Link>
              <QueueFlowLogo />
            </div>
          </div>

          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white mb-2 tracking-tight">
              {eventData?.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
              <span className="px-2.5 py-1 rounded-md font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                Mode: Appointments
              </span>
              <span>•</span>
              <span className="flex items-center gap-1 text-slate-300">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span>{friendlyEventTz}</span>
              </span>
              <span>•</span>
              <span>Authoritative venue scheduling</span>
            </div>
          </div>

          {error && (
            <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-sm flex items-center justify-between">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-slate-400 hover:text-white text-xs underline ml-4"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Metrics Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-8">
            <div className="bg-[#131127]/80 border border-white/5 rounded-2xl p-4">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Booked</div>
              <div className="text-2xl sm:text-3xl font-black text-cyan-300">{apptCounts.booked}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Awaiting arrival</div>
            </div>
            <div className="bg-[#131127]/80 border border-white/5 rounded-2xl p-4">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Checked In</div>
              <div className="text-2xl sm:text-3xl font-black text-emerald-300">{apptCounts.checkedIn}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Ready for service</div>
            </div>
            <div className="bg-[#131127]/80 border border-white/5 rounded-2xl p-4">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Completed</div>
              <div className="text-2xl sm:text-3xl font-black text-teal-300">{apptCounts.completed}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Services concluded</div>
            </div>
            <div className="bg-[#131127]/80 border border-white/5 rounded-2xl p-4">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold mb-1">No-Show</div>
              <div className="text-2xl sm:text-3xl font-black text-rose-400">{apptCounts.noShow}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Missed arrivals</div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-white/5">
            {/* Status Tabs */}
            <div
              role="tablist"
              aria-label="Appointment Status Filter"
              className="flex items-center gap-1.5 p-1 bg-[#131127]/80 border border-white/10 rounded-xl overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: "ALL", label: `All (${apptCounts.total})` },
                  { id: "BOOKED", label: `Booked (${apptCounts.booked})` },
                  { id: "CHECKED_IN", label: `Checked In (${apptCounts.checkedIn})` },
                  { id: "COMPLETED", label: `Completed (${apptCounts.completed})` },
                  { id: "NO_SHOW", label: `No-Show (${apptCounts.noShow})` },
                  { id: "CANCELLED", label: `Cancelled (${apptCounts.cancelled})` },
                  { id: "RESCHEDULED", label: `Rescheduled (${apptCounts.rescheduled})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={apptStatusFilter === tab.id}
                  onClick={() => setApptStatusFilter(tab.id)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                    apptStatusFilter === tab.id
                      ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-900/30"
                      : "text-slate-400 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Date Filter Dropdown */}
            {availableDates.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <CalendarDays className="w-4 h-4 text-cyan-400" />
                <label htmlFor="host-date-filter" className="text-slate-400 font-medium">
                  Date:
                </label>
                <select
                  id="host-date-filter"
                  value={apptDateFilter}
                  onChange={(e) => setApptDateFilter(e.target.value)}
                  className="bg-[#131127] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-cyan-400 min-h-[44px]"
                >
                  <option value="ALL">All Dates</option>
                  {availableDates.map((d) => (
                    <option key={d} value={d}>
                      {d === todayDateId ? `Today (${d})` : d}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Appointment Chronological List Grouped by Date */}
          {Object.keys(groupedAppointments).length === 0 ? (
            <div className="bg-[#131127]/50 border border-white/5 rounded-3xl p-12 text-center text-slate-400">
              <Calendar className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-white mb-1">No Appointments Found</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                {apptStatusFilter !== "ALL" || apptDateFilter !== "ALL"
                  ? "No bookings match the selected status or date filter."
                  : "No appointments have been booked for this event yet."}
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {Object.entries(groupedAppointments).map(([dateId, appts]) => {
                const isToday = dateId === todayDateId;
                const formattedDateHeading =
                  dateId === "Unscheduled"
                    ? "Unscheduled"
                    : isToday
                    ? `Today · ${formatDateDisplay(dateId, true)}`
                    : formatDateDisplay(dateId, true);

                return (
                  <div key={dateId} className="space-y-3">
                    {/* Date Section Header */}
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            isToday ? "bg-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.8)]" : "bg-slate-500"
                          }`}
                        />
                        <h2 className="text-sm font-bold text-white tracking-wide">{formattedDateHeading}</h2>
                      </div>
                      <span className="text-xs text-slate-400 font-mono">
                        {appts.length} {appts.length === 1 ? "booking" : "bookings"}
                      </span>
                    </div>

                    {/* Appointment Cards */}
                    <div className="grid grid-cols-1 gap-3">
                      {appts.map((ticket) => {
                        const isActionBusy = apptActionTicketId === ticket.id;
                        const isBooked = ticket.status === "BOOKED";
                        const isCheckedIn = ticket.status === "CHECKED_IN";
                        const isCompleted = ticket.status === "COMPLETED";
                        const isNoShow = ticket.status === "NO_SHOW";
                        const isCancelled = ticket.status === "CANCELLED";
                        const isRescheduled = ticket.status === "RESCHEDULED";

                        return (
                          <div
                            key={ticket.id}
                            className={`p-4 sm:p-5 rounded-2xl bg-[#131127]/90 border transition-all flex flex-col gap-3 ${
                              isCheckedIn
                                ? "border-emerald-500/40 bg-emerald-950/10 shadow-[0_0_15px_rgba(16,185,129,0.1)]"
                                : isCompleted
                                ? "border-teal-500/25 bg-teal-950/5 opacity-85"
                                : isNoShow
                                ? "border-rose-500/25 bg-rose-950/5 opacity-85"
                                : isCancelled
                                ? "border-slate-800/40 bg-slate-950/10 opacity-70"
                                : isRescheduled
                                ? "border-amber-500/25 bg-amber-950/5 opacity-85"
                                : "border-white/10 hover:border-cyan-500/30"
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                              {/* Left: Time badge + Attendee info */}
                            <div className="flex items-start gap-4">
                              <div
                                className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border font-mono font-bold ${
                                  isCheckedIn
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                                    : isCompleted
                                    ? "bg-teal-500/10 text-teal-400 border-teal-500/20"
                                    : isNoShow
                                    ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
                                    : isCancelled
                                    ? "bg-slate-500/10 text-slate-500 border-slate-500/20"
                                    : isRescheduled
                                    ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                                    : "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
                                }`}
                              >
                                <Clock className="w-4 h-4 mb-0.5" />
                                <span className="text-[10px] leading-tight">
                                  {ticket.apptData?.startTime || "APPT"}
                                </span>
                              </div>

                              <div className="flex flex-col gap-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                      isCheckedIn
                                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                        : isCompleted
                                        ? "bg-teal-500/15 text-teal-300 border-teal-500/30"
                                        : isNoShow
                                        ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                                        : isCancelled
                                        ? "bg-slate-500/15 text-slate-400 border-slate-500/30"
                                        : isRescheduled
                                        ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                        : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                                    }`}
                                  >
                                    {isCheckedIn && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
                                    <span>{ticket.status.replace(/_/g, " ")}</span>
                                  </span>

                                  <span className="text-[11px] text-slate-400">
                                    {ticket.apptData?.displayTime || "Scheduled Slot"} ({friendlyEventTz})
                                  </span>
                                </div>

                                <h3 className="text-base sm:text-lg font-bold text-white truncate">
                                  {ticket.attendee?.name || "Guest Attendee"}
                                </h3>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                                  {ticket.attendee?.phone && (
                                    <span className="flex items-center gap-1 text-slate-300">
                                      <Phone className="w-3.5 h-3.5 text-slate-500" />
                                      <span>{ticket.attendee.phone}</span>
                                    </span>
                                  )}
                                  {ticket.attendee?.email && (
                                    <span className="flex items-center gap-1 text-slate-400">
                                      <Mail className="w-3.5 h-3.5 text-slate-500" />
                                      <span className="truncate max-w-[200px]">{ticket.attendee.email}</span>
                                    </span>
                                  )}
                                  {ticket.notes && (
                                    <span className="text-slate-400 italic truncate max-w-xs">
                                      &ldquo;{ticket.notes}&rdquo;
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Right: Actions */}
                            <div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5 w-full sm:w-auto justify-end">
                              {isBooked && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleCheckIn(ticket.id)}
                                    disabled={isActionBusy}
                                    className="min-h-[44px] px-4 py-2 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 active:scale-95 text-white font-semibold text-xs rounded-xl transition-all shadow-md shadow-cyan-900/30 flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    {isActionBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5" />
                                    )}
                                    <span>Check In</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMarkNoShow(ticket.id, ticket.attendee?.name)}
                                    disabled={isActionBusy}
                                    className="min-h-[44px] px-3.5 py-2 bg-white/5 hover:bg-rose-500/10 border border-white/10 hover:border-rose-500/30 text-rose-400 text-xs font-medium rounded-xl transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    <UserX className="w-3.5 h-3.5" />
                                    <span>No-Show</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCancelAppointment(ticket.id, ticket.attendee?.name)}
                                    disabled={isActionBusy}
                                    className="min-h-[44px] px-3.5 py-2 bg-white/5 hover:bg-rose-500/10 border border-white/10 hover:border-rose-500/30 text-rose-400 text-xs font-medium rounded-xl transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>Cancel</span>
                                  </button>
                                </>
                              )}

                              {isCheckedIn && (
                                <button
                                  type="button"
                                  onClick={() => handleCompleteAppt(ticket.id)}
                                  disabled={isActionBusy}
                                  className="min-h-[44px] px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white font-semibold text-xs rounded-xl transition-all shadow-md shadow-emerald-900/30 flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  {isActionBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>Complete</span>
                                </button>
                              )}

                              {isCompleted && (
                                <span className="text-xs text-teal-300 font-medium flex items-center gap-1 px-3 py-2 bg-teal-950/20 rounded-xl border border-teal-800/30 min-h-[44px]">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
                                  <span>Completed</span>
                                </span>
                              )}

                              {isNoShow && (
                                <span className="text-xs text-rose-300 font-medium flex items-center gap-1 px-3 py-2 bg-rose-950/20 rounded-xl border border-rose-800/30 min-h-[44px]">
                                  <UserX className="w-3.5 h-3.5 text-rose-400" />
                                  <span>No-Show</span>
                                </span>
                              )}

                              {isCancelled && (
                                <span className="text-xs text-slate-400 font-medium flex items-center gap-1 px-3 py-2 bg-slate-900/30 rounded-xl border border-slate-700/30 min-h-[44px]">
                                  <X className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Cancelled</span>
                                </span>
                              )}

                                {isRescheduled && (
                                  <span className="text-xs text-amber-300 font-medium flex items-center gap-1 px-3 py-2 bg-amber-950/20 rounded-xl border border-amber-800/30 min-h-[44px]">
                                    <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                                    <span>Rescheduled</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Intake Responses Expandable Section */}
                            {Array.isArray(ticket.intakeResponses) &&
                              ticket.intakeResponses.filter((r) => r && typeof r.answer === "string" && r.answer.trim().length > 0).length > 0 && (
                                <div className="pt-2 border-t border-white/5 flex flex-col gap-2">
                                  <button
                                    type="button"
                                    onClick={() => toggleIntakeExpand(ticket.id)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 transition-colors w-fit"
                                    aria-expanded={expandedIntakeTicketId === ticket.id}
                                    data-testid={`toggle-intake-${ticket.id}`}
                                  >
                                    <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                                    <span>
                                      Intake Responses ({ticket.intakeResponses.filter((r) => r && typeof r.answer === "string" && r.answer.trim().length > 0).length})
                                    </span>
                                    <ChevronDown
                                      className={`w-3.5 h-3.5 transition-transform ${
                                        expandedIntakeTicketId === ticket.id ? "rotate-180" : ""
                                      }`}
                                    />
                                  </button>

                                  {expandedIntakeTicketId === ticket.id && (
                                    <div
                                      data-testid={`intake-drawer-${ticket.id}`}
                                      className="w-full bg-black/30 border border-white/5 rounded-xl p-3 sm:p-4 text-left mt-1"
                                    >
                                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                                        <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                                        <span>Intake Responses for {ticket.attendee?.name || "Attendee"}</span>
                                      </div>
                                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                        {ticket.intakeResponses
                                          .filter((r) => r && typeof r.answer === "string" && r.answer.trim().length > 0)
                                          .map((r, idx) => (
                                            <div key={r.questionId || idx} className="bg-white/5 rounded-lg p-2.5 border border-white/5">
                                              <dt className="text-[11px] font-medium text-slate-400 mb-0.5">
                                                {r.questionLabel || "Question"}
                                              </dt>
                                              <dd className="text-white font-medium break-words whitespace-pre-wrap">
                                                {r.answer}
                                              </dd>
                                            </div>
                                          ))}
                                      </dl>
                                    </div>
                                  )}
                                </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Host Announcement Broadcast Section (Phase 9.2 / REQ-03) */}
          <div className="mt-8">
            <HostAnnouncementComposer eventId={eventId} />
          </div>

          {/* Attendee Feedback Summary & Reviews (Stage B) */}
          <div className="mt-8">
            <HostFeedbackSection
              eventId={eventId}
              isAuthorized={isHost}
              initialAverage={typeof eventData?.ratingMetrics?.average === "number" ? eventData.ratingMetrics.average : 0}
              initialCount={typeof eventData?.ratingMetrics?.count === "number" ? eventData.ratingMetrics.count : 0}
            />
          </div>
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------------------- */
  /* RENDER: LIVE QUEUE DASHBOARD (EXISTING WALK-IN EXPERIENCE)                 */
  /* -------------------------------------------------------------------------- */
  const currentServingSequence = sessionData?.queueState?.currentlyServingSequence || 0;
  const currentTicket =
    currentServingSequence > 0
      ? calledTickets.find((t) => t.queueData?.tokenSequence === currentServingSequence)
      : null;

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30 pb-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center justify-between mb-8">
          <Link
            href={`/events/${eventId}`}
            className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            Back to Event
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href={`/host/${eventId}/edit`}
              data-testid="host-dashboard-edit-button"
              className="min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Event</span>
            </Link>
            <QueueFlowLogo />
          </div>
        </div>

        <div className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-2xl p-4 sm:p-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">{eventData?.title}</h1>
            <div className="flex items-center gap-3 text-sm">
              <span
                data-testid="session-status-badge"
                className={`px-2.5 py-1 rounded-md font-medium text-xs uppercase tracking-wider flex items-center gap-1.5 ${
                  sessionData?.status === "ACTIVE"
                    ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                    : sessionData?.status === "PAUSED"
                    ? "bg-amber-500/10 text-amber-400 border border-amber-500/30"
                    : sessionData?.status === "ENDED"
                    ? "bg-rose-500/10 text-rose-400 border border-rose-500/30"
                    : "bg-slate-800 text-slate-400 border border-white/5"
                }`}
              >
                {sessionData?.status === "ACTIVE" && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                )}
                {sessionData?.status === "PAUSED" && (
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                )}
                Session {sessionData?.status || "INACTIVE"}
              </span>
              <span className="text-slate-500">•</span>
              <span className="text-slate-400">{sessionData?.date || "No session date"}</span>
            </div>
          </div>

          {/* Session Control Actions */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {(!sessionData || sessionData.status === "SCHEDULED") && (
              <button
                type="button"
                data-testid="start-session-button"
                onClick={handleStartSession}
                disabled={sessionActionLoading !== null}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-cyan-500 to-indigo-600 text-white hover:opacity-95 shadow-lg shadow-cyan-500/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>{sessionActionLoading === "start" ? "Starting..." : "Start Queue Session"}</span>
              </button>
            )}

            {sessionData?.status === "ACTIVE" && (
              <>
                <button
                  type="button"
                  data-testid="pause-session-button"
                  onClick={handlePauseSession}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
                >
                  <Pause className="w-4 h-4" />
                  <span>{sessionActionLoading === "pause" ? "Pausing..." : "Pause Queue"}</span>
                </button>
                <button
                  type="button"
                  data-testid="open-end-session-modal-button"
                  onClick={() => setShowEndSessionModal(true)}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
                >
                  <Square className="w-4 h-4" />
                  <span>End Session</span>
                </button>
              </>
            )}

            {sessionData?.status === "PAUSED" && (
              <>
                <button
                  type="button"
                  data-testid="resume-session-button"
                  onClick={handleResumeSession}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-cyan-500 to-indigo-600 text-white hover:opacity-95 shadow-lg shadow-cyan-500/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>{sessionActionLoading === "resume" ? "Resuming..." : "Resume Queue"}</span>
                </button>
                <button
                  type="button"
                  data-testid="open-end-session-modal-button"
                  onClick={() => setShowEndSessionModal(true)}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-all"
                >
                  <Square className="w-4 h-4" />
                  <span>End Session</span>
                </button>
              </>
            )}

            {sessionData?.status === "ENDED" && (
              <span
                data-testid="session-ended-notice"
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 text-slate-400 border border-white/5 flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                Session Ended for Today
              </span>
            )}
          </div>
        </div>

        {sessionData?.status === "PAUSED" && (
          <div
            data-testid="host-queue-paused-banner"
            className="mb-8 p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center gap-3 text-amber-300 text-sm"
          >
            <Pause className="w-5 h-5 shrink-0 text-amber-400" />
            <div>
              <div className="font-semibold">Queue Calling Paused</div>
              <div className="text-xs text-amber-400/80">
                Ticket calling is suspended and attendees cannot join. Existing waiting tickets preserve their positions.
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-8 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            {/* Current Ticket Panel */}
            <div className="bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 blur-3xl rounded-full -translate-y-1/2 translate-x-1/3" />

              <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase mb-6 flex items-center gap-2">
                <Play className="w-4 h-4 text-cyan-400" /> Currently Serving
              </h2>

              {currentTicket ? (
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                    <div>
                      <div className="text-7xl font-black text-transparent bg-clip-text bg-gradient-to-br from-cyan-300 via-cyan-400 to-indigo-500 mb-2">
                        {currentTicket.queueData?.displayToken}
                      </div>
                      <div className="text-xl font-medium text-slate-300">
                        {currentTicket.attendee?.name}
                      </div>
                      {(() => {
                        const currentIntake = (Array.isArray(currentTicket.intakeResponses)
                          ? (currentTicket.intakeResponses as IntakeResponseSnapshot[])
                          : []);
                        const validIntake = currentIntake.filter(
                          (r) => r && typeof r.answer === "string" && r.answer.trim().length > 0
                        );
                        if (validIntake.length === 0) return null;

                        return (
                          <div className="mt-3">
                            <button
                              type="button"
                              onClick={() => toggleIntakeExpand(currentTicket.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 transition-colors"
                              aria-expanded={expandedIntakeTicketId === currentTicket.id}
                              data-testid={`toggle-intake-${currentTicket.id}`}
                            >
                              <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                              <span>
                                Intake Responses ({validIntake.length})
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  expandedIntakeTicketId === currentTicket.id ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-6 min-w-[200px]">
                      <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Status</div>
                      <div className="text-lg text-emerald-400 font-medium mb-4">Called</div>
                      <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Wait Time</div>
                      <div className="text-slate-300">
                        {currentTicket.calledAt && currentTicket.createdAt
                          ? Math.round((currentTicket.calledAt.seconds - currentTicket.createdAt.seconds) / 60) + " mins"
                          : "--"}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Intake details for Currently Serving */}
                  {(() => {
                    if (expandedIntakeTicketId !== currentTicket.id) return null;
                    const currentIntake = (Array.isArray(currentTicket.intakeResponses)
                      ? (currentTicket.intakeResponses as IntakeResponseSnapshot[])
                      : []);
                    const validIntake = currentIntake.filter(
                      (r) => r && typeof r.answer === "string" && r.answer.trim().length > 0
                    );
                    if (validIntake.length === 0) return null;

                    return (
                      <div
                        data-testid={`intake-drawer-${currentTicket.id}`}
                        className="mt-4 w-full bg-black/30 border border-white/5 rounded-2xl p-4 text-left"
                      >
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                          <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Intake Responses for {currentTicket.attendee?.name || "Attendee"}</span>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          {validIntake.map((r, idx) => (
                            <div key={r.questionId || idx} className="bg-white/5 rounded-lg p-2.5 border border-white/5">
                              <dt className="text-[11px] font-medium text-slate-400 mb-0.5">
                                {r.questionLabel || "Question"}
                              </dt>
                              <dd className="text-white font-medium break-words whitespace-pre-wrap">
                                {r.answer}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    );
                  })()}

                  {/* Resolution action buttons for Currently Serving ticket */}
                  <div className="mt-6 pt-6 border-t border-white/10 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleComplete(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[130px] min-h-[44px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg shadow-emerald-500/20"
                    >
                      {resolvingAction === "complete" ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSkip(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[110px] min-h-[44px] py-3 px-4 bg-white/5 hover:bg-white/10 text-amber-400 border border-amber-500/20 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {resolvingAction === "skip" ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <SkipForward className="w-4 h-4" />
                      )}
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNoShow(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[110px] min-h-[44px] py-3 px-4 bg-white/5 hover:bg-white/10 text-rose-400 border border-rose-500/20 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {resolvingAction === "noshow" ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserX className="w-4 h-4" />
                      )}
                      No-Show
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 text-slate-500 text-sm">
                  {calledTickets.length > 0
                    ? "No ticket currently being served. Ready to call next."
                    : "No tickets have been called yet today."}
                </div>
              )}
            </div>

            {/* Waiting Queue List */}
            <div className="bg-[#131127]/50 border border-white/5 rounded-3xl p-6 sm:p-8">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase flex items-center gap-2">
                  <Users className="w-4 h-4" /> Up Next
                </h2>
                <div className="text-sm text-cyan-400 font-medium">
                  {waitingTickets.length} waiting
                </div>
              </div>

              <div className="space-y-3">
                {waitingTickets.length > 0 ? (
                  waitingTickets.map((ticket, idx) => (
                    <div
                      key={ticket.id}
                      className="p-4 rounded-xl bg-white/5 border border-white/5 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-lg bg-indigo-500/20 text-indigo-300 flex items-center justify-center font-bold text-lg border border-indigo-500/30">
                            {ticket.queueData?.displayToken}
                          </div>
                          <div>
                            <div className="font-medium text-slate-200">{ticket.attendee?.name}</div>
                            <div className="text-xs text-slate-500">Pos #{idx + 1}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {(() => {
                            const waitingIntake = (Array.isArray(ticket.intakeResponses)
                              ? (ticket.intakeResponses as IntakeResponseSnapshot[])
                              : []);
                            const validIntake = waitingIntake.filter(
                              (r) => r && typeof r.answer === "string" && r.answer.trim().length > 0
                            );
                            if (validIntake.length === 0) return null;

                            return (
                              <button
                                type="button"
                                onClick={() => toggleIntakeExpand(ticket.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 transition-colors"
                                aria-expanded={expandedIntakeTicketId === ticket.id}
                                data-testid={`toggle-intake-${ticket.id}`}
                              >
                                <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                                <span>
                                  Intake ({validIntake.length})
                                </span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 transition-transform ${
                                    expandedIntakeTicketId === ticket.id ? "rotate-180" : ""
                                  }`}
                                />
                              </button>
                            );
                          })()}
                          <div className="text-xs font-medium px-2 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            WAITING
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCancelWaitingTicket(ticket)}
                            disabled={cancellingTicketId === ticket.id}
                            title="Cancel ticket"
                            className="min-h-[44px] min-w-[44px] p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center"
                          >
                            {cancellingTicketId === ticket.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
                            ) : (
                              <X className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {(() => {
                        if (expandedIntakeTicketId !== ticket.id) return null;
                        const waitingIntake = (Array.isArray(ticket.intakeResponses)
                          ? (ticket.intakeResponses as IntakeResponseSnapshot[])
                          : []);
                        const validIntake = waitingIntake.filter(
                          (r) => r && typeof r.answer === "string" && r.answer.trim().length > 0
                        );
                        if (validIntake.length === 0) return null;

                        return (
                          <div
                            data-testid={`intake-drawer-${ticket.id}`}
                            className="mt-2 w-full bg-black/30 border border-white/5 rounded-xl p-3 sm:p-4 text-left"
                          >
                            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                              <ClipboardList className="w-3.5 h-3.5 text-indigo-400" />
                              <span>Intake Responses for {ticket.attendee?.name || "Attendee"}</span>
                            </div>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                              {validIntake.map((r, qIdx) => (
                                <div key={r.questionId || qIdx} className="bg-white/5 rounded-lg p-2.5 border border-white/5">
                                  <dt className="text-[11px] font-medium text-slate-400 mb-0.5">
                                    {r.questionLabel || "Question"}
                                  </dt>
                                  <dd className="text-white font-medium break-words whitespace-pre-wrap">
                                    {r.answer}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                        );
                      })()}
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8 text-slate-500 text-sm">
                    The queue is currently empty.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* Action Panel */}
            <div className="bg-gradient-to-b from-indigo-500/10 to-transparent border border-indigo-500/20 rounded-3xl p-6 sticky top-8">
              <h3 className="text-sm font-bold text-slate-300 mb-6">Queue Controls</h3>

              <div className="grid grid-cols-2 gap-4 mb-8">
                <div className="bg-black/20 rounded-xl p-4 border border-white/5">
                  <div className="text-xs text-slate-500 mb-1">Waiting</div>
                  <div className="text-2xl font-bold text-white">
                    {sessionData?.queueState?.activeWaitingCount || 0}
                  </div>
                </div>
                <div className="bg-black/20 rounded-xl p-4 border border-white/5">
                  <div className="text-xs text-slate-500 mb-1">Called</div>
                  <div className="text-2xl font-bold text-white">{calledTickets.length}</div>
                </div>
              </div>

              <button
                onClick={handleCallNext}
                disabled={
                  callingNext ||
                  waitingTickets.length === 0 ||
                  calledTickets.length > 0 ||
                  sessionData?.status !== "ACTIVE"
                }
                className="w-full min-h-[44px] py-4 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 disabled:hover:bg-cyan-500 text-black font-bold rounded-xl transition-colors flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(6,182,212,0.3)] disabled:shadow-none"
              >
                {callingNext ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    Call Next Ticket
                  </>
                )}
              </button>

              {calledTickets.length > 0 && sessionData?.status === "ACTIVE" && (
                <p className="text-xs text-center text-amber-300 mt-4">
                  Resolve the currently called ticket before calling next.
                </p>
              )}
              {waitingTickets.length === 0 && calledTickets.length === 0 && sessionData?.status === "ACTIVE" && (
                <p className="text-xs text-center text-slate-500 mt-4">Queue is empty</p>
              )}
            </div>

            {/* Host Announcement Composer (Phase 9.2 / REQ-03) */}
            <HostAnnouncementComposer eventId={eventId} />

            {/* Attendee Feedback Summary & Reviews (Stage B) */}
            <div className="mt-8">
              <HostFeedbackSection
                eventId={eventId}
                isAuthorized={isHost}
                initialAverage={typeof eventData?.ratingMetrics?.average === "number" ? eventData.ratingMetrics.average : 0}
                initialCount={typeof eventData?.ratingMetrics?.count === "number" ? eventData.ratingMetrics.count : 0}
              />
            </div>
          </div>
        </div>
      </div>

      {/* End Session Confirmation Modal */}
      <AnimatePresence>
        {showEndSessionModal && (
          <motion.div
            key="end-session-backdrop"
            data-testid="end-session-modal"
            role="dialog"
            aria-modal="true"
            aria-label="End Queue Session Confirmation"
            variants={modalBackdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => sessionActionLoading === null && setShowEndSessionModal(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && sessionActionLoading === null) {
                setShowEndSessionModal(false);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          >
            <motion.div
              key="end-session-panel"
              variants={modalPanelVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="bg-[#131127] border border-white/10 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mb-4">
                <Square className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">End Queue Session?</h3>
              <p className="text-sm text-slate-400 mb-4 leading-relaxed">
                Ending today&apos;s session is irreversible. Once ended, no further attendees can join and no further tickets can be called today.
              </p>
              {waitingTickets.length > 0 && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-300 text-xs mb-6">
                  <strong>Notice:</strong> There {waitingTickets.length === 1 ? "is" : "are"} still{" "}
                  <span className="font-semibold underline">{waitingTickets.length}</span> attendee
                  {waitingTickets.length === 1 ? "" : "s"} waiting in the queue.
                </div>
              )}
              <div className="flex items-center gap-3 justify-end">
                <button
                  type="button"
                  data-testid="cancel-end-session-button"
                  onClick={() => setShowEndSessionModal(false)}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-white/5 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-end-session-button"
                  onClick={handleEndSession}
                  disabled={sessionActionLoading !== null}
                  className="min-h-[44px] px-5 py-2 rounded-xl text-sm font-bold bg-rose-500 hover:bg-rose-600 text-white shadow-lg shadow-rose-500/25 active:scale-95 disabled:opacity-50 transition-all flex items-center gap-2"
                >
                  {sessionActionLoading === "end" ? "Ending..." : "End Session"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function HostDashboardClient(props: HostDashboardContentProps) {
  const params = useParams<{ eventId: string }>();
  const eventId = props.eventId ?? params?.eventId;
  const redirectTarget = eventId ? `/host/${eventId}` : "/host";

  return (
    <RouteGuard redirectTo={redirectTarget}>
      <HostDashboardContent {...props} eventId={eventId} />
    </RouteGuard>
  );
}
