import React, { useEffect, useRef, useCallback } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import type { PushNotificationSchema } from '@capacitor/push-notifications';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import {
  isNativeAndroid,
  checkPushPermissionStatus,
  setupAndroidNotificationChannel,
  addPushNotificationActionListener,
  addPushNotificationReceivedListener,
  onPushPermissionGranted,
  getAndClearRetainedColdStartAction,
  type ParsedNotificationAction,
} from '../lib/notifications';

export interface PushNotificationCoordinatorProps {
  onNotificationReceivedForTest?: (notification: PushNotificationSchema) => void;
  onActionDispatchedForTest?: (action: ParsedNotificationAction) => void;
}

/**
 * Root-level coordinator that manages native Android push notification listeners,
 * cold-start/background tap event consumption, payload normalization, auth synchronization,
 * and deep-link navigation.
 */
export const PushNotificationCoordinator: React.FC<PushNotificationCoordinatorProps> = ({
  onNotificationReceivedForTest,
  onActionDispatchedForTest,
}) => {
  const { user, loading: authLoading } = useAuth();
  const { openTicketDetail, selectTab } = useNavigation();

  const listenerHandlesRef = useRef<PluginListenerHandle[]>([]);
  const isAttachingRef = useRef<boolean>(false);
  const isAttachedRef = useRef<boolean>(false);
  const pendingActionRef = useRef<ParsedNotificationAction | null>(null);
  const lastActionRef = useRef<{ key: string; timestamp: number } | null>(null);
  const prevUidRef = useRef<string | undefined>(user?.uid);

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

      // Route announcements to attendee activity tab (mobile has no EventDetailScreen)
      if (type === 'ANNOUNCEMENT') {
        if (eventId && announcementId) {
          selectTab('activity');
          return;
        }
        selectTab('activity');
        return;
      }

      // Safe fallback for malformed or unknown notification types
      selectTab('activity');
    },
    [openTicketDetail, selectTab, onActionDispatchedForTest]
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

  // Foreground notification received handler (never navigates)
  const handleNotificationReceived = useCallback(
    (notification: PushNotificationSchema) => {
      onNotificationReceivedForTest?.(notification);
    },
    [onNotificationReceivedForTest]
  );

  // Keep latest action handler references accessible to persistent listeners
  const handleActionRef = useRef(handleActionPerformed);
  const handleReceivedRef = useRef(handleNotificationReceived);

  useEffect(() => {
    handleActionRef.current = handleActionPerformed;
  }, [handleActionPerformed]);

  useEffect(() => {
    handleReceivedRef.current = handleNotificationReceived;
  }, [handleNotificationReceived]);

  // Handle auth readiness and UID changes for pending actions
  useEffect(() => {
    // Detect account switch or signout
    if (!user && prevUidRef.current) {
      // User signed out: wipe pending actions and reset debounce state
      pendingActionRef.current = null;
      lastActionRef.current = null;
      prevUidRef.current = undefined;
    } else if (user && prevUidRef.current && user.uid !== prevUidRef.current) {
      // User switched to another account: wipe pending actions to prevent data leakage
      pendingActionRef.current = null;
      lastActionRef.current = null;
      prevUidRef.current = user.uid;
    } else if (user && !prevUidRef.current) {
      // Cold-start session initialization: record initial UID without discarding pending cold-start action
      prevUidRef.current = user.uid;
    }

    // When auth is ready and user is authenticated, drain pending action
    if (!authLoading && user && pendingActionRef.current) {
      const pending = pendingActionRef.current;
      pendingActionRef.current = null;
      dispatchAction(pending);
    }
  }, [authLoading, user, dispatchAction]);

  // Mount effect: check existing permission without prompting, attach if granted, or listen for grant
  useEffect(() => {
    let isRunActive = true;

    const attach = async () => {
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
      } catch (err) {
        console.warn('[QueueFlow Coordinator] Failed to attach push listeners:', err);
      } finally {
        isAttachingRef.current = false;
      }
    };

    // 1. Check existing permission without prompting
    checkPushPermissionStatus().then((status) => {
      if (!isRunActive) return;
      if (status === 'granted') {
        attach();
      }
    });

    // 2. Subscribe to user-initiated permission grant (from PushNotificationCard)
    const unsubscribe = onPushPermissionGranted(() => {
      if (!isRunActive) return;
      attach();
    });

    return () => {
      isRunActive = false;
      unsubscribe();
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

  return null;
};
