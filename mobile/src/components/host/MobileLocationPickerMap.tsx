import { useCallback, useEffect, useRef, useState, type FC } from 'react';
import {
  MapPin,
  MapPinOff,
  AlertCircle,
  Loader2,
  Trash2,
  WifiOff,
  Navigation,
} from 'lucide-react';
import {
  loadMobileGoogleMaps,
  getMobileGoogleMapsApiKey,
  isBrowserOffline,
  roundCoordinate,
  removeGoogleMapListenerSafely,
  QUEUEFLOW_DARK_MAP_STYLES,
  type Coordinates,
  type GoogleMapInstance,
  type GoogleMapMouseEvent,
  type GoogleMarkerInstance,
  type GoogleMapsSdk,
} from '../../lib/maps';

export interface MobileLocationPickerMapProps {
  value: Coordinates | null;
  onChange: (coords: Coordinates | null) => void;
  placeName?: string;
  disabled?: boolean;
}

export const MobileLocationPickerMap: FC<MobileLocationPickerMapProps> = ({
  value,
  onChange,
  placeName,
  disabled = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sdkRef = useRef<GoogleMapsSdk | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markerInstanceRef = useRef<GoogleMarkerInstance | null>(null);
  const mapClickListenerRef = useRef<unknown>(null);
  const markerDragListenerRef = useRef<unknown>(null);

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
    'loading' | 'ready' | 'unconfigured' | 'offline' | 'error'
  >(() => {
    if (!getMobileGoogleMapsApiKey()) return 'unconfigured';
    if (isBrowserOffline() && (typeof window === 'undefined' || !window.google?.maps)) {
      return 'offline';
    }
    return 'loading';
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const updateMarkerOnMap = useCallback(
    (coords: Coordinates | null, panTo = true) => {
      const map = mapInstanceRef.current;
      const maps =
        sdkRef.current ?? (typeof window !== 'undefined' ? window.google?.maps : undefined);
      if (!map || !maps) return;

      if (!coords) {
        removeGoogleMapListenerSafely(markerDragListenerRef.current);
        markerDragListenerRef.current = null;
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
          draggable: !disabledRef.current,
          title: placeName || 'Selected Venue Location',
          animation: maps.Animation?.DROP,
        });

        markerDragListenerRef.current = marker.addListener('dragend', () => {
          if (disabledRef.current) return;
          const pos = marker.getPosition();
          if (pos) {
            onChangeRef.current({
              lat: roundCoordinate(pos.lat()),
              lng: roundCoordinate(pos.lng()),
            });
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
    [placeName]
  );

  useEffect(() => {
    let isCancelled = false;
    setErrorMessage(null);
    if (!getMobileGoogleMapsApiKey()) {
      setMapStatus('unconfigured');
      return;
    }

    void loadMobileGoogleMaps().then((res) => {
      if (isCancelled) return;
      if (res.status !== 'ready' || !res.sdk) {
        setErrorMessage(res.error ?? null);
        setMapStatus(res.status === 'ready' ? 'error' : res.status);
        return;
      }
      if (!containerRef.current) return;

      const init = initialValueRef.current;
      const map = new res.sdk.Map(containerRef.current, {
        center: init ? { lat: init.lat, lng: init.lng } : { lat: 20, lng: 0 },
        zoom: init ? 14 : 2,
        styles: QUEUEFLOW_DARK_MAP_STYLES,
        disableDefaultUI: false,
        zoomControl: true,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        gestureHandling: 'greedy',
      });

      mapClickListenerRef.current = map.addListener('click', (e: GoogleMapMouseEvent) => {
        if (disabledRef.current || !e.latLng) return;
        onChangeRef.current({
          lat: roundCoordinate(e.latLng.lat()),
          lng: roundCoordinate(e.latLng.lng()),
        });
      });

      sdkRef.current = res.sdk;
      mapInstanceRef.current = map;
      setMapStatus('ready');
    });

    return () => {
      isCancelled = true;
      removeGoogleMapListenerSafely(mapClickListenerRef.current);
      mapClickListenerRef.current = null;
      removeGoogleMapListenerSafely(markerDragListenerRef.current);
      markerDragListenerRef.current = null;
      if (markerInstanceRef.current) {
        markerInstanceRef.current.setMap(null);
        markerInstanceRef.current = null;
      }
      sdkRef.current = null;
      mapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mapStatus === 'ready') {
      updateMarkerOnMap(value, Boolean(value));
    }
  }, [mapStatus, value, updateMarkerOnMap]);

  return (
    <div data-testid="mobile-location-picker" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Navigation className="w-3.5 h-3.5 text-cyan-400" />
          <span>Map Pin</span>
          <span className="text-[11px] font-normal text-slate-400">(Tap map to place)</span>
        </span>

        {value ? (
          <div className="flex items-center gap-2">
            <span
              data-testid="picker-pinned-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold"
            >
              <MapPin className="w-3 h-3" />
              <span>Pinned</span>
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(null)}
              data-testid="clear-map-pin-btn"
              className="text-[11px] text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Pin</span>
            </button>
          </div>
        ) : (
          <span
            data-testid="picker-unpinned-badge"
            className="text-[11px] text-slate-400"
          >
            Optional
          </span>
        )}
      </div>

      <div className="relative w-full h-48 rounded-xl overflow-hidden border border-white/10 bg-[#0B0A1A]">
        {mapStatus === 'loading' && (
          <div
            data-testid="picker-map-loading"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0A1A] text-slate-400 z-10"
          >
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
            <p className="text-[11px]">Loading location picker...</p>
          </div>
        )}

        {mapStatus === 'unconfigured' && (
          <div
            data-testid="picker-map-unconfigured"
            className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20 z-10"
          >
            <MapPinOff className="w-5 h-5 text-slate-400" />
            <p className="text-xs font-semibold text-slate-200">Interactive Map Unavailable</p>
            <p className="text-[11px] text-slate-400 max-w-xs">
              Enter latitude and longitude manually below. Existing coordinates are preserved.
            </p>
          </div>
        )}

        {mapStatus === 'offline' && (
          <div
            data-testid="picker-map-offline"
            className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-[#131127] z-10"
          >
            <WifiOff className="w-5 h-5 text-amber-300" />
            <p className="text-xs font-semibold text-slate-200">Offline — Map Picker Unavailable</p>
            <p className="text-[11px] text-slate-400 max-w-xs">
              You can still type coordinates manually below without losing saved values.
            </p>
          </div>
        )}

        {mapStatus === 'error' && (
          <div
            data-testid="picker-map-error"
            className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-1.5 bg-rose-950/15 z-10"
          >
            <AlertCircle className="w-5 h-5 text-rose-400" />
            <p className="text-xs font-semibold text-rose-300">Unable to Load Map Picker</p>
            <p className="text-[11px] text-slate-400 max-w-xs">
              {errorMessage || 'Enter latitude and longitude manually below.'}
            </p>
          </div>
        )}

        <div
          ref={containerRef}
          data-testid="picker-map-canvas"
          className="w-full h-full"
        />
      </div>
    </div>
  );
};

