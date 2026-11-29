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

// In-memory token & permission state for UI synchronization; raw FCM tokens are NEVER persisted to localStorage
let currentDeviceToken: string | null = null;
let currentTokenHash: string | null = null;
let registeredAuthUid: string | null = null;
let currentPermissionState: PushPermissionReadout | 'checking' = 'checking';
let listenersAttached = false;
let registrationHandle: PluginListenerHandle | null = null;
let registrationErrorHandle: PluginListenerHandle | null = null;
let registrationListenersActive = false;
let currentOperationId = 0;
let activeRegistrationPromise: Promise<PushRegistrationStatus> | null = null;
let activeRegistrationUid: string | null = null;
let bufferedRefreshToken: string | null = null;
let flushCleanupsPromise: Promise<{ attempted: number; succeeded: number; failed: number }> | null = null;

// Non-secret installation metadata persisted locally so reload & sign-out survive WebView restarts
const PUSH_META_STORAGE_KEY = 'queueflow_push_registration_meta';
const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/i;
const MAX_PENDING_CLEANUPS = 10;

export interface PendingPushCleanup {
  uid: string;
  tokenHash: string;
}

export interface PersistedPushMeta {
  optedIn: boolean;
  uid: string | null;
  tokenHash: string | null;
  pendingCleanups?: PendingPushCleanup[];
}

function normalizePendingCleanups(raw: unknown): PendingPushCleanup[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: PendingPushCleanup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<PendingPushCleanup>;
    if (
      typeof candidate.uid === 'string' &&
      candidate.uid.length > 0 &&
      typeof candidate.tokenHash === 'string' &&
      TOKEN_HASH_PATTERN.test(candidate.tokenHash)
    ) {
      const normalizedHash = candidate.tokenHash.toLowerCase();
      const key = `${candidate.uid}:${normalizedHash}`;
      if (!seen.has(key)) {
        seen.add(key);
        valid.push({ uid: candidate.uid, tokenHash: normalizedHash });
      }
    }
  }
  return valid.slice(-MAX_PENDING_CLEANUPS);
}

function readPersistedPushMeta(): PersistedPushMeta | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PUSH_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPushMeta>;
    if (typeof parsed !== 'object' || parsed === null || typeof parsed.optedIn !== 'boolean') {
      return null;
    }
    const cleanups = normalizePendingCleanups(parsed.pendingCleanups);
    const meta: PersistedPushMeta = {
      optedIn: parsed.optedIn,
      uid: typeof parsed.uid === 'string' && parsed.uid ? parsed.uid : null,
      tokenHash:
        typeof parsed.tokenHash === 'string' && TOKEN_HASH_PATTERN.test(parsed.tokenHash)
          ? parsed.tokenHash
          : null,
    };
    if (cleanups.length > 0) {
      meta.pendingCleanups = cleanups;
    }
    return meta;
  } catch {
    return null;
  }
}

function writePersistedPushMeta(
  meta: PersistedPushMeta | null,
  options: { preservePendingCleanups?: boolean } = {}
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!meta) {
      window.localStorage.removeItem(PUSH_META_STORAGE_KEY);
      return;
    }
    const existingCleanups =
      options.preservePendingCleanups !== false
        ? readPersistedPushMeta()?.pendingCleanups ?? []
        : [];
    const nextCleanups = normalizePendingCleanups(
      meta.pendingCleanups !== undefined ? meta.pendingCleanups : existingCleanups
    );
    const serialized: PersistedPushMeta = {
      optedIn: Boolean(meta.optedIn),
      uid: meta.uid ?? null,
      tokenHash: meta.tokenHash ?? null,
    };
    if (nextCleanups.length > 0) {
      serialized.pendingCleanups = nextCleanups;
    }
    // Strictly persist opaque metadata (optedIn, uid, SHA-256 tokenHash, pending cleanup hashes); NEVER store raw FCM tokens
    window.localStorage.setItem(PUSH_META_STORAGE_KEY, JSON.stringify(serialized));
  } catch {
    // Ignore storage unavailability
  }
}

function queuePendingCleanup(uid: string | null | undefined, tokenHash: string | null | undefined): boolean {
  if (!uid || !tokenHash || !TOKEN_HASH_PATTERN.test(tokenHash)) {
    return false;
  }
  const existing = readPersistedPushMeta();
  const base: PersistedPushMeta = existing ?? {
    optedIn: false,
    uid: null,
    tokenHash: null,
  };
  const normalizedHash = tokenHash.toLowerCase();
  const nextCleanups = normalizePendingCleanups([
    ...(base.pendingCleanups ?? []),
    { uid, tokenHash: normalizedHash },
  ]);
  writePersistedPushMeta(
    {
      optedIn: base.optedIn,
      uid: base.uid,
      tokenHash: base.tokenHash,
      pendingCleanups: nextCleanups,
    },
    { preservePendingCleanups: false }
  );
  return true;
}

function removePendingCleanup(filter: { uid?: string; tokenHash?: string }): void {
  const existing = readPersistedPushMeta();
  if (!existing?.pendingCleanups?.length) return;
  const targetHash = filter.tokenHash?.toLowerCase();
  const remaining = existing.pendingCleanups.filter((entry) => {
    const uidMatches = filter.uid ? entry.uid === filter.uid : true;
    const hashMatches = targetHash ? entry.tokenHash.toLowerCase() === targetHash : true;
    return !(uidMatches && hashMatches);
  });
  writePersistedPushMeta(
    {
      optedIn: existing.optedIn,
      uid: existing.uid,
      tokenHash: existing.tokenHash,
      pendingCleanups: remaining,
    },
    { preservePendingCleanups: false }
  );
}

export function getPendingPushCleanups(): PendingPushCleanup[] {
  return readPersistedPushMeta()?.pendingCleanups ?? [];
}

export function getPersistedPushMeta(): PersistedPushMeta | null {
  return readPersistedPushMeta();
}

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
  const activeUid = getActiveAuthUid();
  const matchesCurrentUser = !activeUid || !registeredAuthUid || registeredAuthUid === activeUid;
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
    isRegistered: Boolean(
      android && pluginAvailable && permission === 'granted' && currentTokenHash && matchesCurrentUser
    ),
    tokenHash: matchesCurrentUser ? currentTokenHash : null,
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
  skipPermissionCheck?: boolean;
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
export function cancelPushRegistration(reason = 'Push notification registration was cancelled.'): void {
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
      error: reason,
    });
  }
  activeRegistrationPromise = null;
  activeRegistrationUid = null;
}

async function detachRegistrationListeners(): Promise<void> {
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
}

function resolveAbortedPending(pending: PendingRegistrationSession, permission: string): void {
  if (pendingRegistration && pendingRegistration.opId === pending.opId) {
    if (pendingRegistration.timer) clearTimeout(pendingRegistration.timer);
    pendingRegistration = null;
  }
  pending.resolve({
    isSupported: true,
    permission,
    channelCreated: pending.channelCreated,
    isRegistered: false,
    error: 'Authentication identity changed during push registration. Registration aborted.',
  });
}

async function syncDeviceTokenWithBackend(
  tokenValue: string,
  options: {
    expectedUid?: string;
    categories?: {
      queueProximity?: boolean;
      announcements?: boolean;
      appointmentReminders?: boolean;
    };
    onTokenRegistered?: (tokenHash: string) => void;
    onError?: (error: string) => void;
    activePending: PendingRegistrationSession | null;
    opId?: number;
  }
): Promise<void> {
  const { activePending, opId } = options;
  const liveUidBeforeCall = getActiveAuthUid();

  if (activePending) {
    const matchesPendingIdentity =
      opId === currentOperationId &&
      Boolean(liveUidBeforeCall) &&
      activePending.expectedUid === liveUidBeforeCall;
    if (!matchesPendingIdentity) {
      console.warn('[QueueFlow Push] Identity mismatch on registration callback; ignoring.');
      resolveAbortedPending(activePending, liveUidBeforeCall ? 'granted' : 'auth-required');
      return;
    }
  } else if (options.expectedUid && (!liveUidBeforeCall || options.expectedUid !== liveUidBeforeCall)) {
    console.warn('[QueueFlow Push] Identity mismatch on background token sync; ignoring.');
    return;
  } else if (!liveUidBeforeCall) {
    bufferedRefreshToken = tokenValue;
    return;
  }

  const targetUid = activePending ? activePending.expectedUid : liveUidBeforeCall!;
  const opSnapshotId = activePending ? activePending.opId : ++currentOperationId;

  try {
    const persistedMeta = readPersistedPushMeta();
    const previousToken = currentDeviceToken ?? undefined;
    const previousTokenHash =
      !previousToken &&
      persistedMeta?.tokenHash &&
      (!targetUid || !persistedMeta.uid || persistedMeta.uid === targetUid)
        ? persistedMeta.tokenHash
        : undefined;

    const payload: {
      token: string;
      platform: 'android';
      categories?: {
        queueProximity?: boolean;
        announcements?: boolean;
        appointmentReminders?: boolean;
      };
      expectedUid?: string;
      previousToken?: string;
      previousTokenHash?: string;
    } = {
      token: tokenValue,
      platform: 'android',
      categories: activePending?.categories || options.categories,
      expectedUid: targetUid,
      previousToken,
    };
    if (previousTokenHash) {
      payload.previousTokenHash = previousTokenHash;
    }

    // Re-validate active Firebase UID immediately before backend mutation
    if (opSnapshotId !== currentOperationId || getActiveAuthUid() !== targetUid) {
      if (activePending) {
        resolveAbortedPending(activePending, getActiveAuthUid() ? 'granted' : 'auth-required');
      }
      return;
    }

    // Register device with backend authoritative tRPC endpoint
    const res = await trpc.notifications.registerDevice.mutate(payload);

    if (opSnapshotId !== currentOperationId || getActiveAuthUid() !== targetUid) {
      // Operation was cancelled or identity changed while mutation was in flight
      if (activePending) {
        resolveAbortedPending(activePending, getActiveAuthUid() ? 'granted' : 'auth-required');
      }
      return;
    }

    currentDeviceToken = tokenValue;
    currentTokenHash = res.tokenHash;
    registeredAuthUid = targetUid;
    bufferedRefreshToken = null;
    // Physical device token hash is now authoritatively bound to targetUid; clear any prior cleanup entry for this hash
    removePendingCleanup({ tokenHash: res.tokenHash });
    writePersistedPushMeta({
      optedIn: true,
      uid: targetUid,
      tokenHash: res.tokenHash,
    });
    emitPushState('granted');

    if (activePending) {
      activePending.onTokenRegistered?.(res.tokenHash);
    } else {
      options.onTokenRegistered?.(res.tokenHash);
    }

    if (activePending && activePending.opId === opSnapshotId) {
      if (activePending.timer) clearTimeout(activePending.timer);
      if (pendingRegistration?.opId === opSnapshotId) {
        pendingRegistration = null;
      }
      activePending.resolve({
        isSupported: true,
        permission: 'granted',
        channelCreated: activePending.channelCreated,
        isRegistered: true,
        registeredTokenHash: res.tokenHash,
      });
    }
  } catch (regErr: unknown) {
    // Do NOT clear or overwrite newer registration state when a superseded operation rejects late
    if (opSnapshotId !== currentOperationId || getActiveAuthUid() !== targetUid) {
      if (activePending) {
        resolveAbortedPending(activePending, getActiveAuthUid() ? 'granted' : 'auth-required');
      }
      return;
    }

    const msg = sanitizePushErrorMessage(regErr, 'Backend device registration failed');
    console.error('[QueueFlow Push] Backend registration failed:', msg);
    currentTokenHash = null;
    registeredAuthUid = null;
    emitPushState('granted');
    if (activePending) {
      activePending.onError?.(msg);
    } else {
      options.onError?.(msg);
    }

    if (activePending && activePending.opId === opSnapshotId) {
      if (activePending.timer) clearTimeout(activePending.timer);
      if (pendingRegistration?.opId === opSnapshotId) {
        pendingRegistration = null;
      }
      activePending.resolve({
        isSupported: true,
        permission: 'granted',
        channelCreated: activePending.channelCreated,
        isRegistered: false,
        error: msg,
      });
    }
  }
}

/**
 * Attaches scoped listeners for FCM registration and registrationError.
 * Uses explicit handle management without capturing stale per-call UID or callbacks.
 */
export async function attachRegistrationListeners(
  _options: RegisterPushOptions = {}
): Promise<void> {
  if (!isPushPluginAvailable() || registrationListenersActive) return;

  try {
    registrationHandle = await PushNotifications.addListener('registration', async (token: Token) => {
      const activePending = pendingRegistration;
      const opId = activePending?.opId;
      const persistedMeta = readPersistedPushMeta();

      // If no registration is in-flight, no existing token is recorded, and device has not opted in, ignore orphan callback
      if (!activePending && !currentDeviceToken && !persistedMeta?.optedIn) {
        return;
      }

      // If a native token refresh arrives while Firebase Auth is still initializing, buffer it until UID resolves
      const activeUid = getActiveAuthUid();
      if (!activePending && !activeUid) {
        bufferedRefreshToken = token.value;
        return;
      }

      await syncDeviceTokenWithBackend(token.value, {
        categories: activePending?.categories,
        activePending,
        opId,
      });
    });

    registrationErrorHandle = await PushNotifications.addListener('registrationError', (error: RegistrationError) => {
      const msg = sanitizePushErrorMessage(error?.error, 'Native FCM registration failed.');
      console.error('[QueueFlow Push] Native FCM registration failed:', msg);
      const activePending = pendingRegistration;
      if (!activePending || activePending.opId !== currentOperationId) {
        return;
      }

      emitPushState('granted');
      activePending.onError?.(msg);

      if (activePending.timer) clearTimeout(activePending.timer);
      pendingRegistration = null;
      activePending.resolve({
        isSupported: true,
        permission: 'granted',
        channelCreated: activePending.channelCreated,
        isRegistered: false,
        error: msg,
      });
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

  // Prevent duplicate concurrent registration attempts ONLY for the exact same identity;
  // an active promise for account A must never block or satisfy account B
  const activeUid = getActiveAuthUid();
  const requestedUid = options.expectedUid || activeUid;
  if (!requestedUid || !activeUid || activeUid !== requestedUid) {
    emitPushState('auth-required');
    return Promise.resolve({
      isSupported: true,
      permission: 'auth-required',
      channelCreated: false,
      isRegistered: false,
      error: 'User must be authenticated before registering for push notifications.',
    });
  }

  if (activeRegistrationPromise) {
    if (activeRegistrationUid === requestedUid) {
      return activeRegistrationPromise;
    }
    cancelPushRegistration('Authentication identity changed during push registration.');
  }

  const opId = ++currentOperationId;
  activeRegistrationUid = requestedUid;

  const isStaleOp = (): boolean => opId !== currentOperationId || getActiveAuthUid() !== requestedUid;
  const abortedResult = (channelCreated = false): PushRegistrationStatus => ({
    isSupported: true,
    permission: getActiveAuthUid() ? 'granted' : 'auth-required',
    channelCreated,
    isRegistered: false,
    error: 'Authentication identity changed during push registration. Registration aborted.',
  });

  const runRegistration = async (): Promise<PushRegistrationStatus> => {
    try {
      // 1. Identity already asserted and captured in requestedUid / opId
      if (isStaleOp()) {
        return abortedResult(false);
      }

      // 2. Request runtime permission unless caller already verified granted status
      let permStatus: PermissionStatus = options.skipPermissionCheck
        ? { receive: 'granted' }
        : await PushNotifications.checkPermissions();
      if (isStaleOp()) {
        return abortedResult(false);
      }

      if (permStatus.receive !== 'granted') {
        permStatus = await PushNotifications.requestPermissions();
      }
      if (isStaleOp()) {
        return abortedResult(false);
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
      if (isStaleOp()) {
        return abortedResult(channelCreated);
      }

      // 4. Notify application coordinator that permission has been granted
      notifyPushPermissionGranted();

      // 5. Attach scoped FCM registration listeners (without retaining caller identity)
      await attachRegistrationListeners();
      if (isStaleOp()) {
        return abortedResult(channelCreated);
      }

      // 6. Return a pending promise that resolves when the token callback + backend registration completes
      return await new Promise<PushRegistrationStatus>((resolve) => {
        if (isStaleOp()) {
          resolve(abortedResult(channelCreated));
          return;
        }

        const timeoutMs = options.timeoutMs ?? 10000;
        let timer: ReturnType<typeof setTimeout> | null = null;

        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            if (pendingRegistration && pendingRegistration.opId === opId) {
              pendingRegistration = null;
              if (isStaleOp()) {
                resolve(abortedResult(channelCreated));
                return;
              }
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
          expectedUid: requestedUid,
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
            if (isStaleOp()) {
              resolve(abortedResult(channelCreated));
              return;
            }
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
      if (isStaleOp()) {
        return abortedResult(false);
      }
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
        activeRegistrationUid = null;
      }
    }
  };

  activeRegistrationPromise = runRegistration();
  return activeRegistrationPromise;
}

/**
 * Retries any persisted non-secret pending unregistrations strictly under their original owner UID.
 * Preserves server-side ownership enforcement: never attempts to delete another account's installation.
 */
export async function flushPendingPushCleanups(
  expectedUid?: string | null
): Promise<{ attempted: number; succeeded: number; failed: number }> {
  if (!isNativeAndroid() || !isPushPluginAvailable()) {
    return { attempted: 0, succeeded: 0, failed: 0 };
  }
  if (flushCleanupsPromise) {
    return flushCleanupsPromise;
  }

  const runFlush = async () => {
    const activeUid = getActiveAuthUid();
    const targetUid = expectedUid ?? activeUid;
    if (!activeUid || !targetUid || activeUid !== targetUid) {
      return { attempted: 0, succeeded: 0, failed: 0 };
    }

    const candidates = getPendingPushCleanups().filter((entry) => entry.uid === activeUid);
    if (candidates.length === 0) {
      return { attempted: 0, succeeded: 0, failed: 0 };
    }

    let attempted = 0;
    let succeeded = 0;
    let failed = 0;

    for (const entry of candidates) {
      if (getActiveAuthUid() !== activeUid) {
        break;
      }
      attempted++;
      try {
        await trpc.notifications.unregisterDevice.mutate({
          tokenHash: entry.tokenHash,
          expectedUid: activeUid,
        });
        removePendingCleanup({ uid: activeUid, tokenHash: entry.tokenHash });
        succeeded++;
      } catch (err: unknown) {
        const msg = sanitizePushErrorMessage(err, '');
        const code =
          typeof err === 'object' &&
          err !== null &&
          'data' in err &&
          typeof (err as { data?: { code?: unknown } }).data?.code === 'string'
            ? (err as { data: { code: string } }).data.code
            : '';
        // If backend confirms another user now owns that installation doc, prune the stale retry entry
        if (
          code === 'FORBIDDEN' ||
          msg.toLowerCase().includes('belonging to another user')
        ) {
          removePendingCleanup({ uid: activeUid, tokenHash: entry.tokenHash });
          succeeded++;
        } else {
          failed++;
        }
      }
    }

    return { attempted, succeeded, failed };
  };

  flushCleanupsPromise = runFlush().finally(() => {
    flushCleanupsPromise = null;
  });
  return flushCleanupsPromise;
}

/**
 * Invalidates in-memory active registration ownership and any in-flight registration when Firebase Auth identity changes.
 * Queues non-secret retry metadata if the previous identity held a device installation that could not be unregistered
 * before identity switched, so it cannot silently stay bound if that user later re-authenticates.
 */
export function handleAuthIdentityTransition(nextUid: string | null): void {
  const persistedMeta = readPersistedPushMeta();
  const prevOwner =
    registeredAuthUid ||
    (persistedMeta?.uid && persistedMeta.uid !== nextUid ? persistedMeta.uid : null);
  const prevHash =
    currentTokenHash ||
    (prevOwner && persistedMeta?.uid === prevOwner ? persistedMeta.tokenHash : null);

  // Cancel any in-flight registration immediately so stale operations cannot outlive identity changes
  cancelPushRegistration('Authentication identity changed during push registration.');

  const changedIdentity = Boolean(prevOwner && prevOwner !== nextUid);
  if (changedIdentity) {
    if (prevHash) {
      queuePendingCleanup(prevOwner, prevHash);
    }
    currentTokenHash = null;
    registeredAuthUid = null;
    bufferedRefreshToken = null;
    if (persistedMeta && persistedMeta.uid === prevOwner) {
      writePersistedPushMeta({
        optedIn: persistedMeta.optedIn,
        uid: null,
        tokenHash: null,
      });
    }
    if (isNativeAndroid() && isPushPluginAvailable()) {
      emitPushState();
    }
  }
}

/**
 * Invalidates local active registration when OS notification permission is revoked,
 * attempts backend unregistration using the still-authenticated identity (or queues safe hash-only
 * retry metadata if offline), and never prompts for permission.
 */
export async function handlePermissionRevoked(
  revokedStatus: PushPermissionReadout = 'denied'
): Promise<{ attempted: boolean; unregistered: boolean; queuedRetry: boolean }> {
  if (!isNativeAndroid()) {
    return { attempted: false, unregistered: false, queuedRetry: false };
  }

  const activeUid = getActiveAuthUid();
  const persistedMeta = readPersistedPushMeta();
  const tokenSnap = currentDeviceToken;
  const hashSnap = currentTokenHash || persistedMeta?.tokenHash || null;
  const ownerUid = registeredAuthUid || persistedMeta?.uid || activeUid;
  const hasStateToInvalidate = Boolean(
    tokenSnap ||
      hashSnap ||
      registeredAuthUid ||
      pendingRegistration ||
      activeRegistrationPromise ||
      registrationListenersActive ||
      listenersAttached ||
      persistedMeta?.optedIn
  );

  cancelPushRegistration('Push notification permission was revoked.');
  await detachRegistrationListeners();
  listenersAttached = false;
  currentDeviceToken = null;
  currentTokenHash = null;
  registeredAuthUid = null;
  bufferedRefreshToken = null;

  if (!hasStateToInvalidate) {
    return { attempted: false, unregistered: false, queuedRetry: false };
  }

  writePersistedPushMeta({
    optedIn: false,
    uid: null,
    tokenHash: null,
  });
  emitPushState(revokedStatus);

  if (!tokenSnap && !hashSnap) {
    return { attempted: false, unregistered: false, queuedRetry: false };
  }

  if (activeUid && (!ownerUid || ownerUid === activeUid)) {
    try {
      if (tokenSnap) {
        await trpc.notifications.unregisterDevice.mutate({
          token: tokenSnap,
          expectedUid: activeUid,
        });
      } else if (hashSnap) {
        await trpc.notifications.unregisterDevice.mutate({
          tokenHash: hashSnap,
          expectedUid: activeUid,
        });
      }
      if (hashSnap) {
        removePendingCleanup({ uid: activeUid, tokenHash: hashSnap });
      }
      if (isPushPluginAvailable()) {
        try {
          await PushNotifications.unregister();
        } catch {
          // ignore
        }
      }
      return { attempted: true, unregistered: true, queuedRetry: false };
    } catch {
      const queuedRetry = queuePendingCleanup(activeUid, hashSnap);
      return { attempted: true, unregistered: false, queuedRetry };
    }
  }

  const queuedRetry = queuePendingCleanup(ownerUid, hashSnap);
  return { attempted: false, unregistered: false, queuedRetry };
}

/**
 * Restores or refreshes FCM registration at startup / auth resolution / foreground resume
 * ONLY when Android notification permission is already granted and the user has not disabled push.
 * Never prompts the user for permission.
 */
export async function restorePushRegistrationIfGranted(
  options: { expectedUid?: string; timeoutMs?: number; permissionAlreadyGranted?: boolean } = {}
): Promise<PushRegistrationStatus | null> {
  if (!isNativeAndroid() || !isPushPluginAvailable()) {
    return null;
  }

  const perm: PushPermissionReadout = options.permissionAlreadyGranted
    ? 'granted'
    : await checkPushPermissionStatus();
  if (perm !== 'granted') {
    if (perm === 'denied' || perm === 'prompt') {
      await handlePermissionRevoked(perm);
    } else if (currentDeviceToken || currentTokenHash || registeredAuthUid) {
      currentDeviceToken = null;
      currentTokenHash = null;
      registeredAuthUid = null;
      emitPushState(perm);
    }
    return null;
  }

  const activeUid = getActiveAuthUid();
  const targetUid = options.expectedUid || activeUid;
  if (!targetUid || !activeUid || activeUid !== targetUid) {
    return null;
  }

  if (getPendingPushCleanups().some((entry) => entry.uid === targetUid)) {
    await flushPendingPushCleanups(targetUid);
  }

  const meta = readPersistedPushMeta();
  if (meta && meta.optedIn === false) {
    return null;
  }

  if (currentDeviceToken && currentTokenHash && registeredAuthUid === targetUid) {
    return {
      isSupported: true,
      permission: 'granted',
      channelCreated: true,
      isRegistered: true,
      registeredTokenHash: currentTokenHash,
    };
  }

  await setupAndroidNotificationChannel();
  await attachRegistrationListeners();

  if (bufferedRefreshToken) {
    const refreshToken = bufferedRefreshToken;
    bufferedRefreshToken = null;
    await syncDeviceTokenWithBackend(refreshToken, {
      expectedUid: targetUid,
      activePending: null,
    });
    const snap = getPushRuntimeSnapshot();
    return {
      isSupported: true,
      permission: 'granted',
      channelCreated: true,
      isRegistered: snap.isRegistered,
      registeredTokenHash: snap.tokenHash ?? undefined,
    };
  }

  return requestAndRegisterPushNotifications({
    expectedUid: targetUid,
    timeoutMs: options.timeoutMs ?? 10000,
    skipPermissionCheck: true,
  });
}

/**
 * Unregisters the current device installation from the backend and cleans up native listeners.
 * Uses raw in-memory FCM token when available, or falls back safely to persisted SHA-256 tokenHash
 * after a reload/restart so sign-out never leaves stale device bindings on another user account.
 * Preserves registrations belonging to any other device and queues hash-only retry metadata on backend failure.
 */
export async function unregisterPushNotifications(
  options: { expectedUid?: string; preserveOptIn?: boolean } = {}
): Promise<{ success: boolean; error?: string }> {
  if (!isNativeAndroid()) {
    emitPushState('unsupported');
    return { success: true };
  }

  try {
    const activeUid = getActiveAuthUid();
    const expectedUid = options.expectedUid || activeUid;
    const persistedMeta = readPersistedPushMeta();
    const persistedHash =
      persistedMeta?.tokenHash &&
      (!expectedUid || !persistedMeta.uid || persistedMeta.uid === expectedUid)
        ? persistedMeta.tokenHash
        : null;
    const hasOwnedInMemoryToken = Boolean(
      currentDeviceToken &&
        (!registeredAuthUid || !expectedUid || registeredAuthUid === expectedUid)
    );
    const activeTokenForUnregister = hasOwnedInMemoryToken ? currentDeviceToken : null;
    const ownedHashForCleanup =
      (hasOwnedInMemoryToken ? currentTokenHash : null) || persistedHash;

    if (activeTokenForUnregister || persistedHash) {
      if (expectedUid && activeUid && expectedUid !== activeUid) {
        return {
          success: false,
          error: 'Cannot unregister device: active identity does not match expected identity.',
        };
      }

      try {
        if (activeTokenForUnregister) {
          await trpc.notifications.unregisterDevice.mutate({
            token: activeTokenForUnregister,
            expectedUid: expectedUid || undefined,
          });
        } else if (persistedHash) {
          await trpc.notifications.unregisterDevice.mutate({
            tokenHash: persistedHash,
            expectedUid: expectedUid || undefined,
          });
        }
      } catch (backendErr: unknown) {
        const msg = sanitizePushErrorMessage(backendErr, 'Backend unregistration failed');
        console.warn('[QueueFlow Push] Backend unregister error:', msg);
        // Queue safe hash-only cleanup retry for expectedUid while keeping local refs so caller can retry
        queuePendingCleanup(expectedUid, ownedHashForCleanup);
        return {
          success: false,
          error: msg,
        };
      }
    }

    // Backend deletion succeeded (or no token was registered): proceed with local cleanup
    cancelPushRegistration();
    await detachRegistrationListeners();
    listenersAttached = false;
    currentDeviceToken = null;
    currentTokenHash = null;
    registeredAuthUid = null;
    bufferedRefreshToken = null;
    if (expectedUid && ownedHashForCleanup) {
      removePendingCleanup({ uid: expectedUid, tokenHash: ownedHashForCleanup });
    }
    writePersistedPushMeta({
      optedIn: options.preserveOptIn ? Boolean(persistedMeta?.optedIn) : false,
      uid: null,
      tokenHash: null,
    });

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
export function resetPushRegistrationState(options: { clearPersisted?: boolean } = {}): void {
  cancelPushRegistration();
  registrationListenersActive = false;
  listenersAttached = false;
  registrationHandle = null;
  registrationErrorHandle = null;
  currentDeviceToken = null;
  currentTokenHash = null;
  registeredAuthUid = null;
  activeRegistrationUid = null;
  flushCleanupsPromise = null;
  bufferedRefreshToken = null;
  currentPermissionState = 'checking';
  pushStateListeners.clear();
  if (options.clearPersisted !== false) {
    writePersistedPushMeta(null);
  }
}

