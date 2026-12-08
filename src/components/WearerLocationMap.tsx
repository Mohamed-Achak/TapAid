import {
  AdvancedMarker,
  APIProvider,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {ExternalLink, Home, MapPin, Navigation} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import type {WearerLocationState} from '../core/types';

interface WearerLocationMapProps {
  apiKey: string;
  wearerName: string;
  homeLat: number;
  homeLng: number;
  safeZoneRadiusMeters: number;
  location: WearerLocationState;
  bpm: number;
  spo2: number;
  quotaExceeded: boolean;
}

function MapViewportSync({lat, lng}: {lat: number; lng: number}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo({lat, lng});
  }, [map, lat, lng]);

  return null;
}

function MapCanvasContent({
  wearerName,
  homeLat,
  homeLng,
  safeZoneRadiusMeters,
  location,
  bpm,
  spo2,
  quotaExceeded,
}: Omit<WearerLocationMapProps, 'apiKey'>) {
  const status = useApiLoadingStatus();
  const [wearerMarkerRef, wearerMarker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(true);

  if (
    quotaExceeded ||
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <LocationFallbackCard
        wearerName={wearerName}
        homeLat={homeLat}
        homeLng={homeLng}
        safeZoneRadiusMeters={safeZoneRadiusMeters}
        location={location}
        reason="Interactive map tiles could not load right now; live coordinates and Google Maps navigation remain active."
      />
    );
  }

  return (
    <div className="relative h-[340px] sm:h-[400px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{lat: location.lat, lng: location.lng}}
        defaultZoom={15}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{width: '100%', height: '100%'}}
      >
        <MapViewportSync lat={location.lat} lng={location.lng} />

        {/* Home Safe Zone Anchor Pin */}
        <AdvancedMarker
          position={{lat: homeLat, lng: homeLng}}
          title={`Home Safe Zone (${safeZoneRadiusMeters} m radius)`}
        >
          <Pin background="#0F172A" borderColor="#0F172A" glyphColor="#FFFFFF" scale={0.9}>
            H
          </Pin>
        </AdvancedMarker>

        {/* Live Wearer Pin */}
        <AdvancedMarker
          ref={wearerMarkerRef}
          position={{lat: location.lat, lng: location.lng}}
          title={`${wearerName} live bracelet location`}
          onClick={() => setInfoOpen(true)}
        >
          <Pin
            background={location.insideSafeZone ? '#0F766E' : '#D97706'}
            borderColor={location.insideSafeZone ? '#115E59' : '#92400E'}
            glyphColor="#FFFFFF"
            scale={1.15}
          />
        </AdvancedMarker>

        {infoOpen && wearerMarker && (
          <InfoWindow
            anchor={wearerMarker}
            maxWidth={250}
            onCloseClick={() => setInfoOpen(false)}
          >
            <div className="p-1 text-xs text-slate-900 space-y-1">
              <div className="font-bold text-slate-900">{wearerName}</div>
              <div className="text-slate-600">{location.locationLabel}</div>
              <div className="font-mono tabular-nums text-[11px] text-slate-700">
                {bpm > 0 ? `${bpm} BPM` : '-- BPM'} · {spo2 > 0 ? `${spo2}% SpO2` : '--% SpO2'}
              </div>
              <div className="text-[11px] font-medium text-teal-800">
                {location.insideSafeZone
                  ? `Inside Safe Zone (${location.distanceFromHomeMeters} m from home)`
                  : `Outside Safe Zone (${location.distanceFromHomeMeters} m from home)`}
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}

function LocationFallbackCard({
  wearerName,
  homeLat,
  homeLng,
  safeZoneRadiusMeters,
  location,
  reason,
}: {
  wearerName: string;
  homeLat: number;
  homeLng: number;
  safeZoneRadiusMeters: number;
  location: WearerLocationState;
  reason?: string;
}) {
  const mapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`;

  return (
    <div className="h-[340px] sm:h-[400px] w-full rounded-xl border border-slate-200 bg-slate-50 p-5 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-teal-800 flex items-center gap-1.5">
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Live Wearer Coordinates</span>
          </div>
          <h3 className="text-base font-bold text-slate-900">{wearerName}</h3>
          <p className="text-xs text-slate-600">{location.locationLabel}</p>
        </div>
        <span
          className={`text-xs font-semibold ${
            location.insideSafeZone ? 'text-teal-700' : 'text-amber-700'
          }`}
        >
          {location.insideSafeZone ? 'Inside Safe Zone' : 'Outside Safe Zone'}
        </span>
      </div>

      {/* Relative Position Radar Visual */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-auto">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
          <div className="text-[11px] text-slate-500 flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>Current Position</span>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
            {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            Accuracy ±{location.accuracyMeters} m · {location.movingState.replace(/_/g, ' ')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
          <div className="text-[11px] text-slate-500 flex items-center gap-1">
            <Home className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
            <span>Home Safe Zone ({safeZoneRadiusMeters} m)</span>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
            {location.distanceFromHomeMeters} m away
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            Home: {homeLat.toFixed(4)}, {homeLng.toFixed(4)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
        <span className="text-slate-500">
          {reason || 'Configure VITE_GOOGLE_MAPS_API_KEY to render interactive map tiles.'}
        </span>
        <a
          href={mapsDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:underline whitespace-nowrap"
        >
          <span>Open in Google Maps</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

export const WearerLocationMap: React.FC<WearerLocationMapProps> = ({
  apiKey,
  wearerName,
  homeLat,
  homeLng,
  safeZoneRadiusMeters,
  location,
  bpm,
  spo2,
  quotaExceeded,
}) => {
  const effectiveKey = apiKey.trim();

  if (!effectiveKey || quotaExceeded) {
    return (
      <LocationFallbackCard
        wearerName={wearerName}
        homeLat={homeLat}
        homeLng={homeLng}
        safeZoneRadiusMeters={safeZoneRadiusMeters}
        location={location}
        reason={
          quotaExceeded
            ? 'Map display paused due to API quota; coordinate telemetry remains live.'
            : undefined
        }
      />
    );
  }

  return (
    <APIProvider apiKey={effectiveKey} language="en" region="US" libraries={['marker']}>
      <MapCanvasContent
        wearerName={wearerName}
        homeLat={homeLat}
        homeLng={homeLng}
        safeZoneRadiusMeters={safeZoneRadiusMeters}
        location={location}
        bpm={bpm}
        spo2={spo2}
        quotaExceeded={quotaExceeded}
      />
    </APIProvider>
  );
};
