import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_THRESHOLDS} from './detection.ts';
import {
  buildHighPriorityPushPayload,
  isHighPriorityIncident,
  parseNotificationLaunchTarget,
  validatePushSubscription,
} from './pushPolicy.ts';

test('isHighPriorityIncident marks AI urgent triage and SOS/FALL critical events as high priority', () => {
  assert.equal(
    isHighPriorityIncident({
      incident: {
        alertType: 'HR_HIGH',
        triageLabel: 'urgent',
        status: 'open',
        bpmAtAlert: 132,
        spo2AtAlert: 95,
        peakImpactG: 1.0,
        bpmWindow10m: [80, 132],
        agentActions: [],
      },
      thresholds: DEFAULT_THRESHOLDS,
    }),
    true
  );

  assert.equal(
    isHighPriorityIncident({
      incident: {
        alertType: 'SOS',
        status: 'open',
        bpmAtAlert: 84,
        spo2AtAlert: 98,
        peakImpactG: 1.0,
        bpmWindow10m: [84],
        agentActions: [],
      },
      thresholds: DEFAULT_THRESHOLDS,
    }),
    true
  );
});

test('isHighPriorityIncident suppresses non-urgent likely_false_alarm incidents without dispatch', () => {
  assert.equal(
    isHighPriorityIncident({
      incident: {
        alertType: 'HR_IRREGULAR',
        triageLabel: 'likely_false_alarm',
        status: 'open',
        bpmAtAlert: 92,
        spo2AtAlert: 98,
        peakImpactG: 1.1,
        bpmWindow10m: [90, 92],
        agentActions: [
          {
            id: 'act-1',
            timestamp: '2026-01-01T00:00:00Z',
            toolName: 'analyze_vitals_and_motion',
            status: 'executed',
            codeStatusApplied: 'FULL_CODE',
            targetLabel: 'Telemetry',
            targetChannel: 'internal',
            directiveSummary: 'MODERATE',
            payloadPreview: 'Stable',
          },
        ],
      },
      thresholds: DEFAULT_THRESHOLDS,
    }),
    false
  );
});

test('buildHighPriorityPushPayload includes DNR directive, deduplication tag, and deep-link URL without raw PII', () => {
  const payload = buildHighPriorityPushPayload({
    incident: {
      id: 'INC-2026-0007',
      alertType: 'FALL',
      triageLabel: 'urgent',
      bpmAtAlert: 118,
      spo2AtAlert: 91,
      peakImpactG: 3.4,
      wearerPseudonym: 'TA-009',
      codeStatusAtAlert: 'DNR',
      criticalDecisionSummary:
        'Notified emergency contacts and dispatched EMS with strict DNR no-CPR directive.',
      reportedAt: '2026-06-01T10:00:00.000Z',
    },
    wearer: {
      pseudonymId: 'TA-009',
      codeStatus: 'DNR',
    },
  });

  assert.equal(payload.tag, 'incident-INC-2026-0007');
  assert.equal(payload.url, '/?tab=incidents&incidentId=INC-2026-0007');
  assert.match(payload.title, /Fall Detected/);
  assert.match(payload.title, /DNR Active/);
  assert.match(payload.body, /TA-009/);
  assert.equal(payload.requireInteraction, true);
});

test('validatePushSubscription accepts HTTPS/localhost Web Push endpoints and rejects invalid payloads', () => {
  const good = validatePushSubscription({
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
    expirationTime: null,
    keys: {
      p256dh: 'BOr2xExamplePublicKeyString123456',
      auth: 'AuthSecret123',
    },
  });
  assert.equal(good.valid, true);

  const badProto = validatePushSubscription({
    endpoint: 'http://evil.example.com/push',
    keys: {p256dh: 'BOr2xExamplePublicKeyString123456', auth: 'AuthSecret123'},
  });
  assert.equal(badProto.valid, false);

  const missingKeys = validatePushSubscription({
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
    keys: {p256dh: 'short', auth: ''},
  });
  assert.equal(missingKeys.valid, false);
});

test('parseNotificationLaunchTarget extracts incidents tab and incidentId from deep-link query', () => {
  assert.deepEqual(parseNotificationLaunchTarget('?tab=incidents&incidentId=INC-2026-0012'), {
    tab: 'incidents',
    incidentId: 'INC-2026-0012',
  });
  assert.deepEqual(parseNotificationLaunchTarget('?incidentId=INC-2026-0003'), {
    tab: 'incidents',
    incidentId: 'INC-2026-0003',
  });
  assert.deepEqual(parseNotificationLaunchTarget(''), {
    tab: null,
    incidentId: null,
  });
});
