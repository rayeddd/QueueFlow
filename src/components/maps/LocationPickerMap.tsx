"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  MapPin,
  MapPinOff,
  Navigation,
  X,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
  Loader2,
} from "lucide-react";
import {
  loadGoogleMaps,
  getGoogleMapsApiKey,
  QUEUEFLOW_DARK_MAP_STYLES,
  type GoogleMapInstance,
  type GoogleMarkerInstance,
  type GoogleMapMouseEvent,
} from "@/lib/maps/googleMapsLoader";

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface LocationPickerMapProps {
  value: Coordinates | null;
  onChange: (coords: Coordinates | null) => void;
  placeName?: string;
  address?: string;
  disabled?: boolean;
}

/**
 * Validates manual latitude and longitude inputs and returns parsed Coordinates or error.
 */
export function validateCoordinates(
  latStr: string,
  lngStr: string
): { valid: true; coords: Coordinates } | { valid: false; error: string } {
  const latTrim = latStr.trim();
  const lngTrim = lngStr.trim();

  if (latTrim === "" || lngTrim === "") {
    return {
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    };
  }

  const latNum = Number(latTrim);
  const lngNum = Number(lngTrim);

  if (Number.isNaN(latNum) || Number.isNaN(lngNum)) {
    return {
      valid: false,
      error: "Please enter valid numeric latitude and longitude values",
    };
  }

  if (latNum < -90 || latNum > 90) {
    return {
      valid: false,
      error: "Latitude must be between -90 and 90 degrees",
    };
  }

  if (lngNum < -180 || lngNum > 180) {
    return {
      valid: false,
      error: "Longitude must be between -180 and 180 degrees",
    };
  }

  return {
    valid: true,
    coords: {
      lat: Number(latNum.toFixed(6)),
      lng: Number(lngNum.toFixed(6)),
    },
  };
}

export function LocationPickerMap({
  value,
  onChange,
  placeName,
  address,
  disabled = false,
}: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markerInstanceRef = useRef<GoogleMarkerInstance | null>(null);

  const disabledRef = useRef(disabled);
  const onChangeRef = useRef(onChange);
  const initialValueRef = useRef(value);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const [mapStatus, setMapStatus] = useState<
    "loading" | "ready" | "unconfigured" | "error"
  >(() => (getGoogleMapsApiKey() ? "loading" : "unconfigured"));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Manual coordinate input drawer state
  const [showManualInputs, setShowManualInputs] = useState(false);
  const [manualLat, setManualLat] = useState(value ? value.lat.toString() : "");
  const [manualLng, setManualLng] = useState(value ? value.lng.toString() : "");
  const [manualError, setManualError] = useState<string | null>(null);

  // Adjust state during render when value prop changes (official React pattern)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setManualLat(value ? value.lat.toString() : "");
    setManualLng(value ? value.lng.toString() : "");
    setManualError(null);
  }

  // Marker synchronization helper
  const updateMarkerOnMap = useCallback(
    (coords: Coordinates | null, panTo = true) => {
      const map = mapInstanceRef.current;
      const maps = window.google?.maps;
      if (!map || !maps) return;

      if (!coords) {
        if (markerInstanceRef.current) {
          markerInstanceRef.current.setMap(null);
          markerInstanceRef.current = null;
        }
        return;
      }

      const position = new maps.LatLng(coords.lat, coords.lng);

      if (markerInstanceRef.current) {
        markerInstanceRef.current.setPosition(position);
      } else {
        const marker = new maps.Marker({
          position,
          map,
          draggable: !disabled,
          title: placeName || "Selected Venue Location",
          animation: maps.Animation?.DROP,
        });

        marker.addListener("dragend", () => {
          const newPos = marker.getPosition();
          if (newPos) {
            const newCoords = {
              lat: Number(newPos.lat().toFixed(6)),
              lng: Number(newPos.lng().toFixed(6)),
            };
            onChangeRef.current(newCoords);
          }
        });

        markerInstanceRef.current = marker;
      }

      if (panTo) {
        map.panTo(position);
        if ((map.getZoom() ?? 0) < 12) {
          map.setZoom(14);
        }
      }
    },
    [disabled, placeName]
  );

  // Initialize Google Maps script and canvas once on mount
  useEffect(() => {
    let isCancelled = false;

    const apiKey = getGoogleMapsApiKey();
    if (!apiKey) {
      return;
    }

    loadGoogleMaps(apiKey)
      .then((maps) => {
        if (isCancelled || !maps || !containerRef.current) return;

        const initialCenter = initialValueRef.current
          ? { lat: initialValueRef.current.lat, lng: initialValueRef.current.lng }
          : { lat: 20, lng: 0 };
        const initialZoom = initialValueRef.current ? 14 : 2;

        const map = new maps.Map(containerRef.current, {
          center: initialCenter,
          zoom: initialZoom,
          styles: QUEUEFLOW_DARK_MAP_STYLES,
          disableDefaultUI: false,
          zoomControl: true,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          gestureHandling: "cooperative",
        });

        mapInstanceRef.current = map;

        // Map click listener to place/move pin
        map.addListener("click", (e: GoogleMapMouseEvent) => {
          if (disabledRef.current || !e.latLng) return;
          const lat = Number(e.latLng.lat().toFixed(6));
          const lng = Number(e.latLng.lng().toFixed(6));
          const newCoords = { lat, lng };
          onChangeRef.current(newCoords);
        });

        setMapStatus("ready");
      })
      .catch((err) => {
        if (!isCancelled) {
          console.error("Failed to initialize Google Maps:", err);
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Google Maps SDK could not be loaded"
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
  }, []);

  // Update marker position when value changes and map is ready
  useEffect(() => {
    if (mapStatus === "ready") {
      updateMarkerOnMap(value, Boolean(value));
    }
  }, [mapStatus, value, updateMarkerOnMap]);

  // Handle manual coordinate application
  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);

    const result = validateCoordinates(manualLat, manualLng);
    if (!result.valid) {
      setManualError(result.error);
      return;
    }

    onChange(result.coords);
    setManualError(null);
  };

  const handleClearPin = () => {
    onChange(null);
    setManualLat("");
    setManualLng("");
    setManualError(null);
  };

  return (
    <div
      data-testid="location-picker-map"
      className="space-y-3.5 pt-2 border-t border-white/5"
    >
      {/* Header with Status Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Navigation className="w-3.5 h-3.5" />
          </div>
          <div>
            <label className="text-sm font-semibold text-white flex items-center gap-1.5">
              <span>Event Map Pin</span>
              <span className="text-[11px] font-normal text-slate-400">
                (Optional)
              </span>
            </label>
            <p className="text-xs text-slate-400">
              Pin your exact location so attendees can see your venue on the map.
            </p>
          </div>
        </div>

        {/* Pinned / Unpinned Status */}
        <div className="flex items-center gap-2">
          {value ? (
            <div
              data-testid="location-pinned-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                Pinned ({value.lat.toFixed(4)}, {value.lng.toFixed(4)})
              </span>
              <button
                type="button"
                data-testid="clear-pin-button"
                onClick={handleClearPin}
                disabled={disabled}
                title="Remove pin"
                className="ml-1 text-emerald-300/70 hover:text-rose-300 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-white/5 text-slate-400 border border-white/10">
              <MapPin className="w-3 h-3 text-slate-500" />
              <span>Not pinned</span>
            </span>
          )}

          <button
            type="button"
            data-testid="toggle-manual-coordinates"
            onClick={() => setShowManualInputs((prev) => !prev)}
            className="p-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-colors flex items-center gap-1"
            title="Toggle manual coordinates entry"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Coordinates</span>
          </button>
        </div>
      </div>

      {/* Manual Coordinates Input Drawer (Optional / Fallback) */}
      {showManualInputs && (
        <form
          onSubmit={handleApplyManualCoords}
          className="p-3.5 rounded-2xl bg-black/40 border border-white/10 space-y-3 animate-in fade-in duration-200"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300">
              Manual Geographic Coordinates
            </span>
            <span className="text-slate-500 text-[11px]">
              Decimal degrees (WGS 84)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="manual-lat"
                className="block text-[11px] font-medium text-slate-400 mb-1"
              >
                Latitude (-90 to 90)
              </label>
              <input
                id="manual-lat"
                data-testid="manual-lat-input"
                type="text"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                placeholder="e.g. 37.7749"
                disabled={disabled}
                className="w-full bg-[#0B0A1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="manual-lng"
                className="block text-[11px] font-medium text-slate-400 mb-1"
              >
                Longitude (-180 to 180)
              </label>
              <input
                id="manual-lng"
                data-testid="manual-lng-input"
                type="text"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                placeholder="e.g. -122.4194"
                disabled={disabled}
                className="w-full bg-[#0B0A1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 font-mono"
              />
            </div>
          </div>

          {manualError && (
            <p className="text-xs text-rose-400 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{manualError}</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {value && (
              <button
                type="button"
                onClick={handleClearPin}
                disabled={disabled}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                Clear Coordinates
              </button>
            )}
            <button
              type="submit"
              data-testid="apply-manual-coordinates"
              disabled={disabled}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors shadow-sm"
            >
              Apply Coordinates
            </button>
          </div>
        </form>
      )}

      {/* Main Map Container or Non-blocking Fallback */}
      <div className="relative w-full rounded-2xl overflow-hidden border border-white/10 bg-[#0B0A1A]">
        {/* State A: Loading Map SDK */}
        {mapStatus === "loading" && (
          <div className="h-56 sm:h-64 flex flex-col items-center justify-center gap-2.5 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
            <p className="text-xs">Loading Google Maps...</p>
          </div>
        )}

        {/* State B: Unconfigured API Key Fallback */}
        {mapStatus === "unconfigured" && (
          <div
            data-testid="map-unconfigured-fallback"
            className="p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-2.5 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20"
          >
            <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
              <MapPinOff className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">
                Map Preview Unavailable
              </p>
              <p className="text-[11px] text-slate-400 max-w-sm mt-0.5">
                Google Maps API key is not configured in this environment. Your
                event will be saved normally with your venue name and address.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowManualInputs(true)}
              className="mt-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10 transition-colors"
            >
              Enter Coordinates Manually
            </button>
          </div>
        )}

        {/* State C: SDK Load Error Fallback */}
        {mapStatus === "error" && (
          <div
            data-testid="map-error-fallback"
            className="p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-2.5 bg-rose-950/15"
          >
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-rose-300">
                Unable to Load Google Maps
              </p>
              <p className="text-[11px] text-slate-400 max-w-sm mt-0.5">
                {errorMessage ||
                  "The mapping service could not be contacted. You can continue creating your event."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowManualInputs(true)}
              className="mt-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-colors"
            >
              Enter Coordinates Manually
            </button>
          </div>
        )}

        {/* State D: Google Maps Canvas */}
        <div
          ref={containerRef}
          className={`w-full h-56 sm:h-64 ${
            mapStatus === "ready" ? "block" : "hidden"
          }`}
        />

        {/* Map Overlay Instruction Banner when Ready */}
        {mapStatus === "ready" && (
          <div className="absolute bottom-2 left-2 right-2 px-3 py-1.5 rounded-xl bg-[#0B0A1A]/85 backdrop-blur-md border border-white/10 text-[11px] text-slate-300 flex items-center justify-between pointer-events-none">
            <span className="truncate">
              {value
                ? `Pinned near ${placeName || address || "Selected location"}`
                : "Click/tap on the map to pin venue location"}
            </span>
            <span className="text-[10px] text-cyan-400 font-medium shrink-0 ml-2">
              {value ? "Drag pin to adjust" : "Interactive"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
