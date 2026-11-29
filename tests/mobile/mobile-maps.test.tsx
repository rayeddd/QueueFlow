import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// --- Minimal Mock DOM for React 19 + Script Loader testing in node environment ---
type MockEventHandler = (event?: unknown) => void;
interface MockDomElement {
  nodeType: number;
  nodeName: string;
  tagName: string;
  id?: string;
  src?: string;
  async?: boolean;
  defer?: boolean;
  onload?: ((ev?: unknown) => void) | null;
  onerror?: ((ev?: unknown) => void) | null;
  ownerDocument: unknown;
  parentNode: MockDomElement | null;
  parentElement: MockDomElement | null;
  style: Record<string, unknown>;
  childNodes: MockDomElement[];
  options?: MockDomElement[];
  attributes: Record<string, string>;
  nodeValue?: string;
  value?: string;
  disabled?: boolean;
  type?: string;
  __eventListeners: Record<string, MockEventHandler[]>;
  addEventListener: (event: string, handler: MockEventHandler) => void;
  removeEventListener: (event: string, handler: MockEventHandler) => void;
  dispatchEvent: (eventObj?: {
    type: string;
    target?: unknown;
    currentTarget?: unknown;
    stopPropagation?: () => void;
    preventDefault?: () => void;
  }) => boolean;
  click: () => void;
  appendChild: (child: MockDomElement) => MockDomElement;
  removeChild: (child: MockDomElement) => MockDomElement;
  insertBefore: (child: MockDomElement, refChild?: MockDomElement | null) => MockDomElement;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
  getAttribute: (name: string) => string | null;
}

function createMockElement(tag: string): MockDomElement {
  const children: MockDomElement[] = [];
  const attrs: Record<string, string> = {};
  const eventListeners: Record<string, MockEventHandler[]> = {};

  const el: MockDomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    ownerDocument: null,
    parentNode: null,
    parentElement: null,
    style: {},
    childNodes: children,
    options: children,
    attributes: attrs,
    __eventListeners: eventListeners,
    addEventListener: (event, handler) => {
      if (!eventListeners[event]) eventListeners[event] = [];
      eventListeners[event].push(handler);
    },
    removeEventListener: (event, handler) => {
      if (eventListeners[event]) {
        eventListeners[event] = eventListeners[event].filter((h) => h !== handler);
      }
    },
    dispatchEvent: (eventObj) => {
      const ev = eventObj || { type: 'click' };
      if (!ev.target) ev.target = el;
      let curr: MockDomElement | null = el;
      let stopped = false;
      ev.stopPropagation = () => {
        stopped = true;
      };
      ev.preventDefault = ev.preventDefault || (() => {});
      while (curr && !stopped) {
        ev.currentTarget = curr;
        for (const h of curr.__eventListeners[ev.type] || []) {
          h(ev);
          if (stopped) break;
        }
        curr = curr.parentNode || curr.parentElement;
      }
      return true;
    },
    click: () => {
      el.dispatchEvent({ type: 'click' });
    },
    appendChild: (child) => {
      child.parentNode = el;
      child.parentElement = el;
      children.push(child);
      return child;
    },
    removeChild: (child) => {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    insertBefore: (child, refChild) => {
      child.parentNode = el;
      child.parentElement = el;
      const idx = refChild ? children.indexOf(refChild) : -1;
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      return child;
    },
    setAttribute: (name, value) => {
      attrs[name] = String(value);
      if (name === 'id') el.id = String(value);
      if (name === 'type') el.type = String(value);
      if (name === 'value' && el.value === undefined) el.value = String(value);
    },
    removeAttribute: (name) => {
      delete attrs[name];
    },
    getAttribute: (name) => attrs[name] ?? null,
  };
  return el;
}

const mockHead = createMockElement('head');

const mockDoc = {
  nodeType: 9,
  nodeName: '#document',
  defaultView: globalThis,
  activeElement: null,
  head: mockHead,
  getElementById: (id: string) =>
    mockHead.childNodes.find((c) => c.id === id || c.getAttribute('id') === id) ?? null,
  createElement: (tag: string) => {
    const el = createMockElement(tag);
    el.ownerDocument = mockDoc;
    return el;
  },
  createElementNS: (_ns: string, tag: string) => {
    const el = createMockElement(tag);
    el.ownerDocument = mockDoc;
    return el;
  },
  createTextNode: (text: string): MockDomElement => ({
    nodeType: 3,
    nodeName: '#text',
    tagName: '#TEXT',
    nodeValue: text,
    ownerDocument: mockDoc,
    parentNode: null,
    parentElement: null,
    style: {},
    childNodes: [],
    attributes: {},
    __eventListeners: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    click: () => {},
    appendChild: (c) => c,
    removeChild: (c) => c,
    insertBefore: (c) => c,
    setAttribute: () => {},
    removeAttribute: () => {},
    getAttribute: () => null,
  }),
  addEventListener: () => {},
  removeEventListener: () => {},
};

const globalScope = globalThis as unknown as Record<string, unknown>;
class MockNode {}
class MockElement extends MockNode {}
class MockHTMLElement extends MockElement {}
class MockHTMLIFrameElement extends MockHTMLElement {}
globalScope.Node = MockNode;
globalScope.Element = MockElement;
globalScope.HTMLElement = MockHTMLElement;
globalScope.HTMLIFrameElement = MockHTMLIFrameElement;
globalScope.window = globalThis;
globalScope.document = mockDoc;
globalScope.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as MockDomElement & { textContent?: string };
  if (n.nodeType === 3) return n.nodeValue || '';
  const own = typeof n.textContent === 'string' ? n.textContent : '';
  const parts: string[] = [];
  let prevWasText = false;
  for (const child of n.childNodes || []) {
    const t = collectText(child);
    if (!t) continue;
    const isText = child.nodeType === 3;
    if (parts.length > 0 && !(isText && prevWasText)) {
      parts.push(' ');
    }
    parts.push(t);
    prevWasText = isText;
  }
  const children = parts.join('');
  return [own, children].filter(Boolean).join(' ');
}

function findByTestId(node: unknown, testId: string): MockDomElement | null {
  if (!node || typeof node !== 'object') return null;
  const el = node as MockDomElement;
  if (el.getAttribute && el.getAttribute('data-testid') === testId) return el;
  for (const child of el.childNodes || []) {
    const found = findByTestId(child, testId);
    if (found) return found;
  }
  return null;
}

function findById(node: unknown, id: string): MockDomElement | null {
  if (!node || typeof node !== 'object') return null;
  const el = node as MockDomElement;
  if ((el.getAttribute && el.getAttribute('id') === id) || el.id === id) return el;
  for (const child of el.childNodes || []) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function getReactProps(el: MockDomElement): Record<string, unknown> {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  return key ? ((el as unknown as Record<string, unknown>)[key] as Record<string, unknown>) : {};
}

function setInputValue(el: MockDomElement, value: string): void {
  el.value = value;
  const props = getReactProps(el);
  if (typeof props.onChange === 'function') {
    (props.onChange as (ev: { target: { value: string }; currentTarget: { value: string } }) => void)({
      target: { value },
      currentTarget: { value },
    });
  }
}

function clickElement(el: MockDomElement): void {
  const props = getReactProps(el);
  if (typeof props.onClick === 'function') {
    (props.onClick as (ev: { preventDefault: () => void; stopPropagation: () => void }) => void)({
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    return;
  }
  el.click();
}

function submitForm(formEl: MockDomElement): void {
  const props = getReactProps(formEl);
  if (typeof props.onSubmit === 'function') {
    (props.onSubmit as (ev: { preventDefault: () => void }) => void)({
      preventDefault: () => {},
    });
    return;
  }
  formEl.dispatchEvent({ type: 'submit', preventDefault: () => {} });
}

// --- Google Maps Mock SDK Tracker ---
interface CreatedMarker {
  options: Record<string, unknown>;
  listeners: Record<string, () => void>;
  removedListeners: string[];
  setMap: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  getPosition: () => { lat: () => number; lng: () => number };
  addListener: (event: string, cb: () => void) => { remove: () => void };
}

interface CreatedMap {
  options: Record<string, unknown>;
  listeners: Record<string, (e: { latLng?: { lat: () => number; lng: () => number } }) => void>;
  removedListeners: string[];
  panTo: ReturnType<typeof vi.fn>;
  getZoom: () => number;
  setZoom: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  addListener: (
    event: string,
    cb: (e: { latLng?: { lat: () => number; lng: () => number } }) => void
  ) => { remove: () => void };
}

function createFakeMapsSdk() {
  const createdMaps: CreatedMap[] = [];
  const createdMarkers: CreatedMarker[] = [];

  const sdk = {
    Map: vi.fn().mockImplementation(function (_el: unknown, opts: Record<string, unknown>) {
      const mapObj: CreatedMap = {
        options: opts,
        listeners: {},
        removedListeners: [],
        panTo: vi.fn(),
        getZoom: () => 14,
        setZoom: vi.fn(),
        fitBounds: vi.fn(),
        addListener: (event, cb) => {
          mapObj.listeners[event] = cb;
          return {
            remove: () => {
              mapObj.removedListeners.push(event);
              delete mapObj.listeners[event];
            },
          };
        },
      };
      createdMaps.push(mapObj);
      return mapObj;
    }),
    Marker: vi.fn().mockImplementation(function (opts: Record<string, unknown>) {
      let currentPos = opts.position as { lat: (() => number) | number; lng: (() => number) | number };
      const markerObj: CreatedMarker = {
        options: opts,
        listeners: {},
        removedListeners: [],
        setMap: vi.fn(),
        setPosition: vi.fn((pos) => {
          currentPos = pos;
        }),
        getPosition: () => ({
          lat: () => (typeof currentPos.lat === 'function' ? currentPos.lat() : currentPos.lat),
          lng: () => (typeof currentPos.lng === 'function' ? currentPos.lng() : currentPos.lng),
        }),
        addListener: (event, cb) => {
          markerObj.listeners[event] = cb;
          return {
            remove: () => {
              markerObj.removedListeners.push(event);
              delete markerObj.listeners[event];
            },
          };
        },
      };
      createdMarkers.push(markerObj);
      return markerObj;
    }),
    LatLng: vi.fn().mockImplementation(function (lat: number, lng: number) {
      return { lat: () => lat, lng: () => lng };
    }),
    LatLngBounds: vi.fn().mockImplementation(function () {
      return { extend: vi.fn(), isEmpty: () => false };
    }),
    Animation: { DROP: 'DROP', BOUNCE: 'BOUNCE' },
  };

  return { sdk, createdMaps, createdMarkers };
}

// --- Hoisted Mocks ---
const hoisted = vi.hoisted(() => ({
  pushRoute: vi.fn(),
  goBack: vi.fn(),
  fetchDiscoveryEvents: vi.fn(),
  fetchEventDetail: vi.fn(),
  getMyActiveTicket: vi.fn(),
  announcementsList: vi.fn(),
  commentsList: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
    isPluginAvailable: () => false,
  },
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) },
}));

vi.mock('../../mobile/src/context/NavigationContext', () => ({
  useNavigation: () => ({
    activeTab: 'explore',
    activeDetail: null,
    currentRoute: null,
    tabStacks: { explore: [], activity: [], host: [], profile: [] },
    selectTab: vi.fn(),
    openTicketDetail: vi.fn(),
    openAppointmentDetail: vi.fn(),
    pushRoute: hoisted.pushRoute,
    popRoute: vi.fn(),
    replaceRoute: vi.fn(),
    returnToTab: vi.fn(),
    goBack: hoisted.goBack,
    registerModal: vi.fn(() => () => {}),
  }),
  useOptionalNavigation: () => ({
    pushRoute: hoisted.pushRoute,
  }),
}));

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid_host_1', isAnonymous: false, displayName: 'Host One' },
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: true,
    signInAnonymously: vi.fn(),
    ensureAnonymousUser: vi.fn(),
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    getIdToken: vi.fn(),
    clearError: vi.fn(),
  }),
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: () => ({ isConfigured: true, auth: null, firestore: null, storage: null }),
  getMobileFirestore: () => null,
  getMobileStorage: () => null,
}));

vi.mock('../../mobile/src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mobile/src/lib/api')>();
  return {
    ...actual,
    fetchDiscoveryEvents: (...args: unknown[]) => hoisted.fetchDiscoveryEvents(...args),
    fetchEventDetail: (...args: unknown[]) => hoisted.fetchEventDetail(...args),
    trpc: {
      tickets: {
        getMyActiveTicket: {
          query: (...args: unknown[]) => hoisted.getMyActiveTicket(...args),
        },
      },
      announcements: {
        list: {
          query: (...args: unknown[]) => hoisted.announcementsList(...args),
        },
        react: { mutate: vi.fn() },
      },
      comments: {
        list: {
          query: (...args: unknown[]) => hoisted.commentsList(...args),
        },
        post: { mutate: vi.fn() },
      },
    },
  };
});

vi.mock('../../mobile/src/hooks/useMyTickets', () => ({
  useMyTickets: () => ({
    activeTickets: [],
    historyTickets: [],
    appointments: [],
    loading: false,
    isRefreshing: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock('../../mobile/src/hooks/useEventRatings', () => ({
  RATING_COMMENT_MAX_LENGTH: 500,
  useEventRatings: () => ({
    summary: { eventId: 'evt_1', average: 4.5, count: 2, userRating: null, canRate: false, eligibleTicketId: null },
    reviews: [],
    nextCursor: null,
    loadingSummary: false,
    loadingReviews: false,
    loadingMore: false,
    submitting: false,
    error: null,
    submitError: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
    submitRating: vi.fn(),
    clearSubmitError: vi.fn(),
  }),
}));

vi.mock('../../mobile/src/components/auth/MobileAuthModal', () => ({
  MobileAuthModal: () => null,
}));

import {
  getMobileGoogleMapsApiKey,
  loadGoogleMaps,
  loadMobileGoogleMaps,
} from '../../mobile/src/lib/maps';
import { ExploreScreen } from '../../mobile/src/screens/ExploreScreen';
import { EventDetailScreen } from '../../mobile/src/screens/EventDetailScreen';
import { HostEventForm } from '../../mobile/src/components/host/HostEventForm';
import type { DiscoveryEventItem, EventDetailItem, HostEditableEvent } from '../../mobile/src/lib/api';

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeDiscoveryEvent(
  id: string,
  overrides: Partial<DiscoveryEventItem> = {}
): DiscoveryEventItem {
  return {
    id,
    title: `Event ${id}`,
    hostDisplayName: 'Host One',
    description: 'Description text',
    category: 'CLINIC',
    status: 'ACTIVE',
    coverImageUrl: null,
    youtubeVideoUrl: null,
    supportedModes: ['LIVE_QUEUE'],
    location: {
      placeName: `Venue ${id}`,
      address: '100 Main St',
      lat: 23.8103,
      lng: 90.4125,
    },
    schedule: { type: 'RECURRING', timezone: 'UTC' },
    ratingMetrics: { average: 4.5, count: 3 },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeDetailEvent(
  id: string,
  location: EventDetailItem['location']
): EventDetailItem {
  return {
    id,
    hostDisplayName: 'Host One',
    title: `Detail ${id}`,
    description: 'Walk-in consultations',
    category: 'CLINIC',
    status: 'ACTIVE',
    coverImageUrl: null,
    youtubeVideoUrl: null,
    supportedModes: ['LIVE_QUEUE'],
    location,
    schedule: { type: 'RECURRING', timezone: 'UTC', rules: [] },
    defaultQueueConfig: { tokenPrefix: 'A', defaultServiceTimeMins: 10 },
    defaultApptConfig: null,
    intakeSchema: [],
    ratingMetrics: { average: 4.8, count: 5 },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Phase R2-D — Mobile Maps & Location Parity', () => {
  let container: MockDomElement;
  let root: ReturnType<typeof createRoot> | null;
  let originalOnLineDescriptor: PropertyDescriptor | undefined;
  let originalMapsEnv: unknown;

  beforeEach(() => {
    vi.clearAllMocks();
    originalMapsEnv = (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
    originalOnLineDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    delete (globalThis as { google?: unknown }).google;
    mockHead.childNodes.length = 0;

    hoisted.getMyActiveTicket.mockResolvedValue(null);
    hoisted.announcementsList.mockResolvedValue({ announcements: [] });
    hoisted.commentsList.mockResolvedValue({ comments: [] });
    hoisted.fetchDiscoveryEvents.mockResolvedValue({ items: [], nextCursor: null });

    container = mockDoc.createElement('div');
    root = createRoot(container as unknown as HTMLElement);
  });

  afterEach(async () => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(navigator, 'onLine', originalOnLineDescriptor);
    } else {
      delete (navigator as unknown as { onLine?: boolean }).onLine;
    }
    if (originalMapsEnv === undefined) {
      delete (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
    } else {
      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = originalMapsEnv;
    }
    delete (globalThis as { google?: unknown }).google;
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
  });

  describe('1. Mobile Google Maps Loader', () => {
    it('reads VITE_GOOGLE_MAPS_API_KEY, returns unconfigured when missing, and handles offline state without injecting script', async () => {
      delete (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
      expect(getMobileGoogleMapsApiKey()).toBe('');

      const unconfigured = await loadMobileGoogleMaps();
      expect(unconfigured).toEqual({ status: 'unconfigured', sdk: null });
      expect(mockHead.childNodes).toHaveLength(0);

      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = 'AIza_test_placeholder';
      expect(getMobileGoogleMapsApiKey()).toBe('AIza_test_placeholder');

      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      const offline = await loadMobileGoogleMaps();
      expect(offline.status).toBe('offline');
      expect(offline.sdk).toBeNull();
      expect(mockHead.childNodes).toHaveLength(0);
    });

    it('handles script failure on first attempt, then loads script once across concurrent consumers', async () => {
      // Failure case resets loadPromise so retry can succeed cleanly
      const failPromise = loadGoogleMaps('AIza_test_retry');
      expect(mockHead.childNodes).toHaveLength(1);
      const failedScript = mockHead.childNodes[0];
      failedScript.onerror?.('Script failed');
      await expect(failPromise).rejects.toThrow('Script failed');

      // Remove dead script element so shared loader can inject fresh script cleanly
      mockHead.childNodes.length = 0;

      const fake = createFakeMapsSdk();
      const p1 = loadGoogleMaps('AIza_test_concurrent');
      const p2 = loadGoogleMaps('AIza_test_concurrent');
      expect(mockHead.childNodes).toHaveLength(1);

      (globalThis as { google?: unknown }).google = { maps: fake.sdk };
      mockHead.childNodes[0].onload?.();

      const [sdk1, sdk2] = await Promise.all([p1, p2]);
      expect(sdk1).toBe(fake.sdk);
      expect(sdk2).toBe(fake.sdk);
    });
  });

  describe('2. Explore Screen List / Map Toggle & Filtering', () => {
    it('toggles between List and Map views, filters invalid/duplicate coords, opens preview CTA, and filters dynamically', async () => {
      const fake = createFakeMapsSdk();
      (globalThis as { google?: unknown }).google = { maps: fake.sdk };
      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = 'AIza_test_explore';

      const valid1 = makeDiscoveryEvent('evt_a', {
        title: 'Clinic Alpha',
        supportedModes: ['LIVE_QUEUE'],
        location: { placeName: 'Building A', lat: 23.81, lng: 90.41 },
      });
      const duplicate1 = makeDiscoveryEvent('evt_a', {
        title: 'Clinic Alpha Duplicate',
        location: { placeName: 'Building A', lat: 23.81, lng: 90.41 },
      });
      const valid2 = makeDiscoveryEvent('evt_b', {
        title: 'Salon Beta',
        supportedModes: ['APPOINTMENT'],
        location: { placeName: 'Suite 200', lat: 23.82, lng: 90.42 },
      });
      const invalidNaN = makeDiscoveryEvent('evt_nan', {
        title: 'Broken Coords',
        location: { placeName: 'Nowhere', lat: Number.NaN, lng: 90.0 },
      });
      const missingCoords = makeDiscoveryEvent('evt_nopin', {
        title: 'Virtual Advising',
        location: { placeName: 'Online' },
      });

      await act(async () => {
        root!.render(
          <ExploreScreen
            initialStateOverride={{
              loading: false,
              error: null,
              events: [valid1, duplicate1, valid2, invalidNaN, missingCoords],
              nextCursor: null,
            }}
          />
        );
        await flushMicrotasks();
      });

      // Default list view shows event cards
      expect(findByTestId(container, 'discovery-events-list') !== null).toBe(true);
      expect(findByTestId(container, 'mobile-discovery-map') === null).toBe(true);

      // Switch to Map view
      await act(async () => {
        clickElement(findByTestId(container, 'toggle-map-view')!);
        await flushMicrotasks();
      });

      expect(findByTestId(container, 'mobile-discovery-map') !== null).toBe(true);
      expect(collectText(findByTestId(container, 'discovery-map-count'))).toContain('2 venues on map');
      expect(collectText(findByTestId(container, 'missing-coordinates-notice'))).toContain('2 without map pins');
      // Only 2 unique valid markers (evt_a once, evt_b once; evt_nan & evt_nopin excluded)
      expect(fake.createdMarkers).toHaveLength(2);

      // Tap first marker -> opens compact preview card & opens EventDetail on CTA click
      await act(async () => {
        fake.createdMarkers[0].listeners.click();
      });
      expect(collectText(findByTestId(container, 'marker-event-preview'))).toContain('Clinic Alpha');
      await act(async () => {
        clickElement(findByTestId(container, 'marker-preview-cta')!);
      });
      expect(hoisted.pushRoute).toHaveBeenCalledWith({ name: 'event-detail', eventId: 'evt_a' });

      // Filtering by Appointment hides Clinic Alpha preview & marker cleanly
      await act(async () => {
        clickElement(findByTestId(container, 'mode-filter-appointment')!);
      });
      expect(findByTestId(container, 'marker-event-preview') === null).toBe(true);
      expect(fake.createdMarkers[0].setMap).toHaveBeenCalledWith(null);
      expect(collectText(findByTestId(container, 'discovery-map-count'))).toContain('1 venue on map');

      // Filter with no matching results shows empty map state + Switch to List View works
      await act(async () => {
        setInputValue(findById(container, 'mobile-event-search')!, 'ZzzzzNoMatch');
      });
      expect(findByTestId(container, 'discovery-map-empty-state') !== null).toBe(true);

      await act(async () => {
        clickElement(findByTestId(container, 'toggle-list-view')!);
      });
      expect(findByTestId(container, 'discovery-empty-filter') !== null).toBe(true);
    });

    it('shows unconfigured fallback when API key is missing and cleans up markers on unmount', async () => {
      delete (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
      const ev = makeDiscoveryEvent('evt_keyless');

      await act(async () => {
        root!.render(
          <ExploreScreen
            initialViewMode="map"
            initialStateOverride={{
              loading: false,
              error: null,
              events: [ev],
              nextCursor: null,
            }}
          />
        );
        await flushMicrotasks();
      });

      expect(findByTestId(container, 'discovery-map-unconfigured') !== null).toBe(true);
      await act(async () => {
        clickElement(findByTestId(container, 'map-fallback-switch-to-list')!);
      });
      expect(findByTestId(container, 'discovery-events-list') !== null).toBe(true);

      // Switch back to Map view after restoring Maps SDK & verify unmount cleans up markers/listeners
      const fake = createFakeMapsSdk();
      (globalThis as { google?: unknown }).google = { maps: fake.sdk };
      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = 'AIza_test_cleanup';

      await act(async () => {
        clickElement(findByTestId(container, 'toggle-map-view')!);
        await flushMicrotasks();
      });
      expect(fake.createdMarkers).toHaveLength(1);

      await act(async () => {
        root!.unmount();
        root = null;
      });
      expect(fake.createdMarkers[0].removedListeners).toContain('click');
      expect(fake.createdMarkers[0].setMap).toHaveBeenCalledWith(null);

      // Verify offline fallback in Map view + reinitialization when mounted cleanly
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      delete (globalThis as { google?: unknown }).google;
      root = createRoot(container as unknown as HTMLElement);
      await act(async () => {
        root!.render(
          <ExploreScreen
            initialViewMode="map"
            initialStateOverride={{
              loading: false,
              error: null,
              events: [ev],
              nextCursor: null,
            }}
          />
        );
        await flushMicrotasks();
      });
      expect(findByTestId(container, 'discovery-map-offline') !== null).toBe(true);
    });
  });

  describe('3. Event Detail Embedded Venue Map & Navigation Cleanup', () => {
    it('renders venue map with directions link, cleans up when switching events, and falls back when unpinned/keyless', async () => {
      const fake = createFakeMapsSdk();
      (globalThis as { google?: unknown }).google = { maps: fake.sdk };
      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = 'AIza_test_detail';

      hoisted.fetchEventDetail.mockResolvedValueOnce(
        makeDetailEvent('evt_detail_1', {
          placeName: 'Diagnostic Wing',
          address: '42 Science Park',
          lat: 23.81,
          lng: 90.41,
        })
      );

      await act(async () => {
        root!.render(<EventDetailScreen eventId="evt_detail_1" originatingTab="explore" />);
        await flushMicrotasks();
      });

      expect(findByTestId(container, 'mobile-venue-map') !== null).toBe(true);
      expect(fake.createdMarkers).toHaveLength(1);
      const dirLink1 = findByTestId(container, 'event-directions-link')!;
      expect(dirLink1.getAttribute('href')).toBe(
        'https://www.google.com/maps/dir/?api=1&destination=23.81,90.41'
      );

      // Navigate to second event -> previous marker cleaned up, no-coords fallback + search URL preserved
      hoisted.fetchEventDetail.mockResolvedValueOnce(
        makeDetailEvent('evt_detail_2', {
          placeName: 'Community Library',
          address: '99 Oak St',
        })
      );

      await act(async () => {
        root!.render(<EventDetailScreen eventId="evt_detail_2" originatingTab="explore" />);
        await flushMicrotasks();
      });

      expect(fake.createdMarkers[0].setMap).toHaveBeenCalledWith(null);
      expect(findByTestId(container, 'venue-map-no-coords') !== null).toBe(true);
      const dirLink2 = findByTestId(container, 'event-directions-link')!;
      expect(dirLink2.getAttribute('href')).toBe(
        'https://www.google.com/maps/search/?api=1&query=Community%20Library%2C%2099%20Oak%20St'
      );

      // Navigating back to a coordinate event without key shows unconfigured map fallback cleanly
      delete (globalThis as { google?: unknown }).google;
      delete (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
      hoisted.fetchEventDetail.mockResolvedValueOnce(
        makeDetailEvent('evt_detail_3', {
          placeName: 'City Hall',
          lat: 23.83,
          lng: 90.43,
        })
      );

      await act(async () => {
        root!.render(<EventDetailScreen eventId="evt_detail_3" originatingTab="explore" />);
        await flushMicrotasks();
      });

      expect(findByTestId(container, 'venue-map-unconfigured') !== null).toBe(true);
      expect(findByTestId(container, 'event-directions-link')!.getAttribute('href')).toBe(
        'https://www.google.com/maps/dir/?api=1&destination=23.83,90.43'
      );
    });
  });

  describe('4. Host Event Form Location Picker & Coordinate Synchronization', () => {
    it('initializes edit coordinates, syncs pin clicks/drags & manual entry, preserves coords when Maps missing/offline, and submits pinned values', async () => {
      const fake = createFakeMapsSdk();
      (globalThis as { google?: unknown }).google = { maps: fake.sdk };
      (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY = 'AIza_test_picker';

      const initialEditEvent: HostEditableEvent = {
        id: 'evt_edit_map_1',
        hostUserId: 'uid_host_1',
        hostDisplayName: 'Host One',
        title: 'Mobile Health Camp',
        description: 'Community screening.',
        category: 'CLINIC',
        status: 'ACTIVE',
        coverImageUrl: null,
        youtubeVideoUrl: null,
        supportedModes: ['LIVE_QUEUE'],
        location: { placeName: 'Square Plaza', address: '1 Plaza Rd', lat: 23.81, lng: 90.41 },
        timezone: 'UTC',
        schedule: { type: 'RECURRING', timezone: 'UTC', rules: [], exceptions: [] },
        defaultQueueConfig: { tokenPrefix: 'A', defaultServiceTimeMins: 8 },
        defaultApptConfig: null,
        intakeSchema: [],
        ratingMetrics: { average: 0, count: 0 },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };

      const onSubmitUpdate = vi.fn().mockResolvedValue(undefined);

      await act(async () => {
        root!.render(
          <HostEventForm
            mode="edit"
            initialEvent={initialEditEvent}
            onSubmitUpdate={onSubmitUpdate}
            submitLabel="Save Changes"
          />
        );
        await flushMicrotasks();
      });

      const latInput = findById(container, 'host-lat')!;
      const lngInput = findById(container, 'host-lng')!;
      expect(latInput.value).toBe('23.81');
      expect(lngInput.value).toBe('90.41');
      expect(fake.createdMaps[0].options.center).toEqual({ lat: 23.81, lng: 90.41 });
      expect(fake.createdMarkers).toHaveLength(1);

      // Clicking map moves pin & updates form inputs
      await act(async () => {
        fake.createdMaps[0].listeners.click({
          latLng: { lat: () => 24.1234567, lng: () => 91.7654321 },
        });
      });
      expect(latInput.value).toBe('24.123457');
      expect(lngInput.value).toBe('91.765432');

      // Dragging marker updates form inputs too
      await act(async () => {
        fake.createdMarkers[0].setPosition({ lat: () => 25.5, lng: () => 92.25 });
        fake.createdMarkers[0].listeners.dragend();
      });
      expect(latInput.value).toBe('25.5');
      expect(lngInput.value).toBe('92.25');

      // Manual coordinate edit moves marker & submits manual coordinates
      await act(async () => {
        setInputValue(latInput, '22.3569');
        setInputValue(lngInput, '91.7832');
      });
      expect(fake.createdMarkers[0].setPosition).toHaveBeenCalled();

      await act(async () => {
        submitForm(container.childNodes[0]!);
        await flushMicrotasks();
      });

      expect(onSubmitUpdate).toHaveBeenCalledTimes(1);
      expect(onSubmitUpdate.mock.calls[0][0].location).toEqual({
        placeName: 'Square Plaza',
        address: '1 Plaza Rd',
        lat: 22.3569,
        lng: 91.7832,
      });

      // Unmount cleans up map & marker listeners
      await act(async () => {
        root!.unmount();
      });
      expect(fake.createdMaps[0].removedListeners).toContain('click');
      expect(fake.createdMarkers[0].removedListeners).toContain('dragend');

      // Re-mount without Maps key (fallback) -> existing coordinates MUST NOT be erased
      delete (globalThis as { google?: unknown }).google;
      delete (import.meta.env as Record<string, unknown>).VITE_GOOGLE_MAPS_API_KEY;
      root = createRoot(container as unknown as HTMLElement);
      const onSubmitEditFallback = vi.fn().mockResolvedValue(undefined);

      await act(async () => {
        root!.render(
          <HostEventForm
            mode="edit"
            initialEvent={initialEditEvent}
            onSubmitUpdate={onSubmitEditFallback}
            submitLabel="Save Changes"
          />
        );
        await flushMicrotasks();
      });

      expect(findByTestId(container, 'picker-map-unconfigured') !== null).toBe(true);
      expect(findById(container, 'host-lat')!.value).toBe('23.81');
      expect(findById(container, 'host-lng')!.value).toBe('90.41');
    });
  });
});
