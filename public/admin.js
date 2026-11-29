import {
  appendUniqueMessages,
  bindComposerAutoResize,
  bindDeviceClear,
  createAdaptivePoller,
  createSeenReporter,
  createTypingNotifier,
  getClearedTimestamp,
  initEmojiPicker,
  setTypingIndicator,
  updateReadTicks,
} from './chat-shared.js';

const CHAT_ID = 'global_chat';
const CLEARED_AT_KEY = 'quickchat_admin_cleared_at';
const EMPTY_HTML =
  '<div class="empty-state">No messages yet. Incoming messages will appear here.</div>';

const setupWarning = document.getElementById('setup-warning');
const installBtn = document.getElementById('install-btn');
const clearBtn = document.getElementById('clear-btn');
const tipsBtn = document.getElementById('tips-btn');
const tipsModal = document.getElementById('tips-modal');
const closeTipsBtn = document.getElementById('close-tips-btn');
const adminStatusText = document.getElementById('admin-status-text');

const pushBadge = document.getElementById('push-badge');
const tgBadge = document.getElementById('tg-badge');
const pushHint = document.getElementById('push-hint');
const enablePushBtn = document.getElementById('enable-push-btn');
const testPushBtn = document.getElementById('test-push-btn');
const adminToast = document.getElementById('admin-toast');

const messagesEl = document.getElementById('admin-messages');
const adminForm = document.getElementById('admin-form');
const adminInput = document.getElementById('admin-input');
const adminSendBtn = document.getElementById('admin-send-btn');
const emojiBtn = document.getElementById('emoji-btn');
const emojiPicker = document.getElementById('emoji-picker');

let vapidPublicKey = null;
let swReg = null;
let deferredInstallPrompt = null;
const seenIds = new Set();
let lastTs = getClearedTimestamp(CLEARED_AT_KEY);
let lastServerTime = lastTs;
let sending = false;

const seenReporter = createSeenReporter({
  reportFn: (seenAt) =>
    fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'seen',
        chatId: CHAT_ID,
        reader: 'admin',
        seenAt,
      }),
      cache: 'no-store',
    }),
});

const typingNotifier = createTypingNotifier({
  inputEl: adminInput,
  sendTypingFn: (active) =>
    fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'typing',
        chatId: CHAT_ID,
        sender: 'admin',
        active,
      }),
      cache: 'no-store',
    }),
});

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
    pushHint.textContent = hintText || 'Ready for every message';
    enablePushBtn.textContent = 'Refresh';
    enablePushBtn.className = 'btn btn-light';
    testPushBtn.classList.remove('hidden');
  } else {
    pushBadge.textContent = 'Push: OFF';
    pushBadge.className = 'badge badge-warn';
    pushHint.textContent = hintText || 'Enable instant notifications';
    enablePushBtn.textContent = 'Enable';
    enablePushBtn.className = 'btn btn-primary';
    testPushBtn.classList.add('hidden');
  }
}

async function initServiceWorkerAndPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    updatePushUI(false, 'Push not supported here');
    enablePushBtn.disabled = true;
    return;
  }

  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    reg.update().catch(() => {});
    swReg = await navigator.serviceWorker.ready;

    const existingSub = await swReg.pushManager.getSubscription();
    if (existingSub && Notification.permission === 'granted') {
      await syncSubscription(existingSub);
      updatePushUI(true, 'Ready — instant alerts enabled');
    } else if (Notification.permission === 'denied') {
      updatePushUI(false, 'Blocked in Chrome site settings');
    } else {
      updatePushUI(false, 'Tap Enable to get notifications');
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
      updatePushUI(false, 'Permission denied — allow in Chrome settings');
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
    updatePushUI(true, 'Connected! Tap Test Push to verify');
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
    if (data.sent > 0 || data.telegram?.ok) {
      const parts = [];
      if (data.sent > 0) parts.push(`Push (${data.sent})`);
      if (data.telegram?.ok) parts.push('Telegram');
      pushHint.textContent = `Test sent: ${parts.join(' + ')}!`;
      if (data.telegram && !data.telegram.ok && !data.telegram.skipped) {
        showToast(`Telegram error: ${data.telegram.error || 'failed'}`);
      }
    } else if (data.telegram && !data.telegram.ok && !data.telegram.skipped) {
      showToast(`Telegram error: ${data.telegram.error || 'failed'}`);
    } else {
      showToast(data.reason || 'No active push subscription. Tap Refresh.');
    }
  } catch (err) {
    showToast(err.message || 'Test push error.');
  } finally {
    testPushBtn.disabled = false;
  }
});

async function fetchMessages() {
  try {
    const res = await fetch(
      `/api/messages?chatId=${encodeURIComponent(CHAT_ID)}&since=${lastTs}&markRead=1`,
      { cache: 'no-store' }
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data.serverTime) {
      lastServerTime = Math.max(lastServerTime, data.serverTime);
    }
    const msgs = data.messages || [];

    if (msgs.length) {
      const added = appendUniqueMessages(messagesEl, seenIds, msgs, 'admin');
      lastTs = Math.max(lastTs, ...msgs.map((m) => m.createdAt || 0));
      seenReporter.observeIncoming(msgs, (m) => m.sender !== 'admin');
      if (added > 0) {
        poller.bump();
      }
    }

    updateReadTicks(messagesEl, data.seen?.visitorSeenAt || 0);

    const visitorTyping = Boolean(data.typing?.visitor);
    setTypingIndicator(messagesEl, visitorTyping);
    adminStatusText.textContent = visitorTyping ? 'typing...' : 'Live Chat & Alerts';
  } catch {
    // Silent retry via poller
  }
}

const poller = createAdaptivePoller(fetchMessages, {
  activeMs: 1500,
  idleMs: 5000,
});

bindDeviceClear({
  buttonEl: clearBtn,
  storageKey: CLEARED_AT_KEY,
  messagesEl,
  emptyHtml: EMPTY_HTML,
  seenIds,
  getClearTimestamp: () => Math.max(lastTs, lastServerTime),
  onCleared: (ts) => {
    lastTs = ts;
  },
});

async function sendReply() {
  const text = adminInput.value.trim();
  if (!text || sending) return;

  sending = true;
  adminSendBtn.disabled = true;
  typingNotifier.clear();
  emojiPicker.classList.add('hidden');
  showToast('');

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: CHAT_ID,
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
      appendUniqueMessages(messagesEl, seenIds, [data.message], 'admin');
      lastTs = Math.max(lastTs, data.message.createdAt || 0);
    }
    poller.bump();
  } catch (err) {
    showToast(err.message || 'Reply failed.');
  } finally {
    sending = false;
    adminSendBtn.disabled = false;
    adminInput.focus();
  }
}

initEmojiPicker({ buttonEl: emojiBtn, pickerEl: emojiPicker, inputEl: adminInput });
const clearReply = bindComposerAutoResize(adminInput, sendReply);
adminForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendReply();
});

function handleRealtimeSignal(payload) {
  if (!payload || payload.type !== 'NEW_MESSAGE') return;
  const clearedAt = getClearedTimestamp(CLEARED_AT_KEY);
  if (payload.message && payload.message.createdAt > clearedAt) {
    appendUniqueMessages(messagesEl, seenIds, [payload.message], 'admin');
    lastTs = Math.max(lastTs, payload.message.createdAt || 0);
    seenReporter.observeIncoming([payload.message], (m) => m.sender !== 'admin');
  }
  poller.triggerNow();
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

    if (cfg.telegramConfigured) {
      tgBadge.textContent = 'TG: ON';
      tgBadge.className = 'badge badge-ok';
    } else {
      tgBadge.textContent = 'TG: OFF';
      tgBadge.className = 'badge badge-warn';
    }

    if (!cfg.configured && Array.isArray(cfg.missing) && cfg.missing.length) {
      setupWarning.textContent = `Netlify setup pending — set environment variables: ${cfg.missing.join(', ')}`;
      setupWarning.classList.remove('hidden');
    }
  } catch {
    showToast('Could not reach server config (/api/config).');
  }

  await initServiceWorkerAndPush();
  poller.start();
}

boot();
