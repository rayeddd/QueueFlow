import type { FC } from 'react';
import { Ticket as TicketIcon, ArrowRight } from 'lucide-react';
import { useNavigation } from '../../context/NavigationContext';
import { useMyTickets } from '../../hooks/useMyTickets';

/**
 * Fast-resume banner for active queue tickets in progress.
 * Renders only when authoritative active ticket data is retrieved from useMyTickets.
 */
export const ActiveTicketBanner: FC = () => {
  const myTickets = useMyTickets();
  const nav = useNavigation();

  const activeTickets = myTickets?.activeTickets || [];
  const loading = Boolean(myTickets?.loading);
  const openTicketDetail = nav?.openTicketDetail;

  if (loading || activeTickets.length === 0 || typeof openTicketDetail !== 'function') {
    return null;
  }

  const activeTicket = activeTickets[0];
  const displayToken = activeTicket.displayToken || activeTicket.id;

  return (
    <section
      aria-label="Active Ticket Status"
      data-testid="active-ticket-banner"
      className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-[#131127]/90 to-indigo-950/40 border border-cyan-500/30 shadow-lg shadow-cyan-950/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-fade-in"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
          <TicketIcon className="w-5 h-5 text-cyan-400" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
              Live Ticket in Progress
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
          </div>
          <p className="text-sm font-medium text-white truncate">
            Ticket <span className="font-mono font-bold text-cyan-300">{displayToken}</span>
            {activeTicket.eventTitle ? (
              <>
                {' '}in <span className="text-slate-200">{activeTicket.eventTitle}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => openTicketDetail(activeTicket.eventId, activeTicket.id)}
        aria-label={`View active ticket ${displayToken}`}
        className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-cyan-500 hover:bg-cyan-400 active:bg-cyan-600 text-cyan-950 transition-all flex items-center justify-center gap-1.5 shadow-md shrink-0 cursor-pointer"
      >
        <span>View Ticket</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </section>
  );
};
