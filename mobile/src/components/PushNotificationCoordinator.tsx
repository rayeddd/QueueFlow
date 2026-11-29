import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import type { PushNotificationSchema } from '@capacitor/push-notifications';
import { Bell, Calendar, Radio, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import {
  isNativeAndroid,
  isPushPluginAvailable,
  checkPushPermissionStatus,
  setupAndroidNotificationChannel,
  addPushNotificationActionListener,
  addPushNotificationReceivedListener,
  onPushPermissionGranted,
  getAndClearRetainedColdStartAction,
  parseNotificationData,
  restorePushRegistrationIfGranted,
  handleAuthIdentityTransition,
  handlePermissionRevoked,
  flushPendingPushCleanups,
  type PushNotificationPayloadData,
  type ParsedNotificationAction,
} from '../lib/notifications';

export interface ForegroundBannerState {
  id: string;
  title: string;
  body: string;
  type?: string;
  data: PushNotificationPayloadData;
  receivedAt: number;
}

export interface PushNotificationCoordinatorProps {
  onNotificationReceivedForTest?: (notification: PushNotificationSchema) => void;
  onActionDispatchedForTest?: (action: ParsedNotificationAction) => void;
  onBannerShownForTest?: (banner: ForegroundBannerState) => void;
  onBannerDismissedForTest?: () => void;
  bannerAutoDismissMs?: number;
}

/**
 * Derives a human-friendly fallback title based on notification type when raw title is missing.
 */
export function resolveBannerTitle(
  rawTitle: string | undefined,
  data: PushNotificationPayloadData
): string {
  if (typeof rawTitle === 'string' && rawTitle.trim()) {
    return rawTitle.trim();
  }
  const type = (data.type || '').toUpperCase();
  switch (type) {
    case 'CALLED':
      return "It's Your Turn!";
    case 'NEXT':
      return "You're Up Next!";
    case 'CLOSER':
      return 'Queue Update';
    case 'ANNOUNCEMENT':
      return 'Announcement';
    case 'APPOINTMENT':
      return 'Appointment Update';
    default:
      return 'QueueFlow Notification';
  }
}

/**
 * Derives a safe fallback body when raw notification body is missing.
 */
export function resolveBannerBody(rawBody: string | undefined): string {
  if (typeof rawBody === 'string' && rawBody.trim()) {
    return rawBody.trim();
  }
  return 'You have a new update in QueueFlow.';
}

function renderBannerIcon(type?: string) {
  const normalized = (type || '').toUpperCase();
  if (normalized === 'APPOINTMENT') {
    return <Calendar className="w-5 h-5 text-indigo-400" aria-hidden="true" />;
  }
  if (normalized === 'ANNOUNCEMENT') {
    return <Radio className="w-5 h-5 text-purple-400" aria-hidden="true" />;
  }
  if (normalized === 'CALLED') {
    return <Bell className="w-5 h-5 text-amber-400 animate-pulse" aria-hidden="true" />;
  }
  return <Bell className="w-5 h-5 text-cyan-400" aria-hidden="true" />;
}

/**
 * Root-level coordinator that manages native Android push notification listeners,
 * cold-start/background tap event consumption, payload normalization, auth synchronization,
 * in-app foreground notification feedback, and deep-link navigation.
 */
export const PushNotificationCoordinator: React.FC<PushNotificationCoordinatorProps> = ({
  onNotificationReceivedForTest,
  onActionDispatchedForTest,
  onBannerShownForTest,
  onBannerDismissedForTest,
  bannerAutoDismissMs = 6000,
}) => {
  const { user, loading: authLoading } = useAuth();
  const { openTicketDetail, openAppointmentDetail, pushRoute, selectTab } = useNavigation();

  const listenerHandlesRef = useRef<PluginListenerHandle[]>([]);
  const isAttachingRef = useRef<boolean>(false);
  const isAttachedRef = useRef<boolean>(false);
  const pendingActionRef = useRef<ParsedNotificationAction | null>(null);
  const lastActionRef = useRef<{ key: string; timestamp: number } | null>(null);
  const prevUidRef = useRef<string | undefined>(user?.uid);
  const permissionGrantedRef = useRef<boolean>(false);
  const authStateRef = useRef<{ authLoading: boolean; uid: string | null }>({
    authLoading,
    uid: user?.uid ?? null,
  });

  // In-app foreground banner state and timer
  const [activeBanner, setActiveBanner] = useState<ForegroundBannerState | null>(null);
  const autoDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissBanner = useCallback(() => {
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
    setActiveBanner(null);
    onBannerDismissedForTest?.();
  }, [onBannerDismissedForTest]);

  // Ensure timer cleanup on unmount
  useEffect(() => {
    return () => {
      if (autoDismissTimerRef.current) {
        clearTimeout(autoDismissTimerRef.current);
        autoDismissTimerRef.current = null;
      }
    };
  }, []);

  // Pure action dispatcher with strict validation and 1.5s rapid-tap debounce
  const dispatchAction = useCallback(
    (action: ParsedNotificationAction) => {
      const data = action.data || {};
      const type = (data.type || '').toUpperCase();
      const eventId = data.eventId?.trim();
      const ticketId = data.ticketId?.trim();
      const announcementId = data.announcementId?.trim();

      // Debounce identical action taps within 1500ms
      const actionKey = `${action.actionId || 'tap'}:${type}:${eventId || ''}:${ticketId || ''}:${announcementId || ''}`;
      const now = Date.now();
      if (
        lastActionRef.current &&
        lastActionRef.current.key === actionKey &&
        now - lastActionRef.current.timestamp < 1500
      ) {
        return;
      }
      lastActionRef.current = { key: actionKey, timestamp: now };

      onActionDispatchedForTest?.(action);

      // Route queue proximity / turn alerts to ticket detail
      if (type === 'CLOSER' || type === 'NEXT' || type === 'CALLED') {
        if (eventId && ticketId) {
          openTicketDetail(eventId, ticketId);
          return;
        }
        // Fallback if missing required ticket or event ID
        selectTab('activity');
        return;
      }

      // Route appointment alerts to appointment detail view
      if (type === 'APPOINTMENT') {
        if (eventId && ticketId) {
          openAppointmentDetail(eventId, ticketId);
          return;
        }
        // Fallback if missing required appointment ticket or event ID
        selectTab('activity');
        return;
      }

      // Route announcements directly to the target event detail screen (fallback to activity if missing eventId)
      if (type === 'ANNOUNCEMENT') {
        if (eventId) {
          pushRoute({ name: 'event-detail', eventId });
          return;
        }
        selectTab('activity');
        return;
      }

      // Safe fallback for malformed or unknown notification types
      selectTab('activity');
    },
    [openTicketDetail, openAppointmentDetail, pushRoute, selectTab, onActionDispatchedForTest]
  );

  // Action callback passed to Capacitor pushNotificationActionPerformed
  const handleActionPerformed = useCallback(
    (action: ParsedNotificationAction) => {
      if (authLoading) {
        pendingActionRef.current = action;
        return;
      }

      if (user) {
        dispatchAction(action);
      } else {
        // If auth resolved with no user (e.g. cold start auto-provision in progress), buffer action
        pendingActionRef.current = action;
      }
    },
    [authLoading, user, dispatchAction]
  );

  // Foreground notification received handler (presents banner without forcing navigation)
  const handleNotificationReceived = useCallback(
    (notification: PushNotificationSchema) => {
      onNotificationReceivedForTest?.(notification);

      const payloadData = parseNotificationData(notification);
      const title = resolveBannerTitle(notification.title, payloadData);
      const body = resolveBannerBody(notification.body);
      const bannerId =
        notification.id || `banner_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const banner: ForegroundBannerState = {
        id: bannerId,
        title,
        body,
        type: payloadData.type,
        data: payloadData,
        receivedAt: Date.now(),
      };

      // Clear existing auto-dismiss timer before showing replacement banner
      if (autoDismissTimerRef.current) {
        clearTimeout(autoDismissTimerRef.current);
        autoDismissTimerRef.current = null;
      }

      setActiveBanner(banner);
      onBannerShownForTest?.(banner);

      const autoDismissMs = bannerAutoDismissMs ?? 6000;
      if (autoDismissMs > 0) {
        autoDismissTimerRef.current = setTimeout(() => {
          setActiveBanner(null);
          onBannerDismissedForTest?.();
        }, autoDismissMs);
      }
    },
    [
      onNotificationReceivedForTest,
      onBannerShownForTest,
      onBannerDismissedForTest,
      bannerAutoDismissMs,
    ]
  );

  // Banner tap navigates using validated routing logic
  const handleBannerClick = useCallback(() => {
    if (!activeBanner) return;
    const banner = activeBanner;
    dismissBanner();

    const action: ParsedNotificationAction = {
      actionId: 'foreground-banner-tap',
      title: banner.title,
      body: banner.body,
      data: banner.data,
      targetInternalUrl: banner.data.url,
    };
    handleActionPerformed(action);
  }, [activeBanner, dismissBanner, handleActionPerformed]);

  // Keep latest action handler references accessible to persistent listeners
  const handleActionRef = useRef(handleActionPerformed);
  const handleReceivedRef = useRef(handleNotificationReceived);

  useEffect(() => {
    handleActionRef.current = handleActionPerformed;
  }, [handleActionPerformed]);

  useEffect(() => {
    handleReceivedRef.current = handleNotificationReceived;
  }, [handleNotificationReceived]);

  // Handle auth readiness, UID changes, and auth-synchronized push registration restoration
  useEffect(() => {
    authStateRef.current = { authLoading, uid: user?.uid ?? null };

    // Detect account switch or signout
    if (!user && prevUidRef.current) {
      // User signed out: wipe pending actions, reset debounce state, and clear active registration ownership
      pendingActionRef.current = null;
      lastActionRef.current = null;
      prevUidRef.current = undefined;
      handleAuthIdentityTransition(null);
    } else if (user && prevUidRef.current && user.uid !== prevUidRef.current) {
      // User switched to another account: wipe pending actions and invalidate prior user's registration state
      pendingActionRef.current = null;
      lastActionRef.current = null;
      prevUidRef.current = user.uid;
      handleAuthIdentityTransition(user.uid);
    } else if (user && !prevUidRef.current) {
      // Cold-start session initialization: record initial UID without discarding pending cold-start action
      prevUidRef.current = user.uid;
    }

    // When auth is ready and user is authenticated, drain pending action, flush any pending cleanups for this UID,
    // and restore granted push registration
    if (!authLoading && user) {
      if (pendingActionRef.current) {
        const pending = pendingActionRef.current;
        pendingActionRef.current = null;
        dispatchAction(pending);
      }

      void flushPendingPushCleanups(user.uid).finally(() => {
        if (permissionGrantedRef.current && isNativeAndroid() && isPushPluginAvailable()) {
          void restorePushRegistrationIfGranted({
            expectedUid: user.uid,
            permissionAlreadyGranted: true,
          });
        }
      });
    }
  }, [authLoading, user, dispatchAction]);

  // Mount effect: check existing permission without prompting, attach if granted, reconcile on foreground resume
  useEffect(() => {
    let isRunActive = true;
    let appStateHandle: PluginListenerHandle | null = null;

    const attachAndRestore = async () => {
      if (!isNativeAndroid() || isAttachedRef.current || isAttachingRef.current) {
        return;
      }

      isAttachingRef.current = true;
      try {
        await setupAndroidNotificationChannel();
        if (!isRunActive) {
          isAttachingRef.current = false;
          return;
        }

        const [actionHandle, receivedHandle] = await Promise.all([
          addPushNotificationActionListener((action) => {
            handleActionRef.current(action);
          }),
          addPushNotificationReceivedListener((notification) => {
            handleReceivedRef.current(notification);
          }),
        ]);

        // Cleanup race protection: if effect unmounted while promises were resolving, remove handles immediately
        if (!isRunActive) {
          actionHandle?.remove();
          receivedHandle?.remove();
          isAttachingRef.current = false;
          return;
        }

        if (actionHandle) listenerHandlesRef.current.push(actionHandle);
        if (receivedHandle) listenerHandlesRef.current.push(receivedHandle);
        isAttachedRef.current = true;

        // Drain any retained cold-start action that arrived before handler was wired
        const retained = getAndClearRetainedColdStartAction();
        if (retained) {
          handleActionRef.current(retained);
        }

        // Restore or refresh token after action/received listeners are cleanly attached
        const { authLoading: isAuthBusy, uid } = authStateRef.current;
        if (isRunActive && !isAuthBusy && uid) {
          void restorePushRegistrationIfGranted({
            expectedUid: uid,
            permissionAlreadyGranted: true,
          });
        }
      } catch (err) {
        console.warn('[QueueFlow Coordinator] Failed to attach push listeners:', err);
      } finally {
        isAttachingRef.current = false;
      }
    };

    // 1. Check existing permission once without prompting; revoke stale installation if OS permission is absent
    checkPushPermissionStatus().then((status) => {
      if (!isRunActive) return;
      permissionGrantedRef.current = status === 'granted';
      if (status === 'granted') {
        void attachAndRestore();
      } else if (status === 'denied' || status === 'prompt') {
        void handlePermissionRevoked(status);
      }
    });

    // 2. Subscribe to user-initiated permission grant (from PushNotificationCard)
    const unsubscribe = onPushPermissionGranted(() => {
      if (!isRunActive) return;
      permissionGrantedRef.current = true;
      void attachAndRestore();
    });

    // 3. Reconcile permission and token registration when resuming from background
    try {
      if (
        isNativeAndroid() &&
        Capacitor.isPluginAvailable('App') &&
        typeof App?.addListener === 'function'
      ) {
        App.addListener('appStateChange', ({ isActive }) => {
          if (!isRunActive || !isActive) return;
          void checkPushPermissionStatus().then((status) => {
            if (!isRunActive) return;
            permissionGrantedRef.current = status === 'granted';
            if (status === 'granted') {
              void attachAndRestore();
              const { authLoading: isAuthBusy, uid } = authStateRef.current;
              if (!isAuthBusy && uid) {
                void flushPendingPushCleanups(uid).finally(() => {
                  if (!isRunActive) return;
                  void restorePushRegistrationIfGranted({
                    expectedUid: uid,
                    permissionAlreadyGranted: true,
                  });
                });
              }
            } else if (status === 'denied' || status === 'prompt') {
              void handlePermissionRevoked(status);
            }
          });
        })
          .then((handle) => {
            if (!isRunActive) {
              void handle.remove();
            } else {
              appStateHandle = handle;
            }
          })
          .catch(() => {});
      }
    } catch {
      // App plugin listener unavailable in non-native/test contexts
    }

    return () => {
      isRunActive = false;
      permissionGrantedRef.current = false;
      unsubscribe();
      if (appStateHandle) {
        try {
          void appStateHandle.remove();
        } catch {
          // ignore cleanup errors
        }
        appStateHandle = null;
      }
      // Clean up explicit listener handles on component unmount
      for (const handle of listenerHandlesRef.current) {
        try {
          handle.remove();
        } catch {
          // ignore cleanup errors
        }
      }
      listenerHandlesRef.current = [];
      isAttachedRef.current = false;
      isAttachingRef.current = false;
    };
  }, []);

  if (!activeBanner) {
    return null;
  }

  const isUrgent = activeBanner.type === 'CALLED';

  return (
    <div
      className="fixed top-0 inset-x-0 z-50 p-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] flex justify-center pointer-events-none"
      data-testid="foreground-banner-container"
    >
      <aside
        role={isUrgent ? 'alert' : 'status'}
        aria-live={isUrgent ? 'assertive' : 'polite'}
        aria-label={`Notification: ${activeBanner.title}`}
        data-testid="foreground-notification-banner"
        className="pointer-events-auto max-w-md w-full rounded-2xl bg-[#131127]/95 backdrop-blur-xl border border-cyan-500/40 shadow-xl shadow-cyan-950/40 p-3.5 flex items-center justify-between gap-3 text-left transition-all"
      >
        <button
          type="button"
          onClick={handleBannerClick}
          data-testid="foreground-banner-action-button"
          className="flex-1 flex items-center gap-3 min-w-0 bg-transparent border-0 p-0 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-xl"
          aria-label={`Open update: ${activeBanner.title}`}
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
            {renderBannerIcon(activeBanner.type)}
          </div>
          <div className="flex-1 min-w-0">
            <p
              className="text-xs font-bold text-white truncate"
              data-testid="foreground-banner-title"
            >
              {activeBanner.title}
            </p>
            <p
              className="text-xs text-slate-300 line-clamp-2 mt-0.5 leading-snug"
              data-testid="foreground-banner-body"
            >
              {activeBanner.body}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismissBanner();
          }}
          aria-label="Dismiss notification"
          data-testid="dismiss-foreground-banner"
          className="w-10 h-10 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 active:bg-white/20 transition-colors flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 cursor-pointer min-h-[44px] min-w-[44px]"
        >
          <X className="w-4 h-4" />
        </button>
      </aside>
    </div>
  );
};
