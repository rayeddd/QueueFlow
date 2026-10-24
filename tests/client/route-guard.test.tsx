import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RouteGuard,
  sanitizeInternalRedirect,
  getAuthRedirectUrl,
  evaluateRouteGuard,
  RouteGuardLoadingFallback,
} from "@/components/auth/RouteGuard";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Mock next/navigation
let currentPathname = "/host";
let currentSearch = "";
const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  useParams: () => ({}),
}));

// Mock useAuth
let mockAuthValue: AuthContextValue = {
  user: null,
  loading: false,
  error: null,
  isAnonymous: false,
  isAuthenticated: false,
  emailVerified: false,
  signInWithEmail: vi.fn(),
  registerWithEmail: vi.fn(),
  signOutUser: vi.fn(),
  sendVerificationEmail: vi.fn(),
  clearError: vi.fn(),
  ensureAnonymousUser: vi.fn(),
};

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockAuthValue,
}));

describe("RouteGuard (Phase 4.7 — Stage 2: Reusable Authentication Guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = "/host";
    currentSearch = "";
    mockAuthValue = {
      user: null,
      loading: false,
      error: null,
      isAnonymous: false,
      isAuthenticated: false,
      emailVerified: false,
      signInWithEmail: vi.fn(),
      registerWithEmail: vi.fn(),
      signOutUser: vi.fn(),
      sendVerificationEmail: vi.fn(),
      clearError: vi.fn(),
      ensureAnonymousUser: vi.fn(),
    };
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Loading State & Flash Prevention                                        */
  /* -------------------------------------------------------------------------- */
  describe("loading state", () => {
    it("renders dark-theme accessible loading fallback without protected children while loading", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: true,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <RouteGuard>
          <div data-testid="secret-content">Secret Host Management Hub</div>
        </RouteGuard>
      );

      // Loading fallback is rendered
      expect(html).toContain("Checking authentication...");
      expect(html).toContain('role="status"');
      expect(html).toContain("bg-[#0B0A1A]");

      // Protected children are NOT rendered
      expect(html).not.toContain("Secret Host Management Hub");
      expect(html).not.toContain("secret-content");
    });

    it("renders custom fallback if provided while loading", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: true,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <RouteGuard fallback={<div data-testid="custom-spinner">Custom Dashboard Skeleton</div>}>
          <div data-testid="secret-content">Secret Host Management Hub</div>
        </RouteGuard>
      );

      expect(html).toContain("Custom Dashboard Skeleton");
      expect(html).not.toContain("Secret Host Management Hub");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Unauthorized & Anonymous User Redirection                               */
  /* -------------------------------------------------------------------------- */
  describe("redirection for unauthenticated and anonymous users", () => {
    it("renders RouteGuardLoadingFallback with status role and accessible label", () => {
      const html = renderToStaticMarkup(<RouteGuardLoadingFallback />);
      expect(html).toContain('role="status"');
      expect(html).toContain("Checking authentication...");
    });

    it("does not render protected children for an anonymous guest user", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: { uid: "anon-guest-1", isAnonymous: true } as unknown as FirebaseUser,
        isAnonymous: true,
        isAuthenticated: false,
      };

      const html = renderToStaticMarkup(
        <RouteGuard>
          <div data-testid="secret-content">Secret Host Content</div>
        </RouteGuard>
      );

      expect(html).not.toContain("Secret Host Content");
      expect(html).not.toContain("secret-content");
    });

    it("evaluates redirect to /auth with encoded target for anonymous users", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: false,
        isAnonymous: true,
        targetPath: "/host/new",
      });

      expect(decision).toEqual({
        status: "redirect",
        redirectUrl: "/auth?redirect=%2Fhost%2Fnew",
      });
    });

    it("does not render protected children for missing/null user", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <RouteGuard>
          <div data-testid="secret-content">Secret Host Content</div>
        </RouteGuard>
      );

      expect(html).not.toContain("Secret Host Content");
    });

    it("evaluates redirect to /auth for missing user", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: false,
        isAnonymous: false,
        targetPath: "/host",
      });

      expect(decision).toEqual({
        status: "redirect",
        redirectUrl: "/auth?redirect=%2Fhost",
      });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Authenticated Access & Email-Verification Gating Policy                  */
  /* -------------------------------------------------------------------------- */
  describe("authenticated access", () => {
    it("renders protected children when user is registered and authenticated", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: { uid: "reg-user-1", email: "host@queueflow.dev", isAnonymous: false } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: true,
      };

      const html = renderToStaticMarkup(
        <RouteGuard>
          <div data-testid="secret-content">Welcome to Host Hub</div>
        </RouteGuard>
      );

      expect(html).toContain("Welcome to Host Hub");
      expect(html).not.toContain("Checking authentication...");
    });

    it("allows registered users with unverified email through without blocking", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: "reg-user-2",
          email: "unverified@queueflow.dev",
          isAnonymous: false,
          emailVerified: false,
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: false,
      };

      const html = renderToStaticMarkup(
        <RouteGuard>
          <div data-testid="secret-content">Host Hub Allowed Unverified</div>
        </RouteGuard>
      );

      expect(html).toContain("Host Hub Allowed Unverified");
      expect(html).not.toContain("Checking authentication...");
    });

    it("evaluates decision as authorized for registered users regardless of emailVerified", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        targetPath: "/host",
      });

      expect(decision).toEqual({ status: "authorized" });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Safe URL Sanitization & Open-Redirect Prevention                        */
  /* -------------------------------------------------------------------------- */
  describe("safe URL sanitization and open-redirect prevention", () => {
    it("encodes valid internal targets properly", () => {
      expect(getAuthRedirectUrl("/host/new")).toBe("/auth?redirect=%2Fhost%2Fnew");
      expect(
        getAuthRedirectUrl("/host/evt-123?tab=attendees&active=true")
      ).toBe("/auth?redirect=%2Fhost%2Fevt-123%3Ftab%3Dattendees%26active%3Dtrue");
    });

    it("blocks protocol-relative URLs (//) and falls back to safe internal destination", () => {
      expect(sanitizeInternalRedirect("//malicious-site.com")).toBe("/host");
      expect(sanitizeInternalRedirect("//evil.com/phishing")).toBe("/host");
      expect(getAuthRedirectUrl("//attacker.com")).toBe("/auth?redirect=%2Fhost");
    });

    it("blocks backslash protocol-relative URLs (/\\) and falls back to safe destination", () => {
      expect(sanitizeInternalRedirect("/\\evil.com")).toBe("/host");
      expect(getAuthRedirectUrl("/\\evil.com")).toBe("/auth?redirect=%2Fhost");
    });

    it("blocks external URLs (https://, http://, ftp://)", () => {
      expect(sanitizeInternalRedirect("https://malicious.com")).toBe("/host");
      expect(sanitizeInternalRedirect("http://evil.com/steal")).toBe("/host");
      expect(getAuthRedirectUrl("https://evil.com")).toBe("/auth?redirect=%2Fhost");
    });

    it("blocks javascript: and data: schemes", () => {
      expect(sanitizeInternalRedirect("javascript:alert(1)")).toBe("/host");
      expect(sanitizeInternalRedirect("data:text/html,<script>alert(1)</script>")).toBe("/host");
      expect(sanitizeInternalRedirect("/javascript:alert(1)")).toBe("/host");
    });

    it("prevents redirect loops when target is /auth or /auth/*", () => {
      expect(sanitizeInternalRedirect("/auth")).toBe("/host");
      expect(sanitizeInternalRedirect("/auth?redirect=/host")).toBe("/host");
      expect(sanitizeInternalRedirect("/auth/login")).toBe("/host");
    });

    it("handles null, undefined, empty, or whitespace-only targets safely", () => {
      expect(sanitizeInternalRedirect(null)).toBe("/host");
      expect(sanitizeInternalRedirect(undefined)).toBe("/host");
      expect(sanitizeInternalRedirect("")).toBe("/host");
      expect(sanitizeInternalRedirect("   ")).toBe("/host");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. Auth State Transitions                                                  */
  /* -------------------------------------------------------------------------- */
  describe("auth state transitions", () => {
    it("transitions from loading to authorized when session resolves as registered", () => {
      // Step 1: Loading
      const loadingDecision = evaluateRouteGuard({
        loading: true,
        isAuthenticated: false,
        isAnonymous: false,
        targetPath: "/host",
      });
      expect(loadingDecision).toEqual({ status: "loading" });

      // Step 2: Registered user resolves
      const authorizedDecision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        targetPath: "/host",
      });
      expect(authorizedDecision).toEqual({ status: "authorized" });
    });

    it("transitions from loading to redirect when session resolves as anonymous guest", () => {
      // Step 1: Loading
      const loadingDecision = evaluateRouteGuard({
        loading: true,
        isAuthenticated: false,
        isAnonymous: false,
        targetPath: "/host/new",
      });
      expect(loadingDecision).toEqual({ status: "loading" });

      // Step 2: Anonymous guest resolves
      const redirectDecision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: false,
        isAnonymous: true,
        targetPath: "/host/new",
      });
      expect(redirectDecision).toEqual({
        status: "redirect",
        redirectUrl: "/auth?redirect=%2Fhost%2Fnew",
      });
    });
  });
});
