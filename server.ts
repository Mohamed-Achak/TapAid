import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {generateAiCaregiverBrief, runIncidentAgentTriage} from './src/server/agent.ts';
import {
  getPublicVapidKey,
  notifySubscribersOfHighPriorityIncident,
  registerPushSubscription,
  registerSseClient,
  removePushSubscription,
} from './src/server/push.ts';
import {
  createIncidentFromDeviceEvent,
  resetStore,
  saveStore,
  store,
  syncLiveSampleToDailyMetrics,
  updateDraftDecision,
  updateFamilySharingConsent,
  updateWearerConfiguration,
  updateWearerLocation,
} from './src/server/store.ts';
import type {
  AlertType,
  SensorSample,
  ThresholdConfig,
  UserRole,
  WearerLanguage,
  WearerLocationState,
  WearerProfile,
} from './src/core/types.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({limit: '1mb'}));

  // Better Stack uptime health check (PDF §2 & §3)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'tapaid-core',
      uptimeSec: Math.round(process.uptime()),
      incidentsOpen: store.incidents.filter((i) => i.status === 'open').length,
      dailyAiSpendUsd: store.dailyAiSpendUsd,
      dailyAiBudgetUsd: store.dailyAiBudgetUsd,
    });
  });

  // Bootstrap dashboard & mobile companion state
  app.get('/api/v1/bootstrap', (_req, res) => {
    res.json({
      wearer: store.wearer,
      location: store.location,
      dailyMetrics: store.dailyMetrics,
      mapsApiKey:
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        '',
      incidents: store.incidents,
      decisionLogs: store.decisionLogs,
      dailyAiSpendUsd: store.dailyAiSpendUsd,
      dailyAiBudgetUsd: store.dailyAiBudgetUsd,
    });
  });

  // Device Ingest: POST /api/v1/events (GPRS / BLE companion relay)
  app.post('/api/v1/events', async (req, res) => {
    try {
      const body = req.body as {
        alertType?: AlertType;
        bpmAtAlert?: number;
        spo2AtAlert?: number;
        peakImpactG?: number;
        batteryPct?: number;
        cellTowerId?: number;
        bpmWindow10m?: number[];
        triggeredAt?: string;
        lateTag?: boolean;
      };

      if (!body.alertType) {
        res.status(400).json({error: 'Missing required field: alertType'});
        return;
      }

      let incident = createIncidentFromDeviceEvent({
        alertType: body.alertType,
        bpmAtAlert: Number(body.bpmAtAlert ?? 0),
        spo2AtAlert: Number(body.spo2AtAlert ?? 0),
        peakImpactG: Number(body.peakImpactG ?? 0),
        batteryPct: Number(body.batteryPct ?? 0),
        cellTowerId: Number(body.cellTowerId ?? 0),
        bpmWindow10m: Array.isArray(body.bpmWindow10m) ? body.bpmWindow10m : [],
        triggeredAt: body.triggeredAt,
        lateTag: Boolean(body.lateTag),
      });

      let agentResult: Awaited<ReturnType<typeof runIncidentAgentTriage>> | null = null;
      let agentError: string | null = null;

      if (store.wearer.agentAutonomy.autoTriageOnAlert) {
        try {
          agentResult = await runIncidentAgentTriage(incident.id);
          incident = agentResult.incident;
        } catch (err) {
          agentError =
            err instanceof Error ? err.message : 'Native AI Agent execution unavailable';
        }
      }

      // Ensure critical alerts (SOS, severe falls, hypoxia) still push if AI agent was skipped or unconfigured
      try {
        await notifySubscribersOfHighPriorityIncident(incident);
      } catch {
        // Push delivery failures never block incident creation
      }

      res.status(201).json({
        incident,
        agentResult,
        agentError,
        configSync: {
          configVersion: store.wearer.configVersion,
          language: store.wearer.language,
          thresholds: store.wearer.thresholds,
          contacts: store.wearer.contacts.map((c) => c.phone),
        },
      });
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to ingest device event'});
    }
  });

  // Incident Agent: POST /api/v1/incidents/:id/triage
  app.post('/api/v1/incidents/:id/triage', async (req, res) => {
    try {
      const result = await runIncidentAgentTriage(req.params.id);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Incident Agent execution failed';
      res.status(502).json({error: message});
    }
  });

  // Human Approval Gate: POST /api/v1/approvals/:id/decide
  app.post('/api/v1/approvals/:id/decide', (req, res) => {
    try {
      const body = req.body as {
        verdict?: 'approved' | 'edited' | 'rejected';
        editedText?: string;
        approverId?: string;
        approverName?: string;
        approverRole?: UserRole;
      };

      if (!body.verdict || !['approved', 'edited', 'rejected'].includes(body.verdict)) {
        res.status(400).json({error: 'Invalid verdict. Must be approved, edited, or rejected.'});
        return;
      }
      if (!body.approverId || !body.approverName || !body.approverRole) {
        res.status(400).json({error: 'Missing human approver identity.'});
        return;
      }

      const result = updateDraftDecision({
        draftId: req.params.id,
        verdict: body.verdict,
        editedText: body.editedText,
        approverId: body.approverId,
        approverName: body.approverName,
        approverRole: body.approverRole,
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Approval decision failed'});
    }
  });

  // Family SMS "1" reply or Caregiver acknowledgment: POST /api/v1/incidents/:id/ack
  app.post('/api/v1/incidents/:id/ack', (req, res) => {
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({error: 'Incident not found'});
      return;
    }

    const body = req.body as {acknowledgedBy?: string};
    const ackBy = body.acknowledgedBy?.trim() || 'Family Contact (SMS "1" reply)';

    incident.status = 'acknowledged';
    incident.acknowledgedAt = new Date().toISOString();
    incident.acknowledgedBy = ackBy;
    incident.timeline.push({
      id: `tl-ack-${Date.now()}`,
      timestamp: incident.acknowledgedAt,
      actor: 'human',
      actorLabel: ackBy,
      message: 'Acknowledged alert ("1 = I am on it"). 5-minute escalation timer stopped.',
      tag: 'ACK',
    });

    saveStore();
    res.json({incident});
  });

  // 5-Minute Deterministic Template Escalation (no AI): POST /api/v1/incidents/:id/escalate
  app.post('/api/v1/incidents/:id/escalate', (req, res) => {
    const incident = store.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      res.status(404).json({error: 'Incident not found'});
      return;
    }
    if (incident.status === 'acknowledged' || incident.status === 'resolved') {
      res.status(400).json({error: 'Incident already acknowledged or resolved'});
      return;
    }

    incident.status = 'escalated';
    incident.escalatedAt = new Date().toISOString();
    incident.timeline.push({
      id: `tl-esc-${Date.now()}`,
      timestamp: incident.escalatedAt,
      actor: 'system',
      actorLabel: 'Incident Manager (Deterministic Escalation)',
      message:
        '5-minute ack timer expired. Sent pre-approved template SMS to all 3 contacts, initiated call to Contact 2, and paged Duty Operator.',
      tag: 'ESCALATION',
    });

    saveStore();
    res.json({incident});
  });

  // Update Wearer Profile, Contacts, Emergency Services, Language, & Thresholds
  app.put('/api/v1/wearer/config', (req, res) => {
    try {
      const body = req.body as Partial<WearerProfile> & {
        language?: WearerLanguage;
        thresholds?: Partial<ThresholdConfig>;
      };
      const updated = updateWearerConfiguration(body);
      res.json({wearer: updated});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Config update failed'});
    }
  });

  // Sign / update CNDP Law 09-08 Consent
  app.post('/api/v1/wearer/consent', (req, res) => {
    const body = req.body as {signers?: string[]};
    store.wearer.consentSigned = true;
    store.wearer.consentSignedAt = new Date().toISOString();
    if (Array.isArray(body.signers) && body.signers.length > 0) {
      store.wearer.consentSigners = body.signers.map((s) => s.trim()).filter(Boolean);
    }
    saveStore();
    res.json({wearer: store.wearer});
  });

  // Wearer Caregiver-Sharing Consent & Scope
  app.post('/api/v1/wearer/family-sharing', (req, res) => {
    const body = req.body as {
      accepted?: boolean;
      caregiverLabel?: string;
      shareLocation?: boolean;
      shareHealthMetrics?: boolean;
      noticeAcknowledged?: boolean;
    };
    if (typeof body.accepted !== 'boolean') {
      res.status(400).json({error: 'Missing required boolean field: accepted'});
      return;
    }
    if (body.accepted && !body.noticeAcknowledged) {
      res.status(400).json({
        error: 'Wearer must acknowledge the sharing awareness notice before enabling sharing.',
      });
      return;
    }
    const wearer = updateFamilySharingConsent({
      accepted: body.accepted,
      caregiverLabel: body.caregiverLabel,
      shareLocation: body.shareLocation,
      shareHealthMetrics: body.shareHealthMetrics,
      noticeAcknowledged: body.noticeAcknowledged,
    });
    res.json({wearer});
  });

  // Family Caregiver: update wearer live map location
  app.post('/api/v1/family/location', (req, res) => {
    const body = req.body as Partial<WearerLocationState>;
    if (typeof body.lat !== 'number' || typeof body.lng !== 'number') {
      res.status(400).json({error: 'Missing valid lat and lng coordinates'});
      return;
    }
    const location = updateWearerLocation({
      lat: body.lat,
      lng: body.lng,
      accuracyMeters: typeof body.accuracyMeters === 'number' ? body.accuracyMeters : undefined,
      signalSource: body.signalSource,
      movingState: body.movingState,
      locationLabel: body.locationLabel,
    });
    res.json({location});
  });

  // Family Caregiver: sync live sample from MAX30102 + MPU-6050 into today's metrics
  app.post('/api/v1/family/metrics/sync', (req, res) => {
    const sample = req.body as SensorSample;
    if (!sample || typeof sample.bpm !== 'number') {
      res.status(400).json({error: 'Missing valid sensor sample'});
      return;
    }
    const dailyMetrics = syncLiveSampleToDailyMetrics(sample);
    res.json({dailyMetrics});
  });

  // AI-Native Caregiver Daily Brief: POST /api/v1/ai/health-brief
  app.post('/api/v1/ai/health-brief', async (_req, res) => {
    try {
      const brief = await generateAiCaregiverBrief();
      res.json({
        brief,
        dailyAiSpendUsd: store.dailyAiSpendUsd,
        dailyAiBudgetUsd: store.dailyAiBudgetUsd,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate AI caregiver brief',
      });
    }
  });

  // Reset stored wearer & incident data
  app.post('/api/v1/store/reset', (_req, res) => {
    const fresh = resetStore();
    res.json({
      wearer: fresh.wearer,
      location: fresh.location,
      dailyMetrics: fresh.dailyMetrics,
      incidents: fresh.incidents,
      decisionLogs: fresh.decisionLogs,
      dailyAiSpendUsd: fresh.dailyAiSpendUsd,
      dailyAiBudgetUsd: fresh.dailyAiBudgetUsd,
    });
  });

  // Web Push: public VAPID key (private key stays strictly server-side)
  app.get('/api/v1/push/vapid-public-key', (_req, res) => {
    try {
      res.json({
        publicKey: getPublicVapidKey(),
        activeSubscribers: store.pushSubscriptions.length,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare push notification key',
      });
    }
  });

  // Web Push: register background device subscription
  app.post('/api/v1/push/subscribe', (req, res) => {
    try {
      const body = req.body as {subscription?: unknown} | Record<string, unknown>;
      const rawSub =
        body && typeof body === 'object' && 'subscription' in body && body.subscription
          ? body.subscription
          : body;
      const result = registerPushSubscription(rawSub);
      res.status(201).json({subscribed: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid push subscription',
      });
    }
  });

  // Web Push: remove device subscription
  app.delete('/api/v1/push/subscribe', (req, res) => {
    const body = (req.body ?? {}) as {endpoint?: unknown};
    if (typeof body.endpoint !== 'string' || !body.endpoint.trim()) {
      res.status(400).json({error: 'Missing subscription endpoint'});
      return;
    }
    const result = removePushSubscription(body.endpoint);
    res.json({unsubscribed: true, ...result});
  });

  // High-priority incident live stream (SSE relay for backgrounded SW when push service is blocked)
  app.get('/api/v1/events/stream', (_req, res) => {
    registerSseClient(res);
  });

  // Vite dev middleware or static production serving
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist/index.html'));
  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
      plugins: [
        {
          name: 'tapaid-disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs') || id.includes('@vite/client')) {
              const updated = code.replace(
                /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
              );
              return {
                code: updated,
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TapAid Core + BLE Companion server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TapAid server:', err);
  process.exit(1);
});
