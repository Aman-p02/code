import https from 'node:https';

export function getTelegramConfig(env = process.env) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  return {
    token,
    chatId,
    configured: Boolean(token && chatId),
  };
}

export function postJsonIPv4(url, body, { timeoutMs = 8000, requestFn = https.request } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const data = JSON.stringify(body);
    const req = requestFn(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        family: 4,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          let json = {};
          try {
            json = JSON.parse(text);
          } catch {
            // Ignore non-JSON body
          }
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            data: json,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Telegram request timed out'));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

export async function sendTelegramAlert(
  { title = 'New message on QuickChat', body, appUrl } = {},
  { env = process.env, fetchFn, postFn = postJsonIPv4 } = {}
) {
  const { token, chatId, configured } = getTelegramConfig(env);
  if (!configured) {
    return { ok: false, skipped: true, reason: 'Telegram not configured' };
  }

  const messageText = [title, body].filter(Boolean).join('\n') || 'New message on QuickChat';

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

  const url = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    let status;
    let ok;
    let data;

    if (fetchFn) {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      data = await res.json().catch(() => ({}));
      status = res.status;
      ok = res.ok;
    } else {
      const res = await postFn(url, payload, { timeoutMs: 8000 });
      data = res.data || {};
      status = res.status;
      ok = res.ok;
    }

    if (!ok || !data.ok) {
      return {
        ok: false,
        status,
        error: data.description || 'Telegram API error',
      };
    }

    return { ok: true, messageId: data.result?.message_id ?? null };
  } catch (err) {
    return { ok: false, error: err.message || 'Telegram request failed' };
  }
}
