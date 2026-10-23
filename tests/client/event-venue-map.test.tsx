import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EventVenueMap,
  hasValidCoordinates,
  buildGoogleMapsDirectionsUrl,
  type EventVenueLocation,
} from "@/components/events/EventVenueMap";

describe("Phase 6.2 Stage 4: Coordinate Validation (hasValidCoordinates)", () => {
  it("1. detects valid geographic coordinates within acceptable ranges", () => {
    const validLoc: EventVenueLocation = {
      placeName: "San Francisco General",
      address: "1001 Potrero Ave",
      lat: 37.7558,
      lng: -122.4045,
    };
    expect(hasValidCoordinates(validLoc)).toBe(true);
  });

  it("2. rejects invalid latitude (out of bounds, non-numeric, NaN, infinite)", () => {
    expect(hasValidCoordinates({ lat: 90.001, lng: 0 })).toBe(false);
    expect(hasValidCoordinates({ lat: -90.5, lng: 0 })).toBe(false);
    // @ts-expect-error testing invalid type
    expect(hasValidCoordinates({ lat: "37.7", lng: -122.4 })).toBe(false);
    expect(hasValidCoordinates({ lat: Number.NaN, lng: 0 })).toBe(false);
    expect(hasValidCoordinates({ lat: Number.POSITIVE_INFINITY, lng: 0 })).toBe(false);
  });

  it("3. rejects invalid longitude (out of bounds, non-numeric, NaN, infinite)", () => {
    expect(hasValidCoordinates({ lat: 0, lng: 180.001 })).toBe(false);
    expect(hasValidCoordinates({ lat: 0, lng: -180.5 })).toBe(false);
    // @ts-expect-error testing invalid type
    expect(hasValidCoordinates({ lat: 10, lng: "invalid" })).toBe(false);
    expect(hasValidCoordinates({ lat: 0, lng: Number.NaN })).toBe(false);
    expect(hasValidCoordinates({ lat: 0, lng: Number.NEGATIVE_INFINITY })).toBe(false);
  });

  it("4. rejects missing latitude", () => {
    expect(hasValidCoordinates({ lng: -122.4 })).toBe(false);
    expect(hasValidCoordinates({ lat: undefined, lng: -122.4 })).toBe(false);
  });

  it("5. rejects missing longitude", () => {
    expect(hasValidCoordinates({ lat: 37.7 })).toBe(false);
    expect(hasValidCoordinates({ lat: 37.7, lng: undefined })).toBe(false);
  });

  it("handles null or undefined location gracefully", () => {
    expect(hasValidCoordinates(null)).toBe(false);
    expect(hasValidCoordinates(undefined)).toBe(false);
    expect(hasValidCoordinates({})).toBe(false);
  });
});

describe("Phase 6.2 Stage 4: Directions URL Generation (buildGoogleMapsDirectionsUrl)", () => {
  it("6. generates authoritative destination coordinates URL without embedding keys or user location", () => {
    const url = buildGoogleMapsDirectionsUrl(37.774929, -122.419416);
    expect(url).toBe("https://www.google.com/maps/dir/?api=1&destination=37.774929,-122.419416");
    expect(url).not.toContain("key=");
    expect(url).not.toContain("origin=");
  });

  it("rejects invalid or missing coordinates for directions URL", () => {
    expect(buildGoogleMapsDirectionsUrl(undefined, -122.4)).toBeNull();
    expect(buildGoogleMapsDirectionsUrl(37.7, undefined)).toBeNull();
    expect(buildGoogleMapsDirectionsUrl(Number.NaN, -122.4)).toBeNull();
    expect(buildGoogleMapsDirectionsUrl(95, 0)).toBeNull();
    expect(buildGoogleMapsDirectionsUrl(0, 190)).toBeNull();
  });
});

describe("Phase 6.2 Stage 4: EventVenueMap Component Rendering & Fallbacks", () => {
  it("7. renders text-only location with unavailable indicator when event lacks coordinates", () => {
    const textOnlyLoc: EventVenueLocation = {
      placeName: "Civic Auditorium",
      address: "99 Grove Street",
      // lat and lng omitted
    };

    const html = renderToStaticMarkup(<EventVenueMap location={textOnlyLoc} />);

    expect(html).toContain("Venue &amp; Location");
    expect(html).toContain("Civic Auditorium");
    expect(html).toContain("99 Grove Street");
    expect(html).toContain("data-testid=\"text-only-venue-location\"");
    expect(html).toContain("Interactive map is unavailable for this venue.");
    // Directions link MUST NOT be present for coordinate-less events
    expect(html).not.toContain("data-testid=\"get-directions-button\"");
    expect(html).not.toContain("data-testid=\"event-venue-map-canvas\"");
  });

  it("8 & 9. renders map container and exposes Get Directions action when valid coordinates exist", () => {
    const coordLoc: EventVenueLocation = {
      placeName: "Mission Health Center",
      address: "2400 Mission St, San Francisco, CA",
      lat: 37.7588,
      lng: -122.4191,
    };

    const html = renderToStaticMarkup(<EventVenueMap location={coordLoc} />);

    expect(html).toContain("Venue &amp; Location");
    expect(html).toContain("Mission Health Center");
    expect(html).toContain("2400 Mission St, San Francisco, CA");
    expect(html).toContain("data-testid=\"get-directions-button\"");
    expect(html).toContain("https://www.google.com/maps/dir/?api=1&amp;destination=37.7588,-122.4191");
    expect(html).toContain("data-testid=\"event-venue-map-canvas\"");
    expect(html).not.toContain("data-testid=\"text-only-venue-location\"");
  });

  it("10. handles missing Google Maps API key gracefully without crashing", () => {
    // Unconfigured environment renders fallback overlay while preserving venue and directions action
    const coordLoc: EventVenueLocation = {
      placeName: "Clinic 404",
      lat: 40.7128,
      lng: -74.006,
    };

    const html = renderToStaticMarkup(<EventVenueMap location={coordLoc} />);

    expect(html).toContain("data-testid=\"venue-map-unconfigured\"");
    expect(html).toContain("Interactive Map Preview Unavailable");
    expect(html).toContain("data-testid=\"get-directions-button\"");
  });

  it("11. returns null cleanly when location object has no placeName, address, or coordinates", () => {
    const emptyHtml = renderToStaticMarkup(<EventVenueMap location={null} />);
    expect(emptyHtml).toBe("");

    const blankObjHtml = renderToStaticMarkup(<EventVenueMap location={{}} />);
    expect(blankObjHtml).toBe("");
  });

  it("12. supports both LIVE_QUEUE and APPOINTMENT event modes as supporting venue information", () => {
    // Both event modes pass the standard Event.location object into EventVenueMap
    const liveQueueVenue: EventVenueLocation = {
      placeName: "Walk-in Triage Center",
      address: "500 Howard St",
      lat: 37.788,
      lng: -122.398,
    };

    const apptVenue: EventVenueLocation = {
      placeName: "Dr. Office Suite 200",
      address: "700 Montgomery St",
      lat: 37.795,
      lng: -122.403,
    };

    const liveHtml = renderToStaticMarkup(<EventVenueMap location={liveQueueVenue} />);
    expect(liveHtml).toContain("Walk-in Triage Center");
    expect(liveHtml).toContain("data-testid=\"get-directions-button\"");

    const apptHtml = renderToStaticMarkup(<EventVenueMap location={apptVenue} />);
    expect(apptHtml).toContain("Dr. Office Suite 200");
    expect(apptHtml).toContain("data-testid=\"get-directions-button\"");
  });
});
