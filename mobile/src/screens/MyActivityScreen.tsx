import { useState, useMemo, type FC } from 'react';
import {
  Ticket,
  Calendar,
  History,
  ArrowRight,
  RefreshCw,
  MapPin,
  Radio,
  Clock,
  Star,
} from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { useMyTickets } from '../hooks/useMyTickets';
import { EventRatingsModal } from '../components/ratings/EventRatingSection';
import {
  formatAppointmentDate,
  formatShortDate,
  getAppointmentHistoryTimestamp,
  getQueueTicketHistoryTimestamp,
} from '../lib/date-utils';

type ActivitySegment = 'active' | 'appointments' | 'history';

export interface MyActivityScreenProps {
  initialSegment?: ActivitySegment;
}

interface UnifiedHistoryItem {
  kind: 'queue' | 'appointment';
  id: string;
  eventId: string;
  title: string;
  category: string;
  hostDisplayName?: string;
  status: string;
  displayToken?: string | null;
  slotTime?: string;
  slotDate?: string;
  date: string | null;
  sortTimestamp: number;
}

export const MyActivityScreen: FC<MyActivityScreenProps> = ({ initialSegment = 'active' }) => {
  const [segment, setSegment] = useState<ActivitySegment>(initialSegment);
  const [ratingTarget, setRatingTarget] = useState<{ eventId: string; title: string } | null>(null);
  const { openTicketDetail, openAppointmentDetail } = useNavigation();
  const { activeTickets, historyTickets, appointments, loading, isRefreshing, error, refresh } =
    useMyTickets();

  // Active / Upcoming appointments
  const upcomingAppts = useMemo(
    () => appointments.filter((a) => ['BOOKED', 'CHECKED_IN'].includes(a.status)),
    [appointments]
  );

  // Unified history records sorted chronologically descending
  const historyItems: UnifiedHistoryItem[] = useMemo(() => {
    const queueList: UnifiedHistoryItem[] = historyTickets.map((t) => ({
      kind: 'queue',
      id: t.id,
      eventId: t.eventId,
      title: t.eventTitle,
      category: t.eventCategory,
      hostDisplayName: t.hostDisplayName,
      status: t.status,
      displayToken: t.displayToken,
      date: t.completedAt || t.createdAt,
      sortTimestamp: getQueueTicketHistoryTimestamp(t),
    }));

    const apptList: UnifiedHistoryItem[] = appointments
      .filter((a) => ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED'].includes(a.status))
      .map((a) => ({
        kind: 'appointment',
        id: a.id,
        eventId: a.eventId,
        title: a.eventTitle,
        category: a.eventCategory,
        hostDisplayName: a.hostDisplayName,
        status: a.status,
        slotTime: a.apptData?.displayTime,
        slotDate: a.apptData?.date,
        date: a.completedAt || (a.apptData?.date ? a.apptData.date : a.createdAt),
        sortTimestamp: getAppointmentHistoryTimestamp(a),
      }));

    return [...queueList, ...apptList].sort((a, b) => {
      const diff = b.sortTimestamp - a.sortTimestamp;
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    });
  }, [historyTickets, appointments]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">My Activity</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Track live queue tokens, view booked appointments, and review past visits.
        </p>
      </div>

      {/* Segmented Control Pills */}
      <div
        role="tablist"
        aria-label="Activity Categories"
        className="grid grid-cols-3 p-1 rounded-xl bg-slate-900 border border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={segment === 'active'}
          onClick={() => setSegment('active')}
          className={`flex items-center justify-center space-x-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-all duration-150 min-h-[44px] ${
            segment === 'active'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Ticket className="w-3.5 h-3.5" />
          <span>Active</span>
          {activeTickets.length > 0 && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-500/30 text-indigo-200 font-mono">
              {activeTickets.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={segment === 'appointments'}
          onClick={() => setSegment('appointments')}
          className={`flex items-center justify-center space-x-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-all duration-150 min-h-[44px] ${
            segment === 'appointments'
              ? 'bg-cyan-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Appts</span>
          {upcomingAppts.length > 0 && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-cyan-500/30 text-cyan-200 font-mono">
              {upcomingAppts.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={segment === 'history'}
          onClick={() => setSegment('history')}
          className={`flex items-center justify-center space-x-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-all duration-150 min-h-[44px] ${
            segment === 'history'
              ? 'bg-slate-700 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>History</span>
          {historyItems.length > 0 && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-600 text-slate-200 font-mono">
              {historyItems.length}
            </span>
          )}
        </button>
      </div>

      {/* Segment Content */}
      <div className="pt-1">
        {/* ACTIVE QUEUE TICKETS */}
        {segment === 'active' && (
          <div className="space-y-4">
            {activeTickets.length > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-300">
                  {activeTickets.length === 1 ? '1 Active Ticket' : `${activeTickets.length} Active Tickets`}
                </span>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={isRefreshing}
                  className="flex items-center space-x-1.5 text-xs text-indigo-400 hover:text-indigo-300 disabled:opacity-50 min-h-[44px] px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg"
                  aria-label="Refresh active tickets"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {loading && activeTickets.length === 0 && (
              <div className="space-y-3" data-testid="active-tickets-loading" aria-busy="true">
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse space-y-3">
                  <div className="flex justify-between items-center">
                    <div className="h-4 w-20 bg-slate-800 rounded" />
                    <div className="h-5 w-24 bg-slate-800 rounded-full" />
                  </div>
                  <div className="h-8 w-28 bg-slate-800 rounded" />
                  <div className="h-4 w-40 bg-slate-800 rounded" />
                </div>
              </div>
            )}

            {/* Error State */}
            {error && activeTickets.length === 0 && (
              <div
                className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/30 text-center space-y-3"
                role="alert"
              >
                <p className="text-xs text-rose-300 font-medium">{error}</p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white min-h-[44px]"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Active Ticket Cards */}
            {activeTickets.length > 0 && (
              <div className="space-y-3" data-testid="active-tickets-list">
                {activeTickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    data-testid={`active-ticket-card-${ticket.id}`}
                    className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-md space-y-3 transition-all hover:border-slate-700"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                        {ticket.eventCategory}
                      </span>
                      {ticket.status === 'CALLED' ? (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 animate-pulse">
                          <Radio className="w-3 h-3 text-emerald-400 animate-spin" />
                          <span>Now Serving!</span>
                        </span>
                      ) : ticket.status === 'NEXT' ? (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                          Next in Line
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                          Waiting in Queue
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between">
                      <div className="space-y-0.5 min-w-0 pr-3">
                        <h3 className="text-base font-bold text-white truncate">{ticket.eventTitle}</h3>
                        {ticket.hostDisplayName && (
                          <p className="text-xs text-slate-400 truncate">Hosted by {ticket.hostDisplayName}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-2xl font-black font-mono text-transparent bg-clip-text bg-gradient-to-r from-indigo-300 via-cyan-200 to-white">
                          {ticket.displayToken || `#${ticket.tokenSequence ?? '?'}`}
                        </span>
                      </div>
                    </div>

                    {ticket.location?.placeName && (
                      <div className="flex items-center space-x-1.5 text-xs text-slate-400">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate">{ticket.location.placeName}</span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => openTicketDetail(ticket.eventId, ticket.id)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/80 text-white text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      aria-label={`View live status for ticket ${ticket.displayToken || ticket.id}`}
                    >
                      <span className="flex items-center space-x-2">
                        <Ticket className="w-4 h-4 text-indigo-400" />
                        <span>View Live Status &amp; Details</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Empty State */}
            {!loading && !error && activeTickets.length === 0 && (
              <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-2xl bg-slate-900/40 border border-slate-800/60 space-y-3">
                <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                  <Ticket className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">No Active Queue Tickets</h3>
                  <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                    When you join an event queue, your live ticket token and wait position will be tracked here in real time.
                  </p>
                </div>
              </div>
            )}

            {/* Development-only detail navigation test trigger */}
            {Boolean(import.meta.env.DEV) && (
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Stage 3 Detail Routing Test</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-mono">
                    TicketDetailView
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Verify full-screen detail view routing with back navigation restoring this tab:
                </p>
                <button
                  type="button"
                  onClick={() => openTicketDetail('evt_sample_advising', 'tkt_sample_101')}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors min-h-[44px]"
                >
                  <span className="flex items-center space-x-2">
                    <Ticket className="w-4 h-4" />
                    <span>Open Sample Ticket Detail (A-101)</span>
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* APPOINTMENTS */}
        {segment === 'appointments' && (
          <div className="space-y-4">
            {appointments.length > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-300">
                  {appointments.length === 1
                    ? '1 Scheduled Appointment'
                    : `${appointments.length} Scheduled Appointments`}
                </span>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={isRefreshing}
                  className="flex items-center space-x-1.5 text-xs text-cyan-400 hover:text-cyan-300 disabled:opacity-50 min-h-[44px] px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-lg"
                  aria-label="Refresh appointments"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {loading && appointments.length === 0 && (
              <div className="space-y-3" data-testid="appointments-loading" aria-busy="true">
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse space-y-3">
                  <div className="flex justify-between items-center">
                    <div className="h-4 w-24 bg-slate-800 rounded" />
                    <div className="h-5 w-20 bg-slate-800 rounded-full" />
                  </div>
                  <div className="h-6 w-48 bg-slate-800 rounded" />
                  <div className="h-4 w-32 bg-slate-800 rounded" />
                </div>
              </div>
            )}

            {/* Error State */}
            {error && appointments.length === 0 && (
              <div
                className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/30 text-center space-y-3"
                role="alert"
              >
                <p className="text-xs text-rose-300 font-medium">{error}</p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white min-h-[44px]"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Appointment Cards List */}
            {appointments.length > 0 && (
              <div className="space-y-3" data-testid="appointments-list">
                {appointments.map((appt) => {
                  const isCheckedIn = appt.status === 'CHECKED_IN';
                  const isConfirmed = appt.status === 'BOOKED';
                  const isCompleted = appt.status === 'COMPLETED';
                  const isCancelled = appt.status === 'CANCELLED';

                  return (
                    <div
                      key={appt.id}
                      data-testid={`appointment-card-${appt.id}`}
                      className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-md space-y-3 transition-all hover:border-slate-700"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                          {appt.eventCategory}
                        </span>

                        {isCheckedIn ? (
                          <span className="inline-flex items-center space-x-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 animate-pulse">
                            <Radio className="w-3 h-3 text-cyan-400 animate-spin" />
                            <span>Checked In</span>
                          </span>
                        ) : isConfirmed ? (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                            Confirmed
                          </span>
                        ) : isCompleted ? (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                            Completed
                          </span>
                        ) : isCancelled ? (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            Cancelled
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                            {appt.status}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-white truncate">{appt.eventTitle}</h3>
                        {appt.hostDisplayName && (
                          <p className="text-xs text-slate-400 truncate">Hosted by {appt.hostDisplayName}</p>
                        )}
                      </div>

                      {/* Scheduled Slot Date & Time */}
                      <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between text-xs">
                        <div className="flex items-center space-x-1.5 text-cyan-300 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          <span>
                            {appt.apptData?.date
                              ? formatAppointmentDate(appt.apptData.date)
                              : 'Scheduled Date'}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1.5 text-slate-200 font-mono font-semibold">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{appt.apptData?.displayTime || '10:30 AM'}</span>
                        </div>
                      </div>

                      {appt.location?.placeName && (
                        <div className="flex items-center space-x-1.5 text-xs text-slate-400">
                          <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span className="truncate">{appt.location.placeName}</span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => openAppointmentDetail(appt.eventId, appt.id)}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/80 text-white text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                        aria-label={`View details for appointment at ${appt.eventTitle}`}
                      >
                        <span className="flex items-center space-x-2">
                          <Calendar className="w-4 h-4 text-cyan-400" />
                          <span>View Appointment Details</span>
                        </span>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Empty State */}
            {!loading && !error && appointments.length === 0 && (
              <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-2xl bg-slate-900/40 border border-slate-800/60 space-y-3">
                <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                  <Calendar className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">No Upcoming Appointments</h3>
                  <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                    Scheduled advising sessions, financial aid appointments, and office hours will appear here.
                  </p>
                </div>
              </div>
            )}

            {/* Development-only detail navigation test trigger */}
            {Boolean(import.meta.env.DEV) && (
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Stage 3 Detail Routing Test</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono">
                    AppointmentDetailView
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Verify full-screen detail view routing with back navigation restoring this tab:
                </p>
                <button
                  type="button"
                  onClick={() => openAppointmentDetail('evt_sample_career', 'appt_sample_202')}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-colors min-h-[44px]"
                >
                  <span className="flex items-center space-x-2">
                    <Calendar className="w-4 h-4" />
                    <span>Open Sample Appointment Detail (Slot #14)</span>
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* VISIT HISTORY (UNIFIED QUEUE TICKETS & APPOINTMENTS) */}
        {segment === 'history' && (
          <div className="space-y-4">
            {historyItems.length > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-300">
                  {historyItems.length === 1 ? '1 Past Visit' : `${historyItems.length} Past Visits`}
                </span>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={isRefreshing}
                  className="flex items-center space-x-1.5 text-xs text-slate-400 hover:text-slate-300 disabled:opacity-50 min-h-[44px] px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 rounded-lg"
                  aria-label="Refresh history"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {loading && historyItems.length === 0 && (
              <div className="space-y-3" data-testid="history-loading" aria-busy="true">
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse space-y-3">
                  <div className="flex justify-between items-center">
                    <div className="h-4 w-24 bg-slate-800 rounded" />
                    <div className="h-5 w-20 bg-slate-800 rounded-full" />
                  </div>
                  <div className="h-6 w-48 bg-slate-800 rounded" />
                </div>
              </div>
            )}

            {/* Error State */}
            {error && historyItems.length === 0 && (
              <div
                className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/30 text-center space-y-3"
                role="alert"
              >
                <p className="text-xs text-rose-300 font-medium">{error}</p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white min-h-[44px]"
                >
                  Retry
                </button>
              </div>
            )}

            {/* History Cards List */}
            {historyItems.length > 0 && (
              <div className="space-y-3" data-testid="history-list">
                {historyItems.map((item) => {
                  const isQueue = item.kind === 'queue';
                  const isCompleted = item.status === 'COMPLETED';
                  const isCancelled = item.status === 'CANCELLED';
                  const isNoShow = item.status === 'NO_SHOW';

                  return (
                    <div
                      key={`${item.kind}-${item.id}`}
                      data-testid={`history-card-${item.id}`}
                      className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-md space-y-3 transition-all hover:border-slate-700"
                    >
                      <div className="flex items-center justify-between">
                        {/* Kind badge */}
                        <div className="flex items-center space-x-1.5">
                          {isQueue ? (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 text-[11px] font-semibold">
                              <Ticket className="w-3 h-3 text-indigo-400" />
                              <span>Queue Ticket</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-semibold">
                              <Calendar className="w-3 h-3 text-cyan-400" />
                              <span>Appointment</span>
                            </span>
                          )}
                        </div>

                        {/* Status badge */}
                        {isCompleted ? (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                            Completed
                          </span>
                        ) : isCancelled ? (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            Cancelled
                          </span>
                        ) : isNoShow ? (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            No Show
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                            {item.status}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-white truncate">{item.title}</h3>
                        {item.hostDisplayName && (
                          <p className="text-xs text-slate-400 truncate">Hosted by {item.hostDisplayName}</p>
                        )}
                      </div>

                      {/* Reference / Slot time / Date */}
                      <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between text-xs">
                        {isQueue ? (
                          <>
                            <span className="text-indigo-300 font-mono font-semibold">
                              {item.displayToken || 'Walk-in Ticket'}
                            </span>
                            <span className="text-slate-400">
                              {formatShortDate(item.date) || 'Past Visit'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-cyan-300 font-mono font-semibold">
                              {item.slotTime || 'Reserved Slot'}
                            </span>
                            <span className="text-slate-400">
                              {item.slotDate ? formatAppointmentDate(item.slotDate) : formatShortDate(item.date)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isQueue) {
                              openTicketDetail(item.eventId, item.id);
                            } else {
                              openAppointmentDetail(item.eventId, item.id);
                            }
                          }}
                          className="flex-1 flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/80 text-white text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                          aria-label={`View history details for ${item.title}`}
                        >
                          <span className="flex items-center space-x-2">
                            <History className="w-4 h-4 text-slate-400" />
                            <span>View History Details</span>
                          </span>
                          <ArrowRight className="w-4 h-4 text-slate-400" />
                        </button>

                        {isCompleted && (
                          <button
                            type="button"
                            data-testid={`history-rate-visit-${item.id}`}
                            onClick={() =>
                              setRatingTarget({ eventId: item.eventId, title: item.title })
                            }
                            aria-label={`Rate visit for ${item.title}`}
                            className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                            <span>Rate visit</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Empty State */}
            {!loading && !error && historyItems.length === 0 && (
              <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-2xl bg-slate-900/40 border border-slate-800/60 space-y-3">
                <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400">
                  <History className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">No Visit History</h3>
                  <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                    Your past completed tickets, resolved appointments, and cancelled visits will be archived here.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {ratingTarget && (
        <EventRatingsModal
          isOpen={true}
          eventId={ratingTarget.eventId}
          eventTitle={ratingTarget.title}
          isVisitCompleted={true}
          allowSubmit={true}
          inlineFormWhenEligible={true}
          onClose={() => setRatingTarget(null)}
        />
      )}
    </div>
  );
};
