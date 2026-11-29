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

  const wasNearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 90;

  let added = 0;
  for (const msg of messages) {
    if (!msg || seenIds.has(msg.id)) continue;
    seenIds.add(msg.id);

    const isOut = isSelfFn(msg);
    const row = document.createElement('div');
    row.className = `msg-row ${isOut ? 'out' : 'in'}`;

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = msg.text;

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = `${isOut ? 'You' : msg.name || 'Reply'} • ${formatTime(msg.createdAt)}`;

    row.append(bubble, meta);
    container.appendChild(row);
    added += 1;
  }

  if (added > 0 && (wasNearBottom || added === messages.length)) {
    container.scrollTop = container.scrollHeight;
  }

  return added;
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
