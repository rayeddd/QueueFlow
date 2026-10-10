"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { onAuthStateChanged } from "firebase/auth";

export default function TicketClient() {
  const params = useParams<{ eventId: string; ticketId: string }>();
  const eventId = params?.eventId;
  const ticketId = params?.ticketId;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [ticket, setTicket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTicket = useCallback(async () => {
    if (!eventId || !ticketId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await trpc.tickets.getTicket.query({ eventId, ticketId });
      setTicket(data);
    } catch (err: unknown) {
      console.error(err);
      if (err instanceof Error) {
        setError(err.message || "Failed to load ticket details");
      } else {
        setError("Failed to load ticket details");
      }
    } finally {
      setLoading(false);
    }
  }, [eventId, ticketId]);

  useEffect(() => {
    if (!eventId || !ticketId) return;

    const { auth } = getFirebaseClient();

    // Wait for auth to be ready
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        fetchTicket();
      } else {
        setError("Not authenticated.");
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [eventId, ticketId, fetchTicket]);

  if (!eventId || !ticketId) return null;

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30">
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="flex items-center justify-between mb-8 sm:mb-12">
          <Link
            href={`/events/${eventId}`}
            className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            Event Details
          </Link>
          <QueueFlowLogo />
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <Loader2 className="w-8 h-8 text-cyan-500 animate-spin" />
            <p className="text-slate-400 text-sm">Loading ticket...</p>
          </div>
        ) : error ? (
          <div className="bg-[#131127] border border-rose-500/20 p-8 rounded-3xl text-center shadow-2xl">
            <p className="text-rose-400 font-medium mb-4">{error}</p>
            <button
              onClick={fetchTicket}
              className="px-6 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm text-slate-300 transition-colors"
            >
              Try Again
            </button>
          </div>
        ) : (
          <div className="bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl text-center">
            <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase mb-2">
              Your Token
            </h2>
            <div className="text-6xl sm:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-br from-cyan-300 via-cyan-400 to-indigo-500 my-6">
              {ticket.queueData?.displayToken || "--"}
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 text-sm font-medium text-slate-300 mb-8">
              <span className={`w-2 h-2 rounded-full ${
                ticket.status === 'WAITING' ? 'bg-amber-400' :
                ticket.status === 'NEXT' ? 'bg-cyan-400' :
                ticket.status === 'CALLED' ? 'bg-emerald-400' :
                'bg-slate-500'
              }`} />
              {ticket.status}
            </div>

            <p className="text-sm text-slate-400 mb-8">
              We&apos;ll update this page when it&apos;s your turn. Keep it open or save the link.
            </p>

            <button
              onClick={fetchTicket}
              className="w-full py-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-sm font-medium text-slate-300 transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh Status
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
