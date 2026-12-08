/// <reference lib="webworker" />
import {clientsClaim} from 'workbox-core';
import {cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute, type PrecacheEntry} from 'workbox-precaching';
import {NavigationRoute, registerRoute} from 'workbox-routing';
import type {HighPriorityPushPayload} from './core/pushPolicy';

declare global {
  interface Window {
    __WB_MANIFEST?: Array<PrecacheEntry | string>;
  }
}

interface TapAidServiceWorkerScope {
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(options?: {
      type?: 'window' | 'worker' | 'sharedworker' | 'all';
      includeUncontrolled?: boolean;
    }): Promise<
      Array<{
        url: string;
        focus?: () => Promise<unknown>;
        postMessage: (message: unknown) => void;
      }>
    >;
    openWindow?: (url: string) => Promise<unknown>;
  };
  registration: ServiceWorkerRegistration;
  location: Location;
  addEventListener: {
    (type: 'install', listener: (event: Event & {waitUntil(f: Promise<unknown>): void}) => void): void;
    (type: 'activate', listener: (event: Event & {waitUntil(f: Promise<unknown>): void}) => void): void;
    (
      type: 'push',
      listener: (
        event: Event & {
          data?: {json(): unknown; text(): string} | null;
          waitUntil(f: Promise<unknown>): void;
        }
      ) => void
    ): void;
    (
      type: 'notificationclick',
      listener: (
        event: Event & {
          notification: Notification;
          action: string;
          waitUntil(f: Promise<unknown>): void;
        }
      ) => void
    ): void;
    (
      type: 'message',
      listener: (
        event: MessageEvent & {
          data?: {type?: string; payload?: HighPriorityPushPayload};
          waitUntil?(f: Promise<unknown>): void;
        }
      ) => void
    ): void;
  };
}

const sw = self as unknown as TapAidServiceWorkerScope;

cleanupOutdatedCaches();

const manifestEntries = self.__WB_MANIFEST;
if (Array.isArray(manifestEntries) && manifestEntries.length > 0) {
  precacheAndRoute(manifestEntries);
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api\//],
    })
  );
}

void sw.skipWaiting();
clientsClaim();

async function displayHighPriorityIncidentNotification(
  payload: Partial<HighPriorityPushPayload> & {incidentId?: string}
): Promise<void> {
  const incidentId = payload.incidentId || 'active';
  const tag = payload.tag || `incident-${incidentId}`;
  const title = payload.title || 'TapAid Urgent Incident';
  const body =
    payload.body ||
    `High-priority incident ${incidentId} was opened by the TapAid Native AI Agent.`;
  const targetUrl =
    payload.url || `/?tab=incidents&incidentId=${encodeURIComponent(incidentId)}`;

  // Deduplicate active notification for the same incident (e.g. Web Push + SSE background relay)
  try {
    const existing = await sw.registration.getNotifications({tag});
    if (existing.length > 0) {
      return;
    }
  } catch {
    // Proceed cleanly if getNotifications is restricted
  }

  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: payload.requireInteraction ?? true,
    vibrate: [250, 100, 250, 100, 350],
    data: {
      incidentId,
      url: targetUrl,
    },
  };

  await sw.registration.showNotification(title, options);
}

sw.addEventListener('install', (event) => {
  event.waitUntil(sw.skipWaiting());
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(sw.clients.claim());
});

sw.addEventListener('push', (event) => {
  let payload: Partial<HighPriorityPushPayload> = {};
  if (event.data) {
    try {
      payload = event.data.json() as Partial<HighPriorityPushPayload>;
    } catch {
      const text = event.data.text();
      payload = {body: text};
    }
  }

  event.waitUntil(displayHighPriorityIncidentNotification(payload));
});

sw.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
    return;
  }
  if (event.data.type === 'SHOW_HIGH_PRIORITY_ALERT' && event.data.payload) {
    const promise = displayHighPriorityIncidentNotification(event.data.payload);
    if (typeof event.waitUntil === 'function') {
      event.waitUntil(promise);
    } else {
      void promise;
    }
  }
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification.data ?? {}) as {
    incidentId?: string;
    url?: string;
  };
  const targetUrl =
    data.url ||
    (data.incidentId
      ? `/?tab=incidents&incidentId=${encodeURIComponent(data.incidentId)}`
      : '/?tab=incidents');

  event.waitUntil(
    (async () => {
      const clientList = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        const sameOrigin = client.url.startsWith(sw.location.origin);
        if (sameOrigin && typeof client.focus === 'function') {
          await client.focus();
          client.postMessage({
            type: 'OPEN_INCIDENT',
            incidentId: data.incidentId || null,
            url: targetUrl,
          });
          return;
        }
      }

      if (typeof sw.clients.openWindow === 'function') {
        await sw.clients.openWindow(targetUrl);
      }
    })()
  );
});
