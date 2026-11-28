// Service worker — makes the app installable, fast and usable on a weak connection.
//  • Our own files:  network-first (3 s), cached copy as fallback  => updates show immediately, offline still opens
//  • Firebase SDK / fonts: cache-first (versioned URLs never change) => instant start
//  • Firestore / Auth / Cloudinary API calls are NOT touched (Firestore has its own offline cache)
const VERSION = "v2";
const SHELL = `cc-shell-${VERSION}`;
const CDN = "cc-cdn-v1";

const PRECACHE = [
  "./", "index.html", "setup.html", "config.js", "manifest.json", "css/style.css",
  "icons/icon-192.png", "icons/icon-512.png",
  "core/app.js", "core/cfg.js", "core/firebase.js", "core/i18n.js", "core/strings.js", "core/ui.js", "core/auth.js",
  "core/icons.js", "core/pwa.js", "core/cloudinary.js", "core/feeutil.js", "core/setup.js",
  "modules/dashboard.js", "modules/students.js", "modules/batches.js", "modules/attendance.js", "modules/fees.js", "modules/requests.js", "modules/users.js",
  "portal/home.js", "portal/attendance.js", "portal/fees.js", "portal/routine.js", "portal/profile.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL).then((c) => Promise.all(PRECACHE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== CDN).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // CDN assets that are versioned and immutable (Firebase SDK) or stable (Google Fonts)
  if (/gstatic\.com\/firebasejs\//.test(url.href) || url.hostname === "fonts.gstatic.com" || url.hostname === "fonts.googleapis.com") {
    e.respondWith(
      caches.open(CDN).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") c.put(req, res.clone()).catch(() => {});
        return res;
      })
    );
    return;
  }

  if (url.origin !== location.origin) return; // Firestore, Auth, Cloudinary, images: leave alone

  e.respondWith(
    withTimeout(fetch(req), 3000)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)).catch(() => {}); }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === "navigate") return (await caches.match("index.html")) || Response.error();
        return Response.error();
      })
  );
});
