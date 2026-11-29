import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  type ReactNode,
  type FC,
} from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';

export type NavTab = 'explore' | 'activity' | 'host' | 'profile';
export type DetailType = 'ticket' | 'appointment';

export type AppRoute =
  | { name: 'event-detail'; eventId: string }
  | { name: 'join-queue'; eventId: string }
  | { name: 'book-appointment'; eventId: string; rescheduleTicketId?: string }
  | { name: 'ticket-detail'; eventId: string; ticketId: string }
  | { name: 'appointment-detail'; eventId: string; ticketId: string }
  | { name: 'host-create-event' }
  | { name: 'host-dashboard'; eventId: string }
  | { name: 'host-edit-event'; eventId: string }
  | { name: 'ai-chat'; initialQuery?: string };

export interface DetailView {
  type: DetailType;
  eventId: string;
  ticketId: string;
  originatingTab: NavTab;
}

export type TabStacks = Record<NavTab, AppRoute[]>;

export type ExploreModeFilter = 'ALL' | 'WALK_IN' | 'APPOINTMENT';
export type ExploreViewMode = 'list' | 'map';

export interface ExploreFilterState {
  searchQuery: string;
  selectedCategory: string;
  selectedMode: ExploreModeFilter;
  viewMode: ExploreViewMode;
}

export const DEFAULT_EXPLORE_FILTERS: ExploreFilterState = {
  searchQuery: '',
  selectedCategory: '',
  selectedMode: 'ALL',
  viewMode: 'list',
};

export function areExploreFiltersDefault(filters?: ExploreFilterState): boolean {
  if (!filters) return true;
  return (
    filters.searchQuery === '' &&
    filters.selectedCategory === '' &&
    filters.selectedMode === 'ALL' &&
    filters.viewMode === 'list'
  );
}

export interface NavigationState {
  activeTab: NavTab;
  activeDetail: DetailView | null;
  tabStacks?: TabStacks;
  exploreFilters?: ExploreFilterState;
}

export interface NavigationContextValue {
  activeTab: NavTab;
  activeDetail: DetailView | null;
  currentRoute: AppRoute | null;
  tabStacks: TabStacks;
  exploreFilters: ExploreFilterState;
  selectTab: (tab: NavTab) => void;
  setExploreFilters: (
    updater:
      | Partial<ExploreFilterState>
      | ((prev: ExploreFilterState) => ExploreFilterState)
  ) => void;
  resetExploreFilters: () => void;
  openTicketDetail: (eventId: string, ticketId: string) => void;
  openAppointmentDetail: (eventId: string, ticketId: string) => void;
  pushRoute: (route: AppRoute) => void;
  popRoute: () => void;
  replaceRoute: (route: AppRoute) => void;
  returnToTab: (tab?: NavTab) => void;
  goBack: () => void;
  registerModal: (onDismiss: () => void) => () => void;
}

export function createEmptyTabStacks(): TabStacks {
  return {
    explore: [],
    activity: [],
    host: [],
    profile: [],
  };
}

function getStacks(state: NavigationState): TabStacks {
  if (state.tabStacks) return state.tabStacks;
  const stacks = createEmptyTabStacks();
  if (state.activeDetail) {
    stacks[state.activeTab] = [
      {
        name: state.activeDetail.type === 'ticket' ? 'ticket-detail' : 'appointment-detail',
        eventId: state.activeDetail.eventId,
        ticketId: state.activeDetail.ticketId,
      },
    ];
  }
  return stacks;
}

function deriveDetailFromTop(
  route: AppRoute | undefined,
  originatingTab: NavTab
): DetailView | null {
  if (!route) return null;
  if (route.name === 'ticket-detail') {
    return {
      type: 'ticket',
      eventId: route.eventId,
      ticketId: route.ticketId,
      originatingTab,
    };
  }
  if (route.name === 'appointment-detail') {
    return {
      type: 'appointment',
      eventId: route.eventId,
      ticketId: route.ticketId,
      originatingTab,
    };
  }
  return null;
}

function isValidRoute(route: AppRoute): boolean {
  switch (route.name) {
    case 'host-create-event':
    case 'ai-chat':
      return true;
    case 'event-detail':
    case 'join-queue':
    case 'book-appointment':
    case 'host-dashboard':
    case 'host-edit-event':
      return Boolean(route.eventId && route.eventId.trim());
    case 'ticket-detail':
    case 'appointment-detail':
      return Boolean(route.eventId?.trim() && route.ticketId?.trim());
  }
}

function normalizeRoute(route: AppRoute): AppRoute {
  switch (route.name) {
    case 'host-create-event':
      return route;
    case 'ai-chat':
      return {
        name: 'ai-chat',
        ...(route.initialQuery?.trim()
          ? { initialQuery: route.initialQuery.trim() }
          : {}),
      };
    case 'book-appointment':
      return {
        name: 'book-appointment',
        eventId: route.eventId.trim(),
        ...(route.rescheduleTicketId?.trim()
          ? { rescheduleTicketId: route.rescheduleTicketId.trim() }
          : {}),
      };
    case 'event-detail':
    case 'join-queue':
    case 'host-dashboard':
    case 'host-edit-event':
      return { name: route.name, eventId: route.eventId.trim() };
    case 'ticket-detail':
    case 'appointment-detail':
      return {
        name: route.name,
        eventId: route.eventId.trim(),
        ticketId: route.ticketId.trim(),
      };
  }
}

function routesEqual(a: AppRoute | undefined, b: AppRoute): boolean {
  if (!a || a.name !== b.name) return false;
  switch (a.name) {
    case 'host-create-event':
      return true;
    case 'ai-chat':
      return a.initialQuery === (b as typeof a).initialQuery;
    case 'event-detail':
    case 'join-queue':
    case 'host-dashboard':
    case 'host-edit-event':
      return a.eventId === (b as typeof a).eventId;
    case 'book-appointment':
      return (
        a.eventId === (b as typeof a).eventId &&
        a.rescheduleTicketId === (b as typeof a).rescheduleTicketId
      );
    case 'ticket-detail':
    case 'appointment-detail':
      return (
        a.eventId === (b as typeof a).eventId &&
        a.ticketId === (b as typeof a).ticketId
      );
  }
}

// Pure transition functions for predictable state machine transitions
export function transitionTab(state: NavigationState, tab: NavTab): NavigationState {
  const stacks = getStacks(state);
  const currentStack = stacks[tab];

  // Tapping the already-active tab pops it back to its root screen
  if (state.activeTab === tab) {
    const hasCustomExploreFilters =
      tab === 'explore' && !areExploreFiltersDefault(state.exploreFilters);
    if (currentStack.length === 0 && state.activeDetail === null && !hasCustomExploreFilters) {
      return state;
    }
    const nextState: NavigationState = {
      ...state,
      activeTab: tab,
      activeDetail: null,
      tabStacks: {
        ...stacks,
        [tab]: [],
      },
    };
    if (tab === 'explore') {
      delete nextState.exploreFilters;
    }
    return nextState;
  }

  // Switching to another tab preserves each tab's independent stack
  const top = currentStack[currentStack.length - 1];
  return {
    ...state,
    activeTab: tab,
    activeDetail: deriveDetailFromTop(top, tab),
    tabStacks: stacks,
  };
}

export function transitionPushRoute(state: NavigationState, rawRoute: AppRoute): NavigationState {
  if (!isValidRoute(rawRoute)) return state;
  const route = normalizeRoute(rawRoute);
  const stacks = getStacks(state);
  const currentStack = stacks[state.activeTab];
  const top = currentStack[currentStack.length - 1];

  if (routesEqual(top, route)) {
    return state;
  }

  const nextStack = [...currentStack, route];
  return {
    ...state,
    activeTab: state.activeTab,
    activeDetail: deriveDetailFromTop(route, state.activeTab),
    tabStacks: {
      ...stacks,
      [state.activeTab]: nextStack,
    },
  };
}

export function transitionPopRoute(state: NavigationState): NavigationState {
  const stacks = getStacks(state);
  const currentStack = stacks[state.activeTab];
  if (currentStack.length === 0) {
    if (state.activeDetail === null) return state;
    return {
      ...state,
      activeTab: state.activeTab,
      activeDetail: null,
      tabStacks: stacks,
    };
  }

  const nextStack = currentStack.slice(0, -1);
  const nextTop = nextStack[nextStack.length - 1];
  return {
    ...state,
    activeTab: state.activeTab,
    activeDetail: deriveDetailFromTop(nextTop, state.activeTab),
    tabStacks: {
      ...stacks,
      [state.activeTab]: nextStack,
    },
  };
}

export function transitionReplaceRoute(state: NavigationState, rawRoute: AppRoute): NavigationState {
  if (!isValidRoute(rawRoute)) return state;
  const route = normalizeRoute(rawRoute);
  const stacks = getStacks(state);
  const currentStack = stacks[state.activeTab];
  const nextStack =
    currentStack.length === 0 ? [route] : [...currentStack.slice(0, -1), route];

  return {
    ...state,
    activeTab: state.activeTab,
    activeDetail: deriveDetailFromTop(route, state.activeTab),
    tabStacks: {
      ...stacks,
      [state.activeTab]: nextStack,
    },
  };
}

export function transitionReturnToTab(state: NavigationState, tab?: NavTab): NavigationState {
  const targetTab = tab ?? state.activeTab;
  const stacks = getStacks(state);
  if (state.activeTab === targetTab && stacks[targetTab].length === 0 && state.activeDetail === null) {
    return state;
  }
  return {
    ...state,
    activeTab: targetTab,
    activeDetail: null,
    tabStacks: {
      ...stacks,
      [targetTab]: [],
    },
  };
}

export function transitionOpenTicket(
  state: NavigationState,
  eventId: string,
  ticketId: string
): NavigationState {
  return transitionPushRoute(state, { name: 'ticket-detail', eventId, ticketId });
}

export function transitionOpenAppointment(
  state: NavigationState,
  eventId: string,
  ticketId: string
): NavigationState {
  return transitionPushRoute(state, { name: 'appointment-detail', eventId, ticketId });
}

export function transitionBack(
  state: NavigationState
): { nextState: NavigationState; shouldMinimize: boolean } {
  const stacks = getStacks(state);
  const currentStack = stacks[state.activeTab];

  if (currentStack.length > 0 || state.activeDetail !== null) {
    return {
      nextState: transitionPopRoute(state),
      shouldMinimize: false,
    };
  }

  if (state.activeTab !== 'explore') {
    const exploreStack = stacks.explore;
    const exploreTop = exploreStack[exploreStack.length - 1];
    return {
      nextState: {
        ...state,
        activeTab: 'explore',
        activeDetail: deriveDetailFromTop(exploreTop, 'explore'),
        tabStacks: stacks,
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
  dismissTopModal?: () => boolean;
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
    if (actions.dismissTopModal && actions.dismissTopModal()) {
      return;
    }

    const current = getState();
    const stacks = getStacks(current);
    const hasStack = stacks[current.activeTab].length > 0 || current.activeDetail !== null;

    if (hasStack) {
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
  const [navState, setNavState] = useState<NavigationState>(() => {
    const tabStacks = createEmptyTabStacks();
    if (initialDetail) {
      tabStacks[initialTab] = [
        {
          name: initialDetail.type === 'ticket' ? 'ticket-detail' : 'appointment-detail',
          eventId: initialDetail.eventId,
          ticketId: initialDetail.ticketId,
        },
      ];
    }
    return {
      activeTab: initialTab,
      activeDetail: initialDetail,
      tabStacks,
    };
  });

  // LIFO modal stack for deterministic Back dismissal without stale closures
  const modalStackRef = useRef<Array<{ id: number; onDismiss: () => void }>>([]);
  const nextModalIdRef = useRef(1);

  const registerModal = useCallback((onDismiss: () => void) => {
    const id = nextModalIdRef.current++;
    modalStackRef.current.push({ id, onDismiss });
    return () => {
      modalStackRef.current = modalStackRef.current.filter((entry) => entry.id !== id);
    };
  }, []);

  const dismissTopModal = useCallback((): boolean => {
    const top = modalStackRef.current[modalStackRef.current.length - 1];
    if (!top) return false;
    top.onDismiss();
    return true;
  }, []);

  const selectTab = useCallback((tab: NavTab) => {
    setNavState((prev) => transitionTab(prev, tab));
  }, []);

  const setExploreFilters = useCallback(
    (
      updater:
        | Partial<ExploreFilterState>
        | ((prev: ExploreFilterState) => ExploreFilterState)
    ) => {
      setNavState((prev) => {
        const current = prev.exploreFilters ?? DEFAULT_EXPLORE_FILTERS;
        const next =
          typeof updater === 'function' ? updater(current) : { ...current, ...updater };
        if (
          next.searchQuery === current.searchQuery &&
          next.selectedCategory === current.selectedCategory &&
          next.selectedMode === current.selectedMode &&
          next.viewMode === current.viewMode
        ) {
          return prev;
        }
        if (areExploreFiltersDefault(next)) {
          if (!prev.exploreFilters) return prev;
          const rest = { ...prev };
          delete rest.exploreFilters;
          return rest;
        }
        return {
          ...prev,
          exploreFilters: next,
        };
      });
    },
    []
  );

  const resetExploreFilters = useCallback(() => {
    setNavState((prev) => {
      if (!prev.exploreFilters || areExploreFiltersDefault(prev.exploreFilters)) {
        return prev;
      }
      const rest = { ...prev };
      delete rest.exploreFilters;
      return rest;
    });
  }, []);

  const openTicketDetail = useCallback((eventId: string, ticketId: string) => {
    setNavState((prev) => transitionOpenTicket(prev, eventId, ticketId));
  }, []);

  const openAppointmentDetail = useCallback((eventId: string, ticketId: string) => {
    setNavState((prev) => transitionOpenAppointment(prev, eventId, ticketId));
  }, []);

  const pushRoute = useCallback((route: AppRoute) => {
    setNavState((prev) => transitionPushRoute(prev, route));
  }, []);

  const popRoute = useCallback(() => {
    setNavState((prev) => transitionPopRoute(prev));
  }, []);

  const replaceRoute = useCallback((route: AppRoute) => {
    setNavState((prev) => transitionReplaceRoute(prev, route));
  }, []);

  const returnToTab = useCallback((tab?: NavTab) => {
    setNavState((prev) => transitionReturnToTab(prev, tab));
  }, []);

  const goBack = useCallback(() => {
    if (dismissTopModal()) {
      return;
    }
    setNavState((prev) => {
      const { nextState, shouldMinimize } = transitionBack(prev);
      if (shouldMinimize && Capacitor.isPluginAvailable('App')) {
        App.minimizeApp().catch(() => {});
      }
      return nextState;
    });
  }, [dismissTopModal]);

  const stateRef = useRef(navState);
  useEffect(() => {
    stateRef.current = navState;
  }, [navState]);

  useEffect(() => {
    return registerHardwareBackButton(
      () => stateRef.current,
      {
        dismissTopModal,
        goBack,
        selectTab,
        minimizeApp: () => {
          if (Capacitor.isPluginAvailable('App')) {
            App.minimizeApp().catch(() => {});
          }
        },
      }
    );
  }, [dismissTopModal, goBack, selectTab]);

  const stacks = navState.tabStacks ?? createEmptyTabStacks();
  const activeStack = stacks[navState.activeTab];
  const currentRoute = activeStack[activeStack.length - 1] ?? null;

  return (
    <NavigationContext.Provider
      value={{
        activeTab: navState.activeTab,
        activeDetail: navState.activeDetail,
        currentRoute,
        tabStacks: stacks,
        exploreFilters: navState.exploreFilters ?? DEFAULT_EXPLORE_FILTERS,
        selectTab,
        setExploreFilters,
        resetExploreFilters,
        openTicketDetail,
        openAppointmentDetail,
        pushRoute,
        popRoute,
        replaceRoute,
        returnToTab,
        goBack,
        registerModal,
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

export function useOptionalNavigation(): NavigationContextValue | null {
  return useContext(NavigationContext);
}
