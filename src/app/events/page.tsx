"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { Search, MapPin, Users, ChevronRight, AlertCircle, Loader2 } from "lucide-react";
import { motion } from "framer-motion";

interface Event {
  id: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  coverImageUrl?: string;
  status: string;
  supportedModes: string[];
  location?: {
    placeName?: string;
    address?: string;
  };
  schedule?: {
    type: string;
    timezone: string;
  };
  createdAt: string;
}

export default function EventsDiscovery() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  useEffect(() => {
    async function fetchEvents() {
      setLoading(true);
      setError(null);
      try {
        const url = new URL("/api/v1/events", window.location.origin);
        if (categoryFilter) {
          url.searchParams.set("category", categoryFilter);
        }
        const res = await fetch(url.toString());
        if (!res.ok) {
          throw new Error("Failed to fetch events");
        }
        const json = await res.json();
        setEvents(json.data || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    }
    fetchEvents();
  }, [categoryFilter]);

  const filteredEvents = events.filter(event =>
    event.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    event.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/60 backdrop-blur-md sticky top-0">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <QueueFlowLogo variant="full" size="md" showTagline={false} />
          <nav className="hidden md:flex gap-6 text-sm font-medium">
            <span className="text-cyan-400">Discover</span>
            <span className="text-slate-400 hover:text-white transition-colors cursor-pointer">My Tickets</span>
          </nav>
          <Link
            href="/host/new"
            className="text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 px-4 py-2 rounded-xl transition-all shadow-lg shadow-cyan-900/20"
          >
            Create Event
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-6xl mx-auto w-full px-6 py-12 flex flex-col gap-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white mb-2">
              Discover Events
            </h1>
            <p className="text-slate-400">Find active queues and book appointments nearby.</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search events..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 bg-[#131127]/80 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50 transition-all placeholder:text-slate-500 text-white"
              />
            </div>
            <select
              className="bg-[#131127]/80 border border-white/10 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50 transition-all text-white appearance-none cursor-pointer"
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
            >
              <option value="">All Categories</option>
              <option value="CLINIC">Clinic</option>
              <option value="RETAIL">Retail</option>
              <option value="OFFICE">Office</option>
              <option value="EDUCATION">Education</option>
              <option value="EVENT">Event</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
            <p className="text-slate-400 text-sm">Finding active events...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 text-center bg-red-500/5 border border-red-500/20 rounded-2xl">
            <AlertCircle className="w-10 h-10 text-red-400 mb-4" />
            <h3 className="text-lg font-medium text-red-200 mb-1">Failed to load events</h3>
            <p className="text-red-300/70 text-sm max-w-sm">{error}</p>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center border border-dashed border-white/10 rounded-3xl bg-white/[0.02]">
            <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 flex items-center justify-center mb-4">
              <Search className="w-8 h-8 text-indigo-400" />
            </div>
            <h3 className="text-xl font-semibold text-white mb-2">No events found</h3>
            <p className="text-slate-400 max-w-sm text-sm">
              We couldn&apos;t find any active events matching your criteria. Try adjusting your search or filters.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEvents.map((event, i) => (
              <Link key={event.id} href={`/events/${event.id}`}>
                <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: i * 0.1 }}
                className="group relative flex flex-col rounded-3xl bg-[#131127]/70 border border-white/10 overflow-hidden hover:bg-[#131127] hover:border-cyan-500/30 transition-all duration-300"
              >
                {/* Image Section */}
                <div className="h-40 w-full bg-slate-800 relative overflow-hidden">
                  {event.coverImageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={event.coverImageUrl}
                      alt={event.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-900/50 to-cyan-900/30 flex items-center justify-center">
                      <QueueFlowLogo variant="icon" size="sm" />
                    </div>
                  )}
                  <div className="absolute top-3 right-3 flex gap-2">
                    {event.supportedModes?.includes("LIVE_QUEUE") && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 shadow-lg uppercase tracking-wider">
                        Live Queue
                      </span>
                    )}
                    {event.supportedModes?.includes("APPOINTMENT") && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-500 text-indigo-50 shadow-lg uppercase tracking-wider">
                        Appointments
                      </span>
                    )}
                  </div>
                </div>

                {/* Content Section */}
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-cyan-400 mb-2 uppercase tracking-wider">
                    <span>{event.category || "Event"}</span>
                  </div>

                  <h3 className="text-xl font-semibold text-white mb-2 line-clamp-1 group-hover:text-cyan-300 transition-colors">
                    {event.title}
                  </h3>

                  <p className="text-slate-400 text-sm mb-6 line-clamp-2">
                    {event.description}
                  </p>

                  <div className="mt-auto space-y-3">
                    {event.location?.placeName && (
                      <div className="flex items-start gap-2.5 text-slate-300 text-sm">
                        <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <span className="line-clamp-1">{event.location.placeName}</span>
                      </div>
                    )}

                    <div className="flex items-center gap-2.5 text-slate-300 text-sm">
                      <Users className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="line-clamp-1">Hosted by {event.hostDisplayName}</span>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between text-sm font-medium text-cyan-400 group-hover:text-cyan-300">
                    <span>View details</span>
                    <ChevronRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </motion.div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
