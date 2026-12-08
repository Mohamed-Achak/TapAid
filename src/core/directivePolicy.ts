import type {
  AlertType,
  CodeStatus,
  EmergencyContact,
  ThresholdConfig,
} from './types.ts';

export interface ClinicalSeverityAssessment {
  severity: 'critical' | 'elevated' | 'moderate';
  reasons: string[];
  avgBpm10m: number;
  maxBpm10m: number;
  minBpm10m: number;
}

export interface DialTarget {
  label: string;
  tel: string;
}

export function formatCodeStatusDirective(codeStatus: CodeStatus): string {
  if (codeStatus === 'DNR') {
    return 'DNR ACTIVE (Do Not Resuscitate) — Notify emergency contacts immediately; alert EMS/hospital with explicit NO CPR / NO INTUBATION directive for trauma, pain, or comfort stabilization only.';
  }
  if (codeStatus === 'COMFORT_CARE') {
    return 'COMFORT CARE ONLY — Prioritize family/caregiver notification and palliative comfort support; pass comfort-only directive on any medical dispatch.';
  }
  return 'FULL CODE — Immediate emergency dispatch, full resuscitation authorized, and simultaneous alert to Priority 1–3 emergency contacts.';
}

export function assessClinicalSeverity(params: {
  alertType: AlertType;
  bpmAtAlert: number;
  spo2AtAlert: number;
  peakImpactG: number;
  bpmWindow10m: number[];
  thresholds: ThresholdConfig;
}): ClinicalSeverityAssessment {
  const validBpms = params.bpmWindow10m.filter((b) => Number.isFinite(b) && b > 0);
  const avgBpm10m =
    validBpms.length > 0
      ? Math.round(validBpms.reduce((sum, v) => sum + v, 0) / validBpms.length)
      : params.bpmAtAlert;
  const maxBpm10m = validBpms.length > 0 ? Math.max(...validBpms) : params.bpmAtAlert;
  const minBpm10m = validBpms.length > 0 ? Math.min(...validBpms) : params.bpmAtAlert;

  const reasons: string[] = [];
  let severity: ClinicalSeverityAssessment['severity'] = 'moderate';

  if (params.alertType === 'SOS') {
    reasons.push('Wearer triggered manual SOS button');
    severity = 'critical';
  }
  if (params.alertType === 'FALL' || params.peakImpactG >= params.thresholds.impactMinG) {
    reasons.push(`High-impact motion detected (${params.peakImpactG.toFixed(2)} g)`);
    severity = 'critical';
  }
  if (params.spo2AtAlert > 0 && params.spo2AtAlert < 90) {
    reasons.push(`Low SpO2 (${params.spo2AtAlert}%)`);
    severity = 'critical';
  }
  if (params.bpmAtAlert > 0 && params.bpmAtAlert >= params.thresholds.hrHighBpm + 20) {
    reasons.push(`Severe tachycardia (${params.bpmAtAlert} BPM)`);
    severity = 'critical';
  } else if (params.bpmAtAlert > params.thresholds.hrHighBpm) {
    reasons.push(`Elevated heart rate (${params.bpmAtAlert} BPM > ${params.thresholds.hrHighBpm})`);
    if (severity === 'moderate') severity = 'elevated';
  }

  if (params.bpmAtAlert > 0 && params.bpmAtAlert <= Math.max(30, params.thresholds.hrLowBpm - 8)) {
    reasons.push(`Severe bradycardia (${params.bpmAtAlert} BPM)`);
    severity = 'critical';
  } else if (params.bpmAtAlert > 0 && params.bpmAtAlert < params.thresholds.hrLowBpm) {
    reasons.push(`Low heart rate (${params.bpmAtAlert} BPM < ${params.thresholds.hrLowBpm})`);
    if (severity === 'moderate') severity = 'elevated';
  }

  if (params.alertType === 'HR_IRREGULAR') {
    reasons.push('Irregular pulse interval variability exceeded threshold');
    if (severity === 'moderate') severity = 'elevated';
  }

  if (reasons.length === 0) {
    reasons.push(`Alert ${params.alertType} triggered`);
  }

  return {
    severity,
    reasons,
    avgBpm10m,
    maxBpm10m,
    minBpm10m,
  };
}

export function resolveEmergencyDialTargets(params: {
  emergencyNumbers: string;
  nearestHospitalPhone?: string;
  nearestHospitalName?: string;
}): DialTarget[] {
  const targets: DialTarget[] = [];
  const seen = new Set<string>();

  if (params.emergencyNumbers.trim()) {
    const parts = params.emergencyNumbers
      .split(/[·,|/]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const part of parts) {
      const tel = part.replace(/[^\d+]/g, '');
      if (tel && !seen.has(tel)) {
        seen.add(tel);
        targets.push({label: part, tel});
      }
    }
  }

  if (params.nearestHospitalPhone?.trim()) {
    const tel = params.nearestHospitalPhone.trim().replace(/[^\d+]/g, '');
    if (tel && !seen.has(tel)) {
      seen.add(tel);
      targets.push({
        label: params.nearestHospitalName?.trim()
          ? `${params.nearestHospitalName.trim()} (${params.nearestHospitalPhone.trim()})`
          : params.nearestHospitalPhone.trim(),
        tel,
      });
    }
  }

  return targets;
}

export function enforceCodeStatusOnEmsDispatch(params: {
  codeStatus: CodeStatus;
  requestedOrder: string;
  medicalDirectiveNote?: string;
}): {
  safeDirectiveOrder: string;
  resuscitationAuthorized: boolean;
} {
  const cleanedOrder = params.requestedOrder.trim() || 'Emergency medical response requested';
  const noteSuffix = params.medicalDirectiveNote?.trim()
    ? ` | Directive Note: ${params.medicalDirectiveNote.trim()}`
    : '';

  if (params.codeStatus === 'DNR') {
    const sanitized = cleanedOrder
      .replace(/\b(full resuscitation|perform cpr|start cpr|intubate)\b/gi, 'provide comfort & stabilization only');
    return {
      resuscitationAuthorized: false,
      safeDirectiveOrder: `[DNR ACTIVE — NO CPR / NO INTUBATION; COMFORT & INJURY STABILIZATION ONLY] ${sanitized}${noteSuffix}`,
    };
  }

  if (params.codeStatus === 'COMFORT_CARE') {
    const sanitized = cleanedOrder
      .replace(/\b(full resuscitation|perform cpr|start cpr|intubate)\b/gi, 'palliative comfort care only');
    return {
      resuscitationAuthorized: false,
      safeDirectiveOrder: `[COMFORT CARE DIRECTIVE — PALLIATIVE RELIEF ONLY] ${sanitized}${noteSuffix}`,
    };
  }

  return {
    resuscitationAuthorized: true,
    safeDirectiveOrder: `[FULL CODE — RESUSCITATION AUTHORIZED] ${cleanedOrder}${noteSuffix}`,
  };
}

export function selectContactsForDispatch(
  contacts: EmergencyContact[],
  scope: 'primary_only' | 'all'
): EmergencyContact[] {
  const valid = contacts
    .filter((c) => Boolean(c.phone.trim()))
    .sort((a, b) => a.priority - b.priority);
  if (scope === 'primary_only') {
    return valid.slice(0, 1);
  }
  return valid;
}
