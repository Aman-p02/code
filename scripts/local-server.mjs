/**
 * Lightweight local Node dev server for QuickChat PWA.
 * Serves public/ static files and routes /api/* directly to Netlify Function handlers.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigHandler } from '../netlify/functions/config.mjs';
import { createMessagesHandler } from '../netlify/functions/messages.mjs';
import { createChatsHandler } from '../netlify/functions/chats.mjs';
import { createSubscribeHandler } from '../netlify/functions/subscribe.mjs';
import { createTestPushHandler } from '../netlify/functions/test-push.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export function loadDotEnv(envPath = path.join(ROOT_DIR, '.env')) {
  const loaded = { ...process.env };
  if (!fs.existsSync(envPath)) return loaded;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && !(key in loaded)) {
      loaded[key] = val;
    }
  }
  return loaded;
}

export function createMemoryBlobStore() {
  const data = new Map();
  return {
    async get(key, { type = 'text' } = {}) {
      if (!data.has(key)) return null;
      const val = data.get(key);
      if (type === 'json') return JSON.parse(JSON.stringify(val));
      return typeof val === 'string' ? val : JSON.stringify(val);
    },
    async setJSON(key, value) {
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
    async delete(key) {
      data.delete(key);
    },
  };
}

export function createLocalServer({
  env = loadDotEnv(),
  store = createMemoryBlobStore(),
  sendPushFn,
  sendTelegramFn,
} = {}) {
  const getStoreFn = () => store;
  const deps = {
    getStoreFn,
    env,
    ...(sendPushFn ? { sendPushFn } : {}),
    ...(sendTelegramFn ? { sendTelegramFn } : {}),
  };

  const routes = {
    '/api/config': createConfigHandler({ env }),
    '/api/messages': createMessagesHandler(deps),
    '/api/chats': createChatsHandler({ getStoreFn }),
    '/api/subscribe': createSubscribeHandler({ getStoreFn }),
    '/api/test-push': createTestPushHandler(deps),
  };

  return http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || 'localhost';
      const url = new URL(req.url || '/', `http://${host}`);

      if (routes[url.pathname]) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;

        const webReq = new Request(url.toString(), {
          method: req.method,
          headers: req.headers,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
        });

        const webRes = await routes[url.pathname](webReq);
        res.statusCode = webRes.status;
        webRes.headers.forEach((value, key) => res.setHeader(key, value));
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
        return;
      }

      let relPath = decodeURIComponent(url.pathname);
      if (relPath === '/') relPath = '/index.html';
      if (relPath === '/admin') relPath = '/admin.html';

      const filePath = path.resolve(PUBLIC_DIR, `.${relPath}`);
      if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      if (relPath === '/sw.js') {
        res.setHeader('Cache-Control', 'no-cache');
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err.message || 'Internal error' }));
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8888);
  const env = loadDotEnv();
  const server = createLocalServer({ env });
  server.listen(port, '127.0.0.1', () => {
    console.log(`QuickChat local server running at http://127.0.0.1:${port}`);
    console.log(`Visitor chat: http://127.0.0.1:${port}/`);
    console.log(`Admin PWA:    http://127.0.0.1:${port}/admin.html`);
  });
}
