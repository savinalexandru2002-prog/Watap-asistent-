import React, { useEffect, useState, useCallback } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';
import { getRomaniaClockSnapshot, RomaniaClockSnapshot } from '../lib/romaniaClock.ts';
import { ElectricianReportPanel } from './ElectricianReportPanel.tsx';

interface KeyDiagItem {
  provider: string;
  model: string;
  keyMasked: string;
  requestsMinute: number;
  requestsDay: number;
  limitRequestsMinute: number | null;
  limitRequestsDay: number | null;
  inCooldown: boolean;
  resetAtLabel: string | null;
}

interface AnswerAuditItem {
  id: string;
  timestamp: string;
  provider: string;
  model: string;
  durationMs: number;
  statusCode: number;
  profile: string;
}

interface FactAuditItem {
  id: string;
  timestamp: string;
  actor: string;
  toolName: string;
  resultSummary: string;
}

interface ExperimentAgent {
  id: string;
  name: string;
  role: string;
  kind: 'ai' | 'bau' | 'remy' | 'owner';
  providerId?: string;
  x: number;
  y: number;
  lastLine?: string;
  thoughtBubble?: string;
  journal: Array<{ at: string; text: string }>;
}

interface ClassroomBoardPost {
  id: string;
  timestamp: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  providerId?: string;
  modelUsed?: string;
  plannedAuthorName?: string;
  kind: 'mesaj' | 'poezie' | 'cantec' | 'desen';
  content: string;
}

interface ExperimentState {
  enabled: boolean;
  roundCount: number;
  roundBudgetUsed: number;
  roundBudgetLimit: number;
  maxMessagesPerRound: number;
  lastStopReason: string | null;
  lastPersistOk?: boolean;
  fiicaRepliesCount?: number;
  board: ClassroomBoardPost[];
  agents: ExperimentAgent[];
  fiicaCorpusCount: number;
  fiicaVocabSize: number;
  ownerInvitations: Array<{
    id: string;
    createdAt: string;
    expiresAt?: string;
    message: string;
    ownerOnly: true;
    acknowledged?: boolean;
    acknowledgedAt?: string | null;
  }>;
}

interface ContactMemorySummary {
  phone: string;
  name: string;
  interactionCount: number;
  lastInteractionAt: string;
  facts: Array<{ id: string; label: string; value: string; createdAt: string }>;
  keyTopics: string[];
  summary: string;
}

interface DigestConfig {
  enabled: boolean;
  timeHHMM: string;
  lastSentDateKey: string | null;
}

const MAP_W = 12;
const MAP_H = 8;

export function ClassroomExperimentPanel() {
  const [keys, setKeys] = useState<KeyDiagItem[]>([]);
  const [earliestReset, setEarliestReset] = useState<string | null>(null);
  const [answersByProvider, setAnswersByProvider] = useState<Record<string, AnswerAuditItem[]>>({});
  const [facts, setFacts] = useState<FactAuditItem[]>([]);
  const [exp, setExp] = useState<ExperimentState | null>(null);
  const [busy, setBusy] = useState(false);
  const [fiicaPrompt, setFiicaPrompt] = useState('');
  const [fiicaReply, setFiicaReply] = useState<string | null>(null);
  const [fiicaReplyCount, setFiicaReplyCount] = useState(0);
  const [fiicaAudioUrl, setFiicaAudioUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [walkPhase, setWalkPhase] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  // Point 6: Media generator in Clasa AI (supports optional owner photo for video)
  const [mediaDesc, setMediaDesc] = useState('');
  const [videoSourcePhoto, setVideoSourcePhoto] = useState<string | null>(null);
  const [videoSourceName, setVideoSourceName] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaResult, setMediaResult] = useState<{ kind: 'photo' | 'video'; label?: string; dataUrl?: string; caption: string; recoveryMessage?: string } | null>(null);

  // Point 8: Background theme controls (normal / GTA 6 local / generated)
  const [bgMode, setBgMode] = useState<'normal' | 'gta6' | 'generated'>('normal');
  const [bgBusy, setBgBusy] = useState(false);
  const [bgNotice, setBgNotice] = useState<string | null>(null);

  // Point 9: Contact memory viewer & confirmed delete
  const [contactMemories, setContactMemories] = useState<ContactMemorySummary[]>([]);
  const [confirmMemDelete, setConfirmMemDelete] = useState<string | null>(null);

  // Point 10: Morning digest config
  const [digestCfg, setDigestCfg] = useState<DigestConfig>({ enabled: true, timeHHMM: '08:00', lastSentDateKey: null });
  const [digestNotice, setDigestNotice] = useState<string | null>(null);

  // Point 12: Live Romania clock updated every second with ZERO AI calls
  const [clock, setClock] = useState<RomaniaClockSnapshot>(() => getRomaniaClockSnapshot(new Date(), '08:00', true));

  useEffect(() => {
    const tick = () => setClock(getRomaniaClockSnapshot(new Date(), digestCfg.timeHHMM, digestCfg.enabled));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [digestCfg.timeHHMM, digestCfg.enabled]);

  const loadAll = useCallback(async () => {
    try {
      const [kRes, aRes, fRes, eRes, mRes, dRes] = await Promise.all([
        authedFetch('/api/diagnostics/keys'),
        authedFetch('/api/journals/answers?limit=50'),
        authedFetch('/api/journals/facts?limit=40'),
        authedFetch('/api/classroom-experiment/status'),
        authedFetch('/api/memory/contacts'),
        authedFetch('/api/morning-digest/config'),
      ]);
      if (kRes.ok) {
        const d = await kRes.json();
        setKeys(Array.isArray(d.keys) ? d.keys : []);
        setEarliestReset(d.earliestResetLabel || null);
      }
      if (aRes.ok) {
        const d = await aRes.json();
        setAnswersByProvider(d.byProvider || {});
      }
      if (fRes.ok) {
        const d = await fRes.json();
        setFacts(Array.isArray(d.facts) ? d.facts : []);
      }
      if (eRes.ok) {
        const d = await eRes.json();
        setExp(d.state || null);
        if (d.state && !d.state.enabled) {
          void handleStart(false);
        }
      }
      if (mRes.ok) {
        const d = await mRes.json();
        setContactMemories(Array.isArray(d.contacts) ? d.contacts : []);
      }
      if (dRes.ok) {
        const d = await dRes.json();
        if (d.config) setDigestCfg(d.config);
      }
      const bgRes = await authedFetch('/api/background-theme').catch(() => null);
      if (bgRes && bgRes.ok) {
        const b = await bgRes.json();
        if (b.theme?.mode) {
          setBgMode(b.theme.mode);
          window.dispatchEvent(new CustomEvent('alexia-bg-theme-updated', { detail: b.theme }));
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadAll();
    const timer = setInterval(() => void loadAll(), 15_000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const stepAllAgents = useCallback(async (manualClick = false) => {
    try {
      const res = await authedFetch('/api/classroom-experiment/tick', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.state) {
        setExp(d.state);
        if (d.moved) {
          setWalkPhase((p) => (p + 1) % 4);
        } else if (manualClick && d.paused) {
          setNotice('Experimentul sau Bau este pe Pauză — apasă „Plimbare (0 AI)” sau „Start Rundă” după ce pornești Bau.');
        }
      } else if (manualClick) {
        setNotice(d.error || 'Nu s-au putut mișca personajele acum.');
      }
    } catch {
      if (manualClick) setNotice('Eroare rețea la mișcarea clasei.');
    }
  }, []);

  // Auto-animate stick men and advance all agents locally (0 AI calls) while experiment is active
  useEffect(() => {
    if (!exp?.enabled) return;
    const walkTimer = setInterval(() => {
      setWalkPhase((p) => (p + 1) % 4);
    }, 500);
    const moveTimer = setInterval(() => {
      void stepAllAgents(false);
    }, 1500);
    return () => {
      clearInterval(walkTimer);
      clearInterval(moveTimer);
    };
  }, [exp?.enabled, stepAllAgents]);

  const moveOwner = useCallback(async (dx: number, dy: number) => {
    try {
      const res = await authedFetch('/api/classroom-experiment/move-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dx, dy }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.state) {
        setExp(d.state);
        setWalkPhase((p) => (p + 1) % 4);
      } else {
        setNotice(d.error || 'Nu s-a putut muta avatarul.');
      }
    } catch {
      setNotice('Eroare rețea la mutarea avatarului.');
    }
  }, []);

  const handleMapKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      void moveOwner(0, -1);
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      void moveOwner(0, 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      void moveOwner(-1, 0);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      void moveOwner(1, 0);
    }
  };

  const handleStart = async (runRound: boolean = true) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/classroom-experiment/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runRound }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(d.error || 'Experimentul nu a putut porni (verifică dacă Bau este pornit).');
        return;
      }
      if (d.state) setExp(d.state);
      if (d.round?.stoppedReason) setNotice(d.round.stoppedReason);
      else if (!runRound) setNotice('Plimbarea clasei a pornit (0 apeluri AI). Toți stick men se mișcă acum!');
      else setNotice('Rundă pornită și salvată pe tablă.');
      await loadAll();
    } catch {
      setNotice('Nu s-a putut porni runda experimentului.');
    } finally {
      setBusy(false);
    }
  };

  const handlePause = async () => {
    setBusy(true);
    try {
      const res = await authedFetch('/api/classroom-experiment/pause', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(d.error || 'Nu s-a putut pune pe Pauză.');
        return;
      }
      if (d.state) setExp(d.state);
      setNotice('Experimentul este pe Pauză (mișcarea oprită; WhatsApp/Telegram și alertele rămân active).');
    } catch {
      setNotice('Eroare rețea la punerea pe Pauză.');
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async () => {
    setBusy(true);
    try {
      const res = await authedFetch('/api/classroom-experiment/invite', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(d.error || 'Nu s-a putut crea invitația.');
        return;
      }
      if (d.state) setExp(d.state);
      setNotice(d.invitation?.message || 'Invitație exclusivă pentru proprietar creată.');
    } catch {
      setNotice('Eroare rețea la crearea invitației.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmInvite = async (invitationId: string) => {
    setBusy(true);
    try {
      const res = await authedFetch('/api/classroom-experiment/invite/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invitationId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(d.error || 'Invitația nu mai este activă sau a expirat.');
        return;
      }
      if (d.state) setExp(d.state);
      setNotice('Invitație confirmată de proprietar.');
    } catch {
      setNotice('Eroare rețea la confirmarea invitației.');
    } finally {
      setBusy(false);
    }
  };

  const handleAskFiica = async (e: React.FormEvent, withVoice = false) => {
    e.preventDefault();
    setFiicaAudioUrl(null);
    try {
      const res = await authedFetch('/api/classroom-experiment/fiica', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: fiicaPrompt, withVoice }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFiicaReply(d.error || 'Nu s-a putut genera răspunsul local.');
        return;
      }
      setFiicaReply(d.reply || 'Fără răspuns local.');
      setFiicaReplyCount((c) => c + 1);
      if (d.voiceBase64 && d.voiceMime) {
        setFiicaAudioUrl(`data:${d.voiceMime};base64,${d.voiceBase64}`);
      } else if (withVoice) {
        setNotice('Răspuns text generat local; vocea nu a fost disponibilă acum.');
      }
    } catch {
      setFiicaReply('Eroare rețea la interogarea modelului local.');
    }
  };

  const handleGeneratePhoto = async () => {
    setMediaBusy(true);
    setMediaResult(null);
    try {
      const res = await authedFetch('/api/media/photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: mediaDesc }),
      });
      const d = await res.json().catch(() => ({}));
      setMediaResult({
        kind: 'photo',
        dataUrl: d.dataUrl,
        caption: [d.caption || d.error || 'Eroare generare poză.', d.alertMessage].filter(Boolean).join(' · '),
        recoveryMessage: d.recoveryMessage,
      });
      await loadAll();
    } catch {
      setMediaResult({ kind: 'photo', caption: 'Eroare rețea la generarea pozei.' });
    } finally {
      setMediaBusy(false);
    }
  };

  const handleVideoPhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        setVideoSourcePhoto(reader.result);
        setVideoSourceName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateVideo = async () => {
    setMediaBusy(true);
    setMediaResult(null);
    try {
      const res = await authedFetch('/api/media/video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: mediaDesc,
          sourcePhotoDataUrl: videoSourcePhoto || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      setMediaResult({
        kind: 'video',
        label: d.label || 'video compus',
        dataUrl: d.dataUrl,
        caption: [d.caption || d.error || 'Eroare generare video.', d.alertMessage].filter(Boolean).join(' · '),
        recoveryMessage: d.recoveryMessage,
      });
      await loadAll();
    } catch {
      setMediaResult({ kind: 'video', caption: 'Eroare rețea la generarea video.' });
    } finally {
      setMediaBusy(false);
    }
  };

  const handleSetBackground = async (mode: 'normal' | 'gta6') => {
    setBgBusy(true);
    setBgNotice(null);
    try {
      const res = await authedFetch('/api/background-theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const d = await res.json();
      if (!res.ok || !d.theme) {
        setBgNotice(d.error || 'Nu s-a putut salva fundalul.');
        return;
      }
      setBgMode(d.theme.mode);
      window.dispatchEvent(new CustomEvent('alexia-bg-theme-updated', { detail: d.theme }));
      setBgNotice(mode === 'gta6' ? 'Fundal GTA 6 local activat și salvat.' : 'Fundal normal activat și salvat.');
    } catch {
      setBgNotice('Eroare rețea la schimbarea fundalului.');
    } finally {
      setBgBusy(false);
    }
  };

  const handleGenerateBackground = async () => {
    setBgBusy(true);
    setBgNotice(null);
    try {
      const res = await authedFetch('/api/background-theme/generate', { method: 'POST' });
      const d = await res.json();
      if (d.theme) {
        setBgMode(d.theme.mode);
        window.dispatchEvent(new CustomEvent('alexia-bg-theme-updated', { detail: d.theme }));
      }
      if (!res.ok) {
        setBgNotice(`${d.error || 'Eroare generare fundal.'} Am păstrat fundalul local desenat stil GTA 6.`);
        return;
      }
      setBgNotice('Fundal nou stil GTA 6 generat și salvat.');
    } catch {
      setBgNotice('Eroare rețea la generarea fundalului.');
    } finally {
      setBgBusy(false);
    }
  };

  const handleDeleteContactMemory = async (phoneKey: string) => {
    try {
      const res = await authedFetch(`/api/memory/contacts/${encodeURIComponent(phoneKey)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(d.error || 'Nu s-a putut șterge memoria contactului.');
        return;
      }
      setConfirmMemDelete(null);
      setNotice('Memoria contactului a fost ștearsă cu confirmare.');
      await loadAll();
    } catch {
      setNotice('Eroare rețea la ștergerea memoriei.');
    }
  };

  const handleSaveDigestConfig = async (patch: Partial<DigestConfig>) => {
    setDigestNotice(null);
    try {
      const res = await authedFetch('/api/morning-digest/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.config) {
        setDigestCfg(d.config);
        setDigestNotice(`Salvat: ${d.config.enabled ? `activ la ${d.config.timeHHMM}` : 'oprit'}.`);
      } else {
        setDigestNotice(d.error || 'Nu s-a putut salva configurația.');
      }
    } catch {
      setDigestNotice('Eroare rețea la salvarea configurației.');
    }
  };

  const handleSendDigestNow = async () => {
    setDigestNotice(null);
    try {
      const res = await authedFetch('/api/morning-digest/send-now', { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDigestNotice(d.error || 'Nu s-a putut trimite rezumatul.');
        return;
      }
      setDigestNotice(d.sent ? 'Rezumat trimis pe Telegram proprietarului.' : 'Rezumat generat (Telegram neconectat / neconfigurat).');
    } catch {
      setDigestNotice('Eroare rețea la trimiterea rezumatului.');
    }
  };

  const fmtTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false });
    } catch {
      return iso.slice(11, 19);
    }
  };

  const providerEntries = Object.entries(answersByProvider);

  return (
    <div className="space-y-4 mt-6">
      {/* 0. Point 12: Ceas mare România (Europe/Bucharest, actualizat la secundă, 0 apeluri AI) */}
      <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Ceas România · Europe/Bucharest (0 apeluri AI)
          </div>
          <div className="text-4xl font-mono font-bold tracking-tight text-white tabular-nums mt-0.5">
            {clock.timeStr}
          </div>
          <div className="text-xs text-slate-300 mt-1">
            {clock.dayName}, {clock.dateRo}
          </div>
        </div>
        <div className="space-y-1 text-right text-xs">
          <div className={`font-bold ${clock.isNightRegime ? 'text-sky-300' : 'text-emerald-400'}`}>
            {clock.regimeLabel}
          </div>
          <div className="text-slate-300">{clock.switchCountdownLabel}</div>
          <div className="text-amber-300">{clock.digestCountdownLabel}</div>
        </div>
      </div>

      {/* Point 8: Fundaluri stil GTA 6 (local CSS/SVG sau generat cu profilul poze, persistent în DB) */}
      <div className="p-3.5 rounded-2xl bg-[#111620]/90 backdrop-blur-sm border border-white/[0.08] flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          <div className="text-xs font-bold text-white">Fundal Dashboard &amp; Clasa AI (Stil GTA 6)</div>
          <div className="text-[10px] text-slate-400">
            Apus neon cu palmieri, desenat local CSS/SVG (fără logo-uri/imagini copiate). Strat întunecat pentru lizibilitate.
            {bgNotice ? <span className="text-emerald-300 ml-1">· {bgNotice}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={bgBusy}
            onClick={() => void handleSetBackground('normal')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer border disabled:opacity-50 ${
              bgMode === 'normal'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-white/[0.08] text-white border-white/[0.12]'
            }`}
          >
            Fundal normal
          </button>
          <button
            type="button"
            disabled={bgBusy}
            onClick={() => void handleSetBackground('gta6')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer border disabled:opacity-50 ${
              bgMode === 'gta6'
                ? 'bg-fuchsia-500 text-white border-fuchsia-400'
                : 'bg-white/[0.08] text-white border-white/[0.12]'
            }`}
          >
            Fundal GTA 6
          </button>
          <button
            type="button"
            disabled={bgBusy}
            onClick={() => void handleGenerateBackground()}
            className="h-8 px-3 rounded-lg bg-gradient-to-r from-pink-500/80 to-violet-600/80 hover:from-pink-500 hover:to-violet-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Fundal generat nou
          </button>
        </div>
      </div>

      {/* 1. Contoare per cheie (hash-only, fără început/sfârșit real al cheii) */}
      <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Contoare per Cheie AI (Persistente DB)</h3>
            <p className="text-[11px] text-slate-400">
              Cheile sunt mascate prin amprentă hash (fără caractere reale de început sau sfârșit).
              {earliestReset ? ` Cel mai devreme reset estimat: ${earliestReset}.` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 cursor-pointer"
          >
            Reîmprospătează
          </button>
        </div>

        {keys.length === 0 ? (
          <div className="text-xs text-slate-400 py-2">Nicio cerere înregistrată încă pentru chei în sesiunea curentă.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="text-slate-400 border-b border-white/[0.06]">
                <tr>
                  <th className="py-1.5 pr-3">Furnizor</th>
                  <th className="py-1.5 pr-3">Model</th>
                  <th className="py-1.5 pr-3">Cheie (hash)</th>
                  <th className="py-1.5 pr-3">Min</th>
                  <th className="py-1.5 pr-3">Zi</th>
                  <th className="py-1.5 pr-3">Reset</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04] text-slate-200">
                {keys.map((k, idx) => (
                  <tr key={`${k.provider}-${k.model}-${k.keyMasked}-${idx}`}>
                    <td className="py-1.5 pr-3 font-semibold">{k.provider}</td>
                    <td className="py-1.5 pr-3 text-slate-300">{k.model}</td>
                    <td className="py-1.5 pr-3 text-slate-400">{k.keyMasked}</td>
                    <td className="py-1.5 pr-3">
                      {k.requestsMinute}/{k.limitRequestsMinute ?? '∞'}
                    </td>
                    <td className="py-1.5 pr-3">
                      {k.requestsDay}/{k.limitRequestsDay ?? '∞'}
                    </td>
                    <td className="py-1.5 pr-3 text-amber-300">
                      {k.inCooldown ? `Cooldown · ${k.resetAtLabel || '?'}` : k.resetAtLabel || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Cine a răspuns real (per bancă AI) & Jurnalul faptelor de la Catedră */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3">
          <h3 className="text-sm font-bold text-white">Cine a Răspuns Real (pe Bănci AI)</h3>
          {providerEntries.length === 0 ? (
            <div className="text-xs text-slate-400">Niciun răspuns real auditat încă.</div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {providerEntries.map(([prov, items]) => (
                <div key={prov} className="p-2.5 rounded-xl bg-[#0B0E14] border border-white/[0.06]">
                  <div className="text-xs font-bold text-emerald-400 mb-1">Bancă: {prov}</div>
                  <div className="space-y-1 font-mono text-[10px] text-slate-300">
                    {items.slice(0, 4).map((it) => (
                      <div key={it.id} className="flex flex-wrap justify-between gap-2">
                        <span>
                          {fmtTime(it.timestamp)} · {it.model} · profil: {it.profile}
                        </span>
                        <span className={it.statusCode >= 200 && it.statusCode < 300 ? 'text-emerald-400' : 'text-amber-300'}>
                          HTTP {it.statusCode} · {it.durationMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3">
          <h3 className="text-sm font-bold text-white">Jurnalul Faptelor (Catedră · Bau &amp; Clasa AI)</h3>
          {facts.length === 0 ? (
            <div className="text-xs text-slate-400">Nicio unealtă înregistrată încă.</div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 font-mono text-[10px]">
              {facts.map((f) => (
                <div key={f.id} className="p-2 rounded-lg bg-[#0B0E14] border border-white/[0.05] text-slate-300">
                  <span className="text-slate-500">[{fmtTime(f.timestamp)}]</span>{' '}
                  <span className="text-white font-semibold">{f.actor}</span> ·{' '}
                  <span className="text-sky-300">{f.toolName}</span>: {f.resultSummary}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 3. Experimentul clasei + Fiica clasei + Harta Nunta clasei */}
      <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">Experimentul Clasei &amp; „Nunta Clasei”</h3>
            <p className="text-[11px] text-slate-400">
              Pornit doar de proprietar. Buget separat per rundă ({exp?.roundBudgetUsed ?? 0}/{exp?.roundBudgetLimit ?? 4}).
              Pauza oprește doar experimentul (nu WhatsApp/Telegram și nu alertele).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStart(true)}
              className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Start Rundă
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStart(false)}
              title="Pornește plimbarea tuturor stick men din clasă fără niciun apel AI"
              className="h-8 px-3 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Plimbare (0 AI)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePause()}
              className="h-8 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Pauză
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInvite()}
              className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Invitație Proprietar
            </button>
          </div>
        </div>

        {(notice || exp?.lastStopReason) && (
          <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] text-xs text-slate-300">
            Status: <span className="font-semibold text-white">{exp?.enabled ? 'PORNIT (Stick Men în mișcare)' : 'PAUZĂ'}</span> · {notice || exp?.lastStopReason}
          </div>
        )}

        {exp && exp.ownerInvitations.length > 0 && (() => {
          const inv = exp.ownerInvitations[0];
          const expired = Boolean(inv.expiresAt && Date.parse(inv.expiresAt) <= Date.now());
          const expLabel = inv.expiresAt
            ? new Date(inv.expiresAt).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })
            : null;
          return (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
              <div>
                <span className="font-semibold">Invitație exclusivă proprietar:</span> {inv.message}
                {expLabel && (
                  <span className="text-[10px] text-amber-300/80 ml-2">
                    ({expired ? 'Expirată' : `Expiră: ${expLabel}`})
                  </span>
                )}
              </div>
              {inv.acknowledged ? (
                <span className="text-[10px] font-semibold text-emerald-300">Confirmată</span>
              ) : !expired ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmInvite(inv.id)}
                  className="h-7 px-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  Confirmă invitația
                </button>
              ) : null}
            </div>
          );
        })()}

        {/* Playable CSS Grid Map with animated SVG Stick Men for every agent */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-300">
              <span className="font-semibold">Harta „Nunta Clasei” — Stick Men (săgeți / WASD)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVoiceEnabled((v) => !v)}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                    voiceEnabled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-800 text-slate-400 border-white/10'
                  }`}
                  title={voiceEnabled ? 'Voce activă în clasă (se oprește la Bau pauză)' : 'Voce oprită (mute)'}
                >
                  {voiceEnabled ? '🔊 Voce' : '🔇 Mute'}
                </button>
                <span className="text-[10px] text-slate-400">
                  {exp?.enabled ? `Toți se mișcă · ${exp.agents.length} personaje` : `${exp?.agents.length ?? 0} personaje (pauză)`}
                </span>
              </div>
            </div>
            <div
              tabIndex={0}
              onKeyDown={handleMapKeyDown}
              className="grid gap-1 p-2 rounded-xl bg-[#0B0E14] border border-white/[0.08] focus:outline-none focus:border-emerald-500/50"
              style={{ gridTemplateColumns: `repeat(${MAP_W}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: MAP_H * MAP_W }).map((_, idx) => {
                const x = idx % MAP_W;
                const y = Math.floor(idx / MAP_W);
                const isCatedra = y === 0;
                const here = (exp?.agents || []).filter((a) => a.x === x && a.y === y);
                const palette = ['#a78bfa', '#22d3ee', '#fb7185', '#2dd4bf', '#818cf8', '#a3e635', '#f472b6', '#fb923c'];
                return (
                  <div
                    key={`${x}-${y}`}
                    className={`h-11 rounded border flex items-center justify-center relative overflow-hidden transition-colors ${
                      isCatedra
                        ? 'bg-emerald-950/20 border-emerald-500/20'
                        : 'bg-white/[0.03] border-white/[0.05]'
                    }`}
                    title={here.map((a) => `${a.name} (${a.role}): ${a.thoughtBubble || a.lastLine || 'pregătit'}`).join(' | ')}
                  >
                    {here.length > 0 && (
                      <div className="flex items-end justify-center gap-0.5 w-full h-full py-0.5">
                        {here.map((a, ai) => {
                          const color =
                            a.kind === 'owner'
                              ? '#34d399'
                              : a.kind === 'bau'
                              ? '#38bdf8'
                              : a.kind === 'remy'
                              ? '#fbbf24'
                              : palette[(a.id.charCodeAt(a.id.length - 1) + ai) % palette.length];
                          const swinging = Boolean(exp?.enabled) || a.kind === 'owner';
                          const swing = swinging ? ((walkPhase + ai) % 2 === 0 ? 4 : -4) : 0;
                          const armLift = swinging && (walkPhase + ai) % 2 === 0 ? -3 : 2;
                          const bob = Boolean(exp?.enabled) && (walkPhase + ai) % 2 === 0 ? -1.5 : 0;
                          return (
                            <div
                              key={a.id}
                              className="flex flex-col items-center justify-end leading-none min-w-0 transition-transform duration-300 relative"
                              style={{ transform: `translateY(${bob}px)` }}
                            >
                              {Boolean(a.thoughtBubble || a.lastLine) && (
                                <div
                                  className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-slate-900/95 text-[6.5px] text-slate-200 px-1 py-0.2 rounded border border-white/20 whitespace-nowrap shadow-sm pointer-events-none z-10 max-w-[65px] truncate"
                                  title={a.thoughtBubble || a.lastLine}
                                >
                                  💭 {(a.thoughtBubble || a.lastLine)?.slice(0, 14)}
                                </div>
                              )}
                              <svg
                                viewBox="0 0 24 28"
                                className={here.length > 1 ? 'w-4 h-5' : 'w-6 h-7'}
                                aria-label={a.name}
                              >
                                {a.kind === 'owner' && (
                                  <path d="M7 3 L12 0 L17 3 L12 5 Z" fill={color} />
                                )}
                                {a.kind === 'bau' && (
                                  <line x1="12" y1="0" x2="12" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
                                )}
                                {a.kind === 'remy' && (
                                  <path d="M12 12 L10.5 16 L12 18 L13.5 16 Z" fill={color} />
                                )}
                                <circle cx="12" cy="7" r="3.4" fill="none" stroke={color} strokeWidth="2" />
                                <line x1="12" y1="10.4" x2="12" y2="19.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
                                <line x1="12" y1="13" x2="5" y2={13 + armLift} stroke={color} strokeWidth="1.9" strokeLinecap="round" />
                                <line x1="12" y1="13" x2="19" y2={13 - armLift} stroke={color} strokeWidth="1.9" strokeLinecap="round" />
                                <line x1="12" y1="19.5" x2={8 + swing} y2="26.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
                                <line x1="12" y1="19.5" x2={16 - swing} y2="26.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
                              </svg>
                              <span
                                className="text-[7px] font-bold truncate max-w-[34px]"
                                style={{ color }}
                              >
                                {a.name.slice(0, 5)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => void moveOwner(0, -1)} className="h-7 w-8 rounded bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs cursor-pointer" title="Mută sus">
                ↑
              </button>
              <button type="button" onClick={() => void moveOwner(-1, 0)} className="h-7 w-8 rounded bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs cursor-pointer" title="Mută stânga">
                ←
              </button>
              <button type="button" onClick={() => void moveOwner(0, 1)} className="h-7 w-8 rounded bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs cursor-pointer" title="Mută jos">
                ↓
              </button>
              <button type="button" onClick={() => void moveOwner(1, 0)} className="h-7 w-8 rounded bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs cursor-pointer" title="Mută dreapta">
                →
              </button>
              <button
                type="button"
                onClick={() => void stepAllAgents(true)}
                className="h-7 px-2.5 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 text-[11px] font-semibold cursor-pointer ml-1"
              >
                Mișcă toți
              </button>
              <span className="text-[10px] text-slate-400 ml-1">
                <span className="text-emerald-400">Verde=Tu</span> · <span className="text-sky-400">Albastru=Bau</span> · <span className="text-amber-300">Galben=Remy</span>
              </span>
            </div>
          </div>

          {/* Shared Board + Fiica clasei local Markov chat */}
          <div className="space-y-3">
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between gap-2">
                <span>Tabla Comună ({exp?.board.length ?? 0} postări · curățată de secrete)</span>
                {exp?.lastPersistOk === false && (
                  <span className="text-[10px] text-amber-400">⚠️ Salvare DB indisponibilă (fallback local)</span>
                )}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {(exp?.board || []).length === 0 ? (
                  <div className="text-xs text-slate-500">Nicio poezie, melodie sau desen salvat încă.</div>
                ) : (
                  (exp?.board || []).map((post) => (
                    <div key={post.id} className="p-2 rounded-lg bg-[#0B0E14] border border-white/[0.05] text-[11px] text-slate-200">
                      <div className="flex flex-wrap justify-between gap-1 text-[10px] text-slate-400 mb-0.5">
                        <span className="font-semibold text-emerald-400">
                          {post.authorName} · {post.kind}
                          {post.authorRole ? ` (${post.authorRole})` : ''}
                          {post.providerId ? ` [${post.providerId}${post.modelUsed ? ` · ${post.modelUsed}` : ''}]` : ''}
                        </span>
                        <span>{fmtTime(post.timestamp)}</span>
                      </div>
                      <div className="whitespace-pre-wrap">{post.content}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] space-y-2">
              <div className="text-xs font-bold text-white">
                Fiica Clasei (Model Markov local · {exp?.fiicaCorpusCount ?? 0} poezii · {Math.max(exp?.fiicaRepliesCount ?? 0, fiicaReplyCount)} răspunsuri · 0 cotă AI)
              </div>
              <p className="text-[10px] text-slate-400">
                Model mic local antrenat doar din poeziile salvate în clasă — nu este un AI mare, nu este viu și nu folosește internet.
              </p>
              <form onSubmit={(e) => void handleAskFiica(e, false)} className="flex flex-wrap gap-2">
                <input
                  value={fiicaPrompt}
                  onChange={(e) => setFiicaPrompt(e.target.value)}
                  placeholder="Scrie un cuvânt de pornire..."
                  className="flex-1 min-w-[140px] h-8 px-2.5 rounded-lg bg-[#111620] border border-white/[0.1] text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-white/[0.1] hover:bg-white/[0.2] text-xs font-semibold text-white cursor-pointer"
                >
                  Generează local
                </button>
                <button
                  type="button"
                  onClick={(e) => void handleAskFiica(e as any, true)}
                  className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-semibold text-emerald-200 cursor-pointer"
                >
                  Vorbește
                </button>
              </form>
              {fiicaReply && <div className="text-[11px] text-emerald-300 pt-1">{fiicaReply}</div>}
              {fiicaAudioUrl && <audio controls src={fiicaAudioUrl} className="w-full h-8 mt-1" />}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Point 6: Poze și video animate din profilul „poze” */}
      <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3 print:hidden">
        <div>
          <h3 className="text-sm font-bold text-white">Poze și Video Animate (Profil „poze”)</h3>
          <p className="text-[11px] text-slate-400">
            Folosește doar furnizorii media configurați real, cu contoare per cheie și descrieri curățate de secrete. Fără furnizor video real, rezultatul este etichetat cinstit „video compus”.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={mediaDesc}
            onChange={(e) => setMediaDesc(e.target.value)}
            placeholder="Ex: clasa Alexiei cu Bau și Remy în bănci, luminițe și ninsoare"
            className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-xs text-white"
          />
          <label className="h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-xs text-slate-200 flex items-center cursor-pointer">
            {videoSourceName ? `Poză: ${videoSourceName.slice(0, 14)}` : '+ Poză pt video'}
            <input type="file" accept="image/*" onChange={handleVideoPhotoPick} className="hidden" />
          </label>
          {videoSourcePhoto && (
            <button
              type="button"
              onClick={() => {
                setVideoSourcePhoto(null);
                setVideoSourceName(null);
              }}
              className="h-9 px-2 rounded-lg bg-rose-500/20 text-rose-300 text-xs cursor-pointer"
            >
              Scoate poza
            </button>
          )}
          <button
            type="button"
            disabled={mediaBusy}
            onClick={() => void handleGeneratePhoto()}
            className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Generează poză
          </button>
          <button
            type="button"
            disabled={mediaBusy}
            onClick={() => void handleGenerateVideo()}
            className="h-9 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Generează video
          </button>
        </div>
        {mediaResult && (
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] space-y-2 text-xs text-slate-200">
            <div>{mediaResult.caption}</div>
            {mediaResult.recoveryMessage && (
              <div className="text-emerald-300 text-[11px]">{mediaResult.recoveryMessage}</div>
            )}
            {mediaResult.dataUrl && mediaResult.kind === 'photo' && (
              <img src={mediaResult.dataUrl} alt="Poză generată" className="max-h-72 rounded-lg border border-white/[0.08]" />
            )}
            {mediaResult.dataUrl && mediaResult.kind === 'video' && (
              <video controls src={mediaResult.dataUrl} className="max-h-72 rounded-lg border border-white/[0.08]" />
            )}
          </div>
        )}
      </div>

      {/* 5. Point 7: Raport zilnic de electrician */}
      <ElectricianReportPanel />

      {/* 6. Point 9 & 10: Memorie mai bună per contact + Rezumat de dimineață */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print:hidden">
        <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3">
          <h3 className="text-sm font-bold text-white">Memorie per Contact (Fapte fără secrete)</h3>
          {contactMemories.length === 0 ? (
            <div className="text-xs text-slate-400">Niciun contact salvat în memorie încă.</div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
              {contactMemories.map((c: any) => {
                const delKey = c.contactRef || c.phone;
                return (
                <div key={delKey} className="p-2.5 rounded-xl bg-[#0B0E14] border border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{c.name}</span>
                    {confirmMemDelete === delKey ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteContactMemory(delKey)}
                          className="h-6 px-2 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Confirmă
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmMemDelete(null)}
                          className="h-6 px-2 rounded bg-white/[0.08] text-slate-300 text-[10px] cursor-pointer"
                        >
                          Anulează
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmMemDelete(delKey)}
                        className="h-6 px-2 rounded bg-rose-500/20 text-rose-300 text-[10px] cursor-pointer"
                      >
                        Șterge memoria
                      </button>
                    )}
                  </div>
                  {Array.isArray(c.facts) && c.facts.length > 0 ? (
                    <div className="text-[11px] text-emerald-300">
                      {c.facts.map((f: any) => `${f.label}: ${f.value}`).join(' · ')}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400">{c.summary || 'Fără fapte extrase încă.'}</div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#111620] border border-white/[0.08] space-y-3">
          <h3 className="text-sm font-bold text-white">Rezumat de Dimineață (Telegram proprietar)</h3>
          <p className="text-[11px] text-slate-400">
            Funcționează și fără apel AI când cota e jos, doar din date reale (sănătate, WhatsApp, tunel, chei, Bau, experiment).
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-slate-300">
              Ora:
              <input
                type="time"
                value={digestCfg.timeHHMM}
                onChange={(e) => void handleSaveDigestConfig({ timeHHMM: e.target.value })}
                className="h-8 px-2 rounded-lg bg-[#0B0E14] border border-white/[0.1] text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleSaveDigestConfig({ enabled: !digestCfg.enabled })}
              className={`h-8 px-3 rounded-lg text-xs font-bold cursor-pointer ${
                digestCfg.enabled ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
              }`}
            >
              {digestCfg.enabled ? 'Activ' : 'Oprit'}
            </button>
            <button
              type="button"
              onClick={() => void handleSendDigestNow()}
              className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white cursor-pointer"
            >
              Trimite acum
            </button>
          </div>
          {digestNotice && <div className="text-[11px] text-emerald-300">{digestNotice}</div>}
        </div>
      </div>
    </div>
  );
}
