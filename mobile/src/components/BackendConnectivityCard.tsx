import React, { useState, useEffect, useCallback } from 'react';
import {
  Server,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  RefreshCw,
  User,
  KeyRound,
  Database,
  AlertTriangle,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { trpc, getApiBaseUrl, fetchActiveEvents } from '../lib/api';
import { getMobileFirebaseClient } from '../lib/firebase';

export const BackendConnectivityCard: React.FC = () => {
  const {
    user,
    loading: authLoading,
    error: authError,
    isAnonymous,
    isAuthenticated,
    signOutUser,
    signInWithEmail,
    registerWithEmail,
  } = useAuth();

  const [apiConfig] = useState(() => getApiBaseUrl());
  const [firebaseClient] = useState(() => getMobileFirebaseClient());

  // Probing states
  const [healthStatus, setHealthStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [healthResponse, setHealthResponse] = useState<string | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [protectedStatus, setProtectedStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [protectedUid, setProtectedUid] = useState<string | null>(null);
  const [protectedError, setProtectedError] = useState<string | null>(null);

  const [eventsStatus, setEventsStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [eventsCount, setEventsCount] = useState<number | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);

  // Email form toggle for account linking / sign in testing
  const [showAuthForm, setShowAuthForm] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('register');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<string | null>(null);

  const probePublicHealth = useCallback(async () => {
    setHealthStatus('loading');
    setHealthError(null);
    try {
      const res = await trpc.healthCheck.query();
      setHealthResponse(JSON.stringify(res));
      setHealthStatus('success');
    } catch (err: unknown) {
      setHealthStatus('error');
      setHealthError(err instanceof Error ? err.message : 'Public health probe failed');
    }
  }, []);

  const probeProtectedCheck = useCallback(async () => {
    setProtectedStatus('loading');
    setProtectedError(null);
    try {
      const res = await trpc.protectedCheck.query();
      setProtectedUid(res.uid);
      setProtectedStatus('success');
    } catch (err: unknown) {
      setProtectedStatus('error');
      setProtectedError(err instanceof Error ? err.message : 'Protected check failed');
    }
  }, []);

  const probeEventsList = useCallback(async () => {
    setEventsStatus('loading');
    setEventsError(null);
    try {
      const res = await fetchActiveEvents(5);
      setEventsCount(res.count);
      setEventsStatus('success');
    } catch (err: unknown) {
      setEventsStatus('error');
      setEventsError(err instanceof Error ? err.message : 'Events query failed');
    }
  }, []);

  const runAllChecks = useCallback(async () => {
    await Promise.allSettled([probePublicHealth(), probeProtectedCheck(), probeEventsList()]);
  }, [probePublicHealth, probeProtectedCheck, probeEventsList]);

  // Run automatically once auth finishes loading
  useEffect(() => {
    if (!authLoading && user) {
      runAllChecks();
    }
  }, [authLoading, user, runAllChecks]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSubmitting(true);
    setFormFeedback(null);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(emailInput, passwordInput);
        setFormFeedback('Successfully signed in.');
      } else {
        const { linked } = await registerWithEmail(emailInput, passwordInput, 'Mobile User');
        setFormFeedback(
          linked
            ? 'Account successfully linked! Preserved anonymous UID.'
            : 'New account registered successfully.'
        );
      }
      setEmailInput('');
      setPasswordInput('');
      setShowAuthForm(false);
      // Re-run checks with updated credentials
      setTimeout(runAllChecks, 300);
    } catch (err: unknown) {
      setFormFeedback(err instanceof Error ? err.message : 'Authentication action failed');
    } finally {
      setFormSubmitting(false);
    }
  };

  const isAnyLoading =
    healthStatus === 'loading' || protectedStatus === 'loading' || eventsStatus === 'loading';

  return (
    <div className="space-y-4">
      {/* 1. Firebase Identity Card */}
      <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3.5 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <User className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Firebase Identity State
            </h3>
          </div>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
              firebaseClient.isConfigured
                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60'
                : 'bg-rose-950 text-rose-400 border border-rose-800/60'
            }`}
          >
            {firebaseClient.isConfigured ? 'SDK Initialized' : 'Config Error'}
          </span>
        </div>

        {firebaseClient.configError && (
          <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{firebaseClient.configError}</span>
          </div>
        )}

        {authError && (
          <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs">
            {authError}
          </div>
        )}

        <div className="space-y-2 bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Account Type:</span>
            <span className="font-semibold text-white">
              {authLoading ? (
                'Loading...'
              ) : isAnonymous ? (
                <span className="text-amber-400">Anonymous Guest</span>
              ) : isAuthenticated ? (
                <span className="text-emerald-400">Registered Account</span>
              ) : (
                <span className="text-slate-500">Unauthenticated</span>
              )}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">Firebase UID:</span>
            <span
              className="font-mono text-[11px] text-cyan-300 select-all max-w-[180px] truncate"
              title={user?.uid ?? 'None'}
            >
              {user?.uid ?? (authLoading ? 'Acquiring...' : 'None')}
            </span>
          </div>

          {user?.email && (
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Email:</span>
              <span className="text-slate-200">{user.email}</span>
            </div>
          )}
        </div>

        {/* Identity actions */}
        <div className="flex items-center space-x-2 pt-1">
          <button
            onClick={() => setShowAuthForm(!showAuthForm)}
            className="flex-1 py-2 px-3 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 text-xs font-semibold flex items-center justify-center space-x-1.5 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{isAnonymous ? 'Link Registered Account' : 'Sign In / Switch'}</span>
          </button>

          <button
            onClick={signOutUser}
            className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-medium flex items-center justify-center space-x-1 transition-colors"
            title="Reset and provision new anonymous session"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Reset Guest</span>
          </button>
        </div>

        {/* Expandable Account Linking / Auth Form */}
        {showAuthForm && (
          <form
            onSubmit={handleAuthSubmit}
            className="p-3.5 rounded-xl bg-slate-950 border border-indigo-900/60 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-bold text-white">
                {isAnonymous ? 'Upgrade & Link Guest Session' : 'Account Sign In'}
              </span>
              <div className="flex items-center space-x-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={authMode === 'register' ? 'text-indigo-400 font-bold' : 'text-slate-500'}
                >
                  Register
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={authMode === 'signin' ? 'text-indigo-400 font-bold' : 'text-slate-500'}
                >
                  Sign In
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="email"
                required
                placeholder="Email address"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="password"
                required
                placeholder="Password (min 6 chars)"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={formSubmitting}
              className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
            >
              {formSubmitting
                ? 'Processing...'
                : authMode === 'register'
                ? isAnonymous
                  ? 'Link Credentials to Guest UID'
                  : 'Register Account'
                : 'Sign In'}
            </button>
          </form>
        )}

        {formFeedback && (
          <div className="text-[11px] p-2 rounded-lg bg-indigo-950/60 border border-indigo-800/50 text-indigo-300">
            {formFeedback}
          </div>
        )}
      </section>

      {/* 2. Backend Connectivity & Probes Card */}
      <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3.5 shadow-xl shadow-black/30">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Server className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Next.js Backend Probes
            </h3>
          </div>
          <button
            onClick={runAllChecks}
            disabled={isAnyLoading}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-50 transition-colors"
            title="Refresh All Probes"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isAnyLoading ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center justify-between bg-slate-950/40 px-3 py-2 rounded-xl border border-slate-800/60">
          <span>Target Origin:</span>
          <span className="font-mono text-slate-200">{apiConfig.url || 'Not configured'}</span>
        </div>

        {apiConfig.isProductionWarning && (
          <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-800/80 text-amber-300 text-[11px] flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              Insecure local API URL in production mode. Release APK builds block cleartext HTTP traffic and require a reachable HTTPS endpoint.
            </span>
          </div>
        )}

        {/* Probe 1: Public Health Check */}
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300 flex items-center space-x-1.5">
              <span>Public Health Probe</span>
              <span className="text-[10px] text-slate-500 font-mono">(/api/trpc/healthCheck)</span>
            </span>
            {healthStatus === 'loading' && <span className="text-cyan-400 animate-pulse">Checking...</span>}
            {healthStatus === 'success' && (
              <span className="text-emerald-400 flex items-center space-x-1 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>200 OK</span>
              </span>
            )}
            {healthStatus === 'error' && (
              <span className="text-rose-400 flex items-center space-x-1 font-semibold">
                <XCircle className="w-3.5 h-3.5" />
                <span>Failed</span>
              </span>
            )}
          </div>
          {healthResponse && (
            <p className="font-mono text-[11px] text-emerald-400/90 bg-emerald-950/20 px-2 py-1 rounded border border-emerald-900/40">
              Response: {healthResponse}
            </p>
          )}
          {healthError && <p className="text-[11px] text-rose-400">{healthError}</p>}
        </div>

        {/* Probe 2: Authenticated Protected Check */}
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300 flex items-center space-x-1.5">
              <span>Protected Auth Probe</span>
              <span className="text-[10px] text-slate-500 font-mono">(Bearer ID Token)</span>
            </span>
            {protectedStatus === 'loading' && <span className="text-cyan-400 animate-pulse">Verifying...</span>}
            {protectedStatus === 'success' && (
              <span className="text-emerald-400 flex items-center space-x-1 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Token Validated</span>
              </span>
            )}
            {protectedStatus === 'error' && (
              <span className="text-rose-400 flex items-center space-x-1 font-semibold">
                <XCircle className="w-3.5 h-3.5" />
                <span>Rejected</span>
              </span>
            )}
          </div>

          {protectedUid && (
            <div className="space-y-1 bg-emerald-950/20 p-2 rounded border border-emerald-900/40 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Server Decoded UID:</span>
                <span className="font-mono text-cyan-300">{protectedUid}</span>
              </div>
              {user?.uid === protectedUid ? (
                <div className="flex items-center space-x-1 text-emerald-400 text-[10px] font-semibold pt-0.5">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Verified server UID strictly matches client session UID</span>
                </div>
              ) : (
                <div className="text-rose-400 text-[10px]">Warning: Decoded UID mismatch!</div>
              )}
            </div>
          )}
          {protectedError && <p className="text-[11px] text-rose-400">{protectedError}</p>}
        </div>

        {/* Probe 3: Real Database Query */}
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300 flex items-center space-x-1.5">
              <Database className="w-3.5 h-3.5 text-indigo-400" />
              <span>Real Firestore Read</span>
              <span className="text-[10px] text-slate-500 font-mono">(events.listActive)</span>
            </span>
            {eventsStatus === 'loading' && <span className="text-cyan-400 animate-pulse">Querying...</span>}
            {eventsStatus === 'success' && (
              <span className="text-emerald-400 flex items-center space-x-1 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{eventsCount} Active Events</span>
              </span>
            )}
            {eventsStatus === 'error' && (
              <span className="text-rose-400 flex items-center space-x-1 font-semibold">
                <XCircle className="w-3.5 h-3.5" />
                <span>Query Failed</span>
              </span>
            )}
          </div>
          {eventsError && <p className="text-[11px] text-rose-400">{eventsError}</p>}
        </div>
      </section>
    </div>
  );
};
