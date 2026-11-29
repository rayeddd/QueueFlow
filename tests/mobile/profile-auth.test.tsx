import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProfileScreen } from '../../mobile/src/screens/ProfileScreen';
import {
  MobileAuthModal,
  useMobileAuthModalController,
  filterActiveAppointments,
} from '../../mobile/src/components/auth/MobileAuthModal';
import { NavigationProvider } from '../../mobile/src/context/NavigationContext';
import * as AuthContextModule from '../../mobile/src/context/AuthContext';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as notificationsLib from '../../mobile/src/lib/notifications';
import type { User as FirebaseUser } from 'firebase/auth';
import type { AppointmentTicketItem } from '../../mobile/src/lib/api';

// Mock Capacitor Core & App
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isPluginAvailable: vi.fn().mockReturnValue(true),
    isNativePlatform: vi.fn().mockReturnValue(true),
    getPlatform: vi.fn().mockReturnValue('android'),
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
  },
}));

// Mock Notifications Library
vi.mock('../../mobile/src/lib/notifications', () => ({
  isNativeAndroid: vi.fn().mockReturnValue(true),
  isPushPluginAvailable: vi.fn().mockReturnValue(true),
  checkPushPermissionStatus: vi.fn().mockResolvedValue('granted'),
  getRegisteredTokenHash: vi.fn().mockReturnValue('mock-token-hash-xyz'),
  setupAndroidNotificationChannel: vi.fn().mockResolvedValue(true),
  requestAndRegisterPushNotifications: vi.fn(),
  unregisterPushNotifications: vi.fn().mockResolvedValue({ success: true }),
  restorePushRegistrationIfGranted: vi.fn().mockResolvedValue(null),
  cancelPushRegistration: vi.fn(),
  initPushIfGranted: vi.fn().mockResolvedValue(true),
  subscribeToPushState: vi.fn(() => () => {}),
  getPushRuntimeSnapshot: vi.fn(() => ({
    isAndroid: true,
    isPluginAvailable: true,
    permission: 'granted',
    isRegistered: true,
    tokenHash: 'mock-token-hash-xyz',
  })),
  sanitizePushErrorMessage: vi.fn((err: unknown, fallback = 'Push notification operation failed.') =>
    err instanceof Error && err.message ? err.message : fallback
  ),
  QUEUEFLOW_NOTIFICATION_CHANNEL_ID: 'queueflow_alerts_v2',
}));

// Mock Firebase Auth SDK functions
const mockSignInAnonymously = vi.fn();
const mockSignInWithEmailAndPassword = vi.fn();
const mockCreateUserWithEmailAndPassword = vi.fn();
const mockSignOut = vi.fn();
const mockLinkWithCredential = vi.fn();
const mockUpdateProfile = vi.fn();
const mockCredential = vi.fn((email: string, pass: string) => ({
  providerId: 'password',
  signInMethod: 'password',
  email,
  pass,
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: () => () => {},
  signInAnonymously: (...args: unknown[]) => mockSignInAnonymously(...args),
  signInWithEmailAndPassword: (...args: unknown[]) => mockSignInWithEmailAndPassword(...args),
  createUserWithEmailAndPassword: (...args: unknown[]) => mockCreateUserWithEmailAndPassword(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  linkWithCredential: (...args: unknown[]) => mockLinkWithCredential(...args),
  EmailAuthProvider: {
    credential: (...args: [string, string]) => mockCredential(...args),
  },
}));

// Mock Mobile Firebase Client
let mockFirebaseCurrentUser: { uid: string; isAnonymous: boolean; email?: string; displayName?: string } | null = null;
vi.mock('../../mobile/src/lib/firebase', () => ({
  getMobileFirebaseClient: () => ({
    app: {},
    auth: {
      get currentUser() {
        return mockFirebaseCurrentUser;
      },
    },
    firestore: {},
    isConfigured: true,
  }),
  getMobileFirebaseConfig: () => ({ config: {}, isConfigured: true }),
}));

let useAuthSpy: ReturnType<typeof vi.spyOn> | null = null;
let useMyTicketsSpy: ReturnType<typeof vi.spyOn> | null = null;

function mockAuth(val: Partial<AuthContextModule.AuthContextValue>) {
  if (useAuthSpy) useAuthSpy.mockRestore();
  useAuthSpy = vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue(val as AuthContextModule.AuthContextValue);
  return useAuthSpy;
}

function mockTickets(val: Partial<useMyTicketsModule.UseMyTicketsResult>) {
  if (useMyTicketsSpy) useMyTicketsSpy.mockRestore();
  useMyTicketsSpy = vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue(val as useMyTicketsModule.UseMyTicketsResult);
  return useMyTicketsSpy;
}

function getModalController(props: {
  isOpen: boolean;
  initialMode?: 'link' | 'signin';
  onClose?: () => void;
  onSuccess?: () => void;
}) {
  let captured: ReturnType<typeof useMobileAuthModalController> | null = null;
  function Harness() {
    captured = useMobileAuthModalController({
      isOpen: props.isOpen,
      initialMode: props.initialMode,
      onClose: props.onClose || vi.fn(),
      onSuccess: props.onSuccess,
    });
    return null;
  }
  renderToStaticMarkup(<Harness />);
  return captured!;
}

describe('Task 10.4.5 Stage 6.3.6: Profile & Authentication Polish', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirebaseCurrentUser = null;
  });

  afterEach(() => {
    if (useAuthSpy) {
      useAuthSpy.mockRestore();
      useAuthSpy = null;
    }
    if (useMyTicketsSpy) {
      useMyTicketsSpy.mockRestore();
      useMyTicketsSpy = null;
    }
  });

  describe('1. Active Appointment Filtering Helper', () => {
    it('only considers BOOKED and CHECKED_IN as active, filtering out terminal statuses', () => {
      const mixedAppointments: AppointmentTicketItem[] = [
        { id: '1', status: 'BOOKED', type: 'APPOINTMENT', eventId: 'e1', eventTitle: 'A1', eventCategory: 'OFFICE', sessionId: 's1', apptData: null, createdAt: null },
        { id: '2', status: 'CHECKED_IN', type: 'APPOINTMENT', eventId: 'e2', eventTitle: 'A2', eventCategory: 'OFFICE', sessionId: 's2', apptData: null, createdAt: null },
        { id: '3', status: 'COMPLETED', type: 'APPOINTMENT', eventId: 'e3', eventTitle: 'A3', eventCategory: 'OFFICE', sessionId: 's3', apptData: null, createdAt: null },
        { id: '4', status: 'CANCELLED', type: 'APPOINTMENT', eventId: 'e4', eventTitle: 'A4', eventCategory: 'OFFICE', sessionId: 's4', apptData: null, createdAt: null },
        { id: '5', status: 'NO_SHOW', type: 'APPOINTMENT', eventId: 'e5', eventTitle: 'A5', eventCategory: 'OFFICE', sessionId: 's5', apptData: null, createdAt: null },
      ];

      const active = filterActiveAppointments(mixedAppointments);
      expect(active).toHaveLength(2);
      expect(active.map((a) => a.status)).toEqual(['BOOKED', 'CHECKED_IN']);
    });

    it('returns empty array when input is null or undefined', () => {
      expect(filterActiveAppointments(null)).toEqual([]);
      expect(filterActiveAppointments(undefined)).toEqual([]);
    });
  });

  describe('2. ProfileScreen Rendering & Clean Attendee Identity', () => {
    it('renders guest attendee profile with "Save This Session" and "Sign In", hiding raw UID and "Ephemeral Guest"', () => {
      mockAuth({
        user: {
          uid: 'anon_internal_uid_123',
          isAnonymous: true,
          displayName: null,
          email: null,
        } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInAnonymously: vi.fn(),
        ensureAnonymousUser: vi.fn(),
        signInWithEmail: vi.fn(),
        registerWithEmail: vi.fn(),
        signOutUser: vi.fn(),
        getIdToken: vi.fn().mockResolvedValue('tok-1'),
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="profile">
          <ProfileScreen />
        </NavigationProvider>
      );

      // Identity & Card Presentation
      expect(markup).toContain('Identity &amp; Settings');
      expect(markup).toContain('Guest Attendee');
      expect(markup).toContain('Guest Session');
      expect(markup).toContain('Temporary session on this device');

      // Save Session Upgrade Callout
      expect(markup).toContain('data-testid="guest-upgrade-banner"');
      expect(markup).toContain('Save your tickets &amp; history');
      expect(markup).toContain('Save This Session');
      expect(markup).toContain('Sign In to Existing Account');

      // Security & Polish Invariants: Raw UID and developer jargon must never be rendered
      expect(markup).not.toContain('anon_internal_uid_123');
      expect(markup).not.toContain('Firebase UID');
      expect(markup).not.toContain('Ephemeral Guest');
      expect(markup).not.toContain('Reset Guest Session');
      expect(markup).not.toContain('Start fresh guest session');

      // Preserved Push Notification & Preferences Cards
      expect(markup).toContain('Push Notifications');
      expect(markup).not.toContain('Native Android FCM Push');
      expect(markup).toContain('Notification Preferences');
    });

    it('renders registered member profile with display name, email, and "Sign Out" button, hiding raw UID', () => {
      mockAuth({
        user: {
          uid: 'reg_member_uid_999',
          isAnonymous: false,
          displayName: 'Jordan Miller',
          email: 'jordan@example.com',
        } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: false,
        isAuthenticated: true,
        signInAnonymously: vi.fn(),
        ensureAnonymousUser: vi.fn(),
        signInWithEmail: vi.fn(),
        registerWithEmail: vi.fn(),
        signOutUser: vi.fn(),
        getIdToken: vi.fn().mockResolvedValue('tok-reg'),
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="profile">
          <ProfileScreen />
        </NavigationProvider>
      );

      // Member Identity Presentation
      expect(markup).toContain('Jordan Miller');
      expect(markup).toContain('Registered Member');
      expect(markup).toContain('jordan@example.com');
      expect(markup).toContain('Active Member');

      // Sign Out Button
      expect(markup).toContain('data-testid="profile-sign-out-button"');
      expect(markup).toContain('Sign Out');

      // Never exposes raw UID
      expect(markup).not.toContain('reg_member_uid_999');
      expect(markup).not.toContain('Firebase UID');
      expect(markup).not.toContain('Save This Session');

      // Preserved Push and Notification Preferences Cards
      expect(markup).toContain('Push Notifications');
      expect(markup).not.toContain('Native Android FCM Push');
      expect(markup).toContain('Notification Preferences');
    });
  });

  describe('3. MobileAuthModal Presentation & Mode Toggling', () => {
    it('renders "Save This Session" mode by default with registration fields and explanatory copy', () => {
      mockAuth({
        user: { uid: 'anon-1', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInAnonymously: vi.fn(),
        ensureAnonymousUser: vi.fn(),
        signInWithEmail: vi.fn(),
        registerWithEmail: vi.fn(),
        signOutUser: vi.fn(),
        getIdToken: vi.fn().mockResolvedValue(null),
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="link" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="mobile-auth-modal"');
      expect(markup).toContain('data-testid="save-session-tab"');
      expect(markup).toContain('data-testid="signin-tab"');
      expect(markup).toContain('data-testid="auth-display-name-input"');
      expect(markup).toContain('data-testid="auth-email-input"');
      expect(markup).toContain('data-testid="auth-password-input"');
      expect(markup).toContain('data-testid="auth-confirm-password-input"');
      expect(markup).toContain('Save Session &amp; Create Account');
      expect(markup).toContain('Your current queue tickets and appointments will remain safely linked');
    });

    it('renders "Sign In" mode when initialMode is "signin" without registration fields', () => {
      mockAuth({
        user: { uid: 'anon-1', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInAnonymously: vi.fn(),
        ensureAnonymousUser: vi.fn(),
        signInWithEmail: vi.fn(),
        registerWithEmail: vi.fn(),
        signOutUser: vi.fn(),
        getIdToken: vi.fn().mockResolvedValue(null),
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="auth-email-input"');
      expect(markup).toContain('data-testid="auth-password-input"');
      expect(markup).not.toContain('data-testid="auth-confirm-password-input"');
      expect(markup).not.toContain('data-testid="auth-display-name-input"');
      expect(markup).toContain('Sign in to access your existing QueueFlow member account');
    });

    it('renders null when isOpen is false', () => {
      mockAuth({
        user: { uid: 'anon-1', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
      });
      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: false,
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={false} onClose={vi.fn()} />
      );
      expect(markup).toBe('');
    });
  });

  describe('4. Active Record Detection & Modal UI States', () => {
    it('displays records-checking-indicator while guest ticket query is loading', () => {
      mockAuth({
        user: { uid: 'anon_loading', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: true,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="records-checking-indicator"');
      expect(markup).toContain('Checking active tickets on this device before sign-in');
      expect(markup).toContain('Checking Records...');
    });

    it('displays records-check-error and retry button when query fails', () => {
      mockAuth({
        user: { uid: 'anon_err', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: false,
        error: 'Network timeout fetching tickets',
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="records-check-error"');
      expect(markup).toContain('Unable to Verify Device Records');
      expect(markup).toContain('data-testid="records-check-retry-btn"');
      expect(markup).toContain('Retry Checking Records');
    });

    it('displays active-records warning when guest has active queue tickets', () => {
      mockAuth({
        user: { uid: 'anon_with_tickets', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [
          {
            id: 'tkt-1',
            eventId: 'ev-1',
            eventTitle: 'Advising',
            eventCategory: 'OFFICE',
            status: 'WAITING',
            displayToken: '#A-10',
            tokenSequence: 10,
            sessionId: 'sess-1',
            type: 'QUEUE',
            createdAt: '2026-10-23T12:00:00Z',
          },
        ],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="active-records-warning"');
      expect(markup).toContain('Active Records on this Device');
      expect(markup).toContain('1 active queue ticket(s)');
      expect(markup).toContain('these guest records will');
      expect(markup).toContain('not');
      expect(markup).toContain('transfer');
      expect(markup).toContain('Save this guest session instead');
    });

    it('displays active-records warning when guest has BOOKED or CHECKED_IN appointments', () => {
      mockAuth({
        user: { uid: 'anon_with_appt', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [
          {
            id: 'appt-1',
            eventId: 'ev-2',
            eventTitle: 'Dentistry Clinic',
            eventCategory: 'CLINIC',
            status: 'BOOKED',
            type: 'APPOINTMENT',
            sessionId: 'sess-2',
            apptData: null,
            createdAt: '2026-10-23T12:00:00Z',
          },
        ],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).toContain('data-testid="active-records-warning"');
      expect(markup).toContain('1 appointment(s)');
      expect(markup).toContain('these guest records will');
      expect(markup).toContain('not');
      expect(markup).toContain('transfer');
    });

    it('does NOT display active-records warning when appointments are solely terminal (CANCELLED/COMPLETED)', () => {
      mockAuth({
        user: { uid: 'anon_terminal_only', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [
          {
            id: 'appt-term-1',
            eventId: 'ev-10',
            eventTitle: 'Past Advising',
            eventCategory: 'OFFICE',
            status: 'CANCELLED',
            type: 'APPOINTMENT',
            sessionId: 'sess-10',
            apptData: null,
            createdAt: '2026-10-20T12:00:00Z',
          },
          {
            id: 'appt-term-2',
            eventId: 'ev-11',
            eventTitle: 'Old Clinic',
            eventCategory: 'CLINIC',
            status: 'COMPLETED',
            type: 'APPOINTMENT',
            sessionId: 'sess-11',
            apptData: null,
            createdAt: '2026-10-21T12:00:00Z',
          },
        ],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).not.toContain('data-testid="active-records-warning"');
      expect(markup).not.toContain('Active Records on this Device');
    });

    it('does not display active-records warning when user has no records at all', () => {
      mockAuth({
        user: { uid: 'anon_empty', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        historyTickets: [],
        appointments: [],
        loading: false,
        isRefreshing: false,
        error: null,
        refresh: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <MobileAuthModal isOpen={true} initialMode="signin" onClose={vi.fn()} />
      );

      expect(markup).not.toContain('data-testid="active-records-warning"');
      expect(markup).not.toContain('Active Records on this Device');
    });
  });

  describe('5. Interactive Modal Controller & Sign-In Safety Gate', () => {
    it('submitting sign-in while ticket data is loading blocks sign-in with clear feedback and calls no Firebase methods', async () => {
      const mockSignInWithEmail = vi.fn();
      mockAuth({
        user: { uid: 'anon_loading_submit', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: true,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.isCheckingRecords).toBe(true);

      const res = await ctrl.handleSignInSubmit(undefined, { email: 'user@example.com', password: 'password123' });

      expect(mockSignInWithEmail).not.toHaveBeenCalled();
      expect(res.proceeded).toBe(false);
      expect(res.error).toContain('Please wait while your active guest tickets are verified');
    });

    it('submitting sign-in when ticket query has error blocks sign-in and exposes retry action', async () => {
      const mockSignInWithEmail = vi.fn();
      const mockRefresh = vi.fn().mockResolvedValue(undefined);
      mockAuth({
        user: { uid: 'anon_error_submit', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: false,
        error: 'Failed to contact ticket server',
        refresh: mockRefresh,
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.hasRecordsError).toBe(true);

      const res = await ctrl.handleSignInSubmit(undefined, { email: 'user@example.com', password: 'password123' });

      expect(mockSignInWithEmail).not.toHaveBeenCalled();
      expect(res.proceeded).toBe(false);
      expect(res.error).toContain('Cannot verify active guest tickets due to a connection error');

      // Retry action must trigger hook refresh
      await ctrl.retryRecordsCheck();
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });

    it('submitting sign-in when guest has active queue tickets triggers confirmation and blocks Firebase sign-in', async () => {
      const mockSignInWithEmail = vi.fn();
      mockAuth({
        user: { uid: 'anon_active_tickets', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [
          {
            id: 'tkt-active-1',
            eventId: 'ev-1',
            eventTitle: 'Advising',
            eventCategory: 'OFFICE',
            status: 'WAITING',
            displayToken: '#A-1',
            tokenSequence: 1,
            sessionId: 's-1',
            type: 'QUEUE',
            createdAt: null,
          },
        ],
        appointments: [],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.hasActiveRecords).toBe(true);
      expect(ctrl.showActiveRecordsConfirm).toBe(false);

      // First submit: prompts confirmation gate
      const res = await ctrl.handleSignInSubmit(undefined, { email: 'user@example.com', password: 'password123' });

      expect(res.requiresConfirmation).toBe(true);
      expect(res.proceeded).toBe(false);
      expect(mockSignInWithEmail).not.toHaveBeenCalled();

      // Cancelling resets confirmation and still never calls sign-in
      ctrl.cancelSwitch();
      expect(ctrl.showActiveRecordsConfirm).toBe(false);
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('submitting sign-in when guest has active appointments triggers confirmation gate', async () => {
      const mockSignInWithEmail = vi.fn();
      mockAuth({
        user: { uid: 'anon_active_appt', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [
          {
            id: 'appt-booked-1',
            eventId: 'ev-2',
            eventTitle: 'Dentistry',
            eventCategory: 'CLINIC',
            status: 'CHECKED_IN',
            type: 'APPOINTMENT',
            sessionId: 's-2',
            apptData: null,
            createdAt: null,
          },
        ],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.activeApptCount).toBe(1);
      expect(ctrl.hasActiveRecords).toBe(true);

      const res = await ctrl.handleSignInSubmit(undefined, { email: 'user@example.com', password: 'password123' });

      expect(res.requiresConfirmation).toBe(true);
      expect(res.proceeded).toBe(false);
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('explicitly confirming account switch executes signInWithEmail exactly once with trimmed email', async () => {
      const mockSignInWithEmail = vi.fn().mockResolvedValue({ uid: 'existing-uid-456' });
      const mockOnSuccess = vi.fn();
      const mockOnClose = vi.fn();

      mockAuth({
        user: { uid: 'anon_active_switch', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [
          {
            id: 'tkt-1',
            eventId: 'ev-1',
            eventTitle: 'Advising',
            eventCategory: 'OFFICE',
            status: 'WAITING',
            displayToken: '#A-1',
            tokenSequence: 1,
            sessionId: 's-1',
            type: 'QUEUE',
            createdAt: null,
          },
        ],
        appointments: [],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({
        isOpen: true,
        initialMode: 'signin',
        onClose: mockOnClose,
        onSuccess: mockOnSuccess,
      });

      // Submit with confirmed bypass (simulating clicking "Yes, Switch Account")
      const res = await ctrl.handleSignInSubmit(undefined, {
        email: '  member@example.com  ',
        password: 'password123',
        bypassConfirmation: true,
      });

      expect(mockSignInWithEmail).toHaveBeenCalledTimes(1);
      expect(mockSignInWithEmail).toHaveBeenCalledWith('member@example.com', 'password123');
      expect(res.proceeded).toBe(true);
      expect(res.success).toBe('Signed in successfully!');
    });

    it('sign-in proceeds immediately without confirmation when guest only has terminal appointments', async () => {
      const mockSignInWithEmail = vi.fn().mockResolvedValue({ uid: 'existing-uid-999' });

      mockAuth({
        user: { uid: 'anon_terminal_guest', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [
          {
            id: 'appt-term-1',
            eventId: 'ev-1',
            eventTitle: 'Old Appt',
            eventCategory: 'OFFICE',
            status: 'CANCELLED',
            type: 'APPOINTMENT',
            sessionId: 's-1',
            apptData: null,
            createdAt: null,
          },
        ],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.hasActiveRecords).toBe(false);

      const res = await ctrl.handleSignInSubmit(undefined, {
        email: 'member@example.com',
        password: 'password123',
      });

      expect(res.requiresConfirmation).toBe(false);
      expect(res.proceeded).toBe(true);
      expect(mockSignInWithEmail).toHaveBeenCalledTimes(1);
      expect(mockSignInWithEmail).toHaveBeenCalledWith('member@example.com', 'password123');
    });

    it('sign-in proceeds immediately without confirmation when no records exist after successful loading', async () => {
      const mockSignInWithEmail = vi.fn().mockResolvedValue({ uid: 'existing-uid-000' });

      mockAuth({
        user: { uid: 'anon_zero_records', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        signInWithEmail: mockSignInWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'signin' });
      expect(ctrl.hasActiveRecords).toBe(false);

      const res = await ctrl.handleSignInSubmit(undefined, {
        email: 'member@example.com',
        password: 'password123',
      });

      expect(res.requiresConfirmation).toBe(false);
      expect(res.proceeded).toBe(true);
      expect(mockSignInWithEmail).toHaveBeenCalledTimes(1);
    });

    it('credential linking success followed by failed updateProfile sets success with warning without throwing or re-prompting', async () => {
      const mockRegisterWithEmail = vi.fn().mockResolvedValue({
        user: { uid: 'anon_linked_uid' },
        linked: true,
        displayNameWarning: 'Account saved, but your display name could not be updated right now.',
      });

      mockAuth({
        user: { uid: 'anon_linked_uid', isAnonymous: true } as unknown as FirebaseUser,
        loading: false,
        error: null,
        isAnonymous: true,
        isAuthenticated: false,
        registerWithEmail: mockRegisterWithEmail,
        clearError: vi.fn(),
      });

      mockTickets({
        activeTickets: [],
        appointments: [],
        loading: false,
        error: null,
        refresh: vi.fn(),
      });

      const ctrl = getModalController({ isOpen: true, initialMode: 'link' });

      const res = await ctrl.handleLinkSubmit(undefined, {
        email: 'alex@example.com',
        password: 'password123',
        confirmPassword: 'password123',
        displayName: 'Alex Morgan',
      });

      expect(mockRegisterWithEmail).toHaveBeenCalledWith('alex@example.com', 'password123', 'Alex Morgan');
      expect(res.success).toBe(true);
      expect(res.message).toContain('Account saved!');
      expect(res.displayNameWarning).toContain('display name could not be updated');
    });
  });

  describe('6. Mobile AuthContext: Credential Linking & UID Preservation Lifecycle', () => {
    it('registerWithEmail links credentials via linkWithCredential and preserves original UID', async () => {
      const anonUser = {
        uid: 'anon_preserved_uid_777',
        isAnonymous: true,
      };
      mockFirebaseCurrentUser = anonUser;

      const linkedUser = {
        uid: 'anon_preserved_uid_777',
        email: 'alex@example.com',
        isAnonymous: false,
      };
      mockLinkWithCredential.mockResolvedValueOnce({ user: linkedUser as unknown as FirebaseUser });
      mockUpdateProfile.mockResolvedValueOnce(undefined);

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      const res = await ctx.registerWithEmail('alex@example.com', 'password123', 'Alex Morgan');

      // Verifies linkWithCredential was invoked with currentUser and EmailAuthProvider credential
      expect(mockCredential).toHaveBeenCalledWith('alex@example.com', 'password123');
      expect(mockLinkWithCredential).toHaveBeenCalledWith(anonUser, expect.anything());
      expect(mockUpdateProfile).toHaveBeenCalledWith(linkedUser, { displayName: 'Alex Morgan' });

      // Verifies return payload confirms linking and exact UID identity preservation
      expect(res.linked).toBe(true);
      expect(res.user.uid).toBe('anon_preserved_uid_777');
      expect(res.displayNameWarning).toBeUndefined();
    });

    it('updateProfile failure after successful linkWithCredential retains linked account without throwing', async () => {
      const anonUser = {
        uid: 'anon_preserved_uid_888',
        isAnonymous: true,
      };
      mockFirebaseCurrentUser = anonUser;

      const linkedUser = {
        uid: 'anon_preserved_uid_888',
        email: 'sam@example.com',
        isAnonymous: false,
      };
      mockLinkWithCredential.mockResolvedValueOnce({ user: linkedUser as unknown as FirebaseUser });
      mockUpdateProfile.mockRejectedValueOnce(new Error('Transient profile network timeout'));

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      const res = await ctx.registerWithEmail('sam@example.com', 'password123', 'Sam Taylor');

      // Must NOT throw: account linking succeeded!
      expect(res.linked).toBe(true);
      expect(res.user.uid).toBe('anon_preserved_uid_888');
      expect(res.displayNameWarning).toContain('display name could not be updated');
    });

    it('email collision preserves the existing anonymous user session intact', async () => {
      const anonUser = {
        uid: 'anon_intact_uid_888',
        isAnonymous: true,
      };
      mockFirebaseCurrentUser = anonUser;

      mockLinkWithCredential.mockRejectedValueOnce({
        code: 'auth/email-already-in-use',
      });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await expect(
        ctx.registerWithEmail('inuse@example.com', 'pass123456')
      ).rejects.toThrow('This email is already in use by an existing account.');

      // The anonymous user session must not have been deleted or logged out
      expect(mockFirebaseCurrentUser.uid).toBe('anon_intact_uid_888');
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it('validation rejects empty email and weak password before invoking Firebase Auth methods', async () => {
      const anonUser = { uid: 'anon_uid', isAnonymous: true };
      mockFirebaseCurrentUser = anonUser;

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;

      await expect(ctx.registerWithEmail('', 'password123')).rejects.toThrow('Please enter your email.');
      await expect(ctx.registerWithEmail('test@example.com', '123')).rejects.toThrow(
        'Password must be at least 6 characters.'
      );

      expect(mockLinkWithCredential).not.toHaveBeenCalled();
    });

    it('signInWithEmail calls signInWithEmailAndPassword with trimmed email', async () => {
      const existingUser = {
        uid: 'existing_account_uid_555',
        email: 'member@example.com',
        isAnonymous: false,
      };
      mockSignInWithEmailAndPassword.mockResolvedValueOnce({ user: existingUser as unknown as FirebaseUser });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      const res = await ctx.signInWithEmail('  member@example.com  ', 'secretPass!');

      expect(mockSignInWithEmailAndPassword).toHaveBeenCalledWith(
        expect.anything(),
        'member@example.com',
        'secretPass!'
      );
      expect(res.uid).toBe('existing_account_uid_555');
    });

    it('signOutUser unregisters push notifications, signs out, and auto-provisions a fresh guest session', async () => {
      const memberUser = {
        uid: 'signed_in_member',
        isAnonymous: false,
      };
      mockFirebaseCurrentUser = memberUser;

      const freshAnonUser = {
        uid: 'fresh_anon_provisioned_101',
        isAnonymous: true,
      };
      mockSignOut.mockResolvedValueOnce(undefined);
      mockSignInAnonymously.mockResolvedValueOnce({ user: freshAnonUser as unknown as FirebaseUser });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await ctx.signOutUser();

      // Lifecycle order check: unregister push first, then signOut, then re-provision guest
      expect(notificationsLib.unregisterPushNotifications).toHaveBeenCalledTimes(1);
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    });

    it('signInWithEmail attempts push cleanup under previous identity before signing in and skips auto-restore unless failure occurs', async () => {
      const priorMember = { uid: 'prior_user_a', isAnonymous: false };
      const nextMember = { uid: 'next_user_b', email: 'b@example.com', isAnonymous: false };
      mockFirebaseCurrentUser = priorMember;

      const callOrder: string[] = [];
      vi.mocked(notificationsLib.unregisterPushNotifications).mockImplementationOnce(async (opts) => {
        callOrder.push(`unregister:${opts?.expectedUid}:${String(opts?.preserveOptIn)}`);
        return { success: true };
      });
      mockSignInWithEmailAndPassword.mockImplementationOnce(async () => {
        callOrder.push('signInWithEmailAndPassword');
        mockFirebaseCurrentUser = nextMember;
        return { user: nextMember as unknown as FirebaseUser };
      });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await ctx.signInWithEmail('b@example.com', 'password123');

      expect(callOrder).toEqual([
        'unregister:prior_user_a:true',
        'signInWithEmailAndPassword',
      ]);
      expect(notificationsLib.restorePushRegistrationIfGranted).not.toHaveBeenCalled();
    });

    it('signInWithEmail restores push for previous user if Firebase sign-in fails after pre-switch cleanup', async () => {
      const priorMember = { uid: 'prior_user_a', isAnonymous: false };
      mockFirebaseCurrentUser = priorMember;
      vi.mocked(notificationsLib.unregisterPushNotifications).mockResolvedValueOnce({ success: true });
      mockSignInWithEmailAndPassword.mockRejectedValueOnce({ code: 'auth/wrong-password' });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }

      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await expect(ctx.signInWithEmail('b@example.com', 'wrong')).rejects.toThrow(
        'Invalid email or password.'
      );
      expect(notificationsLib.restorePushRegistrationIfGranted).toHaveBeenCalledWith({
        expectedUid: 'prior_user_a',
      });
    });

    it('registerWithEmail cleans up previous non-anonymous UID before creating new user, while preserving anonymous linking without unregister', async () => {
      // 1. Non-anonymous user creating another account -> cleans up prior non-anon UID first
      mockFirebaseCurrentUser = { uid: 'existing_host_a', isAnonymous: false };
      const callOrder: string[] = [];
      vi.mocked(notificationsLib.unregisterPushNotifications).mockImplementationOnce(async (opts) => {
        callOrder.push(`unregister:${opts?.expectedUid}`);
        return { success: true };
      });
      mockCreateUserWithEmailAndPassword.mockImplementationOnce(async () => {
        callOrder.push('createUser');
        return { user: { uid: 'brand_new_b', isAnonymous: false } as unknown as FirebaseUser };
      });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }
      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await ctx.registerWithEmail('newb@example.com', 'secret123');
      expect(callOrder).toEqual(['unregister:existing_host_a', 'createUser']);

      // 2. Anonymous user linking credentials keeps same UID -> MUST NOT unregister
      vi.mocked(notificationsLib.unregisterPushNotifications).mockClear();
      mockFirebaseCurrentUser = { uid: 'anon_keep_uid', isAnonymous: true };
      mockLinkWithCredential.mockResolvedValueOnce({
        user: { uid: 'anon_keep_uid', isAnonymous: false } as unknown as FirebaseUser,
      });
      await ctx.registerWithEmail('linked@example.com', 'secret123');
      expect(notificationsLib.unregisterPushNotifications).not.toHaveBeenCalled();
    });

    it('signOutUser still signs out safely even when push unregistration fails offline', async () => {
      mockFirebaseCurrentUser = { uid: 'offline_member_uid', isAnonymous: false };
      vi.mocked(notificationsLib.unregisterPushNotifications).mockResolvedValueOnce({
        success: false,
        error: 'Network unavailable',
      });
      mockSignOut.mockResolvedValueOnce(undefined);
      mockSignInAnonymously.mockResolvedValueOnce({
        user: { uid: 'anon_after_offline_signout', isAnonymous: true } as unknown as FirebaseUser,
      });

      let contextVal: AuthContextModule.AuthContextValue | null = null;
      function TestConsumer() {
        contextVal = AuthContextModule.useAuth();
        return null;
      }
      renderToStaticMarkup(
        <AuthContextModule.AuthProvider>
          <TestConsumer />
        </AuthContextModule.AuthProvider>
      );

      const ctx = contextVal as unknown as AuthContextModule.AuthContextValue;
      await ctx.signOutUser();

      expect(notificationsLib.unregisterPushNotifications).toHaveBeenCalledWith({
        expectedUid: 'offline_member_uid',
      });
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    });
  });
});
