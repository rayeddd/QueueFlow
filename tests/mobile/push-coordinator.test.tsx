import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { PushNotificationCoordinator, type PushNotificationCoordinatorProps } from '../../mobile/src/components/PushNotificationCoordinator';
import {
  NavigationProvider,
  useNavigation,
  type NavigationContextValue,
} from '../../mobile/src/context/NavigationContext';
import {
  notifyPushPermissionGranted,
  setRetainedColdStartAction,
  parseNotificationData,
  requestAndRegisterPushNotifications,
  cancelPushRegistration,
  resetPushRegistrationState,
} from '../../mobile/src/lib/notifications';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
} from '@capacitor/push-notifications';
import { trpc } from '../../mobile/src/lib/api';
import type { User } from 'firebase/auth';

// --- Lightweight DOM mocks for React 19 root rendering in Node environment ---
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

// --- Capacitor Plugin Mocks ---
type ListenerCallback = (...args: unknown[]) => void;
interface MockListenerItem {
  id: number;
  callback: ListenerCallback;
  removeMock: ReturnType<typeof vi.fn>;
}
const nativeListeners: Record<string, MockListenerItem[]> = {};
let listenerIdSeq = 0;

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn().mockReturnValue(true),
    getPlatform: vi.fn().mockReturnValue('android'),
    isPluginAvailable: vi.fn().mockReturnValue(true),
  },
}));

vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    createChannel: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    unregister: vi.fn().mockResolvedValue(undefined),
    removeAllListeners: vi.fn().mockImplementation(() => {
      for (const k of Object.keys(nativeListeners)) {
        delete nativeListeners[k];
      }
      return Promise.resolve();
    }),
    addListener: vi.fn().mockImplementation((event: string, callback: ListenerCallback) => {
      const id = ++listenerIdSeq;
      const removeMock = vi.fn().mockImplementation(() => {
        if (nativeListeners[event]) {
          nativeListeners[event] = nativeListeners[event].filter((item) => item.id !== id);
        }
      });
      if (!nativeListeners[event]) nativeListeners[event] = [];
      nativeListeners[event].push({ id, callback, removeMock });
      return Promise.resolve({ remove: removeMock });
    }),
  },
}));

vi.mock('../../mobile/src/lib/api', () => ({
  trpc: {
    notifications: {
      registerDevice: {
        mutate: vi.fn(),
      },
      unregisterDevice: {
        mutate: vi.fn(),
      },
    },
  },
}));

// --- Auth Context Mock ---
let mockAuthUser = {
  user: { uid: 'usr_attendee_123', email: 'attendee@example.com' } as unknown as User | null,
  loading: false,
  error: null,
  isAnonymous: false,
  isAuthenticated: true,
  signInAnonymously: vi.fn(),
  ensureAnonymousUser: vi.fn(),
  signInWithEmail: vi.fn(),
  registerWithEmail: vi.fn(),
  signOutUser: vi.fn(),
  getIdToken: vi.fn().mockResolvedValue('token-123'),
  clearError: vi.fn(),
};

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: vi.fn(() => mockAuthUser),
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: vi.fn(() => ({
    app: {},
    auth: {
      get currentUser() {
        return mockAuthUser.user;
      },
    },
    firestore: {},
    isConfigured: true,
  })),
}));

// Helper observer component to extract live navigation state
function NavigationObserver({ onChange }: { onChange: (nav: NavigationContextValue) => void }) {
  const nav = useNavigation();
  useEffect(() => {
    onChange(nav);
  });
  return null;
}

function triggerNativeActionPerformed(action: ActionPerformed) {
  const listeners = nativeListeners['pushNotificationActionPerformed'] || [];
  listeners.forEach((l) => l.callback(action));
}

function triggerNativeNotificationReceived(notification: PushNotificationSchema) {
  const listeners = nativeListeners['pushNotificationReceived'] || [];
  listeners.forEach((l) => l.callback(notification));
}

describe('Task 10.4.5 Stage 6.3.1 — Application-Level Push Notification Coordinator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(nativeListeners)) {
      delete nativeListeners[k];
    }
    listenerIdSeq = 0;
    setRetainedColdStartAction(null);
    resetPushRegistrationState();

    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
    vi.mocked(PushNotifications.createChannel).mockResolvedValue();

    mockAuthUser = {
      user: { uid: 'usr_attendee_123', email: 'attendee@example.com' } as unknown as User | null,
      loading: false,
      error: null,
      isAnonymous: false,
      isAuthenticated: true,
      signInAnonymously: vi.fn(),
      ensureAnonymousUser: vi.fn(),
      signInWithEmail: vi.fn(),
      registerWithEmail: vi.fn(),
      signOutUser: vi.fn(),
      getIdToken: vi.fn().mockResolvedValue('token-123'),
      clearError: vi.fn(),
    };
  });

  afterEach(() => {
    for (const k of Object.keys(nativeListeners)) {
      delete nativeListeners[k];
    }
    setRetainedColdStartAction(null);
    resetPushRegistrationState();
  });

  function renderCoordinator(props?: PushNotificationCoordinatorProps) {
    let latestNav: NavigationContextValue | null = null;
    const container = createMockContainer();
    const root = createRoot(container as unknown as HTMLElement);

    act(() => {
      root.render(
        <NavigationProvider initialTab="explore">
          <PushNotificationCoordinator {...props} />
          <NavigationObserver onChange={(nav) => { latestNav = nav; }} />
        </NavigationProvider>
      );
    });

    return {
      root,
      getNav: () => latestNav!,
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
      rerender: (overrideProps?: PushNotificationCoordinatorProps) => {
        act(() => {
          root.render(
            <NavigationProvider initialTab="explore">
              <PushNotificationCoordinator {...(overrideProps || props)} />
              <NavigationObserver onChange={(nav) => { latestNav = nav; }} />
            </NavigationProvider>
          );
        });
      },
    };
  }

  describe('1. Startup and Permission Lifecycle', () => {
    it('initializes notification listeners on startup when permission is granted without visiting Profile', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(PushNotifications.checkPermissions).toHaveBeenCalled();
      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      expect(PushNotifications.createChannel).toHaveBeenCalled();

      // Listeners attached directly at app root
      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      expect(nativeListeners['pushNotificationReceived']?.length).toBe(1);

      harness.unmount();
    });

    it('does not request permissions or attach listeners on startup when permission is not granted', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(PushNotifications.checkPermissions).toHaveBeenCalled();
      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
      expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);

      harness.unmount();
    });

    it('activates listeners promptly when user grants permission later without requiring app restart', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);

      // User enables notifications via PushNotificationCard
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      await act(async () => {
        notifyPushPermissionGranted();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      expect(nativeListeners['pushNotificationReceived']?.length).toBe(1);

      harness.unmount();
    });

    it('prevents duplicate listener attachment on repeated permission grant events', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);

      // Repeat notification of permission grant
      await act(async () => {
        notifyPushPermissionGranted();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      expect(nativeListeners['pushNotificationReceived']?.length).toBe(1);

      harness.unmount();
    });
  });

  describe('2. StrictMode and Asynchronous Cleanup Races', () => {
    it('survives React StrictMode double effect execution without duplicate listeners', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });

      const container = createMockContainer();
      const root = createRoot(container as unknown as HTMLElement);

      await act(async () => {
        root.render(
          <React.StrictMode>
            <NavigationProvider initialTab="explore">
              <PushNotificationCoordinator />
            </NavigationProvider>
          </React.StrictMode>
        );
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      expect(nativeListeners['pushNotificationReceived']?.length).toBe(1);

      act(() => {
        root.unmount();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
      expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);
    });

    it('cleans up handles immediately if unmount occurs while listener registration is resolving', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });

      let resolveActionPromise!: (handle: { remove: ReturnType<typeof vi.fn> }) => void;
      const delayedActionPromise = new Promise<{ remove: ReturnType<typeof vi.fn> }>((resolve) => {
        resolveActionPromise = resolve;
      });

      vi.mocked(PushNotifications.addListener).mockImplementationOnce(() => delayedActionPromise as unknown as Promise<PluginListenerHandle>);

      const harness = renderCoordinator();
      // Allow checkPermissions and channel creation to resolve so addListener is called
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(PushNotifications.addListener).toHaveBeenCalled();

      // Unmount while promise is pending
      harness.unmount();

      const orphanHandleRemoveMock = vi.fn();
      await act(async () => {
        resolveActionPromise({ remove: orphanHandleRemoveMock });
        await Promise.resolve();
      });

      // Handle must be removed immediately to avoid orphan leaks
      expect(orphanHandleRemoveMock).toHaveBeenCalled();
    });

    it('explicitly removes all listener handles on genuine component unmount', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      const actionRemoveMock = nativeListeners['pushNotificationActionPerformed'][0].removeMock;
      const receivedRemoveMock = nativeListeners['pushNotificationReceived'][0].removeMock;

      harness.unmount();

      expect(actionRemoveMock).toHaveBeenCalled();
      expect(receivedRemoveMock).toHaveBeenCalled();
      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
    });
  });

  describe('3. Queue Notification Action Routing (CLOSER, NEXT, CALLED)', () => {
    it('routes CLOSER notification tap to ticket detail view', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_1',
            data: {
              type: 'CLOSER',
              eventId: 'evt_tech_conf',
              ticketId: 'tkt_alpha_001',
              url: '/ticket/evt_tech_conf/tkt_alpha_001',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_tech_conf',
        ticketId: 'tkt_alpha_001',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('routes NEXT notification tap to ticket detail view', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_2',
            data: {
              type: 'NEXT',
              eventId: 'evt_clinic',
              ticketId: 'tkt_beta_002',
              url: '/ticket/evt_clinic/tkt_beta_002',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_clinic',
        ticketId: 'tkt_beta_002',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('routes CALLED notification tap to ticket detail view', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_3',
            data: {
              type: 'CALLED',
              eventId: 'evt_summit',
              ticketId: 'tkt_gamma_003',
              url: '/ticket/evt_summit/tkt_gamma_003',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_summit',
        ticketId: 'tkt_gamma_003',
        originatingTab: 'explore',
      });

      harness.unmount();
    });
  });

  describe('4. Announcement Notification Action Routing', () => {
    it('routes ANNOUNCEMENT notification tap to My Activity tab (no EventDetailScreen exists)', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_4',
            data: {
              type: 'ANNOUNCEMENT',
              eventId: 'evt_keynote',
              announcementId: 'ann_stage_update_99',
              url: '/events/evt_keynote',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });
  });

  describe('5. Malformed and Unsupported Notification Payloads', () => {
    it('falls back safely to My Activity when queue notification is missing ticketId', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_err_1',
            data: {
              type: 'CALLED',
              eventId: 'evt_summit',
              // ticketId missing
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('falls back safely to My Activity when eventId is missing', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_err_2',
            data: {
              type: 'NEXT',
              ticketId: 'tkt_solo',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('falls back safely to My Activity on unknown notification type without crashing', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_err_3',
            data: {
              type: 'UNKNOWN_FUTURE_EVENT_TYPE',
              extraInfo: 'something',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('falls back safely on null or empty notification payload data', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_err_4',
            data: {},
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });
  });

  describe('6. Foreground Receipt Never Triggers Navigation', () => {
    it('does not alter navigation when a notification arrives in foreground (pushNotificationReceived)', async () => {
      const onReceivedSpy = vi.fn();
      const harness = renderCoordinator({ onNotificationReceivedForTest: onReceivedSpy });
      await act(async () => {
        await Promise.resolve();
      });

      const initialNav = harness.getNav();
      expect(initialNav.activeTab).toBe('explore');
      expect(initialNav.activeDetail).toBeNull();

      act(() => {
        triggerNativeNotificationReceived({
          id: 'foreground_1',
          title: 'Your turn!',
          body: 'Ticket called',
          data: {
            type: 'CALLED',
            eventId: 'evt_live',
            ticketId: 'tkt_live_99',
          },
        });
      });

      // Callback invoked for in-app alert presentation
      expect(onReceivedSpy).toHaveBeenCalled();

      // Navigation state strictly unchanged
      const currentNav = harness.getNav();
      expect(currentNav.activeTab).toBe('explore');
      expect(currentNav.activeDetail).toBeNull();

      harness.unmount();
    });
  });

  describe('7. Rapid Tap Debounce (1.5s Guard)', () => {
    it('debounces identical rapid taps on the same notification within 1500ms', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // First tap
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_deb_1',
            data: {
              type: 'CALLED',
              eventId: 'evt_expo',
              ticketId: 'tkt_deb_100',
            },
          },
        });
      });

      expect(harness.getNav().activeDetail?.ticketId).toBe('tkt_deb_100');

      // User navigates back to explore
      act(() => {
        harness.getNav().selectTab('explore');
      });
      expect(harness.getNav().activeDetail).toBeNull();

      // Second identical tap within 200ms must be debounced
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_deb_1',
            data: {
              type: 'CALLED',
              eventId: 'evt_expo',
              ticketId: 'tkt_deb_100',
            },
          },
        });
      });

      // Remained on explore; did not re-open same ticket
      expect(harness.getNav().activeDetail).toBeNull();

      harness.unmount();
    });

    it('allows immediate navigation to a different ticket even within 1500ms', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // First tap for Ticket A
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_a',
            data: {
              type: 'CALLED',
              eventId: 'evt_expo',
              ticketId: 'tkt_A',
            },
          },
        });
      });
      expect(harness.getNav().activeDetail?.ticketId).toBe('tkt_A');

      // Second tap for Ticket B within 200ms
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_b',
            data: {
              type: 'NEXT',
              eventId: 'evt_expo',
              ticketId: 'tkt_B',
            },
          },
        });
      });
      expect(harness.getNav().activeDetail?.ticketId).toBe('tkt_B');

      harness.unmount();
    });
  });

  describe('8. Authentication Delay and Pending Action Processing', () => {
    it('buffers notification action if auth is loading and dispatches when authenticated', async () => {
      // Simulate app cold start where Firebase Auth is still loading
      mockAuthUser.loading = true;
      mockAuthUser.user = null;

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // Notification action arrives during cold-start auth provisioning
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'cold_start_1',
            data: {
              type: 'CALLED',
              eventId: 'evt_cold',
              ticketId: 'tkt_cold_999',
            },
          },
        });
      });

      // Must NOT navigate yet while auth is loading
      expect(harness.getNav().activeDetail).toBeNull();

      // Auth successfully initializes
      mockAuthUser.loading = false;
      mockAuthUser.user = { uid: 'usr_attendee_123' } as User;

      // Trigger re-render to simulate AuthContext value update
      harness.rerender();

      // Pending action must now be dispatched
      expect(harness.getNav().activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_cold',
        ticketId: 'tkt_cold_999',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('discards buffered action if user signs out or UID changes before auth completes', async () => {
      mockAuthUser.loading = true;
      mockAuthUser.user = { uid: 'usr_initial_user' } as User;

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // Action arrives for initial user
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'sensitive_notif',
            data: {
              type: 'CALLED',
              eventId: 'evt_private',
              ticketId: 'tkt_private_1',
            },
          },
        });
      });

      expect(harness.getNav().activeDetail).toBeNull();

      // User switched or signed out before action dispatched
      mockAuthUser.loading = false;
      mockAuthUser.user = { uid: 'usr_different_user' } as User;

      harness.rerender();

      // Action must have been discarded to prevent cross-account data exposure
      expect(harness.getNav().activeDetail).toBeNull();

      harness.unmount();
    });
  });

  describe('9. Cold-Start Retained Action Processing', () => {
    it('consumes and routes retained cold-start action delivered before coordinator listener was attached', async () => {
      // Simulate native Android having delivered retained cold-start event to module buffer
      setRetainedColdStartAction({
        actionId: 'tap',
        title: 'Cold Alert',
        body: 'Your ticket is called',
        data: {
          type: 'CALLED',
          eventId: 'evt_cold_retained',
          ticketId: 'tkt_cold_retained_777',
        },
      });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // Coordinator drains retained cold-start action immediately
      expect(harness.getNav().activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_cold_retained',
        ticketId: 'tkt_cold_retained_777',
        originatingTab: 'explore',
      });

      harness.unmount();
    });
  });

  describe('10. Payload Parser Robustness', () => {
    it('safely normalizes string whitespace and casing in parseNotificationData', () => {
      const parsed = parseNotificationData({
        id: 'test_norm',
        data: {
          type: '  called  ',
          eventId: '  evt_spaced  ',
          ticketId: '  tkt_spaced  ',
          announcementId: '  ann_spaced  ',
          url: '  /ticket/test  ',
        },
      });

      expect(parsed).toEqual({
        type: 'CALLED',
        eventId: 'evt_spaced',
        ticketId: 'tkt_spaced',
        announcementId: 'ann_spaced',
        url: '/ticket/test',
      });
    });

    it('handles undefined or malformed non-object notification safely', () => {
      expect(parseNotificationData(undefined as unknown as PushNotificationSchema)).toEqual({});
      expect(parseNotificationData(null as unknown as PushNotificationSchema)).toEqual({});
      expect(parseNotificationData('not-an-object' as unknown as PushNotificationSchema)).toEqual({});
    });
  });

  describe('11. Android Listener Ownership & Registration Integration (Audit Regressions)', () => {
    it('enabling Android notifications does not invoke PushNotifications.removeAllListeners()', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      vi.mocked(PushNotifications.removeAllListeners).mockClear();

      let regPromise: Promise<unknown>;
      await act(async () => {
        regPromise = requestAndRegisterPushNotifications({ timeoutMs: 50 });
      });

      // Crucial: Android device registration must never wipe global listeners
      expect(PushNotifications.removeAllListeners).not.toHaveBeenCalled();

      await act(async () => {
        cancelPushRegistration();
        await regPromise.catch(() => {});
      });

      harness.unmount();
    });

    it('coordinator remains sole owner of action and received listeners without duplicate listeners after registration', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      let regPromise: Promise<unknown>;
      await act(async () => {
        regPromise = requestAndRegisterPushNotifications({ timeoutMs: 50 });
        await new Promise((r) => setTimeout(r, 10));
      });

      // Coordinator is sole owner of action & received listeners (exactly 1 each, not 2)
      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);
      expect(nativeListeners['pushNotificationReceived']?.length).toBe(1);

      // Scoped registration listeners attached cleanly (exactly 1 each)
      expect(nativeListeners['registration']?.length).toBe(1);
      expect(nativeListeners['registrationError']?.length).toBe(1);

      await act(async () => {
        cancelPushRegistration();
        await regPromise.catch(() => {});
      });

      harness.unmount();
    });

    it('coordinator listeners remain active and operational after registration flow completes', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'fcm_hash_post_reg',
      });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      let regPromise: Promise<unknown>;
      await act(async () => {
        regPromise = requestAndRegisterPushNotifications();
        await new Promise((r) => setTimeout(r, 10));
      });

      const regListener = nativeListeners['registration']?.[0]?.callback;
      expect(regListener).toBeDefined();

      await act(async () => {
        await regListener({ value: 'fcm_token_post_reg' });
        await regPromise;
      });

      // Trigger a notification tap action post-registration
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'post_reg_notif_1',
            data: {
              type: 'CALLED',
              eventId: 'evt_post_reg',
              ticketId: 'tkt_post_reg_100',
            },
          },
        });
      });

      // Proves coordinator's listener was not purged or detached by registration
      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_post_reg',
        ticketId: 'tkt_post_reg_100',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('FCM token acquisition and backend registration succeed without interfering with coordinator', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'fcm_hash_audit_success',
      });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      const onTokenRegistered = vi.fn();
      let regPromise: Promise<unknown>;
      await act(async () => {
        regPromise = requestAndRegisterPushNotifications({ onTokenRegistered });
        await new Promise((r) => setTimeout(r, 10));
      });

      // Simulate native layer delivering FCM token
      const regListener = nativeListeners['registration']?.[0]?.callback;
      expect(regListener).toBeDefined();

      await act(async () => {
        await regListener({ value: 'fcm_token_verified_999' });
        await regPromise;
      });

      expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledWith({
        token: 'fcm_token_verified_999',
        platform: 'android',
        categories: undefined,
        expectedUid: 'usr_attendee_123',
        previousToken: undefined,
      });
      expect(onTokenRegistered).toHaveBeenCalledWith('fcm_hash_audit_success');

      // Coordinator action listener is still healthy
      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);

      harness.unmount();
    });

    it('registration errors reach caller without affecting coordinator listeners', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValue({ receive: 'granted' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      const onError = vi.fn();
      let regPromise: Promise<unknown>;
      await act(async () => {
        regPromise = requestAndRegisterPushNotifications({ onError });
        await new Promise((r) => setTimeout(r, 10));
      });

      // Simulate native registration error
      const regErrListener = nativeListeners['registrationError']?.[0]?.callback;
      expect(regErrListener).toBeDefined();

      await act(async () => {
        await regErrListener({ error: 'SERVICE_NOT_AVAILABLE' });
        await regPromise;
      });

      expect(onError).toHaveBeenCalledWith('SERVICE_NOT_AVAILABLE');

      // Coordinator action listener remains intact
      expect(nativeListeners['pushNotificationActionPerformed']?.length).toBe(1);

      harness.unmount();
    });
  });
});
