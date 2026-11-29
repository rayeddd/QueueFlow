import { useEffect, useRef, useState, type FC } from 'react';
import { MapPinOff, AlertCircle, Loader2, WifiOff } from 'lucide-react';
import {
  loadMobileGoogleMaps,
  getMobileGoogleMapsApiKey,
  isBrowserOffline,
  hasValidCoordinates,
  QUEUEFLOW_DARK_MAP_STYLES,
  type GoogleMapInstance,
  type GoogleMarkerInstance,
  type VenueLocation,
} from '../../lib/maps';

export interface MobileEventVenueMapProps {
  eventId: string;
  location?: VenueLocation | null;
}

export const MobileEventVenueMap: FC<MobileEventVenueMapProps> = ({
  eventId,
  location,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markerInstanceRef = useRef<GoogleMarkerInstance | null>(null);

  const validCoords = hasValidCoordinates(location);
  const lat = validCoords ? location.lat : null;
  const lng = validCoords ? location.lng : null;
  const placeName = location?.placeName;

  const [mapStatus, setMapStatus] = useState<
    'loading' | 'ready' | 'unconfigured' | 'offline' | 'error'
  >(() => {
    if (!getMobileGoogleMapsApiKey()) return 'unconfigured';
    if (isBrowserOffline() && (typeof window === 'undefined' || !window.google?.maps)) {
      return 'offline';
    }
    return 'loading';
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (lat === null || lng === null) return;

    let isCancelled = false;
    setErrorMessage(null);
    if (!getMobileGoogleMapsApiKey()) {
      setMapStatus('unconfigured');
      return;
    }
    setMapStatus(
      isBrowserOffline() && (typeof window === 'undefined' || !window.google?.maps)
        ? 'offline'
        : 'loading'
    );

    void loadMobileGoogleMaps().then((res) => {
      if (isCancelled) return;
      if (res.status !== 'ready' || !res.sdk) {
        setErrorMessage(res.error ?? null);
        setMapStatus(res.status === 'ready' ? 'error' : res.status);
        return;
      }
      if (!containerRef.current) return;

      const center = { lat, lng };
      const map = new res.sdk.Map(containerRef.current, {
        center,
        zoom: 15,
        styles: QUEUEFLOW_DARK_MAP_STYLES,
        disableDefaultUI: false,
        zoomControl: true,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        gestureHandling: 'cooperative',
      });

      const marker = new res.sdk.Marker({
        position: center,
        map,
        title: placeName || 'Venue Location',
        animation: res.sdk.Animation?.DROP,
      });

      mapInstanceRef.current = map;
      markerInstanceRef.current = marker;
      setMapStatus('ready');
    });

    return () => {
      isCancelled = true;
      if (markerInstanceRef.current) {
        markerInstanceRef.current.setMap(null);
        markerInstanceRef.current = null;
      }
      mapInstanceRef.current = null;
    };
  }, [eventId, lat, lng, placeName]);

  if (!validCoords) {
    return (
      <div
        data-testid="venue-map-no-coords"
        className="rounded-xl bg-[#0B0A1A]/70 border border-white/10 p-3 flex items-center gap-2.5 text-xs text-slate-400"
      >
        <MapPinOff className="w-4 h-4 text-slate-500 shrink-0" />
        <span>Exact map pin not provided. Use Get Directions below for map search.</span>
      </div>
    );
  }

  return (
    <div
      data-testid="mobile-venue-map"
      className="relative w-full h-48 rounded-xl overflow-hidden border border-white/10 bg-[#0B0A1A]"
    >
      {mapStatus === 'loading' && (
        <div
          data-testid="venue-map-loading"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0A1A] text-slate-400 z-10"
        >
          <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          <p className="text-[11px]">Loading venue map...</p>
        </div>
      )}

      {mapStatus === 'unconfigured' && (
        <div
          data-testid="venue-map-unconfigured"
          className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20 z-10"
        >
          <MapPinOff className="w-5 h-5 text-slate-400" />
          <p className="text-xs font-semibold text-slate-200">Interactive Map Unavailable</p>
          <p className="text-[11px] text-slate-400 max-w-xs">
            Google Maps is not configured in this build. Use Get Directions below to open navigation.
          </p>
        </div>
      )}

      {mapStatus === 'offline' && (
        <div
          data-testid="venue-map-offline"
          className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-[#131127] z-10"
        >
          <WifiOff className="w-5 h-5 text-amber-300" />
          <p className="text-xs font-semibold text-slate-200">Offline — Map Preview Unavailable</p>
          <p className="text-[11px] text-slate-400 max-w-xs">
            {errorMessage || 'Connect to the internet to view the embedded map.'}
          </p>
        </div>
      )}

      {mapStatus === 'error' && (
        <div
          data-testid="venue-map-error"
          className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-rose-950/15 z-10"
        >
          <AlertCircle className="w-5 h-5 text-rose-400" />
          <p className="text-xs font-semibold text-rose-300">Unable to Load Venue Map</p>
          <p className="text-[11px] text-slate-400 max-w-xs">
            {errorMessage || 'Use Get Directions below to open external navigation.'}
          </p>
        </div>
      )}

      <div
        ref={containerRef}
        data-testid="venue-map-canvas"
        className="w-full h-full"
      />
    </div>
  );
};

