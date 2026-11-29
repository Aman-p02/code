import webpush from 'web-push';
import { getSubscriptions, removeSubscriptions } from './store.mjs';

export function getServerConfigStatus(env = process.env) {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (env.VAPID_SUBJECT || 'mailto:admin@example.com').trim();

  const missing = [];
  if (!publicKey) missing.push('VAPID_PUBLIC_KEY');
  if (!privateKey) missing.push('VAPID_PRIVATE_KEY');

  return {
    vapidPublicKey: publicKey || null,
    pushConfigured: Boolean(publicKey && privateKey),
    configured: missing.length === 0,
    missing,
    subject,
    privateKey,
  };
}

export async function sendPushToAdmins(
  payload,
  { store, pushClient = webpush, env = process.env, subscriptions: preloadedSubs = null } = {}
) {
  const status = getServerConfigStatus(env);
  if (!status.pushConfigured) {
    return {
      sent: 0,
      failed: 0,
      pruned: 0,
      reason: 'VAPID keys not configured',
    };
  }

  const subscriptions = preloadedSubs ?? (await getSubscriptions(store));
  if (!subscriptions.length) {
    return { sent: 0, failed: 0, pruned: 0, reason: 'No subscribed admin devices' };
  }

  pushClient.setVapidDetails(status.subject, status.vapidPublicKey, status.privateKey);
  const body = JSON.stringify(payload);
  const options = {
    TTL: 300,
    urgency: 'high',
    timeout: 5000,
  };

  const results = await Promise.allSettled(
    subscriptions.map((sub) => pushClient.sendNotification(sub, body, options))
  );

  let sent = 0;
  let failed = 0;
  const staleEndpoints = [];

  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      sent += 1;
      return;
    }
    failed += 1;
    const code = res.reason?.statusCode;
    if (code === 404 || code === 410) {
      staleEndpoints.push(subscriptions[idx].endpoint);
    }
  });

  if (staleEndpoints.length) {
    await removeSubscriptions(staleEndpoints, store);
  }

  return {
    sent,
    failed,
    pruned: staleEndpoints.length,
  };
}
