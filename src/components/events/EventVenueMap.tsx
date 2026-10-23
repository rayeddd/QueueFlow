"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  MapPin,
  MapPinOff,
  Navigation,
  ExternalLink,
  AlertCircle,
  Loader2,
} from "lucide-react";
import {
  loadGoogleMaps,
  getGoogleMapsApiKey,
  QUEUEFLOW_DARK_MAP_STYLES,
  type GoogleMapInstance,
  type GoogleMarkerInstance,
} from "@/lib/maps/googleMapsLoader";

export interface EventVenueLocation {
  placeName?: string;
  address?: string;
  lat?: number;
  lng?: number;
}

export interface EventVenueMapProps {
  location?: EventVenueLocation | null;
  className?: string;
}

/**
 * Validates that a location has finite, in-range geographic coordinates.
 * Latitude must be in [-90, 90], Longitude must be in [-180, 180].
 */
export function hasValidCoordinates(
  location?: EventVenueLocation | null
): location is EventVenueLocation & { lat: number; lng: number } {
  if (!location) return false;
  const { lat, lng } = location;
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Generates an external Google Maps directions URL targeting the authoritative venue coordinates.
 * Does not embed API keys or request browser user location.
 * Returns null if coordinates are invalid or out of bounds.
 */
export function buildGoogleMapsDirectionsUrl(
  lat?: unknown,
  lng?: unknown
): string | null {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function EventVenueMap({
  location,
  className = "",
}: EventVenueMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markerInstanceRef = useRef<GoogleMarkerInstance | null>(null);

  const hasCoords = hasValidCoordinates(location);

  const [mapStatus, setMapStatus] = useState<
    "loading" | "ready" | "unconfigured" | "error"
  >(() => (getGoogleMapsApiKey() ? "loading" : "unconfigured"));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize Google Map canvas when valid coordinates exist
  useEffect(() => {
    if (!hasCoords) return;

    let isCancelled = false;
    const apiKey = getGoogleMapsApiKey();
    if (!apiKey) {
      return;
    }

    loadGoogleMaps(apiKey)
      .then((maps) => {
        if (isCancelled || !maps || !containerRef.current) return;

        const center = { lat: location.lat, lng: location.lng };

        const map = new maps.Map(containerRef.current, {
          center,
          zoom: 15,
          styles: QUEUEFLOW_DARK_MAP_STYLES,
          disableDefaultUI: false,
          zoomControl: true,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          gestureHandling: "cooperative",
        });

        const marker = new maps.Marker({
          position: center,
          map,
          title: location.placeName || "Venue Location",
          animation: maps.Animation?.DROP,
        });

        mapInstanceRef.current = map;
        markerInstanceRef.current = marker;
        setMapStatus("ready");
      })
      .catch((err) => {
        if (!isCancelled) {
          console.error("Failed to load Google Maps for venue:", err);
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Google Maps could not be loaded"
          );
          setMapStatus("error");
        }
      });

    return () => {
      isCancelled = true;
      if (markerInstanceRef.current) {
        markerInstanceRef.current.setMap(null);
        markerInstanceRef.current = null;
      }
      mapInstanceRef.current = null;
    };
  }, [hasCoords, location?.lat, location?.lng, location?.placeName]);

  // If no location data is present whatsoever, omit section
  if (!location || (!location.placeName && !location.address && !hasCoords)) {
    return null;
  }

  const directionsUrl = hasCoords
    ? buildGoogleMapsDirectionsUrl(location.lat, location.lng)
    : null;

  return (
    <section
      data-testid="event-venue-map-section"
      className={`space-y-3.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold text-white">Venue &amp; Location</h2>
        {directionsUrl && (
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="get-directions-button"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 transition-all shadow-sm active:scale-95"
            aria-label={`Get directions to ${location.placeName || "venue"}`}
          >
            <Navigation className="w-3.5 h-3.5 text-cyan-400" />
            <span>Get Directions</span>
            <ExternalLink className="w-3 h-3 text-cyan-400/70" />
          </a>
        )}
      </div>

      <div className="bg-[#131127]/60 border border-white/5 rounded-2xl overflow-hidden shadow-xl">
        {/* Venue Text Details Bar */}
        <div className="p-4 sm:p-5 flex items-start justify-between gap-4 border-b border-white/5">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm sm:text-base font-semibold text-white">
                {location.placeName || "Venue Location"}
              </p>
              {location.address && (
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5 leading-relaxed">
                  {location.address}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Map Display when coordinates exist */}
        {hasCoords ? (
          <div className="relative w-full h-56 sm:h-64 bg-[#0B0A1A]">
            {/* Loading SDK */}
            {mapStatus === "loading" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-slate-400 bg-[#0B0A1A] z-10">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                <p className="text-xs">Loading venue map...</p>
              </div>
            )}

            {/* Unconfigured API Key Fallback */}
            {mapStatus === "unconfigured" && (
              <div
                data-testid="venue-map-unconfigured"
                className="absolute inset-0 p-5 flex flex-col items-center justify-center text-center gap-2 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20 z-10"
              >
                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
                  <MapPinOff className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-slate-200">
                  Interactive Map Preview Unavailable
                </p>
                <p className="text-[11px] text-slate-400 max-w-sm">
                  Google Maps is not configured in this environment. You can still use the Get Directions link above.
                </p>
              </div>
            )}

            {/* SDK Error Fallback */}
            {mapStatus === "error" && (
              <div
                data-testid="venue-map-error"
                className="absolute inset-0 p-5 flex flex-col items-center justify-center text-center gap-2 bg-rose-950/15 z-10"
              >
                <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-rose-300">
                  Unable to Load Venue Map
                </p>
                <p className="text-[11px] text-slate-400 max-w-sm">
                  {errorMessage || "The map service could not be contacted."}
                </p>
              </div>
            )}

            {/* Google Maps Canvas */}
            <div
              ref={containerRef}
              data-testid="event-venue-map-canvas"
              className="w-full h-full"
            />
          </div>
        ) : (
          /* Graceful Text-Only Fallback for Coordinate-less Events */
          <div
            data-testid="text-only-venue-location"
            className="px-5 py-4 bg-[#0B0A1A]/40 border-t border-white/5 flex items-center gap-2 text-xs text-slate-500"
          >
            <MapPinOff className="w-3.5 h-3.5 shrink-0" />
            <span>Interactive map is unavailable for this venue.</span>
          </div>
        )}
      </div>
    </section>
  );
}
