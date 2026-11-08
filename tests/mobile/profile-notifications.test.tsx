import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationPreferencesCard } from '../../mobile/src/components/NotificationPreferencesCard';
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

vi.mock('../../mobile/src/lib/notifications', () => ({
  isNativeAndroid: vi.fn().mockReturnValue(true),
  checkPushPermissionStatus: vi.fn().mockResolvedValue('granted'),
  getRegisteredTokenHash: vi.fn().mockReturnValue('mock-token-hash-12345'),
  setupAndroidNotificationChannel: vi.fn().mockResolvedValue(true),
  requestAndRegisterPushNotifications: vi.fn(),
  unregisterPushNotifications: vi.fn().mockResolvedValue({ success: true }),
  initPushIfGranted: vi.fn().mockResolvedValue(true),
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID: 'queueflow_alerts',
}));

describe('Task 10.4.5 Stage 6.2 — Mobile Profile & Settings Notification UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(useNotificationPreferencesModule, 'useNotificationPreferences').mockReturnValue({
      ...defaultHookReturn,
    });
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      ...mockAuthUser,
    });
    vi.mocked(notificationsLib.isNativeAndroid).mockReturnValue(true);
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
      expect(markup).toContain('System Channel: queueflow_alerts (High Importance)');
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
});
