import {jsPDF} from 'jspdf';
import type {CaregiverDailyBrief} from '../core/familyHealth';
import type {
  DailyHealthMetric,
  Incident,
  WearerLocationState,
  WearerProfile,
} from '../core/types';

function slugifyName(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

class PdfCursor {
  doc: jsPDF;
  y: number;
  readonly margin = 16;
  readonly pageWidth: number;
  readonly contentWidth: number;
  readonly pageHeight: number;

  constructor(title: string, subtitle: string) {
    this.doc = new jsPDF({unit: 'mm', format: 'a4'});
    this.pageWidth = this.doc.internal.pageSize.getWidth();
    this.pageHeight = this.doc.internal.pageSize.getHeight();
    this.contentWidth = this.pageWidth - this.margin * 2;
    this.y = 18;

    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(16);
    this.doc.setTextColor(15, 23, 42);
    this.doc.text(title, this.margin, this.y);
    this.y += 6.5;

    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.5);
    this.doc.setTextColor(71, 85, 105);
    this.doc.text(subtitle, this.margin, this.y);
    this.y += 4.5;

    this.doc.setDrawColor(203, 213, 225);
    this.doc.line(this.margin, this.y, this.pageWidth - this.margin, this.y);
    this.y += 7;
  }

  private ensureSpace(heightMm: number) {
    if (this.y + heightMm > this.pageHeight - 16) {
      this.doc.addPage();
      this.y = 18;
    }
  }

  section(heading: string) {
    this.ensureSpace(14);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(11.5);
    this.doc.setTextColor(15, 118, 110);
    this.doc.text(heading, this.margin, this.y);
    this.y += 5.5;
  }

  field(label: string, value: string) {
    const cleanVal = value.trim() || 'Not provided';
    const text = `${label}: ${cleanVal}`;
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(10);
    this.doc.setTextColor(30, 41, 59);
    const lines = this.doc.splitTextToSize(text, this.contentWidth) as string[];
    this.ensureSpace(lines.length * 5 + 2);
    this.doc.text(lines, this.margin, this.y);
    this.y += lines.length * 5 + 1.5;
  }

  paragraph(text: string) {
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9.5);
    this.doc.setTextColor(51, 65, 85);
    const lines = this.doc.splitTextToSize(text, this.contentWidth) as string[];
    this.ensureSpace(lines.length * 4.8 + 2);
    this.doc.text(lines, this.margin, this.y);
    this.y += lines.length * 4.8 + 2;
  }

  spacer(mm = 3) {
    this.y += mm;
  }

  save(filename: string) {
    this.doc.save(filename);
  }
}

function formatCodeLabel(code: WearerProfile['codeStatus']): string {
  if (code === 'DNR') return 'DNR (Do Not Resuscitate)';
  if (code === 'COMFORT_CARE') return 'Comfort Care Only';
  return 'Full Code';
}

export function exportMedicalRecordPdf(wearer: WearerProfile): void {
  const wearerName = wearer.fullName.trim() || 'Wearer Profile';
  const pdf = new PdfCursor(
    `TapAid Medical Record — ${wearerName}`,
    `Generated ${new Date().toLocaleString()}`
  );

  pdf.section('Medical Records & Emergency Directives');
  pdf.field('Emergency Code Directive', formatCodeLabel(wearer.codeStatus));
  pdf.field('Known Cardiac History', wearer.heartPatientFlag ? 'Yes — Flagged for urgent review' : 'No');
  pdf.field('Blood Type', wearer.bloodType ?? '');
  pdf.field('Medical Conditions', wearer.medicalConditions);
  pdf.field('Allergies', wearer.allergies ?? '');
  pdf.field('Current Medications', wearer.medications ?? '');
  pdf.field('Primary Physician', wearer.primaryPhysician ?? '');
  pdf.field('Advance Directive / Responder Note', wearer.medicalDirectiveNote);
  pdf.spacer(2);

  pdf.section('Wearer Information');
  pdf.field('Full Name', wearer.fullName);
  pdf.field('Age Band', wearer.ageBand);
  pdf.field('Sex', wearer.sex === 'F' ? 'Female' : 'Male');
  pdf.field(
    'Home Address',
    [wearer.homeAddress, wearer.city].filter((s) => Boolean(s?.trim())).join(', ')
  );
  pdf.field('Bracelet Start Date', wearer.braceletStartedAt ?? '');
  pdf.field(
    'Home Safe Zone Radius',
    wearer.safeZoneRadiusMeters ? `${wearer.safeZoneRadiusMeters} meters` : '250 meters'
  );
  pdf.spacer(2);

  pdf.section('Emergency Contacts');
  if (wearer.contacts.length === 0) {
    pdf.paragraph('No emergency contacts configured.');
  } else {
    for (const c of wearer.contacts) {
      pdf.field(
        `Priority ${c.priority} (${c.relation || 'Contact'})`,
        `${c.name || 'Unnamed'} — ${c.phone || 'No phone'} (${c.channel.toUpperCase()})`
      );
    }
  }
  pdf.spacer(2);

  pdf.section('Hospital & Care Team');
  pdf.field('Nearest Hospital', wearer.nearestHospitalName);
  pdf.field('Hospital Distance', wearer.nearestHospitalDistance);
  pdf.field('Hospital Phone', wearer.nearestHospitalPhone);
  pdf.field('Local Emergency Numbers', wearer.emergencyNumbers);
  pdf.field('Primary Caregiver', wearer.caregiverName);
  pdf.field('Duty Operator', wearer.operatorName);
  pdf.spacer(2);

  pdf.section('Consent & Sharing Status');
  pdf.field(
    'Life-Safety Consent',
    wearer.consentSigned
      ? `Signed on ${new Date(wearer.consentSignedAt).toLocaleDateString()} by ${wearer.consentSigners.join(', ') || wearerName}`
      : 'Pending'
  );
  pdf.field(
    'Caregiver Sharing',
    wearer.familySharingConsent?.accepted
      ? `Active for ${wearer.familySharingConsent.caregiverLabel || 'Designated Caregiver'}`
      : 'Not active'
  );

  const fileSlug = slugifyName(wearerName, 'wearer');
  pdf.save(`tapaid-medical-record-${fileSlug}.pdf`);
}

export function exportHealthReportPdf(params: {
  wearer: WearerProfile;
  days: DailyHealthMetric[];
  location: WearerLocationState;
  brief?: CaregiverDailyBrief | null;
}): void {
  const {wearer, days, location, brief} = params;
  const wearerName = wearer.fullName.trim() || 'Wearer';
  const pdf = new PdfCursor(
    `TapAid Health & Location Report — ${wearerName}`,
    `Generated ${new Date().toLocaleString()} · ${days.length} tracked day(s)`
  );

  pdf.section('Medical Summary');
  pdf.field('Code Directive', formatCodeLabel(wearer.codeStatus));
  pdf.field('Blood Type', wearer.bloodType ?? '');
  pdf.field('Conditions', wearer.medicalConditions);
  pdf.field('Allergies', wearer.allergies ?? '');
  pdf.field('Medications', wearer.medications ?? '');
  pdf.spacer(2);

  pdf.section('Current Safe Zone Status');
  pdf.field('Location', location.locationLabel);
  pdf.field(
    'Safe Zone',
    location.insideSafeZone
      ? `Inside Home Safe Zone (${location.distanceFromHomeMeters} m from home)`
      : `Outside Home Safe Zone (${location.distanceFromHomeMeters} m from home)`
  );
  pdf.spacer(2);

  if (brief) {
    pdf.section('AI Caregiver Daily Brief');
    pdf.field('Headline', brief.headline);
    pdf.paragraph(brief.summary);
    for (const rec of brief.recommendations) {
      pdf.paragraph(`• ${rec}`);
    }
    pdf.spacer(2);
  }

  pdf.section('Daily Health Log');
  const recentFirst = [...days].reverse();
  for (const d of recentFirst) {
    pdf.paragraph(
      `Day ${d.dayNumber} (${d.date}) — Heartbeat: ${d.heartRateAvgBpm} BPM (rest ${d.heartRateRestingBpm}), Oxygen: ${d.spo2AvgPct}%, Stress: ${d.stressLevel}%, Body Battery: ${d.bodyBattery}%, Sleep: ${d.sleepScore}% (${d.sleepHours}h), Breathing: ${d.respirationBpm} br/min, Steps: ${d.steps}`
    );
  }

  const fileSlug = slugifyName(wearerName, 'wearer');
  pdf.save(`tapaid-health-report-${fileSlug}.pdf`);
}

export function exportIncidentPdf(incident: Incident, wearer: WearerProfile): void {
  const pdf = new PdfCursor(
    `TapAid Emergency Incident — ${incident.id}`,
    `Triggered ${new Date(incident.triggeredAt).toLocaleString()} · Status: ${incident.status.toUpperCase()}`
  );

  pdf.section('Incident Overview');
  pdf.field('Wearer', incident.wearerName);
  pdf.field('Alert Type', incident.alertType);
  pdf.field('Location', incident.locationLabel);
  pdf.field('Heartbeat at Alert', `${incident.bpmAtAlert} BPM`);
  pdf.field('Blood Oxygen at Alert', `${incident.spo2AtAlert}%`);
  pdf.field('Battery at Alert', `${incident.batteryPct}%`);
  if (incident.criticalDecisionSummary) {
    pdf.field('AI Dispatch Summary', incident.criticalDecisionSummary);
  }
  if (incident.aiNote) {
    pdf.field('Clinical Note', incident.aiNote);
  }
  pdf.spacer(2);

  pdf.section('Medical Records on File');
  pdf.field('Code Directive', formatCodeLabel(incident.codeStatusAtAlert || wearer.codeStatus));
  pdf.field('Blood Type', wearer.bloodType ?? '');
  pdf.field('Medical Conditions', wearer.medicalConditions);
  pdf.field('Allergies', wearer.allergies ?? '');
  pdf.field('Medications', wearer.medications ?? '');
  pdf.field('Primary Physician', wearer.primaryPhysician ?? '');
  pdf.field('Advance Directive Note', wearer.medicalDirectiveNote);
  pdf.spacer(2);

  if (incident.handoffCard) {
    pdf.section('Hospital & Emergency Handoff');
    pdf.field('Address', incident.handoffCard.address);
    pdf.field('Nearest Hospital', incident.handoffCard.nearestHospitalName);
    pdf.field('Hospital Phone', incident.handoffCard.nearestHospitalPhone);
    pdf.field('Emergency Numbers', incident.handoffCard.emergencyNumbers);
    pdf.spacer(2);
  }

  pdf.section('Incident Timeline');
  for (const item of incident.timeline) {
    pdf.paragraph(
      `[${new Date(item.timestamp).toLocaleTimeString()}] ${item.actorLabel}: ${item.message}`
    );
  }

  pdf.save(`tapaid-incident-${slugifyName(incident.id, 'report')}.pdf`);
}
