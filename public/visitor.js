import {
  appendUniqueMessages,
  bindComposerAutoResize,
  createAdaptivePoller,
  initEmojiPicker,
} from './chat-shared.js';

const CHAT_ID = 'global_chat';
const CLIENT_ID_KEY = 'quickchat_client_id';
const NAME_KEY = 'quickchat_visitor_name';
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
const nameInput = document.getElementById('visitor-name');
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
let lastTs = 0;
let sending = false;

const isMyMessage = (msg) =>
  msg.clientId ? msg.clientId === clientId : msg.sender === 'visitor';

nameInput.value = localStorage.getItem(NAME_KEY) || '';
nameInput.addEventListener('input', () => {
  localStorage.setItem(NAME_KEY, nameInput.value.trim());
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
    const msgs = data.messages || [];

    if (data.totalCount === 0 && seenIds.size > 0) {
      seenIds.clear();
      lastTs = 0;
      messagesEl.innerHTML = EMPTY_HTML;
      return;
    }

    if (msgs.length) {
      const added = appendUniqueMessages(messagesEl, seenIds, msgs, 'visitor', isMyMessage);
      lastTs = Math.max(lastTs, ...msgs.map((m) => m.createdAt || 0));
      if (added > 0) {
        poller.bump();
      }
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

clearBtn.addEventListener('click', async () => {
  if (!seenIds.size) return;
  if (!window.confirm('Clear all chat messages?')) return;
  const res = await fetch(
    `/api/messages?chatId=${encodeURIComponent(CHAT_ID)}`,
    { method: 'DELETE', cache: 'no-store' }
  );
  if (res.ok) {
    seenIds.clear();
    lastTs = 0;
    messagesEl.innerHTML = EMPTY_HTML;
  }
});

async function sendMessage() {
  const text = inputEl.value.trim();
  if (!text || sending) return;

  sending = true;
  sendBtn.disabled = true;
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
        name: nameInput.value.trim() || 'Visitor',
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
