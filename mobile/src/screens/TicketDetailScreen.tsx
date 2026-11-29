import { useState, useEffect, type FC } from 'react';
import {
  ArrowLeft,
  Ticket,
  Clock,
  MapPin,
  RefreshCw,
  XCircle,
  AlertTriangle,
  Radio,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { useLiveTicket } from '../hooks/useLiveTicket';
import { useMyTickets } from '../hooks/useMyTickets';
import { trpc } from '../lib/api';
import { EventRatingSection } from '../components/ratings/EventRatingSection';
import {
  getCompatibleTelemetrySamples,
  parseServiceTelemetry,
  TFJS_MIN_OBSERVATIONS,
  type WaitTimePrediction,
} from '../../../ml/features';
import { predictAdaptiveWaitTime, predictWaitSynchronously } from '../../../ml/predictor';

interface TicketDetailScreenProps {
  eventId: string;
  ticketId: string;
  originatingTab: string;
}

/**
 * Formats ticket loading/subscription errors into safe, user-facing copy
 * without exposing raw Firebase, Firestore, network, or account details.
 */
export function formatTicketUnavailableError(rawError?: string | null): string {
  if (!rawError) {
    return 'This ticket could not be found or you do not have permission to view it.';
  }

  const lower = rawError.toLowerCase();

  if (lower.includes('not found')) {
    return 'This ticket could not be found. It may have been removed or is no longer available.';
  }

  if (
    lower.includes('not authorized') ||
    lower.includes('permission') ||
    lower.includes('forbidden') ||
    lower.includes('unauthorized')
  ) {
    return 'You do not have permission to view this ticket.';
  }

  if (
    lower.includes('network') ||
    lower.includes('connection') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch')
  ) {
    return 'Unable to load ticket details due to a network connection issue. Please check your connection and try again.';
  }

  return 'This ticket could not be found or you do not have permission to view it.';
}

export const TicketDetailScreen: FC<TicketDetailScreenProps> = ({
  eventId,
  ticketId,
  originatingTab,
}) => {
  const { goBack, selectTab } = useNavigation();
  const {
    ticket,
    session,
    peopleAhead,
    serviceTelemetry = null,
    eventTimezone = 'UTC',
    loading: liveLoading,
    error: liveError,
    isLive,
    refreshWaitPosition,
  } = useLiveTicket(eventId, ticketId);
  const {
    activeTickets,
    historyTickets,
    loading: ticketsLoading,
    refresh: refreshMyTickets,
  } = useMyTickets();

  // Find static metadata (eventTitle, host, location, etc.) from cached activity lists
  const matchedTicket =
    activeTickets.find((t) => t.id === ticketId) ||
    historyTickets.find((t) => t.id === ticketId);

  // Cancellation state
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelled, setIsCancelled] = useState(false);

  const { registerModal } = useNavigation();
  useEffect(() => {
    if (!showCancelModal) return;
    return registerModal(() => setShowCancelModal(false));
  }, [showCancelModal, registerModal]);

  const hasData = Boolean(ticket || matchedTicket);
  const isLoading = !liveError && (liveLoading || ticketsLoading) && !hasData;

  // Never assume WAITING when ticket data is unavailable or status is absent
  const effectiveStatus = isCancelled
    ? 'CANCELLED'
    : ticket?.status || matchedTicket?.status || 'UNKNOWN';

  const effectiveToken =
    ticket?.queueData?.displayToken ||
    matchedTicket?.displayToken ||
    (ticket?.queueData?.tokenSequence ? `#${ticket.queueData.tokenSequence}` : null) ||
    (matchedTicket?.tokenSequence ? `#${matchedTicket.tokenSequence}` : null) ||
    '—';

  const eventTitle = matchedTicket?.eventTitle || 'Queue Ticket';
  const eventCategory = matchedTicket?.eventCategory || 'Walk-in Queue';
  const hostDisplayName = matchedTicket?.hostDisplayName;
  const locationName =
    matchedTicket && 'location' in matchedTicket ? matchedTicket.location?.placeName : undefined;

  const isWaiting = effectiveStatus === 'WAITING';
  const isNext = effectiveStatus === 'NEXT';
  const isCalled = effectiveStatus === 'CALLED';
  const isTerminal = ['COMPLETED', 'SKIPPED', 'NO_SHOW', 'CANCELLED'].includes(effectiveStatus);

  const serviceTimeMins = session?.effectiveQueueConfig?.defaultServiceTimeMins ?? null;
  const currentlyServingSeq = session?.queueState?.currentlyServingSequence ?? 0;
  const activeWaitingCount =
    typeof session?.queueState?.activeWaitingCount === 'number'
      ? session.queueState.activeWaitingCount
      : null;
  const activeServiceStartedAtMs =
    typeof session?.queueState?.activeServiceStartedAtMs === 'number'
      ? session.queueState.activeServiceStartedAtMs
      : null;

  const syncPrediction = predictWaitSynchronously({
    eventId,
    ticketStatus: effectiveStatus,
    peopleAhead: typeof peopleAhead === 'number' ? peopleAhead : null,
    currentlyServingSequence: currentlyServingSeq,
    activeWaitingCount,
    activeServiceStartedAtMs,
    configuredServiceTimeMins: serviceTimeMins,
    timezone: eventTimezone,
    telemetry: serviceTelemetry,
  });

  const parsedTelemetry = serviceTelemetry ? parseServiceTelemetry(serviceTelemetry) : null;
  const compatibleSampleCount = parsedTelemetry
    ? getCompatibleTelemetrySamples(parsedTelemetry).length
    : 0;
  const mlEligibilityKey =
    isWaiting &&
    typeof peopleAhead === 'number' &&
    typeof activeWaitingCount === 'number' &&
    compatibleSampleCount >= TFJS_MIN_OBSERVATIONS
      ? `${eventId}|p=${peopleAhead}|w=${activeWaitingCount}|s=${currentlyServingSeq}|a=${activeServiceStartedAtMs ?? ''}|n=${compatibleSampleCount}|t=${serviceTelemetry?.totalValidServiceMins ?? 0}|c=${serviceTimeMins ?? ''}`
      : null;

  const [mlPredictionState, setMlPredictionState] = useState<{
    key: string;
    prediction: WaitTimePrediction;
  } | null>(null);

  useEffect(() => {
    if (!mlEligibilityKey) return;
    let cancelled = false;
    void predictAdaptiveWaitTime({
      eventId,
      ticketStatus: 'WAITING',
      peopleAhead: typeof peopleAhead === 'number' ? peopleAhead : null,
      currentlyServingSequence: currentlyServingSeq,
      activeWaitingCount,
      activeServiceStartedAtMs,
      configuredServiceTimeMins: serviceTimeMins,
      timezone: eventTimezone,
      telemetry: serviceTelemetry,
    })
      .then((prediction) => {
        if (!cancelled) {
          setMlPredictionState({ key: mlEligibilityKey, prediction });
        }
      })
      .catch(() => {
        // Silent recovery: syncPrediction stays active
      });
    return () => {
      cancelled = true;
    };
  }, [
    mlEligibilityKey,
    eventId,
    peopleAhead,
    currentlyServingSeq,
    activeWaitingCount,
    activeServiceStartedAtMs,
    serviceTimeMins,
    eventTimezone,
    serviceTelemetry,
  ]);

  const effectivePrediction =
    mlEligibilityKey && mlPredictionState?.key === mlEligibilityKey
      ? mlPredictionState.prediction
      : syncPrediction;
  const estimatedWaitText =
    effectivePrediction.status === 'UNAVAILABLE' ? 'Unavailable' : effectivePrediction.displayText;

  const intakeResponses = Array.isArray(ticket?.intakeResponses) ? ticket.intakeResponses : [];

  const handleCancelTicket = async () => {
    if (isCancelling) return;
    setIsCancelling(true);
    setCancelError(null);

    try {
      await trpc.tickets.cancelTicket.mutate({ eventId, ticketId });
      setIsCancelled(true);
      setShowCancelModal(false);
      await refreshMyTickets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel ticket';
      setCancelError(msg);
    } finally {
      setIsCancelling(false);
    }
  };

  const renderHeader = (title: string, showLiveBadge = false) => (
    <div className="flex items-center justify-between -mx-1">
      <div className="flex items-center space-x-3 min-w-0">
        <button
          type="button"
          onClick={goBack}
          aria-label="Go back"
          className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0"
        >
          <ArrowLeft className="w-5 h-5 text-indigo-400" />
          <span className="text-xs font-semibold">Back</span>
        </button>

        <div className="min-w-0">
          <h2 className="text-base font-bold text-white truncate">{title}</h2>
          <span className="text-[11px] text-slate-400">
            From {originatingTab === 'activity' ? 'My Activity' : originatingTab}
          </span>
        </div>
      </div>

      {/* Live Sync Status Indicator */}
      {showLiveBadge && (
        <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-medium shrink-0">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Live Sync</span>
        </div>
      )}
    </div>
  );

  const renderLocationCard = (locationLabel?: string) =>
    locationLabel ? (
      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs">
        <div className="flex justify-between items-center text-slate-400">
          <span className="text-slate-500 flex items-center space-x-1">
            <MapPin className="w-3.5 h-3.5 text-slate-500" />
            <span>Location:</span>
          </span>
          <span className="text-slate-300 truncate max-w-[200px]">{locationLabel}</span>
        </div>
      </div>
    ) : null;

  if (isLoading) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        {renderHeader('Ticket Details')}

        <div
          className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse space-y-4"
          data-testid="ticket-loading"
          aria-busy="true"
        >
          <div className="flex justify-between items-center">
            <div className="h-5 w-24 bg-slate-800 rounded" />
            <div className="h-6 w-20 bg-slate-800 rounded-full" />
          </div>
          <div className="py-4 space-y-2 text-center">
            <div className="h-4 w-20 bg-slate-800 rounded mx-auto" />
            <div className="h-10 w-32 bg-slate-800 rounded mx-auto" />
            <div className="h-4 w-28 bg-slate-800 rounded mx-auto" />
          </div>
          <div className="h-16 bg-slate-950/60 rounded-xl" />
        </div>
      </div>
    );
  }

  if (liveError || !hasData) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        {renderHeader('Ticket Details')}

        <div
          className="p-6 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-4"
          data-testid="ticket-unavailable"
          role="alert"
        >
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white">Ticket Unavailable</h3>
            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
              {formatTicketUnavailableError(liveError)}
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => selectTab('activity')}
              className="w-full flex items-center justify-center px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <span>Return to My Activity</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Navigation Bar with Back Button */}
      {renderHeader(eventTitle, isLive && !isTerminal)}

      {/* Session Alerts (e.g. Host Paused Queue) */}
      {session?.status === 'PAUSED' && !isTerminal && (
        <div
          role="alert"
          className="flex items-start space-x-3 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300"
        >
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-amber-200">Queue Temporarily Paused</p>
            <p className="text-amber-300/80">
              The host has temporarily paused calling numbers. Service will resume shortly.
            </p>
          </div>
        </div>
      )}

      {session?.status === 'ENDED' && !isTerminal && (
        <div
          role="alert"
          className="flex items-start space-x-3 p-3.5 rounded-2xl bg-slate-800/80 border border-slate-700 text-slate-300"
        >
          <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-white">Queue Session Concluded</p>
            <p className="text-slate-400">This queue session has officially ended for today.</p>
          </div>
        </div>
      )}

      {/* Hero Live Token & Status Card */}
      <div
        className={`p-5 rounded-2xl border shadow-xl space-y-4 transition-all ${
          isCalled
            ? 'bg-gradient-to-b from-emerald-950/40 via-slate-900 to-slate-900 border-emerald-500/40 shadow-emerald-950/20'
            : isNext
            ? 'bg-gradient-to-b from-indigo-950/40 via-slate-900 to-slate-900 border-indigo-500/40 shadow-indigo-950/20'
            : isWaiting
            ? 'bg-gradient-to-b from-amber-950/20 via-slate-900 to-slate-900 border-amber-500/20'
            : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold">
            <Ticket className="w-3.5 h-3.5 text-indigo-400" />
            <span>{eventCategory}</span>
          </div>

          {/* Dynamic Status Badge */}
          {isCalled ? (
            <span className="inline-flex items-center space-x-1 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold text-xs animate-pulse">
              <Radio className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
              <span>NOW SERVING</span>
            </span>
          ) : isNext ? (
            <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-bold text-xs">
              NEXT IN LINE
            </span>
          ) : isWaiting ? (
            <span className="px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold text-xs">
              WAITING
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium text-xs">
              {effectiveStatus}
            </span>
          )}
        </div>

        {/* Hero Token Display */}
        <div className="text-center py-4 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Your Token
          </span>
          <div className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-300 via-cyan-200 to-white tracking-tight font-mono">
            {effectiveToken}
          </div>
          {hostDisplayName && (
            <p className="text-xs text-slate-400 pt-1">
              Hosted by <span className="text-slate-300 font-medium">{hostDisplayName}</span>
            </p>
          )}
        </div>

        {/* Live Wait Position & Instructions */}
        {isCalled ? (
          <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-center space-y-1.5">
            <div className="flex items-center justify-center space-x-2 text-emerald-300">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              <span className="text-sm font-bold">It&apos;s Your Turn!</span>
            </div>
            <p className="text-xs text-emerald-300/90 leading-relaxed">
              Please proceed to the service counter immediately. Have your token ready.
            </p>
          </div>
        ) : isNext ? (
          <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-500/30 text-center space-y-1.5">
            <div className="flex items-center justify-center space-x-2 text-indigo-200">
              <Clock className="w-5 h-5 text-indigo-400" />
              <span className="text-sm font-bold">You&apos;re Next in Line!</span>
            </div>
            <p className="text-xs text-indigo-300/90 leading-relaxed">
              Prepare to be called shortly. Please remain nearby.
            </p>
          </div>
        ) : isWaiting ? (
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-2.5">
            <div className="flex items-center justify-center space-x-1.5 text-slate-400">
              <Clock className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                Estimated Queue Position
              </span>
            </div>

            <div className="text-lg font-bold text-white">
              {peopleAhead === 0 ? (
                <span className="text-emerald-400">You&apos;re at the front of the line</span>
              ) : typeof peopleAhead === 'number' && peopleAhead === 1 ? (
                <span>1 person ahead of you</span>
              ) : typeof peopleAhead === 'number' && peopleAhead > 1 ? (
                <span>{peopleAhead} people ahead of you</span>
              ) : (
                <span className="text-slate-400 text-sm font-normal">
                  {liveLoading ? 'Connecting to queue...' : 'Calculating queue position...'}
                </span>
              )}
            </div>

            <div className="space-y-1">
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs"
                data-testid="ticket-estimated-wait"
              >
                <span className="text-slate-400">Est. Wait:</span>
                <span className="font-semibold text-cyan-300">{estimatedWaitText}</span>
              </div>
              {effectivePrediction.sourceLabel && (
                <p
                  data-testid="mobile-wait-source-label"
                  className="text-[10px] text-slate-400"
                >
                  {effectivePrediction.sourceLabel} • Approx.
                </p>
              )}
            </div>

            <div className="flex justify-center pt-0.5">
              <button
                type="button"
                onClick={() => void refreshWaitPosition()}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors min-h-[44px]"
                aria-label="Refresh queue position"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                <span>Refresh Position</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-300">
              {effectiveStatus === 'COMPLETED'
                ? 'Visit Completed'
                : effectiveStatus === 'CANCELLED'
                ? 'Ticket Cancelled'
                : effectiveStatus === 'NO_SHOW'
                ? 'Marked as No-Show'
                : 'Visit Concluded'}
            </p>
            <p className="text-xs text-slate-400">
              {effectiveStatus === 'CANCELLED'
                ? 'This ticket was cancelled and is no longer valid in the queue.'
                : 'This visit has concluded. Thank you for using QueueFlow.'}
            </p>
          </div>
        )}

        {/* Location */}
        {renderLocationCard(locationName)}

        {/* Private Attendee Intake Summary (only when responses exist) */}
        {intakeResponses.length > 0 && (
          <div
            className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5"
            data-testid="ticket-intake-summary"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
              <FileText className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Intake Summary</span>
            </div>
            <div className="space-y-2">
              {intakeResponses.map((item) => {
                const label = item.questionLabel || item.questionText || 'Question';
                const val =
                  item.answer ??
                  (Array.isArray(item.value) ? item.value.join(', ') : item.value) ??
                  '';
                return (
                  <div key={item.questionId} className="text-xs space-y-0.5">
                    <p className="text-slate-400">{label}</p>
                    <p className="text-slate-100 font-medium break-words">{val}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Cancellation Action Button: Only visible when status is strictly WAITING */}
        {isWaiting && !isCancelled && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowCancelModal(true)}
              className="w-full flex items-center justify-center space-x-2 px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              aria-label="Cancel queue ticket"
            >
              <XCircle className="w-4 h-4 text-rose-400" />
              <span>Cancel Queue Ticket</span>
            </button>
          </div>
        )}

        {/* Return to My Activity button for terminal tickets */}
        {isTerminal && (
          <div className="pt-1">
            <button
              type="button"
              onClick={goBack}
              className="w-full flex items-center justify-center space-x-2 px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors min-h-[48px]"
            >
              <span>Return to My Activity</span>
            </button>
          </div>
        )}
      </div>

      {/* Event Rating & Attendee Feedback Section */}
      <EventRatingSection
        eventId={eventId}
        eventTitle={eventTitle}
        isVisitCompleted={effectiveStatus === 'COMPLETED'}
      />

      {/* Accessible Confirmation Modal for Cancellation */}
      {showCancelModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-ticket-title"
          aria-describedby="cancel-ticket-description"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="cancel-ticket-title" className="text-sm font-bold text-white">
                  Cancel Queue Ticket?
                </h3>
                <p className="text-xs text-slate-400">
                  Token: <span className="font-mono font-semibold text-rose-400">{effectiveToken}</span>
                </p>
              </div>
            </div>

            <p id="cancel-ticket-description" className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to cancel your place in line? Your token will be permanently
              invalidated and you will lose your spot in this queue.
            </p>

            {cancelError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/80 text-xs text-rose-300"
              >
                {cancelError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => {
                  setShowCancelModal(false);
                  setCancelError(null);
                }}
                className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors min-h-[44px] disabled:opacity-50"
              >
                Keep Spot
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleCancelTicket}
                className="flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors min-h-[44px] disabled:opacity-50"
              >
                {isCancelling ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Cancelling...</span>
                  </>
                ) : (
                  <span>Yes, Cancel</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
