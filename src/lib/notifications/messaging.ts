"use client";

import { getFirebaseClient } from "@/lib/firebase/client";

export type PushPermissionStatus = "granted" | "denied" | "default" | "unsupported";

/**
 * Checks whether the current browser and platform support Service Workers, Push API,
 * and Firebase Cloud Messaging.
 */
export async function isPushSupported(): Promise<boolean> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  const hasNativeApis =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  if (!hasNativeApis) {
    return false;
  }

  try {
    const { isSupported } = await import("firebase/messaging");
    return await isSupported();
  } catch {
    return false;
  }
}

/**
 * Returns the current Notification permission state.
 */
export function getNotificationPermission(): PushPermissionStatus {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

/**
 * Registers the root-scoped Firebase Messaging service worker with Firebase credentials.
 */
export async function registerMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const { app } = getFirebaseClient();
    const options = app.options;

    // Pass public non-sensitive config to SW URL so it can initialize Firebase Messaging
    const swParams = new URLSearchParams({
      apiKey: options.apiKey || "",
      projectId: options.projectId || "",
      messagingSenderId: options.messagingSenderId || "",
      appId: options.appId || "",
    });

    const swUrl = `/firebase-messaging-sw.js?${swParams.toString()}`;
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope: "/",
    });
    return registration;
  } catch (err) {
    console.error("Failed to register Firebase Messaging service worker:", err);
    return null;
  }
}

/**
 * Requests browser push permission following an explicit user action, registers the service worker,
 * and fetches the client's FCM device registration token.
 */
export async function requestBrowserPushToken(): Promise<{
  token: string | null;
  permission: PushPermissionStatus;
  error?: string;
}> {
  const supported = await isPushSupported();
  if (!supported) {
    return { token: null, permission: "unsupported", error: "Browser push notifications are not supported on this device." };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return { token: null, permission };
    }

    const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
    if (!vapidKey) {
      console.warn("NEXT_PUBLIC_FIREBASE_VAPID_KEY is not set. Web Push cannot retrieve an FCM token without a VAPID key.");
      return {
        token: null,
        permission: "granted",
        error: "Web Push VAPID key is missing. Please configure NEXT_PUBLIC_FIREBASE_VAPID_KEY.",
      };
    }

    const swRegistration = await registerMessagingServiceWorker();
    if (!swRegistration) {
      return {
        token: null,
        permission: "granted",
        error: "Failed to register background push service worker.",
      };
    }

    const { getMessaging, getToken } = await import("firebase/messaging");
    const { app } = getFirebaseClient();
    const messaging = getMessaging(app);

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swRegistration,
    });

    return { token, permission: "granted" };
  } catch (err) {
    console.error("Error retrieving FCM browser push token:", err);
    return {
      token: null,
      permission: getNotificationPermission(),
      error: err instanceof Error ? err.message : "Failed to obtain push token.",
    };
  }
}

/**
 * Registers a foreground message handler for when an alert arrives while the user
 * actively has a QueueFlow tab open.
 */
export async function setupForegroundPushListener(
  onPayload: (payload: { title?: string; body?: string; data?: Record<string, string> }) => void
): Promise<(() => void) | null> {
  const supported = await isPushSupported();
  if (!supported) return null;

  try {
    const { getMessaging, onMessage } = await import("firebase/messaging");
    const { app } = getFirebaseClient();
    const messaging = getMessaging(app);

    const unsubscribe = onMessage(messaging, (payload) => {
      onPayload({
        title: payload.notification?.title || payload.data?.title,
        body: payload.notification?.body || payload.data?.body,
        data: payload.data,
      });
    });

    return unsubscribe;
  } catch (err) {
    console.warn("Foreground FCM listener could not be registered:", err);
    return null;
  }
}

