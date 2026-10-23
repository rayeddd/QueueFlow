/**
 * QueueFlow — Google Maps Script Loader
 *
 * Lightweight, dependency-free Google Maps JavaScript API dynamic loader.
 * Compatible with React 19, Next.js App Router, and offline/test environments.
 */

export interface GoogleMapStyle {
  elementType?: string;
  featureType?: string;
  stylers?: Array<Record<string, unknown>>;
}

export interface GoogleLatLng {
  lat(): number;
  lng(): number;
}

export interface GoogleMapMouseEvent {
  latLng?: GoogleLatLng | null;
}

export interface GoogleLatLngBounds {
  extend(point: GoogleLatLng | { lat: number; lng: number }): void;
  isEmpty?(): boolean;
  getCenter?(): GoogleLatLng;
}

export interface GoogleMapInstance {
  panTo(position: GoogleLatLng | { lat: number; lng: number }): void;
  getZoom(): number | undefined;
  setZoom(zoom: number): void;
  fitBounds(
    bounds: GoogleLatLngBounds,
    padding?: number | { top?: number; right?: number; bottom?: number; left?: number }
  ): void;
  addListener(event: string, handler: (e: GoogleMapMouseEvent) => void): unknown;
}

export interface GoogleMarkerOptions {
  position: GoogleLatLng | { lat: number; lng: number };
  map: unknown;
  draggable?: boolean;
  title?: string;
  icon?:
    | string
    | {
        url?: string;
        scaledSize?: unknown;
        size?: unknown;
        anchor?: unknown;
      };
  animation?: unknown;
}

export interface GoogleMarkerInstance {
  setMap(map: unknown | null): void;
  setPosition(position: GoogleLatLng | { lat: number; lng: number }): void;
  getPosition(): GoogleLatLng | null;
  addListener(event: string, handler: () => void): unknown;
}

export interface GoogleMapsSdk {
  Map: new (
    element: HTMLElement,
    options?: {
      center?: { lat: number; lng: number };
      zoom?: number;
      styles?: GoogleMapStyle[];
      disableDefaultUI?: boolean;
      zoomControl?: boolean;
      streetViewControl?: boolean;
      mapTypeControl?: boolean;
      fullscreenControl?: boolean;
      gestureHandling?: string;
    }
  ) => GoogleMapInstance;
  Marker: new (options?: GoogleMarkerOptions) => GoogleMarkerInstance;
  LatLng: new (lat: number, lng: number) => GoogleLatLng;
  LatLngBounds: new () => GoogleLatLngBounds;
  Animation?: {
    DROP: unknown;
    BOUNCE: unknown;
  };
}

declare global {
  interface Window {
    google?: {
      maps?: GoogleMapsSdk;
    };
  }
}

let loadPromise: Promise<GoogleMapsSdk | null> | null = null;

export function getGoogleMapsApiKey(): string {
  if (typeof process !== "undefined" && process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
    return process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY.trim();
  }
  return "";
}

/**
 * Dynamically loads the Google Maps JavaScript API SDK if an API key is available.
 * Returns null if the key is missing/unconfigured, or rejects if network loading fails.
 */
export function loadGoogleMaps(apiKeyOverride?: string): Promise<GoogleMapsSdk | null> {
  if (typeof window === "undefined") {
    return Promise.resolve(null);
  }

  // If already loaded in window
  if (window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }

  const apiKey = apiKeyOverride ?? getGoogleMapsApiKey();

  // If no API key is provided, return null (graceful unconfigured fallback)
  if (!apiKey) {
    return Promise.resolve(null);
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = new Promise<GoogleMapsSdk | null>((resolve, reject) => {
    // Check if script tag already in DOM
    const SCRIPT_ID = "queueflow-google-maps-sdk";
    const existingScript = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;

    const timeout = setTimeout(() => {
      reject(new Error("Google Maps script load timed out"));
    }, 10000);

    const onScriptLoaded = () => {
      clearTimeout(timeout);
      if (window.google?.maps) {
        resolve(window.google.maps);
      } else {
        reject(new Error("Google Maps SDK loaded but window.google.maps is undefined"));
      }
    };

    const onScriptError = (err: Event | string) => {
      clearTimeout(timeout);
      loadPromise = null; // Allow retry on failure
      reject(new Error(typeof err === "string" ? err : "Failed to load Google Maps script"));
    };

    if (existingScript) {
      if (window.google?.maps) {
        clearTimeout(timeout);
        resolve(window.google.maps);
        return;
      }
      existingScript.addEventListener("load", onScriptLoaded);
      existingScript.addEventListener("error", onScriptError);
      return;
    }

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.type = "text/javascript";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&libraries=places,marker&v=weekly`;
    script.async = true;
    script.defer = true;

    script.onload = onScriptLoaded;
    script.onerror = onScriptError;

    document.head.appendChild(script);
  });

  return loadPromise;
}

/**
 * QueueFlow Dark Theme styles for Google Maps JavaScript API.
 * Accents: Deep Indigo (#131127), Slate (#0B0A1A), Cyan & Emerald.
 */
export const QUEUEFLOW_DARK_MAP_STYLES: GoogleMapStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#131127" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0b0a1a" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94a3b8" }] },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#cbd5e1" }],
  },
  {
    featureType: "poi",
    elementType: "labels.text.fill",
    stylers: [{ color: "#64748b" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#1a1638" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#241f47" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#1a1638" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#94a3b8" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#2e285a" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#1e1a3d" }],
  },
  {
    featureType: "road.highway",
    elementType: "labels.text.fill",
    stylers: [{ color: "#cbd5e1" }],
  },
  {
    featureType: "transit",
    elementType: "geometry",
    stylers: [{ color: "#1e1a3d" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#080714" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#475569" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.stroke",
    stylers: [{ color: "#080714" }],
  },
];

/**
 * Creates an inline SVG data URI for QueueFlow map markers.
 * LIVE_QUEUE uses Cyan (#06b6d4), APPOINTMENT uses Indigo (#6366f1).
 */
export function createMarkerSvg(mode: "LIVE_QUEUE" | "APPOINTMENT"): string {
  const isAppt = mode === "APPOINTMENT";
  const pinColor = isAppt ? "#6366f1" : "#06b6d4";
  const shadowColor = isAppt ? "rgba(99,102,241,0.5)" : "rgba(6,182,212,0.5)";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46">
    <defs>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="${shadowColor}" />
      </filter>
    </defs>
    <path d="M18 2C9.716 2 3 8.716 3 17c0 10.5 15 26 15 26s15-15.5 15-26c0-8.284-6.716-15-15-15z" fill="${pinColor}" stroke="#0B0A1A" stroke-width="2" filter="url(#shadow)"/>
    <circle cx="18" cy="17" r="6" fill="#0B0A1A" />
    <circle cx="18" cy="17" r="4" fill="#FFFFFF" />
  </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
