import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TicketView, type TicketData, type SessionData, type EventSummaryData } from "@/components/tickets/TicketView";
import { 
  saveActiveTicketPointer, 
  getActiveTicketPointer, 
  clearActiveTicketPointer,
  getLatestActiveTicketPointer 
} from "@/lib/tickets/storage";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../helpers/fake-firestore";

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: vi.fn(),
}));
import { getFirebaseAdmin } from "@/lib/firebase/admin";

// In-memory mock localStorage for storage tests
class MockLocalStorage {
  private store: Record<string, string> = {};

  get length(): number {
    return Object.keys(this.store).length;
  }

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }

  key(index: number): string | null {
    const keys = Object.keys(this.store);
    return keys[index] ?? null;
  }
}

describe("Attendee Live Queue & Ticket Detail Experience (Phase 7.7)", () => {
  const baseEvent: EventSummaryData = {
    id: "evt-health",
    title: "Campus Health Clinic",
    hostDisplayName: "Nurse Taylor",
    category: "CLINIC",
    location: {
      placeName: "Student Health Center, Rm 102",
      address: "123 Campus Way",
    },
    status: "ACTIVE",
    defaultQueueConfig: {
      tokenPrefix: "A",
      defaultServiceTimeMins: 8,
    },
  };

  const baseSession: SessionData = {
    id: "2026-10-21",
    status: "ACTIVE",
    queueState: {
      nextSequence: 15,
      currentlyServingSequence: 9,
      activeWaitingCount: 5,
    },
    effectiveQueueConfig: {
      tokenPrefix: "A",
      startingSequence: 1,
      defaultServiceTimeMins: 8,
    },
  };

  const createTicket = (status: TicketData["status"]): TicketData => ({
    id: "tkt-001",
    type: "LIVE_QUEUE",
    status,
    sessionId: "2026-10-21",
    queueData: {
      tokenSequence: 12,
      displayToken: "A12",
    },
    attendee: {
      userId: "user-123",
      name: "Alex",
    },
    createdAt: new Date("2026-10-21T09:00:00Z").toISOString(),
    calledAt: status === "CALLED" ? new Date("2026-10-21T09:30:00Z").toISOString() : null,
    resolvedAt: ["COMPLETED", "SKIPPED", "NO_SHOW", "CANCELLED"].includes(status)
      ? new Date("2026-10-21T09:40:00Z").toISOString()
      : null,
  });

  // 1. WAITING rendering
  it("renders WAITING status with token, people ahead, and cancel button", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={3}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Waiting in Queue");
    expect(html).toContain("Cancel Ticket &amp; Leave Queue");
    expect(html).toContain("Ahead");
    expect(html).toContain("3");
    expect(html).toContain("Campus Health Clinic");
  });

  // 2. NEXT rendering
  it("renders NEXT status with prominent alert and zero/imminent wait", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("NEXT")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={0}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("You&#x27;re Next");
    expect(html).toContain("You&#x27;re Next in Line");
    expect(html).toContain("Please be ready near the service point");
    expect(html).toContain("Imminent");
    // Cancel button should not be exposed to NEXT per authoritative rule
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 3. CALLED rendering
  it("renders CALLED status with urgent action banner and no cancel action", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("CALLED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Being Called Now");
    expect(html).toContain("IT&#x27;S YOUR TURN!");
    expect(html).toContain("Please proceed immediately to the service counter");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 4. COMPLETED rendering
  it("renders COMPLETED status with completion message and no cancel action", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("COMPLETED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Service Complete");
    expect(html).toContain("Thank you for visiting!");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 5. SKIPPED rendering
  it("renders SKIPPED status explaining the pass-over", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("SKIPPED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Ticket Skipped");
    expect(html).toContain("Your ticket was skipped by the host");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 6. NO_SHOW rendering
  it("renders NO_SHOW status explaining the missed call", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("NO_SHOW")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Missed Call (No-Show)");
    expect(html).toContain("You were called for service but were not present");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 7. CANCELLED rendering
  it("renders CANCELLED status showing ticket is no longer active", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("CANCELLED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A12");
    expect(html).toContain("Ticket Cancelled");
    expect(html).toContain("You left this queue. This ticket is no longer active");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 8. People-ahead + active service calculation (R3-B policy)
  it("renders estimated wait incorporating people ahead and active CALLED ticket, or exact baseline when vacant", () => {
    // baseSession has currentlyServingSequence: 9 (active CALLED ticket), so 4 * 8 = 32 + [2, 8] -> ~34–40 min
    const htmlWithActive = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={4}
        loading={false}
        error={null}
      />
    );
    expect(htmlWithActive).toContain("~34–40 min");
    expect(htmlWithActive).toContain("Configured estimate");

    // When station is vacant (currentlyServingSequence: 0), wait reflects strictly 4 * 8 = ~32 min
    const htmlVacant = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={{ ...baseSession, queueState: { ...baseSession.queueState, currentlyServingSequence: 0 } }}
        event={baseEvent}
        peopleAhead={4}
        loading={false}
        error={null}
      />
    );
    expect(htmlVacant).toContain("~32 min");
  });

  // 8b. Tier 2 Data-adjusted & Tier 3 ML-assisted transitions on TicketView
  it("renders Data-adjusted (5-19 obs) and ML-assisted (override/validated) wait labels cleanly", () => {
    const samples = Array.from({ length: 8 }, () => ({ d: 4, q: 2, t: 0.4, w: 0.5 }));
    const dataAdjustedHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={{ ...baseSession, queueState: { ...baseSession.queueState, currentlyServingSequence: 0 } }}
        event={baseEvent}
        peopleAhead={4}
        serviceTelemetry={{
          completedCount: 8,
          validObservationCount: 8,
          totalValidServiceMins: 32,
          rollingAvgServiceMins: 4,
          recentSamples: samples,
        }}
        loading={false}
        error={null}
      />
    );
    expect(dataAdjustedHtml).toContain("Data-adjusted estimate");
    expect(dataAdjustedHtml).toMatch(/~\d+–\d+ min/);

    const mlHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={4}
        waitPredictionOverride={{
          status: "ESTIMATED",
          source: "ML_ASSISTED",
          sourceLabel: "ML-assisted estimate",
          displayText: "~18–24 min",
          rangeMins: { min: 18, max: 24, point: 21 },
          perPersonServiceMins: 4.5,
          sampleCount: 24,
          modelValidated: true,
          activeServiceIncluded: true,
        }}
        loading={false}
        error={null}
      />
    );
    expect(mlHtml).toContain("~18–24 min");
    expect(mlHtml).toContain("ML-assisted estimate");

    // Conditional elapsed-time active-service awareness shrinks remaining wait when elapsed is near median
    const tenSampleHistory = Array.from({ length: 10 }, () => ({ d: 10, q: 3, t: 0.4, w: 0.5, v: 2 }));
    const newlyCalledHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={{
          ...baseSession,
          queueState: { ...baseSession.queueState, currentlyServingSequence: 9, activeWaitingCount: 5, activeServiceStartedAtMs: Date.now() - 10_000 },
        }}
        event={baseEvent}
        peopleAhead={1}
        serviceTelemetry={{
          schemaVersion: 2,
          completedCount: 10,
          validObservationCount: 10,
          totalValidServiceMins: 100,
          rollingAvgServiceMins: 10,
          recentSamples: tenSampleHistory,
        }}
        loading={false}
        error={null}
      />
    );
    const elapsedNearMedianHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={{
          ...baseSession,
          queueState: { ...baseSession.queueState, currentlyServingSequence: 9, activeWaitingCount: 5, activeServiceStartedAtMs: Date.now() - 8 * 60_000 },
        }}
        event={baseEvent}
        peopleAhead={1}
        serviceTelemetry={{
          schemaVersion: 2,
          completedCount: 10,
          validObservationCount: 10,
          totalValidServiceMins: 100,
          rollingAvgServiceMins: 10,
          recentSamples: tenSampleHistory,
        }}
        loading={false}
        error={null}
      />
    );
    expect(newlyCalledHtml).toContain("Data-adjusted estimate");
    expect(elapsedNearMedianHtml).toContain("Data-adjusted estimate");
    expect(newlyCalledHtml).not.toEqual(elapsedNearMedianHtml);
  });

  // 9. Currently-serving display
  it("displays currently serving token when sequence is > 0", () => {
    const sessionWithServing: SessionData = {
      ...baseSession,
      queueState: {
        ...baseSession.queueState,
        currentlyServingSequence: 9,
      },
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={sessionWithServing}
        event={baseEvent}
        peopleAhead={2}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("A9");
    expect(html).toContain("Station busy");
  });

  // 10. No-currently-serving state
  it("displays Standby / Station Ready when currentlyServingSequence is 0", () => {
    const sessionVacant: SessionData = {
      ...baseSession,
      queueState: {
        ...baseSession.queueState,
        currentlyServingSequence: 0,
      },
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={sessionVacant}
        event={baseEvent}
        peopleAhead={2}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("Standby");
    expect(html).toContain("Station ready");
    expect(html).not.toContain(">A0<");
  });

  // 11. Attendee cancellation visibility
  it("exposes attendee cancellation exclusively in WAITING state", () => {
    const waitingHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={1}
        loading={false}
        error={null}
      />
    );
    expect(waitingHtml).toContain("Cancel Ticket &amp; Leave Queue");

    const calledHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("CALLED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );
    expect(calledHtml).not.toContain("Cancel Ticket &amp; Leave Queue");
  });

  // 12. Terminal states cannot be cancelled
  it("never presents cancel action for terminal states", () => {
    for (const termStatus of ["COMPLETED", "SKIPPED", "NO_SHOW", "CANCELLED"] as const) {
      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-health"
          ticketId="tkt-001"
          ticket={createTicket(termStatus)}
          session={baseSession}
          event={baseEvent}
          peopleAhead={null}
          loading={false}
          error={null}
        />
      );
      expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
    }
  });

  // 12b. Completed-ticket "Rate your visit" journey CTA (Stage B)
  it("shows 'Rate your visit' link to /events/{eventId}#ratings only for COMPLETED tickets", () => {
    const completedQueueHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-completed-q"
        ticket={createTicket("COMPLETED")}
        session={baseSession}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );
    expect(completedQueueHtml).toContain('data-testid="rate-your-visit-link"');
    expect(completedQueueHtml).toContain('href="/events/evt-health#ratings"');
    expect(completedQueueHtml).toContain("Rate your visit");

    const completedApptTicket: TicketData = {
      id: "apt-completed-1",
      type: "APPOINTMENT",
      status: "COMPLETED",
      apptData: {
        slotId: "2026-10-21_10:00",
        startTime: "10:00",
        endTime: "10:30",
        displayTime: "10:00 AM - 10:30 AM",
        date: "2026-10-21",
        timezone: "UTC",
      },
      attendee: { userId: "user-123", name: "Alex" },
      createdAt: new Date("2026-10-21T09:00:00Z").toISOString(),
    };

    const completedApptHtml = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="apt-completed-1"
        ticket={completedApptTicket}
        session={null}
        event={null}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );
    expect(completedApptHtml).toContain('data-testid="rate-your-visit-link"');
    expect(completedApptHtml).toContain('href="/events/evt-health#ratings"');
    expect(completedApptHtml).toContain("Rate your visit");

    for (const nonCompleted of [
      "WAITING",
      "NEXT",
      "CALLED",
      "SKIPPED",
      "NO_SHOW",
      "CANCELLED",
    ] as const) {
      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-health"
          ticketId="tkt-non-completed"
          ticket={createTicket(nonCompleted)}
          session={baseSession}
          event={baseEvent}
          peopleAhead={nonCompleted === "WAITING" ? 1 : null}
          loading={false}
          error={null}
        />
      );
      expect(html).not.toContain('data-testid="rate-your-visit-link"');
      expect(html).not.toContain("Rate your visit");
      if (nonCompleted === "WAITING") {
        expect(html).toContain("Cancel Ticket &amp; Leave Queue");
      }
    }

    for (const apptStatus of ["BOOKED", "CHECKED_IN", "CANCELLED", "NO_SHOW", "RESCHEDULED"] as const) {
      const apptHtml = renderToStaticMarkup(
        <TicketView
          eventId="evt-health"
          ticketId={`apt-${apptStatus}`}
          ticket={{ ...completedApptTicket, id: `apt-${apptStatus}`, status: apptStatus }}
          session={null}
          event={baseEvent}
          peopleAhead={null}
          loading={false}
          error={null}
        />
      );
      expect(apptHtml).not.toContain('data-testid="rate-your-visit-link"');
      if (apptStatus === "BOOKED") {
        expect(apptHtml).toContain("Reschedule Appointment");
        expect(apptHtml).toContain("Cancel Reservation");
      }
    }
  });

  // 13. Active-ticket pointer behavior
  describe("Active Ticket Pointer Persistence", () => {
    beforeEach(() => {
      const mockStorage = new MockLocalStorage();
      Object.defineProperty(globalThis, "window", {
        value: { localStorage: mockStorage },
        writable: true,
        configurable: true,
      });
    });

    it("saves active ticket pointer for WAITING, NEXT, and CALLED", () => {
      saveActiveTicketPointer("evt-health", "tkt-001", "A12");
      const pointer = getActiveTicketPointer("evt-health");
      expect(pointer).not.toBeNull();
      expect(pointer?.ticketId).toBe("tkt-001");
      expect(pointer?.displayToken).toBe("A12");

      const latest = getLatestActiveTicketPointer();
      expect(latest?.displayToken).toBe("A12");
    });

    it("clears active ticket pointer upon entering terminal state", () => {
      saveActiveTicketPointer("evt-health", "tkt-001", "A12");
      expect(getActiveTicketPointer("evt-health")).not.toBeNull();

      clearActiveTicketPointer("evt-health");
      expect(getActiveTicketPointer("evt-health")).toBeNull();
      expect(getLatestActiveTicketPointer()).toBeNull();
    });
  });

  // 14. Realtime state reconciliation (via authoritative backend tRPC)
  describe("Realtime Backend Reconciliation", () => {
    let db: FakeFirestore;

    beforeEach(() => {
      db = new FakeFirestore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

      db.seed("events/evt1", {
        hostUserId: "host_uid",
        status: "ACTIVE",
        supportedModes: ["LIVE_QUEUE"],
        defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 },
      });

      db.seed("events/evt1/sessions/2026-10-21", {
        eventId: "evt1",
        date: "2026-10-21",
        status: "ACTIVE",
        queueState: {
          nextSequence: 4,
          currentlyServingSequence: 0,
          activeWaitingCount: 3,
        },
      });

      // Ticket 1: Sequence 1 (WAITING)
      db.seed("events/evt1/tickets/tk1", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        queueData: { tokenSequence: 1, displayToken: "A1" },
        attendee: { userId: "user1", name: "User 1" },
      });

      // Ticket 2: Sequence 2 (WAITING)
      db.seed("events/evt1/tickets/tk2", {
        type: "LIVE_QUEUE",
        sessionId: "2026-10-21",
        status: "WAITING",
        queueData: { tokenSequence: 2, displayToken: "A2" },
        attendee: { userId: "user2", name: "User 2" },
      });
    });

    it("calculates peopleAhead correctly without including caller's own ticket", async () => {
      const user2Caller = appRouter.createCaller({
        user: { uid: "user2" },
        req: new Request("http://localhost"),
      });

      const result = await user2Caller.tickets.getWaitPosition({
        eventId: "evt1",
        ticketId: "tk2",
      });

      // Exactly 1 person ahead (tk1)
      expect(result.peopleAhead).toBe(1);
    });

    it("reconciles peopleAhead to 0 when ticket moves to front of line", async () => {
      const user1Caller = appRouter.createCaller({
        user: { uid: "user1" },
        req: new Request("http://localhost"),
      });

      const result = await user1Caller.tickets.getWaitPosition({
        eventId: "evt1",
        ticketId: "tk1",
      });

      // User 1 is at front of line
      expect(result.peopleAhead).toBe(0);
    });
  });

  // 15. Unauthorized ticket access
  it("rejects unauthorized access when caller does not own the ticket", async () => {
    const db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    db.seed("events/evt1", {
      hostUserId: "host_uid",
      status: "ACTIVE",
    });

    db.seed("events/evt1/tickets/tk-private", {
      type: "LIVE_QUEUE",
      status: "WAITING",
      attendee: { userId: "original-owner" },
    });

    const unauthorizedCaller = appRouter.createCaller({
      user: { uid: "intruder-user" },
      req: new Request("http://localhost"),
    });

    await expect(
      unauthorizedCaller.tickets.getTicket({
        eventId: "evt1",
        ticketId: "tk-private",
      })
    ).rejects.toThrow("Not authorized to view this ticket");
  });

  // 16. Missing ticket/event handling
  it("handles missing ticket gracefully with NOT_FOUND", async () => {
    const db = new FakeFirestore();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (getFirebaseAdmin as any).mockReturnValue({ adminFirestore: db });

    const caller = appRouter.createCaller({
      user: { uid: "any-user" },
      req: new Request("http://localhost"),
    });

    await expect(
      caller.tickets.getTicket({
        eventId: "evt1",
        ticketId: "nonexistent-ticket",
      })
    ).rejects.toThrow("Ticket not found");
  });
});
