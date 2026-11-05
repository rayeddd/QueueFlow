import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TicketStatusAlert,
} from "@/components/tickets/TicketStatusAlert";
import {
  TicketView,
  type TicketData,
  type SessionData,
  type EventSummaryData,
} from "@/components/tickets/TicketView";
import {
  isAudioAlertsEnabled,
  setAudioAlertsEnabled,
  unlockAudioContext,
  playNextInLineChime,
  playCalledChime,
  triggerNextVibration,
  triggerCalledVibration,
  startTitleFlashing,
  stopTitleFlashing,
  hasAlertBeenTriggered,
  markAlertTriggered,
  isAlertDismissedByAttendee,
  dismissAlertForAttendee,
  clearAlertStateForTicket,
  _resetAudioContextForTesting,
} from "@/lib/tickets/alerts";

// Mock localStorage and sessionStorage
class MemoryStorage {
  private store: Record<string, string> = {};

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
}

describe("Phase 10 — Task 10.1: Real-Time Ticket Status Alerts", () => {
  let mockLocalStorage: MemoryStorage;
  let mockSessionStorage: MemoryStorage;

  beforeEach(() => {
    _resetAudioContextForTesting();
    mockLocalStorage = new MemoryStorage();
    mockSessionStorage = new MemoryStorage();

    vi.stubGlobal("localStorage", mockLocalStorage);
    vi.stubGlobal("sessionStorage", mockSessionStorage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    stopTitleFlashing();
  });

  describe("Audio Alerts & Web Audio Synthesizer", () => {
    it("defaults audio alerts to enabled and persists toggled state", () => {
      expect(isAudioAlertsEnabled()).toBe(true);

      setAudioAlertsEnabled(false);
      expect(isAudioAlertsEnabled()).toBe(false);

      setAudioAlertsEnabled(true);
      expect(isAudioAlertsEnabled()).toBe(true);
    });

    it("synthesizes 2-tone chime for NEXT_IN_LINE without crashing", () => {
      const mockSetValueAtTime = vi.fn();
      const mockExponentialRampToValueAtTime = vi.fn();
      const mockConnect = vi.fn();
      const mockStart = vi.fn();
      const mockStop = vi.fn();

      const mockOscillator = {
        type: "sine",
        frequency: {
          setValueAtTime: mockSetValueAtTime,
          exponentialRampToValueAtTime: mockExponentialRampToValueAtTime,
        },
        connect: mockConnect,
        start: mockStart,
        stop: mockStop,
      };

      const mockGain = {
        gain: {
          setValueAtTime: mockSetValueAtTime,
          exponentialRampToValueAtTime: mockExponentialRampToValueAtTime,
        },
        connect: mockConnect,
      };

      class MockAudioContext {
        currentTime = 0;
        state = "running";
        destination = {};
        createOscillator() {
          return mockOscillator;
        }
        createGain() {
          return mockGain;
        }
        resume = vi.fn().mockResolvedValue(undefined);
      }

      vi.stubGlobal("window", {
        AudioContext: MockAudioContext,
      });

      playNextInLineChime();

      expect(mockStart).toHaveBeenCalled();
      expect(mockStop).toHaveBeenCalled();
      expect(mockSetValueAtTime).toHaveBeenCalledWith(587.33, 0); // D5 starting pitch
      expect(mockExponentialRampToValueAtTime).toHaveBeenCalledWith(880, 0.16); // A5 transition
    });

    it("synthesizes 3-tone urgent chime for CALLED status", () => {
      const mockStart = vi.fn();
      const mockStop = vi.fn();
      const mockSetValue = vi.fn();
      const mockRamp = vi.fn();

      class MockAudioContext {
        currentTime = 0;
        state = "running";
        destination = {};
        createOscillator() {
          return {
            type: "sine",
            frequency: { setValueAtTime: mockSetValue, exponentialRampToValueAtTime: mockRamp },
            connect: vi.fn(),
            start: mockStart,
            stop: mockStop,
          };
        }
        createGain() {
          return {
            gain: { setValueAtTime: mockSetValue, exponentialRampToValueAtTime: mockRamp },
            connect: vi.fn(),
          };
        }
        resume = vi.fn().mockResolvedValue(undefined);
      }

      vi.stubGlobal("window", {
        AudioContext: MockAudioContext,
      });

      playCalledChime();

      // 3 notes x 2 bursts = 6 oscillator starts
      expect(mockStart).toHaveBeenCalledTimes(6);
      expect(mockStop).toHaveBeenCalledTimes(6);
    });

    it("suppresses chime when audio alerts are disabled", () => {
      setAudioAlertsEnabled(false);

      const mockStart = vi.fn();
      class MockAudioContext {
        currentTime = 0;
        state = "running";
        destination = {};
        createOscillator() {
          return {
            type: "sine",
            frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
            start: mockStart,
            stop: vi.fn(),
          };
        }
        createGain() {
          return {
            gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
          };
        }
      }

      vi.stubGlobal("window", {
        AudioContext: MockAudioContext,
      });

      playNextInLineChime();
      playCalledChime();

      expect(mockStart).not.toHaveBeenCalled();
    });

    it("unlockAudioContext attempts to resume suspended context", () => {
      const mockResume = vi.fn().mockResolvedValue(undefined);
      class MockAudioContext {
        currentTime = 0;
        state = "suspended";
        resume = mockResume;
      }

      vi.stubGlobal("window", {
        AudioContext: MockAudioContext,
      });

      unlockAudioContext();
      expect(mockResume).toHaveBeenCalled();
    });
  });

  describe("Device Vibration Fallbacks", () => {
    it("triggers double-pulse vibration for NEXT status when supported", () => {
      const mockVibrate = vi.fn();
      vi.stubGlobal("navigator", {
        vibrate: mockVibrate,
      });

      triggerNextVibration();
      expect(mockVibrate).toHaveBeenCalledWith([150, 100, 150]);
    });

    it("triggers urgent triple-pulse vibration for CALLED status when supported", () => {
      const mockVibrate = vi.fn();
      vi.stubGlobal("navigator", {
        vibrate: mockVibrate,
      });

      triggerCalledVibration();
      expect(mockVibrate).toHaveBeenCalledWith([300, 150, 300, 150, 450]);
    });

    it("handles platforms where navigator.vibrate is undefined without throwing", () => {
      vi.stubGlobal("navigator", {});

      expect(() => triggerNextVibration()).not.toThrow();
      expect(() => triggerCalledVibration()).not.toThrow();
    });

    it("handles platforms where navigator.vibrate throws permissions error gracefully", () => {
      vi.stubGlobal("navigator", {
        vibrate: () => {
          throw new Error("SecurityError: Permission denied");
        },
      });

      expect(() => triggerNextVibration()).not.toThrow();
      expect(() => triggerCalledVibration()).not.toThrow();
    });
  });

  describe("Browser Document Title Flashing & Restoration", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("flashes document title for NEXT status and restores original title upon cleanup", () => {
      const doc = { title: "Campus Health Clinic - QueueFlow" };
      vi.stubGlobal("document", doc);

      const cleanup = startTitleFlashing("NEXT", "A12");
      expect(doc.title).toBe("🔔 UP NEXT (A12)! - QueueFlow");

      // Advance 1s: alternates to original title
      vi.advanceTimersByTime(1000);
      expect(doc.title).toBe("Campus Health Clinic - QueueFlow");

      // Advance another 1s: alternates back to alert title
      vi.advanceTimersByTime(1000);
      expect(doc.title).toBe("🔔 UP NEXT (A12)! - QueueFlow");

      // Cleanup restores original title
      cleanup();
      expect(doc.title).toBe("Campus Health Clinic - QueueFlow");
    });

    it("flashes document title for CALLED status and restores via stopTitleFlashing()", () => {
      const doc = { title: "Salon Stylist - QueueFlow" };
      vi.stubGlobal("document", doc);

      startTitleFlashing("CALLED", "B05");
      expect(doc.title).toBe("🚨 YOUR TURN (B05)! - QueueFlow");

      vi.advanceTimersByTime(1000);
      expect(doc.title).toBe("Salon Stylist - QueueFlow");

      stopTitleFlashing();
      expect(doc.title).toBe("Salon Stylist - QueueFlow");
    });
  });

  describe("Alert Deduplication & Session Storage Tracking", () => {
    it("tracks triggered alert status and prevents duplicate alert handling", () => {
      expect(hasAlertBeenTriggered("tkt-99", "NEXT")).toBe(false);
      expect(hasAlertBeenTriggered("tkt-99", "CALLED")).toBe(false);

      markAlertTriggered("tkt-99", "NEXT");
      expect(hasAlertBeenTriggered("tkt-99", "NEXT")).toBe(true);
      expect(hasAlertBeenTriggered("tkt-99", "CALLED")).toBe(false);

      markAlertTriggered("tkt-99", "CALLED");
      expect(hasAlertBeenTriggered("tkt-99", "CALLED")).toBe(true);
    });

    it("tracks attendee dismissal state per ticket and status", () => {
      expect(isAlertDismissedByAttendee("tkt-99", "CALLED")).toBe(false);

      dismissAlertForAttendee("tkt-99", "CALLED");
      expect(isAlertDismissedByAttendee("tkt-99", "CALLED")).toBe(true);
      expect(isAlertDismissedByAttendee("tkt-99", "NEXT")).toBe(false);
    });

    it("clears all alert state when ticket completes or resolves", () => {
      markAlertTriggered("tkt-99", "NEXT");
      markAlertTriggered("tkt-99", "CALLED");
      dismissAlertForAttendee("tkt-99", "CALLED");

      clearAlertStateForTicket("tkt-99");

      expect(hasAlertBeenTriggered("tkt-99", "NEXT")).toBe(false);
      expect(hasAlertBeenTriggered("tkt-99", "CALLED")).toBe(false);
      expect(isAlertDismissedByAttendee("tkt-99", "CALLED")).toBe(false);
    });
  });

  describe("TicketStatusAlert UI Component", () => {
    it("renders CALLED alert banner with assertive ARIA alert and call-to-action", () => {
      const onToggleSound = vi.fn();
      const onDismiss = vi.fn();

      const html = renderToStaticMarkup(
        <TicketStatusAlert
          status="CALLED"
          displayToken="A12"
          calledAt="2026-11-05T14:30:00Z"
          soundEnabled={true}
          onToggleSound={onToggleSound}
          onDismiss={onDismiss}
        />
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('aria-live="assertive"');
      expect(html).toContain('data-testid="ticket-status-alert-called"');
      expect(html).toContain("IT&#x27;S YOUR TURN!");
      expect(html).toContain("Please proceed immediately to the service counter");
      expect(html).toContain("Sound On");
      expect(html).toContain("Dismiss alert");
    });

    it("renders NEXT alert banner with polite ARIA status and readiness guidance", () => {
      const onToggleSound = vi.fn();
      const onDismiss = vi.fn();

      const html = renderToStaticMarkup(
        <TicketStatusAlert
          status="NEXT"
          displayToken="A12"
          soundEnabled={false}
          onToggleSound={onToggleSound}
          onDismiss={onDismiss}
        />
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('data-testid="ticket-status-alert-next"');
      expect(html).toContain("You&#x27;re Next in Line");
      expect(html).toContain("Please be ready near the service point");
      expect(html).toContain("Muted");
      expect(html).toContain("Dismiss alert");
    });
  });

  describe("TicketView Alert Integration & Banner Dismissal", () => {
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
      createdAt: "2026-10-21T09:00:00Z",
      calledAt: status === "CALLED" ? "2026-10-21T09:30:00Z" : null,
    });

    it("renders CALLED status alert banner in TicketView when active and not dismissed", () => {
      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-health"
          ticketId="tkt-001"
          ticket={createTicket("CALLED")}
          session={baseSession}
          event={baseEvent}
          peopleAhead={0}
          loading={false}
          error={null}
          soundEnabled={true}
          isAlertDismissed={false}
        />
      );

      expect(html).toContain('data-testid="ticket-status-alert-called"');
      expect(html).toContain("IT&#x27;S YOUR TURN!");
      expect(html).toContain("Sound On");
    });

    it("suppresses CALLED alert banner in TicketView when isAlertDismissed is true", () => {
      const html = renderToStaticMarkup(
        <TicketView
          eventId="evt-health"
          ticketId="tkt-001"
          ticket={createTicket("CALLED")}
          session={baseSession}
          event={baseEvent}
          peopleAhead={0}
          loading={false}
          error={null}
          soundEnabled={true}
          isAlertDismissed={true}
        />
      );

      expect(html).not.toContain('data-testid="ticket-status-alert-called"');
      // Main hero card still preserves status
      expect(html).toContain("Being Called Now");
      expect(html).toContain("A12");
    });

    it("renders NEXT status alert banner in TicketView when active and not dismissed", () => {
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
          soundEnabled={true}
          isAlertDismissed={false}
        />
      );

      expect(html).toContain('data-testid="ticket-status-alert-next"');
      expect(html).toContain("You&#x27;re Next in Line");
    });

    it("suppresses NEXT alert banner in TicketView when isAlertDismissed is true", () => {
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
          soundEnabled={true}
          isAlertDismissed={true}
        />
      );

      expect(html).not.toContain('data-testid="ticket-status-alert-next"');
      // Main hero card still preserves status
      expect(html).toContain("You&#x27;re Next");
      expect(html).toContain("A12");
    });

    it("does not render alert banners for WAITING status", () => {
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

      expect(html).not.toContain('data-testid="ticket-status-alert-called"');
      expect(html).not.toContain('data-testid="ticket-status-alert-next"');
      expect(html).toContain("Your Queue Token");
    });
  });

  describe("Snapshot Transition State Machine (TicketClient Controller Logic)", () => {
    class MockTransitionController {
      isInitialSnapshot = true;
      prevStatus: string | null = null;
      isAlertDismissed = false;
      stopTitleAlert: (() => void) | null = null;

      nextChimes = 0;
      calledChimes = 0;
      nextVibrations = 0;
      calledVibrations = 0;

      onSnapshot(status: string, displayToken: string, ticketId: string) {
        if (this.isInitialSnapshot) {
          this.isInitialSnapshot = false;
          this.prevStatus = status;
          if (status === "NEXT" || status === "CALLED") {
            this.isAlertDismissed = isAlertDismissedByAttendee(ticketId, status);
          }
          return;
        }

        const previousStatus = this.prevStatus;
        this.prevStatus = status;

        if (previousStatus !== status) {
          if (status === "NEXT") {
            this.isAlertDismissed = false;
            if (!hasAlertBeenTriggered(ticketId, "NEXT")) {
              markAlertTriggered(ticketId, "NEXT");
              this.nextChimes++;
              this.nextVibrations++;
              this.stopTitleAlert?.();
              this.stopTitleAlert = startTitleFlashing("NEXT", displayToken);
            }
          } else if (status === "CALLED") {
            this.isAlertDismissed = false;
            if (!hasAlertBeenTriggered(ticketId, "CALLED")) {
              markAlertTriggered(ticketId, "CALLED");
              this.calledChimes++;
              this.calledVibrations++;
              this.stopTitleAlert?.();
              this.stopTitleAlert = startTitleFlashing("CALLED", displayToken);
            }
          } else if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "RESCHEDULED"].includes(status)) {
            this.stopTitleAlert?.();
            this.stopTitleAlert = null;
            this.isAlertDismissed = false;
            clearAlertStateForTicket(ticketId);
          }
        }
      }

      dismiss(ticketId: string, status: "NEXT" | "CALLED") {
        this.isAlertDismissed = true;
        this.stopTitleAlert?.();
        this.stopTitleAlert = null;
        stopTitleFlashing();
        dismissAlertForAttendee(ticketId, status);
      }
    }

    it("initial snapshot with CALLED status suppresses audible and vibrating alerts", () => {
      const doc = { title: "QueueFlow - Event" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("CALLED", "A12", "tkt-001");

      expect(controller.calledChimes).toBe(0);
      expect(controller.calledVibrations).toBe(0);
      expect(doc.title).toBe("QueueFlow - Event");
    });

    it("initial snapshot with NEXT status suppresses audible and vibrating alerts", () => {
      const doc = { title: "QueueFlow - Event" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("NEXT", "A12", "tkt-001");

      expect(controller.nextChimes).toBe(0);
      expect(controller.nextVibrations).toBe(0);
      expect(doc.title).toBe("QueueFlow - Event");
    });

    it("transition WAITING -> NEXT fires NEXT chime, vibration, and title alert", () => {
      const doc = { title: "QueueFlow - Clinic" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("WAITING", "A12", "tkt-001");
      expect(controller.nextChimes).toBe(0);

      // Transition to NEXT
      controller.onSnapshot("NEXT", "A12", "tkt-001");
      expect(controller.nextChimes).toBe(1);
      expect(controller.nextVibrations).toBe(1);
      expect(doc.title).toBe("🔔 UP NEXT (A12)! - QueueFlow");
    });

    it("duplicate snapshot with same NEXT status does not re-trigger chime or vibration", () => {
      const doc = { title: "QueueFlow - Clinic" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("WAITING", "A12", "tkt-001");
      controller.onSnapshot("NEXT", "A12", "tkt-001");
      expect(controller.nextChimes).toBe(1);

      // Second snapshot with NEXT
      controller.onSnapshot("NEXT", "A12", "tkt-001");
      expect(controller.nextChimes).toBe(1);
      expect(controller.nextVibrations).toBe(1);
    });

    it("transition NEXT -> CALLED fires CALLED chime, vibration, and updates title alert", () => {
      const doc = { title: "QueueFlow - Clinic" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("WAITING", "A12", "tkt-001");
      controller.onSnapshot("NEXT", "A12", "tkt-001");

      // Transition to CALLED
      controller.onSnapshot("CALLED", "A12", "tkt-001");
      expect(controller.calledChimes).toBe(1);
      expect(controller.calledVibrations).toBe(1);
      expect(doc.title).toBe("🚨 YOUR TURN (A12)! - QueueFlow");
    });

    it("attendee dismiss stops title alert and persists dismissed state", () => {
      const doc = { title: "QueueFlow - Clinic" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("WAITING", "A12", "tkt-001");
      controller.onSnapshot("CALLED", "A12", "tkt-001");

      controller.dismiss("tkt-001", "CALLED");
      expect(controller.isAlertDismissed).toBe(true);
      expect(doc.title).toBe("QueueFlow - Clinic");
      expect(isAlertDismissedByAttendee("tkt-001", "CALLED")).toBe(true);
    });

    it("transition to terminal COMPLETED stops title alert and clears alert storage", () => {
      const doc = { title: "QueueFlow - Clinic" };
      vi.stubGlobal("document", doc);

      const controller = new MockTransitionController();
      controller.onSnapshot("WAITING", "A12", "tkt-001");
      controller.onSnapshot("CALLED", "A12", "tkt-001");

      controller.onSnapshot("COMPLETED", "A12", "tkt-001");
      expect(doc.title).toBe("QueueFlow - Clinic");
      expect(hasAlertBeenTriggered("tkt-001", "CALLED")).toBe(false);
    });
  });
});
