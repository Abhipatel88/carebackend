// Service Worker for Chrome Push Notifications
// Care Capital - Web Push Notification Service Worker

self.addEventListener("push", function (event) {
  console.log("Push notification received:", event);

  const data = event.data ? event.data.json() : {};
  const title = data.title || "Care Capital Notification";
  const options = {
    body: data.message || "You have a new notification",
    icon: data.icon || "/icon.png",
    badge: data.badge || "/badge.png",
    tag: data.tag || "default",
    requireInteraction: data.requireInteraction || false,
    data: data.data || {},
    vibrate: [200, 100, 200],
    timestamp: Date.now(),
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  console.log("Notification clicked:", event);

  event.notification.close();

  const data = event.notification.data;
  let urlToOpen = "/";

  // If notification has investment data, open investment page
  if (data && data.investment_id) {
    urlToOpen = `/admin/investments/view/${data.investment_id}`;
  } else if (data && data.investment_code) {
    // Try to find investment by code (you might need to adjust this)
    urlToOpen = "/admin/investments";
  } else {
    urlToOpen = "/admin";
  }

  event.waitUntil(
    clients
      .matchAll({
        type: "window",
        includeUncontrolled: true,
      })
      .then(function (clientList) {
        // Check if there's already a window/tab open with the target URL
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if (client.url === urlToOpen && "focus" in client) {
            return client.focus();
          }
        }
        // If not, open a new window/tab
        if (clients.openWindow) {
          return clients.openWindow(urlToOpen);
        }
      })
  );
});

self.addEventListener("notificationclose", function (event) {
  console.log("Notification closed:", event);
});

// Handle service worker installation
self.addEventListener("install", function (event) {
  console.log("Service Worker installing...");
  self.skipWaiting();
});

// Handle service worker activation
self.addEventListener("activate", function (event) {
  console.log("Service Worker activating...");
  event.waitUntil(clients.claim());
});
