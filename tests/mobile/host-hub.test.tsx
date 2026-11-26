import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NavigationProvider,
  transitionPushRoute,
  transitionReplaceRoute,
  transitionBack,
  transitionTab,
  createEmptyTabStacks,
  type NavigationState,
} from '../../mobile/src/context/NavigationContext';
import { HostHubScreen } from '../../mobile/src/screens/HostHubScreen';
import { HostCreateEventScreen } from '../../mobile/src/screens/HostCreateEventScreen';
import { HostEditEventScreen, formatHostEditError } from '../../mobile/src/screens/HostEditEventScreen';
import { HostDashboardScreen } from '../../mobile/src/screens/HostDashboardScreen';
import {
  HostVerificationGate,
  clearRecaptchaSafely,
  executePhoneOtpConfirmation,
} from '../../mobile/src/components/host/HostVerificationGate';
import { HostEventForm, validateHostEventDraft } from '../../mobile/src/components/host/HostEventForm';
import {
  validateEventImageFile,
  isHostStorageUrl,
  getEventImageStoragePath,
} from '../../mobile/src/lib/event-images';
import * as authModule from '../../mobile/src/context/AuthContext';
import type { HostEditableEvent } from '../../mobile/src/lib/api';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) },
}));

const SAMPLE_EDITABLE_EVENT: HostEditableEvent = {
  id: 'evt_host_1',
  hostUserId: 'uid_owner_1',
  hostDisplayName: 'Dr. Ada',
  title: 'Clinic Morning Queue',
  description: 'Walk-in medical consultations.',
  category: 'CLINIC',
  status: 'ACTIVE',
  coverImageUrl: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fuid_owner_1%2Fcover.jpg',
  youtubeVideoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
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

describe('R5 — Android Host Hub, Verification, Creation, Editing & Ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Host Hub Guest Gate & Registered States', () => {
    it('shows sign-in gate and zero hosting controls for anonymous users', () => {
      vi.spyOn(authModule, 'useAuth').mockReturnValue({
        user: { uid: 'anon_1', isAnonymous: true } as never,
        loading: false,
        isAnonymous: true,
        error: null,
      } as never);

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostHubScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="host-hub-guest-gate"');
      expect(markup).toContain('Sign In to Host Events');
      expect(markup).not.toContain('data-testid="host-create-event-btn"');
      expect(markup).not.toContain('data-testid="host-events-list"');
    });

    it('shows loading skeleton while auth is initializing', () => {
      vi.spyOn(authModule, 'useAuth').mockReturnValue({
        user: null,
        loading: true,
        isAnonymous: true,
        error: null,
      } as never);

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostHubScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="host-hub-loading"');
    });

    it('renders registered host dashboard with Create New Event CTA', () => {
      vi.spyOn(authModule, 'useAuth').mockReturnValue({
        user: { uid: 'uid_owner_1', isAnonymous: false, displayName: 'Ada' } as never,
        loading: false,
        isAnonymous: false,
        error: null,
      } as never);

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostHubScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="host-hub-dashboard"');
      expect(markup).toContain('data-testid="host-create-event-btn"');
      expect(markup).toContain('Create New Event');
    });
  });

  describe('2. Host Verification Gate', () => {
    it('shows missing email and phone verification steps clearly', () => {
      const markup = renderToStaticMarkup(
        <HostVerificationGate
          status={{
            isAnonymous: false,
            email: 'ada@example.com',
            emailVerified: false,
            phoneNumber: null,
            phoneVerified: false,
          }}
          onRefreshStatus={vi.fn().mockResolvedValue(undefined)}
        />
      );

      expect(markup).toContain('data-testid="host-verification-gate"');
      expect(markup).toContain('data-testid="send-email-verification-btn"');
      expect(markup).toContain('data-testid="send-phone-otp-btn"');
      expect(markup).toContain('Unverified');
    });

    it('hides email CTA when email is verified and only requests phone verification', () => {
      const markup = renderToStaticMarkup(
        <HostVerificationGate
          status={{
            isAnonymous: false,
            email: 'ada@example.com',
            emailVerified: true,
            phoneNumber: null,
            phoneVerified: false,
          }}
          onRefreshStatus={vi.fn().mockResolvedValue(undefined)}
        />
      );

      expect(markup).toContain('Verified');
      expect(markup).not.toContain('data-testid="send-email-verification-btn"');
      expect(markup).toContain('data-testid="send-phone-otp-btn"');
    });
  });

  describe('3. Event Form Validation, Creation & Editing', () => {
    const validBaseDraft = {
      mode: 'create' as const,
      hostDisplayName: 'Ada Clinic',
      title: 'Morning Walk-In',
      description: 'General consultation.',
      placeName: 'Building A',
      latStr: '23.81',
      lngStr: '90.41',
      timezone: 'Asia/Dhaka',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      eventMode: 'LIVE_QUEUE' as const,
      operatingDays: [1, 2, 3],
      startTime: '09:00',
      endTime: '17:00',
      capacityPerSlot: 2,
      advanceBookingDays: 14,
      serviceTimeMins: 10,
      intakeQuestions: [],
    };

    it('accepts valid live-queue and appointment drafts', () => {
      expect(validateHostEventDraft(validBaseDraft)).toBeNull();
      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          eventMode: 'APPOINTMENT',
        })
      ).toBeNull();
    });

    it('rejects missing required fields, mismatched coordinates, invalid timezone, and invalid YouTube URL', () => {
      expect(validateHostEventDraft({ ...validBaseDraft, title: '  ' })).toContain('title is required');
      expect(validateHostEventDraft({ ...validBaseDraft, latStr: '23.8', lngStr: '' })).toContain(
        'both latitude and longitude'
      );
      expect(validateHostEventDraft({ ...validBaseDraft, timezone: 'Invalid/Zone' })).toContain(
        'valid IANA timezone'
      );
      expect(validateHostEventDraft({ ...validBaseDraft, youtubeUrl: 'https://vimeo.com/123' })).toContain(
        'valid YouTube'
      );
    });

    it('rejects invalid appointment hours, empty days, and malformed intake questions', () => {
      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          eventMode: 'APPOINTMENT',
          operatingDays: [],
        })
      ).toContain('at least one operating day');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          eventMode: 'APPOINTMENT',
          startTime: '17:00',
          endTime: '09:00',
        })
      ).toContain('End time must be later than start time');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: ' , ' },
          ],
        })
      ).toContain('at least 2 non-empty options');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: 'Only One' },
          ],
        })
      ).toContain('at least 2 non-empty options');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: 'Alpha,   ,  ' },
          ],
        })
      ).toContain('at least 2 non-empty options');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: 'Billing, billing' },
          ],
        })
      ).toContain('duplicate option');

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: 'Billing, Support' },
            { id: 'q2', type: 'DROPDOWN', label: 'Priority', required: false, optionsText: 'Standard, Urgent' },
          ],
        })
      ).toBeNull();

      expect(
        validateHostEventDraft({
          ...validBaseDraft,
          intakeQuestions: [
            { id: 'q1', type: 'DROPDOWN', label: 'Department', required: true, optionsText: 'Billing, Support' },
            { id: 'q2', type: 'DROPDOWN', label: 'Priority', required: false, optionsText: 'Urgent' },
          ],
        })
      ).toContain('"Priority" requires at least 2 non-empty options');
    });

    it('populates HostEventForm in edit mode with existing server data and preserves cover image preview', () => {
      vi.spyOn(authModule, 'useAuth').mockReturnValue({
        user: { uid: 'uid_owner_1', isAnonymous: false } as never,
        loading: false,
        isAnonymous: false,
      } as never);

      const markup = renderToStaticMarkup(
        <HostEventForm mode="edit" initialEvent={SAMPLE_EDITABLE_EVENT} />
      );

      expect(markup).toContain('Clinic Morning Queue');
      expect(markup).toContain('Walk-in medical consultations.');
      expect(markup).toContain('Main Clinic');
      expect(markup).toContain('data-testid="cover-image-preview"');
      expect(markup).toContain('data-testid="queue-config-section"');
      expect(markup).not.toContain('data-testid="intake-builder-section"');
    });

    it('renders HostCreateEventScreen and HostEditEventScreen loading shells cleanly', () => {
      vi.spyOn(authModule, 'useAuth').mockReturnValue({
        user: { uid: 'uid_owner_1', isAnonymous: false } as never,
        loading: false,
        isAnonymous: false,
      } as never);

      const createMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostCreateEventScreen />
        </NavigationProvider>
      );
      expect(createMarkup).toContain('Create Event');

      const editMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostEditEventScreen eventId="evt_host_1" />
        </NavigationProvider>
      );
      expect(editMarkup).toContain('Edit Event');

      const dashMarkup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostDashboardScreen eventId="evt_host_1" />
        </NavigationProvider>
      );
      expect(dashMarkup).toContain('Host Management');
    });
  });

  describe('4. Image Validation, Storage Ownership & Authorization', () => {
    it('validates image MIME type and 5 MB limit', () => {
      expect(validateEventImageFile({ size: 1024, type: 'image/png', name: 'cover.png' }).valid).toBe(
        true
      );
      expect(
        validateEventImageFile({ size: 6 * 1024 * 1024, type: 'image/png', name: 'big.png' }).valid
      ).toBe(false);
      expect(
        validateEventImageFile({ size: 1024, type: 'application/pdf', name: 'doc.pdf' }).valid
      ).toBe(false);
    });

    it('scopes storage paths and rejects cross-user storage URLs', () => {
      const path = getEventImageStoragePath('uid_owner_1', 'banner.png');
      expect(path.startsWith('events/uid_owner_1/')).toBe(true);
      expect(isHostStorageUrl('events/uid_owner_1/123_abc.png', 'uid_owner_1')).toBe(true);
      expect(isHostStorageUrl('events/uid_other_2/123_abc.png', 'uid_owner_1')).toBe(false);
      expect(isHostStorageUrl('events/uid_owner_1/../uid_other_2/x.png', 'uid_owner_1')).toBe(false);
    });

    it('formats non-owner FORBIDDEN and missing NOT_FOUND errors without leaking internal details', () => {
      const forbidden = formatHostEditError(new Error('You are not authorized to edit this event.'));
      expect(forbidden.isForbidden).toBe(true);
      expect(forbidden.message).toContain('Only the event owner');

      const notFound = formatHostEditError(new Error('Event not found'));
      expect(notFound.isForbidden).toBe(false);
      expect(notFound.message).toContain('could not be found');
    });
  });

  describe('5. Host Tab Navigation, Back Stack & Tab Switching', () => {
    it('supports host-create-event -> host-dashboard -> host-edit-event -> Back without disturbing explore stack', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };
      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt_pub_1' });
      state = transitionTab(state, 'host');
      state = transitionPushRoute(state, { name: 'host-create-event' });
      state = transitionReplaceRoute(state, { name: 'host-dashboard', eventId: 'evt_host_1' });
      state = transitionPushRoute(state, { name: 'host-edit-event', eventId: 'evt_host_1' });

      expect(state.tabStacks?.host).toEqual([
        { name: 'host-dashboard', eventId: 'evt_host_1' },
        { name: 'host-edit-event', eventId: 'evt_host_1' },
      ]);

      // Switch to explore and back; both tab stacks stay intact
      state = transitionTab(state, 'explore');
      expect(state.tabStacks?.explore).toEqual([{ name: 'event-detail', eventId: 'evt_pub_1' }]);
      state = transitionTab(state, 'host');

      state = transitionBack(state).nextState;
      expect(state.tabStacks?.host).toEqual([{ name: 'host-dashboard', eventId: 'evt_host_1' }]);
      state = transitionBack(state).nextState;
      expect(state.tabStacks?.host).toEqual([]);
    });
  });

  describe('6. R5.2 — reCAPTCHA Cleanup & OTP Confirmation Lifecycle', () => {
    it('clears and resets reCAPTCHA verifier after successful OTP confirmation', async () => {
      const clearSpy = vi.fn();
      const recaptchaRef = { current: { clear: clearSpy } };
      const confirmingRef = { current: false };
      const confirmSpy = vi.fn().mockResolvedValue({ user: { uid: 'uid_1' } });
      const onSuccess = vi.fn().mockResolvedValue(undefined);

      const res = await executePhoneOtpConfirmation({
        confirmingRef,
        confirmationResult: { confirm: confirmSpy },
        code: '123456',
        recaptchaRef,
        onSuccess,
      });

      expect(res.ok).toBe(true);
      expect(confirmSpy).toHaveBeenCalledWith('123456');
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(recaptchaRef.current).toBeNull();
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(confirmingRef.current).toBe(false);
    });

    it('preserves reCAPTCHA & allows retry when OTP confirmation fails', async () => {
      const clearSpy = vi.fn();
      const recaptchaRef = { current: { clear: clearSpy } };
      const confirmingRef = { current: false };
      const confirmSpy = vi
        .fn()
        .mockRejectedValueOnce(new Error('Invalid verification code'))
        .mockResolvedValueOnce({ user: { uid: 'uid_1' } });
      const onSuccess = vi.fn().mockResolvedValue(undefined);

      const first = await executePhoneOtpConfirmation({
        confirmingRef,
        confirmationResult: { confirm: confirmSpy },
        code: '000000',
        recaptchaRef,
        onSuccess,
      });

      expect(first.ok).toBe(false);
      expect(first.error).toContain('Invalid verification code');
      expect(clearSpy).not.toHaveBeenCalled();
      expect(recaptchaRef.current).not.toBeNull();
      expect(confirmingRef.current).toBe(false);

      const retry = await executePhoneOtpConfirmation({
        confirmingRef,
        confirmationResult: { confirm: confirmSpy },
        code: '123456',
        recaptchaRef,
        onSuccess,
      });
      expect(retry.ok).toBe(true);
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(recaptchaRef.current).toBeNull();
    });

    it('prevents duplicate concurrent OTP confirmation submissions', async () => {
      const confirmingRef = { current: true };
      const confirmSpy = vi.fn();
      const recaptchaRef = { current: { clear: vi.fn() } };

      const res = await executePhoneOtpConfirmation({
        confirmingRef,
        confirmationResult: { confirm: confirmSpy },
        code: '123456',
        recaptchaRef,
        onSuccess: vi.fn(),
      });

      expect(res.ok).toBe(false);
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('clears reCAPTCHA safely on send-code failure or unmount without throwing', () => {
      const clearSpy = vi.fn().mockImplementation(() => {
        throw new Error('DOM removed');
      });
      const recaptchaRef = { current: { clear: clearSpy } };

      expect(() => clearRecaptchaSafely(recaptchaRef)).not.toThrow();
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(recaptchaRef.current).toBeNull();
    });
  });
});

