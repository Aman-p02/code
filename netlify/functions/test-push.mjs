import { errorResponse, jsonResponse } from '../lib/http.mjs';
import { sendPushToAdmins } from '../lib/push.mjs';
import { getChatStore } from '../lib/store.mjs';
import { sendTelegramAlert } from '../lib/telegram.mjs';

export function createTestPushHandler({
  getStoreFn = getChatStore,
  sendPushFn = sendPushToAdmins,
  sendTelegramFn = sendTelegramAlert,
  env = process.env,
} = {}) {
  return async function handleTestPush(req) {
    if (req.method !== 'POST') {
      return errorResponse('Method not allowed.', 405);
    }

    const store = getStoreFn();
    const appUrl = `${new URL(req.url).origin}/admin.html`;
    const [pushResult, telegramResult] = await Promise.all([
      sendPushFn(
        {
          type: 'TEST_NOTIFICATION',
          title: 'QuickChat Push Ready!',
          body: 'Instant notification bilkul sahi kaam kar rahi hai.',
          chatId: null,
          timestamp: Date.now(),
        },
        { store, env }
      ),
      sendTelegramFn(
        {
          title: 'QuickChat Test Alert',
          body: 'Telegram instant lock-screen notification bilkul sahi kaam kar rahi hai!',
          appUrl,
        },
        { env }
      ),
    ]);

    return jsonResponse({ ...pushResult, telegram: telegramResult });
  };
}

export default createTestPushHandler();

export const config = {
  path: '/api/test-push',
};
