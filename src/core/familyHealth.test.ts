import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackCaregiverBrief,
  buildWearerLocationState,
  computeBodyBatteryBreakdown,
  computeDistanceMeters,
  computeHeartRateAnalytics,
  computeMotionAnalytics,
  computeRespirationAnalytics,
  computeSleepBreakdown,
  computeSpo2Analytics,
  computeStressBreakdown,
  deriveRespirationFromTelemetry,
  deriveStressFromHrv,
  filterDailyHistoryByRange,
  generateDailyHistorySinceStart,
  mergeLiveSampleIntoTodayMetric,
} from './familyHealth.ts';
import {DEFAULT_THRESHOLDS} from './detection.ts';
import type {SensorSample, WearerProfile} from './types.ts';

const SAMPLE_WEARER: WearerProfile = {
  id: 'wearer-primary',
  pseudonymId: 'TA-001',
  tenantId: 'tenant-primary',
  tenantName: 'TapAid Web',
  tenantType: 'b2c',
  setupCompleted: true,
  fullName: 'Fatima Zahra',
  ageBand: '70-79',
  sex: 'F',
  heartPatientFlag: false,
  homeAddress: '14 Rue de lAtlas',
  city: 'Casablanca',
  language: 'fr',
  deviceId: 'TapAid-ESP32',
  configVersion: 1,
  thresholds: {...DEFAULT_THRESHOLDS},
  contacts: [],
  nearestHospitalName: 'CHU Ibn Rochd',
  nearestHospitalDistance: '2.1 km',
  nearestHospitalPhone: '+212522482020',
  emergencyNumbers: '150, 15',
  operatorName: '',
  caregiverName: '',
  codeStatus: 'FULL_CODE',
  medicalConditions: '',
  medicalDirectiveNote: '',
  agentAutonomy: {
    autoTriageOnAlert: true,
    autoDispatchContacts: true,
    autoDispatchEmergencyServices: true,
  },
  braceletStartedAt: '2026-11-15',
  homeLat: 33.5731,
  homeLng: -7.5898,
  safeZoneRadiusMeters: 250,
  consentSigned: true,
  consentSignedAt: '2026-11-15T10:00:00.000Z',
  consentSigners: ['Fatima Zahra'],
};

test('computeDistanceMeters calculates Haversine distance accurately', () => {
  assert.equal(
    computeDistanceMeters({lat: 33.5731, lng: -7.5898}, {lat: 33.5731, lng: -7.5898}),
    0
  );
  const northShift = computeDistanceMeters(
    {lat: 33.5731, lng: -7.5898},
    {lat: 33.5741, lng: -7.5898}
  );
  assert.ok(northShift >= 105 && northShift <= 118);
});

test('buildWearerLocationState marks outside safe zone when distance exceeds radius', () => {
  const inside = buildWearerLocationState({
    wearer: SAMPLE_WEARER,
    lat: 33.5735,
    lng: -7.5898,
  });
  assert.equal(inside.insideSafeZone, true);

  const outside = buildWearerLocationState({
    wearer: SAMPLE_WEARER,
    lat: 33.579,
    lng: -7.5898,
  });
  assert.equal(outside.insideSafeZone, false);
  assert.ok(outside.distanceFromHomeMeters > 250);
});

test('generateDailyHistorySinceStart generates continuous days from braceletStartedAt', () => {
  const days = generateDailyHistorySinceStart({
    startDateIso: '2026-11-15',
    endDateIso: '2026-11-28',
  });
  assert.equal(days.length, 14);
  assert.equal(days[0].date, '2026-11-15');
  assert.equal(days[0].dayNumber, 1);
  assert.equal(days[13].date, '2026-11-28');
  assert.equal(days[13].dayNumber, 14);

  for (const d of days) {
    assert.ok(d.stressLevel >= 0 && d.stressLevel <= 100);
    assert.ok(d.bodyBattery >= 0 && d.bodyBattery <= 100);
    assert.ok(d.sleepScore >= 0 && d.sleepScore <= 100);
    assert.ok(d.spo2AvgPct >= 90 && d.spo2AvgPct <= 100);
    assert.ok(d.respirationBpm >= 11 && d.respirationBpm <= 28);
  }

  assert.equal(filterDailyHistoryByRange(days, '7d').length, 7);
  assert.equal(filterDailyHistoryByRange(days, 'all').length, 14);
});

test('deriveStressFromHrv and deriveRespirationFromTelemetry respond to physiological load', () => {
  const calmStress = deriveStressFromHrv(72, 64);
  const highStress = deriveStressFromHrv(24, 108);
  assert.ok(highStress > calmStress);

  const calmResp = deriveRespirationFromTelemetry(70, 65, 98);
  const elevatedResp = deriveRespirationFromTelemetry(22, 112, 92);
  assert.ok(elevatedResp > calmResp);
});

test('mergeLiveSampleIntoTodayMetric updates SpO2, HR, stress, and respiration cleanly', () => {
  const [day1] = generateDailyHistorySinceStart({
    startDateIso: '2026-11-28',
    endDateIso: '2026-11-28',
  });
  const liveSample: SensorSample = {
    timestamp: Date.now(),
    ax: 0,
    ay: 0,
    az: 1,
    magG: 1,
    bpm: 94,
    spo2: 97,
    hrvMs: 32,
    batteryPct: 86,
    sosPressed: false,
    cancelPressed: false,
    wearingDetected: true,
    sim800lOnline: true,
    gsmRssi: -68,
    cellTowerId: 412,
  };
  const updated = mergeLiveSampleIntoTodayMetric(day1, liveSample);
  assert.equal(updated.spo2AvgPct, 97);
  assert.equal(updated.hasLiveReading, true);
  assert.ok(updated.heartRateMaxBpm >= 94);
  assert.ok(updated.stressLevel >= 20);
});

test('computeStressBreakdown produces 100%-normalized pie slices for zones and drivers', () => {
  const [day] = generateDailyHistorySinceStart({
    startDateIso: '2026-11-28',
    endDateIso: '2026-11-28',
  });
  const breakdown = computeStressBreakdown(day);
  const zoneTotal = breakdown.zones.reduce((sum, s) => sum + s.pct, 0);
  const driverTotal = breakdown.drivers.reduce((sum, s) => sum + s.pct, 0);
  assert.equal(zoneTotal, 100);
  assert.equal(driverTotal, 100);
  assert.equal(breakdown.zones.length, 4);
  assert.equal(breakdown.drivers.length, 4);
});

test('computeBodyBatteryBreakdown produces 100%-normalized pie slices and 24h curve', () => {
  const [day] = generateDailyHistorySinceStart({
    startDateIso: '2026-11-28',
    endDateIso: '2026-11-28',
  });
  const breakdown = computeBodyBatteryBreakdown(day);
  const balanceTotal = breakdown.balanceSlices.reduce((sum, s) => sum + s.pct, 0);
  const drainTotal = breakdown.drainSources.reduce((sum, s) => sum + s.pct, 0);
  assert.equal(balanceTotal, 100);
  assert.equal(drainTotal, 100);
  assert.equal(breakdown.hourlyCurve.length, 6);
  assert.deepEqual(
    breakdown.hourlyCurve.map((p) => p.label),
    ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00']
  );
  assert.ok(breakdown.peakMorningPct >= breakdown.reserveNowPct);
});

test('computeSleepBreakdown produces 100%-normalized sleep stages and quality factors', () => {
  const [day] = generateDailyHistorySinceStart({
    startDateIso: '2026-11-28',
    endDateIso: '2026-11-28',
  });
  const breakdown = computeSleepBreakdown(day);
  const stagesTotal = breakdown.stages.reduce((sum, s) => sum + s.pct, 0);
  const factorsTotal = breakdown.qualityFactors.reduce((sum, s) => sum + s.pct, 0);
  assert.equal(stagesTotal, 100);
  assert.equal(factorsTotal, 100);
  assert.equal(breakdown.stages.length, 4);
  assert.equal(breakdown.qualityFactors.length, 4);
  assert.equal(breakdown.overnightCycles.length, 6);
});

test('computeHeartRateAnalytics, computeSpo2Analytics, and computeMotionAnalytics normalize slices to 100%', () => {
  const days = generateDailyHistorySinceStart({
    startDateIso: '2026-11-15',
    endDateIso: '2026-11-28',
  });
  const hr = computeHeartRateAnalytics(days, []);
  const spo2 = computeSpo2Analytics(days, []);
  const motion = computeMotionAnalytics(days, []);

  assert.equal(hr.zoneSlices.reduce((s, i) => s + i.pct, 0), 100);
  assert.equal(spo2.distributionSlices.reduce((s, i) => s + i.pct, 0), 100);
  assert.equal(motion.activitySlices.reduce((s, i) => s + i.pct, 0), 100);
  assert.equal(hr.dailySeries.length, 14);
  assert.equal(spo2.dailySeries.length, 14);
  assert.equal(motion.dailySteps.length, 14);

  const resp = computeRespirationAnalytics(days);
  assert.equal(resp.zoneSlices.reduce((s, i) => s + i.pct, 0), 100);
  assert.equal(resp.dailySeries.length, 14);
});

test('buildFallbackCaregiverBrief reflects safe zone status, metrics, and codeStatus without diagnoses', () => {
  const days = generateDailyHistorySinceStart({
    startDateIso: '2026-11-15',
    endDateIso: '2026-11-28',
  });
  const awayLocation = buildWearerLocationState({
    wearer: SAMPLE_WEARER,
    lat: 33.579,
    lng: -7.5898,
    locationLabel: 'Market District',
  });
  const brief = buildFallbackCaregiverBrief({
    wearerLabel: 'Wearer (TA-001)',
    days,
    location: awayLocation,
    codeStatus: 'DNR',
  });
  assert.ok(brief.headline.includes('away from Home Safe Zone'));
  assert.ok(brief.summary.includes('DNR'));
  assert.ok(brief.recommendations.length >= 2);
});


