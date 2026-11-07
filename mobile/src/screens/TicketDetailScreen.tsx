import type { FC } from 'react';
import { ArrowLeft, Ticket, AlertCircle } from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';

interface TicketDetailScreenProps {
  eventId: string;
  ticketId: string;
  originatingTab: string;
}

export const TicketDetailScreen: FC<TicketDetailScreenProps> = ({
  eventId,
  ticketId,
  originatingTab,
}) => {
  const { goBack } = useNavigation();

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Navigation Bar with Back Button */}
      <div className="flex items-center space-x-3 -mx-1">
        <button
          type="button"
          onClick={goBack}
          aria-label="Go back"
          className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <ArrowLeft className="w-5 h-5 text-indigo-400" />
          <span className="text-xs font-semibold">Back</span>
        </button>

        <div className="flex-1 min-w-0">
          <h2 className="text-base font-bold text-white truncate">Ticket Details</h2>
          <span className="text-[11px] text-slate-400">
            From {originatingTab === 'activity' ? 'My Activity' : originatingTab}
          </span>
        </div>
      </div>

      {/* Main Ticket Token Card */}
      <div className="p-5 rounded-2xl bg-gradient-to-b from-indigo-950/40 via-slate-900 to-slate-900 border border-indigo-500/20 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-semibold">
            <Ticket className="w-3.5 h-3.5" />
            <span>Live Queue Ticket</span>
          </div>
          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
            WAITING
          </span>
        </div>

        {/* Hero Token Number */}
        <div className="text-center py-4 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your Token</span>
          <div className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-300 via-cyan-200 to-white tracking-tight">
            #A-01
          </div>
          <p className="text-xs text-indigo-300 font-medium pt-1">
            Stage 3 Routing Verification
          </p>
        </div>

        {/* Route Parameter Verification Ledger */}
        <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2 font-mono text-xs">
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-slate-500">Ticket ID:</span>
            <span className="text-cyan-400 font-semibold truncate max-w-[200px]" data-testid="ticket-id-display">
              {ticketId}
            </span>
          </div>
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-slate-500">Event ID:</span>
            <span className="text-indigo-400 font-semibold truncate max-w-[200px]" data-testid="event-id-display">
              {eventId}
            </span>
          </div>
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-slate-500">Originating Tab:</span>
            <span className="text-slate-300 capitalize">{originatingTab}</span>
          </div>
        </div>

        {/* Future Integration Milestone Note */}
        <div className="flex items-start space-x-2.5 p-3 rounded-xl bg-slate-800/40 border border-slate-700/60 text-xs text-slate-400">
          <AlertCircle className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Live queue progress, dynamic wait position calculation, and cancellation actions will be fully bound to real Firestore and tRPC listeners in Stage 4.
          </p>
        </div>
      </div>
    </div>
  );
};
