import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_THRESHOLDS} from './detection.ts';
import {
  assessClinicalSeverity,
  enforceCodeStatusOnEmsDispatch,
  formatCodeStatusDirective,
  resolveEmergencyDialTargets,
  selectContactsForDispatch,
} from './directivePolicy.ts';
import type {EmergencyContact} from './types.ts';

test('DNR enforcement blocks CPR/intubation language and preserves injury care order', () => {
  const result = enforceCodeStatusOnEmsDispatch({
    codeStatus: 'DNR',
    requestedOrder: 'Patient fell; perform CPR if unresponsive and transport',
    medicalDirectiveNote: 'Signed living will at home',
  });

  assert.equal(result.resuscitationAuthorized, false);
  assert.match(result.safeDirectiveOrder, /\[DNR ACTIVE — NO CPR \/ NO INTUBATION/);
  assert.doesNotMatch(result.safeDirectiveOrder, /\bperform CPR\b/i);
  assert.match(result.safeDirectiveOrder, /Signed living will at home/);
});

test('FULL_CODE authorizes resuscitation and formats Full Code directive', () => {
  const result = enforceCodeStatusOnEmsDispatch({
    codeStatus: 'FULL_CODE',
    requestedOrder: 'Urgent cardiac telemetry response required',
  });

  assert.equal(result.resuscitationAuthorized, true);
  assert.match(result.safeDirectiveOrder, /\[FULL CODE — RESUSCITATION AUTHORIZED\]/);
  assert.match(formatCodeStatusDirective('FULL_CODE'), /FULL CODE/);
});

test('assessClinicalSeverity marks SOS, severe fall, or hypoxia as critical', () => {
  const criticalFall = assessClinicalSeverity({
    alertType: 'FALL',
    bpmAtAlert: 112,
    spo2AtAlert: 88,
    peakImpactG: 3.4,
    bpmWindow10m: [72, 76, 112],
    thresholds: DEFAULT_THRESHOLDS,
  });

  assert.equal(criticalFall.severity, 'critical');
  assert.equal(criticalFall.maxBpm10m, 112);
  assert.equal(criticalFall.minBpm10m, 72);
  assert.ok(criticalFall.reasons.some((r) => r.includes('Low SpO2')));
  assert.ok(criticalFall.reasons.some((r) => r.includes('High-impact motion')));
});

test('resolveEmergencyDialTargets parses configured numbers and hospital phone without duplicates', () => {
  const targets = resolveEmergencyDialTargets({
    emergencyNumbers: '112, 15 · +33 1 40 00 00 00',
    nearestHospitalPhone: '+33140000000',
    nearestHospitalName: 'City General',
  });

  assert.equal(targets.length, 3);
  assert.equal(targets[0].tel, '112');
  assert.equal(targets[1].tel, '15');
  assert.equal(targets[2].tel, '+33140000000');

  assert.deepEqual(resolveEmergencyDialTargets({emergencyNumbers: ''}), []);
});

test('selectContactsForDispatch sorts by priority and skips blank phones', () => {
  const contacts: EmergencyContact[] = [
    {id: '2', priority: 2, name: 'Second', relation: 'Sibling', phone: '+15550002', channel: 'sms', livesAbroad: false},
    {id: '3', priority: 3, name: 'Blank', relation: 'Neighbor', phone: '  ', channel: 'sms', livesAbroad: false},
    {id: '1', priority: 1, name: 'First', relation: 'Spouse', phone: '+15550001', channel: 'sms_voice', livesAbroad: false},
  ];

  assert.deepEqual(
    selectContactsForDispatch(contacts, 'primary_only').map((c) => c.id),
    ['1']
  );
  assert.deepEqual(
    selectContactsForDispatch(contacts, 'all').map((c) => c.id),
    ['1', '2']
  );
});
