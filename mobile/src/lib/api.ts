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
      }) => Promise<{ success: boolean; tokenHash: string }>;
    };
    unregisterDevice: {
      mutate: (input: { token: string }) => Promise<{ success: boolean }>;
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
  const { url, isConfigured, error } = getApiBaseUrl();
  if (!isConfigured) throw new Error(error || 'API origin not configured');

  const endpoint = `${url}/api/v1/events?limit=${limit}`;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    });
  } catch (netErr: unknown) {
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
    const errorMsg = data?.error || `Failed to fetch active events: HTTP ${res.status}`;
    throw new Error(errorMsg);
  }

  return {
    items: data.data || [],
    count: data.metadata?.count || (data.data ? data.data.length : 0),
  };
}

export { TRPCClientError };
