// Guarda solo la aplicación para abrirla sin internet. Los datos de la tienda nunca pasan por este caché.
const CACHE = 'ml-2', FIJOS = ['/inter-tight-latin.woff2', '/logo.svg', '/icono-192.png', '/zxing.wasm'];
async function guardar() {
  const r = await fetch('/', { cache: 'no-store' });
  if (!r.ok) throw new Error('sin portada');
  const c = await caches.open(CACHE), partes = [...(await r.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  // Primero los archivos y al final la portada: nunca queda una portada que apunte a archivos que faltan.
  await c.addAll([...partes, ...FIJOS]);
  await c.put('/', r);
  for (const k of await c.keys()) { const p = new URL(k.url).pathname; if (p.startsWith('/assets/') && !partes.includes(p)) await c.delete(k); }
}
self.addEventListener('install', (e) => e.waitUntil(guardar().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(async (r) => {
      // Si Cloudflare falla o se acabó el cupo del día, sirve la portada guardada: se puede seguir vendiendo.
      if (!r.ok) return (await caches.match('/')) ?? r;
      e.waitUntil(guardar().catch(() => {}));
      return r;
    }).catch(() => caches.match('/')));
  } else e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request)));
});
