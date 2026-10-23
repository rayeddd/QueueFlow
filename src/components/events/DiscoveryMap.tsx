"use client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import Link from "next/link";
import {
  MapPin,
  MapPinOff,
  Users,
  Calendar,
  X,
  AlertCircle,
  Loader2,
  List,
  ChevronRight,
  User,
  Info,
} from "lucide-react";
import type { EventData } from "@/components/events/EventCard";
import {
  loadGoogleMaps,
  getGoogleMapsApiKey,
  QUEUEFLOW_DARK_MAP_STYLES,
  createMarkerSvg,
  type GoogleMapInstance,
  type GoogleMarkerInstance,
} from "@/lib/maps/googleMapsLoader";

export interface DiscoveryMapProps {
  events: EventData[];
  onSwitchToList: () => void;
  className?: string;
}

/**
 * Type guard: validates that an event has valid finite numeric geographic coordinates.
 */
export function isCoordinateEvent(
  event: EventData
): event is EventData & {
  location: { lat: number; lng: number; placeName?: string; address?: string };
} {
  return (
    event.location != null &&
    typeof event.location.lat === "number" &&
    typeof event.location.lng === "number" &&
    !Number.isNaN(event.location.lat) &&
    !Number.isNaN(event.location.lng) &&
    event.location.lat >= -90 &&
    event.location.lat <= 90 &&
    event.location.lng >= -180 &&
    event.location.lng <= 180
  );
}

export function DiscoveryMap({
  events,
  onSwitchToList,
  className = "",
}: DiscoveryMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markersRef = useRef<Map<string, GoogleMarkerInstance>>(new Map());

  const [mapStatus, setMapStatus] = useState<
    "loading" | "ready" | "unconfigured" | "error"
  >(() => (getGoogleMapsApiKey() ? "loading" : "unconfigured"));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Selected event for mobile drawer / desktop preview card
  const [selectedEvent, setSelectedEvent] = useState<EventData | null>(null);

  // Filter events to only those with valid coordinates
  const coordinateEvents = useMemo(
    () => events.filter(isCoordinateEvent),
    [events]
  );
  const missingCoordsCount = events.length - coordinateEvents.length;

  // Active selected event is null if currently selected event was filtered out
  const activeSelectedEvent =
    selectedEvent && events.some((e) => e.id === selectedEvent.id)
      ? selectedEvent
      : null;

  // 1. Initialize Google Map instance once on mount
  useEffect(() => {
    let isCancelled = false;

    const apiKey = getGoogleMapsApiKey();
    if (!apiKey) {
      return;
    }

    loadGoogleMaps(apiKey)
      .then((maps) => {
        if (isCancelled || !maps || !containerRef.current) return;

        // Default neutral overview center
        const initialCenter = { lat: 20, lng: 0 };

        const map = new maps.Map(containerRef.current, {
          center: initialCenter,
          zoom: 2,
          styles: QUEUEFLOW_DARK_MAP_STYLES,
          disableDefaultUI: false,
          zoomControl: true,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          gestureHandling: "cooperative",
        });

        mapInstanceRef.current = map;
        setMapStatus("ready");
      })
      .catch((err) => {
        if (!isCancelled) {
          console.error("Failed to load Google Maps for discovery:", err);
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Google Maps SDK could not be loaded"
          );
          setMapStatus("error");
        }
      });

    const markers = markersRef.current;
    return () => {
      isCancelled = true;
      markers.forEach((marker) => marker.setMap(null));
      markers.clear();
      mapInstanceRef.current = null;
    };
  }, []);

  // 2. Synchronize markers when coordinateEvents updates and map is ready
  useEffect(() => {
    const map = mapInstanceRef.current;
    const maps = window.google?.maps;
    if (mapStatus !== "ready" || !map || !maps) return;

    const currentEventIds = new Set(coordinateEvents.map((e) => e.id));

    // Remove obsolete markers
    markersRef.current.forEach((marker, id) => {
      if (!currentEventIds.has(id)) {
        marker.setMap(null);
        markersRef.current.delete(id);
      }
    });

    // Add or update markers
    coordinateEvents.forEach((event) => {
      if (!markersRef.current.has(event.id)) {
        const isAppointment =
          Array.isArray(event.supportedModes) &&
          event.supportedModes.includes("APPOINTMENT") &&
          !event.supportedModes.includes("LIVE_QUEUE");

        const position = new maps.LatLng(
          event.location.lat,
          event.location.lng
        );

        const marker = new maps.Marker({
          position,
          map,
          title: event.title,
          icon: createMarkerSvg(isAppointment ? "APPOINTMENT" : "LIVE_QUEUE"),
        });

        marker.addListener("click", () => {
          setSelectedEvent(event);
        });

        markersRef.current.set(event.id, marker);
      }
    });

    // Fit map bounds to show all markers
    if (coordinateEvents.length > 0 && maps.LatLngBounds) {
      const bounds = new maps.LatLngBounds();
      coordinateEvents.forEach((ev) => {
        bounds.extend({ lat: ev.location.lat, lng: ev.location.lng });
      });
      map.fitBounds(bounds);

      if (coordinateEvents.length === 1) {
        if ((map.getZoom() ?? 0) > 15) {
          map.setZoom(14);
        }
      }
    }
  }, [mapStatus, coordinateEvents]);

  // Derived selected event properties
  const isSelectedAppointment =
    activeSelectedEvent &&
    Array.isArray(activeSelectedEvent.supportedModes) &&
    activeSelectedEvent.supportedModes.includes("APPOINTMENT") &&
    !activeSelectedEvent.supportedModes.includes("LIVE_QUEUE");

  const primaryActionHref = activeSelectedEvent
    ? isSelectedAppointment
      ? `/events/${activeSelectedEvent.id}`
      : `/join/${activeSelectedEvent.id}`
    : "#";

  const actionLabel = isSelectedAppointment
    ? "Book Appointment"
    : "Join Queue";

  return (
    <div
      data-testid="discovery-map-container"
      className={`relative w-full rounded-3xl overflow-hidden border border-white/10 bg-[#0B0A1A] ${className}`}
      style={{ minHeight: "560px" }}
    >
      {/* State 1: Loading Map SDK */}
      {mapStatus === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0B0A1A] text-slate-400 z-10">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
          <p className="text-sm font-medium">Loading QueueFlow Map...</p>
        </div>
      )}

      {/* State 2: Unconfigured Google Maps Fallback */}
      {mapStatus === "unconfigured" && (
        <div
          data-testid="discovery-map-unconfigured"
          className="absolute inset-0 p-8 flex flex-col items-center justify-center text-center gap-4 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20 z-10"
        >
          <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
            <MapPinOff className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white mb-1">
              Map View Unavailable
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              Google Maps is not configured in this environment. You can explore
              all events in the standard List View.
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchToList}
            data-testid="map-fallback-switch-to-list"
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white transition-all shadow-md flex items-center gap-2"
          >
            <List className="w-4 h-4" />
            <span>Switch to List View</span>
          </button>
        </div>
      )}

      {/* State 3: SDK Error Fallback */}
      {mapStatus === "error" && (
        <div
          data-testid="discovery-map-error"
          className="absolute inset-0 p-8 flex flex-col items-center justify-center text-center gap-4 bg-rose-950/15 z-10"
        >
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-base font-bold text-rose-300 mb-1">
              Unable to Load Google Maps
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              {errorMessage ||
                "The mapping service could not be contacted. You can continue exploring in List View."}
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchToList}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white transition-all flex items-center gap-2"
          >
            <List className="w-4 h-4" />
            <span>Return to List View</span>
          </button>
        </div>
      )}

      {/* Map Canvas */}
      <div
        ref={containerRef}
        data-testid="discovery-map-canvas"
        className="w-full h-full min-h-[560px]"
      />

      {/* Map Header Status Overlays (Coordinates count & missing locations note) */}
      {mapStatus === "ready" && (
        <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
          {/* Active markers badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B0A1A]/85 backdrop-blur-md border border-white/10 text-xs text-slate-200 pointer-events-auto shadow-md">
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {coordinateEvents.length}{" "}
              {coordinateEvents.length === 1 ? "venue on map" : "venues on map"}
            </span>
          </div>

          {/* Missing coordinates note (non-alarming, gentle UX indicator) */}
          {missingCoordsCount > 0 && (
            <div
              data-testid="missing-coordinates-notice"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#131127]/90 backdrop-blur-md border border-white/10 text-[11px] text-slate-400 pointer-events-auto shadow-md"
            >
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Some events don&apos;t have map locations yet.</span>
              <button
                type="button"
                onClick={onSwitchToList}
                className="ml-1 text-cyan-400 hover:text-cyan-300 font-semibold underline underline-offset-2"
              >
                View list
              </button>
            </div>
          )}
        </div>
      )}

      {/* Empty State when no coordinate events match current filters */}
      {mapStatus === "ready" && coordinateEvents.length === 0 && (
        <div
          data-testid="discovery-map-empty-state"
          className="absolute inset-x-4 top-20 max-w-md mx-auto p-5 rounded-2xl bg-[#131127]/90 backdrop-blur-md border border-white/10 text-center shadow-xl z-10"
        >
          <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-2 text-slate-400">
            <MapPinOff className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white mb-1">
            No events with map locations found
          </p>
          <p className="text-xs text-slate-400 mb-3">
            {events.length > 0
              ? `${events.length} event(s) match your filters but do not have pinned venue coordinates.`
              : "No events match your current filter criteria."}
          </p>
          <button
            type="button"
            onClick={onSwitchToList}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 text-white transition-colors"
          >
            Switch to List View
          </button>
        </div>
      )}

      {/* Selected Marker Preview Drawer (Bottom sheet on mobile, bottom card on desktop) */}
      {activeSelectedEvent && (
        <div
          data-testid="marker-event-preview"
          role="region"
          aria-label={`Event preview for ${activeSelectedEvent.title}`}
          className="absolute bottom-4 left-4 right-4 sm:left-6 sm:right-auto sm:w-96 rounded-2xl sm:rounded-3xl bg-[#131127]/95 backdrop-blur-xl border border-white/15 p-4 sm:p-5 shadow-2xl z-20 animate-in slide-in-from-bottom duration-200"
        >
          {/* Header with Mode & Close Button */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/60 text-cyan-300 border border-white/10 uppercase tracking-wider">
                {activeSelectedEvent.category || "General"}
              </span>

              {isSelectedAppointment ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600/90 text-indigo-50 border border-indigo-400/30 uppercase tracking-wider flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-indigo-200" />
                  <span>Appointment</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 uppercase tracking-wider flex items-center gap-1">
                  <Users className="w-3 h-3 text-cyan-950" />
                  <span>Live Queue</span>
                </span>
              )}
            </div>

            <button
              type="button"
              data-testid="close-preview-button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Close event preview"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Title */}
          <h3 className="text-base sm:text-lg font-bold text-white mb-1 line-clamp-1">
            {activeSelectedEvent.title}
          </h3>

          {/* Host */}
          <p className="text-xs text-slate-400 flex items-center gap-1.5 mb-2 truncate">
            <User className="w-3 h-3 text-slate-500 shrink-0" />
            <span>Hosted by {activeSelectedEvent.hostDisplayName}</span>
          </p>

          {/* Venue Location */}
          {activeSelectedEvent.location?.placeName && (
            <p className="text-xs text-slate-300 flex items-center gap-1.5 mb-2.5 truncate">
              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>
                {activeSelectedEvent.location.placeName}
                {activeSelectedEvent.location.address
                  ? ` · ${activeSelectedEvent.location.address}`
                  : ""}
              </span>
            </p>
          )}

          {/* Action CTA Button */}
          <Link
            href={primaryActionHref}
            data-testid="marker-preview-cta"
            className={`w-full min-h-[42px] py-2 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.98] ${
              isSelectedAppointment
                ? "bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-indigo-950/30"
                : "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-cyan-950/30"
            }`}
          >
            {isSelectedAppointment ? (
              <Calendar className="w-4 h-4 text-white" />
            ) : (
              <Users className="w-4 h-4 text-white" />
            )}
            <span>{actionLabel}</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
