import {
  errorResponse,
  isValidChatId,
  jsonResponse,
  parseJsonBody,
} from '../lib/http.mjs';
import { sendPushToAdmins } from '../lib/push.mjs';
import {
  appendMessage,
  deleteChat,
  getChatMessages,
  getChatStore,
  getSubscriptions,
  markChatRead,
} from '../lib/store.mjs';
import { sendTelegramAlert } from '../lib/telegram.mjs';

const DEFAULT_CHAT_ID = 'global_chat';

export function createMessagesHandler({
  getStoreFn = getChatStore,
  sendPushFn = sendPushToAdmins,
  sendTelegramFn = sendTelegramAlert,
  env = process.env,
} = {}) {
  return async function handleMessages(req) {
    const store = getStoreFn();

    if (req.method === 'GET') {
      const url = new URL(req.url);
      const chatId = url.searchParams.get('chatId') || DEFAULT_CHAT_ID;
      const since = Number(url.searchParams.get('since') || '0');
      const markRead = url.searchParams.get('markRead') === '1';

      if (!isValidChatId(chatId)) {
        return errorResponse('Valid chatId is required.', 400);
      }

      if (markRead) {
        await markChatRead(chatId, store);
      }

      const result = await getChatMessages(chatId, since, store);
      return jsonResponse({
        ...result,
        serverTime: Date.now(),
      });
    }

    if (req.method === 'POST') {
      const body = await parseJsonBody(req);
      if (!body) {
        return errorResponse('Invalid JSON payload.', 400);
      }

      const {
        chatId = DEFAULT_CHAT_ID,
        sender,
        name,
        clientId,
        text,
      } = body;
      if (!isValidChatId(chatId)) {
        return errorResponse('Valid chatId is required.', 400);
      }

      if (sender !== 'visitor' && sender !== 'admin') {
        return errorResponse('Sender must be visitor or admin.', 400);
      }

      if (typeof text !== 'string' || !text.trim()) {
        return errorResponse('Message text cannot be empty.', 400);
      }

      const appUrl = `${new URL(req.url).origin}/admin.html`;
      const telegramPromise =
        sender === 'visitor'
          ? sendTelegramFn(
              {
                title: 'New message on QuickChat',
                appUrl,
              },
              { env }
            )
          : Promise.resolve(null);

      const [subscriptions, { message, summary }] = await Promise.all([
        sender === 'visitor' && sendPushFn === sendPushToAdmins
          ? getSubscriptions(store)
          : Promise.resolve(null),
        appendMessage({ chatId, sender, name, clientId, text }, store),
      ]);

      let pushResult = null;
      let telegramResult = null;
      if (sender === 'visitor') {
        [pushResult, telegramResult] = await Promise.all([
          sendPushFn(
            {
              type: 'NEW_MESSAGE',
              title: `New message from ${summary.name}`,
              body: message.text.slice(0, 140),
              chatId,
              senderName: summary.name,
              message,
              timestamp: message.createdAt,
            },
            { store, env, subscriptions }
          ),
          telegramPromise,
        ]);
      }

      return jsonResponse({ message, pushResult, telegramResult }, 201);
    }

    if (req.method === 'DELETE') {
      const url = new URL(req.url);
      const chatId = url.searchParams.get('chatId') || DEFAULT_CHAT_ID;
      if (!isValidChatId(chatId)) {
        return errorResponse('Valid chatId is required.', 400);
      }
      await deleteChat(chatId, store);
      return jsonResponse({ ok: true, chatId });
    }

    return errorResponse('Method not allowed.', 405);
  };
}

export default createMessagesHandler();

export const config = {
  path: '/api/messages',
};
