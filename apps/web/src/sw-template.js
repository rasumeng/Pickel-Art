// Pickel Art service worker. Built into dist/sw.js by vite.config.ts.
//
// Why it exists: the iPad loads the app from your PC. Without this, tapping the
// home-screen icon while the PC is off shows Safari's "can't open the page".
// With it, the app itself opens from the iPad's cache and can tell you what's
// wrong, show the setup guide, and connect the moment the PC is back.
//
// Rules:
// - Your art is never cached: /api and /ws always go to the PC.
// - The page itself is network-first, so an updated app on the PC is picked
//   up on the next open. It falls back to the cached copy after a few seconds.
// - Built files have content hashes in their names, so cache-first is safe.

const VERSION = "__VERSION__";
const FILES = [] /* __FILES__ */;
const CACHE = `pickel-${VERSION}`;
const PAGE_TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("pickel-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/ws") return;

  if (req.mode === "navigate") {
    event.respondWith(page(req));
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? fetch(req)));
});

async function page(req) {
  const cache = await caches.open(CACHE);
  const network = fetch(req).then((res) => {
    if (res.ok) void cache.put("/index.html", res.clone());
    return res;
  });
  network.catch(() => {});
  const timeout = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS));
  let res;
  try {
    res = await Promise.race([network, timeout]);
  } catch {
    // PC or Tailscale unreachable.
  }
  // A 502 from Tailscale means the PC is on but Pickel Art isn't running.
  if (res?.ok) return res;
  return (await cache.match("/index.html")) ?? res ?? network;
}
