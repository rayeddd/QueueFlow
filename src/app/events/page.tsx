"use client";

import React, { useEffect, useState, useMemo, useRef, useReducer } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { QF_SPRING, tabPanelVariants } from "@/lib/motion/presets";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import {
  Search,
  AlertCircle,
  RotateCcw,
  List,
  Map,
  Users,
  Calendar,
  X,
  Loader2,
} from "lucide-react";
import { EventCard, type EventData } from "@/components/events/EventCard";
import { EventCardSkeleton } from "@/components/events/EventCardSkeleton";
import { DiscoveryMap } from "@/components/events/DiscoveryMap";
import { BottomNav } from "@/components/navigation/BottomNav";
import { EVENT_CATEGORIES } from "@/lib/events/categories";

export const DEFAULT_PAGE_SIZE = 12;

/**
 * Deduplicates newly fetched events by event.id against existing items.
 */
export function deduplicateEvents(
  existing: EventData[],
  incoming: EventData[]
): EventData[] {
  const existingIds = new Set(existing.map((e) => e.id));
  const newUnique = incoming.filter((e) => !existingIds.has(e.id));
  return [...existing, ...newUnique];
}

/**
 * Builds the URL for fetching paginated discovery events from the REST API.
 */
export function buildEventsApiUrl(
  baseOrigin: string,
  options: {
    category?: string;
    limit?: number;
    cursor?: string | null;
  }
): string {
  const url = new URL("/api/v1/events", baseOrigin);
  if (options.category) {
    url.searchParams.set("category", options.category);
  }
  url.searchParams.set("limit", String(options.limit ?? DEFAULT_PAGE_SIZE));
  if (options.cursor) {
    url.searchParams.set("cursor", options.cursor);
  }
  return url.toString();
}

export interface DiscoveryEventsState {
  events: EventData[];
  nextCursor: string | null;
  loading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  loadMoreError: string | null;
}

export const initialDiscoveryEventsState: DiscoveryEventsState = {
  events: [],
  nextCursor: null,
  loading: true,
  isLoadingMore: false,
  error: null,
  loadMoreError: null,
};

export type DiscoveryEventsAction =
  | { type: "RESET_FOR_CATEGORY" }
  | { type: "INITIAL_SUCCESS"; payload: { events: EventData[]; nextCursor: string | null } }
  | { type: "INITIAL_ERROR"; payload: { error: string } }
  | { type: "LOAD_MORE_START" }
  | { type: "LOAD_MORE_SUCCESS"; payload: { events: EventData[]; nextCursor: string | null } }
  | { type: "LOAD_MORE_ERROR"; payload: { error: string } };

export function discoveryEventsReducer(
  state: DiscoveryEventsState,
  action: DiscoveryEventsAction
): DiscoveryEventsState {
  switch (action.type) {
    case "RESET_FOR_CATEGORY":
      return {
        ...state,
        loading: true,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
        events: [],
        nextCursor: null,
      };
    case "INITIAL_SUCCESS":
      return {
        ...state,
        loading: false,
        error: null,
        events: action.payload.events,
        nextCursor: action.payload.nextCursor,
      };
    case "INITIAL_ERROR":
      return {
        ...state,
        loading: false,
        error: action.payload.error,
      };
    case "LOAD_MORE_START":
      return {
        ...state,
        isLoadingMore: true,
        loadMoreError: null,
      };
    case "LOAD_MORE_SUCCESS":
      return {
        ...state,
        isLoadingMore: false,
        loadMoreError: null,
        events: deduplicateEvents(state.events, action.payload.events),
        nextCursor: action.payload.nextCursor,
      };
    case "LOAD_MORE_ERROR":
      return {
        ...state,
        isLoadingMore: false,
        loadMoreError: action.payload.error,
      };
    default:
      return state;
  }
}

export default function EventsDiscovery() {
  const [state, dispatch] = useReducer(discoveryEventsReducer, initialDiscoveryEventsState);

  // View Mode: "list" (default) vs "map"
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [modeFilter, setModeFilter] = useState<"ALL" | "LIVE_QUEUE" | "APPOINTMENT">("ALL");

  const [refreshIndex, setRefreshIndex] = useState(0);

  // Request-generation tracker to ensure older in-flight responses do not overwrite newer filters
  const requestIdRef = useRef(0);
  const loadMoreAbortControllerRef = useRef<AbortController | null>(null);

  // Load initial page whenever category or manual refresh changes
  useEffect(() => {
    // Abort any active load-more request when switching categories
    loadMoreAbortControllerRef.current?.abort();

    const controller = new AbortController();
    const currentRequestId = ++requestIdRef.current;

    async function loadInitial() {
      dispatch({ type: "RESET_FOR_CATEGORY" });

      try {
        const origin =
          typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
        const url = buildEventsApiUrl(origin, {
          category: categoryFilter || undefined,
          limit: DEFAULT_PAGE_SIZE,
        });

        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error("Failed to fetch events");
        }
        const json = await res.json();

        // Guard: Discard response if superseded by a newer filter change
        if (currentRequestId === requestIdRef.current) {
          dispatch({
            type: "INITIAL_SUCCESS",
            payload: {
              events: json.data || [],
              nextCursor: json.metadata?.nextCursor ?? null,
            },
          });
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || currentRequestId !== requestIdRef.current) {
          return;
        }
        dispatch({
          type: "INITIAL_ERROR",
          payload: {
            error: err instanceof Error ? err.message : "An error occurred",
          },
        });
      }
    }

    loadInitial();

    return () => {
      controller.abort();
      loadMoreAbortControllerRef.current?.abort();
    };
  }, [categoryFilter, refreshIndex]);

  const handleRetry = () => {
    setRefreshIndex((prev) => prev + 1);
  };

  // Loads the next cursor page and appends to the current event collection
  const handleLoadMore = async () => {
    if (!state.nextCursor || state.isLoadingMore || state.loading) {
      return;
    }

    // Abort previous load-more if one was pending
    loadMoreAbortControllerRef.current?.abort();
    const loadMoreController = new AbortController();
    loadMoreAbortControllerRef.current = loadMoreController;

    dispatch({ type: "LOAD_MORE_START" });
    const cursorToFetch = state.nextCursor;
    const currentRequestId = requestIdRef.current;

    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      const url = buildEventsApiUrl(origin, {
        category: categoryFilter || undefined,
        limit: DEFAULT_PAGE_SIZE,
        cursor: cursorToFetch,
      });

      const res = await fetch(url, { signal: loadMoreController.signal });
      if (!res.ok) {
        throw new Error("Failed to load more events");
      }
      const json = await res.json();

      // Guard: If filter changed while request was in-flight, discard response
      if (currentRequestId !== requestIdRef.current) {
        return;
      }

      const incoming: EventData[] = json.data || [];
      dispatch({
        type: "LOAD_MORE_SUCCESS",
        payload: {
          events: incoming,
          nextCursor: json.metadata?.nextCursor ?? null,
        },
      });
    } catch (err: unknown) {
      if (loadMoreController.signal.aborted || currentRequestId !== requestIdRef.current) {
        return;
      }
      dispatch({
        type: "LOAD_MORE_ERROR",
        payload: {
          error: err instanceof Error ? err.message : "Failed to load more events",
        },
      });
    }
  };

  // Authoritative filtered event collection for both List and Map views
  const filteredEvents = useMemo(() => {
    return state.events.filter((event) => {
      // 1. Text Search (title, description, location.placeName, hostDisplayName)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = event.title.toLowerCase().includes(q);
        const matchesDesc = event.description?.toLowerCase().includes(q);
        const matchesPlace = event.location?.placeName?.toLowerCase().includes(q);
        const matchesHost = event.hostDisplayName?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesPlace && !matchesHost) {
          return false;
        }
      }

      // 2. Strict Mode Filtering
      const isAppointment =
        Array.isArray(event.supportedModes) &&
        event.supportedModes.includes("APPOINTMENT") &&
        !event.supportedModes.includes("LIVE_QUEUE");

      if (modeFilter === "LIVE_QUEUE" && isAppointment) {
        return false;
      }
      if (modeFilter === "APPOINTMENT" && !isAppointment) {
        return false;
      }

      return true;
    });
  }, [state.events, searchQuery, modeFilter]);

  // Load More Button UI section (rendered when a nextCursor is available)
  const renderLoadMoreSection = () => {
    if (!state.nextCursor) return null;

    return (
      <div className="flex flex-col items-center justify-center pt-2 pb-6">
        {state.loadMoreError && (
          <div
            role="alert"
            data-testid="load-more-error"
            className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/20 px-4 py-2.5 rounded-xl mb-3 max-w-md text-center"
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
          aria-label="Load more events"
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
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200 overflow-x-hidden">
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/host"
              className="text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 px-3.5 sm:px-4 py-2 min-h-[40px] flex items-center rounded-xl transition-all shadow-lg shadow-cyan-900/20"
            >
              Host Hub
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-6 sm:gap-8 pb-28 md:pb-12">
        {/* Title Bar + List/Map Toggle */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white mb-1">
              Discover Events &amp; Services
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Find active queues and book appointments nearby.
            </p>
          </div>

          {/* List / Map Segmented Toggle */}
          <div
            role="tablist"
            aria-label="Discovery view mode"
            className="flex items-center p-1 bg-[#131127]/80 border border-white/10 rounded-2xl shadow-sm self-stretch sm:self-auto"
          >
            <button
              role="tab"
              aria-selected={viewMode === "list"}
              type="button"
              data-testid="view-toggle-list"
              onClick={() => setViewMode("list")}
              className={`relative flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                viewMode === "list"
                  ? "text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {viewMode === "list" && (
                <motion.span
                  layoutId="events-view-pill"
                  transition={QF_SPRING}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-md shadow-cyan-950/40"
                  aria-hidden="true"
                />
              )}
              <List className="w-4 h-4 relative z-10" />
              <span className="relative z-10">List</span>
            </button>
            <button
              role="tab"
              aria-selected={viewMode === "map"}
              type="button"
              data-testid="view-toggle-map"
              onClick={() => setViewMode("map")}
              className={`relative flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                viewMode === "map"
                  ? "text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {viewMode === "map" && (
                <motion.span
                  layoutId="events-view-pill"
                  transition={QF_SPRING}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-md shadow-cyan-950/40"
                  aria-hidden="true"
                />
              )}
              <Map className="w-4 h-4 relative z-10" />
              <span className="relative z-10">Map</span>
            </button>
          </div>
        </div>

        {/* Filter Controls Row: Search, Category, Mode tabs */}
        <div className="flex flex-col md:flex-row gap-3.5 items-stretch md:items-center justify-between">
          <div className="flex flex-col sm:flex-row gap-3 flex-1">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-initial sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Search events..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="search-input"
                className="w-full min-h-[44px] bg-[#131127]/80 border border-white/10 rounded-xl pl-10 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50 transition-all placeholder:text-slate-500 text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-md transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Category Selector */}
            <select
              className="min-h-[44px] bg-[#131127]/80 border border-white/10 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50 transition-all text-white appearance-none cursor-pointer"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              data-testid="category-select"
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {EVENT_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          {/* Mode Filter Tabs */}
          <div
            role="tablist"
            aria-label="Event mode filter"
            className="flex items-center p-1 bg-[#131127]/80 border border-white/10 rounded-2xl overflow-x-auto"
          >
            <button
              role="tab"
              aria-selected={modeFilter === "ALL"}
              type="button"
              data-testid="mode-filter-all"
              onClick={() => setModeFilter("ALL")}
              className={`relative min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                modeFilter === "ALL"
                  ? "text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {modeFilter === "ALL" && (
                <motion.span
                  layoutId="events-mode-pill"
                  transition={QF_SPRING}
                  className="absolute inset-0 rounded-xl bg-white/15"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10">All Modes</span>
            </button>
            <button
              role="tab"
              aria-selected={modeFilter === "LIVE_QUEUE"}
              type="button"
              data-testid="mode-filter-live-queue"
              onClick={() => setModeFilter("LIVE_QUEUE")}
              className={`relative min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                modeFilter === "LIVE_QUEUE"
                  ? "text-cyan-300"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {modeFilter === "LIVE_QUEUE" && (
                <motion.span
                  layoutId="events-mode-pill"
                  transition={QF_SPRING}
                  className="absolute inset-0 rounded-xl bg-cyan-500/20 border border-cyan-500/30"
                  aria-hidden="true"
                />
              )}
              <Users className="w-3.5 h-3.5 text-cyan-400 relative z-10" />
              <span className="relative z-10">Live Queues</span>
            </button>
            <button
              role="tab"
              aria-selected={modeFilter === "APPOINTMENT"}
              type="button"
              data-testid="mode-filter-appointment"
              onClick={() => setModeFilter("APPOINTMENT")}
              className={`relative min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                modeFilter === "APPOINTMENT"
                  ? "text-indigo-300"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {modeFilter === "APPOINTMENT" && (
                <motion.span
                  layoutId="events-mode-pill"
                  transition={QF_SPRING}
                  className="absolute inset-0 rounded-xl bg-indigo-500/20 border border-indigo-500/30"
                  aria-hidden="true"
                />
              )}
              <Calendar className="w-3.5 h-3.5 text-indigo-400 relative z-10" />
              <span className="relative z-10">Appointments</span>
            </button>
          </div>
        </div>

        {/* Content Body: Loading, Error, Map View, or List Grid */}
        <AnimatePresence mode="wait">
        {state.loading ? (
          <motion.div
            key="events-loading"
            variants={tabPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6"
          >
            <EventCardSkeleton />
            <EventCardSkeleton />
            <EventCardSkeleton />
          </motion.div>
        ) : state.error ? (
          <motion.div
            key="events-error"
            variants={tabPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex flex-col items-center justify-center py-16 px-4 text-center bg-red-500/5 border border-red-500/20 rounded-3xl"
          >
            <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
            <h3 className="text-base font-bold text-red-200 mb-1">Failed to load events</h3>
            <p className="text-xs text-red-300/70 max-w-sm mb-4 leading-relaxed">{state.error}</p>
            <button
              type="button"
              data-testid="retry-button"
              onClick={handleRetry}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/30 transition-all flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </motion.div>
        ) : viewMode === "map" ? (
          <motion.div
            key="events-map"
            variants={tabPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex flex-col gap-6"
          >
            <DiscoveryMap
              events={filteredEvents}
              onSwitchToList={() => setViewMode("list")}
            />
            {filteredEvents.length === 0 && (
              <div className="flex flex-col items-center justify-center py-6 px-4 text-center border border-dashed border-white/10 rounded-2xl bg-[#131127]/40">
                <p className="text-slate-400 text-xs sm:text-sm">
                  {state.nextCursor
                    ? "No matching events in the events loaded so far. Load more events or adjust your filters."
                    : "No events found matching your criteria."}
                </p>
              </div>
            )}
            {renderLoadMoreSection()}
          </motion.div>
        ) : filteredEvents.length === 0 ? (
          <motion.div
            key="events-empty"
            variants={tabPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex flex-col gap-6"
          >
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-dashed border-white/10 rounded-3xl bg-[#131127]/40">
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-3">
                <Search className="w-7 h-7 text-indigo-400" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">
                {state.nextCursor ? "No matches in loaded events" : "No events found"}
              </h3>
              <p className="text-slate-400 max-w-sm text-xs sm:text-sm">
                {state.nextCursor
                  ? "No matching events in the events loaded so far. Load more events or adjust your filters."
                  : "We couldn't find any active events matching your criteria. Try adjusting your search or filters."}
              </p>
            </div>
            {renderLoadMoreSection()}
          </motion.div>
        ) : (
          <motion.div
            key="events-list"
            variants={tabPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex flex-col gap-8"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {filteredEvents.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
            {renderLoadMoreSection()}
          </motion.div>
        )}
        </AnimatePresence>
      </main>

      <BottomNav />
    </div>
  );
}
