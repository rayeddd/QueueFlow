import { Capacitor } from '@capacitor/core';
import {
  PushNotifications,
  type Channel,
  type Token,
  type RegistrationError,
  type PushNotificationSchema,
  type ActionPerformed,
  type PermissionStatus,
} from '@capacitor/push-notifications';
import { trpc } from './api';

export const QUEUEFLOW_NOTIFICATION_CHANNEL_ID = 'queueflow_alerts';

export interface PushNotificationPayloadData {
  eventId?: string;
  ticketId?: string;
  announcementId?: string;
  type?: 'CALLED' | 'NEXT' | 'CLOSER' | 'ANNOUNCEMENT' | string;
  url?: string;
}

export interface ParsedNotificationAction {
  actionId: string;
  title?: string;
  body?: string;
  data: PushNotificationPayloadData;
  targetInternalUrl?: string;
}

export interface PushRegistrationStatus {
  isSupported: boolean;
  permission: string;
  channelCreated: boolean;
  isRegistered: boolean;
  registeredTokenHash?: string;
  error?: string;
}

// In-memory token reference for unregistering; never persisted to localStorage
let currentDeviceToken: string | null = null;
let currentTokenHash: string | null = null;
let listenersAttached = false;

/**
 * Checks whether the current runtime environment is native Android.
 */
export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Ensures the dedicated QueueFlow high-importance notification channel is registered on Android.
 * Required for Android 8.0+ (API 26+) heads-up and background delivery.
 */
export async function setupAndroidNotificationChannel(): Promise<boolean> {
  if (!isNativeAndroid()) {
    return false;
  }

  try {
    const channel: Channel = {
      id: QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
      name: 'QueueFlow Alerts',
      description: 'Real-time queue proximity alerts and host announcements',
      importance: 4, // High importance (makes sound and displays as heads-up notification)
      visibility: 1, // Public visibility on lockscreen
      sound: 'default',
      vibration: true,
      lights: true,
    };

    await PushNotifications.createChannel(channel);
    return true;
  } catch (err) {
    console.warn('[QueueFlow Push] Channel creation failed or not supported:', err);
    return false;
  }
}

/**
 * Checks the current push notification permission status without prompting the user.
 */
export async function checkPushPermissionStatus(): Promise<PermissionStatus['receive'] | 'unsupported'> {
  if (!isNativeAndroid()) {
    return 'unsupported';
  }

  try {
    const status = await PushNotifications.checkPermissions();
    return status.receive;
  } catch (err) {
    console.warn('[QueueFlow Push] checkPermissions failed:', err);
    return 'unsupported';
  }
}

/**
 * Parses notification data payload safely, ensuring any routing target is strictly internal.
 */
export function parseNotificationData(
  rawNotification: PushNotificationSchema
): PushNotificationPayloadData {
  const data = (rawNotification.data || {}) as Record<string, unknown>;

  const parsed: PushNotificationPayloadData = {};
  if (typeof data.eventId === 'string') parsed.eventId = data.eventId;
  if (typeof data.ticketId === 'string') parsed.ticketId = data.ticketId;
  if (typeof data.announcementId === 'string') parsed.announcementId = data.announcementId;
  if (typeof data.type === 'string') parsed.type = data.type as any;

  // Sanitize navigation URL to strictly internal relative paths
  if (typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//')) {
    parsed.url = data.url;
  }

  return parsed;
}

export interface RegisterPushOptions {
  categories?: {
    queueProximity?: boolean;
    announcements?: boolean;
    appointmentReminders?: boolean;
  };
  onNotificationReceived?: (notification: PushNotificationSchema) => void;
  onNotificationActionPerformed?: (action: ParsedNotificationAction) => void;
  onError?: (error: string) => void;
  onTokenRegistered?: (tokenHash: string) => void;
}

/**
 * Attaches push notification event listeners if not already active.
 * Guarantees listeners are attached at most once and cleans up previous listeners first.
 */
export async function attachPushListeners(
  options: RegisterPushOptions = {}
): Promise<void> {
  if (!isNativeAndroid() || listenersAttached) return;

  await PushNotifications.removeAllListeners();

  await PushNotifications.addListener('registration', async (token: Token) => {
    try {
      currentDeviceToken = token.value;
      // Register device with backend authoritative tRPC endpoint
      const res = await trpc.notifications.registerDevice.mutate({
        token: token.value,
        platform: 'android',
        categories: options.categories,
      });

      currentTokenHash = res.tokenHash;
      options.onTokenRegistered?.(res.tokenHash);
    } catch (regErr: unknown) {
      const msg = regErr instanceof Error ? regErr.message : 'Backend device registration failed';
      console.error('[QueueFlow Push] Backend registration failed:', msg);
      options.onError?.(msg);
    }
  });

  await PushNotifications.addListener('registrationError', (error: RegistrationError) => {
    console.error('[QueueFlow Push] Native FCM registration failed:', error.error);
    options.onError?.(error.error);
  });

  await PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
    options.onNotificationReceived?.(notification);
  });

  await PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
    const payloadData = parseNotificationData(action.notification);
    const parsedAction: ParsedNotificationAction = {
      actionId: action.actionId,
      title: action.notification.title,
      body: action.notification.body,
      data: payloadData,
      targetInternalUrl: payloadData.url,
    };
    options.onNotificationActionPerformed?.(parsedAction);
  });

  listenersAttached = true;
}

/**
 * Initializes listeners and channel if permission was already granted previously.
 * Ensures cold-start notification taps and background-resume taps are consumed without prompting.
 */
export async function initPushIfGranted(
  options: RegisterPushOptions = {}
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  const perm = await checkPushPermissionStatus();
  if (perm !== 'granted') return false;

  await setupAndroidNotificationChannel();
  await attachPushListeners(options);
  return true;
}

/**
 * Requests push permission upon explicit user action, configures notification channel,
 * listens for registration token, and registers the device with QueueFlow's backend.
 */
export async function requestAndRegisterPushNotifications(
  options: RegisterPushOptions = {}
): Promise<PushRegistrationStatus> {
  if (!isNativeAndroid()) {
    return {
      isSupported: false,
      permission: 'unsupported',
      channelCreated: false,
      isRegistered: false,
      error: 'Push notifications are only available in the native Android application.',
    };
  }

  try {
    // 1. Request runtime permission (required on Android 13+ / API 33+)
    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') {
      permStatus = await PushNotifications.requestPermissions();
    }

    if (permStatus.receive !== 'granted') {
      return {
        isSupported: true,
        permission: permStatus.receive,
        channelCreated: false,
        isRegistered: false,
        error: 'Push notification permission was denied.',
      };
    }

    // 2. Ensure Android notification channel is configured
    const channelCreated = await setupAndroidNotificationChannel();

    // 3. Attach listeners before triggering register()
    await attachPushListeners(options);

    // 4. Trigger native FCM registration
    await PushNotifications.register();

    return {
      isSupported: true,
      permission: permStatus.receive,
      channelCreated,
      isRegistered: true,
      registeredTokenHash: currentTokenHash || undefined,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Push notification initialization failed';
    options.onError?.(errorMsg);
    return {
      isSupported: true,
      permission: 'error',
      channelCreated: false,
      isRegistered: false,
      error: errorMsg,
    };
  }
}

/**
 * Unregisters the current device installation from the backend and cleans up native listeners.
 * Used when signing out or when the user disables push notifications.
 */
export async function unregisterPushNotifications(): Promise<{ success: boolean; error?: string }> {
  if (!isNativeAndroid()) {
    return { success: true };
  }

  try {
    if (currentDeviceToken) {
      try {
        await trpc.notifications.unregisterDevice.mutate({ token: currentDeviceToken });
      } catch (backendErr) {
        console.warn('[QueueFlow Push] Backend unregister error (proceeding with local cleanup):', backendErr);
      }
    }

    await PushNotifications.removeAllListeners();
    listenersAttached = false;
    currentDeviceToken = null;
    currentTokenHash = null;

    try {
      await PushNotifications.unregister();
    } catch {
      // Unregister native may not be supported on all versions
    }

    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to unregister push notifications',
    };
  }
}

/**
 * Retrieves the current in-memory token hash (if registered).
 */
export function getRegisteredTokenHash(): string | null {
  return currentTokenHash;
}

