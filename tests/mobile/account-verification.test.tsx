import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// --- Minimal Mock DOM for React 19 createRoot in node environment ---
type MockEventHandler = (event?: unknown) => void;
interface MockDomElement {
  nodeType: number;
  nodeName: string;
  tagName: string;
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

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// --- Hoisted Mocks ---
const hoisted = vi.hoisted(() => ({
  authCallbacks: [] as Array<(u: Record<string, unknown> | null) => void>,
  currentUser: {
    uid: 'uid_verify_1',
    isAnonymous: false,
    displayName: 'Ada Lovelace',
    email: 'ada@example.com',
    emailVerified: false,
    phoneNumber: null as string | null,
    reload: vi.fn(),
    getIdToken: vi.fn(),
  } as Record<string, unknown> | null,
  getProfile: vi.fn(),
  getVerificationStatus: vi.fn(),
  sendEmailVerification: vi.fn(),
  linkWithPhoneNumber: vi.fn(),
  recaptchaInstances: [] as Array<{ clear: ReturnType<typeof vi.fn> }>,
  recaptchaConstructorShouldThrow: null as Error | null,
  confirmSpy: vi.fn(),
  signOut: vi.fn(),
  signInAnonymously: vi.fn(),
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

vi.mock('../../mobile/src/lib/notifications', () => ({
  unregisterPushNotifications: vi.fn().mockResolvedValue({ success: true }),
  restorePushRegistrationIfGranted: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: () => ({
    isConfigured: true,
    auth: {
      get currentUser() {
        return hoisted.currentUser;
      },
    },
    firestore: {},
    storage: {},
  }),
  getMobileStorage: () => null,
}));

vi.mock('firebase/auth', () => {
  const RecaptchaVerifier = vi.fn().mockImplementation(function () {
    if (hoisted.recaptchaConstructorShouldThrow) {
      throw hoisted.recaptchaConstructorShouldThrow;
    }
    const inst = { clear: vi.fn() };
    hoisted.recaptchaInstances.push(inst);
    return inst;
  });

  return {
    onAuthStateChanged: (_auth: unknown, cb: (u: Record<string, unknown> | null) => void) => {
      hoisted.authCallbacks.push(cb);
      cb(hoisted.currentUser);
      return () => {
        hoisted.authCallbacks = hoisted.authCallbacks.filter((fn) => fn !== cb);
      };
    },
    signInAnonymously: (...args: unknown[]) => hoisted.signInAnonymously(...args),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    signOut: (...args: unknown[]) => hoisted.signOut(...args),
    updateProfile: vi.fn().mockResolvedValue(undefined),
    linkWithCredential: vi.fn(),
    EmailAuthProvider: { credential: vi.fn() },
    sendEmailVerification: (...args: unknown[]) => hoisted.sendEmailVerification(...args),
    RecaptchaVerifier,
    linkWithPhoneNumber: (...args: unknown[]) => hoisted.linkWithPhoneNumber(...args),
  };
});

vi.mock('../../mobile/src/lib/api', () => ({
  trpc: {
    users: {
      getProfile: {
        query: (...args: unknown[]) => hoisted.getProfile(...args),
      },
      getVerificationStatus: {
        query: (...args: unknown[]) => hoisted.getVerificationStatus(...args),
      },
      updateProfile: {
        mutate: vi.fn(),
      },
      checkUsernameAvailability: {
        query: vi.fn(),
      },
    },
  },
}));

vi.mock('../../mobile/src/components/PushNotificationCard', () => ({
  PushNotificationCard: () => React.createElement('div', { 'data-testid': 'stub-push-card' }),
}));

vi.mock('../../mobile/src/components/NotificationPreferencesCard', () => ({
  NotificationPreferencesCard: () => React.createElement('div', { 'data-testid': 'stub-prefs-card' }),
}));

vi.mock('../../mobile/src/components/auth/MobileAuthModal', () => ({
  MobileAuthModal: () => null,
}));

vi.mock('../../mobile/src/components/host/HostEventForm', () => ({
  HostEventForm: () => React.createElement('div', { 'data-testid': 'mock-host-event-form' }, 'HostEventForm Unlocked'),
}));

import { AuthProvider } from '../../mobile/src/context/AuthContext';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import { ProfileScreen } from '../../mobile/src/screens/ProfileScreen';
import { HostCreateEventScreen } from '../../mobile/src/screens/HostCreateEventScreen';
import {
  isValidE164Phone,
  isValidSixDigitOtp,
} from '../../mobile/src/lib/verification';
import type { VerificationStatusResult } from '../../mobile/src/lib/api';

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('Phase R2-C — Mobile Email & Phone Verification', () => {
  let container: MockDomElement;
  let root: ReturnType<typeof createRoot> | null;

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.authCallbacks = [];
    hoisted.recaptchaInstances = [];
    hoisted.recaptchaConstructorShouldThrow = null;
    hoisted.currentUser = {
      uid: 'uid_verify_1',
      isAnonymous: false,
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      emailVerified: false,
      phoneNumber: null,
      reload: vi.fn().mockResolvedValue(undefined),
      getIdToken: vi.fn().mockResolvedValue('fresh-token'),
    };
    hoisted.getProfile.mockResolvedValue({
      uid: 'uid_verify_1',
      displayName: 'Ada Lovelace',
      username: 'ada_l',
      email: 'ada@example.com',
      phoneNumber: '+1 555-000-1111', // Editable contact phone (distinct from verified Auth phone)
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    hoisted.getVerificationStatus.mockResolvedValue({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: false,
      phoneNumber: null,
      phoneVerified: false,
    } satisfies VerificationStatusResult);
    hoisted.sendEmailVerification.mockResolvedValue(undefined);
    hoisted.confirmSpy.mockResolvedValue({
      user: {
        uid: 'uid_verify_1',
        phoneNumber: '+15557654321',
      },
    });
    hoisted.linkWithPhoneNumber.mockResolvedValue({
      confirm: (...args: unknown[]) => hoisted.confirmSpy(...args),
    });

    container = mockDoc.createElement('div');
    root = createRoot(container as unknown as HTMLElement);
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
  });

  async function mountWithProviders(element: React.ReactElement): Promise<void> {
    await act(async () => {
      root!.render(
        <AuthProvider>
          <NavigationProvider initialTab="profile">{element}</NavigationProvider>
        </AuthProvider>
      );
      await flushMicrotasks();
    });
  }

  it('1. validates E.164 phone format and strict 6-digit OTP helper rules', () => {
    expect(isValidE164Phone('+15551234567')).toBe(true);
    expect(isValidE164Phone(' +8801712345678 ')).toBe(true);
    expect(isValidE164Phone('01712345678')).toBe(false);
    expect(isValidE164Phone('+123')).toBe(false);
    expect(isValidE164Phone('+1 (555) 123-4567')).toBe(false);

    expect(isValidSixDigitOtp('123456')).toBe(true);
    expect(isValidSixDigitOtp('12345')).toBe(false);
    expect(isValidSixDigitOtp('12a456')).toBe(false);
  });

  it('2. hides verification section for anonymous guests and keeps verification actions unavailable', async () => {
    hoisted.currentUser = {
      uid: 'guest_anon_1',
      isAnonymous: true,
      reload: vi.fn(),
      getIdToken: vi.fn(),
    };

    await mountWithProviders(React.createElement(ProfileScreen));

    expect(hoisted.getVerificationStatus).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-verification-section') === null).toBe(true);
    expect(findByTestId(container, 'send-email-verification-btn') === null).toBe(true);
    expect(findByTestId(container, 'send-phone-otp-btn') === null).toBe(true);
  });

  it('3. shows unverified email vs verified email states accurately without exposing resend actions when verified', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    expect(findByTestId(container, 'email-unverified-badge') !== null).toBe(true);
    expect(findByTestId(container, 'send-email-verification-btn') !== null).toBe(true);

    // Verified email + verified phone shows no send/link actions
    hoisted.getVerificationStatus.mockResolvedValueOnce({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: true,
      phoneNumber: '+15557654321',
      phoneVerified: true,
    });

    await act(async () => {
      clickElement(findByTestId(container, 'refresh-verification-btn')!);
      await flushMicrotasks();
    });

    expect(findByTestId(container, 'email-verified-badge') !== null).toBe(true);
    expect(findByTestId(container, 'phone-verified-badge') !== null).toBe(true);
    expect(findByTestId(container, 'send-email-verification-btn') === null).toBe(true);
    expect(findByTestId(container, 'verification-phone-input') === null).toBe(true);
    expect(findByTestId(container, 'send-phone-otp-btn') === null).toBe(true);
    expect(collectText(findByTestId(container, 'profile-host-eligibility-badge'))).toContain(
      'Host Eligible'
    );
  });

  it('4. does not confuse editable Contact Phone with verified Auth phoneNumber', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    // Profile edit view shows editable Contact Phone (+1 555-000-1111)
    expect(collectText(findByTestId(container, 'profile-phone-val'))).toContain('+1 555-000-1111');
    // Auth verification card remains Unverified and phone input starts empty
    expect(findByTestId(container, 'phone-unverified-badge') !== null).toBe(true);
    expect(findByTestId(container, 'verification-phone-input')!.value).toBe('');
  });

  it('5. sends email verification, enforces 60s cooldown, prevents duplicate in-flight sends, and handles send failure', async () => {
    vi.useFakeTimers();

    // Send failure first -> reports error without starting cooldown
    hoisted.sendEmailVerification.mockRejectedValueOnce(new Error('Too many requests'));
    await mountWithProviders(React.createElement(ProfileScreen));

    await act(async () => {
      clickElement(findByTestId(container, 'send-email-verification-btn')!);
      await flushMicrotasks();
    });
    expect(collectText(findByTestId(container, 'email-verification-notice'))).toContain(
      'Too many requests'
    );

    // Next attempt holds in-flight -> duplicate clicks ignored
    const deferredSend = createDeferred<void>();
    hoisted.sendEmailVerification.mockReturnValueOnce(deferredSend.promise);
    await act(async () => {
      const btn = findByTestId(container, 'send-email-verification-btn')!;
      clickElement(btn);
      clickElement(btn);
    });
    expect(hoisted.sendEmailVerification).toHaveBeenCalledTimes(2);

    await act(async () => {
      deferredSend.resolve();
      await flushMicrotasks();
    });

    // Email still marked unverified (sending never claims verified) and cooldown is 60s
    expect(findByTestId(container, 'email-unverified-badge') !== null).toBe(true);
    expect(collectText(findByTestId(container, 'send-email-verification-btn'))).toContain(
      'Resend in 60s'
    );

    await act(async () => {
      clickElement(findByTestId(container, 'send-email-verification-btn')!);
    });
    expect(hoisted.sendEmailVerification).toHaveBeenCalledTimes(2);

    // Advance full 60s cooldown -> resend becomes enabled
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(collectText(findByTestId(container, 'send-email-verification-btn'))).toContain(
      'Resend Verification Email'
    );
  });

  it('6. Check Verification Status reloads Firebase Auth user, refreshes ID token, and updates verified badge', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    const reloadSpy = hoisted.currentUser!.reload as ReturnType<typeof vi.fn>;
    const tokenSpy = hoisted.currentUser!.getIdToken as ReturnType<typeof vi.fn>;

    hoisted.getVerificationStatus.mockResolvedValueOnce({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: true,
      phoneNumber: null,
      phoneVerified: false,
    });

    await act(async () => {
      clickElement(findByTestId(container, 'refresh-verification-btn')!);
      await flushMicrotasks();
    });

    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(tokenSpy).toHaveBeenCalledWith(true);
    expect(findByTestId(container, 'email-verified-badge') !== null).toBe(true);
    expect(collectText(findByTestId(container, 'email-verification-notice'))).toContain(
      'Email verified successfully'
    );
  });

  it('7. phone E.164 invalid input and WebView Recaptcha failure surface recoverable errors and clear verifier', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '5551234');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(hoisted.linkWithPhoneNumber).not.toHaveBeenCalled();
    expect(collectText(findByTestId(container, 'phone-verification-notice'))).toContain('E.164');

    // Simulate Firebase WebView auth/unauthorized-domain failure
    hoisted.linkWithPhoneNumber.mockRejectedValueOnce({ code: 'auth/unauthorized-domain' });
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15557654321');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });

    expect(hoisted.recaptchaInstances).toHaveLength(1);
    expect(hoisted.recaptchaInstances[0].clear).toHaveBeenCalledTimes(1);
    expect(collectText(findByTestId(container, 'phone-verification-notice'))).toContain(
      'not authorized'
    );

    // Simulate RecaptchaVerifier constructor error (e.g. WebView blocked script)
    hoisted.recaptchaConstructorShouldThrow = new Error('grecaptcha unavailable');
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(collectText(findByTestId(container, 'phone-verification-notice'))).toContain('reCAPTCHA');
  });

  it('8. phone OTP validates 6 digits, prevents duplicate confirms, handles wrong code vs expired session, and cleans up verifier', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15557654321');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });

    expect(findByTestId(container, 'phone-otp-entry') !== null).toBe(true);

    // Less than 6 digits -> error, no confirm call
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-otp-input')!, '123');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'confirm-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(hoisted.confirmSpy).not.toHaveBeenCalled();

    // Non-expired wrong code preserves confirmationResult for retry
    hoisted.confirmSpy.mockRejectedValueOnce({ code: 'auth/invalid-verification-code' });
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-otp-input')!, '000000');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'confirm-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'phone-otp-entry') !== null).toBe(true);
    expect(hoisted.recaptchaInstances[0].clear).not.toHaveBeenCalled();

    // Duplicate concurrent clicks only invoke confirm once
    const confirmDeferred = createDeferred<{ user: Record<string, unknown> }>();
    hoisted.confirmSpy.mockReturnValueOnce(confirmDeferred.promise);
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-otp-input')!, '123456');
    });
    await act(async () => {
      const btn = findByTestId(container, 'confirm-phone-otp-btn')!;
      clickElement(btn);
      clickElement(btn);
    });
    expect(hoisted.confirmSpy).toHaveBeenCalledTimes(2);

    // Resolve as verified and refresh server status
    hoisted.getVerificationStatus.mockResolvedValueOnce({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: false,
      phoneNumber: '+15557654321',
      phoneVerified: true,
    });
    await act(async () => {
      confirmDeferred.resolve({ user: { uid: 'uid_verify_1', phoneNumber: '+15557654321' } });
      await flushMicrotasks();
    });

    expect(hoisted.recaptchaInstances[0].clear).toHaveBeenCalledTimes(1);
    expect(findByTestId(container, 'phone-verified-badge') !== null).toBe(true);
  });

  it('9. expired OTP session clears confirmationResult & verifier cleanly for fresh retry', async () => {
    await mountWithProviders(React.createElement(ProfileScreen));

    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15557654321');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });

    hoisted.confirmSpy.mockRejectedValueOnce({ code: 'auth/code-expired' });
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-otp-input')!, '123456');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'confirm-phone-otp-btn')!);
      await flushMicrotasks();
    });

    expect(findByTestId(container, 'phone-otp-entry') === null).toBe(true);
    expect(findByTestId(container, 'verification-phone-input') !== null).toBe(true);
    expect(hoisted.recaptchaInstances[0].clear).toHaveBeenCalledTimes(1);
    expect(collectText(findByTestId(container, 'phone-verification-notice'))).toContain('expired');
  });

  it('10. clears RecaptchaVerifier and confirmation state on cancel, unmount, and account switch', async () => {
    vi.useFakeTimers();
    await mountWithProviders(React.createElement(ProfileScreen));

    // Start phone OTP -> cancel via Change Number -> verifier cleared
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15557654321');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'phone-otp-entry') !== null).toBe(true);

    await act(async () => {
      clickElement(findByTestId(container, 'cancel-phone-otp-btn')!);
    });
    expect(findByTestId(container, 'phone-otp-entry') === null).toBe(true);
    expect(hoisted.recaptchaInstances[0].clear).toHaveBeenCalledTimes(1);

    // Advance cooldown before sending another code, then switch account -> stale session cleared
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'phone-otp-entry') !== null).toBe(true);

    hoisted.currentUser = {
      uid: 'uid_verify_2',
      isAnonymous: false,
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      emailVerified: false,
      phoneNumber: null,
      reload: vi.fn().mockResolvedValue(undefined),
      getIdToken: vi.fn().mockResolvedValue('token-2'),
    };
    hoisted.getProfile.mockResolvedValue({
      uid: 'uid_verify_2',
      displayName: 'Grace Hopper',
      username: 'grace_h',
      email: 'grace@example.com',
      phoneNumber: null,
      createdAt: null,
      updatedAt: null,
    });
    hoisted.getVerificationStatus.mockResolvedValue({
      isAnonymous: false,
      email: 'grace@example.com',
      emailVerified: false,
      phoneNumber: null,
      phoneVerified: false,
    });

    await act(async () => {
      for (const cb of hoisted.authCallbacks) {
        cb(hoisted.currentUser);
      }
      await flushMicrotasks();
    });

    expect(hoisted.recaptchaInstances[1].clear).toHaveBeenCalledTimes(1);
    expect(findByTestId(container, 'phone-otp-entry') === null).toBe(true);

    // Unmount cleanup after active verifier
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15559998888');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    await act(async () => {
      root!.unmount();
      root = null;
    });
    expect(hoisted.recaptchaInstances[2].clear).toHaveBeenCalledTimes(1);
  });

  it('11. syncs verification completed in ProfileScreen into HostCreateEventScreen via shared AuthContext without sign-out/sign-in', async () => {
    const DualConsumerHarness = () => {
      const [showHostCreate, setShowHostCreate] = React.useState(false);
      return React.createElement(
        'div',
        null,
        React.createElement(
          'button',
          {
            type: 'button',
            'data-testid': 'toggle-view-btn',
            onClick: () => setShowHostCreate((v) => !v),
          },
          'Switch View'
        ),
        showHostCreate
          ? React.createElement(HostCreateEventScreen)
          : React.createElement(ProfileScreen)
      );
    };

    // Start with email verified but phone unverified -> HostCreateEventScreen stays gated
    hoisted.getVerificationStatus.mockResolvedValue({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: true,
      phoneNumber: null,
      phoneVerified: false,
    });

    await mountWithProviders(React.createElement(DualConsumerHarness));

    // Switch to HostCreateEventScreen -> HostVerificationGate blocks creation
    await act(async () => {
      clickElement(findByTestId(container, 'toggle-view-btn')!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'host-verification-gate') !== null).toBe(true);
    expect(findByTestId(container, 'mock-host-event-form') === null).toBe(true);

    // Switch back to ProfileScreen and complete phone verification
    await act(async () => {
      clickElement(findByTestId(container, 'toggle-view-btn')!);
      await flushMicrotasks();
    });
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-phone-input')!, '+15557654321');
    });
    await act(async () => {
      clickElement(findByTestId(container, 'send-phone-otp-btn')!);
      await flushMicrotasks();
    });
    await act(async () => {
      setInputValue(findByTestId(container, 'verification-otp-input')!, '123456');
    });

    hoisted.getVerificationStatus.mockResolvedValue({
      isAnonymous: false,
      email: 'ada@example.com',
      emailVerified: true,
      phoneNumber: '+15557654321',
      phoneVerified: true,
    });
    await act(async () => {
      clickElement(findByTestId(container, 'confirm-phone-otp-btn')!);
      await flushMicrotasks();
    });

    // Switch back to HostCreateEventScreen -> HostEventForm unlocks immediately!
    await act(async () => {
      clickElement(findByTestId(container, 'toggle-view-btn')!);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'host-verification-gate') === null).toBe(true);
    expect(findByTestId(container, 'mock-host-event-form') !== null).toBe(true);
  });
});
