export interface VenueLocation {
  placeName?: string;
  address?: string;
  lat?: number;
  lng?: number;
}

export function hasValidCoordinates(
  location?: VenueLocation | null
): location is VenueLocation & { lat: number; lng: number } {
  if (!location) return false;
  const { lat, lng } = location;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Builds a safe external Google Maps directions URL.
 * Prefers exact coordinates; falls back to address/placeName search only if non-empty.
 * Returns null when no usable location exists.
 */
export function buildVenueDirectionsUrl(location?: VenueLocation | null): string | null {
  if (!location) return null;

  if (hasValidCoordinates(location)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`;
  }

  const queryParts = [location.placeName?.trim(), location.address?.trim()].filter(
    (part): part is string => Boolean(part && part.length > 0)
  );
  if (queryParts.length === 0) return null;

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    queryParts.join(', ')
  )}`;
}

