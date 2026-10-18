"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getFirebaseClient } from "@/lib/firebase/client";
import { doc, onSnapshot, collection, query, where, orderBy, getDoc } from "firebase/firestore";
import { trpc } from "@/lib/trpc/client";
import { onAuthStateChanged } from "firebase/auth";
import { ChevronLeft, Loader2, Play, Users, CheckCircle2, SkipForward, UserX, X } from "lucide-react";
import Link from "next/link";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";

export default function HostDashboardClient() {
  const params = useParams<{ eventId: string }>();
  const eventId = params?.eventId;

  const [authChecked, setAuthChecked] = useState(false);
  const [isHost, setIsHost] = useState(false);
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [eventData, setEventData] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sessionData, setSessionData] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [waitingTickets, setWaitingTickets] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [calledTickets, setCalledTickets] = useState<any[]>([]);
  
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [callingNext, setCallingNext] = useState(false);
  const [resolvingAction, setResolvingAction] = useState<string | null>(null);
  const [cancellingTicketId, setCancellingTicketId] = useState<string | null>(null);

  useEffect(() => {
    if (!eventId) return;
    const { auth, firestore } = getFirebaseClient();

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setAuthChecked(true);
        setIsHost(false);
        setLoading(false);
        return;
      }

      try {
        const eventRef = doc(firestore, "events", eventId);
        let eventSnap;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            eventSnap = await getDoc(eventRef);
            break;
          } catch (e) {
            if (attempt === 2) throw e;
            await new Promise((r) => setTimeout(r, 2000));
          }
        }
        
        if (!eventSnap || !eventSnap.exists()) {
          setError("Event not found");
          setLoading(false);
          return;
        }

        const data = eventSnap.data();
        if (data.hostUserId !== user.uid) {
          setIsHost(false);
          setLoading(false);
          setAuthChecked(true);
          return;
        }

        setEventData(data);
        setIsHost(true);
        setAuthChecked(true);
        
        // Find session ID
        const tz = data.schedule?.timezone || "UTC";
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());

        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        const sessionId = `${year}-${month}-${day}`;

        // Subscriptions
        const sessionRef = doc(firestore, `events/${eventId}/sessions/${sessionId}`);
        const unsubSession = onSnapshot(sessionRef, (snap) => {
          if (snap.exists()) {
            setSessionData(snap.data());
          } else {
            setSessionData(null);
          }
          setLoading(false);
        });

        const ticketsRef = collection(firestore, `events/${eventId}/tickets`);
        
        // Waiting tickets
        const waitingQuery = query(
          ticketsRef,
          where("sessionId", "==", sessionId),
          where("status", "==", "WAITING"),
          orderBy("queueData.tokenSequence", "asc")
        );
        const unsubWaiting = onSnapshot(waitingQuery, (snap) => {
          setWaitingTickets(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        });

        // Called tickets (for recently called/current ticket)
        const calledQuery = query(
          ticketsRef,
          where("sessionId", "==", sessionId),
          where("status", "==", "CALLED"),
          orderBy("calledAt", "desc")
        );
        const unsubCalled = onSnapshot(calledQuery, (snap) => {
          setCalledTickets(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        });

        return () => {
          unsubSession();
          unsubWaiting();
          unsubCalled();
        };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (err: any) {
        console.error(err);
        setError("Failed to initialize dashboard.");
        setLoading(false);
      }
    });

    return () => unsubscribeAuth();
  }, [eventId]);

  const handleCallNext = async () => {
    if (!eventId || callingNext) return;
    setCallingNext(true);
    setError(null);
    try {
      await trpc.tickets.callNext.mutate({ eventId });
    } catch (err: unknown) {
      console.error(err);
      if (err instanceof Error) {
        setError(err.message || "Failed to call next ticket.");
      } else {
        setError("Failed to call next ticket.");
      }
    } finally {
      setCallingNext(false);
    }
  };

  const handleComplete = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("complete");
    setError(null);
    try {
      await trpc.tickets.completeTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to complete ticket.");
    } finally {
      setResolvingAction(null);
    }
  };

  const handleSkip = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("skip");
    setError(null);
    try {
      await trpc.tickets.skipTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to skip ticket.");
    } finally {
      setResolvingAction(null);
    }
  };

  const handleNoShow = async (ticketId: string) => {
    if (!eventId || resolvingAction) return;
    setResolvingAction("noshow");
    setError(null);
    try {
      await trpc.tickets.markNoShowTicket.mutate({ eventId, ticketId });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to mark ticket as no-show.");
    } finally {
      setResolvingAction(null);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleCancelWaitingTicket = async (ticket: any) => {
    if (!eventId || cancellingTicketId) return;
    const confirmed = window.confirm(`Cancel waiting ticket ${ticket.queueData?.displayToken || ""} (${ticket.attendee?.name || "Attendee"})?`);
    if (!confirmed) return;
    setCancellingTicketId(ticket.id);
    setError(null);
    try {
      await trpc.tickets.cancelTicket.mutate({ eventId, ticketId: ticket.id });
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to cancel ticket.");
    } finally {
      setCancellingTicketId(null);
    }
  };

  if (loading || !authChecked) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400">
        <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
        Loading Dashboard...
      </div>
    );
  }

  if (!isHost) {
    return (
      <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400 px-6">
        <div className="bg-[#131127] border border-rose-500/20 p-8 rounded-3xl text-center shadow-2xl max-w-md w-full">
          <p className="text-rose-400 font-medium mb-4">You are not authorized to view this dashboard.</p>
          <Link href="/events" className="px-6 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm text-slate-300 transition-colors inline-block">
            Return to Events
          </Link>
        </div>
      </div>
    );
  }

  const currentServingSequence = sessionData?.queueState?.currentlyServingSequence || 0;
  // If currentlyServingSequence is 0, station is vacant. Otherwise find the matching CALLED ticket.
  const currentTicket = currentServingSequence > 0
    ? calledTickets.find(t => t.queueData?.tokenSequence === currentServingSequence)
    : null;

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 font-sans selection:bg-cyan-500/30 pb-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center justify-between mb-8">
          <Link href={`/events/${eventId}`} className="flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition-colors group">
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            Back to Event
          </Link>
          <QueueFlowLogo />
        </div>

        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">{eventData?.title}</h1>
          <div className="flex items-center gap-3 text-sm">
            <span className={`px-2 py-1 rounded-md font-medium ${sessionData?.status === 'ACTIVE' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
              Session {sessionData?.status || 'INACTIVE'}
            </span>
            <span className="text-slate-500">•</span>
            <span className="text-slate-400">{sessionData?.date || "No session date"}</span>
          </div>
        </div>

        {error && (
          <div className="mb-8 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          <div className="lg:col-span-2 space-y-8">
            {/* Current Ticket Panel */}
            <div className="bg-[#131127]/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 blur-3xl rounded-full -translate-y-1/2 translate-x-1/3" />
              
              <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase mb-6 flex items-center gap-2">
                <Play className="w-4 h-4 text-cyan-400" /> Currently Serving
              </h2>
              
              {currentTicket ? (
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                    <div>
                      <div className="text-7xl font-black text-transparent bg-clip-text bg-gradient-to-br from-cyan-300 via-cyan-400 to-indigo-500 mb-2">
                        {currentTicket.queueData?.displayToken}
                      </div>
                      <div className="text-xl font-medium text-slate-300">
                        {currentTicket.attendee?.name}
                      </div>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-6 min-w-[200px]">
                      <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Status</div>
                      <div className="text-lg text-emerald-400 font-medium mb-4">Called</div>
                      <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Wait Time</div>
                      <div className="text-slate-300">
                        {currentTicket.calledAt && currentTicket.createdAt
                          ? Math.round((currentTicket.calledAt.seconds - currentTicket.createdAt.seconds) / 60) + " mins"
                          : "--"}
                      </div>
                    </div>
                  </div>

                  {/* Resolution action buttons for Currently Serving ticket */}
                  <div className="mt-6 pt-6 border-t border-white/10 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => handleComplete(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[130px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-lg shadow-emerald-500/20"
                    >
                      {resolvingAction === "complete" ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSkip(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[110px] py-3 px-4 bg-white/5 hover:bg-white/10 text-amber-400 border border-amber-500/20 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {resolvingAction === "skip" ? <Loader2 className="w-4 h-4 animate-spin" /> : <SkipForward className="w-4 h-4" />}
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNoShow(currentTicket.id)}
                      disabled={!!resolvingAction}
                      className="flex-1 min-w-[110px] py-3 px-4 bg-white/5 hover:bg-white/10 text-rose-400 border border-rose-500/20 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {resolvingAction === "noshow" ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />}
                      No-Show
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 text-slate-500 text-sm">
                  {calledTickets.length > 0 ? "No ticket currently being served. Ready to call next." : "No tickets have been called yet today."}
                </div>
              )}
            </div>

            {/* Waiting Queue List */}
            <div className="bg-[#131127]/50 border border-white/5 rounded-3xl p-6 sm:p-8">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase flex items-center gap-2">
                  <Users className="w-4 h-4" /> Up Next
                </h2>
                <div className="text-sm text-cyan-400 font-medium">
                  {waitingTickets.length} waiting
                </div>
              </div>

              <div className="space-y-3">
                {waitingTickets.length > 0 ? waitingTickets.map((ticket, idx) => (
                  <div key={ticket.id} className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-lg bg-indigo-500/20 text-indigo-300 flex items-center justify-center font-bold text-lg border border-indigo-500/30">
                        {ticket.queueData?.displayToken}
                      </div>
                      <div>
                        <div className="font-medium text-slate-200">{ticket.attendee?.name}</div>
                        <div className="text-xs text-slate-500">Pos #{idx + 1}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-xs font-medium px-2 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        WAITING
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCancelWaitingTicket(ticket)}
                        disabled={cancellingTicketId === ticket.id}
                        title="Cancel ticket"
                        className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors disabled:opacity-50"
                      >
                        {cancellingTicketId === ticket.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )) : (
                  <div className="text-center py-8 text-slate-500 text-sm">
                    The queue is currently empty.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* Action Panel */}
            <div className="bg-gradient-to-b from-indigo-500/10 to-transparent border border-indigo-500/20 rounded-3xl p-6 sticky top-8">
              <h3 className="text-sm font-bold text-slate-300 mb-6">Queue Controls</h3>
              
              <div className="grid grid-cols-2 gap-4 mb-8">
                <div className="bg-black/20 rounded-xl p-4 border border-white/5">
                  <div className="text-xs text-slate-500 mb-1">Waiting</div>
                  <div className="text-2xl font-bold text-white">{sessionData?.queueState?.activeWaitingCount || 0}</div>
                </div>
                <div className="bg-black/20 rounded-xl p-4 border border-white/5">
                  <div className="text-xs text-slate-500 mb-1">Called</div>
                  <div className="text-2xl font-bold text-white">{calledTickets.length}</div>
                </div>
              </div>

              <button
                onClick={handleCallNext}
                disabled={callingNext || waitingTickets.length === 0 || sessionData?.status !== 'ACTIVE'}
                className="w-full py-4 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 disabled:hover:bg-cyan-500 text-black font-bold rounded-xl transition-colors flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(6,182,212,0.3)] disabled:shadow-none"
              >
                {callingNext ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    Call Next Ticket
                  </>
                )}
              </button>
              
              {waitingTickets.length === 0 && sessionData?.status === 'ACTIVE' && (
                <p className="text-xs text-center text-slate-500 mt-4">Queue is empty</p>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
