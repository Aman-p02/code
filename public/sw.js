self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function broadcastToClients(payload) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('quickchat');
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in older environments
  }

  const windowClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of windowClients) {
    client.postMessage(payload);
  }
}

self.addEventListener('push', (event) => {
  let data = {
    type: 'NEW_MESSAGE',
    title: 'New Message',
    body: 'You received a new message.',
    timestamp: Date.now(),
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text() || data.body;
    }
  }

  const uniqueId =
    data.message?.id ||
    `${data.timestamp || Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const notificationPromise = self.registration.showNotification(data.title, {
    body: data.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: `msg-${uniqueId}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [600, 150, 600, 150, 600, 150, 600],
    timestamp: data.timestamp || Date.now(),
    data: {
      url: '/admin.html',
    },
  });

  event.waitUntil(Promise.all([broadcastToClients(data), notificationPromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/admin.html';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.includes('/admin') && 'focus' in client) {
          return client.focus();
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })()
  );
});
