import {
  appendUniqueMessages,
  bindComposerAutoResize,
  createAdaptivePoller,
  formatTime,
} from './chat-shared.js';

const setupWarning = document.getElementById('setup-warning');
const installBtn = document.getElementById('install-btn');
const tipsBtn = document.getElementById('tips-btn');
const tipsModal = document.getElementById('tips-modal');
const closeTipsBtn = document.getElementById('close-tips-btn');

const pushBadge = document.getElementById('push-badge');
const pushHint = document.getElementById('push-hint');
const enablePushBtn = document.getElementById('enable-push-btn');
const testPushBtn = document.getElementById('test-push-btn');
const adminToast = document.getElementById('admin-toast');

const adminBody = document.getElementById('admin-body');
const inboxPane = document.getElementById('inbox-pane');
const threadHeader = document.getElementById('thread-header');
const threadName = document.getElementById('thread-name');
const threadSub = document.getElementById('thread-sub');
const backBtn = document.getElementById('back-btn');
const deleteChatBtn = document.getElementById('delete-chat-btn');
const messagesEl = document.getElementById('admin-messages');
const adminForm = document.getElementById('admin-form');
const adminInput = document.getElementById('admin-input');
const adminSendBtn = document.getElementById('admin-send-btn');

let vapidPublicKey = null;
let swReg = null;
let deferredInstallPrompt = null;
let chats = [];
let activeChatId = new URLSearchParams(window.location.search).get('chat') || null;
let activeSeenIds = new Set();
let activeLastTs = 0;
let sending = false;

function showToast(msg) {
  if (!msg) {
    adminToast.classList.add('hidden');
    adminToast.textContent = '';
    return;
  }
  adminToast.textContent = msg;
  adminToast.classList.remove('hidden');
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installBtn.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  installBtn.classList.add('hidden');
});

installBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installBtn.classList.add('hidden');
});

tipsBtn.addEventListener('click', () => tipsModal.classList.remove('hidden'));
closeTipsBtn.addEventListener('click', () => tipsModal.classList.add('hidden'));
tipsModal.addEventListener('click', (e) => {
  if (e.target === tipsModal) tipsModal.classList.add('hidden');
});

function updatePushUI(enabled, hintText) {
  if (enabled) {
    pushBadge.textContent = 'Push: ON';
    pushBadge.className = 'badge badge-ok';
    pushHint.textContent = hintText || 'Instant notifications active';
    enablePushBtn.textContent = 'Refresh Push';
    enablePushBtn.className = 'btn btn-light';
    testPushBtn.classList.remove('hidden');
  } else {
    pushBadge.textContent = 'Push: OFF';
    pushBadge.className = 'badge badge-warn';
    pushHint.textContent = hintText || 'Enable instant mobile notifications';
    enablePushBtn.textContent = 'Enable Notifications';
    enablePushBtn.className = 'btn btn-primary';
    testPushBtn.classList.add('hidden');
  }
}

async function initServiceWorkerAndPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    updatePushUI(false, 'Browser push notifications not supported here');
    enablePushBtn.disabled = true;
    return;
  }

  try {
    swReg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;

    const existingSub = await swReg.pushManager.getSubscription();
    if (existingSub && Notification.permission === 'granted') {
      await syncSubscription(existingSub);
      updatePushUI(true, 'Ready for 1-second notifications');
    } else if (Notification.permission === 'denied') {
      updatePushUI(false, 'Blocked in browser site settings — allow Notifications');
    } else {
      updatePushUI(false, 'Tap Enable Notifications to receive alerts');
    }
  } catch (err) {
    updatePushUI(false, `SW error: ${err.message}`);
  }
}

async function syncSubscription(sub) {
  const res = await fetch('/api/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not save subscription.');
  }
}

enablePushBtn.addEventListener('click', async () => {
  showToast('');
  if (!vapidPublicKey) {
    showToast('VAPID_PUBLIC_KEY is not configured in Netlify Environment Variables.');
    return;
  }
  if (!swReg) {
    await initServiceWorkerAndPush();
  }
  if (!swReg) return;

  enablePushBtn.disabled = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      updatePushUI(false, 'Notification permission denied — allow in Chrome settings');
      return;
    }

    let sub = await swReg.pushManager.getSubscription();
    if (!sub) {
      sub = await swReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    await syncSubscription(sub);
    updatePushUI(true, 'Connected! Tap Test 1s Push to verify');
  } catch (err) {
    showToast(err.message || 'Failed to subscribe for push.');
  } finally {
    enablePushBtn.disabled = false;
  }
});

testPushBtn.addEventListener('click', async () => {
  showToast('');
  testPushBtn.disabled = true;
  try {
    const res = await fetch('/api/test-push', { method: 'POST', cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Test push failed.');
    }
    if (data.sent > 0) {
      pushHint.textContent = `Test sent to ${data.sent} device(s)!`;
    } else {
      showToast(data.reason || 'No active push subscription found. Tap Refresh Push.');
    }
  } catch (err) {
    showToast(err.message || 'Test push error.');
  } finally {
    testPushBtn.disabled = false;
  }
});

function renderInbox() {
  inboxPane.innerHTML = '';
  if (!chats.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Abhi tak koi message nahi aaya. Visitor link share karein!';
    inboxPane.appendChild(empty);
    return;
  }

  for (const chat of chats) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chat-item${chat.chatId === activeChatId ? ' active' : ''}`;

    const main = document.createElement('div');
    main.className = 'chat-item-main';

    const top = document.createElement('div');
    top.className = 'chat-item-top';

    const nameEl = document.createElement('span');
    nameEl.className = 'chat-item-name';
    nameEl.textContent = chat.name || 'Visitor';

    const timeEl = document.createElement('span');
    timeEl.className = 'chat-item-time';
    timeEl.textContent = formatTime(chat.updatedAt);

    top.append(nameEl, timeEl);

    const preview = document.createElement('div');
    preview.className = 'chat-item-preview';
    preview.textContent = `${chat.lastSender === 'admin' ? 'You: ' : ''}${chat.lastMessage || ''}`;

    main.append(top, preview);
    btn.appendChild(main);

    if (chat.unreadCount > 0 && chat.chatId !== activeChatId) {
      const badge = document.createElement('span');
      badge.className = 'unread-pill';
      badge.textContent = String(chat.unreadCount);
      btn.appendChild(badge);
    }

    btn.addEventListener('click', () => openChat(chat.chatId));
    inboxPane.appendChild(btn);
  }
}

async function openChat(chatId) {
  if (!chatId) return;
  const changed = activeChatId !== chatId;
  activeChatId = chatId;

  if (changed) {
    activeSeenIds = new Set();
    activeLastTs = 0;
    messagesEl.innerHTML = '';
  }

  const chat = chats.find((c) => c.chatId === chatId);
  if (chat) chat.unreadCount = 0;
  threadName.textContent = chat?.name || 'Visitor';
  threadSub.textContent = `ID: ${chatId.slice(0, 12)}`;
  threadHeader.classList.remove('hidden');
  adminForm.classList.remove('hidden');
  adminBody.dataset.view = 'thread';

  renderInbox();
  await fetchActiveThread(true);
  poller.bump();
}

async function fetchChats() {
  const res = await fetch('/api/chats', { cache: 'no-store' });
  if (!res.ok) return;
  const data = await res.json();
  chats = data.chats || [];

  if (activeChatId && !chats.some((c) => c.chatId === activeChatId)) {
    activeChatId = null;
    threadHeader.classList.add('hidden');
    adminForm.classList.add('hidden');
    adminBody.dataset.view = 'inbox';
  }
  renderInbox();
}

async function fetchActiveThread(markRead = false) {
  if (!activeChatId) return;
  const url = `/api/messages?chatId=${encodeURIComponent(activeChatId)}&since=${activeLastTs}${
    markRead ? '&markRead=1' : ''
  }`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return;
  const data = await res.json();
  threadName.textContent = data.name || threadName.textContent;
  const msgs = data.messages || [];
  if (msgs.length) {
    appendUniqueMessages(messagesEl, activeSeenIds, msgs, 'admin');
    activeLastTs = Math.max(activeLastTs, ...msgs.map((m) => m.createdAt || 0));
  }
}

const poller = createAdaptivePoller(
  async () => {
    await fetchChats();
    if (activeChatId) {
      await fetchActiveThread(adminBody.dataset.view === 'thread');
    }
  },
  { activeMs: 2000, idleMs: 6000 }
);

backBtn.addEventListener('click', () => {
  adminBody.dataset.view = 'inbox';
});

deleteChatBtn.addEventListener('click', async () => {
  if (!activeChatId) return;
  const res = await fetch('/api/chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', chatId: activeChatId }),
    cache: 'no-store',
  });
  if (res.ok) {
    activeChatId = null;
    activeSeenIds = new Set();
    activeLastTs = 0;
    threadHeader.classList.add('hidden');
    adminForm.classList.add('hidden');
    messagesEl.innerHTML = '<div class="empty-state">Chat deleted.</div>';
    adminBody.dataset.view = 'inbox';
    await fetchChats();
  }
});

async function sendReply() {
  const text = adminInput.value.trim();
  if (!text || !activeChatId || sending) return;

  sending = true;
  adminSendBtn.disabled = true;
  showToast('');

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: activeChatId,
        sender: 'admin',
        text,
      }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to send reply.');
    }
    clearReply();
    if (data.message) {
      appendUniqueMessages(messagesEl, activeSeenIds, [data.message], 'admin');
      activeLastTs = Math.max(activeLastTs, data.message.createdAt || 0);
    }
    await fetchChats();
    poller.bump();
  } catch (err) {
    showToast(err.message || 'Reply failed.');
  } finally {
    sending = false;
    adminSendBtn.disabled = false;
    adminInput.focus();
  }
}

const clearReply = bindComposerAutoResize(adminInput, sendReply);
adminForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendReply();
});

function handleRealtimeSignal(payload) {
  if (!payload) return;
  if (payload.type === 'OPEN_CHAT' && payload.chatId) {
    fetchChats().then(() => openChat(payload.chatId));
    return;
  }
  if (payload.type === 'NEW_MESSAGE') {
    if (payload.chatId === activeChatId && payload.message) {
      appendUniqueMessages(messagesEl, activeSeenIds, [payload.message], 'admin');
      activeLastTs = Math.max(activeLastTs, payload.message.createdAt || 0);
    }
    poller.triggerNow();
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    handleRealtimeSignal(event.data);
  });
}

if (typeof BroadcastChannel !== 'undefined') {
  const channel = new BroadcastChannel('quickchat');
  channel.addEventListener('message', (event) => {
    handleRealtimeSignal(event.data);
  });
}

async function boot() {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    const cfg = await res.json();
    vapidPublicKey = cfg.vapidPublicKey || null;

    if (!cfg.configured && Array.isArray(cfg.missing) && cfg.missing.length) {
      setupWarning.textContent = `Netlify setup pending — set environment variables: ${cfg.missing.join(', ')}`;
      setupWarning.classList.remove('hidden');
    }
  } catch {
    showToast('Could not reach server config (/api/config).');
  }

  await initServiceWorkerAndPush();
  await fetchChats();
  if (activeChatId) {
    await openChat(activeChatId);
  }
  poller.start();
}

boot();
