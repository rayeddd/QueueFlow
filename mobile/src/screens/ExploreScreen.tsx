import { useState, useEffect, useMemo, useRef, useReducer, type FC } from 'react';
import {
  Search,
  X,
  Compass,
  Users,
  Calendar,
  Sparkles,
  AlertCircle,
  RotateCcw,
  RefreshCw,
  Loader2,
  List,
  Map as MapIcon,
  MessageSquare,
  ChevronRight,
} from 'lucide-react';
import {
  fetchDiscoveryEvents,
  deduplicateEvents,
  isAppointmentEvent,
  isLiveQueueEvent,
  type DiscoveryEventItem,
} from '../lib/api';
import { EVENT_CATEGORIES } from '../lib/categories';
import {
  useOptionalNavigation,
  type ExploreFilterState,
  type ExploreModeFilter,
  type ExploreViewMode,
} from '../context/NavigationContext';
import { EventCard } from '../components/events/EventCard';
import { EventCardSkeleton } from '../components/events/EventCardSkeleton';
import { ActiveTicketBanner } from '../components/events/ActiveTicketBanner';
import { MobileDiscoveryMap } from '../components/events/MobileDiscoveryMap';

type ModeFilter = ExploreModeFilter;

const PAGE_SIZE = 12;

export interface DiscoveryState {
  events: DiscoveryEventItem[];
  nextCursor: string | null;
  loading: boolean;
  isLoadingMore: boolean;
  isRefreshing?: boolean;
  error: string | null;
  loadMoreError: string | null;
  refreshError?: string | null;
}

export const initialState: DiscoveryState = {
  events: [],
  nextCursor: null,
  loading: true,
  isLoadingMore: false,
  isRefreshing: false,
  error: null,
  loadMoreError: null,
  refreshError: null,
};

export type DiscoveryAction =
  | { type: 'RESET_FOR_CATEGORY' }
  | { type: 'INITIAL_SUCCESS'; payload: { events: DiscoveryEventItem[]; nextCursor: string | null } }
  | { type: 'INITIAL_ERROR'; payload: { error: string } }
  | { type: 'REFRESH_START' }
  | { type: 'REFRESH_SUCCESS'; payload: { events: DiscoveryEventItem[]; nextCursor: string | null } }
  | { type: 'REFRESH_ERROR'; payload: { error: string } }
  | { type: 'LOAD_MORE_START' }
  | { type: 'LOAD_MORE_SUCCESS'; payload: { events: DiscoveryEventItem[]; nextCursor: string | null } }
  | { type: 'LOAD_MORE_ERROR'; payload: { error: string } };

export function discoveryReducer(state: DiscoveryState, action: DiscoveryAction): DiscoveryState {
  switch (action.type) {
    case 'RESET_FOR_CATEGORY':
      return {
        ...state,
        loading: true,
        isLoadingMore: false,
        isRefreshing: false,
        error: null,
        loadMoreError: null,
        refreshError: null,
        events: [],
        nextCursor: null,
      };
    case 'INITIAL_SUCCESS':
      return {
        ...state,
        loading: false,
        isRefreshing: false,
        error: null,
        refreshError: null,
        events: action.payload.events,
        nextCursor: action.payload.nextCursor,
      };
    case 'INITIAL_ERROR':
      return {
        ...state,
        loading: false,
        isRefreshing: false,
        error: action.payload.error,
        refreshError: null,
      };
    case 'REFRESH_START':
      return {
        ...state,
        isRefreshing: true,
        refreshError: null,
      };
    case 'REFRESH_SUCCESS':
      return {
        ...state,
        loading: false,
        isRefreshing: false,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
        refreshError: null,
        events: action.payload.events,
        nextCursor: action.payload.nextCursor,
      };
    case 'REFRESH_ERROR':
      return {
        ...state,
        isRefreshing: false,
        refreshError: action.payload.error,
      };
    case 'LOAD_MORE_START':
      return {
        ...state,
        isLoadingMore: true,
        loadMoreError: null,
      };
    case 'LOAD_MORE_SUCCESS':
      return {
        ...state,
        isLoadingMore: false,
        loadMoreError: null,
        events: deduplicateEvents(state.events, action.payload.events),
        nextCursor: action.payload.nextCursor,
      };
    case 'LOAD_MORE_ERROR':
      return {
        ...state,
        isLoadingMore: false,
        loadMoreError: action.payload.error,
      };
    default:
      return state;
  }
}

export interface ExploreScreenProps {
  initialStateOverride?: Partial<DiscoveryState>;
  initialSearchQuery?: string;
  initialCategory?: string;
  initialMode?: ModeFilter;
  initialViewMode?: ExploreViewMode;
}

export const ExploreScreen: FC<ExploreScreenProps> = ({
  initialStateOverride,
  initialSearchQuery = '',
  initialCategory = '',
  initialMode = 'ALL',
  initialViewMode = 'list',
}) => {
  const nav = useOptionalNavigation();
  const [state, dispatch] = useReducer(discoveryReducer, {
    ...initialState,
    ...initialStateOverride,
  });

  // Filters & view mode (persisted in NavigationContext when mounted inside NavigationProvider)
  const [localFilters, setLocalFilters] = useState<ExploreFilterState>({
    searchQuery: initialSearchQuery,
    selectedCategory: initialCategory,
    selectedMode: initialMode,
    viewMode: initialViewMode,
  });
  const [refreshIndex, setRefreshIndex] = useState(0);

  const hasPersistedFilters = Boolean(nav?.exploreFilters && nav?.setExploreFilters);
  const activeFilters = hasPersistedFilters ? nav!.exploreFilters : localFilters;
  const { searchQuery, selectedCategory, selectedMode, viewMode } = activeFilters;

  const updateFilters = (patch: Partial<ExploreFilterState>) => {
    if (nav?.setExploreFilters) {
      nav.setExploreFilters(patch);
    } else {
      setLocalFilters((prev) => ({ ...prev, ...patch }));
    }
  };

  const setSearchQuery = (value: string) => updateFilters({ searchQuery: value });
  const setSelectedCategory = (value: string) => updateFilters({ selectedCategory: value });
  const setSelectedMode = (value: ModeFilter) => updateFilters({ selectedMode: value });
  const setViewMode = (value: ExploreViewMode) => updateFilters({ viewMode: value });

  // Concurrency & Stale request protection
  const requestIdRef = useRef(0);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const isRefreshingRef = useRef(Boolean(initialStateOverride?.isRefreshing));
  const skipInitialFetchRef = useRef(initialStateOverride?.loading === false);
  const seededNavPropsRef = useRef(false);

  // Sync optional initial props once when mounted in NavigationProvider with default filters
  useEffect(() => {
    if (!nav?.exploreFilters || !nav?.setExploreFilters || seededNavPropsRef.current) return;
    seededNavPropsRef.current = true;
    const hasCustomInitialProps =
      initialSearchQuery !== '' ||
      initialCategory !== '' ||
      initialMode !== 'ALL' ||
      initialViewMode !== 'list';
    const current = nav.exploreFilters;
    const isDefault =
      current.searchQuery === '' &&
      current.selectedCategory === '' &&
      current.selectedMode === 'ALL' &&
      current.viewMode === 'list';
    if (hasCustomInitialProps && isDefault) {
      nav.setExploreFilters({
        searchQuery: initialSearchQuery,
        selectedCategory: initialCategory,
        selectedMode: initialMode,
        viewMode: initialViewMode,
      });
    }
  }, [nav, initialSearchQuery, initialCategory, initialMode, initialViewMode]);

  // Fetch initial page whenever category or refresh index changes
  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      return;
    }
    loadMoreAbortRef.current?.abort();
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    isRefreshingRef.current = false;

    const abortController = new AbortController();
    const currentRequestId = ++requestIdRef.current;

    async function loadInitial() {
      dispatch({ type: 'RESET_FOR_CATEGORY' });

      try {
        const result = await fetchDiscoveryEvents({
          category: selectedCategory || undefined,
          limit: PAGE_SIZE,
          signal: abortController.signal,
        });

        if (!abortController.signal.aborted && currentRequestId === requestIdRef.current) {
          dispatch({
            type: 'INITIAL_SUCCESS',
            payload: {
              events: result.items,
              nextCursor: result.nextCursor,
            },
          });
        }
      } catch (err: unknown) {
        if (abortController.signal.aborted || currentRequestId !== requestIdRef.current) {
          return;
        }
        dispatch({
          type: 'INITIAL_ERROR',
          payload: {
            error: err instanceof Error ? err.message : 'Unable to load discovery events.',
          },
        });
      }
    }

    loadInitial();

    return () => {
      abortController.abort();
      loadMoreAbortRef.current?.abort();
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
      isRefreshingRef.current = false;
    };
  }, [selectedCategory, refreshIndex]);

  // Load next page of events using server cursor
  const handleLoadMore = async () => {
    if (!state.nextCursor || state.isLoadingMore || state.loading) {
      return;
    }

    loadMoreAbortRef.current?.abort();
    const abortController = new AbortController();
    loadMoreAbortRef.current = abortController;

    dispatch({ type: 'LOAD_MORE_START' });
    const currentRequestId = requestIdRef.current;
    const cursorToFetch = state.nextCursor;

    try {
      const result = await fetchDiscoveryEvents({
        category: selectedCategory || undefined,
        limit: PAGE_SIZE,
        cursor: cursorToFetch,
        signal: abortController.signal,
      });

      if (currentRequestId !== requestIdRef.current) {
        return;
      }

      dispatch({
        type: 'LOAD_MORE_SUCCESS',
        payload: {
          events: result.items,
          nextCursor: result.nextCursor,
        },
      });
    } catch (err: unknown) {
      if (abortController.signal.aborted || currentRequestId !== requestIdRef.current) {
        return;
      }
      dispatch({
        type: 'LOAD_MORE_ERROR',
        payload: {
          error: err instanceof Error ? err.message : 'Failed to load more events.',
        },
      });
    }
  };

  const handleRetry = () => {
    setRefreshIndex((prev) => prev + 1);
  };

  const handleRefresh = async () => {
    if (state.loading || isRefreshingRef.current || state.isRefreshing) {
      return;
    }

    if (state.error && state.events.length === 0) {
      handleRetry();
      return;
    }

    isRefreshingRef.current = true;
    loadMoreAbortRef.current?.abort();
    refreshAbortRef.current?.abort();
    const abortController = new AbortController();
    refreshAbortRef.current = abortController;
    const currentRequestId = ++requestIdRef.current;

    dispatch({ type: 'REFRESH_START' });

    try {
      const result = await fetchDiscoveryEvents({
        category: selectedCategory || undefined,
        limit: PAGE_SIZE,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || currentRequestId !== requestIdRef.current) {
        return;
      }

      dispatch({
        type: 'REFRESH_SUCCESS',
        payload: {
          events: result.items,
          nextCursor: result.nextCursor,
        },
      });
    } catch (err: unknown) {
      if (abortController.signal.aborted || currentRequestId !== requestIdRef.current) {
        return;
      }
      dispatch({
        type: 'REFRESH_ERROR',
        payload: {
          error: err instanceof Error ? err.message : 'Failed to refresh events.',
        },
      });
    } finally {
      if (refreshAbortRef.current === abortController) {
        refreshAbortRef.current = null;
        isRefreshingRef.current = false;
      }
    }
  };

  const handleResetFilters = () => {
    const hasFilterChanges =
      searchQuery !== '' || selectedCategory !== '' || selectedMode !== 'ALL';
    if (!hasFilterChanges && !state.error && !state.refreshError) {
      return;
    }

    const categoryWasAlreadyDefault = selectedCategory === '';
    updateFilters({
      searchQuery: '',
      selectedCategory: '',
      selectedMode: 'ALL',
    });

    // Updating selectedCategory to '' already triggers the category effect;
    // bump refreshIndex when category was already default so active filters/errors still refetch cleanly.
    if (categoryWasAlreadyDefault) {
      setRefreshIndex((prev) => prev + 1);
    }
  };

  // Client-side text search and strict operating mode filtering
  const filteredEvents = useMemo(() => {
    return state.events.filter((ev) => {
      // 1. Text Search across title, description, host, and place name
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesTitle = ev.title.toLowerCase().includes(q);
        const matchesDesc = ev.description?.toLowerCase().includes(q);
        const matchesHost = ev.hostDisplayName?.toLowerCase().includes(q);
        const matchesPlace = ev.location?.placeName?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesHost && !matchesPlace) {
          return false;
        }
      }

      // 2. Strict Operating Mode Filtering
      // CRITICAL CONSTRAINT: An event is either LIVE_QUEUE or APPOINTMENT, never both.
      const isAppt = isAppointmentEvent(ev);
      const isWalk = isLiveQueueEvent(ev);

      if (selectedMode === 'WALK_IN' && !isWalk) {
        return false;
      }
      if (selectedMode === 'APPOINTMENT' && !isAppt) {
        return false;
      }

      return true;
    });
  }, [state.events, searchQuery, selectedMode]);

  const renderLoadMoreSection = () => {
    if (!state.nextCursor) return null;

    return (
      <div className="flex flex-col items-center justify-center pt-3 pb-4">
        {state.loadMoreError && (
          <div
            role="alert"
            data-testid="load-more-error"
            className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/20 px-4 py-2 rounded-xl mb-3 max-w-md text-center"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{state.loadMoreError}</span>
          </div>
        )}
        <button
          type="button"
          data-testid="load-more-button"
          onClick={handleLoadMore}
          disabled={state.isLoadingMore}
          aria-label="Load more discovery events"
          className="min-h-[44px] px-6 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-white/10 hover:bg-white/15 active:bg-white/20 text-white border border-white/15 transition-all shadow-sm flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {state.isLoadingMore ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Loading more events...</span>
            </>
          ) : (
            <span>Load More Events</span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero Section */}
      <section className="space-y-2 pt-1">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          <span>Intelligent Virtual Queues</span>
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight text-white leading-tight">
          A queue should not feel like waiting.{' '}
          <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-cyan-200 bg-clip-text text-transparent">
            It should feel like progress.
          </span>
        </h1>

        <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-xl">
          Explore active walk-in queues and appointment-based services. Track your place in real-time without standing in line.
        </p>

        <button
          type="button"
          data-testid="explore-ai-assistant-btn"
          onClick={() => nav?.pushRoute({ name: 'ai-chat' })}
          className="w-full min-h-[44px] mt-1 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-cyan-500/15 via-indigo-500/10 to-cyan-500/10 hover:from-cyan-500/20 hover:to-indigo-500/20 border border-cyan-500/25 flex items-center justify-between gap-2.5 text-left transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white leading-tight truncate">
                Ask QueueFlow AI
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                Check queues, wait times, tickets &amp; appointments
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-cyan-400 shrink-0" />
        </button>
      </section>

      {/* Active Ticket Fast-Resume Banner */}
      <ActiveTicketBanner />

      {/* Discovery & Search Controls */}
      <section aria-label="Discovery Filters" className="space-y-3.5">
        {/* Search Input Bar */}
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          <input
            type="text"
            id="mobile-event-search"
            aria-label="Search events or services"
            placeholder="Search by name, place, or host..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[44px] bg-[#131127]/80 hover:bg-[#131127] border border-white/10 rounded-2xl pl-10 pr-10 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 transition-all shadow-inner"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-md transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Operating Mode Segmented Controls */}
        <div className="flex p-1 bg-[#131127]/80 border border-white/10 rounded-2xl w-full">
          <button
            type="button"
            data-testid="mode-filter-all"
            onClick={() => setSelectedMode('ALL')}
            className={`flex-1 min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
              selectedMode === 'ALL'
                ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>All Modes</span>
          </button>

          <button
            type="button"
            data-testid="mode-filter-walkin"
            onClick={() => setSelectedMode('WALK_IN')}
            className={`flex-1 min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
              selectedMode === 'WALK_IN'
                ? 'bg-cyan-500 text-cyan-950 shadow-md shadow-cyan-950/40 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Walk-in</span>
          </button>

          <button
            type="button"
            data-testid="mode-filter-appointment"
            onClick={() => setSelectedMode('APPOINTMENT')}
            className={`flex-1 min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
              selectedMode === 'APPOINTMENT'
                ? 'bg-indigo-600 text-indigo-50 shadow-md shadow-indigo-950/40 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>Appointments</span>
          </button>
        </div>

        {/* Category Horizontal Scroll Pills */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 no-scrollbar touch-pan-x"
          role="tablist"
          aria-label="Category Filters"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === ''}
            data-testid="category-filter-all"
            onClick={() => setSelectedCategory('')}
            className={`shrink-0 min-h-[44px] px-4 py-1.5 rounded-full text-xs font-semibold border transition-all ${
              selectedCategory === ''
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm shadow-cyan-950/20'
                : 'bg-[#131127]/60 text-slate-400 border-white/5 hover:border-white/10 hover:text-slate-200'
            }`}
          >
            All Categories
          </button>

          {EVENT_CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.value}
              data-testid={`category-filter-${cat.value.toLowerCase()}`}
              onClick={() => setSelectedCategory(cat.value)}
              className={`shrink-0 min-h-[44px] px-4 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                selectedCategory === cat.value
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm shadow-cyan-950/20'
                  : 'bg-[#131127]/60 text-slate-400 border-white/5 hover:border-white/10 hover:text-slate-200'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </section>

      {/* Discovery Results Section */}
      <section aria-label="Discovery Results" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span>Explore Places &amp; Queues</span>
            {!state.loading && !state.error && (
              <span className="text-xs font-normal text-slate-400">
                ({filteredEvents.length})
              </span>
            )}
          </h2>

          <div className="flex items-center gap-2">
            {(searchQuery || selectedCategory || selectedMode !== 'ALL') && (
              <button
                type="button"
                onClick={handleResetFilters}
                aria-label="Reset all discovery filters"
                className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset filters</span>
              </button>
            )}

            <button
              type="button"
              data-testid="explore-refresh-btn"
              onClick={handleRefresh}
              disabled={state.loading || Boolean(state.isRefreshing)}
              aria-label={state.isRefreshing ? 'Refreshing queues' : 'Refresh queues'}
              className="min-h-[36px] px-2.5 py-1 rounded-xl bg-[#131127] border border-white/10 hover:border-cyan-500/30 text-xs font-semibold text-slate-300 hover:text-cyan-300 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${state.isRefreshing ? 'animate-spin text-cyan-400' : ''}`}
              />
              <span>{state.isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            <div
              data-testid="view-mode-toggle"
              className="inline-flex p-0.5 bg-[#131127] border border-white/10 rounded-xl"
            >
              <button
                type="button"
                data-testid="toggle-list-view"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'list'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                data-testid="toggle-map-view"
                aria-pressed={viewMode === 'map'}
                onClick={() => setViewMode('map')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'map'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Map</span>
              </button>
            </div>
          </div>
        </div>

        {/* Non-destructive refresh error banner */}
        {state.refreshError && !state.error && (
          <div
            role="alert"
            data-testid="explore-refresh-error"
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span className="truncate">{state.refreshError}</span>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              className="shrink-0 font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* State 1: Initial Loading Skeletons */}
        {state.loading ? (
          <div className="space-y-4" data-testid="discovery-loading-skeletons">
            <EventCardSkeleton />
            <EventCardSkeleton />
            <EventCardSkeleton />
          </div>
        ) : state.error ? (
          /* State 2: Initial Fetch Error */
          <div
            data-testid="discovery-error-state"
            className="flex flex-col items-center justify-center py-12 px-4 text-center rounded-2xl bg-red-500/5 border border-red-500/20"
          >
            <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
            <h3 className="text-sm font-bold text-red-200 mb-1">Unable to Load Events</h3>
            <p className="text-xs text-red-300/70 max-w-sm mb-4 leading-relaxed">{state.error}</p>
            <button
              type="button"
              onClick={handleRetry}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/30 transition-all flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        ) : state.events.length === 0 ? (
          /* State 3: Empty Catalogue (Server returned 0 events) */
          <div
            data-testid="discovery-empty-catalogue"
            className="flex flex-col items-center justify-center py-14 px-4 text-center rounded-2xl bg-[#131127]/40 border border-dashed border-white/10"
          >
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-3">
              <Compass className="w-6 h-6 text-cyan-400" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1">No Active Queues Found</h3>
            <p className="text-xs text-slate-400 max-w-sm mb-4 leading-relaxed">
              No active services were found in this category. Check back soon or browse another category.
            </p>
            {selectedCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategory('')}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white transition-all cursor-pointer"
              >
                View All Categories
              </button>
            )}
          </div>
        ) : viewMode === 'map' ? (
          /* State 4b: Interactive Map View */
          <div className="space-y-3" data-testid="discovery-map-view">
            <MobileDiscoveryMap
              events={filteredEvents}
              onSwitchToList={() => setViewMode('list')}
              onSelectEventDetail={(eventId) =>
                nav?.pushRoute({ name: 'event-detail', eventId })
              }
            />
            {renderLoadMoreSection()}
          </div>
        ) : filteredEvents.length === 0 ? (
          /* State 4: Filter Empty (Events loaded, but client filter matched 0) */
          <div className="space-y-4">
            <div
              data-testid="discovery-empty-filter"
              className="flex flex-col items-center justify-center py-14 px-4 text-center rounded-2xl bg-[#131127]/40 border border-dashed border-white/10"
            >
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-3">
                <Search className="w-6 h-6 text-cyan-400" />
              </div>
              <h3 className="text-sm font-bold text-white mb-1">
                {state.nextCursor ? 'No Matches in Loaded Events' : 'No Matching Queues Found'}
              </h3>
              <p className="text-xs text-slate-400 max-w-sm mb-4 leading-relaxed">
                {state.nextCursor
                  ? 'No matching events found in the items loaded so far. Load more events or adjust your filters.'
                  : 'No active services match your current filters. Try searching with a different term or clearing your filters.'}
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white transition-all cursor-pointer"
              >
                Clear All Filters
              </button>
            </div>
            {renderLoadMoreSection()}
          </div>
        ) : (
          /* State 5: Populated Event Feed */
          <div className="space-y-4" data-testid="discovery-events-list">
            {filteredEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
            {renderLoadMoreSection()}
          </div>
        )}
      </section>
    </div>
  );
};
