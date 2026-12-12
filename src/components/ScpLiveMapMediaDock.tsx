import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Camera,
  Video,
  RefreshCw,
  Brain,
  Maximize2,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  SCP_DOSSIERS,
  SCP_FACILITIES,
  ScpDossier,
} from '../data/scpCatalog.ts';

interface ScpLiveMapMediaDockProps {
  selectedSite: string;
  selectedDossier: ScpDossier;
  onSelectSite: (siteId: string) => void;
  onSelectDossier: (dossier: ScpDossier) => void;
  onNotify: (notice: { type: 'success' | 'error' | 'info'; text: string }) => void;
}

interface ReconPhotoItem {
  slot: number;
  label: string;
  url: string;
}

interface ReconOpinion {
  providerName: string;
  role: string;
  modelUsed: string;
  text: string;
  durationMs: number;
}

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

const MapCameraController: React.FC<{ lat: number; lng: number; zoom: number }> = ({
  lat,
  lng,
  zoom,
}) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat, lng });
    map.setZoom(zoom);
  }, [map, lat, lng, zoom]);
  return null;
};

export const ScpLiveMapMediaDock: React.FC<ScpLiveMapMediaDockProps> = ({
  selectedSite,
  selectedDossier,
  onSelectSite,
  onSelectDossier,
  onNotify,
}) => {
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'terrain' | 'roadmap'>('hybrid');
  const [mapZoom, setMapZoom] = useState<number>(11);
  const [activeInfoId, setActiveInfoId] = useState<string>(selectedDossier.id);

  const [photos, setPhotos] = useState<ReconPhotoItem[]>([]);
  const [brokenPhotoSlots, setBrokenPhotoSlots] = useState<Record<number, boolean>>({});
  const [reconAnalysis, setReconAnalysis] = useState<string>('');
  const [reconEngines, setReconEngines] = useState<string[]>([]);
  const [reconOpinions, setReconOpinions] = useState<ReconOpinion[]>([]);
  const [showOpinions, setShowOpinions] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);

  const [videoVersion, setVideoVersion] = useState<number>(1);
  const [videoForceRefresh, setVideoForceRefresh] = useState<boolean>(false);
  const [videoMeta, setVideoMeta] = useState<{
    enginesUsed: string[];
    narration: string;
    seconds: number;
  } | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<ReconPhotoItem | null>(null);

  const activeFacility =
    SCP_FACILITIES.find((f) => f.id === selectedSite) || SCP_FACILITIES[0];

  // Focus target follows selected dossier if it belongs to the active site, otherwise facility sector
  const activeTargetCoords =
    selectedDossier.site === selectedSite
      ? selectedDossier.geoCoords
      : activeFacility.geoCoords;

  useEffect(() => {
    setActiveInfoId(selectedDossier.id);
  }, [selectedDossier.id]);

  const loadReconMedia = async (forceRefresh: boolean = false) => {
    setMediaLoading(true);
    setBrokenPhotoSlots({});
    try {
      const res = await fetch('/api/scp/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scpCode: selectedDossier.code,
          scpTitle: selectedDossier.title,
          site: selectedSite,
          objectClass: selectedDossier.objectClass,
          humeReading: selectedDossier.humeReading,
          summary: selectedDossier.summary,
          refresh: forceRefresh,
        }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.images)) {
        setPhotos(data.images);
        setReconAnalysis(data.analysis || '');
        setReconEngines(Array.isArray(data.enginesUsed) ? data.enginesUsed : []);
        setReconOpinions(Array.isArray(data.opinions) ? data.opinions : []);
      }
      if (forceRefresh) {
        setVideoForceRefresh(true);
        setVideoVersion((v) => v + 1);
      }
    } catch {
      onNotify({
        type: 'error',
        text: 'Nu s-a putut actualiza feed-ul Recon Multi-AI.',
      });
    } finally {
      setMediaLoading(false);
    }
  };

  useEffect(() => {
    loadReconMedia(false);
    setVideoForceRefresh(false);
    setVideoVersion((v) => v + 1);
    fetch(
      `/api/scp/video-meta?scp=${encodeURIComponent(selectedDossier.code)}&site=${encodeURIComponent(selectedSite)}`
    )
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.cached) {
          setVideoMeta({
            enginesUsed: d.enginesUsed || [],
            narration: d.narration || '',
            seconds: d.seconds || 0,
          });
        } else {
          setVideoMeta(null);
        }
      })
      .catch(() => {});
  }, [selectedDossier.code, selectedSite]);

  const videoSrc = `/api/scp/video?scp=${encodeURIComponent(selectedDossier.code)}&title=${encodeURIComponent(
    selectedDossier.title
  )}&site=${encodeURIComponent(selectedSite)}&objectClass=${encodeURIComponent(
    selectedDossier.objectClass
  )}&hume=${encodeURIComponent(selectedDossier.humeReading)}${
    videoForceRefresh ? '&refresh=1' : ''
  }&v=${videoVersion}`;

  const infoTargetDossier =
    SCP_DOSSIERS.find((d) => d.id === activeInfoId) || selectedDossier;

  return (
    <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-5">
      {/* HEADER + MAP MODE SWITCHER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-white truncate">
              Hartă Live, Poze &amp; Video Recon
            </h2>
            <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
              {selectedSite} · {selectedDossier.code} · {activeTargetCoords.lat.toFixed(4)},{' '}
              {activeTargetCoords.lng.toFixed(4)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <div
            role="group"
            aria-label="Stil hartă live"
            className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-0.5"
          >
            {(
              [
                { id: 'hybrid', label: 'Satelit' },
                { id: 'terrain', label: 'Relief' },
                { id: 'roadmap', label: 'Hartă' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setMapTypeId(mode.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  mapTypeId === mode.id
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setMapZoom((z) => (z >= 10 ? 3 : 11))}
            className="h-9 px-3 rounded-xl bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-slate-300 cursor-pointer whitespace-nowrap"
          >
            {mapZoom >= 10 ? 'Vedere Globală' : 'Zoom Sector'}
          </button>
        </div>
      </div>

      {/* LIVE GOOGLE MAP CANVAS */}
      <div className="w-full h-72 sm:h-80 rounded-xl overflow-hidden border border-white/[0.08] bg-[#05070B] relative">
        {GOOGLE_MAPS_API_KEY ? (
          <APIProvider
            apiKey={GOOGLE_MAPS_API_KEY}
            libraries={['marker']}
            language="ro"
            region="RO"
          >
            <GoogleMap
              defaultCenter={activeTargetCoords}
              defaultZoom={mapZoom}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapTypeId}
              gestureHandling="greedy"
              streetViewControl={false}
              fullscreenControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraController
                lat={activeTargetCoords.lat}
                lng={activeTargetCoords.lng}
                zoom={mapZoom}
              />

              {/* Operational Facility Perimeter Pins */}
              {SCP_FACILITIES.map((fac) => {
                const isActiveSite = fac.id === selectedSite;
                return (
                  <AdvancedMarker
                    key={fac.id}
                    position={fac.geoCoords}
                    title={`${fac.name} — ${fac.sectorRegion}`}
                    onClick={() => {
                      onSelectSite(fac.id);
                      const firstInSite = SCP_DOSSIERS.find((d) => d.site === fac.id);
                      if (firstInSite) {
                        onSelectDossier(firstInSite);
                        setActiveInfoId(firstInSite.id);
                      }
                      setMapZoom(11);
                    }}
                  >
                    <Pin
                      background={isActiveSite ? '#f59e0b' : '#1e293b'}
                      borderColor={isActiveSite ? '#fef3c7' : '#475569'}
                      glyphColor={isActiveSite ? '#05070b' : '#cbd5e1'}
                      scale={isActiveSite ? 1.15 : 0.9}
                    />
                  </AdvancedMarker>
                );
              })}

              {/* Anomaly Telemetry Pins */}
              {SCP_DOSSIERS.map((d) => {
                const isSelected = d.id === selectedDossier.id;
                const pinColor =
                  d.objectClass === 'Keter'
                    ? '#ef4444'
                    : d.objectClass === 'Thaumiel'
                    ? '#06b6d4'
                    : d.objectClass === 'Safe'
                    ? '#10b981'
                    : '#f59e0b';
                return (
                  <AdvancedMarker
                    key={d.id}
                    position={d.geoCoords}
                    title={`${d.code} · ${d.title}`}
                    onClick={() => {
                      onSelectSite(d.site);
                      onSelectDossier(d);
                      setActiveInfoId(d.id);
                      setMapZoom(12);
                    }}
                  >
                    <Pin
                      background={pinColor}
                      borderColor={isSelected ? '#ffffff' : '#0f172a'}
                      glyphColor="#05070b"
                      scale={isSelected ? 1.25 : 0.85}
                    />
                  </AdvancedMarker>
                );
              })}

              {infoTargetDossier && (
                <InfoWindow
                  position={infoTargetDossier.geoCoords}
                  onCloseClick={() => setActiveInfoId('')}
                >
                  <div className="p-1 text-slate-900 max-w-[220px] space-y-1">
                    <div className="font-mono text-[11px] font-bold">
                      {infoTargetDossier.code} · {infoTargetDossier.objectClass}
                    </div>
                    <div className="text-xs font-semibold leading-tight">
                      {infoTargetDossier.title}
                    </div>
                    <div className="font-mono text-[10px] text-slate-600 tabular-nums">
                      {infoTargetDossier.sectorLabel} · Kant {infoTargetDossier.humeReading}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </APIProvider>
        ) : (
          <div className="w-full h-full relative bg-[#05070B]">
            <iframe
              title={`Hartă live ${selectedSite} — ${selectedDossier.code}`}
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${(activeTargetCoords.lng - 0.15).toFixed(4)}%2C${(
                activeTargetCoords.lat - 0.1
              ).toFixed(4)}%2C${(activeTargetCoords.lng + 0.15).toFixed(4)}%2C${(activeTargetCoords.lat + 0.1).toFixed(
                4
              )}&layer=mapnik&marker=${activeTargetCoords.lat.toFixed(5)}%2C${activeTargetCoords.lng.toFixed(5)}`}
              className="w-full h-full border-0 opacity-90"
              loading="lazy"
            />
            <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-[#05070B]/90 border border-white/[0.12] text-[10px] font-mono text-emerald-300 pointer-events-none">
              📍 {selectedSite} · {selectedDossier.code} ({activeTargetCoords.lat.toFixed(3)}, {activeTargetCoords.lng.toFixed(3)})
            </div>
          </div>
        )}
      </div>

      {/* SECTOR QUICK SWITCHER STRIP */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SCP_FACILITIES.map((fac) => {
          const active = fac.id === selectedSite;
          return (
            <button
              key={fac.id}
              type="button"
              onClick={() => {
                onSelectSite(fac.id);
                const match = SCP_DOSSIERS.find((d) => d.site === fac.id);
                if (match) onSelectDossier(match);
                setMapZoom(11);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 font-semibold'
                  : 'bg-[#05070B] border-white/[0.08] text-slate-400 hover:text-white'
              }`}
            >
              {fac.id}
            </button>
          );
        })}
      </div>

      {/* PHOTOS + VIDEO RECON SECTION (DIVIDED CLEANLY BY HAIRLINE) */}
      <div className="pt-4 border-t border-white/[0.07] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Camera className="w-4 h-4 text-amber-400" />
            <span>Camere Live &amp; Flux Video Tactical ({selectedDossier.code})</span>
          </div>

          <button
            type="button"
            onClick={() => loadReconMedia(true)}
            disabled={mediaLoading}
            className="h-8 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${mediaLoading ? 'animate-spin' : ''}`} />
            <span>Regenerează Poze + Video (Toți AI)</span>
          </button>
        </div>

        {/* 4 SURVEILLANCE PHOTOS GRID */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {photos.map((photo) => {
            const isBroken = Boolean(brokenPhotoSlots[photo.slot]);
            return (
              <button
                key={`${photo.slot}-${photo.url}`}
                type="button"
                onClick={() => setLightboxPhoto(photo)}
                className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-[#05070B] border border-white/[0.08] hover:border-amber-400/50 transition-colors cursor-pointer text-left"
              >
                {!isBroken ? (
                  <img
                    src={photo.url}
                    alt={`${selectedDossier.code} — ${photo.label}`}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenPhotoSlots((prev) => ({ ...prev, [photo.slot]: true }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 bg-[#0B0E14] text-center">
                    <Camera className="w-4 h-4 text-slate-500 mb-1" />
                    <span className="font-mono text-[10px] text-slate-400">{photo.label}</span>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-black/80 px-2 py-1.5 flex items-center justify-between gap-1">
                  <span className="font-mono text-[9px] text-slate-200 truncate">
                    {photo.label}
                  </span>
                  <Maximize2 className="w-2.5 h-2.5 text-slate-400 group-hover:text-amber-300 shrink-0" />
                </div>
              </button>
            );
          })}
        </div>

        {/* LIVE PLAYABLE MP4 VIDEO PLAYER */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
              <Video className="w-3.5 h-3.5" />
              <span>Briefing Video MP4 + Voce Română (H.264/AAC)</span>
            </span>
            {videoMeta?.seconds ? (
              <span className="tabular-nums">{videoMeta.seconds}s MP4</span>
            ) : (
              <span>Streaming ON-DEMAND</span>
            )}
          </div>

          <video
            key={videoSrc}
            src={videoSrc}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={() => {
              fetch(
                `/api/scp/video-meta?scp=${encodeURIComponent(
                  selectedDossier.code
                )}&site=${encodeURIComponent(selectedSite)}`
              )
                .then((r) => r.json())
                .then((d) => {
                  if (d.success && d.cached) {
                    setVideoMeta({
                      enginesUsed: d.enginesUsed || [],
                      narration: d.narration || '',
                      seconds: d.seconds || 0,
                    });
                  }
                })
                .catch(() => {});
            }}
            className="w-full aspect-video rounded-xl bg-[#05070B] border border-white/[0.08] object-cover"
          />
        </div>

        {/* MULTI-AI CONSENSUS ANALYSIS FOOTER */}
        {reconAnalysis && (
          <div className="pt-3 border-t border-white/[0.07] space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
                <Brain className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Consiliul Multi-AI Recon
                  {reconEngines.length > 0 ? ` · ${reconEngines.join(' · ')}` : ''}
                </span>
              </div>

              {reconOpinions.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowOpinions((v) => !v)}
                  className="text-[11px] font-mono text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                >
                  <span>{showOpinions ? 'Ascunde analize AI' : `Vezi ${reconOpinions.length} AI`}</span>
                  {showOpinions ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>

            <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
              {reconAnalysis}
            </p>

            {showOpinions && reconOpinions.length > 0 && (
              <div className="pt-2 divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {reconOpinions.map((op, idx) => (
                  <div key={idx} className="py-2 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between font-mono text-slate-400">
                      <span className="text-amber-300 font-semibold">
                        {op.providerName} · {op.role}
                      </span>
                      <span className="tabular-nums">{op.durationMs}ms</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{op.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* LIGHTBOX FOR SURVEILLANCE PHOTO ZOOM */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="max-w-2xl w-full bg-[#0B0E14] border border-white/[0.12] rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div className="font-mono text-xs text-white">
                {selectedDossier.code} · {lightboxPhoto.label}
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Închide previzualizarea"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxPhoto.url}
              alt={`${selectedDossier.code} — ${lightboxPhoto.label}`}
              referrerPolicy="no-referrer"
              className="w-full h-auto bg-[#05070B]"
            />
          </div>
        </div>
      )}
    </section>
  );
};
