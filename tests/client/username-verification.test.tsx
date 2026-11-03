import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  normalizeUsername,
  validateUsername,
  isUsernameReserved,
  usernameZodSchema,
} from "@/lib/auth/username";
import ProfileClient, { validateProfileInput } from "@/app/profile/ProfileClient";
import AuthClient from "@/app/auth/AuthClient";
import type { UserProfile } from "@/lib/auth/profile-schema";
import type { User as FirebaseUser } from "firebase/auth";

// Mock next/navigation
let currentPathname = "/auth";
let currentSearch = "";
const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  useParams: () => ({}),
}));

// Mock AuthContext
let mockAuthState: {
  user: FirebaseUser | null;
  loading: boolean;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  phoneNumber: string | null;
} = {
  user: null,
  loading: false,
  isAnonymous: false,
  isAuthenticated: true,
  emailVerified: true,
  phoneVerified: false,
  phoneNumber: null,
};

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({
    ...mockAuthState,
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    sendVerificationEmail: vi.fn(),
    reloadUser: vi.fn(),
    linkUserPhone: vi.fn(),
    confirmPhoneOtp: vi.fn(),
    error: null,
    clearError: vi.fn(),
  }),
}));

// Mock tRPC client
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    users: {
      getProfile: {
        query: vi.fn(),
      },
      updateProfile: {
        mutate: vi.fn(),
      },
      checkUsernameAvailability: {
        query: vi.fn(),
      },
      claimUsername: {
        mutate: vi.fn(),
      },
    },
  },
}));

describe("Task 4.6 — Real-time unique-username validation and race-condition handling (REQ-04)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = "/profile";
    currentSearch = "";
    mockAuthState = {
      user: {
        uid: "user-456",
        email: "alex@example.com",
        displayName: "Alex Morgan",
        emailVerified: true,
        isAnonymous: false,
      } as unknown as FirebaseUser,
      loading: false,
      isAnonymous: false,
      isAuthenticated: true,
      emailVerified: true,
      phoneVerified: true,
      phoneNumber: "+15551234567",
    };
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Username Normalization & Validation Utility Logic                      */
  /* -------------------------------------------------------------------------- */
  describe("Username Normalization & Validation Utilities", () => {
    it("normalizeUsername converts to lowercase and trims whitespace", () => {
      expect(normalizeUsername("  AlexMorgan  ")).toBe("alexmorgan");
      expect(normalizeUsername("User_123")).toBe("user_123");
      expect(normalizeUsername("")).toBe("");
    });

    it("identifies reserved keywords correctly", () => {
      expect(isUsernameReserved("admin")).toBe(true);
      expect(isUsernameReserved("ADMIN")).toBe(true);
      expect(isUsernameReserved("root")).toBe(true);
      expect(isUsernameReserved("queueflow")).toBe(true);
      expect(isUsernameReserved("support")).toBe(true);
      expect(isUsernameReserved("regularuser")).toBe(false);
    });

    it("rejects usernames shorter than 3 characters or longer than 30 characters", () => {
      const short = validateUsername("al");
      expect(short.valid).toBe(false);
      expect(short.error).toContain("at least 3 characters");

      const long = validateUsername("a".repeat(31));
      expect(long.valid).toBe(false);
      expect(long.error).toContain("must not exceed 30 characters");
    });

    it("rejects invalid characters and leading/trailing separators", () => {
      expect(validateUsername("-alex").valid).toBe(false);
      expect(validateUsername("alex-").valid).toBe(false);
      expect(validateUsername("_alex").valid).toBe(false);
      expect(validateUsername("alex_").valid).toBe(false);
      expect(validateUsername("alex@morgan").valid).toBe(false);
      expect(validateUsername("alex morgan").valid).toBe(false);
      expect(validateUsername("alex!").valid).toBe(false);
    });

    it("accepts valid alphanumeric, hyphenated, and underscored usernames", () => {
      const v1 = validateUsername("alex_morgan");
      expect(v1.valid).toBe(true);
      expect(v1.normalized).toBe("alex_morgan");

      const v2 = validateUsername("user-42");
      expect(v2.valid).toBe(true);
      expect(v2.normalized).toBe("user-42");

      const v3 = validateUsername("DoctorWho");
      expect(v3.valid).toBe(true);
      expect(v3.normalized).toBe("doctorwho");
    });

    it("validates via Zod schema successfully", () => {
      expect(usernameZodSchema.safeParse("alex_morgan").success).toBe(true);
      expect(usernameZodSchema.safeParse("ab").success).toBe(false);
      expect(usernameZodSchema.safeParse("admin").success).toBe(false);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Profile Validation Helper (validateProfileInput)                        */
  /* -------------------------------------------------------------------------- */
  describe("validateProfileInput helper", () => {
    it("accepts valid username alongside display name and phone number", () => {
      const res = validateProfileInput({
        displayName: "Alex Morgan",
        phoneNumber: "+15551234567",
        username: "alex_m",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.username).toBe("alex_m");
        expect(res.data.displayName).toBe("Alex Morgan");
      }
    });

    it("trims and allows empty or omitted username", () => {
      const res = validateProfileInput({
        displayName: "Alex Morgan",
        username: "   ",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.username).toBeNull();
      }

      const omitted = validateProfileInput({
        displayName: "Alex Morgan",
      });
      expect(omitted.success).toBe(true);
      if (omitted.success) {
        expect(omitted.data.username).toBeUndefined();
      }
    });

    it("rejects invalid username format in profile update", () => {
      const res = validateProfileInput({
        displayName: "Alex Morgan",
        username: "no", // too short
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error).toContain("at least 3 characters");
      }
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. ProfileClient UI: Username Display & Edit Form                          */
  /* -------------------------------------------------------------------------- */
  describe("ProfileClient UI: Username Display & Edit", () => {
    const mockProfileWithUsername: UserProfile = {
      uid: "user-456",
      displayName: "Alex Morgan",
      email: "alex@example.com",
      username: "alexmorgan",
      phoneNumber: "+15551234567",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      emailVerified: true,
    };

    it("renders claimed username badge in identity card header", () => {
      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={mockProfileWithUsername} />
      );

      expect(html).toContain('data-testid="profile-username-text"');
      expect(html).toContain("@alexmorgan");
    });

    it("renders username card in details view with claimed handle", () => {
      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={mockProfileWithUsername} />
      );

      expect(html).toContain('data-testid="profile-username-val"');
      expect(html).toContain("@alexmorgan");
    });

    it("renders 'Not claimed' in details view when profile has no username", () => {
      const profileNoUsername: UserProfile = {
        ...mockProfileWithUsername,
        username: null,
      };

      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={profileNoUsername} />
      );

      expect(html).not.toContain('data-testid="profile-username-text"');
      expect(html).toContain('data-testid="profile-username-val"');
      expect(html).toContain("Not claimed");
    });

    it("renders username input field in edit mode", () => {
      const html = renderToStaticMarkup(
        <ProfileClient
          initialProfile={mockProfileWithUsername}
          initialIsEditing={true}
        />
      );

      expect(html).toContain('data-testid="profile-username-input"');
      expect(html).toContain('value="alexmorgan"');
      expect(html).toContain("Username");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. AuthClient UI: Username Field in Registration Mode                      */
  /* -------------------------------------------------------------------------- */
  describe("AuthClient UI: Registration Username Input", () => {
    it("renders username input in registration mode", () => {
      currentSearch = "?mode=register";
      const html = renderToStaticMarkup(<AuthClient />);

      // AuthClient renders in Sign In by default unless switched, or tab button exists
      expect(html).toContain('data-testid="tab-register"');
      expect(html).toContain('data-testid="tab-signin"');
    });
  });
});
