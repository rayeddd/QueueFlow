"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  PlusCircle,
  MapPin,
  ChevronRight,
  Layers,
  AlertCircle,
  RefreshCw,
  Ticket,
  Clock,
  Sparkles,
  ArrowRight,
  Pencil,
  Star,
} from "lucide-react";
import { trpc } from "@/lib/trpc/client";
import { RouteGuard } from "@/components/auth/RouteGuard";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";

export interface HostedEvent {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  location: { placeName?: string; address?: string; lat?: number; lng?: number };
  supportedModes: string[];
  defaultQueueConfig: { tokenPrefix?: string; defaultServiceTimeMins?: number };
  ratingMetrics?: { average: number; count: number };
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HostHubClientProps {
  initialEvents?: HostedEvent[];
}

export function HostHubContent({ initialEvents }: HostHubClientProps) {
  const [hostedEvents, setHostedEvents] = useState<HostedEvent[]>(initialEvents ?? []);
  const [isLoading, setIsLoading] = useState(!initialEvents);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);

  const handleRefresh = async () => {
    setIsFetching(true);
    setIsError(false);
    setErrorMessage(null);
    try {
      const events = await trpc.events.listHosted.query();
      setHostedEvents(events);
    } catch (err: unknown) {
      console.error("Failed to fetch hosted events", err);
      setIsError(true);
      setErrorMessage(err instanceof Error ? err.message : "Failed to load hosted events");
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    let active = true;

    const loadEvents = async () => {
      if (initialEvents !== undefined) return;
      setIsLoading(true);
      setIsError(false);
      setErrorMessage(null);
      try {
        const events = await trpc.events.listHosted.query();
        if (active) {
          setHostedEvents(events);
        }
      } catch (err: unknown) {
        console.error("Failed to fetch hosted events", err);
        if (active) {
          setIsError(true);
          setErrorMessage(err instanceof Error ? err.message : "Failed to load hosted events");
        }
      } finally {
        if (active) {
          setIsLoading(false);
          setIsFetching(false);
        }
      }
    };

    loadEvents();

    return () => {
      active = false;
    };
  }, [initialEvents]);

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background Decorative Ambient Gradients */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -right-40 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/activity"
              className="text-xs sm:text-sm font-medium text-slate-300 hover:text-cyan-300 px-3 py-2 min-h-[44px] flex items-center gap-1.5 transition-colors"
            >
              <Ticket className="w-4 h-4 text-cyan-400" />
              <span className="hidden sm:inline">My Activity</span>
            </Link>
            <Link
              href="/host/new"
              className="text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 px-3.5 sm:px-4 py-2 min-h-[44px] flex items-center gap-1.5 rounded-xl transition-all shadow-lg shadow-cyan-900/20 active:scale-95"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Create Event</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6 pb-28 md:pb-12">
        {/* Title and Intro */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 mb-2">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Host Management Hub</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Hosted Events
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xl">
              Manage your live queues, call waiting visitors, and track queue sessions in real time.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              onClick={() => handleRefresh()}
              disabled={isFetching || isLoading}
              aria-label="Refresh events"
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-slate-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin text-cyan-400" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Dual-Role Banner: Host & Attendee Unified Model */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-[#131127]/60 border border-white/5 flex items-center justify-between gap-3 text-xs sm:text-sm text-slate-300">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <span className="font-semibold text-white">Also attending an event?</span>
              <p className="text-xs text-slate-400">
                You can host and attend events simultaneously without switching accounts.
              </p>
            </div>
          </div>
          <Link
            href="/activity"
            className="shrink-0 min-h-[44px] px-3 py-2 text-xs font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 transition-colors"
          >
            <span>View Tickets</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Server Error */}
        {isError && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/30 text-rose-200 flex items-start gap-3 text-sm">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to load hosted events</p>
              <p className="text-xs text-rose-300/90 mt-1">
                {errorMessage || "An unexpected error occurred while fetching your events."}
              </p>
              <button
                onClick={() => handleRefresh()}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-medium text-rose-200 min-h-[44px] flex items-center"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && !isError && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="p-5 rounded-2xl bg-[#131127]/60 border border-white/5 flex flex-col gap-3 animate-pulse"
              >
                <div className="flex justify-between items-center">
                  <div className="h-4 w-20 bg-white/10 rounded-full" />
                  <div className="h-4 w-16 bg-white/10 rounded-full" />
                </div>
                <div className="h-6 w-3/4 bg-white/10 rounded-lg mt-1" />
                <div className="h-4 w-1/2 bg-white/10 rounded-md" />
                <div className="mt-4 pt-3 border-t border-white/5 flex justify-between items-center">
                  <div className="h-4 w-24 bg-white/10 rounded-md" />
                  <div className="h-9 w-24 bg-white/10 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !isError && hostedEvents.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-3xl bg-[#131127]/50 border border-white/5 shadow-xl max-w-lg mx-auto w-full my-6"
          >
            <div className="w-16 h-16 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-4 shadow-lg shadow-cyan-950/40">
              <Layers className="w-8 h-8 text-cyan-400" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white mb-2">No Hosted Events Yet</h2>
            <p className="text-xs sm:text-sm text-slate-400 mb-6 leading-relaxed">
              You have not created any events yet. Set up a live queue or appointment event in just a few minutes to start serving visitors.
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
              <Link
                href="/host/new"
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-white text-sm bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 transition-all shadow-md shadow-cyan-950/40 flex items-center justify-center gap-2"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Create Your First Event</span>
              </Link>
              <Link
                href="/"
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl font-medium text-slate-300 hover:text-white text-sm bg-white/5 hover:bg-white/10 border border-white/10 transition-all flex items-center justify-center"
              >
                Browse Public Events
              </Link>
            </div>
          </motion.div>
        )}

        {/* Hosted Events List */}
        {!isLoading && !isError && hostedEvents.length > 0 && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span>{hostedEvents.length} {hostedEvents.length === 1 ? "event" : "events"} managed by you</span>
              <span className="text-cyan-400 font-medium">Real-time status</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {hostedEvents.map((event) => (
                <motion.div
                  key={event.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-5 rounded-2xl bg-[#131127]/80 hover:bg-[#131127] border border-white/10 hover:border-cyan-500/30 shadow-lg shadow-black/20 flex flex-col justify-between gap-4 transition-all group"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                        {event.category.replace(/_/g, " ")}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>{event.status}</span>
                      </span>
                    </div>

                    <h2 className="text-lg font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-1">
                      {event.title}
                    </h2>

                    {event.description && (
                      <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        {event.description}
                      </p>
                    )}

                    <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                      <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">{event.location?.placeName || "Location not specified"}</span>
                    </div>

                    {(() => {
                      const ratingCount = Math.max(0, Number(event.ratingMetrics?.count) || 0);
                      const ratingAverage = ratingCount > 0 ? Math.max(0, Number(event.ratingMetrics?.average) || 0) : 0;
                      return (
                        <div
                          data-testid={`hosted-event-rating-${event.id}`}
                          className="flex items-center gap-1.5 text-xs mt-0.5"
                        >
                          <Star
                            className={`w-3.5 h-3.5 shrink-0 ${
                              ratingCount > 0
                                ? "fill-amber-400 text-amber-400"
                                : "text-slate-500"
                            }`}
                            aria-hidden="true"
                          />
                          {ratingCount > 0 ? (
                            <>
                              <span className="font-semibold text-white">
                                {ratingAverage.toFixed(1)}
                              </span>
                              <span className="text-slate-400">
                                ({ratingCount} {ratingCount === 1 ? "rating" : "ratings"})
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-500">No ratings yet</span>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Card Actions */}
                  <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>~{event.defaultQueueConfig?.defaultServiceTimeMins || 8}m / visit</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/host/${event.id}/edit`}
                        data-testid={`edit-event-button-${event.id}`}
                        className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 shadow-sm flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Edit</span>
                      </Link>

                      <Link
                        href={`/host/${event.id}`}
                        className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 shadow-md shadow-cyan-950/40 flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                      >
                        <span>Manage Queue</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Global Bottom Navigation */}
      <BottomNav />
    </div>
  );
}

export default function HostHubClient(props: HostHubClientProps) {
  return (
    <RouteGuard redirectTo="/host">
      <HostHubContent {...props} />
    </RouteGuard>
  );
}
