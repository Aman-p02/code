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
    title: 'New Chat Message',
    body: 'You received a new message.',
    chatId: null,
    timestamp: Date.now(),
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text() || data.body;
    }
  }

  const targetUrl = data.chatId
    ? `/admin.html?chat=${encodeURIComponent(data.chatId)}`
    : '/admin.html';

  const notificationPromise = self.registration.showNotification(data.title, {
    body: data.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: data.chatId ? `chat-${data.chatId}` : 'quickchat-alert',
    renotify: true,
    vibrate: [200, 100, 200],
    timestamp: data.timestamp || Date.now(),
    data: {
      url: targetUrl,
      chatId: data.chatId || null,
    },
  });

  event.waitUntil(Promise.all([broadcastToClients(data), notificationPromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = event.notification.data?.chatId || null;
  const targetUrl = event.notification.data?.url || '/admin.html';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.includes('/admin')) {
          client.postMessage({ type: 'OPEN_CHAT', chatId });
          if ('focus' in client) {
            return client.focus();
          }
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })()
  );
});
