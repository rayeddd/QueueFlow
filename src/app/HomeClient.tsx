"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { 
  Search, 
  X, 
  Compass, 
  Ticket as TicketIcon, 
  AlertCircle, 
  RotateCcw, 
  Users, 
  Calendar,
  Sparkles,
  ArrowRight
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { QF_SPRING, pageSectionVariants } from "@/lib/motion/presets";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { AiChatEntryBar } from "@/components/ai/AiChatEntryBar";
import { EventCard, type EventData } from "@/components/events/EventCard";
import { EventCardSkeleton } from "@/components/events/EventCardSkeleton";
import { BottomNav } from "@/components/navigation/BottomNav";
import { EVENT_CATEGORIES } from "@/lib/events/categories";
import { getLatestActiveTicketPointer, type ActiveTicketPointer } from "@/lib/tickets/storage";

type ModeFilter = "ALL" | "WALK_IN" | "APPOINTMENT";

export default function HomeClient() {
  const [events, setEvents] = useState<EventData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedMode, setSelectedMode] = useState<ModeFilter>("ALL");

  // Active ticket pointer
  const [activeTicket, setActiveTicket] = useState<ActiveTicketPointer | null>(null);

  const [refreshIndex, setRefreshIndex] = useState(0);

  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      setActiveTicket(getLatestActiveTicketPointer());
    });
    return () => cancelAnimationFrame(handle);
  }, []);

  // Fetch events from API
  useEffect(() => {
    let isCancelled = false;

    async function load() {
      try {
        const url = new URL("/api/v1/events", window.location.origin);
        if (selectedCategory) {
          url.searchParams.set("category", selectedCategory);
        }
        url.searchParams.set("limit", "30");

        const res = await fetch(url.toString());
        if (!res.ok) {
          throw new Error("Unable to load discovery events. Please check your connection.");
        }
        const json = await res.json();
        if (!isCancelled) {
          setEvents(json.data || []);
          setLoading(false);
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof Error ? err.message : "An unexpected error occurred.");
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      isCancelled = true;
    };
  }, [selectedCategory, refreshIndex]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setRefreshIndex((prev) => prev + 1);
  };

  // Client-side filtering for search query & strict single-mode constraint
  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      // 1. Text Search (title, description, location placeName, host)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = ev.title.toLowerCase().includes(q);
        const matchesDesc = ev.description?.toLowerCase().includes(q);
        const matchesHost = ev.hostDisplayName?.toLowerCase().includes(q);
        const matchesPlace = ev.location?.placeName?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesHost && !matchesPlace) {
          return false;
        }
      }

      // 2. Strict Mode Filtering
      // CRITICAL CONSTRAINT: An event is either WALK-IN or APPOINTMENT, NEVER both.
      const isAppointment =
        Array.isArray(ev.supportedModes) &&
        ev.supportedModes.includes("APPOINTMENT") &&
        !ev.supportedModes.includes("LIVE_QUEUE");

      if (selectedMode === "WALK_IN" && isAppointment) {
        return false;
      }
      if (selectedMode === "APPOINTMENT" && !isAppointment) {
        return false;
      }

      return true;
    });
  }, [events, searchQuery, selectedMode]);

  const handleResetFilters = () => {
    setSearchQuery("");
    setSelectedCategory("");
    setSelectedMode("ALL");
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200 overflow-x-hidden">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-cyan-500/10 rounded-full blur-[130px]" />
        <div className="absolute top-1/3 -left-36 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[130px]" />
        <div className="absolute bottom-1/4 -right-36 w-[400px] h-[400px] bg-cyan-600/5 rounded-full blur-[130px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-20 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-xl sticky top-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home" className="flex items-center gap-2">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>

          {/* Desktop Navigation & Header Actions */}
          <div className="flex items-center gap-3">
            {activeTicket && (
              <Link
                href={`/ticket/${activeTicket.eventId}/${activeTicket.ticketId}`}
                className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition-colors shadow-sm"
              >
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                <span>Ticket {activeTicket.displayToken}</span>
              </Link>
            )}

            <Link
              href="/host"
              className="text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl transition-all shadow-md shadow-cyan-950/30 flex items-center gap-1.5"
            >
              <span>Host Hub</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6 sm:gap-8 pb-28 md:pb-12">
        {/* Active Ticket Fast-Resume Banner (if guest has an active ticket) */}
        <AnimatePresence>
          {activeTicket && (
            <motion.section
              key="home-active-ticket"
              variants={pageSectionVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              aria-label="Active Ticket Status"
              className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-[#131127]/90 to-indigo-950/40 border border-cyan-500/30 shadow-lg shadow-cyan-950/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
                  <TicketIcon className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                      Live Ticket in Progress
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                  </div>
                  <p className="text-sm font-medium text-white">
                    Ticket <span className="font-mono font-bold text-cyan-300">{activeTicket.displayToken}</span> is currently active in queue.
                  </p>
                </div>
              </div>

              <Link
                href={`/ticket/${activeTicket.eventId}/${activeTicket.ticketId}`}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-cyan-500 hover:bg-cyan-400 text-cyan-950 transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 shadow-md shrink-0"
              >
                <span>View Ticket</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Hero Section */}
        <motion.section
          variants={pageSectionVariants}
          initial="hidden"
          animate="visible"
          className="text-center sm:text-left flex flex-col gap-2 pt-1 sm:pt-2"
        >
          <div className="inline-flex items-center gap-1.5 self-center sm:self-start px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 mb-1">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Intelligent Virtual Queues</span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
            A queue should not feel like waiting.{" "}
            <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-cyan-200 bg-clip-text text-transparent block sm:inline">
              It should feel like progress.
            </span>
          </h1>

          <p className="text-xs sm:text-base text-slate-400 max-w-xl">
            Explore active walk-in queues and appointment-based services. Track your place in real-time without standing in line.
          </p>
        </motion.section>

        {/* Home AI Assistant Entry Bar */}
        <section aria-label="AI Assistant Search">
          <AiChatEntryBar />
        </section>

        {/* Discovery & Search Controls */}
        <section aria-label="Discovery Filters" className="flex flex-col gap-4">
          {/* Search Input Bar */}
          <div className="relative w-full">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              id="event-search-input"
              aria-label="Search events or services"
              placeholder="Search by name, place, or host..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[46px] bg-[#131127]/80 hover:bg-[#131127] border border-white/10 rounded-2xl pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 transition-all shadow-inner"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-md transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mode Tabs (Strict Walk-In vs Appointment) */}
          <div className="flex items-center gap-2">
            <div className="flex p-1 bg-[#131127]/80 border border-white/10 rounded-2xl w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setSelectedMode("ALL")}
                className={`relative flex-1 sm:flex-initial min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  selectedMode === "ALL"
                    ? "text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {selectedMode === "ALL" && (
                  <motion.span
                    layoutId="home-mode-pill"
                    transition={QF_SPRING}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-md shadow-cyan-950/40"
                    aria-hidden="true"
                  />
                )}
                <Compass className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">All Modes</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedMode("WALK_IN")}
                className={`relative flex-1 sm:flex-initial min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  selectedMode === "WALK_IN"
                    ? "text-cyan-950"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {selectedMode === "WALK_IN" && (
                  <motion.span
                    layoutId="home-mode-pill"
                    transition={QF_SPRING}
                    className="absolute inset-0 rounded-xl bg-cyan-500 shadow-md shadow-cyan-950/40"
                    aria-hidden="true"
                  />
                )}
                <Users className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Walk-in Queues</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedMode("APPOINTMENT")}
                className={`relative flex-1 sm:flex-initial min-h-[44px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  selectedMode === "APPOINTMENT"
                    ? "text-indigo-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {selectedMode === "APPOINTMENT" && (
                  <motion.span
                    layoutId="home-mode-pill"
                    transition={QF_SPRING}
                    className="absolute inset-0 rounded-xl bg-indigo-600 shadow-md shadow-indigo-950/40"
                    aria-hidden="true"
                  />
                )}
                <Calendar className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Appointments</span>
              </button>
            </div>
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
              aria-selected={selectedCategory === ""}
              onClick={() => setSelectedCategory("")}
              className={`shrink-0 min-h-[44px] px-4 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                selectedCategory === ""
                  ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm shadow-cyan-950/20"
                  : "bg-[#131127]/60 text-slate-400 border-white/5 hover:border-white/10 hover:text-slate-200"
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
                onClick={() => setSelectedCategory(cat.value)}
                className={`shrink-0 min-h-[44px] px-4 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                  selectedCategory === cat.value
                    ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm shadow-cyan-950/20"
                    : "bg-[#131127]/60 text-slate-400 border-white/5 hover:border-white/10 hover:text-slate-200"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </section>

        {/* Discovery Results Section */}
        <section aria-label="Discovery Results" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <span>Explore Places &amp; Queues</span>
              {!loading && !error && (
                <span className="text-xs font-normal text-slate-400">
                  ({filteredEvents.length})
                </span>
              )}
            </h2>

            {(searchQuery || selectedCategory || selectedMode !== "ALL") && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset filters</span>
              </button>
            )}
          </div>

          {/* State Handling: Loading, Error, Empty, or Results Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <EventCardSkeleton />
              <EventCardSkeleton />
              <EventCardSkeleton />
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-14 px-4 text-center rounded-3xl bg-red-500/5 border border-red-500/20">
              <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
              <h3 className="text-base font-bold text-red-200 mb-1">Unable to Load Events</h3>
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
          ) : filteredEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-3xl bg-[#131127]/40 border border-dashed border-white/10">
              <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-3">
                <Search className="w-6 h-6 text-cyan-400" />
              </div>
              <h3 className="text-base font-bold text-white mb-1">No Matching Queues Found</h3>
              <p className="text-xs text-slate-400 max-w-sm mb-4 leading-relaxed">
                No active services match your current filters. Try searching with a different term or clearing your category filter.
              </p>
              {(searchQuery || selectedCategory || selectedMode !== "ALL") && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white transition-all"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <AnimatePresence mode="popLayout">
                {filteredEvents.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      </main>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <BottomNav />
    </div>
  );
}
