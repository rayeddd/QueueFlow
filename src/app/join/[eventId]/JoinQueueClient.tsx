"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, User, Phone, CheckCircle } from "lucide-react";
import Link from "next/link";
import { getFirebaseClient } from "@/lib/firebase/client";
import { signInAnonymously } from "firebase/auth";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";

export default function JoinQueueClient() {
  const params = useParams<{ eventId: string }>();
  const eventId = params?.eventId;
  const router = useRouter();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Authenticate anonymously on mount if not already logged in
  useEffect(() => {
    async function ensureAuth() {
      try {
        const { auth } = getFirebaseClient();
        if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
        if (typeof window !== "undefined") {
          (window as unknown as { __firebase_auth_ready?: boolean }).__firebase_auth_ready = true;
        }
      } catch (err) {
        console.error("Failed to authenticate anonymously", err);
        setError("Unable to authenticate. Please try again.");
      }
    }
    ensureAuth();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !name.trim()) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await trpc.tickets.joinQueue.mutate({
        eventId,
        name: name.trim(),
        phone: phone.trim() || undefined,
      });

      // Redirect to ticket confirmation page
      router.push(`/ticket/${eventId}/${result.ticketId}`);
    } catch (err: unknown) {
      console.error("Failed to join queue:", err);
      if (err instanceof Error) {
        setError(err.message || "Failed to join the queue. Please try again.");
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

            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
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
        </div>
      </div>
    </div>
  );
}
