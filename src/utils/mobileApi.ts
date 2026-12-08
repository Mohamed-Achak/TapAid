import {Capacitor} from '@capacitor/core';
import {buildApiUrl, normalizeApiBaseUrl} from '../core/apiUrl';
import type {WearerProfile} from '../core/types';

const WEARER_CACHE_KEY = 'tapaid.mobile.wearerCache.v1';
const API_BASE_URL_KEY = 'tapaid.mobile.apiBaseUrl.v1';

export function isNativeMobileRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getMobilePlatformLabel(): 'ios' | 'android' | 'web' {
  try {
    const platform = Capacitor.getPlatform();
    if (platform === 'ios' || platform === 'android') return platform;
    return 'web';
  } catch {
    return 'web';
  }
}

export function loadCustomApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(API_BASE_URL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCustomApiBaseUrl(rawUrl: string): string {
  const clean = normalizeApiBaseUrl(rawUrl);
  if (typeof window !== 'undefined') {
    try {
      if (clean) {
        window.localStorage.setItem(API_BASE_URL_KEY, clean);
      } else {
        window.localStorage.removeItem(API_BASE_URL_KEY);
      }
    } catch {
      // Ignore storage unavailability
    }
  }
  return clean;
}

export function apiUrl(path: string): string {
  const customUrl = loadCustomApiBaseUrl();
  const envUrl =
    (import.meta as unknown as {env?: Record<string, string | undefined>}).env?.VITE_API_BASE_URL ||
    '';
  const rawBase = customUrl || envUrl;
  const baseUrl = rawBase ? normalizeApiBaseUrl(rawBase) : '';
  return buildApiUrl(path, baseUrl);
}

export function loadCachedWearer(): WearerProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WEARER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as WearerProfile) : null;
  } catch {
    return null;
  }
}

export function saveCachedWearer(wearer: WearerProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WEARER_CACHE_KEY, JSON.stringify(wearer));
  } catch {
    // Ignore storage unavailability
  }
}
