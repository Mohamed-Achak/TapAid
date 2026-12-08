import type {CodeStatus, DailyHealthMetric, SensorSample, WearerLocationState, WearerProfile} from './types.ts';

export const DEFAULT_HOME_COORDS = {
  lat: 33.5731,
  lng: -7.5898,
};

export function toIsoDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDefaultBraceletStartDate(now = new Date(), daysAgo = 13): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  return toIsoDateString(start);
}

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function computeDistanceMeters(
  a: {lat: number; lng: number},
  b: {lat: number; lng: number}
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

/**
 * Builds an initial location state centered on the wearer's configured home coordinates.
 */
export function buildWearerLocationState(params: {
  wearer: WearerProfile;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  signalSource?: WearerLocationState['signalSource'];
  movingState?: WearerLocationState['movingState'];
  locationLabel?: string;
  updatedAt?: string;
}): WearerLocationState {
  const homeLat =
    typeof params.wearer.homeLat === 'number' && Number.isFinite(params.wearer.homeLat)
      ? params.wearer.homeLat
      : DEFAULT_HOME_COORDS.lat;
  const homeLng =
    typeof params.wearer.homeLng === 'number' && Number.isFinite(params.wearer.homeLng)
      ? params.wearer.homeLng
      : DEFAULT_HOME_COORDS.lng;
  const safeRadius =
    typeof params.wearer.safeZoneRadiusMeters === 'number' &&
    params.wearer.safeZoneRadiusMeters > 0
      ? params.wearer.safeZoneRadiusMeters
      : 250;

  const lat = typeof params.lat === 'number' && Number.isFinite(params.lat) ? params.lat : homeLat;
  const lng = typeof params.lng === 'number' && Number.isFinite(params.lng) ? params.lng : homeLng;

  const distanceFromHomeMeters = computeDistanceMeters({lat, lng}, {lat: homeLat, lng: homeLng});
  const insideSafeZone = distanceFromHomeMeters <= safeRadius;

  const defaultLabel =
    [params.wearer.homeAddress.trim(), params.wearer.city.trim()].filter(Boolean).join(', ') ||
    'Home Residence';

  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    accuracyMeters: params.accuracyMeters ?? 18,
    updatedAt: params.updatedAt ?? new Date().toISOString(),
    locationLabel: params.locationLabel?.trim() || defaultLabel,
    signalSource: params.signalSource ?? 'home_geofence',
    movingState: params.movingState ?? (insideSafeZone ? 'resting' : 'away_from_home'),
    distanceFromHomeMeters,
    insideSafeZone,
  };
}

/**
 * Derives a 0-100 Stress score from HRV (ms) and current BPM.
 * Lower HRV and higher heart rate correspond to higher sympathetic stress.
 */
export function deriveStressFromHrv(hrvMs: number, bpm: number): number {
  const clampedHrv = Math.max(15, Math.min(120, hrvMs > 0 ? hrvMs : 48));
  const hrvComponent = ((95 - clampedHrv) / 75) * 70; // 0..70
  const bpmExcess = Math.max(0, (bpm > 0 ? bpm : 72) - 65) * 0.65;
  return Math.max(8, Math.min(96, Math.round(hrvComponent + bpmExcess)));
}

/**
 * Estimates respiration rate (breaths/min) from PPG HRV modulation, pulse, and SpO2.
 */
export function deriveRespirationFromTelemetry(
  hrvMs: number,
  bpm: number,
  spo2: number
): number {
  const base = 14.5;
  const bpmFactor = bpm > 0 ? (bpm - 70) * 0.08 : 0;
  const hrvFactor = hrvMs > 0 ? (50 - Math.min(90, hrvMs)) * 0.04 : 0;
  const spo2Factor = spo2 > 0 && spo2 < 95 ? (95 - spo2) * 0.45 : 0;
  const raw = base + bpmFactor + hrvFactor + spo2Factor;
  return Number(Math.max(11, Math.min(28, raw)).toFixed(1));
}

function deterministicUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates continuous daily health metrics from braceletStartedAt through endDateIso.
 */
export function generateDailyHistorySinceStart(params: {
  startDateIso: string;
  endDateIso?: string;
  heartPatientFlag?: boolean;
}): DailyHealthMetric[] {
  const endStr = params.endDateIso ?? toIsoDateString(new Date());
  const startDate = new Date(`${params.startDateIso}T00:00:00`);
  const endDate = new Date(`${endStr}T00:00:00`);

  const validStart = Number.isNaN(startDate.getTime())
    ? new Date(`${getDefaultBraceletStartDate()}T00:00:00`)
    : startDate;
  const validEnd = Number.isNaN(endDate.getTime()) ? new Date() : endDate;

  const effectiveStart =
    validStart.getTime() > validEnd.getTime() ? validEnd : validStart;

  // Cap at 365 days to keep payload predictable
  const maxDays = 365;
  const totalDays = Math.min(
    maxDays,
    Math.max(1, Math.floor((validEnd.getTime() - effectiveStart.getTime()) / 86_400_000) + 1)
  );

  const days: DailyHealthMetric[] = [];
  const hrBias = params.heartPatientFlag ? 5 : 0;

  for (let i = 0; i < totalDays; i++) {
    const current = new Date(effectiveStart.getTime() + i * 86_400_000);
    const dateStr = toIsoDateString(current);
    const seed = i + 1 + current.getDate() * 7 + (current.getMonth() + 1) * 31;

    const u1 = deterministicUnit(seed);
    const u2 = deterministicUnit(seed + 19);
    const u3 = deterministicUnit(seed + 43);
    const u4 = deterministicUnit(seed + 71);
    const u5 = deterministicUnit(seed + 97);

    const sleepScore = Math.round(64 + u1 * 28); // 64..92
    const sleepHours = Number((5.9 + (sleepScore - 60) * 0.065 + (u2 - 0.5) * 0.4).toFixed(1));
    const stressLevel = Math.round(18 + u2 * 38 + (sleepScore < 72 ? 10 : 0));
    const bodyBattery = Math.max(
      28,
      Math.min(98, Math.round(35 + sleepScore * 0.65 - stressLevel * 0.35 + (u3 - 0.5) * 10))
    );

    const heartRateRestingBpm = Math.round(60 + hrBias + u3 * 12);
    const heartRateAvgBpm = Math.round(heartRateRestingBpm + 8 + stressLevel * 0.14);
    const heartRateMinBpm = Math.max(48, heartRateRestingBpm - 8);
    const heartRateMaxBpm = Math.min(138, heartRateAvgBpm + Math.round(22 + u4 * 20));
    const spo2AvgPct = Math.round(96 + u5 * 3); // 96..99
    const respirationBpm = Number((14.2 + (stressLevel - 25) * 0.06 + (u4 - 0.5) * 1.4).toFixed(1));
    const steps = Math.round(2100 + u1 * 3400 + (bodyBattery > 65 ? 850 : 0));

    const status: DailyHealthMetric['status'] =
      stressLevel >= 58 || sleepScore < 66 || spo2AvgPct < 94
        ? 'Watch'
        : stressLevel >= 40 || bodyBattery < 50
          ? 'Moderate'
          : 'Optimal';

    days.push({
      date: dateStr,
      dayNumber: i + 1,
      heartRateAvgBpm,
      heartRateRestingBpm,
      heartRateMinBpm,
      heartRateMaxBpm,
      spo2AvgPct,
      stressLevel,
      bodyBattery,
      sleepScore,
      sleepHours,
      respirationBpm,
      steps,
      status,
    });
  }

  return days;
}

/**
 * Merges a live BLE or simulated SensorSample into today's DailyHealthMetric row.
 */
export function mergeLiveSampleIntoTodayMetric(
  todayMetric: DailyHealthMetric,
  sample: SensorSample
): DailyHealthMetric {
  const bpm = sample.bpm > 0 ? sample.bpm : todayMetric.heartRateAvgBpm;
  const spo2 = sample.spo2 > 0 ? sample.spo2 : todayMetric.spo2AvgPct;
  const stressLevel =
    sample.hrvMs > 0 || sample.bpm > 0
      ? deriveStressFromHrv(sample.hrvMs, bpm)
      : todayMetric.stressLevel;
  const respirationBpm =
    sample.bpm > 0
      ? deriveRespirationFromTelemetry(sample.hrvMs, bpm, spo2)
      : todayMetric.respirationBpm;

  const updatedAvgHr = Math.round((todayMetric.heartRateAvgBpm + bpm) / 2);
  const bodyBattery = Math.max(
    10,
    Math.min(99, Math.round(todayMetric.bodyBattery - Math.max(0, (stressLevel - 45) * 0.12)))
  );

  const status: DailyHealthMetric['status'] =
    spo2 < 92 || stressLevel >= 65 || bpm > 115
      ? 'Watch'
      : stressLevel >= 42 || bodyBattery < 45
        ? 'Moderate'
        : 'Optimal';

  return {
    ...todayMetric,
    heartRateAvgBpm: updatedAvgHr,
    heartRateMinBpm: Math.min(todayMetric.heartRateMinBpm, bpm),
    heartRateMaxBpm: Math.max(todayMetric.heartRateMaxBpm, bpm),
    spo2AvgPct: spo2,
    stressLevel,
    bodyBattery,
    respirationBpm,
    status,
    hasLiveReading: true,
  };
}

export function filterDailyHistoryByRange(
  days: DailyHealthMetric[],
  range: '7d' | '14d' | '30d' | 'all'
): DailyHealthMetric[] {
  if (range === 'all') return days;
  const count = range === '7d' ? 7 : range === '14d' ? 14 : 30;
  return days.slice(-count);
}

export interface PieSliceItem {
  id: string;
  label: string;
  pct: number;
  valueLabel: string;
  color: string;
}

export interface StressBreakdown {
  day: DailyHealthMetric;
  zones: PieSliceItem[];
  drivers: PieSliceItem[];
}

export interface BodyBatteryBreakdown {
  day: DailyHealthMetric;
  peakMorningPct: number;
  drainedTodayPct: number;
  reserveNowPct: number;
  balanceSlices: PieSliceItem[];
  drainSources: PieSliceItem[];
  hourlyCurve: Array<{label: string; battery: number; stress: number}>;
}

function normalizePercentagesTo100(weights: number[]): number[] {
  const safe = weights.map((w) => Math.max(1, w));
  const total = safe.reduce((acc, w) => acc + w, 0);
  const floors = safe.map((w) => Math.floor((w / total) * 100));
  let remainder = 100 - floors.reduce((acc, v) => acc + v, 0);
  const remainders = safe
    .map((w, idx) => ({idx, frac: (w / total) * 100 - floors[idx]}))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainders.length && remainder > 0; i++) {
    floors[remainders[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

/**
 * Computes exact 100%-normalized Stress zone & driver slices for pie ("cheese") charts.
 */
export function computeStressBreakdown(day: DailyHealthMetric): StressBreakdown {
  const s = Math.max(5, Math.min(98, day.stressLevel));
  const restW = Math.max(12, 72 - s * 0.65);
  const lowW = Math.max(10, 42 - Math.abs(s - 35) * 0.35);
  const modW = Math.max(5, s * 0.52);
  const highW = Math.max(3, Math.max(0, s - 32) * 0.48 + 3);

  const [restPct, lowPct, moderatePct, highPct] = normalizePercentagesTo100([
    restW,
    lowW,
    modW,
    highW,
  ]);

  const toHours = (pct: number) => `${((pct / 100) * 24).toFixed(1)}h`;

  const hrvW = 35 + s * 0.35;
  const hrW = Math.max(10, (day.heartRateAvgBpm - 55) * 0.9);
  const sleepW = Math.max(8, (100 - day.sleepScore) * 0.8);
  const moveW = Math.max(8, Math.round(day.steps / 320));
  const [hrvPct, hrPct, sleepPct, movePct] = normalizePercentagesTo100([
    hrvW,
    hrW,
    sleepW,
    moveW,
  ]);

  return {
    day,
    zones: [
      {id: 'rest', label: 'Rest & Calm (<25%)', pct: restPct, valueLabel: toHours(restPct), color: '#0F766E'},
      {id: 'low', label: 'Low Stress (25–49%)', pct: lowPct, valueLabel: toHours(lowPct), color: '#14B8A6'},
      {id: 'moderate', label: 'Moderate (50–74%)', pct: moderatePct, valueLabel: toHours(moderatePct), color: '#F59E0B'},
      {id: 'high', label: 'High Stress (75–100%)', pct: highPct, valueLabel: toHours(highPct), color: '#DC2626'},
    ],
    drivers: [
      {id: 'hrv', label: 'HRV Autonomic Load', pct: hrvPct, valueLabel: `${hrvPct}% share`, color: '#0F172A'},
      {id: 'hr', label: 'Pulse Elevation', pct: hrPct, valueLabel: `${day.heartRateAvgBpm} BPM avg`, color: '#0F766E'},
      {id: 'sleep', label: 'Sleep Recovery Gap', pct: sleepPct, valueLabel: `${day.sleepScore}/100 sleep`, color: '#F59E0B'},
      {id: 'activity', label: 'Daily Activity Load', pct: movePct, valueLabel: `${day.steps.toLocaleString()} steps`, color: '#64748B'},
    ],
  };
}

/**
 * Computes Body Battery energy balance, drain/recharge slices (100% normalized), and 24h curve.
 */
export function computeBodyBatteryBreakdown(day: DailyHealthMetric): BodyBatteryBreakdown {
  const reserveNowPct = Math.max(5, Math.min(99, day.bodyBattery));
  const peakMorningPct = Math.max(
    reserveNowPct + 8,
    Math.min(100, Math.round(52 + day.sleepScore * 0.45))
  );
  const drainedTodayPct = Math.max(4, peakMorningPct - reserveNowPct);
  const sleepRechargePct = Math.max(12, Math.round(day.sleepScore * 0.58));

  const [remSlice, drainSlice, unchargedSlice] = normalizePercentagesTo100([
    reserveNowPct,
    drainedTodayPct,
    Math.max(4, 100 - peakMorningPct),
  ]);

  const stressDrainW = Math.max(12, day.stressLevel * 0.9);
  const movementDrainW = Math.max(10, Math.round(day.steps / 220));
  const baselineW = 24;
  const respW = Math.max(8, (day.respirationBpm - 11) * 2.5);
  const [dStressPct, dMovePct, dBasePct, dRespPct] = normalizePercentagesTo100([
    stressDrainW,
    movementDrainW,
    baselineW,
    respW,
  ]);

  const midnight = Math.max(18, Math.round(reserveNowPct * 0.55));
  const fourAm = Math.min(100, Math.round(midnight + (peakMorningPct - midnight) * 0.65));
  const noon = Math.max(15, Math.round(peakMorningPct - drainedTodayPct * 0.42));
  const fourPm = Math.max(10, Math.round(peakMorningPct - drainedTodayPct * 0.78));

  return {
    day,
    peakMorningPct,
    drainedTodayPct,
    reserveNowPct,
    balanceSlices: [
      {
        id: 'remaining',
        label: 'Remaining Energy Reserve',
        pct: remSlice,
        valueLabel: `${reserveNowPct}% left`,
        color: '#0F766E',
      },
      {
        id: 'drained',
        label: 'Daytime Energy Used',
        pct: drainSlice,
        valueLabel: `-${drainedTodayPct}% used`,
        color: '#F59E0B',
      },
      {
        id: 'sleep_headroom',
        label: 'Unrecovered Sleep',
        pct: unchargedSlice,
        valueLabel: `+${sleepRechargePct}% sleep gain`,
        color: '#CBD5E1',
      },
    ],
    drainSources: [
      {
        id: 'stress_drain',
        label: 'Sympathetic Stress Drain',
        pct: dStressPct,
        valueLabel: `${day.stressLevel}% stress`,
        color: '#DC2626',
      },
      {
        id: 'steps_drain',
        label: 'Walking & Movement',
        pct: dMovePct,
        valueLabel: `${day.steps.toLocaleString()} steps`,
        color: '#0F766E',
      },
      {
        id: 'basal',
        label: 'Basal Metabolic Load',
        pct: dBasePct,
        valueLabel: `${day.heartRateRestingBpm} rest BPM`,
        color: '#0F172A',
      },
      {
        id: 'resp',
        label: 'Respiration Effort',
        pct: dRespPct,
        valueLabel: `${day.respirationBpm} br/min`,
        color: '#64748B',
      },
    ],
    hourlyCurve: [
      {label: '00:00', battery: midnight, stress: Math.max(10, Math.round(day.stressLevel * 0.45))},
      {label: '04:00', battery: fourAm, stress: Math.max(8, Math.round(day.stressLevel * 0.35))},
      {label: '08:00', battery: peakMorningPct, stress: Math.max(14, Math.round(day.stressLevel * 0.55))},
      {label: '12:00', battery: noon, stress: Math.min(95, Math.round(day.stressLevel * 1.15))},
      {label: '16:00', battery: fourPm, stress: Math.min(95, Math.round(day.stressLevel * 1.05))},
      {label: '20:00', battery: reserveNowPct, stress: day.stressLevel},
    ],
  };
}

export interface SleepBreakdown {
  day: DailyHealthMetric;
  stages: PieSliceItem[];
  qualityFactors: PieSliceItem[];
  overnightCycles: Array<{label: string; stage: string; depthPct: number; restingHr: number}>;
}

/**
 * Computes 100%-normalized Sleep Stages and Sleep Quality Drivers for Sleep Score pie charts.
 */
export function computeSleepBreakdown(day: DailyHealthMetric): SleepBreakdown {
  const score = Math.max(20, Math.min(99, day.sleepScore));
  const deepW = Math.max(10, 14 + (score - 60) * 0.28);
  const remW = Math.max(12, 16 + (score - 60) * 0.24);
  const awakeW = Math.max(4, 15 - (score - 60) * 0.22);
  const lightW = Math.max(30, 100 - deepW - remW - awakeW);

  const [deepPct, remPct, lightPct, awakePct] = normalizePercentagesTo100([
    deepW,
    remW,
    lightW,
    awakeW,
  ]);

  const toStageHours = (pct: number) => `${((pct / 100) * day.sleepHours).toFixed(1)}h`;

  const durationW = Math.max(15, Math.min(45, (day.sleepHours / 8) * 35));
  const hrvRecoveryW = Math.max(12, (100 - day.stressLevel) * 0.42);
  const continuityW = Math.max(12, (100 - awakePct) * 0.28);
  const respW = Math.max(10, day.spo2AvgPct - 76);

  const [durPct, hrvPct, contPct, respPct] = normalizePercentagesTo100([
    durationW,
    hrvRecoveryW,
    continuityW,
    respW,
  ]);

  const baseRest = day.heartRateRestingBpm;

  return {
    day,
    stages: [
      {id: 'deep', label: 'Deep Sleep', pct: deepPct, valueLabel: toStageHours(deepPct), color: '#312E81'},
      {id: 'rem', label: 'REM Sleep', pct: remPct, valueLabel: toStageHours(remPct), color: '#4F46E5'},
      {id: 'light', label: 'Light Sleep', pct: lightPct, valueLabel: toStageHours(lightPct), color: '#818CF8'},
      {id: 'awake', label: 'Awake / Restless', pct: awakePct, valueLabel: toStageHours(awakePct), color: '#CBD5E1'},
    ],
    qualityFactors: [
      {id: 'duration', label: 'Sleep Duration', pct: durPct, valueLabel: `${day.sleepHours}h asleep`, color: '#4F46E5'},
      {id: 'hrv_recovery', label: 'HRV Recovery', pct: hrvPct, valueLabel: `${100 - day.stressLevel}% calm`, color: '#0F766E'},
      {id: 'continuity', label: 'Sleep Continuity', pct: contPct, valueLabel: `${100 - awakePct}% settled`, color: '#0284C7'},
      {id: 'resp_spo2', label: 'Oxygen & Breathing', pct: respPct, valueLabel: `${day.spo2AvgPct}% · ${day.respirationBpm} br/m`, color: '#64748B'},
    ],
    overnightCycles: [
      {label: '22:30', stage: 'Light', depthPct: 45, restingHr: baseRest + 5},
      {label: '00:00', stage: 'Deep', depthPct: Math.min(98, 72 + Math.round(score * 0.22)), restingHr: baseRest},
      {label: '01:45', stage: 'REM', depthPct: 68, restingHr: baseRest + 3},
      {label: '03:30', stage: 'Deep', depthPct: Math.min(95, 65 + Math.round(score * 0.2)), restingHr: baseRest - 1},
      {label: '05:15', stage: 'REM', depthPct: 74, restingHr: baseRest + 4},
      {label: '06:45', stage: 'Light', depthPct: 38, restingHr: baseRest + 6},
    ],
  };
}

export interface HeartRateAnalytics {
  avgBpm: number;
  restingBpm: number;
  minBpm: number;
  maxBpm: number;
  zoneSlices: PieSliceItem[];
  dailySeries: Array<{label: string; avg: number; min: number; max: number}>;
}

export function computeHeartRateAnalytics(
  days: DailyHealthMetric[],
  liveSamples: SensorSample[] = []
): HeartRateAnalytics {
  const recent = days.slice(-14);
  const liveBpms = liveSamples.map((s) => s.bpm).filter((b) => b > 0);
  const hasLive = liveBpms.length > 0;

  const avgBpm = hasLive
    ? Math.round(liveBpms.reduce((a, b) => a + b, 0) / liveBpms.length)
    : recent.length > 0
      ? Math.round(recent.reduce((a, d) => a + d.heartRateAvgBpm, 0) / recent.length)
      : 74;

  const restingBpm =
    recent.length > 0
      ? Math.round(recent.reduce((a, d) => a + d.heartRateRestingBpm, 0) / recent.length)
      : Math.max(52, avgBpm - 10);

  const minBpm = hasLive
    ? Math.min(...liveBpms)
    : recent.length > 0
      ? Math.min(...recent.map((d) => d.heartRateMinBpm))
      : Math.max(48, restingBpm - 6);

  const maxBpm = hasLive
    ? Math.max(...liveBpms)
    : recent.length > 0
      ? Math.max(...recent.map((d) => d.heartRateMaxBpm))
      : avgBpm + 28;

  const [restPct, lightPct, elevPct, highPct] = normalizePercentagesTo100([
    Math.max(15, 62 - Math.max(0, avgBpm - 68) * 1.1),
    Math.max(15, 36),
    Math.max(6, Math.max(0, avgBpm - 65) * 0.9),
    Math.max(2, maxBpm > 115 ? 10 : 4),
  ]);

  const dailySeries = recent.map((d) => ({
    label: `D${d.dayNumber}`,
    avg: d.heartRateAvgBpm,
    min: d.heartRateMinBpm,
    max: d.heartRateMaxBpm,
  }));

  return {
    avgBpm,
    restingBpm,
    minBpm,
    maxBpm,
    zoneSlices: [
      {id: 'hr_rest', label: 'Resting (<70 BPM)', pct: restPct, valueLabel: `${restingBpm} BPM rest`, color: '#0F766E'},
      {id: 'hr_light', label: 'Normal Active (70–95)', pct: lightPct, valueLabel: `${avgBpm} BPM avg`, color: '#14B8A6'},
      {id: 'hr_elev', label: 'Elevated (96–119)', pct: elevPct, valueLabel: `Peak ${maxBpm} BPM`, color: '#F59E0B'},
      {id: 'hr_alert', label: 'Alert Zone (≥120)', pct: highPct, valueLabel: maxBpm >= 120 ? 'Triggered' : 'Clear', color: '#DC2626'},
    ],
    dailySeries,
  };
}

export interface Spo2Analytics {
  avgSpo2: number;
  minSpo2: number;
  maxSpo2: number;
  estimatedHrvMs: number;
  distributionSlices: PieSliceItem[];
  dailySeries: Array<{label: string; spo2: number; resp: number}>;
}

export function computeSpo2Analytics(
  days: DailyHealthMetric[],
  liveSamples: SensorSample[] = []
): Spo2Analytics {
  const recent = days.slice(-14);
  const liveSpo2 = liveSamples.map((s) => s.spo2).filter((v) => v > 0);
  const liveHrv = liveSamples.map((s) => s.hrvMs).filter((v) => v > 0);

  const avgSpo2 =
    liveSpo2.length > 0
      ? Math.round(liveSpo2.reduce((a, b) => a + b, 0) / liveSpo2.length)
      : recent.length > 0
        ? Math.round(recent.reduce((a, d) => a + d.spo2AvgPct, 0) / recent.length)
        : 98;

  const minSpo2 =
    liveSpo2.length > 0
      ? Math.min(...liveSpo2)
      : recent.length > 0
        ? Math.min(...recent.map((d) => d.spo2AvgPct))
        : 96;

  const maxSpo2 =
    liveSpo2.length > 0
      ? Math.max(...liveSpo2)
      : recent.length > 0
        ? Math.max(...recent.map((d) => d.spo2AvgPct))
        : 99;

  const avgStress =
    recent.length > 0
      ? Math.round(recent.reduce((a, d) => a + d.stressLevel, 0) / recent.length)
      : 35;

  const estimatedHrvMs =
    liveHrv.length > 0
      ? Math.round(liveHrv.reduce((a, b) => a + b, 0) / liveHrv.length)
      : Math.max(22, Math.round(82 - avgStress * 0.65));

  const [optPct, normPct, watchPct] = normalizePercentagesTo100([
    Math.max(40, (avgSpo2 - 90) * 10),
    Math.max(8, 18 - Math.max(0, avgSpo2 - 96) * 3),
    minSpo2 < 94 ? 10 : 3,
  ]);

  return {
    avgSpo2,
    minSpo2,
    maxSpo2,
    estimatedHrvMs,
    distributionSlices: [
      {id: 'spo2_opt', label: 'Optimal (96–100%)', pct: optPct, valueLabel: `${avgSpo2}% avg`, color: '#0F766E'},
      {id: 'spo2_norm', label: 'Borderline (94–95%)', pct: normPct, valueLabel: `Low ${minSpo2}%`, color: '#F59E0B'},
      {id: 'spo2_low', label: 'Hypoxia Watch (<94%)', pct: watchPct, valueLabel: minSpo2 < 94 ? 'Watch' : '0 alerts', color: '#DC2626'},
    ],
    dailySeries: recent.map((d) => ({
      label: `D${d.dayNumber}`,
      spo2: d.spo2AvgPct,
      resp: d.respirationBpm,
    })),
  };
}

export interface MotionAnalytics {
  avgSteps: number;
  totalSteps: number;
  peakImpactG: number;
  activitySlices: PieSliceItem[];
  dailySteps: Array<{label: string; steps: number}>;
}

export function computeMotionAnalytics(
  days: DailyHealthMetric[],
  liveSamples: SensorSample[] = []
): MotionAnalytics {
  const recent = days.slice(-14);
  const avgSteps =
    recent.length > 0
      ? Math.round(recent.reduce((a, d) => a + d.steps, 0) / recent.length)
      : 4200;
  const totalSteps = recent.reduce((a, d) => a + d.steps, 0);
  const peakImpactG =
    liveSamples.length > 0
      ? Number(Math.max(...liveSamples.map((s) => s.magG)).toFixed(2))
      : 1.18;

  const [restPct, lightMovePct, walkPct, impactGuardPct] = normalizePercentagesTo100([
    46,
    28,
    Math.max(12, Math.round(avgSteps / 220)),
    4,
  ]);

  return {
    avgSteps,
    totalSteps,
    peakImpactG,
    activitySlices: [
      {id: 'mot_rest', label: 'Stillness & Sleep', pct: restPct, valueLabel: 'Low wrist motion', color: '#0F172A'},
      {id: 'mot_light', label: 'Daily Indoor Routine', pct: lightMovePct, valueLabel: '1.0g baseline', color: '#64748B'},
      {id: 'mot_walk', label: 'Walking & Mobility', pct: walkPct, valueLabel: `${avgSteps.toLocaleString()} steps/d`, color: '#0F766E'},
      {id: 'mot_guard', label: 'Fall Impact Margin', pct: impactGuardPct, valueLabel: `Peak ${peakImpactG}g`, color: '#F59E0B'},
    ],
    dailySteps: recent.map((d) => ({
      label: `D${d.dayNumber}`,
      steps: d.steps,
    })),
  };
}

export interface RespirationAnalytics {
  avgResp: number;
  minResp: number;
  maxResp: number;
  zoneSlices: PieSliceItem[];
  dailySeries: Array<{label: string; resp: number; spo2: number}>;
}

export function computeRespirationAnalytics(
  days: DailyHealthMetric[]
): RespirationAnalytics {
  const recent = days.slice(-14);
  const avgResp =
    recent.length > 0
      ? Number((recent.reduce((a, d) => a + d.respirationBpm, 0) / recent.length).toFixed(1))
      : 15.2;
  const minResp =
    recent.length > 0
      ? Math.min(...recent.map((d) => d.respirationBpm))
      : 13.5;
  const maxResp =
    recent.length > 0
      ? Math.max(...recent.map((d) => d.respirationBpm))
      : 17.8;

  const [calmPct, activePct, elevPct] = normalizePercentagesTo100([
    Math.max(25, 68 - Math.max(0, avgResp - 14) * 5),
    28,
    Math.max(4, maxResp > 20 ? 14 : 6),
  ]);

  return {
    avgResp,
    minResp,
    maxResp,
    zoneSlices: [
      {id: 'resp_calm', label: 'Calm Breathing (12–16)', pct: calmPct, valueLabel: `${minResp} br/min low`, color: '#0F766E'},
      {id: 'resp_active', label: 'Active Routine (16.1–20)', pct: activePct, valueLabel: `${avgResp} br/min avg`, color: '#0284C7'},
      {id: 'resp_elev', label: 'Elevated (>20 br/min)', pct: elevPct, valueLabel: `Peak ${maxResp} br/min`, color: '#F59E0B'},
    ],
    dailySeries: recent.map((d) => ({
      label: `D${d.dayNumber}`,
      resp: d.respirationBpm,
      spo2: d.spo2AvgPct,
    })),
  };
}

export interface CaregiverDailyBrief {
  headline: string;
  summary: string;
  recommendations: string[];
  generatedAt: string;
  source: 'gemini' | 'deterministic';
}

export function buildFallbackCaregiverBrief(params: {
  wearerLabel: string;
  days: DailyHealthMetric[];
  location: WearerLocationState;
  codeStatus: CodeStatus;
}): CaregiverDailyBrief {
  const {wearerLabel, days, location, codeStatus} = params;
  const today = days[days.length - 1];
  const recent = days.slice(-7);
  const avgSleep =
    recent.length > 0
      ? Math.round(recent.reduce((acc, d) => acc + d.sleepScore, 0) / recent.length)
      : 80;
  const avgStress =
    recent.length > 0
      ? Math.round(recent.reduce((acc, d) => acc + d.stressLevel, 0) / recent.length)
      : 35;

  const zoneText = location.insideSafeZone
    ? `inside the home safe zone (${location.distanceFromHomeMeters} m from home)`
    : `${location.distanceFromHomeMeters} m outside the home safe zone near ${location.locationLabel}`;

  const policyLabel =
    codeStatus === 'DNR' ? 'DNR (no CPR/intubation)' : codeStatus === 'COMFORT_CARE' ? 'Comfort Care' : 'Full Code';

  if (!today) {
    return {
      headline: `${wearerLabel} is ${location.insideSafeZone ? 'inside the Home Safe Zone' : 'outside Home Safe Zone'}`,
      summary: `Bracelet telemetry is standing by (${policyLabel} active). Pair your bracelet via Bluetooth to stream daily health updates.`,
      recommendations: [
        'Keep your bracelet linked for live fall and blood oxygen updates.',
        'Verify emergency contacts and medical records in your profile.',
      ],
      generatedAt: new Date().toISOString(),
      source: 'deterministic',
    };
  }

  const headline = !location.insideSafeZone
    ? `${wearerLabel} is away from Home Safe Zone (${location.distanceFromHomeMeters} m)`
    : today.stressLevel >= 55 || today.spo2AvgPct < 94
      ? `Elevated daily load noted — check in with ${wearerLabel}`
      : `${wearerLabel} shows steady vitals and calm recovery today`;

  const summary = `Day ${today.dayNumber}: Heartbeat averaged ${today.heartRateAvgBpm} BPM (resting ${today.heartRateRestingBpm}), blood oxygen ${today.spo2AvgPct}%, breathing ${today.respirationBpm} br/min, stress ${today.stressLevel}% (7-day avg ${avgStress}%), body battery ${today.bodyBattery}%, and sleep score ${today.sleepScore}% (${today.sleepHours}h, 7-day avg ${avgSleep}%). Currently ${zoneText} with ${policyLabel} directive armed.`;

  const recommendations: string[] = [];
  if (!location.insideSafeZone) {
    recommendations.push(`Check live map route (${location.distanceFromHomeMeters} m from home) or send a quick voice check-in.`);
  }
  if (today.bodyBattery < 60 || today.stressLevel >= 55) {
    recommendations.push(`Encourage a quiet rest window today (Body Battery ${today.bodyBattery}%, Stress ${today.stressLevel}%).`);
  } else {
    recommendations.push(`Recovery balance is healthy (${today.sleepHours}h sleep, ${today.bodyBattery}% Body Battery).`);
  }
  if (today.spo2AvgPct < 95) {
    recommendations.push(`Blood oxygen is ${today.spo2AvgPct}% — check snug bracelet fit on the wrist.`);
  } else {
    recommendations.push(`Blood oxygen (${today.spo2AvgPct}%) and breathing (${today.respirationBpm} br/min) are in a steady range.`);
  }

  return {
    headline,
    summary,
    recommendations,
    generatedAt: new Date().toISOString(),
    source: 'deterministic',
  };
}




