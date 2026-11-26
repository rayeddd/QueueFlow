import { useState, useEffect, useCallback, type FC, type FormEvent } from 'react';
import {
  ArrowLeft,
  Users,
  Clock,
  MapPin,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Ticket,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation, type NavTab } from '../context/NavigationContext';
import { useMyTickets } from '../hooks/useMyTickets';
import {
  fetchEventDetail,
  trpc,
  isLiveQueueEvent,
  type EventDetailItem,
  type ActiveTicketSummary,
} from '../lib/api';
import { validateAttendeeIntake } from '../lib/intake';
import { IntakeQuestionnaire } from '../components/intake/IntakeQuestionnaire';

export interface JoinQueueScreenProps {
  eventId: string;
  originatingTab: NavTab;
}

export const JoinQueueScreen: FC<JoinQueueScreenProps> = ({
  eventId,
  originatingTab,
}) => {
  const { user, ensureAnonymousUser } = useAuth();
  const { goBack, replaceRoute } = useNavigation();
  const { refresh: refreshMyTickets } = useMyTickets();

  const [event, setEvent] = useState<EventDetailItem | null>(null);
  const [activeTicket, setActiveTicket] = useState<ActiveTicketSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState(() => user?.displayName?.trim() || '');
  const [phone, setPhone] = useState('');
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [intakeErrors, setIntakeErrors] = useState<Record<string, string>>({});
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadJoinContext = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);

    try {
      await ensureAnonymousUser();
      const [detail, existingActive] = await Promise.all([
        fetchEventDetail(eventId, signal),
        trpc.tickets.getMyActiveTicket.query({ eventId }).catch(() => null),
      ]);
      if (signal?.aborted) return;
      setEvent(detail);
      setActiveTicket(existingActive);
      setLoading(false);
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      setEvent(null);
      setLoadError(err instanceof Error ? err.message : 'Unable to load queue details.');
      setLoading(false);
    }
  }, [eventId, ensureAnonymousUser]);

  useEffect(() => {
    const controller = new AbortController();
    void loadJoinContext(controller.signal);
    return () => controller.abort();
  }, [loadJoinContext]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!event || isSubmitting) return;

    setNameError(null);
    setSubmitError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError('Please enter your full name.');
      return;
    }

    const intakeValidation = validateAttendeeIntake(event.intakeSchema, intakeAnswers);
    setIntakeErrors(intakeValidation.errors);
    if (!intakeValidation.isValid) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await trpc.tickets.joinQueue.mutate({
        eventId: event.id,
        name: trimmedName,
        phone: phone.trim() ? phone.trim() : undefined,
        intakeResponses:
          intakeValidation.formattedResponses.length > 0
            ? intakeValidation.formattedResponses
            : undefined,
      });

      void refreshMyTickets();
      replaceRoute({
        name: 'ticket-detail',
        eventId: event.id,
        ticketId: result.ticketId,
      });
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to join this queue right now.'
      );
      setIsSubmitting(false);
    }
  };

  const renderTopBar = (title: string) => (
    <div className="flex items-center space-x-3 -mx-1">
      <button
        type="button"
        onClick={goBack}
        aria-label="Go back"
        className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-[#131127] border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
      >
        <ArrowLeft className="w-5 h-5 text-cyan-400" />
        <span className="text-xs font-semibold">Back</span>
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="text-base font-bold text-white truncate">{title}</h1>
        <span className="text-[11px] text-slate-400 capitalize">From {originatingTab}</span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5" data-testid="join-queue-loading" aria-busy="true">
        {renderTopBar('Join Live Queue')}
        <div className="p-6 rounded-2xl bg-[#131127] border border-white/10 animate-pulse space-y-4">
          <div className="h-5 w-2/3 bg-white/10 rounded" />
          <div className="h-10 w-full bg-white/5 rounded-xl" />
          <div className="h-10 w-full bg-white/5 rounded-xl" />
          <div className="h-12 w-full bg-white/10 rounded-xl" />
        </div>
      </div>
    );
  }

  if (loadError || !event) {
    return (
      <div className="space-y-5" data-testid="join-queue-error">
        {renderTopBar('Join Live Queue')}
        <div role="alert" className="p-6 rounded-2xl bg-[#131127] border border-white/10 text-center space-y-4">
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Queue Unavailable</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {loadError || 'This event queue could not be loaded.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadJoinContext()}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/30 text-cyan-200 text-xs font-semibold inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Try Again</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeTicket) {
    return (
      <div className="space-y-5" data-testid="join-queue-active-ticket">
        {renderTopBar(event.title)}
        <div className="p-6 rounded-2xl bg-[#131127] border border-cyan-500/30 text-center space-y-4 shadow-xl">
          <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mx-auto">
            <Ticket className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">You&apos;re Already in This Queue</h2>
            <p className="text-xs text-slate-300">
              Active Ticket: <span className="font-bold text-cyan-300">{activeTicket.displayToken || 'Assigned'}</span> ({activeTicket.status})
            </p>
          </div>
          <button
            type="button"
            data-testid="view-existing-ticket-button"
            onClick={() =>
              replaceRoute({
                name: 'ticket-detail',
                eventId: event.id,
                ticketId: activeTicket.ticketId,
              })
            }
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <span>View My Ticket</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const queueEligible = event.status === 'ACTIVE' && isLiveQueueEvent(event);
  if (!queueEligible) {
    return (
      <div className="space-y-5" data-testid="join-queue-ineligible">
        {renderTopBar(event.title)}
        <div role="alert" className="p-6 rounded-2xl bg-[#131127] border border-white/10 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="text-base font-bold text-white">Queue Joining Unavailable</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            {event.status !== 'ACTIVE'
              ? 'This event is not currently accepting queue entries.'
              : 'This event uses scheduled appointments rather than a walk-in queue.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6" data-testid={`join-queue-screen-${event.id}`}>
      {renderTopBar('Join Live Queue')}

      {/* Event Summary */}
      <section className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-2 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 uppercase tracking-wider">
            Live Queue
          </span>
          {event.defaultQueueConfig?.defaultServiceTimeMins && (
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              ~{event.defaultQueueConfig.defaultServiceTimeMins} min / visit
            </span>
          )}
        </div>
        <h2 className="text-base font-bold text-white">{event.title}</h2>
        {event.location?.placeName && (
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{event.location.placeName}</span>
          </p>
        )}
      </section>

      {/* Join Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-4 shadow-xl"
      >
        <div className="space-y-1.5">
          <label htmlFor="join-queue-name" className="text-xs font-semibold text-slate-200 block">
            Full Name <span className="text-rose-400">*</span>
          </label>
          <input
            id="join-queue-name"
            type="text"
            value={name}
            disabled={isSubmitting}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            placeholder="Enter your name"
            className="w-full min-h-[44px] rounded-xl bg-[#0B0A1A] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
          />
          {nameError && (
            <p role="alert" className="text-[11px] text-rose-300 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>{nameError}</span>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="join-queue-phone" className="text-xs font-semibold text-slate-200 block">
            Phone Number <span className="text-slate-500 font-normal">(Optional)</span>
          </label>
          <input
            id="join-queue-phone"
            type="tel"
            value={phone}
            disabled={isSubmitting}
            maxLength={20}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+1 555 010 9999"
            className="w-full min-h-[44px] rounded-xl bg-[#0B0A1A] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
          />
        </div>

        <IntakeQuestionnaire
          questions={event.intakeSchema}
          answers={intakeAnswers}
          errors={intakeErrors}
          disabled={isSubmitting}
          onChange={(qId, value) => {
            setIntakeAnswers((prev) => ({ ...prev, [qId]: value }));
            if (intakeErrors[qId]) {
              setIntakeErrors((prev) => {
                const next = { ...prev };
                delete next[qId];
                return next;
              });
            }
          }}
        />

        {submitError && (
          <div
            role="alert"
            data-testid="join-queue-submit-error"
            className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          data-testid="confirm-join-queue-button"
          className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Joining Queue...</span>
            </>
          ) : (
            <>
              <Users className="w-4 h-4" />
              <span>Confirm and Join Queue</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
};

