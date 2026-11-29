import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import {
  MapPin,
  MapPinOff,
  Users,
  Calendar,
  X,
  AlertCircle,
  Loader2,
  List,
  ArrowRight,
  User,
  Info,
  WifiOff,
  RotateCcw,
} from 'lucide-react';
import {
  isAppointmentEvent,
  type DiscoveryEventItem,
} from '../../lib/api';
import {
  loadMobileGoogleMaps,
  getMobileGoogleMapsApiKey,
  isBrowserOffline,
  createMarkerSvg,
  hasValidCoordinates,
  removeGoogleMapListenerSafely,
  QUEUEFLOW_DARK_MAP_STYLES,
  type GoogleMapInstance,
  type GoogleMarkerInstance,
  type GoogleMapsSdk,
} from '../../lib/maps';

export interface MobileDiscoveryMapProps {
  events: DiscoveryEventItem[];
  onSwitchToList: () => void;
  onSelectEventDetail: (eventId: string) => void;
}

export function isMobileCoordinateEvent(
  event: DiscoveryEventItem
): event is DiscoveryEventItem & {
  location: { lat: number; lng: number; placeName?: string; address?: string };
} {
  return hasValidCoordinates(event.location);
}

export const MobileDiscoveryMap: FC<MobileDiscoveryMapProps> = ({
  events,
  onSwitchToList,
  onSelectEventDetail,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sdkRef = useRef<GoogleMapsSdk | null>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markersRef = useRef<
    Map<string, { marker: GoogleMarkerInstance; listener: unknown }>
  >(new Map());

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
  const [retryTick, setRetryTick] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<DiscoveryEventItem | null>(null);

  // Deduplicate by ID and retain only valid coordinate events
  const coordinateEvents = useMemo(() => {
    const seen = new Set<string>();
    const valid: Array<
      DiscoveryEventItem & {
        location: { lat: number; lng: number; placeName?: string; address?: string };
      }
    > = [];
    for (const ev of events) {
      if (seen.has(ev.id)) continue;
      if (isMobileCoordinateEvent(ev)) {
        seen.add(ev.id);
        valid.push(ev);
      }
    }
    return valid;
  }, [events]);

  const missingCoordsCount = useMemo(() => {
    const validIds = new Set(coordinateEvents.map((e) => e.id));
    let missing = 0;
    const seen = new Set<string>();
    for (const ev of events) {
      if (seen.has(ev.id)) continue;
      seen.add(ev.id);
      if (!validIds.has(ev.id)) missing += 1;
    }
    return missing;
  }, [events, coordinateEvents]);

  // Clear preview if the selected event was filtered out
  const activeSelectedEvent =
    selectedEvent && events.some((e) => e.id === selectedEvent.id)
      ? selectedEvent
      : null;

  // Initialize map instance once per mount/retry
  useEffect(() => {
    let isCancelled = false;
    setErrorMessage(null);
    if (getMobileGoogleMapsApiKey()) {
      setMapStatus(
        isBrowserOffline() && (typeof window === 'undefined' || !window.google?.maps)
          ? 'offline'
          : 'loading'
      );
    }

    void loadMobileGoogleMaps().then((res) => {
      if (isCancelled) return;
      if (res.status !== 'ready' || !res.sdk) {
        setErrorMessage(res.error ?? null);
        setMapStatus(res.status === 'ready' ? 'error' : res.status);
        return;
      }
      if (!containerRef.current) return;

      const map = new res.sdk.Map(containerRef.current, {
        center: { lat: 20, lng: 0 },
        zoom: 2,
        styles: QUEUEFLOW_DARK_MAP_STYLES,
        disableDefaultUI: false,
        zoomControl: true,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        gestureHandling: 'greedy',
      });

      sdkRef.current = res.sdk;
      mapInstanceRef.current = map;
      setMapStatus('ready');
    });

    const markers = markersRef.current;
    return () => {
      isCancelled = true;
      markers.forEach(({ marker, listener }) => {
        removeGoogleMapListenerSafely(listener);
        marker.setMap(null);
      });
      markers.clear();
      sdkRef.current = null;
      mapInstanceRef.current = null;
    };
  }, [retryTick]);

  // Sync markers with filtered coordinate events
  useEffect(() => {
    const map = mapInstanceRef.current;
    const maps = sdkRef.current ?? (typeof window !== 'undefined' ? window.google?.maps : undefined);
    if (mapStatus !== 'ready' || !map || !maps) return;

    const currentIds = new Set(coordinateEvents.map((e) => e.id));

    markersRef.current.forEach(({ marker, listener }, id) => {
      if (!currentIds.has(id)) {
        removeGoogleMapListenerSafely(listener);
        marker.setMap(null);
        markersRef.current.delete(id);
      }
    });

    coordinateEvents.forEach((ev) => {
      const existing = markersRef.current.get(ev.id);
      const position = new maps.LatLng(ev.location.lat, ev.location.lng);
      if (existing) {
        existing.marker.setPosition(position);
        return;
      }

      const isAppt = isAppointmentEvent(ev);
      const marker = new maps.Marker({
        position,
        map,
        title: ev.title,
        icon: createMarkerSvg(isAppt ? 'APPOINTMENT' : 'LIVE_QUEUE'),
      });
      const listener = marker.addListener('click', () => {
        setSelectedEvent(ev);
      });

      markersRef.current.set(ev.id, { marker, listener });
    });

    if (coordinateEvents.length > 0 && maps.LatLngBounds) {
      const bounds = new maps.LatLngBounds();
      coordinateEvents.forEach((ev) => {
        bounds.extend({ lat: ev.location.lat, lng: ev.location.lng });
      });
      map.fitBounds(bounds);
      if (coordinateEvents.length === 1 && (map.getZoom() ?? 0) > 15) {
        map.setZoom(14);
      }
    }
  }, [mapStatus, coordinateEvents]);

  const isSelectedAppointment = activeSelectedEvent ? isAppointmentEvent(activeSelectedEvent) : false;

  return (
    <div
      data-testid="mobile-discovery-map"
      className="relative w-full rounded-2xl overflow-hidden border border-white/10 bg-[#0B0A1A]"
      style={{ minHeight: '420px' }}
    >
      {/* Loading State */}
      {mapStatus === 'loading' && (
        <div
          data-testid="discovery-map-loading"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0B0A1A] text-slate-400 z-10 p-6"
        >
          <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
          <p className="text-xs font-medium">Loading interactive map...</p>
        </div>
      )}

      {/* Unconfigured Key Fallback */}
      {mapStatus === 'unconfigured' && (
        <div
          data-testid="discovery-map-unconfigured"
          className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center gap-3 bg-gradient-to-br from-indigo-950/20 via-[#131127] to-cyan-950/20 z-10"
        >
          <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
            <MapPinOff className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">Map View Unavailable</h3>
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              Google Maps is not configured for this build. Switch to List View to browse all services and directions.
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchToList}
            data-testid="map-fallback-switch-to-list"
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-600 to-indigo-600 text-white flex items-center gap-2"
          >
            <List className="w-4 h-4" />
            <span>Switch to List View</span>
          </button>
        </div>
      )}

      {/* Offline Fallback */}
      {mapStatus === 'offline' && (
        <div
          data-testid="discovery-map-offline"
          className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center gap-3 bg-[#131127] z-10"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-300">
            <WifiOff className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">Offline — Map Unavailable</h3>
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              {errorMessage || 'Connect to the internet to load interactive maps, or continue in List View.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              data-testid="discovery-map-retry-btn"
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 text-white flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToList}
              data-testid="map-fallback-switch-to-list"
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-600 text-white flex items-center gap-1.5"
            >
              <List className="w-3.5 h-3.5" />
              <span>List View</span>
            </button>
          </div>
        </div>
      )}

      {/* SDK Error Fallback */}
      {mapStatus === 'error' && (
        <div
          data-testid="discovery-map-error"
          className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center gap-3 bg-rose-950/15 z-10"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-rose-300">Unable to Load Maps</h3>
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              {errorMessage || 'Google Maps could not be loaded right now. You can browse all events in List View.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              data-testid="discovery-map-retry-btn"
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 text-white flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToList}
              data-testid="map-fallback-switch-to-list"
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 text-white flex items-center gap-1.5"
            >
              <List className="w-3.5 h-3.5" />
              <span>List View</span>
            </button>
          </div>
        </div>
      )}

      {/* Google Maps Canvas */}
      <div
        ref={containerRef}
        data-testid="discovery-map-canvas"
        className="w-full h-[420px]"
      />

      {/* Top Overlay: Venue Marker Count & Missing Coords Notice */}
      {mapStatus === 'ready' && (
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
          <div
            data-testid="discovery-map-count"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0B0A1A]/85 backdrop-blur-md border border-white/10 text-[11px] text-slate-200 pointer-events-auto shadow-md"
          >
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {coordinateEvents.length} {coordinateEvents.length === 1 ? 'venue on map' : 'venues on map'}
            </span>
          </div>

          {missingCoordsCount > 0 && (
            <div
              data-testid="missing-coordinates-notice"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#131127]/90 backdrop-blur-md border border-white/10 text-[11px] text-slate-300 pointer-events-auto shadow-md"
            >
              <Info className="w-3 h-3 text-slate-400 shrink-0" />
              <span>{missingCoordsCount} without map pins</span>
              <button
                type="button"
                onClick={onSwitchToList}
                className="text-cyan-400 hover:text-cyan-300 font-semibold underline"
              >
                List
              </button>
            </div>
          )}
        </div>
      )}

      {/* Empty Pins Overlay */}
      {mapStatus === 'ready' && coordinateEvents.length === 0 && (
        <div
          data-testid="discovery-map-empty-state"
          className="absolute inset-x-4 top-16 p-4 rounded-2xl bg-[#131127]/95 backdrop-blur-md border border-white/10 text-center space-y-2.5 shadow-xl z-10"
        >
          <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-slate-400">
            <MapPinOff className="w-4 h-4" />
          </div>
          <p className="text-xs font-bold text-white">No pinned venues match these filters</p>
          <p className="text-[11px] text-slate-400">
            {events.length > 0
              ? `${events.length} loaded event(s) do not have map coordinates.`
              : 'Try adjusting your search or category filters.'}
          </p>
          <button
            type="button"
            onClick={onSwitchToList}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white inline-flex items-center gap-1.5"
          >
            <List className="w-3.5 h-3.5" />
            <span>Switch to List View</span>
          </button>
        </div>
      )}

      {/* Selected Marker Preview Drawer */}
      {activeSelectedEvent && (
        <div
          data-testid="marker-event-preview"
          role="region"
          aria-label={`Event preview for ${activeSelectedEvent.title}`}
          className="absolute bottom-3 left-3 right-3 rounded-2xl bg-[#131127]/95 backdrop-blur-xl border border-white/15 p-3.5 shadow-2xl z-20 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/60 text-cyan-300 border border-white/10 uppercase tracking-wider truncate">
                {activeSelectedEvent.category || 'General'}
              </span>
              {isSelectedAppointment ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600/90 text-indigo-50 uppercase tracking-wider flex items-center gap-1 shrink-0">
                  <Calendar className="w-3 h-3" />
                  <span>Appointment</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 uppercase tracking-wider flex items-center gap-1 shrink-0">
                  <Users className="w-3 h-3" />
                  <span>Live Queue</span>
                </span>
              )}
            </div>

            <button
              type="button"
              data-testid="close-preview-button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Close event preview"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-sm font-bold text-white line-clamp-1">
            {activeSelectedEvent.title}
          </h3>

          <p className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
            <User className="w-3 h-3 text-slate-500 shrink-0" />
            <span>Hosted by {activeSelectedEvent.hostDisplayName}</span>
          </p>

          {activeSelectedEvent.location?.placeName && (
            <p className="text-[11px] text-slate-300 flex items-center gap-1.5 truncate">
              <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>
                {activeSelectedEvent.location.placeName}
                {activeSelectedEvent.location.address
                  ? ` · ${activeSelectedEvent.location.address}`
                  : ''}
              </span>
            </p>
          )}

          <button
            type="button"
            data-testid="marker-preview-cta"
            onClick={() => onSelectEventDetail(activeSelectedEvent.id)}
            className={`w-full min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 text-white ${
              isSelectedAppointment
                ? 'bg-gradient-to-r from-indigo-600 to-purple-600'
                : 'bg-gradient-to-r from-cyan-600 to-indigo-600'
            }`}
          >
            <span>View Event Details</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

