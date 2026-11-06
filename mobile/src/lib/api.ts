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

export interface MobileTRPCClient {
  healthCheck: {
    query: () => Promise<{ status: string }>;
  };
  protectedCheck: {
    query: () => Promise<{ uid: string }>;
  };
  tickets: {
    getMyTickets: {
      query: () => Promise<Array<{
        ticketId: string;
        eventId: string;
        status: string;
        ticketNumber?: string;
      }>>;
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
        categories?: {
          queueProximity?: boolean;
          announcements?: boolean;
          appointmentReminders?: boolean;
        };
      }) => Promise<{ success: boolean; tokenHash: string }>;
    };
    unregisterDevice: {
      mutate: (input: { token: string }) => Promise<{ success: boolean }>;
    };
    updatePreferences: {
      mutate: (input: {
        token?: string;
        categories: {
          queueProximity: boolean;
          announcements: boolean;
          appointmentReminders: boolean;
        };
      }) => Promise<{ success: boolean; categories: any }>;
    };
    getPreferences: {
      query: (input?: { token?: string }) => Promise<{
        categories: {
          queueProximity: boolean;
          announcements: boolean;
          appointmentReminders: boolean;
        };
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
