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
import { getMobileFirebaseClient } from './firebase';

export const QUEUEFLOW_NOTIFICATION_CHANNEL_ID = 'queueflow_alerts_v2';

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
  type?: 'CALLED' | 'NEXT' | 'CLOSER' | 'ANNOUNCEMENT' | 'APPOINTMENT' | string;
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

export type PushPermissionReadout =
  | PermissionStatus['receive']
  | 'unsupported'
  | 'plugin-unavailable'
  | 'auth-required'
  | 'error';

export interface PushRuntimeSnapshot {
  isAndroid: boolean;
  isPluginAvailable: boolean;
  permission: PushPermissionReadout | 'checking';
  isRegistered: boolean;
  tokenHash: string | null;
}

type PushStateListener = (snapshot: PushRuntimeSnapshot) => void;
const pushStateListeners = new Set<PushStateListener>();

// In-memory token & permission state for UI synchronization; never persisted to localStorage
let currentDeviceToken: string | null = null;
let currentTokenHash: string | null = null;
let currentPermissionState: PushPermissionReadout | 'checking' = 'checking';
let listenersAttached = false;
let registrationHandle: PluginListenerHandle | null = null;
let registrationErrorHandle: PluginListenerHandle | null = null;
let registrationListenersActive = false;
let currentOperationId = 0;
let activeRegistrationPromise: Promise<PushRegistrationStatus> | null = null;

function isPluginMissingError(rawError: unknown): boolean {
  const msg = rawError instanceof Error ? rawError.message : typeof rawError === 'string' ? rawError : '';
  const lower = msg.trim().toLowerCase();
  return lower.includes('not implemented') || lower.includes('plugin is not available');
}

/**
 * Sanitizes push/native plugin error messages so internal tokens, stack traces, or paths are never exposed in UI.
 */
export function sanitizePushErrorMessage(rawError: unknown, fallback = 'Push notification operation failed.'): string {
  const msg = rawError instanceof Error ? rawError.message : typeof rawError === 'string' ? rawError : '';
  const trimmed = msg.trim();
  if (!trimmed) return fallback;

  if (isPluginMissingError(trimmed)) {
    return 'Push notification plugin is unavailable on this device build.';
  }
  if (trimmed.length > 220 || /\bat\s+\S+\s+\(/.test(trimmed) || trimmed.includes('\n')) {
    return fallback;
  }
  return trimmed;
}

/**
 * Checks whether the current runtime environment is native Android.
 */
export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Checks whether native Android is active AND the Capacitor PushNotifications plugin is available.
 */
export function isPushPluginAvailable(): boolean {
  if (!isNativeAndroid()) {
    return false;
  }
  if (typeof Capacitor.isPluginAvailable !== 'function') {
    return true;
  }
  try {
    return Capacitor.isPluginAvailable('PushNotifications');
  } catch {
    return false;
  }
}

/**
 * Returns the latest synchronized runtime push capability, permission, and registration snapshot.
 */
export function getPushRuntimeSnapshot(): PushRuntimeSnapshot {
  const android = isNativeAndroid();
  const pluginAvailable = isPushPluginAvailable();
  const permission: PushPermissionReadout | 'checking' = !android
    ? 'unsupported'
    : !pluginAvailable
    ? 'plugin-unavailable'
    : currentPermissionState === 'unsupported' || currentPermissionState === 'plugin-unavailable'
    ? 'checking'
    : currentPermissionState;

  return {
    isAndroid: android,
    isPluginAvailable: pluginAvailable,
    permission,
    isRegistered: Boolean(android && pluginAvailable && permission === 'granted' && currentTokenHash),
    tokenHash: currentTokenHash,
  };
}

function emitPushState(nextPermission?: PushPermissionReadout | 'checking'): void {
  if (nextPermission !== undefined) {
    currentPermissionState = nextPermission;
  }
  const snapshot = getPushRuntimeSnapshot();
  for (const listener of pushStateListeners) {
    try {
      listener(snapshot);
    } catch (err) {
      console.warn('[QueueFlow Push] Error in push state listener:', err);
    }
  }
}

/**
 * Subscribes to live push permission and registration state updates (used to synchronize Profile cards).
 */
export function subscribeToPushState(listener: PushStateListener): () => void {
  pushStateListeners.add(listener);
  return () => {
    pushStateListeners.delete(listener);
  };
}

/**
 * Retrieves the currently active Firebase Auth UID from the mobile SDK instance.
 */
export function getActiveAuthUid(): string | null {
  try {
    const { auth, isConfigured } = getMobileFirebaseClient();
    if (!isConfigured || !auth) return null;
    return auth.currentUser?.uid ?? null;
  } catch {
    return null;
  }
}

/**
 * Ensures the dedicated QueueFlow high-importance notification channel is registered on Android.
 * Required for Android 8.0+ (API 26+) heads-up and background delivery.
 */
export async function setupAndroidNotificationChannel(): Promise<boolean> {
  if (!isPushPluginAvailable()) {
    return false;
  }

  try {
    const channel: Channel = {
      id: QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
      name: 'QueueFlow Alerts',
      description: 'Real-time queue proximity alerts and host announcements',
      importance: 4, // High importance (makes sound and displays as heads-up notification)
      visibility: 1, // Public visibility on lockscreen
      // Omitting custom sound allows Android to use its default notification sound URI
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
export async function checkPushPermissionStatus(): Promise<PushPermissionReadout> {
  if (!isNativeAndroid()) {
    emitPushState('unsupported');
    return 'unsupported';
  }

  if (!isPushPluginAvailable()) {
    emitPushState('plugin-unavailable');
    return 'plugin-unavailable';
  }

  try {
    const status = await PushNotifications.checkPermissions();
    emitPushState(status.receive);
    return status.receive;
  } catch (err) {
    console.warn('[QueueFlow Push] checkPermissions failed:', err);
    const nextState: PushPermissionReadout =
      !isPushPluginAvailable() || isPluginMissingError(err) ? 'plugin-unavailable' : 'error';
    emitPushState(nextState);
    return nextState;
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
  if (!isPushPluginAvailable()) return null;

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
  if (!isPushPluginAvailable()) return null;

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
  expectedUid?: string;
  timeoutMs?: number;
  onNotificationReceived?: (notification: PushNotificationSchema) => void;
  onNotificationActionPerformed?: (action: ParsedNotificationAction) => void;
  onError?: (error: string) => void;
  onTokenRegistered?: (tokenHash: string) => void;
}

interface PendingRegistrationSession {
  opId: number;
  expectedUid: string;
  channelCreated: boolean;
  categories?: {
    queueProximity?: boolean;
    announcements?: boolean;
    appointmentReminders?: boolean;
  };
  onTokenRegistered?: (tokenHash: string) => void;
  onError?: (error: string) => void;
  resolve: (status: PushRegistrationStatus) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

let pendingRegistration: PendingRegistrationSession | null = null;

/**
 * Cancels any in-flight push registration operation and supersedes pending callbacks.
 */
export function cancelPushRegistration(): void {
  currentOperationId++;
  if (pendingRegistration) {
    if (pendingRegistration.timer) {
      clearTimeout(pendingRegistration.timer);
    }
    const pending = pendingRegistration;
    pendingRegistration = null;
    pending.resolve({
      isSupported: true,
      permission: 'granted',
      channelCreated: pending.channelCreated,
      isRegistered: false,
      error: 'Push notification registration was cancelled.',
    });
  }
  activeRegistrationPromise = null;
}

/**
 * Attaches scoped listeners for FCM registration and registrationError.
 * Uses explicit handle management and never calls PushNotifications.removeAllListeners().
 */
export async function attachRegistrationListeners(
  options: RegisterPushOptions = {}
): Promise<void> {
  if (!isPushPluginAvailable() || registrationListenersActive) return;

  try {
    registrationHandle = await PushNotifications.addListener('registration', async (token: Token) => {
      const activePending = pendingRegistration;
      const opId = activePending?.opId;

      // If no registration is in-flight and no existing device token is recorded, ignore late/orphan token
      if (!activePending && !currentDeviceToken) {
        return;
      }

      try {
        const activeUid = getActiveAuthUid();
        const expectedUid = activePending?.expectedUid || options.expectedUid || activeUid;
        if (expectedUid && activeUid && expectedUid !== activeUid) {
          console.warn('[QueueFlow Push] Identity mismatch on registration callback; ignoring.');
          if (activePending && activePending.opId === opId) {
            if (activePending.timer) clearTimeout(activePending.timer);
            pendingRegistration = null;
            activePending.resolve({
              isSupported: true,
              permission: 'granted',
              channelCreated: activePending.channelCreated,
              isRegistered: false,
              error: 'Authentication identity changed during push registration. Registration aborted.',
            });
          }
          return;
        }

        const previousToken = currentDeviceToken ?? undefined;
        // Register device with backend authoritative tRPC endpoint
        const res = await trpc.notifications.registerDevice.mutate({
          token: token.value,
          platform: 'android',
          categories: activePending?.categories || options.categories,
          expectedUid: expectedUid || undefined,
          previousToken,
        });

        if (opId !== undefined && opId !== currentOperationId) {
          // Operation was cancelled or superseded
          return;
        }

        currentDeviceToken = token.value;
        currentTokenHash = res.tokenHash;
        emitPushState('granted');

        activePending?.onTokenRegistered?.(res.tokenHash);
        options.onTokenRegistered?.(res.tokenHash);

        if (activePending && activePending.opId === opId) {
          if (activePending.timer) clearTimeout(activePending.timer);
          pendingRegistration = null;
          activePending.resolve({
            isSupported: true,
            permission: 'granted',
            channelCreated: activePending.channelCreated,
            isRegistered: true,
            registeredTokenHash: res.tokenHash,
          });
        }
      } catch (regErr: unknown) {
        const msg = sanitizePushErrorMessage(regErr, 'Backend device registration failed');
        console.error('[QueueFlow Push] Backend registration failed:', msg);
        emitPushState('granted');
        activePending?.onError?.(msg);
        options.onError?.(msg);

        if (activePending && activePending.opId === opId) {
          if (activePending.timer) clearTimeout(activePending.timer);
          pendingRegistration = null;
          activePending.resolve({
            isSupported: true,
            permission: 'granted',
            channelCreated: activePending.channelCreated,
            isRegistered: false,
            error: msg,
          });
        }
      }
    });

    registrationErrorHandle = await PushNotifications.addListener('registrationError', (error: RegistrationError) => {
      const msg = sanitizePushErrorMessage(error?.error, 'Native FCM registration failed.');
      console.error('[QueueFlow Push] Native FCM registration failed:', msg);
      emitPushState('granted');
      const activePending = pendingRegistration;
      const opId = activePending?.opId;

      activePending?.onError?.(msg);
      options.onError?.(msg);

      if (activePending && activePending.opId === opId) {
        if (activePending.timer) clearTimeout(activePending.timer);
        pendingRegistration = null;
        activePending.resolve({
          isSupported: true,
          permission: 'granted',
          channelCreated: activePending.channelCreated,
          isRegistered: false,
          error: msg,
        });
      }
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
  if (!isPushPluginAvailable() || listenersAttached) return;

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
  if (!isPushPluginAvailable()) return false;
  const perm = await checkPushPermissionStatus();
  if (perm !== 'granted') return false;

  await setupAndroidNotificationChannel();
  await attachPushListeners(options);
  return true;
}

/**
 * Requests push permission upon explicit user action, configures notification channel,
 * listens for registration token, and registers the device with QueueFlow's backend.
 *
 * Remains pending until:
 * 1. A native FCM token is received from Google Play Services.
 * 2. Active Firebase identity is verified against captured identity.
 * 3. Authoritative backend registration mutation completes.
 *
 * Never marks registration successful merely because PushNotifications.register() returned.
 */
export function requestAndRegisterPushNotifications(
  options: RegisterPushOptions = {}
): Promise<PushRegistrationStatus> {
  if (!isNativeAndroid()) {
    emitPushState('unsupported');
    return Promise.resolve({
      isSupported: false,
      permission: 'unsupported',
      channelCreated: false,
      isRegistered: false,
      error: 'Push notifications are only available in the native Android application.',
    });
  }

  if (!isPushPluginAvailable()) {
    emitPushState('plugin-unavailable');
    return Promise.resolve({
      isSupported: false,
      permission: 'plugin-unavailable',
      channelCreated: false,
      isRegistered: false,
      error: 'Push notification plugin is unavailable on this device build.',
    });
  }

  // Prevent duplicate concurrent registration attempts
  if (activeRegistrationPromise) {
    return activeRegistrationPromise;
  }

  const opId = ++currentOperationId;

  const runRegistration = async (): Promise<PushRegistrationStatus> => {
    try {
      // 1. Capture and assert authenticated identity
      const activeUid = getActiveAuthUid();
      const expectedUid = options.expectedUid || activeUid;
      if (!expectedUid || (activeUid && activeUid !== expectedUid)) {
        emitPushState('auth-required');
        return {
          isSupported: true,
          permission: 'auth-required',
          channelCreated: false,
          isRegistered: false,
          error: 'User must be authenticated before registering for push notifications.',
        };
      }

      // 2. Request runtime permission (required on Android 13+ / API 33+)
      let permStatus = await PushNotifications.checkPermissions();
      if (permStatus.receive !== 'granted') {
        permStatus = await PushNotifications.requestPermissions();
      }
      emitPushState(permStatus.receive);

      if (permStatus.receive !== 'granted') {
        return {
          isSupported: true,
          permission: permStatus.receive,
          channelCreated: false,
          isRegistered: false,
          error: 'Push notification permission was denied.',
        };
      }

      // 3. Ensure Android notification channel is configured
      const channelCreated = await setupAndroidNotificationChannel();

      // 4. Notify application coordinator that permission has been granted
      notifyPushPermissionGranted();

      // 5. Attach scoped FCM registration listeners (if not already active)
      await attachRegistrationListeners(options);

      // 6. Return a pending promise that resolves when the token callback + backend registration completes
      return await new Promise<PushRegistrationStatus>((resolve) => {
        const timeoutMs = options.timeoutMs ?? 10000;
        let timer: ReturnType<typeof setTimeout> | null = null;

        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            if (pendingRegistration && pendingRegistration.opId === opId) {
              pendingRegistration = null;
              const err = 'Push notification registration timed out waiting for FCM token.';
              emitPushState('granted');
              options.onError?.(err);
              resolve({
                isSupported: true,
                permission: 'granted',
                channelCreated,
                isRegistered: false,
                error: err,
              });
            }
          }, timeoutMs);
        }

        pendingRegistration = {
          opId,
          expectedUid,
          channelCreated,
          categories: options.categories,
          onTokenRegistered: options.onTokenRegistered,
          onError: options.onError,
          resolve,
          timer,
        };

        // Trigger native registration
        PushNotifications.register().catch((err: unknown) => {
          if (pendingRegistration && pendingRegistration.opId === opId) {
            if (pendingRegistration.timer) clearTimeout(pendingRegistration.timer);
            pendingRegistration = null;
            const pluginMissing = !isPushPluginAvailable() || isPluginMissingError(err);
            const nextPerm: PushPermissionReadout = pluginMissing ? 'plugin-unavailable' : 'error';
            const errorMsg = sanitizePushErrorMessage(err, 'Push notification initialization failed');
            emitPushState(nextPerm);
            options.onError?.(errorMsg);
            resolve({
              isSupported: !pluginMissing,
              permission: nextPerm,
              channelCreated,
              isRegistered: false,
              error: errorMsg,
            });
          }
        });
      });
    } catch (err: unknown) {
      const pluginMissing = !isPushPluginAvailable() || isPluginMissingError(err);
      const nextPerm: PushPermissionReadout = pluginMissing ? 'plugin-unavailable' : 'error';
      const errorMsg = sanitizePushErrorMessage(err, 'Push notification initialization failed');
      emitPushState(nextPerm);
      options.onError?.(errorMsg);
      return {
        isSupported: !pluginMissing,
        permission: nextPerm,
        channelCreated: false,
        isRegistered: false,
        error: errorMsg,
      };
    } finally {
      if (opId === currentOperationId) {
        activeRegistrationPromise = null;
      }
    }
  };

  activeRegistrationPromise = runRegistration();
  return activeRegistrationPromise;
}

/**
 * Unregisters the current device installation from the backend and cleans up native listeners.
 * Used when signing out or when the user disables push notifications.
 *
 * Backend rejection or network error returns failure and preserves local token state for retry.
 */
export async function unregisterPushNotifications(
  options: { expectedUid?: string } = {}
): Promise<{ success: boolean; error?: string }> {
  if (!isNativeAndroid()) {
    emitPushState('unsupported');
    return { success: true };
  }

  try {
    if (currentDeviceToken) {
      const activeUid = getActiveAuthUid();
      const expectedUid = options.expectedUid || activeUid;
      if (expectedUid && activeUid && expectedUid !== activeUid) {
        return {
          success: false,
          error: 'Cannot unregister device: active identity does not match expected identity.',
        };
      }

      try {
        await trpc.notifications.unregisterDevice.mutate({
          token: currentDeviceToken,
          expectedUid: expectedUid || undefined,
        });
      } catch (backendErr: unknown) {
        const msg = sanitizePushErrorMessage(backendErr, 'Backend unregistration failed');
        console.warn('[QueueFlow Push] Backend unregister error:', msg);
        // CRITICAL: Do NOT clear local token reference on backend failure so retry remains possible
        return {
          success: false,
          error: msg,
        };
      }
    }

    // Backend deletion succeeded (or no token was registered): proceed with local cleanup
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

    if (isPushPluginAvailable()) {
      try {
        await PushNotifications.unregister();
      } catch {
        // Unregister native may not be supported on all versions
      }
    }

    emitPushState(isPushPluginAvailable() ? undefined : 'plugin-unavailable');
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: sanitizePushErrorMessage(err, 'Failed to unregister push notifications'),
    };
  }
}

/**
 * Retrieves the current in-memory device token string (if active).
 */
export function getRegisteredDeviceToken(): string | null {
  return currentDeviceToken;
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
  cancelPushRegistration();
  registrationListenersActive = false;
  listenersAttached = false;
  registrationHandle = null;
  registrationErrorHandle = null;
  currentDeviceToken = null;
  currentTokenHash = null;
  currentPermissionState = 'checking';
  pushStateListeners.clear();
}

