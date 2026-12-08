import React from 'react';
import type {SensorSample} from '../core/types';

interface SensorWaveformProps {
  samples: SensorSample[];
  fallThresholdG: number;
  hrHighBpm: number;
}

export const SensorWaveform: React.FC<SensorWaveformProps> = ({
  samples,
  fallThresholdG,
  hrHighBpm,
}) => {
  const width = 560;
  const height = 140;
  const padX = 12;
  const padY = 14;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const list = samples.length > 1 ? samples : [];
  const latest = samples.length > 0 ? samples[samples.length - 1] : null;

  const magPoints = list
    .map((s, idx) => {
      const x = padX + (idx / Math.max(1, list.length - 1)) * plotW;
      const clampedG = Math.max(0, Math.min(4.0, s.magG));
      const y = padY + plotH - (clampedG / 4.0) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const bpmPoints = list
    .map((s, idx) => {
      const x = padX + (idx / Math.max(1, list.length - 1)) * plotW;
      const clampedBpm = Math.max(35, Math.min(165, s.bpm));
      const y = padY + plotH - ((clampedBpm - 35) / 130) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const impactLineY = padY + plotH - (Math.min(4.0, fallThresholdG) / 4.0) * plotH;
  const freeFallLineY = padY + plotH - (0.5 / 4.0) * plotH;
  const hrHighY = padY + plotH - ((Math.min(165, hrHighBpm) - 35) / 130) * plotH;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Fall &amp; Movement Activity</h3>
            <p className="text-xs text-slate-500">Monitors sudden impacts &amp; falls</p>
          </div>
          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
            {latest ? (latest.magG >= fallThresholdG ? 'Impact' : 'Steady') : '--'}
          </span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-36 rounded-lg bg-slate-50 border border-slate-100"
          role="img"
          aria-label="Live fall and movement activity waveform"
        >
          <line
            x1={padX}
            y1={impactLineY}
            x2={width - padX}
            y2={impactLineY}
            stroke="#DC2626"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <line
            x1={padX}
            y1={freeFallLineY}
            x2={width - padX}
            y2={freeFallLineY}
            stroke="#D97706"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          {magPoints ? (
            <polyline
              fill="none"
              stroke="#0F766E"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={magPoints}
            />
          ) : (
            <line
              x1={padX}
              y1={padY + plotH * 0.75}
              x2={width - padX}
              y2={padY + plotH * 0.75}
              stroke="#CBD5E1"
              strokeWidth="1.5"
            />
          )}
        </svg>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Live Heartbeat</h3>
            <p className="text-xs text-slate-500">Alert if heartbeat goes above {hrHighBpm} BPM</p>
          </div>
          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
            {latest ? `${latest.bpm} BPM` : '-- BPM'}
          </span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-36 rounded-lg bg-slate-50 border border-slate-100"
          role="img"
          aria-label="Live heartbeat waveform"
        >
          <line
            x1={padX}
            y1={hrHighY}
            x2={width - padX}
            y2={hrHighY}
            stroke="#DC2626"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          {bpmPoints ? (
            <polyline
              fill="none"
              stroke="#0F172A"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={bpmPoints}
            />
          ) : (
            <line
              x1={padX}
              y1={padY + plotH * 0.7}
              x2={width - padX}
              y2={padY + plotH * 0.7}
              stroke="#CBD5E1"
              strokeWidth="1.5"
            />
          )}
        </svg>
      </div>
    </div>
  );
};
