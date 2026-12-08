import type {ApprovalDraft, Incident, OfflineQueuedEvent, UserRole} from './types.ts';

export const CANCEL_WINDOW_MS = 30_000;
export const ACK_TIMER_MS = 5 * 60_000;
export const DRAFT_EXPIRY_MS = 15 * 60_000;
export const MAX_OFFLINE_BUFFER = 200;

export function isDraftExpired(draft: ApprovalDraft, nowMs = Date.now()): boolean {
  return new Date(draft.expiresAt).getTime() <= nowMs;
}

/**
 * Enforces ADR-002 & §4.1 Gate Invariant:
 * Notification Gateway sends ONLY rows with verdict = 'approved' | 'edited',
 * a valid human approverId with the right role in that tenant, and age < 15 minutes.
 */
export function canNotificationGatewaySend(
  draft: ApprovalDraft,
  incidentTenantId: string,
  nowMs = Date.now()
): {allowed: boolean; reason: string} {
  if (draft.tenantId !== incidentTenantId) {
    return {allowed: false, reason: 'Tenant mismatch between draft and incident'};
  }
  if (draft.verdict !== 'approved' && draft.verdict !== 'edited') {
    return {allowed: false, reason: `Draft verdict is "${draft.verdict}", not approved`};
  }
  if (!draft.approverId || !draft.approverRole) {
    return {allowed: false, reason: 'Missing human approver identity'};
  }
  const allowedRoles: UserRole[] = ['duty_operator', 'partner_caregiver'];
  if (!allowedRoles.includes(draft.approverRole)) {
    return {allowed: false, reason: 'Approver role does not have send-gate permission'};
  }
  if (!draft.checkerResult.passed) {
    return {allowed: false, reason: 'Draft failed E2 Draft Checker validation'};
  }
  if (isDraftExpired(draft, nowMs)) {
    return {allowed: false, reason: 'Draft expired (> 15 minutes old); dropped cleanly'};
  }
  return {allowed: true, reason: 'Approved by authorized human within 15-minute window'};
}

export function shouldEscalateIncident(incident: Incident, nowMs = Date.now()): boolean {
  if (incident.status !== 'open') return false;
  return new Date(incident.ackDeadlineAt).getTime() <= nowMs;
}

export function getRemainingSeconds(isoDeadline: string, nowMs = Date.now()): number {
  const diff = new Date(isoDeadline).getTime() - nowMs;
  return Math.max(0, Math.ceil(diff / 1000));
}

/**
 * M4 200-event NVS Flash Offline Queue.
 * Retains newest 200 events FIFO when GPRS / Wi-Fi is unreachable.
 */
export class OfflineEventBuffer {
  private queue: OfflineQueuedEvent[] = [];

  constructor(initial: OfflineQueuedEvent[] = []) {
    this.queue = initial.slice(-MAX_OFFLINE_BUFFER);
  }

  enqueue(event: OfflineQueuedEvent): OfflineQueuedEvent[] {
    if (this.queue.length >= MAX_OFFLINE_BUFFER) {
      this.queue = [...this.queue.slice(1), event];
    } else {
      this.queue = [...this.queue, event];
    }
    return this.queue;
  }

  peekAll(): OfflineQueuedEvent[] {
    return [...this.queue];
  }

  size(): number {
    return this.queue.length;
  }

  clear(): OfflineQueuedEvent[] {
    this.queue = [];
    return this.queue;
  }
}
