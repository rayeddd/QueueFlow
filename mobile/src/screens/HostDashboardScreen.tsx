import { useState, useEffect, useCallback, useRef, type FC } from 'react';
import {
  ArrowLeft,
  Edit3,
  ExternalLink,
  Loader2,
  AlertTriangle,
  ShieldAlert,
  MapPin,
  Clock,
  Play,
  Pause,
  Square,
  Users,
  CheckCircle2,
  SkipForward,
  UserX,
  XCircle,
  RefreshCw,
  ClipboardList,
  ChevronDown,
  Megaphone,
} from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { trpc, type HostEditableEvent } from '../lib/api';
import { getMobileFirestore } from '../lib/firebase';
import {
  getSessionDateId,
  resolveCurrentCalledTicket,
  subscribeToHostLiveQueue,
  type HostQueueTicket,
} from '../lib/host-queue-subscriptions';
import type { LiveSessionSnapshot } from '../lib/ticket-subscriptions';
import { formatHostEditError } from './HostEditEventScreen';
import { HostAppointmentsPanel } from '../components/host/HostAppointmentsPanel';
import { HostAnnouncementPanel } from '../components/host/HostAnnouncementPanel';
import { HostFeedbackPanel } from '../components/host/HostFeedbackPanel';

export interface HostDashboardScreenProps {
  eventId: string;
}

export function formatHostQueueActionError(err: unknown): string {
  if (!err || !(err instanceof Error)) {
    return 'Unable to complete action. Please try again.';
  }
  const msg = err.message || '';
  const lower = msg.toLowerCase();
  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('fetch failed')) {
    return 'Network connection error. Please check your connection and try again.';
  }
  if (lower.includes('not authorized') || lower.includes('forbidden')) {
    return 'You are not authorized to manage this event.';
  }
  return msg || 'Unable to complete action. Please try again.';
}

function getValidWaitTimeLabel(ticket: HostQueueTicket): string | null {
  const calledSec = (ticket.calledAt as { seconds?: number } | undefined)?.seconds;
  const createdSec = (ticket.createdAt as { seconds?: number } | undefined)?.seconds;
  if (typeof calledSec === 'number' && typeof createdSec === 'number' && calledSec >= createdSec) {
    return `${Math.round((calledSec - createdSec) / 60)} min wait`;
  }
  return null;
}

export const HostDashboardScreen: FC<HostDashboardScreenProps> = ({ eventId }) => {
  const { goBack, pushRoute, registerModal } = useNavigation();
  const [event, setEvent] = useState<HostEditableEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ isForbidden: boolean; message: string } | null>(null);

  // Live queue state
  const [session, setSession] = useState<LiveSessionSnapshot | null>(null);
  const [waitingTickets, setWaitingTickets] = useState<HostQueueTicket[]>([]);
  const [calledTickets, setCalledTickets] = useState<HostQueueTicket[]>([]);
  const [subError, setSubError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Pending action guards
  const [sessionAction, setSessionAction] = useState<'start' | 'pause' | 'resume' | 'end' | null>(null);
  const [callingNext, setCallingNext] = useState(false);
  const [resolvingAction, setResolvingAction] = useState<'complete' | 'skip' | 'noshow' | null>(null);
  const [cancellingTicketId, setCancellingTicketId] = useState<string | null>(null);

  const sessionPendingRef = useRef(false);
  const callingNextRef = useRef(false);
  const resolvingRef = useRef(false);
  const cancellingRef = useRef(false);

  // UI modals & drawers
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  const [cancelTargetTicket, setCancelTargetTicket] = useState<HostQueueTicket | null>(null);
  const [expandedIntakeId, setExpandedIntakeId] = useState<string | null>(null);

  useEffect(() => {
    if (!showEndSessionModal) return;
    return registerModal(() => setShowEndSessionModal(false));
  }, [showEndSessionModal, registerModal]);

  useEffect(() => {
    if (!cancelTargetTicket) return;
    return registerModal(() => setCancelTargetTicket(null));
  }, [cancelTargetTicket, registerModal]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await trpc.events.getForEdit.query({ eventId });
      setEvent(data);
    } catch (err: unknown) {
      setEvent(null);
      setError(formatHostEditError(err));
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const isAppointment = Boolean(
    event?.supportedModes?.includes('APPOINTMENT') &&
      !event?.supportedModes?.includes('LIVE_QUEUE')
  );
  const sessionId = event ? getSessionDateId(event.timezone || 'UTC') : null;

  // Subscribe to Firestore live session + waiting + called tickets for LIVE_QUEUE events
  useEffect(() => {
    if (!event || isAppointment || !sessionId) return;
    const firestore = getMobileFirestore();
    if (!firestore) {
      setSubError('Real-time sync is unavailable in this environment.');
      return;
    }

    setSubError(null);
    const unsub = subscribeToHostLiveQueue(firestore, event.id, sessionId, {
      onSessionUpdate: (s) => setSession(s),
      onWaitingUpdate: (tickets) => setWaitingTickets(tickets),
      onCalledUpdate: (tickets) => setCalledTickets(tickets),
      onError: (msg) => setSubError(msg),
    });

    return () => {
      unsub();
    };
  }, [event, isAppointment, sessionId]);

  const handleSessionMutation = async (kind: 'start' | 'pause' | 'resume' | 'end') => {
    if (sessionPendingRef.current || sessionAction || !event) return;
    sessionPendingRef.current = true;
    setSessionAction(kind);
    setActionError(null);
    try {
      if (kind === 'start') {
        const res = await trpc.tickets.startSession.mutate({ eventId: event.id });
        setSession((prev) => ({ ...(prev ?? { id: res.sessionId }), status: res.status }));
      } else if (kind === 'pause') {
        const res = await trpc.tickets.pauseSession.mutate({ eventId: event.id });
        setSession((prev) => ({ ...(prev ?? { id: res.sessionId }), status: res.status }));
      } else if (kind === 'resume') {
        const res = await trpc.tickets.resumeSession.mutate({ eventId: event.id });
        setSession((prev) => ({ ...(prev ?? { id: res.sessionId }), status: res.status }));
      } else {
        const res = await trpc.tickets.endSession.mutate({ eventId: event.id });
        setSession((prev) => ({ ...(prev ?? { id: res.sessionId }), status: res.status }));
        setShowEndSessionModal(false);
      }
    } catch (err: unknown) {
      setActionError(formatHostQueueActionError(err));
    } finally {
      sessionPendingRef.current = false;
      setSessionAction(null);
    }
  };

  const handleCallNext = async () => {
    if (callingNextRef.current || callingNext || !event) return;
    callingNextRef.current = true;
    setCallingNext(true);
    setActionError(null);
    try {
      const called = await trpc.tickets.callNext.mutate({ eventId: event.id });
      if (!called) {
        setActionError('No waiting tickets in the queue right now.');
      }
    } catch (err: unknown) {
      setActionError(formatHostQueueActionError(err));
    } finally {
      callingNextRef.current = false;
      setCallingNext(false);
    }
  };

  const handleResolveTicket = async (
    kind: 'complete' | 'skip' | 'noshow',
    ticketId: string
  ) => {
    if (resolvingRef.current || resolvingAction || !event) return;
    resolvingRef.current = true;
    setResolvingAction(kind);
    setActionError(null);
    try {
      if (kind === 'complete') {
        await trpc.tickets.completeTicket.mutate({ eventId: event.id, ticketId });
      } else if (kind === 'skip') {
        await trpc.tickets.skipTicket.mutate({ eventId: event.id, ticketId });
      } else {
        await trpc.tickets.markNoShowTicket.mutate({ eventId: event.id, ticketId });
      }
    } catch (err: unknown) {
      setActionError(formatHostQueueActionError(err));
    } finally {
      resolvingRef.current = false;
      setResolvingAction(null);
    }
  };

  const handleConfirmCancelWaiting = async () => {
    if (cancellingRef.current || cancellingTicketId || !event || !cancelTargetTicket) return;
    cancellingRef.current = true;
    setCancellingTicketId(cancelTargetTicket.id);
    setActionError(null);
    try {
      await trpc.tickets.cancelTicket.mutate({
        eventId: event.id,
        ticketId: cancelTargetTicket.id,
      });
      setCancelTargetTicket(null);
    } catch (err: unknown) {
      setActionError(formatHostQueueActionError(err));
      setCancelTargetTicket(null);
    } finally {
      cancellingRef.current = false;
      setCancellingTicketId(null);
    }
  };

  const headerBar = (
    <div className="flex items-center justify-between gap-2 -mx-1">
      <div className="flex items-center space-x-3 min-w-0">
        <button
          type="button"
          onClick={goBack}
          aria-label="Go back"
          className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
        >
          <ArrowLeft className="w-5 h-5 text-cyan-400" />
          <span className="text-xs font-semibold">Back</span>
        </button>
        <div className="min-w-0">
          <h1 className="text-base font-bold text-white truncate">
            {event ? event.title : 'Host Management'}
          </h1>
          <span className="text-[11px] text-slate-400">From Host Hub</span>
        </div>
      </div>

      {event && (
        <button
          type="button"
          onClick={() => void loadDashboard()}
          aria-label="Refresh dashboard"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#131127] border border-white/10 text-slate-300 hover:text-white shrink-0"
        >
          <RefreshCw className="w-4 h-4 text-cyan-400" />
        </button>
      )}
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5 pb-8" data-testid="host-dashboard-loading">
        {headerBar}
        <div className="p-6 rounded-2xl bg-[#131127] border border-white/10 flex items-center gap-2 text-xs text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading live queue dashboard...</span>
        </div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="space-y-5 pb-8">
        {headerBar}
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-rose-500/30 text-center space-y-3"
          role="alert"
          data-testid={error?.isForbidden ? 'host-dashboard-forbidden' : 'host-dashboard-error'}
        >
          {error?.isForbidden ? (
            <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
          ) : (
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          )}
          <p className="text-xs text-slate-300">{error?.message || 'Unable to load event.'}</p>
          {!error?.isForbidden && (
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const sessionStatus = session?.status || 'INACTIVE';
  const currentTicket = resolveCurrentCalledTicket(session, calledTickets);

  return (
    <div className="space-y-5 pb-8" data-testid="host-dashboard-screen">
      {headerBar}

      {/* Event Summary & Quick Links */}
      <section className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold">
            {isAppointment ? 'APPOINTMENT' : 'LIVE QUEUE'}
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-semibold text-slate-300">
            {event.status}
          </span>
        </div>

        <h2 className="text-lg font-bold text-white">{event.title}</h2>
        <div className="space-y-1 text-xs text-slate-400">
          {event.location?.placeName && (
            <p className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>{event.location.placeName}</span>
            </p>
          )}
          <p className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>Timezone: {event.timezone}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => pushRoute({ name: 'host-edit-event', eventId: event.id })}
            data-testid="dashboard-edit-event-btn"
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Edit3 className="w-4 h-4 text-indigo-400" />
            <span>Edit Event</span>
          </button>
          <button
            type="button"
            onClick={() => pushRoute({ name: 'event-detail', eventId: event.id })}
            data-testid="dashboard-view-public-btn"
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-4 h-4 text-cyan-400" />
            <span>Public Page</span>
          </button>
        </div>
      </section>

      {isAppointment ? (
        <HostAppointmentsPanel
          eventId={event.id}
          eventTimezone={event.timezone || 'UTC'}
        />
      ) : (
        <>
          {/* Session Control Panel */}
          <section
            className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl"
            data-testid="host-session-controls"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Today&apos;s Session ({sessionId})
                </span>
                <span
                  data-testid="host-session-status-badge"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                    sessionStatus === 'ACTIVE'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : sessionStatus === 'PAUSED'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : sessionStatus === 'ENDED'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-slate-800 text-slate-300 border-white/10'
                  }`}
                >
                  {sessionStatus === 'ACTIVE' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                  <span>Session {sessionStatus}</span>
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-slate-400 block">Waiting</span>
                <span className="text-lg font-black text-cyan-300" data-testid="host-waiting-count">
                  {waitingTickets.length}
                </span>
              </div>
            </div>

            {sessionStatus === 'PAUSED' && (
              <div
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200"
                data-testid="host-queue-paused-banner"
              >
                Queue calling is paused and new joins are blocked. Waiting tickets preserve their positions.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {(!session || sessionStatus === 'INACTIVE' || sessionStatus === 'SCHEDULED') && (
                <button
                  type="button"
                  disabled={sessionAction !== null}
                  onClick={() => void handleSessionMutation('start')}
                  data-testid="start-session-btn"
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {sessionAction === 'start' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>{sessionAction === 'start' ? 'Starting...' : 'Start Queue Session'}</span>
                </button>
              )}

              {sessionStatus === 'ACTIVE' && (
                <>
                  <button
                    type="button"
                    disabled={sessionAction !== null}
                    onClick={() => void handleSessionMutation('pause')}
                    data-testid="pause-session-btn"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Pause className="w-4 h-4" />
                    <span>{sessionAction === 'pause' ? 'Pausing...' : 'Pause Queue'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sessionAction !== null}
                    onClick={() => setShowEndSessionModal(true)}
                    data-testid="end-session-btn"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Square className="w-4 h-4" />
                    <span>End Session</span>
                  </button>
                </>
              )}

              {sessionStatus === 'PAUSED' && (
                <>
                  <button
                    type="button"
                    disabled={sessionAction !== null}
                    onClick={() => void handleSessionMutation('resume')}
                    data-testid="resume-session-btn"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" />
                    <span>{sessionAction === 'resume' ? 'Resuming...' : 'Resume Queue'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sessionAction !== null}
                    onClick={() => setShowEndSessionModal(true)}
                    data-testid="end-session-btn"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Square className="w-4 h-4" />
                    <span>End Session</span>
                  </button>
                </>
              )}

              {sessionStatus === 'ENDED' && (
                <p className="text-xs text-slate-400" data-testid="session-ended-notice">
                  Session ended for today.
                </p>
              )}
            </div>
          </section>

          {(subError || actionError) && (
            <div
              role="alert"
              data-testid="host-queue-error"
              className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{actionError || subError}</span>
            </div>
          )}

          {/* Currently Serving Panel */}
          <section
            className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3.5 shadow-xl"
            data-testid="host-currently-serving"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Megaphone className="w-4 h-4 text-cyan-400" />
              <span>Currently Serving</span>
            </h3>

            {currentTicket ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div
                      className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 to-indigo-400 font-mono"
                      data-testid="serving-ticket-token"
                    >
                      {currentTicket.queueData?.displayToken || 'Called'}
                    </div>
                    <p className="text-sm font-semibold text-white">
                      {currentTicket.attendee?.name || 'Attendee'}
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                      CALLED
                    </span>
                    {getValidWaitTimeLabel(currentTicket) && (
                      <p className="text-[11px] text-slate-400">
                        {getValidWaitTimeLabel(currentTicket)}
                      </p>
                    )}
                  </div>
                </div>

                {Array.isArray(currentTicket.intakeResponses) &&
                  currentTicket.intakeResponses.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIntakeId((prev) =>
                            prev === currentTicket.id ? null : currentTicket.id
                          )
                        }
                        className="min-h-[36px] px-3 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>Intake ({currentTicket.intakeResponses.length})</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${
                            expandedIntakeId === currentTicket.id ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {expandedIntakeId === currentTicket.id && (
                        <div className="mt-2 p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1.5 text-xs">
                          {currentTicket.intakeResponses.map((item) => (
                            <div key={item.questionId}>
                              <span className="text-slate-400 block text-[11px]">
                                {item.questionLabel || item.questionText || 'Question'}
                              </span>
                              <span className="text-white font-medium">
                                {item.answer ??
                                  (Array.isArray(item.value) ? item.value.join(', ') : item.value) ??
                                  ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={resolvingAction !== null}
                    onClick={() => void handleResolveTicket('complete', currentTicket.id)}
                    data-testid="complete-ticket-btn"
                    className="min-h-[44px] px-2.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{resolvingAction === 'complete' ? '...' : 'Complete'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={resolvingAction !== null}
                    onClick={() => void handleResolveTicket('skip', currentTicket.id)}
                    data-testid="skip-ticket-btn"
                    className="min-h-[44px] px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>{resolvingAction === 'skip' ? '...' : 'Skip'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={resolvingAction !== null}
                    onClick={() => void handleResolveTicket('noshow', currentTicket.id)}
                    data-testid="noshow-ticket-btn"
                    className="min-h-[44px] px-2.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>{resolvingAction === 'noshow' ? '...' : 'No-Show'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-center py-2">
                <p className="text-xs text-slate-400">
                  {sessionStatus === 'ACTIVE'
                    ? 'No ticket currently being served.'
                    : 'Start or resume the session to call the next attendee.'}
                </p>
                {sessionStatus === 'ACTIVE' && (
                  <button
                    type="button"
                    disabled={callingNext || waitingTickets.length === 0}
                    onClick={() => void handleCallNext()}
                    data-testid="call-next-btn"
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
                  >
                    {callingNext ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>{callingNext ? 'Calling Next...' : 'Call Next Attendee'}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Waiting Queue List */}
          <section
            className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl"
            data-testid="host-waiting-queue"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Up Next</span>
              </h3>
              <span className="text-xs font-semibold text-cyan-300">
                {waitingTickets.length} waiting
              </span>
            </div>

            {waitingTickets.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4" data-testid="host-waiting-empty">
                No attendees currently waiting in the queue.
              </p>
            ) : (
              <div className="space-y-2.5">
                {waitingTickets.map((ticket, index) => (
                  <div
                    key={ticket.id}
                    data-testid={`waiting-ticket-row-${ticket.id}`}
                    className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold flex items-center justify-center shrink-0">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white font-mono">
                          {ticket.queueData?.displayToken || `#${index + 1}`}
                        </p>
                        <p className="text-xs text-slate-300 truncate">
                          {ticket.attendee?.name || 'Attendee'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={cancellingTicketId !== null}
                      onClick={() => setCancelTargetTicket(ticket)}
                      data-testid={`cancel-waiting-btn-${ticket.id}`}
                      aria-label={`Cancel ticket ${ticket.queueData?.displayToken || ''}`}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Host Announcements & Attendee Feedback (Shared across Live Queue & Appointment modes) */}
      <HostAnnouncementPanel eventId={event.id} />
      <HostFeedbackPanel eventId={event.id} />

      {/* End Session Confirmation Modal */}
      {showEndSessionModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-session-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#131127] border border-white/10 p-5 shadow-2xl space-y-4">
            <h3 id="end-session-modal-title" className="text-sm font-bold text-white">
              End Queue Session?
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Ending today&apos;s session closes the live queue and prevents further calls for today.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={sessionAction !== null}
                onClick={() => setShowEndSessionModal(false)}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold"
              >
                Keep Active
              </button>
              <button
                type="button"
                disabled={sessionAction !== null}
                onClick={() => void handleSessionMutation('end')}
                data-testid="confirm-end-session-btn"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {sessionAction === 'end' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span>Yes, End Session</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Waiting Ticket Confirmation Modal */}
      {cancelTargetTicket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-waiting-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#131127] border border-white/10 p-5 shadow-2xl space-y-4">
            <h3 id="cancel-waiting-modal-title" className="text-sm font-bold text-white">
              Cancel Waiting Ticket?
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Cancel ticket{' '}
              <strong className="text-white">
                {cancelTargetTicket.queueData?.displayToken || 'this ticket'}
              </strong>{' '}
              ({cancelTargetTicket.attendee?.name || 'Attendee'})? This removes them from the waiting queue.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={cancellingTicketId !== null}
                onClick={() => setCancelTargetTicket(null)}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold"
              >
                Keep Waiting
              </button>
              <button
                type="button"
                disabled={cancellingTicketId !== null}
                onClick={() => void handleConfirmCancelWaiting()}
                data-testid="confirm-cancel-waiting-btn"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                {cancellingTicketId ? 'Cancelling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
