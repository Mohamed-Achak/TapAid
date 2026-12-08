import {
  BellRing,
  CheckCircle2,
  FileDown,
  FileText,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import type {
  AgentAutonomyConfig,
  CodeStatus,
  EmergencyContact,
  ThresholdConfig,
  WearerLanguage,
  WearerProfile,
} from '../core/types';
import type {PushPermissionState} from '../hooks/usePushNotifications';
import {exportMedicalRecordPdf} from '../utils/pdfExport';

interface ContactsViewProps {
  wearer: WearerProfile;
  pushNotifications: {
    permission: PushPermissionState;
    isEnabled: boolean;
    isLoading: boolean;
    error: string | null;
    onEnable: () => Promise<boolean>;
    onDisable: () => Promise<void>;
  };
  onSaveConfig: (params: Partial<WearerProfile> & {
    language: WearerLanguage;
    thresholds: ThresholdConfig;
    contacts: EmergencyContact[];
  }) => Promise<void>;
  onSignConsent: (signers: string[]) => Promise<void>;
  onResetWorkspace: () => Promise<void>;
}

const LANGUAGE_OPTIONS: Array<{value: WearerLanguage; label: string; sample: string}> = [
  {value: 'en', label: 'English', sample: 'TapAid Alert: Fall detected...'},
  {value: 'fr', label: 'French (Français)', sample: 'Alerte TapAid : Chute détectée...'},
  {value: 'ary', label: 'Moroccan Darija (الدارجة)', sample: 'تنبيه TapAid: تطرحات طيحة...'},
  {value: 'ar', label: 'Arabic (العربية)', sample: 'تنبيه TapAid: تم رصد سقوط...'},
];

const BLOOD_TYPE_OPTIONS = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

export const ContactsView: React.FC<ContactsViewProps> = ({
  wearer,
  pushNotifications,
  onSaveConfig,
  onSignConsent,
  onResetWorkspace,
}) => {
  const [fullName, setFullName] = useState(wearer.fullName);
  const [ageBand, setAgeBand] = useState(wearer.ageBand);
  const [sex, setSex] = useState<'F' | 'M'>(wearer.sex);
  const [heartPatientFlag, setHeartPatientFlag] = useState(wearer.heartPatientFlag);
  const [homeAddress, setHomeAddress] = useState(wearer.homeAddress);
  const [city, setCity] = useState(wearer.city);
  const [nearestHospitalName, setNearestHospitalName] = useState(wearer.nearestHospitalName);
  const [nearestHospitalDistance, setNearestHospitalDistance] = useState(wearer.nearestHospitalDistance);
  const [nearestHospitalPhone, setNearestHospitalPhone] = useState(wearer.nearestHospitalPhone);
  const [emergencyNumbers, setEmergencyNumbers] = useState(wearer.emergencyNumbers);
  const [operatorName, setOperatorName] = useState(wearer.operatorName);
  const [caregiverName, setCaregiverName] = useState(wearer.caregiverName);
  const [codeStatus, setCodeStatus] = useState<CodeStatus>(wearer.codeStatus);
  const [bloodType, setBloodType] = useState(wearer.bloodType ?? '');
  const [allergies, setAllergies] = useState(wearer.allergies ?? '');
  const [medications, setMedications] = useState(wearer.medications ?? '');
  const [primaryPhysician, setPrimaryPhysician] = useState(wearer.primaryPhysician ?? '');
  const [medicalConditions, setMedicalConditions] = useState(wearer.medicalConditions);
  const [medicalDirectiveNote, setMedicalDirectiveNote] = useState(wearer.medicalDirectiveNote);
  const [agentAutonomy, setAgentAutonomy] = useState<AgentAutonomyConfig>(wearer.agentAutonomy);
  const [braceletStartedAt, setBraceletStartedAt] = useState(wearer.braceletStartedAt ?? '');
  const [safeZoneRadiusMeters, setSafeZoneRadiusMeters] = useState(
    String(wearer.safeZoneRadiusMeters ?? 250)
  );
  const [language, setLanguage] = useState<WearerLanguage>(wearer.language);
  const [contacts, setContacts] = useState<EmergencyContact[]>(wearer.contacts);
  const [signerInput, setSignerInput] = useState(wearer.consentSigners.join(', '));
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(wearer.fullName);
    setAgeBand(wearer.ageBand);
    setSex(wearer.sex);
    setHeartPatientFlag(wearer.heartPatientFlag);
    setHomeAddress(wearer.homeAddress);
    setCity(wearer.city);
    setNearestHospitalName(wearer.nearestHospitalName);
    setNearestHospitalDistance(wearer.nearestHospitalDistance);
    setNearestHospitalPhone(wearer.nearestHospitalPhone);
    setEmergencyNumbers(wearer.emergencyNumbers);
    setOperatorName(wearer.operatorName);
    setCaregiverName(wearer.caregiverName);
    setCodeStatus(wearer.codeStatus);
    setBloodType(wearer.bloodType ?? '');
    setAllergies(wearer.allergies ?? '');
    setMedications(wearer.medications ?? '');
    setPrimaryPhysician(wearer.primaryPhysician ?? '');
    setMedicalConditions(wearer.medicalConditions);
    setMedicalDirectiveNote(wearer.medicalDirectiveNote);
    setAgentAutonomy(wearer.agentAutonomy);
    setBraceletStartedAt(wearer.braceletStartedAt ?? '');
    setSafeZoneRadiusMeters(String(wearer.safeZoneRadiusMeters ?? 250));
    setLanguage(wearer.language);
    setContacts(wearer.contacts);
    setSignerInput(wearer.consentSigners.join(', '));
  }, [wearer]);

  const handleContactChange = (
    idx: number,
    field: keyof EmergencyContact,
    value: string | boolean
  ) => {
    setContacts((prev) =>
      prev.map((c, i) => (i === idx ? {...c, [field]: value} : c))
    );
  };

  const handleAddContact = () => {
    if (contacts.length >= 3) return;
    const nextPriority = (contacts.length + 1) as 1 | 2 | 3;
    setContacts((prev) => [
      ...prev,
      {
        id: `contact-${Date.now()}`,
        priority: nextPriority,
        name: '',
        relation: '',
        phone: '',
        channel: nextPriority === 1 ? 'sms_voice' : 'sms',
        livesAbroad: false,
      },
    ]);
  };

  const handleRemoveContact = (idx: number) => {
    setContacts((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((c, i) => ({...c, priority: (i + 1) as 1 | 2 | 3}))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!fullName.trim()) {
      setError('Please enter the wearer full name.');
      return;
    }
    if (contacts.length === 0) {
      setError('Add at least one emergency contact.');
      return;
    }
    for (const c of contacts) {
      if (!c.name.trim() || !c.phone.trim()) {
        setError('Every emergency contact must have both a name and a phone number.');
        return;
      }
    }

    setSaving(true);
    try {
      await onSaveConfig({
        fullName,
        ageBand,
        sex,
        heartPatientFlag,
        homeAddress,
        city,
        nearestHospitalName,
        nearestHospitalDistance,
        nearestHospitalPhone,
        emergencyNumbers,
        operatorName,
        caregiverName,
        codeStatus,
        bloodType,
        allergies,
        medications,
        primaryPhysician,
        medicalConditions,
        medicalDirectiveNote,
        agentAutonomy,
        braceletStartedAt: braceletStartedAt || undefined,
        safeZoneRadiusMeters:
          Number.isFinite(Number(safeZoneRadiusMeters)) && Number(safeZoneRadiusMeters) >= 25
            ? Number(safeZoneRadiusMeters)
            : undefined,
        language,
        thresholds: wearer.thresholds,
        contacts,
      });
      setNotice('Saved profile, medical records, and emergency contacts.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleSign = async () => {
    setError(null);
    const parsedSigners = signerInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const fallbackSigners = [fullName.trim(), contacts[0]?.name.trim()].filter(Boolean) as string[];
    const finalSigners = parsedSigners.length > 0 ? parsedSigners : fallbackSigners;
    if (finalSigners.length === 0) {
      setError('Enter signer names (or save wearer and contact names first) to record consent.');
      return;
    }
    await onSignConsent(finalSigners);
    setSignerInput(finalSigners.join(', '));
    setNotice('Privacy & life-safety consent recorded.');
  };

  const handleExportPdf = () => {
    const snapshot: WearerProfile = {
      ...wearer,
      fullName,
      ageBand,
      sex,
      heartPatientFlag,
      homeAddress,
      city,
      nearestHospitalName,
      nearestHospitalDistance,
      nearestHospitalPhone,
      emergencyNumbers,
      operatorName,
      caregiverName,
      codeStatus,
      bloodType,
      allergies,
      medications,
      primaryPhysician,
      medicalConditions,
      medicalDirectiveNote,
      agentAutonomy,
      braceletStartedAt,
      safeZoneRadiusMeters:
        Number.isFinite(Number(safeZoneRadiusMeters)) && Number(safeZoneRadiusMeters) >= 25
          ? Number(safeZoneRadiusMeters)
          : wearer.safeZoneRadiusMeters,
      language,
      contacts,
    };
    exportMedicalRecordPdf(snapshot);
    setNotice('Downloaded Medical Record PDF.');
  };

  const handleReset = async () => {
    await onResetWorkspace();
    setConfirmReset(false);
    setNotice('Workspace data cleared.');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] text-slate-500">
            TapAid Profile &amp; Medical File
          </div>
          <h1 className="text-lg font-bold text-slate-900 mt-0.5">
            Wearer Profile &amp; Medical Records
          </h1>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Keep medical history, emergency directives, and contacts up to date for instant response and PDF sharing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors min-h-[46px]"
          >
            <FileDown className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Export PDF
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[46px]"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs font-medium text-teal-900 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Emphasized Medical Records & Directives Card */}
      <section className="rounded-2xl border-2 border-teal-700/20 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              Medical Records &amp; Emergency Directives
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Shared with emergency responders and used by the AI Agent whenever a fall, heartbeat alert, or emergency occurs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[38px] self-start sm:self-auto shrink-0"
          >
            <FileDown className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            Export Medical Record PDF
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="w-blood-type" className="block text-xs font-medium text-slate-600 mb-1">
                  Blood Type
                </label>
                <select
                  id="w-blood-type"
                  value={bloodType}
                  onChange={(e) => setBloodType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                >
                  {BLOOD_TYPE_OPTIONS.map((bt) => (
                    <option key={bt || 'unknown'} value={bt}>
                      {bt || 'Not specified'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="w-physician" className="block text-xs font-medium text-slate-600 mb-1">
                  Primary Physician
                </label>
                <input
                  id="w-physician"
                  type="text"
                  placeholder="Doctor name & phone"
                  value={primaryPhysician}
                  onChange={(e) => setPrimaryPhysician(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="w-conditions" className="block text-xs font-medium text-slate-600 mb-1">
                Medical Conditions &amp; Diagnoses
              </label>
              <input
                id="w-conditions"
                type="text"
                placeholder="e.g. Pacemaker, hypertension, diabetes"
                value={medicalConditions}
                onChange={(e) => setMedicalConditions(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div>
              <label htmlFor="w-allergies" className="block text-xs font-medium text-slate-600 mb-1">
                Allergies
              </label>
              <input
                id="w-allergies"
                type="text"
                placeholder="e.g. Penicillin, aspirin, latex, none known"
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div>
              <label htmlFor="w-medications" className="block text-xs font-medium text-slate-600 mb-1">
                Current Medications &amp; Dosages
              </label>
              <textarea
                id="w-medications"
                rows={2}
                placeholder="e.g. Eliquis 5mg (twice daily), Metoprolol 50mg (morning)"
                value={medications}
                onChange={(e) => setMedications(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={heartPatientFlag}
                onChange={(e) => setHeartPatientFlag(e.target.checked)}
                className="mt-0.5 accent-teal-700"
              />
              <span>Wearer has a known cardiac history (prioritized during emergency review)</span>
            </label>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-semibold text-slate-700">Emergency Care Directive (Code Status)</div>
            <div className="space-y-2">
              {(
                [
                  {
                    value: 'FULL_CODE',
                    title: 'Full Code',
                    desc: 'Dispatch emergency services with full resuscitation and call all emergency contacts.',
                  },
                  {
                    value: 'DNR',
                    title: 'DNR (Do Not Resuscitate)',
                    desc: 'Call contacts and dispatch comfort/trauma care with NO CPR directive.',
                  },
                  {
                    value: 'COMFORT_CARE',
                    title: 'Comfort Care Only',
                    desc: 'Prioritize family and palliative team with comfort-only emergency care.',
                  },
                ] as Array<{value: CodeStatus; title: string; desc: string}>
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                    codeStatus === opt.value
                      ? opt.value === 'DNR'
                        ? 'border-amber-600 bg-amber-50/70'
                        : 'border-teal-700 bg-teal-50/50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="code-status"
                    value={opt.value}
                    checked={codeStatus === opt.value}
                    onChange={() => setCodeStatus(opt.value)}
                    className="mt-0.5 accent-teal-700"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                    <div className="text-[11px] text-slate-600 leading-snug mt-0.5">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div>
              <label htmlFor="w-directive-note" className="block text-xs font-medium text-slate-600 mb-1">
                Advance Directive / Responder Note
              </label>
              <input
                id="w-directive-note"
                type="text"
                placeholder="e.g. Living will on kitchen counter; notify family first"
                value={medicalDirectiveNote}
                onChange={(e) => setMedicalDirectiveNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-800">Autonomous AI Response Permissions</div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentAutonomy.autoTriageOnAlert}
                  onChange={(e) =>
                    setAgentAutonomy((prev) => ({...prev, autoTriageOnAlert: e.target.checked}))
                  }
                  className="mt-0.5 accent-teal-700"
                />
                <span>Invoke AI Agent automatically on confirmed bracelet alerts</span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentAutonomy.autoDispatchContacts}
                  onChange={(e) =>
                    setAgentAutonomy((prev) => ({...prev, autoDispatchContacts: e.target.checked}))
                  }
                  className="mt-0.5 accent-teal-700"
                />
                <span>Allow AI Agent to call &amp; notify Emergency Contacts</span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentAutonomy.autoDispatchEmergencyServices}
                  onChange={(e) =>
                    setAgentAutonomy((prev) => ({
                      ...prev,
                      autoDispatchEmergencyServices: e.target.checked,
                    }))
                  }
                  className="mt-0.5 accent-teal-700"
                />
                <span>Allow AI Agent to dispatch Emergency Services honoring DNR / Full Code</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      {/* Wearer Profile */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
        <h2 className="text-sm font-bold text-slate-900">Wearer &amp; Home Safe Zone</h2>
        <div className="space-y-3">
          <div>
            <label htmlFor="w-fullname" className="block text-xs font-medium text-slate-600 mb-1">
              Wearer Full Name *
            </label>
            <input
              id="w-fullname"
              type="text"
              placeholder="Enter wearer full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div>
            <label htmlFor="w-address" className="block text-xs font-medium text-slate-600 mb-1">
              Home Street Address
            </label>
            <input
              id="w-address"
              type="text"
              placeholder="Street address & apartment"
              value={homeAddress}
              onChange={(e) => setHomeAddress(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div>
            <label htmlFor="w-city" className="block text-xs font-medium text-slate-600 mb-1">
              City / District
            </label>
            <input
              id="w-city"
              type="text"
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="w-age" className="block text-xs font-medium text-slate-600 mb-1">
                Age Band
              </label>
              <input
                id="w-age"
                type="text"
                placeholder="e.g. 70-79"
                value={ageBand}
                onChange={(e) => setAgeBand(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label htmlFor="w-sex" className="block text-xs font-medium text-slate-600 mb-1">
                Sex
              </label>
              <select
                id="w-sex"
                value={sex}
                onChange={(e) => setSex(e.target.value as 'F' | 'M')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              >
                <option value="F">Female</option>
                <option value="M">Male</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="w-start-date" className="block text-xs font-medium text-slate-600 mb-1">
                Bracelet Start Date
              </label>
              <input
                id="w-start-date"
                type="date"
                value={braceletStartedAt}
                onChange={(e) => setBraceletStartedAt(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label htmlFor="w-safe-radius" className="block text-xs font-medium text-slate-600 mb-1">
                Safe Zone Radius (m)
              </label>
              <input
                id="w-safe-radius"
                type="number"
                min={25}
                max={10000}
                value={safeZoneRadiusMeters}
                onChange={(e) => setSafeZoneRadiusMeters(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Emergency Contacts (Max 3) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Emergency Contacts (Up to 3) *</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Texts all contacts and places a voice call to Priority 1.
            </p>
          </div>
          {contacts.length < 3 && (
            <button
              type="button"
              onClick={handleAddContact}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px] shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add
            </button>
          )}
        </div>

        {contacts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center space-y-3">
            <p className="text-xs text-slate-600">
              No emergency contacts added yet. Add up to 3 phone numbers with country code.
            </p>
            <button
              type="button"
              onClick={handleAddContact}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[44px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Primary Contact
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {contacts.map((contact, idx) => (
              <div key={contact.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Priority {contact.priority}{' '}
                    {contact.priority === 1
                      ? '(SMS + Voice Call)'
                      : contact.priority === 2
                        ? '(SMS + Escalation)'
                        : '(SMS)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveContact(idx)}
                    aria-label={`Remove contact ${contact.name || idx + 1}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline min-h-[36px]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label htmlFor={`cname-${idx}`} className="block text-xs font-medium text-slate-600 mb-1">
                      Full Name
                    </label>
                    <input
                      id={`cname-${idx}`}
                      type="text"
                      placeholder="Contact full name"
                      value={contact.name}
                      onChange={(e) => handleContactChange(idx, 'name', e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                    />
                  </div>
                  <div>
                    <label htmlFor={`cphone-${idx}`} className="block text-xs font-medium text-slate-600 mb-1">
                      Phone Number
                    </label>
                    <input
                      id={`cphone-${idx}`}
                      type="tel"
                      placeholder="+1 555 010 9988"
                      value={contact.phone}
                      onChange={(e) => handleContactChange(idx, 'phone', e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor={`crel-${idx}`} className="block text-xs font-medium text-slate-600 mb-1">
                        Relationship
                      </label>
                      <input
                        id={`crel-${idx}`}
                        type="text"
                        placeholder="e.g. Son, Nurse"
                        value={contact.relation}
                        onChange={(e) => handleContactChange(idx, 'relation', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                      />
                    </div>
                    <div>
                      <label htmlFor={`cchan-${idx}`} className="block text-xs font-medium text-slate-600 mb-1">
                        Channel
                      </label>
                      <select
                        id={`cchan-${idx}`}
                        value={contact.channel}
                        onChange={(e) => handleContactChange(idx, 'channel', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
                      >
                        <option value="sms_voice">SMS + Call</option>
                        <option value="sms">SMS</option>
                        <option value="whatsapp">WhatsApp</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Local Emergency Services & Care Team */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">
          Hospital &amp; Care Team (Optional)
        </h2>
        <div className="space-y-3">
          <div>
            <label htmlFor="h-name" className="block text-xs font-medium text-slate-600 mb-1">
              Nearest Hospital Name
            </label>
            <input
              id="h-name"
              type="text"
              placeholder="Hospital or clinic name"
              value={nearestHospitalName}
              onChange={(e) => setNearestHospitalName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="h-dist" className="block text-xs font-medium text-slate-600 mb-1">
                Distance
              </label>
              <input
                id="h-dist"
                type="text"
                placeholder="e.g. 2.1 km"
                value={nearestHospitalDistance}
                onChange={(e) => setNearestHospitalDistance(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label htmlFor="h-phone" className="block text-xs font-medium text-slate-600 mb-1">
                Hospital Phone
              </label>
              <input
                id="h-phone"
                type="tel"
                placeholder="+..."
                value={nearestHospitalPhone}
                onChange={(e) => setNearestHospitalPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>
          <div>
            <label htmlFor="e-nums" className="block text-xs font-medium text-slate-600 mb-1">
              Local Emergency Numbers
            </label>
            <input
              id="e-nums"
              type="text"
              placeholder="e.g. 150, 15 or 112 or 911"
              value={emergencyNumbers}
              onChange={(e) => setEmergencyNumbers(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="op-name" className="block text-xs font-medium text-slate-600 mb-1">
                Duty Operator
              </label>
              <input
                id="op-name"
                type="text"
                placeholder="Operator name"
                value={operatorName}
                onChange={(e) => setOperatorName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label htmlFor="cg-name" className="block text-xs font-medium text-slate-600 mb-1">
                Caregiver Name
              </label>
              <input
                id="cg-name"
                type="text"
                placeholder="Caregiver name"
                value={caregiverName}
                onChange={(e) => setCaregiverName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Alert Language */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Alert Language</h2>
        <div className="space-y-2">
          {LANGUAGE_OPTIONS.map((opt) => (
            <label
              key={opt.value}
              className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                language === opt.value
                  ? 'border-teal-700 bg-teal-50/40'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="wearer-language"
                value={opt.value}
                checked={language === opt.value}
                onChange={() => setLanguage(opt.value)}
                className="mt-1 accent-teal-700"
              />
              <div>
                <div className="text-sm font-semibold text-slate-900">{opt.label}</div>
                <div className="text-xs text-slate-500 mt-0.5">{opt.sample}</div>
              </div>
            </label>
          ))}
        </div>
      </section>

      {/* Background High-Priority Push Alerts */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              Background Incident Alerts
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Sends an urgent device notification whenever an emergency incident opens while TapAid is in the background.
            </p>
          </div>
          <span
            className={`text-xs font-semibold shrink-0 ${
              pushNotifications.isEnabled
                ? 'text-teal-700'
                : pushNotifications.permission === 'denied'
                  ? 'text-red-700'
                  : 'text-slate-500'
            }`}
          >
            {pushNotifications.permission === 'unsupported'
              ? 'Unsupported'
              : pushNotifications.permission === 'denied'
                ? 'Blocked'
                : pushNotifications.isEnabled
                  ? 'Active'
                  : 'Off'}
          </span>
        </div>

        {pushNotifications.error && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            {pushNotifications.error}
          </div>
        )}

        <button
          type="button"
          disabled={pushNotifications.isLoading || pushNotifications.permission === 'unsupported'}
          onClick={() => {
            if (pushNotifications.isEnabled) {
              void pushNotifications.onDisable();
            } else {
              void pushNotifications.onEnable();
            }
          }}
          className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[44px] disabled:opacity-60 ${
            pushNotifications.isEnabled
              ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              : 'bg-teal-700 text-white hover:bg-teal-800'
          }`}
        >
          <BellRing className="h-4 w-4" aria-hidden="true" />
          {pushNotifications.isLoading
            ? 'Updating Alert Settings...'
            : pushNotifications.isEnabled
              ? 'Disable Background Alerts'
              : 'Enable Background Alerts'}
        </button>
      </section>

      {/* Consent & PDF Data Export */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Consent &amp; Medical PDF Export
          </h2>
          <span className="text-xs font-semibold text-teal-700">
            {wearer.consentSigned ? 'Signed' : 'Pending'}
          </span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          Authorizes automatic life-safety SMS &amp; calls to listed contacts and medical directive enforcement.
        </p>
        <div>
          <label htmlFor="c-signers" className="block text-xs font-medium text-slate-600 mb-1">
            Consent Signers (comma-separated)
          </label>
          <input
            id="c-signers"
            type="text"
            placeholder="Wearer name, Primary contact name"
            value={signerInput}
            onChange={(e) => setSignerInput(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-700"
          />
        </div>
        {wearer.consentSignedAt && (
          <div className="font-mono text-[11px] text-slate-500">
            Recorded: {new Date(wearer.consentSignedAt).toLocaleDateString()}
          </div>
        )}
        <div className="pt-1 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSign}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
          >
            {wearer.consentSigned ? 'Re-verify Consent' : 'Record Consent'}
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
          >
            <FileDown className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            Export PDF
          </button>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 min-h-[44px]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          ) : (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-red-700 min-h-[44px]"
            >
              Confirm Reset
            </button>
          )}
        </div>
      </section>
      </div>

      {/* Bottom Save Action */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[48px]"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>
    </form>
  );
};
