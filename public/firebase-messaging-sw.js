// QueueFlow - Firebase Cloud Messaging Service Worker (Task 10.3)

// 1. Import Firebase Compat libraries for Service Worker
importScripts("https://www.gstatic.com/firebasejs/11.0.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.0.1/firebase-messaging-compat.js");

// 2. Initialize Firebase in Service Worker
// Standard Web Push requires the Firebase project credentials to handle background FCM tokens.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Configure Firebase Messaging if scripts loaded successfully
try {
  // Read config from service worker URL query params or fallback
  const swUrl = new URL(self.location.href);
  const apiKey = swUrl.searchParams.get("apiKey") || "";
  const projectId = swUrl.searchParams.get("projectId") || "";
  const messagingSenderId = swUrl.searchParams.get("messagingSenderId") || "";
  const appId = swUrl.searchParams.get("appId") || "";

  if (messagingSenderId) {
    firebase.initializeApp({
      apiKey,
      projectId,
      messagingSenderId,
      appId,
    });

    const messaging = firebase.messaging();

    messaging.onBackgroundMessage((payload) => {
      const notificationTitle = payload.notification?.title || payload.data?.title || "QueueFlow";
      const notificationOptions = {
        body: payload.notification?.body || payload.data?.body || "You have an update on your queue status.",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: {
          url: payload.data?.url || payload.fcmOptions?.link || "/",
          ...payload.data,
        },
      };

      self.registration.showNotification(notificationTitle, notificationOptions);
    });
  }
} catch {
  // If compat SDK throws, fall back to native Push API listeners below
}

// 3. Fallback native Push API event listener
self.addEventListener("push", (event) => {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const title = payload.notification?.title || payload.data?.title || "QueueFlow";
    const body = payload.notification?.body || payload.data?.body || "Queue update received.";
    const url = payload.data?.url || payload.fcmOptions?.link || "/";

    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url },
      })
    );
  } catch {
    // If payload is plain text
    const text = event.data.text();
    event.waitUntil(
      self.registration.showNotification("QueueFlow Alert", {
        body: text,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url: "/" },
      })
    );
  }
});

// 4. Notification Click: Deep-link to ticket or event page
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetPath = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      const origin = self.location.origin;
      const targetUrl = new URL(targetPath, origin).href;

      // Check if an existing QueueFlow window is already open
      for (const client of clientList) {
        if (client.url === targetUrl && "focus" in client) {
          return client.focus();
        }
      }

      // If a QueueFlow window is open at a different URL, navigate it
      for (const client of clientList) {
        if ("navigate" in client && "focus" in client) {
          client.focus();
          return client.navigate(targetUrl);
        }
      }

      // Otherwise open a new window
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
