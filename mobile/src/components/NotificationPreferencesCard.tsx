import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sliders,
  Users,
  Megaphone,
  Calendar,
  AlertCircle,
  RefreshCw,
  Loader2,
  Volume2,
  ChevronDown,
  ChevronUp,
  Info,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import {
  useNotificationPreferences,
  type NotificationCategoryPreferences,
} from '../hooks/useNotificationPreferences';
import {
  isNativeAndroid,
  isPushPluginAvailable,
  checkPushPermissionStatus,
  getRegisteredTokenHash,
  subscribeToPushState,
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID,
} from '../lib/notifications';
import { useAuth } from '../context/AuthContext';

interface ToggleSwitchProps {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  id,
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:ring-offset-slate-900 min-h-[44px] min-w-[44px] items-center px-0.5 disabled:opacity-40 disabled:cursor-not-allowed ${
        checked ? 'bg-indigo-600' : 'bg-slate-700'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
};

export interface NotificationPreferencesCardProps {
  initialShowChannelHelp?: boolean;
}

export const NotificationPreferencesCard: React.FC<NotificationPreferencesCardProps> = ({
  initialShowChannelHelp = false,
}) => {
  const { user, isAnonymous } = useAuth();
  const { categories, loading, error, isUpdating, updateCategory, refresh } =
    useNotificationPreferences();

  const isAndroid = isNativeAndroid();
  const pluginAvailable = typeof isPushPluginAvailable === 'function' ? isPushPluginAvailable() : isAndroid;

  const [deviceRegistered, setDeviceRegistered] = useState<boolean>(() => {
    return Boolean(isAndroid && pluginAvailable && getRegisteredTokenHash());
  });
  const [permissionStatus, setPermissionStatus] = useState<string>(() => {
    if (!isAndroid) return 'unsupported';
    if (!pluginAvailable) return 'plugin-unavailable';
    return 'checking';
  });
  const [showChannelHelp, setShowChannelHelp] = useState<boolean>(initialShowChannelHelp);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear timeout on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  // Clear success indicator immediately whenever an error occurs or a new mutation begins
  useEffect(() => {
    if (error || isUpdating) {
      setSuccessToast(null);
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = null;
      }
    }
  }, [error, isUpdating]);

  // Check device registration, permission status, and subscribe to live push state changes
  useEffect(() => {
    let mounted = true;
    const unsubscribe =
      typeof subscribeToPushState === 'function'
        ? subscribeToPushState((snapshot) => {
            if (!mounted) return;
            setPermissionStatus(snapshot.permission);
            setDeviceRegistered(snapshot.isRegistered);
          })
        : () => {};

    checkPushPermissionStatus()
      .then((perm) => {
        if (!mounted) return;
        setPermissionStatus(perm);
        const hash = getRegisteredTokenHash();
        setDeviceRegistered(Boolean(hash && perm === 'granted'));
      })
      .catch(() => {
        if (!mounted) return;
        setPermissionStatus('error');
        setDeviceRegistered(false);
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const handleToggle = useCallback(
    async (category: keyof NotificationCategoryPreferences, newValue: boolean) => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = null;
      }
      setSuccessToast(null);

      // Await authoritative server confirmation (updateCategory returns true only after server confirmation)
      const confirmed = await updateCategory(category, newValue);
      if (confirmed) {
        setSuccessToast('Preferences saved to account');
        toastTimeoutRef.current = setTimeout(() => {
          setSuccessToast(null);
          toastTimeoutRef.current = null;
        }, 3000);
      }
    },
    [updateCategory]
  );

  return (
    <section
      aria-labelledby="notification-preferences-heading"
      className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-4 shadow-xl shadow-black/30"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Sliders className="w-4 h-4 text-indigo-400" />
          <h3
            id="notification-preferences-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-200"
          >
            Notification Preferences
          </h3>
        </div>
        <div className="flex items-center space-x-2">
          {isUpdating && (
            <span className="flex items-center space-x-1 text-[11px] text-indigo-400 font-medium">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Saving...</span>
            </span>
          )}
          {!isUpdating && successToast && (
            <span className="flex items-center space-x-1 text-[11px] text-emerald-400 font-medium">
              <CheckCircle2 className="w-3 h-3" />
              <span>Saved</span>
            </span>
          )}
          {!isUpdating && !successToast && !loading && (
            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-slate-800 text-slate-400 border border-slate-700">
              Account Synced
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-400">
        Control which notifications QueueFlow delivers to your account across all devices.
      </p>

      {/* Device Delivery Status Disclosure */}
      {!deviceRegistered && (
        <div
          role="status"
          className="p-3 rounded-xl bg-slate-950/80 border border-amber-500/20 text-slate-300 text-xs flex items-start space-x-2.5"
        >
          <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-amber-300">
              {permissionStatus === 'denied'
                ? 'Notifications blocked by system settings'
                : !isAndroid || permissionStatus === 'unsupported'
                ? 'Web Preview: Push notifications inactive'
                : permissionStatus === 'plugin-unavailable' || !pluginAvailable
                ? 'Push notifications unavailable'
                : 'Device delivery currently inactive'}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {permissionStatus === 'denied'
                ? 'Notification permission is denied for this app. Category preferences below are saved to your account, but you must enable notifications in Android Settings to receive them.'
                : !isAndroid || permissionStatus === 'unsupported'
                ? 'Push notification delivery requires the native Android app. Your preferences below are saved to your account and will apply automatically on your Android device.'
                : permissionStatus === 'plugin-unavailable' || !pluginAvailable
                ? 'The native Android push notification plugin is not active in this installation. Category preferences below are saved to your account, while Explore and My Activity continue to work.'
                : 'Your preferences below are saved remotely to your QueueFlow account. To receive notifications on this device, make sure notification permissions and device registration are enabled above.'}
            </p>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-3">
          <div className="flex items-center justify-center space-x-2 py-4 text-slate-400 text-xs">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            <span>Loading preferences...</span>
          </div>
        </div>
      )}

      {/* Error & Retry Banner */}
      {error && !loading && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs space-y-2"
        >
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span className="font-semibold">Unable to update preferences</span>
          </div>
          <p className="text-[11px] text-rose-300/90 leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={() => refresh()}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-900/60 hover:bg-rose-900 border border-rose-700/80 text-white font-medium text-xs transition-colors min-h-[36px]"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Preferences List */}
      {!loading && (
        <div className="space-y-3 bg-slate-950/60 rounded-xl p-3 border border-slate-800/80">
          {/* Preference 1: Queue Proximity */}
          <div className="flex items-start justify-between space-x-3 pb-3 border-b border-slate-800/80">
            <div className="flex items-start space-x-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
                <Users className="w-4 h-4" />
              </div>
              <div className="space-y-0.5 flex-1 min-w-0">
                <label
                  htmlFor="pref-switch-queue-proximity"
                  className="text-xs font-semibold text-white block cursor-pointer"
                >
                  Queue Progress & Turn Alerts
                </label>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Real-time alerts when your place in line advances, when you are next, and when your number is called.
                </p>
              </div>
            </div>
            <ToggleSwitch
              id="pref-switch-queue-proximity"
              ariaLabel="Queue Progress & Turn Alerts"
              label="Queue Progress"
              checked={categories.queueProximity}
              disabled={!user}
              onChange={(nextVal) => handleToggle('queueProximity', nextVal)}
            />
          </div>

          {/* Preference 2: Announcements */}
          <div className="flex items-start justify-between space-x-3 pb-3 border-b border-slate-800/80">
            <div className="flex items-start space-x-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="space-y-0.5 flex-1 min-w-0">
                <label
                  htmlFor="pref-switch-announcements"
                  className="text-xs font-semibold text-white block cursor-pointer"
                >
                  Host & Event Announcements
                </label>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Broadcast announcements, venue updates, and important event notifications sent by organizers.
                </p>
              </div>
            </div>
            <ToggleSwitch
              id="pref-switch-announcements"
              ariaLabel="Host & Event Announcements"
              label="Announcements"
              checked={categories.announcements}
              disabled={!user}
              onChange={(nextVal) => handleToggle('announcements', nextVal)}
            />
          </div>

          {/* Preference 3: Appointment Reminders */}
          <div className="flex items-start justify-between space-x-3">
            <div className="flex items-start space-x-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 shrink-0 mt-0.5">
                <Calendar className="w-4 h-4" />
              </div>
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex items-center space-x-2">
                  <label
                    htmlFor="pref-switch-appointment-reminders"
                    className="text-xs font-semibold text-white cursor-pointer"
                  >
                    Appointment Reminders
                  </label>
                  <span className="text-[9px] px-1.5 py-0.2 rounded font-medium bg-purple-500/20 text-purple-300 border border-purple-500/30">
                    Planned Feature
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Reminders before scheduled appointment start times.
                </p>
                <p className="text-[10px] text-purple-300/80 bg-purple-950/30 rounded p-1.5 border border-purple-800/30 leading-normal">
                  Note: You can save this preference now. Automated scheduled reminder delivery is currently in development and will be activated in an upcoming update.
                </p>
              </div>
            </div>
            <ToggleSwitch
              id="pref-switch-appointment-reminders"
              ariaLabel="Appointment Reminders (Planned Feature)"
              label="Appointment Reminders"
              checked={categories.appointmentReminders}
              disabled={!user}
              onChange={(nextVal) => handleToggle('appointmentReminders', nextVal)}
            />
          </div>
        </div>
      )}

      {/* Guest Session Note */}
      {isAnonymous && (
        <div className="text-[11px] text-slate-500 flex items-center space-x-1.5 px-1">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-slate-400" />
          <span>
            Preferences are linked to your current guest session. Register with an email to retain preferences across devices.
          </span>
        </div>
      )}

      {/* Android Sound, Vibration & Channel Guidance */}
      <div className="pt-1 border-t border-slate-800/80">
        <button
          type="button"
          onClick={() => setShowChannelHelp((prev) => !prev)}
          className="w-full flex items-center justify-between py-2 text-xs text-slate-400 hover:text-slate-300 transition-colors"
        >
          <span className="flex items-center space-x-2">
            <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-semibold text-slate-300">
              Sound & Vibration (Android System Settings)
            </span>
          </span>
          {showChannelHelp ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {showChannelHelp && (
          <div className="p-3 mt-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400 space-y-2 leading-relaxed">
            <p>
              QueueFlow does not alter ringtone or vibration settings directly. On Android, all sound, vibration, and lock screen behaviors are strictly owned and managed by the Android operating system through notification channels.
            </p>
            <div className="space-y-1">
              <span className="font-semibold text-slate-300">
                To manage alert sounds or vibration in Android Settings:
              </span>
              <ol className="list-decimal list-inside space-y-0.5 text-slate-400 pl-1">
                <li>Open your device <strong className="text-slate-300">Android Settings</strong>.</li>
                <li>Go to <strong className="text-slate-300">Apps</strong> &gt; <strong className="text-slate-300">QueueFlow</strong>.</li>
                <li>Tap <strong className="text-slate-300">Notifications</strong> &gt; <strong className="text-slate-300">Notification categories</strong> (or <strong className="text-slate-300">QueueFlow Alerts</strong>).</li>
                <li>Configure your desired alert ringtone, vibration pattern, or silent delivery.</li>
              </ol>
            </div>
            <p className="text-[10px] text-slate-500 font-mono">
              System Channel: {QUEUEFLOW_NOTIFICATION_CHANNEL_ID} (High Importance)
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
