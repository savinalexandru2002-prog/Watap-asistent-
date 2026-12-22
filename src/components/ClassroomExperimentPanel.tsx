import React, { useEffect, useState, useCallback } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';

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
  journal: Array<{ at: string; text: string }>;
}

interface ClassroomBoardPost {
  id: string;
  timestamp: string;
  authorId: string;
  authorName: string;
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
  board: ClassroomBoardPost[];
  agents: ExperimentAgent[];
  fiicaCorpusCount: number;
  fiicaVocabSize: number;
  ownerInvitations: Array<{ id: string; createdAt: string; message: string; ownerOnly: true }>;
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
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [kRes, aRes, fRes, eRes] = await Promise.all([
        authedFetch('/api/diagnostics/keys'),
        authedFetch('/api/journals/answers?limit=50'),
        authedFetch('/api/journals/facts?limit=40'),
        authedFetch('/api/classroom-experiment/status'),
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
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadAll();
    const timer = setInterval(() => void loadAll(), 15_000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const moveOwner = useCallback(async (dx: number, dy: number) => {
    try {
      const res = await authedFetch('/api/classroom-experiment/move-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dx, dy }),
      });
      if (res.ok) {
        const d = await res.json();
        setExp(d.state || null);
      }
    } catch {}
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

  const handleStart = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await authedFetch('/api/classroom-experiment/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runRound: true }),
      });
      const d = await res.json();
      if (d.state) setExp(d.state);
      if (d.round?.stoppedReason) setNotice(d.round.stoppedReason);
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
      const d = await res.json();
      if (d.state) setExp(d.state);
      setNotice('Experimentul este pe Pauză (WhatsApp/Telegram și alertele rămân active).');
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async () => {
    setBusy(true);
    try {
      const res = await authedFetch('/api/classroom-experiment/invite', { method: 'POST' });
      const d = await res.json();
      if (d.state) setExp(d.state);
      setNotice(d.invitation?.message || 'Invitație exclusivă pentru proprietar creată.');
    } finally {
      setBusy(false);
    }
  };

  const handleAskFiica = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authedFetch('/api/classroom-experiment/fiica', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: fiicaPrompt }),
    });
    if (res.ok) {
      const d = await res.json();
      setFiicaReply(d.reply || 'Fără răspuns local.');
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
              onClick={() => void handleStart()}
              className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Start Rundă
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
            Status: <span className="font-semibold text-white">{exp?.enabled ? 'PORNIT' : 'PAUZĂ'}</span> · {notice || exp?.lastStopReason}
          </div>
        )}

        {exp && exp.ownerInvitations.length > 0 && (
          <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
            Invitație exclusivă proprietar: {exp.ownerInvitations[0].message}
          </div>
        )}

        {/* Playable CSS Grid Map */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-semibold">Harta „Nunta Clasei” (apasă săgeți / WASD)</span>
              <span className="text-[10px] text-slate-400">Agenții se mișcă doar când runda e activă</span>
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
                const here = (exp?.agents || []).filter((a) => a.x === x && a.y === y);
                return (
                  <div
                    key={`${x}-${y}`}
                    className="h-7 rounded bg-white/[0.03] border border-white/[0.04] flex items-center justify-center relative"
                    title={here.map((a) => `${a.name}: ${a.lastLine || a.role}`).join(' | ')}
                  >
                    {here.slice(0, 1).map((a) => (
                      <span
                        key={a.id}
                        className={`text-[9px] font-bold px-1 rounded truncate max-w-full ${
                          a.kind === 'owner'
                            ? 'bg-emerald-500 text-slate-950'
                            : a.kind === 'bau'
                            ? 'bg-sky-500/80 text-slate-950'
                            : a.kind === 'remy'
                            ? 'bg-amber-400/90 text-slate-950'
                            : 'bg-slate-600 text-white'
                        }`}
                      >
                        {a.name.slice(0, 4)}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => void moveOwner(0, -1)} className="h-7 w-9 rounded bg-white/[0.08] text-white text-xs cursor-pointer">
                ↑
              </button>
              <button type="button" onClick={() => void moveOwner(-1, 0)} className="h-7 w-9 rounded bg-white/[0.08] text-white text-xs cursor-pointer">
                ←
              </button>
              <button type="button" onClick={() => void moveOwner(0, 1)} className="h-7 w-9 rounded bg-white/[0.08] text-white text-xs cursor-pointer">
                ↓
              </button>
              <button type="button" onClick={() => void moveOwner(1, 0)} className="h-7 w-9 rounded bg-white/[0.08] text-white text-xs cursor-pointer">
                →
              </button>
              <span className="text-[10px] text-slate-400 ml-2">Verde = Tu (Alexandru)</span>
            </div>
          </div>

          {/* Shared Board + Fiica clasei local Markov chat */}
          <div className="space-y-3">
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-1.5">
                Tabla Comună ({exp?.board.length ?? 0} postări · curățată de secrete)
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {(exp?.board || []).length === 0 ? (
                  <div className="text-xs text-slate-500">Nicio poezie, melodie sau desen salvat încă.</div>
                ) : (
                  (exp?.board || []).map((post) => (
                    <div key={post.id} className="p-2 rounded-lg bg-[#0B0E14] border border-white/[0.05] text-[11px] text-slate-200">
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span className="font-semibold text-emerald-400">
                          {post.authorName} · {post.kind}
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
                Fiica Clasei (Model Markov local · {exp?.fiicaCorpusCount ?? 0} poezii · 0 cotă AI)
              </div>
              <p className="text-[10px] text-slate-400">
                Model mic local antrenat doar din poeziile salvate în clasă — nu este un AI mare, nu este viu și nu folosește internet.
              </p>
              <form onSubmit={(e) => void handleAskFiica(e)} className="flex gap-2">
                <input
                  value={fiicaPrompt}
                  onChange={(e) => setFiicaPrompt(e.target.value)}
                  placeholder="Scrie un cuvânt de pornire..."
                  className="flex-1 h-8 px-2.5 rounded-lg bg-[#111620] border border-white/[0.1] text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-white/[0.1] hover:bg-white/[0.2] text-xs font-semibold text-white cursor-pointer"
                >
                  Generează local
                </button>
              </form>
              {fiicaReply && <div className="text-[11px] text-emerald-300 pt-1">{fiicaReply}</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
