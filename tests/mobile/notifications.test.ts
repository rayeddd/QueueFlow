import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isNativeAndroid,
  isPushPluginAvailable,
  setupAndroidNotificationChannel,
  checkPushPermissionStatus,
  parseNotificationData,
  addPushNotificationActionListener,
  addPushNotificationReceivedListener,
  requestAndRegisterPushNotifications,
  unregisterPushNotifications,
  cancelPushRegistration,
  resetPushRegistrationState,
  getRegisteredDeviceToken,
  getRegisteredTokenHash,
  initPushIfGranted,
  subscribeToPushState,
  getPushRuntimeSnapshot,
  sanitizePushErrorMessage,
  restorePushRegistrationIfGranted,
  handleAuthIdentityTransition,
  handlePermissionRevoked,
  flushPendingPushCleanups,
  getPendingPushCleanups,
  getPersistedPushMeta,
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
} from '../../mobile/src/lib/notifications';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { trpc } from '../../mobile/src/lib/api';

let mockCurrentUid: string | null = 'test_attendee_uid_123';

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: vi.fn(() => ({
    app: {},
    auth: {
      currentUser: mockCurrentUid ? { uid: mockCurrentUid } : null,
    },
    firestore: {},
    isConfigured: true,
  })),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(),
    getPlatform: vi.fn(),
    isPluginAvailable: vi.fn().mockReturnValue(true),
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
        return Promise.resolve({
          remove: vi.fn().mockImplementation(() => {
            const idx = listeners[event]?.indexOf(callback);
            if (idx !== undefined && idx !== -1) {
              listeners[event]?.splice(idx, 1);
            }
            return Promise.resolve();
          }),
        });
      }),
      // Helper to trigger mocked listeners in tests
      __triggerListener: (event: string, payload: unknown) => {
        if (listeners[event]) {
          [...listeners[event]].forEach((fn) => fn(payload));
        }
      },
      __clearListeners: () => {
        for (const k of Object.keys(listeners)) {
          delete listeners[k];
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
    resetPushRegistrationState();
    mockCurrentUid = 'test_attendee_uid_123';
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
    (PushNotifications as unknown as { __clearListeners: () => void }).__clearListeners();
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
    it('creates dedicated queueflow_alerts_v2 high importance channel with system default sound on Android', async () => {
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();

      expect(QUEUEFLOW_NOTIFICATION_CHANNEL_ID).toBe('queueflow_alerts_v2');

      const created = await setupAndroidNotificationChannel();
      expect(created).toBe(true);
      expect(PushNotifications.createChannel).toHaveBeenCalledWith({
        id: 'queueflow_alerts_v2',
        name: 'QueueFlow Alerts',
        description: 'Real-time queue proximity alerts and host announcements',
        importance: 4,
        visibility: 1,
        vibration: true,
        lights: true,
      });

      // Confirm no nonexistent custom sound resource is configured so Android applies system default sound
      const channelCall = vi.mocked(PushNotifications.createChannel).mock.calls[0][0];
      expect(channelCall.sound).toBeUndefined();
      expect(channelCall.importance).toBe(4);
      expect(channelCall.vibration).toBe(true);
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

  describe('requestAndRegisterPushNotifications lifecycle (Stage 3D.2 Hardened)', () => {
    it('native registration invocation alone does not mark the device registered (remains pending until token and mutation succeed)', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'mock_hash_111',
      });

      const onTokenRegistered = vi.fn();
      // Start registration
      const regPromise = requestAndRegisterPushNotifications({
        onTokenRegistered,
        timeoutMs: 500,
      });

      // Before listener callback has fired, initial token hash is null
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();

      // Wait until native listener attached and register() called
      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      // Now trigger the native registration event
      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'fcm_token_test_111' });

      const status = await regPromise;
      expect(status.isRegistered).toBe(true);
      expect(status.registeredTokenHash).toBe('mock_hash_111');
      expect(getRegisteredTokenHash()).toBe('mock_hash_111');
      expect(getRegisteredDeviceToken()).toBe('fcm_token_test_111');
      expect(onTokenRegistered).toHaveBeenCalledWith('mock_hash_111');
      expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledWith({
        token: 'fcm_token_test_111',
        platform: 'android',
        categories: undefined,
        expectedUid: 'test_attendee_uid_123',
        previousToken: undefined,
      });
    });

    it('native registration error leaves device inactive and reports error', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      const onError = vi.fn();
      const regPromise = requestAndRegisterPushNotifications({
        onError,
        timeoutMs: 500,
      });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      // Simulate native layer reporting SERVICE_NOT_AVAILABLE
      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registrationError', { error: 'SERVICE_NOT_AVAILABLE' });

      const status = await regPromise;
      expect(status.isRegistered).toBe(false);
      expect(status.error).toBe('SERVICE_NOT_AVAILABLE');
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();
      expect(onError).toHaveBeenCalledWith('SERVICE_NOT_AVAILABLE');
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();
    });

    it('timeout waiting for FCM token leaves device inactive and reports timeout error', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      const onError = vi.fn();
      // Use 20ms timeout for deterministic test execution
      const status = await requestAndRegisterPushNotifications({
        onError,
        timeoutMs: 20,
      });

      expect(status.isRegistered).toBe(false);
      expect(status.error).toContain('timed out waiting for FCM token');
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();
      expect(onError).toHaveBeenCalled();
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();
    });

    it('backend mutation failure leaves device inactive and reports error', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      vi.mocked(trpc.notifications.registerDevice.mutate).mockRejectedValueOnce(
        new Error('Network connection refused')
      );

      const onError = vi.fn();
      const regPromise = requestAndRegisterPushNotifications({
        onError,
        timeoutMs: 500,
      });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'fcm_token_fail_backend' });

      const status = await regPromise;
      expect(status.isRegistered).toBe(false);
      expect(status.error).toBe('Network connection refused');
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();
      expect(onError).toHaveBeenCalledWith('Network connection refused');
    });

    it('identity change before backend mutation aborts and leaves device inactive', async () => {
      mockCurrentUid = 'initial_user_uid';
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      const onError = vi.fn();
      const regPromise = requestAndRegisterPushNotifications({
        expectedUid: 'initial_user_uid',
        onError,
        timeoutMs: 500,
      });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      // User switched account to different UID before native token arrived!
      mockCurrentUid = 'switched_user_uid';

      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'fcm_token_switched_account' });

      const status = await regPromise;
      expect(status.isRegistered).toBe(false);
      expect(status.error).toContain('Authentication identity changed');
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();
      // Backend mutation was never called with the mismatched identity!
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();
    });

    it('duplicate concurrent registration attempts return the same in-flight promise and do not duplicate mutations', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();

      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'mock_single_hash',
      });

      // Call 1
      const promise1 = requestAndRegisterPushNotifications({ timeoutMs: 500 });
      // Call 2 concurrently
      const promise2 = requestAndRegisterPushNotifications({ timeoutMs: 500 });

      expect(promise1).toBe(promise2);

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      // Trigger token
      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'concurrent_fcm_token' });

      const [res1, res2] = await Promise.all([promise1, promise2]);
      expect(res1.isRegistered).toBe(true);
      expect(res2.isRegistered).toBe(true);
      // Mutate called exactly once
      expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(1);
    });

    it('late token callback after cancellation cannot update state', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();

      requestAndRegisterPushNotifications({ timeoutMs: 500 });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      // User navigated away or unmounted component
      cancelPushRegistration();

      // Late token arrives
      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'late_fcm_token' });

      // State remains null
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getRegisteredDeviceToken()).toBeNull();
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();
    });

    it('handles denied permission without invoking register or backend', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValueOnce({ receive: 'denied' });

      const status = await requestAndRegisterPushNotifications();
      expect(status.isRegistered).toBe(false);
      expect(status.permission).toBe('denied');
      expect(PushNotifications.register).not.toHaveBeenCalled();
    });
  });

  describe('unregisterPushNotifications lifecycle (Stage 3D.2 Hardened)', () => {
    it('successful backend unregistration mutation reports success and cleans up local token state', async () => {
      // First register a device
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'token_to_unregister_hash',
      });

      const regPromise = requestAndRegisterPushNotifications({ timeoutMs: 500 });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'token_to_unregister_123' });
      await regPromise;

      expect(getRegisteredDeviceToken()).toBe('token_to_unregister_123');

      // Now unregister
      vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({
        success: true,
      });

      const unregStatus = await unregisterPushNotifications();
      expect(unregStatus.success).toBe(true);
      expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenCalledWith({
        token: 'token_to_unregister_123',
        expectedUid: 'test_attendee_uid_123',
      });
      expect(getRegisteredDeviceToken()).toBeNull();
      expect(getRegisteredTokenHash()).toBeNull();
      expect(PushNotifications.removeAllListeners).not.toHaveBeenCalled();
    });

    it('backend rejection propagates failure and preserves local token reference for retry', async () => {
      // Register a device first
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'preserve_token_hash',
      });

      const regPromise = requestAndRegisterPushNotifications({ timeoutMs: 500 });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'preserve_token_123' });
      await regPromise;

      // Backend unregistration fails
      vi.mocked(trpc.notifications.unregisterDevice.mutate).mockRejectedValueOnce(
        new Error('Server internal error')
      );

      const unregStatus = await unregisterPushNotifications();
      expect(unregStatus.success).toBe(false);
      expect(unregStatus.error).toBe('Server internal error');
      // Crucial: token references are preserved so retry is possible
      expect(getRegisteredDeviceToken()).toBe('preserve_token_123');
      expect(getRegisteredTokenHash()).toBe('preserve_token_hash');
    });

    it('identity mismatch prevents unregistration and preserves token', async () => {
      // Register a device first
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'mismatch_token_hash',
      });

      const regPromise = requestAndRegisterPushNotifications({ timeoutMs: 500 });

      await vi.waitFor(() => {
        expect(PushNotifications.register).toHaveBeenCalled();
      });

      (PushNotifications as unknown as { __triggerListener: (event: string, payload: unknown) => void })
        .__triggerListener('registration', { value: 'mismatch_token_123' });
      await regPromise;

      // User switched account
      mockCurrentUid = 'different_user_uid';

      const unregStatus = await unregisterPushNotifications({
        expectedUid: 'test_attendee_uid_123',
      });

      expect(unregStatus.success).toBe(false);
      expect(unregStatus.error).toContain('active identity does not match expected identity');
      expect(getRegisteredDeviceToken()).toBe('mismatch_token_123');
      expect(trpc.notifications.unregisterDevice.mutate).not.toHaveBeenCalled();
    });

    it('unregistration without prior token succeeds idempotently', async () => {
      const res = await unregisterPushNotifications();
      expect(res.success).toBe(true);
      expect(trpc.notifications.unregisterDevice.mutate).not.toHaveBeenCalled();
    });
  });

  describe('initPushIfGranted', () => {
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

  describe('Stage 3E.13B.6B — Notification Fallbacks, Plugin Availability & State Sync', () => {
    it('isPushPluginAvailable reflects Capacitor.isPluginAvailable on native Android and fails safely on error', () => {
      expect(isPushPluginAvailable()).toBe(true);

      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(false);
      expect(isPushPluginAvailable()).toBe(false);

      vi.mocked(Capacitor.isPluginAvailable).mockImplementation(() => {
        throw new Error('bridge error');
      });
      expect(isPushPluginAvailable()).toBe(false);

      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      expect(isPushPluginAvailable()).toBe(false);
    });

    it('returns safe fallback values without invoking PushNotifications methods when plugin is unavailable', async () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(false);

      expect(await setupAndroidNotificationChannel()).toBe(false);
      expect(await checkPushPermissionStatus()).toBe('plugin-unavailable');
      expect(await addPushNotificationActionListener(vi.fn())).toBeNull();
      expect(await addPushNotificationReceivedListener(vi.fn())).toBeNull();
      expect(await initPushIfGranted()).toBe(false);

      const regResult = await requestAndRegisterPushNotifications();
      expect(regResult).toEqual({
        isSupported: false,
        permission: 'plugin-unavailable',
        channelCreated: false,
        isRegistered: false,
        error: 'Push notification plugin is unavailable on this device build.',
      });

      expect(PushNotifications.createChannel).not.toHaveBeenCalled();
      expect(PushNotifications.checkPermissions).not.toHaveBeenCalled();
      expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      expect(PushNotifications.addListener).not.toHaveBeenCalled();
      expect(PushNotifications.register).not.toHaveBeenCalled();
    });

    it('catches native checkPermissions exceptions cleanly without unhandled rejections', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockRejectedValueOnce(
        new Error('PushNotifications plugin is not implemented')
      );
      expect(await checkPushPermissionStatus()).toBe('plugin-unavailable');

      vi.mocked(PushNotifications.checkPermissions).mockRejectedValueOnce(
        new Error('Binder transaction failed')
      );
      expect(await checkPushPermissionStatus()).toBe('error');
    });

    it('classifies missing authentication as auth-required rather than unsupported platform', async () => {
      mockCurrentUid = null;
      const res = await requestAndRegisterPushNotifications();
      expect(res.isSupported).toBe(true);
      expect(res.permission).toBe('auth-required');
      expect(res.isRegistered).toBe(false);
      expect(getPushRuntimeSnapshot().permission).toBe('auth-required');
    });

    it('broadcasts push state changes across permission denial, registration, and unregistration', async () => {
      const updates: Array<{ permission: string; isRegistered: boolean }> = [];
      const unsubscribe = subscribeToPushState((snapshot) => {
        updates.push({ permission: snapshot.permission, isRegistered: snapshot.isRegistered });
      });

      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'prompt' });
      vi.mocked(PushNotifications.requestPermissions).mockResolvedValueOnce({ receive: 'denied' });
      const deniedRes = await requestAndRegisterPushNotifications();
      expect(deniedRes.permission).toBe('denied');
      expect(deniedRes.isRegistered).toBe(false);

      // Next grant & complete backend registration
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValueOnce({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValueOnce();
      vi.mocked(PushNotifications.register).mockResolvedValueOnce();
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'hash_sync_123',
      });

      const regPromise = requestAndRegisterPushNotifications();
      await new Promise((r) => setTimeout(r, 10));
      (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
        'registration',
        { value: 'fcm_tok_sync' }
      );
      const grantedRes = await regPromise;
      expect(grantedRes.isRegistered).toBe(true);

      vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({ success: true });
      vi.mocked(PushNotifications.unregister).mockResolvedValueOnce();
      await unregisterPushNotifications();

      unsubscribe();

      expect(updates).toContainEqual({ permission: 'denied', isRegistered: false });
      expect(updates).toContainEqual({ permission: 'granted', isRegistered: true });
      expect(updates[updates.length - 1]).toEqual({ permission: 'granted', isRegistered: false });
    });

    it('sanitizes multiline stack traces and unimplemented plugin errors', () => {
      expect(sanitizePushErrorMessage(new Error('Plugin is not available on web'))).toBe(
        'Push notification plugin is unavailable on this device build.'
      );
      expect(
        sanitizePushErrorMessage(new Error('Error: internal\n    at Object.fn (/app/secret.ts:12:4)'), 'Fallback error')
      ).toBe('Fallback error');
      expect(sanitizePushErrorMessage(new Error('SERVICE_NOT_AVAILABLE'))).toBe('SERVICE_NOT_AVAILABLE');
    });
  });

  describe('Phase 6.8.1 AUD-01 — Reload Recovery, Token Refresh & Post-Reload Sign-Out', () => {
    function createStorageMock() {
      const store = new Map<string, string>();
      return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      };
    }

    function withMockStorage(fn: () => Promise<void>) {
      return async () => {
        const g = globalThis as unknown as { window?: { localStorage?: unknown } };
        const prevWindow = g.window;
        const storage = createStorageMock();
        g.window = { ...(prevWindow || {}), localStorage: storage };
        try {
          await fn();
        } finally {
          g.window = prevWindow;
        }
      };
    }

    it(
      'restores registration after simulated WebView reload without showing Active before backend confirms',
      withMockStorage(async () => {
        const hash1 = 'a'.repeat(64);
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(PushNotifications.createChannel).mockResolvedValue();
        vi.mocked(PushNotifications.register).mockResolvedValue();
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: hash1,
        });

        // 1. Initial opt-in registration
        const firstReg = requestAndRegisterPushNotifications({ timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
        (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
          'registration',
          { value: 'fcm_token_before_reload_123' }
        );
        expect((await firstReg).isRegistered).toBe(true);
        expect(getPersistedPushMeta()).toEqual({
          optedIn: true,
          uid: 'test_attendee_uid_123',
          tokenHash: hash1,
        });

        // 2. Simulate WebView reload: wipe in-memory JS variables ONLY (keep localStorage)
        resetPushRegistrationState({ clearPersisted: false });
        (PushNotifications as unknown as { __clearListeners: () => void }).__clearListeners();

        // Persisted metadata does NOT falsely mark UI Active before backend confirms
        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
        expect(getRegisteredTokenHash()).toBeNull();

        // 3. Startup restoration re-acquires FCM token without requesting permissions
        const hash2 = 'b'.repeat(64);
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: hash2,
        });
        const restorePromise = restorePushRegistrationIfGranted({ timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(2));
        expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();

        // Token rotated since previous session -> previousTokenHash is forwarded safely
        (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
          'registration',
          { value: 'fcm_token_rotated_after_reload_456' }
        );
        const restored = await restorePromise;
        expect(restored?.isRegistered).toBe(true);
        expect(getPushRuntimeSnapshot().isRegistered).toBe(true);
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenLastCalledWith({
          token: 'fcm_token_rotated_after_reload_456',
          platform: 'android',
          categories: undefined,
          expectedUid: 'test_attendee_uid_123',
          previousToken: undefined,
          previousTokenHash: hash1,
        });
      })
    );

    it(
      'unregisters device via persisted tokenHash on sign-out after reload and suppresses auto-restore afterward',
      withMockStorage(async () => {
        const persistedHash = 'c'.repeat(64);
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(PushNotifications.createChannel).mockResolvedValue();
        vi.mocked(PushNotifications.register).mockResolvedValue();
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: persistedHash,
        });

        const reg = requestAndRegisterPushNotifications({ timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
        (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
          'registration',
          { value: 'fcm_token_reload_signout_123' }
        );
        await reg;

        // Simulate reload (no raw FCM token in JS memory)
        resetPushRegistrationState({ clearPersisted: false });
        expect(getRegisteredDeviceToken()).toBeNull();

        // Sign out BEFORE native registration finishes
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({ success: true });
        vi.mocked(PushNotifications.unregister).mockResolvedValueOnce();
        const unreg = await unregisterPushNotifications({ expectedUid: 'test_attendee_uid_123' });

        expect(unreg.success).toBe(true);
        expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenCalledWith({
          tokenHash: persistedHash,
          expectedUid: 'test_attendee_uid_123',
        });
        expect(getPersistedPushMeta()?.optedIn).toBe(false);

        // Next startup does NOT auto-register after explicit disable/sign-out
        vi.mocked(PushNotifications.register).mockClear();
        const postSignoutRestore = await restorePushRegistrationIfGranted();
        expect(postSignoutRestore).toBeNull();
        expect(PushNotifications.register).not.toHaveBeenCalled();
      })
    );

    it(
      'handles failed backend restoration cleanly without claiming Active and allows retry',
      withMockStorage(async () => {
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(PushNotifications.createChannel).mockResolvedValue();
        vi.mocked(PushNotifications.register).mockResolvedValue();
        vi.mocked(trpc.notifications.registerDevice.mutate).mockRejectedValueOnce(
          new Error('Backend unavailable')
        );

        const failPromise = restorePushRegistrationIfGranted({ timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
        (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
          'registration',
          { value: 'fcm_token_retry_123' }
        );

        const failRes = await failPromise;
        expect(failRes?.isRegistered).toBe(false);
        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);

        // Retry succeeds
        const retryHash = 'd'.repeat(64);
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: retryHash,
        });
        const retryPromise = restorePushRegistrationIfGranted({ timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(2));
        (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
          'registration',
          { value: 'fcm_token_retry_123' }
        );

        const retryRes = await retryPromise;
        expect(retryRes?.isRegistered).toBe(true);
        expect(getPushRuntimeSnapshot().isRegistered).toBe(true);
      })
    );

    it('handleAuthIdentityTransition immediately invalidates active registration for previous UID', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();
      vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
        success: true,
        tokenHash: 'e'.repeat(64),
      });

      const regPromise = requestAndRegisterPushNotifications({ timeoutMs: 500 });
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
      (PushNotifications as unknown as { __triggerListener: (e: string, p: unknown) => void }).__triggerListener(
        'registration',
        { value: 'fcm_token_uid_switch' }
      );
      await regPromise;
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      // Account switches from test_attendee_uid_123 to usr_new_account
      mockCurrentUid = 'usr_new_account';
      handleAuthIdentityTransition('usr_new_account');
      expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
      expect(getRegisteredTokenHash()).toBeNull();
    });
  });

  describe('Phase 6.8.1.2 AUD-16 / AUD-17 / AUD-18 / AUD-19 Regressions', () => {
    function createStorageMock() {
      const store = new Map<string, string>();
      return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      };
    }

    function withMockStorage(fn: () => Promise<void>) {
      return async () => {
        const g = globalThis as unknown as { window?: { localStorage?: unknown } };
        const prevWindow = g.window;
        const storage = createStorageMock();
        g.window = { ...(prevWindow || {}), localStorage: storage };
        try {
          await fn();
        } finally {
          g.window = prevWindow;
        }
      };
    }

    function createDeferred<T>() {
      let resolve!: (value: T | PromiseLike<T>) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    function triggerRegistrationEvent(payload: unknown) {
      (
        PushNotifications as unknown as {
          __triggerListener: (e: string, p: unknown) => void;
        }
      ).__triggerListener('registration', payload);
    }

    it('AUD-16: unsolicited token refresh after account switch registers for current UID B, never captured UID A', async () => {
      mockCurrentUid = 'usr_A';
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();
      vi.mocked(trpc.notifications.registerDevice.mutate)
        .mockResolvedValueOnce({ success: true, tokenHash: 'a'.repeat(64) })
        .mockResolvedValueOnce({ success: true, tokenHash: 'b'.repeat(64) });

      // Listener first attached while usr_A is active
      const regA = restorePushRegistrationIfGranted({ expectedUid: 'usr_A', timeoutMs: 500 });
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
      triggerRegistrationEvent({ value: 'fcm_token_a_1' });
      expect((await regA)?.isRegistered).toBe(true);

      // Direct switch to usr_B while listener remains idempotently attached
      mockCurrentUid = 'usr_B';
      handleAuthIdentityTransition('usr_B');

      // Spontaneous native FCM token refresh (no pending explicit registration)
      triggerRegistrationEvent({ value: 'fcm_token_rotated_for_b' });

      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(2)
      );
      expect(trpc.notifications.registerDevice.mutate).toHaveBeenLastCalledWith({
        token: 'fcm_token_rotated_for_b',
        platform: 'android',
        categories: undefined,
        expectedUid: 'usr_B',
        previousToken: 'fcm_token_a_1',
      });
      expect(getRegisteredTokenHash()).toBe('b'.repeat(64));
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);
    });

    it('AUD-16: token refresh after multiple consecutive account switches (A -> B -> C -> D) uses D', async () => {
      mockCurrentUid = 'usr_A';
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();
      vi.mocked(trpc.notifications.registerDevice.mutate)
        .mockResolvedValueOnce({ success: true, tokenHash: '1'.repeat(64) })
        .mockResolvedValueOnce({ success: true, tokenHash: '4'.repeat(64) });

      const regA = restorePushRegistrationIfGranted({ expectedUid: 'usr_A', timeoutMs: 500 });
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
      triggerRegistrationEvent({ value: 'fcm_token_initial' });
      await regA;

      mockCurrentUid = 'usr_B';
      handleAuthIdentityTransition('usr_B');
      mockCurrentUid = 'usr_C';
      handleAuthIdentityTransition('usr_C');
      mockCurrentUid = 'usr_D';
      handleAuthIdentityTransition('usr_D');

      triggerRegistrationEvent({ value: 'fcm_token_after_chain' });

      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(2)
      );
      expect(trpc.notifications.registerDevice.mutate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          token: 'fcm_token_after_chain',
          expectedUid: 'usr_D',
        })
      );
      expect(getRegisteredTokenHash()).toBe('4'.repeat(64));
    });

    it('AUD-16: delayed callback for A after identity switch to B never mutates or registers against A', async () => {
      mockCurrentUid = 'usr_A';
      const permGate = createDeferred<{ receive: 'granted' }>();
      vi.mocked(PushNotifications.checkPermissions).mockReturnValueOnce(permGate.promise);
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();

      const regA = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });

      // Identity switches before checkPermissions even settles
      mockCurrentUid = 'usr_B';
      handleAuthIdentityTransition('usr_B');
      permGate.resolve({ receive: 'granted' });

      const resA = await regA;
      expect(resA.isRegistered).toBe(false);
      expect(trpc.notifications.registerDevice.mutate).not.toHaveBeenCalled();
      expect(getRegisteredTokenHash()).toBeNull();
    });

    it('AUD-17: B never reuses A in-flight promise; A late rejection after B succeeds cannot clear B state', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();

      const deferredMutateA = createDeferred<{ success: boolean; tokenHash: string }>();
      const deferredMutateB = createDeferred<{ success: boolean; tokenHash: string }>();
      vi.mocked(trpc.notifications.registerDevice.mutate)
        .mockReturnValueOnce(deferredMutateA.promise)
        .mockReturnValueOnce(deferredMutateB.promise);

      // 1. Start registration for A and trigger A's token so A's backend mutation is in flight
      mockCurrentUid = 'usr_A';
      const regA = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
      triggerRegistrationEvent({ value: 'fcm_tok_shared' });
      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(1)
      );

      // 2. Auth changes to B BEFORE A's mutation settles; B requests registration
      mockCurrentUid = 'usr_B';
      handleAuthIdentityTransition('usr_B');
      const regB = requestAndRegisterPushNotifications({ expectedUid: 'usr_B', timeoutMs: 500 });

      // Must NOT return A's promise; A must already be resolved as cancelled/aborted
      expect(regB).not.toBe(regA);
      const settledA = await regA;
      expect(settledA.isRegistered).toBe(false);

      // Complete B's registration
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(2));
      triggerRegistrationEvent({ value: 'fcm_tok_shared' });
      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(2)
      );

      const hashB = 'b'.repeat(64);
      deferredMutateB.resolve({ success: true, tokenHash: hashB });
      const settledB = await regB;
      expect(settledB.isRegistered).toBe(true);
      expect(getRegisteredTokenHash()).toBe(hashB);
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);

      // 3. Now A's stale in-flight mutation REJECTS late! B's state MUST remain untouched
      deferredMutateA.reject(new Error('Late network failure from A'));
      await Promise.resolve();
      await Promise.resolve();

      expect(getRegisteredTokenHash()).toBe(hashB);
      expect(getRegisteredDeviceToken()).toBe('fcm_tok_shared');
      expect(getPushRuntimeSnapshot().isRegistered).toBe(true);
    });

    it('AUD-17: A stale mutation resolving late after B starts cannot overwrite B UID or tokenHash', async () => {
      vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
      vi.mocked(PushNotifications.createChannel).mockResolvedValue();
      vi.mocked(PushNotifications.register).mockResolvedValue();

      const deferredMutateA = createDeferred<{ success: boolean; tokenHash: string }>();
      const deferredMutateB = createDeferred<{ success: boolean; tokenHash: string }>();
      vi.mocked(trpc.notifications.registerDevice.mutate)
        .mockReturnValueOnce(deferredMutateA.promise)
        .mockReturnValueOnce(deferredMutateB.promise);

      mockCurrentUid = 'usr_A';
      const regA = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });
      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
      triggerRegistrationEvent({ value: 'fcm_tok_a' });
      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(1)
      );

      mockCurrentUid = 'usr_B';
      handleAuthIdentityTransition('usr_B');
      const regB = requestAndRegisterPushNotifications({ expectedUid: 'usr_B', timeoutMs: 500 });
      await regA;

      // Resolve A late BEFORE B finishes
      deferredMutateA.resolve({ success: true, tokenHash: 'a'.repeat(64) });
      await Promise.resolve();
      await Promise.resolve();

      // A's stale result must NEVER mark the device registered or store A's hash
      expect(getRegisteredTokenHash()).toBeNull();
      expect(getPushRuntimeSnapshot().isRegistered).toBe(false);

      await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(2));
      triggerRegistrationEvent({ value: 'fcm_tok_b' });
      await vi.waitFor(() =>
        expect(trpc.notifications.registerDevice.mutate).toHaveBeenCalledTimes(2)
      );
      deferredMutateB.resolve({ success: true, tokenHash: 'b'.repeat(64) });
      await regB;
      expect(getRegisteredTokenHash()).toBe('b'.repeat(64));
    });

    it(
      'AUD-18/AUD-19: failed sign-out cleanup queues hash-only retry without storing raw FCM token and retries only when original UID re-authenticates',
      withMockStorage(async () => {
        const hashA = 'a'.repeat(64);
        mockCurrentUid = 'usr_A';
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(PushNotifications.createChannel).mockResolvedValue();
        vi.mocked(PushNotifications.register).mockResolvedValue();
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: hashA,
        });

        const regA = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
        triggerRegistrationEvent({ value: 'raw_secret_fcm_token_xyz' });
        await regA;

        // Offline sign-out attempt: backend unregister fails
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockRejectedValueOnce(
          new Error('Offline')
        );
        const failUnreg = await unregisterPushNotifications({ expectedUid: 'usr_A' });
        expect(failUnreg.success).toBe(false);

        // Sign-out completes into anonymous guest / account B -> local active state invalidated
        mockCurrentUid = 'usr_B';
        handleAuthIdentityTransition('usr_B');
        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
        expect(getRegisteredTokenHash()).toBeNull();

        // Pending cleanup exists with hash only; NEVER stores raw FCM token
        expect(getPendingPushCleanups()).toEqual([{ uid: 'usr_A', tokenHash: hashA }]);
        const rawStorageJson = JSON.stringify(getPersistedPushMeta());
        expect(rawStorageJson).not.toContain('raw_secret_fcm_token_xyz');

        // Account B cannot trigger cleanup for Account A
        const flushAsB = await flushPendingPushCleanups('usr_B');
        expect(flushAsB).toEqual({ attempted: 0, succeeded: 0, failed: 0 });
        expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenCalledTimes(1);

        // Original identity usr_A re-authenticates back online -> retry succeeds and clears queue
        mockCurrentUid = 'usr_A';
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({ success: true });
        const flushAsA = await flushPendingPushCleanups('usr_A');
        expect(flushAsA).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
        expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenLastCalledWith({
          tokenHash: hashA,
          expectedUid: 'usr_A',
        });
        expect(getPendingPushCleanups()).toEqual([]);
      })
    );

    it(
      'AUD-19: permission revocation while authenticated invalidates local state and unregisters without prompting; offline failure queues safe retry',
      withMockStorage(async () => {
        const hashA = 'f'.repeat(64);
        mockCurrentUid = 'usr_A';
        vi.mocked(PushNotifications.checkPermissions).mockResolvedValue({ receive: 'granted' });
        vi.mocked(PushNotifications.createChannel).mockResolvedValue();
        vi.mocked(PushNotifications.register).mockResolvedValue();
        vi.mocked(PushNotifications.unregister).mockResolvedValue();
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: hashA,
        });

        const regA = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(1));
        triggerRegistrationEvent({ value: 'fcm_tok_revoke_online' });
        await regA;

        // 1. Online revocation
        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockResolvedValueOnce({ success: true });
        const resOnline = await handlePermissionRevoked('denied');
        expect(resOnline).toEqual({ attempted: true, unregistered: true, queuedRetry: false });
        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
        expect(getRegisteredDeviceToken()).toBeNull();
        expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
        expect(trpc.notifications.unregisterDevice.mutate).toHaveBeenCalledWith({
          token: 'fcm_tok_revoke_online',
          expectedUid: 'usr_A',
        });

        // 2. Re-enable, then revoke offline -> queues hash-only retry cleanly
        const hashA2 = 'e'.repeat(64);
        vi.mocked(trpc.notifications.registerDevice.mutate).mockResolvedValueOnce({
          success: true,
          tokenHash: hashA2,
        });
        const regA2 = requestAndRegisterPushNotifications({ expectedUid: 'usr_A', timeoutMs: 500 });
        await vi.waitFor(() => expect(PushNotifications.register).toHaveBeenCalledTimes(2));
        triggerRegistrationEvent({ value: 'fcm_tok_revoke_offline' });
        await regA2;

        vi.mocked(trpc.notifications.unregisterDevice.mutate).mockRejectedValueOnce(new Error('Offline'));
        const resOffline = await handlePermissionRevoked('denied');
        expect(resOffline).toEqual({ attempted: true, unregistered: false, queuedRetry: true });
        expect(getPushRuntimeSnapshot().isRegistered).toBe(false);
        expect(getRegisteredTokenHash()).toBeNull();
        expect(getPendingPushCleanups()).toEqual([{ uid: 'usr_A', tokenHash: hashA2 }]);
        expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
      })
    );
  });
});
