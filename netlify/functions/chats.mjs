import {
  errorResponse,
  isValidChatId,
  jsonResponse,
  parseJsonBody,
} from '../lib/http.mjs';
import {
  deleteChat,
  getChatStore,
  listChats,
  markChatRead,
} from '../lib/store.mjs';

export function createChatsHandler({ getStoreFn = getChatStore } = {}) {
  return async function handleChats(req) {
    const store = getStoreFn();

    if (req.method === 'GET') {
      const chats = await listChats(store);
      return jsonResponse({ chats, serverTime: Date.now() });
    }

    if (req.method === 'POST') {
      const body = await parseJsonBody(req);
      if (!body || !isValidChatId(body.chatId)) {
        return errorResponse('Valid chatId is required.', 400);
      }

      if (body.action === 'markRead') {
        const chats = await markChatRead(body.chatId, store);
        return jsonResponse({ chats });
      }

      if (body.action === 'delete') {
        const chats = await deleteChat(body.chatId, store);
        return jsonResponse({ chats });
      }

      return errorResponse('Unsupported action.', 400);
    }

    return errorResponse('Method not allowed.', 405);
  };
}

export default createChatsHandler();

export const config = {
  path: '/api/chats',
};
