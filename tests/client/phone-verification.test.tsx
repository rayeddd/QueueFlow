import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AuthProvider,
  useAuth,
  formatAuthError,
  type AuthContextValue,
} from "@/lib/auth/AuthContext";
import ProfileClient from "@/app/profile/ProfileClient";
import {
  evaluateRouteGuard,
  RouteGuardUnverifiedFallback,
} from "@/components/auth/RouteGuard";
import {
  requireVerifiedPhone,
  requireVerifiedHost,
} from "@/server/trpc/trpc";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";
import type { UserProfile } from "@/lib/auth/profile-schema";
import type {
  User as FirebaseUser,
  ConfirmationResult,
  ApplicationVerifier,
} from "firebase/auth";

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
const mockLinkWithPhoneNumber = vi.fn();

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: () => () => {},
  signInAnonymously: (...args: unknown[]) => mockSignInAnonymously(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  sendEmailVerification: (...args: unknown[]) => mockSendEmailVerification(...args),
  linkWithPhoneNumber: (...args: unknown[]) => mockLinkWithPhoneNumber(...args),
  linkWithCredential: vi.fn(),
  updateProfile: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  RecaptchaVerifier: vi.fn().mockImplementation(() => ({
    render: vi.fn().mockResolvedValue(1),
    clear: vi.fn(),
    verify: vi.fn().mockResolvedValue("mock-captcha-token"),
  })),
}));

// Mock Firebase Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockCurrentUser: any = null;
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

describe("QueueFlow — Task 4.4: Phone OTP Verification (REQ-05)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = null;
    currentPathname = "/profile";
    currentSearch = "";

    const defaultFakeDb = new FakeFirestore();
    const defaultMockAdminAuth = {
      getUser: vi.fn(async (uid: string) => ({
        uid,
        email: "host@example.com",
        emailVerified: true,
        phoneNumber: "+15551234567",
        providerData: [{ providerId: "password" }],
      })),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: defaultFakeDb,
      adminAuth: defaultMockAdminAuth,
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 1. AuthContext / Phone Flow: linkUserPhone & confirmPhoneOtp               */
  /* -------------------------------------------------------------------------- */
  describe("AuthContext: linkUserPhone & confirmPhoneOtp", () => {
    it("successfully links phone credential and returns confirmation result", async () => {
      mockCurrentUser = {
        uid: "host-user-1",
        email: "host@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      };

      const mockConfirmation: ConfirmationResult = {
        verificationId: "test-ver-id-123",
        confirm: vi.fn().mockResolvedValue({
          user: {
            ...mockCurrentUser,
            phoneNumber: "+15551234567",
          },
        }),
      };
      mockLinkWithPhoneNumber.mockResolvedValueOnce(mockConfirmation);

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
      const mockVerifier = {} as ApplicationVerifier;
      const result = await captured!.linkUserPhone!("+15551234567", mockVerifier);

      expect(mockLinkWithPhoneNumber).toHaveBeenCalledWith(
        mockCurrentUser,
        "+15551234567",
        mockVerifier
      );
      expect(result).toBe(mockConfirmation);
    });

    it("confirms valid OTP and refreshes auth user phone state", async () => {
      mockCurrentUser = {
        uid: "host-user-1",
        email: "host@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      };

      const mockGetIdToken = vi.fn().mockResolvedValue("refreshed-phone-jwt");
      const mockLinkedUser = {
        ...mockCurrentUser,
        phoneNumber: "+15551234567",
        getIdToken: mockGetIdToken,
      };

      const mockConfirmation: ConfirmationResult = {
        verificationId: "test-ver-id-123",
        confirm: vi.fn().mockResolvedValue({ user: mockLinkedUser }),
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

      const confirmedUser = await captured!.confirmPhoneOtp!(mockConfirmation, "123456");
      expect(mockConfirmation.confirm).toHaveBeenCalledWith("123456");
      expect(mockGetIdToken).toHaveBeenCalledWith(true);
      expect(confirmedUser.phoneNumber).toBe("+15551234567");
    });

    it("handles token refresh failure safely after phone confirmation without falsely reporting completion", async () => {
      mockCurrentUser = {
        uid: "host-user-1",
        email: "host@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      };

      const mockLinkedUser = {
        ...mockCurrentUser,
        phoneNumber: "+15551234567",
        getIdToken: vi.fn().mockRejectedValue(new Error("Token timeout")),
      };

      const mockConfirmation: ConfirmationResult = {
        verificationId: "test-ver-id-123",
        confirm: vi.fn().mockResolvedValue({ user: mockLinkedUser }),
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

      await expect(
        captured!.confirmPhoneOtp!(mockConfirmation, "123456")
      ).rejects.toThrow("Phone verified, but session token refresh failed. Please refresh the page.");
    });

    it("rejects phone linking when user is null", async () => {
      mockCurrentUser = null;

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

      const mockVerifier = {} as ApplicationVerifier;
      await expect(captured!.linkUserPhone!("+15551234567", mockVerifier)).rejects.toThrow(
        "Cannot link a phone number to an unauthenticated session."
      );
      expect(mockLinkWithPhoneNumber).not.toHaveBeenCalled();
    });

    it("rejects phone linking when session is anonymous", async () => {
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

      const mockVerifier = {} as ApplicationVerifier;
      await expect(captured!.linkUserPhone!("+15551234567", mockVerifier)).rejects.toThrow(
        "Cannot link a phone number to a guest session."
      );
      expect(mockLinkWithPhoneNumber).not.toHaveBeenCalled();
    });

    it("maps common Firebase phone auth errors accurately in formatAuthError", () => {
      expect(formatAuthError({ code: "auth/invalid-phone-number" })).toBe(
        "Please enter a valid phone number in international format (e.g. +15551234567)."
      );
      expect(formatAuthError({ code: "auth/missing-phone-number" })).toBe(
        "Phone number is required."
      );
      expect(formatAuthError({ code: "auth/invalid-verification-code" })).toBe(
        "Invalid verification code. Please check the 6-digit code and try again."
      );
      expect(formatAuthError({ code: "auth/code-expired" })).toBe(
        "Verification code has expired. Please request a new code."
      );
      expect(formatAuthError({ code: "auth/credential-already-in-use" })).toBe(
        "This phone number is already linked to another account. Please use a different number or sign in with that account."
      );
      expect(formatAuthError({ code: "auth/captcha-check-failed" })).toBe(
        "reCAPTCHA verification failed. Please try again."
      );
      expect(formatAuthError({ code: "auth/quota-exceeded" })).toBe(
        "SMS quota exceeded for today. Please try again later or use test credentials."
      );
      expect(formatAuthError({ code: "auth/network-request-failed" })).toBe(
        "Network connection issue. Please check your internet connection."
      );
    });

    it("does not claim phone verification before Firebase confirms linking", async () => {
      mockCurrentUser = {
        uid: "host-user-1",
        email: "host@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      };

      const mockConfirmation: ConfirmationResult = {
        verificationId: "test-ver-id-123",
        confirm: vi.fn().mockRejectedValue(new Error("Invalid verification code")),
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

      await expect(captured!.confirmPhoneOtp!(mockConfirmation, "000000")).rejects.toThrow();
      expect(captured!.phoneVerified).toBeFalsy();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. ProfileClient UI: Phone Verification Section & Feedback                 */
  /* -------------------------------------------------------------------------- */
  describe("ProfileClient UI: Phone Verification", () => {
    it("renders unverified phone badge and phone verification section for registered users", () => {
      const user = {
        uid: "test-user-1",
        email: "user@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      } as unknown as FirebaseUser;

      const profile: UserProfile = {
        uid: "test-user-1",
        displayName: "Dr. Sarah",
        email: "user@example.com",
        phoneNumber: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={user}>
          <ProfileClient initialProfile={profile} />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="phone-verification-badge"');
      expect(html).toContain("Phone Unverified");
      expect(html).toContain('data-testid="phone-verification-section"');
      expect(html).toContain("Phone Verification (Required for Hosts)");
      expect(html).toContain('id="recaptcha-container"');
      expect(html).toContain('data-testid="send-phone-otp-button"');
    });

    it("renders verified phone card when phone is confirmed and verified", () => {
      const verifiedUser = {
        uid: "test-user-1",
        email: "user@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: "+15551234567",
      } as unknown as FirebaseUser;

      const profile: UserProfile = {
        uid: "test-user-1",
        displayName: "Dr. Sarah",
        email: "user@example.com",
        phoneNumber: "+15551234567",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={verifiedUser}>
          <ProfileClient initialProfile={profile} />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="phone-verification-badge"');
      expect(html).toContain("Phone Verified");
      expect(html).toContain('data-testid="phone-verified-card"');
      expect(html).toContain("+15551234567");
      expect(html).not.toContain('data-testid="send-phone-otp-button"');
    });

    it("displays initial phone error notice when provided", () => {
      const user = {
        uid: "test-user-1",
        email: "user@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: null,
      } as unknown as FirebaseUser;

      const profile: UserProfile = {
        uid: "test-user-1",
        displayName: "Dr. Sarah",
        email: "user@example.com",
        phoneNumber: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={user}>
          <ProfileClient
            initialProfile={profile}
            initialPhoneNotice={{
              type: "error",
              message: "This phone number is already linked to another account.",
            }}
          />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="phone-verification-notice"');
      expect(html).toContain("This phone number is already linked to another account.");
    });

    it("displays initial phone success notice when provided", () => {
      const user = {
        uid: "test-user-1",
        email: "user@example.com",
        isAnonymous: false,
        emailVerified: true,
        phoneNumber: "+15551234567",
      } as unknown as FirebaseUser;

      const profile: UserProfile = {
        uid: "test-user-1",
        displayName: "Dr. Sarah",
        email: "user@example.com",
        phoneNumber: "+15551234567",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={user}>
          <ProfileClient
            initialProfile={profile}
            initialPhoneNotice={{
              type: "success",
              message: "Phone number verified successfully! Host creation privileges are now active.",
            }}
          />
        </AuthProvider>
      );

      expect(html).toContain('data-testid="phone-verification-notice"');
      expect(html).toContain("Phone number verified successfully!");
    });

    it("omits phone verification section entirely for anonymous guest sessions", () => {
      const anonUser = {
        uid: "anon-guest-1",
        isAnonymous: true,
      } as unknown as FirebaseUser;

      const html = renderToStaticMarkup(
        <AuthProvider initialUser={anonUser}>
          <ProfileClient />
        </AuthProvider>
      );

      expect(html).not.toContain('data-testid="phone-verification-section"');
      expect(html).not.toContain('data-testid="phone-verified-card"');
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. RouteGuard with requireVerifiedPhone & requireVerifiedHost              */
  /* -------------------------------------------------------------------------- */
  describe("RouteGuard verification gating", () => {
    it("evaluates to unverified status with reason 'phone' when only phone is missing", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        phoneVerified: false,
        requireVerifiedPhone: true,
      });

      expect(decision).toEqual({
        status: "unverified",
        reason: "phone",
        message: "Phone verification required. Please verify your phone number via SMS OTP to access this page.",
      });
    });

    it("evaluates to unverified status with reason 'both' when requireVerifiedHost is active and both are missing", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        phoneVerified: false,
        requireVerifiedHost: true,
      });

      expect(decision).toEqual({
        status: "unverified",
        reason: "both",
        message: "Host verification required. Both your email and phone number must be verified to create events.",
      });
    });

    it("evaluates to unverified status with reason 'phone' when email is verified but phone is not under requireVerifiedHost", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        phoneVerified: false,
        requireVerifiedHost: true,
      });

      expect(decision).toEqual({
        status: "unverified",
        reason: "phone",
        message: "Phone verification required. Please verify your phone number via SMS OTP to access this page.",
      });
    });

    it("evaluates to unverified status with reason 'email' when phone is verified but email is not under requireVerifiedHost", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        phoneVerified: true,
        requireVerifiedHost: true,
      });

      expect(decision).toEqual({
        status: "unverified",
        reason: "email",
        message: "Email verification required. Please verify your email to access this page.",
      });
    });

    it("evaluates to authorized when both email and phone are verified under requireVerifiedHost", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
        phoneVerified: true,
        requireVerifiedHost: true,
      });

      expect(decision).toEqual({ status: "authorized" });
    });

    it("renders RouteGuardUnverifiedFallback with phone specific CTA and icon", () => {
      const html = renderToStaticMarkup(
        <RouteGuardUnverifiedFallback
          reason="phone"
          message="Phone verification required. Please verify your phone number via SMS OTP."
        />
      );

      expect(html).toContain('data-testid="route-guard-unverified-screen"');
      expect(html).toContain("Phone Verification Required");
      expect(html).toContain("Go to Profile &amp; Verify Phone");
    });

    it("renders RouteGuardUnverifiedFallback with host specific CTA and icon when reason is both", () => {
      const html = renderToStaticMarkup(
        <RouteGuardUnverifiedFallback
          reason="both"
          message="Host verification required. Both your email and phone number must be verified."
        />
      );

      expect(html).toContain('data-testid="route-guard-unverified-screen"');
      expect(html).toContain("Host Verification Required");
      expect(html).toContain("Go to Profile &amp; Verify");
    });

    it("does not disrupt existing host dashboard ownership access when requireVerifiedHost is false", () => {
      const decision = evaluateRouteGuard({
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
        phoneVerified: false,
        requireVerifiedHost: false,
        requireVerifiedPhone: false,
        requireVerifiedEmail: false,
      });

      expect(decision).toEqual({ status: "authorized" });
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Server-Side Verification Gating & Authoritative Trust Source            */
  /* -------------------------------------------------------------------------- */
  describe("Server-side verification gating (requireVerifiedPhone & requireVerifiedHost)", () => {
    it("requireVerifiedPhone throws UNAUTHORIZED if user is null", () => {
      expect(() => requireVerifiedPhone(null)).toThrowError(
        expect.objectContaining({ code: "UNAUTHORIZED" })
      );
    });

    it("requireVerifiedPhone throws FORBIDDEN if user is anonymous", () => {
      expect(() =>
        requireVerifiedPhone({ uid: "anon-1", isAnonymous: true, emailVerified: false })
      ).toThrowError(expect.objectContaining({ code: "FORBIDDEN" }));
    });

    it("requireVerifiedPhone throws FORBIDDEN if phone number is missing or empty", () => {
      expect(() =>
        requireVerifiedPhone({
          uid: "user-no-phone",
          email: "user@example.com",
          isAnonymous: false,
          emailVerified: true,
          phoneNumber: undefined,
        })
      ).toThrowError(
        expect.objectContaining({
          code: "FORBIDDEN",
          message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
        })
      );
    });

    it("requireVerifiedPhone permits user with authoritative phone number", () => {
      expect(() =>
        requireVerifiedPhone({
          uid: "user-with-phone",
          email: "user@example.com",
          isAnonymous: false,
          emailVerified: true,
          phoneNumber: "+15551234567",
        })
      ).not.toThrow();
    });

    it("requireVerifiedHost requires both email and phone to be verified", () => {
      // Missing phone
      expect(() =>
        requireVerifiedHost({
          uid: "user-1",
          email: "user@test.com",
          isAnonymous: false,
          emailVerified: true,
          phoneNumber: undefined,
        })
      ).toThrowError(expect.objectContaining({ code: "FORBIDDEN" }));

      // Missing email verification
      expect(() =>
        requireVerifiedHost({
          uid: "user-2",
          email: "user@test.com",
          isAnonymous: false,
          emailVerified: false,
          phoneNumber: "+15551234567",
        })
      ).toThrowError(expect.objectContaining({ code: "FORBIDDEN" }));

      // Both verified
      expect(() =>
        requireVerifiedHost({
          uid: "user-3",
          email: "user@test.com",
          isAnonymous: false,
          emailVerified: true,
          phoneNumber: "+15551234567",
        })
      ).not.toThrow();
    });

    it("proves a Firestore profile field cannot bypass phone verification", async () => {
      // Even if the user claims in their Firestore document that phoneNumber is present,
      // the server trust boundary strictly verifies phone number through authoritative Firebase Admin Auth.
      const fakeDb = new FakeFirestore();
      fakeDb.seed("users/unverified-token-user", {
        displayName: "Spoofed Host",
        phoneNumber: "+15559998888", // Client attempted to spoof phone in Firestore!
      });

      const mockAdminAuth = {
        getUser: vi.fn().mockResolvedValue({
          uid: "unverified-token-user",
          email: "unverified@example.com",
          emailVerified: true,
          phoneNumber: null, // Authoritative Auth has no verified phone!
          providerData: [{ providerId: "password" }],
        }),
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({
        adminFirestore: fakeDb,
        adminAuth: mockAdminAuth,
      });

      const callerWithoutVerifiedPhone = appRouter.createCaller({
        user: {
          uid: "unverified-token-user",
          email: "unverified@example.com",
          emailVerified: true,
          phoneNumber: undefined,
          isAnonymous: false,
        },
        req: new Request("http://localhost"),
      });

      await expect(
        callerWithoutVerifiedPhone.events.create({
          hostDisplayName: "Clinic",
          title: "Walk-in Consultation",
          description: "Test description",
          category: "CLINIC" as const,
          location: { placeName: "Main Street", address: "1 Main St" },
          timezone: "Asia/Dhaka",
        })
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
      });
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith("unverified-token-user");
    });

    it("authoritative users.getVerificationStatus checks Admin SDK user record", async () => {
      const fakeDb = new FakeFirestore();
      const mockAdminAuth = {
        getUser: vi.fn().mockResolvedValue({
          uid: "admin-check-user",
          email: "host@example.com",
          emailVerified: true,
          phoneNumber: "+15559876543",
        }),
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({
        adminFirestore: fakeDb,
        adminAuth: mockAdminAuth,
      });

      const caller = appRouter.createCaller({
        user: {
          uid: "admin-check-user",
          email: "host@example.com",
          isAnonymous: false,
          emailVerified: true,
          phoneNumber: undefined, // Client token claim was stale, but Admin record has phone
        },
        req: new Request("http://localhost"),
      });

      const res = await caller.users.getVerificationStatus();
      expect(res).toEqual({
        isAnonymous: false,
        email: "host@example.com",
        emailVerified: true,
        phoneNumber: "+15559876543",
        phoneVerified: true,
      });
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith("admin-check-user");
    });

    it("confirms anonymous attendees can still join live queues without phone verification", async () => {
      const fakeDb = new FakeFirestore();
      fakeDb.seed("events/evt-live-1", {
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        hostUserId: "host-1",
        schedule: { timezone: "America/New_York" },
        defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1 },
      });

      const dateId = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      fakeDb.seed(`events/evt-live-1/sessions/${dateId}`, {
        status: "ACTIVE",
        queueState: { nextSequence: 1, activeWaitingCount: 0 },
        effectiveQueueConfig: { tokenPrefix: "A" },
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({
        adminFirestore: fakeDb,
        adminAuth: {},
      });

      const anonCaller = appRouter.createCaller({
        user: {
          uid: "anonymous-attendee-99",
          isAnonymous: true,
        },
        req: new Request("http://localhost"),
      });

      const joinResult = await anonCaller.tickets.joinQueue({
        eventId: "evt-live-1",
        name: "Guest Attendee",
      });

      expect(joinResult).toHaveProperty("ticketId");
      expect(joinResult.displayToken).toBe("A1");
    });
  });
});
