"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, Loader2, AlertTriangle, CheckCircle2, XCircle, SkipForward, UserX } from "lucide-react";
import Link from "next/link";
import { getFirebaseClient } from "@/lib/firebase/client";
import { doc, onSnapshot } from "firebase/firestore";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { trpc } from "@/lib/trpc/client";
import { onAuthStateChanged } from "firebase/auth";
import { saveActiveTicketPointer, clearActiveTicketPointer } from "@/lib/tickets/storage";

export default function TicketClient() {
  const params = useParams<{ eventId: string; ticketId: string }>();
  const eventId = params?.eventId;
  const ticketId = params?.ticketId;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [ticket, setTicket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    if (!eventId || !ticketId) return;

    const { auth, firestore } = getFirebaseClient();
    let unsubSnapshot: (() => void) | undefined;
    let unsubSession: (() => void) | undefined;

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        return;
      }

      setError(null);

      if (unsubSnapshot) unsubSnapshot();
      if (unsubSession) unsubSession();

      const ticketRef = doc(firestore, `events/${eventId}/tickets/${ticketId}`);

      unsubSnapshot = onSnapshot(
        ticketRef,
        async (snap) => {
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

          setError(null);
          setTicket({ id: snap.id, ...tData });
          setLoading(false);

          // Task 7.6A: Maintain active ticket navigation pointer
          if (["WAITING", "NEXT", "CALLED"].includes(tData.status)) {
            saveActiveTicketPointer(eventId, snap.id, tData.queueData?.displayToken);
          } else if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW"].includes(tData.status)) {
            clearActiveTicketPointer(eventId);
          }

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
        },
        (err) => {
          console.error(err);
          setLoading(false);
        }
      );
    });

    const authTimeout = setTimeout(() => {
      if (!auth.currentUser) {
        setError("Not authenticated.");
        setLoading(false);
      }
    }, 8000);

    return () => {
      clearTimeout(authTimeout);
      unsubscribe();
      if (unsubSnapshot) unsubSnapshot();
      if (unsubSession) unsubSession();
    };
  }, [eventId, ticketId]);

  const handleCancel = async () => {
    if (!eventId || !ticketId) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await trpc.tickets.cancelTicket.mutate({ eventId, ticketId });
      setShowCancelModal(false);
    } catch (err: unknown) {
      console.error("Failed to cancel ticket:", err);
      setCancelError(err instanceof Error ? err.message : "Failed to cancel ticket. Please try again.");
    } finally {
      setCancelling(false);
    }
  };

  if (!eventId || !ticketId) return null;

  const isTerminal = ["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW"].includes(ticket?.status);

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
          <div className="bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl text-center relative overflow-hidden">
            <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase mb-2">
              Your Token
            </h2>
            <div className={`text-6xl sm:text-7xl font-black text-transparent bg-clip-text my-6 ${
              ticket?.status === "CANCELLED" ? "bg-gradient-to-br from-slate-400 to-slate-600 line-through" :
              ticket?.status === "COMPLETED" ? "bg-gradient-to-br from-teal-300 via-emerald-400 to-cyan-500" :
              ticket?.status === "SKIPPED" || ticket?.status === "NO_SHOW" ? "bg-gradient-to-br from-amber-300 via-rose-400 to-slate-500" :
              "bg-gradient-to-br from-cyan-300 via-cyan-400 to-indigo-500"
            }`}>
              {ticket?.queueData?.displayToken || "--"}
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 text-sm font-medium text-slate-300 mb-8">
              <span className={`w-2 h-2 rounded-full ${
                ticket?.status === 'WAITING' ? 'bg-amber-400' :
                ticket?.status === 'NEXT' ? 'bg-cyan-400' :
                ticket?.status === 'CALLED' ? 'bg-emerald-400 animate-pulse' :
                ticket?.status === 'COMPLETED' ? 'bg-teal-400' :
                ticket?.status === 'CANCELLED' ? 'bg-rose-500' :
                ticket?.status === 'SKIPPED' ? 'bg-amber-500' :
                ticket?.status === 'NO_SHOW' ? 'bg-rose-400' :
                'bg-slate-500'
              }`} />
              {ticket?.status}
            </div>

            {/* Status-specific banners */}
            {ticket?.status === "CALLED" && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-6 mb-8 text-emerald-300 flex items-center gap-4 text-left">
                <CheckCircle2 className="w-8 h-8 flex-shrink-0 text-emerald-400" />
                <div>
                  <div className="font-bold text-base text-white">It&apos;s Your Turn!</div>
                  <div className="text-sm text-emerald-300/90">Please proceed directly to the service station now.</div>
                </div>
              </div>
            )}

            {ticket?.status === "COMPLETED" && (
              <div className="bg-teal-500/10 border border-teal-500/20 rounded-2xl p-6 mb-8 text-teal-300 flex items-center gap-4 text-left">
                <CheckCircle2 className="w-8 h-8 flex-shrink-0 text-teal-400" />
                <div>
                  <div className="font-bold text-base text-white">Service Completed</div>
                  <div className="text-sm text-teal-300/90">Thank you for visiting! We hope you had a pleasant experience.</div>
                </div>
              </div>
            )}

            {ticket?.status === "CANCELLED" && (
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-6 mb-8 text-rose-300 flex items-center gap-4 text-left">
                <XCircle className="w-8 h-8 flex-shrink-0 text-rose-400" />
                <div>
                  <div className="font-bold text-base text-white">Ticket Cancelled</div>
                  <div className="text-sm text-rose-300/90">You have left the queue. This ticket is no longer active.</div>
                </div>
              </div>
            )}

            {ticket?.status === "SKIPPED" && (
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-6 mb-8 text-amber-300 flex items-center gap-4 text-left">
                <SkipForward className="w-8 h-8 flex-shrink-0 text-amber-400" />
                <div>
                  <div className="font-bold text-base text-white">Ticket Skipped</div>
                  <div className="text-sm text-amber-300/90">Your ticket was skipped by the host. Please speak with staff if you need assistance.</div>
                </div>
              </div>
            )}

            {ticket?.status === "NO_SHOW" && (
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-6 mb-8 text-rose-300 flex items-center gap-4 text-left">
                <UserX className="w-8 h-8 flex-shrink-0 text-rose-400" />
                <div>
                  <div className="font-bold text-base text-white">Missed Call (No-Show)</div>
                  <div className="text-sm text-rose-300/90">You were called but were not present. This ticket is closed.</div>
                </div>
              </div>
            )}

            {ticket?.status === "WAITING" && peopleAhead !== null && (
              <div className="bg-black/20 border border-white/5 rounded-2xl p-6 mb-8 text-left grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">People Ahead</div>
                  <div className="text-2xl font-bold text-white">{peopleAhead}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Est. Wait</div>
                  <div className="text-2xl font-bold text-white">
                    {peopleAhead > 0 ? `~${peopleAhead * 8}m` : "< 5m"}
                  </div>
                </div>
              </div>
            )}

            {!isTerminal && (
              <p className="text-sm text-slate-400">
                We&apos;ll update this page when it&apos;s your turn. Keep it open or save the link.
              </p>
            )}

            {/* Cancel action button: strictly visible while WAITING */}
            {ticket?.status === "WAITING" && (
              <div className="mt-8 pt-6 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className="text-xs text-rose-400 hover:text-rose-300 font-medium py-2 px-4 rounded-xl hover:bg-rose-500/10 transition-colors"
                >
                  Cancel Ticket
                </button>
              </div>
            )}
          </div>
        )}

        {/* Confirmation Modal */}
        {showCancelModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="bg-[#131127] border border-white/10 rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl text-center">
              <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 flex items-center justify-center mx-auto mb-4 border border-rose-500/20">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white mb-2">Cancel your ticket?</h3>
              <p className="text-sm text-slate-400 mb-6">
                Are you sure you want to leave the queue? You will lose token <span className="font-bold text-slate-200">{ticket?.queueData?.displayToken}</span> and your position in line.
              </p>

              {cancelError && (
                <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400">
                  {cancelError}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  disabled={cancelling}
                  className="flex-1 py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-medium transition-colors disabled:opacity-50"
                >
                  Keep Spot
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg shadow-rose-600/30"
                >
                  {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : "Yes, Cancel"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
