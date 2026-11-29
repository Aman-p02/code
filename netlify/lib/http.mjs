export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function errorResponse(message, status = 400, extra = {}) {
  return jsonResponse({ error: message, ...extra }, status);
}

export async function parseJsonBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export function isValidChatId(chatId) {
  return typeof chatId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(chatId);
}
