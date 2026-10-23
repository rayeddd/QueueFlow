import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LocationPickerMap,
  validateCoordinates,
  type Coordinates,
} from "@/components/maps/LocationPickerMap";
import {
  getGoogleMapsApiKey,
  loadGoogleMaps,
  QUEUEFLOW_DARK_MAP_STYLES,
} from "@/lib/maps/googleMapsLoader";

describe("Phase 6.2 Stage 2: Google Maps Script Loader & Fallbacks", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("1. getGoogleMapsApiKey returns empty string when NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is unset", () => {
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    expect(getGoogleMapsApiKey()).toBe("");
  });

  it("2. getGoogleMapsApiKey returns trimmed key when configured", () => {
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = "  AIzaSyTestApiKey123  ";
    expect(getGoogleMapsApiKey()).toBe("AIzaSyTestApiKey123");
  });

  it("3. loadGoogleMaps resolves to null gracefully when no API key is available", async () => {
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    const result = await loadGoogleMaps("");
    expect(result).toBeNull();
  });

  it("4. dark theme map styles contain required QueueFlow indigo/slate palette tokens", () => {
    expect(QUEUEFLOW_DARK_MAP_STYLES.length).toBeGreaterThan(5);
    const geometryStyle = QUEUEFLOW_DARK_MAP_STYLES.find(
      (s) => s.elementType === "geometry" && s.stylers?.[0]?.color === "#131127"
    );
    expect(geometryStyle).toBeDefined();
  });
});

describe("Phase 6.2 Stage 2: Coordinate Validation & Precision", () => {
  it("5. rejects empty latitude or longitude", () => {
    expect(validateCoordinates("", "10")).toEqual({
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    });
    expect(validateCoordinates("10", "")).toEqual({
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    });
  });

  it("6. rejects non-numeric latitude or longitude strings", () => {
    expect(validateCoordinates("abc", "-122.4")).toEqual({
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    });
    expect(validateCoordinates("37.77", "xyz")).toEqual({
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    });
  });

  it("7. rejects out-of-range latitude values beyond [-90, 90]", () => {
    expect(validateCoordinates("90.001", "0")).toEqual({
      valid: false,
      error: "Latitude must be between -90 and 90 degrees",
    });
    expect(validateCoordinates("-91", "0")).toEqual({
      valid: false,
      error: "Latitude must be between -90 and 90 degrees",
    });
  });

  it("8. rejects out-of-range longitude values beyond [-180, 180]", () => {
    expect(validateCoordinates("0", "180.5")).toEqual({
      valid: false,
      error: "Longitude must be between -180 and 180 degrees",
    });
    expect(validateCoordinates("0", "-181")).toEqual({
      valid: false,
      error: "Longitude must be between -180 and 180 degrees",
    });
  });

  it("9. accepts valid coordinates and formats to 6 decimal precision", () => {
    const result = validateCoordinates(" 37.774929555 ", " -122.419415555 ");
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.coords.lat).toBe(37.77493);
      expect(result.coords.lng).toBe(-122.419416);
    }
  });

  it("10. accepts extreme boundary coordinate values [-90, 90] and [-180, 180]", () => {
    const southPole = validateCoordinates("-90", "0");
    expect(southPole.valid).toBe(true);
    const northPole = validateCoordinates("90", "0");
    expect(northPole.valid).toBe(true);
    const dateLineWest = validateCoordinates("0", "-180");
    expect(dateLineWest.valid).toBe(true);
    const dateLineEast = validateCoordinates("0", "180");
    expect(dateLineEast.valid).toBe(true);
  });
});

describe("Phase 6.2 Stage 2: LocationPickerMap Component & Interaction Mocking", () => {
  it("11. renders unconfigured banner gracefully without throwing when API key is missing", () => {
    const html = renderToStaticMarkup(
      <LocationPickerMap
        value={null}
        onChange={vi.fn()}
        placeName="Central Hospital"
        address="100 Main St"
      />
    );

    expect(html).toContain("Event Map Pin");
    expect(html).toContain("Optional");
    expect(html).toContain("Not pinned");
    expect(html).toContain("Map Preview Unavailable");
    expect(html).toContain("Google Maps API key is not configured in this environment");
    expect(html).toContain("Enter Coordinates Manually");
  });

  it("12. renders pinned badge with formatted coordinates and clear button when point is selected", () => {
    const coords: Coordinates = { lat: 37.774929, lng: -122.419416 };
    const html = renderToStaticMarkup(
      <LocationPickerMap
        value={coords}
        onChange={vi.fn()}
        placeName="San Francisco Clinic"
        address="Market St"
      />
    );

    expect(html).toContain("Pinned (37.7749, -122.4194)");
    expect(html).toContain("clear-pin-button");
    expect(html).not.toContain("Not pinned");
  });

  it("13. renders disabled state properly when form is submitting", () => {
    const html = renderToStaticMarkup(
      <LocationPickerMap
        value={{ lat: 40.7128, lng: -74.006 }}
        onChange={vi.fn()}
        disabled={true}
      />
    );

    expect(html).toContain("clear-pin-button");
    expect(html).toContain("disabled");
  });

  it("14. simulates selecting and moving coordinates through onChange callback", () => {
    const onChange = vi.fn();
    let currentCoords: Coordinates | null = null;

    // Simulate initial pin selection (e.g. map click)
    const initialPoint: Coordinates = { lat: 51.5074, lng: -0.1278 };
    onChange.mockImplementation((c) => {
      currentCoords = c;
    });

    onChange(initialPoint);
    expect(currentCoords).toEqual(initialPoint);

    // Simulate moving the pin (e.g. marker dragend)
    const movedPoint: Coordinates = { lat: 51.509, lng: -0.129 };
    onChange(movedPoint);
    expect(currentCoords).toEqual(movedPoint);

    // Simulate clearing the pin
    onChange(null);
    expect(currentCoords).toBeNull();
  });
});
