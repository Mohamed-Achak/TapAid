import {App as CapacitorApp} from '@capacitor/app';
import {Activity, BellRing, Bluetooth, HeartHandshake, UserRound} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {BraceletView} from './components/BraceletView';
import {ContactsView} from './components/ContactsView';
import {
  EmergencyCountdownSheet,
  EmergencyResultBanner,
  type ActiveCancelWindow,
} from './components/EmergencyCountdownSheet';
import {FamilyCaregiverView} from './components/FamilyCaregiverView';
import {IncidentsView} from './components/IncidentsView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallControl';
import {SensorDetailView, type SensorCardKind} from './components/SensorDetailView';
import {WellbeingDetailView, type WellbeingMetricKind} from './components/WellbeingDetailView';
import {DEFAULT_THRESHOLDS, formatBraceletAlertSms} from './core/detection';
import {
  buildWearerLocationState,
  type CaregiverDailyBrief,
  DEFAULT_HOME_COORDS,
  generateDailyHistorySinceStart,
  getDefaultBraceletStartDate,
} from './core/familyHealth';
import {OfflineEventBuffer} from './core/incidentState';
import {
  createSimulatedEmergencySample,
  EMERGENCY_CHECK_WINDOW_SECONDS,
  parseNfcLaunchTrigger,
} from './core/nfcSimulation';
import {parseNotificationLaunchTarget} from './core/pushPolicy';
import type {
  AlertType,
  DailyHealthMetric,
  DecisionLogEntry,
  EmergencyContact,
  Incident,
  OfflineQueuedEvent,
  SensorSample,
  ThresholdConfig,
  UserRole,
  WearerLanguage,
  WearerLocationState,
  WearerProfile,
} from './core/types';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {usePushNotifications} from './hooks/usePushNotifications';
import {useTapAidBluetooth} from './hooks/useTapAidBluetooth';
import {apiUrl, loadCachedWearer, saveCachedWearer} from './utils/mobileApi';
import {
  triggerAlertHaptic,
  triggerImpactHaptic,
  triggerSuccessHaptic,
} from './utils/mobileHaptics';

type AppTab = 'family' | 'bracelet' | 'incidents' | 'contacts';

const INITIAL_WEARER: WearerProfile = {
  id: 'wearer-primary',
  pseudonymId: 'TA-001',
  tenantId: 'tenant-primary',
  tenantName: 'TapAid',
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

export default function App() {
  const [initialLaunch] = useState(() =>
    typeof window !== 'undefined'
      ? parseNotificationLaunchTarget(window.location.search)
      : {tab: null, incidentId: null}
  );
  const [activeTab, setActiveTab] = useState<AppTab>(initialLaunch.tab ?? 'bracelet');
  const [wearer, setWearer] = useState<WearerProfile>(() => loadCachedWearer() ?? INITIAL_WEARER);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [decisionLogs, setDecisionLogs] = useState<DecisionLogEntry[]>([]);
  const [dailyAiSpendUsd, setDailyAiSpendUsd] = useState(0);
  const [dailyAiBudgetUsd, setDailyAiBudgetUsd] = useState(10);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>(
    initialLaunch.incidentId ?? ''
  );
  const [role, setRole] = useState<UserRole>('duty_operator');
  const [activeCancel, setActiveCancel] = useState<ActiveCancelWindow | null>(null);
  const [lastActionNotice, setLastActionNotice] = useState<string | null>(null);
  const [lastDispatchedIncidentId, setLastDispatchedIncidentId] = useState<string | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedEvent[]>([]);
  const [wearerLocation, setWearerLocation] = useState<WearerLocationState>(() =>
    buildWearerLocationState({wearer: loadCachedWearer() ?? INITIAL_WEARER})
  );
  const [dailyMetrics, setDailyMetrics] = useState<DailyHealthMetric[]>(() =>
    generateDailyHistorySinceStart({
      startDateIso:
        (loadCachedWearer() ?? INITIAL_WEARER).braceletStartedAt ??
        getDefaultBraceletStartDate(),
    })
  );
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? ''
  );
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [wellbeingView, setWellbeingView] = useState<{
    metric: WellbeingMetricKind;
    date: string;
  } | null>(null);
  const [sensorDetailKind, setSensorDetailKind] = useState<SensorCardKind | null>(null);
  const [aiBrief, setAiBrief] = useState<CaregiverDailyBrief | null>(null);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);

  const isOnline = useOnlineStatus();
  const offlineBufferRef = useRef(new OfflineEventBuffer());
  const activeCancelRef = useRef<ActiveCancelWindow | null>(null);
  activeCancelRef.current = activeCancel;
  const nfcAutoTriggeredRef = useRef(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/v1/bootstrap'));
      if (!res.ok) return;
      const data = (await res.json()) as {
        wearer: WearerProfile;
        location?: WearerLocationState;
        dailyMetrics?: DailyHealthMetric[];
        mapsApiKey?: string;
        incidents: Incident[];
        decisionLogs: DecisionLogEntry[];
        dailyAiSpendUsd: number;
        dailyAiBudgetUsd: number;
      };
      setWearer(data.wearer);
      saveCachedWearer(data.wearer);
      if (data.location) {
        setWearerLocation(data.location);
      }
      if (Array.isArray(data.dailyMetrics) && data.dailyMetrics.length > 0) {
        setDailyMetrics(data.dailyMetrics);
      }
      if (data.mapsApiKey && !mapsApiKey) {
        setMapsApiKey(data.mapsApiKey);
      }
      setIncidents(data.incidents);
      setDecisionLogs(data.decisionLogs);
      setDailyAiSpendUsd(data.dailyAiSpendUsd);
      setDailyAiBudgetUsd(data.dailyAiBudgetUsd);
      if (data.incidents.length > 0 && !selectedIncidentId) {
        setSelectedIncidentId(data.incidents[0].id);
      }
    } catch {
      // Offline mode continues cleanly with cached wearer directives
    }
  }, [mapsApiKey, selectedIncidentId]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const handleNotificationOpenIncident = useCallback(
    (incidentId: string | null) => {
      setActiveTab('incidents');
      if (incidentId) {
        setSelectedIncidentId(incidentId);
      }
      void loadBootstrap();
    },
    [loadBootstrap]
  );

  const pushNotifications = usePushNotifications({
    onOpenIncident: handleNotificationOpenIncident,
    onIncidentBroadcast: () => {
      void loadBootstrap();
    },
  });

  // Audible + haptic feedback when 30s emergency verification starts
  const playAlertFeedback = useCallback(() => {
    void triggerAlertHaptic();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.04;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch {
      // Ignore audio block before user gesture
    }
  }, []);

  const openEmergencyWindow = useCallback(
    (params: {
      alertType: AlertType;
      sample: SensorSample;
      reason: string;
      source: ActiveCancelWindow['source'];
    }) => {
      if (activeCancelRef.current) return;
      const timeHhMm = new Date(params.sample.timestamp || Date.now()).toTimeString().slice(0, 5);
      const smsPreview = formatBraceletAlertSms({
        language: wearer.language,
        wearerName: wearer.fullName.trim() || 'Wearer',
        alertType: params.alertType,
        timeHhMm,
        bpm: params.sample.bpm,
        homeAddress:
          [wearer.homeAddress.trim(), wearer.city.trim()].filter(Boolean).join(', ') ||
          'Wearer location',
        cellTowerId: params.sample.cellTowerId,
      });

      setLastActionNotice(null);
      setLastDispatchedIncidentId(null);
      setActiveCancel({
        alertType: params.alertType,
        reason: params.reason,
        secondsLeft: EMERGENCY_CHECK_WINDOW_SECONDS,
        totalSeconds: EMERGENCY_CHECK_WINDOW_SECONDS,
        source: params.source,
        sample: params.sample,
        smsPreview,
      });
      playAlertFeedback();
    },
    [playAlertFeedback, wearer.city, wearer.fullName, wearer.homeAddress, wearer.language]
  );

  // Trigger 30-second Accept/Deny Emergency window immediately when scanned via NFC tag (?nfc=emergency or tapaid://emergency)
  useEffect(() => {
    if (nfcAutoTriggeredRef.current || typeof window === 'undefined') return;
    const nfcTrigger = parseNfcLaunchTrigger(window.location.search);
    if (!nfcTrigger) return;
    nfcAutoTriggeredRef.current = true;

    const {sample, reason} = createSimulatedEmergencySample(
      nfcTrigger.alertType,
      wearer.thresholds
    );
    openEmergencyWindow({
      alertType: nfcTrigger.alertType,
      sample,
      reason: nfcTrigger.reason || reason,
      source: 'nfc_tag',
    });

    try {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // Ignore history restriction
    }
  }, [openEmergencyWindow, wearer.thresholds]);

  // Listen to native iOS/Android Capacitor deep links (tapaid://emergency or Universal/App Links)
  useEffect(() => {
    let listenerHandle: {remove: () => Promise<void>} | null = null;
    void CapacitorApp.addListener('appUrlOpen', ({url}) => {
      const nfcTrigger = parseNfcLaunchTrigger(url);
      if (!nfcTrigger) return;
      const {sample, reason} = createSimulatedEmergencySample(
        nfcTrigger.alertType,
        wearer.thresholds
      );
      openEmergencyWindow({
        alertType: nfcTrigger.alertType,
        sample,
        reason: nfcTrigger.reason || reason,
        source: 'nfc_tag',
      });
    })
      .then((handle) => {
        listenerHandle = handle;
      })
      .catch(() => undefined);

    return () => {
      void listenerHandle?.remove();
    };
  }, [openEmergencyWindow, wearer.thresholds]);

  const dispatchConfirmedAlert = useCallback(
    async (cancelState: ActiveCancelWindow, liveSamples: SensorSample[]) => {
      setActiveCancel(null);
      setLastDispatchedIncidentId(null);
      setLastActionNotice('Confirming emergency — alerting contacts & running Native AI Agent...');
      void triggerImpactHaptic('heavy');
      const recentBpms = liveSamples
        .slice(-10)
        .map((s) => s.bpm)
        .filter((b) => b > 0);
      const bpmWindow = recentBpms.length > 0 ? recentBpms : [cancelState.sample.bpm];

      const payload = {
        alertType: cancelState.alertType,
        bpmAtAlert: cancelState.sample.bpm,
        spo2AtAlert: cancelState.sample.spo2,
        peakImpactG: cancelState.sample.magG,
        batteryPct: cancelState.sample.batteryPct,
        cellTowerId: cancelState.sample.cellTowerId,
        bpmWindow10m: bpmWindow,
        triggeredAt: new Date(cancelState.sample.timestamp || Date.now()).toISOString(),
        lateTag: !isOnline,
      };

      if (!isOnline) {
        const queued = offlineBufferRef.current.enqueue({
          id: `offline-${Date.now()}`,
          queuedAt: new Date().toISOString(),
          kind: 'alert',
          payload,
        });
        setOfflineQueue([...queued]);
        setLastActionNotice(
          `Emergency accepted. Alerting ${wearer.contacts.length} emergency contact(s). Event buffered offline (${queued.length}/200).`
        );
        return;
      }

      try {
        const res = await fetch(apiUrl('/api/v1/events'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('Failed to post /api/v1/events');
        const data = (await res.json()) as {
          incident: Incident;
          agentResult?: {decisionLog?: DecisionLogEntry} | null;
          agentError?: string | null;
        };
        setIncidents((prev) => [data.incident, ...prev]);
        setSelectedIncidentId(data.incident.id);
        setLastDispatchedIncidentId(data.incident.id);
        if (data.agentResult?.decisionLog) {
          setDecisionLogs((prev) => [data.agentResult!.decisionLog!, ...prev]);
        }
        setLastActionNotice(
          data.incident.criticalDecisionSummary
            ? `Emergency confirmed — Native AI Agent (${data.incident.codeStatusAtAlert || wearer.codeStatus}): ${data.incident.criticalDecisionSummary}`
            : data.agentError
              ? `Emergency confirmed and opened ${data.incident.id}. Native AI Agent notice: ${data.agentError}`
              : `Emergency confirmed — Dispatched ${wearer.contacts.length} contact alert(s) and opened ${data.incident.id}.`
        );
      } catch {
        const queued = offlineBufferRef.current.enqueue({
          id: `offline-${Date.now()}`,
          queuedAt: new Date().toISOString(),
          kind: 'alert',
          payload,
        });
        setOfflineQueue([...queued]);
        setLastActionNotice(
          `Emergency confirmed locally. Server unreachable — buffered event (${queued.length}/200).`
        );
      }
    },
    [isOnline, wearer.codeStatus, wearer.contacts.length]
  );

  const handleAlertDetected = useCallback(
    (alertType: AlertType, sample: SensorSample, reason: string) => {
      openEmergencyWindow({
        alertType,
        sample,
        reason,
        source: 'ble_bracelet',
      });
    },
    [openEmergencyWindow]
  );

  const handleDeviceAlertCancelled = useCallback(() => {
    setActiveCancel(null);
    setLastDispatchedIncidentId(null);
    void triggerImpactHaptic('light');
    setLastActionNotice('Emergency denied on bracelet button within 30s window. Zero alerts sent.');
  }, []);

  const handleDeviceConnected = useCallback(async (bleName: string) => {
    if (!bleName.trim()) return;
    void triggerSuccessHaptic();
    setWearer((prev) => {
      const next = {...prev, deviceId: bleName};
      saveCachedWearer(next);
      return next;
    });
    await fetch(apiUrl('/api/v1/wearer/config'), {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({deviceId: bleName}),
    }).catch(() => undefined);
  }, []);

  const ble = useTapAidBluetooth({
    configuredDeviceId: wearer.deviceId,
    thresholds: wearer.thresholds,
    onAlertDetected: handleAlertDetected,
    onDeviceAlertCancelled: handleDeviceAlertCancelled,
    onDeviceConnected: handleDeviceConnected,
  });

  // 30-second live countdown: auto-accepts emergency when countdown hits 0
  useEffect(() => {
    if (!activeCancel) return;
    const id = window.setInterval(() => {
      setActiveCancel((prev) => {
        if (!prev) return null;
        if (prev.secondsLeft <= 1) {
          void dispatchConfirmedAlert(prev, ble.samples);
          return null;
        }
        return {...prev, secondsLeft: prev.secondsLeft - 1};
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeCancel !== null, ble.samples, dispatchConfirmedAlert]);

  const handleDenyEmergency = async () => {
    void triggerImpactHaptic('light');
    await ble.sendCancelCommandOverBle();
    setActiveCancel(null);
    setLastDispatchedIncidentId(null);
    setLastActionNotice('Emergency denied within the 30-second window. Zero alerts or SMS sent.');
  };

  const handleAcceptEmergency = async () => {
    if (!activeCancel) return;
    await dispatchConfirmedAlert(activeCancel, ble.samples);
  };

  const handleSyncNvs = async () => {
    void triggerImpactHaptic('light');
    const res = await ble.syncNvsConfigOverBle({
      configVersion: wearer.configVersion,
      language: wearer.language,
      thresholds: wearer.thresholds,
      phones: wearer.contacts.map((c) => c.phone),
    });
    setLastActionNotice(res.message);
  };

  const handleFlushOfflineQueue = async () => {
    const items = offlineBufferRef.current.peekAll();
    if (items.length === 0) return;
    for (const item of items) {
      await fetch(apiUrl('/api/v1/events'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...item.payload, lateTag: true}),
      });
    }
    offlineBufferRef.current.clear();
    setOfflineQueue([]);
    await loadBootstrap();
    void triggerSuccessHaptic();
    setLastActionNotice(`Flushed ${items.length} buffered offline event(s).`);
  };

  const handleRunTriage = async (incidentId: string) => {
    const res = await fetch(apiUrl(`/api/v1/incidents/${incidentId}/triage`), {
      method: 'POST',
    });
    const data = (await res.json()) as {
      incident?: Incident;
      decisionLog?: DecisionLogEntry;
      error?: string;
    };
    if (!res.ok || !data.incident) {
      throw new Error(data.error || 'Incident Agent failed');
    }
    setIncidents((prev) => prev.map((i) => (i.id === data.incident!.id ? data.incident! : i)));
    if (data.decisionLog) {
      setDecisionLogs((prev) => [data.decisionLog!, ...prev]);
    }
    void triggerSuccessHaptic();
    await loadBootstrap();
  };

  const handleDecideDraft = async (params: {
    draftId: string;
    verdict: 'approved' | 'edited' | 'rejected';
    editedText?: string;
  }) => {
    const approverName =
      role === 'partner_caregiver'
        ? `${wearer.caregiverName.trim() || 'Partner Caregiver'} (Partner Caregiver)`
        : `${wearer.operatorName.trim() || 'Duty Operator'} (Duty Operator)`;
    const res = await fetch(apiUrl(`/api/v1/approvals/${params.draftId}/decide`), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        verdict: params.verdict,
        editedText: params.editedText,
        approverId: `human-${role}`,
        approverName,
        approverRole: role,
      }),
    });
    const data = (await res.json()) as {incident?: Incident; error?: string};
    if (!res.ok || !data.incident) {
      throw new Error(data.error || 'Approval failed');
    }
    setIncidents((prev) => prev.map((i) => (i.id === data.incident!.id ? data.incident! : i)));
    void triggerImpactHaptic('medium');
    await loadBootstrap();
  };

  const handleAcknowledgeIncident = async (incidentId: string, ackBy: string) => {
    const res = await fetch(apiUrl(`/api/v1/incidents/${incidentId}/ack`), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({acknowledgedBy: ackBy}),
    });
    const data = (await res.json()) as {incident: Incident};
    if (res.ok && data.incident) {
      void triggerSuccessHaptic();
      setIncidents((prev) => prev.map((i) => (i.id === data.incident.id ? data.incident : i)));
    }
  };

  const handleEscalateIncident = async (incidentId: string) => {
    const res = await fetch(apiUrl(`/api/v1/incidents/${incidentId}/escalate`), {
      method: 'POST',
    });
    const data = (await res.json()) as {incident: Incident};
    if (res.ok && data.incident) {
      void triggerAlertHaptic();
      setIncidents((prev) => prev.map((i) => (i.id === data.incident.id ? data.incident : i)));
    }
  };

  const handleSaveWearerConfig = async (
    params: Partial<WearerProfile> & {
      language: WearerLanguage;
      thresholds: ThresholdConfig;
      contacts: EmergencyContact[];
    }
  ) => {
    const res = await fetch(apiUrl('/api/v1/wearer/config'), {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {wearer: WearerProfile; error?: string};
    if (!res.ok) throw new Error(data.error || 'Failed to save wearer configuration');
    setWearer(data.wearer);
    saveCachedWearer(data.wearer);
    void triggerSuccessHaptic();
    await loadBootstrap();
    await ble.syncNvsConfigOverBle({
      configVersion: data.wearer.configVersion,
      language: data.wearer.language,
      thresholds: data.wearer.thresholds,
      phones: data.wearer.contacts.map((c) => c.phone),
    });
  };

  const handleUpdateWearerLocation = async (params: {
    lat: number;
    lng: number;
    accuracyMeters?: number;
    signalSource?: WearerLocationState['signalSource'];
    movingState?: WearerLocationState['movingState'];
    locationLabel?: string;
  }) => {
    const res = await fetch(apiUrl('/api/v1/family/location'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(params),
    });
    if (res.ok) {
      const data = (await res.json()) as {location: WearerLocationState};
      setWearerLocation(data.location);
    }
  };

  const handleSyncLiveSampleToMetrics = async () => {
    if (ble.samples.length === 0) return;
    const res = await fetch(apiUrl('/api/v1/family/metrics/sync'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(ble.latestSample),
    });
    if (res.ok) {
      const data = (await res.json()) as {dailyMetrics: DailyHealthMetric[]};
      setDailyMetrics(data.dailyMetrics);
      void triggerSuccessHaptic();
      setLastActionNotice("Synced live heartbeat & fall reading to today's health log.");
    }
  };

  const handleSignConsent = async (signers: string[]) => {
    const res = await fetch(apiUrl('/api/v1/wearer/consent'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({signers}),
    });
    const data = (await res.json()) as {wearer: WearerProfile};
    if (res.ok && data.wearer) {
      setWearer(data.wearer);
      saveCachedWearer(data.wearer);
      void triggerSuccessHaptic();
    }
  };

  const handleUpdateFamilySharing = async (params: {
    accepted: boolean;
    caregiverLabel?: string;
    shareLocation: boolean;
    shareHealthMetrics: boolean;
    noticeAcknowledged: boolean;
  }) => {
    const res = await fetch(apiUrl('/api/v1/wearer/family-sharing'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {wearer?: WearerProfile; error?: string};
    if (!res.ok || !data.wearer) {
      throw new Error(data.error || 'Failed to update caregiver sharing settings');
    }
    setWearer(data.wearer);
    saveCachedWearer(data.wearer);
    if (!params.accepted || !params.shareHealthMetrics) {
      setWellbeingView(null);
    }
    void triggerSuccessHaptic();
  };

  const handleResetWorkspace = async () => {
    const res = await fetch(apiUrl('/api/v1/store/reset'), {method: 'POST'});
    if (!res.ok) return;
    const data = (await res.json()) as {
      wearer: WearerProfile;
      location?: WearerLocationState;
      dailyMetrics?: DailyHealthMetric[];
      incidents: Incident[];
      decisionLogs: DecisionLogEntry[];
      dailyAiSpendUsd: number;
      dailyAiBudgetUsd: number;
    };
    setWearer(data.wearer);
    saveCachedWearer(data.wearer);
    if (data.location) setWearerLocation(data.location);
    if (data.dailyMetrics) setDailyMetrics(data.dailyMetrics);
    setIncidents(data.incidents);
    setDecisionLogs(data.decisionLogs);
    setDailyAiSpendUsd(data.dailyAiSpendUsd);
    setDailyAiBudgetUsd(data.dailyAiBudgetUsd);
    setSelectedIncidentId('');
    setLastDispatchedIncidentId(null);
    setWellbeingView(null);
    setSensorDetailKind(null);
    setAiBrief(null);
  };

  const handleRequestAiBrief = async () => {
    setAiBriefLoading(true);
    try {
      const res = await fetch(apiUrl('/api/v1/ai/health-brief'), {method: 'POST'});
      if (!res.ok) return;
      const data = (await res.json()) as {
        brief?: CaregiverDailyBrief;
        dailyAiSpendUsd?: number;
        dailyAiBudgetUsd?: number;
      };
      if (data.brief) setAiBrief(data.brief);
      if (typeof data.dailyAiSpendUsd === 'number') setDailyAiSpendUsd(data.dailyAiSpendUsd);
      if (typeof data.dailyAiBudgetUsd === 'number') setDailyAiBudgetUsd(data.dailyAiBudgetUsd);
      void triggerSuccessHaptic();
    } finally {
      setAiBriefLoading(false);
    }
  };

  const switchTab = (tab: AppTab) => {
    void triggerImpactHaptic('light');
    setActiveTab(tab);
    setWellbeingView(null);
    setSensorDetailKind(null);
  };

  const openIncidentCount = incidents.filter((i) => i.status === 'open').length;

  return (
    <div className="min-h-dvh flex flex-col bg-[#F6F7F9] text-slate-900">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Responsive Mobile App & Desktop Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => switchTab('bracelet')}
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            TapAid
          </button>

          {/* Desktop Inline Nav */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            <button
              type="button"
              onClick={() => switchTab('bracelet')}
              aria-current={activeTab === 'bracelet' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'bracelet'
                  ? 'border-teal-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <Bluetooth className="h-4 w-4" aria-hidden="true" />
              <span>Bracelet Link</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('family')}
              aria-current={activeTab === 'family' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'family'
                  ? 'border-teal-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              <span>Family Map &amp; Health</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('incidents')}
              aria-current={activeTab === 'incidents' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'incidents'
                  ? 'border-teal-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <BellRing className="h-4 w-4" aria-hidden="true" />
              <span>Incidents ({openIncidentCount})</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('contacts')}
              aria-current={activeTab === 'contacts' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'contacts'
                  ? 'border-teal-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <UserRound className="h-4 w-4" aria-hidden="true" />
              <span>Profile &amp; Contacts</span>
            </button>
          </nav>

          {/* Right Action Zone */}
          <div className="flex items-center gap-2.5 shrink-0 text-xs">
            <span
              className={`hidden lg:inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${
                ble.mode === 'ble_live' ? 'text-teal-700' : 'text-slate-600'
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{ble.mode === 'ble_live' ? 'Linked' : 'Not linked'}</span>
            </span>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => switchTab('incidents')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
              Queue ({openIncidentCount})
            </button>
          </div>
        </div>
      </header>

      {/* Main Mobile & Desktop Content (pb-24 clears the fixed bottom tab bar on mobile) */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-7 space-y-5">
        {activeCancel && (
          <EmergencyCountdownSheet
            activeCancel={activeCancel}
            wearer={wearer}
            onDenyEmergency={handleDenyEmergency}
            onAcceptEmergency={handleAcceptEmergency}
          />
        )}

        {!activeCancel && lastActionNotice && (
          <EmergencyResultBanner
            notice={lastActionNotice}
            canViewIncident={Boolean(lastDispatchedIncidentId) && activeTab !== 'incidents'}
            onViewIncident={() => {
              if (lastDispatchedIncidentId) {
                setSelectedIncidentId(lastDispatchedIncidentId);
              }
              switchTab('incidents');
            }}
          />
        )}

        {activeTab === 'family' &&
          (wellbeingView && wearer.familySharingConsent?.accepted && wearer.familySharingConsent?.shareHealthMetrics ? (
            <WellbeingDetailView
              metric={wellbeingView.metric}
              onChangeMetric={(metric) =>
                setWellbeingView((prev) =>
                  prev ? {...prev, metric} : {metric, date: dailyMetrics[dailyMetrics.length - 1]?.date ?? ''}
                )
              }
              days={dailyMetrics}
              selectedDate={wellbeingView.date || dailyMetrics[dailyMetrics.length - 1]?.date || ''}
              onSelectDate={(date) =>
                setWellbeingView((prev) => (prev ? {...prev, date} : null))
              }
              wearerName={wearer.fullName.trim() || 'Wearer'}
              onBack={() => setWellbeingView(null)}
            />
          ) : (
            <FamilyCaregiverView
              wearer={wearer}
              location={wearerLocation}
              dailyMetrics={dailyMetrics}
              latestSample={ble.latestSample}
              hasLiveTelemetry={ble.samples.length > 0}
              mapsApiKey={mapsApiKey}
              quotaExceeded={gmpQuotaExceeded}
              onUpdateLocation={handleUpdateWearerLocation}
              onSyncLiveSample={handleSyncLiveSampleToMetrics}
              onOpenSettings={() => switchTab('contacts')}
              onOpenWellbeingDetail={(metric, date) =>
                setWellbeingView({
                  metric,
                  date: date ?? dailyMetrics[dailyMetrics.length - 1]?.date ?? '',
                })
              }
              onUpdateFamilySharing={handleUpdateFamilySharing}
              aiBrief={aiBrief}
              aiBriefLoading={aiBriefLoading}
              onRequestAiBrief={handleRequestAiBrief}
            />
          ))}

        {activeTab === 'bracelet' &&
          (sensorDetailKind ? (
            <SensorDetailView
              metric={sensorDetailKind}
              onChangeMetric={setSensorDetailKind}
              wearer={wearer}
              days={dailyMetrics}
              samples={ble.samples}
              latestSample={ble.latestSample}
              incidents={incidents}
              decisionLogs={decisionLogs}
              dailyAiSpendUsd={dailyAiSpendUsd}
              dailyAiBudgetUsd={dailyAiBudgetUsd}
              onOpenSetup={() => switchTab('contacts')}
              onBack={() => setSensorDetailKind(null)}
            />
          ) : (
            <BraceletView
              wearer={wearer}
              bleMode={ble.mode}
              deviceName={ble.deviceName}
              bleError={ble.bleError}
              isBleSupported={ble.isSupported}
              latestSample={ble.latestSample}
              samples={ble.samples}
              offlineQueue={offlineQueue}
              onConnectBle={ble.connectPhysicalBle}
              onDisconnect={ble.disconnect}
              onSyncNvs={handleSyncNvs}
              onFlushOfflineQueue={handleFlushOfflineQueue}
              onOpenSetup={() => switchTab('contacts')}
              onOpenSensorDetail={(kind) => setSensorDetailKind(kind)}
            />
          ))}

        {activeTab === 'incidents' && (
          <IncidentsView
            wearer={wearer}
            incidents={incidents}
            decisionLogs={decisionLogs}
            dailyAiSpendUsd={dailyAiSpendUsd}
            dailyAiBudgetUsd={dailyAiBudgetUsd}
            selectedIncidentId={selectedIncidentId}
            onSelectIncident={setSelectedIncidentId}
            role={role}
            onChangeRole={setRole}
            onRunTriage={handleRunTriage}
            onDecideDraft={handleDecideDraft}
            onAcknowledgeIncident={handleAcknowledgeIncident}
            onEscalateIncident={handleEscalateIncident}
          />
        )}

        {activeTab === 'contacts' && (
          <ContactsView
            wearer={wearer}
            pushNotifications={{
              permission: pushNotifications.permission,
              isEnabled: pushNotifications.isEnabled,
              isLoading: pushNotifications.isLoading,
              error: pushNotifications.error,
              onEnable: pushNotifications.enableAlerts,
              onDisable: pushNotifications.disableAlerts,
            }}
            onSaveConfig={handleSaveWearerConfig}
            onSignConsent={handleSignConsent}
            onResetWorkspace={handleResetWorkspace}
          />
        )}
      </main>

      <OfflineIndicator />

      {/* Mobile Native Bottom Tab Bar (Thumb-Zone Navigation) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe grid grid-cols-4 h-16"
      >
        <button
          type="button"
          onClick={() => switchTab('bracelet')}
          aria-current={activeTab === 'bracelet' ? 'page' : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
            activeTab === 'bracelet' ? 'text-teal-700 font-semibold' : 'text-slate-500 font-medium'
          }`}
        >
          <Bluetooth className="h-5 w-5" aria-hidden="true" />
          <span className="text-[11px] tracking-tight">Bracelet</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('family')}
          aria-current={activeTab === 'family' ? 'page' : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
            activeTab === 'family' ? 'text-teal-700 font-semibold' : 'text-slate-500 font-medium'
          }`}
        >
          <HeartHandshake className="h-5 w-5" aria-hidden="true" />
          <span className="text-[11px] tracking-tight">Family</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('incidents')}
          aria-current={activeTab === 'incidents' ? 'page' : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
            activeTab === 'incidents' ? 'text-teal-700 font-semibold' : 'text-slate-500 font-medium'
          }`}
        >
          <BellRing className="h-5 w-5" aria-hidden="true" />
          <span className="text-[11px] tracking-tight">
            {openIncidentCount > 0 ? `Incidents (${openIncidentCount})` : 'Incidents'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('contacts')}
          aria-current={activeTab === 'contacts' ? 'page' : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
            activeTab === 'contacts' ? 'text-teal-700 font-semibold' : 'text-slate-500 font-medium'
          }`}
        >
          <UserRound className="h-5 w-5" aria-hidden="true" />
          <span className="text-[11px] tracking-tight">Profile</span>
        </button>
      </nav>
    </div>
  );
}
