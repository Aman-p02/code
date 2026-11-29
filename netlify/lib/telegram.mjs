export function getTelegramConfig(env = process.env) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  return {
    token,
    chatId,
    configured: Boolean(token && chatId),
  };
}

export async function sendTelegramAlert(
  { title, body, senderName, text, appUrl } = {},
  { env = process.env, fetchFn = fetch } = {}
) {
  const { token, chatId, configured } = getTelegramConfig(env);
  if (!configured) {
    return { ok: false, skipped: true, reason: 'Telegram not configured' };
  }

  const messageText = text
    ? `${senderName || 'Visitor'}: ${text}`
    : [title, body].filter(Boolean).join('\n');

  const payload = {
    chat_id: chatId,
    text: messageText.slice(0, 4000),
    disable_notification: false,
  };

  if (typeof appUrl === 'string' && appUrl.startsWith('https://')) {
    payload.reply_markup = {
      inline_keyboard: [[{ text: 'Open QuickChat', url: appUrl }]],
    };
  }

  try {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.description || 'Telegram API error',
      };
    }

    return { ok: true, messageId: data.result?.message_id ?? null };
  } catch (err) {
    return { ok: false, error: err.message || 'Telegram request failed' };
  }
}
