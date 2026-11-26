import { useState, useEffect, useMemo, useCallback, useRef, type FC, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  MapPin,
  Loader2,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  User,
  Phone,
  Mail,
  FileText,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation, type NavTab } from '../context/NavigationContext';
import { useMyTickets } from '../hooks/useMyTickets';
import {
  fetchEventDetail,
  trpc,
  isAppointmentEvent,
  type EventDetailItem,
  type TicketDetailResult,
} from '../lib/api';
import {
  IntakeQuestionnaire,
} from '../components/intake/IntakeQuestionnaire';
import {
  validateAttendeeIntake,
  type IntakeQuestion,
} from '../lib/intake';
import {
  getEventLocalTime,
  isDateEligible,
  getSlotsForDate,
  formatDateDisplay,
  getAttendeeTimezone,
  getFriendlyTimezoneName,
  getSlotTimezoneDetails,
  areTimezonesEquivalent,
  type EventSchedule,
  type DefaultApptConfig,
  type AppointmentSlot,
} from '../lib/schedule';

export interface BookAppointmentScreenProps {
  eventId: string;
  rescheduleTicketId?: string;
  originatingTab: NavTab;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatTabLabel(tab: NavTab): string {
  switch (tab) {
    case 'explore':
      return 'Explore';
    case 'activity':
      return 'My Activity';
    case 'host':
      return 'Host';
    case 'profile':
      return 'Profile';
  }
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export function formatBookingError(err: unknown): string {
  if (!err || !(err instanceof Error)) {
    return 'Unable to complete your appointment request. Please try again.';
  }
  const msg = err.message || '';
  const lower = msg.toLowerCase();
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout')
  ) {
    return 'Network connection issue. Please check your connection and try again.';
  }
  if (lower.includes('fully booked') || lower.includes('conflict')) {
    return msg;
  }
  return msg || 'Unable to complete your appointment request. Please try again.';
}

export const BookAppointmentScreen: FC<BookAppointmentScreenProps> = ({
  eventId,
  rescheduleTicketId,
  originatingTab,
}) => {
  const isReschedule = Boolean(rescheduleTicketId);
  const { user, ensureAnonymousUser } = useAuth();
  const { goBack, replaceRoute, registerModal } = useNavigation();
  const { appointments, refresh: refreshMyTickets } = useMyTickets();

  const [event, setEvent] = useState<EventDetailItem | null>(null);
  const [existingTicket, setExistingTicket] = useState<TicketDetailResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [now, setNow] = useState<Date>(() => new Date());
  const [selectedDateId, setSelectedDateId] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);

  const [viewYear, setViewYear] = useState<number>(() => new Date().getUTCFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => new Date().getUTCMonth() + 1);

  const [name, setName] = useState(() => user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(() => user?.email || '');
  const [notes, setNotes] = useState('');
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [intakeErrors, setIntakeErrors] = useState<Record<string, string>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showRescheduleConfirm, setShowRescheduleConfirm] = useState(false);

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!showRescheduleConfirm) return;
    return registerModal(() => setShowRescheduleConfirm(false));
  }, [showRescheduleConfirm, registerModal]);

  useEffect(() => {
    if (user?.displayName && !name) {
      setName(user.displayName);
    }
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user?.displayName, user?.email, name, email]);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);

    try {
      await ensureAnonymousUser();
      const detail = await fetchEventDetail(eventId, signal);
      if (signal?.aborted) return;
      setEvent(detail);

      const tz = detail.schedule?.timezone || 'UTC';
      const currentNow = new Date();
      setNow(currentNow);
      const local = getEventLocalTime(tz, currentNow);
      setViewYear(local.year);
      setViewMonth(local.month);

      if (rescheduleTicketId) {
        try {
          const ticket = await trpc.tickets.getTicket.query({
            eventId: detail.id,
            ticketId: rescheduleTicketId,
          });
          if (!signal?.aborted) {
            setExistingTicket(ticket);
            if (ticket.notes) setNotes(ticket.notes);
          }
        } catch (ticketErr: unknown) {
          if (!signal?.aborted) {
            setLoadError(
              ticketErr instanceof Error
                ? ticketErr.message
                : 'Unable to load the appointment to reschedule.'
            );
          }
        }
      }
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      setLoadError(err instanceof Error ? err.message : 'Unable to load appointment schedule.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [eventId, rescheduleTicketId, ensureAnonymousUser]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const schedule = (event?.schedule || null) as EventSchedule | null;
  const apptConfig = (event?.defaultApptConfig || null) as DefaultApptConfig | null;
  const timezone = schedule?.timezone || 'UTC';
  const attendeeTimezone = useMemo(() => getAttendeeTimezone(), []);
  const localTime = useMemo(() => getEventLocalTime(timezone, now), [timezone, now]);
  const isDifferentTimezone = useMemo(
    () => !areTimezonesEquivalent(timezone, attendeeTimezone, now),
    [timezone, attendeeTimezone, now]
  );

  // Fallback to cached appointment metadata if getTicket didn't populate everything
  const cachedAppt = useMemo(
    () => (rescheduleTicketId ? appointments.find((a) => a.id === rescheduleTicketId) : undefined),
    [appointments, rescheduleTicketId]
  );
  const currentApptData = existingTicket?.apptData || cachedAppt?.apptData || null;
  const currentApptStatus = existingTicket?.status || cachedAppt?.status;

  // Calendar grid days for viewYear / viewMonth
  const calendarDays = useMemo(() => {
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const firstDay = new Date(Date.UTC(viewYear, viewMonth - 1, 1, 12, 0, 0));
    const startingDayOfWeek = firstDay.getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0, 12, 0, 0)).getUTCDate();

    const days: Array<{
      dateId: string;
      dayNum: number;
      isToday: boolean;
      eligibility: ReturnType<typeof isDateEligible>;
    }> = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateId = `${viewYear}-${pad(viewMonth)}-${pad(day)}`;
      days.push({
        dateId,
        dayNum: day,
        isToday: dateId === localTime.dateId,
        eligibility: isDateEligible(dateId, schedule, apptConfig, now),
      });
    }

    return { startingDayOfWeek, days };
  }, [viewYear, viewMonth, localTime.dateId, schedule, apptConfig, now]);

  const selectedDateSlotsResult = useMemo(() => {
    if (!selectedDateId || !schedule || !apptConfig) return null;
    return getSlotsForDate(selectedDateId, schedule, apptConfig, now, attendeeTimezone);
  }, [selectedDateId, schedule, apptConfig, now, attendeeTimezone]);

  const availableSlotCount = useMemo(() => {
    if (!selectedDateSlotsResult) return 0;
    return selectedDateSlotsResult.slots.filter((s) => {
      if (s.status !== 'AVAILABLE') return false;
      if (
        isReschedule &&
        currentApptData &&
        selectedDateId === currentApptData.date &&
        s.slotId === currentApptData.slotId
      ) {
        return false;
      }
      return true;
    }).length;
  }, [selectedDateSlotsResult, isReschedule, currentApptData, selectedDateId]);

  const slotTimezoneDetails = useMemo(() => {
    if (!selectedDateId || !selectedSlot) return null;
    return getSlotTimezoneDetails(
      selectedDateId,
      selectedSlot.startTime,
      selectedSlot.endTime,
      timezone,
      attendeeTimezone
    );
  }, [selectedDateId, selectedSlot, timezone, attendeeTimezone]);

  const canGoPrevious =
    viewYear > localTime.year || (viewYear === localTime.year && viewMonth > localTime.month);

  const handlePreviousMonth = () => {
    if (!canGoPrevious) return;
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDateSelect = (dateId: string) => {
    if (dateId === selectedDateId) return;
    setSelectedDateId(dateId);
    setSelectedSlot(null);
    setSubmitError(null);
  };

  const handleSlotSelect = (slot: AppointmentSlot) => {
    if (slot.status !== 'AVAILABLE') return;
    if (
      isReschedule &&
      currentApptData &&
      selectedDateId === currentApptData.date &&
      slot.slotId === currentApptData.slotId
    ) {
      return;
    }
    setSelectedSlot(slot);
    setSubmitError(null);
  };

  const refreshAvailabilityAfterConflict = () => {
    setNow(new Date());
    setSelectedSlot(null);
    idempotencyKeyRef.current = generateIdempotencyKey();
  };

  const handleBookSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || !event || !selectedDateId || !selectedSlot) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setSubmitError('Please enter your full name to book this appointment.');
      return;
    }

    const questions = (Array.isArray(event.intakeSchema) ? event.intakeSchema : []) as IntakeQuestion[];
    const validation = validateAttendeeIntake(questions, intakeAnswers);
    if (!validation.isValid) {
      setIntakeErrors(validation.errors);
      setSubmitError('Please complete the required intake fields.');
      return;
    }
    setIntakeErrors({});

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await ensureAnonymousUser();
      const result = await trpc.tickets.bookAppointment.mutate({
        eventId: event.id,
        dateId: selectedDateId,
        slotId: selectedSlot.slotId,
        name: trimmedName,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        notes: notes.trim() || undefined,
        intakeResponses:
          validation.formattedResponses.length > 0 ? validation.formattedResponses : undefined,
        idempotencyKey: idempotencyKeyRef.current,
      });

      await refreshMyTickets().catch(() => undefined);
      replaceRoute({
        name: 'appointment-detail',
        eventId: result.eventId || event.id,
        ticketId: result.ticketId,
      });
    } catch (err: unknown) {
      setSubmitError(formatBookingError(err));
      refreshAvailabilityAfterConflict();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleConfirmReschedule = async () => {
    if (
      submittingRef.current ||
      isSubmitting ||
      !event ||
      !rescheduleTicketId ||
      !selectedDateId ||
      !selectedSlot
    ) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await ensureAnonymousUser();
      const result = await trpc.tickets.rescheduleAppointment.mutate({
        eventId: event.id,
        ticketId: rescheduleTicketId,
        newDateId: selectedDateId,
        newSlotId: selectedSlot.slotId,
        notes: notes.trim() || undefined,
      });

      setShowRescheduleConfirm(false);
      await refreshMyTickets().catch(() => undefined);
      replaceRoute({
        name: 'appointment-detail',
        eventId: event.id,
        ticketId: result.newTicketId,
      });
    } catch (err: unknown) {
      setShowRescheduleConfirm(false);
      setSubmitError(formatBookingError(err));
      refreshAvailabilityAfterConflict();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const headerBar = (
    <div className="flex items-center space-x-3 -mx-1">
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
          {isReschedule ? 'Reschedule Appointment' : 'Book Appointment'}
        </h1>
        <span className="text-[11px] text-slate-400">
          From {formatTabLabel(originatingTab)}
        </span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200" data-testid="book-appointment-loading">
        {headerBar}
        <div className="p-6 rounded-2xl bg-[#131127] border border-white/10 space-y-4">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading available dates and slots...</span>
          </div>
          <div className="h-32 rounded-xl bg-white/5 animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !event) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        {headerBar}
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-rose-500/30 text-center space-y-4"
          role="alert"
          data-testid="book-appointment-error"
        >
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
          <p className="text-xs text-slate-300">
            {loadError || 'Unable to load appointment schedule.'}
          </p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Try Again</span>
          </button>
        </div>
      </div>
    );
  }

  const bookingUnavailableReason =
    !isAppointmentEvent(event)
      ? 'This event does not support appointment bookings.'
      : event.status !== 'ACTIVE'
      ? 'This event is not currently accepting appointment bookings.'
      : !schedule || !apptConfig || typeof apptConfig.slotDurationMins !== 'number' || apptConfig.slotDurationMins <= 0
      ? 'Appointment schedule is not configured for this event.'
      : isReschedule && apptConfig.allowRescheduling === false
      ? 'Rescheduling is not permitted for this event.'
      : isReschedule && currentApptStatus && currentApptStatus !== 'BOOKED'
      ? 'Only active booked appointments can be rescheduled.'
      : null;

  if (bookingUnavailableReason) {
    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        {headerBar}
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-amber-500/30 text-center space-y-3"
          data-testid="book-appointment-unavailable"
        >
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="text-sm font-bold text-white">
            {isReschedule ? 'Rescheduling Unavailable' : 'Booking Unavailable'}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">{bookingUnavailableReason}</p>
        </div>
      </div>
    );
  }

  const questions = (Array.isArray(event.intakeSchema) ? event.intakeSchema : []) as IntakeQuestion[];

  return (
    <div className="space-y-5 pb-8 animate-in fade-in duration-200">
      {headerBar}

      {/* Event Summary Card */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-2.5 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <span className="px-2.5 py-1 rounded-full bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold">
            APPOINTMENT
          </span>
          {apptConfig?.slotDurationMins && (
            <span className="text-xs text-cyan-300 flex items-center gap-1 font-medium">
              <Clock className="w-3.5 h-3.5" />
              <span>{apptConfig.slotDurationMins} min slot</span>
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
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B0A1A]/70 border border-white/10 text-cyan-300"
            data-testid="event-timezone-badge"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Event Timezone: {timezone}</span>
          </span>
          {isDifferentTimezone && (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-200"
              data-testid="local-timezone-notice"
            >
              <span>Your Time: {getFriendlyTimezoneName(attendeeTimezone, now)}</span>
            </span>
          )}
        </div>
      </section>

      {/* Current Appointment Banner (Reschedule mode) */}
      {isReschedule && currentApptData && (
        <section
          className="rounded-2xl bg-indigo-950/30 border border-indigo-500/30 p-3.5 space-y-1 text-xs"
          data-testid="current-appointment-banner"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300 block">
            Current Appointment
          </span>
          <p className="font-semibold text-white">
            {formatDateDisplay(currentApptData.date, true)} · {currentApptData.displayTime}
          </p>
        </section>
      )}

      {/* Calendar Date Picker */}
      <section
        className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
        data-testid="appointment-date-picker"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-cyan-400" />
            <span>Select Date</span>
          </h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePreviousMonth}
              disabled={!canGoPrevious}
              aria-label="Previous month"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#0B0A1A]/70 border border-white/10 text-slate-300 hover:text-white disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-semibold text-white min-w-[110px] text-center">
              {MONTH_NAMES[viewMonth - 1]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#0B0A1A]/70 border border-white/10 text-slate-300 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((wd) => (
            <div key={wd} className="text-[10px] font-semibold text-slate-500 py-1">
              {wd}
            </div>
          ))}
          {Array.from({ length: calendarDays.startingDayOfWeek }).map((_, idx) => (
            <div key={`empty-${idx}`} />
          ))}
          {calendarDays.days.map((d) => {
            const isSelected = selectedDateId === d.dateId;
            const disabled = !d.eligibility.eligible;
            return (
              <button
                key={d.dateId}
                type="button"
                disabled={disabled}
                onClick={() => handleDateSelect(d.dateId)}
                data-testid={`calendar-day-${d.dateId}`}
                aria-label={`${formatDateDisplay(d.dateId, true)}${disabled ? ' (Unavailable)' : ''}`}
                aria-pressed={isSelected}
                className={`min-h-[44px] rounded-xl text-xs font-semibold transition-all flex flex-col items-center justify-center ${
                  isSelected
                    ? 'bg-gradient-to-br from-indigo-600 to-cyan-600 text-white shadow-lg shadow-cyan-500/20'
                    : disabled
                    ? 'text-slate-600 bg-transparent cursor-not-allowed'
                    : 'bg-[#0B0A1A]/70 border border-white/10 text-slate-200 hover:border-cyan-400/50'
                }`}
              >
                <span>{d.dayNum}</span>
                {d.isToday && (
                  <span className="w-1 h-1 rounded-full bg-cyan-400 mt-0.5" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Time Slot Selection */}
      {selectedDateId && selectedDateSlotsResult && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
          data-testid="appointment-slot-picker"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-400" />
              <span>{formatDateDisplay(selectedDateId, true)}</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              {availableSlotCount} available
            </span>
          </div>

          {availableSlotCount === 0 ? (
            <div
              className="p-4 rounded-xl bg-[#0B0A1A]/70 border border-white/10 text-center space-y-1"
              data-testid="no-slots-available"
            >
              <p className="text-xs font-semibold text-slate-300">
                No available slots for this date.
              </p>
              <p className="text-[11px] text-slate-400">
                {selectedDateSlotsResult.message || 'Please select another eligible date from the calendar.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {selectedDateSlotsResult.slots.map((slot) => {
                const isCurrentSlot =
                  isReschedule &&
                  currentApptData &&
                  selectedDateId === currentApptData.date &&
                  slot.slotId === currentApptData.slotId;
                const isDisabled = slot.status !== 'AVAILABLE' || Boolean(isCurrentSlot);
                const isSelected = selectedSlot?.slotId === slot.slotId;

                return (
                  <button
                    key={slot.slotId}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleSlotSelect(slot)}
                    data-testid={`slot-option-${slot.slotId}`}
                    aria-pressed={isSelected}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-md shadow-cyan-500/10'
                        : isDisabled
                        ? 'bg-[#0B0A1A]/40 border-white/5 text-slate-500 cursor-not-allowed'
                        : 'bg-[#0B0A1A]/70 border-white/10 text-slate-200 hover:border-cyan-400/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-bold block">{slot.displayTime}</span>
                      {isDifferentTimezone && slot.localDisplayTime && (
                        <span className="text-[11px] text-indigo-300 block">
                          Your local time: {slot.localDisplayTime}
                          {slot.crossesDateBoundary && slot.localDateDisplayShort
                            ? ` (${slot.localDateDisplayShort})`
                            : ''}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold shrink-0">
                      {isCurrentSlot ? (
                        <span className="text-indigo-300">Current</span>
                      ) : slot.status === 'PAST' ? (
                        <span className="text-slate-500">Expired</span>
                      ) : slot.status === 'UNAVAILABLE' ? (
                        <span className="text-slate-500">Unavailable</span>
                      ) : isSelected ? (
                        <span className="text-cyan-300 flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          Selected
                        </span>
                      ) : (
                        <span className="text-cyan-400">Select</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedSlot && slotTimezoneDetails && (
            <div
              className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/30 text-xs space-y-1"
              data-testid="selected-slot-summary"
            >
              <p className="font-semibold text-cyan-200">
                Selected: {slotTimezoneDetails.eventDateDisplay} · {slotTimezoneDetails.eventTimeDisplay} ({slotTimezoneDetails.eventTzName})
              </p>
              {slotTimezoneDetails.isDifferentTz && slotTimezoneDetails.localSummary && (
                <p className="text-[11px] text-indigo-200">
                  Local time: {slotTimezoneDetails.localSummary}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Booking Form OR Reschedule Trigger */}
      {selectedDateId && selectedSlot && !isReschedule && (
        <form
          onSubmit={handleBookSubmit}
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-4 shadow-xl"
          noValidate
          data-testid="book-appointment-form"
        >
          <h3 className="text-sm font-bold text-white">Your Details</h3>

          <div className="space-y-1.5">
            <label htmlFor="appt-name" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-cyan-400" />
              <span>Full Name <span className="text-rose-400">*</span></span>
            </label>
            <input
              id="appt-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your full name"
              maxLength={100}
              required
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="appt-phone" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-cyan-400" />
              <span>Phone Number <span className="text-slate-400 font-normal">(Optional)</span></span>
            </label>
            <input
              id="appt-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 555 010 9999"
              maxLength={20}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="appt-email" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-cyan-400" />
              <span>Email <span className="text-slate-400 font-normal">(Optional)</span></span>
            </label>
            <input
              id="appt-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="appt-notes" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-cyan-400" />
              <span>Notes <span className="text-slate-400 font-normal">(Optional)</span></span>
            </label>
            <textarea
              id="appt-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any details for the host..."
              maxLength={500}
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 resize-none"
            />
          </div>

          {questions.length > 0 && (
            <IntakeQuestionnaire
              questions={questions}
              answers={intakeAnswers}
              errors={intakeErrors}
              onChange={(id, val) => {
                setIntakeAnswers((prev) => ({ ...prev, [id]: val }));
                if (intakeErrors[id]) {
                  setIntakeErrors((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  });
                }
              }}
              disabled={isSubmitting}
            />
          )}

          {submitError && (
            <div
              role="alert"
              data-testid="book-appointment-submit-error"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
            >
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="confirm-book-appointment-btn"
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Confirming Booking...</span>
              </>
            ) : (
              <>
                <CalendarIcon className="w-4 h-4" />
                <span>Confirm Appointment</span>
              </>
            )}
          </button>
        </form>
      )}

      {selectedDateId && selectedSlot && isReschedule && (
        <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl">
          <div className="space-y-1.5">
            <label htmlFor="reschedule-notes" className="text-xs font-semibold text-slate-200">
              Notes <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <textarea
              id="reschedule-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note for the updated appointment..."
              maxLength={500}
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 resize-none"
            />
          </div>

          {submitError && (
            <div
              role="alert"
              data-testid="reschedule-submit-error"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
            >
              {submitError}
            </div>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setShowRescheduleConfirm(true)}
            data-testid="open-reschedule-confirm-btn"
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
          >
            <CalendarIcon className="w-4 h-4" />
            <span>Review New Time</span>
          </button>
        </section>
      )}

      {/* Reschedule Confirmation Modal */}
      {showRescheduleConfirm && selectedDateId && selectedSlot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reschedule-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#131127] border border-white/10 p-5 shadow-2xl space-y-4">
            <h3 id="reschedule-confirm-title" className="text-sm font-bold text-white">
              Confirm Reschedule
            </h3>
            <div className="space-y-2 text-xs">
              {currentApptData && (
                <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
                  <span className="text-[11px] text-slate-400 block">Previous Time</span>
                  <span className="text-slate-300 line-through">
                    {formatDateDisplay(currentApptData.date, true)} · {currentApptData.displayTime}
                  </span>
                </div>
              )}
              <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/30">
                <span className="text-[11px] text-cyan-300 block">New Time</span>
                <span className="font-semibold text-white">
                  {formatDateDisplay(selectedDateId, true)} · {selectedSlot.displayTime}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowRescheduleConfirm(false)}
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmReschedule}
                data-testid="confirm-reschedule-btn"
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <span>Confirm Change</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

