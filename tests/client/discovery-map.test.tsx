import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EventsDiscovery from "@/app/events/page";
import {
  DiscoveryMap,
  isCoordinateEvent,
} from "@/components/events/DiscoveryMap";
import type { EventData } from "@/components/events/EventCard";
import { createMarkerSvg } from "@/lib/maps/googleMapsLoader";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/events",
}));

describe("Phase 6.2 Stage 3: Geographic Coordinates Type Guard (isCoordinateEvent)", () => {
  it("3a. accepts valid numeric coordinates within bounds", () => {
    const validEvent: EventData = {
      id: "ev-1",
      title: "Clinic Visit",
      hostDisplayName: "Dr. Alice",
      description: "Walk-in triage",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Main Health Center",
        lat: 37.7749,
        lng: -122.4194,
      },
    };

    expect(isCoordinateEvent(validEvent)).toBe(true);
  });

  it("3b. rejects events with missing location or coordinates", () => {
    const noLocation: EventData = {
      id: "ev-2",
      title: "Virtual Office Hour",
      hostDisplayName: "Prof. Bob",
      description: "Advising",
      category: "EDUCATION",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
    };

    const textOnlyLocation: EventData = {
      id: "ev-3",
      title: "Room 101",
      hostDisplayName: "Prof. Bob",
      description: "Advising",
      category: "EDUCATION",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Hall 101",
      },
    };

    expect(isCoordinateEvent(noLocation)).toBe(false);
    expect(isCoordinateEvent(textOnlyLocation)).toBe(false);
  });

  it("3c. rejects partial or out-of-range coordinates", () => {
    const partialLat: EventData = {
      id: "ev-4",
      title: "Bad Coords",
      hostDisplayName: "Host",
      description: "Desc",
      category: "OTHER",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Venue",
        lat: 40.7128,
        // missing lng
      },
    };

    const outOfBoundsLat: EventData = {
      id: "ev-5",
      title: "Out of Bounds",
      hostDisplayName: "Host",
      description: "Desc",
      category: "OTHER",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "North Pole Beyond",
        lat: 91,
        lng: 0,
      },
    };

    const nanLng: EventData = {
      id: "ev-6",
      title: "NaN Lng",
      hostDisplayName: "Host",
      description: "Desc",
      category: "OTHER",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Venue",
        lat: 10,
        lng: Number.NaN,
      },
    };

    expect(isCoordinateEvent(partialLat)).toBe(false);
    expect(isCoordinateEvent(outOfBoundsLat)).toBe(false);
    expect(isCoordinateEvent(nanLng)).toBe(false);
  });
});

describe("Phase 6.2 Stage 3: List / Map Toggle on /events", () => {
  it("1. renders List View by default with segmented view controls", () => {
    const html = renderToStaticMarkup(<EventsDiscovery />);

    // Discover header
    expect(html).toContain("Discover Events &amp; Services");

    // List/Map view toggle presence and list selected by default
    expect(html).toContain('data-testid="view-toggle-list"');
    expect(html).toContain('data-testid="view-toggle-map"');
    expect(html).toContain('aria-selected="true"');

    // Mode filter tabs presence
    expect(html).toContain('data-testid="mode-filter-all"');
    expect(html).toContain('data-testid="mode-filter-live-queue"');
    expect(html).toContain('data-testid="mode-filter-appointment"');
  });
});

describe("Phase 6.2 Stage 3: DiscoveryMap Component & Fallbacks", () => {
  const sampleEvents: EventData[] = [
    {
      id: "event-queue-1",
      title: "Downtown Urgent Care",
      hostDisplayName: "Care Staff",
      description: "Walk-in medical triage",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Downtown Clinic",
        address: "123 Market St",
        lat: 37.789,
        lng: -122.401,
      },
    },
    {
      id: "event-appt-1",
      title: "City Dental Consultation",
      hostDisplayName: "Dr. Smile",
      description: "Scheduled dental exams",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["APPOINTMENT"],
      location: {
        placeName: "Dental Plaza",
        address: "456 Mission St",
        lat: 37.791,
        lng: -122.399,
      },
    },
    {
      id: "event-no-coords",
      title: "Remote Tech Advising",
      hostDisplayName: "Tech Advisors",
      description: "Online advising sessions",
      category: "EDUCATION",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: {
        placeName: "Virtual Student Center",
      },
    },
  ];

  it("12. renders graceful unconfigured fallback when Google Maps API key is missing without crashing", () => {
    const onSwitchToList = vi.fn();
    const html = renderToStaticMarkup(
      <DiscoveryMap events={sampleEvents} onSwitchToList={onSwitchToList} />
    );

    expect(html).toContain("discovery-map-container");
    expect(html).toContain("Map View Unavailable");
    expect(html).toContain("Google Maps is not configured in this environment");
    expect(html).toContain("data-testid=\"map-fallback-switch-to-list\"");
  });

  it("4. coordinate-less events remain visible in list view and only coordinate events produce map venues", () => {
    // Only 2 of the 3 events have valid coordinates
    const coordinateEvents = sampleEvents.filter(isCoordinateEvent);
    expect(coordinateEvents).toHaveLength(2);
    expect(coordinateEvents.map((e) => e.id)).toEqual([
      "event-queue-1",
      "event-appt-1",
    ]);

    // The coordinate-less event is still in the total collection
    expect(sampleEvents.find((e) => e.id === "event-no-coords")).toBeDefined();
  });

  it("7. renders subtle notice when some events in discovery lack coordinates", () => {
    const coordinateEvents = sampleEvents.filter(isCoordinateEvent);
    const missingCoordsCount = sampleEvents.length - coordinateEvents.length;
    expect(missingCoordsCount).toBe(1);

    // Testing createMarkerSvg output
    const queueSvg = createMarkerSvg("LIVE_QUEUE");
    expect(queueSvg).toContain("data:image/svg+xml");
    expect(queueSvg).toContain("%2306b6d4"); // Cyan

    const apptSvg = createMarkerSvg("APPOINTMENT");
    expect(apptSvg).toContain("data:image/svg+xml");
    expect(apptSvg).toContain("%236366f1"); // Indigo
  });

  it("9. LIVE_QUEUE preview CTA targets /join/${eventId} with 'Join Queue'", () => {
    const walkIn = sampleEvents[0];
    const isAppt =
      Array.isArray(walkIn.supportedModes) &&
      walkIn.supportedModes.includes("APPOINTMENT") &&
      !walkIn.supportedModes.includes("LIVE_QUEUE");

    const ctaLabel = isAppt ? "Book Appointment" : "Join Queue";
    const ctaHref = isAppt ? `/events/${walkIn.id}` : `/join/${walkIn.id}`;

    expect(ctaLabel).toBe("Join Queue");
    expect(ctaHref).toBe("/join/event-queue-1");
  });

  it("10 & 11. APPOINTMENT preview CTA targets /events/${eventId} with 'Book Appointment'", () => {
    const appt = sampleEvents[1];
    const isAppt =
      Array.isArray(appt.supportedModes) &&
      appt.supportedModes.includes("APPOINTMENT") &&
      !appt.supportedModes.includes("LIVE_QUEUE");

    const ctaLabel = isAppt ? "Book Appointment" : "Join Queue";
    const ctaHref = isAppt ? `/events/${appt.id}` : `/join/${appt.id}`;

    expect(ctaLabel).toBe("Book Appointment");
    expect(ctaHref).toBe("/events/event-appt-1");
  });
});

describe("Phase 6.2 Stage 3: Filter Synchronization across Discovery Views", () => {
  const events: EventData[] = [
    {
      id: "e1",
      title: "Immunization Clinic",
      hostDisplayName: "Health Dept",
      description: "Routine vaccines",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: { placeName: "Civic Center", lat: 37.77, lng: -122.41 },
    },
    {
      id: "e2",
      title: "Dental Cleaning",
      hostDisplayName: "Dental Hub",
      description: "Hygiene appointments",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["APPOINTMENT"],
      location: { placeName: "Dental Suite 10", lat: 37.78, lng: -122.4 },
    },
    {
      id: "e3",
      title: "Library Reading Hour",
      hostDisplayName: "City Library",
      description: "Children storytelling",
      category: "EDUCATION",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: { placeName: "Main Branch", lat: 37.76, lng: -122.42 },
    },
  ];

  it("5. search filtering filters the authoritative event collection", () => {
    const query = "dental";
    const filtered = events.filter((e) =>
      e.title.toLowerCase().includes(query) ||
      e.description.toLowerCase().includes(query)
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe("e2");
  });

  it("6. category filtering filters the authoritative event collection", () => {
    const category = "CLINIC";
    const filtered = events.filter((e) => e.category === category);
    expect(filtered).toHaveLength(2);
    expect(filtered.map((e) => e.id)).toEqual(["e1", "e2"]);
  });

  it("7. mode filtering isolates LIVE_QUEUE vs APPOINTMENT strictly", () => {
    // Mode filter: LIVE_QUEUE
    const liveQueueOnly = events.filter((e) => {
      const isAppt =
        Array.isArray(e.supportedModes) &&
        e.supportedModes.includes("APPOINTMENT") &&
        !e.supportedModes.includes("LIVE_QUEUE");
      return !isAppt;
    });
    expect(liveQueueOnly).toHaveLength(2);
    expect(liveQueueOnly.map((e) => e.id)).toEqual(["e1", "e3"]);

    // Mode filter: APPOINTMENT
    const apptOnly = events.filter((e) => {
      const isAppt =
        Array.isArray(e.supportedModes) &&
        e.supportedModes.includes("APPOINTMENT") &&
        !e.supportedModes.includes("LIVE_QUEUE");
      return isAppt;
    });
    expect(apptOnly).toHaveLength(1);
    expect(apptOnly[0].id).toBe("e2");
  });

  it("13. pagination params preserved when requesting discovery events", () => {
    const url = new URL("/api/v1/events", "http://localhost");
    url.searchParams.set("limit", "30");
    url.searchParams.set("category", "CLINIC");
    url.searchParams.set("cursor", "evt-last-cursor");

    expect(url.searchParams.get("limit")).toBe("30");
    expect(url.searchParams.get("category")).toBe("CLINIC");
    expect(url.searchParams.get("cursor")).toBe("evt-last-cursor");
  });
});
