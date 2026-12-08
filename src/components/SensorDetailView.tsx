import {
  Activity,
  ArrowLeft,
  Footprints,
  HeartPulse,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {
  computeHeartRateAnalytics,
  computeMotionAnalytics,
  computeSpo2Analytics,
  type PieSliceItem,
} from '../core/familyHealth';
import type {
  DailyHealthMetric,
  DecisionLogEntry,
  Incident,
  SensorSample,
  WearerProfile,
} from '../core/types';

export type SensorCardKind = 'heart_rate' | 'spo2' | 'motion' | 'agent_policy';

interface SensorDetailViewProps {
  metric: SensorCardKind;
  onChangeMetric: (metric: SensorCardKind) => void;
  wearer: WearerProfile;
  days: DailyHealthMetric[];
  samples: SensorSample[];
  latestSample: SensorSample;
  incidents: Incident[];
  decisionLogs: DecisionLogEntry[];
  dailyAiSpendUsd: number;
  dailyAiBudgetUsd: number;
  onOpenSetup: () => void;
  onBack: () => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutSlice(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const safeEnd = endAngle - startAngle >= 359.9 ? startAngle + 359.8 : endAngle;
  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, safeEnd);
  const innerEnd = polarToCartesian(cx, cy, innerR, safeEnd);
  const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = safeEnd - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

const DonutCard: React.FC<{
  title: string;
  subtitle: string;
  slices: PieSliceItem[];
  centerHeadline: string;
  centerSublabel: string;
}> = ({title, subtitle, slices, centerHeadline, centerSublabel}) => {
  const [activeId, setActiveId] = useState<string | null>(null);

  const computedSlices = useMemo(() => {
    let cursor = 0;
    return slices.map((slice) => {
      const sweep = (slice.pct / 100) * 360;
      const start = cursor;
      const end = cursor + sweep;
      cursor = end;
      return {...slice, startAngle: start, endAngle: end};
    });
  }, [slices]);

  const activeSlice =
    computedSlices.find((s) => s.id === activeId) ?? computedSlices[0];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
        <div className="sm:col-span-5 flex items-center justify-center">
          <div className="relative w-44 h-44">
            <svg viewBox="0 0 200 200" role="img" aria-label={title} className="w-full h-full overflow-visible">
              {computedSlices.map((slice) => {
                const isActive = activeSlice?.id === slice.id;
                return (
                  <path
                    key={slice.id}
                    d={describeDonutSlice(
                      100,
                      100,
                      isActive ? 88 : 82,
                      50,
                      slice.startAngle,
                      slice.endAngle
                    )}
                    fill={slice.color}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    role="button"
                    tabIndex={0}
                    aria-label={`${slice.label}: ${slice.pct}%`}
                    onMouseEnter={() => setActiveId(slice.id)}
                    onFocus={() => setActiveId(slice.id)}
                    onClick={() => setActiveId(slice.id)}
                    className="cursor-pointer transition-all duration-150 focus:outline-none"
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-5">
              <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900">
                {activeId && activeSlice ? `${activeSlice.pct}%` : centerHeadline}
              </span>
              <span className="text-[11px] text-slate-500 leading-tight mt-0.5">
                {activeId && activeSlice ? activeSlice.valueLabel : centerSublabel}
              </span>
            </div>
          </div>
        </div>

        <div className="sm:col-span-7 space-y-2">
          {computedSlices.map((slice) => {
            const isSelected = activeSlice?.id === slice.id;
            return (
              <button
                key={slice.id}
                type="button"
                onClick={() => setActiveId(slice.id)}
                onMouseEnter={() => setActiveId(slice.id)}
                className={`w-full text-left rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                  isSelected
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-3 w-3 rounded-xs shrink-0"
                    style={{backgroundColor: slice.color}}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {slice.label}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {slice.valueLabel}
                    </div>
                  </div>
                </div>
                <span className="text-sm font-bold font-mono tabular-nums text-slate-900 shrink-0">
                  {slice.pct}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export const SensorDetailView: React.FC<SensorDetailViewProps> = ({
  metric,
  onChangeMetric,
  wearer,
  days,
  samples,
  latestSample,
  incidents,
  decisionLogs,
  dailyAiSpendUsd,
  dailyAiBudgetUsd,
  onOpenSetup,
  onBack,
}) => {
  const hrStats = useMemo(() => computeHeartRateAnalytics(days, samples), [days, samples]);
  const spo2Stats = useMemo(() => computeSpo2Analytics(days, samples), [days, samples]);
  const motionStats = useMemo(() => computeMotionAnalytics(days, samples), [days, samples]);

  const policySlices: PieSliceItem[] = useMemo(() => {
    const contactsPct = Math.round((Math.min(3, wearer.contacts.length) / 3) * 100);
    const hasHospital = Boolean(wearer.nearestHospitalName.trim());
    const hasEmergencyNums = Boolean(wearer.emergencyNumbers.trim());
    const raw = [
      {
        id: 'pol_directive',
        label: 'Code Directive',
        pct: 30,
        valueLabel: wearer.codeStatus,
        color: wearer.codeStatus === 'DNR' ? '#D97706' : '#0F766E',
      },
      {
        id: 'pol_contacts',
        label: 'Emergency Contacts',
        pct: wearer.contacts.length > 0 ? 30 : 12,
        valueLabel: `${wearer.contacts.length}/3 configured (${contactsPct}%)`,
        color: wearer.contacts.length > 0 ? '#0F172A' : '#CBD5E1',
      },
      {
        id: 'pol_ems',
        label: 'EMS & Hospital Handoff',
        pct: hasHospital && hasEmergencyNums ? 25 : 15,
        valueLabel: hasHospital ? wearer.nearestHospitalName : 'Hospital pending',
        color: '#0284C7',
      },
      {
        id: 'pol_agent',
        label: 'Autonomous AI Triage',
        pct: wearer.agentAutonomy.autoTriageOnAlert ? 15 : 8,
        valueLabel: wearer.agentAutonomy.autoTriageOnAlert ? 'Auto-triage ON' : 'Manual review',
        color: '#14B8A6',
      },
    ];
    const total = raw.reduce((s, r) => s + r.pct, 0);
    const scaled = raw.map((r) => ({...r, pct: Math.floor((r.pct / total) * 100)}));
    let rem = 100 - scaled.reduce((s, r) => s + r.pct, 0);
    for (let i = 0; i < scaled.length && rem > 0; i++) {
      scaled[i].pct += 1;
      rem -= 1;
    }
    return scaled;
  }, [wearer]);

  const titles: Record<SensorCardKind, {heading: string; sub: string}> = {
    heart_rate: {
      heading: 'Heartbeat Trends & Statistics',
      sub: 'Daily heartbeat rate · 14-day baseline and alert thresholds',
    },
    spo2: {
      heading: 'Blood Oxygen (SpO2) Statistics',
      sub: 'Wrist blood oxygen saturation and heartbeat recovery',
    },
    motion: {
      heading: 'Fall & Activity Statistics',
      sub: 'Daily step count, movement balance, and fall detection readiness',
    },
    agent_policy: {
      heading: 'Medical Directive & AI Plan',
      sub: 'Code directive enforcement, contact escalation readiness, and incident records',
    },
  };

  const hasLiveBle = samples.length > 0;

  return (
    <div className="space-y-5">
      {/* Header + 4-way Switcher */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Bracelet Link
          </button>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {titles[metric].heading}
          </h1>
          <p className="text-xs text-slate-500">{titles[metric].sub}</p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit shrink-0">
          {(
            [
              {id: 'heart_rate', label: 'Heartbeat', Icon: HeartPulse},
              {id: 'spo2', label: 'Blood Oxygen', Icon: Activity},
              {id: 'motion', label: 'Fall & Activity', Icon: Footprints},
              {id: 'agent_policy', label: 'Medical & AI Plan', Icon: ShieldCheck},
            ] as Array<{id: SensorCardKind; label: string; Icon: React.FC<{className?: string}>}>
          ).map(({id, label, Icon}) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeMetric(id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                metric === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Top 4 Statistics Cards */}
      {metric === 'heart_rate' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Average Pulse</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {hrStats.avgBpm} <span className="text-xs font-normal text-slate-500">BPM</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {hasLiveBle ? 'Live bracelet reading' : '14-day bracelet avg'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Resting Heartbeat</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {hrStats.restingBpm} <span className="text-xs font-normal text-slate-500">BPM</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Overnight calm baseline</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Min / Peak Range</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {hrStats.minBpm}–{hrStats.maxBpm}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Recorded BPM bounds</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Alert Thresholds</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-700">
              {wearer.thresholds.hrLowBpm}–{wearer.thresholds.hrHighBpm}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Active heartbeat bounds</div>
          </div>
        </section>
      )}

      {metric === 'spo2' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Average Blood Oxygen</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {spo2Stats.avgSpo2}%
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {hasLiveBle ? 'Live bracelet reading' : '14-day tracked avg'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Blood Oxygen Range</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {spo2Stats.minSpo2}–{spo2Stats.maxSpo2}%
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Healthy ≥ 95%</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Heartbeat Variability</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {spo2Stats.estimatedHrvMs} <span className="text-xs font-normal text-slate-500">ms</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Rhythm balance
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Oxygen Check</div>
            <div className="mt-1 text-lg font-bold text-teal-700">Optical Wrist</div>
            <div className="mt-0.5 text-[11px] text-slate-500">Continuous wrist check</div>
          </div>
        </section>
      )}

      {metric === 'motion' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Fall Status</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {hasLiveBle && latestSample.magG >= wearer.thresholds.impactMinG ? 'Impact' : 'Steady'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {hasLiveBle ? 'Live bracelet monitoring' : 'Normal movement'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Average Daily Steps</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {motionStats.avgSteps.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {motionStats.totalSteps.toLocaleString()} total (14d)
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Fall Detection</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              Active
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Sudden drop + impact check</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Stillness Check</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-700">
              {(wearer.thresholds.stillnessDurationMs / 1000).toFixed(1)} s
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Prevents false fall alerts</div>
          </div>
        </section>
      )}

      {metric === 'agent_policy' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Code Directive</div>
            <div
              className={`mt-1 text-xl font-bold ${
                wearer.codeStatus === 'DNR' ? 'text-amber-700' : 'text-teal-700'
              }`}
            >
              {wearer.codeStatus}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Enforced on every alert</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Emergency Contacts</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {wearer.contacts.length} / 3
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 truncate">
              {wearer.emergencyNumbers || 'Emergency numbers pending'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Incidents &amp; AI Runs</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {incidents.length}{' '}
              <span className="text-xs font-normal text-slate-500">/ {decisionLogs.length} runs</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {incidents.filter((i) => i.status === 'open').length} open right now
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">AI Safety Budget</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              ${dailyAiSpendUsd.toFixed(3)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              Cap ${dailyAiBudgetUsd.toFixed(2)} / day
            </div>
          </div>
        </section>
      )}

      {/* Main Split: Pie Chart + Daily Trend Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {metric === 'heart_rate' && (
          <>
            <DonutCard
              title="Heart Rate Zone Distribution"
              subtitle="Share of readings across Resting, Normal, Elevated, and Alert zones."
              slices={hrStats.zoneSlices}
              centerHeadline={`${hrStats.avgBpm}`}
              centerSublabel="Avg BPM"
            />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  14-Day Heart Rate Range (Min / Avg / Max)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily average BPM with peak maximum recorded per day.
                </p>
              </div>
              <div className="h-48 flex items-end gap-1.5 pt-2">
                {hrStats.dailySeries.map((pt) => {
                  const pct = Math.max(15, Math.min(100, ((pt.avg - 45) / 95) * 100));
                  const maxPct = Math.max(15, Math.min(100, ((pt.max - 45) / 95) * 100));
                  return (
                    <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                      <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                        {pt.avg}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                        <div
                          style={{height: `${pct}%`}}
                          className="w-2.5 rounded-t-xs bg-teal-700"
                          title={`${pt.label}: Avg ${pt.avg} BPM`}
                        />
                        <div
                          style={{height: `${maxPct}%`}}
                          className="w-1.5 rounded-t-xs bg-slate-300"
                          title={`${pt.label}: Max ${pt.max} BPM`}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {metric === 'spo2' && (
          <>
            <DonutCard
              title="Blood Oxygen Stability Share"
              subtitle="Distribution of blood oxygen readings across safety tiers."
              slices={spo2Stats.distributionSlices}
              centerHeadline={`${spo2Stats.avgSpo2}%`}
              centerSublabel="Avg SpO2"
            />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  14-Day Blood Oxygen &amp; Breathing Trend
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily blood oxygen % paired with breathing rate (breaths/min).
                </p>
              </div>
              <div className="h-48 flex items-end gap-1.5 pt-2">
                {spo2Stats.dailySeries.map((pt) => {
                  const pct = Math.max(25, Math.min(100, ((pt.spo2 - 88) / 12) * 100));
                  return (
                    <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                      <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                        {pt.spo2}%
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          style={{height: `${pct}%`}}
                          className="w-3 rounded-t-xs bg-teal-700"
                          title={`${pt.label}: ${pt.spo2}% · ${pt.resp} br/min`}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {metric === 'motion' && (
          <>
            <DonutCard
              title="Fall & Activity Breakdown"
              subtitle="Daily movement split across rest, indoor walking, and active periods."
              slices={motionStats.activitySlices}
              centerHeadline={`${motionStats.avgSteps.toLocaleString()}`}
              centerSublabel="Avg Steps"
            />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  14-Day Daily Step &amp; Mobility Chart
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily walking volume since bracelet start date.
                </p>
              </div>
              <div className="h-48 flex items-end gap-1.5 pt-2">
                {motionStats.dailySteps.map((pt) => {
                  const pct = Math.max(15, Math.min(100, (pt.steps / 7000) * 100));
                  return (
                    <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                      <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                        {(pt.steps / 1000).toFixed(1)}k
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          style={{height: `${pct}%`}}
                          className="w-3 rounded-t-xs bg-slate-800"
                          title={`${pt.label}: ${pt.steps.toLocaleString()} steps`}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {metric === 'agent_policy' && (
          <>
            <DonutCard
              title="Emergency Policy Readiness"
              subtitle="Coverage across medical directives, emergency contacts, hospital handoff, and AI autonomy."
              slices={policySlices}
              centerHeadline={wearer.codeStatus === 'DNR' ? 'DNR' : 'READY'}
              centerSublabel="Policy Mode"
            />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <h2 className="text-base font-bold text-slate-900">
                  Autonomous Rules &amp; Dispatch Configuration
                </h2>
                <div className="space-y-2 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Medical Code Status</span>
                    <span className="font-bold text-slate-900">{wearer.codeStatus}</span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Auto-Triage on Alert</span>
                    <span className="font-bold text-slate-900">
                      {wearer.agentAutonomy.autoTriageOnAlert ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Auto-Notify Emergency Contacts</span>
                    <span className="font-bold text-slate-900">
                      {wearer.agentAutonomy.autoDispatchContacts ? 'Enabled' : 'Disabled'} ({wearer.contacts.length}/3)
                    </span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Nearest Hospital</span>
                    <span className="font-bold text-slate-900 truncate max-w-[200px]">
                      {wearer.nearestHospitalName.trim() || 'Not configured'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenSetup}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[42px]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Directives, Contacts &amp; Thresholds
              </button>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
