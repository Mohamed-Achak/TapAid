import test from 'node:test';
import assert from 'node:assert/strict';
import {runDraftChecker} from './draftChecker';
import {canNotificationGatewaySend, OfflineEventBuffer, shouldEscalateIncident} from './incidentState';
import type {ApprovalDraft, Incident} from './types';

function makeDraft(overrides: Partial<ApprovalDraft> = {}): ApprovalDraft {
  const now = Date.now();
  return {
    id: 'draft-1',
    incidentId: 'inc-1',
    tenantId: 'tenant-direct',
    channel: 'sms',
    recipientLabel: 'Contact 1',
    recipientContactId: 'c-1',
    language: 'fr',
    draftText: 'Suivi alerte TapAid 21:40 pour {{WEARER_REF}} (Agdal). Pouls 98 BPM.',
    renderedPreview: 'Suivi alerte TapAid 21:40 pour Mme Fatima (Agdal). Pouls 98 BPM.',
    checkerResult: runDraftChecker({
      draftText: 'Suivi alerte TapAid 21:40 pour {{WEARER_REF}} (Agdal). Pouls 98 BPM.',
      expectedLanguage: 'fr',
      locationKeyword: 'Agdal',
    }),
    verdict: 'approved',
    createdAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 14 * 60_000).toISOString(),
    approverId: 'op-1',
    approverName: 'Salma (Duty Operator)',
    approverRole: 'duty_operator',
    ...overrides,
  };
}

test('Notification Gateway blocks unapproved, expired, or cross-tenant drafts', () => {
  const approved = makeDraft();
  assert.equal(canNotificationGatewaySend(approved, 'tenant-direct').allowed, true);

  const pending = makeDraft({verdict: 'pending', approverId: undefined});
  assert.equal(canNotificationGatewaySend(pending, 'tenant-direct').allowed, false);

  const crossTenant = makeDraft({tenantId: 'tenant-other'});
  assert.equal(canNotificationGatewaySend(crossTenant, 'tenant-direct').allowed, false);

  const expired = makeDraft({expiresAt: new Date(Date.now() - 1000).toISOString()});
  assert.equal(canNotificationGatewaySend(expired, 'tenant-direct').allowed, false);
});

test('Incident Manager triggers 5-min escalation only when status is open and deadline passed', () => {
  const now = Date.now();
  const baseIncident: Incident = {
    id: 'inc-1',
    tenantId: 'tenant-direct',
    tenantName: 'TapAid Direct',
    wearerId: 'w-1',
    wearerPseudonym: 'TA-042',
    wearerName: 'Mme Fatima',
    alertType: 'FALL',
    status: 'open',
    triggeredAt: new Date(now - 310_000).toISOString(),
    reportedAt: new Date(now - 305_000).toISOString(),
    ackDeadlineAt: new Date(now - 5_000).toISOString(),
    bpmAtAlert: 102,
    spo2AtAlert: 97,
    peakImpactG: 3.1,
    batteryPct: 84,
    cellTowerId: 4120,
    locationLabel: '14 Rue Oued Ziz, Agdal, Rabat',
    bpmWindow10m: [72, 74, 75, 102],
    deviceSmsSentCount: 3,
    deviceSmsPreview: 'Alerte TapAid...',
    drafts: [],
    timeline: [],
  };

  assert.equal(shouldEscalateIncident(baseIncident, now), true);
  assert.equal(shouldEscalateIncident({...baseIncident, status: 'acknowledged'}, now), false);
});

test('OfflineEventBuffer enforces 200-event FIFO flash cap', () => {
  const buf = new OfflineEventBuffer();
  for (let i = 1; i <= 205; i++) {
    buf.enqueue({
      id: `evt-${i}`,
      queuedAt: new Date().toISOString(),
      kind: 'status_15m',
      payload: {seq: i},
    });
  }
  assert.equal(buf.size(), 200);
  assert.equal((buf.peekAll()[0].payload as {seq: number}).seq, 6);
  assert.equal((buf.peekAll()[199].payload as {seq: number}).seq, 205);
});
