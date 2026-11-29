import { errorResponse, jsonResponse } from '../lib/http.mjs';
import { getServerConfigStatus } from '../lib/push.mjs';
import { getTelegramConfig } from '../lib/telegram.mjs';

export function createConfigHandler({ env = process.env } = {}) {
  return async function handleConfig(req) {
    if (req.method === 'GET') {
      const { vapidPublicKey, pushConfigured, configured, missing } =
        getServerConfigStatus(env);
      const { configured: telegramConfigured } = getTelegramConfig(env);
      return jsonResponse({
        vapidPublicKey,
        pushConfigured,
        telegramConfigured,
        configured,
        missing,
      });
    }

    return errorResponse('Method not allowed.', 405);
  };
}

export default createConfigHandler();

export const config = {
  path: '/api/config',
};
