import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CreateEventClient, {
  DAYS_OF_WEEK,
  SLOT_DURATIONS,
  ADVANCE_BOOKING_OPTIONS,
} from "@/app/host/new/CreateEventClient";
import { appRouter } from "@/server/trpc/router";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/host/new",
}));

// Mock firebase/auth and client
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({
    auth: { currentUser: { uid: "test-host-uid" } },
    firestore: {},
  }),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: (user: unknown) => void) => {
    callback({ uid: "test-host-uid" });
    return () => {};
  },
  signInAnonymously: vi.fn(),
}));

// Mock firebase/admin
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

describe("CreateEventClient Component & Mode Selection (Phase 8 Host Integration)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockDoc: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockCollection: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSet = vi.fn().mockResolvedValue(undefined);
    mockDoc = vi.fn(() => ({ id: "created-event-999", set: mockSet }));
    mockCollection = vi.fn(() => ({ doc: mockDoc }));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({
      adminFirestore: { collection: mockCollection },
    });
  });

  const createCaller = (uid: string = "host-uid-1") =>
    appRouter.createCaller({
      user: { uid },
      req: new Request("http://localhost"),
    });

  it("renders with LIVE_QUEUE selected by default and appointment configuration hidden", () => {
    const html = renderToStaticMarkup(<CreateEventClient />);

    // Verify mode selector presence
    expect(html).toContain("Event Operating Mode");
    expect(html).toContain("Sequential Queue");
    expect(html).toContain("Scheduled Appointments");

    // Default selection: LIVE_QUEUE is checked
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("Walk-in visitors join a live sequential queue and are served in order.");
    expect(html).toContain("Visitors choose an available date and time slot in advance.");

    // Appointment schedule & rules section must NOT be visible by default
    expect(html).not.toContain("Appointment Schedule &amp; Rules");
    expect(html).not.toContain("Operating Days");
    expect(html).not.toContain("Daily Operating Hours");
    expect(html).not.toContain("Slot Duration");
    expect(html).not.toContain("Capacity Per Slot");
    expect(html).not.toContain("Advance Booking Horizon");
  });

  it("defines standard appointment constants adhering to the data model", () => {
    // 7 days of the week, Sunday is 0, Monday is 1
    expect(DAYS_OF_WEEK).toHaveLength(7);
    expect(DAYS_OF_WEEK.find((d) => d.full === "Sunday")?.value).toBe(0);
    expect(DAYS_OF_WEEK.find((d) => d.full === "Monday")?.value).toBe(1);

    // Slot duration options: 15, 30, 45, 60 mins
    expect(SLOT_DURATIONS.map((s) => s.value)).toEqual([15, 30, 45, 60]);

    // Advance booking options include standard horizons
    expect(ADVANCE_BOOKING_OPTIONS.map((a) => a.value)).toContain(14);
    expect(ADVANCE_BOOKING_OPTIONS.map((a) => a.value)).toContain(30);
  });

  it("submits LIVE_QUEUE payload without appointment configuration", async () => {
    const caller = createCaller("host-uid-1");

    const liveQueuePayload = {
      hostDisplayName: "Clinic Staff",
      title: "Walk-in Triage",
      description: "Fast triage service.",
      category: "CLINIC" as const,
      location: { placeName: "Main Entrance", address: "100 Hospital Rd" },
      timezone: "America/New_York",
      mode: "LIVE_QUEUE" as const,
    };

    const res = await caller.events.create(liveQueuePayload);
    expect(res).toEqual({ eventId: "created-event-999" });

    const written = mockSet.mock.calls[0][0];
    expect(written.supportedModes).toEqual(["LIVE_QUEUE"]);
    expect(written.defaultQueueConfig).toBeDefined();
    expect(written.defaultQueueConfig.tokenPrefix).toBe("A");
    expect(written.defaultApptConfig).toBeUndefined();
    expect(written.schedule.rules).toEqual([]);
  });

  it("submits APPOINTMENT payload with structured appointmentConfig", async () => {
    const caller = createCaller("host-uid-1");

    const appointmentPayload = {
      hostDisplayName: "Dr. Sarah Mitchell",
      title: "Specialist Consultation",
      description: "One-on-one medical consultation.",
      category: "CLINIC" as const,
      location: { placeName: "Mercy Health Pavilion", address: "500 University Ave" },
      timezone: "America/New_York",
      mode: "APPOINTMENT" as const,
      appointmentConfig: {
        operatingDays: [1, 2, 3, 4, 5],
        startTime: "09:00",
        endTime: "17:00",
        slotDurationMins: 30 as const,
        capacityPerSlot: 1,
        advanceBookingDays: 14,
        allowCancellation: true,
        allowRescheduling: true,
      },
    };

    const res = await caller.events.create(appointmentPayload);
    expect(res).toEqual({ eventId: "created-event-999" });

    const written = mockSet.mock.calls[0][0];
    expect(written.supportedModes).toEqual(["APPOINTMENT"]);
    expect(written.supportedModes).not.toContain("LIVE_QUEUE");
    expect(written.defaultQueueConfig).toBeUndefined();
    expect(written.defaultApptConfig).toEqual({
      slotDurationMins: 30,
      capacityPerSlot: 1,
      advanceBookingDays: 14,
      allowCancellation: true,
      allowRescheduling: true,
    });
    expect(written.schedule.rules).toHaveLength(5);
    expect(written.schedule.rules[0]).toEqual({
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "17:00",
    });
  });

  it("enforces operating hours constraint (endTime > startTime)", async () => {
    const caller = createCaller("host-uid-1");

    await expect(
      caller.events.create({
        hostDisplayName: "Dr. Sarah Mitchell",
        title: "Specialist Consultation",
        description: "One-on-one medical consultation.",
        category: "CLINIC" as const,
        location: { placeName: "Mercy Health Pavilion" },
        timezone: "America/New_York",
        mode: "APPOINTMENT" as const,
        appointmentConfig: {
          operatingDays: [1, 2, 3],
          startTime: "17:00",
          endTime: "09:00", // Invalid: end before start
          slotDurationMins: 30 as const,
          capacityPerSlot: 1,
          advanceBookingDays: 14,
          allowCancellation: true,
          allowRescheduling: true,
        },
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    expect(mockSet).not.toHaveBeenCalled();
  });
});
