import { useState, useEffect, type FC, type FormEvent } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  Sparkles,
  LogIn,
  AlertCircle,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useOptionalNavigation } from '../../context/NavigationContext';
import { useMyTickets } from '../../hooks/useMyTickets';
import type { AppointmentTicketItem } from '../../lib/api';

export const ACTIVE_APPOINTMENT_STATUSES = ['BOOKED', 'CHECKED_IN'] as const;

export function filterActiveAppointments(
  appointments: AppointmentTicketItem[] | null | undefined
): AppointmentTicketItem[] {
  if (!appointments || !Array.isArray(appointments)) return [];
  return appointments.filter((appt) =>
    ACTIVE_APPOINTMENT_STATUSES.includes(appt.status as (typeof ACTIVE_APPOINTMENT_STATUSES)[number])
  );
}

export interface MobileAuthModalProps {
  isOpen: boolean;
  initialMode?: 'link' | 'signin';
  onClose: () => void;
  onSuccess?: () => void;
}

export function useMobileAuthModalController({
  isOpen,
  initialMode = 'link',
  onClose,
  onSuccess,
}: MobileAuthModalProps) {
  const { isAnonymous, registerWithEmail, signInWithEmail, error: authError, clearError } = useAuth();
  const {
    activeTickets,
    appointments,
    loading: ticketsLoading,
    error: ticketsError,
    refresh: refreshTickets,
  } = useMyTickets();

  const [mode, setMode] = useState<'link' | 'signin'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showActiveRecordsConfirm, setShowActiveRecordsConfirm] = useState(false);

  // Sync mode when modal opens or initialMode changes
  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setLocalError(null);
      setSuccessMessage(null);
      setShowActiveRecordsConfirm(false);
      clearError();
    }
  }, [isOpen, initialMode, clearError]);

  // Handle escape key & Android hardware back dismissal
  const nav = useOptionalNavigation();
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const unregisterModal = nav?.registerModal(onClose);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unregisterModal?.();
    };
  }, [isOpen, onClose, nav]);

  // Active records detection
  const activeAppointments = filterActiveAppointments(appointments);
  const activeTicketCount = activeTickets?.length || 0;
  const activeApptCount = activeAppointments.length;
  const totalActiveRecords = activeTicketCount + activeApptCount;

  // Unresolved query guards for anonymous sessions
  const isCheckingRecords = Boolean(isAnonymous && ticketsLoading);
  const hasRecordsError = Boolean(isAnonymous && !ticketsLoading && Boolean(ticketsError));
  const isRecordsResolved = Boolean(!isAnonymous || (!ticketsLoading && !ticketsError));
  const hasActiveRecords = Boolean(isAnonymous && isRecordsResolved && totalActiveRecords > 0);

  const switchMode = (newMode: 'link' | 'signin') => {
    setMode(newMode);
    setLocalError(null);
    setSuccessMessage(null);
    setShowActiveRecordsConfirm(false);
    clearError();
  };

  const handleLinkSubmit = async (
    e?: FormEvent,
    overrides?: { email?: string; password?: string; confirmPassword?: string; displayName?: string }
  ) => {
    e?.preventDefault();
    if (isSubmitting) return { success: false, error: 'Submission in progress' };
    setLocalError(null);
    clearError();
    setSuccessMessage(null);

    const targetEmail = overrides?.email ?? email;
    const targetPassword = overrides?.password ?? password;
    const targetConfirm = overrides?.confirmPassword ?? confirmPassword;
    const targetDisplayName = overrides?.displayName ?? displayName;

    const trimmedEmail = targetEmail.trim();
    if (!trimmedEmail) {
      const err = 'Please enter your email address.';
      setLocalError(err);
      return { success: false, error: err };
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      const err = 'Please enter a valid email address.';
      setLocalError(err);
      return { success: false, error: err };
    }
    if (!targetPassword) {
      const err = 'Please enter a password.';
      setLocalError(err);
      return { success: false, error: err };
    }
    if (targetPassword.length < 6) {
      const err = 'Password must be at least 6 characters long.';
      setLocalError(err);
      return { success: false, error: err };
    }
    if (targetPassword !== targetConfirm) {
      const err = 'Passwords do not match. Please verify both entries.';
      setLocalError(err);
      return { success: false, error: err };
    }

    setIsSubmitting(true);
    try {
      const res = await registerWithEmail(trimmedEmail, targetPassword, targetDisplayName.trim() || undefined);
      const msg = res.displayNameWarning
        ? `Account saved! (${res.displayNameWarning})`
        : 'Account created! Your current session and tickets are saved.';
      setSuccessMessage(msg);
      setTimeout(() => {
        onSuccess?.();
        onClose();
      }, 700);
      return { success: true, displayNameWarning: res.displayNameWarning, message: msg };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      setLocalError(msg);
      return { success: false, error: msg };
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignInSubmit = async (
    e?: FormEvent,
    overrides?: { email?: string; password?: string; bypassConfirmation?: boolean }
  ) => {
    e?.preventDefault();
    if (isSubmitting) return { proceeded: false, requiresConfirmation: false, error: 'Submission in progress' };
    setLocalError(null);
    clearError();
    setSuccessMessage(null);

    const targetEmail = overrides?.email ?? email;
    const targetPassword = overrides?.password ?? password;

    const trimmedEmail = targetEmail.trim();
    if (!trimmedEmail) {
      const err = 'Please enter your email address.';
      setLocalError(err);
      return { proceeded: false, requiresConfirmation: false, error: err };
    }
    if (!targetPassword) {
      const err = 'Please enter your password.';
      setLocalError(err);
      return { proceeded: false, requiresConfirmation: false, error: err };
    }

    // Guard 1: Query is still loading — do not proceed
    if (isCheckingRecords) {
      const err = 'Please wait while your active guest tickets are verified.';
      setLocalError(err);
      return { proceeded: false, requiresConfirmation: false, error: err };
    }

    // Guard 2: Query failed / unavailable — do not proceed
    if (hasRecordsError) {
      const err = 'Cannot verify active guest tickets due to a connection error. Please tap retry below.';
      setLocalError(err);
      return { proceeded: false, requiresConfirmation: false, error: err };
    }

    // Guard 3: If guest has active records and has not confirmed the switch yet, prompt for confirmation
    const isConfirmed = showActiveRecordsConfirm || Boolean(overrides?.bypassConfirmation);
    if (hasActiveRecords && !isConfirmed) {
      setShowActiveRecordsConfirm(true);
      return { proceeded: false, requiresConfirmation: true, error: null };
    }

    setIsSubmitting(true);
    try {
      await signInWithEmail(trimmedEmail, targetPassword);
      const msg = 'Signed in successfully!';
      setSuccessMessage(msg);
      setTimeout(() => {
        onSuccess?.();
        onClose();
      }, 600);
      return { proceeded: true, requiresConfirmation: false, error: null, success: msg };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed.';
      setLocalError(msg);
      return { proceeded: false, requiresConfirmation: false, error: msg };
    } finally {
      setIsSubmitting(false);
    }
  };

  const cancelSwitch = () => {
    setShowActiveRecordsConfirm(false);
  };

  const retryRecordsCheck = async () => {
    setLocalError(null);
    clearError();
    await refreshTickets();
  };

  const activeError = localError || authError;

  return {
    mode,
    switchMode,
    displayName,
    setDisplayName,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    localError,
    setLocalError,
    successMessage,
    isSubmitting,
    showActiveRecordsConfirm,
    setShowActiveRecordsConfirm,
    isCheckingRecords,
    hasRecordsError,
    isRecordsResolved,
    activeTicketCount,
    activeApptCount,
    totalActiveRecords,
    hasActiveRecords,
    activeError,
    handleLinkSubmit,
    handleSignInSubmit,
    cancelSwitch,
    retryRecordsCheck,
    refreshTickets,
  };
}

export const MobileAuthModal: FC<MobileAuthModalProps> = (props) => {
  const { isOpen, onClose } = props;
  const ctrl = useMobileAuthModalController(props);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ctrl.mode === 'link' ? 'Save This Session' : 'Sign In to Existing Account'}
      data-testid="mobile-auth-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#131127] border border-white/10 shadow-2xl p-6 relative flex flex-col gap-4 text-slate-100 font-sans max-h-[90vh] overflow-y-auto">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {ctrl.mode === 'link' ? (
              <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                <Sparkles className="w-4 h-4" />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                <LogIn className="w-4 h-4" />
              </div>
            )}
            <h2 className="text-base font-bold text-white">
              {ctrl.mode === 'link' ? 'Save This Session' : 'Sign In'}
            </h2>
          </div>

          <button
            type="button"
            data-testid="auth-modal-close"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Mode Selector */}
        <div
          role="tablist"
          aria-label="Authentication Action"
          className="grid grid-cols-2 p-1 rounded-2xl bg-white/5 border border-white/5"
        >
          <button
            type="button"
            role="tab"
            id="tab-save-session"
            data-testid="save-session-tab"
            aria-selected={ctrl.mode === 'link'}
            onClick={() => ctrl.switchMode('link')}
            className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              ctrl.mode === 'link'
                ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Save Session</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-signin"
            data-testid="signin-tab"
            aria-selected={ctrl.mode === 'signin'}
            onClick={() => ctrl.switchMode('signin')}
            className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              ctrl.mode === 'signin'
                ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        </div>

        {/* Informational Subtext */}
        <p className="text-xs text-slate-400 leading-relaxed">
          {ctrl.mode === 'link'
            ? 'Create an account to preserve this guest session. Your current queue tickets and appointments will remain safely linked.'
            : 'Sign in to access your existing QueueFlow member account on this device.'}
        </p>

        {/* Error Feedback Banner */}
        {ctrl.activeError && (
          <div
            role="alert"
            data-testid="auth-error-banner"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-2.5 text-xs text-rose-300"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{ctrl.activeError}</span>
          </div>
        )}

        {/* Success Feedback Banner */}
        {ctrl.successMessage && (
          <div
            role="status"
            data-testid="auth-success-banner"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2.5 text-xs text-emerald-300"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{ctrl.successMessage}</span>
          </div>
        )}

        {/* Form: Save This Session (Registration / Linking) */}
        {ctrl.mode === 'link' && (
          <form onSubmit={ctrl.handleLinkSubmit} className="space-y-3.5" noValidate>
            <div className="space-y-1">
              <label
                htmlFor="auth-display-name"
                className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
              >
                <User className="w-3 h-3 text-cyan-400" />
                <span>Your Name (Optional)</span>
              </label>
              <input
                id="auth-display-name"
                data-testid="auth-display-name-input"
                type="text"
                autoComplete="name"
                placeholder="e.g. Alex Morgan"
                value={ctrl.displayName}
                disabled={ctrl.isSubmitting}
                onChange={(e) => ctrl.setDisplayName(e.target.value)}
                className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-email-link"
                className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
              >
                <Mail className="w-3 h-3 text-cyan-400" />
                <span>Email Address</span>
              </label>
              <input
                id="auth-email-link"
                data-testid="auth-email-input"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                value={ctrl.email}
                disabled={ctrl.isSubmitting}
                onChange={(e) => ctrl.setEmail(e.target.value)}
                className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-password-link"
                className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
              >
                <Lock className="w-3 h-3 text-cyan-400" />
                <span>Password (min. 6 characters)</span>
              </label>
              <input
                id="auth-password-link"
                data-testid="auth-password-input"
                type="password"
                autoComplete="new-password"
                placeholder="At least 6 characters"
                value={ctrl.password}
                disabled={ctrl.isSubmitting}
                onChange={(e) => ctrl.setPassword(e.target.value)}
                className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-confirm-password-link"
                className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
              >
                <Lock className="w-3 h-3 text-cyan-400" />
                <span>Confirm Password</span>
              </label>
              <input
                id="auth-confirm-password-link"
                data-testid="auth-confirm-password-input"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={ctrl.confirmPassword}
                disabled={ctrl.isSubmitting}
                onChange={(e) => ctrl.setConfirmPassword(e.target.value)}
                className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              data-testid="auth-submit-button"
              disabled={ctrl.isSubmitting}
              className="w-full min-h-[44px] mt-2 py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 active:from-cyan-700 active:to-indigo-700 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {ctrl.isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-200" />
                  <span>Saving Session...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-cyan-200" />
                  <span>Save Session &amp; Create Account</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Form: Sign In to Existing Account */}
        {ctrl.mode === 'signin' && (
          <form onSubmit={ctrl.handleSignInSubmit} className="space-y-3.5" noValidate>
            {/* Case 1: Checking records indicator */}
            {ctrl.isCheckingRecords && (
              <div
                role="status"
                data-testid="records-checking-indicator"
                className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center gap-2.5 text-xs text-cyan-200"
              >
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                <span>Checking active tickets on this device before sign-in...</span>
              </div>
            )}

            {/* Case 2: Records Check Error & Retry Action */}
            {ctrl.hasRecordsError && (
              <div
                role="alert"
                data-testid="records-check-error"
                className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex flex-col gap-2 text-xs text-rose-300"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-rose-300">Unable to Verify Device Records</h4>
                    <p className="text-[11px] text-rose-200/90 mt-0.5 leading-relaxed">
                      QueueFlow could not verify whether you have active tickets or appointments. Sign-in is paused to prevent accidental loss of guest records.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="records-check-retry-btn"
                  onClick={() => ctrl.retryRecordsCheck()}
                  className="self-start px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-semibold text-[11px] transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry Checking Records</span>
                </button>
              </div>
            )}

            {/* Case 3: Active Records Detected Warning Banner */}
            {ctrl.hasActiveRecords && !ctrl.showActiveRecordsConfirm && (
              <div
                role="note"
                data-testid="active-records-warning"
                className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-col gap-2 text-xs text-amber-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-amber-300">Active Records on this Device</h4>
                    <p className="text-[11px] text-amber-200/90 mt-0.5 leading-relaxed">
                      You have{' '}
                      <span className="font-semibold text-white">
                        {ctrl.activeTicketCount > 0 ? `${ctrl.activeTicketCount} active queue ticket(s)` : ''}
                        {ctrl.activeTicketCount > 0 && ctrl.activeApptCount > 0 ? ' and ' : ''}
                        {ctrl.activeApptCount > 0 ? `${ctrl.activeApptCount} appointment(s)` : ''}
                      </span>{' '}
                      in this guest session. Signing in will switch your device identity, and these guest records
                      will <span className="font-semibold text-white underline">not</span> transfer to the
                      existing account.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="warning-switch-to-save-cta"
                  onClick={() => ctrl.switchMode('link')}
                  className="self-start text-[11px] font-bold text-cyan-300 hover:text-cyan-200 underline mt-0.5 cursor-pointer"
                >
                  Save this guest session instead &rarr;
                </button>
              </div>
            )}

            {/* Case 4: Confirmation Dialog Step Before Account Switch */}
            {ctrl.showActiveRecordsConfirm && (
              <div
                role="alertdialog"
                aria-label="Confirm Account Switch"
                data-testid="active-records-confirm-dialog"
                className="p-4 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-col gap-3 text-xs text-amber-100"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-white text-xs">Confirm Account Switch</h4>
                    <p className="text-[11px] text-amber-200/90 mt-1 leading-relaxed">
                      Are you sure you want to sign in to{' '}
                      <span className="font-semibold text-white">{ctrl.email.trim()}</span>? Your existing guest tickets
                      will remain with the guest identity and will no longer be visible on this device.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="confirm-cancel-switch"
                    onClick={ctrl.cancelSwitch}
                    className="flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold text-slate-300 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    data-testid="confirm-proceed-switch"
                    disabled={ctrl.isSubmitting}
                    className="flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 transition-colors shadow-md shadow-amber-950/40 cursor-pointer disabled:opacity-50"
                  >
                    {ctrl.isSubmitting ? 'Signing In...' : 'Yes, Switch Account'}
                  </button>
                </div>
              </div>
            )}

            {!ctrl.showActiveRecordsConfirm && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="auth-email-signin"
                    className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
                  >
                    <Mail className="w-3 h-3 text-cyan-400" />
                    <span>Email Address</span>
                  </label>
                  <input
                    id="auth-email-signin"
                    data-testid="auth-email-input"
                    type="email"
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={ctrl.email}
                    disabled={ctrl.isSubmitting}
                    onChange={(e) => ctrl.setEmail(e.target.value)}
                    className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="auth-password-signin"
                    className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
                  >
                    <Lock className="w-3 h-3 text-cyan-400" />
                    <span>Password</span>
                  </label>
                  <input
                    id="auth-password-signin"
                    data-testid="auth-password-input"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={ctrl.password}
                    disabled={ctrl.isSubmitting}
                    onChange={(e) => ctrl.setPassword(e.target.value)}
                    className="w-full min-h-[44px] bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
                  />
                </div>

                <button
                  type="submit"
                  data-testid="auth-submit-button"
                  disabled={ctrl.isSubmitting || ctrl.isCheckingRecords || ctrl.hasRecordsError}
                  className="w-full min-h-[44px] mt-2 py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 active:from-cyan-700 active:to-indigo-700 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {ctrl.isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-cyan-200" />
                      <span>Signing In...</span>
                    </>
                  ) : ctrl.isCheckingRecords ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-cyan-200" />
                      <span>Checking Records...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4 text-cyan-200" />
                      <span>Sign In</span>
                    </>
                  )}
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
