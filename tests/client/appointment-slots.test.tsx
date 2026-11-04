import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  getEventLocalTime,
  getDayOfWeekFromDateId,
  isDateEligible,
  getSlotsForDate,
  formatDateDisplay,
  formatMinutesToTime,
  type EventSchedule,
  type DefaultApptConfig,
} from "@/lib/appointments/schedule";
import { AppointmentSlotPicker } from "@/components/appointments/AppointmentSlotPicker";

describe("Phase 8.1: Datepicker and Available-Slot Selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. Timezone & Event Local Date Calculations                                */
  /* -------------------------------------------------------------------------- */
  describe("Timezone & Local Time Handling", () => {
    it("derives event local date correctly according to event timezone", () => {
      // 2026-10-21 21:30:00 UTC
      // In Asia/Dhaka (+6), this is 2026-10-22 03:30:00 AM (next day)
      // In America/New_York (-4), this is 2026-10-21 17:30:00 PM (same day)
      const testInstant = new Date("2026-10-21T21:30:00Z");

      const dhakaTime = getEventLocalTime("Asia/Dhaka", testInstant);
      expect(dhakaTime.dateId).toBe("2026-10-22");
      expect(dhakaTime.dayOfWeek).toBe(4); // Thursday
      expect(dhakaTime.minutes).toBe(3 * 60 + 30); // 210 mins

      const nyTime = getEventLocalTime("America/New_York", testInstant);
      expect(nyTime.dateId).toBe("2026-10-21");
      expect(nyTime.dayOfWeek).toBe(3); // Wednesday
      expect(nyTime.minutes).toBe(17 * 60 + 30); // 1050 mins
    });

    it("evaluates past dates against the event local date, not browser local date", () => {
      // When reference instant is 2026-10-22 03:00 in Dhaka:
      // "2026-10-21" is ALREADY in the past for an event in Dhaka,
      // even if a user's browser in New York is still on 2026-10-21!
      const testInstant = new Date("2026-10-21T21:30:00Z"); // 3:30 AM Oct 22 in Dhaka

      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "Asia/Dhaka",
        rules: [
          { dayOfWeek: 3, startTime: "09:00", endTime: "17:00" }, // Wed
          { dayOfWeek: 4, startTime: "09:00", endTime: "17:00" }, // Thu
        ],
      };

      // 2026-10-21 in Dhaka is in the past
      const resPast = isDateEligible("2026-10-21", schedule, null, testInstant);
      expect(resPast.eligible).toBe(false);
      expect(resPast.isPast).toBe(true);

      // 2026-10-22 in Dhaka is today -> eligible
      const resToday = isDateEligible("2026-10-22", schedule, null, testInstant);
      expect(resToday.eligible).toBe(true);
    });

    it("correctly converts dateId to weekday index without timezone offset skew", () => {
      // 2026-10-18 is Sunday (0)
      expect(getDayOfWeekFromDateId("2026-10-18")).toBe(0);
      // 2026-10-19 is Monday (1)
      expect(getDayOfWeekFromDateId("2026-10-19")).toBe(1);
      // 2026-10-24 is Saturday (6)
      expect(getDayOfWeekFromDateId("2026-10-24")).toBe(6);
    });

    it("formats minutes to friendly 12-hour AM/PM string", () => {
      expect(formatMinutesToTime(540)).toBe("9:00 AM");
      expect(formatMinutesToTime(750)).toBe("12:30 PM");
      expect(formatMinutesToTime(810)).toBe("1:30 PM");
      expect(formatMinutesToTime(1020)).toBe("5:00 PM");
    });

    it("formats date display with and without weekday", () => {
      expect(formatDateDisplay("2026-10-22", true)).toBe("Thursday, Oct 22, 2026");
      expect(formatDateDisplay("2026-10-22", false)).toBe("Oct 22, 2026");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. One-Time Event Date Restrictions                                        */
  /* -------------------------------------------------------------------------- */
  describe("One-Time Event Restrictions", () => {
    it("permits only the configured event date for ONE_TIME events", () => {
      const fixedNow = new Date("2026-10-20T10:00:00Z");

      const oneTimeSchedule: EventSchedule = {
        type: "ONE_TIME",
        timezone: "UTC",
        oneTimeDate: "2026-10-25",
        rules: [{ dayOfWeek: 0, startTime: "10:00", endTime: "16:00" }],
      };

      // Exactly 2026-10-25 is eligible
      const resEligible = isDateEligible("2026-10-25", oneTimeSchedule, null, fixedNow);
      expect(resEligible.eligible).toBe(true);

      // Any other date (even if in future and matching weekday) is ineligible
      const resOther = isDateEligible("2026-11-01", oneTimeSchedule, null, fixedNow);
      expect(resOther.eligible).toBe(false);
      expect(resOther.reason).toContain("Only available on event date");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. Operating Days, Closures, and Exceptions                                */
  /* -------------------------------------------------------------------------- */
  describe("Operating Days, Closures, and Schedule Exceptions", () => {
    const fixedNow = new Date("2026-10-19T04:00:00Z"); // Monday Oct 19, 2026

    const recurringSchedule: EventSchedule = {
      type: "RECURRING",
      timezone: "UTC",
      rules: [
        { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }, // Monday
        { dayOfWeek: 2, startTime: "09:00", endTime: "17:00" }, // Tuesday
        { dayOfWeek: 3, startTime: "09:00", endTime: "12:00" }, // Wednesday
      ],
      exceptions: [
        { date: "2026-10-20", isClosed: true }, // Tuesday closed exception
        { date: "2026-10-21", isClosed: false, operatingHours: { start: "14:00", end: "18:00" } }, // Wed overridden hours
      ],
    };

    it("allows standard operating days with matching rules", () => {
      // 2026-10-19 is Monday -> matching rule exists
      const res = isDateEligible("2026-10-19", recurringSchedule, null, fixedNow);
      expect(res.eligible).toBe(true);
    });

    it("disallows non-operating days", () => {
      // 2026-10-22 is Thursday -> no rule
      const res = isDateEligible("2026-10-22", recurringSchedule, null, fixedNow);
      expect(res.eligible).toBe(false);
      expect(res.reason).toBe("Closed on Thursdays");
      expect(res.isNonOperating).toBe(true);
    });

    it("enforces closed exceptions even on normally operating weekdays", () => {
      // 2026-10-20 is Tuesday, but marked isClosed: true in exceptions
      const res = isDateEligible("2026-10-20", recurringSchedule, null, fixedNow);
      expect(res.eligible).toBe(false);
      expect(res.reason).toBe("Closed on this date");
      expect(res.isClosed).toBe(true);
    });

    it("honors overridden operating hours exceptions", () => {
      // 2026-10-21 is Wednesday, overridden to 14:00 - 18:00
      const res = isDateEligible("2026-10-21", recurringSchedule, null, fixedNow);
      expect(res.eligible).toBe(true);

      const slotsRes = getSlotsForDate("2026-10-21", recurringSchedule, { slotDurationMins: 60 }, fixedNow);
      expect(slotsRes.hasConfiguredSlots).toBe(true);
      expect(slotsRes.slots).toHaveLength(4); // 14-15, 15-16, 16-17, 17-18
      expect(slotsRes.slots[0].startTime).toBe("14:00");
      expect(slotsRes.slots[3].endTime).toBe("18:00");
    });

    it("enforces advanceBookingDays when configured", () => {
      const apptConfig: DefaultApptConfig = { advanceBookingDays: 7, slotDurationMins: 30 };
      // 2026-10-19 + 7 days = 2026-10-26 max
      // 2026-10-27 is 8 days ahead -> should be blocked
      const scheduleWeek: EventSchedule = {
        type: "RECURRING",
        timezone: "UTC",
        rules: [{ dayOfWeek: 2, startTime: "09:00", endTime: "17:00" }], // Tuesday
      };

      // 2026-10-27 is Tuesday (8 days ahead)
      const res = isDateEligible("2026-10-27", scheduleWeek, apptConfig, fixedNow);
      expect(res.eligible).toBe(false);
      expect(res.reason).toContain("7 days in advance");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 4. Slot Duration & Absence of Fabricated Availability                     */
  /* -------------------------------------------------------------------------- */
  describe("Slot Generation & Availability Safeguards", () => {
    const fixedNow = new Date("2026-10-19T04:00:00Z");

    it("does not fabricate slots when schedule has empty or missing rules", () => {
      const emptySchedule: EventSchedule = {
        type: "RECURRING",
        timezone: "UTC",
        rules: [],
      };

      const result = getSlotsForDate("2026-10-19", emptySchedule, { slotDurationMins: 30 }, fixedNow);
      expect(result.hasConfiguredSlots).toBe(false);
      expect(result.slots).toEqual([]);
      expect(result.message).toContain("No operating schedule configured");
    });

    it("does not fabricate slots when defaultApptConfig is missing or slotDurationMins is absent", () => {
      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "UTC",
        rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
      };

      // Null appt config
      const resNull = getSlotsForDate("2026-10-19", schedule, null, fixedNow);
      expect(resNull.hasConfiguredSlots).toBe(false);
      expect(resNull.message).toContain("slot duration is not configured");

      // Appt config with undefined duration
      const resUndef = getSlotsForDate("2026-10-19", schedule, {}, fixedNow);
      expect(resUndef.hasConfiguredSlots).toBe(false);
      expect(resUndef.message).toContain("slot duration is not configured");
    });

    it("calculates exact slot intervals based on configured duration", () => {
      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "UTC",
        rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "11:00" }], // 2 hours
      };

      // 30 min duration -> 4 slots
      const res30 = getSlotsForDate("2026-10-19", schedule, { slotDurationMins: 30 }, fixedNow);
      expect(res30.hasConfiguredSlots).toBe(true);
      expect(res30.slots).toHaveLength(4);
      expect(res30.slots[0].displayTime).toBe("9:00 AM – 9:30 AM");
      expect(res30.slots[1].displayTime).toBe("9:30 AM – 10:00 AM");
      expect(res30.slots[2].displayTime).toBe("10:00 AM – 10:30 AM");
      expect(res30.slots[3].displayTime).toBe("10:30 AM – 11:00 AM");

      // 60 min duration -> 2 slots
      const res60 = getSlotsForDate("2026-10-19", schedule, { slotDurationMins: 60 }, fixedNow);
      expect(res60.hasConfiguredSlots).toBe(true);
      expect(res60.slots).toHaveLength(2);
      expect(res60.slots[0].displayTime).toBe("9:00 AM – 10:00 AM");
      expect(res60.slots[1].displayTime).toBe("10:00 AM – 11:00 AM");
    });

    it("marks slots as PAST if they occurred earlier today in event timezone", () => {
      // 10:15 AM UTC on 2026-10-19
      const tenFifteen = new Date("2026-10-19T10:15:00Z");

      const schedule: EventSchedule = {
        type: "RECURRING",
        timezone: "UTC",
        rules: [{ dayOfWeek: 1, startTime: "09:00", endTime: "12:00" }],
      };

      const res = getSlotsForDate("2026-10-19", schedule, { slotDurationMins: 30 }, tenFifteen);
      expect(res.hasConfiguredSlots).toBe(true);

      // 09:00 - 09:30 started at min 540 <= 615 -> PAST
      expect(res.slots[0].status).toBe("PAST");
      // 09:30 - 10:00 started at min 570 <= 615 -> PAST
      expect(res.slots[1].status).toBe("PAST");
      // 10:00 - 10:30 started at min 600 <= 615 -> PAST
      expect(res.slots[2].status).toBe("PAST");
      // 10:30 - 11:00 starts at min 630 > 615 -> AVAILABLE
      expect(res.slots[3].status).toBe("AVAILABLE");
      // 11:00 - 11:30 starts at min 660 > 615 -> AVAILABLE
      expect(res.slots[4].status).toBe("AVAILABLE");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 5. AppointmentSlotPicker UI Component                                      */
  /* -------------------------------------------------------------------------- */
  describe("AppointmentSlotPicker Component Rendering & States", () => {
    const validSchedule: EventSchedule = {
      type: "RECURRING",
      timezone: "America/New_York",
      rules: [
        { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 2, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 3, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 4, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 5, startTime: "09:00", endTime: "17:00" },
      ],
    };

    const validApptConfig: DefaultApptConfig = {
      slotDurationMins: 30,
      capacityPerSlot: 1,
      advanceBookingDays: 30,
    };

    it("renders month header, weekday columns, and timezone disclaimer", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-dental"
          eventTitle="Campus Dental Clinic"
          schedule={validSchedule}
          defaultApptConfig={validApptConfig}
        />
      );

      expect(html).toContain("Choose an Appointment Slot");
      expect(html).toContain("America/New_York");
      expect(html).toContain("Sun");
      expect(html).toContain("Mon");
      expect(html).toContain("Fri");
      expect(html).toContain("Sat");
    });

    it("renders empty slot message when event has no configured appointment schedule", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-no-schedule"
          eventTitle="Unscheduled Service"
          schedule={{ type: "RECURRING", timezone: "UTC", rules: [] }}
          defaultApptConfig={validApptConfig}
          initialDateId="2026-10-25"
        />
      );

      expect(html).toContain("No Available Slots");
    });

    it("renders time slots when valid initialDateId is provided", () => {
      // 2026-11-02 is a Monday
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-dental"
          eventTitle="Campus Dental Clinic"
          schedule={validSchedule}
          defaultApptConfig={validApptConfig}
          initialDateId="2026-11-02"
        />
      );

      expect(html).toContain("Available Slots");
      expect(html).toContain("30 min slots");
      expect(html).toContain("9:00 AM – 9:30 AM");
    });

    it("renders attendee intake form when slot is selected without claiming confirmed booking", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-dental"
          eventTitle="Campus Dental Clinic"
          schedule={validSchedule}
          defaultApptConfig={validApptConfig}
          initialDateId="2026-11-02"
          initialSlotId="0900"
        />
      );

      expect(html).toContain("Selected Time Slot");
      expect(html).toContain("9:00 AM – 9:30 AM");
      expect(html).toContain("Complete Your Reservation");
      expect(html).toContain("Your Name");
      expect(html).toContain("Confirm Reservation");
    });

    it("provides touch-friendly minimum 44px target buttons for accessible interactions", () => {
      const html = renderToStaticMarkup(
        <AppointmentSlotPicker
          eventId="evt-dental"
          eventTitle="Campus Dental Clinic"
          schedule={validSchedule}
          defaultApptConfig={validApptConfig}
        />
      );

      // Verify buttons contain min-h-[44px]
      expect(html).toContain("min-h-[44px]");
      expect(html).toContain("min-w-[44px]");
    });
  });
});
