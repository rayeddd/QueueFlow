import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TicketView, type TicketData, type SessionData, type EventSummaryData } from "@/components/tickets/TicketView";

describe("Attendee Ticket View Session Communication (Task 7.1)", () => {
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

  const createTicket = (status: TicketData["status"], type = "LIVE_QUEUE"): TicketData => ({
    id: "tkt-001",
    type,
    status,
    sessionId: "2026-10-21",
    queueData: {
      tokenSequence: 12,
      displayToken: "A12",
    },
    attendee: {
      userId: "user-001",
      name: "Jordan Lee",
    },
  });

  it("renders PAUSED alert banner when session status is PAUSED and ticket is WAITING", () => {
    const session: SessionData = {
      id: "2026-10-21",
      status: "PAUSED",
      queueState: { nextSequence: 15, currentlyServingSequence: 9, activeWaitingCount: 5 },
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={session}
        event={baseEvent}
        peopleAhead={3}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain('data-testid="ticket-session-paused-banner"');
    expect(html).toContain("Queue Temporarily Paused");
    expect(html).toContain("Your place in line is preserved");
  });

  it("renders ENDED alert banner when session status is ENDED and ticket is WAITING", () => {
    const session: SessionData = {
      id: "2026-10-21",
      status: "ENDED",
      queueState: { nextSequence: 15, currentlyServingSequence: 9, activeWaitingCount: 5 },
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={session}
        event={baseEvent}
        peopleAhead={3}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain('data-testid="ticket-session-ended-banner"');
    expect(html).toContain("Queue Ended for Today");
    expect(html).toContain("Today&#x27;s queue session has ended");
  });

  it("renders SCHEDULED alert banner when session is SCHEDULED or null and ticket is WAITING", () => {
    const session: SessionData = {
      id: "2026-10-21",
      status: "SCHEDULED",
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={session}
        event={baseEvent}
        peopleAhead={0}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain('data-testid="ticket-session-scheduled-banner"');
    expect(html).toContain("Queue Opening Soon");
  });

  it("does not render pause, ended, or scheduled banners when session is ACTIVE", () => {
    const session: SessionData = {
      id: "2026-10-21",
      status: "ACTIVE",
      queueState: { nextSequence: 15, currentlyServingSequence: 9, activeWaitingCount: 5 },
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING")}
        session={session}
        event={baseEvent}
        peopleAhead={3}
        loading={false}
        error={null}
      />
    );

    expect(html).not.toContain('data-testid="ticket-session-paused-banner"');
    expect(html).not.toContain('data-testid="ticket-session-ended-banner"');
    expect(html).not.toContain('data-testid="ticket-session-scheduled-banner"');
  });

  it("does not render queue session banners for APPOINTMENT tickets even if session is PAUSED", () => {
    const session: SessionData = {
      id: "2026-10-21",
      status: "PAUSED",
    };

    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-health"
        ticketId="tkt-001"
        ticket={createTicket("WAITING", "APPOINTMENT")}
        session={session}
        event={baseEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).not.toContain('data-testid="ticket-session-paused-banner"');
    expect(html).not.toContain('data-testid="ticket-session-ended-banner"');
    expect(html).not.toContain('data-testid="ticket-session-scheduled-banner"');
  });
});
