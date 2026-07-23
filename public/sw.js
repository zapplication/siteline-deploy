// public/sw.js — Service Worker for SiteLine push notifications
// Handles push events and notification clicks

self.addEventListener('push', (event) => {
  const data = event.data?.json() || {}
  const title = data.title || 'SiteLine'
  const options = {
    body: data.body || 'New update on your site',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'siteline', // collapses duplicate notifications
    data: { url: data.url || '/' },
    vibrate: [200, 100, 200],
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Focus existing tab if open
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.navigate(url)
          return client.focus()
        }
      }
      // Otherwise open a new window
      if (clients.openWindow) return clients.openWindow(url)
    })
  )
})
