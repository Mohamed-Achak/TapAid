import type {AlertType, SensorSample, ThresholdConfig, WearerLanguage} from './types.ts';

export const DEFAULT_THRESHOLDS: ThresholdConfig = {
  freeFallMaxG: 0.5,
  impactMinG: 2.5,
  stillnessDurationMs: 1000,
  hrHighBpm: 120,
  hrLowBpm: 45,
  hrIrregularHrvMs: 160,
};

export interface FallDetectorState {
  phase: 'idle' | 'freefall' | 'impact_wait_stillness';
  freeFallAt: number | null;
  impactAt: number | null;
  stillnessStartAt: number | null;
  peakImpactG: number;
}

export function createFallDetectorState(): FallDetectorState {
  return {
    phase: 'idle',
    freeFallAt: null,
    impactAt: null,
    stillnessStartAt: null,
    peakImpactG: 0,
  };
}

export interface DetectionOutcome {
  triggered: boolean;
  alertType: AlertType | null;
  reason: string | null;
  nextState: FallDetectorState;
}

/**
 * Pure M1 TapAid detection logic:
 * 1) SOS button press -> immediate SOS alert.
 * 2) Fall: free-fall < 0.5 g -> impact > 2.5 g within 800 ms -> 1 s stillness (0.75-1.25 g).
 * 3) Heart-rate: BPM > hrHighBpm, BPM < hrLowBpm (when worn), or HRV > hrIrregularHrvMs.
 */
export function evaluateSensorSample(
  sample: SensorSample,
  prevState: FallDetectorState,
  thresholds: ThresholdConfig = DEFAULT_THRESHOLDS
): DetectionOutcome {
  if (sample.sosPressed) {
    return {
      triggered: true,
      alertType: 'SOS',
      reason: 'SOS physical button pressed on bracelet',
      nextState: createFallDetectorState(),
    };
  }

  let state: FallDetectorState = {...prevState};
  const t = sample.timestamp;
  const g = sample.magG;

  if (state.phase === 'idle') {
    if (g < thresholds.freeFallMaxG) {
      state = {
        phase: 'freefall',
        freeFallAt: t,
        impactAt: null,
        stillnessStartAt: null,
        peakImpactG: g,
      };
    }
  } else if (state.phase === 'freefall') {
    if (state.freeFallAt !== null && t - state.freeFallAt > 850) {
      state = createFallDetectorState();
    } else if (g > thresholds.impactMinG) {
      state = {
        phase: 'impact_wait_stillness',
        freeFallAt: state.freeFallAt,
        impactAt: t,
        stillnessStartAt: null,
        peakImpactG: g,
      };
    }
  } else if (state.phase === 'impact_wait_stillness') {
    if (g > state.peakImpactG) {
      state.peakImpactG = g;
    }
    if (state.impactAt !== null && t - state.impactAt > 3500) {
      state = createFallDetectorState();
    } else if (g >= 0.75 && g <= 1.25) {
      if (state.stillnessStartAt === null) {
        state.stillnessStartAt = t;
      } else if (t - state.stillnessStartAt >= thresholds.stillnessDurationMs) {
        return {
          triggered: true,
          alertType: 'FALL',
          reason: `Fall confirmed: free-fall < ${thresholds.freeFallMaxG}g, impact ${state.peakImpactG.toFixed(1)}g, ${thresholds.stillnessDurationMs}ms stillness`,
          nextState: createFallDetectorState(),
        };
      }
    } else {
      // Movement during stillness window resets stillness start
      state.stillnessStartAt = null;
    }
  }

  // Heart rate evaluation (only when sensor detects skin contact and valid BPM > 0)
  if (sample.wearingDetected && sample.bpm > 0) {
    if (sample.bpm > thresholds.hrHighBpm) {
      return {
        triggered: true,
        alertType: 'HR_HIGH',
        reason: `Elevated heart rate (${sample.bpm} BPM > ${thresholds.hrHighBpm} BPM threshold)`,
        nextState: state,
      };
    }
    if (sample.bpm < thresholds.hrLowBpm) {
      return {
        triggered: true,
        alertType: 'HR_LOW',
        reason: `Low heart rate (${sample.bpm} BPM < ${thresholds.hrLowBpm} BPM threshold)`,
        nextState: state,
      };
    }
    if (sample.hrvMs > thresholds.hrIrregularHrvMs) {
      return {
        triggered: true,
        alertType: 'HR_IRREGULAR',
        reason: `Irregular pulse interval detected (HRV ${sample.hrvMs} ms > ${thresholds.hrIrregularHrvMs} ms)`,
        nextState: state,
      };
    }
  }

  return {
    triggered: false,
    alertType: null,
    reason: null,
    nextState: state,
  };
}

/**
 * M3 Deterministic Bracelet SMS Template (no AI, runs directly on ESP32 SIM800L).
 * Pre-approved by wearer & primary contact at onboarding (ADR-002).
 */
export function formatBraceletAlertSms(params: {
  language: WearerLanguage;
  wearerName: string;
  alertType: AlertType;
  timeHhMm: string;
  bpm: number;
  homeAddress: string;
  cellTowerId: number;
}): string {
  const {language, wearerName, alertType, timeHhMm, bpm, homeAddress, cellTowerId} = params;

  const eventLabelMap: Record<WearerLanguage, Record<AlertType, string>> = {
    en: {
      FALL: 'Fall detected',
      HR_HIGH: 'High heart rate',
      HR_LOW: 'Low heart rate',
      HR_IRREGULAR: 'Irregular pulse',
      SOS: 'SOS button pressed',
    },
    fr: {
      FALL: 'Chute détectée',
      HR_HIGH: 'Rythme cardiaque élevé',
      HR_LOW: 'Rythme cardiaque bas',
      HR_IRREGULAR: 'Pouls irrégulier',
      SOS: 'Bouton SOS pressé',
    },
    ar: {
      FALL: 'تم رصد سقوط',
      HR_HIGH: 'نبض قلب مرتفع',
      HR_LOW: 'نبض قلب منخفض',
      HR_IRREGULAR: 'اضطراب في نبض القلب',
      SOS: 'تم الضغط على زر الاستغاثة SOS',
    },
    ary: {
      FALL: 'تطرحات طيحة',
      HR_HIGH: 'دقات القلب طالعين بزاف',
      HR_LOW: 'دقات القلب هابطين',
      HR_IRREGULAR: 'دقات القلب ماشي منتظمين',
      SOS: 'ضغطات على بوطون SOS',
    },
  };

  const label = eventLabelMap[language][alertType];

  if (language === 'ar') {
    return `تنبيه TapAid: ${label} لـ ${wearerName} الساعة ${timeHhMm}. النبض: ${bpm} نبضة/د. الموقع: ${homeAddress} (برج #${cellTowerId}). أجب بـ "1" للتأكيد.`;
  }
  if (language === 'ary') {
    return `تنبيه TapAid: ${label} عند ${wearerName} مع ${timeHhMm}. دقات القلب: ${bpm} BPM. العنوان: ${homeAddress} (Cell #${cellTowerId}). جاوب بـ "1" إلا كنتي غادي تمشي.`;
  }
  if (language === 'en') {
    return `TapAid Alert: ${label} for ${wearerName} at ${timeHhMm}. Pulse: ${bpm} BPM. Location: ${homeAddress} (Cell #${cellTowerId}). Reply "1" if responding.`;
  }
  return `Alerte TapAid : ${label} pour ${wearerName} à ${timeHhMm}. Pouls : ${bpm} BPM. Lieu : ${homeAddress} (Cell #${cellTowerId}). Répondez "1" si vous intervenez.`;
}
