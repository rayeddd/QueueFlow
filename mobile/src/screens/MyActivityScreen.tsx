import { useState, type FC } from 'react';
import { Ticket, Calendar, History, ArrowRight, RefreshCw, MapPin, Radio } from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { useMyTickets } from '../hooks/useMyTickets';

type ActivitySegment = 'active' | 'appointments' | 'history';

export const MyActivityScreen: FC = () => {
  const [segment, setSegment] = useState<ActivitySegment>('active');
  const { openTicketDetail, openAppointmentDetail } = useNavigation();
  const { activeTickets, loading, isRefreshing, error, refresh } = useMyTickets();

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
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Appts</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={segment === 'history'}
          onClick={() => setSegment('history')}
          className={`flex items-center justify-center space-x-1.5 py-2 px-2 text-xs font-semibold rounded-lg transition-all duration-150 min-h-[44px] ${
            segment === 'history'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>History</span>
        </button>
      </div>

      {/* Segment Content */}
      <div className="pt-1">
        {segment === 'active' && (
          <div className="space-y-4">
            {/* Active Tickets List Header / Refresh Action */}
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

            {/* Real Active Ticket Cards */}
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

        {segment === 'appointments' && (
          <div className="space-y-4">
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

        {segment === 'history' && (
          <div className="space-y-4">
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

            <div className="p-3.5 rounded-xl bg-slate-900/50 border border-slate-800/60 text-xs text-slate-500 text-center">
              History list and filtering will be populated from attendee query hooks in subsequent stages.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
