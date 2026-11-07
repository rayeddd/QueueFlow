import { useState, type FC } from 'react';
import { Ticket, Calendar, History, ArrowRight } from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';

type ActivitySegment = 'active' | 'appointments' | 'history';

export const MyActivityScreen: FC = () => {
  const [segment, setSegment] = useState<ActivitySegment>('active');
  const { openTicketDetail, openAppointmentDetail } = useNavigation();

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
