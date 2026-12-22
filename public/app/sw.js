// Service worker dell'app operai (scope /app/).
// Pagina: prima la rete, senza rete l'ultima copia salvata.
// File /assets/ (con hash nel nome): prima la copia salvata.
const CACHE = 'glg-ore-v1'
const PAGINA = '/app/'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(PAGINA)))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((chiavi) => Promise.all(chiavi.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  // Manifest sempre dalla rete, altrimenti nome e icona dell'app non si aggiornano
  if (url.pathname.endsWith('.webmanifest')) return

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(PAGINA, copia)) }
          return r
        })
        .catch(() => caches.match(PAGINA))
    )
    return
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/app/')) {
    e.respondWith(
      caches.match(req).then((salvata) => salvata || fetch(req).then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)) }
        return r
      }))
    )
  }
})

// Notifiche push: il testo lo prepara api/promemoria.ts
self.addEventListener('push', (e) => {
  const m = e.data ? e.data.json() : {}
  e.waitUntil(self.registration.showNotification(m.titolo || 'GLG Ore', {
    body: m.testo || '',
    tag: m.tag, // una nuova notifica dello stesso tipo sostituisce la precedente
    lang: 'it',
    icon: '/app/icon-glg2-192.png',
  }))
})

// Tocco sulla notifica: torna sull'app se è già aperta, altrimenti la apre
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((finestre) => {
      const app = finestre.find((f) => new URL(f.url).pathname.startsWith(PAGINA))
      return app ? app.focus() : self.clients.openWindow(PAGINA)
    })
  )
})
