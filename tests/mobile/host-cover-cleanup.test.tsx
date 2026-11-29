import { describe, it, expect, vi, beforeEach } from 'vitest';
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
  type?: string;
  files?: unknown;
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
  const children = (n.childNodes || []).map(collectText).join(' ');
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

const mockStorageRefFn = vi.fn().mockReturnValue({ fullPath: 'events/uid_owner_1/fail.jpg' });
const mockDeleteObjectFn = vi.fn();
let mockStorageInstance: object | null = { __mockStorage: true };

vi.mock('firebase/storage', () => ({
  ref: (...args: unknown[]) => mockStorageRefFn(...args),
  deleteObject: (...args: unknown[]) => mockDeleteObjectFn(...args),
  uploadBytesResumable: vi.fn(),
  getDownloadURL: vi.fn(),
}));

vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileStorage: () => mockStorageInstance,
}));

const hoisted = vi.hoisted(() => ({
  actualDeleteEventImage: null as ((url: string) => Promise<boolean>) | null,
}));

const mockUploadEventImage = vi.fn();
const mockDeleteEventImage = vi.fn();

vi.mock('../../mobile/src/lib/event-images', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mobile/src/lib/event-images')>();
  hoisted.actualDeleteEventImage = actual.deleteEventImage;
  return {
    ...actual,
    uploadEventImage: (...args: unknown[]) => mockUploadEventImage(...args),
    deleteEventImage: (...args: unknown[]) => mockDeleteEventImage(...args),
  };
});

vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid_owner_1', isAnonymous: false },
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

import { HostEventForm } from '../../mobile/src/components/host/HostEventForm';
import type { HostEditableEvent } from '../../mobile/src/lib/api';

const INITIAL_COVER_URL =
  'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Fold_cover.jpg?alt=media';

const BASE_EDIT_EVENT: HostEditableEvent = {
  id: 'evt_cover_1',
  hostUserId: 'uid_owner_1',
  hostDisplayName: 'Dr. Ada',
  title: 'Clinic Morning Queue',
  description: 'Walk-in medical consultations.',
  category: 'CLINIC',
  status: 'ACTIVE',
  coverImageUrl: INITIAL_COVER_URL,
  youtubeVideoUrl: null,
  supportedModes: ['LIVE_QUEUE'],
  location: { placeName: 'Main Clinic', address: '100 Health Ave', lat: 23.81, lng: 90.41 },
  timezone: 'Asia/Dhaka',
  schedule: { type: 'RECURRING', timezone: 'Asia/Dhaka', rules: [], exceptions: [] },
  defaultQueueConfig: { tokenPrefix: 'A', defaultServiceTimeMins: 10 },
  defaultApptConfig: null,
  intakeSchema: [],
  ratingMetrics: { average: 4.9, count: 15 },
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-10T00:00:00.000Z',
};

function createFakeImageFile(name = 'new.png') {
  return { name, type: 'image/png', size: 2048 } as File;
}

describe('AUD-11 — Mobile HostEventForm Storage Cover Image Cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStorageInstance = { __mockStorage: true };
    mockDeleteEventImage.mockResolvedValue(true);
  });

  function mountEditForm(
    eventOverrides: Partial<HostEditableEvent> = {},
    onSubmitUpdate = vi.fn().mockResolvedValue(undefined)
  ) {
    const container = createMockElement('DIV');
    container.ownerDocument = mockDoc;
    const root = createRoot(container as unknown as HTMLElement);

    act(() => {
      root.render(
        <HostEventForm
          mode="edit"
          initialEvent={{ ...BASE_EDIT_EVENT, ...eventOverrides }}
          onSubmitUpdate={onSubmitUpdate}
        />
      );
    });

    return {
      container,
      onSubmitUpdate,
      triggerFileSelect: async (file: File) => {
        const input = findByTestId(container, 'cover-image-input')!;
        input.files = [file];
        // React 19 tracks input value/files on change; trigger change on the input node
        await act(async () => {
          input.dispatchEvent({ type: 'change', target: input });
          await Promise.resolve();
          await Promise.resolve();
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

  it('retains existing Storage cover on Remove until onSubmitUpdate succeeds, and tolerates delete failures', async () => {
    const onSubmitUpdate = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce(undefined);

    const view = mountEditForm({}, onSubmitUpdate);

    // 1. Clicking Remove must NOT delete the persisted cover immediately
    const removeBtn = findByTestId(view.container, 'remove-cover-image-btn')!;
    act(() => {
      removeBtn.click();
    });
    expect(mockDeleteEventImage).not.toHaveBeenCalled();

    // 2. Failed save must STILL NOT delete the persisted cover
    const form = findByTestId(view.container, 'host-event-form')!;
    await act(async () => {
      form.dispatchEvent({ type: 'submit', target: form });
      await Promise.resolve();
    });
    expect(onSubmitUpdate).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).not.toHaveBeenCalled();

    // 3. Even if Storage deletion fails softly after retry save succeeds, save completes cleanly
    mockDeleteEventImage.mockResolvedValueOnce(false);
    await act(async () => {
      form.dispatchEvent({ type: 'submit', target: form });
      await Promise.resolve();
    });
    expect(onSubmitUpdate).toHaveBeenCalledTimes(2);
    expect(mockDeleteEventImage).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).toHaveBeenCalledWith(INITIAL_COVER_URL);

    view.unmount();
  });

  it('cleans up replaced/uncommitted temporary uploads on replace, remove, and unmount without touching saved cover', async () => {
    const tempUrl1 =
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Ftemp_1.png?alt=media';
    const tempUrl2 =
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Ftemp_2.png?alt=media';
    const cancelSpy = vi.fn();

    mockUploadEventImage
      .mockReturnValueOnce({
        promise: Promise.resolve({ downloadUrl: tempUrl1, storagePath: 'events/uid_owner_1/temp_1.png' }),
        cancel: vi.fn(),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ downloadUrl: tempUrl2, storagePath: 'events/uid_owner_1/temp_2.png' }),
        cancel: vi.fn(),
      })
      .mockReturnValueOnce({
        promise: new Promise(() => {}),
        cancel: cancelSpy,
      });

    const view = mountEditForm();

    // Upload temp1 -> replaces preview only; saved cover untouched
    await view.triggerFileSelect(createFakeImageFile('temp1.png'));
    expect(mockDeleteEventImage).not.toHaveBeenCalled();

    // Upload temp2 -> deletes superseded uncommitted temp1 immediately, keeps saved cover untouched
    await view.triggerFileSelect(createFakeImageFile('temp2.png'));
    expect(mockDeleteEventImage).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).toHaveBeenCalledWith(tempUrl1);

    // Start an in-flight upload3 and unmount before saving -> cancels upload3 & deletes uncommitted temp2
    const input = findByTestId(view.container, 'cover-image-input')!;
    input.files = [createFakeImageFile('temp3.png')];
    act(() => {
      input.dispatchEvent({ type: 'change', target: input });
    });

    view.unmount();

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).toHaveBeenCalledWith(tempUrl2);
    expect(mockDeleteEventImage).not.toHaveBeenCalledWith(INITIAL_COVER_URL);
  });

  it('never attempts Storage deletion for external non-QueueFlow URLs when replaced', async () => {
    const externalUrl = 'https://cdn.example.com/external-banner.jpg';
    const view = mountEditForm({ coverImageUrl: externalUrl });

    const removeBtn = findByTestId(view.container, 'remove-cover-image-btn')!;
    act(() => {
      removeBtn.click();
    });

    const form = findByTestId(view.container, 'host-event-form')!;
    await act(async () => {
      form.dispatchEvent({ type: 'submit', target: form });
      await Promise.resolve();
    });

    expect(view.onSubmitUpdate).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).not.toHaveBeenCalled();

    view.unmount();
  });

  it('Fix A: logs observable console.warn without throwing when real Storage deleteEventImage fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const resRejected = await hoisted.actualDeleteEventImage!(
        'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Fmissing.jpg?token=secret-tok'
      );
      expect(resRejected).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Could not delete image from Firebase Storage'),
        expect.any(String)
      );
      // Must never leak raw URL/token parameters
      expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('secret-tok');

      mockStorageInstance = null;
      const resNoStorage = await hoisted.actualDeleteEventImage!('events/uid_owner_1/missing.jpg');
      expect(resNoStorage).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Firebase Storage is not configured')
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('Fix B: suppresses upload error banner on intentional cancel (Remove/replace), while displaying genuine upload errors', async () => {
    let rejectCanceled!: (err: Error) => void;
    let rejectGenuine!: (err: Error) => void;
    const cancelSpy = vi.fn(() => {
      rejectCanceled(new Error('Firebase Storage: User canceled the upload/download.'));
    });

    mockUploadEventImage
      .mockReturnValueOnce({
        promise: new Promise((_, reject) => {
          rejectCanceled = reject;
        }),
        cancel: cancelSpy,
      })
      .mockReturnValueOnce({
        promise: new Promise((_, reject) => {
          rejectGenuine = reject;
        }),
        cancel: vi.fn(),
      });

    const view = mountEditForm();

    // 1. Start upload1, then intentionally click Remove while it is running
    const input = findByTestId(view.container, 'cover-image-input')!;
    input.files = [createFakeImageFile('canceled.png')];
    act(() => {
      input.dispatchEvent({ type: 'change', target: input });
    });

    const removeBtn = findByTestId(view.container, 'remove-cover-image-btn')!;
    await act(async () => {
      removeBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(findByTestId(view.container, 'cover-upload-error') === null).toBe(true);

    // 2. Genuine upload failure must still display an error banner
    input.files = [createFakeImageFile('broken.png')];
    act(() => {
      input.dispatchEvent({ type: 'change', target: input });
    });
    await act(async () => {
      rejectGenuine(new Error('Network interrupted during upload.'));
      await Promise.resolve();
      await Promise.resolve();
    });

    const errBanner = findByTestId(view.container, 'cover-upload-error');
    expect(errBanner).not.toBeNull();
    expect(collectText(errBanner)).toContain('Network interrupted during upload.');

    view.unmount();
  });

  it('Fix C: preserves newly committed cover across synchronous unmount (replaceRoute) in edit & create, and restores tracking if save fails', async () => {
    const newEditTempUrl =
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Fcommitted_edit.png?alt=media';
    const failEditTempUrl =
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Ffailed_edit.png?alt=media';
    const newCreateTempUrl =
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Fcommitted_create.png?alt=media';

    mockUploadEventImage
      .mockReturnValueOnce({
        promise: Promise.resolve({ downloadUrl: newEditTempUrl, storagePath: 'events/uid_owner_1/committed_edit.png' }),
        cancel: vi.fn(),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ downloadUrl: failEditTempUrl, storagePath: 'events/uid_owner_1/failed_edit.png' }),
        cancel: vi.fn(),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ downloadUrl: newCreateTempUrl, storagePath: 'events/uid_owner_1/committed_create.png' }),
        cancel: vi.fn(),
      });

    // 1. Edit flow: failed save keeps temp eligible for cleanup; synchronous unmount on successful retry keeps new cover & deletes old cover
    const container = createMockElement('DIV');
    container.ownerDocument = mockDoc;
    const root = createRoot(container as unknown as HTMLElement);
    let failFirst = true;

    const onSubmitUpdate = vi.fn().mockImplementation(async () => {
      if (failFirst) {
        failFirst = false;
        throw new Error('Save failed temporarily');
      }
      // Simulate HostEditEventScreen synchronously unmounting via replaceRoute before promise finishes
      root.unmount();
    });

    act(() => {
      root.render(
        <HostEventForm
          mode="edit"
          initialEvent={BASE_EDIT_EVENT}
          onSubmitUpdate={onSubmitUpdate}
        />
      );
    });

    const input = findByTestId(container, 'cover-image-input')!;
    input.files = [createFakeImageFile('committed_edit.png')];
    await act(async () => {
      input.dispatchEvent({ type: 'change', target: input });
      await Promise.resolve();
      await Promise.resolve();
    });

    const form = findByTestId(container, 'host-event-form')!;
    // Failed submit must not delete new temp or old cover
    await act(async () => {
      form.dispatchEvent({ type: 'submit', target: form });
      await Promise.resolve();
    });
    expect(mockDeleteEventImage).not.toHaveBeenCalled();

    // Retry submit succeeds with synchronous unmount: committed temp preserved, old saved cover deleted
    await act(async () => {
      form.dispatchEvent({ type: 'submit', target: form });
      await Promise.resolve();
    });
    expect(mockDeleteEventImage).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).toHaveBeenCalledWith(INITIAL_COVER_URL);
    expect(mockDeleteEventImage).not.toHaveBeenCalledWith(newEditTempUrl);

    // 2. Failed save leaves temp upload tracked so subsequent unmount without saving cleans it up
    mockDeleteEventImage.mockClear();
    const failContainer = createMockElement('DIV');
    failContainer.ownerDocument = mockDoc;
    const failRoot = createRoot(failContainer as unknown as HTMLElement);
    act(() => {
      failRoot.render(
        <HostEventForm
          mode="edit"
          initialEvent={BASE_EDIT_EVENT}
          onSubmitUpdate={vi.fn().mockRejectedValue(new Error('DB write rejected'))}
        />
      );
    });
    const failFileInput = findByTestId(failContainer, 'cover-image-input')!;
    failFileInput.files = [createFakeImageFile('failed_edit.png')];
    await act(async () => {
      failFileInput.dispatchEvent({ type: 'change', target: failFileInput });
      await Promise.resolve();
      await Promise.resolve();
    });
    const failForm = findByTestId(failContainer, 'host-event-form')!;
    await act(async () => {
      failForm.dispatchEvent({ type: 'submit', target: failForm });
      await Promise.resolve();
    });
    expect(mockDeleteEventImage).not.toHaveBeenCalled();
    act(() => {
      failRoot.unmount();
    });
    expect(mockDeleteEventImage).toHaveBeenCalledWith(failEditTempUrl);
    expect(mockDeleteEventImage).not.toHaveBeenCalledWith(INITIAL_COVER_URL);

    // 3. Create flow: synchronous unmount inside onSubmitCreate preserves newly committed cover
    mockDeleteEventImage.mockClear();
    const createContainer = createMockElement('DIV');
    createContainer.ownerDocument = mockDoc;
    const createRootNode = createRoot(createContainer as unknown as HTMLElement);

    const onSubmitCreate = vi.fn().mockImplementation(async () => {
      createRootNode.unmount();
    });

    act(() => {
      createRootNode.render(
        <HostEventForm mode="create" onSubmitCreate={onSubmitCreate} />
      );
    });

    const inputsById = new Map<string, MockDomElement>();
    const collectById = (n: MockDomElement) => {
      const idAttr = n.getAttribute?.('id');
      if (idAttr) inputsById.set(idAttr, n);
      n.childNodes.forEach(collectById);
    };
    collectById(createContainer);

    const createFileInput = findByTestId(createContainer, 'cover-image-input')!;
    createFileInput.files = [createFakeImageFile('committed_create.png')];
    await act(async () => {
      createFileInput.dispatchEvent({ type: 'change', target: createFileInput });
      await Promise.resolve();
      await Promise.resolve();
    });

    const hostInput = inputsById.get('host-display-name')!;
    const titleInput = inputsById.get('host-event-title')!;
    const descInput = inputsById.get('host-event-description')!;
    const placeInput = inputsById.get('host-place-name')!;
    expect(hostInput).toBeDefined();
    expect(titleInput).toBeDefined();
    expect(descInput).toBeDefined();
    expect(placeInput).toBeDefined();

    for (const [el, val] of [
      [hostInput, 'Dr. Ada'],
      [titleInput, 'Create Cover Event'],
      [descInput, 'Create cover description here.'],
      [placeInput, 'Main Hall'],
    ] as const) {
      await act(async () => {
        el.value = val;
        const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
        const reactProps = propsKey
          ? ((el as unknown as Record<string, unknown>)[propsKey] as {
              onChange?: (ev: { target: { value: string }; currentTarget: { value: string } }) => void;
            })
          : null;
        reactProps?.onChange?.({ target: { value: val }, currentTarget: { value: val } });
      });
    }

    const createForm = findByTestId(createContainer, 'host-event-form')!;
    await act(async () => {
      createForm.dispatchEvent({ type: 'submit', target: createForm });
      await Promise.resolve();
    });
    const formErrNode = findByTestId(createContainer, 'host-event-form-error');
    expect(formErrNode ? collectText(formErrNode) : '').toBe('');
    expect(onSubmitCreate).toHaveBeenCalledTimes(1);
    expect(mockDeleteEventImage).not.toHaveBeenCalledWith(newCreateTempUrl);
  });
});
