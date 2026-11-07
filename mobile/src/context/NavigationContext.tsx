import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type FC,
} from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';

export type NavTab = 'explore' | 'activity' | 'profile';
export type DetailType = 'ticket' | 'appointment';

export interface DetailView {
  type: DetailType;
  eventId: string;
  ticketId: string;
  originatingTab: NavTab;
}

export interface NavigationState {
  activeTab: NavTab;
  activeDetail: DetailView | null;
}

export interface NavigationContextValue extends NavigationState {
  selectTab: (tab: NavTab) => void;
  openTicketDetail: (eventId: string, ticketId: string) => void;
  openAppointmentDetail: (eventId: string, ticketId: string) => void;
  goBack: () => void;
}

// Pure transition functions for predictable state machine transitions
export function transitionTab(state: NavigationState, tab: NavTab): NavigationState {
  if (state.activeTab === tab && state.activeDetail === null) {
    return state;
  }
  return {
    activeTab: tab,
    activeDetail: null,
  };
}

export function transitionOpenTicket(
  state: NavigationState,
  eventId: string,
  ticketId: string
): NavigationState {
  if (!eventId || typeof eventId !== 'string' || !eventId.trim()) return state;
  if (!ticketId || typeof ticketId !== 'string' || !ticketId.trim()) return state;

  const cleanEventId = eventId.trim();
  const cleanTicketId = ticketId.trim();

  // Suppress duplicate navigation to identical ticket
  if (
    state.activeDetail?.type === 'ticket' &&
    state.activeDetail.eventId === cleanEventId &&
    state.activeDetail.ticketId === cleanTicketId
  ) {
    return state;
  }

  return {
    ...state,
    activeDetail: {
      type: 'ticket',
      eventId: cleanEventId,
      ticketId: cleanTicketId,
      originatingTab: state.activeTab,
    },
  };
}

export function transitionOpenAppointment(
  state: NavigationState,
  eventId: string,
  ticketId: string
): NavigationState {
  if (!eventId || typeof eventId !== 'string' || !eventId.trim()) return state;
  if (!ticketId || typeof ticketId !== 'string' || !ticketId.trim()) return state;

  const cleanEventId = eventId.trim();
  const cleanTicketId = ticketId.trim();

  // Suppress duplicate navigation to identical appointment
  if (
    state.activeDetail?.type === 'appointment' &&
    state.activeDetail.eventId === cleanEventId &&
    state.activeDetail.ticketId === cleanTicketId
  ) {
    return state;
  }

  return {
    ...state,
    activeDetail: {
      type: 'appointment',
      eventId: cleanEventId,
      ticketId: cleanTicketId,
      originatingTab: state.activeTab,
    },
  };
}

export function transitionBack(
  state: NavigationState
): { nextState: NavigationState; shouldMinimize: boolean } {
  if (state.activeDetail !== null) {
    return {
      nextState: {
        activeTab: state.activeDetail.originatingTab,
        activeDetail: null,
      },
      shouldMinimize: false,
    };
  }

  if (state.activeTab !== 'explore') {
    return {
      nextState: {
        activeTab: 'explore',
        activeDetail: null,
      },
      shouldMinimize: false,
    };
  }

  return {
    nextState: state,
    shouldMinimize: true,
  };
}

export interface BackButtonActions {
  goBack: () => void;
  selectTab: (tab: NavTab) => void;
  minimizeApp: () => void;
}

export function registerHardwareBackButton(
  getState: () => NavigationState,
  actions: BackButtonActions
): () => void {
  if (!Capacitor.isPluginAvailable('App')) {
    return () => {};
  }

  let isMounted = true;
  let listenerHandle: PluginListenerHandle | null = null;

  App.addListener('backButton', () => {
    const current = getState();
    if (current.activeDetail) {
      actions.goBack();
    } else if (current.activeTab !== 'explore') {
      actions.selectTab('explore');
    } else {
      actions.minimizeApp();
    }
  })
    .then((handle) => {
      if (!isMounted) {
        handle.remove();
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {});

  return () => {
    isMounted = false;
    if (listenerHandle) {
      listenerHandle.remove();
    }
  };
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export interface NavigationProviderProps {
  children: ReactNode;
  initialTab?: NavTab;
  initialDetail?: DetailView | null;
}

export const NavigationProvider: FC<NavigationProviderProps> = ({
  children,
  initialTab = 'explore',
  initialDetail = null,
}) => {
  const [navState, setNavState] = useState<NavigationState>({
    activeTab: initialTab,
    activeDetail: initialDetail,
  });

  const selectTab = (tab: NavTab) => {
    setNavState((prev) => transitionTab(prev, tab));
  };

  const openTicketDetail = (eventId: string, ticketId: string) => {
    setNavState((prev) => transitionOpenTicket(prev, eventId, ticketId));
  };

  const openAppointmentDetail = (eventId: string, ticketId: string) => {
    setNavState((prev) => transitionOpenAppointment(prev, eventId, ticketId));
  };

  const goBack = () => {
    setNavState((prev) => {
      const { nextState, shouldMinimize } = transitionBack(prev);
      if (shouldMinimize && Capacitor.isPluginAvailable('App')) {
        App.minimizeApp().catch(() => {});
      }
      return nextState;
    });
  };

  const stateRef = useRef(navState);
  useEffect(() => {
    stateRef.current = navState;
  }, [navState]);

  useEffect(() => {
    return registerHardwareBackButton(
      () => stateRef.current,
      {
        goBack,
        selectTab,
        minimizeApp: () => {
          if (Capacitor.isPluginAvailable('App')) {
            App.minimizeApp().catch(() => {});
          }
        },
      }
    );
  }, []);

  return (
    <NavigationContext.Provider
      value={{
        activeTab: navState.activeTab,
        activeDetail: navState.activeDetail,
        selectTab,
        openTicketDetail,
        openAppointmentDetail,
        goBack,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
};

export function useNavigation(): NavigationContextValue {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useNavigation must be used within a NavigationProvider');
  }
  return context;
}
