import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  Radio,
  Search,
  Lock,
  Unlock,
  Send,
  Plus,
  CheckCircle2,
  ExternalLink,
  Radar,
  Crosshair,
  Trash2,
  Bot,
  RefreshCw,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import {
  SCP_DOSSIERS,
  SCP_FACILITIES,
  SCP_CLEARANCE_LEVELS,
  SCP_MTF_UNITS,
  SCP_OBJECT_CLASSES,
  SCP_PERSONNEL_CLASSES,
  INITIAL_SCP_MISSIONS,
  ScpDossier,
  ScpMission,
  ScpObjectClass,
} from '../data/scpCatalog.ts';
import { ScpLiveMapMediaDock } from './ScpLiveMapMediaDock.tsx';

interface ScpMissionControlProps {
  activeAiMode: string;
  onActivateScpAi: () => void;
  onNotify: (notice: { type: 'success' | 'error' | 'info'; text: string }) => void;
  dailyScpTopic?: string;
  externalAskSignal?: { query: string; nonce: number } | null;
}

interface ScpAskMessage {
  id: string;
  role: 'operator' | 'scipnet';
  text: string;
  modelUsed?: string;
  enginesUsed?: string[];
  opinions?: Array<{ providerName: string; role: string; text: string; durationMs: number }>;
  sources?: Array<{ title: string; uri: string }>;
  time: string;
}

const ScpEmblemSvg: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-label="S.C.P. Foundation Seal">
    <circle cx="32" cy="32" r="28" stroke="currentColor" strokeWidth="2.2" strokeDasharray="10 4" opacity="0.6" />
    <circle cx="32" cy="32" r="20" stroke="currentColor" strokeWidth="2.2" />
    <circle cx="32" cy="32" r="6" stroke="currentColor" strokeWidth="2" />
    <path d="M32 9v9m0 0l-3.5-3.5M32 18l3.5-3.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 43.2l7.8-4.5m0 0l-4.7-1.2m4.7 1.2l-1.3 4.7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M51.5 43.2l-7.8-4.5m0 0l1.3 4.7m-1.3-4.7l4.7-1.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ScpMissionControl: React.FC<ScpMissionControlProps> = ({
  activeAiMode,
  onActivateScpAi,
  onNotify,
  dailyScpTopic,
  externalAskSignal,
}) => {
  const [selectedSite, setSelectedSite] = useState<string>('Site-19');
  const [clearanceLevel, setClearanceLevel] = useState<number>(4);
  const [utcClock, setUtcClock] = useState<string>(() => new Date().toISOString().slice(11, 19));

  const [missions, setMissions] = useState<ScpMission[]>(INITIAL_SCP_MISSIONS);
  const [loadingMissions, setLoadingMissions] = useState(false);
  const [showNewMission, setShowNewMission] = useState(false);
  const [newCodeName, setNewCodeName] = useState('');
  const [newTargetScp, setNewTargetScp] = useState('SCP-173');
  const [newMtfUnit, setNewMtfUnit] = useState(SCP_MTF_UNITS[0].code + ' ("' + SCP_MTF_UNITS[0].codename + '")');
  const [newPriority, setNewPriority] = useState<ScpMission['priority']>('ELEVATED');
  const [newBriefing, setNewBriefing] = useState('');

  const [dossierSearch, setDossierSearch] = useState('');
  const [classFilter, setClassFilter] = useState<'ALL' | ScpObjectClass>('ALL');
  const [selectedDossier, setSelectedDossier] = useState<ScpDossier>(SCP_DOSSIERS[0]);
  const [showLoreDrawer, setShowLoreDrawer] = useState(false);

  const [scpQuery, setScpQuery] = useState('');
  const [scpAsking, setScpAsking] = useState(false);
  const [scipnetFeed, setScipnetFeed] = useState<ScpAskMessage[]>([
    {
      id: 'init-scipnet',
      role: 'scipnet',
      text: 'SCiPNET v7.4 conectat. Selectează o anomalie de pe radar sau din arhivă și apasă „Întreabă SCiPNET” ori scrie direct orice întrebare despre S.C.P. Foundation.',
      modelUsed: 'SCiPNET Core Grounded',
      time: new Date().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  useEffect(() => {
    const t = setInterval(() => {
      setUtcClock(new Date().toISOString().slice(11, 19));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const fetchMissions = async () => {
    setLoadingMissions(true);
    try {
      const res = await fetch('/api/scp/missions');
      const data = await res.json();
      if (data.success && Array.isArray(data.missions)) {
        setMissions(data.missions);
      }
    } catch {
    } finally {
      setLoadingMissions(false);
    }
  };

  useEffect(() => {
    fetchMissions();
  }, []);

  useEffect(() => {
    if (externalAskSignal?.query) {
      handleAskScipnet(externalAskSignal.query);
    }
  }, [externalAskSignal?.nonce]);

  const handleCreateMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCodeName.trim()) return;
    try {
      const res = await fetch('/api/scp/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          codeName: newCodeName,
          targetScp: newTargetScp,
          mtfUnit: newMtfUnit,
          site: selectedSite,
          priority: newPriority,
          status: 'ACTIVE',
          briefing: newBriefing || `Intervenție tactică pentru ${newTargetScp} în perimetrul ${selectedSite}.`,
          assignedClearance: clearanceLevel,
        }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.missions)) {
        setMissions(data.missions);
        setNewCodeName('');
        setNewBriefing('');
        setShowNewMission(false);
        onNotify({ type: 'success', text: 'Misiune S.C.P. lansată și salvată în Cloud SQL.' });
      }
    } catch {
      onNotify({ type: 'error', text: 'Eroare la lansarea misiunii S.C.P.' });
    }
  };

  const cycleMissionStatus = async (mission: ScpMission) => {
    const order: ScpMission['status'][] = ['ACTIVE', 'DISPATCHED', 'CONTAINED', 'STANDBY'];
    const nextStatus = order[(order.indexOf(mission.status) + 1) % order.length];
    try {
      const res = await fetch('/api/scp/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'updateStatus', id: mission.id, status: nextStatus }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.missions)) {
        setMissions(data.missions);
      }
    } catch {}
  };

  const deleteMission = async (id: string) => {
    try {
      const res = await fetch('/api/scp/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.missions)) {
        setMissions(data.missions);
      }
    } catch {}
  };

  const handleAskScipnet = async (customPrompt?: string) => {
    const q = (customPrompt ?? scpQuery).trim();
    if (!q || scpAsking) return;

    const timeNow = new Date().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
    setScipnetFeed((prev) => [...prev, { id: `op_${Date.now()}`, role: 'operator', text: q, time: timeNow }]);
    if (!customPrompt) setScpQuery('');
    setScpAsking(true);

    try {
      const res = await fetch('/api/scp/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          clearanceLevel,
          activeScpId: selectedDossier.code,
          activeSite: selectedSite,
        }),
      });
      const data = await res.json();
      if (data.success && data.answer) {
        setScipnetFeed((prev) => [
          ...prev,
          {
            id: `scp_${Date.now()}`,
            role: 'scipnet',
            text: data.answer,
            modelUsed: data.modelUsed,
            enginesUsed: Array.isArray(data.enginesUsed) ? data.enginesUsed : [],
            opinions: Array.isArray(data.opinions) ? data.opinions : [],
            sources: Array.isArray(data.groundingSources) ? data.groundingSources : [],
            time: new Date().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } else {
        throw new Error(data.error || 'Eroare SCiPNET');
      }
    } catch (err: any) {
      onNotify({ type: 'error', text: err?.message || 'Terminalul SCiPNET nu a răspuns.' });
    } finally {
      setScpAsking(false);
    }
  };

  const filteredDossiers = SCP_DOSSIERS.filter((d) => {
    const matchesClass = classFilter === 'ALL' || d.objectClass === classFilter;
    const q = dossierSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      d.code.toLowerCase().includes(q) ||
      d.title.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q);
    return matchesClass && matchesQuery;
  });

  const activeFacility = SCP_FACILITIES.find((f) => f.id === selectedSite) || SCP_FACILITIES[0];
  const currentClearance = SCP_CLEARANCE_LEVELS.find((c) => c.level === clearanceLevel) || SCP_CLEARANCE_LEVELS[3];
  const keterCount = missions.filter((m) => m.priority === 'KETER_ALERT' || m.priority === 'OMEGA').length;

  const humeVal = parseFloat(selectedDossier.humeReading) || 1.0;
  const humePercent = Math.min(100, Math.max(8, Math.round((humeVal / 1.5) * 100)));

  return (
    <div className="space-y-6 text-slate-100 animate-fadeIn">
      {/* TOP INSTRUMENTATION HEADER */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/12 border border-amber-500/35 text-amber-400 flex items-center justify-center shrink-0">
              <ScpEmblemSvg className="w-7 h-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-white">
                  S.C.P. Foundation · Mission Control
                </h1>
                <span className="font-mono text-[11px] text-amber-400 uppercase tracking-wider">
                  Secure · Contain · Protect
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {activeFacility.name} · {activeFacility.focus}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Site Selector */}
            <select
              value={selectedSite}
              onChange={(e) => setSelectedSite(e.target.value)}
              aria-label="Facilitate S.C.P."
              className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500/60"
            >
              {SCP_FACILITIES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id}
                </option>
              ))}
            </select>

            {/* Quick Segmented Clearance Level Selector */}
            <div
              role="group"
              aria-label="Nivel Acces Securitate"
              className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-0.5"
            >
              {SCP_CLEARANCE_LEVELS.map((c) => {
                const active = clearanceLevel === c.level;
                return (
                  <button
                    key={c.level}
                    type="button"
                    onClick={() => setClearanceLevel(c.level)}
                    title={c.title}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {c.level === 5 ? 'O5' : `L${c.level}`}
                  </button>
                );
              })}
            </div>

            <div className="h-9 px-3.5 bg-[#05070B] border border-white/[0.08] rounded-xl font-mono text-xs tabular-nums flex items-center gap-2.5">
              <span className="text-slate-400">UTC {utcClock}</span>
              <span className="text-white/15">·</span>
              <span className={keterCount > 0 ? 'text-red-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                Alerte {keterCount}
              </span>
            </div>

            <button
              type="button"
              onClick={onActivateScpAi}
              className={`h-9 px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-2 border transition-colors cursor-pointer ${
                activeAiMode === 'scp'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-[#05070B] hover:bg-white/[0.06] border-white/[0.12] text-slate-200'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{activeAiMode === 'scp' ? 'S.C.P. AI Activ WhatsApp' : 'Activează pe WhatsApp'}</span>
            </button>
          </div>
        </div>

        {/* Clearance Status & Manual Toggle */}
        <div className="pt-4 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            {clearanceLevel >= 4 ? (
              <Unlock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="font-mono text-amber-300 font-semibold">{currentClearance.title}</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">{currentClearance.desc}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowLoreDrawer((v) => !v)}
            className="text-xs font-mono text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{showLoreDrawer ? 'Ascunde Manual S.C.P.' : 'Manual Clase, Personal & MTF'}</span>
          </button>
        </div>

        {/* Expandable Lore Guide */}
        {showLoreDrawer && (
          <div className="pt-5 border-t border-white/[0.07] grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-400 font-semibold">
                Clase de Obiect (Testul Cutiei)
              </div>
              <div className="divide-y divide-white/[0.06]">
                {SCP_OBJECT_CLASSES.map((oc) => (
                  <div key={oc.name} className="py-2.5 text-xs">
                    <span className={`font-mono font-bold ${oc.colorClass.split(' ')[0]}`}>{oc.name}</span>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">{oc.boxRule}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-semibold">
                Forțe Mobile Operative (MTF)
              </div>
              <div className="divide-y divide-white/[0.06]">
                {SCP_MTF_UNITS.map((u) => (
                  <div key={u.code} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-white font-semibold">
                        {u.code} · &ldquo;{u.codename}&rdquo;
                      </span>
                      <span className="text-[10px] text-slate-500">{u.homeSite}</span>
                    </div>
                    <p className="text-slate-400 text-[11px] mt-0.5">{u.specialty}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold">
                Clasificare Personal (Class A – E)
              </div>
              <div className="divide-y divide-white/[0.06]">
                {SCP_PERSONNEL_CLASSES.map((pc) => (
                  <div key={pc.code} className="py-2.5 text-xs">
                    <span className="font-mono font-semibold text-slate-200">{pc.code}</span>
                    <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">{pc.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* MAIN 3-COLUMN WORKSTATION */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (4 COLS): MTF ACTIVE MISSIONS */}
        <section className="xl:col-span-4 bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-amber-400" />
              <h2 className="font-display text-base font-semibold text-white">Misiuni MTF Active</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchMissions}
                className="w-8 h-8 rounded-xl bg-[#05070B] border border-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                title="Reîmprospătează misiuni"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMissions ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowNewMission((v) => !v)}
                className="h-8 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showNewMission ? 'Închide' : 'Misiune Nouă'}</span>
              </button>
            </div>
          </div>

          {showNewMission && (
            <form onSubmit={handleCreateMission} className="pb-4 border-b border-white/[0.07] space-y-2.5 animate-fadeIn">
              <input
                type="text"
                value={newCodeName}
                onChange={(e) => setNewCodeName(e.target.value)}
                placeholder="Nume operațiune (ex: OPERAȚIUNEA ECLIPSA-4)"
                className="w-full h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newTargetScp}
                  onChange={(e) => setNewTargetScp(e.target.value)}
                  placeholder="SCP Țintă (ex: SCP-096)"
                  className="h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-white focus:outline-none focus:border-amber-500/60"
                />
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as any)}
                  className="h-9 px-2.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-slate-200 focus:outline-none"
                >
                  <option value="ROUTINE">ROUTINE</option>
                  <option value="ELEVATED">ELEVATED</option>
                  <option value="KETER_ALERT">KETER_ALERT</option>
                  <option value="OMEGA">OMEGA</option>
                </select>
              </div>
              <select
                value={newMtfUnit}
                onChange={(e) => setNewMtfUnit(e.target.value)}
                className="w-full h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-slate-200 focus:outline-none"
              >
                {SCP_MTF_UNITS.map((u) => (
                  <option key={u.code} value={`${u.code} ("${u.codename}")`}>
                    {u.code} — {u.codename}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={newBriefing}
                onChange={(e) => setNewBriefing(e.target.value)}
                placeholder="Briefing tactic pentru echipa MTF..."
                className="w-full p-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
              />
              <button
                type="submit"
                className="w-full h-9 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-xl cursor-pointer"
              >
                Lansează Misiunea
              </button>
            </form>
          )}

          <div className="divide-y divide-white/[0.06] max-h-[600px] overflow-y-auto pr-1 custom-scrollbar">
            {missions.map((msn) => {
              const priorityColor =
                msn.priority === 'OMEGA' || msn.priority === 'KETER_ALERT'
                  ? 'text-red-400'
                  : msn.priority === 'ELEVATED'
                  ? 'text-amber-400'
                  : 'text-emerald-400';

              const statusText =
                msn.status === 'ACTIVE'
                  ? 'text-emerald-400 border-emerald-500/35'
                  : msn.status === 'DISPATCHED'
                  ? 'text-amber-300 border-amber-500/35'
                  : msn.status === 'CONTAINED'
                  ? 'text-cyan-300 border-cyan-500/35'
                  : 'text-slate-400 border-white/[0.12]';

              return (
                <div key={msn.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-white truncate">{msn.codeName}</div>
                      <div className="font-mono text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        {msn.targetScp} · {msn.site} · <span className={priorityColor}>{msn.priority}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => cycleMissionStatus(msn)}
                        title="Apasă pentru a schimba statusul misiunii"
                        className={`px-2 py-0.5 rounded-lg border bg-[#05070B] text-[10px] font-mono font-semibold cursor-pointer ${statusText}`}
                      >
                        {msn.status}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMission(msn.id)}
                        className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                        title="Șterge misiune"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{msn.briefing}</p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                    <span>Unitate: {msn.mtfUnit}</span>
                    <span>Lvl {msn.assignedClearance}+</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* CENTER COLUMN (5 COLS): RADAR + SCiPNET GROUNDED AI */}
        <div className="xl:col-span-5 space-y-6">
          {/* Interactive Radar + Kant Counter */}
          <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
              <div className="flex items-center gap-2">
                <Radar className="w-4 h-4 text-emerald-400" />
                <h2 className="font-display text-base font-semibold text-white">
                  Radar Conținere ({selectedSite})
                </h2>
              </div>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Selectat: <strong className="text-amber-300">{selectedDossier.code}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
              <div className="sm:col-span-7 bg-[#05070B] border border-white/[0.07] rounded-xl p-2 cursor-crosshair relative overflow-hidden">
                <svg viewBox="0 0 220 150" className="w-full h-44 select-none">
                  <defs>
                    <radialGradient id="scpRadarGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="rgba(16,185,129,0.12)" />
                      <stop offset="100%" stopColor="rgba(16,185,129,0)" />
                    </radialGradient>
                  </defs>
                  <circle cx="110" cy="75" r="68" fill="url(#scpRadarGlow)" />
                  <line x1="110" y1="5" x2="110" y2="145" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="10" y1="75" x2="210" y2="75" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <circle cx="110" cy="75" r="24" fill="none" stroke="rgba(16,185,129,0.2)" strokeWidth="1" />
                  <circle cx="110" cy="75" r="46" fill="none" stroke="rgba(16,185,129,0.14)" strokeWidth="1" strokeDasharray="3 3" />
                  <circle cx="110" cy="75" r="66" fill="none" stroke="rgba(245,158,11,0.18)" strokeWidth="1" />

                  {SCP_DOSSIERS.map((d) => {
                    const cx = 15 + (d.sectorCoords.x / 100) * 190;
                    const cy = 12 + (d.sectorCoords.y / 100) * 126;
                    const isFocused = selectedDossier.id === d.id;
                    const fill =
                      d.objectClass === 'Keter'
                        ? '#ef4444'
                        : d.objectClass === 'Thaumiel'
                        ? '#22d3ee'
                        : d.objectClass === 'Safe'
                        ? '#10b981'
                        : '#f59e0b';
                    return (
                      <g
                        key={d.id}
                        onClick={() => {
                          setSelectedDossier(d);
                          setSelectedSite(d.site);
                        }}
                        className="cursor-pointer"
                      >
                        {isFocused && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r="11"
                            fill="none"
                            stroke="#fbbf24"
                            strokeWidth="1.4"
                            strokeDasharray="3 2"
                          />
                        )}
                        <circle cx={cx} cy={cy} r={isFocused ? 5.5 : 4} fill={fill} />
                        <text
                          x={cx + 7}
                          y={cy + 3}
                          fill={isFocused ? '#ffffff' : '#94a3b8'}
                          fontSize="8.5"
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={isFocused ? '700' : '500'}
                        >
                          {d.code}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="sm:col-span-5 space-y-4">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Kant Counter (Realitate)
                  </div>
                  <div className="text-3xl font-mono font-semibold text-white tabular-nums mt-1">
                    {selectedDossier.humeReading}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    Baseline Univers: 1.00 Hm
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-white/[0.07] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        humeVal < 0.75 ? 'bg-red-500' : humeVal > 1.2 ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${humePercent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                    <span>0.0 Hm</span>
                    <span>1.0 Hm</span>
                    <span>1.5 Hm</span>
                  </div>
                </div>

                <div className="text-[11px] font-mono text-slate-300 pt-3 border-t border-white/[0.07]">
                  Amenințare: <strong className="text-amber-300">{selectedDossier.threatLevel}</strong>
                </div>
              </div>
            </div>
          </section>

          {/* LIVE GOOGLE MAP + PHOTOS + VIDEO RECON DIRECTLY UNDER RADAR */}
          <ScpLiveMapMediaDock
            selectedSite={selectedSite}
            selectedDossier={selectedDossier}
            onSelectSite={(siteId) => setSelectedSite(siteId)}
            onSelectDossier={(d) => setSelectedDossier(d)}
            onNotify={onNotify}
          />

          {/* SCiPNET Live Web Search AI Terminal */}
          <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
              <div className="flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-base font-semibold text-white">
                  Asistent S.C.P. AI (Consiliu Toți AI)
                </h2>
              </div>
              <span className="text-[11px] font-mono text-emerald-400">Online · Multi-AI Swarm</span>
            </div>

            <div className="divide-y divide-white/[0.06] max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
              {scipnetFeed.map((msg) => (
                <div key={msg.id} className="py-3 first:pt-1 last:pb-1 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span className={msg.role === 'operator' ? 'text-amber-300 font-semibold' : 'text-emerald-400 font-semibold'}>
                      {msg.role === 'operator' ? `OPERATOR [LVL ${clearanceLevel}]` : msg.modelUsed || 'SCiPNET AI'}
                    </span>
                    <span className="tabular-nums">{msg.time}</span>
                  </div>
                  {msg.enginesUsed && msg.enginesUsed.length > 0 && (
                    <div className="font-mono text-[10px] text-slate-400">
                      Motoare active: {msg.enginesUsed.join(' · ')}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap leading-relaxed text-slate-200">{msg.text}</div>
                  {msg.opinions && msg.opinions.length > 1 && (
                    <details className="pt-1">
                      <summary className="text-[10px] font-mono text-amber-300 cursor-pointer select-none">
                        Analize individuale Consiliu Multi-AI ({msg.opinions.length})
                      </summary>
                      <div className="mt-1.5 divide-y divide-white/[0.06] border-t border-white/[0.06]">
                        {msg.opinions.map((op, i) => (
                          <div key={i} className="py-1.5 text-[11px] text-slate-300">
                            <span className="font-mono text-amber-300">{op.providerName}</span>: {op.text}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="pt-1.5 flex flex-wrap gap-3">
                      {msg.sources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-mono text-emerald-400 hover:text-emerald-300 flex items-center gap-1 underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span className="truncate max-w-[190px]">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {scpAsking && (
                <div className="py-3 text-xs font-mono text-amber-300 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>SCiPNET caută pe internet și analizează dosarul...</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.07]">
              {[
                ...(dailyScpTopic ? [dailyScpTopic] : []),
                `Proceduri reale pentru ${selectedDossier.code}`,
                'Cine este SCP-5000 Why?',
                'Ce unitate MTF intervine la Site-19?',
                'Ce este SCP-3000?',
              ].map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  onClick={() => handleAskScipnet(promptText)}
                  disabled={scpAsking}
                  className="px-2.5 py-1 rounded-lg bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-slate-300 cursor-pointer transition-colors text-left"
                >
                  {promptText}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskScipnet();
              }}
              className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <textarea
                  value={scpQuery}
                  onChange={(e) => setScpQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleAskScipnet();
                    }
                  }}
                  rows={2}
                  placeholder="Scrie orice fără limite despre SCP Wiki, anomalii sau protocoale (Shift+Enter pentru rând nou)..."
                  className="w-full min-h-[44px] max-h-[220px] p-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60 resize-y"
                />
                <div className="text-[10px] font-mono text-slate-500 px-1">
                  ∞ Fără limite · {scpQuery.length} caractere
                </div>
              </div>
              <button
                type="submit"
                disabled={scpAsking || !scpQuery.trim()}
                className="h-11 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Întreabă</span>
              </button>
            </form>
          </section>
        </div>

        {/* RIGHT COLUMN (3 COLS): SCP DOSSIER ARCHIVE */}
        <section className="xl:col-span-3 bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400" />
              <span>Arhivă Dosare</span>
            </h2>
            <span className="font-mono text-xs text-slate-400 tabular-nums">{filteredDossiers.length}</span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={dossierSearch}
              onChange={(e) => setDossierSearch(e.target.value)}
              placeholder="Caută SCP-173, Keter..."
              className="w-full h-9 pl-8 pr-3 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
            />
          </div>

          <div className="flex flex-wrap gap-1 text-[11px] font-mono">
            {(['ALL', 'Safe', 'Euclid', 'Keter', 'Thaumiel'] as const).map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(cls)}
                className={`px-2 py-1 rounded-lg border cursor-pointer ${
                  classFilter === cls
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                    : 'bg-[#05070B] border-white/[0.07] text-slate-400 hover:text-white'
                }`}
              >
                {cls === 'ALL' ? 'Toate' : cls}
              </button>
            ))}
          </div>

          <div className="divide-y divide-white/[0.06] max-h-[210px] overflow-y-auto pr-1 custom-scrollbar border-y border-white/[0.07]">
            {filteredDossiers.map((d) => {
              const isSelected = selectedDossier.id === d.id;
              const clsColor =
                d.objectClass === 'Keter'
                  ? 'text-red-400'
                  : d.objectClass === 'Thaumiel'
                  ? 'text-cyan-400'
                  : d.objectClass === 'Safe'
                  ? 'text-emerald-400'
                  : 'text-amber-400';
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDossier(d);
                    setSelectedSite(d.site);
                  }}
                  className={`w-full text-left py-2.5 px-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-amber-500/10' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="font-semibold text-white">{d.code}</span>
                    <span className={`font-semibold ${clsColor}`}>{d.objectClass}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">{d.title}</div>
                </button>
              );
            })}
          </div>

          <div className="space-y-3 text-xs pt-1">
            <div className="flex items-center justify-between font-mono">
              <span className="font-semibold text-amber-300">{selectedDossier.code}</span>
              <span className="text-slate-400">{selectedDossier.site}</span>
            </div>
            <div className="font-display font-semibold text-sm text-white">{selectedDossier.title}</div>
            <p className="text-slate-300 leading-relaxed">{selectedDossier.summary}</p>

            <div className="pt-3 border-t border-white/[0.07] space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Proceduri Speciale de Conținere
              </div>
              <p className="text-slate-300 leading-relaxed">{selectedDossier.containmentProcedures}</p>
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                {clearanceLevel >= 4 ? <CheckCircle2 className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                <span>Addendum Clasificat (Nivel 4+)</span>
              </div>
              {clearanceLevel >= 4 ? (
                <p className="text-amber-100/90 leading-relaxed">{selectedDossier.classifiedAddendum}</p>
              ) : (
                <p className="font-mono text-[11px] text-red-400">
                  [DATE REDACTATE — SELECTEAZĂ L4 SAU O5 PENTRU DECRIPTARE]
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <div className="text-[11px] font-mono text-emerald-400">
                MTF Recomandat: {selectedDossier.recommendedMtf}
              </div>
              <button
                type="button"
                onClick={() =>
                  handleAskScipnet(`Caută pe internet toate detaliile, originile și incidentele celebre despre ${selectedDossier.code} (${selectedDossier.title}).`)
                }
                disabled={scpAsking}
                className="w-full h-9 bg-[#05070B] hover:bg-amber-500/15 border border-amber-500/35 text-amber-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Întreabă SCiPNET despre {selectedDossier.code}</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
