import { useState, useEffect, useCallback, useRef, type FC, type FormEvent } from 'react';
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Users,
  Calendar,
  MapPin,
  Clock,
  User,
  Navigation,
  ExternalLink,
  Video,
  Megaphone,
  ThumbsUp,
  ThumbsDown,
  MessageSquare,
  Send,
  AlertTriangle,
  Loader2,
  RefreshCw,
  FileText,
  LogIn,
  Ticket,
  ArrowRight,
} from 'lucide-react';
import { QueueFlowLogo } from '../components/brand/QueueFlowLogo';
import { EventRatingSection } from '../components/ratings/EventRatingSection';
import { MobileEventVenueMap } from '../components/events/MobileEventVenueMap';
import { MobileAuthModal } from '../components/auth/MobileAuthModal';
import { useAuth } from '../context/AuthContext';
import { useNavigation, type NavTab } from '../context/NavigationContext';
import { getMobileFirestore } from '../lib/firebase';
import {
  fetchEventDetail,
  trpc,
  isAppointmentEvent,
  isLiveQueueEvent,
  type EventDetailItem,
  type AnnouncementItem,
  type EventCommentItem,
  type ActiveTicketSummary,
} from '../lib/api';
import { parseYouTubeUrl } from '../lib/youtube';
import { buildVenueDirectionsUrl } from '../lib/directions';

export interface EventDetailScreenProps {
  eventId: string;
  originatingTab: NavTab;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const COMMENT_MAX_LENGTH = 500;

function extractCreatedAtIso(value: unknown): string {
  if (value && typeof value === 'object') {
    const maybeTimestamp = value as { toDate?: () => Date };
    if (typeof maybeTimestamp.toDate === 'function') {
      return maybeTimestamp.toDate().toISOString();
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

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

function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatScheduleRules(rules?: unknown[]): string[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const lines: string[] = [];
  for (const r of rules) {
    if (!r || typeof r !== 'object') continue;
    const rule = r as { dayOfWeek?: unknown; startTime?: unknown; endTime?: unknown };
    if (
      typeof rule.dayOfWeek === 'number' &&
      rule.dayOfWeek >= 0 &&
      rule.dayOfWeek <= 6 &&
      typeof rule.startTime === 'string' &&
      typeof rule.endTime === 'string'
    ) {
      lines.push(`${WEEKDAY_NAMES[rule.dayOfWeek]}: ${rule.startTime} – ${rule.endTime}`);
    }
  }
  return lines;
}

export const EventDetailScreen: FC<EventDetailScreenProps> = ({
  eventId,
  originatingTab,
}) => {
  const { goBack, pushRoute } = useNavigation();
  const { user, isAnonymous } = useAuth();

  const [event, setEvent] = useState<EventDetailItem | null>(null);
  const [activeTicket, setActiveTicket] = useState<ActiveTicketSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(false);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);
  const [reactingId, setReactingId] = useState<string | null>(null);

  const [comments, setComments] = useState<EventCommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentSubmitError, setCommentSubmitError] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Cache authenticated caller reactions across real-time announcement snapshots
  const userReactionsRef = useRef<Map<string, 'LIKE' | 'DISLIKE' | null>>(new Map());

  const loadEvent = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    setImageError(false);

    try {
      const detail = await fetchEventDetail(eventId, signal);
      if (signal?.aborted) return;
      setEvent(detail);
      setLoading(false);
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      setEvent(null);
      setError(err instanceof Error ? err.message : 'Unable to load event details.');
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    const controller = new AbortController();
    setEvent(null);
    setActiveTicket(null);
    setAnnouncements([]);
    setComments([]);
    userReactionsRef.current.clear();
    void loadEvent(controller.signal);
    return () => controller.abort();
  }, [loadEvent]);

  // Keep active ticket indicator synchronized with both loaded event and current user identity
  useEffect(() => {
    const targetEventId = event?.id;
    const currentUid = user?.uid;
    if (!targetEventId || !currentUid) {
      setActiveTicket(null);
      return;
    }

    let isCancelled = false;
    trpc.tickets.getMyActiveTicket
      .query({ eventId: targetEventId })
      .then((res) => {
        if (!isCancelled) setActiveTicket(res);
      })
      .catch(() => {
        if (!isCancelled) setActiveTicket(null);
      });

    return () => {
      isCancelled = true;
    };
  }, [event?.id, user?.uid]);

  // Real-time announcements listener with safe one-shot tRPC fallback
  useEffect(() => {
    const targetEventId = event?.id;
    if (!targetEventId) return;

    let isCancelled = false;
    let unsubscribe: Unsubscribe | undefined;
    let fallbackTriggered = false;

    const runFallbackFetch = () => {
      if (isCancelled || fallbackTriggered) return;
      fallbackTriggered = true;
      setAnnouncementsLoading(true);
      trpc.announcements.list
        .query({ eventId: targetEventId, limit: 20 })
        .then((res) => {
          if (isCancelled) return;
          const items = res.announcements || [];
          items.forEach((a) => userReactionsRef.current.set(a.id, a.userReaction));
          setAnnouncements(items);
          setAnnouncementsError(null);
        })
        .catch(() => {
          if (!isCancelled) setAnnouncementsError('Unable to load announcements right now.');
        })
        .finally(() => {
          if (!isCancelled) setAnnouncementsLoading(false);
        });
    };

    setAnnouncementsLoading(true);
    setAnnouncementsError(null);

    try {
      const firestore = getMobileFirestore();
      if (!firestore) {
        runFallbackFetch();
      } else {
        const annQuery = query(
          collection(firestore, `events/${targetEventId}/announcements`),
          orderBy('createdAt', 'desc'),
          limit(20)
        );

        unsubscribe = onSnapshot(
          annQuery,
          (snapshot) => {
            if (isCancelled) return;
            setAnnouncements((prev) => {
              const prevReactions = new Map<string, 'LIKE' | 'DISLIKE' | null>();
              prev.forEach((item) => prevReactions.set(item.id, item.userReaction));

              return snapshot.docs.map((docSnap) => {
                const data = docSnap.data();
                const metrics = data.metrics || {};
                const cached = userReactionsRef.current.get(docSnap.id);
                const resolvedReaction =
                  cached !== undefined ? cached : (prevReactions.get(docSnap.id) ?? null);

                return {
                  id: docSnap.id,
                  eventId: targetEventId,
                  authorId: data.authorId || '',
                  authorDisplayName: data.authorDisplayName || 'Event Host',
                  content: data.content || data.text || '',
                  metrics: {
                    likeCount: Math.max(0, Number(metrics.likeCount) || 0),
                    dislikeCount: Math.max(0, Number(metrics.dislikeCount) || 0),
                  },
                  userReaction: resolvedReaction,
                  createdAt: extractCreatedAtIso(data.createdAt),
                };
              });
            });
            setAnnouncementsError(null);
            setAnnouncementsLoading(false);
          },
          () => {
            runFallbackFetch();
          }
        );
      }
    } catch {
      runFallbackFetch();
    }

    return () => {
      isCancelled = true;
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [event?.id]);

  // Hydrate per-user announcement reaction state when registered auth resolves or changes
  useEffect(() => {
    const targetEventId = event?.id;
    userReactionsRef.current.clear();

    if (!targetEventId || !user?.uid || isAnonymous) {
      setAnnouncements((prev) => prev.map((a) => ({ ...a, userReaction: null })));
      return;
    }

    let isCancelled = false;
    trpc.announcements.list
      .query({ eventId: targetEventId, limit: 20 })
      .then((res) => {
        if (isCancelled) return;
        const reactionMap = new Map<string, 'LIKE' | 'DISLIKE' | null>();
        (res.announcements || []).forEach((a) => {
          userReactionsRef.current.set(a.id, a.userReaction);
          reactionMap.set(a.id, a.userReaction);
        });
        setAnnouncements((prev) =>
          prev.map((a) => ({
            ...a,
            userReaction: reactionMap.get(a.id) ?? userReactionsRef.current.get(a.id) ?? null,
          }))
        );
      })
      .catch(() => {
        // Non-fatal: real-time counts remain active
      });

    return () => {
      isCancelled = true;
    };
  }, [event?.id, user?.uid, isAnonymous]);

  // Real-time comments listener with safe one-shot tRPC fallback
  useEffect(() => {
    const targetEventId = event?.id;
    if (!targetEventId) return;

    let isCancelled = false;
    let unsubscribe: Unsubscribe | undefined;
    let fallbackTriggered = false;

    const runFallbackFetch = () => {
      if (isCancelled || fallbackTriggered) return;
      fallbackTriggered = true;
      setCommentsLoading(true);
      trpc.comments.list
        .query({ eventId: targetEventId, limit: 50 })
        .then((res) => {
          if (isCancelled) return;
          setComments(res.comments || []);
          setCommentsError(null);
        })
        .catch(() => {
          if (!isCancelled) setCommentsError('Unable to load comments right now.');
        })
        .finally(() => {
          if (!isCancelled) setCommentsLoading(false);
        });
    };

    setCommentsLoading(true);
    setCommentsError(null);

    try {
      const firestore = getMobileFirestore();
      if (!firestore) {
        runFallbackFetch();
      } else {
        const commentsQuery = query(
          collection(firestore, `events/${targetEventId}/comments`),
          orderBy('createdAt', 'asc'),
          limit(50)
        );

        unsubscribe = onSnapshot(
          commentsQuery,
          (snapshot) => {
            if (isCancelled) return;
            const items: EventCommentItem[] = snapshot.docs.map((docSnap) => {
              const data = docSnap.data();
              const resolvedText = data.content || data.text || '';
              return {
                id: docSnap.id,
                eventId: targetEventId,
                userId: data.userId || data.authorId || '',
                authorId: data.authorId || data.userId || '',
                authorDisplayName: data.authorDisplayName || 'QueueFlow User',
                authorUsername: data.authorUsername || null,
                content: resolvedText,
                text: resolvedText,
                createdAt: extractCreatedAtIso(data.createdAt),
                isHost: Boolean(data.isHost),
              };
            });
            setComments(items);
            setCommentsError(null);
            setCommentsLoading(false);
          },
          () => {
            runFallbackFetch();
          }
        );
      }
    } catch {
      runFallbackFetch();
    }

    return () => {
      isCancelled = true;
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [event?.id]);

  const handleReact = async (announcementId: string, type: 'LIKE' | 'DISLIKE') => {
    if (!user || isAnonymous) {
      setAuthModalOpen(true);
      return;
    }
    if (reactingId) return;

    setReactingId(announcementId);
    try {
      const updated = await trpc.announcements.react.mutate({
        eventId,
        announcementId,
        type,
      });
      userReactionsRef.current.set(updated.announcementId, updated.userReaction);
      setAnnouncements((prev) =>
        prev.map((a) =>
          a.id === updated.announcementId
            ? { ...a, userReaction: updated.userReaction, metrics: updated.metrics }
            : a
        )
      );
    } catch {
      // Keep UI intact; user can retry
    } finally {
      setReactingId(null);
    }
  };

  const handlePostComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || isAnonymous) {
      setAuthModalOpen(true);
      return;
    }
    const trimmed = commentInput.trim();
    if (!trimmed || postingComment) return;

    setPostingComment(true);
    setCommentSubmitError(null);
    try {
      const created = await trpc.comments.post.mutate({
        eventId,
        content: trimmed,
      });
      setComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
      setCommentInput('');
    } catch (err: unknown) {
      setCommentSubmitError(
        err instanceof Error ? err.message : 'Could not post your comment. Please try again.'
      );
    } finally {
      setPostingComment(false);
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
        <span className="text-[11px] text-slate-400">From {formatTabLabel(originatingTab)}</span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5" data-testid="event-detail-loading" aria-busy="true">
        {renderTopBar('Event Details')}
        <div className="rounded-2xl bg-[#131127] border border-white/10 overflow-hidden animate-pulse">
          <div className="h-44 bg-white/5" />
          <div className="p-5 space-y-3">
            <div className="h-5 w-3/4 bg-white/10 rounded" />
            <div className="h-4 w-1/2 bg-white/10 rounded" />
            <div className="h-16 w-full bg-white/5 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="space-y-5" data-testid="event-detail-error">
        {renderTopBar('Event Details')}
        <div
          role="alert"
          className="p-6 rounded-2xl bg-[#131127] border border-white/10 text-center space-y-4 shadow-xl"
        >
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Event Unavailable</h2>
            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
              {error || 'This event could not be found or is no longer active.'}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => void loadEvent()}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/30 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Try Again</span>
            </button>
            <button
              type="button"
              onClick={goBack}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold"
            >
              Return to {formatTabLabel(originatingTab)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isAppointment = isAppointmentEvent(event);
  const isLiveQueue = isLiveQueueEvent(event);
  const showCoverImage = Boolean(event.coverImageUrl) && !imageError;
  const parsedVideo = parseYouTubeUrl(event.youtubeVideoUrl);
  const directionsUrl = buildVenueDirectionsUrl(event.location);
  const scheduleRules = formatScheduleRules(event.schedule?.rules);

  return (
    <div className="space-y-5 pb-6" data-testid={`event-detail-screen-${event.id}`}>
      {renderTopBar(event.title)}

      {/* Hero Card */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 overflow-hidden shadow-xl">
        <div className="relative h-44 w-full bg-slate-900">
          {showCoverImage ? (
            <img
              src={event.coverImageUrl!}
              alt={event.title}
              onError={() => setImageError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-indigo-950 via-[#131127] to-cyan-950 flex items-center justify-center">
              <QueueFlowLogo variant="icon" size="sm" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#131127] via-transparent to-black/40 pointer-events-none" />
          <div className="absolute top-3 left-3">
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/60 backdrop-blur-md text-cyan-300 border border-white/15 uppercase tracking-wider">
              {event.category || 'General'}
            </span>
          </div>
          <div className="absolute top-3 right-3">
            {isAppointment ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-600/90 text-indigo-50 border border-indigo-400/30 uppercase tracking-wider flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                <span>Appointment</span>
              </span>
            ) : isLiveQueue ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 uppercase tracking-wider flex items-center gap-1">
                <Users className="w-3 h-3" />
                <span>Live Queue</span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-lg font-bold text-white leading-snug">{event.title}</h2>
            <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              {event.status === 'ACTIVE' ? 'Active' : event.status}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Hosted by {event.hostDisplayName}</span>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
            {event.description || 'No description provided.'}
          </p>
        </div>
      </section>

      {/* Availability & Service Details */}
      <section className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          {isAppointment ? (
            <Calendar className="w-4 h-4 text-indigo-400" />
          ) : (
            <Users className="w-4 h-4 text-cyan-400" />
          )}
          <span>{isAppointment ? 'Appointment Availability' : 'Live Queue Details'}</span>
        </h2>

        <div className="space-y-2 text-xs text-slate-300">
          {isLiveQueue && event.defaultQueueConfig && (
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
                <span className="text-[11px] text-slate-400 block">Token Prefix</span>
                <span className="font-semibold text-white">
                  {event.defaultQueueConfig.tokenPrefix || 'A'}
                </span>
              </div>
              {typeof event.defaultQueueConfig.defaultServiceTimeMins === 'number' && (
                <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
                  <span className="text-[11px] text-slate-400 block">Avg. Service Time</span>
                  <span className="font-semibold text-white">
                    {event.defaultQueueConfig.defaultServiceTimeMins} mins
                  </span>
                </div>
              )}
            </div>
          )}

          {isAppointment && event.defaultApptConfig && (
            <div className="grid grid-cols-2 gap-2">
              {typeof event.defaultApptConfig.slotDurationMins === 'number' && (
                <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
                  <span className="text-[11px] text-slate-400 block">Slot Duration</span>
                  <span className="font-semibold text-white">
                    {event.defaultApptConfig.slotDurationMins} mins
                  </span>
                </div>
              )}
              {typeof event.defaultApptConfig.advanceBookingDays === 'number' && (
                <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10">
                  <span className="text-[11px] text-slate-400 block">Booking Window</span>
                  <span className="font-semibold text-white">
                    Up to {event.defaultApptConfig.advanceBookingDays} days ahead
                  </span>
                </div>
              )}
            </div>
          )}

          {event.schedule?.timezone && (
            <div className="flex items-center gap-2 text-slate-300 pt-1">
              <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Timezone: {event.schedule.timezone}</span>
            </div>
          )}

          {scheduleRules.length > 0 && (
            <div className="p-2.5 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1">
              <span className="text-[11px] font-semibold text-slate-400 block">Operating Hours</span>
              {scheduleRules.map((line) => (
                <p key={line} className="text-xs text-slate-200">{line}</p>
              ))}
            </div>
          )}

          {event.intakeSchema.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-slate-400 pt-1">
              <FileText className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>
                Includes {event.intakeSchema.length}{' '}
                {event.intakeSchema.length === 1 ? 'intake question' : 'intake questions'} upon joining.
              </span>
            </div>
          )}

          {isLiveQueue && (
            <div className="pt-2">
              {activeTicket ? (
                <button
                  type="button"
                  data-testid="event-detail-view-ticket"
                  onClick={() =>
                    pushRoute({
                      name: 'ticket-detail',
                      eventId: event.id,
                      ticketId: activeTicket.ticketId,
                    })
                  }
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-100 text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-emerald-300" />
                    <span>
                      View Active Ticket ({activeTicket.displayToken || activeTicket.status})
                    </span>
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : event.status === 'ACTIVE' ? (
                <button
                  type="button"
                  data-testid="event-detail-join-queue"
                  onClick={() => pushRoute({ name: 'join-queue', eventId: event.id })}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-between gap-2 transition-all shadow-lg shadow-indigo-500/20"
                >
                  <span className="flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    <span>Join Live Queue</span>
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <p className="text-xs text-amber-300" data-testid="event-detail-queue-unavailable">
                  This queue is not currently accepting new attendees.
                </p>
              )}
            </div>
          )}

          {isAppointment && (
            <div className="pt-2">
              {event.status === 'ACTIVE' &&
              event.schedule &&
              event.defaultApptConfig &&
              typeof event.defaultApptConfig.slotDurationMins === 'number' &&
              event.defaultApptConfig.slotDurationMins > 0 ? (
                <button
                  type="button"
                  data-testid="event-detail-book-appointment"
                  onClick={() => pushRoute({ name: 'book-appointment', eventId: event.id })}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-between gap-2 transition-all shadow-lg shadow-indigo-500/20"
                >
                  <span className="flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    <span>Book Appointment</span>
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <p className="text-xs text-amber-300" data-testid="event-detail-appointment-unavailable">
                  Appointments are not currently accepting bookings for this event.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* YouTube Video Embed */}
      {parsedVideo.valid && parsedVideo.embedUrl && parsedVideo.watchUrl && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
          data-testid="event-detail-video"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Video className="w-4 h-4 text-cyan-400" />
              <span>Event Preview</span>
            </h2>
            <a
              href={parsedVideo.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300 min-h-[44px] px-2"
            >
              <span>Open on YouTube</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-white/10">
            <iframe
              src={parsedVideo.embedUrl}
              title={`Event preview: ${event.title}`}
              className="absolute inset-0 w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </section>
      )}

      {/* Venue & Directions */}
      {(event.location?.placeName || event.location?.address || directionsUrl) && (
        <section
          className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
          data-testid="event-detail-venue"
        >
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <MapPin className="w-4 h-4 text-cyan-400" />
            <span>Venue &amp; Location</span>
          </h2>
          <div className="space-y-1 text-xs">
            {event.location?.placeName && (
              <p className="font-semibold text-white text-sm">{event.location.placeName}</p>
            )}
            {event.location?.address && (
              <p className="text-slate-400">{event.location.address}</p>
            )}
          </div>
          <MobileEventVenueMap eventId={event.id} location={event.location} />
          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="event-directions-link"
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Navigation className="w-4 h-4" />
              <span>Get Directions</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </section>
      )}

      {/* Announcements */}
      <section
        className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
        data-testid="event-detail-announcements"
      >
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-indigo-400" />
          <span>Host Announcements</span>
        </h2>

        {announcementsLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            <span>Loading announcements...</span>
          </div>
        ) : announcementsError ? (
          <p className="text-xs text-rose-300">{announcementsError}</p>
        ) : announcements.length === 0 ? (
          <p className="text-xs text-slate-400">No announcements posted for this event yet.</p>
        ) : (
          <div className="space-y-3">
            {announcements.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-semibold text-indigo-300">{item.authorDisplayName}</span>
                  {item.createdAt && <span>{formatDateTime(item.createdAt)}</span>}
                </div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {item.content}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={reactingId === item.id}
                    onClick={() => void handleReact(item.id, 'LIKE')}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                      item.userReaction === 'LIKE'
                        ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-300'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>{item.metrics.likeCount}</span>
                  </button>
                  <button
                    type="button"
                    disabled={reactingId === item.id}
                    onClick={() => void handleReact(item.id, 'DISLIKE')}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                      item.userReaction === 'DISLIKE'
                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                    <span>{item.metrics.dislikeCount}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Comments */}
      <section
        className="rounded-2xl bg-[#131127] border border-white/10 p-4 space-y-3 shadow-xl"
        data-testid="event-detail-comments"
      >
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-cyan-400" />
          <span>Discussion ({comments.length})</span>
        </h2>

        {!user || isAnonymous ? (
          <div
            className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-between gap-3"
            data-testid="comments-guest-banner"
          >
            <p className="text-xs text-indigo-200 leading-relaxed">
              Sign in with a registered account to post comments.
            </p>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="shrink-0 min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handlePostComment(e)} className="space-y-2">
            <label htmlFor="event-comment-input" className="sr-only">
              Write a comment
            </label>
            <textarea
              id="event-comment-input"
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              maxLength={COMMENT_MAX_LENGTH}
              rows={2}
              placeholder="Ask a question or share an update..."
              className="w-full rounded-xl bg-[#0B0A1A] border border-white/10 p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 resize-none"
            />
            {commentSubmitError && (
              <p className="text-xs text-rose-300" role="alert">
                {commentSubmitError}
              </p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                {commentInput.length}/{COMMENT_MAX_LENGTH}
              </span>
              <button
                type="submit"
                disabled={postingComment || !commentInput.trim()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {postingComment ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Post Comment</span>
              </button>
            </div>
          </form>
        )}

        {commentsLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading discussion...</span>
          </div>
        ) : commentsError ? (
          <p className="text-xs text-rose-300">{commentsError}</p>
        ) : comments.length === 0 ? (
          <p className="text-xs text-slate-400">No comments yet. Be the first to ask a question.</p>
        ) : (
          <div className="space-y-2.5">
            {comments.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-white truncate">
                      {c.authorDisplayName}
                    </span>
                    {c.isHost && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[9px] font-bold uppercase">
                        HOST
                      </span>
                    )}
                  </div>
                  {c.createdAt && (
                    <span className="text-slate-500 shrink-0">{formatDateTime(c.createdAt)}</span>
                  )}
                </div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {c.content || c.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Ratings & Reviews (reuses existing Android rating component) */}
      <EventRatingSection
        eventId={event.id}
        eventTitle={event.title}
        allowSubmit={false}
        isVisitCompleted={false}
      />

      <MobileAuthModal
        isOpen={authModalOpen}
        initialMode="signin"
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};

