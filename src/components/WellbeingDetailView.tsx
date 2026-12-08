import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  Flame,
  HeartPulse,
  Moon,
  Wind,
} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {
  computeBodyBatteryBreakdown,
  computeHeartRateAnalytics,
  computeRespirationAnalytics,
  computeSleepBreakdown,
  computeSpo2Analytics,
  computeStressBreakdown,
  type PieSliceItem,
} from '../core/familyHealth';
import type {DailyHealthMetric} from '../core/types';

export type WellbeingMetricKind =
  | 'stress'
  | 'body_battery'
  | 'sleep'
  | 'heart_rate'
  | 'spo2'
  | 'respiration';

interface WellbeingDetailViewProps {
  metric: WellbeingMetricKind;
  onChangeMetric: (metric: WellbeingMetricKind) => void;
  days: DailyHealthMetric[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  wearerName: string;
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

interface InteractivePieChartCardProps {
  title: string;
  subtitle: string;
  slices: PieSliceItem[];
  centerHeadline: string;
  centerSublabel: string;
}

const InteractivePieChartCard: React.FC<InteractivePieChartCardProps> = ({
  title,
  subtitle,
  slices,
  centerHeadline,
  centerSublabel,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);

  const computedSlices = useMemo(() => {
    let cursor = 0;
    return slices.map((slice) => {
      const sweep = (slice.pct / 100) * 360;
      const start = cursor;
      const end = cursor + sweep;
      cursor = end;
      return {
        ...slice,
        startAngle: start,
        endAngle: end,
      };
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
        <div className="sm:col-span-5 flex flex-col items-center justify-center">
          <div className="relative w-48 h-48">
            <svg
              viewBox="0 0 200 200"
              role="img"
              aria-label={`${title} pie chart`}
              className="w-full h-full overflow-visible"
            >
              {computedSlices.map((slice) => {
                const isActive = activeSlice?.id === slice.id;
                const d = describeDonutSlice(
                  100,
                  100,
                  isActive ? 88 : 82,
                  50,
                  slice.startAngle,
                  slice.endAngle
                );
                return (
                  <path
                    key={slice.id}
                    d={d}
                    fill={slice.color}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    role="button"
                    tabIndex={0}
                    aria-label={`${slice.label}: ${slice.pct}% (${slice.valueLabel})`}
                    onMouseEnter={() => setActiveId(slice.id)}
                    onFocus={() => setActiveId(slice.id)}
                    onClick={() => setActiveId(slice.id)}
                    className="cursor-pointer transition-all duration-150 focus:outline-none"
                  />
                );
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                {activeId && activeSlice ? `${activeSlice.pct}%` : centerHeadline}
              </span>
              <span className="text-[11px] font-medium text-slate-500 leading-tight mt-0.5">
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

export const WellbeingDetailView: React.FC<WellbeingDetailViewProps> = ({
  metric,
  onChangeMetric,
  days,
  selectedDate,
  onSelectDate,
  wearerName,
  onBack,
}) => {
  const activeDay = days.find((d) => d.date === selectedDate) ?? days[days.length - 1];

  const stressBreakdown = useMemo(
    () => (activeDay ? computeStressBreakdown(activeDay) : null),
    [activeDay]
  );
  const batteryBreakdown = useMemo(
    () => (activeDay ? computeBodyBatteryBreakdown(activeDay) : null),
    [activeDay]
  );
  const sleepBreakdown = useMemo(
    () => (activeDay ? computeSleepBreakdown(activeDay) : null),
    [activeDay]
  );
  const hrAnalytics = useMemo(() => computeHeartRateAnalytics(days, []), [days]);
  const spo2Analytics = useMemo(() => computeSpo2Analytics(days, []), [days]);
  const respAnalytics = useMemo(() => computeRespirationAnalytics(days), [days]);

  if (!activeDay || !stressBreakdown || !batteryBreakdown || !sleepBreakdown) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Family Map &amp; Health
        </button>
        <p className="text-sm text-slate-600">No daily telemetry recorded yet.</p>
      </section>
    );
  }

  const isStress = metric === 'stress';
  const isSleep = metric === 'sleep';
  const isBattery = metric === 'body_battery';
  const isHr = metric === 'heart_rate';
  const isSpo2 = metric === 'spo2';
  const isResp = metric === 'respiration';

  const ringPct = isStress
    ? activeDay.stressLevel
    : isSleep
      ? activeDay.sleepScore
      : isBattery
        ? activeDay.bodyBattery
        : isSpo2
          ? activeDay.spo2AvgPct
          : isHr
            ? Math.min(100, Math.round((activeDay.heartRateAvgBpm / 140) * 100))
            : Math.min(100, Math.round((activeDay.respirationBpm / 25) * 100));

  const heroDisplay = isStress
    ? `${activeDay.stressLevel}%`
    : isSleep
      ? `${activeDay.sleepScore}%`
      : isBattery
        ? `${activeDay.bodyBattery}%`
        : isSpo2
          ? `${activeDay.spo2AvgPct}%`
          : isHr
            ? `${activeDay.heartRateAvgBpm}`
            : `${activeDay.respirationBpm}`;

  const heroSub = isStress
    ? 'Stress'
    : isSleep
      ? 'Sleep'
      : isBattery
        ? 'Battery'
        : isSpo2
          ? 'SpO2'
          : isHr
            ? 'BPM'
            : 'br/min';

  const ringStrokeColor = isStress
    ? activeDay.stressLevel >= 60
      ? '#DC2626'
      : activeDay.stressLevel >= 38
        ? '#F59E0B'
        : '#0F766E'
    : isSleep
      ? '#4F46E5'
      : '#0F766E';

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ringPct / 100);
  const recentDays = days.slice(-14);

  const metricTitle = isStress
    ? 'Stress Level Breakdown'
    : isSleep
      ? 'Sleep Score Breakdown'
      : isBattery
        ? 'Body Battery Breakdown'
        : isHr
          ? 'Heart Rate Charts & Statistics'
          : isSpo2
            ? 'Blood Oxygen (SpO2) Charts & Statistics'
            : 'Respiration Charts & Statistics';

  return (
    <div className="space-y-5">
      {/* Top Bar with Back Navigation & 6-Metric Switcher */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Family Map &amp; Health
            </button>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {wearerName} — {metricTitle}
            </h1>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              Day {activeDay.dayNumber} · {activeDay.date} · Heartbeat, Oxygen &amp; Sleep
            </p>
          </div>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
          {(
            [
              {id: 'stress', label: 'Stress', Icon: Flame},
              {id: 'body_battery', label: 'Body Battery', Icon: BatteryCharging},
              {id: 'sleep', label: 'Sleep Score', Icon: Moon},
              {id: 'heart_rate', label: 'Heart Rate', Icon: HeartPulse},
              {id: 'spo2', label: 'Blood Oxygen', Icon: Activity},
              {id: 'respiration', label: 'Respiration', Icon: Wind},
            ] as Array<{id: WellbeingMetricKind; label: string; Icon: React.FC<{className?: string}>}>
          ).map(({id, label, Icon}) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeMetric(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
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

      {/* Hero Gauge Summary + Day Selector */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div className="md:col-span-4 flex items-center gap-4">
            <div className="relative h-32 w-32 shrink-0">
              <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="12"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke={ringStrokeColor}
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                  {heroDisplay}
                </span>
                <span className="text-[11px] font-medium text-slate-500">
                  {heroSub}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-900">
                {isStress
                  ? activeDay.stressLevel >= 60
                    ? 'Elevated Sympathetic Load'
                    : activeDay.stressLevel >= 38
                      ? 'Moderate Daily Load'
                      : 'Calm & Well-Recovered'
                  : isSleep
                    ? activeDay.sleepScore >= 78
                      ? 'Restorative Overnight Sleep'
                      : 'Fair Overnight Recovery'
                    : isBattery
                      ? activeDay.bodyBattery >= 65
                        ? 'Strong Energy Reserve'
                        : 'Steady Daytime Reserve'
                      : isHr
                        ? `Avg ${activeDay.heartRateAvgBpm} BPM`
                        : isSpo2
                          ? `Oxygenation ${activeDay.spo2AvgPct}%`
                          : `Breathing ${activeDay.respirationBpm} br/min`}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isStress
                  ? `${stressBreakdown.zones[0].pct + stressBreakdown.zones[1].pct}% of the day spent in Rest or Low Stress zones.`
                  : isSleep
                    ? `${activeDay.sleepHours}h total sleep · ${sleepBreakdown.stages[0].pct + sleepBreakdown.stages[1].pct}% in Deep & REM restorative stages.`
                    : isBattery
                      ? `Recharged to ${batteryBreakdown.peakMorningPct}% overnight, with ${batteryBreakdown.drainedTodayPct}% used so far today.`
                      : isHr
                        ? `Resting ${activeDay.heartRateRestingBpm} BPM · Daily range ${activeDay.heartRateMinBpm}–${activeDay.heartRateMaxBpm} BPM.`
                        : isSpo2
                          ? `14-day range ${spo2Analytics.minSpo2}–${spo2Analytics.maxSpo2}% · Est. HRV ${spo2Analytics.estimatedHrvMs} ms.`
                          : `14-day breathing range ${respAnalytics.minResp}–${respAnalytics.maxResp} breaths/min.`}
              </p>
            </div>
          </div>

          <div className="md:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[11px] text-slate-500">Heart Rate</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {activeDay.heartRateAvgBpm} <span className="text-xs font-normal text-slate-500">BPM</span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                Rest {activeDay.heartRateRestingBpm} BPM
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[11px] text-slate-500">Sleep Score</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {activeDay.sleepScore}%
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {activeDay.sleepHours}h asleep
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[11px] text-slate-500">Blood Oxygen</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {activeDay.spo2AvgPct}%
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {activeDay.respirationBpm} br/min
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[11px] text-slate-500">
                {isStress ? 'Body Battery' : 'Stress Level'}
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {isStress ? `${activeDay.bodyBattery}%` : `${activeDay.stressLevel}%`}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {activeDay.steps.toLocaleString()} steps
              </div>
            </div>
          </div>
        </div>

        {/* Day Selector Strip */}
        <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-[11px] font-semibold text-slate-500 mr-1 whitespace-nowrap">
            Inspect Day:
          </span>
          {recentDays.map((day) => {
            const isSelected = day.date === activeDay.date;
            const dayVal = isStress
              ? `${day.stressLevel}%`
              : isSleep
                ? `${day.sleepScore}%`
                : isBattery
                  ? `${day.bodyBattery}%`
                  : isHr
                    ? `${day.heartRateAvgBpm}`
                    : isSpo2
                      ? `${day.spo2AvgPct}%`
                      : `${day.respirationBpm}`;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => onSelectDate(day.date)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono tabular-nums font-semibold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                D{day.dayNumber} · {dayVal}
              </button>
            );
          })}
        </div>
      </section>

      {/* Pie ("Cheese") Charts & Trend Views */}
      {isStress && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Daily Stress Zones (24h Time Share)"
            subtitle="Click or hover any slice to inspect hours spent in each autonomic state."
            slices={stressBreakdown.zones}
            centerHeadline={`${activeDay.stressLevel}%`}
            centerSublabel="Avg Stress"
          />
          <InteractivePieChartCard
            title="What Drove Today's Stress"
            subtitle="Relative physiological load share across HRV, pulse, sleep, and movement."
            slices={stressBreakdown.drivers}
            centerHeadline="100%"
            centerSublabel="Total Load"
          />
        </div>
      )}

      {isSleep && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Overnight Sleep Stages"
            subtitle="Click or hover any slice to inspect hours spent in Deep, REM, Light, and Awake phases."
            slices={sleepBreakdown.stages}
            centerHeadline={`${activeDay.sleepHours}h`}
            centerSublabel="Total Sleep"
          />
          <InteractivePieChartCard
            title="What Drove Today's Sleep Score"
            subtitle="Contribution of duration, overnight HRV recovery, stillness, and oxygen stability."
            slices={sleepBreakdown.qualityFactors}
            centerHeadline={`${activeDay.sleepScore}%`}
            centerSublabel="Sleep Score"
          />
        </div>
      )}

      {isBattery && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Energy Balance Reserve"
            subtitle="Share of today's peak morning battery remaining vs. expended."
            slices={batteryBreakdown.balanceSlices}
            centerHeadline={`${activeDay.bodyBattery}%`}
            centerSublabel="Reserve Now"
          />
          <InteractivePieChartCard
            title="What Drained Body Battery"
            subtitle="Contribution of sympathetic stress, walking, resting metabolism, and breathing."
            slices={batteryBreakdown.drainSources}
            centerHeadline={`-${batteryBreakdown.drainedTodayPct}%`}
            centerSublabel="Used Today"
          />
        </div>
      )}

      {isHr && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Heart Rate Zone Distribution"
            subtitle="Share of readings across Resting, Normal, Elevated, and Alert zones."
            slices={hrAnalytics.zoneSlices}
            centerHeadline={`${hrAnalytics.avgBpm}`}
            centerSublabel="Avg BPM"
          />
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">14-Day Heart Rate Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily average BPM with peak maximum recorded per day.
              </p>
            </div>
            <div className="h-48 flex items-end gap-1.5 pt-2">
              {hrAnalytics.dailySeries.map((pt) => {
                const pct = Math.max(15, Math.min(100, ((pt.avg - 45) / 95) * 100));
                const maxPct = Math.max(15, Math.min(100, ((pt.max - 45) / 95) * 100));
                return (
                  <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                    <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                      {pt.avg}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                      <div style={{height: `${pct}%`}} className="w-2.5 rounded-t-xs bg-teal-700" />
                      <div style={{height: `${maxPct}%`}} className="w-1.5 rounded-t-xs bg-slate-300" />
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {isSpo2 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Blood Oxygen Stability Share"
            subtitle="Distribution of blood oxygen readings across safety tiers."
            slices={spo2Analytics.distributionSlices}
            centerHeadline={`${spo2Analytics.avgSpo2}%`}
            centerSublabel="Avg SpO2"
          />
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">14-Day SpO2 Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily blood oxygen saturation percentage measured on the wrist.
              </p>
            </div>
            <div className="h-48 flex items-end gap-1.5 pt-2">
              {spo2Analytics.dailySeries.map((pt) => {
                const pct = Math.max(25, Math.min(100, ((pt.spo2 - 88) / 12) * 100));
                return (
                  <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                    <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                      {pt.spo2}%
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div style={{height: `${pct}%`}} className="w-3 rounded-t-xs bg-teal-700" />
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {isResp && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <InteractivePieChartCard
            title="Respiration Zone Share"
            subtitle="Breaths per minute across calm rest, active routine, and elevated effort."
            slices={respAnalytics.zoneSlices}
            centerHeadline={`${respAnalytics.avgResp}`}
            centerSublabel="br/min avg"
          />
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">14-Day Respiration Rate Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily breathing rate (breaths/min) measured during rest and daily routine.
              </p>
            </div>
            <div className="h-48 flex items-end gap-1.5 pt-2">
              {respAnalytics.dailySeries.map((pt) => {
                const pct = Math.max(20, Math.min(100, ((pt.resp - 10) / 15) * 100));
                return (
                  <div key={pt.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                    <span className="text-[10px] font-mono tabular-nums text-slate-700 font-semibold">
                      {pt.resp}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div style={{height: `${pct}%`}} className="w-3 rounded-t-xs bg-teal-700" />
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Bottom Rhythm Card for Stress / Body Battery / Sleep */}
      {isSleep ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Overnight Sleep Depth &amp; Resting Heart Rate
              </h2>
              <p className="text-xs text-slate-500">
                Sleep cycle depth across Deep, REM, and Light stages paired with overnight resting BPM.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600 inline-block" />
                Sleep Depth %
              </span>
              <span className="text-slate-500 font-mono tabular-nums">
                Rest {activeDay.heartRateRestingBpm} BPM
              </span>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-2 sm:gap-3 pt-2">
            {sleepBreakdown.overnightCycles.map((cycle) => (
              <div
                key={cycle.label}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 flex flex-col items-center gap-2"
              >
                <div className="w-full h-28 flex items-end justify-center">
                  <div
                    style={{height: `${Math.max(15, cycle.depthPct)}%`}}
                    className={`w-5 sm:w-6 rounded-t-xs ${
                      cycle.stage === 'Deep'
                        ? 'bg-indigo-900'
                        : cycle.stage === 'REM'
                          ? 'bg-indigo-500'
                          : 'bg-indigo-300'
                    }`}
                  />
                </div>
                <div className="text-center">
                  <div className="text-[11px] font-bold font-mono tabular-nums text-slate-900">
                    {cycle.label}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-600">
                    {cycle.stage} · {cycle.restingHr} BPM
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (isStress || isBattery) ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                24-Hour Body Battery &amp; Stress Rhythm
              </h2>
              <p className="text-xs text-slate-500">
                Overnight sleep recharge (00:00–08:00) followed by daytime activity &amp; stress expenditure.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-teal-700 inline-block" />
                Body Battery %
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 inline-block" />
                Stress %
              </span>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-2 sm:gap-3 pt-2">
            {batteryBreakdown.hourlyCurve.map((point) => (
              <div
                key={point.label}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 flex flex-col items-center gap-2"
              >
                <div className="w-full h-28 flex items-end justify-center gap-1.5">
                  <div
                    style={{height: `${Math.max(10, point.battery)}%`}}
                    className="w-3 sm:w-4 rounded-t-xs bg-teal-700"
                  />
                  <div
                    style={{height: `${Math.max(10, point.stress)}%`}}
                    className="w-3 sm:w-4 rounded-t-xs bg-amber-500"
                  />
                </div>
                <div className="text-center">
                  <div className="text-[11px] font-bold font-mono tabular-nums text-slate-900">
                    {point.label}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500">
                    {point.battery}% / {point.stress}%
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};
