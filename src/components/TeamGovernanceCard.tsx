import React, { useEffect, useState, useCallback } from 'react';
import { Shield, Volume2, VolumeX, BookOpen, Check, X, RefreshCw, ArrowRight, Play } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';

interface TeamAssignmentView {
  problemId: string;
  problemTitle: string;
  providerId: string;
  providerName: string;
  model: string;
  tier: 'cheap' | 'strong';
  status: 'planned' | 'running' | 'confirmed' | 'proposed' | 'rejected' | 'failed';
  fallbackFrom?: string;
  evidence?: string;
  remyVerdict?: string;
}

interface TeamPlanView {
  id: string;
  title: string;
  allowedActions: string[];
  budgetMaxCalls: number;
  stopConditions: string[];
  status: 'draft' | 'approved' | 'rejected';
  assignments?: TeamAssignmentView[];
  approvedBy?: string;
  rejectReason?: string;
}

interface TeamProviderView {
  id: string;
  name: string;
  model: string;
  isConfigured: boolean;
  verifiedWorking?: boolean;
  errorCode?: string | null;
}

interface TeamNotebookItem {
  id: string;
  problem: string;
  evidence: string;
  discoveredBy: string;
  status: 'nouă' | 'confirmată' | 'propusă' | 'aprobată' | 'reparată' | 'respinsă';
  proposedSolution?: string;
  verifiedBy?: string;
  updatedAt: string;
}

interface TeamThoughtBubble {
  agentId: string;
  agentName: string;
  thought: string;
  updatedAt: string;
}

const AGENT_VOICE_PROFILES: Record<string, { pitch: number; rate: number; label: string }> = {
  bau: { pitch: 0.85, rate: 0.96, label: 'Grav (șef)' },
  remy: { pitch: 1.05, rate: 1.0, label: 'Clar (auditor)' },
  groq: { pitch: 1.18, rate: 1.12, label: 'Rapid' },
  gemini: { pitch: 1.02, rate: 0.98, label: 'Cald' },
  deepseek: { pitch: 0.78, rate: 0.9, label: 'Calm' },
  cerebras: { pitch: 1.14, rate: 1.1, label: 'Sprint' },
  mistral: { pitch: 0.95, rate: 0.95, label: 'Elegant' },
  opensource: { pitch: 1.08, rate: 1.02, label: 'Lejer' },
  default: { pitch: 1.0, rate: 1.0, label: 'Standard' },
};

function speakAgentThought(agentId: string, text: string, allowSpeak: boolean): void {
  if (!allowSpeak || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const profile = AGENT_VOICE_PROFILES[agentId.toLowerCase()] || AGENT_VOICE_PROFILES.default;
    const utter = new SpeechSynthesisUtterance(text.slice(0, 180));
    utter.lang = 'ro-RO';
    utter.pitch = profile.pitch;
    utter.rate = profile.rate;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  } catch {}
}

function stopAllVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {}
}

export function TeamGovernanceCard() {
  const [plan, setPlan] = useState<TeamPlanView | null>(null);
  const [providers, setProviders] = useState<TeamProviderView[]>([]);
  const [notebook, setNotebook] = useState<TeamNotebookItem[]>([]);
  const [bubbles, setBubbles] = useState<TeamThoughtBubble[]>([]);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceActive, setVoiceActive] = useState(false);
  const [bauPaused, setBauPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await authedFetch('/api/autonomous/team/state');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setPlan(data.plan || null);
        setProviders(Array.isArray(data.providers) ? data.providers : []);
        setNotebook(Array.isArray(data.notebook) ? data.notebook : []);
        setBubbles(Array.isArray(data.bubbles) ? data.bubbles : []);
        setVoiceEnabled(Boolean(data.voiceEnabled));
        setVoiceActive(Boolean(data.voiceActive));
        setBauPaused(Boolean(data.bauPaused));
        if (data.bauPaused || !data.voiceActive) {
          stopAllVoices();
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleToggleVoice = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/autonomous/team/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !voiceEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setVoiceEnabled(Boolean(data.voiceEnabled));
        setVoiceActive(Boolean(data.voiceActive));
        if (!data.voiceActive) stopAllVoices();
        setNotice(data.voiceEnabled ? 'Voce echipă activată (respectă pauza Bau).' : 'Voce echipă oprită.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePlanAction = async (action: 'create' | 'approve' | 'reject' | 'dispatch') => {
    setBusy(true);
    setNotice(null);
    try {
      const endpoint =
        action === 'create'
          ? '/api/autonomous/team/plan'
          : action === 'approve'
          ? '/api/autonomous/team/plan/approve'
          : action === 'reject'
          ? '/api/autonomous/team/plan/reject'
          : '/api/autonomous/team/dispatch';
      const body =
        action === 'create'
          ? { title: 'Plan Bau: câte o problemă per AI configurat (ieftin întâi)', budgetMaxCalls: 6 }
          : action === 'reject'
          ? { reason: 'Respins din catedră de Alexandru.' }
          : {};
      const res = await authedFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        if (data.plan) setPlan(data.plan);
        setNotice(
          data.message ||
            (action === 'approve'
              ? 'Plan Bau aprobat. Poți porni echipa.'
              : action === 'reject'
              ? 'Plan Bau respins. Echipa rămâne oprită.'
              : `Draft plan Bau creat pentru ${data.configuredCount ?? 0} AI configurați.`)
        );
        await loadState();
      } else {
        setNotice(data?.error || data?.message || 'Acțiunea nu a reușit.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSecurityScan = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/autonomous/team/security-scan', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setNotice(data.summary || 'Scanare de securitate finalizată.');
        await loadState();
      } else {
        setNotice(data?.error || 'Scanarea de securitate a eșuat.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleNotebookDecision = async (entryId: string, action: 'approve' | 'reject' | 'repair') => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await authedFetch(`/api/autonomous/team/notebook/${encodeURIComponent(entryId)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setNotebook(Array.isArray(data.notebook) ? data.notebook : notebook);
        if (action === 'repair') {
          setNotice(data.proof || (data.repaired ? 'Reparație sigură finalizată.' : 'Verificat — necesită acțiune manuală.'));
        } else {
          setNotice(action === 'approve' ? 'Propunere aprobată în caiet (poți rula reparația sigură).' : 'Propunere respinsă în caiet.');
        }
      } else {
        setNotice(data?.error || 'Decizia pe caiet nu a putut fi salvată.');
      }
    } finally {
      setBusy(false);
    }
  };

  const configuredProviders = providers.filter((p) => p.isConfigured);
  const unconfiguredProviders = providers.filter((p) => !p.isConfigured);

  const mapNodes = [
    { id: 'alexandru', label: 'Alexandru', role: 'Catedră · Aprobă' },
    { id: 'bau', label: 'Bau', role: 'Șef · Plan & buget' },
    { id: 'specialists', label: `Specialiști (${configuredProviders.length})`, role: 'Ieftin întâi · 1 problemă' },
    { id: 'remy', label: 'Remy', role: 'Verifică cu dovezi' },
  ];

  return (
    <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span>Plan Bau, Hartă Echipă, Caiet &amp; Voce Catedră</span>
          {bauPaused && (
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-mono text-amber-300">
              PAUZĂ: echipa &amp; vocea oprite
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleVoice}
            className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              voiceActive
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-white/[0.05] border-white/[0.1] text-slate-400'
            }`}
          >
            {voiceActive ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {voiceEnabled ? (voiceActive ? 'Voce ON' : 'Voce Pauză') : 'Voce OFF'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSecurityScan}
            className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            Scanare cod propriu
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={loadState}
            className="h-7 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-300 cursor-pointer disabled:opacity-50"
            aria-label="Reîmprospătează caietul echipei"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Team map & directional workflow links */}
      <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-lg bg-[#090D13] border border-white/[0.06]">
        {mapNodes.map((node, idx) => (
          <React.Fragment key={node.id}>
            <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px]">
              <div className="font-semibold text-white">{node.label}</div>
              <div className="text-[10px] text-slate-400">{node.role}</div>
            </div>
            {idx < mapNodes.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-emerald-400/70 shrink-0" />}
          </React.Fragment>
        ))}
      </div>

      {/* Honest provider registry snapshot */}
      {providers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="text-slate-400 mr-1">Configurați ({configuredProviders.length}):</span>
          {configuredProviders.map((p) => (
            <span
              key={p.id}
              className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 font-mono"
            >
              {p.name}
            </span>
          ))}
          {unconfiguredProviders.length > 0 && (
            <span className="text-slate-500 ml-2">
              Neconfigurați (nu primesc sarcini): {unconfiguredProviders.map((p) => p.id).join(', ')}
            </span>
          )}
        </div>
      )}

      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-[11px] text-emerald-200">
          {notice}
        </div>
      )}

      <div className="p-3 rounded-lg bg-[#090D13] border border-white/[0.08] space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-white">Plan Bau:</span>{' '}
            <span className="text-slate-300">{plan ? plan.title : 'Niciun plan activ încă'}</span>
          </div>
          {plan && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                plan.status === 'approved'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : plan.status === 'rejected'
                  ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              {plan.status === 'approved' ? 'Aprobat' : plan.status === 'rejected' ? 'Respins' : 'Draft'}
            </span>
          )}
        </div>
        {plan && (
          <div className="text-[11px] text-slate-400">
            Buget: max {plan.budgetMaxCalls} apeluri · Oprire: {plan.stopConditions.join(', ')}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => handlePlanAction('create')}
            className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11px] font-medium cursor-pointer disabled:opacity-50"
          >
            {plan ? 'Refă Plan Bau (AI configurați)' : 'Pregătește Plan Bau'}
          </button>
          {plan && plan.status !== 'approved' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlanAction('approve')}
              className="h-7 px-3 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              Aprobă Planul
            </button>
          )}
          {plan && plan.status === 'approved' && (
            <button
              type="button"
              disabled={busy || bauPaused}
              onClick={() => handlePlanAction('dispatch')}
              className="h-7 px-3 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Rulează Echipa (Plan Aprobat)
            </button>
          )}
          {plan && plan.status !== 'rejected' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlanAction('reject')}
              className="h-7 px-3 rounded-lg bg-red-950/70 border border-red-500/40 text-red-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" />
              Respinge Planul
            </button>
          )}
        </div>

        {/* Assigned problems map (Problem -> Specialist -> Remy status) */}
        {plan?.assignments && plan.assignments.length > 0 && (
          <div className="pt-2 space-y-1.5 border-t border-white/[0.06]">
            <div className="text-[11px] font-semibold text-slate-300">Asignări per problemă ({plan.assignments.length}):</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {plan.assignments.map((a) => (
                <div key={a.problemId} className="p-2 rounded-lg bg-[#05070B] border border-white/[0.06] text-[11px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white truncate">{a.problemTitle}</span>
                    <span className="font-mono text-[10px] uppercase text-emerald-300 shrink-0">{a.status}</span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {a.providerName} ({a.tier}){a.fallbackFrom ? ` · fallback din ${a.fallbackFrom}` : ''}
                  </div>
                  {a.remyVerdict && <div className="text-[10px] text-slate-300">Remy: {a.remyVerdict}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {bubbles.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {bubbles.map((b) => {
            const voiceProfile = AGENT_VOICE_PROFILES[b.agentId.toLowerCase()] || AGENT_VOICE_PROFILES.default;
            return (
              <button
                key={b.agentId}
                type="button"
                disabled={!voiceActive}
                onClick={() => speakAgentThought(b.agentId, `${b.agentName}: ${b.thought}`, voiceActive)}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[11px] text-slate-200 text-left cursor-pointer disabled:opacity-60"
                title={`Voce: ${voiceProfile.label}`}
              >
                <strong className="text-emerald-300">{b.agentName}</strong>{' '}
                <span className="text-[10px] text-slate-500">({voiceProfile.label})</span>: 💭 {b.thought}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-300">Caietul echipei ({notebook.length})</div>
        {notebook.length === 0 ? (
          <div className="text-[11px] text-slate-500">Nicio intrare încă. Rulează o scanare sau un plan aprobat.</div>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {notebook.slice(0, 12).map((item) => (
              <div key={item.id} className="p-2.5 rounded-lg bg-[#090D13] border border-white/[0.06] text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">{item.problem}</span>
                  <span
                    className={`font-mono text-[10px] uppercase shrink-0 ${
                      item.status === 'respinsă'
                        ? 'text-red-300'
                        : item.status === 'aprobată' || item.status === 'reparată'
                        ? 'text-emerald-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <div className="text-slate-400">
                  {item.discoveredBy} · {item.evidence}
                </div>
                {item.verifiedBy && <div className="text-[10px] text-slate-500">{item.verifiedBy}</div>}
                {(item.status === 'nouă' || item.status === 'confirmată' || item.status === 'propusă' || item.status === 'aprobată') && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {item.status !== 'aprobată' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleNotebookDecision(item.id, 'approve')}
                        className="h-6 px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[10px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        Aprobă
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || bauPaused}
                      onClick={() => handleNotebookDecision(item.id, 'repair')}
                      className="h-6 px-2 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-[10px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      Repară acum
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleNotebookDecision(item.id, 'reject')}
                      className="h-6 px-2 rounded bg-red-950/60 hover:bg-red-950/90 border border-red-500/40 text-red-200 text-[10px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3 h-3" />
                      Respinge
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
