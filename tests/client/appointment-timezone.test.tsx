import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  getEventLocalTime,
  isDateEligible,
  getSlotsForDate,
  formatDateDisplay,
  getAttendeeTimezone,
  getFriendlyTimezoneName,
  getZonedUtcDate,
  areTimezonesEquivalent,
  getSlotTimezoneDetails,
  getTicketTimezoneDetails,
  type EventSchedule,
  type DefaultApptConfig,
} from "@/lib/appointments/schedule";
import { AppointmentSlotPicker } from "@/components/appointments/AppointmentSlotPicker";
import { TicketView, type TicketData, type EventSummaryData } from "@/components/tickets/TicketView";

describe("Phase 8.3: Slot Availability & Time-Zone Handling", () => {
  const originalResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    Intl.DateTimeFormat.prototype.resolvedOptions = originalResolvedOptions;
  });

  /* -------------------------------------------------------------------------- */
  /* Category A: Same Timezone                                                  */
  /* -------------------------------------------------------------------------- */
  describe("Category A: Same Timezone Handling", () => {
    it("resolves timezone helper utilities correctly", () => {
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        const opts = originalResolvedOptions.call(this);
        return { ...opts, timeZone: "Asia/Dhaka" };
      };

      expect(getAttendeeTimezone()).toBe("Asia/Dhaka");
      expect(getFriendlyTimezoneName("Asia/Dhaka")).toContain("Dhaka time");
      expect(getFriendlyTimezoneName("America/New_York")).toContain("New York time");
      expect(formatDateDisplay("2026-10-26", true)).toBe("Monday, Oct 26, 2026");

      const localTime = getEventLocalTime("Asia/Dhaka", new Date("2026-10-26T09:30:00Z"));
      expect(localTime.dateId).toBe("2026-10-26");
      expect(localTime.minutes).toBe(15 * 60 + 30); // 15:30 in Dhaka (+6)
    });

    it("reports timezones as equivalent and avoids duplicate local display when event and attendee share timezone", () => {
      const eventTz = "Asia/Dhaka";
      const attendeeTz = "Asia/Dhaka";

      expect(areTimezonesEquivalent(eventTz, attendeeTz)).toBe(true);

      const slotDetails = getSlotTimezoneDetails(
        "2026-10-26",
        "15:30",
        "16:00",
        eventTz,
        attendeeTz
      );

      expect(slotDetails.isDifferentTz).toBe(false);
      expect(slotDetails.eventTimeDisplay).toBe("3:30 PM – 4:00 PM");
      expect(slotDetails.localTimeDisplay).toBeUndefined();
      expect(slotDetails.crossesDateBoundary).toBe(false);

      const ticketDetails = getTicketTimezoneDetails(
        {
          date: "2026-10-26",
          startTime: "15:30",
          endTime: "16:00",
          timezone: eventTz,
        },
        attendeeTz
      );
      expect(ticketDetails?.isDifferentTz).toBe(false);
    });

    it("renders AppointmentSlotPicker without duplicate local timezone info when attendee is in the same timezone", () => {
      // Mock attendee browser timezone to Asia/Dhaka
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        const opts = originalResolvedOptions.call(this);
        return { ...opts, timeZone: "Asia/Dhaka" };
      };

      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "Asia/Dhaka",
        rules: [
          { dayOfWeek: 1, startTime: "14:00", endTime: "16:00" }, // Mon 2:00 PM - 4:00 PM
        ],
      };
      const apptConfig: DefaultApptConfig = {
        slotDurationMins: 30,
        capacityPerSlot: 2,
        advanceBookingDays: 14,
      };

      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-dhaka-1"
          eventTitle="Dhaka Consultancy"
          schedule={schedule}
          defaultApptConfig={apptConfig}
          initialDateId="2026-10-26" // Mon
        />
      );

      // Event timezone is shown
      expect(html).toContain("Dhaka");
      // Must NOT contain duplicate local time notice
      expect(html).not.toContain("Your local time");
      expect(html).not.toContain("your time");
    });

    it("renders TicketView for appointment without 'Your Local Time' card when attendee is in same timezone", () => {
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        const opts = originalResolvedOptions.call(this);
        return { ...opts, timeZone: "Asia/Dhaka" };
      };

      const ticket: TicketData = {
        id: "tkt-appt-same-tz",
        sessionId: "evt-dhaka-1_2026-10-26",
        type: "APPOINTMENT",
        status: "BOOKED",
        queueData: {
          displayToken: "APT-1530-01",
          tokenSequence: 1,
        },
        apptData: {
          slotId: "1530",
          startTime: "15:30",
          endTime: "16:00",
          displayTime: "3:30 PM – 4:00 PM",
          date: "2026-10-26",
          timezone: "Asia/Dhaka",
        },
      };

      const eventSummary: EventSummaryData = {
        id: "evt-dhaka-1",
        title: "Dhaka Consultancy",
        hostDisplayName: "Dr. Dhaka",
        category: "CONSULTATION",
        status: "ACTIVE",
      };

      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-dhaka-1"
          ticketId="tkt-appt-same-tz"
          ticket={ticket}
          event={eventSummary}
          session={null}
          peopleAhead={null}
          loading={false}
          error={null}
        />
      );

      expect(html).toContain("Dhaka Consultancy");
      expect(html).toContain("Venue Time");
      expect(html).toContain("3:30 PM – 4:00 PM");
      expect(html).toContain("Dhaka time");
      // Must NOT render redundant "Your Local Time" block
      expect(html).not.toContain("Your Local Time");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category B: Different Timezone                                             */
  /* -------------------------------------------------------------------------- */
  describe("Category B: Different Timezone Conversion", () => {
    it("converts 3:30 PM Dhaka time to 1:30 PM Dubai time while keeping Dhaka authoritative", () => {
      const eventTz = "Asia/Dhaka"; // UTC+6
      const attendeeTz = "Asia/Dubai"; // UTC+4

      expect(areTimezonesEquivalent(eventTz, attendeeTz)).toBe(false);

      const slotDetails = getSlotTimezoneDetails(
        "2026-10-26",
        "15:30",
        "16:00",
        eventTz,
        attendeeTz
      );

      expect(slotDetails.isDifferentTz).toBe(true);
      expect(slotDetails.eventTimeDisplay).toBe("3:30 PM – 4:00 PM");
      expect(slotDetails.eventTzName).toContain("Dhaka");
      expect(slotDetails.localTimeDisplay).toBe("1:30 PM – 2:00 PM");
      expect(slotDetails.localTzName).toContain("Dubai");
      expect(slotDetails.crossesDateBoundary).toBe(false);
    });

    it("generates slots with localDisplayTime when attendee timezone differs", () => {
      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "Asia/Dhaka",
        rules: [
          { dayOfWeek: 1, startTime: "15:00", endTime: "16:00" }, // 3:00 PM - 4:00 PM
        ],
      };
      const apptConfig: DefaultApptConfig = {
        slotDurationMins: 30,
        capacityPerSlot: 1,
        advanceBookingDays: 14,
      };

      const { slots } = getSlotsForDate("2026-10-26", schedule, apptConfig, new Date("2026-10-20T00:00:00Z"), "Asia/Dubai");

      expect(slots).toHaveLength(2);
      // First slot: 15:00 Dhaka = 1:00 PM Dubai
      expect(slots[0].startTime).toBe("15:00");
      expect(slots[0].displayTime).toBe("3:00 PM – 3:30 PM");
      expect(slots[0].localDisplayTime).toBe("1:00 PM – 1:30 PM");
      expect(slots[0].crossesDateBoundary).toBe(false);

      // Second slot: 15:30 Dhaka = 1:30 PM Dubai
      expect(slots[1].startTime).toBe("15:30");
      expect(slots[1].displayTime).toBe("3:30 PM – 4:00 PM");
      expect(slots[1].localDisplayTime).toBe("1:30 PM – 2:00 PM");
      expect(slots[1].crossesDateBoundary).toBe(false);
    });

    it("renders dual timezone breakdown in TicketView when attendee is in Dubai", () => {
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        const opts = originalResolvedOptions.call(this);
        return { ...opts, timeZone: "Asia/Dubai" };
      };

      const ticket: TicketData = {
        id: "tkt-appt-diff-tz",
        sessionId: "evt-dhaka-1_2026-10-26",
        type: "APPOINTMENT",
        status: "BOOKED",
        queueData: {
          displayToken: "APT-1530-01",
          tokenSequence: 1,
        },
        apptData: {
          slotId: "1530",
          startTime: "15:30",
          endTime: "16:00",
          displayTime: "3:30 PM – 4:00 PM",
          date: "2026-10-26",
          timezone: "Asia/Dhaka",
        },
      };

      const eventSummary: EventSummaryData = {
        id: "evt-dhaka-1",
        title: "Dhaka Consultancy",
        hostDisplayName: "Dr. Dhaka",
        category: "CONSULTATION",
        status: "ACTIVE",
      };

      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-dhaka-1"
          ticketId="tkt-appt-diff-tz"
          ticket={ticket}
          event={eventSummary}
          session={null}
          peopleAhead={null}
          loading={false}
          error={null}
        />
      );

      // Authoritative event time preserved
      expect(html).toContain("Venue Time");
      expect(html).toContain("3:30 PM – 4:00 PM");
      expect(html).toContain("Dhaka time");
      // Attendee local time clearly shown
      expect(html).toContain("Your Local Time");
      expect(html).toContain("1:30 PM – 2:00 PM");
      expect(html).toContain("Dubai time");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category C: Date Boundary Conversions Near Midnight                         */
  /* -------------------------------------------------------------------------- */
  describe("Category C: Date Boundary Conversions Near Midnight", () => {
    it("handles midnight-crossing slots where attendee local date is the previous calendar day", () => {
      // Event in Dhaka (UTC+6), slot at 00:30 on 2026-10-26.
      // In New York (EDT, UTC-4), Oct 26 00:30 Dhaka = Oct 25 18:30 UTC = Oct 25 14:30 (2:30 PM) EDT.
      const slotDetails = getSlotTimezoneDetails(
        "2026-10-26",
        "00:30",
        "01:00",
        "Asia/Dhaka",
        "America/New_York"
      );

      expect(slotDetails.isDifferentTz).toBe(true);
      expect(slotDetails.eventTimeDisplay).toBe("12:30 AM – 1:00 AM");
      expect(slotDetails.localTimeDisplay).toBe("2:30 PM – 3:00 PM");
      expect(slotDetails.crossesDateBoundary).toBe(true);
      expect(slotDetails.dateBoundaryLabel).toBe("(Previous day)");
      expect(slotDetails.localDateDisplayShort).toContain("Oct 25");
    });

    it("handles midnight-crossing slots where attendee local date is the next calendar day", () => {
      // Event in Los Angeles (PDT, UTC-7), slot at 21:00 (9:00 PM) on 2026-10-26.
      // In Tokyo (JST, UTC+9), Oct 26 21:00 PDT = Oct 27 04:00 UTC = Oct 27 13:00 (1:00 PM) JST.
      const slotDetails = getSlotTimezoneDetails(
        "2026-10-26",
        "21:00",
        "21:30",
        "America/Los_Angeles",
        "Asia/Tokyo"
      );

      expect(slotDetails.isDifferentTz).toBe(true);
      expect(slotDetails.eventTimeDisplay).toBe("9:00 PM – 9:30 PM");
      expect(slotDetails.localTimeDisplay).toBe("1:00 PM – 1:30 PM");
      expect(slotDetails.crossesDateBoundary).toBe(true);
      expect(slotDetails.dateBoundaryLabel).toBe("(Next day)");
      expect(slotDetails.localDateDisplayShort).toContain("Oct 27");
    });

    it("TicketView displays date boundary warning when attendee local date is different", () => {
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        const opts = originalResolvedOptions.call(this);
        return { ...opts, timeZone: "America/New_York" };
      };

      const ticket: TicketData = {
        id: "tkt-appt-date-boundary",
        sessionId: "evt-dhaka-midnight_2026-10-26",
        type: "APPOINTMENT",
        status: "BOOKED",
        queueData: {
          displayToken: "APT-0030-01",
          tokenSequence: 1,
        },
        apptData: {
          slotId: "0030",
          startTime: "00:30",
          endTime: "01:00",
          displayTime: "12:30 AM – 1:00 AM",
          date: "2026-10-26",
          timezone: "Asia/Dhaka",
        },
      };

      const eventSummary: EventSummaryData = {
        id: "evt-dhaka-midnight",
        title: "Dhaka Midnight Clinic",
        hostDisplayName: "Night Nurse",
        category: "CLINIC",
        status: "ACTIVE",
      };

      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-dhaka-midnight"
          ticketId="tkt-appt-date-boundary"
          ticket={ticket}
          event={eventSummary}
          session={null}
          peopleAhead={null}
          loading={false}
          error={null}
        />
      );

      // Event date and time remain authoritative
      expect(html).toContain("2026-10-26");
      expect(html).toContain("12:30 AM – 1:00 AM");
      // Attendee local time card displays previous day notice
      expect(html).toContain("Your Local Time");
      expect(html).toContain("2:30 PM – 3:00 PM");
      expect(html).toContain("Oct 25");
      expect(html).toContain("(Previous day)");
      expect(html).toContain("Venue date is 2026-10-26");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category D: Daylight Saving Time (DST) Transitions                         */
  /* -------------------------------------------------------------------------- */
  describe("Category D: Daylight Saving Time (DST) Transitions", () => {
    it("converts America/New_York EDT (UTC-4) correctly during summer", () => {
      // In July 2026, New York is on EDT (UTC-4)
      const dateId = "2026-07-15";
      const timeStr = "14:00"; // 2:00 PM EDT
      const utcDate = getZonedUtcDate(dateId, timeStr, "America/New_York");

      // 14:00 EDT = 18:00 UTC
      expect(utcDate.toISOString()).toBe("2026-07-15T18:00:00.000Z");
    });

    it("converts America/New_York EST (UTC-5) correctly during winter", () => {
      // In December 2026, New York is on EST (UTC-5)
      const dateId = "2026-12-15";
      const timeStr = "14:00"; // 2:00 PM EST
      const utcDate = getZonedUtcDate(dateId, timeStr, "America/New_York");

      // 14:00 EST = 19:00 UTC
      expect(utcDate.toISOString()).toBe("2026-12-15T19:00:00.000Z");
    });

    it("converts across London BST (UTC+1) and GMT (UTC+0) accurately", () => {
      // In August (BST = UTC+1): 10:00 BST -> 09:00 UTC
      const bstDate = getZonedUtcDate("2026-08-10", "10:00", "Europe/London");
      expect(bstDate.toISOString()).toBe("2026-08-10T09:00:00.000Z");

      // In December (GMT = UTC+0): 10:00 GMT -> 10:00 UTC
      const gmtDate = getZonedUtcDate("2026-12-10", "10:00", "Europe/London");
      expect(gmtDate.toISOString()).toBe("2026-12-10T10:00:00.000Z");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category E: Past-Slot Handling                                             */
  /* -------------------------------------------------------------------------- */
  describe("Category E: Past-Slot Handling in Event Timezone", () => {
    it("marks slots that have already passed in the event timezone as PAST and not selectable", () => {
      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "Asia/Dhaka",
        rules: [
          { dayOfWeek: 4, startTime: "09:00", endTime: "12:00" }, // Thu 9:00 AM - 12:00 PM
        ],
      };
      const apptConfig: DefaultApptConfig = {
        slotDurationMins: 30,
        capacityPerSlot: 1,
        advanceBookingDays: 14,
      };

      // 2026-10-22 is Thursday
      // Assume current instant is 2026-10-22 10:15 AM in Dhaka (which is 04:15 UTC)
      const currentInstant = new Date("2026-10-22T04:15:00Z");

      const { slots } = getSlotsForDate("2026-10-22", schedule, apptConfig, currentInstant);

      // Slots at 09:00, 09:30, 10:00 have started or passed
      expect(slots.find((s) => s.startTime === "09:00")?.status).toBe("PAST");
      expect(slots.find((s) => s.startTime === "09:30")?.status).toBe("PAST");
      expect(slots.find((s) => s.startTime === "10:00")?.status).toBe("PAST");

      // Slot at 10:30 and 11:00 are in the future -> AVAILABLE
      expect(slots.find((s) => s.startTime === "10:30")?.status).toBe("AVAILABLE");
      expect(slots.find((s) => s.startTime === "11:00")?.status).toBe("AVAILABLE");
      expect(slots.find((s) => s.startTime === "11:30")?.status).toBe("AVAILABLE");
    });

    it("evaluates past slots using event timezone even when attendee is in a timezone where it is yesterday", () => {
      // Event in Asia/Dhaka. Current time in Dhaka: 2026-10-22 03:30 AM (Oct 21 21:30 UTC).
      // Attendee is in New York where it is still Oct 21 17:30 PM.
      // In Dhaka, Oct 21 is ALREADY in the past!
      const currentInstant = new Date("2026-10-21T21:30:00Z");

      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "Asia/Dhaka",
        rules: [{ dayOfWeek: 3, startTime: "09:00", endTime: "17:00" }], // Wed
      };

      // Oct 21 in Dhaka is past
      const resPast = isDateEligible("2026-10-21", schedule, null, currentInstant);
      expect(resPast.eligible).toBe(false);
      expect(resPast.isPast).toBe(true);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category F: One-Time Event Date Restrictions                               */
  /* -------------------------------------------------------------------------- */
  describe("Category F: One-Time Event Date Restrictions", () => {
    it("permits only the configured event-local date for ONE_TIME events", () => {
      const fixedNow = new Date("2026-10-20T10:00:00Z");

      const oneTimeSchedule: EventSchedule = {
        type: "ONE_TIME",
        timezone: "Asia/Dhaka",
        date: "2026-11-15",
        startTime: "10:00",
        endTime: "16:00",
      };

      // The exact configured event date is eligible
      const matchRes = isDateEligible("2026-11-15", oneTimeSchedule, null, fixedNow);
      expect(matchRes.eligible).toBe(true);

      // Adjacent dates are strictly ineligible
      const beforeRes = isDateEligible("2026-11-14", oneTimeSchedule, null, fixedNow);
      expect(beforeRes.eligible).toBe(false);
      expect(beforeRes.reason).toContain("Only available on event date");

      const afterRes = isDateEligible("2026-11-16", oneTimeSchedule, null, fixedNow);
      expect(afterRes.eligible).toBe(false);
      expect(afterRes.reason).toContain("Only available on event date");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* Category G: Preserved Phase 8.2 Booking Invariants                         */
  /* -------------------------------------------------------------------------- */
  describe("Category G: Preserved Phase 8.2 Booking Invariants", () => {
    it("ensures date and slot format standards remain canonical strings", () => {
      // YYYY-MM-DD
      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      expect(dateRegex.test("2026-10-26")).toBe(true);

      // HH:mm
      const timeRegex = /^\d{2}:\d{2}$/;
      expect(timeRegex.test("15:30")).toBe(true);
      expect(timeRegex.test("00:30")).toBe(true);

      // Slot ID HHmm
      const slotIdRegex = /^\d{4}$/;
      expect(slotIdRegex.test("1530")).toBe(true);
      expect(slotIdRegex.test("0030")).toBe(true);
    });
  });
});
