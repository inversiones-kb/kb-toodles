// Only job: show the morning notification and open the "Hoy" board. No caching, no offline mode.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("Toodles", { body: "Tienes pendientes por revisar hoy.", icon: "/logo.svg", tag: "hoy" }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/la-fria/dashboard/hoy"));
});
