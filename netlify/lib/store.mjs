import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const STORE_NAME = 'quickchat';
const CHATS_INDEX_KEY = 'chats-index';
const SUBS_KEY = 'admin-subscriptions';
const MAX_MESSAGES_PER_CHAT = 200;
const MAX_CHATS = 100;
const MAX_SUBSCRIPTIONS = 10;

export function getChatStore() {
  return getStore({
    name: STORE_NAME,
    consistency: 'strong',
  });
}

function sanitizeText(value, maxLen) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

function sanitizeName(value, fallback) {
  const cleaned = sanitizeText(value, 50).replace(/\s+/g, ' ');
  return cleaned || fallback;
}

export async function appendMessage(
  { chatId = 'global_chat', sender, name, clientId, text, updateIndex = false },
  store = getChatStore()
) {
  const cleanText = sanitizeText(text, 2000);
  if (!cleanText) {
    throw new Error('Message text cannot be empty.');
  }
  if (sender !== 'visitor' && sender !== 'admin') {
    throw new Error('Invalid sender role.');
  }

  const chatKey = `chat/${chatId}`;
  const existing = (await store.get(chatKey, { type: 'json' })) || {
    chatId,
    name: 'Chat',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
  };

  const visitorName =
    sender === 'visitor'
      ? sanitizeName(name, 'Visitor')
      : 'Admin';

  const now = Date.now();
  const message = {
    id: crypto.randomUUID(),
    chatId,
    sender,
    clientId: clientId ? sanitizeText(clientId, 64) : null,
    name: visitorName,
    text: cleanText,
    createdAt: now,
  };

  const messages = [...(existing.messages || []), message].slice(-MAX_MESSAGES_PER_CHAT);
  const updatedChat = {
    chatId,
    name: visitorName,
    createdAt: existing.createdAt || now,
    updatedAt: now,
    messages,
  };

  await store.setJSON(chatKey, updatedChat);

  const summary = {
    chatId,
    name: visitorName,
    lastMessage: cleanText.slice(0, 120),
    lastSender: sender,
    updatedAt: now,
    unreadCount: 0,
  };

  if (updateIndex) {
    const index = (await store.get(CHATS_INDEX_KEY, { type: 'json' })) || [];
    const prevEntry = index.find((c) => c.chatId === chatId);
    summary.unreadCount =
      sender === 'visitor' ? (prevEntry?.unreadCount || 0) + 1 : 0;

    const nextIndex = [summary, ...index.filter((c) => c.chatId !== chatId)]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CHATS);

    await store.setJSON(CHATS_INDEX_KEY, nextIndex);
  }

  return { message, chat: updatedChat, summary };
}

export async function getChatMessages(chatId = 'global_chat', since = 0, store = getChatStore()) {
  const chat = await store.get(`chat/${chatId}`, { type: 'json' });
  if (!chat) {
    return { chatId, name: 'Visitor', totalCount: 0, messages: [] };
  }

  const allMessages = chat.messages || [];
  const sinceNum = Number(since) || 0;
  const messages = allMessages.filter((m) => m.createdAt > sinceNum);
  return {
    chatId: chat.chatId,
    name: chat.name || 'Visitor',
    totalCount: allMessages.length,
    messages,
  };
}

export async function listChats(store = getChatStore()) {
  const index = (await store.get(CHATS_INDEX_KEY, { type: 'json' })) || [];
  return index.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function markChatRead(chatId, store = getChatStore()) {
  const index = (await store.get(CHATS_INDEX_KEY, { type: 'json' })) || [];
  let changed = false;
  const next = index.map((c) => {
    if (c.chatId === chatId && c.unreadCount !== 0) {
      changed = true;
      return { ...c, unreadCount: 0 };
    }
    return c;
  });
  if (changed) {
    await store.setJSON(CHATS_INDEX_KEY, next);
  }
  return next;
}

export async function deleteChat(chatId, store = getChatStore()) {
  if (typeof store.delete === 'function') {
    await store.delete(`chat/${chatId}`);
  } else {
    await store.setJSON(`chat/${chatId}`, { chatId, name: 'Visitor', messages: [] });
  }
  const index = (await store.get(CHATS_INDEX_KEY, { type: 'json' })) || [];
  const next = index.filter((c) => c.chatId !== chatId);
  await store.setJSON(CHATS_INDEX_KEY, next);
  return next;
}

export function isValidSubscription(sub) {
  return Boolean(
    sub &&
      typeof sub.endpoint === 'string' &&
      sub.endpoint.startsWith('https://') &&
      sub.keys &&
      typeof sub.keys.p256dh === 'string' &&
      typeof sub.keys.auth === 'string'
  );
}

export async function getSubscriptions(store = getChatStore()) {
  return (await store.get(SUBS_KEY, { type: 'json' })) || [];
}

export async function saveSubscription(subscription, userAgent = '', store = getChatStore()) {
  if (!isValidSubscription(subscription)) {
    throw new Error('Invalid Web Push subscription payload.');
  }
  const subs = await getSubscriptions(store);
  const record = {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? null,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    userAgent: sanitizeText(userAgent, 160),
    updatedAt: Date.now(),
  };

  const next = [record, ...subs.filter((s) => s.endpoint !== record.endpoint)].slice(
    0,
    MAX_SUBSCRIPTIONS
  );
  await store.setJSON(SUBS_KEY, next);
  return next.length;
}

export async function removeSubscription(endpoint, store = getChatStore()) {
  const subs = await getSubscriptions(store);
  const next = subs.filter((s) => s.endpoint !== endpoint);
  await store.setJSON(SUBS_KEY, next);
  return next.length;
}

export async function removeSubscriptions(endpoints, store = getChatStore()) {
  if (!endpoints.length) return;
  const stale = new Set(endpoints);
  const subs = await getSubscriptions(store);
  const next = subs.filter((s) => !stale.has(s.endpoint));
  await store.setJSON(SUBS_KEY, next);
}

const TYPING_TTL_MS = 4500;

function emptyState() {
  return {
    visitorTypingAt: 0,
    visitorClientId: null,
    adminTypingAt: 0,
    visitorSeenAt: 0,
    adminSeenAt: 0,
  };
}

export async function getChatState(chatId = 'global_chat', store = getChatStore()) {
  const raw = (await store.get(`state/${chatId}`, { type: 'json' })) || emptyState();
  const now = Date.now();
  return {
    typing: {
      visitor: now - (raw.visitorTypingAt || 0) < TYPING_TTL_MS,
      visitorClientId: raw.visitorClientId || null,
      admin: now - (raw.adminTypingAt || 0) < TYPING_TTL_MS,
    },
    seen: {
      visitorSeenAt: raw.visitorSeenAt || 0,
      adminSeenAt: raw.adminSeenAt || 0,
    },
  };
}

export async function updateTypingState(
  chatId = 'global_chat',
  { sender, clientId, active = true },
  store = getChatStore()
) {
  if (sender !== 'visitor' && sender !== 'admin') {
    throw new Error('Invalid sender role.');
  }
  const key = `state/${chatId}`;
  const state = { ...emptyState(), ...((await store.get(key, { type: 'json' })) || {}) };
  const ts = active ? Date.now() : 0;

  if (sender === 'visitor') {
    state.visitorTypingAt = ts;
    state.visitorClientId = active && clientId ? sanitizeText(clientId, 64) : null;
  } else {
    state.adminTypingAt = ts;
  }

  await store.setJSON(key, state);
  return getChatState(chatId, store);
}

export async function updateSeenState(
  chatId = 'global_chat',
  { reader, seenAt },
  store = getChatStore()
) {
  if (reader !== 'visitor' && reader !== 'admin') {
    throw new Error('Invalid reader role.');
  }
  const key = `state/${chatId}`;
  const state = { ...emptyState(), ...((await store.get(key, { type: 'json' })) || {}) };
  const ts = Number(seenAt) || Date.now();
  let changed = false;

  if (reader === 'visitor' && ts > (state.visitorSeenAt || 0)) {
    state.visitorSeenAt = ts;
    changed = true;
  } else if (reader === 'admin' && ts > (state.adminSeenAt || 0)) {
    state.adminSeenAt = ts;
    changed = true;
  }

  if (changed) {
    await store.setJSON(key, state);
  }
  return {
    visitorSeenAt: state.visitorSeenAt || 0,
    adminSeenAt: state.adminSeenAt || 0,
  };
}
