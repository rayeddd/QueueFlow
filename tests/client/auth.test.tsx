import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  formatAuthError,
  syncAuthState,
  AuthProvider,
  useAuth,
  type AuthContextValue,
} from "@/lib/auth/AuthContext";
import ProfileClient from "@/app/profile/ProfileClient";
import AuthClient from "@/app/auth/AuthClient";
import type { User as FirebaseUser } from "firebase/auth";

// Mock next/navigation
let currentPathname = "/profile";
let currentSearch = "";
vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  useParams: () => ({}),
}));

// Mock firebase/auth
const mockSignInAnonymously = vi.fn();
const mockSignInWithEmailAndPassword = vi.fn();
const mockCreateUserWithEmailAndPassword = vi.fn();
const mockSignOut = vi.fn();
const mockLinkWithCredential = vi.fn();
const mockUpdateProfile = vi.fn();
const mockSendEmailVerification = vi.fn();

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: () => () => {},
  signInAnonymously: (...args: unknown[]) => mockSignInAnonymously(...args),
  signInWithEmailAndPassword: (...args: unknown[]) => mockSignInWithEmailAndPassword(...args),
  createUserWithEmailAndPassword: (...args: unknown[]) => mockCreateUserWithEmailAndPassword(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  linkWithCredential: (...args: unknown[]) => mockLinkWithCredential(...args),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  sendEmailVerification: (...args: unknown[]) => mockSendEmailVerification(...args),
  EmailAuthProvider: {
    credential: (email: string, pass: string) => ({ providerId: "password", email, pass }),
  },
}));

// Mock firebase client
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

describe("Phase 4.1: Authentication & Session Identity Foundation (REQ-11)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = null;
    currentPathname = "/profile";
    currentSearch = "";
  });

  describe("formatAuthError", () => {
    it("formats known Firebase Auth error codes into friendly messages", () => {
      expect(formatAuthError({ code: "auth/invalid-email" })).toBe(
        "Please enter a valid email address."
      );
      expect(formatAuthError({ code: "auth/invalid-credential" })).toBe(
        "Invalid email or password. Please verify your credentials."
      );
      expect(formatAuthError({ code: "auth/wrong-password" })).toBe(
        "Invalid email or password. Please verify your credentials."
      );
      expect(formatAuthError({ code: "auth/user-not-found" })).toBe(
        "Invalid email or password. Please verify your credentials."
      );
      expect(formatAuthError({ code: "auth/email-already-in-use" })).toBe(
        "This email is already in use by an existing account. Please sign in instead."
      );
      expect(formatAuthError({ code: "auth/weak-password" })).toBe(
        "Password must be at least 6 characters long."
      );
      expect(formatAuthError({ code: "auth/too-many-requests" })).toBe(
        "Too many failed attempts. Please wait a moment and try again."
      );
      expect(formatAuthError({ code: "auth/network-request-failed" })).toBe(
        "Network connection issue. Please check your internet connection."
      );
    });

    it("falls back to message or generic text for unknown errors", () => {
      expect(formatAuthError({ message: "Custom message" })).toBe("Custom message");
      expect(formatAuthError(null)).toBe(
        "An unexpected authentication error occurred. Please try again."
      );
      expect(formatAuthError("string error")).toBe(
        "An unexpected authentication error occurred. Please try again."
      );
    });
  });

  describe("useAuth context isolation", () => {
    it("throws error when used outside of AuthProvider", () => {
      function TestComponent() {
        useAuth();
        return null;
      }
      expect(() => renderToStaticMarkup(<TestComponent />)).toThrow(
        "useAuth must be used within an AuthProvider"
      );
    });
  });

  describe("syncAuthState transition helper", () => {
    it("provisions an anonymous user when currentUser is null", async () => {
      const anonUser = { uid: "anon-123", isAnonymous: true } as unknown as FirebaseUser;
      const mockAnonFn = vi.fn().mockResolvedValueOnce({ user: anonUser });
      let assignedUser: FirebaseUser | null = null;
      let assignedLoading = true;

      const result = await syncAuthState(
        null,
        {},
        (u) => {
          assignedUser = u;
        },
        (l) => {
          assignedLoading = l;
        },
        mockAnonFn
      );

      expect(mockAnonFn).toHaveBeenCalled();
      expect(assignedUser).toBe(anonUser);
      expect(assignedLoading).toBe(false);
      expect(result).toBe(anonUser);
    });

    it("populates state when currentUser already exists without calling anonymous sign in", async () => {
      const existingUser = {
        uid: "user-456",
        email: "host@example.com",
        isAnonymous: false,
      } as unknown as FirebaseUser;
      const mockAnonFn = vi.fn();
      let assignedUser: FirebaseUser | null = null;
      let assignedLoading = true;

      const result = await syncAuthState(
        existingUser,
        {},
        (u) => {
          assignedUser = u;
        },
        (l) => {
          assignedLoading = l;
        },
        mockAnonFn
      );

      expect(mockAnonFn).not.toHaveBeenCalled();
      expect(assignedUser).toBe(existingUser);
      expect(assignedLoading).toBe(false);
      expect(result).toBe(existingUser);
    });

    it("handles anonymous sign in error safely by setting user to null and loading to false", async () => {
      const mockAnonFn = vi.fn().mockRejectedValueOnce(new Error("Firebase network down"));
      let assignedUser: FirebaseUser | null = "initial" as unknown as FirebaseUser;
      let assignedLoading = true;

      const result = await syncAuthState(
        null,
        {},
        (u) => {
          assignedUser = u;
        },
        (l) => {
          assignedLoading = l;
        },
        mockAnonFn
      );

      expect(mockAnonFn).toHaveBeenCalled();
      expect(assignedUser).toBeNull();
      expect(assignedLoading).toBe(false);
      expect(result).toBeNull();
    });
  });

  describe("AuthProvider & AuthContext methods", () => {
    it("rejects empty email or password in signInWithEmail", async () => {
      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      await expect(ctx.signInWithEmail("", "password123")).rejects.toThrow(
        "Please enter your email address."
      );
      await expect(ctx.signInWithEmail("test@example.com", "")).rejects.toThrow(
        "Please enter your password."
      );
      expect(mockSignInWithEmailAndPassword).not.toHaveBeenCalled();
    });

    it("calls signInWithEmailAndPassword with trimmed email", async () => {
      const signedInUser = { uid: "user-789", email: "alex@example.com", isAnonymous: false };
      mockSignInWithEmailAndPassword.mockResolvedValueOnce({ user: signedInUser });

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      const res = await ctx.signInWithEmail("  alex@example.com  ", "secret123");
      expect(mockSignInWithEmailAndPassword).toHaveBeenCalledWith(
        expect.anything(),
        "alex@example.com",
        "secret123"
      );
      expect(res.uid).toBe("user-789");
    });

    it("links anonymous account when registering from an active anonymous session", async () => {
      const anonymousUser = {
        uid: "anon-preserves-uid",
        isAnonymous: true,
      };
      mockCurrentUser = anonymousUser;

      const linkedUser = {
        uid: "anon-preserves-uid",
        email: "convert@example.com",
        isAnonymous: false,
      };
      mockLinkWithCredential.mockResolvedValueOnce({ user: linkedUser });
      mockUpdateProfile.mockResolvedValueOnce(undefined);

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      const result = await ctx.registerWithEmail("convert@example.com", "pass12345", "Alex");

      expect(mockLinkWithCredential).toHaveBeenCalledWith(
        anonymousUser,
        expect.objectContaining({ email: "convert@example.com" })
      );
      expect(mockUpdateProfile).toHaveBeenCalledWith(linkedUser, { displayName: "Alex" });
      expect(result.linked).toBe(true);
      expect(result.user.uid).toBe("anon-preserves-uid");
    });

    it("safely preserves anonymous session upon email collision during linking", async () => {
      const anonymousUser = {
        uid: "anon-stay-intact",
        isAnonymous: true,
      };
      mockCurrentUser = anonymousUser;

      mockLinkWithCredential.mockRejectedValueOnce({
        code: "auth/email-already-in-use",
      });

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      await expect(
        ctx.registerWithEmail("existing@example.com", "pass12345")
      ).rejects.toThrow("This email is already in use by an existing account. Please sign in instead.");

      // Verify createUserWithEmailAndPassword was NOT called as a dangerous fallback
      expect(mockCreateUserWithEmailAndPassword).not.toHaveBeenCalled();
      // Anonymous user session was NOT wiped out
      expect(mockCurrentUser).toBe(anonymousUser);
    });

    it("registers new account without linking when no prior anonymous user exists", async () => {
      mockCurrentUser = null;
      const brandNewUser = { uid: "fresh-user-1", email: "new@example.com", isAnonymous: false };
      mockCreateUserWithEmailAndPassword.mockResolvedValueOnce({ user: brandNewUser });
      mockUpdateProfile.mockResolvedValueOnce(undefined);

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      const result = await ctx.registerWithEmail("new@example.com", "pass12345", "New Host");

      expect(mockCreateUserWithEmailAndPassword).toHaveBeenCalledWith(
        expect.anything(),
        "new@example.com",
        "pass12345"
      );
      expect(mockUpdateProfile).toHaveBeenCalledWith(brandNewUser, { displayName: "New Host" });
      expect(result.linked).toBe(false);
      expect(result.user.uid).toBe("fresh-user-1");
    });

    it("signs out and provisions a fresh anonymous session", async () => {
      mockSignOut.mockResolvedValueOnce(undefined);
      const freshAnon = { uid: "fresh-anon-after-signout", isAnonymous: true };
      mockSignInAnonymously.mockResolvedValueOnce({ user: freshAnon });

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      await ctx.signOutUser();

      expect(mockSignOut).toHaveBeenCalled();
      expect(mockSignInAnonymously).toHaveBeenCalled();
    });

    it("sends email verification for registered non-anonymous users", async () => {
      const unverifiedUser = {
        uid: "user-unverified",
        email: "unverified@example.com",
        isAnonymous: false,
        emailVerified: false,
      };
      mockCurrentUser = unverifiedUser;
      mockSendEmailVerification.mockResolvedValueOnce(undefined);

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      await ctx.sendVerificationEmail();
      expect(mockSendEmailVerification).toHaveBeenCalledWith(unverifiedUser);
    });

    it("rejects email verification attempt when user is anonymous", async () => {
      mockCurrentUser = { uid: "anon-uid", isAnonymous: true };

      let capturedContext: AuthContextValue | null = null;
      function TestConsumer() {
        capturedContext = useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      const ctx = capturedContext as unknown as AuthContextValue;
      await expect(ctx.sendVerificationEmail()).rejects.toThrow(
        "Cannot send verification email to a guest session."
      );
      expect(mockSendEmailVerification).not.toHaveBeenCalled();
    });
  });

  describe("UI Rendering: AuthClient & ProfileClient", () => {
    it("renders AuthClient with sign in inputs, tabs, and continue as guest link", () => {
      const anonUser = { uid: "anon-visitor", isAnonymous: true } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={anonUser}>
          <AuthClient />
        </AuthProvider>
      );

      expect(html).toContain("Sign In to QueueFlow");
      expect(html).toContain('data-testid="tab-signin"');
      expect(html).toContain('data-testid="tab-register"');
      expect(html).toContain('data-testid="auth-email-input"');
      expect(html).toContain('data-testid="auth-password-input"');
      expect(html).toContain('data-testid="auth-submit-button"');
      expect(html).toContain("Continue as Guest");
    });

    it("renders ProfileClient in guest/anonymous mode with upgrade CTA", () => {
      const anonUser = { uid: "anon-profile-uid", isAnonymous: true } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={anonUser}>
          <ProfileClient />
        </AuthProvider>
      );

      expect(html).toContain("Account Profile");
      expect(html).toContain("Guest Session");
      expect(html).toContain("Anonymous");
      expect(html).toContain('data-testid="sign-in-button"');
      expect(html).toContain("Save your guest tickets");
    });

    it("renders ProfileClient in authenticated mode with verified badge and sign out button", () => {
      const authUser = {
        uid: "host-user-999",
        displayName: "Dr. Sarah Connor",
        email: "sarah@clinic.com",
        isAnonymous: false,
        emailVerified: true,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={authUser}>
          <ProfileClient />
        </AuthProvider>
      );

      expect(html).toContain("Account Profile");
      expect(html).toContain("Dr. Sarah Connor");
      expect(html).toContain("sarah@clinic.com");
      expect(html).toContain("Verified");
      expect(html).toContain("Email Verified");
      expect(html).toContain('data-testid="sign-out-button"');
      expect(html).toContain("Sign Out");
      expect(html).not.toContain("Save your guest tickets");
    });
  });
});
