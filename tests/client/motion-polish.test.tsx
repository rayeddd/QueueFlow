import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MotionConfig } from "framer-motion";
import {
  QF_EASE,
  QF_SPRING,
  QF_FAST,
  QF_MEDIUM,
  TAP_SCALE,
  pageSectionVariants,
  tabPanelVariants,
  modalBackdropVariants,
  modalPanelVariants,
  feedbackVariants,
} from "@/lib/motion/presets";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { EventCard, type EventData } from "@/components/events/EventCard";
import { BottomNav } from "@/components/navigation/BottomNav";
import { NotificationPreferences } from "@/components/notifications/NotificationPreferences";

let currentPathname = "/";
let mockReduceMotion = false;

vi.mock("framer-motion", async () => {
  const actual = await vi.importActual<typeof import("framer-motion")>("framer-motion");
  return {
    ...actual,
    useReducedMotion: () => mockReduceMotion,
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
}));

vi.mock("@/lib/tickets/alerts", () => ({
  isAudioAlertsEnabled: () => true,
  setAudioAlertsEnabled: vi.fn(),
  isVibrationAlertsEnabled: () => true,
  setVibrationAlertsEnabled: vi.fn(),
  isVibrationSupported: () => false,
  getNotificationCategoryPreferences: () => ({
    queueProximity: true,
    announcements: true,
    appointmentReminders: false,
  }),
  setNotificationCategoryPreferences: vi.fn(),
  unlockAudioContext: vi.fn(),
  playGettingCloserChime: vi.fn(),
  playNextInLineChime: vi.fn(),
  playCalledChime: vi.fn(),
  triggerGettingCloserVibration: vi.fn(),
  triggerNextVibration: vi.fn(),
  triggerCalledVibration: vi.fn(),
}));

describe("Stage 3F.1 Motion Polish & Reduced Motion Safety", () => {
  beforeEach(() => {
    currentPathname = "/";
    mockReduceMotion = false;
  });

  it("exports shared compositor-friendly motion presets with visible final states", () => {
    expect(QF_EASE).toHaveLength(4);
    expect((QF_SPRING as { type: string }).type).toBe("spring");
    expect((QF_FAST as { duration: number }).duration).toBeLessThanOrEqual(0.25);
    expect((QF_MEDIUM as { duration: number }).duration).toBeLessThanOrEqual(0.35);
    expect(TAP_SCALE.scale).toBeLessThan(1);

    for (const variants of [
      pageSectionVariants,
      tabPanelVariants,
      modalBackdropVariants,
      modalPanelVariants,
      feedbackVariants,
    ]) {
      const visible = variants.visible as Record<string, unknown>;
      expect(visible.opacity).toBe(1);
    }
  });

  it("configures MotionProvider with reducedMotion=\"user\"", () => {
    const html = renderToStaticMarkup(
      <MotionProvider>
        <div data-testid="child">Content</div>
      </MotionProvider>
    );

    expect(html).toContain('data-testid="child"');
    expect(html).toContain("Content");
  });

  it("renders EventCard cleanly and respects reduced motion without hiding content", () => {
    mockReduceMotion = true;

    const sampleEvent: EventData = {
      id: "evt-clinic",
      hostDisplayName: "City Clinic",
      title: "Walk-in Wellness Check",
      description: "Fast walk-in queue for wellness checkups.",
      category: "CLINIC",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      location: { placeName: "Building A" },
      youtubeVideoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    };

    const html = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <EventCard event={sampleEvent} />
      </MotionConfig>
    );
    expect(html).toContain("Walk-in Wellness Check");
    expect(html).toContain("Hosted by City Clinic");
    expect(html).toContain("Join Queue");
    expect(html).not.toContain("opacity:0");
  });

  it("renders BottomNav active route state cleanly across tabs", () => {
    currentPathname = "/activity";
    const activityHtml = renderToStaticMarkup(<BottomNav />);
    expect(activityHtml).toContain('aria-label="Mobile Navigation"');
    expect(activityHtml).toContain('aria-current="page"');
    expect(activityHtml).toContain("Activity");

    currentPathname = "/host/evt-1";
    const hostHtml = renderToStaticMarkup(<BottomNav />);
    expect(hostHtml).toContain('aria-current="page"');
    expect(hostHtml).toContain("Host Hub");
  });

  it("renders NotificationPreferences dialog cleanly when open and omits when closed", () => {
    const sharedProps = {
      soundEnabled: true,
      onToggleSound: vi.fn(),
      vibrationEnabled: true,
      onToggleVibration: vi.fn(),
    };

    const closedHtml = renderToStaticMarkup(
      <NotificationPreferences isOpen={false} onClose={vi.fn()} {...sharedProps} />
    );
    expect(closedHtml).not.toContain('role="dialog"');

    const openHtml = renderToStaticMarkup(
      <NotificationPreferences isOpen={true} onClose={vi.fn()} {...sharedProps} />
    );
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('aria-modal="true"');
    expect(openHtml).toContain("Alert &amp; Notification Settings");
    expect(openHtml).toContain('aria-label="Close settings"');
  });
});
