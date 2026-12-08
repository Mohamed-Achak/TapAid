import {CheckCircle2, Radio, ShieldAlert, XCircle} from 'lucide-react';
import React from 'react';
import type {AlertType, SensorSample, WearerProfile} from '../core/types';

export interface ActiveCancelWindow {
  alertType: AlertType;
  reason: string;
  secondsLeft: number;
  totalSeconds: number;
  source: 'nfc_tag' | 'ble_bracelet';
  sample: SensorSample;
  smsPreview: string;
}

interface EmergencyCountdownSheetProps {
  activeCancel: ActiveCancelWindow;
  wearer: WearerProfile;
  onDenyEmergency: () => void;
  onAcceptEmergency: () => void;
}

export const EmergencyCountdownSheet: React.FC<EmergencyCountdownSheetProps> = ({
  activeCancel,
  wearer,
  onDenyEmergency,
  onAcceptEmergency,
}) => {
  const progressPct = Math.max(
    0,
    Math.min(100, (activeCancel.secondsLeft / Math.max(1, activeCancel.totalSeconds)) * 100)
  );

  const sourceLabel =
    activeCancel.source === 'nfc_tag' ? 'Emergency Check' : 'TapAid Bracelet';

  const alertHeadline =
    activeCancel.alertType === 'FALL'
      ? 'Fall Detected'
      : activeCancel.alertType === 'SOS'
        ? 'SOS Emergency Check'
        : 'Heartbeat Anomaly';

  return (
    <section
      role="alertdialog"
      aria-labelledby="emergency-window-title"
      aria-live="polite"
      className="rounded-2xl border-2 border-red-600 bg-red-50 p-5 sm:p-6 space-y-4 shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-red-700">
          <Radio className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
          <span>{sourceLabel} · 30s Verification Window</span>
        </div>
        <div className="font-mono text-sm font-bold tabular-nums text-red-800 bg-white border border-red-200 rounded-lg px-3 py-1">
          Auto-accepts in {activeCancel.secondsLeft}s
        </div>
      </div>

      {/* Live 30s Countdown Progress Bar */}
      <div className="w-full h-2.5 rounded-full bg-red-200 overflow-hidden" aria-hidden="true">
        <div
          className="h-full bg-red-600 transition-all duration-1000 ease-linear"
          style={{width: `${progressPct}%`}}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 space-y-2.5">
          <h2 id="emergency-window-title" className="text-xl font-bold text-red-950">
            {alertHeadline} — Accept or Deny Emergency?
          </h2>
          <p className="text-sm text-red-900 leading-relaxed">{activeCancel.reason}</p>

          <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums text-red-950 pt-1">
            <span className="rounded-lg bg-white border border-red-200 px-2.5 py-1.5">
              Heartbeat: {activeCancel.sample.bpm} BPM
            </span>
            <span className="rounded-lg bg-white border border-red-200 px-2.5 py-1.5">
              Oxygen: {activeCancel.sample.spo2}%
            </span>
            <span className="rounded-lg bg-white border border-red-200 px-2.5 py-1.5 font-sans font-semibold">
              Fall Sensor: {activeCancel.alertType === 'FALL' ? 'Fall Impact' : 'Monitoring'}
            </span>
            <span className="rounded-lg bg-white border border-red-200 px-2.5 py-1.5 font-sans font-semibold">
              Policy: {wearer.codeStatus}
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-red-200 bg-white p-3.5 text-xs text-slate-700 space-y-1.5">
          <div className="font-semibold text-slate-900">
            Dispatch Preview if Accepted ({wearer.language.toUpperCase()} · {wearer.contacts.length} contact
            {wearer.contacts.length === 1 ? '' : 's'})
          </div>
          <p className="font-mono leading-relaxed break-words text-[11px] text-slate-700">
            {activeCancel.smsPreview}
          </p>
          <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            Native AI Agent will enforce <strong>{wearer.codeStatus}</strong> and alert configured contacts &amp; emergency services.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <button
          type="button"
          onClick={onDenyEmergency}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-bold text-white hover:bg-slate-800 transition-colors min-h-[50px]"
        >
          <XCircle className="h-5 w-5" aria-hidden="true" />
          Deny — I&apos;m OK (Not an Emergency)
        </button>
        <button
          type="button"
          onClick={onAcceptEmergency}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3.5 text-sm font-bold text-white hover:bg-red-700 transition-colors min-h-[50px]"
        >
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          Accept — Confirm Emergency Now
        </button>
      </div>
    </section>
  );
};

export const EmergencyResultBanner: React.FC<{
  notice: string;
  canViewIncident?: boolean;
  onViewIncident?: () => void;
}> = ({notice, canViewIncident, onViewIncident}) => (
  <div
    role="status"
    className="rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3.5 text-xs sm:text-sm text-teal-950 flex flex-wrap items-center justify-between gap-3"
  >
    <div className="flex items-start gap-2.5 min-w-0 flex-1">
      <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
      <span className="leading-relaxed font-medium">{notice}</span>
    </div>
    {canViewIncident && onViewIncident && (
      <button
        type="button"
        onClick={onViewIncident}
        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 shrink-0"
      >
        Open Incident
      </button>
    )}
  </div>
);
