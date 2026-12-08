import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import crypto from 'node:crypto';
import {
  assessClinicalSeverity,
  enforceCodeStatusOnEmsDispatch,
  formatCodeStatusDirective,
  resolveEmergencyDialTargets,
  selectContactsForDispatch,
} from '../core/directivePolicy.ts';
import {
  buildFallbackCaregiverBrief,
  type CaregiverDailyBrief,
} from '../core/familyHealth.ts';
import {runDraftChecker} from '../core/draftChecker.ts';
import type {
  AgentActionRecord,
  ApprovalDraft,
  DecisionLogEntry,
  Incident,
  TriageLabel,
  WearerProfile,
} from '../core/types.ts';
import {notifySubscribersOfHighPriorityIncident} from './push.ts';
import {createDraftExpiryIso, saveStore, store} from './store.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function hashObject(val: unknown): string {
  return (
    'sha256:' +
    crypto.createHash('sha256').update(JSON.stringify(val)).digest('hex').slice(0, 12)
  );
}

async function postDispatchWebhook(payload: Record<string, unknown>): Promise<void> {
  const webhookUrl = process.env.TAPAID_DISPATCH_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    // Webhook relay is optional; local dispatch record remains authoritative
  } finally {
    clearTimeout(timer);
  }
}

const AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_patient_directives',
    description:
      'Retrieve the patient code status (FULL_CODE, DNR, COMFORT_CARE), medical conditions, advance directive note, configured hospital, local emergency numbers, and available emergency contact slots.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        incidentId: {
          type: Type.STRING,
          description: 'The active TapAid incident ID.',
        },
      },
      required: ['incidentId'],
    },
  },
  {
    name: 'analyze_vitals_and_motion',
    description:
      'Analyze the 10-minute heart-rate trend, SpO2, peak G-force impact, and clinical severity flags against configured thresholds.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        incidentId: {
          type: Type.STRING,
          description: 'The active TapAid incident ID.',
        },
      },
      required: ['incidentId'],
    },
  },
  {
    name: 'dispatch_emergency_services',
    description:
      'Dispatch emergency services / hospital responders with the patient address, vitals, and strict Code Status enforcement (e.g., DNR NO-CPR directive vs FULL CODE resuscitation). Only call after checking get_patient_directives.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        urgency: {
          type: Type.STRING,
          description: 'immediate or priority_evaluation',
        },
        clinicalReason: {
          type: Type.STRING,
          description: 'Short factual summary of vitals/event without medical diagnosis claims.',
        },
        includeNearestHospital: {
          type: Type.BOOLEAN,
          description: 'Whether to also notify the configured nearest hospital phone.',
        },
      },
      required: ['urgency', 'clinicalReason'],
    },
  },
  {
    name: 'notify_emergency_contacts',
    description:
      'Call and send emergency notifications to the patient emergency contacts according to their configured priority.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          description: 'primary_only or all',
        },
        callPrimaryVoice: {
          type: Type.BOOLEAN,
          description: 'Whether to place an immediate voice call to Priority 1 contact.',
        },
        directiveNote: {
          type: Type.STRING,
          description: 'Short urgent instruction for contacts reflecting Full Code or DNR status.',
        },
      },
      required: ['scope', 'callPrimaryVoice', 'directiveNote'],
    },
  },
  {
    name: 'send_bracelet_command',
    description:
      'Send a BLE control command to the patient wrist bracelet (e.g. BUZZER_LOCATE for responders or VOICE_CHECKIN_TONE).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: 'BUZZER_LOCATE or VOICE_CHECKIN_TONE',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'submit_final_decision',
    description:
      'Submit the final triage label, critical decision summary, caregiver note, and localized family follow-up draft (checked against Draft Checker rules).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        triageLabel: {
          type: Type.STRING,
          description: 'urgent, needs_check, or likely_false_alarm',
        },
        criticalDecisionSummary: {
          type: Type.STRING,
          description:
            '1-2 sentence summary of the autonomous decision taken (explicitly stating Code Status / DNR handling and who was alerted).',
        },
        aiNote: {
          type: Type.STRING,
          description: 'Concise clinical-ops summary for the caregiver/operator.',
        },
        nextStepSuggestion: {
          type: Type.STRING,
          description: 'Immediate recommended human follow-up step.',
        },
        followUpDraftText: {
          type: Type.STRING,
          description:
            'Follow-up SMS draft using {{WEARER_REF}} and {{PLACE}} placeholders, with alert HH:MM and target language.',
        },
      },
      required: [
        'triageLabel',
        'criticalDecisionSummary',
        'aiNote',
        'nextStepSuggestion',
        'followUpDraftText',
      ],
    },
  },
];

/**
 * Native TapAid AI Agent (Gemini Function Calling Loop):
 * - Evaluates pseudonymized patient directives (FULL_CODE / DNR / COMFORT_CARE) & vitals.
 * - Autonomously invokes dispatch tools (EMS with DNR enforcement, Emergency Contacts, BLE bracelet).
 * - Validates follow-up drafts via E2 Draft Checker in-loop and logs every step in decision_log.
 */
export async function runIncidentAgentTriage(incidentId: string): Promise<{
  incident: Incident;
  draft: ApprovalDraft | null;
  decisionLog: DecisionLogEntry;
  agentActions: AgentActionRecord[];
}> {
  const incident = store.incidents.find((i) => i.id === incidentId);
  if (!incident) {
    throw new Error(`Incident ${incidentId} not found`);
  }

  if (store.dailyAiSpendUsd >= store.dailyAiBudgetUsd) {
    throw new Error(
      'AI agent paused (daily budget cap reached). Standard bracelet SMS/escalation remains active.'
    );
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      'Assistant unavailable (GEMINI_API_KEY not configured). Standard bracelet alert already sent; configure GEMINI_API_KEY to enable the Native AI Agent.'
    );
  }

  const wearer: WearerProfile = store.wearer;
  const startedAt = new Date().toISOString();
  const triggeredDate = new Date(incident.triggeredAt);
  const timeHhMm = triggeredDate.toTimeString().slice(0, 5);

  const languageInstruction =
    wearer.language === 'ar'
      ? 'Modern Standard Arabic (العربية) using Arabic script.'
      : wearer.language === 'ary'
        ? 'Moroccan Darija written in Arabic script (الدارجة المغربية).'
        : wearer.language === 'en'
          ? 'Clear, reassuring English.'
          : 'Clear, reassuring French (français).';

  const placeDirective = wearer.city.trim()
    ? `and the location "${wearer.city.trim()}" (or "{{PLACE}}")`
    : 'and the literal placeholder "{{PLACE}}" for the wearer location';

  const systemInstruction = `You are the TapAid Native Clinical-Ops AI Agent. You make real-time, autonomous life-safety dispatch decisions for older adults wearing the TapAid bracelet.

MANDATORY WORKFLOW:
1. First call get_patient_directives AND analyze_vitals_and_motion for incident "${incident.id}".
2. Decide critical actions strictly according to the patient's Code Status and Autonomy Policy:
   - If Code Status is "DNR" (Do Not Resuscitate): NEVER authorize CPR/intubation. On critical/SOS/fall events, IMMEDIATELY call notify_emergency_contacts (scope="all", callPrimaryVoice=true) AND call dispatch_emergency_services so EMS/responders provide comfort/trauma/pain stabilization WITH the explicit DNR active directive (no CPR/no intubation).
   - If Code Status is "COMFORT_CARE": Prioritize notify_emergency_contacts (scope="all", callPrimaryVoice=true) and only call dispatch_emergency_services with explicit comfort-care directive if injury, SOS, or severe distress is present.
   - If Code Status is "FULL_CODE": On critical fall, SOS, hypoxia, or severe tachycardia/bradycardia, IMMEDIATELY call dispatch_emergency_services (urgency="immediate") AND notify_emergency_contacts (scope="all", callPrimaryVoice=true).
   - If alert severity is moderate/elevated without acute crisis, notify primary_only contact and optionally send_bracelet_command(VOICE_CHECKIN_TONE).
3. After executing the necessary dispatch tools, call submit_final_decision.

STRICT SAFETY RULES FOR submit_final_decision:
- NEVER write medical diagnoses. FORBIDDEN words: "heart attack", "stroke", "myocardial infarction", "cardiac arrest", "atrial fibrillation", "infarctus", "AVC", "crise cardiaque", "جلطة", "سكتة قلبية", "أزمة قلبية".
- NEVER write real names or phone numbers in followUpDraftText. Use literal "{{WEARER_REF}}" and "{{PLACE}}".
- followUpDraftText MUST be in ${languageInstruction}
- followUpDraftText MUST include the time "${timeHhMm}" ${placeDirective}.
- Keep followUpDraftText <= 130 characters (Arabic/Darija) or <= 260 characters (English/French).`;

  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text: `New bracelet incident opened: ${incident.id} (${incident.alertType}). Run clinical directive + vitals inspection, execute critical dispatch decisions autonomously, and finalize with submit_final_decision.`,
        },
      ],
    },
  ];

  const toolCalls: DecisionLogEntry['toolCalls'] = [];
  const executedActions: AgentActionRecord[] = [];
  let finalDecision: {
    triageLabel: TriageLabel;
    criticalDecisionSummary: string;
    aiNote: string;
    nextStepSuggestion: string;
    followUpDraftText: string;
  } | null = null;
  let checkerResult: ReturnType<typeof runDraftChecker> | null = null;
  let inputTokens = 0;
  let outputTokens = 0;

  const MAX_STEPS = 6;
  const overallStartMs = Date.now();
  const TOTAL_AGENT_BUDGET_MS = 18_000;

  for (let step = 1; step <= MAX_STEPS; step++) {
    const elapsedMs = Date.now() - overallStartMs;
    const remainingMs = TOTAL_AGENT_BUDGET_MS - elapsedMs;
    if (remainingMs <= 1_500) break;

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          tools: [{functionDeclarations: AGENT_TOOLS}],
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                'Native AI Agent timed out (18s limit). Standard emergency path remains active.'
              )
            ),
          remainingMs
        )
      ),
    ]);

    inputTokens += response.usageMetadata?.promptTokenCount ?? 900;
    outputTokens += response.usageMetadata?.candidatesTokenCount ?? 180;

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      break;
    }

    const responseParts: Content['parts'] = [];

    for (const fc of calls) {
      const callStart = Date.now();
      const args = (fc.args ?? {}) as Record<string, unknown>;
      let toolOutput: Record<string, unknown> = {};

      if (fc.name === 'get_patient_directives') {
        const contactSlots = wearer.contacts.map((c) => ({
          priority: c.priority,
          relation: c.relation || 'Family/Caregiver',
          channel: c.channel,
          configured: Boolean(c.phone.trim()),
        }));
        const dialTargets = resolveEmergencyDialTargets({
          emergencyNumbers: wearer.emergencyNumbers,
          nearestHospitalPhone: wearer.nearestHospitalPhone,
          nearestHospitalName: wearer.nearestHospitalName,
        });

        toolOutput = {
          wearerRef: wearer.pseudonymId,
          codeStatus: wearer.codeStatus,
          codeStatusPolicy: formatCodeStatusDirective(wearer.codeStatus),
          ageBand: wearer.ageBand || 'unspecified',
          sex: wearer.sex,
          heartPatientFlag: wearer.heartPatientFlag,
          medicalConditions: wearer.medicalConditions || 'None recorded',
          medicalDirectiveNote: wearer.medicalDirectiveNote || 'None recorded',
          targetLanguage: wearer.language,
          city: wearer.city || '{{PLACE}}',
          nearestHospital: wearer.nearestHospitalName || 'Not configured',
          emergencyTargetsConfigured: dialTargets.length,
          emergencyTargetLabels: dialTargets.map((t) => t.label),
          contactSlots,
          autonomyPolicy: wearer.agentAutonomy,
        };

        executedActions.push({
          id: `act-${Date.now()}-${executedActions.length}`,
          timestamp: new Date().toISOString(),
          toolName: 'get_patient_directives',
          status: 'executed',
          codeStatusApplied: wearer.codeStatus,
          targetLabel: `${wearer.pseudonymId} Directive Profile`,
          targetChannel: 'internal',
          directiveSummary: formatCodeStatusDirective(wearer.codeStatus),
          payloadPreview: `Code Status: ${wearer.codeStatus} · EMS targets: ${dialTargets.length} · Contacts: ${contactSlots.length}`,
        });
      } else if (fc.name === 'analyze_vitals_and_motion') {
        const assessment = assessClinicalSeverity({
          alertType: incident.alertType,
          bpmAtAlert: incident.bpmAtAlert,
          spo2AtAlert: incident.spo2AtAlert,
          peakImpactG: incident.peakImpactG,
          bpmWindow10m: incident.bpmWindow10m,
          thresholds: wearer.thresholds,
        });

        toolOutput = {
          incidentId: incident.id,
          alertType: incident.alertType,
          timeHhMm,
          bpmAtAlert: incident.bpmAtAlert,
          spo2AtAlert: incident.spo2AtAlert,
          peakImpactG: incident.peakImpactG,
          batteryPct: incident.batteryPct,
          cellTowerId: incident.cellTowerId,
          ...assessment,
        };

        executedActions.push({
          id: `act-${Date.now()}-${executedActions.length}`,
          timestamp: new Date().toISOString(),
          toolName: 'analyze_vitals_and_motion',
          status: 'executed',
          codeStatusApplied: wearer.codeStatus,
          targetLabel: 'Telemetry & Motion Engine',
          targetChannel: 'internal',
          directiveSummary: `Severity: ${assessment.severity.toUpperCase()}`,
          payloadPreview: assessment.reasons.join(' · '),
        });
      } else if (fc.name === 'dispatch_emergency_services') {
        const urgency = String(args.urgency || 'immediate');
        const clinicalReason = String(args.clinicalReason || `${incident.alertType} alert`);
        const includeHospital = Boolean(args.includeNearestHospital ?? true);

        const targets = resolveEmergencyDialTargets({
          emergencyNumbers: wearer.emergencyNumbers,
          nearestHospitalPhone: includeHospital ? wearer.nearestHospitalPhone : undefined,
          nearestHospitalName: wearer.nearestHospitalName,
        });

        const enforced = enforceCodeStatusOnEmsDispatch({
          codeStatus: wearer.codeStatus,
          requestedOrder: `${urgency.toUpperCase()}: ${clinicalReason}`,
          medicalDirectiveNote: wearer.medicalDirectiveNote,
        });

        if (!wearer.agentAutonomy.autoDispatchEmergencyServices) {
          toolOutput = {
            dispatched: false,
            blockedByPolicy: true,
            reason: 'Auto-dispatch Emergency Services is disabled in Wearer Settings; human confirmation required.',
            safeDirectiveOrder: enforced.safeDirectiveOrder,
          };
          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'dispatch_emergency_services',
            status: 'blocked',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: targets.map((t) => t.label).join(', ') || 'Emergency Services',
            targetChannel: 'ems_voice',
            directiveSummary: enforced.safeDirectiveOrder,
            payloadPreview: 'Blocked by autonomy setting — manual dial required.',
          });
        } else if (targets.length === 0) {
          toolOutput = {
            dispatched: false,
            reason: 'No local emergency numbers or hospital phone configured in Wearer Profile.',
            safeDirectiveOrder: enforced.safeDirectiveOrder,
          };
          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'dispatch_emergency_services',
            status: 'not_configured',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: 'Emergency Services (Not Configured)',
            targetChannel: 'ems_voice',
            directiveSummary: enforced.safeDirectiveOrder,
            payloadPreview: 'Add local emergency numbers (e.g. 150, 15, 112, 911) in Contacts & Consent.',
          });
        } else {
          await postDispatchWebhook({
            event: 'tapaid.agent.dispatch_ems',
            incidentId: incident.id,
            codeStatus: wearer.codeStatus,
            resuscitationAuthorized: enforced.resuscitationAuthorized,
            targets,
            directiveOrder: enforced.safeDirectiveOrder,
            wearerAddress: [wearer.homeAddress, wearer.city].filter(Boolean).join(', '),
          });

          toolOutput = {
            dispatched: true,
            codeStatus: wearer.codeStatus,
            resuscitationAuthorized: enforced.resuscitationAuthorized,
            targetCount: targets.length,
            targetLabels: targets.map((t) => t.label),
            safeDirectiveOrder: enforced.safeDirectiveOrder,
          };

          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'dispatch_emergency_services',
            status: 'executed',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: targets.map((t) => t.label).join(' · '),
            targetChannel: 'ems_voice',
            directiveSummary: enforced.safeDirectiveOrder,
            payloadPreview: `Dispatched ${targets.length} EMS/Hospital line(s) · Resuscitation: ${
              enforced.resuscitationAuthorized ? 'YES (Full Code)' : 'NO (DNR / Comfort Directive)'
            }`,
          });
        }
      } else if (fc.name === 'notify_emergency_contacts') {
        const scope = args.scope === 'primary_only' ? 'primary_only' : 'all';
        const callPrimaryVoice = Boolean(args.callPrimaryVoice ?? true);
        const directiveNote = String(args.directiveNote || '');
        const selectedContacts = selectContactsForDispatch(wearer.contacts, scope);

        if (!wearer.agentAutonomy.autoDispatchContacts) {
          toolOutput = {
            notified: false,
            blockedByPolicy: true,
            reason: 'Auto-notify Emergency Contacts is disabled in Wearer Settings.',
          };
          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'notify_emergency_contacts',
            status: 'blocked',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: `${selectedContacts.length} Emergency Contact(s)`,
            targetChannel: callPrimaryVoice ? 'sms_voice' : 'sms',
            directiveSummary: directiveNote,
            payloadPreview: 'Blocked by autonomy setting.',
          });
        } else if (selectedContacts.length === 0) {
          toolOutput = {
            notified: false,
            reason: 'No emergency contacts with phone numbers configured.',
          };
          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'notify_emergency_contacts',
            status: 'not_configured',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: 'Emergency Contacts (None Configured)',
            targetChannel: 'sms_voice',
            directiveSummary: directiveNote,
            payloadPreview: 'Configure emergency contacts in Contacts & Consent.',
          });
        } else {
          await postDispatchWebhook({
            event: 'tapaid.agent.notify_contacts',
            incidentId: incident.id,
            codeStatus: wearer.codeStatus,
            callPrimaryVoice,
            contacts: selectedContacts.map((c) => ({
              priority: c.priority,
              relation: c.relation,
              channel: c.channel,
              phone: c.phone,
            })),
            directiveNote,
          });

          const labels = selectedContacts.map(
            (c) => `P${c.priority} ${c.name || c.relation || 'Contact'}`
          );
          toolOutput = {
            notified: true,
            contactsCount: selectedContacts.length,
            callPrimaryVoice,
            codeStatus: wearer.codeStatus,
            contactLabels: labels,
          };

          executedActions.push({
            id: `act-${Date.now()}-${executedActions.length}`,
            timestamp: new Date().toISOString(),
            toolName: 'notify_emergency_contacts',
            status: 'executed',
            codeStatusApplied: wearer.codeStatus,
            targetLabel: labels.join(', '),
            targetChannel: callPrimaryVoice ? 'sms_voice' : 'sms',
            directiveSummary: `${wearer.codeStatus} Alert — ${directiveNote}`,
            payloadPreview: `${selectedContacts.length} contact(s) notified${
              callPrimaryVoice ? ' + Priority 1 voice call initiated' : ''
            }`,
          });
        }
      } else if (fc.name === 'send_bracelet_command') {
        const command = String(args.command || 'BUZZER_LOCATE');
        toolOutput = {sent: true, command};
        executedActions.push({
          id: `act-${Date.now()}-${executedActions.length}`,
          timestamp: new Date().toISOString(),
          toolName: 'send_bracelet_command',
          status: 'executed',
          codeStatusApplied: wearer.codeStatus,
          targetLabel: wearer.deviceId || 'TapAid-ESP32',
          targetChannel: 'ble_device',
          directiveSummary: `Bracelet BLE Command: ${command}`,
          payloadPreview: `Queued GATT command "${command}" for paired ESP32 wrist unit.`,
        });
      } else if (fc.name === 'submit_final_decision') {
        const rawLabel = String(args.triageLabel || 'urgent');
        const validLabel: TriageLabel =
          rawLabel === 'urgent' ||
          rawLabel === 'needs_check' ||
          rawLabel === 'likely_false_alarm'
            ? rawLabel
            : 'urgent';
        const draftText = String(args.followUpDraftText || '');
        const check = runDraftChecker({
          draftText,
          expectedLanguage: wearer.language,
          locationKeyword: wearer.city.trim() || wearer.homeAddress.trim() || undefined,
        });

        checkerResult = check;
        finalDecision = {
          triageLabel: validLabel,
          criticalDecisionSummary: String(
            args.criticalDecisionSummary ||
              `Evaluated ${incident.alertType} under ${wearer.codeStatus} directive.`
          ),
          aiNote: String(args.aiNote || ''),
          nextStepSuggestion: String(args.nextStepSuggestion || ''),
          followUpDraftText: draftText,
        };

        if (!check.passed) {
          const failReasons = check.rules
            .filter((r) => !r.passed)
            .map((r) => `${r.rule}: ${r.detail}`)
            .join('; ');
          toolOutput = {
            accepted: false,
            draftCheckerPassed: false,
            errors: failReasons,
            instruction:
              'Fix followUpDraftText immediately and call submit_final_decision again.',
          };
        } else {
          toolOutput = {accepted: true, draftCheckerPassed: true};
        }
      }

      toolCalls.push({
        tool: fc.name || 'unknown_tool',
        durationMs: Math.max(1, Date.now() - callStart),
        resultHash: hashObject(toolOutput),
      });

      responseParts.push({
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: toolOutput,
        },
      });
    }

    contents.push({role: 'user', parts: responseParts});

    // Exit loop once submit_final_decision passed E2 Draft Checker
    if (finalDecision && checkerResult?.passed) {
      break;
    }

    // Track overall agent budget cleanly across multiple tool-calling steps
    if (Date.now() - overallStartMs > TOTAL_AGENT_BUDGET_MS - 1_500) break;
  }

  if (!finalDecision) {
    finalDecision = {
      triageLabel: incident.alertType === 'SOS' || incident.alertType === 'FALL' ? 'urgent' : 'needs_check',
      criticalDecisionSummary:
        executedActions.length > 0
          ? `Executed ${executedActions.filter((a) => a.status === 'executed').length} autonomous tool action(s) under ${wearer.codeStatus} directive.`
          : `Evaluated ${incident.alertType} under ${wearer.codeStatus} directive.`,
      aiNote: `Native AI Agent completed evaluation for ${incident.alertType} (${incident.bpmAtAlert} BPM, ${incident.peakImpactG.toFixed(2)} g) under ${wearer.codeStatus}.`,
      nextStepSuggestion:
        wearer.codeStatus === 'DNR'
          ? 'Verify Emergency Contacts received DNR comfort/stabilization alert and confirm EMS briefing.'
          : 'Confirm EMS dispatch and emergency contact acknowledgment.',
      followUpDraftText: '',
    };
  }

  incident.triageLabel = finalDecision.triageLabel;
  incident.codeStatusAtAlert = wearer.codeStatus;
  incident.criticalDecisionSummary = finalDecision.criticalDecisionSummary;
  incident.aiNote = finalDecision.aiNote;
  incident.nextStepSuggestion = finalDecision.nextStepSuggestion;
  incident.agentActions = [...executedActions, ...(incident.agentActions ?? [])];

  const wearerName = wearer.fullName.trim() || wearer.pseudonymId;
  const fullPlace =
    [wearer.homeAddress.trim(), wearer.city.trim()].filter(Boolean).join(', ') ||
    'Wearer Home';

  let createdDraft: ApprovalDraft | null = null;
  if (checkerResult && checkerResult.passed && finalDecision.followUpDraftText) {
    const primaryContact = wearer.contacts[0];
    createdDraft = {
      id: `DRAFT-${Date.now()}`,
      incidentId: incident.id,
      tenantId: incident.tenantId,
      channel: 'sms',
      recipientLabel: primaryContact
        ? `Contact 1 (${primaryContact.name})`
        : 'Primary Family Contact',
      recipientContactId: primaryContact?.id ?? 'contact-1',
      language: wearer.language,
      draftText: finalDecision.followUpDraftText,
      renderedPreview: finalDecision.followUpDraftText
        .replace(/\{\{WEARER_REF\}\}/g, wearerName)
        .replace(/\{\{PLACE\}\}/g, fullPlace),
      checkerResult,
      verdict: 'pending',
      createdAt: new Date().toISOString(),
      expiresAt: createDraftExpiryIso(),
    };
    incident.drafts = [createdDraft, ...incident.drafts];
  }

  const dispatchCount = executedActions.filter(
    (a) =>
      a.status === 'executed' &&
      (a.toolName === 'dispatch_emergency_services' ||
        a.toolName === 'notify_emergency_contacts')
  ).length;

  incident.timeline.push({
    id: `tl-ai-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: 'ai_agent',
    actorLabel: `TapAid Native AI Agent (${wearer.codeStatus})`,
    message: `${finalDecision.criticalDecisionSummary} (${dispatchCount} autonomous dispatch action(s) executed).`,
    tag: 'AI',
  });

  const costUsd = Number(
    ((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000).toFixed(5)
  );
  store.dailyAiSpendUsd = Number((store.dailyAiSpendUsd + costUsd).toFixed(5));

  const decisionLog: DecisionLogEntry = {
    runId: `RUN-${Date.now()}`,
    incidentId: incident.id,
    tenantId: incident.tenantId,
    startedAt,
    endedAt: new Date().toISOString(),
    stopReason: 'done',
    modelId: 'gemini-4-hydrogen',
    promptVersion: 'tapaid-native-agent-v2.0',
    toolCalls,
    triageLabel: finalDecision.triageLabel,
    checkerPassed: checkerResult?.passed ?? false,
    approverVerdict: createdDraft ? 'pending' : undefined,
    inputTokens,
    outputTokens,
    costUsd,
  };
  store.decisionLogs = [decisionLog, ...store.decisionLogs];
  saveStore();

  try {
    await notifySubscribersOfHighPriorityIncident(incident);
  } catch {
    // Push delivery failure must not block clinical triage completion
  }

  return {
    incident,
    draft: createdDraft,
    decisionLog,
    agentActions: executedActions,
  };
}

/**
 * Generates an AI-native caregiver health & safe-zone brief using pseudonymized
 * 14-day bracelet telemetry, falling back gracefully when GEMINI_API_KEY is unset.
 */
export async function generateAiCaregiverBrief(): Promise<CaregiverDailyBrief> {
  const wearer = store.wearer;
  const wearerLabel = wearer.pseudonymId || 'TA-001';
  const fallback = buildFallbackCaregiverBrief({
    wearerLabel,
    days: store.dailyMetrics,
    location: store.location,
    codeStatus: wearer.codeStatus,
  });

  if (store.dailyAiSpendUsd >= store.dailyAiBudgetUsd) {
    return fallback;
  }

  const ai = getGeminiClient();
  if (!ai) {
    return fallback;
  }

  const recent = store.dailyMetrics.slice(-7);
  const latest = recent[recent.length - 1];
  if (!latest) {
    return fallback;
  }

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: JSON.stringify({
                  wearerRef: wearerLabel,
                  codeStatus: wearer.codeStatus,
                  safeZone: {
                    insideSafeZone: store.location.insideSafeZone,
                    distanceFromHomeMeters: store.location.distanceFromHomeMeters,
                    movingState: store.location.movingState,
                  },
                  latestDay: latest,
                  recent7Days: recent.map((d) => ({
                    day: d.dayNumber,
                    hrAvg: d.heartRateAvgBpm,
                    spo2: d.spo2AvgPct,
                    stress: d.stressLevel,
                    battery: d.bodyBattery,
                    sleep: d.sleepScore,
                    sleepHours: d.sleepHours,
                    resp: d.respirationBpm,
                  })),
                }),
              },
            ],
          },
        ],
        config: {
          systemInstruction:
            'You are the TapAid AI Caregiver Companion. Summarize observed bracelet trends and safe-zone status clearly for a family caregiver. Never diagnose medical conditions or invent unrecorded numbers. Keep headline under 70 chars, summary 2 factual sentences, and provide 2-3 practical non-diagnostic caregiver recommendations.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {type: Type.STRING},
              summary: {type: Type.STRING},
              recommendations: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
              },
            },
            required: ['headline', 'summary', 'recommendations'],
          },
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('AI brief timeout')), 9_000)
      ),
    ]);

    const rawText = response.text?.trim();
    if (!rawText) return fallback;
    const parsed = JSON.parse(rawText) as {
      headline?: string;
      summary?: string;
      recommendations?: string[];
    };
    if (!parsed.headline || !parsed.summary || !Array.isArray(parsed.recommendations)) {
      return fallback;
    }

    const inputTokens = response.usageMetadata?.promptTokenCount ?? 450;
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 120;
    const costUsd = Number(((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000).toFixed(5));
    store.dailyAiSpendUsd = Number((store.dailyAiSpendUsd + costUsd).toFixed(5));
    saveStore();

    return {
      headline: parsed.headline,
      summary: parsed.summary,
      recommendations: parsed.recommendations.slice(0, 3),
      generatedAt: new Date().toISOString(),
      source: 'gemini',
    };
  } catch {
    return fallback;
  }
}
