import {assessClinicalSeverity} from './directivePolicy.ts';
import type {
  AlertType,
  CodeStatus,
  Incident,
  ThresholdConfig,
  TriageLabel,
  WearerProfile,
} from './types.ts';

export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: PushSubscriptionKeys;
  createdAt: string;
}

export interface HighPriorityPushPayload {
  incidentId: string;
  tag: string;
  title: string;
  body: string;
  alertType: AlertType;
  codeStatus: CodeStatus;
  triageLabel?: TriageLabel;
  url: string;
  timestamp: string;
  requireInteraction: boolean;
}

export function isHighPriorityIncident(params: {
  incident: Pick<
    Incident,
    | 'alertType'
    | 'triageLabel'
    | 'status'
    | 'bpmAtAlert'
    | 'spo2AtAlert'
    | 'peakImpactG'
    | 'bpmWindow10m'
    | 'agentActions'
  >;
  thresholds: ThresholdConfig;
}): boolean {
  const {incident, thresholds} = params;

  const dispatchedEmsOrContacts = Boolean(
    incident.agentActions?.some(
      (action) =>
        action.status === 'executed' &&
        (action.toolName === 'dispatch_emergency_services' ||
          action.toolName === 'notify_emergency_contacts')
    )
  );

  if (incident.triageLabel === 'likely_false_alarm') {
    return dispatchedEmsOrContacts || incident.status === 'escalated';
  }

  if (incident.triageLabel === 'urgent' || dispatchedEmsOrContacts) {
    return true;
  }

  if (incident.status === 'escalated') {
    return true;
  }

  const assessment = assessClinicalSeverity({
    alertType: incident.alertType,
    bpmAtAlert: incident.bpmAtAlert,
    spo2AtAlert: incident.spo2AtAlert,
    peakImpactG: incident.peakImpactG,
    bpmWindow10m: incident.bpmWindow10m,
    thresholds,
  });

  return assessment.severity === 'critical';
}

function formatAlertKindLabel(alertType: AlertType): string {
  switch (alertType) {
    case 'SOS':
      return 'SOS Emergency';
    case 'FALL':
      return 'Fall Detected';
    case 'HR_HIGH':
      return 'High Heart Rate';
    case 'HR_LOW':
      return 'Low Heart Rate';
    case 'HR_IRREGULAR':
      return 'Irregular Pulse';
    default:
      return alertType;
  }
}

function formatCodeStatusTag(codeStatus: CodeStatus): string {
  if (codeStatus === 'DNR') return 'DNR Active';
  if (codeStatus === 'COMFORT_CARE') return 'Comfort Care';
  return 'Full Code';
}

export function buildHighPriorityPushPayload(params: {
  incident: Pick<
    Incident,
    | 'id'
    | 'alertType'
    | 'triageLabel'
    | 'bpmAtAlert'
    | 'spo2AtAlert'
    | 'peakImpactG'
    | 'wearerPseudonym'
    | 'codeStatusAtAlert'
    | 'criticalDecisionSummary'
    | 'reportedAt'
  >;
  wearer: Pick<WearerProfile, 'pseudonymId' | 'codeStatus'>;
}): HighPriorityPushPayload {
  const {incident, wearer} = params;
  const codeStatus = incident.codeStatusAtAlert ?? wearer.codeStatus;
  const ref = incident.wearerPseudonym || wearer.pseudonymId || 'TA-001';
  const alertLabel = formatAlertKindLabel(incident.alertType);
  const directiveLabel = formatCodeStatusTag(codeStatus);

  const title = `TapAid Urgent: ${alertLabel} (${directiveLabel})`;

  const summary = incident.criticalDecisionSummary?.trim();
  const vitalsPart = `${incident.bpmAtAlert} BPM · ${incident.peakImpactG.toFixed(1)} g`;
  const rawBody = summary
    ? `${ref} · ${summary}`
    : `${ref} · ${vitalsPart} · AI Agent opened ${incident.id}.`;
  const body = rawBody.length > 180 ? `${rawBody.slice(0, 177)}...` : rawBody;

  return {
    incidentId: incident.id,
    tag: `incident-${incident.id}`,
    title,
    body,
    alertType: incident.alertType,
    codeStatus,
    triageLabel: incident.triageLabel,
    url: `/?tab=incidents&incidentId=${encodeURIComponent(incident.id)}`,
    timestamp: incident.reportedAt || new Date().toISOString(),
    requireInteraction: true,
  };
}

export function validatePushSubscription(input: unknown):
  | {
      valid: true;
      subscription: PushSubscriptionRecord;
    }
  | {
      valid: false;
      error: string;
    } {
  if (!input || typeof input !== 'object') {
    return {valid: false, error: 'Missing push subscription payload.'};
  }

  const candidate = input as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: {p256dh?: unknown; auth?: unknown};
  };

  if (typeof candidate.endpoint !== 'string' || !candidate.endpoint.trim()) {
    return {valid: false, error: 'Invalid push subscription endpoint.'};
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate.endpoint.trim());
  } catch {
    return {valid: false, error: 'Malformed push subscription endpoint URL.'};
  }

  const isLocalHttp =
    parsedUrl.protocol === 'http:' &&
    (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1');
  if (parsedUrl.protocol !== 'https:' && !isLocalHttp) {
    return {valid: false, error: 'Push subscription endpoint must use HTTPS.'};
  }

  const p256dh = candidate.keys?.p256dh;
  const auth = candidate.keys?.auth;
  if (
    typeof p256dh !== 'string' ||
    p256dh.trim().length < 16 ||
    typeof auth !== 'string' ||
    auth.trim().length < 8
  ) {
    return {valid: false, error: 'Push subscription encryption keys are missing or invalid.'};
  }

  return {
    valid: true,
    subscription: {
      endpoint: parsedUrl.toString(),
      expirationTime:
        typeof candidate.expirationTime === 'number' || candidate.expirationTime === null
          ? candidate.expirationTime
          : null,
      keys: {
        p256dh: p256dh.trim(),
        auth: auth.trim(),
      },
      createdAt: new Date().toISOString(),
    },
  };
}

export function parseNotificationLaunchTarget(search: string): {
  tab: 'bracelet' | 'incidents' | 'contacts' | null;
  incidentId: string | null;
} {
  if (!search) {
    return {tab: null, incidentId: null};
  }
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const rawTab = params.get('tab');
  const rawIncidentId = params.get('incidentId')?.trim() || null;

  const tab =
    rawTab === 'incidents' || rawTab === 'bracelet' || rawTab === 'contacts'
      ? rawTab
      : rawIncidentId
        ? 'incidents'
        : null;

  return {
    tab,
    incidentId: rawIncidentId,
  };
}
