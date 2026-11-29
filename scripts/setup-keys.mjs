/**
 * Generates fresh VAPID keys for Web Push and writes a local .env file if none exists.
 * Also prints exact Netlify Environment Variables to configure in the Netlify dashboard.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

const keys = webpush.generateVAPIDKeys();

const envLines = [
  `VAPID_PUBLIC_KEY=${keys.publicKey}`,
  `VAPID_PRIVATE_KEY=${keys.privateKey}`,
  `VAPID_SUBJECT=mailto:admin@example.com`,
].join('\n');

if (!fs.existsSync(ENV_PATH)) {
  fs.writeFileSync(ENV_PATH, `${envLines}\n`, 'utf8');
  console.log('Created .env with freshly generated VAPID keys.');
} else {
  console.log('.env already exists (left untouched). Generated sample keys below:');
}

console.log('\n--- Netlify Environment Variables ---');
console.log(envLines);
console.log('-------------------------------------\n');
