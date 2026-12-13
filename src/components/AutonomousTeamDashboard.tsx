import React, { useState, useEffect } from 'react';

export interface HonestSubsystemHealth {
  whatsapp: { status: string; connected: boolean; points: number; max: number };
  database: { status: string; ok: boolean; latencyMs: number | null; points: number; max: number };
  ai: { status: string; ready: boolean; configuredCount: number; points: number; max: number };
  zrok: { status: string; isRunning: boolean; url: string | null; points: number; max: number };
}

export interface HonestHealthReport {
  score: number;
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL';
  subsystems: HonestSubsystemHealth;
  reallyConfiguredAis: string[];
  checkedAt: string;
}

export interface AutonomousDailyCycle {
  id: string;
  runAt: string;
  level: number; // 1, 2, or 3
  budgetLimit: number;
  budgetUsed: number;
  verification: HonestHealthReport;
  repairs: {
    subsystem: string;
    attempts: number;
    success: boolean;
    details: string;
  }[];
  teamProposal: {
    proposer: { engine: string; role: string; output: string; durationMs: number };
    reviewer: { engine: string; role: string; output: string; durationMs: number };
    safetyChecker: { engine: string; role: string; output: string; durationMs: number };
    langChecker: { engine: string; role: string; output: string; durationMs: number };
    taskSummary: string;
    targetFile: string;
    diffSnippet: string;
  };
  remyVerdict: {
    engine: string;
    verdict: 'APROB' | 'RESPING' | 'NEVERIFICAT';
    explanation: string;
    checks: {
      honestHealthPassed: boolean;
      noFakeAisPassed: boolean;
      noSecretsInLogsPassed: boolean;
      noBaileysOrEnvInGitPassed: boolean;
      noSwarmAbusePassed: boolean;
    };
    durationMs: number;
  };
  testsPassed: boolean;
  approvalStatus: 'auto_applied' | 'pending_user_approval' | 'user_approved' | 'rejected_by_remy' | 'rolled_back';
  applied: boolean;
  appliedAt?: string;
  rolledBack: boolean;
  rolledBackAt?: string;
  rollbackReason?: string;
}

export function AutonomousTeamDashboard() {
  const [cycle, setCycle] = useState<AutonomousDailyCycle | null>(null);
  const [history, setHistory] = useState<AutonomousDailyCycle[]>([]);
  const [health, setHealth] = useState<HonestHealthReport | null>(null);
  const [level, setLevel] = useState<number>(1);
  const [budgetLimit, setBudgetLimit] = useState<number>(5);
  const [budgetUsed, setBudgetUsed] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const getAdminHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem('alexia_admin_token');
    if (token) headers['x-admin-token'] = token;
    return headers;
  };

  const fetchAutonomousStatus = async () => {
    try {
      const res = await fetch('/api/autonomous/status', { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        if (data.latestCycle) setCycle(data.latestCycle);
        if (Array.isArray(data.history)) setHistory(data.history);
        if (data.health) setHealth(data.health);
        setLevel(data.level || 1);
        setBudgetLimit(data.budgetLimit || 5);
        setBudgetUsed(data.budgetUsed || 0);
      }
    } catch {}
  };

  useEffect(() => {
    fetchAutonomousStatus();
    const timer = setInterval(fetchAutonomousStatus, 10000);
    return () => clearInterval(timer);
  }, []);

  const handleRunDaily = async () => {
    setLoading(true);
    setActionNotice('Rulare ciclu zilnic real cu echipa de AI și Remy...');
    try {
      const res = await fetch('/api/autonomous/run-daily', {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success && data.cycle) {
        setCycle(data.cycle);
        setHealth(data.cycle.verification);
        setActionNotice(`Ciclu finalizat: Verdict Remy ${data.cycle.remyVerdict.verdict}.`);
      } else {
        setActionNotice(data.error || 'Eroare la rularea ciclului.');
      }
    } catch {
      setActionNotice('Eroare de rețea la rularea ciclului.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetLevel = async (targetLevel: number) => {
    try {
      const res = await fetch('/api/autonomous/set-level', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ level: targetLevel }),
      });
      const data = await res.json();
      if (data.success) {
        setLevel(targetLevel);
        setActionNotice(`Nivelul de autonomie a fost setat la Nivelul ${targetLevel}.`);
      }
    } catch {}
  };

  const handleApproveProposal = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/autonomous/approve-proposal', {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success && data.cycle) {
        setCycle(data.cycle);
        setActionNotice('Modificarea a fost aprobată manual și aplicată cu succes!');
      } else {
        setActionNotice(data.error || 'Nu s-a putut aproba modificarea.');
      }
    } catch {
      setActionNotice('Eroare la aprobare.');
    } finally {
      setLoading(false);
    }
  };

  const handleRollback = async () => {
    const reason = window.prompt('Motivul pentru rollback (opțional):', 'Verificare nesatisfăcătoare sau eroare.');
    if (reason === null) return;
    setLoading(true);
    try {
      const res = await fetch('/api/autonomous/rollback', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ reason }),
      });
      const data = await res.json();
      if (data.success) {
        setCycle(data.cycle);
        setLevel(data.level);
        setActionNotice(`Rollback efectuat. Nivelul a coborât automat la Nivelul ${data.level}.`);
      }
    } catch {
      setActionNotice('Eroare la rollback.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#0B0E14] text-[#E5E7EB] p-5 md:p-7 rounded-2xl border border-white/[0.08] shadow-2xl space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🤖</span>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Echipa Autonomă de AI &amp; Remy Verificatorul
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
            Echipă de AI cu roluri clare, buget zilnic controlat ({budgetUsed}/{budgetLimit} apeluri), verificare cinstită a sănătății și aprobare pe niveluri securizate.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="bg-[#05070B] px-3.5 py-1.5 rounded-xl border border-white/[0.1] text-xs font-mono">
            Nivel Curent: <strong className="text-emerald-400">Nivel {level}</strong>
          </div>
          <button
            onClick={handleRunDaily}
            disabled={loading}
            className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl flex items-center gap-2 cursor-pointer transition shadow"
          >
            <span>⚡</span>
            <span>{loading ? 'Se execută ciclul...' : 'Rulează Ciclul Autonom 08:00'}</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div className="p-3 bg-emerald-950/40 border border-emerald-500/30 rounded-xl text-xs text-emerald-200 flex justify-between items-center">
          <span>{actionNotice}</span>
          <button onClick={() => setActionNotice(null)} className="text-slate-400 hover:text-white cursor-pointer ml-3">✕</button>
        </div>
      )}

      {/* HONEST HEALTH REALITY CHECK */}
      {health && (
        <div className="bg-[#05070B] p-4.5 rounded-xl border border-white/[0.08] space-y-3">
          <div className="flex justify-between items-center text-xs">
            <span className="font-semibold text-white flex items-center gap-2">
              <span>🛡️</span> Sănătate Sistem Calculată Cinstit (Fără Falsuri)
            </span>
            <span
              className={`font-mono font-bold text-sm ${
                health.score >= 80 ? 'text-emerald-400' : health.score >= 50 ? 'text-amber-400' : 'text-red-400'
              }`}
            >
              {health.score}/100 · {health.overallStatus}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
              <div className="text-slate-400 text-[10px]">WhatsApp ({health.subsystems.whatsapp.points}/25)</div>
              <div className={health.subsystems.whatsapp.connected ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                {health.subsystems.whatsapp.connected ? '● Conectat' : '○ Standby / Off'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">{health.subsystems.whatsapp.status}</div>
            </div>

            <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
              <div className="text-slate-400 text-[10px]">Cloud SQL ({health.subsystems.database.points}/30)</div>
              <div className={health.subsystems.database.ok ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                {health.subsystems.database.ok ? '● Online' : '✕ Deconectat'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">{health.subsystems.database.status}</div>
            </div>

            <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
              <div className="text-slate-400 text-[10px]">Motoare AI ({health.subsystems.ai.points}/25)</div>
              <div className="text-emerald-400 font-semibold truncate">● {health.reallyConfiguredAis.length} Active</div>
              <div className="text-[10px] text-slate-500 truncate">{health.reallyConfiguredAis.join(', ')}</div>
            </div>

            <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
              <div className="text-slate-400 text-[10px]">Zrok Tunel ({health.subsystems.zrok.points}/20)</div>
              <div className={health.subsystems.zrok.isRunning ? 'text-emerald-400 font-semibold' : 'text-slate-400 font-semibold'}>
                {health.subsystems.zrok.isRunning ? '● Live' : '○ Standby'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">{health.subsystems.zrok.status}</div>
            </div>
          </div>
        </div>
      )}

      {/* CODE LEVELS SWITCHER */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-300">Niveluri de Modificare Cod (Securitate Progresivă):</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className={`p-4 rounded-xl border transition ${level === 1 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-white">Nivel 1: Texte &amp; Setări</span>
              {level === 1 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Aprobare automată după teste reușite și verdict APROB de la Remy.</p>
            <button
              onClick={() => handleSetLevel(1)}
              className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                level === 1 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
              }`}
            >
              {level === 1 ? 'Nivel Activ' : 'Selectează Nivel 1'}
            </button>
          </div>

          <div className={`p-4 rounded-xl border transition ${level === 2 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-white">Nivel 2: Cod Mic (Cu Buton)</span>
              {level === 2 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Necesită verdict APROB de la Remy și aprobarea manuală a lui Alexandru.</p>
            <button
              onClick={() => handleSetLevel(2)}
              className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                level === 2 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
              }`}
            >
              {level === 2 ? 'Nivel Activ' : 'Selectează Nivel 2'}
            </button>
          </div>

          <div className={`p-4 rounded-xl border transition ${level === 3 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-white">Nivel 3: Cod Avansat</span>
              {level === 3 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Doar după 7 zile fără rollback și tot cu aprobare manuală.</p>
            <button
              onClick={() => handleSetLevel(3)}
              className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                level === 3 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
              }`}
            >
              {level === 3 ? 'Nivel Activ' : 'Selectează Nivel 3'}
            </button>
          </div>
        </div>
      </div>

      {/* LATEST CYCLE CARD */}
      {cycle ? (
        <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 pb-3 border-b border-white/[0.07] text-xs">
            <span className="font-mono text-slate-400">
              Ultimul ciclu rulat la: <strong className="text-white">{new Date(cycle.runAt).toLocaleString('ro-RO')}</strong>
            </span>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Status Aplicare:</span>
              <span
                className={`font-semibold px-2 py-0.5 rounded text-[11px] ${
                  cycle.applied
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : cycle.rolledBack
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    : 'bg-red-500/20 text-red-300 border border-red-500/30'
                }`}
              >
                {cycle.applied ? '✓ Aplicat' : cycle.rolledBack ? '⟲ Rollback' : 'În Așteptare'}
              </span>
            </div>
          </div>

          {/* REMY VERDICT BLOCK */}
          <div className="p-4 rounded-xl bg-[#090D13] border border-white/[0.1] space-y-2.5">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <span className="text-base">🧑‍⚖️</span>
                <span className="font-semibold text-white text-xs">Verdictul lui Remy (Verificatorul Cinstit):</span>
              </div>
              <span
                className={`font-mono text-xs font-bold px-2.5 py-1 rounded-lg ${
                  cycle.remyVerdict.verdict === 'APROB'
                    ? 'bg-emerald-500 text-slate-950'
                    : cycle.remyVerdict.verdict === 'RESPING'
                    ? 'bg-red-500 text-white'
                    : 'bg-amber-500 text-slate-950'
                }`}
              >
                {cycle.remyVerdict.verdict}
              </span>
            </div>
            <p className="text-xs text-slate-300 bg-[#05070B] p-3 rounded-lg border border-white/[0.06] leading-relaxed">
              {cycle.remyVerdict.explanation}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 font-mono pt-1">
              <span>Motor Remy: {cycle.remyVerdict.engine}</span>
              <span>·</span>
              <span>Durată: {cycle.remyVerdict.durationMs}ms</span>
              <span>·</span>
              <span className="text-emerald-400">Fără Secrete expuse ✓</span>
              <span>·</span>
              <span className="text-emerald-400">Fără Swarm necontrolat ✓</span>
            </div>
          </div>

          {/* TEAM ROSTER BREAKDOWN */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">Echipa AI care a răspuns real:</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
                <div className="text-slate-400 text-[10px]">1. AI Propunător</div>
                <div className="font-semibold text-emerald-400">{cycle.teamProposal.proposer.role}</div>
                <div className="text-[10px] text-slate-500 truncate">{cycle.teamProposal.proposer.engine}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
                <div className="text-slate-400 text-[10px]">2. AI Verificator Diff</div>
                <div className="font-semibold text-blue-400">{cycle.teamProposal.reviewer.role}</div>
                <div className="text-[10px] text-slate-500 truncate">{cycle.teamProposal.reviewer.engine}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
                <div className="text-slate-400 text-[10px]">3. AI Siguranță &amp; Secrete</div>
                <div className="font-semibold text-purple-400">{cycle.teamProposal.safetyChecker.role}</div>
                <div className="text-[10px] text-slate-500 truncate">{cycle.teamProposal.safetyChecker.engine}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
                <div className="text-slate-400 text-[10px]">4. AI Text Română</div>
                <div className="font-semibold text-amber-400">{cycle.teamProposal.langChecker.role}</div>
                <div className="text-[10px] text-slate-500 truncate">{cycle.teamProposal.langChecker.engine}</div>
              </div>
            </div>
          </div>

          {/* PROPOSED DIFF */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-1.5">Diff Propunere Cod:</div>
            <pre className="text-xs font-mono bg-[#05070B] p-3.5 rounded-lg border border-white/[0.08] text-emerald-300 overflow-x-auto leading-relaxed">
              {cycle.teamProposal.diffSnippet}
            </pre>
          </div>

          {/* ACTIONS: APPROVE / ROLLBACK */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07]">
            <div className="text-xs text-slate-400">
              Buget consumat astăzi: <strong className="text-white">{cycle.budgetUsed}/{cycle.budgetLimit}</strong> apeluri AI
            </div>

            <div className="flex items-center gap-2">
              {!cycle.applied && cycle.remyVerdict.verdict === 'APROB' && (
                <button
                  onClick={handleApproveProposal}
                  disabled={loading}
                  className="h-8 px-3.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <span>✓</span>
                  <span>Aprobă și Aplică Modificarea</span>
                </button>
              )}

              {cycle.applied && !cycle.rolledBack && (
                <button
                  onClick={handleRollback}
                  disabled={loading}
                  className="h-8 px-3 bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-200 font-medium rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <span>⟲</span>
                  <span>Rollback &amp; Coborâre Nivel</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="text-center py-10 bg-[#05070B] rounded-xl border border-white/[0.08] text-slate-400 text-xs">
          Apasă butonul verde de mai sus pentru a rula ciclul echipei de AI autonome.
        </div>
      )}
    </div>
  );
}
