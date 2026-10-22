"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, User, Phone, CheckCircle, Ticket } from "lucide-react";
import Link from "next/link";
import { getFirebaseClient } from "@/lib/firebase/client";
import { signInAnonymously } from "firebase/auth";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { saveActiveTicketPointer, clearActiveTicketPointer } from "@/lib/tickets/storage";
import { type IntakeQuestion } from "@/lib/events/intake";
import {
  IntakeQuestionnaire,
  validateAttendeeIntake,
} from "@/components/intake/IntakeQuestionnaire";

export interface JoinQueueClientProps {
  initialIntakeSchema?: IntakeQuestion[];
  initialCheckingActive?: boolean;
}

export default function JoinQueueClient({
  initialIntakeSchema,
  initialCheckingActive,
}: JoinQueueClientProps = {}) {
  const params = useParams<{ eventId: string }>();
  const eventId = params?.eventId;
  const router = useRouter();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [intakeSchema, setIntakeSchema] = useState<IntakeQuestion[]>(initialIntakeSchema || []);
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [intakeErrors, setIntakeErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTicket, setActiveTicket] = useState<{
    ticketId: string;
    displayToken: string | null;
    status: string;
  } | null>(null);
  const [checkingActive, setCheckingActive] = useState(
    initialCheckingActive ?? (initialIntakeSchema !== undefined ? false : true)
  );

  // Authenticate anonymously on mount if not already logged in, then check active ticket
  useEffect(() => {
    async function init() {
      if (!eventId) return;
      try {
        const { auth } = getFirebaseClient();
        if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
        if (typeof window !== "undefined") {
          (window as unknown as { __firebase_auth_ready?: boolean }).__firebase_auth_ready = true;
        }

        // Authoritatively check if caller has an active ticket for this event
        try {
          const active = await trpc.tickets.getMyActiveTicket.query({ eventId });
          if (active) {
            setActiveTicket({
              ticketId: active.ticketId,
              displayToken: active.displayToken,
              status: active.status,
            });
            saveActiveTicketPointer(eventId, active.ticketId, active.displayToken || undefined);
          } else {
            setActiveTicket(null);
            clearActiveTicketPointer(eventId);
          }
        } catch (fetchErr) {
          console.error("Failed to check active ticket", fetchErr);
        }

        // Fetch event public definition to get intakeSchema if not initially supplied
        if (initialIntakeSchema === undefined) {
          try {
            const res = await fetch(`/api/v1/events/${eventId}`);
            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              setError(
                (typeof errJson?.error === "string" && errJson.error) ||
                  (res.status === 404
                    ? "Event not found or no longer active."
                    : "Failed to load event details. Please reload the page.")
              );
            } else {
              const json = await res.json();
              if (json?.data && Array.isArray(json.data.intakeSchema)) {
                setIntakeSchema(json.data.intakeSchema);
              } else {
                setError("Event intake configuration is malformed. Please reload the page.");
              }
            }
          } catch (fetchEventErr) {
            console.error("Failed to fetch event intake schema", fetchEventErr);
            setError("Unable to load event requirements due to a network error. Please reload the page.");
          }
        }
      } catch (err) {
        console.error("Failed to authenticate anonymously", err);
        setError("Unable to authenticate. Please try again.");
      } finally {
        setCheckingActive(false);
      }
    }
    init();
  }, [eventId, initialIntakeSchema]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !name.trim()) return;

    // Validate intake questionnaire
    const validation = validateAttendeeIntake(intakeSchema, intakeAnswers);
    if (!validation.isValid) {
      setIntakeErrors(validation.errors);
      return;
    }
    setIntakeErrors({});

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await trpc.tickets.joinQueue.mutate({
        eventId,
        name: name.trim(),
        phone: phone.trim() || undefined,
        intakeResponses: validation.formattedResponses.length > 0 ? validation.formattedResponses : undefined,
      });

      // Save local navigation pointer
      saveActiveTicketPointer(eventId, result.ticketId, result.displayToken);

      // Redirect to ticket confirmation page
      router.push(`/ticket/${eventId}/${result.ticketId}`);
    } catch (err: unknown) {
      console.error("Failed to join queue:", err);
      if (err instanceof Error) {
        setError(err.message || "Failed to join the queue. Please try again.");
        // If conflict (already waiting), re-check active ticket so user can navigate directly
        if (err.message.includes("already waiting")) {
          try {
            const active = await trpc.tickets.getMyActiveTicket.query({ eventId });
            if (active) {
              setActiveTicket({
                ticketId: active.ticketId,
                displayToken: active.displayToken,
                status: active.status,
              });
              saveActiveTicketPointer(eventId, active.ticketId, active.displayToken || undefined);
            }
          } catch {
            // Ignore
          }
        }
      } else {
        setError("Failed to join the queue. Please try again.");
      }
      setIsSubmitting(false);
    }
  };

  if (!eventId) return null;

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="flex items-center justify-between mb-8 sm:mb-12">
          <Link
            href={`/events/${eventId}`}
            className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            Back to Event
          </Link>
          <QueueFlowLogo />
        </div>

        <div className="bg-[#131127]/60 backdrop-blur-xl border border-white/10 p-6 sm:p-8 rounded-3xl shadow-2xl">
          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-3">Join the Live Queue</h1>
            <p className="text-slate-400 text-sm sm:text-base">
              Enter your details to secure your place in line. We will notify you when it is your turn.
            </p>
          </div>

          {error && (
            <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-sm text-rose-400">
              {error}
            </div>
          )}

          {checkingActive ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-3" />
              <p className="text-sm text-slate-400">Checking your queue status...</p>
            </div>
          ) : activeTicket ? (
            <div className="space-y-6">
              <div className="p-6 bg-cyan-500/10 border border-cyan-500/20 rounded-2xl flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mb-3 font-mono font-bold text-xl">
                  {activeTicket.displayToken || "Active"}
                </div>
                <h2 className="text-xl font-bold text-white mb-1">You are already in this queue</h2>
                <p className="text-sm text-slate-400 max-w-sm mb-6">
                  You already hold an active ticket with status{" "}
                  <span className="font-semibold text-cyan-300 capitalize">{activeTicket.status.toLowerCase()}</span>.
                  You can only hold one active ticket at a time.
                </p>
                <Link
                  href={`/ticket/${eventId}/${activeTicket.ticketId}`}
                  className="w-full py-4 px-6 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 rounded-xl font-bold text-white transition-all shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
                >
                  <Ticket className="w-5 h-5" />
                  View My Ticket
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="name" className="text-sm font-medium text-slate-300 ml-1">
                  Full Name
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                    <User className="w-5 h-5" />
                  </div>
                  <input
                    id="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Jane Doe"
                    className="w-full bg-[#0B0A1A] border border-white/10 rounded-xl py-3 pl-11 pr-4 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="phone" className="text-sm font-medium text-slate-300 ml-1">
                  Phone Number <span className="text-slate-500 text-xs font-normal">(Optional)</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-500">
                    <Phone className="w-5 h-5" />
                  </div>
                  <input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +1 555 123 4567"
                    className="w-full bg-[#0B0A1A] border border-white/10 rounded-xl py-3 pl-11 pr-4 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all"
                  />
                </div>
              </div>

              <IntakeQuestionnaire
                questions={intakeSchema}
                answers={intakeAnswers}
                errors={intakeErrors}
                onChange={(qId, val) => {
                  setIntakeAnswers((prev) => ({ ...prev, [qId]: val }));
                  setIntakeErrors((prev) => {
                    if (!prev[qId]) return prev;
                    const next = { ...prev };
                    delete next[qId];
                    return next;
                  });
                }}
                disabled={isSubmitting}
              />

              <button
                type="submit"
                disabled={isSubmitting || !name.trim() || Boolean(error)}
                className="w-full py-4 mt-4 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 border-0 rounded-xl text-base font-bold text-white transition-all shadow-lg shadow-cyan-900/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Joining Queue...
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-5 h-5" />
                    Confirm and Join
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
