import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Battery,
  Bluetooth,
  BluetoothConnected,
  Radio,
  RefreshCw,
  Settings,
} from 'lucide-react';
import React from 'react';
import type {OfflineQueuedEvent, SensorSample, WearerProfile} from '../core/types';
import type {BleConnectionMode} from '../hooks/useTapAidBluetooth';
import {SensorWaveform} from './SensorWaveform';

interface BraceletViewProps {
  wearer: WearerProfile;
  bleMode: BleConnectionMode;
  deviceName: string;
  bleError: string | null;
  isBleSupported: boolean;
  latestSample: SensorSample;
  samples: SensorSample[];
  offlineQueue: OfflineQueuedEvent[];
  onConnectBle: () => void;
  onDisconnect: () => void;
  onSyncNvs: () => void;
  onFlushOfflineQueue: () => void;
  onOpenSetup: () => void;
  onOpenSensorDetail: (metric: 'heart_rate' | 'spo2' | 'motion' | 'agent_policy') => void;
}

export const BraceletView: React.FC<BraceletViewProps> = ({
  wearer,
  bleMode,
  deviceName,
  bleError,
  isBleSupported,
  latestSample,
  samples,
  offlineQueue,
  onConnectBle,
  onDisconnect,
  onSyncNvs,
  onFlushOfflineQueue,
  onOpenSetup,
  onOpenSensorDetail,
}) => {
  const isConnected = bleMode === 'ble_live';
  const hasTelemetry = samples.length > 0;

  return (
    <div className="space-y-5">
      {/* First-run setup prompt when wearer or contacts are not configured yet */}
      {!wearer.setupCompleted && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              Complete Wearer Medical Records &amp; Emergency Contacts
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Add the wearer&apos;s medical conditions, allergies, medications, code directive, and emergency contacts before pairing your bracelet.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors min-h-[42px] shrink-0"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Set Up Medical Records &amp; Contacts
          </button>
        </section>
      )}

      {/* Primary Workspace: Link Bracelet with Phone */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span>TapAid Bracelet</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[200px]">
              {wearer.fullName.trim() || 'Wearer profile pending'}
            </span>
          </div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Link Bracelet with Your Phone
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            Pair your TapAid bracelet with your phone via Bluetooth for live heartbeat, blood oxygen, fall alerts, and emergency contact updates.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {bleMode === 'disconnected' ? (
            <button
              type="button"
              onClick={onConnectBle}
              className="w-full sm:w-auto sm:min-w-[260px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors min-h-[46px]"
            >
              <Bluetooth className="h-4 w-4" aria-hidden="true" />
              Pair Bracelet
            </button>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onSyncNvs}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                Sync Settings
              </button>
              <button
                type="button"
                onClick={onDisconnect}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[44px]"
              >
                <BluetoothConnected className="h-3.5 w-3.5" aria-hidden="true" />
                Disconnect
              </button>
            </div>
          )}
        </div>

        {/* 4-Column Bracelet Summary Strip */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-3.5">
          <div>
            <div className="text-[11px] text-slate-500">Bracelet Link</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              {bleMode === 'ble_live' ? (
                <>
                  <BluetoothConnected className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Connected{deviceName && !deviceName.includes('ESP32') ? ` · ${deviceName}` : ''}
                  </span>
                </>
              ) : bleMode === 'connecting' ? (
                <>
                  <Bluetooth className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>Scanning...</span>
                </>
              ) : (
                <>
                  <Bluetooth className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Not linked</span>
                </>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Battery &amp; Fit</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold font-mono tabular-nums text-slate-900">
              <Battery className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
              {hasTelemetry ? (
                <span>
                  {latestSample.batteryPct}% · {latestSample.wearingDetected ? 'On wrist' : 'Off'}
                </span>
              ) : (
                <span className="font-sans font-medium text-slate-500">Waiting for bracelet</span>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Cellular Backup</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <Radio className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
              {hasTelemetry && latestSample.sim800lOnline ? (
                <span>Ready</span>
              ) : (
                <span className="font-medium text-slate-500">
                  {hasTelemetry ? 'Searching' : 'Waiting for bracelet'}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500">Saved Offline</div>
            <div className="mt-1 flex items-center justify-between gap-1 text-xs font-semibold font-mono tabular-nums text-slate-900">
              <span>{offlineQueue.length} alerts</span>
              {offlineQueue.length > 0 && (
                <button
                  type="button"
                  onClick={onFlushOfflineQueue}
                  className="font-sans text-xs font-semibold text-teal-700 hover:underline"
                >
                  Send Now
                </button>
              )}
            </div>
          </div>
        </div>

        {bleError && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Bluetooth Notice</p>
              <p className="mt-0.5 text-amber-800 leading-relaxed">
                {bleError}{' '}
                {!isBleSupported &&
                  'On iPhone 11, open this page in Bluefy (free on the App Store) to link your bracelet via Bluetooth.'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Live 4-Column Health & Safety Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onOpenSensorDetail('heart_rate')}
          aria-label="View Heartbeat chart and statistics"
          className="text-left rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50/50 p-4 transition-colors group"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>Heartbeat</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {hasTelemetry && latestSample.bpm > 0 ? latestSample.bpm : '--'}{' '}
            <span className="text-xs font-normal text-slate-500">BPM</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500 font-mono tabular-nums">
            <span>Normal: {wearer.thresholds.hrLowBpm}–{wearer.thresholds.hrHighBpm}</span>
            <span className="font-sans font-semibold text-teal-700 inline-flex items-center gap-0.5">
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              Stats
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenSensorDetail('spo2')}
          aria-label="View Blood Oxygen chart and statistics"
          className="text-left rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50/50 p-4 transition-colors group"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>Blood Oxygen</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {hasTelemetry && latestSample.spo2 > 0 ? latestSample.spo2 : '--'}{' '}
            <span className="text-xs font-normal text-slate-500">%</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>Healthy: 95–100%</span>
            <span className="font-semibold text-teal-700 inline-flex items-center gap-0.5">
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              Stats
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenSensorDetail('motion')}
          aria-label="View Fall and Movement chart and statistics"
          className="text-left rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50/50 p-4 transition-colors group"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>Fall &amp; Movement</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900">
            {hasTelemetry
              ? latestSample.magG >= wearer.thresholds.impactMinG
                ? 'Impact'
                : 'Steady'
              : 'Standby'}
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span className="truncate">Daily activity &amp; falls</span>
            <span className="font-semibold text-teal-700 inline-flex items-center gap-0.5 shrink-0">
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              Stats
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenSensorDetail('agent_policy')}
          aria-label="View Medical Directive and AI Plan statistics"
          className="text-left rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50/50 p-4 transition-colors group"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span>Medical Directive</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </div>
          <div
            className={`mt-1.5 text-sm font-bold leading-snug ${
              wearer.codeStatus === 'DNR' ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {wearer.codeStatus === 'DNR'
              ? 'DNR · Auto'
              : wearer.codeStatus === 'COMFORT_CARE'
                ? 'Comfort · Auto'
                : wearer.agentAutonomy.autoTriageOnAlert
                  ? 'Full Code · Auto'
                  : 'Manual Review'}
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span className="truncate">
              {wearer.contacts.length > 0
                ? `${wearer.contacts.length} contact(s)${
                    wearer.emergencyNumbers ? ` · ${wearer.emergencyNumbers}` : ''
                  }`
                : isConnected
                  ? 'Linked · Add contacts'
                  : 'No contacts added'}
            </span>
            <span className="font-semibold text-teal-700 inline-flex items-center gap-0.5 shrink-0">
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              Stats
            </span>
          </div>
        </button>
      </section>

      {/* Side-by-Side Live Waveforms */}
      <SensorWaveform
        samples={samples}
        fallThresholdG={wearer.thresholds.impactMinG}
        hrHighBpm={wearer.thresholds.hrHighBpm}
      />
    </div>
  );
};
