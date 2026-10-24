"use client";

import React, { useEffect, useMemo } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";

export interface RouteGuardProps {
  children: React.ReactNode;
  redirectTo?: string;
  fallback?: React.ReactNode;
}

export type RouteGuardDecision =
  | { status: "loading" }
  | { status: "redirect"; redirectUrl: string }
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
  targetPath,
  fallback = "/host",
}: {
  loading: boolean;
  isAuthenticated: boolean;
  isAnonymous: boolean;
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
 * Reusable client-side authentication guard.
 *
 * Enforces that visitors possess an authenticated, non-anonymous user session
 * before rendering protected children. Unauthenticated or anonymous visitors
 * are redirected via router.replace() to /auth?redirect=<safeEncodedTarget>.
 */
export function RouteGuard({ children, redirectTo, fallback }: RouteGuardProps) {
  const { user, loading, isAnonymous, isAuthenticated } = useAuth();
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
        targetPath,
      }),
    [loading, user, isAuthenticated, isAnonymous, targetPath]
  );

  useEffect(() => {
    if (decision.status === "redirect") {
      router.replace(decision.redirectUrl);
    }
  }, [decision, router]);

  // Prevent flash of protected content while loading or redirecting
  if (decision.status !== "authorized") {
    return fallback ?? <RouteGuardLoadingFallback />;
  }

  return <>{children}</>;
}

export default RouteGuard;
