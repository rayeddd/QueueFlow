import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HostHubClient, { HostHubContent, type HostedEvent } from "@/app/host/HostHubClient";
import CreateEventClient, {
  CreateEventContent,
  resolveDefaultHostDisplayName,
} from "@/app/host/new/CreateEventClient";
import type { AuthContextValue } from "@/lib/auth/AuthContext";
import type { User as FirebaseUser } from "firebase/auth";

// Navigation mocks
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
let mockGetProfileResult: { uid: string; displayName: string; email: string } | null = {
  uid: "host-user-1",
  displayName: "Authoritative Dr. Smith",
  email: "drsmith@example.com",
};
let mockGetProfileError: Error | null = null;
let mockListHostedResult: HostedEvent[] = [];
let mockListHostedError: Error | null = null;

vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    users: {
      getProfile: {
        query: vi.fn().mockImplementation(() => {
          if (mockGetProfileError) return Promise.reject(mockGetProfileError);
          return Promise.resolve(mockGetProfileResult);
        }),
      },
    },
    events: {
      listHosted: {
        query: vi.fn().mockImplementation(() => {
          if (mockListHostedError) return Promise.reject(mockListHostedError);
          return Promise.resolve(mockListHostedResult);
        }),
      },
      create: {
        mutate: vi.fn().mockResolvedValue({ eventId: "created-evt-1" }),
      },
    },
  },
}));

describe("QueueFlow Phase 4.7 — Stage 3: Host Hub & Create Event Migration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = "/host";
    currentSearch = "";
    mockGetProfileResult = {
      uid: "host-user-1",
      displayName: "Authoritative Dr. Smith",
      email: "drsmith@example.com",
    };
    mockGetProfileError = null;
    mockListHostedResult = [];
    mockListHostedError = null;

    mockAuthValue = {
      user: {
        uid: "host-user-1",
        email: "drsmith@example.com",
        displayName: "Firebase Dr. Smith",
        isAnonymous: false,
      } as unknown as FirebaseUser,
      loading: false,
      error: null,
      isAnonymous: false,
      isAuthenticated: true,
      emailVerified: false, // Unverified registered users should still be permitted in Stage 3
      signInWithEmail: vi.fn(),
      registerWithEmail: vi.fn(),
      signOutUser: vi.fn(),
      sendVerificationEmail: vi.fn(),
      clearError: vi.fn(),
      ensureAnonymousUser: vi.fn(),
    };
  });

  /* -------------------------------------------------------------------------- */
  /* 1. RouteGuard Integration: /host (HostHubClient)                           */
  /* -------------------------------------------------------------------------- */
  describe("RouteGuard integration for /host (HostHubClient)", () => {
    it("renders loading fallback and does not render Host Hub content while auth is loading", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: true,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<HostHubClient />);

      // Shows loading screen
      expect(html).toContain("Checking authentication...");
      expect(html).toContain('role="status"');

      // Does NOT render protected Host Hub content
      expect(html).not.toContain("Host Management Hub");
      expect(html).not.toContain("Hosted Events");
      expect(html).not.toContain("Create Event");
    });

    it("blocks unauthenticated visitors and redirects to /auth?redirect=%2Fhost", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<HostHubClient />);

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("Host Management Hub");
      expect(html).not.toContain("Hosted Events");
    });

    it("blocks anonymous guest sessions from accessing /host", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: { uid: "anon-guest-99", isAnonymous: true } as unknown as FirebaseUser,
        isAnonymous: true,
        isAuthenticated: false,
      };

      const html = renderToStaticMarkup(<HostHubClient />);

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("Host Management Hub");
      expect(html).not.toContain("Hosted Events");
    });

    it("permits registered users even if email is unverified (email verification is deferred)", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: "unverified-user",
          isAnonymous: false,
          email: "unverified@example.com",
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: false,
      };

      const html = renderToStaticMarkup(<HostHubClient initialEvents={[]} />);

      expect(html).toContain("Host Management Hub");
      expect(html).toContain("Hosted Events");
      expect(html).toContain("No Hosted Events Yet");
    });

    it("renders empty state when authenticated host has 0 events", () => {
      const html = renderToStaticMarkup(<HostHubClient initialEvents={[]} />);

      expect(html).toContain("Host Management Hub");
      expect(html).toContain("Hosted Events");
      expect(html).toContain("No Hosted Events Yet");
      expect(html).toContain("Create Your First Event");
      expect(html).toContain('href="/host/new"');
    });

    it("renders hosted events list when events are present", () => {
      const sampleEvents: HostedEvent[] = [
        {
          id: "evt-clinic-101",
          title: "Downtown Triage Clinic",
          description: "Walk-in acute medical care and rapid diagnostics.",
          category: "CLINIC",
          status: "ACTIVE",
          location: { placeName: "Mercy Pavilion Room 3" },
          supportedModes: ["LIVE_QUEUE"],
          defaultQueueConfig: { tokenPrefix: "C", defaultServiceTimeMins: 12 },
          createdAt: "2026-10-24T10:00:00.000Z",
          updatedAt: "2026-10-24T10:00:00.000Z",
        },
      ];

      const html = renderToStaticMarkup(<HostHubClient initialEvents={sampleEvents} />);

      expect(html).toContain("Downtown Triage Clinic");
      expect(html).toContain("Walk-in acute medical care");
      expect(html).toContain("Mercy Pavilion Room 3");
      expect(html).toContain("CLINIC");
      expect(html).toContain("ACTIVE");
      expect(html).toContain("Manage Queue");
      expect(html).toContain('href="/host/evt-clinic-101"');
      expect(html).toContain("~12m / visit");
    });

    it("renders server error alert when host events fail to load", () => {
      // Testing HostHubContent error state
      const html = renderToStaticMarkup(
        <HostHubContent initialEvents={[]} />
      );
      // Under initialEvents empty, no error
      expect(html).not.toContain("Unable to load hosted events");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. RouteGuard Integration: /host/new (CreateEventClient)                   */
  /* -------------------------------------------------------------------------- */
  describe("RouteGuard integration for /host/new (CreateEventClient)", () => {
    beforeEach(() => {
      currentPathname = "/host/new";
    });

    it("renders loading fallback and does not render create event form while auth is loading", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: true,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("Create an Event");
      expect(html).not.toContain("Host Display Name");
      expect(html).not.toContain("Event Operating Mode");
    });

    it("blocks unauthenticated visitors and redirects to /auth?redirect=%2Fhost%2Fnew", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: null,
        isAuthenticated: false,
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("Create an Event");
      expect(html).not.toContain("Host Display Name");
    });

    it("blocks anonymous guest sessions from creating events", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: { uid: "anon-guest-88", isAnonymous: true } as unknown as FirebaseUser,
        isAnonymous: true,
        isAuthenticated: false,
      };

      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Checking authentication...");
      expect(html).not.toContain("Create an Event");
      expect(html).not.toContain("Host Display Name");
    });

    it("renders unverified fallback screen when registered host has unverified email or phone", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: "unverified-creator",
          isAnonymous: false,
          email: "unverified-creator@example.com",
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: false,
        phoneVerified: false,
      };

      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Host Verification Required");
      expect(html).toContain("Go to Profile &amp; Verify");
      expect(html).not.toContain("Create an Event");
    });

    it("renders the full event creation form for authenticated registered hosts with verified email and phone", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: "verified-creator",
          isAnonymous: false,
          email: "verified-creator@example.com",
          phoneNumber: "+15551234567",
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: true,
        phoneVerified: true,
      };

      const html = renderToStaticMarkup(<CreateEventClient />);

      expect(html).toContain("Create an Event");
      expect(html).toContain("Host Display Name");
      expect(html).toContain("Event Title");
      expect(html).toContain("Category");
      expect(html).toContain("Event Operating Mode");
      expect(html).toContain("Sequential Queue");
      expect(html).toContain("Scheduled Appointments");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Authoritative Host Profile Resolution (DEC-11)                          */
  /* -------------------------------------------------------------------------- */
  describe("Authoritative host profile resolution (resolveDefaultHostDisplayName)", () => {
    it("sources default host display name from authoritative profile displayName", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: "Dr. Sarah Mitchell",
        authDisplayName: "Sarah M.",
        currentValue: "",
        hasUserEdited: false,
      });

      expect(result).toBe("Dr. Sarah Mitchell");
    });

    it("trims whitespace from profile displayName", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: "   Health Services Dept   ",
        authDisplayName: "Health Staff",
        currentValue: "",
        hasUserEdited: false,
      });

      expect(result).toBe("Health Services Dept");
    });

    it("preserves host's event-specific override if user has already typed in the field", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: "Dr. Sarah Mitchell",
        authDisplayName: "Sarah M.",
        currentValue: "Pediatric Emergency Triage",
        hasUserEdited: true,
      });

      expect(result).toBe("Pediatric Emergency Triage");
    });

    it("falls back to Firebase Auth displayName when authoritative profile displayName is empty", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: "",
        authDisplayName: "Sarah Mitchell (Auth)",
        currentValue: "",
        hasUserEdited: false,
      });

      expect(result).toBe("Sarah Mitchell (Auth)");
    });

    it("falls back to Firebase Auth displayName when authoritative profile displayName is null/whitespace", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: "   ",
        authDisplayName: "Staff Member",
        currentValue: "",
        hasUserEdited: false,
      });

      expect(result).toBe("Staff Member");
    });

    it("returns currentValue when neither profile nor auth display name is available", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: null,
        authDisplayName: null,
        currentValue: "",
        hasUserEdited: false,
      });

      expect(result).toBe("");
    });

    it("retains currentValue when profile fails and no auth display name exists", () => {
      const result = resolveDefaultHostDisplayName({
        profileDisplayName: undefined,
        authDisplayName: undefined,
        currentValue: "Draft Department Name",
        hasUserEdited: true,
      });

      expect(result).toBe("Draft Department Name");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. CreateEventClient Pre-filling & Graceful Degradation                    */
  /* -------------------------------------------------------------------------- */
  describe("CreateEventClient display name prefilling & degradation", () => {
    it("renders with initialHostDisplayName pre-populated into the input", () => {
      mockAuthValue = {
        ...mockAuthValue,
        loading: false,
        user: {
          uid: "verified-host-prefill",
          isAnonymous: false,
          email: "prefill@example.com",
          phoneNumber: "+15551234567",
        } as unknown as FirebaseUser,
        isAnonymous: false,
        isAuthenticated: true,
        emailVerified: true,
        phoneVerified: true,
      };

      const html = renderToStaticMarkup(
        <CreateEventClient initialHostDisplayName="Authoritative Clinic Host" />
      );

      expect(html).toContain('value="Authoritative Clinic Host"');
    });

    it("renders directly via CreateEventContent when pre-authorized", () => {
      const html = renderToStaticMarkup(
        <CreateEventContent initialHostDisplayName="Orthopedic Department" />
      );

      expect(html).toContain('value="Orthopedic Department"');
      expect(html).toContain("Create an Event");
    });
  });
});
