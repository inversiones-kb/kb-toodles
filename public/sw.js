// Only job: show the morning notification and open the "Hoy" board. No caching, no offline mode.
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
      tag: "hoy",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/la-fria/dashboard/hoy"));
});
