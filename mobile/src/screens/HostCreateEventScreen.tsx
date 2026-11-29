import { useState, useEffect, useCallback, type FC } from 'react';
import { ArrowLeft, Loader2, AlertTriangle, RefreshCw, ShieldCheck, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { MobileAuthModal } from '../components/auth/MobileAuthModal';
import { HostVerificationGate } from '../components/host/HostVerificationGate';
import { HostEventForm } from '../components/host/HostEventForm';
import {
  trpc,
  type VerificationStatusResult,
  type CreateEventInput,
} from '../lib/api';

export const HostCreateEventScreen: FC = () => {
  const {
    user,
    isAnonymous,
    loading: authLoading,
    verificationStatus: sharedVerification,
    refreshVerificationStatus,
    reloadUser,
  } = useAuth();
  const { goBack, replaceRoute } = useNavigation();

  const [localVerification, setLocalVerification] = useState<VerificationStatusResult | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const isRegistered = Boolean(user && !isAnonymous);

  const fetchStatus = useCallback(
    async (
      isManualRefresh = false,
      options?: { reloadAuth?: boolean }
    ): Promise<VerificationStatusResult | undefined> => {
      if (!isRegistered) {
        setLoadingStatus(false);
        return undefined;
      }
      if (isManualRefresh) {
        setRefreshingStatus(true);
      } else {
        setLoadingStatus(true);
      }
      setStatusError(null);
      try {
        const reloadAuth = options?.reloadAuth ?? isManualRefresh;
        const status =
          typeof refreshVerificationStatus === 'function'
            ? await refreshVerificationStatus({ reloadAuth })
            : await trpc.users.getVerificationStatus.query();
        setLocalVerification(status);
        return status ?? undefined;
      } catch (err: unknown) {
        setStatusError(
          err instanceof Error ? err.message : 'Unable to verify host eligibility right now.'
        );
        return undefined;
      } finally {
        setLoadingStatus(false);
        setRefreshingStatus(false);
      }
    },
    [isRegistered, refreshVerificationStatus]
  );

  useEffect(() => {
    void fetchStatus(false);
  }, [fetchStatus]);

  const verification = sharedVerification ?? localVerification;

  const handleCreate = async (input: CreateEventInput) => {
    const result = await trpc.events.create.mutate(input);
    replaceRoute({ name: 'host-dashboard', eventId: result.eventId });
  };

  const headerBar = (
    <div className="flex items-center space-x-3 -mx-1">
      <button
        type="button"
        onClick={goBack}
        aria-label="Go back"
        className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
      >
        <ArrowLeft className="w-5 h-5 text-cyan-400" />
        <span className="text-xs font-semibold">Back</span>
      </button>
      <div className="min-w-0">
        <h1 className="text-base font-bold text-white truncate">Create Event</h1>
        <span className="text-[11px] text-slate-400">From Host Hub</span>
      </div>
    </div>
  );

  if (authLoading || loadingStatus) {
    return (
      <div className="space-y-5 pb-8" data-testid="host-create-loading">
        {headerBar}
        <div className="p-6 rounded-2xl bg-[#131127] border border-white/10 flex items-center gap-2 text-xs text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Checking host verification status...</span>
        </div>
      </div>
    );
  }

  if (!isRegistered) {
    return (
      <div className="space-y-5 pb-8">
        {headerBar}
        <section
          className="p-5 rounded-2xl bg-[#131127] border border-white/10 space-y-4 shadow-xl"
          data-testid="host-create-guest-gate"
        >
          <ShieldCheck className="w-8 h-8 text-indigo-400" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Sign In Required</h2>
            <p className="text-xs text-slate-400">
              Sign in or save your session to a registered account before creating events.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In or Save Session</span>
          </button>
        </section>
        <MobileAuthModal
          isOpen={authModalOpen}
          initialMode="link"
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    );
  }

  if (statusError || !verification) {
    return (
      <div className="space-y-5 pb-8">
        {headerBar}
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-rose-500/30 text-center space-y-3"
          role="alert"
          data-testid="host-create-status-error"
        >
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
          <p className="text-xs text-slate-300">
            {statusError || 'Unable to verify host eligibility.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchStatus(true)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const isVerified = verification.emailVerified && verification.phoneVerified;

  return (
    <div className="space-y-5 pb-8">
      {headerBar}

      {!isVerified ? (
        <HostVerificationGate
          status={verification}
          onRefreshStatus={() => fetchStatus(true, { reloadAuth: false })}
          refreshing={refreshingStatus}
          currentUid={user?.uid ?? null}
          isAnonymous={isAnonymous}
          reloadUser={reloadUser}
        />
      ) : (
        <HostEventForm
          mode="create"
          onSubmitCreate={handleCreate}
          submitLabel="Create Event"
        />
      )}
    </div>
  );
};

