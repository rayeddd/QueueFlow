import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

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
      const ev = eventObj || { type: "click" };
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
      el.dispatchEvent({ type: "click" });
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
      if (name === "href") el.href = String(value);
      if (name === "type") el.type = String(value);
      if (name === "value" && el.value === undefined) el.value = String(value);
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
  nodeName: "#document",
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
    nodeName: "#text",
    tagName: "#TEXT",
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
  if (!node || typeof node !== "object") return "";
  const n = node as MockDomElement & { textContent?: string };
  if (n.nodeType === 3) return n.nodeValue || "";
  const own = typeof n.textContent === "string" ? n.textContent : "";
  const parts: string[] = [];
  let prevWasText = false;
  for (const child of n.childNodes || []) {
    const t = collectText(child);
    if (!t) continue;
    const isText = child.nodeType === 3;
    if (parts.length > 0 && !(isText && prevWasText)) {
      parts.push(" ");
    }
    parts.push(t);
    prevWasText = isText;
  }
  const children = parts.join("");
  return [own, children].filter(Boolean).join(" ");
}

function findByTestId(node: unknown, testId: string): MockDomElement | null {
  if (!node || typeof node !== "object") return null;
  const el = node as MockDomElement;
  if (el.getAttribute && el.getAttribute("data-testid") === testId) return el;
  for (const child of el.childNodes || []) {
    const found = findByTestId(child, testId);
    if (found) return found;
  }
  return null;
}

function getReactProps(el: MockDomElement): Record<string, unknown> {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return key ? ((el as unknown as Record<string, unknown>)[key] as Record<string, unknown>) : {};
}

function setInputValue(el: MockDomElement, value: string): void {
  el.value = value;
  const props = getReactProps(el);
  if (typeof props.onChange === "function") {
    (props.onChange as (ev: { target: { value: string }; currentTarget: { value: string } }) => void)({
      target: { value },
      currentTarget: { value },
    });
  }
}

function clickElement(el: MockDomElement): void {
  const props = getReactProps(el);
  if (typeof props.onClick === "function") {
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
  if (typeof props.onSubmit === "function") {
    (props.onSubmit as (ev: { preventDefault: () => void }) => void)({
      preventDefault: () => {},
    });
    return;
  }
  formEl.dispatchEvent({ type: "submit", preventDefault: () => {} });
}

const hoisted = vi.hoisted(() => ({
  searchQuery: "",
  authUser: {
    uid: "web_uid_1",
    getIdToken: vi.fn().mockResolvedValue("web-id-token-1"),
  } as { uid: string; getIdToken: ReturnType<typeof vi.fn> } | null,
  ensureAnonymousUserMock: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(hoisted.searchQuery ? `q=${hoisted.searchQuery}` : ""),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [k: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({
    user: hoisted.authUser,
    loading: false,
    error: null,
    isAnonymous: false,
    isAuthenticated: Boolean(hoisted.authUser),
    emailVerified: true,
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: vi.fn(),
    sendVerificationEmail: vi.fn(),
    clearError: vi.fn(),
    ensureAnonymousUser: hoisted.ensureAnonymousUserMock,
  }),
}));

import ChatClient from "@/app/chat/ChatClient";

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

describe("Phase R3-A.2 — Web ChatClient Integration", () => {
  const originalFetch = globalThis.fetch;
  let container: MockDomElement;
  let root: ReturnType<typeof createRoot> | null;

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.searchQuery = "";
    hoisted.authUser = {
      uid: "web_uid_1",
      getIdToken: vi.fn().mockResolvedValue("web-id-token-1"),
    };
    hoisted.fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/ai/conversations") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            conversations: [{ id: "conv_old_1", title: "Previous Clinic Inquiry", updatedAt: "2026-11-28T00:00:00Z", messageCount: 2 }],
            memory: { summary: "Categories of interest: CLINIC." },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          reply: "City Clinic has 3 people waiting (~24 mins).",
          mode: "ai",
          degraded: false,
          conversationId: "conv_new_1",
          memorySummary: "Recent events discussed: City Clinic.",
          disclaimer: "AI-generated guidance based on QueueFlow records.",
          groundedEvents: [
            {
              id: "evt_clinic",
              title: "City Clinic",
              category: "CLINIC",
              supportedModes: ["LIVE_QUEUE"],
              waitingCount: 3,
            },
          ],
        }),
        { status: 200 }
      );
    });
    globalThis.fetch = hoisted.fetchMock as unknown as typeof fetch;

    container = mockDoc.createElement("div");
    root = createRoot(container as unknown as HTMLElement);
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
  });

  it("1. renders empty state + disclaimer, submits authenticated message, and shows grounded event links", async () => {
    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    expect(findByTestId(container, "chat-empty-state") !== null).toBe(true);
    expect(findByTestId(container, "ai-disclaimer") !== null).toBe(true);

    await act(async () => {
      setInputValue(findByTestId(container, "chat-message-input")!, "Wait time for City Clinic?");
    });
    await act(async () => {
      submitForm(findByTestId(container, "chat-input-form")!);
      await flushMicrotasks();
    });

    const postCall = hoisted.fetchMock.mock.calls.find(([u]) => u === "/api/ai/chat")!;
    expect((postCall[1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer web-id-token-1"
    );
    expect(collectText(findByTestId(container, "chat-msg-assistant"))).toContain(
      "City Clinic has 3 people waiting"
    );
    expect(collectText(findByTestId(container, "grounded-event-links"))).toContain("City Clinic");
  });

  it("2. auto-submits ?q= initial query and handles 429 rate-limit + 503 degraded fallback honestly", async () => {
    hoisted.searchQuery = encodeURIComponent("Active queues?");
    let chatPostAttempt = 0;
    hoisted.fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/ai/conversations") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ conversations: [], memory: null }), { status: 200 });
      }
      if (url === "/api/ai/chat" && init?.method === "POST") {
        chatPostAttempt += 1;
        if (chatPostAttempt === 1) {
          return new Response(
            JSON.stringify({
              error: "Too many AI requests. Please wait 30s.",
              retryAfterSeconds: 30,
            }),
            { status: 429 }
          );
        }
        return new Response(
          JSON.stringify({
            error: "Provider unavailable",
            mode: "degraded",
            degraded: true,
            fallbackSummary: "Found 1 active QueueFlow service: City Clinic (3 waiting).",
            groundedEvents: [{ id: "evt_clinic", title: "City Clinic", category: "CLINIC", supportedModes: ["LIVE_QUEUE"] }],
          }),
          { status: 503 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    expect(collectText(findByTestId(container, "chat-rate-limit-banner"))).toContain("30s");

    await act(async () => {
      clickElement(findByTestId(container, "chat-retry-btn")!);
      await flushMicrotasks();
    });

    const asstText = collectText(findByTestId(container, "chat-msg-assistant"));
    expect(asstText).toContain("Live Catalog Fallback (AI Unavailable)");
    expect(asstText).toContain("City Clinic (3 waiting)");
  });

  it("3. loads history drawer, deletes conversation, and clears AI memory", async () => {
    hoisted.fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/ai/conversations" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            conversations: [
              { id: "conv_old_1", title: "Old Queue Chat", updatedAt: "2026-11-28T00:00:00Z", messageCount: 2 },
            ],
            memory: { summary: "Categories of interest: CLINIC." },
          }),
          { status: 200 }
        );
      }
      if (url.includes("scope=memory") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ clearedMemory: true }), { status: 200 });
      }
      if (url.includes("conversationId=conv_old_1") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ deletedConversationId: "conv_old_1" }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    await act(async () => {
      clickElement(findByTestId(container, "toggle-history-btn")!);
    });
    expect(collectText(findByTestId(container, "ai-history-panel"))).toContain("Old Queue Chat");
    expect(collectText(findByTestId(container, "ai-memory-summary"))).toContain("CLINIC");

    await act(async () => {
      clickElement(findByTestId(container, "clear-ai-memory-btn")!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, "ai-memory-summary") === null).toBe(true);

    await act(async () => {
      clickElement(findByTestId(container, "delete-conv-conv_old_1")!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, "delete-conv-conv_old_1") === null).toBe(true);
  });

  it("4. resets conversation messages and reloads scoped threads when active UID changes", async () => {
    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    await act(async () => {
      setInputValue(findByTestId(container, "chat-message-input")!, "Check City Clinic");
    });
    await act(async () => {
      submitForm(findByTestId(container, "chat-input-form")!);
      await flushMicrotasks();
    });
    expect(collectText(findByTestId(container, "chat-msg-assistant"))).toContain(
      "City Clinic has 3 people waiting"
    );

    // Switch authenticated user and re-render
    hoisted.authUser = {
      uid: "web_uid_2",
      getIdToken: vi.fn().mockResolvedValue("web-id-token-2"),
    };
    hoisted.fetchMock.mockImplementationOnce(async () =>
      new Response(
        JSON.stringify({
          conversations: [
            { id: "conv_uid2", title: "UID2 Salon Chat", updatedAt: "2026-11-28T01:00:00Z", messageCount: 1 },
          ],
          memory: { summary: "UID2 preferences" },
        }),
        { status: 200 }
      )
    );

    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    expect(findByTestId(container, "chat-msg-assistant")).toBeNull();
    expect(findByTestId(container, "chat-empty-state") !== null).toBe(true);

    await act(async () => {
      clickElement(findByTestId(container, "toggle-history-btn")!);
    });
    expect(collectText(findByTestId(container, "ai-history-panel"))).toContain("UID2 Salon Chat");
  });

  it("5. provisions an anonymous Firebase session via ensureAnonymousUser when user starts null", async () => {
    hoisted.authUser = null;
    hoisted.ensureAnonymousUserMock.mockResolvedValueOnce({
      uid: "web_anon_boot_1",
      getIdToken: vi.fn().mockResolvedValue("web-anon-token-1"),
    });

    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    await act(async () => {
      setInputValue(findByTestId(container, "chat-message-input")!, "Check anonymous queue status");
    });
    await act(async () => {
      submitForm(findByTestId(container, "chat-input-form")!);
      await flushMicrotasks();
    });

    expect(hoisted.ensureAnonymousUserMock).toHaveBeenCalledTimes(1);
    const postCall = hoisted.fetchMock.mock.calls.find(([u]) => u === "/api/ai/chat")!;
    expect((postCall[1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer web-anon-token-1"
    );
    expect(collectText(findByTestId(container, "chat-msg-assistant"))).toContain(
      "City Clinic has 3 people waiting"
    );
  });

  it("6. renders long Markdown replies cleanly and flags truncated MAX_TOKENS output visibly without silent clipping", async () => {
    const longMarkdown = Array.from({ length: 12 }, (_, idx) => `- **Clinic ${idx + 1}:** Open walk-in queue`).join("\n");
    hoisted.fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ conversations: [], memory: null }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            reply: longMarkdown,
            mode: "ai",
            degraded: false,
            truncated: true,
            finishReason: "MAX_TOKENS",
            conversationId: "conv_long_web_1",
            disclaimer: "AI-generated guidance based on QueueFlow records.",
            groundedEvents: [],
          }),
          { status: 200 }
        )
      );

    await act(async () => {
      root!.render(<ChatClient />);
      await flushMicrotasks();
    });

    await act(async () => {
      setInputValue(findByTestId(container, "chat-message-input")!, "Summarize all clinics");
    });
    await act(async () => {
      submitForm(findByTestId(container, "chat-input-form")!);
      await flushMicrotasks();
    });

    const asstText = collectText(findByTestId(container, "chat-msg-assistant"));
    expect(asstText).toContain("Clinic 1:");
    expect(asstText).toContain("Clinic 12:");
    expect(findByTestId(container, "chat-msg-truncated")).not.toBeNull();
  });
});
