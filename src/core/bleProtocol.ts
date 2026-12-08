import type {SensorSample, ThresholdConfig, WearerLanguage} from './types.ts';

// Custom 128-bit UUIDs for TapAid ESP32 BLE GATT Service
export const TAPAID_BLE_SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const TELEMETRY_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';
export const ALERT_EVENT_CHAR_UUID = 'cba1d466-344c-4be3-ab3f-189f80dd7518';
export const NVS_CONFIG_CHAR_UUID = 'd2912856-56f3-4d62-a2a0-48b9e6c1e210';
export const CONTROL_CMD_CHAR_UUID = 'e9a01b22-8f12-4c11-9b34-70d91a54f001';

export const PACKET_BYTE_LENGTH = 16;

/**
 * Encodes a SensorSample into the 16-byte binary BLE GATT notification frame
 * used by the TapAid ESP32 firmware.
 */
export function encodeSensorPacket(sample: SensorSample): Uint8Array {
  const buffer = new ArrayBuffer(PACKET_BYTE_LENGTH);
  const view = new DataView(buffer);

  view.setInt16(0, Math.round(sample.ax * 1000), true);
  view.setInt16(2, Math.round(sample.ay * 1000), true);
  view.setInt16(4, Math.round(sample.az * 1000), true);
  view.setUint8(6, Math.max(0, Math.min(255, Math.round(sample.bpm))));
  view.setUint8(7, Math.max(0, Math.min(100, Math.round(sample.spo2))));
  view.setUint16(8, Math.max(0, Math.min(65535, Math.round(sample.hrvMs))), true);
  view.setUint8(10, Math.max(0, Math.min(100, Math.round(sample.batteryPct))));

  let flags = 0;
  if (sample.sosPressed) flags |= 1 << 0;
  if (sample.cancelPressed) flags |= 1 << 1;
  if (sample.wearingDetected) flags |= 1 << 2;
  if (sample.sim800lOnline) flags |= 1 << 3;
  view.setUint8(11, flags);

  view.setInt16(12, Math.round(sample.gsmRssi), true);
  view.setUint16(14, Math.max(0, Math.min(65535, Math.round(sample.cellTowerId))), true);

  return new Uint8Array(buffer);
}

/**
 * Decodes a 16-byte BLE GATT DataView notification from the TapAid ESP32 bracelet
 * into a structured SensorSample.
 */
export function decodeSensorPacket(data: DataView, timestamp = Date.now()): SensorSample {
  if (data.byteLength < PACKET_BYTE_LENGTH) {
    throw new Error(
      `Invalid TapAid BLE packet length: expected ${PACKET_BYTE_LENGTH} bytes, got ${data.byteLength}`
    );
  }

  const ax = data.getInt16(0, true) / 1000;
  const ay = data.getInt16(2, true) / 1000;
  const az = data.getInt16(4, true) / 1000;
  const magG = Number(Math.sqrt(ax * ax + ay * ay + az * az).toFixed(3));

  const bpm = data.getUint8(6);
  const spo2 = data.getUint8(7);
  const hrvMs = data.getUint16(8, true);
  const batteryPct = data.getUint8(10);
  const flags = data.getUint8(11);
  const gsmRssi = data.getInt16(12, true);
  const cellTowerId = data.getUint16(14, true);

  return {
    timestamp,
    ax: Number(ax.toFixed(3)),
    ay: Number(ay.toFixed(3)),
    az: Number(az.toFixed(3)),
    magG,
    bpm,
    spo2,
    hrvMs,
    batteryPct,
    sosPressed: Boolean(flags & (1 << 0)),
    cancelPressed: Boolean(flags & (1 << 1)),
    wearingDetected: Boolean(flags & (1 << 2)),
    sim800lOnline: Boolean(flags & (1 << 3)),
    gsmRssi,
    cellTowerId,
  };
}

export interface NvsSyncPayload {
  v: number;
  lang: WearerLanguage;
  hrHi: number;
  hrLo: number;
  fallG: number;
  contacts: string[];
}

export function serializeNvsConfig(params: {
  configVersion: number;
  language: WearerLanguage;
  thresholds: ThresholdConfig;
  phones: string[];
}): Uint8Array {
  const payload: NvsSyncPayload = {
    v: params.configVersion,
    lang: params.language,
    hrHi: params.thresholds.hrHighBpm,
    hrLo: params.thresholds.hrLowBpm,
    fallG: params.thresholds.impactMinG,
    contacts: params.phones.slice(0, 3),
  };
  return new TextEncoder().encode(JSON.stringify(payload));
}
