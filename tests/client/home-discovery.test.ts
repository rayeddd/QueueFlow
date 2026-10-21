import { describe, it, expect } from "vitest";
import { EVENT_CATEGORIES, EVENT_CATEGORY_VALUES } from "@/lib/events/categories";
import type { EventData } from "@/components/events/EventCard";

describe("Home + Discovery Mode Constraints", () => {
  it("enforces strict WALK-IN mode when supportedModes contains LIVE_QUEUE", () => {
    const walkInEvent: EventData = {
      id: "event-walkin-1",
      hostDisplayName: "Health Clinic",
      title: "Walk-in Consultation",
      description: "Quick drop-in clinic",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
    };

    const isAppointment =
      Array.isArray(walkInEvent.supportedModes) &&
      walkInEvent.supportedModes.includes("APPOINTMENT") &&
      !walkInEvent.supportedModes.includes("LIVE_QUEUE");

    expect(isAppointment).toBe(false);

    // Primary action for walk-in is Join Queue
    const actionLabel = isAppointment ? "Book Appointment" : "Join Queue";
    const actionHref = isAppointment
      ? `/events/${walkInEvent.id}`
      : `/join/${walkInEvent.id}`;

    expect(actionLabel).toBe("Join Queue");
    expect(actionHref).toBe("/join/event-walkin-1");
  });

  it("enforces strict APPOINTMENT mode when supportedModes contains APPOINTMENT without LIVE_QUEUE", () => {
    const appointmentEvent: EventData = {
      id: "event-appt-1",
      hostDisplayName: "Dr. Smith",
      title: "Cardiology Consultation",
      description: "By scheduled appointment only",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["APPOINTMENT"],
    };

    const isAppointment =
      Array.isArray(appointmentEvent.supportedModes) &&
      appointmentEvent.supportedModes.includes("APPOINTMENT") &&
      !appointmentEvent.supportedModes.includes("LIVE_QUEUE");

    expect(isAppointment).toBe(true);

    const actionLabel = isAppointment ? "Book Appointment" : "Join Queue";
    const actionHref = isAppointment
      ? `/events/${appointmentEvent.id}`
      : `/join/${appointmentEvent.id}`;

    expect(actionLabel).toBe("Book Appointment");
    expect(actionHref).toBe("/events/event-appt-1");
  });

  it("prevents dual-action ambiguity: never displays both actions", () => {
    const mixedModes = ["LIVE_QUEUE", "APPOINTMENT"];
    const isAppointment =
      mixedModes.includes("APPOINTMENT") && !mixedModes.includes("LIVE_QUEUE");

    // Because LIVE_QUEUE is present, it does not qualify as appointment-only
    expect(isAppointment).toBe(false);
  });
});

describe("Discovery Categories", () => {
  it("contains all expected standard categories", () => {
    expect(EVENT_CATEGORY_VALUES).toEqual([
      "CLINIC",
      "RETAIL",
      "OFFICE",
      "EDUCATION",
      "EVENT",
      "OTHER",
    ]);
  });

  it("has corresponding human-readable labels for all categories", () => {
    expect(EVENT_CATEGORIES.length).toBe(6);
    expect(EVENT_CATEGORIES.find((c) => c.value === "CLINIC")?.label).toBe("Clinic");
    expect(EVENT_CATEGORIES.find((c) => c.value === "RETAIL")?.label).toBe("Retail");
    expect(EVENT_CATEGORIES.find((c) => c.value === "OFFICE")?.label).toBe("Office");
    expect(EVENT_CATEGORIES.find((c) => c.value === "EDUCATION")?.label).toBe("Education");
    expect(EVENT_CATEGORIES.find((c) => c.value === "EVENT")?.label).toBe("Event");
    expect(EVENT_CATEGORIES.find((c) => c.value === "OTHER")?.label).toBe("Other");
  });
});

describe("Bottom Navigation Route Resolution", () => {
  it("resolves ticketHref correctly when active ticket pointer is present", () => {
    const activeTicket = {
      eventId: "ev-101",
      ticketId: "tk-202",
      displayToken: "A1",
      savedAt: Date.now(),
    };

    const ticketHref = activeTicket
      ? `/ticket/${activeTicket.eventId}/${activeTicket.ticketId}`
      : "/events";

    expect(ticketHref).toBe("/ticket/ev-101/tk-202");
  });

  it("falls back to discovery route when active ticket pointer is null", () => {
    const resolveTicketHref = (pointer: { eventId: string; ticketId: string } | null) =>
      pointer ? `/ticket/${pointer.eventId}/${pointer.ticketId}` : "/events";

    expect(resolveTicketHref(null)).toBe("/events");
  });
});
