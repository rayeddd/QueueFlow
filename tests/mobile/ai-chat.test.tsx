import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

// --- Minimal Mock DOM for React 19 createRoot in node environment ---
type MockEventHandler = (event?: unknown) => void;
interface MockDomElement {
  nodeType: number;
  nodeName: string;
  tagName: string;
  href?: string;
  ownerDocument: unknown;
  parentNode: MockDomElement | null;
  parentElement: MockDomElement | null;
  style: Record<string, unknown>;
  childNodes: MockDomElement[];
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
      if (name === 'href') el.href = String(value);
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
  return [own, parts.join('')].filter(Boolean).join(' ');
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

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

const hoisted = vi.hoisted(() => ({
  authUser: {
    uid: 'mobile_uid_1',
    getIdToken: vi.fn().mockResolvedValue('mobile-id-token-1'),
  } as { uid: string; getIdToken: ReturnType<typeof vi.fn> } | null,
  ensureAnonymousUserMock: vi.fn(),
  pushRouteMock: vi.fn(),
  goBackMock: vi.fn(),
  selectTabMock: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isPluginAvailable: vi.fn().mockReturnValue(false),
    isNativePlatform: vi.fn().mockReturnValue(false),
    getPlatform: vi.fn().mockReturnValue('web'),
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
    minimizeApp: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: () => ({
    app: null,
    auth: { currentUser: hoisted.authUser },
    firestore: null,
    isConfigured: true,
  }),
}));

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => ({
    user: hoisted.authUser,
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: Boolean(hoisted.authUser),
    signInAnonymously: vi.fn(),
    ensureAnonymousUser: hoisted.ensureAnonymousUserMock,
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    getIdToken: vi.fn(async () => (hoisted.authUser ? hoisted.authUser.getIdToken() : null)),
    clearError: vi.fn(),
  }),
}));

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

vi.mock('../../mobile/src/context/NavigationContext', async () => {
  const actual = await vi.importActual<typeof import('../../mobile/src/context/NavigationContext')>(
    '../../mobile/src/context/NavigationContext'
  );
  return {
    ...actual,
    useNavigation: () => ({
      activeTab: 'explore',
      activeDetail: null,
      currentRoute: null,
      tabStacks: actual.createEmptyTabStacks(),
      selectTab: hoisted.selectTabMock,
      openTicketDetail: vi.fn(),
      openAppointmentDetail: vi.fn(),
      pushRoute: hoisted.pushRouteMock,
      popRoute: vi.fn(),
      replaceRoute: vi.fn(),
      returnToTab: vi.fn(),
      goBack: hoisted.goBackMock,
      registerModal: vi.fn(() => () => {}),
    }),
    useOptionalNavigation: () => ({
      activeTab: 'explore',
      activeDetail: null,
      currentRoute: null,
      tabStacks: actual.createEmptyTabStacks(),
      selectTab: hoisted.selectTabMock,
      openTicketDetail: vi.fn(),
      openAppointmentDetail: vi.fn(),
      pushRoute: hoisted.pushRouteMock,
      popRoute: vi.fn(),
      replaceRoute: vi.fn(),
      returnToTab: vi.fn(),
      goBack: hoisted.goBackMock,
      registerModal: vi.fn(() => () => {}),
    }),
  };
});

import { AiChatScreen } from '../../mobile/src/screens/AiChatScreen';
import { ExploreScreen } from '../../mobile/src/screens/ExploreScreen';
import { BottomNav } from '../../mobile/src/components/BottomNav';
import {
  transitionPushRoute,
  transitionBack,
  createEmptyTabStacks,
} from '../../mobile/src/context/NavigationContext';

describe('Phase R3-A.3 — Mobile QueueFlow AI Assistant', () => {
  const originalFetch = globalThis.fetch;
  let container: MockDomElement;
  let root: ReturnType<typeof createRoot> | null;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_API_BASE_URL', 'https://queueflow.test');
    hoisted.authUser = {
      uid: 'mobile_uid_1',
      getIdToken: vi.fn().mockResolvedValue('mobile-id-token-1'),
    };
    hoisted.fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/events')) {
        return new Response(JSON.stringify({ data: [], metadata: { count: 0, nextCursor: null } }), {
          status: 200,
        });
      }
      if (url.includes('/api/ai/conversations') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            conversations: [
              { id: 'mob_conv_1', title: 'City Clinic Check', updatedAt: '2026-11-28T00:00:00Z', messageCount: 2 },
            ],
            memory: { summary: 'Prefers CLINIC services.' },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          reply: 'City Clinic currently has 4 people in line (~32 mins).',
          mode: 'ai',
          degraded: false,
          conversationId: 'mob_conv_new',
          memorySummary: 'Recent event: City Clinic.',
          disclaimer: 'AI-generated guidance based on QueueFlow records.',
          groundedEvents: [
            {
              id: 'evt_clinic_1',
              title: 'City Clinic Walk-in',
              category: 'CLINIC',
              supportedModes: ['LIVE_QUEUE'],
              waitingCount: 4,
            },
          ],
        }),
        { status: 200 }
      );
    });
    globalThis.fetch = hoisted.fetchMock as unknown as typeof fetch;

    container = mockDoc.createElement('div');
    root = createRoot(container as unknown as HTMLElement);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    globalThis.fetch = originalFetch;
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
  });

  it('1. preserves 4-tab BottomNav and opens ai-chat route from ExploreScreen entry point', async () => {
    const bottomNavHtml = renderToStaticMarkup(
      <BottomNav activeTab="explore" onSelectTab={() => {}} />
    );
    expect(bottomNavHtml).toContain('Explore');
    expect(bottomNavHtml).toContain('Activity');
    expect(bottomNavHtml).toContain('Host');
    expect(bottomNavHtml).toContain('Profile');
    expect(bottomNavHtml).not.toContain('QueueFlow AI');

    await act(async () => {
      root!.render(<ExploreScreen />);
      await flushAsync();
    });

    const entryBtn = findByTestId(container, 'explore-ai-assistant-btn');
    expect(entryBtn).not.toBeNull();
    clickElement(entryBtn!);
    expect(hoisted.pushRouteMock).toHaveBeenCalledWith({ name: 'ai-chat' });

    const pushed = transitionPushRoute(
      { activeTab: 'explore', activeDetail: null, tabStacks: createEmptyTabStacks() },
      { name: 'ai-chat' }
    );
    expect(pushed.tabStacks?.explore[0]).toEqual({ name: 'ai-chat' });
    const popped = transitionBack(pushed);
    expect(popped.shouldMinimize).toBe(false);
    expect(popped.nextState.tabStacks?.explore).toEqual([]);
  });

  it('2. sends mobile Bearer token, displays disclaimer, and navigates to grounded event detail', async () => {
    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    expect(findByTestId(container, 'mobile-ai-disclaimer')).not.toBeNull();

    await act(async () => {
      setInputValue(findByTestId(container, 'mobile-chat-message-input')!, 'Wait time at City Clinic?');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'mobile-chat-input-form')!);
      await flushAsync();
    });

    const postCall = hoisted.fetchMock.mock.calls.find(([u]) => String(u).includes('/api/ai/chat'))!;
    expect(String(postCall[0])).toBe('https://queueflow.test/api/ai/chat');
    expect((postCall[1]?.headers as Record<string, string>).Authorization).toBe(
      'Bearer mobile-id-token-1'
    );
    expect(collectText(findByTestId(container, 'mobile-chat-msg-assistant'))).toContain(
      'City Clinic currently has 4 people in line'
    );

    const eventChip = findByTestId(container, 'mobile-grounded-event-evt_clinic_1');
    expect(eventChip).not.toBeNull();
    clickElement(eventChip!);
    expect(hoisted.pushRouteMock).toHaveBeenCalledWith({
      name: 'event-detail',
      eventId: 'evt_clinic_1',
    });
  });

  it('3. handles network failure, 429 rate-limit, and 503 degraded fallback honestly with retry', async () => {
    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    hoisted.fetchMock.mockRejectedValueOnce(new Error('Offline'));
    await act(async () => {
      setInputValue(findByTestId(container, 'mobile-chat-message-input')!, 'Any queues?');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'mobile-chat-input-form')!);
      await flushAsync();
    });
    expect(collectText(findByTestId(container, 'mobile-chat-error-banner'))).toContain('Offline');

    hoisted.fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Slow down 20s', retryAfterSeconds: 20 }), { status: 429 })
    );
    await act(async () => {
      clickElement(findByTestId(container, 'mobile-chat-retry-btn')!);
      await flushAsync();
    });
    expect(collectText(findByTestId(container, 'mobile-chat-rate-limit-banner'))).toContain('Slow down 20s');

    hoisted.fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'AI provider offline',
          mode: 'degraded',
          degraded: true,
          fallbackSummary: '1 active queue: City Clinic Walk-in (4 waiting).',
          groundedEvents: [{ id: 'evt_clinic_1', title: 'City Clinic Walk-in', category: 'CLINIC', supportedModes: ['LIVE_QUEUE'] }],
        }),
        { status: 503 }
      )
    );
    await act(async () => {
      clickElement(findByTestId(container, 'mobile-chat-retry-btn')!);
      await flushAsync();
    });
    const asstText = collectText(findByTestId(container, 'mobile-chat-msg-assistant'));
    expect(asstText).toContain('Live Catalog Fallback (AI Unavailable)');
    expect(asstText).toContain('City Clinic Walk-in (4 waiting)');
  });

  it('4. resets conversation state cleanly on UID switch and manages history + memory deletion', async () => {
    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    await act(async () => {
      clickElement(findByTestId(container, 'mobile-toggle-history-btn')!);
    });
    expect(collectText(findByTestId(container, 'mobile-ai-history-panel'))).toContain('City Clinic Check');
    expect(collectText(findByTestId(container, 'mobile-ai-memory-summary'))).toContain('Prefers CLINIC');

    hoisted.fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ clearedMemory: true }), { status: 200 }));
    await act(async () => {
      clickElement(findByTestId(container, 'mobile-clear-ai-memory-btn')!);
      await flushAsync();
    });
    expect(findByTestId(container, 'mobile-ai-memory-summary')).toBeNull();

    hoisted.fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ deletedConversationId: 'mob_conv_1' }), { status: 200 }));
    await act(async () => {
      clickElement(findByTestId(container, 'mobile-delete-conv-mob_conv_1')!);
      await flushAsync();
    });
    expect(findByTestId(container, 'mobile-delete-conv-mob_conv_1')).toBeNull();

    // Send a prompt under uid_1 then switch to uid_2
    await act(async () => {
      setInputValue(findByTestId(container, 'mobile-chat-message-input')!, 'Check clinic');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'mobile-chat-input-form')!);
      await flushAsync();
    });
    expect(collectText(findByTestId(container, 'mobile-chat-msg-assistant'))).toContain('City Clinic');

    hoisted.authUser = {
      uid: 'mobile_uid_2',
      getIdToken: vi.fn().mockResolvedValue('mobile-id-token-2'),
    };
    hoisted.fetchMock.mockImplementationOnce(async () =>
      new Response(
        JSON.stringify({
          conversations: [{ id: 'mob_uid2_conv', title: 'UID2 Thread', updatedAt: '2026-11-28T01:00:00Z', messageCount: 1 }],
          memory: { summary: 'UID2 memory' },
        }),
        { status: 200 }
      )
    );
    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    expect(findByTestId(container, 'mobile-chat-msg-assistant')).toBeNull();
    expect(findByTestId(container, 'mobile-chat-empty-state')).not.toBeNull();
    expect(collectText(findByTestId(container, 'mobile-ai-history-panel'))).toContain('UID2 Thread');
  });

  it('5. provisions an anonymous Firebase session via ensureAnonymousUser when mobile user starts null', async () => {
    hoisted.authUser = null;
    hoisted.ensureAnonymousUserMock.mockResolvedValueOnce({
      uid: 'mobile_anon_boot_1',
      getIdToken: vi.fn().mockResolvedValue('mobile-anon-token-1'),
    });

    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    await act(async () => {
      setInputValue(findByTestId(container, 'mobile-chat-message-input')!, 'Guest queue question');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'mobile-chat-input-form')!);
      await flushAsync();
    });

    expect(hoisted.ensureAnonymousUserMock).toHaveBeenCalledTimes(1);
    const postCall = hoisted.fetchMock.mock.calls.find(([u]) => String(u).includes('/api/ai/chat'))!;
    expect((postCall[1]?.headers as Record<string, string>).Authorization).toBe(
      'Bearer mobile-anon-token-1'
    );
    expect(collectText(findByTestId(container, 'mobile-chat-msg-assistant'))).toContain(
      'City Clinic currently has 4 people in line'
    );
  });

  it('6. renders long Markdown replies cleanly and marks truncated output without silent truncation', async () => {
    const longMarkdown = Array.from({ length: 12 }, (_, idx) => `- **Service ${idx + 1}:** Active live queue`).join('\n');
    hoisted.fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ conversations: [], memory: null }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            reply: longMarkdown,
            mode: 'ai',
            degraded: false,
            truncated: true,
            finishReason: 'MAX_TOKENS',
            conversationId: 'conv_long_mob_1',
            disclaimer: 'AI-generated guidance based on QueueFlow records.',
            groundedEvents: [],
          }),
          { status: 200 }
        )
      );

    await act(async () => {
      root!.render(<AiChatScreen />);
      await flushAsync();
    });

    await act(async () => {
      setInputValue(findByTestId(container, 'mobile-chat-message-input')!, 'List all active services');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'mobile-chat-input-form')!);
      await flushAsync();
    });

    const asstText = collectText(findByTestId(container, 'mobile-chat-msg-assistant'));
    expect(asstText).toContain('Service 1:');
    expect(asstText).toContain('Service 12:');
    expect(findByTestId(container, 'mobile-chat-msg-truncated')).not.toBeNull();
  });
});
