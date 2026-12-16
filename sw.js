self.addEventListener("push", event => {
  const { name } = event.data.json();
  event.waitUntil(self.registration.showNotification("Pressure · " + name + " traint nu", {
    body: "Ben jij de volgende? Open je groep.",
    tag: "pressure-start",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL("./#group", self.registration.scope).href));
});
