import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isPushSupported,
  getNotificationPermission,
  requestBrowserPushToken,
} from "@/lib/notifications/messaging";
import {
  NotificationPreferences,
} from "@/components/notifications/NotificationPreferences";

describe("Phase 10 — Task 10.3: Browser Push & Notification UI", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("Push API Support & Permission Detection", () => {
    it("returns false from isPushSupported when PushManager is absent", async () => {
      // Running in standard Node test environment without PushManager
      const supported = await isPushSupported();
      expect(supported).toBe(false);
    });

    it("returns 'unsupported' from getNotificationPermission when Notification API is absent", () => {
      const permission = getNotificationPermission();
      expect(permission).toBe("unsupported");
    });

    it("returns permission state safely when window.Notification exists", () => {
      vi.stubGlobal("window", { Notification: { permission: "granted" } });
      vi.stubGlobal("Notification", { permission: "granted" });
      expect(getNotificationPermission()).toBe("granted");
    });

    it("fails gracefully with error when requestBrowserPushToken is called on unsupported platform", async () => {
      const result = await requestBrowserPushToken();
      expect(result.token).toBeNull();
      expect(result.permission).toBe("unsupported");
      expect(result.error).toContain("Browser push notifications are not supported");
    });
  });

  describe("NotificationPreferences Component Rendering (Push Features)", () => {
    it("renders Browser Push Notifications section with Web Push badge and description", () => {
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

      expect(html).toContain("Browser Push Notifications");
      expect(html).toContain("Web Push");
      expect(html).toContain("Interactive Alert Previews");
      expect(html).toContain("Notification Categories");
    });

    it("renders alert delivery explanatory note with background push guidance", () => {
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

      expect(html).toContain("Alert Delivery:");
      expect(html).toContain("Real-time chimes, vibration, visual banners, and tab title flashing");
    });

    it("does not render modal contents when isOpen is false", () => {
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
});
