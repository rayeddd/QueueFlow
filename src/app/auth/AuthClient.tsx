"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  User,
  AtSign,
  AlertCircle,
  Loader2,
  Sparkles,
  ArrowRight,
  Shield,
  CheckCircle2,
} from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { trpc } from "@/lib/trpc/client";
import { validateUsername } from "@/lib/auth/username";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";

export default function AuthClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get("redirect") || "/profile";

  const {
    user,
    isAnonymous,
    isAuthenticated,
    signInWithEmail,
    registerWithEmail,
    error: authError,
    clearError,
  } = useAuth();

  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    checked: boolean;
    available?: boolean;
    reason?: string;
  }>({ checked: false });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Debounced real-time username availability check (REQ-04)
  useEffect(() => {
    if (mode !== "register") return;
    const trimmed = username.trim();
    if (!trimmed) {
      const timer = setTimeout(() => {
        setUsernameChecking(false);
        setUsernameStatus({ checked: false });
      }, 0);
      return () => clearTimeout(timer);
    }

    let active = true;
    const timeoutId = setTimeout(async () => {
      const validation = validateUsername(trimmed);
      if (!validation.valid) {
        if (!active) return;
        setUsernameChecking(false);
        setUsernameStatus({
          checked: true,
          available: false,
          reason: validation.error,
        });
        return;
      }

      if (active) setUsernameChecking(true);
      try {
        const res = await trpc.users.checkUsernameAvailability.query({ username: trimmed });
        if (!active) return;
        setUsernameChecking(false);
        setUsernameStatus({
          checked: true,
          available: res.available,
          reason: "reason" in res && typeof res.reason === "string" ? res.reason : undefined,
        });
      } catch (err: unknown) {
        if (!active) return;
        setUsernameChecking(false);
        setUsernameStatus({
          checked: true,
          available: false,
          reason: err instanceof Error ? err.message : "Failed to verify username availability.",
        });
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [username, mode]);

  const switchMode = (newMode: "signin" | "register") => {
    setMode(newMode);
    setLocalError(null);
    clearError();
    setSuccessMessage(null);
    setUsernameStatus({ checked: false });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearError();
    setSuccessMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setLocalError("Please enter your email address.");
      return;
    }
    if (!password) {
      setLocalError("Please enter your password.");
      return;
    }

    if (mode === "register") {
      if (password.length < 6) {
        setLocalError("Password must be at least 6 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setLocalError("Passwords do not match. Please verify both entries.");
        return;
      }

      const trimmedUsername = username.trim();
      if (!trimmedUsername) {
        setLocalError("Please choose a unique username.");
        return;
      }

      const validation = validateUsername(trimmedUsername);
      if (!validation.valid) {
        setLocalError(validation.error || "Please enter a valid username.");
        return;
      }

      if (usernameStatus.checked && !usernameStatus.available) {
        setLocalError(usernameStatus.reason || "Username is unavailable.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === "signin") {
        await signInWithEmail(trimmedEmail, password);
        setSuccessMessage("Signed in successfully! Redirecting...");
        setTimeout(() => {
          router.push(redirectTarget);
        }, 600);
      } else {
        const trimmedUsername = username.trim();
        const result = await registerWithEmail(trimmedEmail, password, displayName);

        // Claim chosen username upon registration
        if (trimmedUsername) {
          try {
            await trpc.users.claimUsername.mutate({ username: trimmedUsername });
          } catch (claimErr) {
            console.warn("Could not claim username immediately after registration:", claimErr);
          }
        }

        const msg = result.linked
          ? "Account created and linked to your guest session! Redirecting..."
          : "Account created successfully! Redirecting...";
        setSuccessMessage(msg);
        setTimeout(() => {
          router.push(redirectTarget);
        }, 800);
      }
    } catch (err: unknown) {
      // AuthContext already formats friendly errors and sets error state
      if (err instanceof Error) {
        setLocalError(err.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeError = localError || authError;

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background Ambient Glows */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-1/2 -translate-x-1/2 w-[600px] h-[450px] bg-cyan-500/10 rounded-full blur-[130px]" />
        <div className="absolute top-1/2 -right-40 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[130px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <Link
            href={redirectTarget}
            className="text-xs text-slate-400 hover:text-white transition-colors"
          >
            Continue as Guest &rarr;
          </Link>
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 flex-1 max-w-md mx-auto w-full px-4 py-8 sm:py-12 flex flex-col justify-center">
        <div className="p-6 sm:p-8 rounded-3xl bg-[#131127]/80 border border-white/10 shadow-2xl backdrop-blur-xl flex flex-col gap-6">
          {/* Header Title */}
          <div className="text-center flex flex-col items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {mode === "signin" ? "Sign In to QueueFlow" : "Create an Account"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              {mode === "signin"
                ? "Access your hosted events, appointments, and active queues"
                : "Save your guest session and manage your services permanently"}
            </p>
          </div>

          {/* Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Authentication Mode"
            className="grid grid-cols-2 p-1 rounded-2xl bg-white/5 border border-white/5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              onClick={() => switchMode("signin")}
              data-testid="tab-signin"
              className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                mode === "signin"
                  ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => switchMode("register")}
              data-testid="tab-register"
              className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                mode === "register"
                  ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Guest Linking Callout (Shown when registering from an active anonymous session) */}
          {mode === "register" && isAnonymous && (
            <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-start gap-3 text-xs text-cyan-200">
              <Sparkles className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold text-white">Saving your guest session</span>
                <p className="text-slate-300 leading-relaxed">
                  Your current tickets and hosted events will be preserved and linked to your new
                  account automatically.
                </p>
              </div>
            </div>
          )}

          {/* Already Authenticated Info (if user is already logged in as non-anonymous) */}
          {isAuthenticated && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-start gap-3 text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">You are already signed in</p>
                <p className="text-slate-300">
                  Signed in as <strong className="text-white">{user?.email}</strong>.
                </p>
                <Link
                  href="/profile"
                  className="mt-2 inline-flex items-center gap-1 font-semibold text-emerald-400 hover:underline"
                >
                  Go to Profile &rarr;
                </Link>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {activeError && (
            <div
              role="alert"
              aria-live="polite"
              data-testid="auth-error-banner"
              className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-xs text-rose-300"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-white">Authentication Error</span>
                <p className="leading-relaxed">{activeError}</p>
                {activeError.includes("already in use") && (
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="mt-1 text-left font-bold text-cyan-300 hover:underline"
                  >
                    Click here to switch to Sign In &rarr;
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Success Banner */}
          {successMessage && (
            <div
              role="status"
              data-testid="auth-success-banner"
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3 text-xs text-emerald-300"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-semibold">{successMessage}</p>
            </div>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === "register" && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="displayName"
                  className="text-xs font-semibold text-slate-300"
                >
                  Full Name (Optional)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    id="displayName"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Alex Morgan"
                    disabled={isSubmitting}
                    data-testid="register-name"
                    className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
                  />
                </div>
              </div>
            )}

            {mode === "register" && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="authUsername"
                    className="text-xs font-semibold text-slate-300"
                  >
                    Desired Username <span className="text-slate-500 font-normal">(Optional, unique)</span>
                  </label>
                  {usernameChecking ? (
                    <span className="flex items-center gap-1 text-[11px] text-cyan-400">
                      <Loader2 className="w-3 h-3 animate-spin" /> Checking...
                    </span>
                  ) : usernameStatus.checked ? (
                    usernameStatus.available ? (
                      <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3 h-3" /> Available
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[11px] text-rose-400 font-medium">
                        <AlertCircle className="w-3 h-3" /> Unavailable
                      </span>
                    )
                  ) : null}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <AtSign className="w-4 h-4" />
                  </div>
                  <input
                    id="authUsername"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setUsernameStatus({ checked: false });
                    }}
                    placeholder="alexmorgan"
                    disabled={isSubmitting}
                    autoComplete="username"
                    data-testid="auth-username-input"
                    className={`w-full pl-10 pr-4 py-2.5 bg-white/5 border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none transition-all ${
                      !usernameChecking && usernameStatus.checked && !usernameStatus.available
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-1 focus:ring-rose-400/30"
                        : !usernameChecking && usernameStatus.checked && usernameStatus.available
                        ? "border-emerald-500/60 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30"
                        : "border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30"
                    }`}
                  />
                </div>
                {!usernameChecking && usernameStatus.checked && !usernameStatus.available && usernameStatus.reason && (
                  <p
                    data-testid="username-error-message"
                    className="text-[11px] text-rose-400 pl-1"
                  >
                    {usernameStatus.reason}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="authEmail"
                className="text-xs font-semibold text-slate-300"
              >
                Email Address <span className="text-cyan-400">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  id="authEmail"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  disabled={isSubmitting}
                  data-testid="auth-email-input"
                  className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="authPassword"
                  className="text-xs font-semibold text-slate-300"
                >
                  Password <span className="text-cyan-400">*</span>
                </label>
                {mode === "register" && (
                  <span className="text-[11px] text-slate-400">Min 6 characters</span>
                )}
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="authPassword"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isSubmitting}
                  data-testid="auth-password-input"
                  className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
                />
              </div>
            </div>

            {mode === "register" && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="confirmPassword"
                  className="text-xs font-semibold text-slate-300"
                >
                  Confirm Password <span className="text-cyan-400">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="confirmPassword"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    disabled={isSubmitting}
                    data-testid="register-confirm-password"
                    className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="auth-submit-button"
              className="mt-2 w-full py-3 px-4 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-lg shadow-cyan-950/40 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed min-h-[48px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{mode === "signin" ? "Signing In..." : "Creating Account..."}</span>
                </>
              ) : (
                <>
                  <span>{mode === "signin" ? "Sign In" : "Save & Create Account"}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Privacy Note */}
          <div className="pt-2 border-t border-white/5 flex items-start gap-2.5 text-[11px] text-slate-400">
            <Shield className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p>
              QueueFlow authenticates sessions using secure Firebase credentials. Your personal
              tickets and host events are strictly isolated to your account.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
