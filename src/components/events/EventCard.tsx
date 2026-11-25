"use client";

import React from "react";
import Link from "next/link";
import { Users, Calendar, MapPin, Clock, ChevronRight, User, Star } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { QF_MEDIUM } from "@/lib/motion/presets";

export interface EventData {
  id: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  coverImageUrl?: string | null;
  youtubeVideoUrl?: string | null;
  status: string;
  supportedModes: string[];
  location?: {
    placeName?: string;
    address?: string;
    lat?: number;
    lng?: number;
  } | null;
  schedule?: {
    type: string;
    timezone: string;
    rules?: unknown[];
    exceptions?: unknown[];
  } | null;
  ratingMetrics?: {
    average: number;
    count: number;
    totalScore?: number;
  } | null;
  createdAt?: string | null;
}

interface EventCardProps {
  event: EventData;
  priority?: boolean;
}

export function EventCard({ event }: EventCardProps) {
  const prefersReducedMotion = useReducedMotion();

  // CRITICAL CONSTRAINT: An event is either WALK-IN or APPOINTMENT, NEVER both.
  const isAppointment =
    Array.isArray(event.supportedModes) &&
    event.supportedModes.includes("APPOINTMENT") &&
    !event.supportedModes.includes("LIVE_QUEUE");

  const isWalkIn = !isAppointment;
  const isActive = event.status === "ACTIVE";

  const primaryActionHref = isWalkIn ? `/join/${event.id}` : `/events/${event.id}`;
  const actionLabel = isWalkIn ? "Join Queue" : "Book Appointment";

  return (
    <motion.article
      initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={prefersReducedMotion ? undefined : { y: -3 }}
      transition={QF_MEDIUM}
      className="group relative flex flex-col rounded-2xl sm:rounded-3xl bg-[#131127]/80 hover:bg-[#131127] border border-white/10 hover:border-cyan-500/30 overflow-hidden shadow-xl transition-colors duration-300"
    >
      {/* Clickable Card Header / Image Area */}
      <Link
        href={`/events/${event.id}`}
        aria-label={`View details for ${event.title}`}
        className="block relative h-40 sm:h-44 w-full bg-slate-800 overflow-hidden"
      >
        {event.coverImageUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={event.coverImageUrl}
            alt={event.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-indigo-950 via-[#131127] to-cyan-950 flex items-center justify-center">
            <QueueFlowLogo variant="icon" size="sm" />
          </div>
        )}

        {/* Gradient Scrim for Contrast */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#131127] via-transparent to-black/30 pointer-events-none" />

        {/* Category Pill (Top Left) */}
        <div className="absolute top-3 left-3">
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/60 backdrop-blur-md text-cyan-300 border border-white/15 uppercase tracking-wider shadow-sm">
            {event.category || "General"}
          </span>
        </div>

        {/* Mode Badge (Top Right) — Strictly Walk-In OR Appointment */}
        <div className="absolute top-3 right-3">
          {isAppointment ? (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-600/90 text-indigo-50 border border-indigo-400/30 uppercase tracking-wider flex items-center gap-1 shadow-md">
              <Calendar className="w-3 h-3 text-indigo-200" />
              <span>Appointment</span>
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 uppercase tracking-wider flex items-center gap-1 shadow-md shadow-cyan-950/40">
              <Users className="w-3 h-3 text-cyan-950" />
              <span>Live Queue</span>
            </span>
          )}
        </div>
      </Link>

      {/* Content Area */}
      <div className="p-4 sm:p-5 flex flex-col flex-1">
        {/* Title & Status */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <Link
            href={`/events/${event.id}`}
            className="text-base sm:text-lg font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-1 leading-snug"
          >
            {event.title}
          </Link>
          {isActive ? (
            <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Active
            </span>
          ) : (
            <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-400 border border-slate-500/20">
              Inactive
            </span>
          )}
        </div>

        {/* Host line & Rating */}
        <div className="flex items-center justify-between gap-2 mb-2.5 text-xs text-slate-400">
          <p className="flex items-center gap-1.5 truncate">
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">Hosted by {event.hostDisplayName}</span>
          </p>
          {event.ratingMetrics && event.ratingMetrics.count > 0 && (
            <span
              data-testid={`event-card-rating-${event.id}`}
              className="shrink-0 flex items-center gap-1 font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full text-[11px]"
            >
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span>{event.ratingMetrics.average.toFixed(1)}</span>
              <span className="text-slate-400 font-normal">({event.ratingMetrics.count})</span>
            </span>
          )}
        </div>

        {/* Description snippet */}
        <p className="text-xs sm:text-sm text-slate-300 line-clamp-2 mb-4 leading-relaxed">
          {event.description || "No description provided."}
        </p>

        {/* Metadata info */}
        <div className="mt-auto space-y-1.5 pt-2 border-t border-white/5 text-xs text-slate-300">
          {event.location?.placeName && (
            <div className="flex items-center gap-2 text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">{event.location.placeName}</span>
            </div>
          )}

          {event.schedule?.timezone && (
            <div className="flex items-center gap-2 text-slate-400">
              <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">Timezone: {event.schedule.timezone}</span>
            </div>
          )}
        </div>

        {/* Action Button (min 44px touch target) */}
        <div className="mt-4 pt-3 border-t border-white/5">
          <Link
            href={primaryActionHref}
            className={`w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.98] ${
              isAppointment
                ? "bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-indigo-950/30"
                : "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-cyan-950/30"
            }`}
          >
            {isAppointment ? (
              <Calendar className="w-4 h-4 text-white" />
            ) : (
              <Users className="w-4 h-4 text-white" />
            )}
            <span>{actionLabel}</span>
            <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </motion.article>
  );
}
