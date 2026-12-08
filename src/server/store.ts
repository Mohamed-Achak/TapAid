import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_THRESHOLDS, formatBraceletAlertSms} from '../core/detection.ts';
import {runDraftChecker} from '../core/draftChecker.ts';
import {
  buildWearerLocationState,
  DEFAULT_HOME_COORDS,
  generateDailyHistorySinceStart,
  getDefaultBraceletStartDate,
  mergeLiveSampleIntoTodayMetric,
  toIsoDateString,
} from '../core/familyHealth.ts';
import {ACK_TIMER_MS, DRAFT_EXPIRY_MS} from '../core/incidentState.ts';
import type {PushSubscriptionRecord} from '../core/pushPolicy.ts';
import type {
  AlertType,
  ApprovalDraft,
  DailyHealthMetric,
  DecisionLogEntry,
  FamilySharingConsent,
  Incident,
  SensorSample,
  ThresholdConfig,
  UserRole,
  WearerLanguage,
  WearerLocationState,
  WearerProfile,
} from '../core/types.ts';

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

export interface TapAidStore {
  wearer: WearerProfile;
  location: WearerLocationState;
  dailyMetrics: DailyHealthMetric[];
  incidents: Incident[];
  decisionLogs: DecisionLogEntry[];
  dailyAiSpendUsd: number;
  dailyAiBudgetUsd: number;
  vapidKeys?: VapidKeyPair;
  pushSubscriptions: PushSubscriptionRecord[];
}

const STORE_FILE = process.env.TAPAID_STORE_PATH
  ? path.resolve(process.env.TAPAID_STORE_PATH)
  : path.resolve('.tapaid-store.json');

function formatHhMm(date = new Date()): string {
  return date.toTimeString().slice(0, 5);
}

export function createEmptyWearer(): WearerProfile {
  return {
    id: 'wearer-primary',
    pseudonymId: 'TA-001',
    tenantId: 'tenant-primary',
    tenantName: 'TapAid Companion',
    tenantType: 'b2c',
    setupCompleted: false,
    fullName: '',
    ageBand: '',
    sex: 'F',
    heartPatientFlag: false,
    homeAddress: '',
    city: '',
    language: 'fr',
    deviceId: 'TapAid-ESP32',
    configVersion: 1,
    thresholds: {...DEFAULT_THRESHOLDS},
    contacts: [],
    nearestHospitalName: '',
    nearestHospitalDistance: '',
    nearestHospitalPhone: '',
    emergencyNumbers: '',
    operatorName: '',
    caregiverName: '',
    codeStatus: 'FULL_CODE',
    bloodType: '',
    allergies: '',
    medications: '',
    primaryPhysician: '',
    medicalConditions: '',
    medicalDirectiveNote: '',
    agentAutonomy: {
      autoTriageOnAlert: true,
      autoDispatchContacts: true,
      autoDispatchEmergencyServices: true,
    },
    braceletStartedAt: getDefaultBraceletStartDate(),
    homeLat: DEFAULT_HOME_COORDS.lat,
    homeLng: DEFAULT_HOME_COORDS.lng,
    safeZoneRadiusMeters: 250,
    familySharingConsent: {
      accepted: false,
      acceptedAt: '',
      caregiverLabel: '',
      shareLocation: true,
      shareHealthMetrics: true,
      noticeAcknowledged: false,
    },
    consentSigned: false,
    consentSignedAt: '',
    consentSigners: [],
  };
}

function ensureDailyMetricsUpToToday(
  existing: DailyHealthMetric[] | undefined,
  wearer: WearerProfile
): DailyHealthMetric[] {
  const startDate = wearer.braceletStartedAt || getDefaultBraceletStartDate();
  const todayStr = toIsoDateString(new Date());
  const generated = generateDailyHistorySinceStart({
    startDateIso: startDate,
    endDateIso: todayStr,
    heartPatientFlag: wearer.heartPatientFlag,
  });

  if (!Array.isArray(existing) || existing.length === 0) {
    return generated;
  }

  const existingByDate = new Map(existing.map((m) => [m.date, m]));
  return generated.map((day) => {
    const prev = existingByDate.get(day.date);
    if (prev && prev.hasLiveReading) {
      return {...prev, dayNumber: day.dayNumber};
    }
    return day;
  });
}

function createInitialStore(): TapAidStore {
  const wearer = createEmptyWearer();
  return {
    wearer,
    location: buildWearerLocationState({wearer}),
    dailyMetrics: ensureDailyMetricsUpToToday(undefined, wearer),
    incidents: [],
    decisionLogs: [],
    dailyAiSpendUsd: 0,
    dailyAiBudgetUsd: Number(process.env.DAILY_AI_BUDGET_USD || 10),
    pushSubscriptions: [],
  };
}

function normalizeLoadedStore(parsed: Partial<TapAidStore>): TapAidStore {
  const baseWearer = createEmptyWearer();
  const mergedWearer: WearerProfile = {
    ...baseWearer,
    ...(parsed.wearer ?? {}),
    thresholds: {
      ...DEFAULT_THRESHOLDS,
      ...(parsed.wearer?.thresholds ?? {}),
    },
    agentAutonomy: {
      autoTriageOnAlert: true,
      autoDispatchContacts: true,
      autoDispatchEmergencyServices: true,
      ...(parsed.wearer?.agentAutonomy ?? {}),
    },
    familySharingConsent: {
      accepted: false,
      acceptedAt: '',
      caregiverLabel: '',
      shareLocation: true,
      shareHealthMetrics: true,
      noticeAcknowledged: false,
      ...(parsed.wearer?.familySharingConsent ?? {}),
    },
    contacts: Array.isArray(parsed.wearer?.contacts) ? parsed.wearer.contacts : [],
    consentSigners: Array.isArray(parsed.wearer?.consentSigners) ? parsed.wearer.consentSigners : [],
  };
  mergedWearer.setupCompleted = Boolean(
    mergedWearer.fullName.trim() && mergedWearer.contacts.length > 0
  );

  const location = parsed.location
    ? buildWearerLocationState({
        wearer: mergedWearer,
        lat: parsed.location.lat,
        lng: parsed.location.lng,
        accuracyMeters: parsed.location.accuracyMeters,
        signalSource: parsed.location.signalSource,
        movingState: parsed.location.movingState,
        locationLabel: parsed.location.locationLabel,
        updatedAt: parsed.location.updatedAt,
      })
    : buildWearerLocationState({wearer: mergedWearer});

  return {
    wearer: mergedWearer,
    location,
    dailyMetrics: ensureDailyMetricsUpToToday(parsed.dailyMetrics, mergedWearer),
    incidents: Array.isArray(parsed.incidents) ? parsed.incidents : [],
    decisionLogs: Array.isArray(parsed.decisionLogs) ? parsed.decisionLogs : [],
    dailyAiSpendUsd: typeof parsed.dailyAiSpendUsd === 'number' ? parsed.dailyAiSpendUsd : 0,
    dailyAiBudgetUsd:
      typeof parsed.dailyAiBudgetUsd === 'number'
        ? parsed.dailyAiBudgetUsd
        : Number(process.env.DAILY_AI_BUDGET_USD || 10),
    vapidKeys:
      parsed.vapidKeys &&
      typeof parsed.vapidKeys.publicKey === 'string' &&
      typeof parsed.vapidKeys.privateKey === 'string'
        ? parsed.vapidKeys
        : undefined,
    pushSubscriptions: Array.isArray(parsed.pushSubscriptions)
      ? parsed.pushSubscriptions.filter(
          (s): s is PushSubscriptionRecord =>
            Boolean(s && typeof s.endpoint === 'string' && s.keys?.p256dh && s.keys?.auth)
        )
      : [],
  };
}

function loadStore(): TapAidStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<TapAidStore>;
      if (parsed && typeof parsed === 'object') {
        return normalizeLoadedStore(parsed);
      }
    }
  } catch {
    // Fall back to clean initial store if file is unreadable
  }
  return createInitialStore();
}

export function saveStore(target: TapAidStore = store): void {
  try {
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(target, null, 2), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch {
    // Ignore disk write issues in read-only filesystems
  }
}

export const store: TapAidStore = loadStore();

export function resetStore(): TapAidStore {
  const fresh = createInitialStore();
  store.wearer = fresh.wearer;
  store.location = fresh.location;
  store.dailyMetrics = fresh.dailyMetrics;
  store.incidents = [];
  store.decisionLogs = [];
  store.dailyAiSpendUsd = 0;
  store.dailyAiBudgetUsd = fresh.dailyAiBudgetUsd;
  saveStore(store);
  return store;
}

export function createIncidentFromDeviceEvent(input: {
  alertType: AlertType;
  bpmAtAlert: number;
  spo2AtAlert: number;
  peakImpactG: number;
  batteryPct: number;
  cellTowerId: number;
  bpmWindow10m: number[];
  triggeredAt?: string;
  lateTag?: boolean;
}): Incident {
  const {wearer} = store;
  const now = Date.now();
  const triggeredIso = input.triggeredAt || new Date(now - 30_000).toISOString();
  const reportedIso = new Date(now).toISOString();
  const ackDeadlineIso = new Date(now + ACK_TIMER_MS).toISOString();
  const timeHhMm = formatHhMm(new Date(triggeredIso));

  const id = `INC-${new Date().getFullYear()}-${String(store.incidents.length + 1).padStart(4, '0')}`;
  const wearerDisplay = wearer.fullName.trim() || wearer.pseudonymId;
  const addressDisplay =
    [wearer.homeAddress.trim(), wearer.city.trim()].filter(Boolean).join(', ') ||
    'Address not configured';
  const cellPart = input.cellTowerId > 0 ? ` · Cell #${input.cellTowerId}` : '';

  const smsPreview = formatBraceletAlertSms({
    language: wearer.language,
    wearerName: wearerDisplay,
    alertType: input.alertType,
    timeHhMm,
    bpm: input.bpmAtAlert,
    homeAddress: addressDisplay,
    cellTowerId: input.cellTowerId,
  });

  const contactSummary =
    wearer.contacts.length > 0
      ? `Dispatched ${wearer.contacts.length} direct SMS + voice call.`
      : 'No emergency contacts configured yet; logged event in TapAid.';

  const incident: Incident = {
    id,
    tenantId: wearer.tenantId,
    tenantName: wearer.tenantName,
    wearerId: wearer.id,
    wearerPseudonym: wearer.pseudonymId,
    wearerName: wearerDisplay,
    alertType: input.alertType,
    status: 'open',
    triggeredAt: triggeredIso,
    reportedAt: reportedIso,
    ackDeadlineAt: ackDeadlineIso,
    bpmAtAlert: input.bpmAtAlert,
    spo2AtAlert: input.spo2AtAlert,
    peakImpactG: input.peakImpactG,
    batteryPct: input.batteryPct,
    cellTowerId: input.cellTowerId,
    locationLabel: `${addressDisplay}${cellPart}`,
    bpmWindow10m:
      input.bpmWindow10m.length > 0 ? input.bpmWindow10m : [input.bpmAtAlert],
    deviceSmsSentCount: wearer.contacts.length,
    deviceSmsPreview: smsPreview,
    codeStatusAtAlert: wearer.codeStatus,
    agentActions: [],
    lateTag: input.lateTag,
    handoffCard: {
      wearerLabel: wearerDisplay,
      address: addressDisplay,
      whatHappened: `${input.alertType} triggered on bracelet (Peak ${input.peakImpactG.toFixed(1)} g · ${input.bpmAtAlert} BPM · ${wearer.codeStatus}).`,
      heartRateBpm: input.bpmAtAlert,
      nearestHospitalName: wearer.nearestHospitalName.trim() || 'Not configured',
      nearestHospitalDistance: wearer.nearestHospitalDistance.trim(),
      nearestHospitalPhone: wearer.nearestHospitalPhone.trim(),
      emergencyNumbers: wearer.emergencyNumbers.trim(),
    },
    drafts: [],
    timeline: [
      {
        id: `tl-${now}-1`,
        timestamp: triggeredIso,
        actor: 'bracelet',
        actorLabel: 'TapAid Bracelet',
        message: `${input.alertType} confirmed after 30s cancel window. ${contactSummary}`,
        tag: 'DEVICE',
      },
      {
        id: `tl-${now}-2`,
        timestamp: reportedIso,
        actor: 'system',
        actorLabel: 'Incident Manager',
        message: `Opened ${id} from /api/v1/events. Started 5-minute acknowledgment timer.${input.lateTag ? ' Tagged LATE (buffered offline).' : ''}`,
      },
    ],
  };

  store.incidents = [incident, ...store.incidents];
  saveStore();
  return incident;
}

export function updateDraftDecision(params: {
  draftId: string;
  verdict: 'approved' | 'edited' | 'rejected';
  editedText?: string;
  approverId: string;
  approverName: string;
  approverRole: UserRole;
}): {draft: ApprovalDraft; incident: Incident; sentMessage?: string} {
  const incident = store.incidents.find((inc) => inc.drafts.some((d) => d.id === params.draftId));
  if (!incident) {
    throw new Error('Draft not found');
  }
  const draft = incident.drafts.find((d) => d.id === params.draftId)!;

  if (new Date(draft.expiresAt).getTime() <= Date.now()) {
    draft.verdict = 'expired';
    saveStore();
    throw new Error('Draft has expired (> 15 minutes old) and cannot be sent.');
  }

  let finalDraftText = draft.draftText;
  if (params.verdict === 'edited') {
    if (!params.editedText || !params.editedText.trim()) {
      throw new Error('Edited text cannot be empty.');
    }
    const recheck = runDraftChecker({
      draftText: params.editedText,
      expectedLanguage: draft.language,
      locationKeyword: store.wearer.city.trim() || store.wearer.homeAddress.trim() || undefined,
    });
    draft.checkerResult = recheck;
    if (!recheck.passed) {
      throw new Error(
        `Draft Checker blocked edited message: ${recheck.rules
          .filter((r) => !r.passed)
          .map((r) => r.detail)
          .join('; ')}`
      );
    }
    draft.editedText = params.editedText.trim();
    finalDraftText = draft.editedText;
  }

  draft.verdict = params.verdict;
  draft.approverId = params.approverId;
  draft.approverName = params.approverName;
  draft.approverRole = params.approverRole;
  draft.decidedAt = new Date().toISOString();

  const wearerName = store.wearer.fullName.trim() || store.wearer.pseudonymId;
  const fullPlace =
    [store.wearer.homeAddress.trim(), store.wearer.city.trim()].filter(Boolean).join(', ') ||
    'Wearer Home';

  let sentMessage: string | undefined;
  if (params.verdict === 'approved' || params.verdict === 'edited') {
    sentMessage = finalDraftText
      .replace(/\{\{WEARER_REF\}\}/g, wearerName)
      .replace(/\{\{PLACE\}\}/g, fullPlace);
    draft.renderedPreview = sentMessage;

    incident.timeline.push({
      id: `tl-gate-${Date.now()}`,
      timestamp: draft.decidedAt,
      actor: 'human',
      actorLabel: params.approverName,
      message: `${params.verdict === 'edited' ? 'Edited & approved' : 'Approved'} AI draft. Notification Gateway released message to ${draft.recipientLabel}.`,
      tag: 'GATE',
    });
  } else {
    incident.timeline.push({
      id: `tl-gate-${Date.now()}`,
      timestamp: draft.decidedAt,
      actor: 'human',
      actorLabel: params.approverName,
      message: `Rejected AI draft (${draft.id}). Notification Gateway did not send.`,
      tag: 'GATE',
    });
  }

  const log = store.decisionLogs.find((l) => l.incidentId === incident.id);
  if (log) {
    log.approverVerdict = params.verdict;
    log.editDiffChars =
      params.verdict === 'edited' && draft.editedText
        ? Math.abs(draft.editedText.length - draft.draftText.length)
        : 0;
  }

  saveStore();
  return {draft, incident, sentMessage};
}

export function updateWearerConfiguration(params: {
  fullName?: string;
  pseudonymId?: string;
  tenantName?: string;
  ageBand?: string;
  sex?: 'F' | 'M';
  heartPatientFlag?: boolean;
  homeAddress?: string;
  city?: string;
  deviceId?: string;
  language?: WearerLanguage;
  thresholds?: Partial<ThresholdConfig>;
  contacts?: WearerProfile['contacts'];
  nearestHospitalName?: string;
  nearestHospitalDistance?: string;
  nearestHospitalPhone?: string;
  emergencyNumbers?: string;
  operatorName?: string;
  caregiverName?: string;
  codeStatus?: WearerProfile['codeStatus'];
  bloodType?: string;
  allergies?: string;
  medications?: string;
  primaryPhysician?: string;
  medicalConditions?: string;
  medicalDirectiveNote?: string;
  agentAutonomy?: Partial<WearerProfile['agentAutonomy']>;
  braceletStartedAt?: string;
  homeLat?: number;
  homeLng?: number;
  safeZoneRadiusMeters?: number;
}): WearerProfile {
  const w = store.wearer;
  if (typeof params.fullName === 'string') w.fullName = params.fullName.trim();
  if (typeof params.pseudonymId === 'string' && params.pseudonymId.trim()) {
    w.pseudonymId = params.pseudonymId.trim();
  }
  if (typeof params.tenantName === 'string' && params.tenantName.trim()) {
    w.tenantName = params.tenantName.trim();
  }
  if (typeof params.ageBand === 'string') w.ageBand = params.ageBand.trim();
  if (params.sex === 'F' || params.sex === 'M') w.sex = params.sex;
  if (typeof params.heartPatientFlag === 'boolean') w.heartPatientFlag = params.heartPatientFlag;
  if (typeof params.homeAddress === 'string') w.homeAddress = params.homeAddress.trim();
  if (typeof params.city === 'string') w.city = params.city.trim();
  if (typeof params.deviceId === 'string' && params.deviceId.trim()) {
    w.deviceId = params.deviceId.trim();
  }
  if (params.language) w.language = params.language;
  if (params.thresholds) w.thresholds = {...w.thresholds, ...params.thresholds};
  if (Array.isArray(params.contacts)) {
    w.contacts = params.contacts.slice(0, 3).map((c, idx) => ({
      ...c,
      priority: (idx + 1) as 1 | 2 | 3,
      name: c.name.trim(),
      relation: c.relation.trim(),
      phone: c.phone.trim(),
    }));
  }
  if (typeof params.nearestHospitalName === 'string') {
    w.nearestHospitalName = params.nearestHospitalName.trim();
  }
  if (typeof params.nearestHospitalDistance === 'string') {
    w.nearestHospitalDistance = params.nearestHospitalDistance.trim();
  }
  if (typeof params.nearestHospitalPhone === 'string') {
    w.nearestHospitalPhone = params.nearestHospitalPhone.trim();
  }
  if (typeof params.emergencyNumbers === 'string') {
    w.emergencyNumbers = params.emergencyNumbers.trim();
  }
  if (typeof params.operatorName === 'string') w.operatorName = params.operatorName.trim();
  if (typeof params.caregiverName === 'string') w.caregiverName = params.caregiverName.trim();
  if (
    params.codeStatus === 'FULL_CODE' ||
    params.codeStatus === 'DNR' ||
    params.codeStatus === 'COMFORT_CARE'
  ) {
    w.codeStatus = params.codeStatus;
  }
  if (typeof params.bloodType === 'string') {
    w.bloodType = params.bloodType.trim();
  }
  if (typeof params.allergies === 'string') {
    w.allergies = params.allergies.trim();
  }
  if (typeof params.medications === 'string') {
    w.medications = params.medications.trim();
  }
  if (typeof params.primaryPhysician === 'string') {
    w.primaryPhysician = params.primaryPhysician.trim();
  }
  if (typeof params.medicalConditions === 'string') {
    w.medicalConditions = params.medicalConditions.trim();
  }
  if (typeof params.medicalDirectiveNote === 'string') {
    w.medicalDirectiveNote = params.medicalDirectiveNote.trim();
  }
  if (params.agentAutonomy && typeof params.agentAutonomy === 'object') {
    w.agentAutonomy = {
      ...w.agentAutonomy,
      ...params.agentAutonomy,
    };
  }
  if (typeof params.braceletStartedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.braceletStartedAt.trim())) {
    w.braceletStartedAt = params.braceletStartedAt.trim();
  }
  if (typeof params.homeLat === 'number' && Number.isFinite(params.homeLat)) {
    w.homeLat = params.homeLat;
  }
  if (typeof params.homeLng === 'number' && Number.isFinite(params.homeLng)) {
    w.homeLng = params.homeLng;
  }
  if (typeof params.safeZoneRadiusMeters === 'number' && Number.isFinite(params.safeZoneRadiusMeters) && params.safeZoneRadiusMeters >= 25) {
    w.safeZoneRadiusMeters = Math.round(params.safeZoneRadiusMeters);
  }

  w.setupCompleted = Boolean(w.fullName.trim() && w.contacts.length > 0);
  w.configVersion += 1;

  store.dailyMetrics = ensureDailyMetricsUpToToday(store.dailyMetrics, w);
  store.location = buildWearerLocationState({
    wearer: w,
    lat: typeof params.homeLat === 'number' ? params.homeLat : store.location.lat,
    lng: typeof params.homeLng === 'number' ? params.homeLng : store.location.lng,
    accuracyMeters: store.location.accuracyMeters,
    signalSource: store.location.signalSource,
    movingState: store.location.movingState,
    locationLabel:
      typeof params.homeAddress === 'string' || typeof params.city === 'string'
        ? undefined
        : store.location.locationLabel,
    updatedAt: store.location.updatedAt,
  });

  saveStore();
  return w;
}

export function updateWearerLocation(params: {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  signalSource?: WearerLocationState['signalSource'];
  movingState?: WearerLocationState['movingState'];
  locationLabel?: string;
}): WearerLocationState {
  store.location = buildWearerLocationState({
    wearer: store.wearer,
    lat: params.lat,
    lng: params.lng,
    accuracyMeters: params.accuracyMeters,
    signalSource: params.signalSource,
    movingState: params.movingState,
    locationLabel: params.locationLabel,
    updatedAt: new Date().toISOString(),
  });
  saveStore();
  return store.location;
}

export function syncLiveSampleToDailyMetrics(sample: SensorSample): DailyHealthMetric[] {
  store.dailyMetrics = ensureDailyMetricsUpToToday(store.dailyMetrics, store.wearer);
  const lastIdx = store.dailyMetrics.length - 1;
  if (lastIdx >= 0) {
    store.dailyMetrics[lastIdx] = mergeLiveSampleIntoTodayMetric(
      store.dailyMetrics[lastIdx],
      sample
    );
  }
  saveStore();
  return store.dailyMetrics;
}

export function updateFamilySharingConsent(
  input: Partial<FamilySharingConsent> & {accepted: boolean}
): WearerProfile {
  const prev = store.wearer.familySharingConsent ?? {
    accepted: false,
    acceptedAt: '',
    caregiverLabel: '',
    shareLocation: true,
    shareHealthMetrics: true,
    noticeAcknowledged: false,
  };
  const nextAccepted = Boolean(input.accepted);
  const nextNotice =
    typeof input.noticeAcknowledged === 'boolean'
      ? input.noticeAcknowledged
      : prev.noticeAcknowledged;
  const nextCaregiver =
    typeof input.caregiverLabel === 'string'
      ? input.caregiverLabel.trim()
      : prev.caregiverLabel;

  store.wearer.familySharingConsent = {
    accepted: nextAccepted,
    acceptedAt: nextAccepted ? prev.acceptedAt || new Date().toISOString() : '',
    caregiverLabel: nextCaregiver,
    shareLocation:
      typeof input.shareLocation === 'boolean' ? input.shareLocation : prev.shareLocation,
    shareHealthMetrics:
      typeof input.shareHealthMetrics === 'boolean'
        ? input.shareHealthMetrics
        : prev.shareHealthMetrics,
    noticeAcknowledged: nextAccepted ? true : nextNotice,
  };
  if (nextAccepted) {
    store.wearer.familySharingConsent.acceptedAt = new Date().toISOString();
  }
  saveStore();
  return store.wearer;
}

export function createDraftExpiryIso(): string {
  return new Date(Date.now() + DRAFT_EXPIRY_MS).toISOString();
}
