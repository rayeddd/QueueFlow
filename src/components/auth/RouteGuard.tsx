"use client";

import React, { useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Loader2, Mail, Phone, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";

export interface RouteGuardProps {
  children: React.ReactNode;
  redirectTo?: string;
  fallback?: React.ReactNode;
  requireVerifiedEmail?: boolean;
  requireVerifiedPhone?: boolean;
  requireVerifiedHost?: boolean;
}

export type RouteGuardDecision =
  | { status: "loading" }
  | { status: "redirect"; redirectUrl: string }
  | { status: "unverified"; message: string; reason?: "email" | "phone" | "both" }
  | { status: "authorized" };

/**
 * Sanitizes a redirect destination to ensure it is a safe internal relative path.
 * Disallows protocol-relative URLs (//), external schemes (http:, https:, javascript:, data:),
 * and destinations to the /auth page itself to prevent redirect loops.
 */
export function sanitizeInternalRedirect(
  target: string | null | undefined,
  fallback: string = "/host"
): string {
  if (!target || typeof target !== "string") {
    return fallback;
  }

  const trimmed = target.trim();

  // Must begin with a single slash and not be protocol-relative (// or /\)
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }

  // Extract path component before query (?) or hash (#)
  const pathPart = trimmed.split(/[?#]/)[0];

  // Disallow colons in the path part to block scheme injection (e.g. /javascript:...)
  if (pathPart.includes(":")) {
    return fallback;
  }

  // Prevent redirect loops back into /auth
  if (pathPart === "/auth" || pathPart.startsWith("/auth/")) {
    return fallback;
  }

  return trimmed;
}

/**
 * Constructs the canonical /auth redirect URL with an encoded safe return target.
 */
export function getAuthRedirectUrl(
  targetPath: string | null | undefined,
  fallback: string = "/host"
): string {
  const safeTarget = sanitizeInternalRedirect(targetPath, fallback);
  return `/auth?redirect=${encodeURIComponent(safeTarget)}`;
}

/**
 * Evaluates the guard decision synchronously given the current auth state and target path.
 */
export function evaluateRouteGuard({
  loading,
  isAuthenticated,
  isAnonymous,
  emailVerified = false,
  phoneVerified = false,
  requireVerifiedEmail = false,
  requireVerifiedPhone = false,
  requireVerifiedHost = false,
  targetPath,
  fallback = "/host",
}: {
  loading: boolean;
  isAuthenticated: boolean;
  isAnonymous: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  requireVerifiedEmail?: boolean;
  requireVerifiedPhone?: boolean;
  requireVerifiedHost?: boolean;
  targetPath?: string | null;
  fallback?: string;
}): RouteGuardDecision {
  if (loading) {
    return { status: "loading" };
  }

  // Rejects unauthenticated callers, missing users, and anonymous guest sessions
  if (!isAuthenticated || isAnonymous) {
    return {
      status: "redirect",
      redirectUrl: getAuthRedirectUrl(targetPath, fallback),
    };
  }

  const needsEmail = requireVerifiedEmail || requireVerifiedHost;
  const needsPhone = requireVerifiedPhone || requireVerifiedHost;

  if (needsEmail && !emailVerified && needsPhone && !phoneVerified) {
    return {
      status: "unverified",
      reason: "both",
      message: "Host verification required. Both your email and phone number must be verified to create events.",
    };
  }

  if (needsEmail && !emailVerified) {
    return {
      status: "unverified",
      reason: "email",
      message: "Email verification required. Please verify your email to access this page.",
    };
  }

  if (needsPhone && !phoneVerified) {
    return {
      status: "unverified",
      reason: "phone",
      message: "Phone verification required. Please verify your phone number via SMS OTP to access this page.",
    };
  }

  return { status: "authorized" };
}

/**
 * Accessible default loading screen styled to QueueFlow's dark-theme aesthetic.
 */
export function RouteGuardLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Checking authentication..."
      className="min-h-screen bg-[#0B0A1A] text-slate-400 flex flex-col items-center justify-center p-6 selection:bg-cyan-500/30"
    >
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-300">Checking authentication...</p>
      </div>
    </div>
  );
}

/**
 * Accessible screen shown when verification is required to proceed.
 */
export function RouteGuardUnverifiedFallback({
  message,
  reason = "both",
}: {
  message?: string;
  reason?: "email" | "phone" | "both";
}) {
  const title =
    reason === "both"
      ? "Host Verification Required"
      : reason === "phone"
      ? "Phone Verification Required"
      : "Email Verification Required";

  return (
    <div
      role="alert"
      data-testid="route-guard-unverified-screen"
      className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col items-center justify-center p-6 selection:bg-cyan-500/30"
    >
      <div className="max-w-md w-full p-6 sm:p-8 rounded-3xl bg-[#131127]/90 border border-amber-500/30 shadow-2xl flex flex-col items-center text-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
          {reason === "phone" ? (
            <Phone className="w-7 h-7" />
          ) : reason === "both" ? (
            <ShieldAlert className="w-7 h-7" />
          ) : (
            <Mail className="w-7 h-7" />
          )}
        </div>
        <div>
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
            {message || "Please complete verification in your profile to access this protected area."}
          </p>
        </div>
        <Link
          href="/profile"
          className="mt-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 transition-all shadow-md shadow-amber-950/40"
        >
          {reason === "email"
            ? "Go to Profile & Verify Email"
            : reason === "phone"
            ? "Go to Profile & Verify Phone"
            : "Go to Profile & Verify"}
        </Link>
      </div>
    </div>
  );
}

/**
 * Reusable client-side authentication guard.
 *
 * Enforces that visitors possess an authenticated, non-anonymous user session
 * before rendering protected children. Unauthenticated or anonymous visitors
 * are redirected via router.replace() to /auth?redirect=<safeEncodedTarget>.
 * Optionally enforces verified email or host verification.
 */
export function RouteGuard({
  children,
  redirectTo,
  fallback,
  requireVerifiedEmail = false,
  requireVerifiedPhone = false,
  requireVerifiedHost = false,
}: RouteGuardProps) {
  const { user, loading, isAnonymous, isAuthenticated, emailVerified, phoneVerified } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentPath = useMemo(() => {
    const search = searchParams?.toString();
    return `${pathname || ""}${search ? `?${search}` : ""}`;
  }, [pathname, searchParams]);

  const targetPath = redirectTo ?? currentPath;

  const decision = useMemo(
    () =>
      evaluateRouteGuard({
        loading,
        isAuthenticated: Boolean(user && isAuthenticated && !isAnonymous),
        isAnonymous: Boolean(isAnonymous || user?.isAnonymous),
        emailVerified: Boolean(emailVerified ?? user?.emailVerified),
        phoneVerified: Boolean(phoneVerified ?? (user?.phoneNumber && user.phoneNumber.trim().length > 0)),
        requireVerifiedEmail,
        requireVerifiedPhone,
        requireVerifiedHost,
        targetPath,
      }),
    [
      loading,
      user,
      isAuthenticated,
      isAnonymous,
      emailVerified,
      phoneVerified,
      requireVerifiedEmail,
      requireVerifiedPhone,
      requireVerifiedHost,
      targetPath,
    ]
  );

  useEffect(() => {
    if (decision.status === "redirect") {
      router.replace(decision.redirectUrl);
    }
  }, [decision, router]);

  if (decision.status === "unverified") {
    return (
      fallback ?? (
        <RouteGuardUnverifiedFallback message={decision.message} reason={decision.reason} />
      )
    );
  }

  // Prevent flash of protected content while loading or redirecting
  if (decision.status !== "authorized") {
    return fallback ?? <RouteGuardLoadingFallback />;
  }

  return <>{children}</>;
}

export default RouteGuard;
