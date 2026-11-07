import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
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

// Permission grant event listeners for coordinating root listener lifecycle
type PushPermissionGrantedListener = () => void;
const permissionGrantedListeners = new Set<PushPermissionGrantedListener>();

export function onPushPermissionGranted(listener: PushPermissionGrantedListener): () => void {
  permissionGrantedListeners.add(listener);
  return () => {
    permissionGrantedListeners.delete(listener);
  };
}

export function notifyPushPermissionGranted(): void {
  for (const listener of permissionGrantedListeners) {
    try {
      listener();
    } catch (err) {
      console.warn('[QueueFlow Push] Error in permission granted listener:', err);
    }
  }
}

// In-memory retained cold-start action buffer to prevent loss during React StrictMode mount/remount cycles
let retainedColdStartAction: ParsedNotificationAction | null = null;

export function getAndClearRetainedColdStartAction(): ParsedNotificationAction | null {
  const action = retainedColdStartAction;
  retainedColdStartAction = null;
  return action;
}

export function setRetainedColdStartAction(action: ParsedNotificationAction | null): void {
  retainedColdStartAction = action;
}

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
let registrationHandle: PluginListenerHandle | null = null;
let registrationErrorHandle: PluginListenerHandle | null = null;
let registrationListenersActive = false;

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
  if (!rawNotification || typeof rawNotification !== 'object') {
    return {};
  }
  const data = (rawNotification.data && typeof rawNotification.data === 'object'
    ? rawNotification.data
    : {}) as Record<string, unknown>;

  const parsed: PushNotificationPayloadData = {};
  if (typeof data.eventId === 'string' && data.eventId.trim()) {
    parsed.eventId = data.eventId.trim();
  }
  if (typeof data.ticketId === 'string' && data.ticketId.trim()) {
    parsed.ticketId = data.ticketId.trim();
  }
  if (typeof data.announcementId === 'string' && data.announcementId.trim()) {
    parsed.announcementId = data.announcementId.trim();
  }
  if (typeof data.type === 'string' && data.type.trim()) {
    parsed.type = data.type.trim().toUpperCase();
  }

  // Sanitize navigation URL to strictly internal relative paths
  if (typeof data.url === 'string') {
    const trimmedUrl = data.url.trim();
    if (trimmedUrl.startsWith('/') && !trimmedUrl.startsWith('//')) {
      parsed.url = trimmedUrl;
    }
  }

  return parsed;
}

/**
 * Attaches an application-level listener for notification tap actions (pushNotificationActionPerformed).
 * Returns the PluginListenerHandle for explicit handle ownership and cleanup.
 */
export async function addPushNotificationActionListener(
  callback: (action: ParsedNotificationAction) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;

  try {
    return await PushNotifications.addListener(
      'pushNotificationActionPerformed',
      (action: ActionPerformed) => {
        const payloadData = parseNotificationData(action.notification);
        const parsedAction: ParsedNotificationAction = {
          actionId: action.actionId,
          title: action.notification?.title,
          body: action.notification?.body,
          data: payloadData,
          targetInternalUrl: payloadData.url,
        };
        callback(parsedAction);
      }
    );
  } catch (err) {
    console.warn('[QueueFlow Push] Failed to add action listener:', err);
    return null;
  }
}

/**
 * Attaches an application-level listener for foreground notification receipt (pushNotificationReceived).
 * Returns the PluginListenerHandle for explicit handle ownership and cleanup.
 */
export async function addPushNotificationReceivedListener(
  callback: (notification: PushNotificationSchema) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;

  try {
    return await PushNotifications.addListener(
      'pushNotificationReceived',
      (notification: PushNotificationSchema) => {
        callback(notification);
      }
    );
  } catch (err) {
    console.warn('[QueueFlow Push] Failed to add received listener:', err);
    return null;
  }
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
 * Attaches scoped listeners for FCM registration and registrationError.
 * Uses explicit handle management and never calls PushNotifications.removeAllListeners().
 */
export async function attachRegistrationListeners(
  options: RegisterPushOptions = {}
): Promise<void> {
  if (!isNativeAndroid() || registrationListenersActive) return;

  try {
    registrationHandle = await PushNotifications.addListener('registration', async (token: Token) => {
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

    registrationErrorHandle = await PushNotifications.addListener('registrationError', (error: RegistrationError) => {
      console.error('[QueueFlow Push] Native FCM registration failed:', error.error);
      options.onError?.(error.error);
    });

    registrationListenersActive = true;
  } catch (err) {
    console.warn('[QueueFlow Push] Failed to attach registration listeners:', err);
  }
}

/**
 * Attaches push notification event listeners if not already active.
 * Retained for backwards compatibility; attaches registration listeners and optional caller callbacks
 * without calling removeAllListeners().
 */
export async function attachPushListeners(
  options: RegisterPushOptions = {}
): Promise<void> {
  if (!isNativeAndroid() || listenersAttached) return;

  await attachRegistrationListeners(options);

  if (options.onNotificationReceived) {
    await PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
      options.onNotificationReceived?.(notification);
    });
  }

  if (options.onNotificationActionPerformed) {
    await PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
      const payloadData = parseNotificationData(action.notification);
      const parsedAction: ParsedNotificationAction = {
        actionId: action.actionId,
        title: action.notification?.title,
        body: action.notification?.body,
        data: payloadData,
        targetInternalUrl: payloadData.url,
      };
      options.onNotificationActionPerformed?.(parsedAction);
    });
  }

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

    // 3. Notify application coordinator that permission has been granted
    notifyPushPermissionGranted();

    // 4. Attach scoped FCM registration listeners (NEVER purges global listeners, avoids duplicate action listeners)
    await attachRegistrationListeners(options);

    // 5. Trigger native FCM registration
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

    // Explicit handle cleanup for registration listeners
    if (registrationHandle) {
      try {
        await registrationHandle.remove();
      } catch {
        // ignore
      }
      registrationHandle = null;
    }
    if (registrationErrorHandle) {
      try {
        await registrationErrorHandle.remove();
      } catch {
        // ignore
      }
      registrationErrorHandle = null;
    }
    registrationListenersActive = false;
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

/**
 * Resets internal registration tracking state for test isolation.
 */
export function resetPushRegistrationState(): void {
  registrationListenersActive = false;
  listenersAttached = false;
  registrationHandle = null;
  registrationErrorHandle = null;
  currentDeviceToken = null;
  currentTokenHash = null;
}

