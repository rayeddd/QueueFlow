import { useState, useEffect, useRef, useCallback, type FC, type FormEvent } from 'react';
import {
  User,
  LogOut,
  Sparkles,
  LogIn,
  Mail,
  ShieldCheck,
  AtSign,
  Phone,
  Edit3,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { updateProfile as updateFirebaseAuthProfile } from 'firebase/auth';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { getMobileFirebaseClient } from '../lib/firebase';
import {
  trpc,
  type MobileUserProfile,
  type MobileUpdateProfileInput,
  type VerificationStatusResult,
} from '../lib/api';
import { validateUsername, normalizeUsername } from '../../../src/lib/auth/username';
import { updateProfileSchema } from '../../../src/lib/auth/profile-schema';
import { PushNotificationCard } from '../components/PushNotificationCard';
import { NotificationPreferencesCard } from '../components/NotificationPreferencesCard';
import { AccountVerificationSection } from '../components/AccountVerificationSection';
import { MobileAuthModal } from '../components/auth/MobileAuthModal';

interface UsernameCheckState {
  status: 'idle' | 'checking' | 'available' | 'unavailable' | 'current' | 'error';
  message?: string;
}

export const ProfileScreen: FC = () => {
  const {
    user,
    isAnonymous,
    signOutUser,
    loading,
    verificationStatus: sharedVerification,
    refreshVerificationStatus,
    reloadUser,
  } = useAuth();
  const { selectTab, openTicketDetail } = useNavigation();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'link' | 'signin'>('link');

  // Authoritative profile state (registered members only)
  const [profile, setProfile] = useState<MobileUserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Authoritative verification state (synced with AuthContext when available)
  const [localVerification, setLocalVerification] = useState<VerificationStatusResult | null>(null);
  const [loadingVerification, setLoadingVerification] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  // Editing form state
  const [isEditing, setIsEditing] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPhoneNumber, setEditPhoneNumber] = useState('');
  const [usernameState, setUsernameState] = useState<UsernameCheckState>({ status: 'idle' });
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isMountedRef = useRef(true);
  const savingRef = useRef(false);
  const profileReqSeqRef = useRef(0);
  const usernameReqSeqRef = useRef(0);
  const verifReqSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const syncFormFromProfile = useCallback(
    (source: MobileUserProfile | null) => {
      setEditDisplayName(source?.displayName ?? user?.displayName ?? '');
      setEditUsername(source?.username ?? '');
      setEditPhoneNumber(source?.phoneNumber ?? '');
    },
    [user?.displayName]
  );

  const fetchProfile = useCallback(async () => {
    if (!user?.uid || isAnonymous) {
      setProfile(null);
      setProfileError(null);
      setLoadingProfile(false);
      setIsEditing(false);
      return;
    }

    const reqId = ++profileReqSeqRef.current;
    setLoadingProfile(true);
    setProfileError(null);

    try {
      const data = await trpc.users.getProfile.query();
      if (!isMountedRef.current || reqId !== profileReqSeqRef.current) return;
      setProfile(data);
      syncFormFromProfile(data);
    } catch (err: unknown) {
      if (!isMountedRef.current || reqId !== profileReqSeqRef.current) return;
      setProfile(null);
      setProfileError(
        err instanceof Error && err.message ? err.message : 'Unable to load profile details.'
      );
    } finally {
      if (isMountedRef.current && reqId === profileReqSeqRef.current) {
        setLoadingProfile(false);
      }
    }
  }, [user?.uid, isAnonymous, syncFormFromProfile]);

  useEffect(() => {
    setSaveSuccess(null);
    setFormError(null);
    setIsEditing(false);
    setUsernameState({ status: 'idle' });
    void fetchProfile();
  }, [fetchProfile]);

  const fetchVerification = useCallback(
    async (reloadAuth = false): Promise<VerificationStatusResult | undefined> => {
      if (!user?.uid || isAnonymous) {
        setLocalVerification(null);
        setVerificationError(null);
        setLoadingVerification(false);
        return undefined;
      }

      const hasApiQuery =
        typeof (trpc.users as { getVerificationStatus?: { query?: unknown } })
          ?.getVerificationStatus?.query === 'function';
      if (!hasApiQuery && typeof refreshVerificationStatus !== 'function') {
        setLoadingVerification(false);
        return undefined;
      }

      const reqId = ++verifReqSeqRef.current;
      setLoadingVerification(true);
      setVerificationError(null);

      try {
        const status =
          typeof refreshVerificationStatus === 'function'
            ? await refreshVerificationStatus({ reloadAuth })
            : await trpc.users.getVerificationStatus.query();
        if (!isMountedRef.current || reqId !== verifReqSeqRef.current) return undefined;
        setLocalVerification(status ?? null);
        return status ?? undefined;
      } catch (err: unknown) {
        if (!isMountedRef.current || reqId !== verifReqSeqRef.current) return undefined;
        setVerificationError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load verification status.'
        );
        return undefined;
      } finally {
        if (isMountedRef.current && reqId === verifReqSeqRef.current) {
          setLoadingVerification(false);
        }
      }
    },
    [user?.uid, isAnonymous, refreshVerificationStatus]
  );

  useEffect(() => {
    void fetchVerification(false);
  }, [fetchVerification]);

  // Debounced advisory username availability check (300ms, stale-response safe)
  useEffect(() => {
    if (!isEditing || isAnonymous || !user?.uid) {
      return;
    }

    const trimmed = editUsername.trim();
    if (!trimmed) {
      usernameReqSeqRef.current += 1;
      setUsernameState({ status: 'idle' });
      return;
    }

    const validation = validateUsername(trimmed);
    if (!validation.valid) {
      usernameReqSeqRef.current += 1;
      setUsernameState({
        status: 'unavailable',
        message: validation.error || 'Invalid username format.',
      });
      return;
    }

    const currentSaved = profile?.username ? normalizeUsername(profile.username) : '';
    if (currentSaved && validation.normalized === currentSaved) {
      usernameReqSeqRef.current += 1;
      setUsernameState({ status: 'current' });
      return;
    }

    let isActive = true;
    const timer = setTimeout(async () => {
      const reqId = ++usernameReqSeqRef.current;
      if (!isActive || !isMountedRef.current) return;
      setUsernameState({ status: 'checking' });

      try {
        const res = await trpc.users.checkUsernameAvailability.query({ username: trimmed });
        if (!isActive || !isMountedRef.current || reqId !== usernameReqSeqRef.current) return;

        if (res.isCurrent) {
          setUsernameState({ status: 'current' });
        } else if (res.available) {
          setUsernameState({ status: 'available' });
        } else {
          setUsernameState({
            status: 'unavailable',
            message: res.reason || 'This username is already taken.',
          });
        }
      } catch {
        if (!isActive || !isMountedRef.current || reqId !== usernameReqSeqRef.current) return;
        setUsernameState({
          status: 'error',
          message: 'Could not verify availability right now. Saving will validate.',
        });
      }
    }, 300);

    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [editUsername, isEditing, isAnonymous, user?.uid, profile?.username]);

  const openAuthModal = (mode: 'link' | 'signin') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleStartEdit = () => {
    syncFormFromProfile(profile);
    setFormError(null);
    setSaveSuccess(null);
    setUsernameState({ status: 'idle' });
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    usernameReqSeqRef.current += 1;
    syncFormFromProfile(profile);
    setFormError(null);
    setUsernameState({ status: 'idle' });
    setIsEditing(false);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingRef.current || isSaving || isAnonymous || !user?.uid) return;

    setFormError(null);
    setSaveSuccess(null);

    const trimmedUsername = editUsername.trim();
    const trimmedPhone = editPhoneNumber.trim();
    const payload: MobileUpdateProfileInput = {
      displayName: editDisplayName.trim(),
    };

    if (profile) {
      if (trimmedPhone !== (profile.phoneNumber ?? '')) {
        payload.phoneNumber = trimmedPhone === '' ? null : trimmedPhone;
      }
      if (trimmedUsername === '') {
        if (profile.username) {
          payload.username = null;
        }
      } else if (trimmedUsername !== profile.username) {
        payload.username = trimmedUsername;
      }
    } else {
      if (trimmedPhone !== '') {
        payload.phoneNumber = trimmedPhone;
      }
      if (trimmedUsername !== '') {
        payload.username = trimmedUsername;
      }
    }

    const parsed = updateProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Please check your profile details.');
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    try {
      const updated = await trpc.users.updateProfile.mutate(parsed.data);
      if (!isMountedRef.current) return;

      // Best-effort client Auth displayName sync without modifying verification flags
      try {
        const { auth } = getMobileFirebaseClient();
        if (auth?.currentUser && auth.currentUser.displayName !== updated.displayName) {
          await updateFirebaseAuthProfile(auth.currentUser, {
            displayName: updated.displayName,
          });
        }
      } catch {
        // Nonfatal: backend transaction & Firebase Admin already synchronized
      }

      if (!isMountedRef.current) return;
      setProfile(updated);
      syncFormFromProfile(updated);
      setProfileError(null);
      setIsEditing(false);
      setUsernameState({ status: 'idle' });
      setSaveSuccess('Profile updated successfully.');
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to save profile changes right now.'
      );
    } finally {
      savingRef.current = false;
      if (isMountedRef.current) {
        setIsSaving(false);
      }
    }
  };

  const displayedName = profile?.displayName || user?.displayName || 'QueueFlow Member';
  const displayedEmail = profile?.email || user?.email;
  const activeVerification = sharedVerification ?? localVerification;
  const isHostEligible = Boolean(
    activeVerification?.emailVerified && activeVerification?.phoneVerified
  );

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
          /* State B: Registered Member Identity & Profile Management */
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                  <h3
                    data-testid="profile-display-name"
                    className="text-sm sm:text-base font-bold text-white truncate"
                  >
                    {displayedName}
                  </h3>
                  <span
                    data-testid="profile-auth-badge"
                    className="text-[10px] px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                  >
                    Registered Member
                  </span>
                </div>
                {displayedEmail && (
                  <p
                    data-testid="profile-email-text"
                    className="text-xs text-slate-300 truncate mt-0.5 flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{displayedEmail}</span>
                  </p>
                )}
                {profile?.username && (
                  <p
                    data-testid="profile-username-text"
                    className="text-xs text-cyan-300 font-medium truncate mt-0.5 flex items-center gap-1.5"
                  >
                    <AtSign className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>@{profile.username}</span>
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

            {saveSuccess && (
              <div
                role="status"
                data-testid="profile-save-success"
                className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-2 text-xs text-emerald-300"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{saveSuccess}</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss save confirmation"
                  onClick={() => setSaveSuccess(null)}
                  className="text-emerald-400 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {loadingProfile && !profile ? (
              <div
                data-testid="profile-loading-state"
                className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center gap-2.5 text-xs text-slate-400"
              >
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                <span>Loading profile details...</span>
              </div>
            ) : profileError && !isEditing ? (
              <div
                role="alert"
                data-testid="profile-load-error"
                className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-300"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="truncate">{profileError}</span>
                </div>
                <button
                  type="button"
                  data-testid="profile-retry-button"
                  onClick={() => void fetchProfile()}
                  className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 font-semibold flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : isEditing ? (
              <form
                data-testid="profile-edit-form"
                onSubmit={(e) => void handleSaveProfile(e)}
                noValidate
                className="p-3.5 rounded-xl bg-[#0B0A1A]/70 border border-cyan-500/30 space-y-3"
              >
                <div className="flex items-center justify-between pb-2 border-b border-white/5">
                  <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Edit Profile</span>
                  </span>
                </div>

                {formError && (
                  <div
                    role="alert"
                    data-testid="profile-form-error"
                    className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-300"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200 block">
                    Display Name <span className="text-cyan-400">*</span>
                  </span>
                  <input
                    type="text"
                    data-testid="profile-display-name-input"
                    value={editDisplayName}
                    onChange={(e) => {
                      setEditDisplayName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    maxLength={100}
                    disabled={isSaving}
                    placeholder="e.g. Jordan Miller"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500 disabled:opacity-50"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Username <span className="text-slate-400 font-normal">(Optional)</span>
                    </span>
                    {usernameState.status === 'checking' && (
                      <span
                        data-testid="profile-username-checking"
                        className="text-[11px] text-cyan-400 flex items-center gap-1"
                      >
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Checking...</span>
                      </span>
                    )}
                    {usernameState.status === 'available' && (
                      <span
                        data-testid="profile-username-available"
                        className="text-[11px] text-emerald-400 font-medium flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Available</span>
                      </span>
                    )}
                    {usernameState.status === 'current' && (
                      <span
                        data-testid="profile-username-current"
                        className="text-[11px] text-cyan-300 font-medium"
                      >
                        Current handle
                      </span>
                    )}
                    {usernameState.status === 'unavailable' && (
                      <span
                        data-testid="profile-username-unavailable"
                        className="text-[11px] text-rose-400 font-medium flex items-center gap-1"
                      >
                        <AlertCircle className="w-3 h-3" />
                        <span>Unavailable</span>
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <AtSign className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      data-testid="profile-username-input"
                      value={editUsername}
                      onChange={(e) => {
                        setEditUsername(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      maxLength={30}
                      disabled={isSaving}
                      placeholder="jordan_miller"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500 disabled:opacity-50"
                    />
                  </div>
                  {(usernameState.status === 'unavailable' || usernameState.status === 'error') &&
                    usernameState.message && (
                      <p
                        data-testid="profile-username-feedback"
                        className={`text-[11px] ${
                          usernameState.status === 'unavailable' ? 'text-rose-400' : 'text-amber-300'
                        }`}
                      >
                        {usernameState.message}
                      </p>
                    )}
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200 block">
                    Contact Phone <span className="text-slate-400 font-normal">(Optional)</span>
                  </span>
                  <input
                    type="tel"
                    data-testid="profile-phone-input"
                    value={editPhoneNumber}
                    onChange={(e) => {
                      setEditPhoneNumber(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    maxLength={30}
                    disabled={isSaving}
                    placeholder="+1 (555) 123-4567"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder-slate-500 disabled:opacity-50"
                  />
                  <span className="text-[11px] text-slate-500 block">
                    Contact number only; separate from SMS OTP verification.
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="profile-cancel-edit-button"
                    disabled={isSaving}
                    onClick={handleCancelEdit}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="profile-save-button"
                    disabled={isSaving}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <span>Save Changes</span>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div
                data-testid="profile-details-view"
                className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Profile Details
                  </span>
                  <button
                    type="button"
                    data-testid="edit-profile-button"
                    onClick={handleStartEdit}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/25 text-cyan-300 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-400">Display Name</span>
                    <span data-testid="profile-display-name-val" className="text-white font-semibold truncate">
                      {displayedName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-400">Username</span>
                    <span
                      data-testid="profile-username-val"
                      className={profile?.username ? 'text-cyan-300 font-semibold truncate' : 'text-slate-500 italic'}
                    >
                      {profile?.username ? `@${profile.username}` : 'Not set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-400">Contact Phone</span>
                    <span
                      data-testid="profile-phone-val"
                      className={
                        profile?.phoneNumber
                          ? 'text-slate-200 font-medium flex items-center gap-1 truncate'
                          : 'text-slate-500 italic'
                      }
                    >
                      {profile?.phoneNumber ? (
                        <>
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{profile.phoneNumber}</span>
                        </>
                      ) : (
                        'Not set'
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {loadingVerification && !activeVerification ? (
              <div
                data-testid="profile-verification-loading"
                className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center gap-2.5 text-xs text-slate-400"
              >
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                <span>Checking verification status...</span>
              </div>
            ) : verificationError && !activeVerification ? (
              <div
                role="alert"
                data-testid="profile-verification-error"
                className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-300"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="truncate">{verificationError}</span>
                </div>
                <button
                  type="button"
                  data-testid="profile-verification-retry-btn"
                  onClick={() => void fetchVerification(false)}
                  className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 font-semibold flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : activeVerification ? (
              <div
                data-testid="profile-verification-section"
                className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Account Verification
                  </span>
                  <span
                    data-testid="profile-host-eligibility-badge"
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                      isHostEligible
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {isHostEligible ? 'Host Eligible' : 'Verification Needed'}
                  </span>
                </div>

                <AccountVerificationSection
                  status={activeVerification}
                  onRefreshStatus={() => fetchVerification(false)}
                  refreshing={loadingVerification}
                  recaptchaContainerId="profile-phone-recaptcha"
                  variant="profile"
                  currentUid={user?.uid ?? null}
                  isAnonymous={isAnonymous}
                  reloadUser={reloadUser}
                />
              </div>
            ) : null}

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
