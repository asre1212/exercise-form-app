const prefix = "exercise-form@" + self.registration.scope + ":";
const version = prefix + "exercise-form-v2";
const files = [
  "./",
  "index.html",
  "style.css",
  "app.mjs",
  "analysis.mjs",
  "app.webmanifest",
  "192.png",
  "512.png",
  "maskable-192.png",
  "maskable-512.png",
  "apple-touch-v2.png",
  "favicon-v2.png",
  "pose.task",
  "vision_bundle.mjs",
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
];
self.oninstall = (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(version);
      await c.addAll(
        files.map((path) => new Request(path, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  );
self.onactivate = (e) =>
  e.waitUntil(
    (async () => {
      await self.clients.claim();
      for (const id of await caches.keys())
        if (id.startsWith(prefix) && id !== version)
          await caches.delete(id);
    })(),
  );
self.onfetch = (e) => {
  const r = e.request;
  if (
    r.method === "GET" &&
    files.some((f) => new URL(f, self.registration.scope).href === r.url)
  )
    e.respondWith(
      caches
        .open(version)
        .then((c) => c.match(r))
        .then((response) => response || fetch(r)),
    );
};
