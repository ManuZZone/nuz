// Network only: never cache terminal traffic, credentials, API state or dev assets.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workspace is unavailable</title><body style="font:16px system-ui;background:#edf3ef;color:#164e3c;padding:10vh 8vw"><h1>Workspace is unavailable</h1><p>Start the local dashboard and try again.</p><p><code>workspace dashboard start</code></p><button onclick="location.reload()">Try again</button></body></html>`, {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
