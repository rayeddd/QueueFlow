"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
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
} from "lucide-react";
import { EventCard, type EventData } from "@/components/events/EventCard";
import { EventCardSkeleton } from "@/components/events/EventCardSkeleton";
import { DiscoveryMap } from "@/components/events/DiscoveryMap";
import { BottomNav } from "@/components/navigation/BottomNav";
import { EVENT_CATEGORIES } from "@/lib/events/categories";

export default function EventsDiscovery() {
  const [events, setEvents] = useState<EventData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // View Mode: "list" (default) vs "map"
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [modeFilter, setModeFilter] = useState<"ALL" | "LIVE_QUEUE" | "APPOINTMENT">("ALL");

  const [refreshIndex, setRefreshIndex] = useState(0);

  useEffect(() => {
    let isCancelled = false;

    async function load() {
      try {
        const url = new URL("/api/v1/events", window.location.origin);
        if (categoryFilter) {
          url.searchParams.set("category", categoryFilter);
        }
        url.searchParams.set("limit", "30");
        const res = await fetch(url.toString());
        if (!res.ok) {
          throw new Error("Failed to fetch events");
        }
        const json = await res.json();
        if (!isCancelled) {
          setEvents(json.data || []);
          setLoading(false);
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof Error ? err.message : "An error occurred");
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      isCancelled = true;
    };
  }, [categoryFilter, refreshIndex]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setRefreshIndex((prev) => prev + 1);
  };

  // Authoritative filtered event collection for both List and Map views
  const filteredEvents = useMemo(() => {
    return events.filter((event) => {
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
  }, [events, searchQuery, modeFilter]);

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
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                viewMode === "list"
                  ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <List className="w-4 h-4" />
              <span>List</span>
            </button>
            <button
              role="tab"
              aria-selected={viewMode === "map"}
              type="button"
              data-testid="view-toggle-map"
              onClick={() => setViewMode("map")}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                viewMode === "map"
                  ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-950/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Map className="w-4 h-4" />
              <span>Map</span>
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
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                modeFilter === "ALL"
                  ? "bg-white/15 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              All Modes
            </button>
            <button
              role="tab"
              aria-selected={modeFilter === "LIVE_QUEUE"}
              type="button"
              data-testid="mode-filter-live-queue"
              onClick={() => setModeFilter("LIVE_QUEUE")}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                modeFilter === "LIVE_QUEUE"
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Users className="w-3.5 h-3.5 text-cyan-400" />
              <span>Live Queues</span>
            </button>
            <button
              role="tab"
              aria-selected={modeFilter === "APPOINTMENT"}
              type="button"
              data-testid="mode-filter-appointment"
              onClick={() => setModeFilter("APPOINTMENT")}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                modeFilter === "APPOINTMENT"
                  ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-indigo-400" />
              <span>Appointments</span>
            </button>
          </div>
        </div>

        {/* Content Body: Loading, Error, Map View, or List Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            <EventCardSkeleton />
            <EventCardSkeleton />
            <EventCardSkeleton />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center bg-red-500/5 border border-red-500/20 rounded-3xl">
            <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
            <h3 className="text-base font-bold text-red-200 mb-1">Failed to load events</h3>
            <p className="text-xs text-red-300/70 max-w-sm mb-4 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={handleRetry}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/30 transition-all flex items-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        ) : viewMode === "map" ? (
          <DiscoveryMap
            events={filteredEvents}
            onSwitchToList={() => setViewMode("list")}
          />
        ) : filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-dashed border-white/10 rounded-3xl bg-[#131127]/40">
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-3">
              <Search className="w-7 h-7 text-indigo-400" />
            </div>
            <h3 className="text-lg font-bold text-white mb-1">No events found</h3>
            <p className="text-slate-400 max-w-sm text-xs sm:text-sm">
              We couldn&apos;t find any active events matching your criteria. Try adjusting your search or filters.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {filteredEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
}
