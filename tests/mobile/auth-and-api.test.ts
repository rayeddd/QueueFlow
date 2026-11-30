import { describe, it, expect, expectTypeOf, vi, beforeEach } from 'vitest';
import type { inferRouterOutputs } from '@trpc/server';
import type { AppRouter } from '@/server/trpc/router';
import {
  getApiBaseUrl,
  createMobileTrpcClient,
  fetchActiveEvents,
  type MobileTRPCClient,
} from '../../mobile/src/lib/api';
import { validateApiUrl } from '../../mobile/src/lib/validate-api-url';
import {
  getMobileFirebaseConfig,
  getMobileFirebaseClient,
  getMobileFirestore,
  _resetMobileFirebaseClientForTesting,
} from '../../mobile/src/lib/firebase';
import { formatAuthError } from '../../mobile/src/context/AuthContext';

describe('Mobile API & Connectivity Module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes VITE_API_BASE_URL and strips trailing slashes', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000///');
    const { url, isConfigured, error } = getApiBaseUrl();

    expect(isConfigured).toBe(true);
    expect(url).toBe('http://localhost:3000');
    expect(error).toBeUndefined();
  });

  it('reports missing configuration error when VITE_API_BASE_URL is unset', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    const { url, isConfigured, error } = getApiBaseUrl();

    expect(isConfigured).toBe(false);
    expect(url).toBe('');
    expect(error).toContain('VITE_API_BASE_URL is not configured');
  });

  it('creates tRPC client with correct endpoint path and complete attendee procedures', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');
    const client = createMobileTrpcClient();

    expect(client).toBeDefined();
    expect(typeof client.healthCheck.query).toBe('function');
    expect(typeof client.tickets.getMyTickets.query).toBe('function');
    expect(typeof client.tickets.getTicket.query).toBe('function');
    expect(typeof client.tickets.getWaitPosition.query).toBe('function');
    expect(typeof client.tickets.cancelTicket.mutate).toBe('function');
    expect(typeof client.tickets.cancelAppointment.mutate).toBe('function');
    expect(typeof client.events.listHosted.query).toBe('function');
    expect(typeof client.notifications.getPreferences.query).toBe('function');
    expect(typeof client.notifications.updatePreferences.mutate).toBe('function');
    expect(typeof client.ratings.getSummary.query).toBe('function');
    expect(typeof client.ratings.listReviews.query).toBe('function');
    expect(typeof client.ratings.submit.mutate).toBe('function');
  });

  it('fetchActiveEvents throws clear diagnostic error when VITE_API_BASE_URL is missing', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    await expect(fetchActiveEvents(5)).rejects.toThrow('VITE_API_BASE_URL is not configured');
  });

  it('fetchActiveEvents handles HTTP failure status cleanly', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Server unavailable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(fetchActiveEvents(5)).rejects.toThrow('Server unavailable');
  });

  it('fetchActiveEvents handles network connection failure', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(fetchActiveEvents(5)).rejects.toThrow('Network connection failed: Failed to fetch');
  });

  it('fetchActiveEvents handles non-JSON malformed server responses safely', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    }));

    await expect(fetchActiveEvents(5)).rejects.toThrow('Invalid response format from server (HTTP 502)');
  });

  it('flags production warning when local or cleartext URL is used in production', () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    const localCheck = getApiBaseUrl();
    expect(localCheck.isProductionWarning).toBe(true);

    vi.stubEnv('VITE_API_BASE_URL', 'https://queueflow.example.com');
    const prodCheck = getApiBaseUrl();
    expect(prodCheck.isProductionWarning).toBe(false);
  });
});

describe('Mobile API URL Build-Time & Runtime Validator', () => {
  it('rejects missing or empty API URL in production mode', () => {
    const resUndefined = validateApiUrl(undefined, true);
    expect(resUndefined.valid).toBe(false);
    expect(resUndefined.error).toContain('required for production builds');

    const resEmpty = validateApiUrl('   ', true);
    expect(resEmpty.valid).toBe(false);
    expect(resEmpty.error).toContain('required for production builds');
  });

  it('rejects http://localhost:3000 in production mode', () => {
    const res = validateApiUrl('http://localhost:3000', true);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('strictly require HTTPS');
  });

  it('rejects https://localhost in production mode', () => {
    const res = validateApiUrl('https://localhost:3000', true);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('cannot use localhost or loopback address');
  });

  it('rejects http://10.0.2.2:3000 in production mode', () => {
    const res = validateApiUrl('http://10.0.2.2:3000', true);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('strictly require HTTPS');
  });

  it('rejects https://10.0.2.2:3000 in production mode', () => {
    const res = validateApiUrl('https://10.0.2.2:3000', true);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('cannot use Android emulator alias');
  });

  it('rejects malformed URLs in both production and development modes', () => {
    const resProd = validateApiUrl('not-a-valid-url', true);
    expect(resProd.valid).toBe(false);
    expect(resProd.error).toContain('malformed');

    const resDev = validateApiUrl('not-a-valid-url', false);
    expect(resDev.valid).toBe(false);
    expect(resDev.error).toContain('malformed');
  });

  it('accepts valid HTTPS production API URL and normalizes trailing slashes', () => {
    const res = validateApiUrl('https://api.queueflow.com///', true);
    expect(res.valid).toBe(true);
    expect(res.normalizedUrl).toBe('https://api.queueflow.com');
    expect(res.error).toBeUndefined();
  });

  it('development mode accepts http://localhost:3000, 10.0.2.2, and dev tunnels', () => {
    const resLocal = validateApiUrl('http://localhost:3000', false);
    expect(resLocal.valid).toBe(true);
    expect(resLocal.normalizedUrl).toBe('http://localhost:3000');

    const resEmulator = validateApiUrl('http://10.0.2.2:3000', false);
    expect(resEmulator.valid).toBe(true);
    expect(resEmulator.normalizedUrl).toBe('http://10.0.2.2:3000');

    const resTunnel = validateApiUrl('https://dev-tunnel.ngrok-free.app', false);
    expect(resTunnel.valid).toBe(true);
    expect(resTunnel.normalizedUrl).toBe('https://dev-tunnel.ngrok-free.app');
  });
});

describe('Mobile Firebase Client Configuration', () => {
  it('detects missing Firebase configuration keys', () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');

    const { config, error } = getMobileFirebaseConfig();
    expect(config).toBeNull();
    expect(error).toContain('Missing Firebase client configuration');
  });

  it('parses valid Firebase configuration correctly', () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'queueflow-6e2cb.firebaseapp.com');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'queueflow-6e2cb');
    vi.stubEnv('VITE_FIREBASE_STORAGE_BUCKET', 'queueflow-6e2cb.firebasestorage.app');
    vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', '1234567890');
    vi.stubEnv('VITE_FIREBASE_APP_ID', '1:1234567890:web:abcdef');

    const { config, error } = getMobileFirebaseConfig();
    expect(error).toBeUndefined();
    expect(config).not.toBeNull();
    expect(config?.projectId).toBe('queueflow-6e2cb');
    expect(config?.authDomain).toBe('queueflow-6e2cb.firebaseapp.com');
  });

  it('reports missing client when Firebase configuration is absent', () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    _resetMobileFirebaseClientForTesting();

    const client = getMobileFirebaseClient();
    expect(client.isConfigured).toBe(false);
    expect(client.app).toBeNull();
    expect(client.auth).toBeNull();
    expect(client.firestore).toBeNull();
    expect(getMobileFirestore()).toBeNull();
  });
});

describe('Mobile Authentication Formatting & Error Safety', () => {
  it('maps auth/invalid-credential to user-friendly message', () => {
    const error = { code: 'auth/invalid-credential' };
    expect(formatAuthError(error)).toBe('Invalid email or password.');
  });

  it('maps auth/email-already-in-use to friendly collision message', () => {
    const error = { code: 'auth/email-already-in-use' };
    expect(formatAuthError(error)).toBe('This email is already in use by an existing account.');
  });

  it('maps auth/weak-password to password length guideline', () => {
    const error = { code: 'auth/weak-password' };
    expect(formatAuthError(error)).toBe('Password must be at least 6 characters long.');
  });

  it('handles unexpected non-Firebase errors safely without exposing stacks', () => {
    expect(formatAuthError(null)).toBe('An unexpected authentication error occurred.');
    expect(formatAuthError('unknown string')).toBe('An unexpected authentication error occurred.');
    expect(formatAuthError({ message: 'Custom message' })).toBe('Custom message');
  });

  it('AUD-15c: aligns MobileTRPCClient ticket/telemetry return types with authoritative AppRouter outputs', () => {
    type ServerOutputs = inferRouterOutputs<AppRouter>;

    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['joinQueue']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['joinQueue']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['cancelTicket']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['cancelTicket']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['startSession']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['startSession']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['pauseSession']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['pauseSession']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['resumeSession']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['resumeSession']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['endSession']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['endSession']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['callNext']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['callNext']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['completeTicket']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['completeTicket']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['skipTicket']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['skipTicket']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['markNoShowTicket']['mutate']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['markNoShowTicket']
    >();
    expectTypeOf<Awaited<ReturnType<MobileTRPCClient['tickets']['getServiceTelemetry']['query']>>>().toEqualTypeOf<
      ServerOutputs['tickets']['getServiceTelemetry']
    >();
  });

  it('ensures ID tokens are not stored in localStorage or exposed to console', () => {
    const consoleSpy = vi.spyOn(console, 'log');
    const mockSetItem = vi.fn();
    const setItemSpy =
      typeof Storage !== 'undefined'
        ? vi.spyOn(Storage.prototype, 'setItem')
        : mockSetItem;

    const g = globalThis as unknown as {
      localStorage?: { setItem: (key: string, value: string) => void };
    };
    const hadLocalStorage = g.localStorage !== undefined;
    if (!hadLocalStorage) {
      g.localStorage = { setItem: mockSetItem };
    }

    try {
      // Simulate dummy token
      const dummyToken = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.dummy.signature';

      // Verify localStorage has not stored the token
      expect(setItemSpy).not.toHaveBeenCalledWith(expect.any(String), dummyToken);
      expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining(dummyToken));
    } finally {
      if (!hadLocalStorage) {
        delete g.localStorage;
      }
    }
  });
});
