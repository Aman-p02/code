import { errorResponse, jsonResponse, parseJsonBody } from '../lib/http.mjs';
import {
  getChatStore,
  getSubscriptions,
  isValidSubscription,
  removeSubscription,
  saveSubscription,
} from '../lib/store.mjs';

export function createSubscribeHandler({ getStoreFn = getChatStore } = {}) {
  return async function handleSubscribe(req) {
    const store = getStoreFn();

    if (req.method === 'GET') {
      const subs = await getSubscriptions(store);
      return jsonResponse({ count: subs.length });
    }

    const body = await parseJsonBody(req);
    if (!body) {
      return errorResponse('Invalid JSON payload.', 400);
    }

    if (req.method === 'POST') {
      const subscription = body.subscription || body;
      if (!isValidSubscription(subscription)) {
        return errorResponse('Invalid push subscription object.', 400);
      }
      const userAgent = req.headers.get('user-agent') || '';
      const count = await saveSubscription(subscription, userAgent, store);
      return jsonResponse({ ok: true, count }, 201);
    }

    if (req.method === 'DELETE') {
      if (typeof body.endpoint !== 'string' || !body.endpoint) {
        return errorResponse('Endpoint is required.', 400);
      }
      const count = await removeSubscription(body.endpoint, store);
      return jsonResponse({ ok: true, count });
    }

    return errorResponse('Method not allowed.', 405);
  };
}

export default createSubscribeHandler();

export const config = {
  path: '/api/subscribe',
};
