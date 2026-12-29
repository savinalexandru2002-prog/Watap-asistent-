import React, { useEffect, useState, useCallback } from 'react';
import { Shield, Volume2, VolumeX, BookOpen, Check, X, RefreshCw } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';

interface TeamPlanView {
  id: string;
  title: string;
  allowedActions: string[];
  budgetMaxCalls: number;
  stopConditions: string[];
  status: 'draft' | 'approved' | 'rejected';
  approvedBy?: string;
  rejectReason?: string;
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

export function TeamGovernanceCard() {
  const [plan, setPlan] = useState<TeamPlanView | null>(null);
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
        setNotebook(Array.isArray(data.notebook) ? data.notebook : []);
        setBubbles(Array.isArray(data.bubbles) ? data.bubbles : []);
        setVoiceEnabled(Boolean(data.voiceEnabled));
        setVoiceActive(Boolean(data.voiceActive));
        setBauPaused(Boolean(data.bauPaused));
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
        setNotice(data.voiceEnabled ? 'Voce echipă activată (respectă pauza Bau).' : 'Voce echipă oprită.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePlanAction = async (action: 'create' | 'approve' | 'reject') => {
    setBusy(true);
    setNotice(null);
    try {
      const endpoint =
        action === 'create'
          ? '/api/autonomous/team/plan'
          : action === 'approve'
          ? '/api/autonomous/team/plan/approve'
          : '/api/autonomous/team/plan/reject';
      const body =
        action === 'create'
          ? { title: 'Audit & propuneri sigure echipă AI (fără aplicare automată)', budgetMaxCalls: 4 }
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
        setPlan(data.plan || null);
        setNotice(
          action === 'approve'
            ? 'Plan Bau aprobat. Echipa poate lucra în limitele aprobate.'
            : action === 'reject'
            ? 'Plan Bau respins. Echipa rămâne oprită.'
            : 'Draft plan Bau creat. Necesită aprobarea ta.'
        );
      } else {
        setNotice(data?.error || 'Acțiunea pe plan nu a reușit.');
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

  return (
    <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span>Plan Bau, Caietul Echipei &amp; Voce Catedră</span>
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
          {!plan && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlanAction('create')}
              className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11px] font-medium cursor-pointer"
            >
              Pregătește Plan Bau
            </button>
          )}
          {plan && plan.status !== 'approved' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlanAction('approve')}
              className="h-7 px-3 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Aprobă Planul
            </button>
          )}
          {plan && plan.status !== 'rejected' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlanAction('reject')}
              className="h-7 px-3 rounded-lg bg-red-950/70 border border-red-500/40 text-red-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Respinge Planul
            </button>
          )}
        </div>
      </div>

      {bubbles.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {bubbles.map((b) => (
            <div key={b.agentId} className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] text-slate-200">
              <strong className="text-emerald-300">{b.agentName}:</strong> 💭 {b.thought}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-300">Caietul echipei ({notebook.length})</div>
        {notebook.length === 0 ? (
          <div className="text-[11px] text-slate-500">Nicio intrare încă. Rulează o scanare sau un ciclu aprobat.</div>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {notebook.slice(0, 10).map((item) => (
              <div key={item.id} className="p-2.5 rounded-lg bg-[#090D13] border border-white/[0.06] text-[11px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">{item.problem}</span>
                  <span className="font-mono text-[10px] uppercase text-emerald-300 shrink-0">{item.status}</span>
                </div>
                <div className="text-slate-400">
                  {item.discoveredBy} · {item.evidence}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
