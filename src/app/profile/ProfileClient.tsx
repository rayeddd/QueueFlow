"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  User,
  Shield,
  Ticket,
  Sparkles,
  ChevronRight,
  Compass,
  Info,
  Layers,
  LogOut,
  Mail,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";

export default function ProfileClient() {
  const {
    user,
    loading: authLoading,
    isAnonymous,
    isAuthenticated,
    emailVerified,
    signOutUser,
    sendVerificationEmail,
    error: authError,
  } = useAuth();

  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSignOut = async () => {
    setActionError(null);
    setIsSigningOut(true);
    try {
      await signOutUser();
    } catch (err: unknown) {
      if (err instanceof Error) {
        setActionError(err.message);
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleSendVerification = async () => {
    setActionError(null);
    setIsSendingVerification(true);
    try {
      await sendVerificationEmail();
      setVerificationSent(true);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setActionError(err.message);
      }
    } finally {
      setIsSendingVerification(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background Ambient Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -right-40 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="text-xs sm:text-sm font-semibold text-slate-300 hover:text-white px-3 py-2 min-h-[44px] flex items-center gap-1.5 transition-colors"
            >
              <Compass className="w-4 h-4 text-cyan-400" />
              <span>Explore</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6 pb-28 md:pb-12">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Account Profile
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Manage your session identity and access both your hosted events and attendee tickets.
          </p>
        </div>

        {/* Global Action / Error Alerts */}
        {(actionError || authError) && (
          <div
            role="alert"
            data-testid="profile-error-banner"
            className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-xs text-rose-300"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold text-white">Notice</span>
              <p>{actionError || authError}</p>
            </div>
          </div>
        )}

        {/* Identity Card */}
        <div className="p-5 sm:p-6 rounded-3xl bg-[#131127]/80 border border-white/10 shadow-xl flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
                <User className="w-7 h-7" />
              </div>

              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    data-testid="profile-display-name"
                    className="font-bold text-base sm:text-lg text-white"
                  >
                    {authLoading
                      ? "Loading session..."
                      : isAnonymous
                      ? "Guest Session"
                      : user?.displayName || user?.email || "Authenticated User"}
                  </span>

                  <span
                    data-testid="profile-auth-badge"
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      isAuthenticated
                        ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                        : "bg-cyan-500/10 text-cyan-300 border-cyan-500/20"
                    }`}
                  >
                    {authLoading ? "Checking" : isAuthenticated ? "Verified" : "Anonymous"}
                  </span>

                  {isAuthenticated && (
                    <span
                      data-testid="email-verification-badge"
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        emailVerified
                          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                          : "bg-amber-500/10 text-amber-300 border-amber-500/20"
                      }`}
                    >
                      {emailVerified ? "Email Verified" : "Email Unverified"}
                    </span>
                  )}
                </div>

                {isAuthenticated && user?.email && (
                  <p
                    data-testid="profile-email-text"
                    className="text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{user.email}</span>
                  </p>
                )}

                <p
                  data-testid="profile-uid-text"
                  className="text-xs text-slate-400 font-mono truncate"
                >
                  UID: {authLoading ? "..." : user ? user.uid : "None"}
                </p>
              </div>
            </div>

            {/* Auth Action Buttons (Sign Out if authenticated; Sign In / Register CTA if guest) */}
            <div className="flex items-center gap-2 self-start sm:self-center">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isSigningOut}
                  data-testid="sign-out-button"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-rose-300 hover:text-white bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition-all flex items-center gap-1.5 min-h-[40px] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSigningOut ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Signing Out...</span>
                    </>
                  ) : (
                    <>
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </>
                  )}
                </button>
              ) : (
                <Link
                  href="/auth?redirect=/profile"
                  data-testid="sign-in-button"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-md shadow-cyan-950/30 flex items-center gap-1.5 min-h-[40px]"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In / Register</span>
                </Link>
              )}
            </div>
          </div>

          {/* Email Verification Action (Shown for authenticated users with unverified email) */}
          {isAuthenticated && !emailVerified && (
            <div
              data-testid="email-verification-prompt"
              className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-start gap-2 text-amber-200">
                <Mail className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p>
                  Your email is not verified yet. Verification ensures you can recover access and
                  receive notifications.
                </p>
              </div>

              {verificationSent ? (
                <span className="text-emerald-300 font-semibold flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Verification email sent!
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSendVerification}
                  disabled={isSendingVerification}
                  data-testid="send-verification-button"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 transition-colors shrink-0 flex items-center gap-1.5 min-h-[32px] disabled:opacity-50"
                >
                  {isSendingVerification ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <span>Send Verification Link</span>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Guest Account Upgrade Callout */}
          {isAnonymous && (
            <div
              data-testid="guest-upgrade-banner"
              className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 to-indigo-950/40 border border-cyan-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-white">Save your guest tickets &amp; services</h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Register an email and password to preserve your session across devices. Your existing
                    tickets and events will transfer automatically.
                  </p>
                </div>
              </div>

              <Link
                href="/auth?redirect=/profile"
                data-testid="upgrade-guest-button"
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors shrink-0 shadow-md shadow-cyan-950/40 flex items-center gap-1.5"
              >
                <span>Save Session</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          <div className="pt-4 border-t border-white/5 flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed">
            <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p>
              QueueFlow uses a single unified account model. There are no mutually exclusive host and attendee roles: you can organize events and wait in queues simultaneously.
            </p>
          </div>
        </div>

        {/* Quick Links Section */}
        <div className="flex flex-col gap-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
            Activity &amp; Management
          </h2>

          <div className="grid grid-cols-1 gap-2.5">
            <Link
              href="/activity"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 group-hover:scale-105 transition-transform">
                  <Ticket className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    My Activity
                  </span>
                  <p className="text-xs text-slate-400">
                    Active tickets, upcoming appointments, and past visit history
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>

            <Link
              href="/host"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-transform">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    Host Hub
                  </span>
                  <p className="text-xs text-slate-400">
                    Manage hosted events, active queues, and call visitors
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>

            <Link
              href="/host/new"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 group-hover:scale-105 transition-transform">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    Create New Event
                  </span>
                  <p className="text-xs text-slate-400">
                    Set up a new virtual queue or appointment service
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>
          </div>
        </div>

        {/* Security & Architecture Note */}
        <div className="p-4 rounded-2xl bg-white/5 border border-white/5 flex items-start gap-3 text-xs text-slate-400">
          <Shield className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <p>
            QueueFlow verifies authorization at the event level. Your private host actions are isolated and protected through Firebase Auth and server-side rules.
          </p>
        </div>
      </main>

      {/* Global Bottom Navigation */}
      <BottomNav />
    </div>
  );
}
