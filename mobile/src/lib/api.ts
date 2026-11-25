import {
  createTRPCUntypedClient,
  createTRPCClientProxy,
  httpBatchLink,
  TRPCClientError,
} from '@trpc/client';
import { getMobileFirebaseClient } from './firebase';
import { validateApiUrl } from './validate-api-url';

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
  questionText: string;
  type: string;
  value: string | string[];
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

export interface MobileTRPCClient {
  healthCheck: {
    query: () => Promise<{ status: string }>;
  };
  protectedCheck: {
    query: () => Promise<{ uid: string }>;
  };
  tickets: {
    getMyTickets: {
      query: () => Promise<MyTicketsResult>;
    };
    getTicket: {
      query: (input: { eventId: string; ticketId: string }) => Promise<TicketDetailResult>;
    };
    getWaitPosition: {
      query: (input: { eventId: string; ticketId: string }) => Promise<{ peopleAhead: number }>;
    };
    cancelTicket: {
      mutate: (input: { eventId: string; ticketId: string }) => Promise<{
        ticketId: string;
        status: string;
        alreadyCancelled?: boolean;
        sessionId: string | null;
      }>;
    };
    cancelAppointment: {
      mutate: (input: { eventId: string; ticketId: string; reason?: string }) => Promise<{
        ticketId: string;
        status: 'CANCELLED';
        alreadyCancelled?: boolean;
      }>;
    };
  };
  events: {
    listHosted: {
      query: () => Promise<Array<{
        id: string;
        title: string;
        status: string;
      }>>;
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
      }) => Promise<{ success: boolean; tokenHash: string }>;
    };
    unregisterDevice: {
      mutate: (input: { token: string; expectedUid?: string }) => Promise<{ success: boolean }>;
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

export { TRPCClientError };
