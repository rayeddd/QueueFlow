"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft, Users, Calendar, AlertCircle, Loader2, Ticket, Star } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";
import { getFirebaseClient } from "@/lib/firebase/client";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { trpc } from "@/lib/trpc/client";
import { saveActiveTicketPointer, clearActiveTicketPointer } from "@/lib/tickets/storage";
import { AppointmentSlotPicker } from "@/components/appointments/AppointmentSlotPicker";
import { EventVenueMap } from "@/components/events/EventVenueMap";
import { EventVideoEmbed } from "@/components/events/EventVideoEmbed";
import { EventComments } from "@/components/events/EventComments";
import { EventAnnouncements } from "@/components/events/EventAnnouncements";
import { EventRatingSection } from "@/components/events/EventRatingSection";
import { pageSectionVariants } from "@/lib/motion/presets";
import type { EventSchedule, DefaultApptConfig } from "@/lib/appointments/schedule";
import type { IntakeQuestion } from "@/lib/events/intake";

interface Event {
  id: string;
  hostDisplayName: string;
  title: string;
  description: string;
  category: string;
  coverImageUrl?: string;
  youtubeVideoUrl?: string | null;
  status: string;
  supportedModes: string[];
  location?: {
    placeName?: string;
    address?: string;
    lat?: number;
    lng?: number;
  };
  schedule?: EventSchedule;
  defaultApptConfig?: DefaultApptConfig;
  defaultQueueConfig?: {
    tokenPrefix?: string;
    startingSequence?: number;
    defaultServiceTimeMins?: number;
  };
  intakeSchema?: IntakeQuestion[];
  ratingMetrics?: {
    average: number;
    count: number;
    totalScore: number;
  };
  createdAt: string;
}

export default function EventDetailsClient() {
  const prefersReducedMotion = useReducedMotion();
  const params = useParams<{ eventId: string }>();
  const eventId = params?.eventId;
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTicket, setActiveTicket] = useState<{
    ticketId: string;
    displayToken: string | null;
  } | null>(null);

  useEffect(() => {
    if (!eventId) return;

    const { auth } = getFirebaseClient();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        try {
          await signInAnonymously(auth);
        } catch (err) {
          console.error("Anonymous sign-in failed:", err);
        }
        setActiveTicket(null);
        return;
      }

      try {
        const active = await trpc.tickets.getMyActiveTicket.query({ eventId });
        if (active) {
          setActiveTicket({
            ticketId: active.ticketId,
            displayToken: active.displayToken,
          });
          saveActiveTicketPointer(eventId, active.ticketId, active.displayToken || undefined);
        } else {
          setActiveTicket(null);
          clearActiveTicketPointer(eventId);
        }
      } catch (err) {
        console.error("Failed to check active ticket on event details", err);
      }
    });

    return () => unsubscribe();
  }, [eventId]);

  useEffect(() => {
    async function fetchEvent() {
      if (!eventId) return;

      setLoading(true);
      setError(null);
      try {
        const url = new URL(`/api/v1/events/${eventId}`, window.location.origin);
        const res = await fetch(url.toString());
        const json = await res.json();

        if (!res.ok) {
          throw new Error(json.error || "Failed to load event");
        }

        if (!json?.data || (json.data.intakeSchema !== undefined && !Array.isArray(json.data.intakeSchema))) {
          throw new Error("Event configuration is malformed. Please reload the page.");
        }

        setEvent(json.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    }
    fetchEvent();
  }, [eventId]);

  useEffect(() => {
    if (loading || !event) return;

    let rafId: number | null = null;
    const scrollToRatingsHash = () => {
      if (window.location.hash !== "#ratings") return;
      const target = document.getElementById("ratings");
      if (!target) return;
      rafId = window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    };

    scrollToRatingsHash();
    window.addEventListener("hashchange", scrollToRatingsHash);

    return () => {
      window.removeEventListener("hashchange", scrollToRatingsHash);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [loading, event]);

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col selection:bg-cyan-500/30 selection:text-cyan-200">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/60 backdrop-blur-md sticky top-0">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/events" className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors text-sm font-medium">
            <ChevronLeft className="w-4 h-4" />
            Back to Events
          </Link>
          <QueueFlowLogo variant="icon" size="sm" />
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-4xl mx-auto w-full px-6 py-8 pb-28 md:pb-12">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-32">
            <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
            <p className="text-slate-400 text-sm">Loading event details...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 text-center bg-red-500/5 border border-red-500/20 rounded-2xl">
            <AlertCircle className="w-10 h-10 text-red-400 mb-4" />
            <h3 className="text-lg font-medium text-red-200 mb-1">Failed to load event</h3>
            <p className="text-red-300/70 text-sm max-w-sm">{error}</p>
          </div>
        ) : !event ? (
          <div className="flex flex-col items-center justify-center py-20 text-center border border-dashed border-white/10 rounded-3xl bg-white/[0.02]">
            <h3 className="text-xl font-semibold text-white mb-2">Event not found</h3>
            <p className="text-slate-400 max-w-sm text-sm mb-6">
              This event may have been removed or is no longer active.
            </p>
            <Link href="/events" className="px-6 py-2.5 bg-[#131127] border border-white/10 rounded-xl text-sm font-medium hover:bg-white/5 transition-colors">
              Browse other events
            </Link>
          </div>
        ) : (
          <motion.div
            variants={pageSectionVariants}
            initial={prefersReducedMotion ? false : "hidden"}
            animate="visible"
            className="flex flex-col gap-8"
          >
            {/* Header & Image */}
            <div className="w-full h-64 md:h-80 bg-slate-800 rounded-3xl overflow-hidden relative border border-white/10">
              {event.coverImageUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={event.coverImageUrl}
                  alt={event.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-indigo-900/50 to-cyan-900/30 flex items-center justify-center">
                  <QueueFlowLogo variant="icon" size="lg" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0A1A] via-transparent to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 flex items-end justify-between">
                <div>
                  <div className="flex items-center gap-3 text-sm font-bold text-cyan-400 mb-3 uppercase tracking-wider drop-shadow-md flex-wrap">
                    <span>{event.category || "Event"}</span>
                    {event.ratingMetrics && event.ratingMetrics.count > 0 && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold text-xs capitalize tracking-normal">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>{event.ratingMetrics.average.toFixed(1)}</span>
                        <span className="text-amber-300/70">({event.ratingMetrics.count})</span>
                      </span>
                    )}
                  </div>
                  <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-white drop-shadow-lg">
                    {event.title}
                  </h1>
                </div>
              </div>
            </div>

            {/* Details Content */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="md:col-span-2 flex flex-col gap-8">
                <section>
                  <h2 className="text-xl font-semibold text-white mb-4">About</h2>
                  <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {event.description || "No description provided."}
                  </p>
                </section>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-[#131127]/60 border border-white/5 p-4 rounded-2xl flex items-start gap-3">
                    <Users className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs text-slate-500 font-medium mb-1">Hosted by</p>
                      <p className="text-sm font-medium text-slate-200">{event.hostDisplayName}</p>
                    </div>
                  </div>

                  {event.schedule && (
                    <div className="bg-[#131127]/60 border border-white/5 p-4 rounded-2xl flex items-start gap-3">
                      <Calendar className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs text-slate-500 font-medium mb-1">Schedule</p>
                        <p className="text-sm font-medium text-slate-200 capitalize">
                          {event.schedule.type.replace('_', ' ')} • {event.schedule.timezone}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Event Video Embed */}
                <EventVideoEmbed url={event.youtubeVideoUrl} title={event.title} />

                {/* Venue Map & Location Section (Phase 6.2 Stage 4) */}
                {event.location && (
                  <EventVenueMap location={event.location} />
                )}

                {/* Event Ratings Section (Phase 9.3 / REQ-07) */}
                <EventRatingSection
                  eventId={event.id}
                  eventTitle={event.title}
                  initialAverage={event.ratingMetrics?.average}
                  initialCount={event.ratingMetrics?.count}
                />

                {/* Event Announcements & Live Reactions Section (Phase 9.2 / REQ-03) */}
                <EventAnnouncements eventId={event.id} eventTitle={event.title} />

                {/* Event Comments Section (Phase 9.1 / REQ-02) */}
                <EventComments eventId={event.id} eventTitle={event.title} />
              </div>

              <div className="flex flex-col gap-4">
                <div className="bg-[#131127]/80 backdrop-blur-md border border-white/10 rounded-3xl p-6 sticky top-24 shadow-2xl">
                  <h3 className="text-lg font-semibold text-white mb-4">Availability</h3>

                  {(() => {
                    const isLiveQueue =
                      Array.isArray(event.supportedModes) &&
                      event.supportedModes.includes("LIVE_QUEUE") &&
                      !event.supportedModes.includes("APPOINTMENT");

                    const isAppointment =
                      Array.isArray(event.supportedModes) &&
                      event.supportedModes.includes("APPOINTMENT") &&
                      !event.supportedModes.includes("LIVE_QUEUE");

                    return (
                      <>
                        <div className="flex flex-col gap-3 mb-6">
                          {isLiveQueue && (
                            <div className="flex items-center gap-2 text-sm text-slate-300">
                              <div className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                              Live Queue Mode
                            </div>
                          )}
                          {isAppointment && (
                            <div className="flex items-center gap-2 text-sm text-slate-300">
                              <div className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                              Appointment Booking Mode
                            </div>
                          )}
                          {!isLiveQueue && !isAppointment && (
                            <p className="text-sm text-slate-400">No supported queue mode configured.</p>
                          )}
                        </div>

                        {activeTicket ? (
                          <div className="flex flex-col gap-2">
                            <Link
                              href={`/ticket/${eventId}/${activeTicket.ticketId}`}
                              className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 border border-emerald-500/30 rounded-xl text-sm font-bold text-white transition-all shadow-lg shadow-emerald-950/20 flex items-center justify-center gap-2"
                            >
                              <Ticket className="w-4 h-4" />
                              View Active Ticket {activeTicket.displayToken ? `(${activeTicket.displayToken})` : ""}
                            </Link>
                            <p className="text-[11px] text-center text-emerald-400/80 mt-1">
                              You currently hold an active ticket in this queue.
                            </p>
                          </div>
                        ) : isLiveQueue ? (
                          <div className="flex flex-col gap-2.5">
                            <Link
                              href={`/join/${eventId}`}
                              className="w-full py-3.5 px-4 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 border border-cyan-500/30 rounded-xl text-sm font-bold text-white transition-all shadow-lg shadow-cyan-950/20 flex items-center justify-center gap-2"
                            >
                              <span>Join Live Queue</span>
                            </Link>
                          </div>
                        ) : isAppointment ? (
                          <a
                            href="#appointment-booking"
                            className="w-full py-3.5 px-4 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 border border-cyan-500/30 rounded-xl text-sm font-bold text-white transition-all shadow-lg shadow-cyan-950/20 flex items-center justify-center gap-2"
                          >
                            <Calendar className="w-4 h-4" />
                            <span>Select Appointment Slot</span>
                          </a>
                        ) : (
                          <button
                            disabled
                            className="w-full py-3 px-4 bg-white/5 border border-white/10 rounded-xl text-sm font-medium text-slate-400 cursor-not-allowed flex items-center justify-center gap-2"
                          >
                            No Modes Available
                          </button>
                        )}

                        {!activeTicket && (
                          <p className="text-[11px] text-center text-slate-500 mt-3">
                            {isLiveQueue
                              ? "Join the live queue from your device instantly."
                              : isAppointment
                              ? "Choose an appointment date and time slot below."
                              : "No active queue or appointment modes."}
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Appointment Slot Picker Section (Phase 8.1 & 8.2) */}
            {Array.isArray(event.supportedModes) &&
              event.supportedModes.includes("APPOINTMENT") &&
              !event.supportedModes.includes("LIVE_QUEUE") && (
                <section id="appointment-booking" className="pt-8 border-t border-white/10 flex flex-col gap-4">
                  <AppointmentSlotPicker
                    eventId={event.id}
                    eventTitle={event.title}
                    schedule={event.schedule}
                    defaultApptConfig={event.defaultApptConfig}
                    intakeSchema={event.intakeSchema}
                  />
                </section>
              )}
          </motion.div>
        )}
      </main>

      {/* Global Bottom Navigation */}
      <BottomNav />
    </div>
  );
}
