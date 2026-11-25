import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationPreferencesCard } from '../../mobile/src/components/NotificationPreferencesCard';
import { PushNotificationCard } from '../../mobile/src/components/PushNotificationCard';
import { ProfileScreen } from '../../mobile/src/screens/ProfileScreen';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import * as useNotificationPreferencesModule from '../../mobile/src/hooks/useNotificationPreferences';
import * as notificationsLib from '../../mobile/src/lib/notifications';
import * as AuthContextModule from '../../mobile/src/context/AuthContext';
import type { AuthContextValue } from '../../mobile/src/context/AuthContext';
import type { User } from 'firebase/auth';

// Default mock values
const mockCategories = {
  queueProximity: true,
  announcements: true,
  appointmentReminders: true,
};

const defaultHookReturn: useNotificationPreferencesModule.UseNotificationPreferencesResult = {
  categories: mockCategories,
  loading: false,
  error: null,
  isUpdating: false,
  updateCategory: vi.fn().mockResolvedValue(true),
  refresh: vi.fn().mockResolvedValue(undefined),
};

const mockAuthUser: AuthContextValue = {
  user: {
    uid: 'usr_attendee_123',
    email: 'attendee@example.com',
    displayName: 'Jane Attendee',
  } as unknown as User,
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

const pushStateSubscribers = new Set<(snapshot: notificationsLib.PushRuntimeSnapshot) => void>();

vi.mock('../../mobile/src/lib/notifications', () => ({
  isNativeAndroid: vi.fn().mockReturnValue(true),
  isPushPluginAvailable: vi.fn().mockReturnValue(true),
  checkPushPermissionStatus: vi.fn().mockResolvedValue('granted'),
  getRegisteredTokenHash: vi.fn().mockReturnValue('mock-token-hash-12345'),
  setupAndroidNotificationChannel: vi.fn().mockResolvedValue(true),
  requestAndRegisterPushNotifications: vi.fn(),
  unregisterPushNotifications: vi.fn().mockResolvedValue({ success: true }),
  cancelPushRegistration: vi.fn(),
  initPushIfGranted: vi.fn().mockResolvedValue(true),
  subscribeToPushState: vi.fn((listener: (snapshot: notificationsLib.PushRuntimeSnapshot) => void) => {
    pushStateSubscribers.add(listener);
    return () => {
      pushStateSubscribers.delete(listener);
    };
  }),
  getPushRuntimeSnapshot: vi.fn(() => ({
    isAndroid: true,
    isPluginAvailable: true,
    permission: 'granted',
    isRegistered: true,
    tokenHash: 'mock-token-hash-12345',
  })),
  sanitizePushErrorMessage: vi.fn((err: unknown, fallback = 'Push notification operation failed.') =>
    err instanceof Error && err.message ? err.message : typeof err === 'string' && err ? err : fallback
  ),
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID: 'queueflow_alerts_v2',
}));

function emitMockPushSnapshot(snapshot: notificationsLib.PushRuntimeSnapshot): void {
  for (const listener of pushStateSubscribers) {
    listener(snapshot);
  }
}

describe('Task 10.4.5 Stage 6.2 — Mobile Profile & Settings Notification UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pushStateSubscribers.clear();
    vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
      ...defaultHookReturn,
    });
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      ...mockAuthUser,
    });
    vi.mocked(notificationsLib.isNativeAndroid).mockReturnValue(true);
    vi.mocked(notificationsLib.isPushPluginAvailable).mockReturnValue(true);
    vi.mocked(notificationsLib.checkPushPermissionStatus).mockResolvedValue('granted');
    vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue('mock-token-hash-12345');
  });

  describe('Three Category Preferences Rendering', () => {
    it('renders all three category switches with correct accessible labels and descriptions', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      // Section header
      expect(markup).toContain('Notification Preferences');
      expect(markup).toContain('Control which notifications QueueFlow delivers to your account');

      // Category 1: Queue Proximity
      expect(markup).toContain('Queue Progress &amp; Turn Alerts');
      expect(markup).toContain('Real-time alerts when your place in line advances, when you are next, and when your number is called.');
      expect(markup).toContain('id="pref-switch-queue-proximity"');
      expect(markup).toContain('aria-label="Queue Progress &amp; Turn Alerts"');

      // Category 2: Announcements
      expect(markup).toContain('Host &amp; Event Announcements');
      expect(markup).toContain('Broadcast announcements, venue updates, and important event notifications sent by organizers.');
      expect(markup).toContain('id="pref-switch-announcements"');
      expect(markup).toContain('aria-label="Host &amp; Event Announcements"');

      // Category 3: Appointment Reminders
      expect(markup).toContain('Appointment Reminders');
      expect(markup).toContain('Reminders before scheduled appointment start times.');
      expect(markup).toContain('id="pref-switch-appointment-reminders"');
      expect(markup).toContain('aria-label="Appointment Reminders (Planned Feature)"');
    });

    it('accurately reflects active boolean states on switch roles and styling', () => {
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        categories: {
          queueProximity: true,
          announcements: false,
          appointmentReminders: true,
        },
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      // Switch 1: checked true
      expect(markup).toMatch(/id="pref-switch-queue-proximity"[^>]*role="switch"[^>]*aria-checked="true"/);
      // Switch 2: checked false
      expect(markup).toMatch(/id="pref-switch-announcements"[^>]*role="switch"[^>]*aria-checked="false"/);
      // Switch 3: checked true
      expect(markup).toMatch(/id="pref-switch-appointment-reminders"[^>]*role="switch"[^>]*aria-checked="true"/);
    });

    it('associates form labels with switch inputs via htmlFor attributes for screen readers', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('for="pref-switch-queue-proximity"');
      expect(markup).toContain('for="pref-switch-announcements"');
      expect(markup).toContain('for="pref-switch-appointment-reminders"');
    });
  });

  describe('Appointment Reminder Disclosure', () => {
    it('displays the "Planned Feature" badge alongside Appointment Reminders', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Planned Feature');
      expect(markup).toContain('bg-purple-500/20 text-purple-300');
    });

    it('clearly discloses that appointment reminder delivery is not yet implemented and saving it will not trigger current reminders', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain(
        'Note: You can save this preference now. Automated scheduled reminder delivery is currently in development and will be activated in an upcoming update.'
      );
    });
  });

  describe('Loading and Error States', () => {
    it('displays a dedicated loading indicator and suppresses switch controls while preferences load', () => {
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        loading: true,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Loading preferences...');
      expect(markup).not.toContain('pref-switch-queue-proximity');
      expect(markup).not.toContain('pref-switch-announcements');
      expect(markup).not.toContain('pref-switch-appointment-reminders');
    });

    it('displays an alert role and friendly error message with a retry button when fetch or mutation fails', () => {
      const mockRefresh = vi.fn();
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        loading: false,
        error: 'Network connection error. Please verify your connection and try again.',
        refresh: mockRefresh,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('role="alert"');
      expect(markup).toContain('Unable to update preferences');
      expect(markup).toContain('Network connection error. Please verify your connection and try again.');
      expect(markup).toContain('Retry');
    });

    it('displays active saving indicator when isUpdating is true', () => {
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        isUpdating: true,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Saving...');
    });
  });

  describe('Device Push Status and Permission Separation', () => {
    it('informs attendee when device delivery is inactive without disabling account preferences', () => {
      // Device token is null (unregistered)
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('role="status"');
      expect(markup).toContain('Device delivery currently inactive');
      expect(markup).toContain(
        'Your preferences below are saved remotely to your QueueFlow account. To receive notifications on this device, make sure notification permissions and device registration are enabled above.'
      );
      // Category switches remain available to be configured
      expect(markup).toContain('pref-switch-queue-proximity');
    });

    it('specifically explains when notifications are denied by Android system settings', () => {
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);
      vi.mocked(notificationsLib.checkPushPermissionStatus).mockResolvedValue('denied');

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Device delivery currently inactive');
    });

    it('distinguishes web preview environment from native Android environment', () => {
      vi.mocked(notificationsLib.isNativeAndroid).mockReturnValue(false);
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Web Preview: Push notifications inactive');
    });
  });

  describe('Anonymous Guest and Signed-Out User Handling', () => {
    it('displays guest session disclaimer when attendee is anonymous', () => {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        ...mockAuthUser,
        isAnonymous: true,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain(
        'Preferences are linked to your current guest session. Register with an email to retain preferences across devices.'
      );
      // Switches remain interactive for anonymous users (they have a valid UID)
      expect(markup).not.toMatch(/id="pref-switch-queue-proximity"[^>]*disabled=""/);
    });

    it('disables switches when user is null (signed out)', () => {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        ...mockAuthUser,
        user: null,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toMatch(/id="pref-switch-queue-proximity"[^>]*disabled=""/);
      expect(markup).toMatch(/id="pref-switch-announcements"[^>]*disabled=""/);
      expect(markup).toMatch(/id="pref-switch-appointment-reminders"[^>]*disabled=""/);
    });
  });

  describe('Android OS Sound & Vibration Channel Guidance', () => {
    it('renders the Sound & Vibration section header attributing ownership to Android system settings', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Sound &amp; Vibration (Android System Settings)');
    });

    it('explicitly clarifies that QueueFlow does not directly alter sound/vibration and details Android system channel configuration', () => {
      const markup = renderToStaticMarkup(<NotificationPreferencesCard initialShowChannelHelp={true} />);

      expect(markup).toContain(
        'QueueFlow does not alter ringtone or vibration settings directly. On Android, all sound, vibration, and lock screen behaviors are strictly owned and managed by the Android operating system through notification channels.'
      );
      expect(markup).toContain('To manage alert sounds or vibration in Android Settings:');
      expect(markup).toContain('Open your device <strong class="text-slate-300">Android Settings</strong>.');
      expect(markup).toContain('Go to <strong class="text-slate-300">Apps</strong> &gt; <strong class="text-slate-300">QueueFlow</strong>.');
      expect(markup).toContain('System Channel: queueflow_alerts_v2 (High Importance)');
    });
  });

  describe('Saved Confirmation Indicator State Lifecycle', () => {
    it('does not display Saved indicator during initial load or while isUpdating is true', () => {
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        isUpdating: true,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).toContain('Saving...');
      expect(markup).not.toContain('Saved');
    });

    it('does not display Saved indicator when error is present', () => {
      vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
        ...defaultHookReturn,
        error: 'Network connection error.',
        isUpdating: false,
      });

      const markup = renderToStaticMarkup(<NotificationPreferencesCard />);

      expect(markup).not.toContain('Saved');
      expect(markup).toContain('Unable to update preferences');
    });
  });

  describe('ProfileScreen Integration', () => {
    it('renders both PushNotificationCard and NotificationPreferencesCard in ProfileScreen', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="profile">
          <ProfileScreen />
        </NavigationProvider>
      );

      // Account Info Card
      expect(markup).toContain('Identity &amp; Settings');
      expect(markup).toContain('Jane Attendee');
      expect(markup).toContain('Registered Member');
      expect(markup).not.toContain('usr_attendee_123');

      // Native Push Card
      expect(markup).toContain('Native Android FCM Push');

      // Notification Preferences Card
      expect(markup).toContain('Notification Preferences');
      expect(markup).toContain('Queue Progress &amp; Turn Alerts');
      expect(markup).toContain('Host &amp; Event Announcements');
      expect(markup).toContain('Appointment Reminders');
    });
  });

  describe('Stage 3E.13B.6B — Notification Fallback UI & Cross-Card Synchronization', () => {
    interface TestNode {
      nodeType: number;
      nodeName: string;
      tagName: string;
      disabled?: boolean;
      ownerDocument?: unknown;
      parentNode: TestNode | null;
      parentElement: TestNode | null;
      style: Record<string, unknown>;
      childNodes: unknown[];
      attributes: Record<string, string>;
      __listeners: Record<string, Array<(ev: Record<string, unknown>) => void>>;
      addEventListener: (ev: string, fn: (ev: Record<string, unknown>) => void) => void;
      removeEventListener: (ev: string, fn: (ev: Record<string, unknown>) => void) => void;
      dispatchEvent: (evObj?: Record<string, unknown>) => boolean;
      appendChild: (child: unknown) => unknown;
      removeChild: (child: unknown) => unknown;
      insertBefore: (child: unknown, ref?: unknown) => unknown;
      setAttribute: (k: string, v: string) => void;
      removeAttribute: (k: string) => void;
      getAttribute: (k: string) => string | null;
      [key: string]: unknown;
    }

    function readNodeText(node: unknown): string {
      if (!node || typeof node !== 'object') return '';
      const rec = node as { nodeType?: number; nodeValue?: string; childNodes?: unknown[] };
      if (rec.nodeType === 3) return rec.nodeValue ?? '';
      return Array.isArray(rec.childNodes) ? rec.childNodes.map(readNodeText).join('') : '';
    }

    function findElementsByTag(node: unknown, tag: string): TestNode[] {
      if (!node || typeof node !== 'object') return [];
      const el = node as TestNode;
      const matches: TestNode[] = el.tagName === tag.toUpperCase() ? [el] : [];
      if (Array.isArray(el.childNodes)) {
        for (const child of el.childNodes) {
          matches.push(...findElementsByTag(child, tag));
        }
      }
      return matches;
    }

    function mountWithMockDom(element: React.ReactElement) {
      const g = globalThis as unknown as Record<string, unknown>;
      const prev = {
        window: g.window,
        document: g.document,
        Node: g.Node,
        Element: g.Element,
        HTMLElement: g.HTMLElement,
        HTMLIFrameElement: g.HTMLIFrameElement,
        IS_REACT_ACT_ENVIRONMENT: g.IS_REACT_ACT_ENVIRONMENT,
      };

      class MockNode {}
      class MockElement extends MockNode {}
      class MockHTMLElement extends MockElement {}
      class MockHTMLIFrameElement extends MockHTMLElement {}

      const makeEl = (tag: string, docRef: unknown): TestNode => {
        const attrs: Record<string, string> = {};
        const children: unknown[] = [];
        const listeners: Record<string, Array<(ev: Record<string, unknown>) => void>> = {};
        const el: TestNode = {
          nodeType: 1,
          nodeName: tag.toUpperCase(),
          tagName: tag.toUpperCase(),
          ownerDocument: docRef,
          parentNode: null,
          parentElement: null,
          style: {},
          childNodes: children,
          attributes: attrs,
          __listeners: listeners,
          get firstChild() {
            return children[0] ?? null;
          },
          get textContent() {
            return readNodeText(el);
          },
          set textContent(val: unknown) {
            children.length = 0;
            const s = val === undefined || val === null ? '' : String(val);
            if (s !== '') {
              children.push({ nodeType: 3, nodeName: '#text', nodeValue: s });
            }
          },
          addEventListener: (ev, fn) => {
            if (!listeners[ev]) listeners[ev] = [];
            listeners[ev].push(fn);
          },
          removeEventListener: (ev, fn) => {
            if (listeners[ev]) listeners[ev] = listeners[ev].filter((h) => h !== fn);
          },
          dispatchEvent: (evObj = { type: 'click' }) => {
            const ev: Record<string, unknown> = { ...evObj, target: evObj.target ?? el };
            let stopped = false;
            ev.stopPropagation = () => {
              stopped = true;
            };
            let curr: TestNode | null = el;
            while (curr && !stopped) {
              ev.currentTarget = curr;
              for (const h of curr.__listeners[String(ev.type)] || []) {
                h(ev);
                if (stopped) break;
              }
              curr = curr.parentNode || curr.parentElement;
            }
            return true;
          },
          appendChild: (child) => {
            if (child && typeof child === 'object') {
              (child as TestNode).parentNode = el;
              (child as TestNode).parentElement = el;
            }
            children.push(child);
            return child;
          },
          removeChild: (child) => {
            const idx = children.indexOf(child);
            if (idx !== -1) children.splice(idx, 1);
            return child;
          },
          insertBefore: (child, ref) => {
            if (child && typeof child === 'object') {
              (child as TestNode).parentNode = el;
              (child as TestNode).parentElement = el;
            }
            const idx = ref ? children.indexOf(ref) : -1;
            if (idx === -1) children.push(child);
            else children.splice(idx, 0, child);
            return child;
          },
          setAttribute: (k, v) => {
            attrs[k] = String(v);
            if (k === 'disabled') el.disabled = true;
          },
          removeAttribute: (k) => {
            delete attrs[k];
            if (k === 'disabled') el.disabled = false;
          },
          getAttribute: (k) => (k in attrs ? attrs[k] : null),
        };
        return el;
      };

      const doc: Record<string, unknown> = {
        nodeType: 9,
        nodeName: '#document',
        defaultView: globalThis,
        activeElement: null,
        createElement: (tag: string) => makeEl(tag, doc),
        createElementNS: (_ns: string, tag: string) => makeEl(tag, doc),
        createTextNode: (text: string) => ({ nodeType: 3, nodeName: '#text', nodeValue: text }),
        addEventListener: () => {},
        removeEventListener: () => {},
      };

      g.Node = MockNode;
      g.Element = MockElement;
      g.HTMLElement = MockHTMLElement;
      g.HTMLIFrameElement = MockHTMLIFrameElement;
      g.window = globalThis;
      g.document = doc;
      g.IS_REACT_ACT_ENVIRONMENT = true;

      const container = makeEl('DIV', doc);
      const root = createRoot(container as unknown as HTMLElement);
      act(() => {
        root.render(element);
      });

      return {
        container,
        getText: () => readNodeText(container),
        getButtons: () => findElementsByTag(container, 'button'),
        unmount: () => {
          act(() => {
            root.unmount();
          });
          Object.assign(g, prev);
        },
      };
    }

    it('renders unsupported platform fallback cleanly and omits the Android channel row', () => {
      vi.mocked(notificationsLib.isNativeAndroid).mockReturnValue(false);
      vi.mocked(notificationsLib.isPushPluginAvailable).mockReturnValue(false);
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const markup = renderToStaticMarkup(<PushNotificationCard />);

      expect(markup).toContain('Web / Preview');
      expect(markup).toContain('Push notifications unavailable on this platform');
      expect(markup).toContain('Explore and My Activity continue to work normally.');
      expect(markup).toContain('Android Only');
      expect(markup).not.toContain('queueflow_alerts_v2');
      expect(markup).not.toContain('Notification Channel:');
    });

    it('distinguishes missing native plugin on Android from permission denial and omits channel row', () => {
      vi.mocked(notificationsLib.isNativeAndroid).mockReturnValue(true);
      vi.mocked(notificationsLib.isPushPluginAvailable).mockReturnValue(false);
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const markup = renderToStaticMarkup(<PushNotificationCard />);

      expect(markup).toContain('Plugin Unavailable');
      expect(markup).toContain('Native push plugin unavailable');
      expect(markup).toContain('Explore and live queue tracking in My Activity continue to work normally.');
      expect(markup).not.toContain('Denied');
      expect(markup).not.toContain('queueflow_alerts_v2');
    });

    it('updates to Denied state on mount with Android Settings instructions and disables repeat prompt clicks', async () => {
      vi.mocked(notificationsLib.checkPushPermissionStatus).mockResolvedValue('denied');
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const mounted = mountWithMockDom(
        <>
          <PushNotificationCard />
          <NotificationPreferencesCard />
        </>
      );

      try {
        await act(async () => {
          await Promise.resolve();
        });

        const text = mounted.getText();
        expect(text).toContain('Denied');
        expect(text).toContain('Notifications blocked in Android settings');
        expect(text).toContain('Android Settings -> Apps -> QueueFlow -> Notifications');
        expect(text).toContain('Live queue tracking in My Activity continues to work normally.');
        expect(text).toContain('Notifications blocked by system settings');

        const blockedButton = mounted
          .getButtons()
          .find((btn) => readNodeText(btn).includes('Blocked in Android Settings'));
        expect(blockedButton).toBeDefined();
        expect(blockedButton?.disabled).toBe(true);
      } finally {
        mounted.unmount();
      }
    });

    it('synchronizes PushNotificationCard and NotificationPreferencesCard immediately on permission denial and activation', async () => {
      vi.mocked(notificationsLib.checkPushPermissionStatus).mockResolvedValue('prompt');
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      // 1. User clicks Enable Notifications and denies OS dialog
      vi.mocked(notificationsLib.requestAndRegisterPushNotifications).mockImplementationOnce(async () => {
        emitMockPushSnapshot({
          isAndroid: true,
          isPluginAvailable: true,
          permission: 'denied',
          isRegistered: false,
          tokenHash: null,
        });
        return {
          isSupported: true,
          permission: 'denied',
          channelCreated: false,
          isRegistered: false,
          error: 'Push notification permission was denied.',
        };
      });

      const mounted = mountWithMockDom(
        <NavigationProvider initialTab="profile">
          <ProfileScreen />
        </NavigationProvider>
      );

      try {
        await act(async () => {
          await Promise.resolve();
        });

        expect(mounted.getText()).toContain('Not Requested');
        expect(mounted.getText()).toContain('Device delivery currently inactive');

        const enableBtn = mounted
          .getButtons()
          .find((btn) => readNodeText(btn).includes('Enable Notifications'));
        expect(enableBtn).toBeDefined();

        await act(async () => {
          enableBtn!.dispatchEvent({ type: 'click', bubbles: true, cancelable: true });
          await Promise.resolve();
        });

        // Both cards updated live without remounting ProfileScreen
        const afterDenialText = mounted.getText();
        expect(afterDenialText).toContain('Denied');
        expect(afterDenialText).toContain('Blocked in Android Settings');
        expect(afterDenialText).toContain('Notifications blocked by system settings');

        // 2. When push state later transitions to granted + registered, preferences banner disappears live
        await act(async () => {
          emitMockPushSnapshot({
            isAndroid: true,
            isPluginAvailable: true,
            permission: 'granted',
            isRegistered: true,
            tokenHash: 'synced_hash_987654321',
          });
        });

        const afterGrantText = mounted.getText();
        expect(afterGrantText).toContain('Active');
        expect(afterGrantText).not.toContain('Notifications blocked by system settings');
        expect(afterGrantText).not.toContain('Device delivery currently inactive');
      } finally {
        mounted.unmount();
      }
    });

    it('never leaves Permission readout blank on unexpected error or auth-required states', async () => {
      vi.mocked(notificationsLib.checkPushPermissionStatus).mockRejectedValueOnce(new Error('IPC failure'));
      vi.mocked(notificationsLib.getRegisteredTokenHash).mockReturnValue(null);

      const mounted = mountWithMockDom(<PushNotificationCard />);
      try {
        await act(async () => {
          await Promise.resolve();
        });

        const text = mounted.getText();
        expect(text).toContain('Unavailable / Error');
        expect(text).toContain('IPC failure');

        await act(async () => {
          emitMockPushSnapshot({
            isAndroid: true,
            isPluginAvailable: true,
            permission: 'auth-required',
            isRegistered: false,
            tokenHash: null,
          });
        });

        expect(mounted.getText()).toContain('Sign-In Required');
      } finally {
        mounted.unmount();
      }
    });
  });
});
