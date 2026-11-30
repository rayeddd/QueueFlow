import {
  createTRPCUntypedClient,
  createTRPCClientProxy,
  httpBatchLink,
  TRPCClientError,
} from '@trpc/client';
import { getMobileFirebaseClient } from './firebase';
import { validateApiUrl } from './validate-api-url';
import type { ServiceTelemetryData } from '../../../ml/features';

export interface PublicEventItem {
  id: string;
  title: string;
  description?: string;
  category?: string;
  status: string;
  hostDisplayName?: string;
}

export interface DiscoveryEventItem {
  id: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  coverImageUrl: string | null;
  youtubeVideoUrl?: string | null;
  status: string;
  supportedModes: string[];
  location: {
    placeName?: string;
    address?: string;
    lat?: number;
    lng?: number;
  } | null;
  schedule: {
    type?: string;
    timezone?: string;
    rules?: unknown[];
    exceptions?: unknown[];
  } | null;
  ratingMetrics: {
    average: number;
    count: number;
  } | null;
  createdAt: string | null;
}

export interface DiscoveryEventsResult {
  items: DiscoveryEventItem[];
  nextCursor: string | null;
  count: number;
}

export interface FetchDiscoveryEventsOptions {
  category?: string;
  limit?: number;
  cursor?: string | null;
  signal?: AbortSignal;
}

export interface ActiveTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  location?: { placeName?: string; address?: string; lat?: number; lng?: number };
  status: 'WAITING' | 'NEXT' | 'CALLED';
  displayToken: string | null;
  tokenSequence: number | null;
  sessionId: string;
  type: string;
  createdAt: string | null;
}

export interface HistoryTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  status: 'COMPLETED' | 'SKIPPED' | 'NO_SHOW' | 'CANCELLED';
  displayToken: string | null;
  tokenSequence: number | null;
  sessionId: string;
  type: string;
  createdAt: string | null;
  completedAt?: string | null;
}

export interface AppointmentSlotData {
  slotId: string;
  startTime: string;
  endTime: string;
  displayTime: string;
  date: string;
  timezone: string;
}

export interface AppointmentTicketItem {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCategory: string;
  hostDisplayName?: string;
  location?: { placeName?: string; address?: string; lat?: number; lng?: number };
  status: string;
  type: string;
  sessionId: string;
  apptData: AppointmentSlotData | null;
  createdAt: string | null;
  completedAt?: string | null;
}

export interface MyTicketsResult {
  active: ActiveTicketItem[];
  history: HistoryTicketItem[];
  appointments: AppointmentTicketItem[];
}

export interface IntakeResponseItem {
  questionId: string;
  questionLabel?: string;
  questionText?: string;
  type: string;
  answer?: string;
  value?: string | string[];
  options?: string[];
}

export interface ActiveTicketSummary {
  ticketId: string;
  eventId: string;
  sessionId: string;
  status: 'WAITING' | 'NEXT' | 'CALLED';
  displayToken: string | null;
  tokenSequence: number | null;
  createdAt: string | null;
}

export interface JoinQueueInput {
  eventId: string;
  name: string;
  phone?: string;
  intakeResponses?: Array<{ questionId: string; answer: string }>;
}

export interface JoinQueueResult {
  ticketId: string;
  displayToken: string;
}

export interface BookAppointmentInput {
  eventId: string;
  dateId: string;
  slotId: string;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  intakeResponses?: Array<{ questionId: string; answer: string }>;
  idempotencyKey?: string;
}

export interface BookAppointmentResult {
  ticketId: string;
  eventId: string;
  sessionId: string;
  slotId: string;
  displayTime: string;
  date: string;
  status: 'BOOKED';
  attendeeName: string;
  alreadyBooked?: boolean;
}

export interface RescheduleAppointmentInput {
  eventId: string;
  ticketId: string;
  newDateId: string;
  newSlotId: string;
  notes?: string;
}

export interface RescheduleAppointmentResult {
  oldTicketId: string;
  newTicketId: string;
  status: 'BOOKED';
  date: string;
  slotId: string;
  displayTime: string;
  alreadyRescheduled?: boolean;
}

export interface VerificationStatusResult {
  isAnonymous: boolean;
  email: string;
  emailVerified: boolean;
  phoneNumber: string | null;
  phoneVerified: boolean;
}

export interface MobileUserProfile {
  uid: string;
  displayName: string;
  username?: string | null;
  email: string;
  phoneNumber: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  emailVerified?: boolean;
}

export interface MobileUpdateProfileInput {
  displayName: string;
  phoneNumber?: string | null;
  username?: string | null;
}

export interface UsernameAvailabilityResult {
  available: boolean;
  normalized: string;
  isCurrent: boolean;
  reason?: string;
}

export interface HostedEventItem {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  coverImageUrl: string | null;
  youtubeVideoUrl: string | null;
  location: { placeName?: string; address?: string; lat?: number; lng?: number };
  supportedModes: string[];
  defaultQueueConfig: { tokenPrefix?: string; defaultServiceTimeMins?: number } | null;
  defaultApptConfig: {
    slotDurationMins?: number;
    capacityPerSlot?: number;
    advanceBookingDays?: number;
    allowCancellation?: boolean;
    allowRescheduling?: boolean;
  } | null;
  ratingMetrics: { average: number; count: number };
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HostAppointmentConfigInput {
  operatingDays: number[];
  startTime: string;
  endTime: string;
  slotDurationMins: 15 | 30 | 45 | 60;
  capacityPerSlot: number;
  advanceBookingDays: number;
  allowCancellation: boolean;
  allowRescheduling: boolean;
}

export interface CreateEventInput {
  hostDisplayName: string;
  title: string;
  description: string;
  category: 'CLINIC' | 'RETAIL' | 'OFFICE' | 'EDUCATION' | 'EVENT' | 'OTHER';
  location: {
    placeName: string;
    address?: string;
    lat?: number;
    lng?: number;
  };
  timezone: string;
  coverImageUrl?: string | null;
  youtubeVideoUrl?: string | null;
  mode: 'LIVE_QUEUE' | 'APPOINTMENT';
  appointmentConfig?: HostAppointmentConfigInput;
  intakeSchema?: Array<{
    id: string;
    type: 'TEXT' | 'DROPDOWN';
    label: string;
    required: boolean;
    options?: string[];
  }>;
}

export interface HostEditableEvent {
  id: string;
  hostUserId: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  status: string;
  coverImageUrl: string | null;
  youtubeVideoUrl: string | null;
  supportedModes: string[];
  location: { placeName?: string; address?: string; lat?: number; lng?: number };
  timezone: string;
  schedule: {
    type?: string;
    timezone?: string;
    rules?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
    exceptions?: unknown[];
  } | null;
  defaultQueueConfig: { tokenPrefix?: string; defaultServiceTimeMins?: number } | null;
  defaultApptConfig: {
    slotDurationMins?: number;
    capacityPerSlot?: number;
    advanceBookingDays?: number;
    allowCancellation?: boolean;
    allowRescheduling?: boolean;
  } | null;
  intakeSchema: Array<{
    id: string;
    type: string;
    label: string;
    required: boolean;
    options?: string[];
  }>;
  ratingMetrics: { average: number; count: number };
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UpdateEventInput {
  eventId: string;
  title: string;
  description: string;
  category: 'CLINIC' | 'RETAIL' | 'OFFICE' | 'EDUCATION' | 'EVENT' | 'OTHER';
  location: {
    placeName: string;
    address?: string;
    lat?: number;
    lng?: number;
  };
  timezone: string;
  coverImageUrl?: string | null;
  youtubeVideoUrl?: string | null;
  defaultServiceTimeMins?: number;
  appointmentConfig?: HostAppointmentConfigInput;
}

export interface TicketDetailResult {
  id: string;
  type: string;
  status: string;
  sessionId: string | null;
  queueData: {
    tokenSequence: number;
    displayToken: string;
  } | null;
  apptData: AppointmentSlotData | null;
  attendee: {
    userId: string;
    name: string;
    phone?: string | null;
  } | null;
  notes: string | null;
  intakeResponses: IntakeResponseItem[];
  createdAt: string | null;
  calledAt: string | null;
  checkedInAt: string | null;
  completedAt: string | null;
  noShowAt: string | null;
  cancelledAt: string | null;
  resolvedAt: string | null;
  rescheduledFromTicketId: string | null;
  rescheduledToTicketId: string | null;
}

export interface NotificationCategories {
  queueProximity: boolean;
  announcements: boolean;
  appointmentReminders: boolean;
}

export interface UserRatingItem {
  score: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface RatingSummaryResult {
  eventId: string;
  average: number;
  count: number;
  userRating: UserRatingItem | null;
  canRate: boolean;
  eligibleTicketId: string | null;
}

export interface ReviewItem {
  id: string;
  score: number;
  comment: string | null;
  createdAt: string;
}

export interface ListReviewsResult {
  reviews: ReviewItem[];
  nextCursor: string | null;
}

export interface SubmitRatingResult {
  eventId: string;
  score: number;
  comment: string | null;
  isUpdate: boolean;
  metrics: {
    average: number;
    count: number;
  };
}

export interface EventDetailItem extends DiscoveryEventItem {
  defaultQueueConfig: {
    tokenPrefix?: string;
    startingSequence?: number;
    defaultServiceTimeMins?: number;
  } | null;
  defaultApptConfig: {
    slotDurationMins?: number;
    capacityPerSlot?: number;
    advanceBookingDays?: number;
    allowCancellation?: boolean;
    allowRescheduling?: boolean;
  } | null;
  intakeSchema: Array<{
    id: string;
    type: string;
    label: string;
    required: boolean;
    options?: string[];
  }>;
}

export interface AnnouncementItem {
  id: string;
  eventId: string;
  authorId: string;
  authorDisplayName: string;
  content: string;
  metrics: {
    likeCount: number;
    dislikeCount: number;
  };
  userReaction: 'LIKE' | 'DISLIKE' | null;
  createdAt: string | null;
}

export interface EventCommentItem {
  id: string;
  eventId: string;
  userId: string;
  authorId: string;
  authorDisplayName: string;
  authorUsername: string | null;
  content: string;
  text: string;
  createdAt: string | null;
  isHost: boolean;
}

export interface MobileTRPCClient {
  healthCheck: {
    query: () => Promise<{ status: string }>;
  };
  tickets: {
    getMyActiveTicket: {
      query: (input: { eventId: string }) => Promise<ActiveTicketSummary | null>;
    };
    getMyTickets: {
      query: () => Promise<MyTicketsResult>;
    };
    getTicket: {
      query: (input: { eventId: string; ticketId: string }) => Promise<TicketDetailResult>;
    };
    getWaitPosition: {
      query: (input: { eventId: string; ticketId: string }) => Promise<{ peopleAhead: number }>;
    };
    getServiceTelemetry: {
      query: (input: { eventId: string; ticketId?: string }) => Promise<{
        telemetry: ServiceTelemetryData;
        timezone: string;
      }>;
    };
    joinQueue: {
      mutate: (input: JoinQueueInput) => Promise<JoinQueueResult>;
    };
    cancelTicket: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: string;
        alreadyCancelled: boolean;
      }>;
    };
    cancelAppointment: {
      mutate: (input: { eventId: string; ticketId: string; reason?: string }) => Promise<{
        ticketId: string;
        status: 'CANCELLED';
        alreadyCancelled?: boolean;
      }>;
    };
    bookAppointment: {
      mutate: (input: BookAppointmentInput) => Promise<BookAppointmentResult>;
    };
    rescheduleAppointment: {
      mutate: (input: RescheduleAppointmentInput) => Promise<RescheduleAppointmentResult>;
    };
    startSession: {
      mutate: (input: { eventId: string }) => Promise<{
        sessionId: string;
        status: 'ACTIVE';
        message: string;
      }>;
    };
    pauseSession: {
      mutate: (input: { eventId: string }) => Promise<{
        sessionId: string;
        status: 'PAUSED';
        message: string;
      }>;
    };
    resumeSession: {
      mutate: (input: { eventId: string }) => Promise<{
        sessionId: string;
        status: 'ACTIVE';
        message: string;
      }>;
    };
    endSession: {
      mutate: (input: { eventId: string }) => Promise<{
        sessionId: string;
        status: 'ENDED';
        message: string;
      }>;
    };
    callNext: {
      mutate: (input: { eventId: string }) => Promise<{
        ticketId: string;
        displayToken: string;
        tokenSequence: number;
      }>;
    };
    completeTicket: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'COMPLETED';
        alreadyResolved: boolean;
      }>;
    };
    skipTicket: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'SKIPPED';
        alreadyResolved: boolean;
      }>;
    };
    markNoShowTicket: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'NO_SHOW';
        alreadyResolved: boolean;
      }>;
    };
    checkInAppointment: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'CHECKED_IN';
        alreadyCheckedIn?: boolean;
      }>;
    };
    completeAppointment: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'COMPLETED';
        alreadyCompleted?: boolean;
      }>;
    };
    markAppointmentNoShow: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: 'NO_SHOW';
        alreadyNoShow?: boolean;
      }>;
    };
  };
  events: {
    listHosted: {
      query: () => Promise<HostedEventItem[]>;
    };
    create: {
      mutate: (input: CreateEventInput) => Promise<{ eventId: string }>;
    };
    getForEdit: {
      query: (input: { eventId: string }) => Promise<HostEditableEvent>;
    };
    update: {
      mutate: (input: UpdateEventInput) => Promise<{ success: boolean; eventId: string }>;
    };
  };
  users: {
    getVerificationStatus: {
      query: () => Promise<VerificationStatusResult>;
    };
    getProfile: {
      query: () => Promise<MobileUserProfile>;
    };
    updateProfile: {
      mutate: (input: MobileUpdateProfileInput) => Promise<MobileUserProfile>;
    };
    checkUsernameAvailability: {
      query: (input: { username: string }) => Promise<UsernameAvailabilityResult>;
    };
  };
  notifications: {
    registerDevice: {
      mutate: (input: {
        token: string;
        platform?: 'web' | 'android';
        categories?: Partial<NotificationCategories>;
        expectedUid?: string;
        previousToken?: string;
        previousTokenHash?: string;
      }) => Promise<{ success: boolean; tokenHash: string }>;
    };
    unregisterDevice: {
      mutate: (input: {
        token?: string;
        tokenHash?: string;
        expectedUid?: string;
      }) => Promise<{ success: boolean }>;
    };
    updatePreferences: {
      mutate: (input: {
        token?: string;
        categories: NotificationCategories;
      }) => Promise<{ success: boolean; categories: NotificationCategories }>;
    };
    getPreferences: {
      query: (input?: { token?: string }) => Promise<{
        categories: NotificationCategories;
      }>;
    };
  };
  ratings: {
    getSummary: {
      query: (input: { eventId: string }) => Promise<RatingSummaryResult>;
    };
    listReviews: {
      query: (input: { eventId: string; limit?: number; cursor?: string }) => Promise<ListReviewsResult>;
    };
    submit: {
      mutate: (input: { eventId: string; score: number; comment?: string }) => Promise<SubmitRatingResult>;
    };
  };
  announcements: {
    list: {
      query: (input: { eventId: string; limit?: number }) => Promise<{ announcements: AnnouncementItem[] }>;
    };
    post: {
      mutate: (input: { eventId: string; content: string }) => Promise<AnnouncementItem>;
    };
    react: {
      mutate: (input: {
        eventId: string;
        announcementId: string;
        type: 'LIKE' | 'DISLIKE';
      }) => Promise<{
        announcementId: string;
        userReaction: 'LIKE' | 'DISLIKE' | null;
        metrics: { likeCount: number; dislikeCount: number };
      }>;
    };
  };
  comments: {
    list: {
      query: (input: { eventId: string; limit?: number }) => Promise<{ comments: EventCommentItem[] }>;
    };
    post: {
      mutate: (input: { eventId: string; content: string }) => Promise<EventCommentItem>;
    };
  };
}

export function getApiBaseUrl(): {
  url: string;
  isConfigured: boolean;
  isProductionWarning?: boolean;
  error?: string;
} {
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  const isProd =
    import.meta.env.MODE === 'production' ||
    (Boolean(import.meta.env.PROD) && import.meta.env.MODE !== 'development');

  const validation = validateApiUrl(envUrl, isProd);

  if (!validation.valid) {
    return {
      url: '',
      isConfigured: false,
      isProductionWarning: isProd,
      error: validation.error,
    };
  }

  return {
    url: validation.normalizedUrl || '',
    isConfigured: true,
    isProductionWarning: false,
  };
}

/**
 * Creates the mobile tRPC client using httpBatchLink.
 * Derives Bearer token dynamically on each request from Firebase Auth currentUser.
 */
export function createMobileTrpcClient(customUrl?: string): MobileTRPCClient {
  const { url: configuredUrl, isConfigured } = getApiBaseUrl();
  const targetBaseUrl = customUrl ?? (isConfigured ? configuredUrl : '');
  const tRPCEndpoint = targetBaseUrl ? `${targetBaseUrl}/api/trpc` : '/api/trpc';

  const untypedClient = createTRPCUntypedClient<any>({
    links: [
      httpBatchLink({
        url: tRPCEndpoint,
        async headers() {
          const { auth, isConfigured: isFbConfigured } = getMobileFirebaseClient();
          if (!isFbConfigured || !auth) return {};

          const currentUser = auth.currentUser;
          if (currentUser) {
            try {
              const token = await currentUser.getIdToken();
              return {
                Authorization: `Bearer ${token}`,
              };
            } catch (tokenErr) {
              console.warn('[QueueFlow Mobile] Failed to acquire ID token for request:', tokenErr);
            }
          }
          return {};
        },
      }),
    ],
  });

  return createTRPCClientProxy<any>(untypedClient) as unknown as MobileTRPCClient;
}

export const trpc = createMobileTrpcClient();

/**
 * Safe read-only REST fetcher for public events.
 * Directly exercises CORS and real Firestore connectivity from mobile WebView/browser.
 */
export async function fetchActiveEvents(limit = 5): Promise<{ items: PublicEventItem[]; count: number }> {
  const result = await fetchDiscoveryEvents({ limit });
  return {
    items: result.items,
    count: result.count,
  };
}

/**
 * Authoritatively checks whether an event operates in APPOINTMENT mode.
 * System invariant: An event is either LIVE_QUEUE or APPOINTMENT, never both.
 */
export function isAppointmentEvent(event: { supportedModes?: string[] }): boolean {
  return (
    Array.isArray(event.supportedModes) &&
    event.supportedModes.includes('APPOINTMENT') &&
    !event.supportedModes.includes('LIVE_QUEUE')
  );
}

/**
 * Authoritatively checks whether an event operates in LIVE_QUEUE (walk-in) mode.
 * System invariant: An event is either LIVE_QUEUE or APPOINTMENT, never both.
 */
export function isLiveQueueEvent(event: { supportedModes?: string[] }): boolean {
  return (
    Array.isArray(event.supportedModes) &&
    event.supportedModes.includes('LIVE_QUEUE') &&
    !event.supportedModes.includes('APPOINTMENT')
  );
}

/**
 * Deduplicates newly fetched events by event.id against existing items
 * and within the incoming batch itself, preserving original ordering.
 */
export function deduplicateEvents(
  existing: DiscoveryEventItem[],
  incoming: DiscoveryEventItem[]
): DiscoveryEventItem[] {
  const seenIds = new Set(existing.map((e) => e.id));
  const newUnique: DiscoveryEventItem[] = [];
  for (const item of incoming) {
    if (!seenIds.has(item.id)) {
      seenIds.add(item.id);
      newUnique.push(item);
    }
  }
  return [...existing, ...newUnique];
}

/**
 * Fetches public discovery events from GET /api/v1/events with pagination and category filtering.
 * Parses and validates fields safely, preserving the nextCursor without fabricating values.
 */
export async function fetchDiscoveryEvents(
  options: FetchDiscoveryEventsOptions = {}
): Promise<DiscoveryEventsResult> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const { category, limit = 10, cursor, signal } = options;
  const endpoint = new URL('/api/v1/events', url);
  if (category && category.trim()) {
    endpoint.searchParams.set('category', category.trim());
  }
  endpoint.searchParams.set('limit', String(Math.max(1, Math.min(50, limit))));
  if (cursor && cursor.trim()) {
    endpoint.searchParams.set('cursor', cursor.trim());
  }

  let res: Response;
  try {
    res = await fetch(endpoint.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });
  } catch (netErr: unknown) {
    if (signal?.aborted) {
      throw new DOMException('Request was aborted', 'AbortError');
    }
    throw new Error(
      netErr instanceof Error
        ? `Network connection failed: ${netErr.message}`
        : 'Network connection failed'
    );
  }

  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Invalid response format from server (HTTP ${res.status})`);
  }

  if (!res.ok) {
    const errorMsg = data?.error || `Failed to fetch discovery events: HTTP ${res.status}`;
    throw new Error(errorMsg);
  }

  const rawList = Array.isArray(data?.data) ? data.data : [];
  const items: DiscoveryEventItem[] = rawList.map((item: any) => ({
    id: String(item.id || ''),
    hostDisplayName: String(item.hostDisplayName || 'Unknown Host'),
    title: String(item.title || ''),
    description: String(item.description || ''),
    category: String(item.category || ''),
    coverImageUrl: typeof item.coverImageUrl === 'string' && item.coverImageUrl ? item.coverImageUrl : null,
    youtubeVideoUrl: typeof item.youtubeVideoUrl === 'string' && item.youtubeVideoUrl ? item.youtubeVideoUrl : null,
    status: String(item.status || 'INACTIVE'),
    supportedModes: Array.isArray(item.supportedModes) ? item.supportedModes : [],
    location: item.location && typeof item.location === 'object'
      ? {
          placeName: typeof item.location.placeName === 'string' ? item.location.placeName : undefined,
          address: typeof item.location.address === 'string' ? item.location.address : undefined,
          lat: typeof item.location.lat === 'number' ? item.location.lat : undefined,
          lng: typeof item.location.lng === 'number' ? item.location.lng : undefined,
        }
      : null,
    schedule: item.schedule && typeof item.schedule === 'object'
      ? {
          type: typeof item.schedule.type === 'string' ? item.schedule.type : undefined,
          timezone: typeof item.schedule.timezone === 'string' ? item.schedule.timezone : undefined,
          rules: Array.isArray(item.schedule.rules) ? item.schedule.rules : undefined,
          exceptions: Array.isArray(item.schedule.exceptions) ? item.schedule.exceptions : undefined,
        }
      : null,
    ratingMetrics: item.ratingMetrics && typeof item.ratingMetrics === 'object'
      ? {
          average: Math.max(0, Number(item.ratingMetrics.average) || 0),
          count: Math.max(0, Number(item.ratingMetrics.count) || 0),
        }
      : null,
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
  }));

  const nextCursor =
    typeof data?.metadata?.nextCursor === 'string' && data.metadata.nextCursor.trim()
      ? data.metadata.nextCursor.trim()
      : null;

  return {
    items,
    nextCursor,
    count: typeof data?.metadata?.count === 'number' ? data.metadata.count : items.length,
  };
}

/**
 * Fetches full public event details from GET /api/v1/events/[eventId].
 */
export async function fetchEventDetail(
  eventId: string,
  signal?: AbortSignal
): Promise<EventDetailItem> {
  const cleanId = eventId.trim();
  if (!cleanId) {
    throw new Error('Event ID is required');
  }

  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const endpoint = new URL(`/api/v1/events/${encodeURIComponent(cleanId)}`, url);

  let res: Response;
  try {
    res = await fetch(endpoint.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });
  } catch (netErr: unknown) {
    if (signal?.aborted) {
      throw new DOMException('Request was aborted', 'AbortError');
    }
    throw new Error(
      netErr instanceof Error
        ? `Network connection failed: ${netErr.message}`
        : 'Network connection failed'
    );
  }

  let payload: any;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Invalid response format from server (HTTP ${res.status})`);
  }

  if (!res.ok) {
    throw new Error(payload?.error || `Failed to load event details: HTTP ${res.status}`);
  }

  const item = payload?.data;
  if (!item || typeof item !== 'object' || !item.id) {
    throw new Error('Event details were unavailable or malformed.');
  }

  return {
    id: String(item.id),
    hostDisplayName: String(item.hostDisplayName || 'Unknown Host'),
    title: String(item.title || 'Untitled Event'),
    description: String(item.description || ''),
    category: String(item.category || ''),
    coverImageUrl: typeof item.coverImageUrl === 'string' && item.coverImageUrl ? item.coverImageUrl : null,
    youtubeVideoUrl: typeof item.youtubeVideoUrl === 'string' && item.youtubeVideoUrl ? item.youtubeVideoUrl : null,
    status: String(item.status || 'INACTIVE'),
    supportedModes: Array.isArray(item.supportedModes) ? item.supportedModes : [],
    location: item.location && typeof item.location === 'object'
      ? {
          placeName: typeof item.location.placeName === 'string' ? item.location.placeName : undefined,
          address: typeof item.location.address === 'string' ? item.location.address : undefined,
          lat: typeof item.location.lat === 'number' ? item.location.lat : undefined,
          lng: typeof item.location.lng === 'number' ? item.location.lng : undefined,
        }
      : null,
    schedule: item.schedule && typeof item.schedule === 'object'
      ? {
          type: typeof item.schedule.type === 'string' ? item.schedule.type : undefined,
          timezone: typeof item.schedule.timezone === 'string' ? item.schedule.timezone : undefined,
          rules: Array.isArray(item.schedule.rules) ? item.schedule.rules : undefined,
          exceptions: Array.isArray(item.schedule.exceptions) ? item.schedule.exceptions : undefined,
        }
      : null,
    ratingMetrics: item.ratingMetrics && typeof item.ratingMetrics === 'object'
      ? {
          average: Math.max(0, Number(item.ratingMetrics.average) || 0),
          count: Math.max(0, Number(item.ratingMetrics.count) || 0),
        }
      : null,
    defaultQueueConfig: item.defaultQueueConfig && typeof item.defaultQueueConfig === 'object'
      ? item.defaultQueueConfig
      : null,
    defaultApptConfig: item.defaultApptConfig && typeof item.defaultApptConfig === 'object'
      ? item.defaultApptConfig
      : null,
    intakeSchema: Array.isArray(item.intakeSchema) ? item.intakeSchema : [],
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
  };
}

export interface AiGroundedEventRef {
  id: string;
  title: string;
  category: string;
  supportedModes: string[];
  placeName?: string;
  waitingCount?: number;
  currentlyServingSequence?: number;
  baselineWaitMins?: number | null;
  sessionStatus?: string;
}

export interface AiChatRequest {
  message: string;
  conversationId?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  authToken?: string;
  signal?: AbortSignal;
}

export interface AiChatResponse {
  statusCode: number;
  ok: boolean;
  mode: 'ai' | 'degraded' | 'rate_limited' | 'error';
  degraded: boolean;
  reply?: string;
  truncated?: boolean;
  fallbackSummary?: string;
  disclaimer?: string;
  conversationId?: string;
  memorySummary?: string;
  groundedEvents: AiGroundedEventRef[];
  error?: string;
  retryAfterSeconds?: number;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
}

export interface AiConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
  groundedEvents?: AiGroundedEventRef[];
}

export interface AiMemoryProfile {
  summary: string;
  updatedAt?: string;
}

async function buildAiAuthHeaders(
  extraHeaders: Record<string, string> = {},
  explicitToken?: string
): Promise<{ headers: Record<string, string>; hasAuthToken: boolean }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extraHeaders,
  };

  if (explicitToken) {
    headers.Authorization = `Bearer ${explicitToken}`;
    return { headers, hasAuthToken: true };
  }

  const { auth, isConfigured } = getMobileFirebaseClient();
  if (isConfigured && auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        return { headers, hasAuthToken: true };
      }
    } catch (tokenErr) {
      console.warn('[QueueFlow Mobile] Failed to acquire ID token for AI request:', tokenErr);
    }
  }

  return { headers, hasAuthToken: false };
}

function parseGroundedEvents(raw: unknown): AiGroundedEventRef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || ''),
      title: String(item.title || 'Event'),
      category: String(item.category || 'GENERAL'),
      supportedModes: Array.isArray(item.supportedModes)
        ? item.supportedModes.map((m) => String(m))
        : [],
      placeName: typeof item.placeName === 'string' ? item.placeName : undefined,
      waitingCount: typeof item.waitingCount === 'number' ? item.waitingCount : undefined,
      currentlyServingSequence:
        typeof item.currentlyServingSequence === 'number' ? item.currentlyServingSequence : undefined,
      baselineWaitMins:
        typeof item.baselineWaitMins === 'number' || item.baselineWaitMins === null
          ? item.baselineWaitMins
          : undefined,
      sessionStatus: typeof item.sessionStatus === 'string' ? item.sessionStatus : undefined,
    }))
    .filter((ev) => Boolean(ev.id));
}

export async function sendAiChatMessage(request: AiChatRequest): Promise<AiChatResponse> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const endpoint = new URL('/api/ai/chat', url);
  const { headers } = await buildAiAuthHeaders(
    { 'Content-Type': 'application/json' },
    request.authToken
  );

  let res: Response;
  try {
    res = await fetch(endpoint.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: request.message,
        ...(request.conversationId ? { conversationId: request.conversationId } : {}),
        ...(request.history && request.history.length > 0 ? { history: request.history } : {}),
      }),
      signal: request.signal,
    });
  } catch (netErr: unknown) {
    if (request.signal?.aborted) {
      throw new DOMException('Request was aborted', 'AbortError');
    }
    throw new Error(
      netErr instanceof Error
        ? `Network connection failed: ${netErr.message}`
        : 'Network connection failed'
    );
  }

  let payload: any;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Invalid response format from server (HTTP ${res.status})`);
  }

  const groundedEvents = parseGroundedEvents(payload?.groundedEvents);
  const disclaimer = typeof payload?.disclaimer === 'string' ? payload.disclaimer : undefined;

  if (res.status === 429) {
    return {
      statusCode: 429,
      ok: false,
      mode: 'rate_limited',
      degraded: false,
      disclaimer,
      groundedEvents,
      error:
        typeof payload?.error === 'string'
          ? payload.error
          : 'Too many AI requests. Please try again shortly.',
      retryAfterSeconds:
        typeof payload?.retryAfterSeconds === 'number' ? payload.retryAfterSeconds : undefined,
    };
  }

  if (res.status === 503 && payload?.mode === 'degraded') {
    return {
      statusCode: 503,
      ok: false,
      mode: 'degraded',
      degraded: true,
      disclaimer,
      fallbackSummary:
        typeof payload?.fallbackSummary === 'string' ? payload.fallbackSummary : undefined,
      groundedEvents,
      error:
        typeof payload?.error === 'string'
          ? payload.error
          : 'QueueFlow AI service is temporarily unavailable.',
    };
  }

  if (!res.ok || typeof payload?.reply !== 'string') {
    return {
      statusCode: res.status,
      ok: false,
      mode: 'error',
      degraded: false,
      disclaimer,
      groundedEvents,
      error:
        typeof payload?.error === 'string'
          ? payload.error
          : `Unable to reach QueueFlow AI (HTTP ${res.status}).`,
    };
  }

  return {
    statusCode: res.status,
    ok: true,
    mode: 'ai',
    degraded: false,
    reply: payload.reply,
    truncated: Boolean(payload.truncated),
    disclaimer,
    conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : undefined,
    memorySummary: typeof payload.memorySummary === 'string' ? payload.memorySummary : undefined,
    groundedEvents,
  };
}

export async function fetchAiConversations(signal?: AbortSignal): Promise<{
  conversations: AiConversationSummary[];
  memory: AiMemoryProfile | null;
}> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const { headers, hasAuthToken } = await buildAiAuthHeaders();
  if (!hasAuthToken) {
    return { conversations: [], memory: null };
  }

  const endpoint = new URL('/api/ai/conversations', url);
  const res = await fetch(endpoint.toString(), { method: 'GET', headers, signal });
  if (res.status === 401) {
    return { conversations: [], memory: null };
  }
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload?.error || `Failed to load AI conversations (HTTP ${res.status})`);
  }

  return {
    conversations: Array.isArray(payload?.conversations) ? payload.conversations : [],
    memory: payload?.memory && typeof payload.memory.summary === 'string' ? payload.memory : null,
  };
}

export async function fetchAiConversationDetail(
  conversationId: string,
  signal?: AbortSignal
): Promise<{
  conversation: AiConversationSummary | null;
  messages: AiConversationMessage[];
}> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const { headers, hasAuthToken } = await buildAiAuthHeaders();
  if (!hasAuthToken) {
    throw new Error('Authentication required to view conversation history.');
  }

  const endpoint = new URL('/api/ai/conversations', url);
  endpoint.searchParams.set('conversationId', conversationId);
  const res = await fetch(endpoint.toString(), { method: 'GET', headers, signal });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload?.error || `Failed to load conversation (HTTP ${res.status})`);
  }

  return {
    conversation: payload?.conversation ?? null,
    messages: Array.isArray(payload?.messages)
      ? payload.messages.map((m: any) => ({
          id: String(m.id || ''),
          role: m.role === 'user' ? 'user' : 'assistant',
          content: String(m.content || ''),
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : undefined,
          groundedEvents: parseGroundedEvents(m.groundedEvents),
        }))
      : [],
  };
}

export async function deleteAiConversation(conversationId: string): Promise<void> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const { headers, hasAuthToken } = await buildAiAuthHeaders();
  if (!hasAuthToken) {
    throw new Error('Authentication required.');
  }

  const endpoint = new URL('/api/ai/conversations', url);
  endpoint.searchParams.set('conversationId', conversationId);
  const res = await fetch(endpoint.toString(), { method: 'DELETE', headers });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload?.error || `Failed to delete conversation (HTTP ${res.status})`);
  }
}

export async function clearAiMemory(): Promise<void> {
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const { headers, hasAuthToken } = await buildAiAuthHeaders();
  if (!hasAuthToken) {
    throw new Error('Authentication required.');
  }

  const endpoint = new URL('/api/ai/conversations', url);
  endpoint.searchParams.set('scope', 'memory');
  const res = await fetch(endpoint.toString(), { method: 'DELETE', headers });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload?.error || `Failed to clear AI memory (HTTP ${res.status})`);
  }
}

export { TRPCClientError };
