import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  transitionTab,
  transitionOpenTicket,
  transitionOpenAppointment,
  transitionBack,
  registerHardwareBackButton,
  NavigationProvider,
  useNavigation,
  type NavigationState,
  type NavTab,
} from '../../mobile/src/context/NavigationContext';
import { BottomNav } from '../../mobile/src/components/BottomNav';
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

      expect(markup).toContain('tkt-token-01');
      expect(markup).toContain('evt-adv-400');
      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Back');
      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
    });

    it('AppointmentDetailScreen renders eventId, ticketId, and originating tab', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <AppointmentDetailScreen
            eventId="evt-fin-aid"
            ticketId="appt-slot-22"
            originatingTab="activity"
          />
        </NavigationProvider>
      );

      expect(markup).toContain('appt-slot-22');
      expect(markup).toContain('evt-fin-aid');
      expect(markup).toContain('From My Activity');
      expect(markup).toContain('Back');
      expect(markup).toContain('aria-label="Go back"');
      expect(markup).toContain('min-h-[48px]');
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

    it('MyActivityScreen renders segmented controls for Active, Appts, and History', () => {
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
      expect(markup).toContain('Open Sample Ticket Detail (A-101)');
    });

    it('MyActivityScreen suppresses sample controls when import.meta.env.DEV is false', () => {
      const origDev = import.meta.env.DEV;
      try {
        (import.meta.env as Record<string, unknown>).DEV = false;
        const markup = renderToStaticMarkup(
          <NavigationProvider initialTab="activity">
            <MyActivityScreen />
          </NavigationProvider>
        );
        expect(markup).toContain('My Activity');
        expect(markup).not.toContain('Open Sample Ticket Detail (A-101)');
        expect(markup).not.toContain('Open Sample Appointment Detail (Slot #14)');
      } finally {
        (import.meta.env as Record<string, unknown>).DEV = origDev;
      }
    });
  });
});
