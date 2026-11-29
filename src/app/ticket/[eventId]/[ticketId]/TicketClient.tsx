"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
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
import type { ServiceTelemetryData } from "../../../../../ml/features";
import {
  playGettingCloserChime,
  playNextInLineChime,
  playCalledChime,
  triggerGettingCloserVibration,
  triggerNextVibration,
  triggerCalledVibration,
  startTitleFlashing,
  stopTitleFlashing,
  isAudioAlertsEnabled,
  setAudioAlertsEnabled,
  isVibrationAlertsEnabled,
  setVibrationAlertsEnabled,
  unlockAudioContext,
  resolveProximityTier,
  hasProximityAlertBeenTriggered,
  markProximityAlertTriggered,
  isProximityAlertDismissed,
  dismissProximityAlert,
  isAlertDismissedByAttendee,
  dismissAlertForAttendee,
  clearAlertStateForTicket,
  type ProximityAlertType,
} from "@/lib/tickets/alerts";

export default function TicketClient() {
  const params = useParams<{ eventId: string; ticketId: string }>();
  const eventId = params?.eventId;
  const ticketId = params?.ticketId;

  const [ticket, setTicket] = useState<TicketData | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [event, setEvent] = useState<EventSummaryData | null>(null);
  const [peopleAhead, setPeopleAhead] = useState<number | null>(null);
  const [serviceTelemetry, setServiceTelemetry] = useState<ServiceTelemetryData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const isInitialEvaluationRef = useRef<boolean>(true);
  const prevStatusRef = useRef<string | null>(null);
  const highestAlertedTierRef = useRef<number>(0);
  const stopTitleAlertRef = useRef<(() => void) | null>(null);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isAudioAlertsEnabled());
  const [vibrationEnabled, setVibrationEnabled] = useState<boolean>(() => isVibrationAlertsEnabled());
  const [activeAlertType, setActiveAlertType] = useState<ProximityAlertType>("NONE");
  const [isAlertDismissed, setIsAlertDismissed] = useState<boolean>(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const evaluateAlerts = useCallback(
    (
      currentPeopleAhead: number | null,
      currentStatus: string | undefined,
      displayToken?: string
    ) => {
      if (!currentStatus) return;

      // Terminal statuses clean up alerts immediately
      if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "RESCHEDULED"].includes(currentStatus)) {
        stopTitleAlertRef.current?.();
        stopTitleAlertRef.current = null;
        setActiveAlertType("NONE");
        setIsAlertDismissed(false);
        clearAlertStateForTicket(ticketId);
        highestAlertedTierRef.current = 0;
        prevStatusRef.current = currentStatus;
        return;
      }

      const { tier, alertType } = resolveProximityTier(currentPeopleAhead, currentStatus);

      if (isInitialEvaluationRef.current) {
        isInitialEvaluationRef.current = false;
        highestAlertedTierRef.current = tier;
        prevStatusRef.current = currentStatus;
        if (tier > 0) {
          setActiveAlertType(alertType);
          setIsAlertDismissed(
            isProximityAlertDismissed(ticketId, alertType) ||
            isAlertDismissedByAttendee(ticketId, alertType as "NEXT" | "CALLED")
          );
        }
        return; // Initial snapshot suppresses audible & haptic alerts
      }

      // Meaningful progression check: current tier is strictly higher than previously alerted tier
      if (tier > highestAlertedTierRef.current) {
        highestAlertedTierRef.current = tier;
        setActiveAlertType(alertType);
        setIsAlertDismissed(false);

        if (!hasProximityAlertBeenTriggered(ticketId, tier)) {
          markProximityAlertTriggered(ticketId, tier);

          if (tier === 1) {
            playGettingCloserChime();
            triggerGettingCloserVibration();
            stopTitleAlertRef.current?.();
            stopTitleAlertRef.current = startTitleFlashing("CLOSER", displayToken);
          } else if (tier === 2) {
            playNextInLineChime();
            triggerNextVibration();
            stopTitleAlertRef.current?.();
            stopTitleAlertRef.current = startTitleFlashing("NEXT", displayToken);
          } else if (tier === 3) {
            playCalledChime();
            triggerCalledVibration();
            stopTitleAlertRef.current?.();
            stopTitleAlertRef.current = startTitleFlashing("CALLED", displayToken);
          }
        }
      } else if (currentStatus === "CALLED" && prevStatusRef.current !== "CALLED") {
        // Direct host call action must always trigger Level 3
        highestAlertedTierRef.current = 3;
        setActiveAlertType("CALLED");
        setIsAlertDismissed(false);

        if (!hasProximityAlertBeenTriggered(ticketId, 3)) {
          markProximityAlertTriggered(ticketId, 3);
          playCalledChime();
          triggerCalledVibration();
          stopTitleAlertRef.current?.();
          stopTitleAlertRef.current = startTitleFlashing("CALLED", displayToken);
        }
      }

      prevStatusRef.current = currentStatus;
    },
    [ticketId]
  );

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
            schedule: eData.schedule?.timezone ? { timezone: eData.schedule.timezone } : undefined,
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

          // Local ticket continuity persistence (Task 7.6A / DEC-02)
          if (["WAITING", "NEXT", "CALLED"].includes(tData.status)) {
            saveActiveTicketPointer(eventId, snap.id, tData.queueData?.displayToken);
          } else if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "RESCHEDULED"].includes(tData.status)) {
            clearActiveTicketPointer(eventId);
          }

          // Fetch wait position & anonymized telemetry non-fatally and evaluate proximity alerts
          let currentPeopleAhead: number | null = null;
          if (tData.status === "WAITING") {
            const [posResult, telResult] = await Promise.allSettled([
              trpc.tickets.getWaitPosition.query({ eventId, ticketId }),
              trpc.tickets.getServiceTelemetry.query({ eventId, ticketId }),
            ]);
            if (posResult.status === "fulfilled") {
              currentPeopleAhead = posResult.value.peopleAhead;
              setPeopleAhead(posResult.value.peopleAhead);
            } else {
              console.error("Failed to fetch wait position:", posResult.reason);
            }
            if (telResult.status === "fulfilled") {
              setServiceTelemetry(telResult.value.telemetry);
            }
          } else if (tData.status === "NEXT") {
            currentPeopleAhead = 0;
            setPeopleAhead(0);
          } else {
            setPeopleAhead(null);
          }

          evaluateAlerts(currentPeopleAhead, tData.status, tData.queueData?.displayToken);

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

                  // Re-query wait position & anonymized telemetry upon session queue state updates
                  if (tData.status === "WAITING") {
                    const [posResult, telResult] = await Promise.allSettled([
                      trpc.tickets.getWaitPosition.query({ eventId, ticketId }),
                      trpc.tickets.getServiceTelemetry.query({ eventId, ticketId }),
                    ]);
                    if (posResult.status === "fulfilled") {
                      setPeopleAhead(posResult.value.peopleAhead);
                      evaluateAlerts(posResult.value.peopleAhead, tData.status, tData.queueData?.displayToken);
                    } else {
                      console.error("Failed to refresh wait position:", posResult.reason);
                    }
                    if (telResult.status === "fulfilled") {
                      setServiceTelemetry(telResult.value.telemetry);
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
      stopTitleAlertRef.current?.();
      stopTitleAlertRef.current = null;
      stopTitleFlashing();
    };
  }, [eventId, ticketId, refreshKey, evaluateAlerts]);

  // Audio, Vibration & Dismissal Alert Handlers (Tasks 10.1 & 10.2)
  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setAudioAlertsEnabled(next);
    if (next) {
      unlockAudioContext();
    }
  };

  const handleToggleVibration = () => {
    const next = !vibrationEnabled;
    setVibrationEnabled(next);
    setVibrationAlertsEnabled(next);
  };

  const handleDismissAlert = () => {
    setIsAlertDismissed(true);
    stopTitleAlertRef.current?.();
    stopTitleAlertRef.current = null;
    stopTitleFlashing();
    if (activeAlertType !== "NONE") {
      dismissProximityAlert(ticketId, activeAlertType);
    }
    if (ticket?.status === "NEXT" || ticket?.status === "CALLED") {
      dismissAlertForAttendee(ticketId, ticket.status);
    }
  };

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
      serviceTelemetry={serviceTelemetry}
      loading={loading}
      error={error}
      cancelling={cancelling}
      cancelError={cancelError}
      onCancelTicket={handleCancelTicket}
      onRetry={handleRetry}
      soundEnabled={soundEnabled}
      onToggleSound={handleToggleSound}
      vibrationEnabled={vibrationEnabled}
      onToggleVibration={handleToggleVibration}
      onDismissAlert={handleDismissAlert}
      isAlertDismissed={isAlertDismissed}
      activeAlertType={activeAlertType}
    />
  );
}
