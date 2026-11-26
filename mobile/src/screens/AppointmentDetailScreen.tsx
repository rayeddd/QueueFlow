import { useState, useEffect, type FC } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  RefreshCw,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  Globe,
  Radio,
  Navigation,
  ExternalLink,
  User,
  FileText,
} from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { useLiveTicket } from '../hooks/useLiveTicket';
import { useMyTickets } from '../hooks/useMyTickets';
import { fetchEventDetail, trpc, type EventDetailItem } from '../lib/api';
import { formatAppointmentDate } from '../lib/date-utils';
import { buildVenueDirectionsUrl } from '../lib/directions';
import { getTicketTimezoneDetails, getAttendeeTimezone } from '../lib/schedule';
import { EventRatingSection } from '../components/ratings/EventRatingSection';

interface AppointmentDetailScreenProps {
  eventId: string;
  ticketId: string;
  originatingTab: string;
}

/**
 * Formats appointment cancellation errors into safe, human-friendly user messages.
 * Never leaks raw backend, Firebase, tRPC, stack, or infrastructure error messages in the UI.
 */
export function formatAppointmentCancelError(err: unknown): string {
  if (!err || !(err instanceof Error)) {
    return 'Unable to cancel appointment. Please try again later.';
  }

  const rawMessage = err.message || '';
  const lower = rawMessage.toLowerCase();

  // 1. Cancellation policy rejection
  if (
    lower.includes('cancellation is not permitted') ||
    lower.includes('allowcancellation') ||
    lower.includes('cancellation not allowed')
  ) {
    return "Cancellation is not permitted for this event's appointments.";
  }

  // 2. Appointment status conflicts
  if (
    lower.includes('cannot cancel appointment') ||
    lower.includes('only booked') ||
    lower.includes('already been rescheduled') ||
    lower.includes('already checked in') ||
    lower.includes('terminal status')
  ) {
    return 'This appointment cannot be cancelled because its status has changed. Only active bookings can be cancelled.';
  }

  // 3. Authorization failures
  if (
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('permission')
  ) {
    return 'You are not authorized to cancel this appointment.';
  }

  // 4. Network failures
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('connection')
  ) {
    return 'Network connection error. Please verify your connection and try again.';
  }

  // 5. Unexpected backend error, stack trace, or unknown unmapped Error
  return 'Unable to cancel appointment. Please try again later.';
}

/**
 * Formats appointment loading/subscription errors into safe, human-friendly user messages.
 * Never leaks raw Firebase, Firestore, network, or internal error messages.
 */
export function formatAppointmentUnavailableError(rawError?: string | null): string {
  if (!rawError) {
    return 'This appointment could not be found or you do not have permission to view it.';
  }

  const lower = rawError.toLowerCase();

  if (lower.includes('not found')) {
    return 'This appointment could not be found. It may have been removed or cancelled.';
  }

  if (
    lower.includes('not authorized') ||
    lower.includes('permission') ||
    lower.includes('forbidden') ||
    lower.includes('unauthorized')
  ) {
    return 'You do not have permission to view this appointment.';
  }

  if (
    lower.includes('network') ||
    lower.includes('connection') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch')
  ) {
    return 'Unable to load appointment details due to a network connection issue. Please check your connection and try again.';
  }

  return 'This appointment could not be found or you do not have permission to view it.';
}

export const AppointmentDetailScreen: FC<AppointmentDetailScreenProps> = ({
  eventId,
  ticketId,
  originatingTab,
}) => {
  const { goBack, pushRoute, replaceRoute, registerModal } = useNavigation();
  const { ticket, isLive, loading: liveLoading, error: liveError } = useLiveTicket(eventId, ticketId);
  const { appointments, loading: ticketsLoading, refresh: refreshMyTickets } = useMyTickets();
  const [eventDetail, setEventDetail] = useState<EventDetailItem | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchEventDetail(eventId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setEventDetail(detail);
      })
      .catch(() => {
        // Non-blocking metadata enrichment; screen still renders from ticket/activity cache
      });
    return () => controller.abort();
  }, [eventId]);

  // Find appointment metadata from cached activity lists
  const matchedAppointment = appointments.find((a) => a.id === ticketId);

  // Cancellation state
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelled, setIsCancelled] = useState(false);

  useEffect(() => {
    if (!showCancelModal) return;
    return registerModal(() => setShowCancelModal(false));
  }, [showCancelModal, registerModal]);

  const hasData = Boolean(ticket || matchedAppointment);
  const isLoading = (liveLoading || ticketsLoading) && !hasData;

  // Derived status & data (strictly never assume BOOKED when status is unknown)
  const rawStatus = isCancelled ? 'CANCELLED' : ticket?.status || matchedAppointment?.status;
  const effectiveStatus = rawStatus || 'UNKNOWN';

  const apptData = ticket?.apptData || matchedAppointment?.apptData;
  const eventTitle = matchedAppointment?.eventTitle || eventDetail?.title || 'Appointment';
  const eventCategory = matchedAppointment?.eventCategory || eventDetail?.category || 'Reserved Service';
  const hostDisplayName = matchedAppointment?.hostDisplayName || eventDetail?.hostDisplayName;
  const eventLocation = matchedAppointment?.location || eventDetail?.location || null;
  const locationName = eventLocation?.placeName;
  const directionsUrl = buildVenueDirectionsUrl(eventLocation);
  const allowRescheduling = eventDetail?.defaultApptConfig?.allowRescheduling !== false;
  const allowCancellation = eventDetail?.defaultApptConfig?.allowCancellation !== false;

  const isBooked = effectiveStatus === 'BOOKED';
  const isCheckedIn = effectiveStatus === 'CHECKED_IN';
  const isCompleted = effectiveStatus === 'COMPLETED';
  const isTerminal = ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED'].includes(effectiveStatus);

  // Never fabricate default time like "10:30 AM"
  const displayTime = apptData?.displayTime
    ? apptData.displayTime
    : apptData?.startTime && apptData?.endTime
    ? `${apptData.startTime} – ${apptData.endTime}`
    : null;

  const displayDate = apptData?.date
    ? formatAppointmentDate(apptData.date, true)
    : 'Scheduled Date';
  const timezoneName = apptData?.timezone || 'UTC';
  const attendeeTimezone = getAttendeeTimezone();
  const tzDetails = apptData?.date && apptData?.startTime && apptData?.endTime
    ? getTicketTimezoneDetails(apptData, attendeeTimezone)
    : null;

  const handleCancelAppointment = async () => {
    if (isCancelling) return;
    setIsCancelling(true);
    setCancelError(null);

    try {
      await trpc.tickets.cancelAppointment.mutate({
        eventId,
        ticketId,
        reason: cancelReason.trim() || undefined,
      });
      setIsCancelled(true);
      setShowCancelModal(false);
      await refreshMyTickets();
    } catch (err: unknown) {
      setCancelError(formatAppointmentCancelError(err));
    } finally {
      setIsCancelling(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        <div className="flex items-center space-x-3 -mx-1">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
          >
            <ArrowLeft className="w-5 h-5 text-cyan-400" />
            <span className="text-xs font-semibold">Back</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate">Appointment Details</h2>
            <span className="text-[11px] text-slate-400">
              From {originatingTab === 'activity' ? 'My Activity' : originatingTab}
            </span>
          </div>
        </div>

        <div
          className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse space-y-4"
          data-testid="appointment-loading"
          aria-busy="true"
        >
          <div className="flex justify-between items-center">
            <div className="h-5 w-24 bg-slate-800 rounded" />
            <div className="h-6 w-20 bg-slate-800 rounded-full" />
          </div>
          <div className="py-4 space-y-2 text-center">
            <div className="h-4 w-16 bg-slate-800 rounded mx-auto" />
            <div className="h-8 w-44 bg-slate-800 rounded mx-auto" />
            <div className="h-4 w-28 bg-slate-800 rounded mx-auto" />
          </div>
          <div className="h-16 bg-slate-950/60 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        <div className="flex items-center space-x-3 -mx-1">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
          >
            <ArrowLeft className="w-5 h-5 text-cyan-400" />
            <span className="text-xs font-semibold">Back</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate">Appointment Details</h2>
            <span className="text-[11px] text-slate-400">
              From {originatingTab === 'activity' ? 'My Activity' : originatingTab}
            </span>
          </div>
        </div>

        <div
          className="p-6 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-4"
          data-testid="appointment-unavailable"
          role="alert"
        >
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white">Appointment Unavailable</h3>
            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
              {formatAppointmentUnavailableError(liveError)}
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={goBack}
              className="w-full flex items-center justify-center px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors min-h-[48px]"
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
      <div className="flex items-center justify-between -mx-1">
        <div className="flex items-center space-x-3 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
          >
            <ArrowLeft className="w-5 h-5 text-cyan-400" />
            <span className="text-xs font-semibold">Back</span>
          </button>

          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate">{eventTitle}</h2>
            <span className="text-[11px] text-slate-400">
              From {originatingTab === 'activity' ? 'My Activity' : originatingTab}
            </span>
          </div>
        </div>

        {/* Live Sync Status Indicator */}
        {isLive && !isTerminal && (
          <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-[11px] font-medium shrink-0">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
            <span>Live Sync</span>
          </div>
        )}
      </div>

      {/* Main Appointment Status Card */}
      <div
        className={`p-5 rounded-2xl border shadow-xl space-y-4 transition-all ${
          isCheckedIn
            ? 'bg-gradient-to-b from-cyan-950/40 via-slate-900 to-slate-900 border-cyan-500/40 shadow-cyan-950/20'
            : isBooked
            ? 'bg-gradient-to-b from-teal-950/30 via-slate-900 to-slate-900 border-teal-500/30'
            : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold">
            <Calendar className="w-3.5 h-3.5 text-cyan-400" />
            <span>{eventCategory}</span>
          </div>

          {/* Dynamic Status Badge (Strictly never assumed BOOKED) */}
          {isCheckedIn ? (
            <span className="inline-flex items-center space-x-1 px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold text-xs animate-pulse">
              <Radio className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
              <span>CHECKED IN</span>
            </span>
          ) : isBooked ? (
            <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold text-xs">
              CONFIRMED
            </span>
          ) : effectiveStatus === 'UNKNOWN' ? (
            <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium text-xs">
              Status Pending
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium text-xs">
              {effectiveStatus}
            </span>
          )}
        </div>

        {/* Hero Slot Time Display */}
        <div className="text-center py-4 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Slot Time
          </span>
          {displayTime ? (
            <div
              className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-teal-200 to-white tracking-tight font-mono"
              data-testid="appointment-display-time"
            >
              {displayTime}
            </div>
          ) : (
            <div
              className="text-lg font-bold text-slate-400 tracking-tight"
              data-testid="appointment-display-time"
            >
              Time Unavailable
            </div>
          )}
          <div className="flex items-center justify-center space-x-1.5 text-xs text-cyan-300 font-medium pt-1">
            <Calendar className="w-3.5 h-3.5 text-cyan-400" />
            <span>{displayDate}</span>
          </div>
          {hostDisplayName && (
            <p className="text-xs text-slate-400 pt-1">
              Hosted by <span className="text-slate-300 font-medium">{hostDisplayName}</span>
            </p>
          )}
        </div>

        {/* Timezone & Service Details Banner */}
        <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span className="flex items-center space-x-1.5 text-slate-500 font-medium">
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              <span>Timezone:</span>
            </span>
            <span className="text-cyan-300 font-mono font-semibold truncate max-w-[200px]">
              {timezoneName}
            </span>
          </div>

          {tzDetails?.isDifferentTz && tzDetails.localSummary && (
            <div
              className="flex items-center justify-between text-slate-400"
              data-testid="appointment-local-time"
            >
              <span className="flex items-center space-x-1.5 text-slate-500 font-medium">
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                <span>Your Local Time:</span>
              </span>
              <span className="text-indigo-300 font-medium truncate max-w-[200px]">
                {tzDetails.localSummary}
              </span>
            </div>
          )}

          {locationName && (
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center space-x-1.5 text-slate-500 font-medium">
                <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                <span>Location:</span>
              </span>
              <span className="text-slate-200 font-medium truncate max-w-[200px]">
                {locationName}
              </span>
            </div>
          )}

          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="appointment-directions-link"
              className="mt-1 w-full min-h-[44px] py-2 px-3 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/25 text-cyan-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Get Directions</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        {/* Attendee & Private Intake Summary */}
        {(ticket?.attendee?.name || (ticket?.intakeResponses && ticket.intakeResponses.length > 0)) && (
          <div
            className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2 text-xs"
            data-testid="appointment-attendee-summary"
          >
            {ticket?.attendee?.name && (
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5 text-slate-500 font-medium">
                  <User className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Attendee:</span>
                </span>
                <span className="font-semibold text-white truncate max-w-[200px]">
                  {ticket.attendee.name}
                </span>
              </div>
            )}
            {ticket?.intakeResponses && ticket.intakeResponses.length > 0 && (
              <div className="pt-1 border-t border-slate-800/70 space-y-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                  <FileText className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Intake Summary</span>
                </span>
                {ticket.intakeResponses.map((item) => {
                  const label = item.questionLabel || item.questionText || 'Question';
                  const answer = item.answer ?? (Array.isArray(item.value) ? item.value.join(', ') : item.value) ?? '';
                  return (
                    <div key={item.questionId} className="text-[11px]">
                      <span className="text-slate-400 block">{label}</span>
                      <span className="text-slate-200 font-medium">{answer}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Status Messages */}
        {isCheckedIn && (
          <div className="p-4 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-center space-y-1.5">
            <div className="flex items-center justify-center space-x-2 text-cyan-300">
              <CheckCircle2 className="w-5 h-5 text-cyan-400" />
              <span className="text-sm font-bold">You&apos;re Checked In!</span>
            </div>
            <p className="text-xs text-cyan-300/90 leading-relaxed">
              Your arrival is confirmed. The host will call you shortly when your consultation begins.
            </p>
          </div>
        )}

        {isCompleted && (
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-300">Appointment Concluded</p>
            <p className="text-xs text-slate-400">
              This scheduled appointment has been completed. Thank you for using QueueFlow.
            </p>
          </div>
        )}

        {effectiveStatus === 'CANCELLED' && (
          <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 text-center space-y-1.5">
            <p className="text-sm font-semibold text-rose-300">Appointment Cancelled</p>
            <p className="text-xs text-slate-400">
              This appointment was cancelled and your reserved slot has been released.
            </p>
          </div>
        )}

        {effectiveStatus === 'NO_SHOW' && (
          <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/30 text-center space-y-1.5">
            <p className="text-sm font-semibold text-amber-300">Marked as No-Show</p>
            <p className="text-xs text-slate-400">
              This scheduled visit was marked as unattended by the host.
            </p>
          </div>
        )}

        {effectiveStatus === 'RESCHEDULED' && (
          <div className="p-4 rounded-xl bg-purple-950/30 border border-purple-500/30 text-center space-y-2">
            <p className="text-sm font-semibold text-purple-300">Appointment Rescheduled</p>
            <p className="text-xs text-slate-400">
              This appointment was rescheduled to a new time slot.
            </p>
            {ticket?.rescheduledToTicketId && (
              <button
                type="button"
                data-testid="view-rescheduled-appointment-btn"
                onClick={() =>
                  replaceRoute({
                    name: 'appointment-detail',
                    eventId,
                    ticketId: ticket.rescheduledToTicketId!,
                  })
                }
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-colors"
              >
                View New Appointment
              </button>
            )}
          </div>
        )}

        {/* Reschedule & Cancellation Actions: Strictly visible ONLY when authoritatively BOOKED */}
        {isBooked && !isCancelled && (allowRescheduling || allowCancellation) && (
          <div className="pt-1 space-y-2.5">
            {allowRescheduling && (
              <button
                type="button"
                data-testid="reschedule-appointment-btn"
                onClick={() =>
                  pushRoute({
                    name: 'book-appointment',
                    eventId,
                    rescheduleTicketId: ticketId,
                  })
                }
                className="w-full flex items-center justify-center space-x-2 px-4 py-3 rounded-xl border border-cyan-500/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                aria-label="Reschedule appointment"
              >
                <RefreshCw className="w-4 h-4 text-cyan-400" />
                <span>Reschedule Appointment</span>
              </button>
            )}

            {allowCancellation && (
              <button
                type="button"
                onClick={() => setShowCancelModal(true)}
                className="w-full flex items-center justify-center space-x-2 px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                aria-label="Cancel appointment"
              >
                <XCircle className="w-4 h-4 text-rose-400" />
                <span>Cancel Appointment</span>
              </button>
            )}
          </div>
        )}

        {/* Return to My Activity button for terminal appointments */}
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
        isVisitCompleted={isCompleted}
      />

      {/* Accessible Confirmation Modal for Cancellation */}
      {showCancelModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-appt-title"
          aria-describedby="cancel-appt-description"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="cancel-appt-title" className="text-sm font-bold text-white">
                  Cancel Appointment?
                </h3>
                <p className="text-xs text-slate-400">
                  Time: <span className="font-mono font-semibold text-rose-400">{displayTime || 'Scheduled slot'}</span>
                </p>
              </div>
            </div>

            <p id="cancel-appt-description" className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to cancel your scheduled appointment for{' '}
              <strong className="text-white">{eventTitle}</strong> on {displayDate}? Your reserved
              slot will be released immediately.
            </p>

            {/* Optional Cancellation Reason Input */}
            <div className="space-y-1">
              <label htmlFor="cancel-reason" className="text-[11px] font-medium text-slate-400">
                Reason for cancellation (optional):
              </label>
              <textarea
                id="cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="e.g. Schedule conflict, feeling better"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>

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
                Keep Appointment
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleCancelAppointment}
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
