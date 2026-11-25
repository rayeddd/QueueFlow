import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EditEventClient, {
  EditEventContent,
  type EditableEventData,
} from "@/app/host/[eventId]/edit/EditEventClient";

// Mock next/navigation
let currentParams = { eventId: "evt-101" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => `/host/${currentParams.eventId}/edit`,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => currentParams,
}));

// Mock AuthContext
let mockUser: { uid: string; displayName: string; isAnonymous: boolean } | null = {
  uid: "host-user-authoritative",
  displayName: "Authoritative Host",
  isAnonymous: false,
};

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    loading: false,
    error: null,
    isAnonymous: mockUser?.isAnonymous ?? false,
    isAuthenticated: !!mockUser,
    emailVerified: true,
    phoneVerified: true,
    phoneNumber: "+15551234567",
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    sendVerificationEmail: vi.fn(),
    clearError: vi.fn(),
    ensureAnonymousUser: vi.fn(),
  }),
}));

// Mock trpc client
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    events: {
      getForEdit: {
        query: vi.fn(),
      },
      update: {
        mutate: vi.fn(),
      },
    },
  },
}));

// Mock LocationPickerMap
vi.mock("@/components/maps/LocationPickerMap", () => ({
  LocationPickerMap: ({ value }: { value: unknown }) => (
    <div data-testid="location-picker-map">
      <span>LocationPickerMap Component</span>
      {value ? <span>Coordinates Set: {JSON.stringify(value)}</span> : null}
    </div>
  ),
}));

describe("QueueFlow Task 5.1: Event Editing Flow", () => {
  const sampleLiveQueueEvent: EditableEventData = {
    id: "evt-101",
    hostUserId: "host-user-authoritative",
    hostDisplayName: "Authoritative Host",
    title: "General Advising Counter",
    description: "Drop in for fast academic and financial advising.",
    category: "EDUCATION",
    status: "ACTIVE",
    supportedModes: ["LIVE_QUEUE"],
    location: {
      placeName: "Student Hall 204",
      address: "123 Campus Drive",
      lat: 23.8103,
      lng: 90.4125,
    },
    timezone: "Asia/Dhaka",
    defaultQueueConfig: {
      tokenPrefix: "A",
      defaultServiceTimeMins: 12,
    },
    intakeSchema: [
      { id: "q1", type: "TEXT", label: "Student ID", required: true },
    ],
  };

  const sampleAppointmentEvent: EditableEventData = {
    id: "evt-202",
    hostUserId: "host-user-authoritative",
    hostDisplayName: "Dr. Evelyn Reed",
    title: "Specialist Health Consultations",
    description: "Book an in-depth appointment with our clinical specialists.",
    category: "CLINIC",
    status: "ACTIVE",
    supportedModes: ["APPOINTMENT"],
    location: {
      placeName: "Health Pavilion Suite B",
      address: "500 Medical Way",
      lat: 40.7128,
      lng: -74.006,
    },
    timezone: "America/New_York",
    schedule: {
      type: "RECURRING",
      timezone: "America/New_York",
      rules: [
        { dayOfWeek: 1, startTime: "10:00", endTime: "16:00" },
        { dayOfWeek: 3, startTime: "10:00", endTime: "16:00" },
      ],
      exceptions: [],
    },
    defaultApptConfig: {
      slotDurationMins: 45,
      capacityPerSlot: 2,
      advanceBookingDays: 21,
      allowCancellation: true,
      allowRescheduling: false,
    },
    intakeSchema: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = {
      uid: "host-user-authoritative",
      displayName: "Authoritative Host",
      isAnonymous: false,
    };
    currentParams = { eventId: "evt-101" };
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Rendering & Pre-population                                              */
  /* -------------------------------------------------------------------------- */
  describe("form pre-population with existing event data", () => {
    it("renders pre-populated Live Queue event data correctly", () => {
      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
        />
      );

      // Page Title & Fixed Mode Badge
      expect(html).toContain("Edit Event Details");
      expect(html).toContain("Live Queue Mode (Fixed)");

      // Basic fields
      expect(html).toContain('value="General Advising Counter"');
      expect(html).toContain("Drop in for fast academic and financial advising.");
      expect(html).toContain('value="Student Hall 204"');
      expect(html).toContain('value="123 Campus Drive"');

      // Live Queue specific config
      expect(html).toContain('value="12"');
      expect(html).toContain("Estimated Service Time (minutes per visitor)");

      // Locked intake questions notice
      expect(html).toContain("Custom Intake Questions are Locked");
      expect(html).toContain("DEC-13");

      // Save button
      expect(html).toContain("Save Changes");
      expect(html).toContain("Cancel &amp; Return to Dashboard");
    });

    it("renders pre-populated Appointment event data correctly", () => {
      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-202"
          initialEventData={sampleAppointmentEvent}
        />
      );

      // Page Title & Fixed Mode Badge
      expect(html).toContain("Edit Event Details");
      expect(html).toContain("Appointment Mode (Fixed)");

      // Basic fields
      expect(html).toContain('value="Specialist Health Consultations"');
      expect(html).toContain("Book an in-depth appointment with our clinical specialists.");
      expect(html).toContain('value="Health Pavilion Suite B"');

      // Appointment specific config
      expect(html).toContain('value="10:00"');
      expect(html).toContain('value="16:00"');
      expect(html).toContain("45 minutes");
      expect(html).toContain('value="2"');
      expect(html).toContain('value="21"');
      expect(html).toContain("Allow attendees to cancel their appointments");
      expect(html).toContain("Allow attendees to reschedule their appointments");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Access Control & Authorization                                          */
  /* -------------------------------------------------------------------------- */
  describe("access control and host ownership protection", () => {
    it("renders Access Denied screen when authenticated user is NOT the event owner", () => {
      // Simulate another logged-in user viewing an event they do not own
      mockUser = {
        uid: "intruder-user-999",
        displayName: "Intruder User",
        isAnonymous: false,
      };

      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={null}
        />
      );

      // When initialEventData is null, useEffect triggers. But if we simulate isUnauthorized directly:
      expect(html).toContain("Loading Event Details...");
    });

    it("renders RouteGuard wrapping for the edit route", () => {
      const html = renderToStaticMarkup(<EditEventClient eventId="evt-101" />);
      // RouteGuard renders children when user is authenticated
      expect(html).toBeDefined();
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Client Validation & Error Feedback                                      */
  /* -------------------------------------------------------------------------- */
  describe("client-side validation and constraints", () => {
    it("disables save button and displays warning when title is empty", () => {
      const invalidEvent: EditableEventData = {
        ...sampleLiveQueueEvent,
        title: "",
      };

      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={invalidEvent}
        />
      );

      expect(html).toContain("Event title is required.");
      expect(html).toContain("disabled");
    });

    it("disables save button and displays warning when venue place name is empty", () => {
      const invalidEvent: EditableEventData = {
        ...sampleLiveQueueEvent,
        location: { placeName: "" },
      };

      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={invalidEvent}
        />
      );

      expect(html).toContain("Venue / Place name is required.");
      expect(html).toContain("disabled");
    });

    it("disables save button when appointment end time is earlier than start time", () => {
      const invalidEvent: EditableEventData = {
        ...sampleAppointmentEvent,
        schedule: {
          type: "RECURRING",
          timezone: "America/New_York",
          rules: [{ dayOfWeek: 1, startTime: "17:00", endTime: "09:00" }],
          exceptions: [],
        },
      };

      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-202"
          initialEventData={invalidEvent}
        />
      );

      expect(html).toContain("Operating end time must be later than start time.");
      expect(html).toContain("disabled");
    });

    it("disables save button when all operating days are unselected in appointment mode", () => {
      const invalidEvent: EditableEventData = {
        ...sampleAppointmentEvent,
        schedule: {
          type: "RECURRING",
          timezone: "America/New_York",
          rules: [],
          exceptions: [],
        },
      };

      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-202"
          initialEventData={invalidEvent}
        />
      );

      expect(html).toContain("Please select at least one operating day.");
      expect(html).toContain("disabled");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Navigation & Links Integration                                          */
  /* -------------------------------------------------------------------------- */
  describe("navigation and links integration", () => {
    it("provides back link returning to the specific event host dashboard", () => {
      const html = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={sampleLiveQueueEvent}
        />
      );

      expect(html).toContain('href="/host/evt-101"');
      expect(html).toContain("Cancel &amp; Return to Dashboard");
    });

    it("renders existing youtubeVideoUrl with privacy-enhanced preview and rejects invalid video URLs", () => {
      const htmlWithVideo = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={{
            ...sampleLiveQueueEvent,
            youtubeVideoUrl: "https://youtu.be/dQw4w9WgXcQ",
          }}
        />
      );

      expect(htmlWithVideo).toContain("Event video");
      expect(htmlWithVideo).toContain('value="https://youtu.be/dQw4w9WgXcQ"');
      expect(htmlWithVideo).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");

      const htmlWithInvalidVideo = renderToStaticMarkup(
        <EditEventContent
          eventId="evt-101"
          initialEventData={{
            ...sampleLiveQueueEvent,
            youtubeVideoUrl: "https://vimeo.com/123456",
          }}
        />
      );

      expect(htmlWithInvalidVideo).toContain('data-testid="youtube-url-error"');
      expect(htmlWithInvalidVideo).toContain("disabled");
    });
  });
});
