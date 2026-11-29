export function formatTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function appendUniqueMessages(
  container,
  seenIds,
  messages,
  selfRole,
  isSelfFn = (msg) => msg.sender === selfRole
) {
  if (!messages || !messages.length) return 0;

  const emptyEl = container.querySelector('.empty-state');
  if (emptyEl) emptyEl.remove();

  const typingEl = container.querySelector('.typing-row');
  const wasNearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 90;

  let added = 0;
  for (const msg of messages) {
    if (!msg || seenIds.has(msg.id)) continue;
    seenIds.add(msg.id);

    const isOut = isSelfFn(msg);
    const row = document.createElement('div');
    row.className = `msg-row ${isOut ? 'out' : 'in'}`;
    row.dataset.createdAt = String(msg.createdAt || 0);

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = msg.text;

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const metaLabel = document.createElement('span');
    metaLabel.textContent = `${isOut ? 'You' : msg.name || 'Reply'} • ${formatTime(msg.createdAt)}`;
    meta.appendChild(metaLabel);

    if (isOut) {
      const tick = document.createElement('span');
      tick.className = 'msg-tick';
      tick.textContent = '✓';
      meta.appendChild(tick);
    }

    row.append(bubble, meta);
    if (typingEl) {
      container.insertBefore(row, typingEl);
    } else {
      container.appendChild(row);
    }
    added += 1;
  }

  if (added > 0 && (wasNearBottom || added === messages.length)) {
    container.scrollTop = container.scrollHeight;
  }

  return added;
}

export function updateReadTicks(container, seenAt) {
  const seenTs = Number(seenAt) || 0;
  if (!seenTs) return;
  const rows = container.querySelectorAll('.msg-row.out');
  for (const row of rows) {
    const createdAt = Number(row.dataset.createdAt || '0');
    if (createdAt && createdAt <= seenTs) {
      const tick = row.querySelector('.msg-tick');
      if (tick && !tick.classList.contains('seen')) {
        tick.textContent = '✓✓';
        tick.classList.add('seen');
      }
    }
  }
}

export function setTypingIndicator(container, isTyping) {
  const existing = container.querySelector('.typing-row');
  if (!isTyping) {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const wasNearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 90;

  const row = document.createElement('div');
  row.className = 'msg-row in typing-row';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble typing-bubble';
  for (let i = 0; i < 3; i += 1) {
    const dot = document.createElement('span');
    dot.className = 'typing-dot';
    bubble.appendChild(dot);
  }
  row.appendChild(bubble);
  container.appendChild(row);

  if (wasNearBottom) {
    container.scrollTop = container.scrollHeight;
  }
}

export function createTypingNotifier({ inputEl, sendTypingFn }) {
  let lastSentAt = 0;
  let wasTyping = false;
  let idleTimer = null;

  const sendState = (active) => {
    wasTyping = active;
    lastSentAt = active ? Date.now() : 0;
    sendTypingFn(active).catch(() => {});
  };

  inputEl.addEventListener('input', () => {
    const hasText = Boolean(inputEl.value.trim());
    if (!hasText) {
      clearTimeout(idleTimer);
      if (wasTyping) sendState(false);
      return;
    }

    const now = Date.now();
    if (!wasTyping || now - lastSentAt > 2500) {
      sendState(true);
    }

    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (wasTyping) sendState(false);
    }, 3500);
  });

  inputEl.addEventListener('blur', () => {
    clearTimeout(idleTimer);
    if (wasTyping) sendState(false);
  });

  return {
    clear() {
      clearTimeout(idleTimer);
      wasTyping = false;
      lastSentAt = 0;
    },
  };
}

export function createSeenReporter({ reportFn }) {
  let lastReported = 0;
  let latestIncoming = 0;

  const flush = () => {
    if (document.hidden || latestIncoming <= lastReported) return;
    lastReported = latestIncoming;
    reportFn(latestIncoming).catch(() => {});
  };

  document.addEventListener('visibilitychange', flush);
  window.addEventListener('focus', flush);

  return {
    observeIncoming(messages, isIncomingFn) {
      for (const msg of messages || []) {
        if (msg && isIncomingFn(msg) && (msg.createdAt || 0) > latestIncoming) {
          latestIncoming = msg.createdAt;
        }
      }
      flush();
    },
  };
}

export function bindComposerAutoResize(textarea, onSubmit) {
  const resize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  };

  textarea.addEventListener('input', resize);
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  });

  return () => {
    textarea.value = '';
    resize();
  };
}

const EMOJIS = [
  '😀', '😂', '😊', '😍', '🥰', '😎', '🤔', '😅',
  '😉', '🤗', '🤩', '🥳', '😭', '😡', '😴', '👀',
  '👍', '👎', '👌', '🙏', '🤝', '🙌', '❤️', '🔥',
  '✨', '🎉', '💯', '✅', '❌', '⚡', '🌟', '💬',
];

export function initEmojiPicker({ buttonEl, pickerEl, inputEl }) {
  if (!buttonEl || !pickerEl || !inputEl) return;

  pickerEl.innerHTML = '';
  for (const emoji of EMOJIS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'emoji-item';
    item.textContent = emoji;
    item.addEventListener('click', () => {
      const start = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? inputEl.value.length;
      const before = inputEl.value.slice(0, start);
      const after = inputEl.value.slice(end);
      inputEl.value = `${before}${emoji}${after}`;
      const cursor = start + emoji.length;
      inputEl.setSelectionRange(cursor, cursor);
      inputEl.dispatchEvent(new Event('input'));
      inputEl.focus();
    });
    pickerEl.appendChild(item);
  }

  buttonEl.addEventListener('click', (e) => {
    e.stopPropagation();
    pickerEl.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!pickerEl.contains(e.target) && e.target !== buttonEl) {
      pickerEl.classList.add('hidden');
    }
  });
}

export function getClearedTimestamp(storageKey) {
  const raw = Number(localStorage.getItem(storageKey) || '0');
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function bindDeviceClear({
  buttonEl,
  storageKey,
  messagesEl,
  emptyHtml,
  seenIds,
  getClearTimestamp,
  onCleared,
}) {
  if (!buttonEl) return;
  buttonEl.addEventListener('click', () => {
    if (!seenIds.size) return;
    if (!window.confirm('Clear chat on this device only?')) return;
    const clearedTs = Math.max(0, Number(getClearTimestamp()) || 0);
    localStorage.setItem(storageKey, String(clearedTs));
    seenIds.clear();
    messagesEl.innerHTML = emptyHtml;
    onCleared(clearedTs);
  });
}

export function createAdaptivePoller(task, { activeMs = 1500, idleMs = 5000 } = {}) {
  let timerId = null;
  let lastActivity = Date.now();
  let stopped = false;
  let inFlight = false;

  const schedule = () => {
    if (stopped) return;
    clearTimeout(timerId);
    if (document.hidden) return;
    const isActive = Date.now() - lastActivity < 60_000;
    const delay = isActive ? activeMs : idleMs;
    timerId = setTimeout(tick, delay);
  };

  const tick = async () => {
    if (stopped || document.hidden || inFlight) return;
    inFlight = true;
    try {
      await task();
    } finally {
      inFlight = false;
      schedule();
    }
  };

  const onVisibility = () => {
    if (!document.hidden && !stopped) {
      lastActivity = Date.now();
      tick();
    }
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onVisibility);

  return {
    start() {
      stopped = false;
      tick();
    },
    bump() {
      lastActivity = Date.now();
      schedule();
    },
    triggerNow() {
      lastActivity = Date.now();
      tick();
    },
    stop() {
      stopped = true;
      clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    },
  };
}
