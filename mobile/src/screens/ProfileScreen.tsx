import { useState, type FC } from 'react';
import { User, LogOut, Sparkles, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { PushNotificationCard } from '../components/PushNotificationCard';
import { NotificationPreferencesCard } from '../components/NotificationPreferencesCard';
import { MobileAuthModal } from '../components/auth/MobileAuthModal';

export const ProfileScreen: FC = () => {
  const { user, isAnonymous, signOutUser, loading } = useAuth();
  const { selectTab, openTicketDetail } = useNavigation();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'link' | 'signin'>('link');

  const openAuthModal = (mode: 'link' | 'signin') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">Identity &amp; Settings</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Manage session credentials, device push notifications, and app preferences.
        </p>
      </div>

      {/* Account Info Card */}
      <div
        data-testid="profile-account-card"
        className="p-4 sm:p-5 rounded-2xl bg-[#131127]/80 border border-white/10 shadow-xl space-y-4"
      >
        {isAnonymous ? (
          /* State A: Guest Attendee Identity */
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                <User className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center space-x-2">
                  <h3
                    data-testid="profile-display-name"
                    className="text-sm sm:text-base font-bold text-white truncate"
                  >
                    Guest Attendee
                  </h3>
                  <span
                    data-testid="profile-auth-badge"
                    className="text-[10px] px-2.5 py-0.5 rounded-full font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/20"
                  >
                    Guest Session
                  </span>
                </div>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  Temporary session on this device
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Your active queue tickets, appointments, and notification settings are stored locally in this guest session.
            </p>

            {/* Save Session / Upgrade Callout Banner */}
            <div
              data-testid="guest-upgrade-banner"
              className="p-4 rounded-xl bg-gradient-to-r from-cyan-950/40 via-indigo-950/30 to-transparent border border-cyan-500/20 flex flex-col gap-3"
            >
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <h4 className="text-xs sm:text-sm font-bold text-white">Save your tickets &amp; history</h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Link an email and password to keep your tickets and preferences across devices. Your current session will remain linked.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="save-session-cta"
                  onClick={() => openAuthModal('link')}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 active:from-cyan-700 active:to-indigo-700 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-200" />
                  <span>Save This Session</span>
                </button>

                <button
                  type="button"
                  data-testid="signin-existing-cta"
                  onClick={() => openAuthModal('signin')}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In to Existing Account</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* State B: Registered Member Identity */
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center space-x-2">
                  <h3
                    data-testid="profile-display-name"
                    className="text-sm sm:text-base font-bold text-white truncate"
                  >
                    {user?.displayName || 'QueueFlow Member'}
                  </h3>
                  <span
                    data-testid="profile-auth-badge"
                    className="text-[10px] px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                  >
                    Registered Member
                  </span>
                </div>
                {user?.email && (
                  <p
                    data-testid="profile-email-text"
                    className="text-xs text-slate-300 truncate mt-0.5 flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{user.email}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs text-slate-400">
              <span>Account Status</span>
              <span className="font-semibold text-emerald-300 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>Active Member</span>
              </span>
            </div>

            <div className="pt-1">
              <button
                type="button"
                data-testid="profile-sign-out-button"
                disabled={loading}
                onClick={() => signOutUser()}
                className="w-full min-h-[44px] flex items-center justify-center space-x-2 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-rose-200 border border-rose-500/20 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
              <p className="text-[11px] text-slate-500 text-center mt-1.5">
                Signing out safely unregisters device notifications and switches this device to a guest session.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Push Notifications Configuration */}
      <PushNotificationCard
        onNavigateToTab={selectTab}
        onOpenTicketDetail={openTicketDetail}
      />

      {/* Server-Side Notification Category Preferences */}
      <NotificationPreferencesCard />

      {/* Authentication Modal */}
      <MobileAuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
