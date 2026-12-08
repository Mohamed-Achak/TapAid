import type {Response} from 'express';
import {createRequire} from 'node:module';
import type WebPushType from 'web-push';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushType;
import {
  buildHighPriorityPushPayload,
  isHighPriorityIncident,
  validatePushSubscription,
  type HighPriorityPushPayload,
} from '../core/pushPolicy.ts';
import type {Incident} from '../core/types.ts';
import {saveStore, store} from './store.ts';

const sseClients = new Set<Response>();
const notifiedIncidentIds = new Set<string>();

let vapidConfigured = false;

function ensureVapidKeys(): {publicKey: string; privateKey: string} {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();

  let keys: {publicKey: string; privateKey: string};
  if (envPublic && envPrivate) {
    keys = {publicKey: envPublic, privateKey: envPrivate};
  } else if (store.vapidKeys?.publicKey && store.vapidKeys?.privateKey) {
    keys = store.vapidKeys;
  } else {
    const generated = webpush.generateVAPIDKeys();
    keys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
    };
    store.vapidKeys = keys;
    saveStore();
  }

  if (!vapidConfigured) {
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@tapaid.local';
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    vapidConfigured = true;
  }

  return keys;
}

export function getPublicVapidKey(): string {
  return ensureVapidKeys().publicKey;
}

export function registerPushSubscription(rawInput: unknown): {
  endpoint: string;
  activeSubscribers: number;
} {
  const checked = validatePushSubscription(rawInput);
  if (checked.valid === false) {
    throw new Error(checked.error);
  }

  const existingIdx = store.pushSubscriptions.findIndex(
    (item) => item.endpoint === checked.subscription.endpoint
  );
  if (existingIdx >= 0) {
    store.pushSubscriptions[existingIdx] = checked.subscription;
  } else {
    store.pushSubscriptions.push(checked.subscription);
  }
  saveStore();

  return {
    endpoint: checked.subscription.endpoint,
    activeSubscribers: store.pushSubscriptions.length,
  };
}

export function removePushSubscription(endpoint: string): {
  removed: boolean;
  activeSubscribers: number;
} {
  const clean = endpoint.trim();
  const before = store.pushSubscriptions.length;
  store.pushSubscriptions = store.pushSubscriptions.filter((item) => item.endpoint !== clean);
  if (store.pushSubscriptions.length !== before) {
    saveStore();
    return {removed: true, activeSubscribers: store.pushSubscriptions.length};
  }
  return {removed: false, activeSubscribers: store.pushSubscriptions.length};
}

export function registerSseClient(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  sseClients.add(res);

  const keepalive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepalive);
      sseClients.delete(res);
    }
  }, 25_000);

  res.on('close', () => {
    clearInterval(keepalive);
    sseClients.delete(res);
  });
}

function broadcastSsePayload(payload: HighPriorityPushPayload): number {
  let delivered = 0;
  const serialized = `event: high-priority-incident\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(serialized);
      delivered += 1;
    } catch {
      sseClients.delete(client);
    }
  }
  return delivered;
}

export async function notifySubscribersOfHighPriorityIncident(
  incident: Incident
): Promise<{
  notified: boolean;
  webPushSent: number;
  sseSent: number;
}> {
  if (notifiedIncidentIds.has(incident.id)) {
    return {notified: false, webPushSent: 0, sseSent: 0};
  }

  const highPriority = isHighPriorityIncident({
    incident,
    thresholds: store.wearer.thresholds,
  });
  if (!highPriority) {
    return {notified: false, webPushSent: 0, sseSent: 0};
  }

  notifiedIncidentIds.add(incident.id);
  const payload = buildHighPriorityPushPayload({
    incident,
    wearer: store.wearer,
  });

  const sseSent = broadcastSsePayload(payload);

  let webPushSent = 0;
  if (store.pushSubscriptions.length > 0) {
    ensureVapidKeys();
    const expiredEndpoints = new Set<string>();
    const encoded = JSON.stringify(payload);

    await Promise.allSettled(
      store.pushSubscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime ?? null,
              keys: sub.keys,
            },
            encoded,
            {
              TTL: 300,
              urgency: 'high',
            }
          );
          webPushSent += 1;
        } catch (err) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as {statusCode?: unknown}).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            expiredEndpoints.add(sub.endpoint);
          }
        }
      })
    );

    if (expiredEndpoints.size > 0) {
      store.pushSubscriptions = store.pushSubscriptions.filter(
        (sub) => !expiredEndpoints.has(sub.endpoint)
      );
      saveStore();
    }
  }

  return {
    notified: true,
    webPushSent,
    sseSent,
  };
}
