import type {AlertType, SensorSample, ThresholdConfig} from './types.ts';

export const EMERGENCY_CHECK_WINDOW_SECONDS = 30;

export interface NfcLaunchTrigger {
  triggered: boolean;
  alertType: AlertType;
  reason: string;
  source: 'nfc_tag';
}

export function buildNfcTagUrl(
  origin: string,
  mode: 'emergency' | 'dashboard' = 'emergency'
): string {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) {
    return mode === 'emergency' ? '/?nfc=emergency' : '/';
  }
  return mode === 'emergency' ? `${cleanOrigin}/?nfc=emergency` : `${cleanOrigin}/`;
}

export function buildNativeNfcDeepLink(
  mode: 'emergency' | 'fall' | 'hr' | 'dashboard' = 'emergency'
): string {
  return `tapaid://${mode}`;
}

export function parseNfcLaunchTrigger(urlOrSearch: string): NfcLaunchTrigger | null {
  if (!urlOrSearch) return null;
  const trimmed = urlOrSearch.trim();

  let signal = '';
  if (trimmed.toLowerCase().startsWith('tapaid://')) {
    try {
      const parsed = new URL(trimmed);
      const qSignal =
        parsed.searchParams.get('nfc')?.trim().toLowerCase() ||
        parsed.searchParams.get('trigger')?.trim().toLowerCase() ||
        '';
      const hostOrPath = `${parsed.hostname}${parsed.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase();
      signal = qSignal || hostOrPath;
    } catch {
      signal = trimmed.slice('tapaid://'.length).replace(/^\/+|\/+$/g, '').toLowerCase();
    }
  } else {
    let queryPart = trimmed;
    if (trimmed.includes('?')) {
      queryPart = trimmed.slice(trimmed.indexOf('?'));
    }
    if (!queryPart.startsWith('?')) {
      if (!queryPart.includes('=')) {
        return null;
      }
      queryPart = `?${queryPart}`;
    }
    const params = new URLSearchParams(queryPart);
    const nfcParam = params.get('nfc')?.trim().toLowerCase() ?? '';
    const triggerParam = params.get('trigger')?.trim().toLowerCase() ?? '';
    signal = nfcParam || triggerParam;
  }

  if (!signal || signal === '0' || signal === 'false' || signal === 'status' || signal === 'dashboard') {
    return null;
  }

  if (signal === 'fall') {
    return {
      triggered: true,
      alertType: 'FALL',
      reason: 'NFC tag emergency check triggered (Fall protocol · 30s window).',
      source: 'nfc_tag',
    };
  }

  if (signal === 'hr' || signal === 'hr_high' || signal === 'heart') {
    return {
      triggered: true,
      alertType: 'HR_HIGH',
      reason: 'NFC tag emergency check triggered (Heart-rate check · 30s window).',
      source: 'nfc_tag',
    };
  }

  if (signal === '1' || signal === 'true' || signal === 'emergency' || signal === 'sos' || signal === 'tap') {
    return {
      triggered: true,
      alertType: 'SOS',
      reason: 'NFC tag scanned — 30-second window to accept or deny emergency.',
      source: 'nfc_tag',
    };
  }

  return null;
}

export function createSimulatedEmergencySample(
  alertType: AlertType,
  thresholds: ThresholdConfig,
  nowMs = Date.now()
): {sample: SensorSample; reason: string} {
  if (alertType === 'FALL') {
    const peakG = Number(Math.max(3.4, thresholds.impactMinG + 0.9).toFixed(2));
    return {
      reason: `Fall impact (${peakG.toFixed(2)} g) detected — 30 seconds to confirm or deny emergency.`,
      sample: {
        timestamp: nowMs,
        ax: 0.4,
        ay: 0.5,
        az: Number(Math.sqrt(Math.max(0.1, peakG * peakG - 0.41)).toFixed(2)),
        magG: peakG,
        bpm: 118,
        spo2: 92,
        hrvMs: 42,
        batteryPct: 86,
        sosPressed: false,
        cancelPressed: false,
        wearingDetected: true,
        sim800lOnline: true,
        gsmRssi: -68,
        cellTowerId: 402,
      },
    };
  }

  if (alertType === 'HR_HIGH') {
    const highBpm = Math.max(138, thresholds.hrHighBpm + 18);
    return {
      reason: `Heart-rate spike (${highBpm} BPM > ${thresholds.hrHighBpm} BPM) — 30 seconds to confirm or deny emergency.`,
      sample: {
        timestamp: nowMs,
        ax: 0.1,
        ay: 0.2,
        az: 0.98,
        magG: 1.01,
        bpm: highBpm,
        spo2: 91,
        hrvMs: 28,
        batteryPct: 86,
        sosPressed: false,
        cancelPressed: false,
        wearingDetected: true,
        sim800lOnline: true,
        gsmRssi: -68,
        cellTowerId: 402,
      },
    };
  }

  return {
    reason: 'NFC tag / SOS emergency trigger — 30 seconds to accept or deny emergency.',
    sample: {
      timestamp: nowMs,
      ax: 0.1,
      ay: 0.2,
      az: 0.98,
      magG: 1.02,
      bpm: 114,
      spo2: 95,
      hrvMs: 36,
      batteryPct: 88,
      sosPressed: true,
      cancelPressed: false,
      wearingDetected: true,
      sim800lOnline: true,
      gsmRssi: -66,
      cellTowerId: 402,
    },
  };
}
