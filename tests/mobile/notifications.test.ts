import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isNativeAndroid,
  setupAndroidNotificationChannel,
  checkPushPermissionStatus,
  parseNotificationData,
  requestAndRegisterPushNotifications,
  unregisterPushNotifications,
  initPushIfGranted,
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
} from '../../mobile/src/lib/notifications';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { trpc } from '../../mobile/src/lib/api';

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(),
    getPlatform: vi.fn(),
  },
}));

vi.mock('@capacitor/push-notifications', () => {
  type ListenerCallback = (...args: unknown[]) => void;
  const listeners: Record<string, ListenerCallback[]> = {};
  return {
    PushNotifications: {
      checkPermissions: vi.fn(),
      requestPermissions: vi.fn(),
      createChannel: vi.fn(),
      register: vi.fn(),
      unregister: vi.fn(),
      removeAllListeners: vi.fn().mockImplementation(() => {
        for (const k of Object.keys(listeners)) {
          delete listeners[k];
        }
        return Promise.resolve();
      }),
      addListener: vi.fn().mockImplementation((event: string, callback: ListenerCallback) => {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(callback);
        return Promise.resolve({ remove: vi.fn() });
      }),
      // Helper to trigger mocked listeners in tests
      __triggerListener: (event: string, payload: unknown) => {
        if (listeners[event]) {
          listeners[event].forEach((fn) => fn(payload));
        }
      },
    },
  };
});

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

describe('Mobile Push Notifications Module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
  });

  describe('isNativeAndroid', () => {
    it('returns true when running in native Android environment', () => {
      expect(isNativeAndroid()).toBe(true);
    });

    it('returns false when running on web or other platforms', () => {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      expect(isNativeAndroid()).toBe(false);

      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
      vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
      expect(isNativeAndroid()).toBe(false);
    });
  });

  describe('setupAndroidNotificationChannel', () => {
    it('creates dedicated queueflow_alerts high importance channel on Android', async () => {
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();

      const created = await setupAndroidNotificationChannel();
      expect(created).toBe(true);
      expect(PushNotifications.createChannel).toHaveBeenCalledWith({
        id: QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
        name: 'QueueFlow Alerts',
        description: 'Real-time queue proximity alerts and host announcements',
        importance: 4,
        visibility: 1,
        sound: 'default',
        vibration: true,
        lights: true,
      });
    });

    it('gracefully skips channel creation when not running on native Android', async () => {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      const created = await setupAndroidNotificationChannel();
      expect(created).toBe(false);
      expect(PushNotifications.createChannel).not.toHaveBeenCalled();
    });
  });

  describe('checkPushPermissionStatus', () => {
    it('returns permission status on native Android', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({
        receive: 'granted',
      });

      const status = await checkPushPermissionStatus();
      expect(status).toBe('granted');
    });

    it('returns "unsupported" on non-native platform', async () => {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      const status = await checkPushPermissionStatus();
      expect(status).toBe('unsupported');
    });
  });

  describe('parseNotificationData', () => {
    it('extracts eventId, ticketId, type and relative url safely', () => {
      const data = parseNotificationData({
        title: 'Alert',
        body: 'Your turn',
        id: '1',
        data: {
          eventId: 'evt_123',
          ticketId: 'tkt_456',
          type: 'CALLED',
          url: '/ticket/evt_123/tkt_456',
        },
      });

      expect(data).toEqual({
        eventId: 'evt_123',
        ticketId: 'tkt_456',
        type: 'CALLED',
        url: '/ticket/evt_123/tkt_456',
      });
    });

    it('rejects external or protocol-relative urls to prevent open redirect', () => {
      const data = parseNotificationData({
        title: 'Alert',
        body: 'Malicious link',
        id: '2',
        data: {
          url: 'https://evil.com/phish',
        },
      });

      expect(data.url).toBeUndefined();

      const data2 = parseNotificationData({
        title: 'Alert',
        body: 'Protocol relative link',
        id: '3',
        data: {
          url: '//evil.com/phish',
        },
      });

      expect(data2.url).toBeUndefined();
    });
  });

  describe('requestAndRegisterPushNotifications lifecycle', () => {
    it('requests permission if not already granted and registers with backend on token', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({
        receive: 'prompt',
      });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValueOnce({
        receive: 'granted',
      });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'mock_token_hash_789',
      });

      const onTokenRegistered = vi.fn();
      const status = await requestAndRegisterPushNotifications({
        onTokenRegistered,
      });

      expect(status.isRegistered).toBe(true);
      expect(PushNotifications.createChannel).toHaveBeenCalled();
      expect(PushNotifications.register).toHaveBeenCalled();

      // Trigger the mocked registration listener callback
      const mockFCMToken = 'mock_fcm_token_abcdef123456';
      (
        PushNotifications as unknown as {
          __triggerListener: (event: string, payload: unknown) => void;
        }
      ).__triggerListener('registration', {
        value: mockFCMToken,
      });

      // Verify backend registration mutation was executed with platform 'android'
      await vi.waitFor(() => {
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledWith({
          token: mockFCMToken,
          platform: 'android',
          categories: undefined,
        });
        expect(onTokenRegistered).toHaveBeenCalledWith('mock_token_hash_789');
      });
    });

    it('handles denied permission without invoking register or backend', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({
        receive: 'prompt',
      });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValueOnce({
        receive: 'denied',
      });

      const status = await requestAndRegisterPushNotifications();
      expect(status.isRegistered).toBe(false);
      expect(status.permission).toBe('denied');
      expect(PushNotifications.register).not.toHaveBeenCalled();
    });

    it('unregisters device from backend and removes listeners on cleanup without global purge', async () => {
      vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({
        success: true,
      });

      const unregStatus = await unregisterPushNotifications();
      expect(unregStatus.success).toBe(true);
      expect(PushNotifications.removeAllListeners).not.toHaveBeenCalled();
    });

    it('attaches scoped registration listeners only once across repeated calls', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({
        receive: 'granted',
      });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();

      await unregisterPushNotifications();
      vi.mocked(PushNotifications.addListener).mockClear();

      await requestAndRegisterPushNotifications();
      const initialListenerCount = vi.mocked(PushNotifications.addListener).mock.calls.length;
      // Scoped FCM registration attaches 2 listeners: registration and registrationError (action/received owned solely by Coordinator)
      expect(initialListenerCount).toBe(2);
      expect(PushNotifications.removeAllListeners).not.toHaveBeenCalled();

      // Second call while already attached
      await requestAndRegisterPushNotifications();
      expect(vi.mocked(PushNotifications.addListener).mock.calls.length).toBe(initialListenerCount);
    });

    it('initPushIfGranted attaches listeners and processes action when permission is already granted', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({
        receive: 'granted',
      });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();

      await unregisterPushNotifications();
      vi.mocked(PushNotifications.addListener).mockClear();

      const onAction = vi.fn();
      const initialized = await initPushIfGranted({
        onNotificationActionPerformed: onAction,
      });

      expect(initialized).toBe(true);
      expect(PushNotifications.createChannel).toHaveBeenCalled();
      // Scoped listeners: registration, registrationError, and the requested action listener
      expect(vi.mocked(PushNotifications.addListener).mock.calls.length).toBe(3);

      // Simulate a notification tap action delivered by native layer
      (
        PushNotifications as unknown as {
          __triggerListener: (event: string, payload: unknown) => void;
        }
      ).__triggerListener('pushNotificationActionPerformed', {
        actionId: 'tap',
        notification: {
          title: 'Queue Ready',
          body: 'Your ticket is called',
          id: 'msg_123',
          data: {
            eventId: 'evt_alpha',
            ticketId: 'tkt_beta',
            url: '/ticket/evt_alpha/tkt_beta',
          },
        },
      });

      expect(onAction).toHaveBeenCalledWith({
        actionId: 'tap',
        title: 'Queue Ready',
        body: 'Your ticket is called',
        data: {
          eventId: 'evt_alpha',
          ticketId: 'tkt_beta',
          url: '/ticket/evt_alpha/tkt_beta',
        },
        targetInternalUrl: '/ticket/evt_alpha/tkt_beta',
      });
    });

    it('initPushIfGranted returns false and skips listener attachment when permission is not granted', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({
        receive: 'prompt',
      });

      await unregisterPushNotifications();
      vi.mocked(PushNotifications.addListener).mockClear();

      const initialized = await initPushIfGranted();
      expect(initialized).toBe(false);
      expect(PushNotifications.addListener).not.toHaveBeenCalled();
    });
  });
});
