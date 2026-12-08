import {
  Activity,
  ArrowDownUp,
  ArrowUpRight,
  BatteryCharging,
  Bot,
  Calendar,
  Eye,
  ExternalLink,
  FileDown,
  HeartPulse,
  LocateFixed,
  Lock,
  MapPin,
  Moon,
  PieChart,
  RefreshCw,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {
  type CaregiverDailyBrief,
  DEFAULT_HOME_COORDS,
  filterDailyHistoryByRange,
  mergeLiveSampleIntoTodayMetric,
} from '../core/familyHealth';
import {exportHealthReportPdf} from '../utils/pdfExport';
import type {
  DailyHealthMetric,
  SensorSample,
  WearerLocationState,
  WearerProfile,
} from '../core/types';
import {WearerLocationMap} from './WearerLocationMap';

interface FamilyCaregiverViewProps {
  wearer: WearerProfile;
  location: WearerLocationState;
  dailyMetrics: DailyHealthMetric[];
  latestSample: SensorSample;
  hasLiveTelemetry: boolean;
  mapsApiKey: string;
  quotaExceeded: boolean;
  onUpdateLocation: (params: {
    lat: number;
    lng: number;
    accuracyMeters?: number;
    signalSource?: WearerLocationState['signalSource'];
    movingState?: WearerLocationState['movingState'];
    locationLabel?: string;
  }) => Promise<void>;
  onSyncLiveSample: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenWellbeingDetail: (
    metric: 'stress' | 'body_battery' | 'sleep' | 'heart_rate' | 'spo2' | 'respiration',
    date?: string
  ) => void;
  onUpdateFamilySharing: (params: {
    accepted: boolean;
    caregiverLabel?: string;
    shareLocation: boolean;
    shareHealthMetrics: boolean;
    noticeAcknowledged: boolean;
  }) => Promise<void>;
  aiBrief: CaregiverDailyBrief | null;
  aiBriefLoading: boolean;
  onRequestAiBrief: () => Promise<void>;
}

type TrendTab = 'energy_sleep' | 'stress' | 'heart_spo2' | 'respiration';
type DateRange = '7d' | '14d' | '30d' | 'all';

function stressLabel(score: number): string {
  if (score >= 60) return 'Elevated';
  if (score >= 38) return 'Moderate';
  return 'Low / Calm';
}

export const FamilyCaregiverView: React.FC<FamilyCaregiverViewProps> = ({
  wearer,
  location,
  dailyMetrics,
  latestSample,
  hasLiveTelemetry,
  mapsApiKey,
  quotaExceeded,
  onUpdateLocation,
  onSyncLiveSample,
  onOpenSettings,
  onOpenWellbeingDetail,
  onUpdateFamilySharing,
  aiBrief,
  aiBriefLoading,
  onRequestAiBrief,
}) => {
  const [trendTab, setTrendTab] = useState<TrendTab>('energy_sleep');
  const [range, setRange] = useState<DateRange>('14d');
  const [sortNewestFirst, setSortNewestFirst] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [locBusy, setLocBusy] = useState(false);
  const [locNotice, setLocNotice] = useState<string | null>(null);
  const [showSensorNote, setShowSensorNote] = useState(false);

  const sharingConsent = wearer.familySharingConsent ?? {
    accepted: false,
    acceptedAt: '',
    caregiverLabel: '',
    shareLocation: true,
    shareHealthMetrics: true,
    noticeAcknowledged: false,
  };

  const defaultCaregiverName =
    sharingConsent.caregiverLabel ||
    wearer.caregiverName.trim() ||
    wearer.contacts[0]?.name ||
    'Designated Caregiver';

  const [caregiverLabelInput, setCaregiverLabelInput] = useState(defaultCaregiverName);
  const [shareLocInput, setShareLocInput] = useState(sharingConsent.shareLocation);
  const [shareMetricsInput, setShareMetricsInput] = useState(sharingConsent.shareHealthMetrics);
  const [noticeAckInput, setNoticeAckInput] = useState(sharingConsent.noticeAcknowledged);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [manageSharingOpen, setManageSharingOpen] = useState(false);

  useEffect(() => {
    setCaregiverLabelInput(
      sharingConsent.caregiverLabel ||
        wearer.caregiverName.trim() ||
        wearer.contacts[0]?.name ||
        'Designated Caregiver'
    );
    setShareLocInput(sharingConsent.shareLocation);
    setShareMetricsInput(sharingConsent.shareHealthMetrics);
    setNoticeAckInput(sharingConsent.noticeAcknowledged);
  }, [
    sharingConsent.caregiverLabel,
    sharingConsent.noticeAcknowledged,
    sharingConsent.shareHealthMetrics,
    sharingConsent.shareLocation,
    wearer.caregiverName,
    wearer.contacts,
  ]);

  const homeLat =
    typeof wearer.homeLat === 'number' && Number.isFinite(wearer.homeLat)
      ? wearer.homeLat
      : DEFAULT_HOME_COORDS.lat;
  const homeLng =
    typeof wearer.homeLng === 'number' && Number.isFinite(wearer.homeLng)
      ? wearer.homeLng
      : DEFAULT_HOME_COORDS.lng;
  const safeZoneRadiusMeters =
    typeof wearer.safeZoneRadiusMeters === 'number' && wearer.safeZoneRadiusMeters > 0
      ? wearer.safeZoneRadiusMeters
      : 250;

  const wearerDisplay = wearer.fullName.trim() || 'Wearer';

  const mergedDailyMetrics = useMemo(() => {
    if (dailyMetrics.length === 0) return [];
    if (!hasLiveTelemetry || latestSample.bpm <= 0) return dailyMetrics;
    const copy = [...dailyMetrics];
    copy[copy.length - 1] = mergeLiveSampleIntoTodayMetric(copy[copy.length - 1], latestSample);
    return copy;
  }, [dailyMetrics, hasLiveTelemetry, latestSample]);

  const todayMetric = mergedDailyMetrics[mergedDailyMetrics.length - 1];
  const visibleChartDays = useMemo(
    () => filterDailyHistoryByRange(mergedDailyMetrics, range),
    [mergedDailyMetrics, range]
  );

  const selectedDay =
    mergedDailyMetrics.find((d) => d.date === selectedDate) ?? todayMetric;

  const orderedTableRows = useMemo(() => {
    const list = [...mergedDailyMetrics];
    return sortNewestFirst ? list.reverse() : list;
  }, [mergedDailyMetrics, sortNewestFirst]);

  const periodAverages = useMemo(() => {
    const src = visibleChartDays;
    if (src.length === 0) {
      return {
        avgHr: 0,
        avgSpo2: 0,
        avgStress: 0,
        avgBattery: 0,
        avgSleep: 0,
        avgResp: 0,
      };
    }
    const sum = src.reduce(
      (acc, d) => ({
        hr: acc.hr + d.heartRateAvgBpm,
        spo2: acc.spo2 + d.spo2AvgPct,
        stress: acc.stress + d.stressLevel,
        battery: acc.battery + d.bodyBattery,
        sleep: acc.sleep + d.sleepScore,
        resp: acc.resp + d.respirationBpm,
      }),
      {hr: 0, spo2: 0, stress: 0, battery: 0, sleep: 0, resp: 0}
    );
    const n = src.length;
    return {
      avgHr: Math.round(sum.hr / n),
      avgSpo2: Math.round(sum.spo2 / n),
      avgStress: Math.round(sum.stress / n),
      avgBattery: Math.round(sum.battery / n),
      avgSleep: Math.round(sum.sleep / n),
      avgResp: Number((sum.resp / n).toFixed(1)),
    };
  }, [visibleChartDays]);

  const handleBrowserGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocNotice('Browser geolocation is not supported in this browser.');
      return;
    }
    setLocBusy(true);
    setLocNotice(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await onUpdateLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: Math.round(pos.coords.accuracy || 20),
            signalSource: 'browser_gps',
            movingState: 'walking',
            locationLabel: 'Live Device GPS Fix',
          });
          setLocNotice('Updated map pin using live device GPS.');
        } finally {
          setLocBusy(false);
        }
      },
      () => {
        setLocBusy(false);
        setLocNotice('Location permission was denied. Allow Location access in iPhone Settings to update the live map pin.');
      },
      {enableHighAccuracy: true, timeout: 8000}
    );
  };

  const handleAcceptSharing = async () => {
    setConsentError(null);
    if (!noticeAckInput) {
      setConsentError('Please confirm the wearer sharing awareness checkbox before continuing.');
      return;
    }
    if (!shareLocInput && !shareMetricsInput) {
      setConsentError('Select at least one category (Live Location or Health Metrics) to share.');
      return;
    }
    setConsentBusy(true);
    try {
      await onUpdateFamilySharing({
        accepted: true,
        caregiverLabel: caregiverLabelInput.trim() || 'Designated Caregiver',
        shareLocation: shareLocInput,
        shareHealthMetrics: shareMetricsInput,
        noticeAcknowledged: true,
      });
      setManageSharingOpen(false);
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : 'Unable to save sharing preferences.');
    } finally {
      setConsentBusy(false);
    }
  };

  const handleSaveSharingScopes = async () => {
    setConsentError(null);
    if (!shareLocInput && !shareMetricsInput) {
      setConsentError('Select at least one scope or click Pause All Sharing.');
      return;
    }
    setConsentBusy(true);
    try {
      await onUpdateFamilySharing({
        accepted: true,
        caregiverLabel: caregiverLabelInput.trim() || 'Designated Caregiver',
        shareLocation: shareLocInput,
        shareHealthMetrics: shareMetricsInput,
        noticeAcknowledged: true,
      });
      setManageSharingOpen(false);
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : 'Unable to update sharing settings.');
    } finally {
      setConsentBusy(false);
    }
  };

  const handlePauseAllSharing = async () => {
    setConsentBusy(true);
    setConsentError(null);
    try {
      await onUpdateFamilySharing({
        accepted: false,
        caregiverLabel: caregiverLabelInput.trim(),
        shareLocation: shareLocInput,
        shareHealthMetrics: shareMetricsInput,
        noticeAcknowledged: false,
      });
      setManageSharingOpen(false);
    } finally {
      setConsentBusy(false);
    }
  };

  if (!sharingConsent.accepted) {
    return (
      <div className="space-y-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-teal-700">
                Wearer Privacy &amp; Caregiver Transparency
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Accept Caregiver Sharing Before Viewing Map &amp; Health Data
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl">
                {wearerDisplay} must be aware of and explicitly consent to sharing live location and daily bracelet health readings with their caregiver.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                1. Choose What This Bracelet Shares
              </h2>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shareLocInput}
                  onChange={(e) => setShareLocInput(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-teal-700"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong className="text-slate-900 block">
                    Live Map Location &amp; Home Safe Zone
                  </strong>
                  Real-time pin on Google Maps, distance from home safe zone, and walking/resting status.
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shareMetricsInput}
                  onChange={(e) => setShareMetricsInput(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-teal-700"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong className="text-slate-900 block">
                    Daily Health &amp; Wellbeing Metrics
                  </strong>
                  Stress %, Body Battery %, Sleep Score, Heart Rate, Blood Oxygen (SpO2), and Respiration since Day 1.
                </span>
              </label>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                2. Caregiver &amp; Wearer Awareness Notice
              </h2>

              <div>
                <label
                  htmlFor="caregiver-share-label"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Caregiver Receiving Access
                </label>
                <input
                  id="caregiver-share-label"
                  type="text"
                  value={caregiverLabelInput}
                  onChange={(e) => setCaregiverLabelInput(e.target.value)}
                  placeholder="e.g., Son (Karim)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <label className="flex items-start gap-3 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={noticeAckInput}
                  onChange={(e) => setNoticeAckInput(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  I confirm the wearer ({wearerDisplay}) is aware that selected bracelet location and health metrics will be visible to this caregiver, and can pause or revoke sharing anytime.
                </span>
              </label>
            </div>
          </div>

          {consentError && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {consentError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500">
              A persistent sharing notice remains visible whenever caregiver access is active.
            </span>
            <button
              type="button"
              disabled={consentBusy}
              onClick={() => void handleAcceptSharing()}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {consentBusy ? 'Saving...' : 'Accept & Share with Caregiver'}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Persistent Wearer Awareness Banner */}
      <section className="rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs text-slate-800">
            <Eye className="h-4 w-4 text-teal-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <span>
              <strong>Wearer Sharing Active:</strong> {wearerDisplay}&apos;s{' '}
              {[
                sharingConsent.shareLocation ? 'Live Map Location' : null,
                sharingConsent.shareHealthMetrics ? 'Daily Health Metrics' : null,
              ]
                .filter(Boolean)
                .join(' & ')}{' '}
              shared with{' '}
              <strong>{sharingConsent.caregiverLabel || 'Designated Caregiver'}</strong>
              {sharingConsent.acceptedAt
                ? ` · Accepted ${new Date(sharingConsent.acceptedAt).toLocaleDateString()}`
                : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setManageSharingOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap self-start sm:self-auto"
          >
            {manageSharingOpen ? 'Close Sharing Controls' : 'Pause / Manage Sharing'}
          </button>
        </div>

        {manageSharingOpen && (
          <div className="border-t border-teal-200 pt-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={shareLocInput}
                  onChange={(e) => setShareLocInput(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                Share Live Map Location
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={shareMetricsInput}
                  onChange={(e) => setShareMetricsInput(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                Share Daily Health Metrics
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {consentError && <span className="text-red-700 font-medium">{consentError}</span>}
              <button
                type="button"
                disabled={consentBusy}
                onClick={() => void handleSaveSharingScopes()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Save Scopes
              </button>
              <button
                type="button"
                disabled={consentBusy}
                onClick={() => void handlePauseAllSharing()}
                className="rounded-lg border border-red-200 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Pause All Sharing
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Top Caregiver Summary Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Family Caregiver View</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Day {mergedDailyMetrics.length} since {wearer.braceletStartedAt || 'activation'}
            </span>
            {sharingConsent.shareLocation && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-semibold ${
                    location.insideSafeZone ? 'text-teal-700' : 'text-amber-700'
                  }`}
                >
                  {location.insideSafeZone
                    ? `Inside Home Zone (${location.distanceFromHomeMeters} m)`
                    : `Outside Safe Zone (${location.distanceFromHomeMeters} m)`}
                </span>
              </>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {wearerDisplay} — Live Map &amp; Daily Health
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sharingConsent.shareHealthMetrics && (
            <button
              type="button"
              onClick={() =>
                exportHealthReportPdf({
                  wearer,
                  days: mergedDailyMetrics,
                  location,
                  brief: aiBrief,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
            >
              <FileDown className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Export PDF
            </button>
          )}
          {hasLiveTelemetry && sharingConsent.shareHealthMetrics && (
            <button
              type="button"
              onClick={() => void onSyncLiveSample()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Save Live Sample to Today
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px]"
          >
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            Start Date &amp; Home Zone
          </button>
        </div>
      </section>

      {/* AI-Native Daily Caregiver Brief */}
      {sharingConsent.shareHealthMetrics && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900">
                AI Caregiver Daily Brief
              </h2>
              <span className="text-[11px] text-slate-500">
                · {aiBrief?.source === 'gemini' ? 'Gemini AI Live' : 'On-Device Summary'}
              </span>
            </div>
            <button
              type="button"
              disabled={aiBriefLoading}
              onClick={() => void onRequestAiBrief()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 min-h-[40px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-teal-700 ${aiBriefLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {aiBriefLoading ? 'Analyzing...' : aiBrief ? 'Refresh AI Brief' : 'Generate AI Brief'}
            </button>
          </div>
          {aiBrief ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-900">{aiBrief.headline}</p>
              <p className="text-xs text-slate-600 leading-relaxed">{aiBrief.summary}</p>
              {aiBrief.recommendations.length > 0 && (
                <ul className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                  {aiBrief.recommendations.map((rec, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 leading-relaxed"
                    >
                      {rec}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              Tap <strong>Generate AI Brief</strong> to synthesize today&apos;s Sleep, Stress, Body Battery, Heart Rate, SpO2, and Home Safe Zone status.
            </p>
          )}
        </section>
      )}

      {/* Top Split: Live Google Map (7 cols) + Today's Health Snapshot & SpO2 Hardware Answer (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          {!sharingConsent.shareLocation ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2">
              <Lock className="h-7 w-7 text-slate-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900">Live Map Location Paused</h2>
              <p className="text-xs text-slate-600 max-w-sm">
                {wearerDisplay} has paused GPS location sharing. Open Pause / Manage Sharing above if the wearer chooses to re-enable Live Map Location.
              </p>
            </div>
          ) : (
            <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                Live Bracelet Location
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {location.locationLabel} · Updated{' '}
                <span className="font-mono tabular-nums">
                  {new Date(location.updatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>{' '}
                · Accuracy <span className="font-mono tabular-nums">±{location.accuracyMeters} m</span>
              </p>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Directions
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          <WearerLocationMap
            apiKey={mapsApiKey}
            wearerName={wearerDisplay}
            homeLat={homeLat}
            homeLng={homeLng}
            safeZoneRadiusMeters={safeZoneRadiusMeters}
            location={location}
            bpm={
              hasLiveTelemetry && latestSample.bpm > 0
                ? latestSample.bpm
                : todayMetric?.heartRateAvgBpm ?? 0
            }
            spo2={
              hasLiveTelemetry && latestSample.spo2 > 0
                ? latestSample.spo2
                : todayMetric?.spo2AvgPct ?? 0
            }
            quotaExceeded={quotaExceeded}
          />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={locBusy}
                onClick={handleBrowserGps}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 min-h-[38px]"
              >
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                {locBusy ? 'Locating...' : 'Update with Live Phone GPS'}
              </button>
            </div>
            {locNotice && <p className="text-xs text-slate-600">{locNotice}</p>}
          </div>
            </>
          )}
        </section>

        {/* Right Column: Today's Health Snapshot + Oxygen Sensor Capability */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          {!sharingConsent.shareHealthMetrics ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2">
              <Lock className="h-7 w-7 text-slate-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900">Health Metrics Paused</h2>
              <p className="text-xs text-slate-600 max-w-sm">
                Daily vitals sharing is paused by {wearerDisplay}. Enable Share Daily Health Metrics in Manage Sharing to inspect Stress, Body Battery, and vitals.
              </p>
            </div>
          ) : (
            <>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Today&apos;s Health Snapshot
                </h2>
                <p className="text-xs text-slate-500">
                  {todayMetric ? `Day ${todayMetric.dayNumber} · ${todayMetric.date}` : 'No data yet'}
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-700">
                {todayMetric?.status ?? 'Optimal'}
              </span>
            </div>

            {todayMetric && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('heart_rate', todayMetric.date)}
                  aria-label={`Open Heart Rate chart (${todayMetric.heartRateAvgBpm} BPM)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <HeartPulse className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>Heart Rate</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.heartRateAvgBpm}{' '}
                    <span className="text-xs font-normal text-slate-500">BPM</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    Rest {todayMetric.heartRateRestingBpm} · Max {todayMetric.heartRateMaxBpm}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('spo2', todayMetric.date)}
                  aria-label={`Open Blood Oxygen chart (${todayMetric.spo2AvgPct}%)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>Blood Oxygen (SpO2)</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.spo2AvgPct}
                    <span className="text-xs font-normal text-slate-500">%</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Optical oxygen check
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('stress', todayMetric.date)}
                  aria-label={`Open Stress Level pie chart (${todayMetric.stressLevel}%)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <PieChart className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                      <span>Stress Level</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.stressLevel}
                    <span className="text-xs font-normal text-slate-500">%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      style={{width: `${todayMetric.stressLevel}%`}}
                      className={`h-full rounded-full ${
                        todayMetric.stressLevel >= 60
                          ? 'bg-red-600'
                          : todayMetric.stressLevel >= 38
                            ? 'bg-amber-500'
                            : 'bg-teal-700'
                      }`}
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {stressLabel(todayMetric.stressLevel)} · Pie chart
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('body_battery', todayMetric.date)}
                  aria-label={`Open Body Battery pie chart (${todayMetric.bodyBattery}%)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <BatteryCharging className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>Body Battery</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.bodyBattery}
                    <span className="text-xs font-normal text-slate-500">%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      style={{width: `${todayMetric.bodyBattery}%`}}
                      className="h-full rounded-full bg-teal-700"
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {todayMetric.bodyBattery >= 65 ? 'Charged' : 'Moderate'} · Pie chart
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('sleep', todayMetric.date)}
                  aria-label={`Open Sleep Score pie chart (${todayMetric.sleepScore}%)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <Moon className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                      <span>Sleep Score</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.sleepScore}
                    <span className="text-xs font-normal text-slate-500">%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      style={{width: `${todayMetric.sleepScore}%`}}
                      className="h-full rounded-full bg-indigo-600"
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                    {todayMetric.sleepHours}h · Pie chart
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWellbeingDetail('respiration', todayMetric.date)}
                  aria-label={`Open Respiration chart (${todayMetric.respirationBpm} br/min)`}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-400 p-3.5 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <Wind className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      <span>Respiration</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-teal-700 opacity-75 group-hover:opacity-100" aria-hidden="true" />
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {todayMetric.respirationBpm}{' '}
                    <span className="text-xs font-normal text-slate-500">br/min</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {todayMetric.steps.toLocaleString()} steps · Charts
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Blood Oxygen Sensor Note */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">
                Can the Heart Sensor Measure Oxygen?
              </span>
              <button
                type="button"
                onClick={() => setShowSensorNote((v) => !v)}
                className="font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                {showSensorNote ? 'Hide details' : 'How it works'}
              </button>
            </div>
            <p className="text-slate-700 leading-relaxed">
              <strong>Yes:</strong> Your bracelet&apos;s heartbeat sensor also measures{' '}
              <strong>Blood Oxygen (SpO2 %)</strong> directly on the wrist alongside heartbeat and breathing.
            </p>
            {showSensorNote && (
              <p className="text-slate-600 leading-relaxed pt-1 border-t border-slate-200">
                Blood oxygen readings are clearest when the bracelet sits snugly on the wrist while resting. Stress, Body Battery, Sleep Score, and Breathing Rate are calculated from heartbeat rhythm and daily movement.
              </p>
            )}
          </div>
            </>
          )}
        </section>
      </div>

      {sharingConsent.shareHealthMetrics && (
        <>

      {/* Daily Health Trends Chart Since Day 1 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Daily Health Trends Since Day 1
            </h2>
            <p className="text-xs text-slate-500">
              Showing {visibleChartDays.length} of {mergedDailyMetrics.length} tracked days · Averages:{' '}
              <span className="font-mono tabular-nums">
                {periodAverages.avgHr} BPM · {periodAverages.avgSpo2}% SpO2 · Stress {periodAverages.avgStress} · Battery {periodAverages.avgBattery} · Sleep {periodAverages.avgSleep} · Resp {periodAverages.avgResp} br/min
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  {id: '7d', label: '7D'},
                  {id: '14d', label: '14D'},
                  {id: '30d', label: '30D'},
                  {id: 'all', label: 'Since Day 1'},
                ] as Array<{id: DateRange; label: string}>
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    range === r.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Metric Category Selector */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
          {(
            [
              {id: 'energy_sleep', label: 'Body Battery & Sleep'},
              {id: 'stress', label: 'Stress Level'},
              {id: 'heart_spo2', label: 'Heart Rate & SpO2'},
              {id: 'respiration', label: 'Respiration Rate'},
            ] as Array<{id: TrendTab; label: string}>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTrendTab(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                trendTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Interactive Day Columns */}
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
          <div className="flex items-end gap-1.5 sm:gap-2 h-44 overflow-x-auto pb-1">
            {visibleChartDays.map((day) => {
              const isSelected = selectedDay?.date === day.date;
              const primaryPct =
                trendTab === 'energy_sleep'
                  ? day.bodyBattery
                  : trendTab === 'stress'
                    ? day.stressLevel
                    : trendTab === 'heart_spo2'
                      ? Math.max(15, Math.min(100, ((day.heartRateAvgBpm - 40) / 90) * 100))
                      : Math.max(15, Math.min(100, ((day.respirationBpm - 10) / 16) * 100));

              const secondaryPct =
                trendTab === 'energy_sleep'
                  ? day.sleepScore
                  : trendTab === 'heart_spo2'
                    ? day.spo2AvgPct
                    : null;

              const primaryLabel =
                trendTab === 'energy_sleep'
                  ? `${day.bodyBattery}`
                  : trendTab === 'stress'
                    ? `${day.stressLevel}`
                    : trendTab === 'heart_spo2'
                      ? `${day.heartRateAvgBpm}`
                      : `${day.respirationBpm}`;

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  aria-label={`Inspect Day ${day.dayNumber} (${day.date})`}
                  className={`flex-1 min-w-[28px] h-full flex flex-col items-center justify-end gap-1.5 rounded-lg px-1 py-1 transition-colors ${
                    isSelected ? 'bg-white ring-1 ring-teal-700' : 'hover:bg-white/70'
                  }`}
                >
                  <span className="text-[10px] font-mono tabular-nums font-semibold text-slate-700">
                    {primaryLabel}
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                    <div
                      style={{height: `${Math.max(10, primaryPct)}%`}}
                      className={`w-full max-w-[14px] rounded-t-xs ${
                        trendTab === 'stress' && day.stressLevel >= 58
                          ? 'bg-amber-600'
                          : 'bg-teal-700'
                      }`}
                    />
                    {secondaryPct !== null && (
                      <div
                        style={{height: `${Math.max(10, secondaryPct)}%`}}
                        className="w-full max-w-[10px] rounded-t-xs bg-slate-400"
                      />
                    )}
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-slate-500">
                    D{day.dayNumber}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            {selectedDay ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 font-mono tabular-nums">
                <span className="font-sans font-bold text-slate-900">
                  Day {selectedDay.dayNumber} ({selectedDay.date})
                </span>
                <span>HR {selectedDay.heartRateAvgBpm} BPM</span>
                <span>SpO2 {selectedDay.spo2AvgPct}%</span>
                <span>Stress {selectedDay.stressLevel}/100</span>
                <span>Battery {selectedDay.bodyBattery}/100</span>
                <span>Sleep {selectedDay.sleepScore}/100 ({selectedDay.sleepHours}h)</span>
                <span>Resp {selectedDay.respirationBpm} br/min</span>
              </div>
            ) : (
              <span className="text-slate-500">Select a day bar to inspect detailed metrics.</span>
            )}

            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-teal-700 inline-block" />
                {trendTab === 'energy_sleep'
                  ? 'Body Battery'
                  : trendTab === 'stress'
                    ? 'Stress Score'
                    : trendTab === 'heart_spo2'
                      ? 'Avg HR'
                      : 'Respiration'}
              </span>
              {(trendTab === 'energy_sleep' || trendTab === 'heart_spo2') && (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 inline-block" />
                  {trendTab === 'energy_sleep' ? 'Sleep Score' : 'SpO2 %'}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Day-by-Day Table Since Bracelet Start */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Day-by-Day Health Log (Since {wearer.braceletStartedAt || 'Day 1'})
            </h2>
            <p className="text-xs text-slate-500">
              Click any day to inspect its metrics above.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSortNewestFirst((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[38px]"
          >
            <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
            {sortNewestFirst ? 'Newest First' : 'Day 1 First'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Day / Date</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Heart Rate</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">SpO2</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Stress</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Body Battery</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Sleep Score</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Respiration</th>
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orderedTableRows.map((row) => {
                const isSelected = selectedDay?.date === row.date;
                return (
                  <tr
                    key={row.date}
                    onClick={() => setSelectedDate(row.date)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      <span className="font-bold text-slate-900">Day {row.dayNumber}</span>{' '}
                      <span className="text-slate-500">· {row.date}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.heartRateAvgBpm} BPM{' '}
                      <span className="text-slate-400">({row.heartRateRestingBpm} rest)</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {row.spo2AvgPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.stressLevel}/100
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.bodyBattery}/100
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.sleepScore}/100{' '}
                      <span className="text-slate-400">({row.sleepHours}h)</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.respirationBpm} br/min
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          row.status === 'Watch'
                            ? 'text-amber-700'
                            : row.status === 'Moderate'
                              ? 'text-slate-700'
                              : 'text-teal-700'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
};
