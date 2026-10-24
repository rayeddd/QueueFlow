"use client";

import React, { useState, useEffect } from "react";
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
  Edit3,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LogIn,
  X,
  Calendar,
  RefreshCw,
  Clock,
} from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { trpc } from "@/lib/trpc/client";
import { updateProfileSchema, type UserProfile, type UpdateProfileInput } from "@/lib/auth/profile-schema";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";

function formatMemberDate(isoString?: string | null): string | null {
  if (!isoString) return null;
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return null;
  }
}

export function validateProfileInput(input: {
  displayName: string;
  phoneNumber?: string | null;
}): { success: true; data: UpdateProfileInput } | { success: false; error: string } {
  const result = updateProfileSchema.safeParse({
    displayName: input.displayName,
    phoneNumber: input.phoneNumber && input.phoneNumber.trim() !== "" ? input.phoneNumber.trim() : null,
  });

  if (!result.success) {
    return {
      success: false,
      error: result.error.issues[0]?.message || "Invalid profile data.",
    };
  }

  return {
    success: true,
    data: result.data,
  };
}

export interface ProfileClientProps {
  initialProfile?: UserProfile | null;
  initialIsEditing?: boolean;
  initialFormError?: string | null;
  initialProfileError?: string | null;
  initialSaveSuccessMessage?: string | null;
  initialCooldownSeconds?: number;
  initialVerificationSent?: boolean;
  initialVerificationNotice?: { type: "success" | "info" | "error"; message: string } | null;
}

export default function ProfileClient({
  initialProfile,
  initialIsEditing,
  initialFormError,
  initialProfileError,
  initialSaveSuccessMessage,
  initialCooldownSeconds,
  initialVerificationSent,
  initialVerificationNotice,
}: ProfileClientProps = {}) {
  const {
    user,
    loading: authLoading,
    isAnonymous,
    isAuthenticated,
    emailVerified,
    signOutUser,
    sendVerificationEmail,
    reloadUser,
    error: authError,
  } = useAuth();

  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  const [isRefreshingVerification, setIsRefreshingVerification] = useState(false);
  const [verificationSent, setVerificationSent] = useState(initialVerificationSent ?? false);
  const [cooldownSeconds, setCooldownSeconds] = useState(initialCooldownSeconds ?? 0);
  const [verificationNotice, setVerificationNotice] = useState<{
    type: "success" | "info" | "error";
    message: string;
  } | null>(initialVerificationNotice ?? null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Authoritative Profile State
  const [profile, setProfile] = useState<UserProfile | null>(initialProfile ?? null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(
    !initialProfile && isAuthenticated && !isAnonymous
  );
  const [profileError, setProfileError] = useState<string | null>(initialProfileError ?? null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(
    initialSaveSuccessMessage ?? null
  );

  // Editing state
  const [isEditing, setIsEditing] = useState(initialIsEditing ?? false);
  const [editDisplayName, setEditDisplayName] = useState(initialProfile?.displayName ?? "");
  const [editPhoneNumber, setEditPhoneNumber] = useState(initialProfile?.phoneNumber ?? "");
  const [formError, setFormError] = useState<string | null>(initialFormError ?? null);
  const [isSaving, setIsSaving] = useState(false);

  // Synchronize authoritative profile from tRPC backend
  useEffect(() => {
    let active = true;

    const loadProfile = async () => {
      // Anonymous visitors or missing users cannot hold an authoritative profile document
      if (!isAuthenticated || isAnonymous || !user?.uid) {
        if (active) {
          setProfile(null);
          setIsLoadingProfile(false);
        }
        return;
      }

      if (initialProfile && initialProfile.uid === user.uid) {
        if (active) {
          setProfile(initialProfile);
          setEditDisplayName(initialProfile.displayName);
          setEditPhoneNumber(initialProfile.phoneNumber ?? "");
          setIsLoadingProfile(false);
        }
        return;
      }

      if (active) {
        setIsLoadingProfile(true);
        setProfileError(null);
      }

      try {
        const data = await trpc.users.getProfile.query();
        if (active) {
          setProfile(data);
          setEditDisplayName(data.displayName);
          setEditPhoneNumber(data.phoneNumber ?? "");
        }
      } catch (err: unknown) {
        if (active) {
          console.error("Failed to load user profile:", err);
          setProfileError(err instanceof Error ? err.message : "Failed to load profile details.");
        }
      } finally {
        if (active) {
          setIsLoadingProfile(false);
        }
      }
    };

    loadProfile();

    return () => {
      active = false;
    };
  }, [user?.uid, isAuthenticated, isAnonymous, initialProfile]);

  // Resend cooldown countdown
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Auto-refresh verification status on window focus or visibility change
  useEffect(() => {
    if (!isAuthenticated || isAnonymous || emailVerified || !reloadUser) return;

    const handleFocus = () => {
      if (reloadUser && typeof document !== "undefined" && document.visibilityState === "visible") {
        reloadUser().catch(() => {});
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, [isAuthenticated, isAnonymous, emailVerified, reloadUser]);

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
    if (cooldownSeconds > 0 || isSendingVerification) return;
    setActionError(null);
    setVerificationNotice(null);
    setIsSendingVerification(true);
    try {
      await sendVerificationEmail();
      setVerificationSent(true);
      setCooldownSeconds(60);
      setVerificationNotice({
        type: "success",
        message: "Verification email sent! Check your inbox (and spam folder) for the confirmation link.",
      });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setVerificationNotice({ type: "error", message: err.message });
      }
    } finally {
      setIsSendingVerification(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (isRefreshingVerification) return;
    setActionError(null);
    setVerificationNotice(null);
    setIsRefreshingVerification(true);
    try {
      const refreshedUser = reloadUser ? await reloadUser() : null;
      if (refreshedUser?.emailVerified) {
        setVerificationNotice({
          type: "success",
          message: "Email successfully verified! Your account is now fully verified.",
        });
      } else {
        setVerificationNotice({
          type: "info",
          message: "Email is not verified yet. If you just clicked the link, please wait a moment and try again.",
        });
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setVerificationNotice({ type: "error", message: err.message });
      }
    } finally {
      setIsRefreshingVerification(false);
    }
  };

  const handleStartEdit = () => {
    setFormError(null);
    setProfileError(null);
    setSaveSuccessMessage(null);
    setEditDisplayName(profile?.displayName || user?.displayName || "");
    setEditPhoneNumber(profile?.phoneNumber || "");
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormError(null);
    setEditDisplayName(profile?.displayName || user?.displayName || "");
    setEditPhoneNumber(profile?.phoneNumber || "");
    setIsEditing(false);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFormError(null);
    setProfileError(null);
    setSaveSuccessMessage(null);

    const validationResult = validateProfileInput({
      displayName: editDisplayName,
      phoneNumber: editPhoneNumber,
    });

    if (!validationResult.success) {
      setFormError(validationResult.error);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await trpc.users.updateProfile.mutate(validationResult.data);
      setProfile(updated);
      setEditDisplayName(updated.displayName);
      setEditPhoneNumber(updated.phoneNumber ?? "");
      setIsEditing(false);
      setSaveSuccessMessage("Profile updated successfully.");
    } catch (err: unknown) {
      console.error("Failed to update profile:", err);
      setFormError(err instanceof Error ? err.message : "Failed to save profile changes.");
    } finally {
      setIsSaving(false);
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
                      : profile?.displayName || user?.displayName || user?.email || "Authenticated User"}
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

                {isAuthenticated && (user?.email || profile?.email) && (
                  <p
                    data-testid="profile-email-text"
                    className="text-xs text-slate-300 flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{profile?.email || user?.email}</span>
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
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col gap-3 text-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-amber-200">
                  <Mail className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Your email is not verified yet. Verification ensures you can recover access, receive queue alerts,
                    and perform protected host actions.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {/* Resend / Send Button */}
                  <button
                    type="button"
                    onClick={handleSendVerification}
                    disabled={isSendingVerification || cooldownSeconds > 0}
                    data-testid="send-verification-button"
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 transition-all shrink-0 flex items-center gap-1.5 min-h-[36px] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSendingVerification ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending...</span>
                      </>
                    ) : cooldownSeconds > 0 ? (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        <span>Resend in {cooldownSeconds}s</span>
                      </>
                    ) : verificationSent ? (
                      <>
                        <Mail className="w-3.5 h-3.5" />
                        <span>Resend Verification Link</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send Verification Link</span>
                      </>
                    )}
                  </button>

                  {/* Manual Refresh / Check Status Button */}
                  <button
                    type="button"
                    onClick={handleRefreshVerification}
                    disabled={isRefreshingVerification}
                    data-testid="refresh-verification-button"
                    aria-label="Check email verification status"
                    className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors shrink-0 flex items-center gap-1.5 min-h-[36px] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isRefreshingVerification ? "animate-spin" : ""}`} />
                    <span>{isRefreshingVerification ? "Checking..." : "Check Status"}</span>
                  </button>
                </div>
              </div>

              {/* Verification Notice Feedback */}
              {verificationNotice && (
                <div
                  role="status"
                  data-testid={
                    verificationNotice.type === "success"
                      ? "verification-notice-success"
                      : verificationNotice.type === "error"
                      ? "verification-notice-error"
                      : "verification-notice-info"
                  }
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                    verificationNotice.type === "success"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                      : verificationNotice.type === "error"
                      ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                      : "bg-amber-500/15 border-amber-500/30 text-amber-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {verificationNotice.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : verificationNotice.type === "error" ? (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <Info className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                    <span>{verificationNotice.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVerificationNotice(null)}
                    aria-label="Dismiss verification notice"
                    className="hover:opacity-80 p-0.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Celebratory Banner when verified and success notice present */}
          {isAuthenticated && emailVerified && verificationNotice?.type === "success" && (
            <div
              role="status"
              data-testid="verification-confirmed-banner"
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-emerald-300"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{verificationNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setVerificationNotice(null)}
                aria-label="Dismiss banner"
                className="text-emerald-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Authoritative Profile Details / Editing Section (Registered Users) */}
          {isAuthenticated && !isAnonymous && (
            <div className="pt-4 border-t border-white/5 flex flex-col gap-4">
              {/* Success Notification */}
              {saveSuccessMessage && (
                <div
                  role="status"
                  data-testid="profile-save-success"
                  className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-emerald-300"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{saveSuccessMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSaveSuccessMessage(null)}
                    aria-label="Dismiss success message"
                    className="text-emerald-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Profile Load / Mutation Error */}
              {profileError && (
                <div
                  role="alert"
                  data-testid="profile-server-error"
                  className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-300"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{profileError}</span>
                </div>
              )}

              {isLoadingProfile && !profile ? (
                <div
                  data-testid="profile-loading-state"
                  className="p-4 rounded-2xl bg-white/5 border border-white/5 flex items-center gap-3 text-xs text-slate-400"
                >
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>Loading authoritative profile...</span>
                </div>
              ) : isEditing ? (
                /* Profile Edit Form */
                <form
                  data-testid="profile-edit-form"
                  onSubmit={handleSaveProfile}
                  className="p-4 sm:p-5 rounded-2xl bg-[#0B0A1A]/70 border border-cyan-500/30 flex flex-col gap-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/5">
                    <div className="flex items-center gap-2">
                      <Edit3 className="w-4 h-4 text-cyan-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                        Edit Profile Details
                      </h3>
                    </div>
                    <span className="text-[10px] text-slate-400">Authoritative profile</span>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      data-testid="profile-form-error"
                      className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <label className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        Display Name <span className="text-cyan-400">*</span>
                      </span>
                      <span className="text-[10px] text-slate-400">{editDisplayName.length}/100</span>
                    </div>
                    <input
                      type="text"
                      data-testid="profile-display-name-input"
                      value={editDisplayName}
                      onChange={(e) => {
                        setEditDisplayName(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      maxLength={100}
                      required
                      placeholder="e.g. Dr. Alex Morgan"
                      disabled={isSaving}
                      className="w-full bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
                    />
                    <span className="text-[11px] text-slate-400">
                      Your authoritative name displayed on hosted events, queue tickets, and dashboard.
                    </span>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">Phone Number (Optional)</span>
                    </div>
                    <input
                      type="tel"
                      data-testid="profile-phone-input"
                      value={editPhoneNumber}
                      onChange={(e) => {
                        setEditPhoneNumber(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="+1 (555) 123-4567"
                      disabled={isSaving}
                      className="w-full bg-[#0B0A1A] border border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50"
                    />
                    <span className="text-[11px] text-slate-400">
                      Optional contact number for appointment notifications and host contact.
                    </span>
                  </label>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      data-testid="profile-cancel-edit-button"
                      onClick={handleCancelEdit}
                      disabled={isSaving}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors min-h-[40px] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-testid="profile-save-button"
                      disabled={isSaving}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors min-h-[40px] flex items-center gap-1.5 shadow-md shadow-cyan-950/40 disabled:opacity-50"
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
                /* Profile Details View */
                <div
                  data-testid="profile-details-view"
                  className="p-4 sm:p-5 rounded-2xl bg-white/[0.03] border border-white/5 flex flex-col gap-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/5">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-cyan-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        Profile Details
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="edit-profile-button"
                      onClick={handleStartEdit}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-cyan-300 hover:text-white bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 transition-all flex items-center gap-1.5 min-h-[36px]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Profile</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="flex flex-col gap-1 p-3 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Display Name
                      </span>
                      <span data-testid="profile-display-name-val" className="text-sm font-semibold text-white">
                        {profile?.displayName || user?.displayName || "Not set"}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 p-3 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Contact Phone
                      </span>
                      <span data-testid="profile-phone-val" className="text-sm font-semibold text-slate-200">
                        {profile?.phoneNumber || "Not provided"}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 p-3 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Member Since
                      </span>
                      <span
                        data-testid="profile-member-since-val"
                        className="text-sm text-slate-300 flex items-center gap-1.5"
                      >
                        <Calendar className="w-3.5 h-3.5 text-slate-500" />
                        <span>{formatMemberDate(profile?.createdAt) || "Active"}</span>
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 p-3 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Last Profile Update
                      </span>
                      <span data-testid="profile-updated-at-val" className="text-sm text-slate-400">
                        {formatMemberDate(profile?.updatedAt) || "Never"}
                      </span>
                    </div>
                  </div>
                </div>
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

          {/* Guest Account Notice */}
          {isAnonymous && (
            <div
              data-testid="guest-profile-notice"
              className="p-3.5 rounded-2xl bg-white/5 border border-white/5 text-xs text-slate-400 flex items-start gap-2.5"
            >
              <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <p>
                You are currently using QueueFlow as a guest. Guest sessions can join queues and book appointments,
                but persistent profile editing requires an account.
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-white/5 flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed">
            <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p>
              QueueFlow uses a single unified account model. There are no mutually exclusive host and attendee roles:
              you can organize events and wait in queues simultaneously.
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
