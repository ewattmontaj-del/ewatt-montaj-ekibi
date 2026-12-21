/* EWatt bildirim service worker — yalnızca bildirim gösterir.
 * OneSignal'in kök kapsamındaki worker'ı ile çakışmamak için
 * /ewatt-push/ kapsamında kaydedilir.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  const title = data.title || 'EWatt';
  const options = {
    body: data.body || '',
    icon: '../icon-192.png',
    badge: '../icon-192.png',
    tag: 'ewatt-bildirim',
    data: { url: data.url || '/' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Abonelik yenilendiğinde/değiştiğinde istemciye haber ver; istemci
// push_subscriptions kaydını endpoint upsert ile tekrar yazar.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'EWATT_PUSH_REFRESH' });
        }
      })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return undefined;
    })
  );
});
