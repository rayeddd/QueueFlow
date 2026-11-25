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
} from 'lucide-react';
import {
  isNativeAndroid,
  isPushPluginAvailable,
  checkPushPermissionStatus,
  requestAndRegisterPushNotifications,
  unregisterPushNotifications,
  cancelPushRegistration,
  getRegisteredTokenHash,
  subscribeToPushState,
  sanitizePushErrorMessage,
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
} from '../lib/notifications';

import type { NavTab } from '../context/NavigationContext';

interface PushNotificationCardProps {
  onNavigateToTab?: (tab: NavTab) => void;
  onOpenTicketDetail?: (eventId: string, ticketId: string) => void;
}

export const PushNotificationCard: React.FC<PushNotificationCardProps> = () => {
  const isAndroid = isNativeAndroid();
  const pluginAvailable = typeof isPushPluginAvailable === 'function' ? isPushPluginAvailable() : isAndroid;
  const pushSupported = isAndroid && pluginAvailable;

  const sanitize = useCallback(
    (err: unknown, fallback: string) =>
      typeof sanitizePushErrorMessage === 'function'
        ? sanitizePushErrorMessage(err, fallback)
        : err instanceof Error && err.message
        ? err.message
        : fallback,
    []
  );

  const [permission, setPermission] = useState<string>(() =>
    !isAndroid ? 'unsupported' : !pluginAvailable ? 'plugin-unavailable' : 'checking'
  );
  const [isRegistered, setIsRegistered] = useState<boolean>(false);
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Check initial permission status, existing token hash, and subscribe to live push state
  useEffect(() => {
    let mounted = true;
    const unsubscribe =
      typeof subscribeToPushState === 'function'
        ? subscribeToPushState((snapshot) => {
            if (!mounted) return;
            setPermission(snapshot.permission);
            setIsRegistered(snapshot.isRegistered);
            setTokenHash(snapshot.tokenHash);
          })
        : () => {};

    checkPushPermissionStatus()
      .then((status) => {
        if (!mounted) return;
        setPermission(status);
        const existingHash = getRegisteredTokenHash();
        if (existingHash && status === 'granted') {
          setIsRegistered(true);
          setTokenHash(existingHash);
        } else {
          setIsRegistered(false);
          setTokenHash(null);
        }
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setPermission('error');
        setIsRegistered(false);
        setTokenHash(null);
        setError(sanitize(err, 'Unable to check notification permissions.'));
      });

    return () => {
      mounted = false;
      unsubscribe();
      cancelPushRegistration();
    };
  }, [sanitize]);

  const handleEnablePush = useCallback(async () => {
    if (!pushSupported || permission === 'denied' || permission === 'plugin-unavailable') {
      return;
    }

    setLoading(true);
    setFeedback(null);
    setError(null);

    try {
      const result = await requestAndRegisterPushNotifications({
        onTokenRegistered: (hash: string) => {
          setIsRegistered(true);
          setTokenHash(hash);
          setFeedback('Device successfully registered for FCM notifications.');
        },
        onError: (err: string) => {
          setError(sanitize(err, 'Push registration failed.'));
          setIsRegistered(false);
        },
      });

      setPermission(result.permission || 'error');
      if (result.isRegistered) {
        setIsRegistered(true);
        if (result.registeredTokenHash) {
          setTokenHash(result.registeredTokenHash);
        }
        setFeedback('Device successfully registered for FCM notifications.');
      } else {
        setIsRegistered(false);
        if (
          result.error &&
          result.permission !== 'denied' &&
          result.permission !== 'unsupported' &&
          result.permission !== 'plugin-unavailable'
        ) {
          setError(sanitize(result.error, 'Push registration failed.'));
        }
      }
    } catch (err: unknown) {
      setPermission('error');
      setError(sanitize(err, 'Push registration failed.'));
      setIsRegistered(false);
    } finally {
      setLoading(false);
    }
  }, [permission, pushSupported, sanitize]);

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
        setError(sanitize(res.error, 'Failed to unregister device.'));
      }
    } catch (err: unknown) {
      setError(sanitize(err, 'Unregistration failed.'));
    } finally {
      setLoading(false);
    }
  }, [sanitize]);

  const renderPermissionLabel = () => {
    switch (permission) {
      case 'granted':
        return (
          <span className="text-emerald-400 flex items-center space-x-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Granted</span>
          </span>
        );
      case 'denied':
        return (
          <span className="text-rose-400 flex items-center space-x-1">
            <XCircle className="w-3.5 h-3.5" />
            <span>Denied</span>
          </span>
        );
      case 'prompt':
      case 'prompt-with-rationale':
        return <span className="text-amber-400">Not Requested</span>;
      case 'unsupported':
        return <span className="text-slate-400">Android Only</span>;
      case 'plugin-unavailable':
        return <span className="text-amber-400">Unavailable</span>;
      case 'auth-required':
        return <span className="text-amber-400">Sign-In Required</span>;
      case 'checking':
        return <span className="text-slate-400">Checking...</span>;
      default:
        return (
          <span className="text-rose-400 flex items-center space-x-1">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Unavailable / Error</span>
          </span>
        );
    }
  };

  const isPluginMissing = isAndroid && (!pluginAvailable || permission === 'plugin-unavailable');
  const isUnsupportedPlatform = !isAndroid || permission === 'unsupported';
  const showAndroidChannelRow = pushSupported && permission !== 'plugin-unavailable';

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
            showAndroidChannelRow
              ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60'
              : 'bg-amber-950 text-amber-400 border border-amber-800/60'
          }`}
        >
          {!isAndroid ? 'Web / Preview' : isPluginMissing ? 'Plugin Unavailable' : 'Android Native'}
        </span>
      </div>

      {feedback && (
        <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-800/80 text-emerald-300 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center space-x-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {isUnsupportedPlatform && (
        <div
          role="status"
          className="p-3 rounded-xl bg-slate-950/80 border border-amber-500/20 text-slate-300 text-xs space-y-1"
        >
          <div className="font-semibold text-amber-300">
            Push notifications unavailable on this platform
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Native Android push alerts are not available in this runtime. Explore and My Activity continue to work normally.
          </p>
        </div>
      )}

      {!isUnsupportedPlatform && isPluginMissing && (
        <div
          role="status"
          className="p-3 rounded-xl bg-slate-950/80 border border-amber-500/20 text-slate-300 text-xs space-y-1"
        >
          <div className="font-semibold text-amber-300">
            Native push plugin unavailable
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Push registration is unavailable in this app installation because the native Android push plugin is not active. Explore and live queue tracking in My Activity continue to work normally.
          </p>
        </div>
      )}

      {!isUnsupportedPlatform && !isPluginMissing && permission === 'denied' && (
        <div
          role="status"
          className="p-3 rounded-xl bg-slate-950/80 border border-rose-500/20 text-slate-300 text-xs space-y-1"
        >
          <div className="font-semibold text-rose-300">
            Notifications blocked in Android settings
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Notification permission is denied. To re-enable alerts, open Android Settings -&gt; Apps -&gt; QueueFlow -&gt; Notifications. Live queue tracking in My Activity continues to work normally.
          </p>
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

        {showAndroidChannelRow && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Notification Channel:</span>
            <span className="font-mono text-[11px] text-cyan-300">{QUEUEFLOW_NOTIFICATION_CHANNEL_ID}</span>
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Permission:</span>
          <span className="font-semibold">{renderPermissionLabel()}</span>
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
            disabled={loading || !pushSupported || permission === 'denied' || permission === 'plugin-unavailable'}
            className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>
              {loading
                ? 'Registering...'
                : permission === 'denied'
                ? 'Blocked in Android Settings'
                : isUnsupportedPlatform
                ? 'Available in Android App'
                : isPluginMissing
                ? 'Plugin Unavailable'
                : 'Enable Notifications'}
            </span>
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
    </section>
  );
};
