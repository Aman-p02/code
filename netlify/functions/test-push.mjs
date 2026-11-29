import { errorResponse, jsonResponse } from '../lib/http.mjs';
import { sendPushToAdmins } from '../lib/push.mjs';
import { getChatStore } from '../lib/store.mjs';

export function createTestPushHandler({
  getStoreFn = getChatStore,
  sendPushFn = sendPushToAdmins,
  env = process.env,
} = {}) {
  return async function handleTestPush(req) {
    if (req.method !== 'POST') {
      return errorResponse('Method not allowed.', 405);
    }

    const store = getStoreFn();
    const result = await sendPushFn(
      {
        type: 'TEST_NOTIFICATION',
        title: 'QuickChat Push Ready!',
        body: 'Instant notification bilkul sahi kaam kar rahi hai.',
        chatId: null,
        timestamp: Date.now(),
      },
      { store, env }
    );

    return jsonResponse(result);
  };
}

export default createTestPushHandler();

export const config = {
  path: '/api/test-push',
};
