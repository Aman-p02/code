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
const CLIENT_ID_KEY = 'quickchat_client_id';
const CLEARED_AT_KEY = 'quickchat_visitor_cleared_at';
const EMPTY_HTML = '<div class="empty-state">Send a message below to start chatting.</div>';

function generateClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `c_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `c_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getOrCreateClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    id = generateClientId();
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

const clientId = getOrCreateClientId();
const clearBtn = document.getElementById('clear-btn');
const messagesEl = document.getElementById('messages');
const form = document.getElementById('chat-form');
const inputEl = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const emojiBtn = document.getElementById('emoji-btn');
const emojiPicker = document.getElementById('emoji-picker');
const errorToast = document.getElementById('error-toast');
const statusText = document.getElementById('status-text');

const seenIds = new Set();
let lastTs = getClearedTimestamp(CLEARED_AT_KEY);
let lastServerTime = lastTs;
let sending = false;

const isMyMessage = (msg) =>
  msg.clientId ? msg.clientId === clientId : msg.sender === 'visitor';

const seenReporter = createSeenReporter({
  reportFn: (seenAt) =>
    fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'seen',
        chatId: CHAT_ID,
        reader: 'visitor',
        seenAt,
      }),
      cache: 'no-store',
    }),
});

const typingNotifier = createTypingNotifier({
  inputEl,
  sendTypingFn: (active) =>
    fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'typing',
        chatId: CHAT_ID,
        sender: 'visitor',
        clientId,
        active,
      }),
      cache: 'no-store',
    }),
});

function showError(msg) {
  if (!msg) {
    errorToast.classList.add('hidden');
    errorToast.textContent = '';
    return;
  }
  errorToast.textContent = msg;
  errorToast.classList.remove('hidden');
}

async function fetchMessages() {
  try {
    const res = await fetch(
      `/api/messages?chatId=${encodeURIComponent(CHAT_ID)}&since=${lastTs}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data.serverTime) {
      lastServerTime = Math.max(lastServerTime, data.serverTime);
    }
    const msgs = data.messages || [];

    if (msgs.length) {
      const added = appendUniqueMessages(messagesEl, seenIds, msgs, 'visitor', isMyMessage);
      lastTs = Math.max(lastTs, ...msgs.map((m) => m.createdAt || 0));
      seenReporter.observeIncoming(msgs, (m) => !isMyMessage(m));
      if (added > 0) {
        poller.bump();
      }
    }

    updateReadTicks(messagesEl, data.seen?.adminSeenAt || 0);

    const otherTyping = Boolean(
      data.typing?.admin ||
        (data.typing?.visitor && data.typing?.visitorClientId !== clientId)
    );
    setTypingIndicator(messagesEl, otherTyping);
    if (!sending) {
      statusText.textContent = otherTyping ? 'typing...' : 'Instant reply mode';
    }

    showError('');
  } catch {
    showError('Network issue — retrying...');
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

async function sendMessage() {
  const text = inputEl.value.trim();
  if (!text || sending) return;

  sending = true;
  sendBtn.disabled = true;
  typingNotifier.clear();
  emojiPicker.classList.add('hidden');
  statusText.textContent = 'Sending...';
  showError('');

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: CHAT_ID,
        sender: 'visitor',
        clientId,
        name: 'Visitor',
        text,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to send message.');
    }

    clearComposer();
    if (data.message) {
      appendUniqueMessages(messagesEl, seenIds, [data.message], 'visitor', isMyMessage);
      lastTs = Math.max(lastTs, data.message.createdAt || 0);
    }
    statusText.textContent = 'Instant reply mode';
    poller.bump();
  } catch (err) {
    showError(err.message || 'Could not send message.');
    statusText.textContent = 'Retry sending';
  } finally {
    sending = false;
    sendBtn.disabled = false;
    inputEl.focus();
  }
}

initEmojiPicker({ buttonEl: emojiBtn, pickerEl: emojiPicker, inputEl });
const clearComposer = bindComposerAutoResize(inputEl, sendMessage);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage();
});

poller.start();
