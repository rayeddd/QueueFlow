import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AuthProvider,
  useAuth,
  type AuthContextValue,
} from "@/lib/auth/AuthContext";
import ProfileClient from "@/app/profile/ProfileClient";
import {
  RouteGuard,
  evaluateRouteGuard,
} from "@/components/auth/RouteGuard";
import { requireVerifiedEmail } from "@/server/trpc/trpc";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";
import type { User as FirebaseUser } from "firebase/auth";

// Mock next/navigation
let currentPathname = "/profile";
let currentSearch = "";
const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  useParams: () => ({}),
}));

// Mock Firebase Admin
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// Mock Firebase Auth Client
const mockSendEmailVerification = vi.fn();
const mockSignInAnonymously = vi.fn();
const mockSignOut = vi.fn();

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: () => () => {},
  signInAnonymously: (...args: unknown[]) => mockSignInAnonymously(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  sendEmailVerification: (...args: unknown[]) => mockSendEmailVerification(...args),
  linkWithCredential: vi.fn(),
  updateProfile: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
}));

// Mock Firebase Client
let mockCurrentUser: unknown = null;
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({
    auth: {
      get currentUser() {
        return mockCurrentUser;
      },
    },
    firestore: {},
  }),
}));

describe("QueueFlow — Task 4.3: Email Verification (REQ-05)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = null;
    currentPathname = "/profile";
    currentSearch = "";
  });

  /* -------------------------------------------------------------------------- */
  /* 1. AuthContext: sendVerificationEmail & reloadUser                         */
  /* -------------------------------------------------------------------------- */
  describe("AuthContext: sendVerificationEmail & reloadUser", () => {
    it("successfully sends verification email for registered unverified user", async () => {
      mockCurrentUser = {
        uid: "reg-user-1",
        email: "unverified@example.com",
        isAnonymous: false,
        emailVerified: false,
      };

      let captured: AuthContextValue | null = null;
      function Consumer() {
        captured = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <Consumer />
        </AuthProvider>
      );

      expect(captured).not.toBeNull();
      await captured!.sendVerificationEmail();
      expect(mockSendEmailVerification).toHaveBeenCalledWith(mockCurrentUser);
    });

    it("does not call Firebase sendEmailVerification if user is already verified", async () => {
      mockCurrentUser = {
        uid: "reg-user-2",
        email: "verified@example.com",
        isAnonymous: false,
        emailVerified: true,
      };

      let captured: AuthContextValue | null = null;
      function Consumer() {
        captured = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <Consumer />
        </AuthProvider>
      );

      await captured!.sendVerificationEmail();
      expect(mockSendEmailVerification).not.toHaveBeenCalled();
    });

    it("rejects sendVerificationEmail when user is anonymous", async () => {
      mockCurrentUser = {
        uid: "anon-guest-1",
        isAnonymous: true,
      };

      let captured: AuthContextValue | null = null;
      function Consumer() {
        captured = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <Consumer />
        </AuthProvider>
      );

      await expect(captured!.sendVerificationEmail()).rejects.toThrow(
        "Cannot send verification email to a guest session."
      );
      expect(mockSendEmailVerification).not.toHaveBeenCalled();
    });

    it("reloads user record from Firebase Auth and refreshes state", async () => {
      const mockReload = vi.fn().mockImplementation(async () => {
        // Simulate Firebase updating emailVerified on reload
        (mockCurrentUser as { emailVerified: boolean }).emailVerified = true;
      });

      mockCurrentUser = {
        uid: "reg-user-3",
        email: "pending@example.com",
        isAnonymous: false,
        emailVerified: false,
        reload: mockReload,
      };

      let captured: AuthContextValue | null = null;
      function Consumer() {
        captured = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <Consumer />
        </AuthProvider>
      );

      expect(captured!.emailVerified).toBe(false);
      const reloaded = await captured!.reloadUser!();
      expect(mockReload).toHaveBeenCalledTimes(1);
      expect(reloaded?.emailVerified).toBe(true);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. ProfileClient: UI Verification Prompt, Cooldown, & Feedback             */
  /* -------------------------------------------------------------------------- */
  describe("ProfileClient UI: verification prompt, cooldown, and feedback", () => {
    it("renders unverified prompt with send button and check status button", () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <ProfileClient />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="email-verification-prompt"');
      expect(html).toContain('data-testid="send-verification-button"');
      expect(html).toContain('data-testid="refresh-verification-button"');
      expect(html).toContain("Send Verification Link");
      expect(html).toContain("Check Status");
      expect(html).toContain("Email Unverified");
    });

    it("displays cooldown state and disables button when cooldownSeconds > 0", () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <ProfileClient
            initialCooldownSeconds={45}
            initialVerificationSent={true}
          />
        </AuthProvider>
      );

      expect(html).toContain("Resend in 45s");
      expect(html).toContain('disabled=""');
    });

    it("displays resend label when verification has been sent and cooldown is 0", () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <ProfileClient
            initialCooldownSeconds={0}
            initialVerificationSent={true}
          />
        </AuthProvider>
      );

      expect(html).toContain("Resend Verification Link");
    });

    it("renders success notice when initialVerificationNotice is provided", () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <ProfileClient
            initialVerificationNotice={{
              type: "success",
              message: "Verification email sent to your inbox.",
            }}
          />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="verification-notice-success"');
      expect(html).toContain("Verification email sent to your inbox.");
    });

    it("renders info notice when email is checked but still unverified", () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <ProfileClient
            initialVerificationNotice={{
              type: "info",
              message: "Email is not verified yet. Please click the link in your email.",
            }}
          />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="verification-notice-info"');
      expect(html).toContain("Email is not verified yet. Please click the link in your email.");
    });

    it("renders celebratory banner when verified user has a success notice", () => {
      const verifiedUser = {
        uid: "user-verified",
        email: "alex@example.com",
        displayName: "Alex Rivera",
        isAnonymous: false,
        emailVerified: true,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={verifiedUser}>
          <ProfileClient
            initialVerificationNotice={{
              type: "success",
              message: "Email successfully verified! Your account is now fully verified.",
            }}
          />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="verification-confirmed-banner"');
      expect(html).toContain("Email successfully verified! Your account is now fully verified.");
      expect(html).not.toContain('data-testid="email-verification-prompt"');
    });

    it("omits verification prompt for guest anonymous sessions", () => {
      const anonUser = {
        uid: "anon-visitor",
        isAnonymous: true,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={anonUser}>
          <ProfileClient />
        </AuthProvider>
      );

      expect(html).not.toContain('data-testid="email-verification-prompt"');
      expect(html).toContain("Guest Session");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. RouteGuard with requireVerifiedEmail Option                             */
  /* -------------------------------------------------------------------------- */
  describe("RouteGuard with requireVerifiedEmail option", () => {
    it("evaluates to unverified status when requireVerifiedEmail is true and user is unverified", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        requireVerifiedEmail: true,
      });

      expect(decision).toEqual({
        status: "unverified",
        reason: "email",
        message: "Email verification required. Please verify your email to access this page.",
      });
    });

    it("evaluates to authorized when requireVerifiedEmail is true and user is verified", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        requireVerifiedEmail: true,
      });

      expect(decision).toEqual({ status: "authorized" });
    });

    it("defaults requireVerifiedEmail to false, allowing unverified registered users through", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        requireVerifiedEmail: false,
      });

      expect(decision).toEqual({ status: "authorized" });
    });

    it("renders RouteGuardUnverifiedFallback screen when requireVerifiedEmail is true and unverified", () => {
      const unverifiedUser = {
        uid: "reg-user-unverified",
        email: "host@example.com",
        isAnonymous: false,
        emailVerified: false,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={unverifiedUser}>
          <RouteGuard requireVerifiedEmail={true}>
            <div data-testid="secret-area">Protected Content</div>
          </RouteGuard>
        </AuthProvider>
      );

      expect(html).toContain('data-testid="route-guard-unverified-screen"');
      expect(html).toContain("Email Verification Required");
      expect(html).toContain("Go to Profile &amp; Verify Email");
      expect(html).not.toContain("Protected Content");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Server-Side Verification Gating & Procedures                            */
  /* -------------------------------------------------------------------------- */
  describe("Server-side verification gating & procedures", () => {
    it("requireVerifiedEmail helper throws UNAUTHORIZED if user is null", () => {
      expect(() => requireVerifiedEmail(null)).toThrow("Not authenticated");
    });

    it("requireVerifiedEmail helper throws FORBIDDEN if user is anonymous", () => {
      expect(() =>
        requireVerifiedEmail({ uid: "anon-1", isAnonymous: true, emailVerified: false })
      ).toThrow("Guest sessions cannot perform this action.");
    });

    it("requireVerifiedEmail helper throws FORBIDDEN if email is unverified", () => {
      expect(() =>
        requireVerifiedEmail({ uid: "user-1", email: "unverified@test.com", isAnonymous: false, emailVerified: false })
      ).toThrow("Email verification required. Please verify your email before proceeding.");
    });

    it("requireVerifiedEmail helper permits verified non-anonymous user", () => {
      expect(() =>
        requireVerifiedEmail({ uid: "user-2", email: "verified@test.com", isAnonymous: false, emailVerified: true })
      ).not.toThrow();
    });

    it("users.getVerificationStatus authoritatively returns verification status from Admin SDK", async () => {
      const fakeDb = new FakeFirestore();
      const mockAdminAuth = {
        getUser: vi.fn().mockResolvedValue({
          uid: "user-admin-check",
          email: "admin-checked@example.com",
          emailVerified: true,
        }),
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({
        adminFirestore: fakeDb,
        adminAuth: mockAdminAuth,
      });

      const caller = appRouter.createCaller({
        user: {
          uid: "user-admin-check",
          email: "admin-checked@example.com",
          isAnonymous: false,
          emailVerified: false, // Token claims unverified, but Admin record has verified: true
        },
        req: new Request("http://localhost"),
      });

      const res = await caller.users.getVerificationStatus();
      expect(res).toEqual({
        isAnonymous: false,
        email: "admin-checked@example.com",
        emailVerified: true,
        phoneNumber: null,
        phoneVerified: false,
      });
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith("user-admin-check");
    });

    it("users.getVerificationStatus returns isAnonymous: true for guest sessions", async () => {
      const fakeDb = new FakeFirestore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({
        adminFirestore: fakeDb,
        adminAuth: {},
      });

      const caller = appRouter.createCaller({
        user: {
          uid: "guest-caller",
          isAnonymous: true,
        },
        req: new Request("http://localhost"),
      });

      const res = await caller.users.getVerificationStatus();
      expect(res).toEqual({
        isAnonymous: true,
        email: "",
        emailVerified: false,
        phoneNumber: null,
        phoneVerified: false,
      });
    });
  });
});
