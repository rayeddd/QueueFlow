import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  BellRing,
  BellOff,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Smartphone,
  Radio,
  ExternalLink,
} from 'lucide-react';
import {
  isNativeAndroid,
  checkPushPermissionStatus,
  requestAndRegisterPushNotifications,
  unregisterPushNotifications,
  getRegisteredTokenHash,
  initPushIfGranted,
  type ParsedNotificationAction,
} from '../lib/notifications';
import type { PushNotificationSchema } from '@capacitor/push-notifications';

import type { NavTab } from '../context/NavigationContext';

interface PushNotificationCardProps {
  onNavigateToTab?: (tab: NavTab) => void;
  onOpenTicketDetail?: (eventId: string, ticketId: string) => void;
}

export const PushNotificationCard: React.FC<PushNotificationCardProps> = ({
  onNavigateToTab,
  onOpenTicketDetail,
}) => {
  const isAndroid = isNativeAndroid();

  const [permission, setPermission] = useState<string>('checking');
  const [isRegistered, setIsRegistered] = useState<boolean>(false);
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live notification state for testing/observability
  const [lastNotification, setLastNotification] = useState<{
    title?: string;
    body?: string;
    data?: Record<string, unknown>;
    timestamp: string;
    source: 'foreground' | 'action';
  } | null>(null);

  // Check initial permission status and initialize listeners if already granted
  useEffect(() => {
    let mounted = true;
    checkPushPermissionStatus().then(async (status) => {
      if (!mounted) return;
      setPermission(status);
      const existingHash = getRegisteredTokenHash();
      if (existingHash) {
        setIsRegistered(true);
        setTokenHash(existingHash);
      }
      if (status === 'granted') {
        await initPushIfGranted({
          onNotificationReceived: (notification: PushNotificationSchema) => {
            if (mounted) {
              setLastNotification({
                title: notification.title,
                body: notification.body,
                data: notification.data,
                timestamp: new Date().toLocaleTimeString(),
                source: 'foreground',
              });
            }
          },
          onNotificationActionPerformed: (action: ParsedNotificationAction) => {
            if (mounted) {
              setLastNotification({
                title: action.title,
                body: action.body,
                data: action.data as Record<string, unknown>,
                timestamp: new Date().toLocaleTimeString(),
                source: 'action',
              });
              if (action.data.ticketId) {
                if (action.data.eventId && onOpenTicketDetail) {
                  onOpenTicketDetail(action.data.eventId, action.data.ticketId);
                } else if (onNavigateToTab) {
                  onNavigateToTab('activity');
                }
              }
            }
          },
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, [onNavigateToTab, onOpenTicketDetail]);

  const handleEnablePush = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    setError(null);

    try {
      const result = await requestAndRegisterPushNotifications({
        onNotificationReceived: (notification: PushNotificationSchema) => {
          setLastNotification({
            title: notification.title,
            body: notification.body,
            data: notification.data,
            timestamp: new Date().toLocaleTimeString(),
            source: 'foreground',
          });
        },
        onNotificationActionPerformed: (action: ParsedNotificationAction) => {
          setLastNotification({
            title: action.title,
            body: action.body,
            data: action.data as Record<string, unknown>,
            timestamp: new Date().toLocaleTimeString(),
            source: 'action',
          });

          // If notification contains a ticketId, navigate to detail or activity tab
          if (action.data.ticketId) {
            if (action.data.eventId && onOpenTicketDetail) {
              onOpenTicketDetail(action.data.eventId, action.data.ticketId);
            } else if (onNavigateToTab) {
              onNavigateToTab('activity');
            }
          }
        },
        onTokenRegistered: (hash: string) => {
          setIsRegistered(true);
          setTokenHash(hash);
          setFeedback('Device successfully registered for FCM notifications.');
        },
        onError: (err: string) => {
          setError(err);
        },
      });

      setPermission(result.permission);
      if (!result.isRegistered && result.error) {
        setError(result.error);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Push registration failed');
    } finally {
      setLoading(false);
    }
  }, [onNavigateToTab, onOpenTicketDetail]);

  const handleUnregister = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    setError(null);

    try {
      const res = await unregisterPushNotifications();
      if (res.success) {
        setIsRegistered(false);
        setTokenHash(null);
        setFeedback('Device unregistered from push notifications.');
      } else {
        setError(res.error || 'Failed to unregister device');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unregistration failed');
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3.5 shadow-xl shadow-black/30">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Bell className="w-4 h-4 text-cyan-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Native Android FCM Push
          </h3>
        </div>
        <span
          className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
            isAndroid
              ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60'
              : 'bg-amber-950 text-amber-400 border border-amber-800/60'
          }`}
        >
          {isAndroid ? 'Android Native' : 'Web / Preview'}
        </span>
      </div>

      {feedback && (
        <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-800/80 text-emerald-300 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-2 bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Platform:</span>
          <span className="font-semibold text-white flex items-center space-x-1">
            <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
            <span>{isAndroid ? 'Android (Capacitor 8)' : 'Web Browser Preview'}</span>
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Notification Channel:</span>
          <span className="font-mono text-[11px] text-cyan-300">queueflow_alerts</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Permission:</span>
          <span className="font-semibold">
            {permission === 'granted' && (
              <span className="text-emerald-400 flex items-center space-x-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Granted</span>
              </span>
            )}
            {permission === 'denied' && (
              <span className="text-rose-400 flex items-center space-x-1">
                <XCircle className="w-3.5 h-3.5" />
                <span>Denied</span>
              </span>
            )}
            {(permission === 'prompt' || permission === 'prompt-with-rationale') && (
              <span className="text-amber-400">Not Requested</span>
            )}
            {permission === 'unsupported' && (
              <span className="text-slate-500">Android Only</span>
            )}
            {permission === 'checking' && (
              <span className="text-slate-400">Checking...</span>
            )}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Registration State:</span>
          <span className="font-semibold">
            {isRegistered ? (
              <span className="text-emerald-400 flex items-center space-x-1">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>Active</span>
              </span>
            ) : (
              <span className="text-slate-500">Inactive</span>
            )}
          </span>
        </div>

        {tokenHash && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Token Hash:</span>
            <span
              className="font-mono text-[10px] text-slate-300 select-all max-w-[170px] truncate"
              title={tokenHash}
            >
              {tokenHash.slice(0, 12)}...{tokenHash.slice(-8)}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Controls */}
      <div className="flex items-center space-x-2 pt-1">
        {!isRegistered ? (
          <button
            onClick={handleEnablePush}
            disabled={loading || !isAndroid}
            className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>{loading ? 'Registering...' : 'Enable Notifications'}</span>
          </button>
        ) : (
          <button
            onClick={handleUnregister}
            disabled={loading}
            className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-xs flex items-center justify-center space-x-1.5 transition-all disabled:opacity-50"
          >
            <BellOff className="w-3.5 h-3.5 text-slate-400" />
            <span>{loading ? 'Updating...' : 'Disable Notifications'}</span>
          </button>
        )}
      </div>

      {/* Observability: Last Received Push (for Emulator verification) */}
      {lastNotification && (
        <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-800/50 space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-indigo-300 font-semibold">
            <span className="flex items-center space-x-1">
              <BellRing className="w-3.5 h-3.5" />
              <span>Latest Alert ({lastNotification.source})</span>
            </span>
            <span className="text-[10px] text-indigo-400/80 font-mono">
              {lastNotification.timestamp}
            </span>
          </div>
          <div className="text-white font-medium">{lastNotification.title}</div>
          <div className="text-slate-300 text-[11px]">{lastNotification.body}</div>
          {lastNotification.data && Object.keys(lastNotification.data).length > 0 && (
            <div className="mt-1 pt-1 border-t border-indigo-800/40 text-[10px] font-mono text-cyan-300">
              Payload: {JSON.stringify(lastNotification.data)}
            </div>
          )}
          {Boolean(lastNotification.data?.ticketId) && (
            <button
              onClick={() => {
                const tId = lastNotification.data?.ticketId as string;
                const eId = lastNotification.data?.eventId as string;
                if (eId && tId && onOpenTicketDetail) {
                  onOpenTicketDetail(eId, tId);
                } else if (onNavigateToTab) {
                  onNavigateToTab('activity');
                }
              }}
              className="mt-1 text-[11px] text-cyan-400 hover:text-cyan-300 font-medium flex items-center space-x-1"
            >
              <span>
                {lastNotification.data?.eventId && onOpenTicketDetail
                  ? 'Open Ticket Details'
                  : 'View in My Activity'}
              </span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </section>
  );
};
