import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createConfigHandler } from '../netlify/functions/config.mjs';
import { createMessagesHandler } from '../netlify/functions/messages.mjs';
import { createSubscribeHandler } from '../netlify/functions/subscribe.mjs';
import { createTestPushHandler } from '../netlify/functions/test-push.mjs';
import { sendPushToAdmins } from '../netlify/lib/push.mjs';
import { saveSubscription, getSubscriptions } from '../netlify/lib/store.mjs';
import { EventEmitter } from 'node:events';
import { sendTelegramAlert, postJsonIPv4 } from '../netlify/lib/telegram.mjs';
import { createLocalServer, createMemoryBlobStore } from '../scripts/local-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const TEST_ENV = {
  VAPID_PUBLIC_KEY: 'BTestPublicKey12345',
  VAPID_PRIVATE_KEY: 'TestPrivateKey12345',
  VAPID_SUBJECT: 'mailto:admin@example.com',
  TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN',
  TELEGRAM_CHAT_ID: '987654321',
};

const SAMPLE_SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/sample-device-token',
  expirationTime: null,
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
};

test('PWA manifest, PNG icons, direct single-chat page, and per-message sw.js are valid', () => {
  const manifestPath = path.join(ROOT_DIR, 'public', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.start_url, '/admin.html');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  for (const icon of manifest.icons) {
    const iconFile = path.join(ROOT_DIR, 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(iconFile), `Missing icon: ${iconFile}`);
    const bytes = fs.readFileSync(iconFile);
    assert.deepEqual(bytes.subarray(0, 4), Buffer.from([137, 80, 78, 71]), 'Icon must be PNG');
  }

  const adminHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'admin.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf8');
  assert.equal(manifest.background_color, '#000000');
  assert.equal(adminHtml.includes('pin-screen'), false);
  assert.equal(adminHtml.includes('inbox-pane'), false);
  assert.ok(adminHtml.includes('admin-messages'));
  assert.ok(adminHtml.includes('tg-badge'));
  assert.ok(adminHtml.includes('clear-btn'));
  assert.ok(adminHtml.includes('emoji-btn'));
  assert.ok(indexHtml.includes('clear-btn'));
  assert.ok(indexHtml.includes('emoji-btn'));
  assert.equal(indexHtml.includes('visitor-name'), false);
  assert.equal(/Aapka|bheja|likhein|bilkul|Saari/i.test(adminHtml + indexHtml), false);

  const swJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  assert.ok(swJs.includes('tag: `msg-${uniqueId}`'));
  assert.ok(swJs.includes('renotify: true'));
  assert.ok(swJs.includes('vibrate:'));

  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'public', 'styles.css'), 'utf8');
  assert.ok(stylesCss.includes('58px + env(safe-area-inset-bottom)'));
  assert.ok(stylesCss.includes('.msg-tick.seen'));
  assert.ok(stylesCss.includes('.typing-dot'));

  const visitorJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'visitor.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'admin.js'), 'utf8');
  assert.ok(visitorJs.includes('bindDeviceClear'));
  assert.ok(adminJs.includes('bindDeviceClear'));
  assert.equal(visitorJs.includes("method: 'DELETE'"), false);
  assert.equal(adminJs.includes("method: 'DELETE'"), false);
});

test('config endpoint exposes public VAPID and Telegram status safely', async () => {
  const handler = createConfigHandler({ env: TEST_ENV });

  const getRes = await handler(new Request('http://localhost/api/config'));
  assert.equal(getRes.status, 200);
  const cfg = await getRes.json();
  assert.equal(cfg.vapidPublicKey, TEST_ENV.VAPID_PUBLIC_KEY);
  assert.equal(cfg.configured, true);
  assert.equal(cfg.telegramConfigured, true);
  assert.equal('privateKey' in cfg, false);

  const unconfigured = createConfigHandler({ env: {} });
  const missingRes = await unconfigured(new Request('http://localhost/api/config'));
  const missingCfg = await missingRes.json();
  assert.equal(missingCfg.configured, false);
  assert.equal(missingCfg.telegramConfigured, false);
  assert.deepEqual(missingCfg.missing, ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']);
});

test('sendTelegramAlert sends privacy-safe ping and attaches HTTPS Open QuickChat button', async () => {
  const requests = [];
  const fakeFetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), {
      status: 200,
    });
  };

  const res = await sendTelegramAlert(
    {
      title: 'New message on QuickChat',
      appUrl: 'https://example.netlify.app/admin.html',
    },
    { env: TEST_ENV, fetchFn: fakeFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(res.messageId, 42);
  assert.equal(
    requests[0].url,
    'https://api.telegram.org/bot123456:TEST_BOT_TOKEN/sendMessage'
  );
  assert.equal(requests[0].body.chat_id, '987654321');
  assert.equal(requests[0].body.text, 'New message on QuickChat');
  assert.equal(requests[0].body.disable_notification, false);
  assert.equal(
    requests[0].body.reply_markup.inline_keyboard[0][0].url,
    'https://example.netlify.app/admin.html'
  );

  // HTTP localhost URL does not attach inline_keyboard button
  await sendTelegramAlert(
    {
      title: 'New message on QuickChat',
      appUrl: 'http://127.0.0.1:8888/admin.html',
    },
    { env: TEST_ENV, fetchFn: fakeFetch }
  );
  assert.equal('reply_markup' in requests[1].body, false);

  // Skips gracefully when env is missing
  const skipped = await sendTelegramAlert(
    { title: 'New message on QuickChat' },
    { env: {}, fetchFn: fakeFetch }
  );
  assert.equal(skipped.skipped, true);
});

test('postJsonIPv4 forces family: 4 to prevent Netlify/Lambda IPv6 timeout', async () => {
  const capturedOpts = [];
  const fakeRequestFn = (opts, cb) => {
    capturedOpts.push(opts);
    const req = new EventEmitter();
    req.write = () => {};
    req.destroy = () => {};
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      cb(res);
      res.emit('data', JSON.stringify({ ok: true, result: { message_id: 77 } }));
      res.emit('end');
    };
    return req;
  };

  const res = await postJsonIPv4(
    'https://api.telegram.org/bot123:ABC/sendMessage',
    { chat_id: '987', text: 'Namaste 🙏' },
    { requestFn: fakeRequestFn }
  );

  assert.equal(capturedOpts[0].family, 4);
  assert.equal(capturedOpts[0].hostname, 'api.telegram.org');
  assert.equal(res.ok, true);
  assert.equal(res.data.result.message_id, 77);
});

test('every visitor message triggers both Web Push and Telegram alert in parallel', async () => {
  const store = createMemoryBlobStore();
  const pushCalls = [];
  const telegramCalls = [];

  const messagesHandler = createMessagesHandler({
    getStoreFn: () => store,
    sendPushFn: async (payload) => {
      pushCalls.push(payload);
      return { sent: 1, failed: 0, pruned: 0 };
    },
    sendTelegramFn: async (payload) => {
      telegramCalls.push(payload);
      return { ok: true, messageId: 1 };
    },
    env: TEST_ENV,
  });

  const msg1Res = await messagesHandler(
    new Request('https://demo.netlify.app/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: 'visitor',
        clientId: 'c_laptop_1',
        name: 'Aman',
        text: 'First message',
      }),
    })
  );
  assert.equal(msg1Res.status, 201);
  const msg1Json = await msg1Res.json();

  await new Promise((resolve) => setTimeout(resolve, 5));

  const msg2Res = await messagesHandler(
    new Request('https://demo.netlify.app/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: 'visitor',
        clientId: 'c_laptop_1',
        name: 'Aman',
        text: 'Second message',
      }),
    })
  );
  assert.equal(msg2Res.status, 201);
  assert.equal(pushCalls.length, 2);
  assert.equal(telegramCalls.length, 2);
  assert.equal(telegramCalls[0].title, 'New message on QuickChat');
  assert.equal('text' in telegramCalls[0], false);
  assert.equal(telegramCalls[0].appUrl, 'https://demo.netlify.app/admin.html');
  assert.notEqual(pushCalls[0].message.id, pushCalls[1].message.id);

  // Admin reply does NOT trigger visitor->admin push/Telegram alert
  const replyRes = await messagesHandler(
    new Request('https://demo.netlify.app/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'admin', text: 'Haan bataiye!' }),
    })
  );
  assert.equal(replyRes.status, 201);
  assert.equal(pushCalls.length, 2);
  assert.equal(telegramCalls.length, 2);

  // Unified poll returns all messages in room
  const allRes = await messagesHandler(new Request('http://localhost/api/messages?since=0'));
  const allJson = await allRes.json();
  assert.equal(allJson.totalCount, 3);
  assert.equal(allJson.messages.length, 3);

  // Incremental poll returns only messages after msg1
  const incRes = await messagesHandler(
    new Request(`http://localhost/api/messages?since=${msg1Json.message.createdAt}`)
  );
  const incJson = await incRes.json();
  assert.ok(incJson.messages.length >= 1);

  // Delete clears unified chat
  const delRes = await messagesHandler(
    new Request('http://localhost/api/messages', { method: 'DELETE' })
  );
  assert.equal(delRes.status, 200);
  const afterDel = await (
    await messagesHandler(new Request('http://localhost/api/messages?since=0'))
  ).json();
  assert.equal(afterDel.totalCount, 0);

  // Typing and seen state updates work for both visitor and admin
  const typingRes = await messagesHandler(
    new Request('http://localhost/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'typing',
        sender: 'visitor',
        clientId: 'c_laptop_1',
        active: true,
      }),
    })
  );
  assert.equal(typingRes.status, 200);
  const typingJson = await typingRes.json();
  assert.equal(typingJson.typing.visitor, true);
  assert.equal(typingJson.typing.visitorClientId, 'c_laptop_1');

  const seenRes = await messagesHandler(
    new Request('http://localhost/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'seen',
        reader: 'admin',
        seenAt: msg1Json.message.createdAt,
      }),
    })
  );
  assert.equal(seenRes.status, 200);
  const pollState = await (
    await messagesHandler(new Request('http://localhost/api/messages?since=0'))
  ).json();
  assert.equal(pollState.typing.visitor, true);
  assert.equal(pollState.seen.adminSeenAt, msg1Json.message.createdAt);

  // Sending a visitor message clears visitor typing automatically
  await messagesHandler(
    new Request('https://demo.netlify.app/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: 'visitor',
        clientId: 'c_laptop_1',
        text: 'Done typing',
      }),
    })
  );
  const afterSendState = await (
    await messagesHandler(new Request('http://localhost/api/messages?since=0'))
  ).json();
  assert.equal(afterSendState.typing.visitor, false);
});

test('sendPushToAdmins uses high urgency and prunes expired 410 subscriptions', async () => {
  const store = createMemoryBlobStore();
  await saveSubscription(SAMPLE_SUB, 'Redmi Note 11 Chrome', store);
  await saveSubscription(
    {
      ...SAMPLE_SUB,
      endpoint: 'https://fcm.googleapis.com/fcm/send/expired-token',
    },
    'Old Phone',
    store
  );

  const sentOptions = [];
  const mockPushClient = {
    setVapidDetails() {},
    async sendNotification(sub, _body, opts) {
      sentOptions.push({ endpoint: sub.endpoint, opts });
      if (sub.endpoint.includes('expired-token')) {
        const err = new Error('Gone');
        err.statusCode = 410;
        throw err;
      }
      return { statusCode: 201 };
    },
  };

  const result = await sendPushToAdmins(
    { title: 'Test', body: 'Hello' },
    { store, pushClient: mockPushClient, env: TEST_ENV }
  );

  assert.equal(result.sent, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.pruned, 1);
  assert.equal(sentOptions[0].opts.urgency, 'high');
  assert.equal(sentOptions[0].opts.TTL, 300);
  assert.equal(sentOptions[0].opts.timeout, 5000);

  const remaining = await getSubscriptions(store);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].endpoint, SAMPLE_SUB.endpoint);
});

test('subscribe and test-push endpoints work directly and report Telegram status', async () => {
  const store = createMemoryBlobStore();
  const subscribeHandler = createSubscribeHandler({ getStoreFn: () => store });
  const testPushHandler = createTestPushHandler({
    getStoreFn: () => store,
    sendPushFn: async (_payload, { store: s }) => {
      const subs = await getSubscriptions(s);
      return { sent: subs.length, failed: 0, pruned: 0 };
    },
    sendTelegramFn: async () => ({ ok: true, messageId: 99 }),
    env: TEST_ENV,
  });

  const subRes = await subscribeHandler(
    new Request('http://localhost/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: SAMPLE_SUB }),
    })
  );
  assert.equal(subRes.status, 201);
  assert.equal((await subRes.json()).count, 1);

  const testRes = await testPushHandler(
    new Request('http://localhost/api/test-push', {
      method: 'POST',
    })
  );
  assert.equal(testRes.status, 200);
  const testJson = await testRes.json();
  assert.equal(testJson.sent, 1);
  assert.equal(testJson.telegram.ok, true);
});

test('local HTTP server serves frontend pages and API routes end-to-end', async () => {
  const pushEvents = [];
  const telegramEvents = [];
  const server = createLocalServer({
    env: TEST_ENV,
    sendPushFn: async (payload) => {
      pushEvents.push(payload);
      return { sent: 1, failed: 0, pruned: 0 };
    },
    sendTelegramFn: async (payload) => {
      telegramEvents.push(payload);
      return { ok: true, messageId: 7 };
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.match(await homeRes.text(), /QuickChat/);

    const adminRes = await fetch(`${baseUrl}/admin`);
    assert.equal(adminRes.status, 200);
    const adminHtml = await adminRes.text();
    assert.match(adminHtml, /manifest\.json/);
    assert.equal(adminHtml.includes('inbox-pane'), false);

    const swRes = await fetch(`${baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.match(await swRes.text(), /showNotification/);

    const msgRes = await fetch(`${baseUrl}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: 'visitor',
        name: 'Ravi',
        text: 'Hi from browser',
      }),
    });
    assert.equal(msgRes.status, 201);
    assert.equal(pushEvents.length, 1);
    assert.equal(telegramEvents.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
