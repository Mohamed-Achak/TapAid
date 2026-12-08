import {Capacitor} from '@capacitor/core';
import {BleClient, dataViewToText} from '@capacitor-community/bluetooth-le';
import {useCallback, useRef, useState} from 'react';
import {
  ALERT_EVENT_CHAR_UUID,
  CONTROL_CMD_CHAR_UUID,
  decodeSensorPacket,
  NVS_CONFIG_CHAR_UUID,
  serializeNvsConfig,
  TAPAID_BLE_SERVICE_UUID,
  TELEMETRY_CHAR_UUID,
} from '../core/bleProtocol';
import {
  createFallDetectorState,
  DEFAULT_THRESHOLDS,
  evaluateSensorSample,
  type FallDetectorState,
} from '../core/detection';
import type {AlertType, SensorSample, ThresholdConfig, WearerLanguage} from '../core/types';

export type BleConnectionMode = 'disconnected' | 'connecting' | 'ble_live';

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<WebBluetoothServer>;
    disconnect: () => void;
  };
  addEventListener: (event: string, cb: () => void) => void;
}

interface WebBluetoothServer {
  getPrimaryService: (uuid: string) => Promise<WebBluetoothService>;
}

interface WebBluetoothService {
  getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristic>;
}

interface WebBluetoothCharacteristic {
  startNotifications: () => Promise<void>;
  addEventListener: (event: string, cb: (e: {target: {value: DataView}}) => void) => void;
  writeValue: (value: BufferSource) => Promise<void>;
}

export function isBluetoothSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

function uint8ToDataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

const EMPTY_SAMPLE: SensorSample = {
  timestamp: 0,
  ax: 0,
  ay: 0,
  az: 0,
  magG: 0,
  bpm: 0,
  spo2: 0,
  hrvMs: 0,
  batteryPct: 0,
  sosPressed: false,
  cancelPressed: false,
  wearingDetected: false,
  sim800lOnline: false,
  gsmRssi: 0,
  cellTowerId: 0,
};

export function useTapAidBluetooth(params: {
  configuredDeviceId?: string;
  thresholds: ThresholdConfig;
  onAlertDetected: (alertType: AlertType, sample: SensorSample, reason: string) => void;
  onDeviceAlertCancelled?: () => void;
  onDeviceConnected?: (bleName: string) => void;
}) {
  const {
    configuredDeviceId = 'TapAid-ESP32',
    thresholds,
    onAlertDetected,
    onDeviceAlertCancelled,
    onDeviceConnected,
  } = params;
  const [mode, setMode] = useState<BleConnectionMode>('disconnected');
  const [deviceName, setDeviceName] = useState<string>('Not paired');
  const [bleError, setBleError] = useState<string | null>(null);
  const [samples, setSamples] = useState<SensorSample[]>([]);
  const [latestSample, setLatestSample] = useState<SensorSample>(EMPTY_SAMPLE);
  const latestSampleRef = useRef<SensorSample>(EMPTY_SAMPLE);

  const detectorRef = useRef<FallDetectorState>(createFallDetectorState());
  const thresholdsRef = useRef<ThresholdConfig>(thresholds);
  const onAlertRef = useRef(onAlertDetected);
  const onCancelRef = useRef(onDeviceAlertCancelled);
  const bleDeviceRef = useRef<WebBluetoothDevice | null>(null);
  const capDeviceIdRef = useRef<string | null>(null);
  const configCharRef = useRef<WebBluetoothCharacteristic | null>(null);
  const controlCharRef = useRef<WebBluetoothCharacteristic | null>(null);
  const lastAlertCooldownRef = useRef<number>(0);

  const onDeviceConnectedRef = useRef(onDeviceConnected);
  thresholdsRef.current = thresholds;
  onAlertRef.current = onAlertDetected;
  onCancelRef.current = onDeviceAlertCancelled;
  onDeviceConnectedRef.current = onDeviceConnected;

  const pushSample = useCallback((sample: SensorSample) => {
    latestSampleRef.current = sample;
    setLatestSample(sample);
    setSamples((prev) => [...prev.slice(-59), sample]);

    const outcome = evaluateSensorSample(
      sample,
      detectorRef.current,
      thresholdsRef.current ?? DEFAULT_THRESHOLDS
    );
    detectorRef.current = outcome.nextState;

    if (outcome.triggered && outcome.alertType && outcome.reason) {
      const now = Date.now();
      const isDiscreteEvent = outcome.alertType === 'SOS' || outcome.alertType === 'FALL';
      if (isDiscreteEvent || now - lastAlertCooldownRef.current > 4000) {
        lastAlertCooldownRef.current = now;
        onAlertRef.current(outcome.alertType, sample, outcome.reason);
      }
    }
  }, []);

  const handleAlertCharMessage = useCallback((rawText: string) => {
    try {
      const parsed = JSON.parse(rawText) as {type?: AlertType; status?: string; bpm?: number; magG?: number};
      if (parsed.status === 'cancelled') {
        lastAlertCooldownRef.current = 0;
        onCancelRef.current?.();
      } else if (parsed.status === 'pending_cancel' && parsed.type) {
        const cur = latestSampleRef.current;
        onAlertRef.current(
          parsed.type,
          {
            ...cur,
            timestamp: Date.now(),
            bpm: parsed.bpm ?? cur.bpm,
            magG: parsed.magG ?? cur.magG,
          },
          `On-bracelet ${parsed.type} alert active via BLE`
        );
      }
    } catch {
      // Ignore non-JSON alert string
    }
  }, []);

  // Connect to physical ESP32 via Capacitor native BLE (iOS CoreBluetooth / Android BLE) or Web Bluetooth API
  const connectPhysicalBle = useCallback(async () => {
    setBleError(null);

    if (Capacitor.isNativePlatform()) {
      try {
        setMode('connecting');
        await BleClient.initialize({androidNeverForLocation: true});
        const device = await BleClient.requestDevice({
          services: [TAPAID_BLE_SERVICE_UUID],
          namePrefix: 'TapAid',
          optionalServices: [TAPAID_BLE_SERVICE_UUID],
        });
        const resolvedName = device.name || configuredDeviceId || 'TapAid-ESP32';
        capDeviceIdRef.current = device.deviceId;
        setDeviceName(resolvedName);

        await BleClient.connect(device.deviceId, () => {
          setMode('disconnected');
          capDeviceIdRef.current = null;
        });

        await BleClient.startNotifications(
          device.deviceId,
          TAPAID_BLE_SERVICE_UUID,
          TELEMETRY_CHAR_UUID,
          (value) => {
            try {
              pushSample(decodeSensorPacket(value, Date.now()));
            } catch {
              // Ignore malformed BLE frame
            }
          }
        );

        await BleClient.startNotifications(
          device.deviceId,
          TAPAID_BLE_SERVICE_UUID,
          ALERT_EVENT_CHAR_UUID,
          (value) => {
            handleAlertCharMessage(dataViewToText(value));
          }
        ).catch(() => undefined);

        setMode('ble_live');
        onDeviceConnectedRef.current?.(resolvedName);
        return;
      } catch (err) {
        setMode('disconnected');
        capDeviceIdRef.current = null;
        setBleError(err instanceof Error ? err.message : 'Native Bluetooth pairing failed.');
        return;
      }
    }

    if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
      setBleError(
        'iPhone Safari does not support Web Bluetooth directly. To pair your TapAid bracelet on iPhone 11, open this URL in Bluefy (App Store) or install the native iOS build.'
      );
      return;
    }

    try {
      setMode('connecting');
      const navBle = (
        navigator as unknown as {
          bluetooth: {
            requestDevice: (opts: unknown) => Promise<WebBluetoothDevice>;
          };
        }
      ).bluetooth;

      const device = await navBle.requestDevice({
        filters: [{services: [TAPAID_BLE_SERVICE_UUID]}, {namePrefix: 'TapAid'}],
        optionalServices: [TAPAID_BLE_SERVICE_UUID],
      });

      const resolvedName = device.name || configuredDeviceId || 'TapAid-ESP32';
      bleDeviceRef.current = device;
      setDeviceName(resolvedName);

      device.addEventListener('gattserverdisconnected', () => {
        setMode('disconnected');
        configCharRef.current = null;
        controlCharRef.current = null;
      });

      const server = await device.gatt!.connect();
      const service = await server.getPrimaryService(TAPAID_BLE_SERVICE_UUID);
      const telemetryChar = await service.getCharacteristic(TELEMETRY_CHAR_UUID);
      const alertChar = await service.getCharacteristic(ALERT_EVENT_CHAR_UUID).catch(() => null);
      configCharRef.current = await service.getCharacteristic(NVS_CONFIG_CHAR_UUID).catch(() => null);
      controlCharRef.current = await service.getCharacteristic(CONTROL_CMD_CHAR_UUID).catch(() => null);

      await telemetryChar.startNotifications();
      telemetryChar.addEventListener('characteristicvaluechanged', (event) => {
        const value = event.target.value;
        if (value) {
          try {
            pushSample(decodeSensorPacket(value, Date.now()));
          } catch {
            // Ignore malformed BLE frame
          }
        }
      });

      if (alertChar) {
        await alertChar.startNotifications();
        alertChar.addEventListener('characteristicvaluechanged', (event) => {
          const value = event.target.value;
          if (value) {
            handleAlertCharMessage(new TextDecoder().decode(value));
          }
        });
      }

      setMode('ble_live');
      onDeviceConnectedRef.current?.(resolvedName);
    } catch (err) {
      setMode('disconnected');
      setBleError(err instanceof Error ? err.message : 'Bluetooth pairing cancelled or failed.');
    }
  }, [configuredDeviceId, handleAlertCharMessage, pushSample]);

  const disconnect = useCallback(async () => {
    if (Capacitor.isNativePlatform() && capDeviceIdRef.current) {
      await BleClient.disconnect(capDeviceIdRef.current).catch(() => undefined);
      capDeviceIdRef.current = null;
    }
    if (bleDeviceRef.current?.gatt?.connected) {
      bleDeviceRef.current.gatt.disconnect();
    }
    bleDeviceRef.current = null;
    configCharRef.current = null;
    controlCharRef.current = null;
    setMode('disconnected');
    setDeviceName('Not paired');
  }, []);

  const syncNvsConfigOverBle = useCallback(
    async (cfg: {
      configVersion: number;
      language: WearerLanguage;
      thresholds: ThresholdConfig;
      phones: string[];
    }): Promise<{syncedOverBle: boolean; message: string}> => {
      const payload = serializeNvsConfig(cfg);
      if (mode === 'ble_live' && Capacitor.isNativePlatform() && capDeviceIdRef.current) {
        await BleClient.write(
          capDeviceIdRef.current,
          TAPAID_BLE_SERVICE_UUID,
          NVS_CONFIG_CHAR_UUID,
          uint8ToDataView(payload)
        );
        return {
          syncedOverBle: true,
          message: 'Synced emergency contacts and alert thresholds to your bracelet.',
        };
      }
      if (mode === 'ble_live' && configCharRef.current) {
        await configCharRef.current.writeValue(payload as unknown as BufferSource);
        return {
          syncedOverBle: true,
          message: 'Synced emergency contacts and alert thresholds to your bracelet.',
        };
      }
      return {
        syncedOverBle: false,
        message: 'Saved settings. Your bracelet will sync the next time it links with your phone.',
      };
    },
    [mode]
  );

  const sendCancelCommandOverBle = useCallback(async () => {
    lastAlertCooldownRef.current = 0;
    const cmd = new TextEncoder().encode('CANCEL_ALERT');
    if (mode === 'ble_live' && Capacitor.isNativePlatform() && capDeviceIdRef.current) {
      await BleClient.write(
        capDeviceIdRef.current,
        TAPAID_BLE_SERVICE_UUID,
        CONTROL_CMD_CHAR_UUID,
        uint8ToDataView(cmd)
      );
      return;
    }
    if (mode === 'ble_live' && controlCharRef.current) {
      await controlCharRef.current.writeValue(cmd as unknown as BufferSource);
    }
  }, [mode]);

  return {
    mode,
    deviceName,
    bleError,
    samples,
    latestSample,
    isSupported: isBluetoothSupported(),
    connectPhysicalBle,
    disconnect,
    syncNvsConfigOverBle,
    sendCancelCommandOverBle,
  };
}
