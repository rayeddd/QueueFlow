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
  authState: {
    user: {
      uid: 'uid_reg_1',
      isAnonymous: false,
      displayName: 'Jordan Miller',
      email: 'jordan@example.com',
      emailVerified: true,
    } as Record<string, unknown> | null,
    loading: false,
    error: null as string | null,
    isAnonymous: false,
    isAuthenticated: true,
  },
  firebaseAuthClient: {
    currentUser: {
      uid: 'uid_reg_1',
      displayName: 'Jordan Miller',
    } as { uid: string; displayName: string | null } | null,
  },
  getProfile: vi.fn(),
  updateProfileMutation: vi.fn(),
  checkUsernameAvailability: vi.fn(),
  updateFirebaseAuthProfile: vi.fn(),
  signOutUser: vi.fn(),
}));

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => ({
    ...hoisted.authState,
    signInAnonymously: vi.fn(),
    ensureAnonymousUser: vi.fn(),
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    signOutUser: hoisted.signOutUser,
    getIdToken: vi.fn(),
    clearError: vi.fn(),
  }),
}));

vi.mock('../../mobile/src/context/NavigationContext', () => ({
  useNavigation: () => ({
    activeTab: 'profile',
    selectTab: vi.fn(),
    openTicketDetail: vi.fn(),
  }),
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: () => ({
    auth: hoisted.firebaseAuthClient,
  }),
}));

vi.mock('firebase/auth', () => ({
  updateProfile: (...args: unknown[]) => hoisted.updateFirebaseAuthProfile(...args),
}));

vi.mock('../../mobile/src/lib/api', () => ({
  trpc: {
    users: {
      getProfile: {
        query: (...args: unknown[]) => hoisted.getProfile(...args),
      },
      updateProfile: {
        mutate: (...args: unknown[]) => hoisted.updateProfileMutation(...args),
      },
      checkUsernameAvailability: {
        query: (...args: unknown[]) => hoisted.checkUsernameAvailability(...args),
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

import { ProfileScreen } from '../../mobile/src/screens/ProfileScreen';
import type { MobileUserProfile } from '../../mobile/src/lib/api';

const BASE_PROFILE: MobileUserProfile = {
  uid: 'uid_reg_1',
  displayName: 'Jordan Miller',
  username: 'jordan_m',
  email: 'jordan@example.com',
  phoneNumber: '+1 555-123-4567',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  emailVerified: true,
};

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('Mobile ProfileScreen — R2-B Profile Viewing & Editing', () => {
  let container: MockDomElement;
  let root: ReturnType<typeof createRoot> | null;

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.authState.user = {
      uid: 'uid_reg_1',
      isAnonymous: false,
      displayName: 'Jordan Miller',
      email: 'jordan@example.com',
      emailVerified: true,
    };
    hoisted.authState.isAnonymous = false;
    hoisted.authState.isAuthenticated = true;
    hoisted.authState.loading = false;
    hoisted.authState.error = null;
    hoisted.firebaseAuthClient.currentUser = {
      uid: 'uid_reg_1',
      displayName: 'Jordan Miller',
    };
    hoisted.getProfile.mockResolvedValue({ ...BASE_PROFILE });
    hoisted.updateProfileMutation.mockImplementation(async (input: { displayName: string; username?: string | null; phoneNumber?: string | null }) => ({
      ...BASE_PROFILE,
      displayName: input.displayName,
      username: input.username === undefined ? BASE_PROFILE.username : input.username,
      phoneNumber: input.phoneNumber === undefined ? BASE_PROFILE.phoneNumber : input.phoneNumber,
    }));
    hoisted.checkUsernameAvailability.mockResolvedValue({
      available: true,
      normalized: 'new_handle',
      isCurrent: false,
    });
    hoisted.updateFirebaseAuthProfile.mockResolvedValue(undefined);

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

  async function mountProfile(): Promise<void> {
    await act(async () => {
      root!.render(React.createElement(ProfileScreen));
      await flushMicrotasks();
    });
  }

  async function openEditForm(): Promise<void> {
    const editBtn = findByTestId(container, 'edit-profile-button');
    expect(editBtn !== null).toBe(true);
    await act(async () => {
      clickElement(editBtn!);
    });
  }

  it('1. guest users retain guest profile card without registered profile fetch or edit UI', async () => {
    hoisted.authState.user = { uid: 'guest_1', isAnonymous: true };
    hoisted.authState.isAnonymous = true;
    hoisted.authState.isAuthenticated = false;

    await mountProfile();

    expect(hoisted.getProfile).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-display-name')).not.toBeNull();
    expect(collectText(findByTestId(container, 'profile-display-name'))).toContain('Guest Attendee');
    expect(findByTestId(container, 'save-session-cta')).not.toBeNull();
    expect(findByTestId(container, 'edit-profile-button') === null).toBe(true);
    expect(findByTestId(container, 'profile-details-view') === null).toBe(true);
  });

  it('2. registered users load getProfile() and display displayName, @username, email, and phoneNumber', async () => {
    await mountProfile();

    expect(hoisted.getProfile).toHaveBeenCalledTimes(1);
    expect(collectText(findByTestId(container, 'profile-display-name'))).toContain('Jordan Miller');
    expect(collectText(findByTestId(container, 'profile-email-text'))).toContain('jordan@example.com');
    expect(collectText(findByTestId(container, 'profile-username-text'))).toContain('@jordan_m');
    expect(collectText(findByTestId(container, 'profile-display-name-val'))).toContain('Jordan Miller');
    expect(collectText(findByTestId(container, 'profile-username-val'))).toContain('@jordan_m');
    expect(collectText(findByTestId(container, 'profile-phone-val'))).toContain('+1 555-123-4567');
  });

  it('3. failed profile load renders safe error banner and Retry reloads cleanly', async () => {
    hoisted.getProfile.mockRejectedValueOnce(new Error('Network unavailable'));
    await mountProfile();

    const errBanner = findByTestId(container, 'profile-load-error');
    expect(errBanner !== null).toBe(true);
    expect(collectText(errBanner)).toContain('Network unavailable');
    expect(findByTestId(container, 'profile-details-view') === null).toBe(true);

    hoisted.getProfile.mockResolvedValueOnce({ ...BASE_PROFILE });
    const retryBtn = findByTestId(container, 'profile-retry-button');
    expect(retryBtn !== null).toBe(true);

    await act(async () => {
      clickElement(retryBtn!);
      await flushMicrotasks();
    });

    expect(hoisted.getProfile).toHaveBeenCalledTimes(2);
    expect(findByTestId(container, 'profile-load-error') === null).toBe(true);
    expect(collectText(findByTestId(container, 'profile-username-val'))).toContain('@jordan_m');
  });

  it('4. omits @username subtitle and displays Not set when username is null or undefined', async () => {
    hoisted.getProfile.mockResolvedValueOnce({
      ...BASE_PROFILE,
      username: null,
      phoneNumber: null,
    });
    await mountProfile();

    expect(findByTestId(container, 'profile-username-text') === null).toBe(true);
    expect(collectText(findByTestId(container, 'profile-username-val'))).toBe('Not set');
    expect(collectText(findByTestId(container, 'profile-phone-val'))).toBe('Not set');
  });

  it('5. edit mode opens pre-populated and Cancel restores original values and exits edit mode', async () => {
    await mountProfile();
    await openEditForm();

    expect(findByTestId(container, 'profile-edit-form') !== null).toBe(true);
    const nameInput = findByTestId(container, 'profile-display-name-input')!;
    const usernameInput = findByTestId(container, 'profile-username-input')!;
    const phoneInput = findByTestId(container, 'profile-phone-input')!;
    expect(nameInput.value).toBe('Jordan Miller');
    expect(usernameInput.value).toBe('jordan_m');
    expect(phoneInput.value).toBe('+1 555-123-4567');

    await act(async () => {
      setInputValue(nameInput, 'Temporary Name');
      setInputValue(usernameInput, 'temp_handle');
      setInputValue(phoneInput, '+1 999-000-1111');
    });

    const cancelBtn = findByTestId(container, 'profile-cancel-edit-button')!;
    await act(async () => {
      clickElement(cancelBtn);
    });

    expect(findByTestId(container, 'profile-edit-form') === null).toBe(true);
    expect(findByTestId(container, 'profile-details-view') !== null).toBe(true);

    // Re-open edit form to confirm unsaved edits were reset
    await openEditForm();
    expect(findByTestId(container, 'profile-display-name-input')!.value).toBe('Jordan Miller');
    expect(findByTestId(container, 'profile-username-input')!.value).toBe('jordan_m');
    expect(findByTestId(container, 'profile-phone-input')!.value).toBe('+1 555-123-4567');
  });

  it('6. username availability check debounces by 300ms before calling trpc.users.checkUsernameAvailability', async () => {
    vi.useFakeTimers();
    await mountProfile();
    await openEditForm();

    const usernameInput = findByTestId(container, 'profile-username-input')!;
    await act(async () => {
      setInputValue(usernameInput, 'fresh_handle');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
      await flushMicrotasks();
    });
    expect(hoisted.checkUsernameAvailability).toHaveBeenCalledTimes(1);
    expect(hoisted.checkUsernameAvailability).toHaveBeenCalledWith({ username: 'fresh_handle' });
  });

  it('7. empty, invalid format/reserved, and unchanged normalized usernames skip availability check', async () => {
    vi.useFakeTimers();
    await mountProfile();
    await openEditForm();

    const usernameInput = findByTestId(container, 'profile-username-input')!;

    // Case-insensitive match with current username -> shows current without network call
    await act(async () => {
      setInputValue(usernameInput, 'Jordan_M');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-username-current') !== null).toBe(true);

    // Empty username -> idle, no call
    await act(async () => {
      setInputValue(usernameInput, '   ');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();

    // Invalid format -> client validation error, no call
    await act(async () => {
      setInputValue(usernameInput, 'a');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-username-unavailable') !== null).toBe(true);

    // Reserved username -> rejected locally without network call
    await act(async () => {
      setInputValue(usernameInput, 'admin');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-username-unavailable') !== null).toBe(true);
  });

  it('8. stale async username availability response does not overwrite newer query result', async () => {
    vi.useFakeTimers();
    const slowOlder = createDeferred<{
      available: boolean;
      normalized: string;
      isCurrent: boolean;
      reason?: string;
    }>();
    const fastNewer = createDeferred<{
      available: boolean;
      normalized: string;
      isCurrent: boolean;
      reason?: string;
    }>();

    hoisted.checkUsernameAvailability
      .mockReturnValueOnce(slowOlder.promise)
      .mockReturnValueOnce(fastNewer.promise);

    await mountProfile();
    await openEditForm();

    const usernameInput = findByTestId(container, 'profile-username-input')!;

    await act(async () => {
      setInputValue(usernameInput, 'first_handle');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310);
    });
    expect(hoisted.checkUsernameAvailability).toHaveBeenCalledTimes(1);

    await act(async () => {
      setInputValue(usernameInput, 'second_handle');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310);
    });
    expect(hoisted.checkUsernameAvailability).toHaveBeenCalledTimes(2);

    // Newer completes first -> available
    await act(async () => {
      fastNewer.resolve({ available: true, normalized: 'second_handle', isCurrent: false });
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'profile-username-available') !== null).toBe(true);

    // Older resolves late as unavailable -> must be ignored
    await act(async () => {
      slowOlder.resolve({
        available: false,
        normalized: 'first_handle',
        isCurrent: false,
        reason: 'Old stale taken response',
      });
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'profile-username-available') !== null).toBe(true);
    expect(findByTestId(container, 'profile-username-unavailable') === null).toBe(true);
  });

  it('9. renders checking, available, unavailable, and advisory network error states appropriately', async () => {
    vi.useFakeTimers();
    const pendingCheck = createDeferred<{
      available: boolean;
      normalized: string;
      isCurrent: boolean;
      reason?: string;
    }>();

    hoisted.checkUsernameAvailability
      .mockReturnValueOnce(pendingCheck.promise)
      .mockResolvedValueOnce({
        available: false,
        normalized: 'taken_user',
        isCurrent: false,
        reason: 'Already claimed by another member.',
      })
      .mockRejectedValueOnce(new Error('Timeout'));

    await mountProfile();
    await openEditForm();
    const usernameInput = findByTestId(container, 'profile-username-input')!;

    // Checking -> Available
    await act(async () => {
      setInputValue(usernameInput, 'free_handle');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310);
    });
    expect(findByTestId(container, 'profile-username-checking') !== null).toBe(true);

    await act(async () => {
      pendingCheck.resolve({ available: true, normalized: 'free_handle', isCurrent: false });
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'profile-username-available') !== null).toBe(true);

    // Unavailable with reason
    await act(async () => {
      setInputValue(usernameInput, 'taken_user');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310);
      await flushMicrotasks();
    });
    expect(findByTestId(container, 'profile-username-unavailable') !== null).toBe(true);
    expect(collectText(findByTestId(container, 'profile-username-feedback'))).toContain(
      'Already claimed by another member.'
    );

    // Advisory check network error
    await act(async () => {
      setInputValue(usernameInput, 'retry_user');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310);
      await flushMicrotasks();
    });
    expect(collectText(findByTestId(container, 'profile-username-feedback'))).toContain(
      'Could not verify availability right now. Saving will validate.'
    );
  });

  it('10. successful updateProfile refreshes view, displays confirmation, and syncs Firebase Auth displayName', async () => {
    await mountProfile();
    await openEditForm();

    await act(async () => {
      setInputValue(findByTestId(container, 'profile-display-name-input')!, 'Jordan M. Updated');
      setInputValue(findByTestId(container, 'profile-username-input')!, 'jordan_updated');
      setInputValue(findByTestId(container, 'profile-phone-input')!, '+1 555-222-3333');
    });

    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });

    expect(hoisted.updateProfileMutation).toHaveBeenCalledWith({
      displayName: 'Jordan M. Updated',
      username: 'jordan_updated',
      phoneNumber: '+1 555-222-3333',
    });
    expect(hoisted.updateFirebaseAuthProfile).toHaveBeenCalledWith(
      hoisted.firebaseAuthClient.currentUser,
      { displayName: 'Jordan M. Updated' }
    );
    expect(findByTestId(container, 'profile-edit-form') === null).toBe(true);
    expect(collectText(findByTestId(container, 'profile-save-success'))).toContain(
      'Profile updated successfully.'
    );
    expect(collectText(findByTestId(container, 'profile-display-name-val'))).toContain(
      'Jordan M. Updated'
    );
    expect(collectText(findByTestId(container, 'profile-username-val'))).toContain('@jordan_updated');
    expect(collectText(findByTestId(container, 'profile-phone-val'))).toContain('+1 555-222-3333');
  });

  it('11. backend CONFLICT or BAD_REQUEST error on save displays profile-form-error', async () => {
    hoisted.updateProfileMutation.mockRejectedValueOnce(new Error('Username is already taken.'));

    await mountProfile();
    await openEditForm();

    await act(async () => {
      setInputValue(findByTestId(container, 'profile-username-input')!, 'taken_handle');
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });

    const formErr = findByTestId(container, 'profile-form-error');
    expect(formErr !== null).toBe(true);
    expect(collectText(formErr)).toContain('Username is already taken.');
  });

  it('12. failed save keeps edit form open and preserves edited input values for retry', async () => {
    hoisted.updateProfileMutation.mockRejectedValueOnce(new Error('CONFLICT: username claimed'));

    await mountProfile();
    await openEditForm();

    await act(async () => {
      setInputValue(findByTestId(container, 'profile-display-name-input')!, 'Jordan Retry');
      setInputValue(findByTestId(container, 'profile-username-input')!, 'claimed_handle');
      setInputValue(findByTestId(container, 'profile-phone-input')!, '+1 555-888-9999');
    });

    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });

    expect(findByTestId(container, 'profile-edit-form') !== null).toBe(true);
    expect(findByTestId(container, 'profile-display-name-input')!.value).toBe('Jordan Retry');
    expect(findByTestId(container, 'profile-username-input')!.value).toBe('claimed_handle');
    expect(findByTestId(container, 'profile-phone-input')!.value).toBe('+1 555-888-9999');
  });

  it('13. contact phone preserves optional/null semantics and rejects malformed phone locally', async () => {
    // 13a. Unchanged empty phone is omitted; malformed phone is rejected before mutate
    hoisted.getProfile.mockResolvedValueOnce({
      ...BASE_PROFILE,
      username: null,
      phoneNumber: null,
    });
    await mountProfile();
    await openEditForm();

    // Invalid short phone -> blocked by updateProfileSchema
    await act(async () => {
      setInputValue(findByTestId(container, 'profile-phone-input')!, '12');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });
    expect(hoisted.updateProfileMutation).not.toHaveBeenCalled();
    expect(findByTestId(container, 'profile-form-error') !== null).toBe(true);

    // Clear invalid text back to empty -> omits phoneNumber field
    await act(async () => {
      setInputValue(findByTestId(container, 'profile-phone-input')!, '');
      setInputValue(findByTestId(container, 'profile-display-name-input')!, 'Jordan Plain');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });
    expect(hoisted.updateProfileMutation).toHaveBeenCalledWith({
      displayName: 'Jordan Plain',
    });

    // 13b. Existing phone cleared to empty sends phoneNumber: null
    hoisted.updateProfileMutation.mockClear();
    await openEditForm();
    await act(async () => {
      setInputValue(findByTestId(container, 'profile-phone-input')!, '+1 555-333-4444');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });
    expect(hoisted.updateProfileMutation).toHaveBeenLastCalledWith({
      displayName: 'Jordan Plain',
      phoneNumber: '+1 555-333-4444',
    });

    await openEditForm();
    await act(async () => {
      setInputValue(findByTestId(container, 'profile-phone-input')!, '   ');
    });
    await act(async () => {
      submitForm(findByTestId(container, 'profile-edit-form')!);
      await flushMicrotasks();
    });
    expect(hoisted.updateProfileMutation).toHaveBeenLastCalledWith({
      displayName: 'Jordan Plain',
      phoneNumber: null,
    });
  });

  it('14. duplicate simultaneous submissions while updateProfile is in-flight only invoke mutate once', async () => {
    const saveDeferred = createDeferred<MobileUserProfile>();
    hoisted.updateProfileMutation.mockReturnValueOnce(saveDeferred.promise);

    await mountProfile();
    await openEditForm();

    await act(async () => {
      setInputValue(findByTestId(container, 'profile-display-name-input')!, 'Jordan Locked');
    });

    await act(async () => {
      const form = findByTestId(container, 'profile-edit-form')!;
      submitForm(form);
      submitForm(form);
      submitForm(form);
    });

    expect(hoisted.updateProfileMutation).toHaveBeenCalledTimes(1);

    await act(async () => {
      saveDeferred.resolve({ ...BASE_PROFILE, displayName: 'Jordan Locked' });
      await flushMicrotasks();
    });

    expect(collectText(findByTestId(container, 'profile-display-name-val'))).toContain('Jordan Locked');
  });

  it('15. unmount during pending getProfile, username debounce, and updateProfile cancels timers and suppresses stale updates without warnings', async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Case A: unmount while getProfile is pending
    const getDeferred = createDeferred<MobileUserProfile>();
    hoisted.getProfile.mockReturnValueOnce(getDeferred.promise);

    await act(async () => {
      root!.render(React.createElement(ProfileScreen));
    });
    await act(async () => {
      root!.unmount();
    });
    await act(async () => {
      getDeferred.resolve({ ...BASE_PROFILE });
      await flushMicrotasks();
    });

    // Case B: remount, open edit, trigger username debounce + updateProfile, then unmount before settlement
    root = createRoot(container as unknown as HTMLElement);
    hoisted.getProfile.mockResolvedValueOnce({ ...BASE_PROFILE });
    const saveDeferred = createDeferred<MobileUserProfile>();
    hoisted.updateProfileMutation.mockReturnValueOnce(saveDeferred.promise);

    await mountProfile();
    await openEditForm();

    await act(async () => {
      setInputValue(findByTestId(container, 'profile-username-input')!, 'pending_check');
      submitForm(findByTestId(container, 'profile-edit-form')!);
    });

    await act(async () => {
      root!.unmount();
      root = null;
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
      saveDeferred.resolve({ ...BASE_PROFILE, username: 'pending_check' });
      await flushMicrotasks();
    });

    // Pending debounce timer must have been cleared on unmount
    expect(hoisted.checkUsernameAvailability).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });
});
