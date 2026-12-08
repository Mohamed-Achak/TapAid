import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  FileDown,
  FileText,
  Hospital,
  MapPin,
  PhoneCall,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {getRemainingSeconds} from '../core/incidentState';
import type {DecisionLogEntry, Incident, UserRole, WearerProfile} from '../core/types';
import {exportIncidentPdf} from '../utils/pdfExport';

interface IncidentsViewProps {
  wearer: WearerProfile;
  incidents: Incident[];
  decisionLogs: DecisionLogEntry[];
  dailyAiSpendUsd: number;
  dailyAiBudgetUsd: number;
  selectedIncidentId: string;
  onSelectIncident: (id: string) => void;
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
  onRunTriage: (incidentId: string) => Promise<void>;
  onDecideDraft: (params: {
    draftId: string;
    verdict: 'approved' | 'edited' | 'rejected';
    editedText?: string;
  }) => Promise<void>;
  onAcknowledgeIncident: (incidentId: string, ackBy: string) => Promise<void>;
  onEscalateIncident: (incidentId: string) => Promise<void>;
}

function getRoleMeta(wearer: WearerProfile): Record<UserRole, {name: string; approverName: string; scope: string}> {
  const operatorLabel = wearer.operatorName.trim() || 'Duty Operator';
  const caregiverLabel = wearer.caregiverName.trim() || 'Partner Caregiver';
  const primaryContact = wearer.contacts[0]?.name.trim() || 'Primary Contact';
  return {
    duty_operator: {
      name: 'Operator',
      approverName: `${operatorLabel} (Duty Operator)`,
      scope: 'Incident queue · Approves family drafts · Paged on escalation',
    },
    partner_caregiver: {
      name: 'Caregiver',
      approverName: `${caregiverLabel} (Partner Caregiver)`,
      scope: 'Caregiver shift view · Approves drafts for assigned wearers',
    },
    family_contact: {
      name: 'Family',
      approverName: `${primaryContact} (Primary Contact)`,
      scope: 'Receives bracelet SMS & approved follow-ups · Replies "1"',
    },
  };
}

function parseEmergencyDialTargets(raw: string): Array<{label: string; tel: string}> {
  if (!raw.trim()) return [];
  return raw
    .split(/[,·/|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((label) => ({
      label,
      tel: label.replace(/[^\d+]/g, ''),
    }))
    .filter((item) => item.tel.length > 0);
}

export const IncidentsView: React.FC<IncidentsViewProps> = ({
  wearer,
  incidents,
  decisionLogs,
  dailyAiSpendUsd,
  dailyAiBudgetUsd,
  selectedIncidentId,
  onSelectIncident,
  role,
  onChangeRole,
  onRunTriage,
  onDecideDraft,
  onAcknowledgeIncident,
  onEscalateIncident,
}) => {
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editDraftText, setEditDraftText] = useState<string>('');
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [showAuditLog, setShowAuditLog] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const roleMeta = getRoleMeta(wearer);
  const selected = incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0];
  const canApproveDrafts = role === 'duty_operator' || role === 'partner_caregiver';

  const handleTriage = async () => {
    if (!selected) return;
    setTriageError(null);
    setGateNotice(null);
    setTriageLoading(true);
    try {
      await onRunTriage(selected.id);
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Assistant unavailable.');
    } finally {
      setTriageLoading(false);
    }
  };

  const handleApprove = async (draftId: string) => {
    setGateNotice(null);
    try {
      await onDecideDraft({draftId, verdict: 'approved'});
      setGateNotice('Draft approved and released via Notification Gateway.');
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Failed to approve draft');
    }
  };

  const handleSaveEditApprove = async (draftId: string) => {
    setGateNotice(null);
    setTriageError(null);
    try {
      await onDecideDraft({draftId, verdict: 'edited', editedText: editDraftText});
      setEditingDraftId(null);
      setGateNotice('Edited draft verified and sent via Notification Gateway.');
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Edited draft blocked by Draft Checker');
    }
  };

  const handleReject = async (draftId: string) => {
    setGateNotice(null);
    try {
      await onDecideDraft({draftId, verdict: 'rejected'});
      setGateNotice('Draft rejected. Notification Gateway did not send any message.');
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Failed to reject draft');
    }
  };

  const matchingLogs = selected
    ? decisionLogs.filter((l) => l.incidentId === selected.id)
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-5 space-y-4">
      {/* Compact Header & Role Segmented Switch */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Incident Queue &amp; AI Triage</h1>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            {roleMeta[role].scope} · AI spend:{' '}
            <span className="font-mono tabular-nums">
              ${dailyAiSpendUsd.toFixed(3)} / ${dailyAiBudgetUsd.toFixed(2)}
            </span>
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
          {(['duty_operator', 'partner_caregiver', 'family_contact'] as UserRole[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeRole(r)}
              className={`px-2 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap min-h-[40px] ${
                role === r
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {roleMeta[r].name}
            </button>
          ))}
        </div>
      </section>

      {/* Active & Recent Incidents */}
      <section className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        <div className="p-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Active &amp; Recent Incidents</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">{incidents.length} total</span>
        </div>

        {incidents.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500 leading-relaxed">
            No incidents recorded yet. Incidents appear here automatically when your paired TapAid bracelet detects a fall, heartbeat anomaly, or SOS press.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {incidents.map((inc) => {
              const isSelected = selected?.id === inc.id;
              const ackSec = getRemainingSeconds(inc.ackDeadlineAt, nowMs);
              return (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => {
                    setTriageError(null);
                    setGateNotice(null);
                    onSelectIncident(inc.id);
                  }}
                  className={`w-full text-left p-4 transition-colors hover:bg-slate-50 min-h-[56px] ${
                    isSelected ? 'bg-slate-50 ring-1 ring-inset ring-teal-700/30' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-700">{inc.id}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(inc.triggeredAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {inc.wearerName} · {inc.alertType}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        inc.status === 'acknowledged'
                          ? 'text-teal-700'
                          : inc.status === 'escalated'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {inc.status === 'acknowledged'
                        ? 'Acknowledged'
                        : inc.status === 'escalated'
                          ? 'Escalated'
                          : `Open · Ack ${Math.floor(ackSec / 60)}:${String(ackSec % 60).padStart(2, '0')}`}
                    </span>
                    {inc.triageLabel && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-600 capitalize">
                          {inc.triageLabel.replace(/_/g, ' ')}
                        </span>
                      </>
                    )}
                    {inc.lateTag && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-amber-700 font-semibold">Offline buffered</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
      </div>

      {/* Selected Incident Detail OR Standby AI Agent Card */}
      <div className="lg:col-span-7 space-y-4">
      {selected ? (
        <div className="space-y-4">
          {/* Incident Header & 5-Min Ack Timer */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span className="font-mono font-semibold text-slate-700">{selected.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected.codeStatusAtAlert || wearer.codeStatus}</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selected.wearerName} — {selected.alertType} Alert
                </h2>
                <p className="flex items-center gap-1.5 text-xs text-slate-600">
                  <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>{selected.locationLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => exportIncidentPdf(selected, wearer)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[38px] shrink-0"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Export PDF
              </button>
            </div>

            {selected.status === 'open' && (
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onAcknowledgeIncident(
                      selected.id,
                      role === 'family_contact'
                        ? `${wearer.contacts[0]?.name.trim() || 'Primary Contact'} (SMS "1" reply)`
                        : roleMeta[role].approverName
                    )
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors min-h-[46px]"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Reply &quot;1&quot; (I am on it)
                </button>
                <button
                  type="button"
                  onClick={() => onEscalateIncident(selected.id)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-300 bg-white px-4 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors min-h-[44px]"
                >
                  Trigger 5-Min Escalation
                </button>
              </div>
            )}

            {selected.status === 'acknowledged' && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Acknowledged by {selected.acknowledgedBy}</span>
              </div>
            )}
            {selected.status === 'escalated' && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Template Escalation Dispatched</span>
              </div>
            )}

            {/* 2x2 Summary Strip */}
            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Heartbeat &amp; Oxygen</div>
                <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                  {selected.bpmAtAlert} BPM · {selected.spo2AtAlert}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Fall Activity</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {selected.alertType === 'FALL' || selected.peakImpactG >= 2.0 ? 'Fall Impact Detected' : 'Normal Movement'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Contact Alerts</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {selected.deviceSmsSentCount} SMS + Call 1
                </div>
              </div>
              <div>
                <div className="text-slate-500">5-Min Ack Timer</div>
                <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                  {selected.status === 'open'
                    ? `${Math.floor(getRemainingSeconds(selected.ackDeadlineAt, nowMs) / 60)}m ${String(
                        getRemainingSeconds(selected.ackDeadlineAt, nowMs) % 60
                      ).padStart(2, '0')}s`
                    : selected.status === 'acknowledged'
                      ? 'Stopped'
                      : 'Escalated'}
                </div>
              </div>
            </div>

            {(wearer.bloodType ||
              wearer.medicalConditions ||
              wearer.allergies ||
              wearer.medications ||
              wearer.primaryPhysician ||
              wearer.medicalDirectiveNote) && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs space-y-1.5">
                <div className="font-bold text-slate-900">Medical Records on File</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-slate-700">
                  {wearer.bloodType && (
                    <div>
                      <span className="font-semibold text-slate-900">Blood Type:</span> {wearer.bloodType}
                    </div>
                  )}
                  {wearer.primaryPhysician && (
                    <div>
                      <span className="font-semibold text-slate-900">Physician:</span> {wearer.primaryPhysician}
                    </div>
                  )}
                  {wearer.medicalConditions && (
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-slate-900">Conditions:</span> {wearer.medicalConditions}
                    </div>
                  )}
                  {wearer.allergies && (
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-slate-900">Allergies:</span> {wearer.allergies}
                    </div>
                  )}
                  {wearer.medications && (
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-slate-900">Medications:</span> {wearer.medications}
                    </div>
                  )}
                  {wearer.medicalDirectiveNote && (
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-slate-900">Directive Note:</span> {wearer.medicalDirectiveNote}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 10-min BPM Sparkline */}
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2 gap-2">
                <span>10-Min HR Window</span>
                <span className="font-mono tabular-nums truncate">
                  {selected.bpmWindow10m.join(' · ')} BPM
                </span>
              </div>
              <div className="flex items-end gap-1.5 h-10">
                {selected.bpmWindow10m.map((val, idx) => {
                  const pct = Math.max(18, Math.min(100, ((val - 40) / 110) * 100));
                  return (
                    <div
                      key={idx}
                      style={{height: `${pct}%`}}
                      className={`flex-1 rounded-t-xs ${
                        val > wearer.thresholds.hrHighBpm ? 'bg-red-600' : 'bg-teal-700/80'
                      }`}
                      title={`${val} BPM`}
                    />
                  );
                })}
              </div>
            </div>
          </section>

          {/* Native AI Agent + Autonomous Critical Decisions + Approval Gate */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="space-y-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <Bot className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    TapAid Native AI Agent · Policy:{' '}
                    <strong
                      className={
                        (selected.codeStatusAtAlert || wearer.codeStatus) === 'DNR'
                          ? 'text-amber-700'
                          : 'text-slate-900'
                      }
                    >
                      {selected.codeStatusAtAlert || wearer.codeStatus}
                    </strong>
                  </span>
                </div>
                <h3 className="mt-1 text-base font-bold text-slate-900">
                  Autonomous Clinical Decisions &amp; Dispatch Actions
                </h3>
              </div>

              <button
                type="button"
                onClick={handleTriage}
                disabled={triageLoading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors min-h-[46px]"
              >
                <Bot className="h-4 w-4" aria-hidden="true" />
                {triageLoading
                  ? 'Running Native AI Agent...'
                  : selected.aiNote
                    ? 'Re-run Native AI Agent'
                    : 'Run Native AI Agent'}
              </button>
            </div>

            {triageError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <p className="font-semibold">Native AI Agent Notice</p>
                <p className="mt-0.5">{triageError}</p>
              </div>
            )}

            {gateNotice && (
              <div
                role="status"
                className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                <span>{gateNotice}</span>
              </div>
            )}

            {(selected.criticalDecisionSummary || selected.aiNote) && (
              <div
                className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                  (selected.codeStatusAtAlert || wearer.codeStatus) === 'DNR'
                    ? 'border-amber-300 bg-amber-50/50'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                  <span className="font-bold text-slate-900">
                    Triage: {selected.triageLabel?.replace(/_/g, ' ').toUpperCase() || 'ACTIVE'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold">
                    Directive: {selected.codeStatusAtAlert || wearer.codeStatus}
                  </span>
                </div>
                {selected.criticalDecisionSummary && (
                  <p className="text-sm font-semibold text-slate-900 leading-snug">
                    {selected.criticalDecisionSummary}
                  </p>
                )}
                {selected.aiNote && <p className="text-slate-700 leading-relaxed">{selected.aiNote}</p>}
                {selected.nextStepSuggestion && (
                  <p className="font-medium text-teal-800 leading-relaxed">
                    Recommended Follow-Up: {selected.nextStepSuggestion}
                  </p>
                )}
              </div>
            )}

            {/* Executed Autonomous AI Agent Tool Calls */}
            {selected.agentActions && selected.agentActions.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  Executed Autonomous Actions ({selected.agentActions.length})
                </div>
                <div className="space-y-2">
                  {selected.agentActions.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 truncate">
                          {act.toolName}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            act.status === 'executed'
                              ? 'text-teal-700'
                              : act.status === 'blocked'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {act.status === 'executed'
                            ? 'Executed'
                            : act.status === 'blocked'
                              ? 'Policy Blocked'
                              : 'Not Configured'}
                        </span>
                      </div>
                      <div className="text-slate-800 font-medium break-words">
                        Target: {act.targetLabel} · {act.payloadPreview}
                      </div>
                      <div className="text-slate-600">{act.directiveSummary}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pending / Decided Approval Gate Drafts */}
            {selected.drafts.length > 0 ? (
              <div className="space-y-3">
                {selected.drafts.map((draft) => {
                  const expiresSec = getRemainingSeconds(draft.expiresAt, nowMs);
                  const isEditing = editingDraftId === draft.id;
                  return (
                    <div
                      key={draft.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">
                          {draft.channel.toUpperCase()} &rarr; {draft.recipientLabel} ({draft.language.toUpperCase()})
                        </span>
                        <span className="font-mono tabular-nums flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {draft.verdict === 'pending'
                            ? `${Math.floor(expiresSec / 60)}m ${String(expiresSec % 60).padStart(2, '0')}s`
                            : draft.verdict.toUpperCase()}
                        </span>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <label htmlFor={`edit-${draft.id}`} className="block text-xs font-semibold text-slate-700">
                            Edit draft (verified on save):
                          </label>
                          <textarea
                            id={`edit-${draft.id}`}
                            rows={3}
                            value={editDraftText}
                            onChange={(e) => setEditDraftText(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 p-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEditApprove(draft.id)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              Save &amp; Send
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDraftId(null)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg bg-slate-50 border border-slate-100 p-3 text-xs text-slate-900 leading-relaxed">
                          {draft.verdict === 'approved' || draft.verdict === 'edited'
                            ? draft.renderedPreview
                            : draft.draftText}
                        </div>
                      )}

                      <div className="space-y-1.5 text-[11px]">
                        {draft.checkerResult.rules.map((rule) => (
                          <div key={rule.rule} className="flex items-start gap-1.5 text-slate-600">
                            {rule.passed ? (
                              <ShieldCheck className="h-3.5 w-3.5 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
                            )}
                            <div>
                              <span className="font-semibold text-slate-800">{rule.rule}:</span>{' '}
                              <span>{rule.detail}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {draft.verdict === 'pending' && canApproveDrafts && !isEditing && (
                        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 gap-2">
                          <button
                            type="button"
                            onClick={() => handleApprove(draft.id)}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            Approve &amp; Send
                          </button>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDraftId(draft.id);
                                setEditDraftText(draft.draftText);
                              }}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(draft.id)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 min-h-[44px]"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}

                      {draft.verdict === 'pending' && !canApproveDrafts && (
                        <p className="text-xs text-slate-500">
                          Waiting for Duty Operator or Caregiver approval before release.
                        </p>
                      )}

                      {(draft.verdict === 'approved' || draft.verdict === 'edited') && (
                        <div className="text-xs font-medium text-teal-800">
                          Approved by {draft.approverName} · Sent
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                No AI follow-up draft queued for this incident yet. Tap &quot;Run Native AI Agent&quot; to inspect directives, dispatch emergency responders, and verify a family update.
              </p>
            )}
          </section>

          {/* Emergency Handoff Card */}
          {selected.handoffCard && (() => {
            const dialTargets = parseEmergencyDialTargets(
              selected.handoffCard.emergencyNumbers || wearer.emergencyNumbers
            );
            return (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Hospital className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
                    Emergency Handoff Card
                  </h3>
                  {selected.handoffCard.emergencyNumbers && (
                    <span className="text-xs font-mono font-semibold text-red-700">
                      {selected.handoffCard.emergencyNumbers}
                    </span>
                  )}
                </div>
                <dl className="space-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Wearer &amp; Address</dt>
                    <dd className="font-semibold text-slate-900">
                      {selected.handoffCard.wearerLabel} — {selected.handoffCard.address}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Event &amp; Pulse</dt>
                    <dd className="text-slate-800">{selected.handoffCard.whatHappened}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Nearest Hospital</dt>
                    <dd className="font-semibold text-slate-900">
                      {selected.handoffCard.nearestHospitalName}
                      {selected.handoffCard.nearestHospitalDistance
                        ? ` (${selected.handoffCard.nearestHospitalDistance})`
                        : ''}
                      {selected.handoffCard.nearestHospitalPhone && (
                        <>
                          {' · '}
                          <span className="font-mono">{selected.handoffCard.nearestHospitalPhone}</span>
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
                <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                  Code Status: <strong className="text-slate-700">{selected.codeStatusAtAlert || wearer.codeStatus}</strong>. Tap below to dial emergency services directly.
                </p>
                {dialTargets.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2">
                    {dialTargets.map((target, idx) => (
                      <a
                        key={`${target.tel}-${idx}`}
                        href={`tel:${target.tel}`}
                        className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[44px] ${
                          idx === 0
                            ? 'bg-red-600 text-white hover:bg-red-700'
                            : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <PhoneCall className="h-4 w-4" aria-hidden="true" />
                        Call {target.label}
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Add local emergency numbers in Profile to enable one-tap phone dialing.
                  </p>
                )}
              </section>
            );
          })()}

          {/* Incident Timeline */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Incident Timeline</h3>
              <button
                type="button"
                onClick={() => setShowAuditLog((v) => !v)}
                className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1 min-h-[36px]"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {showAuditLog ? 'Hide Audit' : 'Audit Log'}
              </button>
            </div>
            <ol className="space-y-3 text-xs">
              {selected.timeline.map((item) => (
                <li key={item.id} className="flex items-start gap-2.5">
                  <span className="font-mono tabular-nums text-slate-400 shrink-0 mt-0.5">
                    {new Date(item.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">{item.actorLabel}</span>
                    <p className="text-slate-600 mt-0.5 break-words">{item.message}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {showAuditLog && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">AI Decision Audit Log</h3>
              {matchingLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No agent runs recorded for this incident yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {matchingLogs.map((log) => (
                    <div key={log.runId} className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs space-y-1">
                      <div className="font-mono text-slate-700 break-all">
                        {log.runId} · {log.modelId}
                      </div>
                      <div className="text-slate-600">
                        {log.inputTokens} in / {log.outputTokens} out · ${log.costUsd.toFixed(5)}
                      </div>
                      <div className="text-slate-600 break-words">
                        Tools: {log.toolCalls.map((tc) => `${tc.tool} (${tc.durationMs}ms)`).join(' -> ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <Bot className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              <span>
                Native AI Agent ·{' '}
                <strong className={wearer.codeStatus === 'DNR' ? 'text-amber-700' : 'text-slate-900'}>
                  {wearer.codeStatus}
                </strong>{' '}
                · {wearer.agentAutonomy.autoTriageOnAlert ? 'Armed' : 'Manual'}
              </span>
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900">
              Autonomous Clinical Decisions &amp; Emergency Dispatch
            </h2>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-900">
              How the Native AI Agent acts on patient directives:
            </p>
            <p>
              When your paired TapAid bracelet detects a Fall, Heartbeat anomaly, or SOS press, the AI Agent checks{' '}
              <strong className="text-slate-900">Code Status ({wearer.codeStatus})</strong>, medical records, and live vitals—then autonomously notifies Emergency Contacts and dispatches Emergency Services with explicit{' '}
              <strong className="text-slate-900">DNR / Full Code</strong> directives.
            </p>
          </div>

          <button
            type="button"
            disabled
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-500 cursor-not-allowed min-h-[44px]"
          >
            <Bot className="h-4 w-4" aria-hidden="true" />
            Awaiting Bracelet Event
          </button>
        </section>
      )}
      </div>
    </div>
  );
};
