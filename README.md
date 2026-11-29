# QuickChat PWA (Netlify + Instant Push Notifications)

Lightweight Visitor-to-PWA chat web app with zero login — built with plain HTML, CSS, JavaScript, **Netlify Functions**, **Netlify Blobs**, and **Web Push (`web-push`)**.

## Project Structure
- `public/index.html`, `public/visitor.js` — Simple visitor chat website (open in any Chrome browser, no login).
- `public/admin.html`, `public/admin.js` — PWA inbox (install on Android Chrome / Redmi Note 11, opens directly with no login).
- `public/manifest.json`, `public/sw.js`, `public/icons/*` — PWA manifest & Service Worker for background notifications.
- `netlify/functions/*` — Serverless API endpoints (`/api/config`, `/api/messages`, `/api/chats`, `/api/subscribe`, `/api/test-push`).
- `netlify/lib/*` — Blob storage & high-priority Web Push helpers.

## Deploy on Netlify (Free)

### 1. Generate VAPID Keys
Run locally:
```bash
npm install
npm run setup
```
This prints 3 environment variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`.

### 2. Deploy to Netlify
- **Option A (GitHub):** Push this folder to GitHub -> Netlify Dashboard -> **Add new site -> Import an existing project**.
- **Option B (Netlify CLI):**
  ```bash
  npx netlify-cli login
  npx netlify-cli init
  npx netlify-cli deploy --prod
  ```

### 3. Add Environment Variables on Netlify
Go to **Netlify Dashboard -> Site configuration -> Environment variables** and add:
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (e.g. `mailto:your@email.com`)
- **Recommended for 0-1s Screen-Off Alerts on Redmi/MIUI:**
  - `TELEGRAM_BOT_TOKEN` (from `@BotFather`)
  - `TELEGRAM_CHAT_ID` (from `@userinfobot`, and press **Start** in your bot once!)

Then trigger **Deploys -> Trigger deploy** once so the live functions read the new variables.

## Setup on Redmi Note 11 (Android Chrome)
1. Open `https://your-site.netlify.app/admin.html` in Chrome on your Redmi Note 11.
2. Tap **Install App** (or Chrome menu -> **Install app / Add to Home screen**).
3. Open the installed **QuickChat** app from your home screen -> tap **Enable Notifications** -> Allow.
4. Tap **Test 1s Push** to confirm instant notification delivery.
5. **MIUI / HyperOS Battery Setting (Important for 1-sec speed):**
   - **Settings -> Apps -> Chrome** (and **QuickChat**) -> **Battery saver** -> **No restrictions**.
   - Under Notifications -> enable **Show notifications**, **Floating notifications**, and **Sound**.

## Local Testing
```bash
npm test
npm start
```
Open `http://127.0.0.1:8888/` (visitor) and `http://127.0.0.1:8888/admin.html` (PWA inbox).
*(Note: Background push notifications require HTTPS on Netlify or `127.0.0.1`/`localhost`.)*
