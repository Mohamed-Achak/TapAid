import {useCallback, useEffect, useRef, useState} from 'react';
import type {HighPriorityPushPayload} from '../core/pushPolicy';
import {apiUrl} from '../utils/mobileApi';

export type PushPermissionState = NotificationPermission | 'unsupported';

const BG_ALERT_PREF_KEY = 'tapaid_bg_alerts_enabled';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getInitialPermission(): PushPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function usePushNotifications(params: {
  onOpenIncident: (incidentId: string | null) => void;
  onIncidentBroadcast?: (payload: HighPriorityPushPayload) => void;
}) {
  const {onOpenIncident, onIncidentBroadcast} = params;
  const [permission, setPermission] = useState<PushPermissionState>(getInitialPermission);
  const [isEnabled, setIsEnabled] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const onOpenIncidentRef = useRef(onOpenIncident);
  onOpenIncidentRef.current = onOpenIncident;
  const onIncidentBroadcastRef = useRef(onIncidentBroadcast);
  onIncidentBroadcastRef.current = onIncidentBroadcast;

  const syncSubscriptionWithServer = useCallback(async (reg: ServiceWorkerRegistration) => {
    if (!('PushManager' in window) || !reg.pushManager) {
      return false;
    }

    const keyRes = await fetch(apiUrl('/api/v1/push/vapid-public-key'));
    if (!keyRes.ok) {
      throw new Error('Unable to fetch notification key from server.');
    }
    const {publicKey} = (await keyRes.json()) as {publicKey: string};

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const subJson = sub.toJSON();
    const saveRes = await fetch(apiUrl('/api/v1/push/subscribe'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({subscription: subJson}),
    });
    if (!saveRes.ok) {
      throw new Error('Could not register device for background alerts.');
    }
    return true;
  }, []);

  // Hydrate permission & existing push subscription on mount
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      setPermission('unsupported');
      setIsEnabled(false);
      return;
    }

    setPermission(Notification.permission);
    const savedPref = window.localStorage.getItem(BG_ALERT_PREF_KEY) === '1';

    let cancelled = false;
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        const existingSub = reg.pushManager ? await reg.pushManager.getSubscription() : null;
        if (cancelled) return;

        if (Notification.permission === 'granted' && (existingSub || savedPref)) {
          setIsEnabled(true);
          if (existingSub) {
            await fetch(apiUrl('/api/v1/push/subscribe'), {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({subscription: existingSub.toJSON()}),
            }).catch(() => undefined);
          }
        } else {
          setIsEnabled(false);
        }
      } catch {
        if (!cancelled) {
          setIsEnabled(Notification.permission === 'granted' && savedPref);
        }
      }
    })();

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {type?: string; incidentId?: string | null} | undefined;
      if (data?.type === 'OPEN_INCIDENT') {
        onOpenIncidentRef.current(data.incidentId ?? null);
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Live background relay over SSE -> Service Worker notification when app tab is hidden
  useEffect(() => {
    if (!isEnabled || permission !== 'granted') return;

    const source = new EventSource(apiUrl('/api/v1/events/stream'));

    const handleHighPriority = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as HighPriorityPushPayload;
        onIncidentBroadcastRef.current?.(payload);

        if (document.visibilityState === 'hidden' && 'serviceWorker' in navigator) {
          void navigator.serviceWorker.ready.then((reg) => {
            const target = reg.active ?? navigator.serviceWorker.controller;
            target?.postMessage({
              type: 'SHOW_HIGH_PRIORITY_ALERT',
              payload,
            });
          });
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };

    source.addEventListener('high-priority-incident', handleHighPriority as EventListener);

    return () => {
      source.removeEventListener('high-priority-incident', handleHighPriority as EventListener);
      source.close();
    };
  }, [isEnabled, permission]);

  const enableAlerts = useCallback(async () => {
    setError(null);
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      setPermission('unsupported');
      setError('Background notifications are not supported in this browser.');
      return false;
    }

    setIsLoading(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setIsEnabled(false);
        setError(
          result === 'denied'
            ? 'Notification permission is blocked in browser settings.'
            : 'Notification permission was not granted.'
        );
        return false;
      }

      window.localStorage.setItem(BG_ALERT_PREF_KEY, '1');
      const reg = await navigator.serviceWorker.ready;
      try {
        await syncSubscriptionWithServer(reg);
      } catch {
        // Browser push service may be unreachable in restricted networks; background SSE + SW relay stays active
      }
      setIsEnabled(true);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable background alerts.');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [syncSubscriptionWithServer]);

  const disableAlerts = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      window.localStorage.removeItem(BG_ALERT_PREF_KEY);
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        const sub = reg.pushManager ? await reg.pushManager.getSubscription() : null;
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => undefined);
          await fetch(apiUrl('/api/v1/push/subscribe'), {
            method: 'DELETE',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({endpoint}),
          }).catch(() => undefined);
        }
      }
      setIsEnabled(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    permission,
    isEnabled,
    isLoading,
    error,
    enableAlerts,
    disableAlerts,
  };
}
