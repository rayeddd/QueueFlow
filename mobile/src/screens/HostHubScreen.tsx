import { useState, useEffect, useCallback, type FC } from 'react';
import {
  CalendarPlus,
  LogIn,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Edit3,
  Sliders,
  MapPin,
  Users,
  Calendar,
  Star,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { MobileAuthModal } from '../components/auth/MobileAuthModal';
import {
  trpc,
  type HostedEventItem,
  type VerificationStatusResult,
} from '../lib/api';

export const HostHubScreen: FC = () => {
  const {
    user,
    loading: authLoading,
    isAnonymous,
    verificationStatus: sharedVerification,
    refreshVerificationStatus,
  } = useAuth();
  const { pushRoute } = useNavigation();
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [events, setEvents] = useState<HostedEventItem[]>([]);
  const [localVerification, setLocalVerification] = useState<VerificationStatusResult | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isRegistered = Boolean(user && !isAnonymous);

  const loadHostHub = useCallback(async () => {
    if (!isRegistered) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const verificationPromise =
        typeof refreshVerificationStatus === 'function'
          ? refreshVerificationStatus().catch(() => null)
          : trpc.users.getVerificationStatus.query().catch(() => null);
      const [hostedList, verifStatus] = await Promise.all([
        trpc.events.listHosted.query(),
        verificationPromise,
      ]);
      setEvents(hostedList);
      setLocalVerification(verifStatus ?? null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load your hosted events.');
    } finally {
      setLoadingData(false);
    }
  }, [isRegistered, refreshVerificationStatus]);

  useEffect(() => {
    if (isRegistered) {
      void loadHostHub();
    } else {
      setEvents([]);
      setLocalVerification(null);
    }
  }, [isRegistered, loadHostHub]);

  const verification = sharedVerification ?? localVerification;
  const isVerifiedHost = Boolean(verification?.emailVerified && verification?.phoneVerified);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-white">Host Hub</h1>
          <p className="text-xs text-slate-400">
            Create and manage your own events, live queues, and scheduled appointments.
          </p>
        </div>
        {isRegistered && (
          <button
            type="button"
            onClick={() => void loadHostHub()}
            disabled={loadingData}
            aria-label="Refresh hosted events"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#131127] border border-white/10 text-slate-300 hover:text-white shrink-0"
          >
            <RefreshCw className={`w-4 h-4 text-cyan-400 ${loadingData ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {authLoading ? (
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-white/10 animate-pulse space-y-4"
          data-testid="host-hub-loading"
        >
          <div className="h-5 w-40 bg-white/10 rounded" />
          <div className="h-4 w-full bg-white/10 rounded" />
          <div className="h-11 w-full bg-white/10 rounded-xl" />
        </div>
      ) : !isRegistered ? (
        <section
          className="p-5 rounded-2xl bg-[#131127] border border-white/10 space-y-4 shadow-xl"
          data-testid="host-hub-guest-gate"
        >
          <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-300">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-white">Sign In to Host Events</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              You can explore and join queues as a guest. To create or manage your own events on QueueFlow, sign in or save your current session to a registered account.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2 min-h-[48px] transition-all shadow-lg shadow-indigo-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In or Save Session</span>
          </button>
        </section>
      ) : (
        <div className="space-y-4" data-testid="host-hub-dashboard">
          {/* Verification Status & Create CTA */}
          <section className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl">
            {verification && (
              <div
                className="flex items-center justify-between gap-2 text-xs"
                data-testid="host-verification-summary"
              >
                <span className="text-slate-400 font-medium">Host Eligibility</span>
                {isVerifiedHost ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verified Host
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Verification Needed
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => pushRoute({ name: 'host-create-event' })}
              data-testid="host-create-event-btn"
              className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Create New Event</span>
            </button>
          </section>

          {/* Hosted Events List */}
          {loadingData && events.length === 0 ? (
            <div
              className="p-6 rounded-2xl bg-[#131127] border border-white/10 animate-pulse space-y-3"
              data-testid="host-events-loading"
            >
              <div className="h-5 w-36 bg-white/10 rounded" />
              <div className="h-20 w-full bg-white/10 rounded-xl" />
            </div>
          ) : loadError ? (
            <div
              className="p-5 rounded-2xl bg-[#131127] border border-rose-500/30 text-center space-y-3"
              role="alert"
              data-testid="host-events-error"
            >
              <AlertTriangle className="w-7 h-7 text-rose-400 mx-auto" />
              <p className="text-xs text-slate-300">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadHostHub()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          ) : events.length === 0 ? (
            <div
              className="p-6 rounded-2xl bg-[#131127] border border-white/10 text-center space-y-2"
              data-testid="host-events-empty"
            >
              <CalendarPlus className="w-8 h-8 text-cyan-400 mx-auto" />
              <h2 className="text-sm font-bold text-white">No Hosted Events Yet</h2>
              <p className="text-xs text-slate-400">
                Create your first live queue or appointment event to start serving attendees.
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid="host-events-list">
              {events.map((evt) => {
                const isAppt = evt.supportedModes?.includes('APPOINTMENT');
                return (
                  <article
                    key={evt.id}
                    data-testid={`hosted-event-card-${evt.id}`}
                    className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isAppt
                                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                                : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                            }`}
                          >
                            {isAppt ? <Calendar className="w-3 h-3" /> : <Users className="w-3 h-3" />}
                            <span>{isAppt ? 'APPOINTMENT' : 'LIVE QUEUE'}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-semibold text-slate-300">
                            {evt.status}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-white truncate">{evt.title}</h3>
                      </div>

                      {evt.ratingMetrics.count > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 shrink-0">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span>{evt.ratingMetrics.average.toFixed(1)}</span>
                        </span>
                      )}
                    </div>

                    {evt.location?.placeName && (
                      <p className="text-xs text-slate-400 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">{evt.location.placeName}</span>
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => pushRoute({ name: 'host-dashboard', eventId: evt.id })}
                        data-testid={`manage-event-btn-${evt.id}`}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Manage</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => pushRoute({ name: 'host-edit-event', eventId: evt.id })}
                        data-testid={`edit-event-btn-${evt.id}`}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Event</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <MobileAuthModal
        isOpen={authModalOpen}
        initialMode="link"
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
