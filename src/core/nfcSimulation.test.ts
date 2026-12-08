import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_THRESHOLDS} from './detection.ts';
import {
  buildNativeNfcDeepLink,
  buildNfcTagUrl,
  createSimulatedEmergencySample,
  EMERGENCY_CHECK_WINDOW_SECONDS,
  parseNfcLaunchTrigger,
} from './nfcSimulation.ts';

test('buildNfcTagUrl and buildNativeNfcDeepLink produce clean NFC trigger URLs', () => {
  assert.equal(
    buildNfcTagUrl('https://tapaid.example.com/', 'emergency'),
    'https://tapaid.example.com/?nfc=emergency'
  );
  assert.equal(
    buildNfcTagUrl('https://tapaid.example.com', 'dashboard'),
    'https://tapaid.example.com/'
  );
  assert.equal(buildNativeNfcDeepLink('emergency'), 'tapaid://emergency');
  assert.equal(buildNativeNfcDeepLink('fall'), 'tapaid://fall');
});

test('parseNfcLaunchTrigger activates 30s emergency window on web queries and native tapaid:// deep links', () => {
  assert.equal(EMERGENCY_CHECK_WINDOW_SECONDS, 30);

  const sosTrigger = parseNfcLaunchTrigger('?nfc=emergency');
  assert.equal(sosTrigger?.triggered, true);
  assert.equal(sosTrigger?.alertType, 'SOS');
  assert.equal(sosTrigger?.source, 'nfc_tag');

  const nativeSos = parseNfcLaunchTrigger('tapaid://emergency');
  assert.equal(nativeSos?.triggered, true);
  assert.equal(nativeSos?.alertType, 'SOS');

  const nativeFall = parseNfcLaunchTrigger('tapaid://fall');
  assert.equal(nativeFall?.triggered, true);
  assert.equal(nativeFall?.alertType, 'FALL');

  const fullUrlHr = parseNfcLaunchTrigger('https://tapaid.example.com/?nfc=hr');
  assert.equal(fullUrlHr?.triggered, true);
  assert.equal(fullUrlHr?.alertType, 'HR_HIGH');

  assert.equal(parseNfcLaunchTrigger('tapaid://dashboard'), null);
  assert.equal(parseNfcLaunchTrigger('?nfc=status'), null);
  assert.equal(parseNfcLaunchTrigger(''), null);
});

test('createSimulatedEmergencySample respects wearer thresholds for FALL, HR_HIGH, and SOS', () => {
  const fall = createSimulatedEmergencySample('FALL', DEFAULT_THRESHOLDS, 1000);
  assert.ok(fall.sample.magG >= DEFAULT_THRESHOLDS.impactMinG);
  assert.equal(fall.sample.timestamp, 1000);

  const hrHigh = createSimulatedEmergencySample('HR_HIGH', {...DEFAULT_THRESHOLDS, hrHighBpm: 130}, 2000);
  assert.ok(hrHigh.sample.bpm > 130);

  const sos = createSimulatedEmergencySample('SOS', DEFAULT_THRESHOLDS, 3000);
  assert.equal(sos.sample.sosPressed, true);
});
