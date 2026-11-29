import {
  loadGoogleMaps,
  QUEUEFLOW_DARK_MAP_STYLES,
  createMarkerSvg,
  type GoogleMapInstance,
  type GoogleMapMouseEvent,
  type GoogleMapStyle,
  type GoogleMarkerInstance,
  type GoogleMapsSdk,
  type GoogleLatLng,
  type GoogleLatLngBounds,
} from '../../../src/lib/maps/googleMapsLoader';
import {
  hasValidCoordinates,
  buildVenueDirectionsUrl,
  type VenueLocation,
} from './directions';

export {
  loadGoogleMaps,
  QUEUEFLOW_DARK_MAP_STYLES,
  createMarkerSvg,
  hasValidCoordinates,
  buildVenueDirectionsUrl,
};

export type {
  GoogleMapInstance,
  GoogleMapMouseEvent,
  GoogleMapStyle,
  GoogleMarkerInstance,
  GoogleMapsSdk,
  GoogleLatLng,
  GoogleLatLngBounds,
  VenueLocation,
};

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface MobileMapLoadResult {
  status: 'ready' | 'unconfigured' | 'offline' | 'error';
  sdk: GoogleMapsSdk | null;
  error?: string;
}

export function getMobileGoogleMapsApiKey(): string {
  const envKey = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (typeof envKey === 'string' && envKey.trim().length > 0) {
    return envKey.trim();
  }
  return '';
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function roundCoordinate(value: number): number {
  return Number(value.toFixed(6));
}

export function parseCoordinateStrings(latStr: string, lngStr: string): Coordinates | null {
  const latTrim = latStr.trim();
  const lngTrim = lngStr.trim();
  if (!latTrim || !lngTrim) return null;

  const lat = Number(latTrim);
  const lng = Number(lngTrim);
  if (!hasValidCoordinates({ lat, lng })) {
    return null;
  }
  return { lat, lng };
}

export function removeGoogleMapListenerSafely(listener: unknown): void {
  if (!listener || typeof listener !== 'object') return;
  const maybeListener = listener as { remove?: () => void };
  if (typeof maybeListener.remove === 'function') {
    try {
      maybeListener.remove();
    } catch {
      // ignore cleanup errors if map/WebView already tore down
    }
  }
}

/**
 * Loads the shared Google Maps JS SDK for Capacitor/Vite mobile views.
 * - Uses VITE_GOOGLE_MAPS_API_KEY (without duplicating <script> tags).
 * - Returns status 'unconfigured' cleanly when no API key is configured.
 * - Returns status 'offline' cleanly when offline and SDK is not already cached on window.
 */
export async function loadMobileGoogleMaps(apiKeyOverride?: string): Promise<MobileMapLoadResult> {
  if (typeof window !== 'undefined' && window.google?.maps) {
    return { status: 'ready', sdk: window.google.maps };
  }

  const apiKey = (apiKeyOverride ?? getMobileGoogleMapsApiKey()).trim();
  if (!apiKey) {
    return { status: 'unconfigured', sdk: null };
  }

  if (isBrowserOffline()) {
    return {
      status: 'offline',
      sdk: null,
      error: 'You are currently offline. Maps requires an active internet connection.',
    };
  }

  try {
    const sdk = await loadGoogleMaps(apiKey);
    if (!sdk) {
      return { status: 'unconfigured', sdk: null };
    }
    return { status: 'ready', sdk };
  } catch (err: unknown) {
    return {
      status: 'error',
      sdk: null,
      error: err instanceof Error ? err.message : 'Unable to load Google Maps.',
    };
  }
}

