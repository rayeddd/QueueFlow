"use client";

import React, { useEffect, useState, useRef } from "react";
import { useParams } from "next/navigation";
import { getFirebaseClient } from "@/lib/firebase/client";
import { doc, onSnapshot } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { trpc } from "@/lib/trpc/client";
import { saveActiveTicketPointer, clearActiveTicketPointer } from "@/lib/tickets/storage";
import {
  TicketView,
  type TicketData,
  type SessionData,
  type EventSummaryData
} from "@/components/tickets/TicketView";

function playCallingAlertChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5

    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    // Ignore audio permission or context restrictions
  }
}

function triggerCallingVibration() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate([200, 100, 200]);
    } catch {
      // Ignore vibration error
    }
  }
}

export default function TicketClient() {
  const params = useParams<{ eventId: string; ticketId: string }>();
  const eventId = params?.eventId;
  const ticketId = params?.ticketId;

  const [ticket, setTicket] = useState<TicketData | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [event, setEvent] = useState<EventSummaryData | null>(null);
  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const prevStatusRef = useRef<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!eventId || !ticketId) return;

    const { auth, firestore } = getFirebaseClient();
    let unsubTicket: (() => void) | undefined;
    let unsubSession: (() => void) | undefined;

    // 1. Subscribe to Event metadata
    const eventRef = doc(firestore, `events/${eventId}`);
    const unsubEvent = onSnapshot(
      eventRef,
      (eventSnap) => {
        if (eventSnap.exists()) {
          const eData = eventSnap.data();
          setEvent({
            id: eventSnap.id,
            title: eData.title || "",
            hostDisplayName: eData.hostDisplayName || "Event Host",
            category: eData.category || "",
            location: eData.location || null,
            status: eData.status,
            defaultQueueConfig: eData.defaultQueueConfig,
          });
        }
      },
      (err) => {
        console.error("Failed to load event snapshot:", err);
      }
    );

    // 2. Auth listener & Ticket subscription
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (!user) {
        return;
      }

      setError(null);

      if (unsubTicket) unsubTicket();
      if (unsubSession) unsubSession();

      const ticketRef = doc(firestore, `events/${eventId}/tickets/${ticketId}`);

      unsubTicket = onSnapshot(
        ticketRef,
        async (snap) => {
          if (!snap.exists()) {
            setError("Ticket not found.");
            setLoading(false);
            return;
          }

          const tData = snap.data();

          // Authoritative ownership check
          if (tData.attendee?.userId !== user.uid) {
            setError("Not authorized to view this ticket.");
            setLoading(false);
            return;
          }

          setError(null);
          const currentTicket: TicketData = {
            id: snap.id,
            type: tData.type,
            status: tData.status,
            sessionId: tData.sessionId,
            queueData: tData.queueData,
            apptData: tData.apptData,
            attendee: tData.attendee,
            intakeResponses: Array.isArray(tData.intakeResponses) ? tData.intakeResponses : undefined,
            createdAt: tData.createdAt,
            calledAt: tData.calledAt,
            checkedInAt: tData.checkedInAt,
            completedAt: tData.completedAt,
            noShowAt: tData.noShowAt,
            cancelledAt: tData.cancelledAt,
            resolvedAt: tData.resolvedAt,
            rescheduledFromTicketId: tData.rescheduledFromTicketId,
            rescheduledToTicketId: tData.rescheduledToTicketId,
          };
          setTicket(currentTicket);
          setLoading(false);

          // Audio & haptic notification when transitioning to CALLED
          if (prevStatusRef.current && prevStatusRef.current !== "CALLED" && tData.status === "CALLED") {
            playCallingAlertChime();
            triggerCallingVibration();
          }
          prevStatusRef.current = tData.status;

          // Local ticket continuity persistence (Task 7.6A / DEC-02)
          if (["WAITING", "NEXT", "CALLED"].includes(tData.status)) {
            saveActiveTicketPointer(eventId, snap.id, tData.queueData?.displayToken);
          } else if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "RESCHEDULED"].includes(tData.status)) {
            clearActiveTicketPointer(eventId);
          }

          // Initial people ahead fetch if waiting
          if (tData.status === "WAITING") {
            try {
              const res = await trpc.tickets.getWaitPosition.query({ eventId, ticketId });
              setPeopleAhead(res.peopleAhead);
            } catch (err) {
              console.error("Failed to fetch wait position:", err);
            }
          } else if (tData.status === "NEXT") {
            setPeopleAhead(0);
          } else {
            setPeopleAhead(null);
          }

          // 3. Subscribe to Session if sessionId is present and not already subscribed
          if (tData.sessionId && !unsubSession) {
            const sessionRef = doc(firestore, `events/${eventId}/sessions/${tData.sessionId}`);
            unsubSession = onSnapshot(
              sessionRef,
              async (sessionSnap) => {
                if (sessionSnap.exists()) {
                  const sData = sessionSnap.data();
                  setSession({
                    id: sessionSnap.id,
                    status: sData.status,
                    queueState: sData.queueState,
                    effectiveQueueConfig: sData.effectiveQueueConfig,
                  });

                  // Re-query wait position upon session queue state updates
                  if (tData.status === "WAITING") {
                    try {
                      const res = await trpc.tickets.getWaitPosition.query({ eventId, ticketId });
                      setPeopleAhead(res.peopleAhead);
                    } catch (err) {
                      console.error("Failed to refresh wait position:", err);
                    }
                  }
                }
              },
              (sessionErr) => {
                console.error("Session snapshot error:", sessionErr);
              }
            );
          }
        },
        (ticketErr) => {
          console.error("Ticket snapshot error:", ticketErr);
          setError("Unable to connect to live ticket updates.");
          setLoading(false);
        }
      );
    });

    const authTimeout = setTimeout(() => {
      if (!auth.currentUser) {
        setError("Not authenticated. Please refresh or sign in.");
        setLoading(false);
      }
    }, 8000);

    return () => {
      clearTimeout(authTimeout);
      unsubAuth();
      if (unsubTicket) unsubTicket();
      if (unsubSession) unsubSession();
      if (unsubEvent) unsubEvent();
    };
  }, [eventId, ticketId, refreshKey]);

  // Attendee Cancellation Handler
  const handleCancelTicket = async () => {
    if (!eventId || !ticketId) return;
    setCancelling(true);
    setCancelError(null);
    try {
      if (ticket?.type === "APPOINTMENT") {
        await trpc.tickets.cancelAppointment.mutate({ eventId, ticketId });
      } else {
        await trpc.tickets.cancelTicket.mutate({ eventId, ticketId });
      }
      clearActiveTicketPointer(eventId);
    } catch (err: unknown) {
      console.error("Failed to cancel ticket:", err);
      setCancelError(err instanceof Error ? err.message : "Failed to cancel ticket. Please try again.");
      throw err;
    } finally {
      setCancelling(false);
    }
  };

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setRefreshKey((k) => k + 1);
  };

  if (!eventId || !ticketId) return null;

  return (
    <TicketView
      eventId={eventId}
      ticketId={ticketId}
      ticket={ticket}
      session={session}
      event={event}
      peopleAhead={peopleAhead}
      loading={loading}
      error={error}
      cancelling={cancelling}
      cancelError={cancelError}
      onCancelTicket={handleCancelTicket}
      onRetry={handleRetry}
    />
  );
}
