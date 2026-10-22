import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TicketView } from "@/components/tickets/TicketView";

const baseAppointmentEvent = {
  id: "evt-appt-1",
  title: "Specialist Consultation",
  category: "HEALTHCARE",
  hostDisplayName: "Dr. Alex Taylor",
  location: { placeName: "Building B, Suite 400" },
  defaultApptConfig: {
    slotDurationMins: 30,
    capacityPerSlot: 1,
  },
};

const createApptTicket = (status: "BOOKED" | "CHECKED_IN" | "COMPLETED" | "NO_SHOW") => ({
  id: "tkt-appt-1",
  type: "APPOINTMENT" as const,
  status,
  sessionId: "2026-10-26",
  apptData: {
    slotId: "1400",
    startTime: "14:00",
    endTime: "14:30",
    displayTime: "2:00 PM – 2:30 PM",
    date: "2026-10-26",
    timezone: "America/New_York",
  },
  attendee: {
    userId: "user-123",
    name: "John Doe",
    phone: "+1-555-0199",
    email: "john@example.com",
  },
  createdAt: "2026-10-20T10:00:00Z",
});

describe("Phase 8.4: Attendee TicketView for APPOINTMENT Tickets", () => {
  it("renders BOOKED status with appointment headline, venue details, and suppresses walk-in queue metrics", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-appt-1"
        ticketId="tkt-appt-1"
        ticket={createApptTicket("BOOKED")}
        session={null}
        event={baseAppointmentEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    // Eyebrow and status badge
    expect(html).toContain("Your appointment is booked");
    expect(html).toContain("Confirmed Reservation");

    // Display slot time and venue info
    expect(html).toContain("2:00 PM – 2:30 PM");
    expect(html).toContain("2026-10-26");
    expect(html).toContain("EDT");
    expect(html).toContain("Scheduled Appointment");

    // Strictly suppresses walk-in queue concepts
    expect(html).not.toContain("Ahead");
    expect(html).not.toContain("Serving");
    expect(html).not.toContain("Est. Wait");
    expect(html).not.toContain("Cancel Ticket &amp; Leave Queue");
    expect(html).not.toContain("IT&#x27;S YOUR TURN!");
  });

  it("renders CHECKED_IN status with check-in banner and reassurance", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-appt-1"
        ticketId="tkt-appt-1"
        ticket={createApptTicket("CHECKED_IN")}
        session={null}
        event={baseAppointmentEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("You&#x27;ve checked in");
    expect(html).toContain("Checked In");
    expect(html).toContain("You are checked in and ready for your appointment.");
    expect(html).toContain("Please wait in the reception area");
  });

  it("renders COMPLETED status with terminal completion message", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-appt-1"
        ticketId="tkt-appt-1"
        ticket={createApptTicket("COMPLETED")}
        session={null}
        event={baseAppointmentEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("Appointment completed");
    expect(html).toContain("Appointment Completed");
    expect(html).toContain("Your appointment has concluded. Thank you for visiting!");
    expect(html).not.toContain("Cancel Ticket");
  });

  it("renders CANCELLED status with cancelled styling and explanation", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-appt-1"
        ticketId="tkt-appt-1"
        ticket={{
          ...createApptTicket("BOOKED"),
          status: "CANCELLED",
        }}
        session={null}
        event={baseAppointmentEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("Appointment cancelled");
    expect(html).toContain("Cancelled");
    expect(html).toContain("This appointment reservation has been cancelled.");
    expect(html).toContain("line-through");
    expect(html).not.toContain("Cancel Reservation");
    expect(html).not.toContain("Reschedule Appointment");
  });

  it("renders RESCHEDULED status with outcome card and link to new ticket", () => {
    const html = renderToStaticMarkup(
      <TicketView
        eventId="evt-appt-1"
        ticketId="tkt-appt-1"
        ticket={{
          ...createApptTicket("BOOKED"),
          status: "RESCHEDULED",
          rescheduledToTicketId: "tkt-appt-2",
        }}
        session={null}
        event={baseAppointmentEvent}
        peopleAhead={null}
        loading={false}
        error={null}
      />
    );

    expect(html).toContain("Appointment rescheduled");
    expect(html).toContain("Rescheduled");
    expect(html).toContain("Appointment Rescheduled");
    expect(html).toContain("This booking was moved to a new appointment slot.");
    expect(html).toContain("/ticket/evt-appt-1/tkt-appt-2");
    expect(html).toContain("View New Appointment");
    expect(html).toContain("line-through");
    expect(html).not.toContain("Cancel Reservation");
    expect(html).not.toContain("Reschedule Appointment");
  });
});
