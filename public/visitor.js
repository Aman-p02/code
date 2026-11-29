import {
  appendUniqueMessages,
  bindComposerAutoResize,
  createAdaptivePoller,
} from './chat-shared.js';

const CHAT_ID_KEY = 'quickchat_visitor_id';
const NAME_KEY = 'quickchat_visitor_name';

function generateChatId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `v_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `v_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getOrCreateChatId() {
  let id = localStorage.getItem(CHAT_ID_KEY);
  if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    id = generateChatId();
    localStorage.setItem(CHAT_ID_KEY, id);
  }
  return id;
}

const chatId = getOrCreateChatId();
const nameInput = document.getElementById('visitor-name');
const messagesEl = document.getElementById('messages');
const form = document.getElementById('chat-form');
const inputEl = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const errorToast = document.getElementById('error-toast');
const statusText = document.getElementById('status-text');

const seenIds = new Set();
let lastTs = 0;
let sending = false;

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
      `/api/messages?chatId=${encodeURIComponent(chatId)}&since=${lastTs}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return;
    const data = await res.json();
    const msgs = data.messages || [];
    if (msgs.length) {
      const added = appendUniqueMessages(messagesEl, seenIds, msgs, 'visitor');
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

async function sendMessage() {
  const text = inputEl.value.trim();
  if (!text || sending) return;

  sending = true;
  sendBtn.disabled = true;
  statusText.textContent = 'Sending...';
  showError('');

  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId,
        sender: 'visitor',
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
      appendUniqueMessages(messagesEl, seenIds, [data.message], 'visitor');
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

const clearComposer = bindComposerAutoResize(inputEl, sendMessage);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage();
});

poller.start();
