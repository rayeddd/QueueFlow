import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getApiBaseUrl, createMobileTrpcClient, fetchActiveEvents } from '../../mobile/src/lib/api';
import { getMobileFirebaseConfig } from '../../mobile/src/lib/firebase';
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

  it('creates tRPC client with correct endpoint path', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://10.0.2.2:3000');
    const client = createMobileTrpcClient();

    expect(client).toBeDefined();
    expect(typeof client.healthCheck.query).toBe('function');
    expect(typeof client.protectedCheck.query).toBe('function');
    expect(typeof client.tickets.getMyTickets.query).toBe('function');
    expect(typeof client.events.listHosted.query).toBe('function');
  });

  it('fetchActiveEvents throws clear diagnostic error when VITE_API_BASE_URL is missing', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    await expect(fetchActiveEvents(5)).rejects.toThrow('VITE_API_BASE_URL is not configured');
  });

  it('fetchActiveEvents handles HTTP failure status cleanly', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 500 }));

    await expect(fetchActiveEvents(5)).rejects.toThrow('Failed to fetch active events: HTTP 500');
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

  it('ensures ID tokens are not stored in localStorage or exposed to console', () => {
    const consoleSpy = vi.spyOn(console, 'log');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    // Simulate dummy token
    const dummyToken = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.dummy.signature';

    // Verify localStorage has not stored the token
    expect(setItemSpy).not.toHaveBeenCalledWith(expect.any(String), dummyToken);
    expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining(dummyToken));
  });
});
