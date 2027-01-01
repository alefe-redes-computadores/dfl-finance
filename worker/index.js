// worker/index.js
// Extensão do service worker gerado pelo next-pwa.
// Cache/precache/fetch ficam sob responsabilidade do Workbox.
// No activate de uma nova versão do SW, invalidamos SOMENTE o cache de HTML
// de navegação ('others'), preservando IndexedDB, sessão, outbox e assets
// imutáveis com hash. Isso impede que navegações online lentas pós-deploy
// sirvam HTML/JS de uma release anterior enquanto preserva o uso offline.

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      typeof caches !== 'undefined' ? caches.delete('others').catch(() => false) : Promise.resolve(false),
      self.clients && typeof self.clients.claim === 'function' ? self.clients.claim().catch(() => undefined) : Promise.resolve(undefined),
    ])
  )
})

self.addEventListener('push', (event) => {
  if (!event.data) return

  try {
    const payload = event.data.json()
    const options = {
      body: payload.body || '',
      icon: '/notification-icon.png',
      badge: '/notification-badge.png',
      data: {
        url: payload.url || '/',
      },
      vibrate: [200, 100, 200],
      tag: payload.tag || 'default',
      renotify: true,
    }

    event.waitUntil(
      self.registration.showNotification(
        payload.title || 'DFL Finance',
        options
      )
    )
  } catch {
    event.waitUntil(
      self.registration.showNotification('DFL Finance', {
        body: event.data.text(),
        icon: '/notification-icon.png',
        data: { url: '/' },
      })
    )
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const rawUrl = event.notification.data?.url
  const urlToOpen =
    typeof rawUrl === 'string' &&
    rawUrl.startsWith('/') &&
    !rawUrl.startsWith('//')
      ? rawUrl
      : '/'

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        const absoluteUrl = new URL(urlToOpen, self.location.origin).href

        for (const client of clientList) {
          if (client.url === absoluteUrl && 'focus' in client) {
            return client.focus()
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(urlToOpen)
        }
      })
  )
})
