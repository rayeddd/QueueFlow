import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  useNotificationPreferences,
  DEFAULT_NOTIFICATION_CATEGORIES,
  formatNotificationPreferenceError,
  formatNotificationPreferenceFetchError,
} from '../../mobile/src/hooks/useNotificationPreferences';
import { trpc } from '../../mobile/src/lib/api';

// --- Lightweight DOM mocks to enable React 19 root rendering in Node environment ---
class MockNode {}
class MockElement extends MockNode {}
class MockHTMLElement extends MockElement {}
class MockHTMLIFrameElement extends MockHTMLElement {}

interface MockDomElement {
  nodeType: number;
  nodeName: string;
  tagName: string;
  style: Record<string, unknown>;
  ownerDocument?: unknown;
  childNodes: unknown[];
  addEventListener: () => void;
  removeEventListener: () => void;
  appendChild: (child: unknown) => unknown;
  removeChild: (child: unknown) => unknown;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
}

const globalScope = globalThis as unknown as Record<string, unknown>;
globalScope.Node = MockNode;
globalScope.Element = MockElement;
globalScope.HTMLElement = MockHTMLElement;
globalScope.HTMLIFrameElement = MockHTMLIFrameElement;

const mockDoc = {
  nodeType: 9,
  nodeName: '#document',
  defaultView: globalThis,
  activeElement: null,
  createElement: (tag: string): MockDomElement => ({
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    style: {},
    childNodes: [],
    appendChild: () => ({}),
    removeChild: () => ({}),
    setAttribute: () => {},
    removeAttribute: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
  createTextNode: (text: string) => ({ nodeType: 3, nodeName: '#text', nodeValue: text }),
  addEventListener: () => {},
  removeEventListener: () => {},
};

const createMockContainer = (): MockDomElement => ({
  nodeType: 1,
  nodeName: 'DIV',
  tagName: 'DIV',
  ownerDocument: mockDoc,
  style: {},
  childNodes: [],
  addEventListener: () => {},
  removeEventListener: () => {},
  appendChild: () => ({}),
  removeChild: () => ({}),
  setAttribute: () => {},
  removeAttribute: () => {},
});

globalScope.window = globalThis;
globalScope.document = mockDoc;
globalScope.IS_REACT_ACT_ENVIRONMENT = true;

// Helper to render hooks with React 19 createRoot and act
function renderTestHook<T>(hookCallback: () => T) {
  const result = { current: undefined as unknown as T };
  function TestComponent() {
    result.current = hookCallback();
    return null;
  }
  const container = createMockContainer();
  const root = createRoot(container as unknown as HTMLElement);
  act(() => {
    root.render(React.createElement(TestComponent));
  });
  return {
    result,
    rerender: () => {
      act(() => {
        root.render(React.createElement(TestComponent));
      });
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
    },
  };
}

// --- Mocks ---
const mockAuthUser = {
  user: { uid: 'usr_attendee_123' } as { uid: string } | null,
  loading: false,
};

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => mockAuthUser,
}));

vi.mock('../../mobile/src/lib/api', () => ({
  trpc: {
    notifications: {
      getPreferences: {
        query: vi.fn(),
      },
      updatePreferences: {
        mutate: vi.fn(),
      },
    },
  },
}));

describe('Notification Preference Error Formatters', () => {
  describe('formatNotificationPreferenceError', () => {
    it('maps authorization failures to a friendly permission message', () => {
      expect(formatNotificationPreferenceError(new Error('FORBIDDEN: Not authorized to update preferences'))).toBe(
        'You are not authorized to update notification preferences.'
      );
      expect(formatNotificationPreferenceError(new Error('Unauthorized request'))).toBe(
        'You are not authorized to update notification preferences.'
      );
      expect(formatNotificationPreferenceError(new Error('Permission denied'))).toBe(
        'You are not authorized to update notification preferences.'
      );
    });

    it('maps network connection failures to a friendly connection message', () => {
      expect(formatNotificationPreferenceError(new Error('Failed to fetch'))).toBe(
        'Network connection error. Please verify your connection and try again.'
      );
      expect(formatNotificationPreferenceError(new Error('Network request timed out'))).toBe(
        'Network connection error. Please verify your connection and try again.'
      );
      expect(formatNotificationPreferenceError(new Error('Connection refused'))).toBe(
        'Network connection error. Please verify your connection and try again.'
      );
    });

    it('sanitizes unexpected or infrastructure errors into a safe generic message without leaking details', () => {
      const internalErr = new Error('Firestore index missing: projects/queueflow/databases/(default)/indexes/123');
      const formatted = formatNotificationPreferenceError(internalErr);
      expect(formatted).toBe('Unable to update notification preferences. Please try again later.');
      expect(formatted).not.toContain('Firestore');
      expect(formatted).not.toContain('projects/queueflow');
    });

    it('handles non-Error objects safely', () => {
      expect(formatNotificationPreferenceError(null)).toBe('Unable to update notification preferences. Please try again.');
      expect(formatNotificationPreferenceError('some string')).toBe('Unable to update notification preferences. Please try again.');
      expect(formatNotificationPreferenceError({ code: 500 })).toBe('Unable to update notification preferences. Please try again.');
    });
  });

  describe('formatNotificationPreferenceFetchError', () => {
    it('maps authorization failures to a friendly message', () => {
      expect(formatNotificationPreferenceFetchError(new Error('User is unauthenticated'))).toBe(
        'You are not authorized to access notification preferences.'
      );
    });

    it('maps network failures to a friendly retry message', () => {
      expect(formatNotificationPreferenceFetchError(new Error('Failed to fetch'))).toBe(
        'Network connection error. Please check your connection and retry.'
      );
    });

    it('sanitizes unexpected errors safely', () => {
      expect(formatNotificationPreferenceFetchError(new Error('Internal server crash at line 42'))).toBe(
        'Unable to load notification preferences. Please try again later.'
      );
    });
  });
});

describe('useNotificationPreferences Hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser.user = { uid: 'usr_attendee_123' };
    mockAuthUser.loading = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes with default preferences and fetches remote preferences successfully', async () => {
    const remoteData = {
      categories: {
        queueProximity: true,
        announcements: false,
        appointmentReminders: true,
      },
    };
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce(remoteData);

    const { result } = renderTestHook(() => useNotificationPreferences());

    // Initially loading
    expect(result.current.loading).toBe(true);

    await act(async () => {
      await Promise.resolve();
    });

    expect(trpc.notifications.getPreferences.query).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.categories).toEqual({
      queueProximity: true,
      announcements: false,
      appointmentReminders: true,
    });
  });

  it('falls back to default categories (all true) when remote returns defaults', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: {
        queueProximity: true,
        announcements: true,
        appointmentReminders: true,
      },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.categories).toEqual(DEFAULT_NOTIFICATION_CATEGORIES);
    expect(result.current.error).toBeNull();
  });

  it('handles partial category data safely with true defaults', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: {
        queueProximity: false,
        // announcements and appointmentReminders missing
      } as unknown as { queueProximity: boolean; announcements: boolean; appointmentReminders: boolean },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.categories).toEqual({
      queueProximity: false,
      announcements: true,
      appointmentReminders: true,
    });
  });

  it('passes optional token to getPreferences when provided', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    renderTestHook(() => useNotificationPreferences({ token: 'test-device-token-12345' }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(trpc.notifications.getPreferences.query).toHaveBeenCalledWith({
      token: 'test-device-token-12345',
    });
  });

  it('does not pass token when options.token is omitted', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(trpc.notifications.getPreferences.query).toHaveBeenCalledWith(undefined);
  });

  it('handles fetch error and exposes formatted error without corrupting default state', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockRejectedValueOnce(
      new Error('Failed to fetch')
    );

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe('Network connection error. Please check your connection and retry.');
    expect(result.current.categories).toEqual(DEFAULT_NOTIFICATION_CATEGORIES);
  });

  it('updates category independently and confirms on server success', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    vi.mocked(trpc.notifications.updatePreferences.mutate).mockResolvedValueOnce({
      success: true,
      categories: {
        queueProximity: false,
        announcements: true,
        appointmentReminders: true,
      },
    });

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateCategory('queueProximity', false);
    });

    expect(success).toBe(true);
    expect(trpc.notifications.updatePreferences.mutate).toHaveBeenCalledWith({
      categories: {
        queueProximity: false,
        announcements: true,
        appointmentReminders: true,
      },
    });
    expect(result.current.categories.queueProximity).toBe(false);
    expect(result.current.categories.announcements).toBe(true);
    expect(result.current.categories.appointmentReminders).toBe(true);
    expect(result.current.isUpdating).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('updates appointments category independently', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    vi.mocked(trpc.notifications.updatePreferences.mutate).mockResolvedValueOnce({
      success: true,
      categories: {
        queueProximity: true,
        announcements: true,
        appointmentReminders: false,
      },
    });

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateCategory('appointmentReminders', false);
    });

    expect(success).toBe(true);
    expect(result.current.categories.appointmentReminders).toBe(false);
    expect(result.current.categories.queueProximity).toBe(true);
  });

  it('rolls back to last confirmed state and sets friendly error when mutation fails', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    // Initial state: queueProximity is true
    expect(result.current.categories.queueProximity).toBe(true);

    vi.mocked(trpc.notifications.updatePreferences.mutate).mockRejectedValueOnce(
      new Error('Network request failed')
    );

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateCategory('queueProximity', false);
    });

    // Must return false to indicate failure
    expect(success).toBe(false);
    // Must roll back to confirmed state (true)
    expect(result.current.categories.queueProximity).toBe(true);
    // Must expose friendly sanitized error
    expect(result.current.error).toBe('Network connection error. Please verify your connection and try again.');
    expect(result.current.isUpdating).toBe(false);
  });

  it('executes rapid sequential toggles in strict order and maintains cumulative state', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    // Setup sequential resolutions
    vi.mocked(trpc.notifications.updatePreferences.mutate)
      .mockResolvedValueOnce({
        success: true,
        categories: {
          queueProximity: false,
          announcements: true,
          appointmentReminders: true,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        categories: {
          queueProximity: false,
          announcements: false,
          appointmentReminders: true,
        },
      });

    let p1: Promise<boolean>;
    let p2: Promise<boolean>;

    await act(async () => {
      // Rapid concurrent toggles dispatched without waiting for p1 to settle
      p1 = result.current.updateCategory('queueProximity', false);
      p2 = result.current.updateCategory('announcements', false);
      await Promise.all([p1, p2]);
    });

    expect(trpc.notifications.updatePreferences.mutate).toHaveBeenCalledTimes(2);

    // Call 1 sent queueProximity: false
    expect(vi.mocked(trpc.notifications.updatePreferences.mutate).mock.calls[0][0].categories).toEqual({
      queueProximity: false,
      announcements: true,
      appointmentReminders: true,
    });

    // Call 2 cumulatively sent queueProximity: false AND announcements: false
    expect(vi.mocked(trpc.notifications.updatePreferences.mutate).mock.calls[1][0].categories).toEqual({
      queueProximity: false,
      announcements: false,
      appointmentReminders: true,
    });

    expect(result.current.categories).toEqual({
      queueProximity: false,
      announcements: false,
      appointmentReminders: true,
    });
    expect(result.current.isUpdating).toBe(false);
  });

  it('aborts subsequent queued mutations in a burst if a preceding mutation rejects', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    // Mutation 1 will fail; Mutation 2 should abort rather than sending stale data
    vi.mocked(trpc.notifications.updatePreferences.mutate)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        success: true,
        categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      });

    let r1: boolean | undefined;
    let r2: boolean | undefined;

    await act(async () => {
      const p1 = result.current.updateCategory('queueProximity', false);
      const p2 = result.current.updateCategory('announcements', false);
      [r1, r2] = await Promise.all([p1, p2]);
    });

    expect(r1).toBe(false);
    expect(r2).toBe(false);
    // Mutation 2 should not have called the network because mutation 1 failed
    expect(trpc.notifications.updatePreferences.mutate).toHaveBeenCalledTimes(1);
    // UI state rolled back to confirmed state
    expect(result.current.categories).toEqual(DEFAULT_NOTIFICATION_CATEGORIES);
    expect(result.current.error).toBe('Network connection error. Please verify your connection and try again.');
  });

  it('resets state immediately and refetches when user UID changes', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: {
        queueProximity: false,
        announcements: false,
        appointmentReminders: false,
      },
    });

    const { result, rerender } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.categories.queueProximity).toBe(false);

    // Switch to new user account
    mockAuthUser.user = { uid: 'usr_attendee_999' };
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    });

    rerender();

    await act(async () => {
      await Promise.resolve();
    });

    expect(trpc.notifications.getPreferences.query).toHaveBeenCalledTimes(2);
    expect(result.current.categories).toEqual(DEFAULT_NOTIFICATION_CATEGORIES);
  });

  it('clears state and does not fetch when user signs out (uid is null)', async () => {
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: {
        queueProximity: false,
        announcements: false,
        appointmentReminders: false,
      },
    });

    const { result, rerender } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    // User signs out
    mockAuthUser.user = null;
    rerender();

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.categories).toEqual(DEFAULT_NOTIFICATION_CATEGORIES);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('refresh re-fetches remote preferences and clears error', async () => {
    // 1. Initial fetch fails
    vi.mocked(trpc.notifications.getPreferences.query).mockRejectedValueOnce(
      new Error('Fetch timeout')
    );

    const { result } = renderTestHook(() => useNotificationPreferences());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.error).toBeTruthy();

    // 2. Refresh succeeds
    vi.mocked(trpc.notifications.getPreferences.query).mockResolvedValueOnce({
      categories: {
        queueProximity: true,
        announcements: false,
        appointmentReminders: true,
      },
    });

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.error).toBeNull();
    expect(result.current.categories.announcements).toBe(false);
  });

  it('deduplicates simultaneous in-flight queries', async () => {
    let resolveFirstQuery: (val: unknown) => void;
    const slowQueryPromise = new Promise((resolve) => {
      resolveFirstQuery = resolve;
    });

    vi.mocked(trpc.notifications.getPreferences.query).mockReturnValueOnce(slowQueryPromise as unknown as Promise<{ categories: { queueProximity: boolean; announcements: boolean; appointmentReminders: boolean } }>);

    const { result } = renderTestHook(() => useNotificationPreferences());

    // Trigger second simultaneous refresh while first is in-flight
    let refreshPromise: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });

    // Finish the single in-flight promise
    await act(async () => {
      resolveFirstQuery!({
        categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      });
      await refreshPromise!;
    });

    // Only 1 call was dispatched
    expect(trpc.notifications.getPreferences.query).toHaveBeenCalledTimes(1);
  });

  it('unmounts cleanly without throwing or triggering errors during pending operations', async () => {
    let resolveFetch: (val: unknown) => void;
    const pendingPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    vi.mocked(trpc.notifications.getPreferences.query).mockReturnValueOnce(pendingPromise as unknown as Promise<{ categories: { queueProximity: boolean; announcements: boolean; appointmentReminders: boolean } }>);

    const { unmount } = renderTestHook(() => useNotificationPreferences());

    // Unmount while query is pending
    unmount();

    // Resolve after unmount
    await act(async () => {
      resolveFetch!({
        categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      });
    });

    // No exceptions thrown
    expect(true).toBe(true);
  });
});
