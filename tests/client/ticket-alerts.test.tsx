import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TicketStatusAlert,
} from "@/components/tickets/TicketStatusAlert";
import {
  NotificationPreferences,
} from "@/components/notifications/NotificationPreferences";
import {
  TicketView,
  type TicketData,
  type SessionData,
  type EventSummaryData,
} from "@/components/tickets/TicketView";
import {
  isAudioAlertsEnabled,
  setAudioAlertsEnabled,
  isVibrationAlertsEnabled,
  setVibrationAlertsEnabled,
  isVibrationSupported,
  unlockAudioContext,
  playGettingCloserChime,
  playNextInLineChime,
  playCalledChime,
  triggerGettingCloserVibration,
  triggerNextVibration,
  triggerCalledVibration,
  startTitleFlashing,
  stopTitleFlashing,
  resolveProximityTier,
  hasProximityAlertBeenTriggered,
  markProximityAlertTriggered,
  isProximityAlertDismissed,
  dismissProximityAlert,
  getNotificationCategoryPreferences,
  setNotificationCategoryPreferences,
  hasAlertBeenTriggered,
  markAlertTriggered,
  isAlertDismissedByAttendee,
  dismissAlertForAttendee,
  clearAlertStateForTicket,
  _resetAudioContextForTesting,
  type ProximityAlertType,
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

  describe("Phase 10 — Task 10.2: Progressive In-App Queue Proximity Alerts & Notification Settings UI", () => {
    describe("Proximity Tier Resolution (resolveProximityTier)", () => {
      it("resolves peopleAhead === 2 while WAITING to Tier 1 (CLOSER)", () => {
        const result = resolveProximityTier(2, "WAITING");
        expect(result).toEqual({ tier: 1, alertType: "CLOSER" });
      });

      it("resolves peopleAhead === 1 while WAITING to Tier 2 (NEXT)", () => {
        const result = resolveProximityTier(1, "WAITING");
        expect(result).toEqual({ tier: 2, alertType: "NEXT" });
      });

      it("resolves peopleAhead === 0 while WAITING to Tier 2 (NEXT) — NEVER CALLED", () => {
        const result = resolveProximityTier(0, "WAITING");
        expect(result).toEqual({ tier: 2, alertType: "NEXT" });
        expect(result.tier).not.toBe(3);
        expect(result.alertType).not.toBe("CALLED");
      });

      it("resolves status === 'NEXT' to Tier 2 (NEXT) regardless of peopleAhead", () => {
        expect(resolveProximityTier(null, "NEXT")).toEqual({ tier: 2, alertType: "NEXT" });
        expect(resolveProximityTier(0, "NEXT")).toEqual({ tier: 2, alertType: "NEXT" });
        expect(resolveProximityTier(5, "NEXT")).toEqual({ tier: 2, alertType: "NEXT" });
      });

      it("resolves authoritative status === 'CALLED' strictly to Tier 3 (CALLED)", () => {
        expect(resolveProximityTier(0, "CALLED")).toEqual({ tier: 3, alertType: "CALLED" });
        expect(resolveProximityTier(null, "CALLED")).toEqual({ tier: 3, alertType: "CALLED" });
        expect(resolveProximityTier(2, "CALLED")).toEqual({ tier: 3, alertType: "CALLED" });
      });

      it("resolves peopleAhead >= 3 while WAITING to Tier 0 (NONE)", () => {
        expect(resolveProximityTier(3, "WAITING")).toEqual({ tier: 0, alertType: "NONE" });
        expect(resolveProximityTier(10, "WAITING")).toEqual({ tier: 0, alertType: "NONE" });
      });

      it("resolves terminal statuses to Tier 0 (NONE)", () => {
        expect(resolveProximityTier(0, "COMPLETED")).toEqual({ tier: 0, alertType: "NONE" });
        expect(resolveProximityTier(0, "CANCELLED")).toEqual({ tier: 0, alertType: "NONE" });
        expect(resolveProximityTier(0, "SKIPPED")).toEqual({ tier: 0, alertType: "NONE" });
        expect(resolveProximityTier(null, "NO_SHOW")).toEqual({ tier: 0, alertType: "NONE" });
      });
    });

    describe("Level 1 Chime & Vibration Patterns", () => {
      it("synthesizes single gentle chime note (D5 587Hz) for Level 1 Getting Closer", () => {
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

        const mockDestination = {};
        const mockAudioContextInstance = {
          state: "running",
          currentTime: 10,
          createOscillator: vi.fn(() => mockOscillator),
          createGain: vi.fn(() => mockGain),
          destination: mockDestination,
          resume: vi.fn().mockResolvedValue(undefined),
        };

        vi.stubGlobal("window", {
          AudioContext: vi.fn(() => mockAudioContextInstance),
        });

        playGettingCloserChime();

        expect(mockAudioContextInstance.createOscillator).toHaveBeenCalled();
        expect(mockSetValueAtTime).toHaveBeenCalledWith(587.33, 10);
        expect(mockStart).toHaveBeenCalledWith(10);
        expect(mockStop).toHaveBeenCalledWith(10.45);
      });

      it("triggers 100ms vibration pattern for Level 1 Getting Closer", () => {
        const mockVibrate = vi.fn().mockReturnValue(true);
        vi.stubGlobal("navigator", { vibrate: mockVibrate });

        triggerGettingCloserVibration();
        expect(mockVibrate).toHaveBeenCalledWith([100]);
      });

      it("allows force option to preview sound even when sound is muted", () => {
        setAudioAlertsEnabled(false);
        expect(isAudioAlertsEnabled()).toBe(false);

        const mockSetValueAtTime = vi.fn();
        const mockAudioContextInstance = {
          state: "running",
          currentTime: 0,
          createOscillator: vi.fn(() => ({
            type: "sine",
            frequency: { setValueAtTime: mockSetValueAtTime, exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
            start: vi.fn(),
            stop: vi.fn(),
          })),
          createGain: vi.fn(() => ({
            gain: { setValueAtTime: mockSetValueAtTime, exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
          })),
          destination: {},
          resume: vi.fn().mockResolvedValue(undefined),
        };

        vi.stubGlobal("window", { AudioContext: vi.fn(() => mockAudioContextInstance) });

        // Normal chime suppressed
        playGettingCloserChime();
        expect(mockAudioContextInstance.createOscillator).not.toHaveBeenCalled();

        // Forced preview succeeds
        playGettingCloserChime({ force: true });
        expect(mockAudioContextInstance.createOscillator).toHaveBeenCalled();
      });

      it("allows force option to preview vibration even when vibration is disabled", () => {
        setVibrationAlertsEnabled(false);
        expect(isVibrationAlertsEnabled()).toBe(false);

        const mockVibrate = vi.fn().mockReturnValue(true);
        vi.stubGlobal("navigator", { vibrate: mockVibrate });

        // Normal vibration suppressed
        triggerGettingCloserVibration();
        expect(mockVibrate).not.toHaveBeenCalled();

        // Forced preview succeeds
        triggerGettingCloserVibration({ force: true });
        expect(mockVibrate).toHaveBeenCalledWith([100]);
      });
    });

    describe("Independent Sound and Vibration Preferences", () => {
      it("manages vibration preferences independently from audio preferences", () => {
        expect(isVibrationAlertsEnabled()).toBe(true);
        expect(isAudioAlertsEnabled()).toBe(true);

        // Turn off vibration only
        setVibrationAlertsEnabled(false);
        expect(isVibrationAlertsEnabled()).toBe(false);
        expect(isAudioAlertsEnabled()).toBe(true);

        // Turn off audio only
        setAudioAlertsEnabled(false);
        expect(isVibrationAlertsEnabled()).toBe(false);
        expect(isAudioAlertsEnabled()).toBe(false);

        // Turn vibration back on while audio is still off
        setVibrationAlertsEnabled(true);
        expect(isVibrationAlertsEnabled()).toBe(true);
        expect(isAudioAlertsEnabled()).toBe(false);
      });

      it("detects vibration support accurately via isVibrationSupported()", () => {
        vi.stubGlobal("navigator", {});
        expect(isVibrationSupported()).toBe(false);

        vi.stubGlobal("navigator", { vibrate: vi.fn() });
        expect(isVibrationSupported()).toBe(true);
      });

      it("manages notification category preferences", () => {
        const defaults = getNotificationCategoryPreferences();
        expect(defaults.queueProximity).toBe(true);
        expect(defaults.announcements).toBe(true);
        expect(defaults.appointmentReminders).toBe(true);

        setNotificationCategoryPreferences({
          ...defaults,
          queueProximity: false,
        });

        const updated = getNotificationCategoryPreferences();
        expect(updated.queueProximity).toBe(false);
        expect(updated.announcements).toBe(true);
        expect(updated.appointmentReminders).toBe(true);
      });
    });

    describe("Proximity Deduplication & Session Tracking", () => {
      it("records and checks triggered proximity alert tiers per ticket", () => {
        expect(hasProximityAlertBeenTriggered("tkt-001", 1)).toBe(false);
        expect(hasProximityAlertBeenTriggered("tkt-001", 2)).toBe(false);

        markProximityAlertTriggered("tkt-001", 1);
        expect(hasProximityAlertBeenTriggered("tkt-001", 1)).toBe(true);
        expect(hasProximityAlertBeenTriggered("tkt-001", 2)).toBe(false);

        markProximityAlertTriggered("tkt-001", 2);
        expect(hasProximityAlertBeenTriggered("tkt-001", 2)).toBe(true);
      });

      it("records and checks dismissed proximity alert types per ticket", () => {
        expect(isProximityAlertDismissed("tkt-001", "CLOSER")).toBe(false);

        dismissProximityAlert("tkt-001", "CLOSER");
        expect(isProximityAlertDismissed("tkt-001", "CLOSER")).toBe(true);
        expect(isProximityAlertDismissed("tkt-001", "NEXT")).toBe(false);
      });
    });

    describe("TicketStatusAlert UI Component — Level 1 CLOSER", () => {
      it("renders Level 1 Getting Closer banner with polite ARIA role and people ahead indicator", () => {
        const html = renderToStaticMarkup(
          <TicketStatusAlert
            status="CLOSER"
            peopleAhead={2}
            displayToken="A42"
            soundEnabled={true}
            onToggleSound={() => {}}
            onOpenPreferences={() => {}}
            onDismiss={() => {}}
          />
        );

        expect(html).toContain('role="status"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('data-testid="ticket-closer-heading"');
        expect(html).toContain("You&#x27;re Getting Closer!");
        expect(html).toContain("2 people ahead");
        expect(html).toContain('aria-label="Open alert preferences"');
      });
    });

    describe("NotificationPreferences UI Component", () => {
      it("renders Notification Preferences modal when open", () => {
        const html = renderToStaticMarkup(
          <NotificationPreferences
            isOpen={true}
            onClose={() => {}}
            soundEnabled={true}
            onToggleSound={() => {}}
            vibrationEnabled={true}
            onToggleVibration={() => {}}
          />
        );

        expect(html).toContain("Alert &amp; Notification Settings");
        expect(html).toContain("Audio Chimes");
        expect(html).toContain("Getting Closer");
        expect(html).toContain("Up Next");
        expect(html).toContain("Your Turn");
        expect(html).toContain("Preview Sound");
        expect(html).toContain("Notification Categories");
      });

      it("renders nothing when isOpen is false", () => {
        const html = renderToStaticMarkup(
          <NotificationPreferences
            isOpen={false}
            onClose={() => {}}
            soundEnabled={true}
            onToggleSound={() => {}}
            vibrationEnabled={true}
            onToggleVibration={() => {}}
          />
        );

        expect(html).toBe("");
      });
    });

    describe("Progressive Transition State Machine (TicketClient Proximity Logic)", () => {
      class MockProximityTransitionController {
        prevStatus: string | null = null;
        highestTier = 0;
        isInitialEvaluation = true;
        isAlertDismissed = false;
        activeAlertType: ProximityAlertType = "NONE";

        closerChimes = 0;
        closerVibrations = 0;
        nextChimes = 0;
        nextVibrations = 0;
        calledChimes = 0;
        calledVibrations = 0;
        stopTitleAlert: (() => void) | null = null;

        evaluate(peopleAhead: number | null, status: string, displayToken: string, ticketId: string) {
          if (["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "RESCHEDULED"].includes(status)) {
            this.stopTitleAlert?.();
            this.stopTitleAlert = null;
            this.activeAlertType = "NONE";
            this.isAlertDismissed = false;
            clearAlertStateForTicket(ticketId);
            this.highestTier = 0;
            this.prevStatus = status;
            return;
          }

          const { tier, alertType } = resolveProximityTier(peopleAhead, status);

          if (this.isInitialEvaluation) {
            this.isInitialEvaluation = false;
            this.highestTier = tier;
            this.prevStatus = status;
            if (tier > 0) {
              this.activeAlertType = alertType;
              this.isAlertDismissed = isProximityAlertDismissed(ticketId, alertType);
            }
            return;
          }

          if (tier > this.highestTier) {
            this.highestTier = tier;
            this.activeAlertType = alertType;
            this.isAlertDismissed = false;

            if (!hasProximityAlertBeenTriggered(ticketId, tier)) {
              markProximityAlertTriggered(ticketId, tier);

              if (tier === 1) {
                this.closerChimes++;
                this.closerVibrations++;
                this.stopTitleAlert?.();
                this.stopTitleAlert = startTitleFlashing("CLOSER", displayToken);
              } else if (tier === 2) {
                this.nextChimes++;
                this.nextVibrations++;
                this.stopTitleAlert?.();
                this.stopTitleAlert = startTitleFlashing("NEXT", displayToken);
              } else if (tier === 3) {
                this.calledChimes++;
                this.calledVibrations++;
                this.stopTitleAlert?.();
                this.stopTitleAlert = startTitleFlashing("CALLED", displayToken);
              }
            }
          } else if (status === "CALLED" && this.prevStatus !== "CALLED") {
            this.highestTier = 3;
            this.activeAlertType = "CALLED";
            this.isAlertDismissed = false;

            if (!hasProximityAlertBeenTriggered(ticketId, 3)) {
              markProximityAlertTriggered(ticketId, 3);
              this.calledChimes++;
              this.calledVibrations++;
              this.stopTitleAlert?.();
              this.stopTitleAlert = startTitleFlashing("CALLED", displayToken);
            }
          }

          this.prevStatus = status;
        }

        dismiss(ticketId: string, alertType: ProximityAlertType) {
          this.isAlertDismissed = true;
          this.stopTitleAlert?.();
          this.stopTitleAlert = null;
          stopTitleFlashing();
          dismissProximityAlert(ticketId, alertType);
        }
      }

      it("initial snapshot with 3 people ahead suppresses alerts", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");

        expect(ctrl.closerChimes).toBe(0);
        expect(ctrl.nextChimes).toBe(0);
        expect(ctrl.calledChimes).toBe(0);
        expect(ctrl.activeAlertType).toBe("NONE");
        expect(doc.title).toBe("QueueFlow - Event");
      });

      it("queue advance from 3 to 2 people ahead triggers Level 1 Getting Closer", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");

        // Advance to 2 ahead
        ctrl.evaluate(2, "WAITING", "A10", "tkt-001");
        expect(ctrl.closerChimes).toBe(1);
        expect(ctrl.closerVibrations).toBe(1);
        expect(ctrl.activeAlertType).toBe("CLOSER");
        expect(doc.title).toBe("🔔 2 AHEAD (A10)! - QueueFlow");
      });

      it("queue advance from 2 to 1 person ahead triggers Level 2 Up Next", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");
        ctrl.evaluate(2, "WAITING", "A10", "tkt-001");

        // Advance to 1 ahead
        ctrl.evaluate(1, "WAITING", "A10", "tkt-001");
        expect(ctrl.nextChimes).toBe(1);
        expect(ctrl.nextVibrations).toBe(1);
        expect(ctrl.activeAlertType).toBe("NEXT");
        expect(doc.title).toBe("🔔 UP NEXT (A10)! - QueueFlow");
      });

      it("queue advance from 1 to 0 people ahead while still WAITING does NOT trigger CALLED", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");
        ctrl.evaluate(1, "WAITING", "A10", "tkt-001");

        // Advance to 0 ahead while WAITING
        ctrl.evaluate(0, "WAITING", "A10", "tkt-001");
        expect(ctrl.calledChimes).toBe(0);
        expect(ctrl.calledVibrations).toBe(0);
        expect(ctrl.activeAlertType).toBe("NEXT");
        expect(doc.title).toBe("🔔 UP NEXT (A10)! - QueueFlow");
      });

      it("host calling ticket triggers Level 3 CALLED alert", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");
        ctrl.evaluate(0, "WAITING", "A10", "tkt-001");

        // Host calls attendee
        ctrl.evaluate(0, "CALLED", "A10", "tkt-001");
        expect(ctrl.calledChimes).toBe(1);
        expect(ctrl.calledVibrations).toBe(1);
        expect(ctrl.activeAlertType).toBe("CALLED");
        expect(doc.title).toBe("🚨 YOUR TURN (A10)! - QueueFlow");
      });

      it("direct jump from 4+ people ahead directly to 0 people ahead triggers Tier 2 without claiming CALLED", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(5, "WAITING", "A10", "tkt-001");

        // Direct jump to 0 people ahead (e.g. people ahead were skipped)
        ctrl.evaluate(0, "WAITING", "A10", "tkt-001");
        expect(ctrl.nextChimes).toBe(1);
        expect(ctrl.nextVibrations).toBe(1);
        expect(ctrl.calledChimes).toBe(0);
        expect(ctrl.calledVibrations).toBe(0);
        expect(ctrl.activeAlertType).toBe("NEXT");
        expect(doc.title).toBe("🔔 UP NEXT (A10)! - QueueFlow");
      });

      it("direct jump from 4+ people ahead directly to CALLED triggers Level 3 chime and vibration", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(5, "WAITING", "A10", "tkt-001");

        // Direct jump to CALLED
        ctrl.evaluate(0, "CALLED", "A10", "tkt-001");
        expect(ctrl.calledChimes).toBe(1);
        expect(ctrl.calledVibrations).toBe(1);
        expect(ctrl.activeAlertType).toBe("CALLED");
        expect(doc.title).toBe("🚨 YOUR TURN (A10)! - QueueFlow");
      });

      it("attendee dismiss stops title alert and persists dismissed state", () => {
        const doc = { title: "QueueFlow - Event" };
        vi.stubGlobal("document", doc);

        const ctrl = new MockProximityTransitionController();
        ctrl.evaluate(3, "WAITING", "A10", "tkt-001");
        ctrl.evaluate(2, "WAITING", "A10", "tkt-001");

        expect(ctrl.activeAlertType).toBe("CLOSER");
        expect(ctrl.isAlertDismissed).toBe(false);

        ctrl.dismiss("tkt-001", "CLOSER");
        expect(ctrl.isAlertDismissed).toBe(true);
        expect(doc.title).toBe("QueueFlow - Event");
        expect(isProximityAlertDismissed("tkt-001", "CLOSER")).toBe(true);
      });
    });
  });
});
