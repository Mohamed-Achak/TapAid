import type {DraftCheckerResult, DraftCheckerRuleResult, WearerLanguage} from './types.ts';

const FORBIDDEN_DIAGNOSIS_TERMS = [
  'heart attack',
  'stroke',
  'myocardial infarction',
  'cardiac arrest',
  'atrial fibrillation',
  'afib',
  'infarctus',
  'avc',
  'crise cardiaque',
  'arrêt cardiaque',
  'fibrillation',
  'جلطة',
  'سكتة قلبية',
  'أزمة قلبية',
  'نوبة قلبية',
];

const PHONE_REGEX = /(\+?\d[\d\s\-().]{6,}\d)/;
const TIME_REGEX = /\b([01]?\d|2[0-3]):[0-5]\d\b/;

function containsArabicScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/**
 * E2 Draft Checker (deterministic eval gate between Incident Agent and Approval Gate).
 * Checks:
 * 1. Right language (Arabic/Darija must contain Arabic script unless French is selected, French must not be Arabic script)
 * 2. No medical diagnosis words ("heart attack", "stroke", "infarctus", "AVC", etc.)
 * 3. <= 2 SMS segments (GSM-7: <= 306 chars, UCS-2: <= 134 chars)
 * 4. Place & time present (hh:mm + location token / address reference)
 * 5. No raw phone numbers typed by the model (PII filled in by Notification Gateway after approval)
 */
export function runDraftChecker(params: {
  draftText: string;
  expectedLanguage: WearerLanguage;
  locationKeyword?: string;
}): DraftCheckerResult {
  const {draftText, expectedLanguage, locationKeyword} = params;
  const trimmed = draftText.trim();
  const normalized = trimmed.toLowerCase();

  // Rule 1: Language match
  const hasArabic = containsArabicScript(trimmed);
  const languageOk =
    trimmed.length > 0 &&
    (expectedLanguage === 'fr' || expectedLanguage === 'en' ? !hasArabic : hasArabic);

  // Rule 2: No diagnosis words
  const matchedDiagnosis = FORBIDDEN_DIAGNOSIS_TERMS.find((term) =>
    normalized.includes(term.toLowerCase())
  );
  const noDiagnosisOk = !matchedDiagnosis;

  // Rule 3: <= 2 SMS segments
  const isUcs2 = hasArabic || /[^\x00-\x7F]/.test(trimmed);
  const singleSegMax = isUcs2 ? 70 : 160;
  const multiSegMax = isUcs2 ? 67 : 153;
  const smsSegments =
    trimmed.length === 0
      ? 0
      : trimmed.length <= singleSegMax
        ? 1
        : Math.ceil(trimmed.length / multiSegMax);
  const lengthOk = trimmed.length > 0 && smsSegments <= 2;

  // Rule 4: Place & time present
  const hasTime = TIME_REGEX.test(trimmed);
  const hasPlace =
    trimmed.includes('{{PLACE}}') ||
    (locationKeyword ? normalized.includes(locationKeyword.toLowerCase()) : false) ||
    /\b(rue|avenue|av|bd|boulevard|st|street|road|rd|quartier|hay|home|domicile|address|حي|شارع|زنقة|الدار)\b/i.test(
      trimmed
    );
  const placeAndTimeOk = hasTime && hasPlace;

  // Rule 5: No raw phone numbers typed by model
  const noRawPiiPhoneOk = !PHONE_REGEX.test(trimmed);

  const rules: DraftCheckerRuleResult[] = [
    {
      rule: 'Language match',
      passed: languageOk,
      detail: languageOk
        ? `Matches target language (${expectedLanguage.toUpperCase()})`
        : `Expected ${expectedLanguage.toUpperCase()} script`,
    },
    {
      rule: 'No medical diagnosis',
      passed: noDiagnosisOk,
      detail: noDiagnosisOk
        ? 'No forbidden diagnostic claims'
        : `Forbidden term found: "${matchedDiagnosis}"`,
    },
    {
      rule: 'SMS length <= 2 segments',
      passed: lengthOk,
      detail: `${smsSegments} SMS segment(s) · ${trimmed.length} chars (${isUcs2 ? 'UCS-2' : 'GSM-7'})`,
    },
    {
      rule: 'Place & time present',
      passed: placeAndTimeOk,
      detail: placeAndTimeOk
        ? 'Includes incident time (hh:mm) and location'
        : `Missing ${!hasTime ? 'time (hh:mm)' : ''}${!hasTime && !hasPlace ? ' & ' : ''}${!hasPlace ? 'location' : ''}`,
    },
    {
      rule: 'No raw phone numbers',
      passed: noRawPiiPhoneOk,
      detail: noRawPiiPhoneOk
        ? 'Pseudonymized placeholders intact for Gateway'
        : 'Model included a raw phone number',
    },
  ];

  return {
    passed: rules.every((r) => r.passed),
    smsSegments,
    charCount: trimmed.length,
    rules,
  };
}
