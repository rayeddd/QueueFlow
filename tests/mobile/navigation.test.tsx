import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  transitionTab,
  transitionPushRoute,
  transitionPopRoute,
  transitionReplaceRoute,
  transitionReturnToTab,
  transitionOpenTicket,
  transitionOpenAppointment,
  transitionBack,
  registerHardwareBackButton,
  createEmptyTabStacks,
  NavigationProvider,
  useNavigation,
  type NavigationState,
  type NavTab,
} from '../../mobile/src/context/NavigationContext';
import { BottomNav } from '../../mobile/src/components/BottomNav';
import { HostHubScreen } from '../../mobile/src/screens/HostHubScreen';
import { TicketDetailScreen } from '../../mobile/src/screens/TicketDetailScreen';
import { AppointmentDetailScreen } from '../../mobile/src/screens/AppointmentDetailScreen';
import { ExploreScreen } from '../../mobile/src/screens/ExploreScreen';
import { MyActivityScreen } from '../../mobile/src/screens/MyActivityScreen';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

// Mock Capacitor Core & App plugins
vi.mock('../../mobile/src/context/AuthContext', () => ({
  useAuth: vi.fn().mockReturnValue({
    user: null,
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
  }),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isPluginAvailable: vi.fn(),
    isNativePlatform: vi.fn(),
    getPlatform: vi.fn(),
  },
}));

vi.mock('@capacitor/app', () => {
  type ListenerCallback = (...args: unknown[]) => void;
  const listeners: Record<string, ListenerCallback[]> = {};
  return {
    App: {
      addListener: vi.fn().mockImplementation((event: string, callback: ListenerCallback) => {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(callback);
        return Promise.resolve({
          remove: vi.fn().mockImplementation(() => {
            const idx = listeners[event]?.indexOf(callback) ?? -1;
            if (idx !== -1) listeners[event].splice(idx, 1);
          }),
        });
      }),
      minimizeApp: vi.fn().mockResolvedValue(undefined),
      exitApp: vi.fn().mockResolvedValue(undefined),
      __triggerListener: (event: string, ...args: unknown[]) => {
        if (listeners[event]) {
          listeners[event].forEach((cb) => cb(...args));
        }
      },
      __getListeners: (event: string) => listeners[event] || [],
      __clearListeners: () => {
        for (const k of Object.keys(listeners)) {
          delete listeners[k];
        }
      },
    },
  };
});

describe('Task 10.4.5 Stage 3: Mobile Navigation Shell & View Routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (App as any).__clearListeners?.();
  });

  describe('Pure State Machine: transitionTab', () => {
    it('switches active tab cleanly when no detail view is open', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };
      const next = transitionTab(state, 'activity');
      expect(next.activeTab).toBe('activity');
      expect(next.activeDetail).toBeNull();
    });

    it('clears active detail view when selecting a tab', () => {
      const state: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'ticket',
          eventId: 'evt-1',
          ticketId: 'tkt-101',
          originatingTab: 'activity',
        },
      };
      const next = transitionTab(state, 'profile');
      expect(next.activeTab).toBe('profile');
      expect(next.activeDetail).toBeNull();
    });

    it('returns same state reference when selecting currently active tab with null detail', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };
      const next = transitionTab(state, 'explore');
      expect(next).toBe(state);
    });
  });

  describe('Pure State Machine: transitionOpenTicket', () => {
    it('opens ticket detail with correct eventId, ticketId, and originatingTab', () => {
      const state: NavigationState = { activeTab: 'activity', activeDetail: null };
      const next = transitionOpenTicket(state, 'evt-advising', 'tkt-A01');

      expect(next.activeTab).toBe('activity');
      expect(next.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt-advising',
        ticketId: 'tkt-A01',
        originatingTab: 'activity',
      });
    });

    it('trims leading and trailing whitespace from parameters', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };
      const next = transitionOpenTicket(state, '  evt-campus  ', '  tkt-123  ');

      expect(next.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt-campus',
        ticketId: 'tkt-123',
        originatingTab: 'explore',
      });
    });

    it('rejects empty, undefined, or whitespace-only eventId without modifying state', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, '' as any, 'tkt-1')).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, '   ' as any, 'tkt-1')).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, null as any, 'tkt-1')).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, undefined as any, 'tkt-1')).toBe(state);
    });

    it('rejects empty, undefined, or whitespace-only ticketId without modifying state', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, 'evt-1', '' as any)).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, 'evt-1', '   ' as any)).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, 'evt-1', null as any)).toBe(state);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(transitionOpenTicket(state, 'evt-1', undefined as any)).toBe(state);
    });

    it('suppresses duplicate navigation when called with identical ticket parameters', () => {
      const state: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'ticket',
          eventId: 'evt-1',
          ticketId: 'tkt-101',
          originatingTab: 'activity',
        },
      };

      const next = transitionOpenTicket(state, 'evt-1', 'tkt-101');
      expect(next).toBe(state);
    });

    it('allows opening a different ticket within the same event', () => {
      const state: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'ticket',
          eventId: 'evt-1',
          ticketId: 'tkt-101',
          originatingTab: 'activity',
        },
      };

      const next = transitionOpenTicket(state, 'evt-1', 'tkt-102');
      expect(next.activeDetail?.ticketId).toBe('tkt-102');
    });
  });

  describe('Pure State Machine: transitionOpenAppointment', () => {
    it('opens appointment detail with correct eventId, ticketId, and originatingTab', () => {
      const state: NavigationState = { activeTab: 'activity', activeDetail: null };
      const next = transitionOpenAppointment(state, 'evt-career', 'appt-slot-9');

      expect(next.activeTab).toBe('activity');
      expect(next.activeDetail).toEqual({
        type: 'appointment',
        eventId: 'evt-career',
        ticketId: 'appt-slot-9',
        originatingTab: 'activity',
      });
    });

    it('trims parameters and rejects invalid values', () => {
      const state: NavigationState = { activeTab: 'profile', activeDetail: null };
      const trimmed = transitionOpenAppointment(state, '  evt-9  ', '  appt-14  ');
      expect(trimmed.activeDetail?.eventId).toBe('evt-9');
      expect(trimmed.activeDetail?.ticketId).toBe('appt-14');

      // Invalid checks
      expect(transitionOpenAppointment(state, '', 'appt-14')).toBe(state);
      expect(transitionOpenAppointment(state, 'evt-9', '')).toBe(state);
    });

    it('suppresses duplicate navigation when called with identical appointment parameters', () => {
      const state: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'appointment',
          eventId: 'evt-career',
          ticketId: 'appt-slot-9',
          originatingTab: 'activity',
        },
      };

      const next = transitionOpenAppointment(state, 'evt-career', 'appt-slot-9');
      expect(next).toBe(state);
    });
  });

  describe('Pure State Machine: transitionBack', () => {
    it('returns from ticket detail to its exact originating tab', () => {
      const stateFromActivity: NavigationState = {
        activeTab: 'profile', // User was in profile when navigating to detail
        activeDetail: {
          type: 'ticket',
          eventId: 'evt-1',
          ticketId: 'tkt-1',
          originatingTab: 'profile',
        },
      };

      const res = transitionBack(stateFromActivity);
      expect(res.nextState.activeTab).toBe('profile');
      expect(res.nextState.activeDetail).toBeNull();
      expect(res.shouldMinimize).toBe(false);
    });

    it('returns from appointment detail to its originating tab (e.g. activity)', () => {
      const stateFromActivity: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'appointment',
          eventId: 'evt-2',
          ticketId: 'appt-2',
          originatingTab: 'activity',
        },
      };

      const res = transitionBack(stateFromActivity);
      expect(res.nextState.activeTab).toBe('activity');
      expect(res.nextState.activeDetail).toBeNull();
      expect(res.shouldMinimize).toBe(false);
    });

    it('returns from activity tab to explore tab when no detail view is open', () => {
      const state: NavigationState = { activeTab: 'activity', activeDetail: null };
      const res = transitionBack(state);

      expect(res.nextState.activeTab).toBe('explore');
      expect(res.nextState.activeDetail).toBeNull();
      expect(res.shouldMinimize).toBe(false);
    });

    it('returns from profile tab to explore tab when no detail view is open', () => {
      const state: NavigationState = { activeTab: 'profile', activeDetail: null };
      const res = transitionBack(state);

      expect(res.nextState.activeTab).toBe('explore');
      expect(res.nextState.activeDetail).toBeNull();
      expect(res.shouldMinimize).toBe(false);
    });

    it('signals shouldMinimize = true when back is called on root explore tab', () => {
      const state: NavigationState = { activeTab: 'explore', activeDetail: null };
      const res = transitionBack(state);

      expect(res.nextState.activeTab).toBe('explore');
      expect(res.nextState.activeDetail).toBeNull();
      expect(res.shouldMinimize).toBe(true);
    });
  });

  describe('Hardware Back Button Integration: registerHardwareBackButton', () => {
    it('skips listener registration when Capacitor App plugin is unavailable', () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(false);

      const getState = vi.fn().mockReturnValue({ activeTab: 'explore', activeDetail: null });
      const actions = {
        goBack: vi.fn(),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      const unregister = registerHardwareBackButton(getState, actions);
      expect(App.addListener).not.toHaveBeenCalled();

      unregister();
    });

    it('registers listener on backButton when Capacitor App plugin is available', async () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);

      const getState = vi.fn().mockReturnValue({ activeTab: 'explore', activeDetail: null });
      const actions = {
        goBack: vi.fn(),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      registerHardwareBackButton(getState, actions);
      expect(App.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
    });

    it('calls actions.goBack when back button fires while a detail view is open', async () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);

      let currentState: NavigationState = {
        activeTab: 'activity',
        activeDetail: {
          type: 'ticket',
          eventId: 'evt-1',
          ticketId: 'tkt-1',
          originatingTab: 'activity',
        },
      };

      const getState = () => currentState;
      const actions = {
        goBack: vi.fn(() => {
          currentState = { activeTab: 'activity', activeDetail: null };
        }),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      registerHardwareBackButton(getState, actions);

      // Trigger back button event
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(actions.goBack).toHaveBeenCalledTimes(1);
      expect(actions.selectTab).not.toHaveBeenCalled();
      expect(actions.minimizeApp).not.toHaveBeenCalled();
    });

    it('calls actions.selectTab("explore") when back button fires on activity tab without detail', () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);

      const getState = () => ({ activeTab: 'activity' as NavTab, activeDetail: null });
      const actions = {
        goBack: vi.fn(),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      registerHardwareBackButton(getState, actions);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(actions.selectTab).toHaveBeenCalledWith('explore');
      expect(actions.goBack).not.toHaveBeenCalled();
      expect(actions.minimizeApp).not.toHaveBeenCalled();
    });

    it('calls actions.minimizeApp() when back button fires on explore tab without detail', () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);

      const getState = () => ({ activeTab: 'explore' as NavTab, activeDetail: null });
      const actions = {
        goBack: vi.fn(),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      registerHardwareBackButton(getState, actions);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(actions.minimizeApp).toHaveBeenCalledTimes(1);
      expect(actions.goBack).not.toHaveBeenCalled();
      expect(actions.selectTab).not.toHaveBeenCalled();
    });

    it('removes listener when unregister function is called', async () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);

      const getState = () => ({ activeTab: 'explore' as NavTab, activeDetail: null });
      const actions = {
        goBack: vi.fn(),
        selectTab: vi.fn(),
        minimizeApp: vi.fn(),
      };

      const unregister = registerHardwareBackButton(getState, actions);
      // Wait for promise resolution
      await Promise.resolve();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((App as any).__getListeners('backButton').length).toBe(1);

      unregister();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((App as any).__getListeners('backButton').length).toBe(0);
    });
  });

  describe('Context Hook: useNavigation isolation', () => {
    it('throws error when used outside of NavigationProvider', () => {
      function OrphanComponent() {
        useNavigation();
        return null;
      }

      expect(() => renderToStaticMarkup(<OrphanComponent />)).toThrow(
        'useNavigation must be used within a NavigationProvider'
      );
    });

    it('renders children with provided initialTab', () => {
      function Consumer() {
        const { activeTab, activeDetail } = useNavigation();
        return (
          <div data-testid="state">
            <span id="tab">{activeTab}</span>
            <span id="detail">{activeDetail ? 'detail-open' : 'detail-closed'}</span>
          </div>
        );
      }

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="profile">
          <Consumer />
        </NavigationProvider>
      );

      expect(markup).toContain('id="tab">profile</span>');
      expect(markup).toContain('id="detail">detail-closed</span>');
    });

    it('renders children with provided initialDetail', () => {
      function Consumer() {
        const { activeDetail } = useNavigation();
        return <div id="detail-ticket">{activeDetail?.ticketId}</div>;
      }

      const markup = renderToStaticMarkup(
        <NavigationProvider
          initialTab="activity"
          initialDetail={{
            type: 'ticket',
            eventId: 'evt-init',
            ticketId: 'tkt-init-99',
            originatingTab: 'activity',
          }}
        >
          <Consumer />
        </NavigationProvider>
      );

      expect(markup).toContain('id="detail-ticket">tkt-init-99</div>');
    });
  });

  describe('UI Component Rendering & Accessibility', () => {
    it('BottomNav renders Explore, My Activity, and Profile tabs with role="tab"', () => {
      const onSelect = vi.fn();
      const markup = renderToStaticMarkup(
        <BottomNav activeTab="explore" onSelectTab={onSelect} />
      );

      expect(markup).toContain('role="tablist"');
      expect(markup).toContain('role="tab"');
      expect(markup).toContain('Explore');
      expect(markup).toContain('My Activity');
      expect(markup).toContain('Profile');
      expect(markup).toContain('aria-selected="true"');
      expect(markup).toContain('min-h-[48px]');
    });

    it('BottomNav returns null when hidden={true}', () => {
      const onSelect = vi.fn();
      const markup = renderToStaticMarkup(
        <BottomNav activeTab="explore" onSelectTab={onSelect} hidden={true} />
      );

      expect(markup).toBe('');
    });

    it('TicketDetailScreen renders eventId, ticketId, and originating tab', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen
            eventId="evt-adv-400"
            ticketId="tkt-token-01"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Back');
      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
      expect(markup).not.toContain('data-testid="ticket-id-display"');
      expect(markup).not.toContain('Originating Tab');
    });

    it('AppointmentDetailScreen renders back navigation without leaking raw IDs', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt-fin-aid"
            ticketId="appt-slot-22"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Back');
      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
      expect(markup).not.toContain('data-testid="appointment-id-display"');
      expect(markup).not.toContain('Originating Tab');
    });

    it('ExploreScreen renders hero branding and discovery search controls', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <ExploreScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('Intelligent Virtual Queues');
      expect(markup).toContain('A queue should not feel like waiting.');
      expect(markup).toContain('It should feel like progress.');
      expect(markup).toContain('Search by name, place, or host...');
    });

    it('MyActivityScreen renders segmented controls and clean copy without dev routing cards', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <MyActivityScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('My Activity');
      expect(markup).toContain('role="tablist"');
      expect(markup).toContain('Active');
      expect(markup).toContain('Appts');
      expect(markup).toContain('History');
      expect(markup).not.toContain('Stage 3 Detail Routing Test');
      expect(markup).not.toContain('Open Sample Ticket Detail (A-101)');
      expect(markup).not.toContain('Open Sample Appointment Detail (Slot #14)');
    });

    it('BottomNav renders all four tabs (Explore, My Activity, Host, Profile)', () => {
      const markup = renderToStaticMarkup(
        <BottomNav activeTab="host" onSelectTab={vi.fn()} />
      );

      expect(markup).toContain('Explore');
      expect(markup).toContain('My Activity');
      expect(markup).toContain('Host');
      expect(markup).toContain('Profile');
      expect(markup).toContain('grid-cols-4');
    });

    it('HostHubScreen renders honest guest sign-in gate when anonymous', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="host">
          <HostHubScreen />
        </NavigationProvider>
      );

      expect(markup).toContain('Host Hub');
      expect(markup).toContain('Sign In to Host Events');
      expect(markup).toContain('Sign In or Save Session');
    });
  });

  describe('R1 Typed Stack, Independent Tab History & Modal Back Priority', () => {
    it('maintains independent navigation stacks across all 4 tabs', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-1' });
      state = transitionPushRoute(state, { name: 'join-queue', eventId: 'evt-1' });
      expect(state.tabStacks?.explore).toHaveLength(2);

      // Switch to host tab -> host stack is empty, explore stack preserved
      state = transitionTab(state, 'host');
      expect(state.activeTab).toBe('host');
      expect(state.tabStacks?.explore).toHaveLength(2);
      expect(state.tabStacks?.host).toHaveLength(0);

      // Switch back to explore -> explore stack is intact
      state = transitionTab(state, 'explore');
      expect(state.tabStacks?.explore).toHaveLength(2);
      expect(state.tabStacks?.explore[1]).toEqual({ name: 'join-queue', eventId: 'evt-1' });
    });

    it('supports push, pop, replace, and returnToTab without duplicate consecutive routes', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-1' });
      const dup = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-1' });
      expect(dup).toBe(state);

      state = transitionReplaceRoute(state, {
        name: 'ticket-detail',
        eventId: 'evt-1',
        ticketId: 'tkt-9',
      });
      expect(state.tabStacks?.explore).toEqual([
        { name: 'ticket-detail', eventId: 'evt-1', ticketId: 'tkt-9' },
      ]);
      expect(state.activeDetail).toEqual({
        type: 'ticket',
        eventId: 'evt-1',
        ticketId: 'tkt-9',
        originatingTab: 'explore',
      });

      state = transitionPopRoute(state);
      expect(state.tabStacks?.explore).toHaveLength(0);
      expect(state.activeDetail).toBeNull();

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-2' });
      state = transitionReturnToTab(state, 'explore');
      expect(state.tabStacks?.explore).toHaveLength(0);
    });

    it('enforces hardware Back priority: modal -> stack pop -> explore root -> minimize', () => {
      vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
      let state: NavigationState = {
        activeTab: 'activity',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };
      state = transitionOpenTicket(state, 'evt-1', 'tkt-1');

      let modalOpen = true;
      const dismissTopModal = vi.fn(() => {
        if (!modalOpen) return false;
        modalOpen = false;
        return true;
      });
      const goBack = vi.fn(() => {
        const res = transitionBack(state);
        state = res.nextState;
      });
      const selectTab = vi.fn((tab: NavTab) => {
        state = transitionTab(state, tab);
      });
      const minimizeApp = vi.fn();

      const cleanup = registerHardwareBackButton(() => state, {
        dismissTopModal,
        goBack,
        selectTab,
        minimizeApp,
      });

      // 1. First Back dismisses modal only
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(dismissTopModal).toHaveBeenCalledTimes(1);
      expect(goBack).not.toHaveBeenCalled();

      // 2. Second Back pops ticket detail back to activity root
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(goBack).toHaveBeenCalledTimes(1);
      expect(state.activeDetail).toBeNull();
      expect(state.activeTab).toBe('activity');

      // 3. Third Back returns from activity to explore
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(selectTab).toHaveBeenCalledWith('explore');
      expect(state.activeTab).toBe('explore');

      // 4. Fourth Back minimizes app at explore root
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (App as any).__triggerListener('backButton');
      expect(minimizeApp).toHaveBeenCalledTimes(1);

      cleanup();
    });
  });
});
