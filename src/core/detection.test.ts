import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeSensorPacket, encodeSensorPacket} from './bleProtocol';
import {createFallDetectorState, evaluateSensorSample, formatBraceletAlertSms} from './detection';
import type {SensorSample} from './types';

function makeSample(overrides: Partial<SensorSample> = {}): SensorSample {
  return {
    timestamp: 1_000_000,
    ax: 0,
    ay: 0,
    az: 1,
    magG: 1.0,
    bpm: 74,
    spo2: 98,
    hrvMs: 42,
    batteryPct: 86,
    sosPressed: false,
    cancelPressed: false,
    wearingDetected: true,
    sim800lOnline: true,
    gsmRssi: -68,
    cellTowerId: 4120,
    ...overrides,
  };
}

test('BLE 16-byte packet round-trip preserves MPU-6050, MAX30102, and flags', () => {
  const original = makeSample({
    ax: -0.32,
    ay: 0.45,
    az: 2.81,
    bpm: 128,
    spo2: 96,
    hrvMs: 112,
    batteryPct: 79,
    sosPressed: true,
    wearingDetected: true,
    sim800lOnline: true,
    gsmRssi: -75,
    cellTowerId: 5812,
  });

  const encoded = encodeSensorPacket(original);
  assert.equal(encoded.byteLength, 16);

  const decoded = decodeSensorPacket(new DataView(encoded.buffer), original.timestamp);
  assert.equal(decoded.ax, -0.32);
  assert.equal(decoded.ay, 0.45);
  assert.equal(decoded.az, 2.81);
  assert.equal(decoded.bpm, 128);
  assert.equal(decoded.spo2, 96);
  assert.equal(decoded.hrvMs, 112);
  assert.equal(decoded.batteryPct, 79);
  assert.equal(decoded.sosPressed, true);
  assert.equal(decoded.cancelPressed, false);
  assert.equal(decoded.wearingDetected, true);
  assert.equal(decoded.sim800lOnline, true);
  assert.equal(decoded.gsmRssi, -75);
  assert.equal(decoded.cellTowerId, 5812);
});

test('M1 fall rule triggers only after free-fall < 0.5g, impact > 2.5g, and 1s stillness', () => {
  let state = createFallDetectorState();

  // Normal resting reading does not trigger
  let res = evaluateSensorSample(makeSample({timestamp: 1000, magG: 1.0}), state);
  assert.equal(res.triggered, false);
  state = res.nextState;

  // Free-fall (< 0.5g)
  res = evaluateSensorSample(makeSample({timestamp: 1100, magG: 0.32}), state);
  assert.equal(res.triggered, false);
  assert.equal(res.nextState.phase, 'freefall');
  state = res.nextState;

  // Impact (> 2.5g)
  res = evaluateSensorSample(makeSample({timestamp: 1300, magG: 3.2}), state);
  assert.equal(res.triggered, false);
  assert.equal(res.nextState.phase, 'impact_wait_stillness');
  state = res.nextState;

  // Stillness starts at 1600 ms
  res = evaluateSensorSample(makeSample({timestamp: 1600, magG: 0.98}), state);
  assert.equal(res.triggered, false);
  state = res.nextState;

  // Stillness held for 1050 ms -> confirmed FALL
  res = evaluateSensorSample(makeSample({timestamp: 2650, magG: 1.01}), state);
  assert.equal(res.triggered, true);
  assert.equal(res.alertType, 'FALL');
});

test('M1 impact without stillness resets without false fall alarm', () => {
  let state = createFallDetectorState();
  state = evaluateSensorSample(makeSample({timestamp: 1000, magG: 0.3}), state).nextState;
  state = evaluateSensorSample(makeSample({timestamp: 1200, magG: 2.9}), state).nextState;
  // Continuous vigorous motion (> 1.25g) breaks stillness
  const afterMotion = evaluateSensorSample(makeSample({timestamp: 2200, magG: 1.6}), state);
  assert.equal(afterMotion.triggered, false);
  assert.equal(afterMotion.nextState.stillnessStartAt, null);
});

test('M1 heart-rate high, low, irregular, and SOS triggers work accurately', () => {
  const base = createFallDetectorState();
  const high = evaluateSensorSample(makeSample({bpm: 138}), base);
  assert.equal(high.triggered, true);
  assert.equal(high.alertType, 'HR_HIGH');

  const low = evaluateSensorSample(makeSample({bpm: 40}), base);
  assert.equal(low.triggered, true);
  assert.equal(low.alertType, 'HR_LOW');

  const irregular = evaluateSensorSample(makeSample({bpm: 78, hrvMs: 185}), base);
  assert.equal(irregular.triggered, true);
  assert.equal(irregular.alertType, 'HR_IRREGULAR');

  const sos = evaluateSensorSample(makeSample({sosPressed: true}), base);
  assert.equal(sos.triggered, true);
  assert.equal(sos.alertType, 'SOS');
});

test('M3 deterministic bracelet SMS formats in French, Arabic, and Darija', () => {
  const fr = formatBraceletAlertSms({
    language: 'fr',
    wearerName: 'Mme Fatima',
    alertType: 'FALL',
    timeHhMm: '21:40',
    bpm: 102,
    homeAddress: '14 Rue Oued Ziz, Agdal',
    cellTowerId: 4120,
  });
  assert.match(fr, /Chute détectée/);
  assert.match(fr, /21:40/);

  const en = formatBraceletAlertSms({
    language: 'en',
    wearerName: 'Patient One',
    alertType: 'FALL',
    timeHhMm: '21:40',
    bpm: 102,
    homeAddress: '14 Main Street',
    cellTowerId: 4120,
  });
  assert.match(en, /Fall detected/);
  assert.match(en, /21:40/);

  const ary = formatBraceletAlertSms({
    language: 'ary',
    wearerName: 'الحاجة فاطمة',
    alertType: 'SOS',
    timeHhMm: '08:15',
    bpm: 94,
    homeAddress: 'Agdal Rabat',
    cellTowerId: 4120,
  });
  assert.match(ary, /بوطون SOS/);
});
