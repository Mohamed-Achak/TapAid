export type WearerLanguage = 'en' | 'ar' | 'fr' | 'ary';

export type AlertType = 'FALL' | 'HR_HIGH' | 'HR_LOW' | 'HR_IRREGULAR' | 'SOS';

export type TriageLabel = 'urgent' | 'needs_check' | 'likely_false_alarm';

export type IncidentStatus =
  | 'open'
  | 'acknowledged'
  | 'escalated'
  | 'resolved'
  | 'cancelled_on_device';

export type ApprovalVerdict = 'pending' | 'approved' | 'edited' | 'rejected' | 'expired';

export type UserRole = 'duty_operator' | 'partner_caregiver' | 'family_contact';

export type CodeStatus = 'FULL_CODE' | 'DNR' | 'COMFORT_CARE';

export interface AgentAutonomyConfig {
  autoTriageOnAlert: boolean;
  autoDispatchContacts: boolean;
  autoDispatchEmergencyServices: boolean;
}

export interface AgentActionRecord {
  id: string;
  timestamp: string;
  toolName:
    | 'get_patient_directives'
    | 'analyze_vitals_and_motion'
    | 'dispatch_emergency_services'
    | 'notify_emergency_contacts'
    | 'send_bracelet_command';
  status: 'executed' | 'blocked' | 'not_configured';
  codeStatusApplied: CodeStatus;
  targetLabel: string;
  targetChannel: 'ems_voice' | 'sms_voice' | 'sms' | 'ble_device' | 'internal';
  directiveSummary: string;
  payloadPreview: string;
}

export interface SensorSample {
  timestamp: number;
  ax: number; // g
  ay: number; // g
  az: number; // g
  magG: number; // sqrt(ax^2 + ay^2 + az^2)
  bpm: number;
  spo2: number;
  hrvMs: number;
  batteryPct: number;
  sosPressed: boolean;
  cancelPressed: boolean;
  wearingDetected: boolean;
  sim800lOnline: boolean;
  gsmRssi: number; // dBm
  cellTowerId: number;
}

export interface ThresholdConfig {
  freeFallMaxG: number; // default 0.5
  impactMinG: number; // default 2.5
  stillnessDurationMs: number; // default 1000
  hrHighBpm: number; // default 120
  hrLowBpm: number; // default 45
  hrIrregularHrvMs: number; // default 160
}

export interface EmergencyContact {
  id: string;
  priority: 1 | 2 | 3;
  name: string;
  relation: string;
  phone: string;
  channel: 'sms_voice' | 'sms' | 'whatsapp';
  livesAbroad: boolean;
}

export interface WearerProfile {
  id: string;
  pseudonymId: string; // e.g. TA-001 (only this goes to AI)
  tenantId: string;
  tenantName: string;
  tenantType: 'b2c' | 'b2b';
  setupCompleted: boolean;
  fullName: string;
  ageBand: string;
  sex: 'F' | 'M';
  heartPatientFlag: boolean;
  homeAddress: string;
  city: string;
  language: WearerLanguage;
  deviceId: string;
  configVersion: number;
  thresholds: ThresholdConfig;
  contacts: EmergencyContact[];
  nearestHospitalName: string;
  nearestHospitalDistance: string;
  nearestHospitalPhone: string;
  emergencyNumbers: string;
  operatorName: string;
  caregiverName: string;
  codeStatus: CodeStatus;
  bloodType?: string;
  allergies?: string;
  medications?: string;
  primaryPhysician?: string;
  medicalConditions: string;
  medicalDirectiveNote: string;
  agentAutonomy: AgentAutonomyConfig;
  braceletStartedAt?: string; // YYYY-MM-DD activation date
  homeLat?: number;
  homeLng?: number;
  safeZoneRadiusMeters?: number;
  familySharingConsent?: FamilySharingConsent;
  consentSigned: boolean;
  consentSignedAt: string;
  consentSigners: string[];
}

export interface FamilySharingConsent {
  accepted: boolean;
  acceptedAt: string;
  caregiverLabel: string;
  shareLocation: boolean;
  shareHealthMetrics: boolean;
  noticeAcknowledged: boolean;
}

export interface WearerLocationState {
  lat: number;
  lng: number;
  accuracyMeters: number;
  updatedAt: string;
  locationLabel: string;
  signalSource: 'gps_cell' | 'ble_companion' | 'browser_gps' | 'home_geofence';
  movingState: 'resting' | 'walking' | 'away_from_home';
  distanceFromHomeMeters: number;
  insideSafeZone: boolean;
}

export interface DailyHealthMetric {
  date: string; // YYYY-MM-DD
  dayNumber: number; // 1..N since braceletStartedAt
  heartRateAvgBpm: number;
  heartRateRestingBpm: number;
  heartRateMinBpm: number;
  heartRateMaxBpm: number;
  spo2AvgPct: number;
  stressLevel: number; // 0-100
  bodyBattery: number; // 0-100
  sleepScore: number; // 0-100
  sleepHours: number;
  respirationBpm: number; // breaths per minute
  steps: number;
  status: 'Optimal' | 'Moderate' | 'Watch';
  hasLiveReading?: boolean;
}

export interface TimelineEntry {
  id: string;
  timestamp: string;
  actor: 'bracelet' | 'system' | 'ai_agent' | 'human';
  actorLabel: string;
  message: string;
  tag?: 'AI' | 'DEVICE' | 'ESCALATION' | 'ACK' | 'GATE';
}

export interface DraftCheckerRuleResult {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface DraftCheckerResult {
  passed: boolean;
  smsSegments: number;
  charCount: number;
  rules: DraftCheckerRuleResult[];
}

export interface ApprovalDraft {
  id: string;
  incidentId: string;
  tenantId: string;
  channel: 'sms' | 'whatsapp' | 'checkin_call';
  recipientLabel: string; // e.g., "Contact 1 (Adult Child)"
  recipientContactId: string;
  language: WearerLanguage;
  draftText: string; // pseudonymized / templated placeholders before Gateway PII fill
  renderedPreview: string; // after Notification Gateway fills names on approval
  checkerResult: DraftCheckerResult;
  verdict: ApprovalVerdict;
  createdAt: string;
  expiresAt: string;
  approverId?: string;
  approverName?: string;
  approverRole?: UserRole;
  decidedAt?: string;
  editedText?: string;
}

export interface HandoffCard {
  wearerLabel: string;
  address: string;
  whatHappened: string;
  heartRateBpm: number;
  nearestHospitalName: string;
  nearestHospitalDistance: string;
  nearestHospitalPhone: string;
  emergencyNumbers: string; // "150 Protection Civile · 15 SAMU"
}

export interface DecisionLogEntry {
  runId: string;
  incidentId: string;
  tenantId: string;
  startedAt: string;
  endedAt: string;
  stopReason: 'done' | 'step_limit' | 'timeout' | 'budget' | 'model_error';
  modelId: string;
  promptVersion: string;
  toolCalls: Array<{
    tool: string;
    durationMs: number;
    resultHash: string;
  }>;
  triageLabel?: TriageLabel;
  checkerPassed?: boolean;
  approverVerdict?: ApprovalVerdict;
  editDiffChars?: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface Incident {
  id: string;
  tenantId: string;
  tenantName: string;
  wearerId: string;
  wearerPseudonym: string;
  wearerName: string;
  alertType: AlertType;
  status: IncidentStatus;
  triageLabel?: TriageLabel;
  triggeredAt: string;
  reportedAt: string;
  ackDeadlineAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  escalatedAt?: string;
  bpmAtAlert: number;
  spo2AtAlert: number;
  peakImpactG: number;
  batteryPct: number;
  cellTowerId: number;
  locationLabel: string;
  bpmWindow10m: number[];
  deviceSmsSentCount: number;
  deviceSmsPreview: string;
  aiNote?: string;
  nextStepSuggestion?: string;
  codeStatusAtAlert?: CodeStatus;
  criticalDecisionSummary?: string;
  agentActions?: AgentActionRecord[];
  handoffCard?: HandoffCard;
  drafts: ApprovalDraft[];
  timeline: TimelineEntry[];
  lateTag?: boolean;
}

export interface OfflineQueuedEvent {
  id: string;
  queuedAt: string;
  kind: 'alert' | 'status_15m';
  payload: Record<string, unknown>;
}
