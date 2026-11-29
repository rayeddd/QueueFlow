import { useState, useRef, useEffect, type FC, type FormEvent, type ChangeEvent } from 'react';
import {
  Image as ImageIcon,
  Upload,
  Trash2,
  MapPin,
  Clock,
  Calendar,
  Users,
  Video,
  Plus,
  Loader2,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  EVENT_CATEGORIES,
  COMMON_TIMEZONES,
  DAYS_OF_WEEK,
  APPOINTMENT_SLOT_DURATIONS,
  MAX_INTAKE_QUESTIONS,
  MIN_DROPDOWN_OPTIONS,
  MAX_QUESTION_LABEL_LENGTH,
  MAX_DROPDOWN_OPTIONS,
  MAX_DROPDOWN_OPTION_LENGTH,
  isValidIanaTimezone,
  type EventCategory,
  type AppointmentSlotDuration,
} from '../../lib/events';
import {
  uploadEventImage,
  deleteEventImage,
  validateEventImageFile,
  isHostStorageUrl,
  type UploadEventImageHandle,
} from '../../lib/event-images';
import { parseYouTubeUrl } from '../../lib/youtube';
import { parseCoordinateStrings } from '../../lib/maps';
import { MobileLocationPickerMap } from './MobileLocationPickerMap';
import type {
  CreateEventInput,
  UpdateEventInput,
  HostEditableEvent,
} from '../../lib/api';

export interface IntakeQuestionDraft {
  id: string;
  type: 'TEXT' | 'DROPDOWN';
  label: string;
  required: boolean;
  options?: string[];
  /** Legacy comma-separated representation retained for test/helper compatibility */
  optionsText?: string;
}

export function getDropdownQuestionOptions(
  question: Pick<IntakeQuestionDraft, 'options' | 'optionsText'>
): string[] {
  if (Array.isArray(question.options)) {
    return question.options.map((s) => s.trim()).filter(Boolean);
  }
  return (question.optionsText ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface HostEventFormProps {
  mode: 'create' | 'edit';
  initialEvent?: HostEditableEvent;
  onSubmitCreate?: (input: CreateEventInput) => Promise<void>;
  onSubmitUpdate?: (input: UpdateEventInput) => Promise<void>;
  submitLabel?: string;
}

function buildInitialOperatingDays(event?: HostEditableEvent): number[] {
  const rules = event?.schedule?.rules;
  if (Array.isArray(rules) && rules.length > 0) {
    const days = Array.from(
      new Set(rules.map((r) => r.dayOfWeek).filter((d) => typeof d === 'number' && d >= 0 && d <= 6))
    );
    if (days.length > 0) return days;
  }
  return [1, 2, 3, 4, 5];
}

export function validateHostEventDraft(params: {
  mode: 'create' | 'edit';
  hostDisplayName: string;
  title: string;
  description: string;
  placeName: string;
  latStr: string;
  lngStr: string;
  timezone: string;
  youtubeUrl: string;
  eventMode: 'LIVE_QUEUE' | 'APPOINTMENT';
  operatingDays: number[];
  startTime: string;
  endTime: string;
  capacityPerSlot: number;
  advanceBookingDays: number;
  serviceTimeMins: number;
  intakeQuestions: IntakeQuestionDraft[];
}): string | null {
  if (params.mode === 'create' && !params.hostDisplayName.trim()) {
    return 'Host display name is required.';
  }
  if (!params.title.trim()) return 'Event title is required.';
  if (!params.description.trim()) return 'Event description is required.';
  if (!params.placeName.trim()) return 'Venue / place name is required.';

  const hasLat = params.latStr.trim().length > 0;
  const hasLng = params.lngStr.trim().length > 0;
  if (hasLat !== hasLng) {
    return 'Provide both latitude and longitude together, or leave both blank.';
  }
  if (hasLat && hasLng) {
    const lat = Number(params.latStr);
    const lng = Number(params.lngStr);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      return 'Latitude must be between -90 and 90.';
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return 'Longitude must be between -180 and 180.';
    }
  }

  if (!params.timezone.trim() || !isValidIanaTimezone(params.timezone.trim())) {
    return 'Please select a valid IANA timezone.';
  }

  if (params.youtubeUrl.trim()) {
    const parsed = parseYouTubeUrl(params.youtubeUrl.trim());
    if (!parsed.valid) {
      return 'Please enter a valid YouTube video URL (youtube.com or youtu.be).';
    }
  }

  if (params.eventMode === 'APPOINTMENT') {
    if (params.operatingDays.length === 0) {
      return 'Select at least one operating day for appointments.';
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(params.startTime)) {
      return 'Start time must be in HH:mm format.';
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(params.endTime)) {
      return 'End time must be in HH:mm format.';
    }
    if (params.endTime <= params.startTime) {
      return 'End time must be later than start time.';
    }
    if (!Number.isInteger(params.capacityPerSlot) || params.capacityPerSlot < 1) {
      return 'Capacity per slot must be at least 1.';
    }
    if (!Number.isInteger(params.advanceBookingDays) || params.advanceBookingDays < 1) {
      return 'Advance booking window must be at least 1 day.';
    }
  } else if (params.mode === 'edit') {
    if (
      !Number.isInteger(params.serviceTimeMins) ||
      params.serviceTimeMins < 1 ||
      params.serviceTimeMins > 120
    ) {
      return 'Average service time must be between 1 and 120 minutes.';
    }
  }

  if (params.mode === 'create') {
    if (params.intakeQuestions.length > MAX_INTAKE_QUESTIONS) {
      return `You can add at most ${MAX_INTAKE_QUESTIONS} intake questions.`;
    }
    for (const q of params.intakeQuestions) {
      if (!q.label.trim()) {
        return 'Each intake question must have a label.';
      }
      if (q.label.trim().length > MAX_QUESTION_LABEL_LENGTH) {
        return `Intake question labels must be ${MAX_QUESTION_LABEL_LENGTH} characters or less.`;
      }
      if (q.type === 'DROPDOWN') {
        const opts = getDropdownQuestionOptions(q);
        if (opts.length < MIN_DROPDOWN_OPTIONS) {
          return `Dropdown question "${q.label.trim()}" requires at least ${MIN_DROPDOWN_OPTIONS} non-empty options.`;
        }
        if (opts.length > MAX_DROPDOWN_OPTIONS) {
          return `Dropdown question "${q.label.trim()}" can have at most ${MAX_DROPDOWN_OPTIONS} options.`;
        }
        const seen = new Set<string>();
        for (const opt of opts) {
          if (opt.length > MAX_DROPDOWN_OPTION_LENGTH) {
            return `Dropdown option "${opt}" in "${q.label.trim()}" must be ${MAX_DROPDOWN_OPTION_LENGTH} characters or less.`;
          }
          const lower = opt.toLowerCase();
          if (seen.has(lower)) {
            return `Dropdown question "${q.label.trim()}" contains duplicate option "${opt}".`;
          }
          seen.add(lower);
        }
      }
    }
  }

  return null;
}

export const HostEventForm: FC<HostEventFormProps> = ({
  mode,
  initialEvent,
  onSubmitCreate,
  onSubmitUpdate,
  submitLabel,
}) => {
  const { user } = useAuth();
  const initialIsAppt = Boolean(
    initialEvent?.supportedModes?.includes('APPOINTMENT') &&
      !initialEvent?.supportedModes?.includes('LIVE_QUEUE')
  );
  const firstRule = initialEvent?.schedule?.rules?.[0];

  const [hostDisplayName, setHostDisplayName] = useState(
    () => initialEvent?.hostDisplayName || user?.displayName || ''
  );
  const [title, setTitle] = useState(() => initialEvent?.title || '');
  const [description, setDescription] = useState(() => initialEvent?.description || '');
  const [category, setCategory] = useState<EventCategory>(
    () => (initialEvent?.category as EventCategory) || 'CLINIC'
  );
  const [eventMode, setEventMode] = useState<'LIVE_QUEUE' | 'APPOINTMENT'>(
    () => (initialIsAppt ? 'APPOINTMENT' : 'LIVE_QUEUE')
  );

  const [placeName, setPlaceName] = useState(() => initialEvent?.location?.placeName || '');
  const [address, setAddress] = useState(() => initialEvent?.location?.address || '');
  const [latStr, setLatStr] = useState(() =>
    typeof initialEvent?.location?.lat === 'number' ? String(initialEvent.location.lat) : ''
  );
  const [lngStr, setLngStr] = useState(() =>
    typeof initialEvent?.location?.lng === 'number' ? String(initialEvent.location.lng) : ''
  );
  const [timezone, setTimezone] = useState(() => initialEvent?.timezone || 'UTC');
  const [youtubeUrl, setYoutubeUrl] = useState(() => initialEvent?.youtubeVideoUrl || '');

  // Cover image state (preserved unless explicitly changed or removed)
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    () => initialEvent?.coverImageUrl ?? null
  );
  const [coverImageDirty, setCoverImageDirty] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Queue config (edit)
  const [serviceTimeMins, setServiceTimeMins] = useState<number>(
    () => initialEvent?.defaultQueueConfig?.defaultServiceTimeMins ?? 8
  );

  // Appointment config
  const [operatingDays, setOperatingDays] = useState<number[]>(() =>
    buildInitialOperatingDays(initialEvent)
  );
  const [startTime, setStartTime] = useState(() => firstRule?.startTime || '09:00');
  const [endTime, setEndTime] = useState(() => firstRule?.endTime || '17:00');
  const [slotDurationMins, setSlotDurationMins] = useState<AppointmentSlotDuration>(
    () => (initialEvent?.defaultApptConfig?.slotDurationMins as AppointmentSlotDuration) || 30
  );
  const [capacityPerSlot, setCapacityPerSlot] = useState<number>(
    () => initialEvent?.defaultApptConfig?.capacityPerSlot ?? 1
  );
  const [advanceBookingDays, setAdvanceBookingDays] = useState<number>(
    () => initialEvent?.defaultApptConfig?.advanceBookingDays ?? 14
  );
  const [allowCancellation, setAllowCancellation] = useState<boolean>(
    () => initialEvent?.defaultApptConfig?.allowCancellation ?? true
  );
  const [allowRescheduling, setAllowRescheduling] = useState<boolean>(
    () => initialEvent?.defaultApptConfig?.allowRescheduling ?? true
  );

  // Intake questions (create only)
  const [intakeQuestions, setIntakeQuestions] = useState<IntakeQuestionDraft[]>([]);
  const [optionDraftByQuestion, setOptionDraftByQuestion] = useState<Record<string, string>>({});
  const [optionErrorByQuestion, setOptionErrorByQuestion] = useState<Record<string, string | null>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const activeUploadRef = useRef<UploadEventImageHandle | null>(null);
  const cancelledHandlesRef = useRef<WeakSet<UploadEventImageHandle>>(new WeakSet());
  const tempUploadedUrlsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const userUidRef = useRef<string | null>(user?.uid ?? null);

  useEffect(() => {
    userUidRef.current = user?.uid ?? null;
  }, [user?.uid]);

  const cleanupOwnedStorageUrl = (url: string | null | undefined) => {
    const uid = userUidRef.current;
    if (url && uid && isHostStorageUrl(url, uid)) {
      void deleteEventImage(url);
    }
  };

  const cancelActiveUpload = () => {
    const active = activeUploadRef.current;
    if (!active) return;
    cancelledHandlesRef.current.add(active);
    activeUploadRef.current = null;
    active.cancel();
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cancelActiveUpload();
      for (const tempUrl of tempUploadedUrlsRef.current) {
        cleanupOwnedStorageUrl(tempUrl);
      }
      tempUploadedUrlsRef.current.clear();
    };
  }, []);

  const handleImageSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    const validation = validateEventImageFile(file);
    if (!validation.valid) {
      setUploadError(validation.error || 'Invalid image file.');
      return;
    }

    if (!user?.uid) {
      setUploadError('Please sign in before uploading an image.');
      return;
    }

    // Cancel any previous in-flight upload before starting a replacement upload
    cancelActiveUpload();

    setUploadProgress(0);
    let handle: UploadEventImageHandle | null = null;
    try {
      handle = uploadEventImage(user.uid, file, (pct) => {
        if (isMountedRef.current && activeUploadRef.current === handle) {
          setUploadProgress(pct);
        }
      });
      activeUploadRef.current = handle;
      const result = await handle.promise;

      const wasSupersededOrCancelled =
        !isMountedRef.current ||
        cancelledHandlesRef.current.has(handle) ||
        activeUploadRef.current !== handle;
      if (wasSupersededOrCancelled) {
        cleanupOwnedStorageUrl(result.downloadUrl);
        return;
      }

      activeUploadRef.current = null;
      // Clean up any uncommitted temporary upload being replaced (saved cover is retained until save succeeds)
      if (
        coverImageUrl &&
        coverImageUrl !== initialEvent?.coverImageUrl &&
        tempUploadedUrlsRef.current.has(coverImageUrl)
      ) {
        cleanupOwnedStorageUrl(coverImageUrl);
        tempUploadedUrlsRef.current.delete(coverImageUrl);
      }

      tempUploadedUrlsRef.current.add(result.downloadUrl);
      setCoverImageUrl(result.downloadUrl);
      setCoverImageDirty(true);
      setUploadProgress(null);
    } catch (err: unknown) {
      const wasIntentionalCancel =
        handle !== null && cancelledHandlesRef.current.has(handle);
      const isCurrentHandle = activeUploadRef.current === handle;
      if (isCurrentHandle) {
        activeUploadRef.current = null;
      }
      if (isMountedRef.current && (isCurrentHandle || activeUploadRef.current === null)) {
        setUploadProgress(null);
        if (!wasIntentionalCancel && isCurrentHandle) {
          setUploadError(err instanceof Error ? err.message : 'Image upload failed.');
        }
      }
    } finally {
      if (e.target) {
        e.target.value = '';
      }
    }
  };

  const toggleOperatingDay = (day: number) => {
    setOperatingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const addIntakeQuestion = () => {
    if (intakeQuestions.length >= MAX_INTAKE_QUESTIONS) return;
    setIntakeQuestions((prev) => [
      ...prev,
      {
        id: `q_${Date.now()}_${prev.length + 1}`,
        type: 'TEXT',
        label: '',
        required: false,
        options: [],
        optionsText: '',
      },
    ]);
  };

  const addDropdownOption = (questionId: string) => {
    const raw = optionDraftByQuestion[questionId] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) {
      setOptionErrorByQuestion((prev) => ({
        ...prev,
        [questionId]: 'Option cannot be blank.',
      }));
      return;
    }
    if (trimmed.length > MAX_DROPDOWN_OPTION_LENGTH) {
      setOptionErrorByQuestion((prev) => ({
        ...prev,
        [questionId]: `Options must be ${MAX_DROPDOWN_OPTION_LENGTH} characters or less.`,
      }));
      return;
    }

    const target = intakeQuestions.find((q) => q.id === questionId);
    if (!target) return;
    const existing = getDropdownQuestionOptions(target);
    if (existing.length >= MAX_DROPDOWN_OPTIONS) {
      setOptionErrorByQuestion((prev) => ({
        ...prev,
        [questionId]: `You can add at most ${MAX_DROPDOWN_OPTIONS} options.`,
      }));
      return;
    }
    if (existing.some((opt) => opt.toLowerCase() === trimmed.toLowerCase())) {
      setOptionErrorByQuestion((prev) => ({
        ...prev,
        [questionId]: `"${trimmed}" is already in the list.`,
      }));
      return;
    }

    const nextOptions = [...existing, trimmed];
    setIntakeQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? { ...q, options: nextOptions, optionsText: nextOptions.join(', ') }
          : q
      )
    );
    setOptionDraftByQuestion((prev) => ({ ...prev, [questionId]: '' }));
    setOptionErrorByQuestion((prev) => ({ ...prev, [questionId]: null }));
  };

  const removeDropdownOption = (questionId: string, optionIndex: number) => {
    setIntakeQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId) return q;
        const nextOptions = getDropdownQuestionOptions(q).filter((_, i) => i !== optionIndex);
        return { ...q, options: nextOptions, optionsText: nextOptions.join(', ') };
      })
    );
    setOptionErrorByQuestion((prev) => ({ ...prev, [questionId]: null }));
  };

  const moveDropdownOption = (
    questionId: string,
    optionIndex: number,
    direction: -1 | 1
  ) => {
    setIntakeQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId) return q;
        const current = getDropdownQuestionOptions(q);
        const targetIndex = optionIndex + direction;
        if (targetIndex < 0 || targetIndex >= current.length) return q;
        const nextOptions = [...current];
        const [moved] = nextOptions.splice(optionIndex, 1);
        nextOptions.splice(targetIndex, 0, moved);
        return { ...q, options: nextOptions, optionsText: nextOptions.join(', ') };
      })
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || uploadProgress !== null) return;

    const validationError = validateHostEventDraft({
      mode,
      hostDisplayName,
      title,
      description,
      placeName,
      latStr,
      lngStr,
      timezone,
      youtubeUrl,
      eventMode,
      operatingDays,
      startTime,
      endTime,
      capacityPerSlot,
      advanceBookingDays,
      serviceTimeMins,
      intakeQuestions,
    });

    if (validationError) {
      setFormError(validationError);
      return;
    }

    const locationPayload = {
      placeName: placeName.trim(),
      ...(address.trim() ? { address: address.trim() } : {}),
      ...(latStr.trim() && lngStr.trim()
        ? { lat: Number(latStr.trim()), lng: Number(lngStr.trim()) }
        : {}),
    };

    const apptConfigPayload =
      eventMode === 'APPOINTMENT'
        ? {
            operatingDays,
            startTime,
            endTime,
            slotDurationMins,
            capacityPerSlot,
            advanceBookingDays,
            allowCancellation,
            allowRescheduling,
          }
        : undefined;

    submittingRef.current = true;
    setIsSubmitting(true);
    setFormError(null);

    const submitWithCommittedCover = async (runSubmit: () => Promise<void>) => {
      const submittedCover = coverImageUrl;
      const wasTempCover = Boolean(submittedCover && tempUploadedUrlsRef.current.has(submittedCover));
      if (submittedCover && wasTempCover) {
        // Untrack before submit so synchronous unmount (replaceRoute) never deletes the newly saved cover
        tempUploadedUrlsRef.current.delete(submittedCover);
      }

      try {
        await runSubmit();
      } catch (err) {
        if (submittedCover && wasTempCover) {
          if (isMountedRef.current) {
            tempUploadedUrlsRef.current.add(submittedCover);
          } else {
            cleanupOwnedStorageUrl(submittedCover);
          }
        }
        throw err;
      }

      for (const staleTempUrl of tempUploadedUrlsRef.current) {
        cleanupOwnedStorageUrl(staleTempUrl);
      }
      tempUploadedUrlsRef.current.clear();
    };

    try {
      if (mode === 'create' && onSubmitCreate) {
        const sanitizedIntake = intakeQuestions.map((q) => ({
          id: q.id,
          type: q.type,
          label: q.label.trim(),
          required: q.required,
          ...(q.type === 'DROPDOWN'
            ? {
                options: getDropdownQuestionOptions(q),
              }
            : {}),
        }));

        await submitWithCommittedCover(() =>
          onSubmitCreate({
            hostDisplayName: hostDisplayName.trim(),
            title: title.trim(),
            description: description.trim(),
            category,
            location: locationPayload,
            timezone: timezone.trim(),
            coverImageUrl: coverImageUrl ?? null,
            youtubeVideoUrl: youtubeUrl.trim() || null,
            mode: eventMode,
            appointmentConfig: apptConfigPayload,
            intakeSchema: sanitizedIntake,
          })
        );
      } else if (mode === 'edit' && onSubmitUpdate && initialEvent) {
        const previousCoverUrl = initialEvent.coverImageUrl ?? null;
        await submitWithCommittedCover(() =>
          onSubmitUpdate({
            eventId: initialEvent.id,
            title: title.trim(),
            description: description.trim(),
            category,
            location: locationPayload,
            timezone: timezone.trim(),
            ...(coverImageDirty ? { coverImageUrl: coverImageUrl ?? null } : {}),
            youtubeVideoUrl: youtubeUrl.trim() || null,
            ...(eventMode === 'LIVE_QUEUE' ? { defaultServiceTimeMins: serviceTimeMins } : {}),
            ...(eventMode === 'APPOINTMENT' ? { appointmentConfig: apptConfigPayload } : {}),
          })
        );

        // Only remove the previously persisted cover image AFTER the DB mutation succeeds
        if (previousCoverUrl && coverImageDirty && coverImageUrl !== previousCoverUrl) {
          cleanupOwnedStorageUrl(previousCoverUrl);
        }
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save event.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate data-testid="host-event-form">
      {/* Basic Details */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3.5 shadow-xl">
        <h2 className="text-sm font-bold text-white">Event Details</h2>

        {mode === 'create' && (
          <div className="space-y-1">
            <label htmlFor="host-display-name" className="text-xs font-semibold text-slate-200">
              Host Display Name <span className="text-rose-400">*</span>
            </label>
            <input
              id="host-display-name"
              type="text"
              value={hostDisplayName}
              onChange={(e) => setHostDisplayName(e.target.value)}
              maxLength={100}
              placeholder="e.g. City Health Clinic"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="host-event-title" className="text-xs font-semibold text-slate-200">
            Event Title <span className="text-rose-400">*</span>
          </label>
          <input
            id="host-event-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="e.g. Walk-In Consultation"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="host-event-description" className="text-xs font-semibold text-slate-200">
            Description <span className="text-rose-400">*</span>
          </label>
          <textarea
            id="host-event-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder="Describe what attendees should expect..."
            className="w-full px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 resize-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="host-event-category" className="text-xs font-semibold text-slate-200">
            Category
          </label>
          <select
            id="host-event-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as EventCategory)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400"
          >
            {EVENT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {/* Service Mode */}
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-slate-200 block">
            Service Mode {mode === 'edit' && <span className="text-slate-400 font-normal">(Locked)</span>}
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={mode === 'edit'}
              onClick={() => setEventMode('LIVE_QUEUE')}
              data-testid="mode-live-queue-btn"
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                eventMode === 'LIVE_QUEUE'
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#0B0A1A]/70 border-white/10 text-slate-400'
              } disabled:opacity-70`}
            >
              <Users className="w-4 h-4" />
              <span>Live Queue</span>
            </button>
            <button
              type="button"
              disabled={mode === 'edit'}
              onClick={() => setEventMode('APPOINTMENT')}
              data-testid="mode-appointment-btn"
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                eventMode === 'APPOINTMENT'
                  ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200'
                  : 'bg-[#0B0A1A]/70 border-white/10 text-slate-400'
              } disabled:opacity-70`}
            >
              <Calendar className="w-4 h-4" />
              <span>Appointments</span>
            </button>
          </div>
        </div>
      </section>

      {/* Cover Image */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-cyan-400" />
          <span>Cover Image</span>
        </h2>

        {coverImageUrl && (
          <div className="relative rounded-xl overflow-hidden border border-white/10">
            <img
              src={coverImageUrl}
              alt="Event cover preview"
              className="w-full h-36 object-cover"
              data-testid="cover-image-preview"
            />
            <button
              type="button"
              onClick={() => {
                cancelActiveUpload();
                setUploadProgress(null);
                if (
                  coverImageUrl &&
                  coverImageUrl !== initialEvent?.coverImageUrl &&
                  tempUploadedUrlsRef.current.has(coverImageUrl)
                ) {
                  cleanupOwnedStorageUrl(coverImageUrl);
                  tempUploadedUrlsRef.current.delete(coverImageUrl);
                }
                setCoverImageUrl(null);
                setCoverImageDirty(true);
              }}
              data-testid="remove-cover-image-btn"
              className="absolute top-2 right-2 min-h-[36px] px-2.5 py-1 rounded-lg bg-black/75 text-rose-300 text-xs font-semibold flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleImageSelected}
          className="hidden"
          data-testid="cover-image-input"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadProgress !== null}
          data-testid="select-cover-image-btn"
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B0A1A] hover:bg-white/5 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2"
        >
          <Upload className="w-4 h-4 text-cyan-400" />
          <span>{coverImageUrl ? 'Change Cover Image' : 'Upload Cover Image (Max 5 MB)'}</span>
        </button>

        {uploadProgress !== null && (
          <div className="space-y-1" data-testid="cover-upload-progress">
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
            <p className="text-[11px] text-cyan-300">Uploading image... {uploadProgress}%</p>
          </div>
        )}

        {uploadError && (
          <p className="text-xs text-rose-300" role="alert" data-testid="cover-upload-error">
            {uploadError}
          </p>
        )}
      </section>

      {/* Location & Timezone */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3.5 shadow-xl">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <MapPin className="w-4 h-4 text-cyan-400" />
          <span>Venue &amp; Timezone</span>
        </h2>

        <div className="space-y-1">
          <label htmlFor="host-place-name" className="text-xs font-semibold text-slate-200">
            Venue / Place Name <span className="text-rose-400">*</span>
          </label>
          <input
            id="host-place-name"
            type="text"
            value={placeName}
            onChange={(e) => setPlaceName(e.target.value)}
            maxLength={120}
            placeholder="e.g. Main Lobby, Room 204"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="host-address" className="text-xs font-semibold text-slate-200">
            Street Address <span className="text-slate-400 font-normal">(Optional)</span>
          </label>
          <input
            id="host-address"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            maxLength={250}
            placeholder="123 Main St"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <MobileLocationPickerMap
          value={parseCoordinateStrings(latStr, lngStr)}
          onChange={(coords) => {
            setLatStr(coords ? String(coords.lat) : '');
            setLngStr(coords ? String(coords.lng) : '');
          }}
          placeName={placeName}
          disabled={isSubmitting}
        />

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="host-lat" className="text-[11px] font-semibold text-slate-300">
              Latitude (Optional)
            </label>
            <input
              id="host-lat"
              type="text"
              inputMode="decimal"
              value={latStr}
              onChange={(e) => setLatStr(e.target.value)}
              placeholder="23.8103"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="host-lng" className="text-[11px] font-semibold text-slate-300">
              Longitude (Optional)
            </label>
            <input
              id="host-lng"
              type="text"
              inputMode="decimal"
              value={lngStr}
              onChange={(e) => setLngStr(e.target.value)}
              placeholder="90.4125"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="host-timezone" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            <span>Event Timezone</span>
          </label>
          <select
            id="host-timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="host-youtube-url" className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-cyan-400" />
            <span>YouTube Preview URL <span className="text-slate-400 font-normal">(Optional)</span></span>
          </label>
          <input
            id="host-youtube-url"
            type="url"
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </section>

      {/* Mode-Specific Configuration */}
      {eventMode === 'LIVE_QUEUE' && mode === 'edit' && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
          data-testid="queue-config-section"
        >
          <h2 className="text-sm font-bold text-white">Live Queue Configuration</h2>
          <div className="space-y-1">
            <label htmlFor="host-service-time" className="text-xs font-semibold text-slate-200">
              Average Service Time (minutes, 1–120)
            </label>
            <input
              id="host-service-time"
              type="number"
              min={1}
              max={120}
              value={serviceTimeMins}
              onChange={(e) => setServiceTimeMins(Number(e.target.value) || 0)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
        </section>
      )}

      {eventMode === 'APPOINTMENT' && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3.5 shadow-xl"
          data-testid="appointment-config-section"
        >
          <h2 className="text-sm font-bold text-white">Appointment Schedule &amp; Capacity</h2>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 block">Operating Days</span>
            <div className="grid grid-cols-7 gap-1">
              {DAYS_OF_WEEK.map((d) => {
                const active = operatingDays.includes(d.day);
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => toggleOperatingDay(d.day)}
                    aria-pressed={active}
                    data-testid={`day-toggle-${d.day}`}
                    className={`min-h-[44px] rounded-xl text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-[#0B0A1A] border-white/10 text-slate-400'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="appt-start-time" className="text-xs font-semibold text-slate-200">
                Start Time
              </label>
              <input
                id="appt-start-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="appt-end-time" className="text-xs font-semibold text-slate-200">
                End Time
              </label>
              <input
                id="appt-end-time"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label htmlFor="appt-duration" className="text-[11px] font-semibold text-slate-200">
                Slot (min)
              </label>
              <select
                id="appt-duration"
                value={slotDurationMins}
                onChange={(e) => setSlotDurationMins(Number(e.target.value) as AppointmentSlotDuration)}
                className="w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white"
              >
                {APPOINTMENT_SLOT_DURATIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins}m
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="appt-capacity" className="text-[11px] font-semibold text-slate-200">
                Capacity
              </label>
              <input
                id="appt-capacity"
                type="number"
                min={1}
                value={capacityPerSlot}
                onChange={(e) => setCapacityPerSlot(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="appt-advance" className="text-[11px] font-semibold text-slate-200">
                Window (days)
              </label>
              <input
                id="appt-advance"
                type="number"
                min={1}
                value={advanceBookingDays}
                onChange={(e) => setAdvanceBookingDays(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1 text-xs">
            <label className="flex items-center justify-between min-h-[44px] px-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
              <span className="text-slate-200 font-medium">Allow attendee cancellation</span>
              <input
                type="checkbox"
                checked={allowCancellation}
                onChange={(e) => setAllowCancellation(e.target.checked)}
                className="w-4 h-4 accent-cyan-500"
              />
            </label>
            <label className="flex items-center justify-between min-h-[44px] px-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
              <span className="text-slate-200 font-medium">Allow attendee rescheduling</span>
              <input
                type="checkbox"
                checked={allowRescheduling}
                onChange={(e) => setAllowRescheduling(e.target.checked)}
                className="w-4 h-4 accent-cyan-500"
              />
            </label>
          </div>
        </section>
      )}

      {/* Intake Questions (Create only) */}
      {mode === 'create' && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
          data-testid="intake-builder-section"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Attendee Intake Questions</h2>
            <button
              type="button"
              disabled={intakeQuestions.length >= MAX_INTAKE_QUESTIONS}
              onClick={addIntakeQuestion}
              data-testid="add-intake-question-btn"
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-semibold flex items-center gap-1 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          {intakeQuestions.length === 0 ? (
            <p className="text-xs text-slate-400">
              Optional: collect up to {MAX_INTAKE_QUESTIONS} intake questions when attendees join or book.
            </p>
          ) : (
            <div className="space-y-3">
              {intakeQuestions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-400">
                      Question {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIntakeQuestions((prev) => prev.filter((item) => item.id !== q.id));
                        setOptionDraftByQuestion((prev) => {
                          const next = { ...prev };
                          delete next[q.id];
                          return next;
                        });
                        setOptionErrorByQuestion((prev) => {
                          const next = { ...prev };
                          delete next[q.id];
                          return next;
                        });
                      }}
                      className="text-xs text-rose-300 hover:text-rose-200 px-2 py-1"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={q.label}
                    onChange={(e) =>
                      setIntakeQuestions((prev) =>
                        prev.map((item) => (item.id === q.id ? { ...item, label: e.target.value } : item))
                      )
                    }
                    placeholder="Question prompt"
                    maxLength={MAX_QUESTION_LABEL_LENGTH}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={q.type}
                      onChange={(e) =>
                        setIntakeQuestions((prev) =>
                          prev.map((item) =>
                            item.id === q.id
                              ? { ...item, type: e.target.value as 'TEXT' | 'DROPDOWN' }
                              : item
                          )
                        )
                      }
                      className="min-h-[44px] px-2.5 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white"
                    >
                      <option value="TEXT">Short Text</option>
                      <option value="DROPDOWN">Dropdown</option>
                    </select>
                    <label className="flex items-center gap-1.5 text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={q.required}
                        onChange={(e) =>
                          setIntakeQuestions((prev) =>
                            prev.map((item) =>
                              item.id === q.id ? { ...item, required: e.target.checked } : item
                            )
                          )
                        }
                        className="w-4 h-4 accent-cyan-500"
                      />
                      Required
                    </label>
                  </div>
                  {q.type === 'DROPDOWN' && (() => {
                    const dropdownOptions = getDropdownQuestionOptions(q);
                    const draftOption = optionDraftByQuestion[q.id] ?? '';
                    const optionError = optionErrorByQuestion[q.id] ?? null;
                    const atLimit = dropdownOptions.length >= MAX_DROPDOWN_OPTIONS;

                    return (
                      <div
                        className="space-y-2 pt-1"
                        data-testid={`dropdown-options-editor-${idx}`}
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Options ({dropdownOptions.length}/{MAX_DROPDOWN_OPTIONS})
                          </span>
                          <span>Min {MIN_DROPDOWN_OPTIONS}</span>
                        </div>

                        {dropdownOptions.length > 0 && (
                          <ul
                            className="space-y-1.5"
                            aria-label={`Dropdown options for question ${idx + 1}`}
                          >
                            {dropdownOptions.map((opt, optIdx) => (
                              <li
                                key={`${q.id}-opt-${opt}`}
                                data-testid={`dropdown-option-row-${idx}-${optIdx}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#0B0A1A] border border-white/10"
                              >
                                <span className="text-xs text-white truncate flex-1">
                                  {optIdx + 1}. {opt}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    data-testid={`move-option-up-${idx}-${optIdx}`}
                                    disabled={optIdx === 0}
                                    onClick={() => moveDropdownOption(q.id, optIdx, -1)}
                                    aria-label={`Move option ${opt} up`}
                                    className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`move-option-down-${idx}-${optIdx}`}
                                    disabled={optIdx === dropdownOptions.length - 1}
                                    onClick={() => moveDropdownOption(q.id, optIdx, 1)}
                                    aria-label={`Move option ${opt} down`}
                                    className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`remove-option-${idx}-${optIdx}`}
                                    onClick={() => removeDropdownOption(q.id, optIdx)}
                                    aria-label={`Remove option ${opt}`}
                                    className="p-1.5 rounded-lg text-rose-300 hover:text-rose-200 hover:bg-rose-500/10"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={draftOption}
                            disabled={atLimit}
                            maxLength={MAX_DROPDOWN_OPTION_LENGTH}
                            data-testid={`dropdown-option-input-${idx}`}
                            aria-label={`New option for question ${idx + 1}`}
                            onChange={(e) => {
                              setOptionDraftByQuestion((prev) => ({
                                ...prev,
                                [q.id]: e.target.value,
                              }));
                              if (optionError) {
                                setOptionErrorByQuestion((prev) => ({
                                  ...prev,
                                  [q.id]: null,
                                }));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addDropdownOption(q.id);
                              }
                            }}
                            placeholder={
                              atLimit
                                ? `Maximum ${MAX_DROPDOWN_OPTIONS} options reached`
                                : 'Add an option (e.g. Option A)'
                            }
                            className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white disabled:opacity-50"
                          />
                          <button
                            type="button"
                            disabled={atLimit}
                            data-testid={`add-dropdown-option-btn-${idx}`}
                            onClick={() => addDropdownOption(q.id)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/25 disabled:opacity-40 shrink-0"
                          >
                            Add Option
                          </button>
                        </div>

                        {optionError && (
                          <p
                            role="alert"
                            data-testid={`dropdown-option-error-${idx}`}
                            className="text-[11px] text-rose-300"
                          >
                            {optionError}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {formError && (
        <div
          role="alert"
          data-testid="host-event-form-error"
          className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting || uploadProgress !== null}
        data-testid="host-event-submit-btn"
        className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Saving...</span>
          </>
        ) : (
          <span>{submitLabel || (mode === 'create' ? 'Create Event' : 'Save Changes')}</span>
        )}
      </button>
    </form>
  );
};

