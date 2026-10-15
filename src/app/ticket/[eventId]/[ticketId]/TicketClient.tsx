"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { getFirebaseClient } from "@/lib/firebase/client";
import { doc, onSnapshot } from "firebase/firestore";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { trpc } from "@/lib/trpc/client";
import { onAuthStateChanged } from "firebase/auth";

export default function TicketClient() {
  const params = useParams<{ eventId: string; ticketId: string }>();
  const eventId = params?.eventId;
  const ticketId = params?.ticketId;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [ticket, setTicket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);

  useEffect(() => {
    if (!eventId || !ticketId) return;

    const { auth, firestore } = getFirebaseClient();

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setError("Not authenticated.");
        setLoading(false);
        return;
      }

      const ticketRef = doc(firestore, `events/${eventId}/tickets/${ticketId}`);
      let unsubSession: (() => void) | undefined;

      const unsubTicket = onSnapshot(ticketRef, async (snap) => {
        if (!snap.exists()) {
          setError("Ticket not found.");
          setLoading(false);
          return;
        }

        const tData = snap.data();
        if (tData.attendee?.userId !== user.uid) {
          setError("Not authorized to view this ticket.");
          setLoading(false);
          return;
        }

        setTicket({ id: snap.id, ...tData });
        setLoading(false);

        // If ticket has a sessionId, subscribe to the session
        if (tData.sessionId && !unsubSession) {
          const sessionRef = doc(firestore, `events/${eventId}/sessions/${tData.sessionId}`);
          unsubSession = onSnapshot(sessionRef, async (sessionSnap) => {
            if (sessionSnap.exists()) {
              // Only compute people ahead if ticket is still waiting
              if (tData.status === "WAITING") {
                try {
                  const result = await trpc.tickets.getWaitPosition.query({ eventId, ticketId });
                  setPeopleAhead(result.peopleAhead);
                } catch (err) {
                  console.error("Failed to get people ahead count", err);
                }
              }
            }
          });
        }
      }, (err) => {
        console.error(err);
        setError("Failed to listen to ticket updates.");
        setLoading(false);
      });

      return () => {
        unsubTicket();
        if (unsubSession) unsubSession();
      };
    });

    return () => unsubscribe();
  }, [eventId, ticketId]);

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
              onClick={() => window.location.reload()}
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
              {ticket?.queueData?.displayToken || "--"}
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 text-sm font-medium text-slate-300 mb-8">
              <span className={`w-2 h-2 rounded-full ${
                ticket?.status === 'WAITING' ? 'bg-amber-400' :
                ticket?.status === 'NEXT' ? 'bg-cyan-400' :
                ticket?.status === 'CALLED' ? 'bg-emerald-400' :
                'bg-slate-500'
              }`} />
              {ticket?.status}
            </div>

            {ticket?.status === "WAITING" && peopleAhead !== null && (
              <div className="bg-black/20 border border-white/5 rounded-2xl p-6 mb-8 text-left grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">People Ahead</div>
                  <div className="text-2xl font-bold text-white">{peopleAhead}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Est. Wait</div>
                  <div className="text-2xl font-bold text-white">
                    {/* Tier 1 fallback estimation based on 8 mins per ticket */}
                    {peopleAhead > 0 ? `~${peopleAhead * 8}m` : "< 5m"}
                  </div>
                </div>
              </div>
            )}

            <p className="text-sm text-slate-400">
              We&apos;ll update this page when it&apos;s your turn. Keep it open or save the link.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
