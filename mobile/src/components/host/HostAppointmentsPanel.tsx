import { useState, useEffect, useMemo, useRef, type FC } from 'react';
import {
  Calendar,
  Clock,
  Check,
  CheckCircle2,
  UserX,
  X,
  Phone,
  Mail,
  Loader2,
  AlertTriangle,
  ClipboardList,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { useNavigation } from '../../context/NavigationContext';
import { trpc } from '../../lib/api';
import { getMobileFirestore } from '../../lib/firebase';
import {
  subscribeToHostAppointments,
  getSessionDateId,
  type HostAppointmentTicket,
} from '../../lib/host-queue-subscriptions';
import { formatDateDisplay } from '../../lib/schedule';

export type HostApptFilterStatus =
  | 'ALL'
  | 'BOOKED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'CANCELLED'
  | 'RESCHEDULED';

export interface HostAppointmentsPanelProps {
  eventId: string;
  eventTimezone: string;
}

export function getAllowedHostAppointmentActions(status: string): {
  canCheckIn: boolean;
  canComplete: boolean;
  canNoShow: boolean;
  canCancel: boolean;
} {
  return {
    canCheckIn: status === 'BOOKED',
    canComplete: status === 'CHECKED_IN',
    canNoShow: status === 'BOOKED',
    canCancel: status === 'BOOKED',
  };
}

export function sortAndGroupAppointments(
  appointments: HostAppointmentTicket[],
  statusFilter: HostApptFilterStatus,
  dateFilter: string
): Record<string, HostAppointmentTicket[]> {
  let filtered = appointments;
  if (statusFilter !== 'ALL') {
    filtered = filtered.filter((t) => t.status === statusFilter);
  }
  if (dateFilter !== 'ALL') {
    filtered = filtered.filter((t) => t.apptData?.date === dateFilter);
  }

  const sorted = [...filtered].sort((a, b) => {
    const dateA = a.apptData?.date || '';
    const dateB = b.apptData?.date || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const timeA = a.apptData?.startTime || '';
    const timeB = b.apptData?.startTime || '';
    if (timeA !== timeB) return timeA.localeCompare(timeB);
    return (a.id || '').localeCompare(b.id || '');
  });

  const groups: Record<string, HostAppointmentTicket[]> = {};
  for (const appt of sorted) {
    const d = appt.apptData?.date || 'Unscheduled';
    if (!groups[d]) groups[d] = [];
    groups[d].push(appt);
  }
  return groups;
}

export const HostAppointmentsPanel: FC<HostAppointmentsPanelProps> = ({
  eventId,
  eventTimezone,
}) => {
  const { registerModal } = useNavigation();
  const [appointments, setAppointments] = useState<HostAppointmentTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [subError, setSubError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<HostApptFilterStatus>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [expandedIntakeId, setExpandedIntakeId] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    kind: 'noshow' | 'cancel';
    ticket: HostAppointmentTicket;
  } | null>(null);

  const actionPendingRef = useRef(false);

  useEffect(() => {
    if (!confirmAction) return;
    return registerModal(() => setConfirmAction(null));
  }, [confirmAction, registerModal]);

  useEffect(() => {
    const firestore = getMobileFirestore();
    if (!firestore) {
      setSubError('Real-time appointment sync is unavailable in this environment.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setSubError(null);
    const unsub = subscribeToHostAppointments(firestore, eventId, {
      onUpdate: (list) => {
        setAppointments(list);
        setLoading(false);
      },
      onError: (msg) => {
        setSubError(msg);
        setLoading(false);
      },
    });

    return () => {
      unsub();
    };
  }, [eventId]);

  const todayDateId = useMemo(() => getSessionDateId(eventTimezone || 'UTC'), [eventTimezone]);

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    for (const t of appointments) {
      if (t.apptData?.date) dates.add(t.apptData.date);
    }
    return Array.from(dates).sort();
  }, [appointments]);

  const counts = useMemo(() => {
    let booked = 0;
    let checkedIn = 0;
    let completed = 0;
    let noShow = 0;
    let cancelled = 0;
    let rescheduled = 0;
    for (const t of appointments) {
      if (t.status === 'BOOKED') booked++;
      else if (t.status === 'CHECKED_IN') checkedIn++;
      else if (t.status === 'COMPLETED') completed++;
      else if (t.status === 'NO_SHOW') noShow++;
      else if (t.status === 'CANCELLED') cancelled++;
      else if (t.status === 'RESCHEDULED') rescheduled++;
    }
    return { total: appointments.length, booked, checkedIn, completed, noShow, cancelled, rescheduled };
  }, [appointments]);

  const grouped = useMemo(
    () => sortAndGroupAppointments(appointments, statusFilter, dateFilter),
    [appointments, statusFilter, dateFilter]
  );

  const runDirectAction = async (kind: 'checkin' | 'complete', ticketId: string) => {
    if (actionPendingRef.current || busyTicketId) return;
    actionPendingRef.current = true;
    setBusyTicketId(ticketId);
    setActionError(null);
    try {
      if (kind === 'checkin') {
        await trpc.tickets.checkInAppointment.mutate({ eventId, ticketId });
      } else {
        await trpc.tickets.completeAppointment.mutate({ eventId, ticketId });
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to update appointment.');
    } finally {
      actionPendingRef.current = false;
      setBusyTicketId(null);
    }
  };

  const runConfirmedAction = async () => {
    if (!confirmAction || actionPendingRef.current || busyTicketId) return;
    const { kind, ticket } = confirmAction;
    actionPendingRef.current = true;
    setBusyTicketId(ticket.id);
    setActionError(null);
    try {
      if (kind === 'noshow') {
        await trpc.tickets.markAppointmentNoShow.mutate({ eventId, ticketId: ticket.id });
      } else {
        await trpc.tickets.cancelAppointment.mutate({ eventId, ticketId: ticket.id });
      }
      setConfirmAction(null);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to update appointment.');
      setConfirmAction(null);
    } finally {
      actionPendingRef.current = false;
      setBusyTicketId(null);
    }
  };

  if (loading) {
    return (
      <section
        className="p-5 rounded-2xl bg-[#131127] border border-white/10 flex items-center gap-2 text-xs text-slate-300"
        data-testid="host-appointments-loading"
      >
        <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
        <span>Loading appointments...</span>
      </section>
    );
  }

  return (
    <div className="space-y-4" data-testid="host-appointments-panel">
      {/* Metrics Strip */}
      <div className="grid grid-cols-4 gap-2">
        <div className="p-2.5 rounded-xl bg-[#131127] border border-white/10 text-center">
          <span className="text-[10px] text-slate-400 block">Booked</span>
          <span className="text-base font-black text-cyan-300">{counts.booked}</span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#131127] border border-white/10 text-center">
          <span className="text-[10px] text-slate-400 block">In</span>
          <span className="text-base font-black text-emerald-300">{counts.checkedIn}</span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#131127] border border-white/10 text-center">
          <span className="text-[10px] text-slate-400 block">Done</span>
          <span className="text-base font-black text-teal-300">{counts.completed}</span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#131127] border border-white/10 text-center">
          <span className="text-[10px] text-slate-400 block">No-Show</span>
          <span className="text-base font-black text-rose-300">{counts.noShow}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-2">
        <div
          role="tablist"
          aria-label="Appointment Status Filter"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {(
            [
              { id: 'ALL', label: `All (${counts.total})` },
              { id: 'BOOKED', label: `Booked (${counts.booked})` },
              { id: 'CHECKED_IN', label: `Checked In (${counts.checkedIn})` },
              { id: 'COMPLETED', label: `Completed (${counts.completed})` },
              { id: 'NO_SHOW', label: `No-Show (${counts.noShow})` },
              { id: 'CANCELLED', label: `Cancelled (${counts.cancelled})` },
              { id: 'RESCHEDULED', label: `Rescheduled (${counts.rescheduled})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                statusFilter === tab.id
                  ? 'bg-indigo-600 border-indigo-400 text-white'
                  : 'bg-[#131127] border-white/10 text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {availableDates.length > 1 && (
          <select
            aria-label="Filter appointments by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#131127] border border-white/10 text-xs text-white"
          >
            <option value="ALL">All Dates</option>
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {d === todayDateId ? `Today (${d})` : d}
              </option>
            ))}
          </select>
        )}
      </div>

      {(subError || actionError) && (
        <div
          role="alert"
          data-testid="host-appointments-error"
          className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{actionError || subError}</span>
        </div>
      )}

      {Object.keys(grouped).length === 0 ? (
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-white/10 text-center space-y-2"
          data-testid="host-appointments-empty"
        >
          <Calendar className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="text-sm font-semibold text-white">No Appointments Found</p>
          <p className="text-xs text-slate-400">
            {statusFilter !== 'ALL' || dateFilter !== 'ALL'
              ? 'No bookings match your current filter.'
              : 'No appointments have been booked for this event yet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([dateId, items]) => (
            <div key={dateId} className="space-y-2.5">
              <div className="flex items-center justify-between px-1 text-xs">
                <span className="font-bold text-white">
                  {dateId === 'Unscheduled'
                    ? 'Unscheduled'
                    : dateId === todayDateId
                    ? `Today · ${formatDateDisplay(dateId, true)}`
                    : formatDateDisplay(dateId, true)}
                </span>
                <span className="text-slate-400">{items.length}</span>
              </div>

              {items.map((ticket) => {
                const actions = getAllowedHostAppointmentActions(ticket.status);
                const isBusy = busyTicketId === ticket.id;
                return (
                  <article
                    key={ticket.id}
                    data-testid={`host-appt-card-${ticket.id}`}
                    className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-cyan-300">
                          {ticket.status.replace(/_/g, ' ')}
                        </span>
                        <h4 className="text-sm font-bold text-white truncate">
                          {ticket.attendee?.name || 'Guest Attendee'}
                        </h4>
                        <p className="text-xs text-slate-300 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>
                            {ticket.apptData?.displayTime || 'Scheduled Slot'} (
                            {ticket.apptData?.timezone || eventTimezone})
                          </span>
                        </p>
                      </div>
                    </div>

                    {(ticket.attendee?.phone || ticket.attendee?.email || ticket.notes) && (
                      <div className="space-y-1 text-xs text-slate-400">
                        {ticket.attendee?.phone && (
                          <p className="flex items-center gap-1.5 text-slate-300">
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{ticket.attendee.phone}</span>
                          </p>
                        )}
                        {ticket.attendee?.email && (
                          <p className="flex items-center gap-1.5 truncate">
                            <Mail className="w-3.5 h-3.5 shrink-0" />
                            <span>{ticket.attendee.email}</span>
                          </p>
                        )}
                        {ticket.notes && <p className="italic">&ldquo;{ticket.notes}&rdquo;</p>}
                      </div>
                    )}

                    {Array.isArray(ticket.intakeResponses) && ticket.intakeResponses.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIntakeId((prev) => (prev === ticket.id ? null : ticket.id))
                          }
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          <span>Intake ({ticket.intakeResponses.length})</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              expandedIntakeId === ticket.id ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {expandedIntakeId === ticket.id && (
                          <div className="mt-2 p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1 text-xs">
                            {ticket.intakeResponses.map((r) => (
                              <div key={r.questionId}>
                                <span className="text-[11px] text-slate-400 block">
                                  {r.questionLabel || r.questionText || 'Question'}
                                </span>
                                <span className="text-white font-medium">
                                  {r.answer ??
                                    (Array.isArray(r.value) ? r.value.join(', ') : r.value) ??
                                    ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Buttons strictly gated by status */}
                    {(actions.canCheckIn || actions.canComplete || actions.canNoShow || actions.canCancel) && (
                      <div className="flex flex-wrap gap-2 pt-1 border-t border-white/10">
                        {actions.canCheckIn && (
                          <button
                            type="button"
                            disabled={isBusy || busyTicketId !== null}
                            onClick={() => void runDirectAction('checkin', ticket.id)}
                            data-testid={`appt-checkin-btn-${ticket.id}`}
                            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 text-white text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBusy ? '...' : 'Check In'}</span>
                          </button>
                        )}
                        {actions.canNoShow && (
                          <button
                            type="button"
                            disabled={isBusy || busyTicketId !== null}
                            onClick={() => setConfirmAction({ kind: 'noshow', ticket })}
                            data-testid={`appt-noshow-btn-${ticket.id}`}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>No-Show</span>
                          </button>
                        )}
                        {actions.canCancel && (
                          <button
                            type="button"
                            disabled={isBusy || busyTicketId !== null}
                            onClick={() => setConfirmAction({ kind: 'cancel', ticket })}
                            data-testid={`appt-cancel-btn-${ticket.id}`}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancel</span>
                          </button>
                        )}
                        {actions.canComplete && (
                          <button
                            type="button"
                            disabled={isBusy || busyTicketId !== null}
                            onClick={() => void runDirectAction('complete', ticket.id)}
                            data-testid={`appt-complete-btn-${ticket.id}`}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{isBusy ? 'Completing...' : 'Complete Appointment'}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {ticket.status === 'RESCHEDULED' && (
                      <p className="text-[11px] text-amber-300 flex items-center gap-1">
                        <RotateCcw className="w-3 h-3" />
                        <span>Rescheduled to a newer slot</span>
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Confirmation Modal for No-Show / Cancel */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="host-appt-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#131127] border border-white/10 p-5 shadow-2xl space-y-4">
            <h3 id="host-appt-confirm-title" className="text-sm font-bold text-white">
              {confirmAction.kind === 'noshow'
                ? 'Mark Appointment as No-Show?'
                : 'Cancel Appointment?'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {confirmAction.kind === 'noshow'
                ? `Mark ${confirmAction.ticket.attendee?.name || 'this attendee'} as a no-show? This is a terminal action.`
                : `Cancel the appointment for ${confirmAction.ticket.attendee?.name || 'this attendee'} and release their reserved slot?`}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyTicketId !== null}
                onClick={() => setConfirmAction(null)}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={busyTicketId !== null}
                onClick={() => void runConfirmedAction()}
                data-testid="confirm-host-appt-action-btn"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                {busyTicketId ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

