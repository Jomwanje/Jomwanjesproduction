const CACHE_NAME = "jomwanje-client-portal-v8";
const SHELL_FILES = [
  "./account.html",
  "./account.css",
  "./account.js",
  "./manifest.webmanifest",
  "./script.js",
  "./client-portal-config.js",
  "./domains.html",
  "./domains.css",
  "./domains.js",
  "./blog.html",
  "./blog-post.html",
  "./blog-subscription.html",
  "./blog.css",
  "./blog.js",
  "./blog-signup.js",
  "./blog-post.js",
  "./blog-subscription.js",
  "./style.css",
  "./assets/logo.jpg",
  "./assets/favicon.png",
  "./assets/client-referral-rewards.jpg",
  "./assets/app-icon-192.png",
  "./assets/app-icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const requestUrl = new URL(event.request.url);
  if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin) return;
  if (!SHELL_FILES.some((file) => new URL(file, self.location.href).pathname === requestUrl.pathname)) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(event.request)) || Response.error())
  );
});

self.addEventListener("push", (event) => {
  let notification = {
    title: "New project reply",
    body: "Jomwanje's Productions replied to your conversation.",
    url: "./account.html"
  };
  if (event.data) {
    try {
      notification = { ...notification, ...event.data.json() };
    } catch (error) {
      console.error("Could not parse the project notification payload.", error);
    }
  }
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      icon: "./assets/app-icon-192.png",
      badge: "./assets/favicon.png",
      data: { url: notification.url },
      tag: "project-reply"
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "./account.html", self.location.href);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((client) => new URL(client.url).origin === targetUrl.origin);
      if (existing) {
        existing.navigate(targetUrl.href);
        return existing.focus();
      }
      return self.clients.openWindow(targetUrl.href);
    })
  );
});
