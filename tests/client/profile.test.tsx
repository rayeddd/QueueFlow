import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProfileClient from "@/app/profile/ProfileClient";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { UserProfile } from "@/lib/auth/profile-schema";
import type { User as FirebaseUser } from "firebase/auth";

// Navigation mocks
let currentPathname = "/profile";
let currentSearch = "";
const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  useParams: () => ({}),
}));

// AuthContext mock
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

// tRPC client mock
let mockProfileResult: UserProfile | null = {
  uid: "registered-user-1",
  displayName: "Alex Rivera",
  email: "alex@example.com",
  phoneNumber: "+15551234567",
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-02-01T15:30:00.000Z",
};
let mockGetProfileError: Error | null = null;
let mockUpdateProfileResult: UserProfile | null = null;
let mockUpdateProfileError: Error | null = null;
const mockGetProfileQuery = vi.fn();
const mockUpdateProfileMutate = vi.fn();

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    users: {
      getProfile: {
        query: (...args: unknown[]) => mockGetProfileQuery(...args),
      },
      updateProfile: {
        mutate: (...args: unknown[]) => mockUpdateProfileMutate(...args),
      },
    },
  },
}));

describe("QueueFlow Phase 4.7 — Stage 5: Attendee Profile Experience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = "/profile";
    currentSearch = "";
    mockGetProfileError = null;
    mockUpdateProfileError = null;
    mockProfileResult = {
      uid: "registered-user-1",
      displayName: "Alex Rivera",
      email: "alex@example.com",
      phoneNumber: "+15551234567",
      createdAt: "2026-01-15T10:00:00.000Z",
      updatedAt: "2026-02-01T15:30:00.000Z",
    };
    mockUpdateProfileResult = {
      uid: "registered-user-1",
      displayName: "Alexander Rivera, PhD",
      email: "alex@example.com",
      phoneNumber: "+15559876543",
      createdAt: "2026-01-15T10:00:00.000Z",
      updatedAt: "2026-10-24T21:00:00.000Z",
    };

    mockGetProfileQuery.mockImplementation(() => {
      if (mockGetProfileError) return Promise.reject(mockGetProfileError);
      return Promise.resolve(mockProfileResult);
    });

    mockUpdateProfileMutate.mockImplementation((payload) => {
      if (mockUpdateProfileError) return Promise.reject(mockUpdateProfileError);
      return Promise.resolve(
        mockUpdateProfileResult ?? {
          ...mockProfileResult,
          ...payload,
          updatedAt: new Date().toISOString(),
        }
      );
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Auth States & Anonymous Guest Access                                     */
  /* -------------------------------------------------------------------------- */
  describe("Authentication states and guest session handling", () => {
    it("renders loading indicator while session authentication is initializing", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: null,
        loading: true,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<ProfileClient />);
      expect(html).toContain("Loading session...");
      expect(html).toContain("Checking");
    });

    it("renders guest session badges, upgrade CTA, and guest notice for anonymous attendees", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: { uid: "anon-visitor-42", isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: false,
        isAnonymous: true,
      };

      const html = renderToStaticMarkup(<ProfileClient />);
      expect(html).toContain("Account Profile");
      expect(html).toContain("Guest Session");
      expect(html).toContain("Anonymous");
      expect(html).toContain('data-testid="sign-in-button"');
      expect(html).toContain('data-testid="guest-upgrade-banner"');
      expect(html).toContain("Save your guest tickets");
      expect(html).toContain('data-testid="guest-profile-notice"');
      expect(html).toContain("persistent profile editing requires an account");
      // Must not render registered user edit button
      expect(html).not.toContain('data-testid="edit-profile-button"');
      expect(html).not.toContain('data-testid="profile-edit-form"');
    });

    it("renders signed-out fallback without crashing when user is null", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: null,
        loading: false,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<ProfileClient />);
      expect(html).toContain("Account Profile");
      expect(html).toContain('data-testid="sign-in-button"');
      expect(html).not.toContain('data-testid="edit-profile-button"');
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Registered User Authoritative Profile Rendering                          */
  /* -------------------------------------------------------------------------- */
  describe("Authoritative profile rendering for registered users", () => {
    it("renders authoritative profile details when authenticated and initialProfile is provided", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
          emailVerified: true,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: true,
      };

      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={mockProfileResult} />
      );

      expect(html).toContain("Alex Rivera");
      expect(html).toContain("alex@example.com");
      expect(html).toContain("+15551234567");
      expect(html).toContain("Verified");
      expect(html).toContain("Email Verified");
      expect(html).toContain('data-testid="sign-out-button"');
      expect(html).toContain('data-testid="edit-profile-button"');
      expect(html).toContain("Edit Profile");
      expect(html).not.toContain('data-testid="guest-upgrade-banner"');
    });

    it("displays 'Not provided' when contact phone number is null or empty", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const profileWithoutPhone: UserProfile = {
        ...mockProfileResult!,
        phoneNumber: null,
      };

      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={profileWithoutPhone} />
      );

      expect(html).toContain("Not provided");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Authoritative Profile Loading & Error States                             */
  /* -------------------------------------------------------------------------- */
  describe("Authoritative profile loading & error handling", () => {
    it("displays profile-loading-state when initialProfile is missing and query is pending", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<ProfileClient />);
      expect(html).toContain('data-testid="profile-loading-state"');
      expect(html).toContain("Loading authoritative profile...");
    });

    it("displays email-verification-prompt when registered user has unverified email", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
          emailVerified: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
        emailVerified: false,
      };

      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={mockProfileResult} />
      );

      expect(html).toContain('data-testid="email-verification-prompt"');
      expect(html).toContain('data-testid="send-verification-button"');
      expect(html).toContain("Email Unverified");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Client Schema Validation & Backend Compatibility                        */
  /* -------------------------------------------------------------------------- */
  describe("Zod schema validation compliance", () => {
    it("validates that updateProfileSchema accepts valid trimmed profile updates", async () => {
      const { updateProfileSchema } = await import("@/lib/auth/profile-schema");

      const valid = updateProfileSchema.safeParse({
        displayName: "  Dr. Jane Doe  ",
        phoneNumber: "  +15551234567  ",
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.displayName).toBe("Dr. Jane Doe");
        expect(valid.data.phoneNumber).toBe("+15551234567");
      }
    });

    it("rejects empty or whitespace-only display name", async () => {
      const { updateProfileSchema } = await import("@/lib/auth/profile-schema");

      const empty = updateProfileSchema.safeParse({ displayName: "   " });
      expect(empty.success).toBe(false);
      if (!empty.success) {
        expect(empty.error.issues[0]?.message).toBe("Display name is required.");
      }
    });

    it("rejects display names exceeding 100 characters", async () => {
      const { updateProfileSchema } = await import("@/lib/auth/profile-schema");

      const tooLong = updateProfileSchema.safeParse({
        displayName: "A".repeat(101),
      });
      expect(tooLong.success).toBe(false);
      if (!tooLong.success) {
        expect(tooLong.error.issues[0]?.message).toBe(
          "Display name must not exceed 100 characters."
        );
      }
    });

    it("allows optional and nullable phone numbers", async () => {
      const { updateProfileSchema } = await import("@/lib/auth/profile-schema");

      const nullPhone = updateProfileSchema.safeParse({
        displayName: "Valid Name",
        phoneNumber: null,
      });
      expect(nullPhone.success).toBe(true);

      const omittedPhone = updateProfileSchema.safeParse({
        displayName: "Valid Name",
      });
      expect(omittedPhone.success).toBe(true);
    });

    it("rejects empty-string or malformed contact phone numbers directly in updateProfileSchema while accepting formatted numbers", async () => {
      const { updateProfileSchema } = await import("@/lib/auth/profile-schema");

      expect(
        updateProfileSchema.safeParse({
          displayName: "Valid Name",
          phoneNumber: "+1 (555) 123-4567",
        }).success
      ).toBe(true);

      expect(
        updateProfileSchema.safeParse({
          displayName: "Valid Name",
          phoneNumber: "   ",
        }).success
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          displayName: "Valid Name",
          phoneNumber: "not-a-phone!",
        }).success
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          displayName: "Valid Name",
          phoneNumber: "12345",
        }).success
      ).toBe(false);
    });

    it("validateProfileInput helper trims values and maps empty phone numbers to null", async () => {
      const { validateProfileInput } = await import("@/app/profile/ProfileClient");

      const res = validateProfileInput({
        displayName: "  Morgan Freeman  ",
        phoneNumber: "   ",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.displayName).toBe("Morgan Freeman");
        expect(res.data.phoneNumber).toBeNull();
      }
    });

    it("validateProfileInput helper catches invalid inputs with friendly messages", async () => {
      const { validateProfileInput } = await import("@/app/profile/ProfileClient");

      const emptyRes = validateProfileInput({ displayName: "" });
      expect(emptyRes.success).toBe(false);
      if (!emptyRes.success) {
        expect(emptyRes.error).toBe("Display name is required.");
      }

      const longRes = validateProfileInput({ displayName: "X".repeat(101) });
      expect(longRes.success).toBe(false);
      if (!longRes.success) {
        expect(longRes.error).toBe("Display name must not exceed 100 characters.");
      }
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. UI Edit Mode & Feedback States                                          */
  /* -------------------------------------------------------------------------- */
  describe("UI edit form rendering and feedback alerts", () => {
    it("renders edit form inputs and action buttons when initialIsEditing is true", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <ProfileClient initialProfile={mockProfileResult} initialIsEditing={true} />
      );

      expect(html).toContain('data-testid="profile-edit-form"');
      expect(html).toContain('data-testid="profile-display-name-input"');
      expect(html).toContain('data-testid="profile-phone-input"');
      expect(html).toContain('data-testid="profile-cancel-edit-button"');
      expect(html).toContain('data-testid="profile-save-button"');
      expect(html).toContain("Edit Profile Details");
      expect(html).toContain("Save Changes");
      expect(html).toContain("Cancel");
    });

    it("renders form-error alert when initialFormError is provided", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <ProfileClient
          initialProfile={mockProfileResult}
          initialIsEditing={true}
          initialFormError="Display name is required."
        />
      );

      expect(html).toContain('data-testid="profile-form-error"');
      expect(html).toContain("Display name is required.");
    });

    it("renders server-error alert when initialProfileError is provided", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <ProfileClient
          initialProfile={mockProfileResult}
          initialProfileError="Database connection timeout"
        />
      );

      expect(html).toContain('data-testid="profile-server-error"');
      expect(html).toContain("Database connection timeout");
    });

    it("renders save-success alert when initialSaveSuccessMessage is provided", () => {
      mockAuthValue = {
        ...mockAuthValue,
        user: {
          uid: "registered-user-1",
          displayName: "Alex Rivera",
          email: "alex@example.com",
          isAnonymous: false,
        } as unknown as FirebaseUser,
        loading: false,
        isAuthenticated: true,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <ProfileClient
          initialProfile={mockProfileResult}
          initialSaveSuccessMessage="Profile updated successfully."
        />
      );

      expect(html).toContain('data-testid="profile-save-success"');
      expect(html).toContain("Profile updated successfully.");
    });
  });
});
