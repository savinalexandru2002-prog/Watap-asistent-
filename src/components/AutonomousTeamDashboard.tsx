import React, { useState, useEffect } from 'react';

export interface AutonomousDailyCycle {
  runAt: string;
  level: number; // 1, 2, or 3
  teamProposal: {
    proposer: string;
    reviewer: string;
    safetyChecker: string;
    langChecker: string;
    taskSummary: string;
    diffSnippet: string;
    budgetUsed: number;
  };
  verification: {
    whatsappOk: boolean;
    dbOk: boolean;
    aiOk: boolean;
    zrokOk: boolean;
    healthScore: number;
  };
  testsPassed: boolean;
  applied: boolean;
  rolledBack: boolean;
}

export function AutonomousTeamDashboard() {
  const [cycle, setCycle] = useState<AutonomousDailyCycle | null>(null);
  const [loading, setLoading] = useState(false);
  const [level, setLevel] = useState<number>(1);
  const [budgetLimit, setBudgetLimit] = useState<number>(5);

  const fetchAutonomousStatus = async () => {
    try {
      const res = await fetch('/api/autonomous/status');
      const data = await res.json();
      if (data.success && data.latestCycle) {
        setCycle(data.latestCycle);
        setLevel(data.level || 1);
        setBudgetLimit(data.budgetLimit || 5);
      }
    } catch {}
  };

  useEffect(() => {
    fetchAutonomousStatus();
    const timer = setInterval(fetchAutonomousStatus, 15000);
    return () => clearInterval(timer);
  }, []);

  const handleRunCycle = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/autonomous/run-daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, budgetLimit }),
      });
      const data = await res.json();
      if (data.success && data.cycle) {
        setCycle(data.cycle);
      }
    } catch {}
    setLoading(false);
  };

  const handleApproveLevelChange = async (targetLevel: number) => {
    try {
      const res = await fetch('/api/autonomous/set-level', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: targetLevel }),
      });
      const data = await res.json();
      if (data.success) {
        setLevel(targetLevel);
      }
    } catch {}
  };

  return (
    <div className="bg-[#0B0E14] text-[#E5E7EB] p-6 rounded-2xl border border-[#1F2937] shadow-xl space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-[#1F2937]">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <span>🤖</span> Echipa de AI Autonomă & Îmbunătățire Zilnică
          </h2>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Colaborare multi-AI cu buget strict, niveluri de cod securizate (1-3) și auto-reparare bazată pe date reale.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-[#111827] px-3 py-1.5 rounded-lg border border-[#374151] text-xs">
            Nivel Cod: <strong className="text-emerald-400">Nivel {level}</strong>
          </div>
          <button
            onClick={handleRunCycle}
            disabled={loading}
            className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-sm font-medium transition flex items-center gap-2 disabled:opacity-50"
          >
            <span>⚡</span> {loading ? 'Rulează Ciclul...' : 'Simulează Ciclul Zilnic 08:00'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#111827] p-4 rounded-xl border border-[#1F2937]">
          <div className="text-xs text-[#9CA3AF]">Nivel 1 (Automaltic)</div>
          <div className="text-sm font-semibold mt-1">Texte & Setări</div>
          <button
            onClick={() => handleApproveLevelChange(1)}
            className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium transition ${
              level === 1 ? 'bg-emerald-600 text-white' : 'bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151]'
            }`}
          >
            {level === 1 ? '✓ Activ' : 'Activează Nivel 1'}
          </button>
        </div>
        <div className="bg-[#111827] p-4 rounded-xl border border-[#1F2937]">
          <div className="text-xs text-[#9CA3AF]">Nivel 2 (Cu Aprobare)</div>
          <div className="text-sm font-semibold mt-1">Modificări Mici Cod</div>
          <button
            onClick={() => handleApproveLevelChange(2)}
            className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium transition ${
              level === 2 ? 'bg-emerald-600 text-white' : 'bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151]'
            }`}
          >
            {level === 2 ? '✓ Activ' : 'Activează Nivel 2'}
          </button>
        </div>
        <div className="bg-[#111827] p-4 rounded-xl border border-[#1F2937]">
          <div className="text-xs text-[#9CA3AF]">Nivel 3 (După 7 Zile)</div>
          <div className="text-sm font-semibold mt-1">Modificări Avansate</div>
          <button
            onClick={() => handleApproveLevelChange(3)}
            className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium transition ${
              level === 3 ? 'bg-emerald-600 text-white' : 'bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151]'
            }`}
          >
            {level === 3 ? '✓ Activ' : 'Activează Nivel 3'}
          </button>
        </div>
      </div>

      {cycle ? (
        <div className="bg-[#111827] p-5 rounded-xl border border-[#1F2937] space-y-4">
          <div className="flex justify-between items-center text-xs text-[#9CA3AF] pb-2 border-b border-[#1F2937]">
            <span>Rulat la: {new Date(cycle.runAt).toLocaleString('ro-RO')}</span>
            <span className={cycle.testsPassed ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
              {cycle.testsPassed ? '✓ Teste Trecute' : '✕ Teste Eșuate'}
            </span>
          </div>

          <div>
            <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
              <span>👥</span> Distribuirea Rolurilor Echipă AI
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="bg-[#0B0E14] p-2 rounded border border-[#1F2937]">
                <div className="text-[#9CA3AF]">Propunător</div>
                <div className="font-medium text-emerald-400">{cycle.teamProposal.proposer}</div>
              </div>
              <div className="bg-[#0B0E14] p-2 rounded border border-[#1F2937]">
                <div className="text-[#9CA3AF]">Verificator Diff</div>
                <div className="font-medium text-blue-400">{cycle.teamProposal.reviewer}</div>
              </div>
              <div className="bg-[#0B0E14] p-2 rounded border border-[#1F2937]">
                <div className="text-[#9CA3AF]">Siguranță Secrete</div>
                <div className="font-medium text-purple-400">{cycle.teamProposal.safetyChecker}</div>
              </div>
              <div className="bg-[#0B0E14] p-2 rounded border border-[#1F2937]">
                <div className="text-[#9CA3AF]">Verificator Română</div>
                <div className="font-medium text-amber-400">{cycle.teamProposal.langChecker}</div>
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#9CA3AF] mb-1">Rezumat Îmbunătățire Propusă:</div>
            <p className="text-sm bg-[#0B0E14] p-3 rounded-lg border border-[#1F2937]">{cycle.teamProposal.taskSummary}</p>
          </div>

          {cycle.teamProposal.diffSnippet && (
            <div>
              <div className="text-xs font-semibold text-[#9CA3AF] mb-1">Diff / Modificări Propunse:</div>
              <pre className="text-xs bg-[#0B0E14] p-3 rounded-lg border border-[#1F2937] text-emerald-300 overflow-x-auto">
                {cycle.teamProposal.diffSnippet}
              </pre>
            </div>
          )}

          <div className="flex justify-between items-center text-xs text-[#9CA3AF] pt-2 border-t border-[#1F2937]">
            <span>Buget consumat: {cycle.teamProposal.budgetUsed} apeluri AI</span>
            <span>
              Status Aplicare:{' '}
              <strong className={cycle.applied ? 'text-emerald-400' : cycle.rolledBack ? 'text-amber-400' : 'text-red-400'}>
                {cycle.applied ? 'Aplicat cu succes' : cycle.rolledBack ? 'Rollback efectuat' : 'Neaplicat'}
              </strong>
            </span>
          </div>
        </div>
      ) : (
        <div className="text-center py-8 text-sm text-[#9CA3AF] bg-[#111827] rounded-xl border border-[#1F2937]">
          Niciun ciclu autonom înregistrat recent. Apasă pe „Simulează Ciclul Zilnic 08:00” de mai sus pentru a rula testul echipei AI.
        </div>
      )}
    </div>
  );
}
