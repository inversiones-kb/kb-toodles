// Only job: show a notification (the morning one, or a large expense) and open where it says (default: the "Hoy" board). No caching, no offline mode.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // An unreadable message still has to show something.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Toodles", {
      body: message.body || "Tienes pendientes por revisar hoy.",
      icon: "/icon.png",
      tag: message.tag || "hoy",
      data: { url: message.url || "/la-fria/dashboard/hoy" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow((event.notification.data && event.notification.data.url) || "/la-fria/dashboard/hoy"));
});
