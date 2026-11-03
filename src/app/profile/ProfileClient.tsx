"use client";

import React, { useState, useEffect, useRef } from "react";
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
  Phone,
  Smartphone,
  ShieldCheck,
  AtSign,
} from "lucide-react";
import { RecaptchaVerifier, type ConfirmationResult, type ApplicationVerifier } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { useAuth } from "@/lib/auth/AuthContext";
import { trpc } from "@/lib/trpc/client";
import { updateProfileSchema, type UserProfile, type UpdateProfileInput } from "@/lib/auth/profile-schema";
import { validateUsername } from "@/lib/auth/username";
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
  username?: string | null;
}): { success: true; data: UpdateProfileInput } | { success: false; error: string } {
  const payload: UpdateProfileInput = {
    displayName: input.displayName,
    phoneNumber: input.phoneNumber && input.phoneNumber.trim() !== "" ? input.phoneNumber.trim() : null,
  };

  if (input.username !== undefined) {
    payload.username = input.username && input.username.trim() !== "" ? input.username.trim() : null;
  }

  const result = updateProfileSchema.safeParse(payload);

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
  initialPhoneCooldownSeconds?: number;
  initialPhoneNotice?: { type: "success" | "info" | "error"; message: string } | null;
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
  initialPhoneCooldownSeconds,
  initialPhoneNotice,
}: ProfileClientProps = {}) {
  const {
    user,
    loading: authLoading,
    isAnonymous,
    isAuthenticated,
    emailVerified,
    phoneVerified,
    phoneNumber: authPhoneNumber,
    signOutUser,
    sendVerificationEmail,
    reloadUser,
    linkUserPhone,
    confirmPhoneOtp,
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

  // Phone Verification States
  const [phoneInput, setPhoneInput] = useState(initialProfile?.phoneNumber ?? "");
  const [otpCode, setOtpCode] = useState("");
  const [isSendingPhoneOtp, setIsSendingPhoneOtp] = useState(false);
  const [isConfirmingPhoneOtp, setIsConfirmingPhoneOtp] = useState(false);
  const [phoneCooldownSeconds, setPhoneCooldownSeconds] = useState(initialPhoneCooldownSeconds ?? 0);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [phoneNotice, setPhoneNotice] = useState<{
    type: "success" | "info" | "error";
    message: string;
  } | null>(initialPhoneNotice ?? null);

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
  const [editUsername, setEditUsername] = useState(initialProfile?.username ?? "");
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    checked: boolean;
    available?: boolean;
    reason?: string;
  }>({ checked: false });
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
          setEditUsername(initialProfile.username ?? "");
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
          setEditUsername(data.username ?? "");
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

  // Debounced real-time username availability check (REQ-04)
  useEffect(() => {
    if (!isEditing) return;

    const trimmed = editUsername.trim();
    if (!trimmed) {
      const timer = setTimeout(() => {
        setUsernameChecking(false);
        setUsernameStatus({ checked: false });
      }, 0);
      return () => clearTimeout(timer);
    }

    // If matches currently claimed username, it is available to the caller
    if (profile?.username && trimmed.toLowerCase() === profile.username.toLowerCase()) {
      const timer = setTimeout(() => {
        setUsernameChecking(false);
        setUsernameStatus({ checked: true, available: true });
      }, 0);
      return () => clearTimeout(timer);
    }

    let active = true;
    const handler = setTimeout(async () => {
      // Client-side format pre-validation
      const clientValidation = validateUsername(trimmed);
      if (!clientValidation.valid) {
        if (!active) return;
        setUsernameChecking(false);
        setUsernameStatus({
          checked: true,
          available: false,
          reason: clientValidation.error,
        });
        return;
      }

      if (active) setUsernameChecking(true);
      try {
        const res = await trpc.users.checkUsernameAvailability.query({ username: trimmed });
        if (!active) return;
        setUsernameStatus({
          checked: true,
          available: res.available || res.isCurrent,
          reason: "reason" in res && typeof res.reason === "string" ? res.reason : undefined,
        });
      } catch (err: unknown) {
        if (!active) return;
        setUsernameStatus({
          checked: true,
          available: false,
          reason: err instanceof Error ? err.message : "Error checking username.",
        });
      } finally {
        if (active) {
          setUsernameChecking(false);
        }
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(handler);
    };
  }, [editUsername, isEditing, profile?.username]);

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
    if (!isAuthenticated || isAnonymous || (emailVerified && phoneVerified) || !reloadUser) return;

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
  }, [isAuthenticated, isAnonymous, emailVerified, phoneVerified, reloadUser]);

  // Phone resend cooldown countdown
  useEffect(() => {
    if (phoneCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setPhoneCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [phoneCooldownSeconds]);

  const isMountedRef = useRef(true);

  // Helper to safely get or create invisible reCAPTCHA verifier
  const getOrCreateRecaptchaVerifier = (): ApplicationVerifier => {
    if (typeof window === "undefined") {
      return { type: "recaptcha", verify: async () => "dummy-token" };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    if (!w.recaptchaVerifier) {
      try {
        const { auth } = getFirebaseClient();
        const container = document.getElementById("recaptcha-container");
        if (container) {
          w.recaptchaVerifier = new RecaptchaVerifier(auth, "recaptcha-container", {
            size: "invisible",
          });
        } else {
          w.recaptchaVerifier = {
            type: "recaptcha",
            verify: async () => "dummy-token",
          };
        }
      } catch {
        w.recaptchaVerifier = {
          type: "recaptcha",
          verify: async () => "dummy-token",
        };
      }
    }
    return w.recaptchaVerifier;
  };

  // Helper to cleanly reset/clear reCAPTCHA verifier widget
  const resetRecaptchaVerifier = () => {
    if (typeof window !== "undefined") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any;
      if (w.recaptchaVerifier) {
        try {
          if (typeof w.recaptchaVerifier.clear === "function") {
            w.recaptchaVerifier.clear();
          }
        } catch {}
        w.recaptchaVerifier = null;
      }
    }
  };

  // Clean up reCAPTCHA verifier widget and track mounted state on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      resetRecaptchaVerifier();
    };
  }, []);

  const handleSignOut = async () => {
    setActionError(null);
    setIsSigningOut(true);
    try {
      await signOutUser();
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      if (err instanceof Error) {
        setActionError(err.message);
      }
    } finally {
      if (isMountedRef.current) {
        setIsSigningOut(false);
      }
    }
  };

  const handleSendVerification = async () => {
    if (cooldownSeconds > 0 || isSendingVerification) return;
    setActionError(null);
    setVerificationNotice(null);
    setIsSendingVerification(true);
    try {
      await sendVerificationEmail();
      if (!isMountedRef.current) return;
      setVerificationSent(true);
      setCooldownSeconds(60);
      setVerificationNotice({
        type: "success",
        message: "Verification email sent! Check your inbox (and spam folder) for the confirmation link.",
      });
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      if (err instanceof Error) {
        setVerificationNotice({ type: "error", message: err.message });
      }
    } finally {
      if (isMountedRef.current) {
        setIsSendingVerification(false);
      }
    }
  };

  const handleRefreshVerification = async () => {
    if (isRefreshingVerification) return;
    setActionError(null);
    setVerificationNotice(null);
    setIsRefreshingVerification(true);
    try {
      const refreshedUser = reloadUser ? await reloadUser() : null;
      if (!isMountedRef.current) return;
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
      if (!isMountedRef.current) return;
      if (err instanceof Error) {
        setVerificationNotice({ type: "error", message: err.message });
      }
    } finally {
      if (isMountedRef.current) {
        setIsRefreshingVerification(false);
      }
    }
  };

  const handleSendPhoneOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (phoneCooldownSeconds > 0 || isSendingPhoneOtp) return;
    setActionError(null);
    setPhoneNotice(null);

    const trimmedPhone = phoneInput.trim();
    // Validate E.164: + followed by 7 to 15 digits
    const e164Regex = /^\+[1-9]\d{6,14}$/;
    if (!trimmedPhone || !e164Regex.test(trimmedPhone)) {
      setPhoneNotice({
        type: "error",
        message: "Please enter a valid phone number in international E.164 format (e.g. +15551234567).",
      });
      return;
    }

    if (!linkUserPhone) {
      setPhoneNotice({
        type: "error",
        message: "Phone verification is not supported in this environment.",
      });
      return;
    }

    setIsSendingPhoneOtp(true);
    try {
      const appVerifier = getOrCreateRecaptchaVerifier();
      const result = await linkUserPhone(trimmedPhone, appVerifier);
      if (!isMountedRef.current) return;
      setConfirmationResult(result);
      setPhoneCooldownSeconds(60);
      setPhoneNotice({
        type: "success",
        message: `Verification code sent to ${trimmedPhone}! Enter the 6-digit code below.`,
      });
    } catch (err: unknown) {
      // Clear verifier on error so subsequent retry or different number initializes cleanly
      resetRecaptchaVerifier();
      if (!isMountedRef.current) return;
      if (err instanceof Error) {
        setPhoneNotice({ type: "error", message: err.message });
      }
    } finally {
      if (isMountedRef.current) {
        setIsSendingPhoneOtp(false);
      }
    }
  };

  const handleConfirmPhoneOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isConfirmingPhoneOtp || !confirmationResult) return;
    setActionError(null);
    setPhoneNotice(null);

    const trimmedCode = otpCode.trim();
    if (!trimmedCode || !/^\d{6}$/.test(trimmedCode)) {
      setPhoneNotice({
        type: "error",
        message: "Please enter a valid 6-digit verification code.",
      });
      return;
    }

    if (!confirmPhoneOtp) {
      setPhoneNotice({
        type: "error",
        message: "OTP confirmation is not available in this environment.",
      });
      return;
    }

    setIsConfirmingPhoneOtp(true);
    try {
      await confirmPhoneOtp(confirmationResult, trimmedCode);
      if (!isMountedRef.current) return;
      resetRecaptchaVerifier();
      setConfirmationResult(null);
      setOtpCode("");
      setPhoneNotice({
        type: "success",
        message: "Phone number successfully verified and linked to your account!",
      });
      if (reloadUser) {
        await reloadUser();
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      if (err instanceof Error) {
        setPhoneNotice({ type: "error", message: err.message });
      }
    } finally {
      if (isMountedRef.current) {
        setIsConfirmingPhoneOtp(false);
      }
    }
  };

  const handleStartEdit = () => {
    setFormError(null);
    setProfileError(null);
    setSaveSuccessMessage(null);
    setEditDisplayName(profile?.displayName || user?.displayName || "");
    setEditPhoneNumber(profile?.phoneNumber || "");
    setEditUsername(profile?.username || "");
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormError(null);
    setEditDisplayName(profile?.displayName || user?.displayName || "");
    setEditPhoneNumber(profile?.phoneNumber || "");
    setEditUsername(profile?.username || "");
    setIsEditing(false);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFormError(null);
    setProfileError(null);
    setSaveSuccessMessage(null);

    const trimmedUsername = editUsername.trim();
    if (trimmedUsername && trimmedUsername.toLowerCase() !== (profile?.username || "").toLowerCase()) {
      if (usernameChecking) {
        setFormError("Checking username availability, please wait...");
        return;
      }
      if (usernameStatus.checked && !usernameStatus.available) {
        setFormError(usernameStatus.reason || "Username is unavailable.");
        return;
      }
    }

    const validationResult = validateProfileInput({
      displayName: editDisplayName,
      phoneNumber: editPhoneNumber,
      username: trimmedUsername !== "" ? trimmedUsername : null,
    });

    if (!validationResult.success) {
      setFormError(validationResult.error);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await trpc.users.updateProfile.mutate(validationResult.data);
      if (!isMountedRef.current) return;
      setProfile(updated);
      setEditDisplayName(updated.displayName);
      setEditPhoneNumber(updated.phoneNumber ?? "");
      setEditUsername(updated.username ?? "");
      setIsEditing(false);
      setSaveSuccessMessage("Profile updated successfully.");
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      console.error("Failed to update profile:", err);
      setFormError(err instanceof Error ? err.message : "Failed to save profile changes.");
    } finally {
      if (isMountedRef.current) {
        setIsSaving(false);
      }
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

                  {isAuthenticated && (
                    <span
                      data-testid="phone-verification-badge"
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        phoneVerified
                          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                          : "bg-amber-500/10 text-amber-300 border-amber-500/20"
                      }`}
                    >
                      {phoneVerified ? "Phone Verified" : "Phone Unverified"}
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

                {isAuthenticated && profile?.username && (
                  <p
                    data-testid="profile-username-text"
                    className="text-xs text-cyan-300 font-medium flex items-center gap-1.5"
                  >
                    <AtSign className="w-3.5 h-3.5 text-cyan-400" />
                    <span>@{profile.username}</span>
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

          {/* Invisible reCAPTCHA container for Phone Auth */}
          <div id="recaptcha-container" className="hidden" aria-hidden="true" />

          {/* Phone Verification Section (Registered Users) */}
          {isAuthenticated && !isAnonymous && (
            <>
              {/* Phone Notice Feedback */}
              {phoneNotice && (
                <div
                  role="status"
                  data-testid="phone-verification-notice"
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                    phoneNotice.type === "success"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                      : phoneNotice.type === "error"
                      ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                      : "bg-amber-500/15 border-amber-500/30 text-amber-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {phoneNotice.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : phoneNotice.type === "error" ? (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <Info className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                    <span>{phoneNotice.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPhoneNotice(null)}
                    aria-label="Dismiss phone notice"
                    className="hover:opacity-80 p-0.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {phoneVerified ? (
                <div
                  data-testid="phone-verified-card"
                  className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-2.5 text-emerald-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-emerald-300">
                        Phone Verified ({authPhoneNumber || user?.phoneNumber || profile?.phoneNumber})
                      </p>
                      <p className="text-emerald-200/80 text-[11px] mt-0.5">
                        Your mobile number is verified via SMS OTP. Account is eligible for host event creation (REQ-05).
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="phone-verification-section"
                  className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col gap-3 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-amber-200">
                      <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <h3 className="font-bold text-amber-300 text-xs">Phone Verification (Required for Hosts)</h3>
                        <p className="text-slate-300 text-xs mt-1 leading-relaxed">
                          Registered hosts must verify a mobile phone number via SMS OTP to create events (REQ-05 / DEC-10).
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Verification Form */}
                  {!confirmationResult ? (
                    <form onSubmit={handleSendPhoneOtp} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <input
                        type="tel"
                        data-testid="phone-verification-input"
                        value={phoneInput}
                        onChange={(e) => {
                          setPhoneInput(e.target.value);
                          if (phoneNotice) setPhoneNotice(null);
                        }}
                        placeholder="+15551234567"
                        disabled={isSendingPhoneOtp || phoneCooldownSeconds > 0}
                        className="bg-[#0B0A1A] border border-white/10 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all flex-1 min-w-[200px]"
                      />
                      <button
                        type="submit"
                        disabled={isSendingPhoneOtp || phoneCooldownSeconds > 0}
                        data-testid="send-phone-otp-button"
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 transition-all shrink-0 flex items-center justify-center gap-1.5 min-h-[36px] disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isSendingPhoneOtp ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Sending Code...</span>
                          </>
                        ) : phoneCooldownSeconds > 0 ? (
                          <>
                            <Clock className="w-3.5 h-3.5" />
                            <span>Resend in {phoneCooldownSeconds}s</span>
                          </>
                        ) : (
                          <>
                            <Phone className="w-3.5 h-3.5" />
                            <span>Send SMS Code</span>
                          </>
                        )}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleConfirmPhoneOtp} className="flex flex-col gap-2 pt-1">
                      <p className="text-[11px] text-slate-300">
                        Enter the 6-digit code sent to <span className="font-semibold text-white">{phoneInput}</span>:
                      </p>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          data-testid="phone-otp-input"
                          value={otpCode}
                          onChange={(e) => {
                            setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                            if (phoneNotice) setPhoneNotice(null);
                          }}
                          maxLength={6}
                          placeholder="123456"
                          disabled={isConfirmingPhoneOtp}
                          className="bg-[#0B0A1A] border border-white/10 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all tracking-widest font-mono text-center sm:text-left w-full sm:w-36"
                        />
                        <button
                          type="submit"
                          disabled={isConfirmingPhoneOtp || otpCode.trim().length !== 6}
                          data-testid="confirm-phone-otp-button"
                          className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 transition-all flex items-center justify-center gap-1.5 min-h-[36px] disabled:opacity-50 shadow-md shadow-amber-950/40"
                        >
                          {isConfirmingPhoneOtp ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Verifying...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Verify Code</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resetRecaptchaVerifier();
                            setConfirmationResult(null);
                            setOtpCode("");
                            setPhoneNotice(null);
                          }}
                          disabled={isConfirmingPhoneOtp}
                          data-testid="cancel-phone-otp-button"
                          className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
                        >
                          Change Number
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}

          {/* Celebratory Banner when phone verified and success notice present */}
          {isAuthenticated && phoneVerified && phoneNotice?.type === "success" && (
            <div
              role="status"
              data-testid="phone-confirmed-banner"
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-emerald-300"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{phoneNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setPhoneNotice(null)}
                aria-label="Dismiss phone banner"
                className="text-emerald-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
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
                      <span className="text-xs font-semibold text-slate-200">
                        Username <span className="text-slate-500 font-normal">(Optional, unique)</span>
                      </span>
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
                        type="text"
                        data-testid="profile-username-input"
                        value={editUsername}
                        onChange={(e) => {
                          setEditUsername(e.target.value);
                          setUsernameStatus({ checked: false });
                          if (formError) setFormError(null);
                        }}
                        placeholder="alexmorgan"
                        disabled={isSaving}
                        className={`w-full bg-[#0B0A1A] border rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-all disabled:opacity-50 ${
                          !usernameChecking && usernameStatus.checked && !usernameStatus.available
                            ? "border-rose-500/60 focus:border-rose-400 focus:ring-1 focus:ring-rose-400/30"
                            : !usernameChecking && usernameStatus.checked && usernameStatus.available
                            ? "border-emerald-500/60 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30"
                            : "border-white/10 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400"
                        }`}
                      />
                    </div>
                    {!usernameChecking && usernameStatus.checked && !usernameStatus.available && usernameStatus.reason && (
                      <span data-testid="profile-username-error" className="text-[11px] text-rose-400">
                        {usernameStatus.reason}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      Unique handle for your public profile and event links.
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
                        Username
                      </span>
                      <span data-testid="profile-username-val" className="text-sm font-semibold text-cyan-300">
                        {profile?.username ? `@${profile.username}` : "Not claimed"}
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
