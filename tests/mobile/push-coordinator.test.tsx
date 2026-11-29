import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PushNotificationCoordinator,
  resolveBannerTitle,
  resolveBannerBody,
  type PushNotificationCoordinatorProps,
  type ForegroundBannerState,
} from '../../mobile/src/components/PushNotificationCoordinator';
import { PushNotificationCard } from '../../mobile/src/components/PushNotificationCard';
import {
  NavigationProvider,
  useNavigation,
  type NavigationContextValue,
} from '../../mobile/src/context/NavigationContext';
import {
  App,
} from '@capacitor/app';
import {
  notifyPushPermissionGranted,
  setRetainedColdStartAction,
  parseNotificationData,
  requestAndRegisterPushNotifications,
  cancelPushRegistration,
  resetPushRegistrationState,
  getPushRuntimeSnapshot,
  getPendingPushCleanups,
  getPersistedPushMeta,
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

interface MockEvent {
  type: string;
  target?: unknown;
  currentTarget?: unknown;
  bubbles?: boolean;
  cancelable?: boolean;
  stopPropagation?: () => void;
  [key: string]: unknown;
}

type MockEventHandler = (e: MockEvent) => void;

interface MockDomElement {
  nodeType: number;
  nodeName: string;
  tagName: string;
  ownerDocument?: unknown;
  parentNode: MockDomElement | null;
  parentElement: MockDomElement | null;
  style: Record<string, unknown>;
  childNodes: unknown[];
  attributes: Record<string, string>;
  __eventListeners: Record<string, MockEventHandler[]>;
  addEventListener: (event: string, handler: MockEventHandler) => void;
  removeEventListener: (event: string, handler: MockEventHandler) => void;
  dispatchEvent: (eventObj?: MockEvent) => boolean;
  click: () => void;
  appendChild: (child: unknown) => unknown;
  removeChild: (child: unknown) => unknown;
  insertBefore: (child: unknown) => unknown;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
  getAttribute: (name: string) => string | null;
  [key: string]: unknown;
}

const globalScope = globalThis as unknown as Record<string, unknown>;
globalScope.Node = MockNode;
globalScope.Element = MockElement;
globalScope.HTMLElement = MockHTMLElement;
globalScope.HTMLIFrameElement = MockHTMLIFrameElement;

function createMockElement(tag: string): MockDomElement {
  const attrs: Record<string, string> = {};
  const children: unknown[] = [];
  const eventListeners: Record<string, MockEventHandler[]> = {};
  const el: MockDomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    ownerDocument: null,
    parentNode: null,
    parentElement: null,
    style: {},
    childNodes: children,
    attributes: attrs,
    __eventListeners: eventListeners,
    addEventListener: (event: string, handler: MockEventHandler) => {
      if (!eventListeners[event]) eventListeners[event] = [];
      eventListeners[event].push(handler);
    },
    removeEventListener: (event: string, handler: MockEventHandler) => {
      if (eventListeners[event]) {
        eventListeners[event] = eventListeners[event].filter((h) => h !== handler);
      }
    },
    dispatchEvent: (eventObj?: MockEvent) => {
      const ev: MockEvent = eventObj || { type: 'click' };
      if (!ev.target) ev.target = el;
      let curr: MockDomElement | null = el;
      let stopped = false;
      ev.stopPropagation = () => {
        stopped = true;
      };
      while (curr && !stopped) {
        ev.currentTarget = curr;
        const handlers = curr.__eventListeners?.[ev.type] || [];
        for (const h of handlers) {
          h(ev);
          if (stopped) break;
        }
        const inlineHandler = curr[`on${ev.type}`];
        if (!stopped && typeof inlineHandler === 'function') {
          (inlineHandler as MockEventHandler)(ev);
        }
        curr = curr.parentNode || curr.parentElement;
      }
      return true;
    },
    click: () => {
      el.dispatchEvent({
        type: 'click',
        bubbles: true,
        cancelable: true,
      });
    },
    appendChild: (child: unknown) => {
      if (child && typeof child === 'object') {
        const elementChild = child as { parentNode?: unknown; parentElement?: unknown };
        elementChild.parentNode = el;
        elementChild.parentElement = el;
      }
      children.push(child);
      return child;
    },
    removeChild: (child: unknown) => {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      if (child && typeof child === 'object') {
        const elementChild = child as { parentNode?: unknown; parentElement?: unknown };
        elementChild.parentNode = null;
        elementChild.parentElement = null;
      }
      return child;
    },
    insertBefore: (child: unknown) => {
      if (child && typeof child === 'object') {
        const elementChild = child as { parentNode?: unknown; parentElement?: unknown };
        elementChild.parentNode = el;
        elementChild.parentElement = el;
      }
      children.push(child);
      return child;
    },
    setAttribute: (name: string, value: string) => {
      attrs[name] = String(value);
    },
    removeAttribute: (name: string) => {
      delete attrs[name];
    },
    getAttribute: (name: string) => attrs[name] ?? null,
  };
  return el;
}

function findDescendantByTestId(node: unknown, testId: string): MockDomElement | null {
  if (!node || typeof node !== 'object') return null;
  const element = node as MockDomElement;
  if (typeof element.getAttribute === 'function' && element.getAttribute('data-testid') === testId) {
    return element;
  }
  if (Array.isArray(element.childNodes)) {
    for (const child of element.childNodes) {
      const found = findDescendantByTestId(child, testId);
      if (found) return found;
    }
  }
  return null;
}

const mockDoc = {
  nodeType: 9,
  nodeName: '#document',
  defaultView: globalThis,
  activeElement: null,
  createElement: (tag: string): MockDomElement => {
    const el = createMockElement(tag);
    el.ownerDocument = mockDoc;
    return el;
  },
  createElementNS: (_ns: string, tag: string): MockDomElement => {
    const el = createMockElement(tag);
    el.ownerDocument = mockDoc;
    return el;
  },
  createTextNode: (text: string) => ({ nodeType: 3, nodeName: '#text', nodeValue: text }),
  addEventListener: () => {},
  removeEventListener: () => {},
};

const createMockContainer = (): MockDomElement => {
  const el = createMockElement('DIV');
  el.ownerDocument = mockDoc;
  return el;
};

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

vi.mock('@capacitor/app', () => ({
  App: {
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
      container,
      getNav: () => latestNav!,
      findByTestId: (testId: string) => findDescendantByTestId(container, testId),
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

    it('does not request permission, create channel, or attach listeners on startup when permission is denied', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'denied' });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(PushNotifications.checkPermissions).toHaveBeenCalled();
      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      expect(PushNotifications.createChannel).not.toHaveBeenCalled();
      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
      expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);

      harness.unmount();
    });

    it('skips native channel creation and listeners cleanly on unsupported platform', async () => {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      vi.mocked(PushNotifications.createChannel).mockClear();
      vi.mocked(PushNotifications.checkPermissions).mockClear();

      const harness = renderCoordinator();
      try {
        await act(async () => {
          await Promise.resolve();
        });

        expect(PushNotifications.createChannel).not.toHaveBeenCalled();
        expect(PushNotifications.checkPermissions).not.toHaveBeenCalled();
        expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
        expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);
      } finally {
        vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
        harness.unmount();
      }
    });

    it('skips native push calls cleanly when PushNotifications plugin is unavailable on Android', async () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(false);
      vi.mocked(PushNotifications.createChannel).mockClear();
      vi.mocked(PushNotifications.checkPermissions).mockClear();

      const harness = renderCoordinator();
      try {
        await act(async () => {
          await Promise.resolve();
        });

        expect(PushNotifications.createChannel).not.toHaveBeenCalled();
        expect(PushNotifications.checkPermissions).not.toHaveBeenCalled();
        expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
        expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);
      } finally {
        vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
        harness.unmount();
      }
    });

    it('handles checkPermissions startup rejection cleanly without uncaught errors', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockRejectedValueOnce(new Error('Plugin not implemented'));

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      expect(nativeListeners['pushNotificationActionPerformed']?.length ?? 0).toBe(0);
      expect(nativeListeners['pushNotificationReceived']?.length ?? 0).toBe(0);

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
    it('AUD-10: routes ANNOUNCEMENT notification tap with eventId to event-detail route', async () => {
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
      expect(nav.currentRoute).toEqual({ name: 'event-detail', eventId: 'evt_keynote' });
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('AUD-10: routes foreground ANNOUNCEMENT banner tap with eventId to event-detail route', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_ann_fg',
          title: 'Update: Tech Keynote',
          body: 'Starting in 5 minutes',
          data: {
            type: 'ANNOUNCEMENT',
            eventId: 'evt_keynote_fg',
            announcementId: 'ann_fg_1',
          },
        });
      });

      const bannerBtn = harness.findByTestId('foreground-banner-action-button');
      expect(bannerBtn).not.toBeNull();

      act(() => {
        bannerBtn!.click();
      });

      const nav = harness.getNav();
      expect(nav.currentRoute).toEqual({ name: 'event-detail', eventId: 'evt_keynote_fg' });

      harness.unmount();
    });

    it('AUD-10: falls back ANNOUNCEMENT tap without eventId to My Activity tab', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_4_missing',
            data: {
              type: 'ANNOUNCEMENT',
              announcementId: 'ann_orphan',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.currentRoute).toBeNull();

      harness.unmount();
    });
  });

  describe('4B. Appointment Notification Action Routing (Stage 3E.2)', () => {
    it('routes APPOINTMENT notification tap with ticketId to appointment detail view', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_1',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_clinic',
              ticketId: 'appt_doc_101',
              url: '/ticket/evt_clinic/appt_doc_101',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'appointment',
        eventId: 'evt_clinic',
        ticketId: 'appt_doc_101',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('falls back safely to My Activity when appointment notification contains arbitrary fields but lacks ticketId', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_2',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_career_fair',
              appointmentId: 'appt_slot_202', // Arbitrary field without ticketId must not route
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('falls back safely to My Activity when appointment notification is missing eventId', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_err_1',
            data: {
              type: 'APPOINTMENT',
              ticketId: 'appt_missing_evt',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('falls back safely to My Activity when appointment notification is missing ticketId', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_err_2',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_health_center',
            },
          },
        });
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

      harness.unmount();
    });

    it('buffers appointment action received during auth loading and navigates upon resolution', async () => {
      mockAuthUser.loading = true;
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_deferred',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_consult',
              ticketId: 'appt_c_303',
            },
          },
        });
      });

      // Still loading auth: no navigation yet
      expect(harness.getNav().activeDetail).toBeNull();

      // Resolve auth
      mockAuthUser.loading = false;
      harness.rerender();
      await act(async () => {
        await Promise.resolve();
      });

      expect(harness.getNav().activeDetail).toEqual({
        type: 'appointment',
        eventId: 'evt_consult',
        ticketId: 'appt_c_303',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('suppresses duplicate appointment taps within 1500ms', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      // First tap
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_dup',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_advisor',
              ticketId: 'appt_adv_404',
            },
          },
        });
      });

      expect(harness.getNav().activeDetail?.ticketId).toBe('appt_adv_404');

      // User navigates back to explore
      act(() => {
        harness.getNav().selectTab('explore');
      });
      expect(harness.getNav().activeDetail).toBeNull();

      // Immediate repeated tap within 1500ms should be debounced and ignored
      act(() => {
        triggerNativeActionPerformed({
          actionId: 'tap',
          notification: {
            id: 'notif_appt_dup',
            data: {
              type: 'APPOINTMENT',
              eventId: 'evt_advisor',
              ticketId: 'appt_adv_404',
            },
          },
        });
      });

      expect(harness.getNav().activeDetail).toBeNull();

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

  describe('6. Foreground Notification Presentation & In-App Banner Lifecycle (Stage 3E.2)', () => {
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

    it('displays in-app banner upon foreground push receipt with validated title and body', async () => {
      const onShownSpy = vi.fn();
      const harness = renderCoordinator({ onBannerShownForTest: onShownSpy });
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_fg_show',
          title: 'Queue Alert',
          body: 'You are now 1 person ahead in line.',
          data: {
            type: 'NEXT',
            eventId: 'evt_campus',
            ticketId: 'tkt_101',
          },
        });
      });

      expect(onShownSpy).toHaveBeenCalledTimes(1);
      const bannerData: ForegroundBannerState = onShownSpy.mock.calls[0][0];
      expect(bannerData.title).toBe('Queue Alert');
      expect(bannerData.body).toBe('You are now 1 person ahead in line.');
      expect(bannerData.type).toBe('NEXT');

      const bannerEl = harness.findByTestId('foreground-notification-banner');
      expect(bannerEl).not.toBeNull();

      harness.unmount();
    });

    it('applies human-friendly fallback title and body when raw notification fields are missing', async () => {
      // Unit assertion on pure fallback resolvers
      expect(resolveBannerTitle(undefined, { type: 'CALLED' })).toBe("It's Your Turn!");
      expect(resolveBannerTitle('', { type: 'NEXT' })).toBe("You're Up Next!");
      expect(resolveBannerTitle('   ', { type: 'CLOSER' })).toBe('Queue Update');
      expect(resolveBannerTitle(undefined, { type: 'ANNOUNCEMENT' })).toBe('Announcement');
      expect(resolveBannerTitle(undefined, { type: 'APPOINTMENT' })).toBe('Appointment Update');
      expect(resolveBannerTitle(undefined, { type: 'OTHER' })).toBe('QueueFlow Notification');

      expect(resolveBannerBody(undefined)).toBe('You have a new update in QueueFlow.');
      expect(resolveBannerBody('   ')).toBe('You have a new update in QueueFlow.');
      expect(resolveBannerBody('Custom Body Message')).toBe('Custom Body Message');

      // Integration in component
      const onShownSpy = vi.fn();
      const harness = renderCoordinator({ onBannerShownForTest: onShownSpy });
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_fg_fallbacks',
          // title and body intentionally omitted
          data: {
            type: 'CALLED',
            eventId: 'evt_quick',
            ticketId: 'tkt_quick_1',
          },
        });
      });

      expect(onShownSpy).toHaveBeenCalledTimes(1);
      const bannerData = onShownSpy.mock.calls[0][0];
      expect(bannerData.title).toBe("It's Your Turn!");
      expect(bannerData.body).toBe('You have a new update in QueueFlow.');

      harness.unmount();
    });

    it('dismisses banner immediately when dismiss button is clicked without navigating', async () => {
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({ onBannerDismissedForTest: onDismissedSpy });
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_dismiss_me',
          title: 'Alert to Dismiss',
          body: 'Dismiss body',
          data: { type: 'CLOSER' },
        });
      });

      expect(harness.findByTestId('foreground-notification-banner')).not.toBeNull();

      // Click dismiss button
      const dismissBtn = harness.findByTestId('dismiss-foreground-banner');
      expect(dismissBtn).not.toBeNull();

      act(() => {
        dismissBtn?.click();
      });

      expect(onDismissedSpy).toHaveBeenCalledTimes(1);
      expect(harness.findByTestId('foreground-notification-banner')).toBeNull();

      // Navigation state remains untouched
      expect(harness.getNav().activeTab).toBe('explore');
      expect(harness.getNav().activeDetail).toBeNull();

      harness.unmount();
    });

    it('automatically dismisses banner after configured timeout interval', async () => {
      vi.useFakeTimers();
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({
        bannerAutoDismissMs: 3000,
        onBannerDismissedForTest: onDismissedSpy,
      });

      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_auto_dismiss',
          title: 'Timed Notification',
          body: 'Will disappear in 3s',
          data: { type: 'NEXT' },
        });
      });

      expect(harness.findByTestId('foreground-notification-banner')).not.toBeNull();

      // Fast-forward 2500ms: still visible
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(onDismissedSpy).not.toHaveBeenCalled();
      expect(harness.findByTestId('foreground-notification-banner')).not.toBeNull();

      // Fast-forward remaining 501ms: dismissed
      act(() => {
        vi.advanceTimersByTime(501);
      });
      expect(onDismissedSpy).toHaveBeenCalledTimes(1);
      expect(harness.findByTestId('foreground-notification-banner')).toBeNull();

      harness.unmount();
      vi.useRealTimers();
    });

    it('replaces active banner and resets auto-dismiss timer when repeated notifications arrive', async () => {
      vi.useFakeTimers();
      const onShownSpy = vi.fn();
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({
        bannerAutoDismissMs: 4000,
        onBannerShownForTest: onShownSpy,
        onBannerDismissedForTest: onDismissedSpy,
      });

      await act(async () => {
        await Promise.resolve();
      });

      // First notification
      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_seq_1',
          title: 'First Alert',
          body: 'Message 1',
          data: { type: 'CLOSER' },
        });
      });

      expect(onShownSpy).toHaveBeenCalledTimes(1);
      expect(onShownSpy.mock.calls[0][0].title).toBe('First Alert');

      // Advance 2500ms
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(onDismissedSpy).not.toHaveBeenCalled();

      // Second notification arrives before first timer finishes
      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_seq_2',
          title: 'Second Replacement Alert',
          body: 'Message 2',
          data: { type: 'CALLED' },
        });
      });

      expect(onShownSpy).toHaveBeenCalledTimes(2);
      expect(onShownSpy.mock.calls[1][0].title).toBe('Second Replacement Alert');

      // Advance 2500ms (5000ms total, would have expired first banner, but second banner timer is 4000ms)
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(onDismissedSpy).not.toHaveBeenCalled();

      // Advance remaining 1501ms: second banner dismisses
      act(() => {
        vi.advanceTimersByTime(1501);
      });
      expect(onDismissedSpy).toHaveBeenCalledTimes(1);
      expect(harness.findByTestId('foreground-notification-banner')).toBeNull();

      harness.unmount();
      vi.useRealTimers();
    });

    it('cleans up auto-dismiss timer on coordinator unmount', async () => {
      vi.useFakeTimers();
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({
        bannerAutoDismissMs: 5000,
        onBannerDismissedForTest: onDismissedSpy,
      });

      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_unmount_timer',
          title: 'Unmount test',
          body: 'Message',
          data: { type: 'NEXT' },
        });
      });

      expect(harness.findByTestId('foreground-notification-banner')).not.toBeNull();

      // Unmount before timer finishes
      harness.unmount();

      // Advance timers after unmount: should execute cleanly without error or memory leak
      act(() => {
        vi.advanceTimersByTime(6000);
      });

      expect(onDismissedSpy).not.toHaveBeenCalled();
      vi.useRealTimers();
    });

    it('tapping foreground banner navigates to valid ticket detail and dismisses banner', async () => {
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({ onBannerDismissedForTest: onDismissedSpy });
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_fg_tap_ticket',
          title: 'Your Turn is Now!',
          body: 'Please step up to counter 4',
          data: {
            type: 'CALLED',
            eventId: 'evt_metro',
            ticketId: 'tkt_metro_42',
            url: '/ticket/evt_metro/tkt_metro_42',
          },
        });
      });

      const actionBtn = harness.findByTestId('foreground-banner-action-button');
      expect(actionBtn).not.toBeNull();

      act(() => {
        actionBtn?.click();
      });

      expect(onDismissedSpy).toHaveBeenCalledTimes(1);
      expect(harness.findByTestId('foreground-notification-banner')).toBeNull();

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt_metro',
        ticketId: 'tkt_metro_42',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('tapping foreground banner for appointment routes to appointment detail and dismisses banner', async () => {
      const onDismissedSpy = vi.fn();
      const harness = renderCoordinator({ onBannerDismissedForTest: onDismissedSpy });
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_fg_tap_appt',
          title: 'Appointment Reminder',
          body: 'Your appointment is starting soon',
          data: {
            type: 'APPOINTMENT',
            eventId: 'evt_wellness',
            ticketId: 'appt_dent_99',
          },
        });
      });

      const actionBtn = harness.findByTestId('foreground-banner-action-button');
      expect(actionBtn).not.toBeNull();

      act(() => {
        actionBtn?.click();
      });

      expect(onDismissedSpy).toHaveBeenCalledTimes(1);
      expect(harness.findByTestId('foreground-notification-banner')).toBeNull();

      const nav = harness.getNav();
      expect(nav.activeDetail).toEqual({
        type: 'appointment',
        eventId: 'evt_wellness',
        ticketId: 'appt_dent_99',
        originatingTab: 'explore',
      });

      harness.unmount();
    });

    it('tapping foreground banner with missing parameters falls back safely to activity tab', async () => {
      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        triggerNativeNotificationReceived({
          id: 'notif_fg_tap_malformed',
          title: 'Incomplete Alert',
          body: 'Missing IDs',
          data: {
            type: 'CALLED',
            eventId: 'evt_only',
            // ticketId missing
          },
        });
      });

      const actionBtn = harness.findByTestId('foreground-banner-action-button');
      expect(actionBtn).not.toBeNull();

      act(() => {
        actionBtn?.click();
      });

      const nav = harness.getNav();
      expect(nav.activeTab).toBe('activity');
      expect(nav.activeDetail).toBeNull();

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

  describe('12. Phase 6.8.1 AUD-01 — Auth Delay, Startup Restore & Account Switching', () => {
    it('restores registration only after delayed auth resolves and handles native refresh token safely', async () => {
      mockAuthUser.loading = true;
      mockAuthUser.user = null;
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'f'.repeat(64),
      });

      const harness = renderCoordinator();
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      // Auth still loading -> registerDevice must NOT be called prematurely
      expect(PushNotifications.register).not.toHaveBeenCalled();
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();

      // Now auth finishes loading with user UID
      mockAuthUser.loading = false;
      mockAuthUser.user = { uid: 'usr_delayed_auth_1' } as User;
      await act(async () => {
        harness.rerender();
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      expect(PushNotifications.register).toHaveBeenCalled();
      const regListener = nativeListeners['registration']?.[0]?.callback;
      expect(regListener).toBeDefined();

      await act(async () => {
        await regListener({ value: 'fcm_delayed_auth_token_123' });
      });

      expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledWith({
        token: 'fcm_delayed_auth_token_123',
        platform: 'android',
        categories: undefined,
        expectedUid: 'usr_delayed_auth_1',
        previousToken: undefined,
      });
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      harness.unmount();
    });

    it('clears prior user active status and reassigns installation when user switches accounts', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(trpc.notifications.registerDevice.mutate)
        .mockResolvedValueOnce({ success: true, tokenHash: '1'.repeat(64) })
        .mockResolvedValueOnce({ success: true, tokenHash: '2'.repeat(64) });

      const harness = renderCoordinator();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      const regListener = nativeListeners['registration']?.[0]?.callback;
      await act(async () => {
        await regListener({ value: 'fcm_shared_device_token_123' });
      });
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      // Account switches from usr_attendee_123 to usr_second_account_456
      mockAuthUser.user = { uid: 'usr_second_account_456', email: 'b@example.com' } as User;
      await act(async () => {
        harness.rerender();
        await new Promise((r) => setTimeout(r, 10));
      });

      // Must NOT report Active for usr_second_account_456 before re-registration confirms
      expect(getPushRuntimeSnapshot().isRegistered).toBe(false);

      await act(async () => {
        await regListener({ value: 'fcm_shared_device_token_123' });
      });

      expect(trpc.notifications.registerDevice.mutate).toHaveBeenLastCalledWith({
        token: 'fcm_shared_device_token_123',
        platform: 'android',
        categories: undefined,
        expectedUid: 'usr_second_account_456',
        previousToken: 'fcm_shared_device_token_123',
      });
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      harness.unmount();
    });
  });

  describe('13. Phase 6.8.1.2 — Foreground Permission Revocation & Offline Recovery', () => {
    it('revokes local & backend installation on appStateChange permission loss without re-prompting', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: '9'.repeat(64),
      });
      vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({
        success: true,
      });

      const harness = renderCoordinator();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      const regListener = nativeListeners['registration']?.[0]?.callback;
      await act(async () => {
        await regListener({ value: 'fcm_coordinator_revoke_tok' });
      });
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      // User disables notification permission in Android OS settings and resumes app
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'denied' });
      const appStateCb = nativeListeners['appStateChange']?.[0]?.callback;
      expect(appStateCb).toBeDefined();
      expect(App.addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function));

      await act(async () => {
        appStateCb({ isActive: true });
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
      expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenCalledWith({
        token: 'fcm_coordinator_revoke_tok',
        expectedUid: 'usr_attendee_123',
      });
      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();

      harness.unmount();
    });

    it('queues offline permission revocation and flushes cleanup automatically when user returns online authenticated', async () => {
      const store = new Map<string, string>();
      const prevStorage = globalScope.localStorage;
      globalScope.localStorage = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      };
      try {
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        const offlineHash = '8'.repeat(64);
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: offlineHash,
        });

        const harness = renderCoordinator();
        await act(async () => {
          await new Promise((r) => setTimeout(r, 10));
        });

        const regListener = nativeListeners['registration']?.[0]?.callback;
        await act(async () => {
          await regListener({ value: 'fcm_offline_revoke_tok' });
        });
        expect(getPushRuntimeSnapshot().isRegistered).toBe(true);
        expect(getPersistedPushMeta()?.optedIn).toBe(true);

        // Offline permission revocation in OS settings -> backend call fails
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'denied' });
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockRejectedValueOnce(
          new Error('Offline')
        );
        const appStateCb = nativeListeners['appStateChange']?.[0]?.callback;
        await act(async () => {
          appStateCb({ isActive: true });
          await new Promise((r) => setTimeout(r, 10));
        });

        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
        expect(getPendingPushCleanups()).toEqual([
          { uid: 'usr_attendee_123', tokenHash: offlineHash },
        ]);

        // App restarts / re-renders authenticated when connectivity returns -> flushes pending cleanup
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({
          success: true,
        });
        mockAuthUser.loading = true;
        await act(async () => {
          harness.rerender();
        });
        mockAuthUser.loading = false;
        await act(async () => {
          harness.rerender();
          await new Promise((r) => setTimeout(r, 10));
        });

        expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenLastCalledWith({
          tokenHash: offlineHash,
          expectedUid: 'usr_attendee_123',
        });
        expect(getPendingPushCleanups()).toEqual([]);

        harness.unmount();
      } finally {
        resetPushRegistrationState();
        if (prevStorage === undefined) {
          delete globalScope.localStorage;
        } else {
          globalScope.localStorage = prevStorage;
        }
      }
    });

    it('AUD-P6811: unmounting PushNotificationCard does not cancel coordinator-owned registration', async () => {
      const prevStorage = globalScope.localStorage;
      const store = new Map<string, string>();
      globalScope.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        get length() {
          return store.size;
        },
        key: (i: number) => Array.from(store.keys())[i] ?? null,
      };

      try {
        resetPushRegistrationState();
        vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
        vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
        vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: 'coord_survived_hash',
        });

        let showCard = true;
        const container = createMockContainer();
        const root = createRoot(container as unknown as HTMLElement);

        await act(async () => {
          root.render(
            <NavigationProvider initialTab="profile">
              <PushNotificationCoordinator />
              {showCard ? <PushNotificationCard /> : null}
            </NavigationProvider>
          );
          await Promise.resolve();
          await Promise.resolve();
        });

        // Verify coordinator started registration in flight before native token event fires
        expect(PushNotifications.register).toHaveBeenCalled();

        // User navigates away from Profile -> PushNotificationCard unmounts while coordinator remains active
        showCard = false;
        await act(async () => {
          root.render(
            <NavigationProvider initialTab="profile">
              <PushNotificationCoordinator />
              {showCard ? <PushNotificationCard /> : null}
            </NavigationProvider>
          );
          await Promise.resolve();
        });

        // Native registration completes after PushNotificationCard unmounted -> coordinator still registers backend!
        const regListener = nativeListeners['registration']?.[0]?.callback;
        expect(regListener).toBeDefined();
        await act(async () => {
          await regListener({ value: 'fcm_tok_after_card_unmount' });
        });

        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledWith(
          expect.objectContaining({
            token: 'fcm_tok_after_card_unmount',
            platform: 'android',
            expectedUid: 'usr_attendee_123',
          })
        );
        expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

        await act(async () => {
          root.unmount();
        });
      } finally {
        resetPushRegistrationState();
        if (prevStorage === undefined) {
          delete globalScope.localStorage;
        } else {
          globalScope.localStorage = prevStorage;
        }
      }
    });
  });
});
