import type { FC } from 'react';
import { User, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { PushNotificationCard } from '../components/PushNotificationCard';
import { NotificationPreferencesCard } from '../components/NotificationPreferencesCard';

export const ProfileScreen: FC = () => {
  const { user, isAnonymous, signOutUser, loading } = useAuth();
  const { selectTab, openTicketDetail } = useNavigation();

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">Identity & Settings</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Manage session credentials, device push notifications, and app preferences.
        </p>
      </div>

      {/* Account Info Card */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <User className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold text-white truncate">
                {user?.displayName || (isAnonymous ? 'Guest Attendee' : 'QueueFlow User')}
              </h3>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                  isAnonymous
                    ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                }`}
              >
                {isAnonymous ? 'Guest' : 'Verified'}
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {user?.email || 'Anonymous guest session'}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-800/80 space-y-1.5 font-mono text-[11px] text-slate-400">
          <div className="flex justify-between items-center">
            <span className="text-slate-500">Firebase UID:</span>
            <span className="text-slate-300 truncate max-w-[200px]">{user?.uid || '—'}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-slate-500">Session Mode:</span>
            <span className="text-slate-300">{isAnonymous ? 'Ephemeral Guest' : 'Registered Member'}</span>
          </div>
        </div>

        {user && (
          <button
            type="button"
            disabled={loading}
            onClick={() => signOutUser()}
            className="w-full mt-2 flex items-center justify-center space-x-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-rose-400 hover:text-rose-300 text-xs font-semibold transition-colors min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Reset Guest Session</span>
          </button>
        )}
      </div>

      {/* Push Notifications Configuration */}
      <PushNotificationCard
        onNavigateToTab={selectTab}
        onOpenTicketDetail={openTicketDetail}
      />

      {/* Server-Side Notification Category Preferences */}
      <NotificationPreferencesCard />
    </div>
  );
};
