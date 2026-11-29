import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) =>
    React.createElement('a', { href, ...props }, children),
}));

import RootError from '@/app/error';
import { ErrorBoundary } from '../../mobile/src/components/ErrorBoundary';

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
    },
    removeAttribute: (name) => {
      delete attrs[name];
    },
    getAttribute: (name) => attrs[name] ?? null,
  };
  Object.defineProperty(el, 'textContent', {
    get: () => collectText(el),
    set: (val: unknown) => {
      children.length = 0;
      const text = val === null || val === undefined ? '' : String(val);
      if (text) {
        children.push({ nodeType: 3, nodeName: '#text', tagName: '#TEXT', nodeValue: text } as MockDomElement);
      }
    },
    configurable: true,
    enumerable: true,
  });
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

function collectText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const el = node as MockDomElement;
  if (el.nodeType === 3) return el.nodeValue || '';
  if (!Array.isArray(el.childNodes)) return '';
  return el.childNodes.map(collectText).join('');
}

function findByTestId(node: unknown, testId: string): MockDomElement | null {
  if (!node || typeof node !== 'object') return null;
  const el = node as MockDomElement;
  if (typeof el.getAttribute === 'function' && el.getAttribute('data-testid') === testId) {
    return el;
  }
  if (Array.isArray(el.childNodes)) {
    for (const child of el.childNodes) {
      const found = findByTestId(child, testId);
      if (found) return found;
    }
  }
  return null;
}

const globalScope = globalThis as Record<string, unknown>;
class MockNode {}
class MockElement extends MockNode {}
class MockHTMLElement extends MockElement {}
class MockHTMLIFrameElement extends MockHTMLElement {}

describe('R4-C Error Boundaries (AUD-12b)', () => {
  let prevDoc: unknown;
  let prevWin: unknown;
  let prevAct: unknown;
  let prevNode: unknown;
  let prevEl: unknown;
  let prevHtmlEl: unknown;
  let prevIframe: unknown;

  beforeEach(() => {
    prevDoc = globalScope.document;
    prevWin = globalScope.window;
    prevAct = globalScope.IS_REACT_ACT_ENVIRONMENT;
    prevNode = globalScope.Node;
    prevEl = globalScope.Element;
    prevHtmlEl = globalScope.HTMLElement;
    prevIframe = globalScope.HTMLIFrameElement;
    globalScope.document = mockDoc;
    globalScope.window = globalThis;
    globalScope.IS_REACT_ACT_ENVIRONMENT = true;
    globalScope.Node = MockNode;
    globalScope.Element = MockElement;
    globalScope.HTMLElement = MockHTMLElement;
    globalScope.HTMLIFrameElement = MockHTMLIFrameElement;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevDoc === undefined) delete globalScope.document;
    else globalScope.document = prevDoc;
    if (prevWin === undefined) delete globalScope.window;
    else globalScope.window = prevWin;
    if (prevAct === undefined) delete globalScope.IS_REACT_ACT_ENVIRONMENT;
    else globalScope.IS_REACT_ACT_ENVIRONMENT = prevAct;
    if (prevNode === undefined) delete globalScope.Node;
    else globalScope.Node = prevNode;
    if (prevEl === undefined) delete globalScope.Element;
    else globalScope.Element = prevEl;
    if (prevHtmlEl === undefined) delete globalScope.HTMLElement;
    else globalScope.HTMLElement = prevHtmlEl;
    if (prevIframe === undefined) delete globalScope.HTMLIFrameElement;
    else globalScope.HTMLIFrameElement = prevIframe;
  });

  it('renders branded Next.js RootError fallback without exposing secrets/stacks and invokes reset on retry', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const resetMock = vi.fn();
    const sensitiveError = Object.assign(
      new Error('Firestore secret token=AIzaSySecretValue internal-stack-leak'),
      { digest: 'ERR_DIGEST_42' }
    );
    sensitiveError.stack = 'Error: stack\n at /secret/internal/path.ts:99:1';

    const container = mockDoc.createElement('div');
    const root = createRoot(container as unknown as HTMLElement);

    await act(async () => {
      root.render(<RootError error={sensitiveError} reset={resetMock} />);
    });

    const text = collectText(container);
    expect(text).toContain('QueueFlow');
    expect(text).toContain('Something went wrong');
    expect(text).toContain('Try Again');
    expect(text).not.toContain('AIzaSySecretValue');
    expect(text).not.toContain('internal-stack-leak');
    expect(text).not.toContain('/secret/internal/path.ts');

    // Logs sanitized identifier without raw message or stack
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const loggedJson = JSON.stringify(errorSpy.mock.calls[0]);
    expect(loggedJson).toContain('ERR_DIGEST_42');
    expect(loggedJson).not.toContain('AIzaSySecretValue');
    expect(loggedJson).not.toContain('/secret/internal/path.ts');

    const retryBtn = findByTestId(container, 'root-error-retry-button');
    expect(retryBtn).not.toBeNull();
    await act(async () => {
      retryBtn!.click();
    });
    expect(resetMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('catches render errors in Mobile ErrorBoundary, sanitizes logs/UI, and recovers cleanly on Try Again', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    const onReset = vi.fn();
    let shouldThrow = true;

    function FlakyScreen() {
      if (shouldThrow) {
        const err = new TypeError('Bearer eyJhbGciOiSecretJWT leaked in render');
        err.stack = 'TypeError at MobileSecretFile.tsx:12';
        throw err;
      }
      return <div data-testid="recovered-view">Queue Screen Healthy</div>;
    }

    const container = mockDoc.createElement('div');
    const root = createRoot(container as unknown as HTMLElement);

    await act(async () => {
      root.render(
        <ErrorBoundary onError={onError} onReset={onReset}>
          <FlakyScreen />
        </ErrorBoundary>
      );
    });

    const fallbackText = collectText(container);
    expect(fallbackText).toContain('QueueFlow');
    expect(fallbackText).toContain('Something went wrong');
    expect(fallbackText).toContain('Try Again');
    expect(fallbackText).not.toContain('eyJhbGciOiSecretJWT');
    expect(fallbackText).not.toContain('MobileSecretFile.tsx');

    expect(onError).toHaveBeenCalledWith('TypeError');
    const loggedJson = JSON.stringify(errorSpy.mock.calls);
    expect(loggedJson).toContain('TypeError');
    expect(loggedJson).not.toContain('eyJhbGciOiSecretJWT');
    expect(loggedJson).not.toContain('MobileSecretFile.tsx');

    // Transient error resolves -> clicking Try Again recovers without app reinstall
    shouldThrow = false;
    const retryBtn = findByTestId(container, 'mobile-error-retry-button');
    expect(retryBtn).not.toBeNull();
    await act(async () => {
      retryBtn!.click();
    });

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(findByTestId(container, 'recovered-view')).not.toBeNull();
    expect(collectText(container)).toContain('Queue Screen Healthy');

    await act(async () => {
      root.unmount();
    });
  });
});
