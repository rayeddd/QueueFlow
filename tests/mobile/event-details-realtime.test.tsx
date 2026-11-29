import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// --- Minimal Mock DOM for React 19 createRoot in node environment ---
type MockEventHandler = (event?: unknown) => void;
interface MockDomElement {
  nodeType: number;
  tagName: string;
  ownerDocument: unknown;
  parentNode: MockDomElement | null;
  parentElement: MockDomElement | null;
  style: Record<string, unknown>;
  childNodes: MockDomElement[];
  attributes: Record<string, string>;
  nodeValue?: string;
  __eventListeners: Record<string, MockEventHandler[]>;
  addEventListener: (event: string, handler: MockEventHandler) => void;
  removeEventListener: (event: string, handler: MockEventHandler) => void;
  dispatchEvent: (eventObj?: { type: string; target?: unknown; currentTarget?: unknown; stopPropagation?: () => void; preventDefault?: () => void }) => boolean;
  click: () => void;
  appendChild: (child: MockDomElement) => MockDomElement;
  removeChild: (child: MockDomElement) => MockDomElement;
  insertBefore: (child: MockDomElement, refChild?: MockDomElement | null) => MockDomElement;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
  getAttribute: (name: string) => string | null;
  [key: string]: unknown;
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
    },
    removeAttribute: (name) => {
      delete attrs[name];
    },
    getAttribute: (name) => attrs[name] ?? null,
  };
  return el;
}

const mockDoc = {
  nodeType: 9,
  nodeName: '#document',
  defaultView: globalThis,
  activeElement: null,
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
  const ownText = typeof n.textContent === 'string' ? n.textContent : '';
  const childrenText = (n.childNodes || []).map(collectText).join(' ');
  return [ownText, childrenText].filter(Boolean).join(' ');
}

function findElements(node: unknown, predicate: (el: MockDomElement) => boolean): MockDomElement[] {
  const results: MockDomElement[] = [];
  if (!node || typeof node !== 'object') return results;
  const el = node as MockDomElement;
  if (el.nodeType === 1 && predicate(el)) results.push(el);
  for (const child of el.childNodes || []) {
    results.push(...findElements(child, predicate));
  }
  return results;
}

// --- Firestore & API Mocks ---
interface SnapshotRegistration {
  path: string;
  onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void;
  onError?: (err: Error) => void;
  unsubscribe: ReturnType<typeof vi.fn>;
}

const snapshotRegs: SnapshotRegistration[] = [];
let mockFirestoreInstance: object | null = { __mockDb: true };

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  query: (col: { path: string }) => ({ path: col.path }),
  orderBy: () => ({}),
  limit: () => ({}),
  onSnapshot: (
    q: { path: string },
    onNext: SnapshotRegistration['onNext'],
    onError?: SnapshotRegistration['onError']
  ) => {
    const unsubscribe = vi.fn();
    snapshotRegs.push({ path: q.path, onNext, onError, unsubscribe });
    return unsubscribe;
  },
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirestore: () => mockFirestoreInstance,
}));

const mockFetchEventDetail = vi.fn();
const mockGetMyActiveTicket = vi.fn();
const mockAnnouncementsList = vi.fn();
const mockCommentsList = vi.fn();
const mockAnnReact = vi.fn();

vi.mock('../../mobile/src/lib/api', () => ({
  fetchEventDetail: (...args: unknown[]) => mockFetchEventDetail(...args),
  isAppointmentEvent: (evt: { supportedModes?: string[] }) =>
    Boolean(evt.supportedModes?.includes('APPOINTMENT')),
  isLiveQueueEvent: (evt: { supportedModes?: string[] }) =>
    !evt.supportedModes || evt.supportedModes.includes('LIVE_QUEUE'),
  trpc: {
    tickets: {
      getMyActiveTicket: { query: (...args: unknown[]) => mockGetMyActiveTicket(...args) },
    },
    announcements: {
      list: { query: (...args: unknown[]) => mockAnnouncementsList(...args) },
      react: { mutate: (...args: unknown[]) => mockAnnReact(...args) },
    },
    comments: {
      list: { query: (...args: unknown[]) => mockCommentsList(...args) },
      post: { mutate: vi.fn() },
    },
  },
}));

vi.mock('../../mobile/src/hooks/useMyTickets', () => ({
  useMyTickets: vi.fn().mockReturnValue({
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
  useEventRatings: vi.fn().mockReturnValue({
    summary: { eventId: 'evt-rt-1', average: 4.5, count: 1, userRating: null, canRate: false, eligibleTicketId: null },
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

let mockAuthState: { user: { uid: string; isAnonymous: boolean } | null; isAnonymous: boolean } = {
  user: { uid: 'att-user-1', isAnonymous: false },
  isAnonymous: false,
};

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockAuthState.user,
    loading: false,
    error: null,
    isAnonymous: mockAuthState.isAnonymous,
    isAuthenticated: Boolean(mockAuthState.user && !mockAuthState.isAnonymous),
    signInAnonymously: vi.fn(),
    ensureAnonymousUser: vi.fn(),
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    getIdToken: vi.fn(),
    clearError: vi.fn(),
  }),
}));

import { EventDetailScreen } from '../../mobile/src/screens/EventDetailScreen';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';

const SAMPLE_EVENT = {
  id: 'evt-rt-1',
  hostDisplayName: 'Dr. Rivera',
  title: 'Realtime Clinic Event',
  description: 'Event detail realtime test.',
  category: 'CLINIC',
  coverImageUrl: null,
  youtubeVideoUrl: null,
  status: 'ACTIVE',
  supportedModes: ['LIVE_QUEUE'],
  location: { placeName: 'Main Hall' },
  schedule: { type: 'RECURRING', timezone: 'UTC', rules: [] },
  intakeSchema: [],
  ratingMetrics: { average: 4.5, count: 1 },
  createdAt: '2026-11-01T10:00:00Z',
};

describe('AUD-11 — Mobile EventDetailScreen Realtime Announcements & Comments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    snapshotRegs.length = 0;
    mockFirestoreInstance = { __mockDb: true };
    mockAuthState = {
      user: { uid: 'att-user-1', isAnonymous: false },
      isAnonymous: false,
    };
    mockFetchEventDetail.mockResolvedValue(SAMPLE_EVENT);
    mockGetMyActiveTicket.mockResolvedValue(null);
    mockAnnouncementsList.mockResolvedValue({ announcements: [] });
    mockCommentsList.mockResolvedValue({ comments: [] });
  });

  afterEach(() => {
    snapshotRegs.length = 0;
  });

  async function mountScreen(eventId = 'evt-rt-1') {
    const container = createMockElement('DIV');
    container.ownerDocument = mockDoc;
    const root = createRoot(container as unknown as HTMLElement);

    await act(async () => {
      root.render(
        <NavigationProvider initialTab="explore">
          <EventDetailScreen eventId={eventId} originatingTab="explore" />
        </NavigationProvider>
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    return {
      container,
      rerender: async () => {
        await act(async () => {
          root.render(
            <NavigationProvider initialTab="explore">
              <EventDetailScreen eventId={eventId} originatingTab="explore" />
            </NavigationProvider>
          );
        });
        await act(async () => {
          await Promise.resolve();
        });
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('subscribes to Firestore announcements and comments, updates UI live, preserves reactions, and unsubscribes on unmount', async () => {
    const view = await mountScreen('evt-rt-1');

    const annReg = snapshotRegs.find((r) => r.path === 'events/evt-rt-1/announcements');
    const cmtReg = snapshotRegs.find((r) => r.path === 'events/evt-rt-1/comments');
    expect(annReg).toBeDefined();
    expect(cmtReg).toBeDefined();
    // Comments did not fall back to one-shot REST query while Firestore listener is active
    expect(mockCommentsList).not.toHaveBeenCalled();

    // Push live snapshot updates
    await act(async () => {
      annReg!.onNext({
        docs: [
          {
            id: 'ann_1',
            data: () => ({
              authorId: 'host_1',
              authorDisplayName: 'Dr. Rivera',
              text: 'Room changed to B202',
              metrics: { likeCount: 2, dislikeCount: 0 },
              createdAt: { toDate: () => new Date('2026-11-28T10:00:00Z') },
            }),
          },
        ],
      });
      cmtReg!.onNext({
        docs: [
          {
            id: 'cmt_1',
            data: () => ({
              userId: 'user_2',
              authorDisplayName: 'Bob',
              content: 'On my way!',
              createdAt: '2026-11-28T10:01:00Z',
              isHost: false,
            }),
          },
        ],
      });
    });

    let rendered = collectText(view.container);
    expect(rendered).toContain('Room changed to B202');
    expect(rendered).toContain('On my way!');

    // User reacts LIKE to ann_1 -> preserves userReaction when another snapshot arrives with updated count
    mockAnnReact.mockResolvedValueOnce({
      announcementId: 'ann_1',
      userReaction: 'LIKE',
      metrics: { likeCount: 3, dislikeCount: 0 },
    });

    const annSection = findElements(
      view.container,
      (el) => el.getAttribute('data-testid') === 'event-detail-announcements'
    )[0];
    const buttons = findElements(annSection, (el) => el.tagName === 'BUTTON');
    await act(async () => {
      buttons[0].click();
      await Promise.resolve();
    });

    await act(async () => {
      annReg!.onNext({
        docs: [
          {
            id: 'ann_1',
            data: () => ({
              authorId: 'host_1',
              authorDisplayName: 'Dr. Rivera',
              content: 'Room changed to B202 — doors open now',
              metrics: { likeCount: 4, dislikeCount: 0 },
              createdAt: '2026-11-28T10:00:00Z',
            }),
          },
        ],
      });
    });

    rendered = collectText(view.container);
    expect(rendered).toContain('Room changed to B202 — doors open now');
    expect(rendered).toContain('4');
    // Cached LIKE active styling survives subsequent snapshot updates
    const likeBtnAfter = findElements(
      view.container,
      (el) => el.getAttribute('data-testid') === 'event-detail-announcements'
    )[0];
    const likeButtons = findElements(likeBtnAfter, (el) => el.tagName === 'BUTTON');
    expect(likeButtons[0].getAttribute('class') || '').toContain('bg-cyan-500/20');

    view.unmount();
    expect(annReg!.unsubscribe).toHaveBeenCalledTimes(1);
    expect(cmtReg!.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('reloads active ticket summary when authenticated user changes after initial mount', async () => {
    mockAuthState = { user: null, isAnonymous: false };
    const view = await mountScreen('evt-rt-1');
    expect(mockGetMyActiveTicket).not.toHaveBeenCalled();

    mockAuthState = { user: { uid: 'att-signed-in', isAnonymous: false }, isAnonymous: false };
    mockGetMyActiveTicket.mockResolvedValueOnce({
      ticketId: 'tkt_active_1',
      status: 'WAITING',
      type: 'LIVE_QUEUE',
      displayToken: 'A5',
    });
    await view.rerender();

    expect(mockGetMyActiveTicket).toHaveBeenCalledWith({ eventId: 'evt-rt-1' });
    expect(collectText(view.container)).toContain('A5');

    view.unmount();
  });

  it('falls back once to tRPC list queries when Firestore listener errors', async () => {
    mockAnnouncementsList.mockResolvedValue({
      announcements: [
        {
          id: 'ann_fb',
          eventId: 'evt-rt-1',
          authorId: 'host_1',
          authorDisplayName: 'Dr. Rivera',
          content: 'Fallback announcement',
          metrics: { likeCount: 1, dislikeCount: 0 },
          userReaction: null,
          createdAt: '2026-11-28T10:00:00Z',
        },
      ],
    });
    mockCommentsList.mockResolvedValue({
      comments: [
        {
          id: 'cmt_fb',
          eventId: 'evt-rt-1',
          userId: 'u_fb',
          authorDisplayName: 'Charlie',
          authorUsername: null,
          content: 'Fallback comment',
          createdAt: '2026-11-28T10:02:00Z',
          isHost: false,
        },
      ],
    });

    const view = await mountScreen('evt-rt-1');
    const annReg = snapshotRegs.find((r) => r.path === 'events/evt-rt-1/announcements')!;
    const cmtReg = snapshotRegs.find((r) => r.path === 'events/evt-rt-1/comments')!;

    await act(async () => {
      annReg.onError?.(new Error('permission-denied'));
      cmtReg.onError?.(new Error('unavailable'));
      await Promise.resolve();
      await Promise.resolve();
    });

    const text = collectText(view.container);
    expect(text).toContain('Fallback announcement');
    expect(text).toContain('Fallback comment');

    view.unmount();
  });
});
