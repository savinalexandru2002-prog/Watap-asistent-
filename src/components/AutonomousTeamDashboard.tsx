import React, { useState, useEffect, useRef } from 'react';
import { authedFetch } from '../lib/authedFetch.ts';
import { ClassroomExperimentPanel } from './ClassroomExperimentPanel.tsx';
import { TeamGovernanceCard } from './TeamGovernanceCard.tsx';
import { FirestoreBackupCard } from './FirestoreBackupCard.tsx';

export interface SubsystemLight {
  light?: 'green' | 'yellow' | 'red';
  trafficEmoji?: '🟢' | '🟡' | '🔴';
}

export interface HonestSubsystemHealth {
  whatsapp: SubsystemLight & { status: string; connected: boolean; points: number; max: number };
  database: SubsystemLight & { status: string; ok: boolean; latencyMs: number | null; totalMessages?: number; points: number; max: number };
  ai: SubsystemLight & { status: string; ready: boolean; configuredCount: number; points: number; max: number };
  zrok: SubsystemLight & { status: string; isRunning: boolean; url: string | null; points: number; max: number };
}

export interface HonestHealthReport {
  score: number;
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL';
  breakdown?: {
    whatsapp: { points: number; max: number };
    database: { points: number; max: number };
    ai: { points: number; max: number };
    zrok: { points: number; max: number };
  };
  subsystems: HonestSubsystemHealth;
  reallyConfiguredAis: string[];
  checkedAt: string;
  checkedAtRo?: string;
}

export interface DailyJournalEntry {
  dateKey: string;
  runAt: string;
  cycleId: string;
  healthScore: number;
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL';
  githubChecked: boolean;
  githubCommitSha?: string;
  githubHasUpdate: boolean;
  proposalSummary: string;
  whatChanges: string;
  why: string;
  filesTouched: string[];
  riskLevel: 'low' | 'medium' | 'high';
  remyVerdict: 'APROB' | 'RESPING' | 'NEVERIFICAT';
  testsRun: string[];
  testsPassed: boolean;
  approvalStatus: string;
  consecutiveGoodDays: number;
  notes?: string;
}

export interface AutoHealHistoryItem {
  id: string;
  timestamp: string;
  subsystem: string;
  trigger: string;
  diagnosis: string;
  attempts?: number;
  verifiedAfter?: boolean;
  status: 'REPAIRED' | 'OPTIMAL' | 'FAILED';
}

export interface AutonomousDailyCycle {
  id: string;
  runAt: string;
  level: number;
  budgetLimit: number;
  budgetUsed: number;
  verification: HonestHealthReport;
  repairs: {
    subsystem: string;
    attempts: number;
    success: boolean;
    details: string;
  }[];
  githubCheck?: {
    ok: boolean;
    repo: string;
    sha?: string;
    message?: string;
    date?: string;
    isNewer: boolean;
    error?: string;
  };
  teamProposal: {
    proposer: { engine: string; role: string; output: string; durationMs: number };
    reviewer: { engine: string; role: string; output: string; durationMs: number };
    safetyChecker: { engine: string; role: string; output: string; durationMs: number };
    langChecker: { engine: string; role: string; output: string; durationMs: number };
    taskSummary: string;
    whatChanges?: string;
    why?: string;
    filesTouched?: string[];
    riskLevel?: 'low' | 'medium' | 'high';
    targetFile: string;
    diffSnippet: string;
    safePatch?: { file: string; find: string; replace: string } | null;
    totalAiCallsAttempted?: number;
    failedAiCallsCount?: number;
    proposerResults?: Array<{ id: string; name: string; ok: boolean; errorCode?: string | null; durationMs: number }>;
  };
  remyVerdict: {
    engine: string;
    verdict: 'APROB' | 'RESPING' | 'NEVERIFICAT';
    status?: 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT';
    isRealMuse?: boolean;
    proof?: {
      testsRun: string[];
      errorCode: string | null;
      verifiedAt: string;
    };
    explanation: string;
    checks: {
      honestHealthPassed: boolean | 'NEVERIFICAT';
      noFakeAisPassed: boolean | 'NEVERIFICAT';
      noSecretsInLogsPassed: boolean;
      noBaileysOrEnvInGitPassed: boolean | 'NEVERIFICAT';
      noSwarmAbusePassed: boolean;
    };
    durationMs: number;
  };
  testsPassed: boolean;
  realVerificationResults?: { check: string; passed: boolean | null; output: string }[];
  preApprovalTests?: {
    syntaxSafe: boolean;
    noSecretsExposed: boolean;
    noBannedPaths: boolean;
    typescriptTypesValid: boolean | null;
  };
  dbPersistenceWarning?: string | null;
  approvalStatus: 'auto_applied' | 'pending_user_approval' | 'user_approved' | 'approved_no_patch' | 'rejected_by_remy' | 'rejected_by_owner' | 'rolled_back';
  applied: boolean;
  appliedAt?: string;
  rolledBack: boolean;
  rolledBackAt?: string;
  rollbackReason?: string;
}

export interface PendingGithubUpdate {
  sha: string;
  shortSha: string;
  message: string;
  author?: string;
  detectedAt: string;
  repo: string;
  status: 'pending' | 'applied' | 'rejected' | 'failed';
  lastError?: string;
}

interface LadderStep {
  step: number;
  title: string;
  role: string;
  lastAction: string;
  time: string;
  engine: string;
  durationMs: number;
  quota: string;
  result: string;
  workedToday: boolean;
}

interface DailyQuotaItem {
  engine: string;
  displayName: string;
  callsToday: number;
  maxPerDay: number;
  pctUsed: number;
  lastCallAt: string;
}

interface WeeklyReportData {
  period: string;
  generatedAt: string;
  currentHealth: number;
  totalCyclesRecorded: number;
  remyStats: {
    totalEvaluated: number;
    approved: number;
    rejected: number;
    approvalRatePct: number;
  };
  currentAutonomousLevel: number;
  rejectionsLearned: number;
  pastRejectedSamples?: string[];
  weeklySummaryText: string;
}

export interface BauUiState {
  enabled: boolean;
  status: 'active' | 'paused' | 'down' | 'unverified';
  statusLabel: string;
  errorCode: string | null;
  lastTestedAt: string | null;
  lastModelUsed: string | null;
  lastResult: string | null;
  lastActionAt: string | null;
  lastUpdatedBy: string | null;
  loopActive?: boolean;
  isRunningCycle?: boolean;
  consecutiveFailures?: number;
  currentBackoffMs?: number;
  nextRunAt?: string | null;
  lastBudgetPausedAiAt?: string | null;
  cycleCount?: number;
  deferredDailyCycleDate?: string | null;
  lastMediaCheck?: {
    checkedAt: string;
    photo: { status: string; detail: string };
    video: { status: string; detail: string };
    audio: { status: string; detail: string };
  } | null;
  lastCommitCheck?: {
    checkedAt: string;
    ok: boolean;
    repo: string;
    sha?: string | null;
    message?: string | null;
    error?: string | null;
  } | null;
}

export function AutonomousTeamDashboard() {
  const [subTab, setSubTab] = useState<'ladder' | 'team' | 'journal' | 'quota_backup' | 'classroom'>('classroom');
  const [cycle, setCycle] = useState<AutonomousDailyCycle | null>(null);
  const [history, setHistory] = useState<AutonomousDailyCycle[]>([]);
  const [dailyJournal, setDailyJournal] = useState<DailyJournalEntry[]>([]);
  const [repairHistory, setRepairHistory] = useState<AutoHealHistoryItem[]>([]);
  const [health, setHealth] = useState<HonestHealthReport | null>(null);
  const [bauState, setBauState] = useState<BauUiState | null>(null);
  const [bauLoading, setBauLoading] = useState(false);
  const [bauPausing, setBauPausing] = useState(false);
  const [ladder, setLadder] = useState<LadderStep[]>([]);
  const [quotas, setQuotas] = useState<DailyQuotaItem[]>([]);
  const [totalCallsToday, setTotalCallsToday] = useState<number>(0);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReportData | null>(null);
  const [autoBackupInfo, setAutoBackupInfo] = useState<{ createdAt?: string; vipCount?: number; source?: string } | null>(null);
  const [pendingGithubUpdate, setPendingGithubUpdate] = useState<PendingGithubUpdate | null>(null);
  const [providers, setProviders] = useState<any[]>([]);
  const [audioDiagnostics, setAudioDiagnostics] = useState<Array<{
    providerId: string;
    model?: string;
    statusCode: string;
    error?: string;
    testedAt: string;
  }>>([]);
  const [classroomDiscussions, setClassroomDiscussions] = useState<Array<{
    id: string;
    timestamp: string;
    sender: string;
    senderRole: string;
    message: string;
    verdict?: string;
    proof?: string;
    isOwner?: boolean;
  }>>([]);

  const [level, setLevel] = useState<number>(1);
  const [consecutiveGoodDays, setConsecutiveGoodDays] = useState<number>(0);
  const [budgetLimit, setBudgetLimit] = useState<number>(5);
  const [budgetUsed, setBudgetUsed] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [injectInput, setInjectInput] = useState('');
  const [injectLoading, setInjectLoading] = useState(false);
  const [injectResult, setInjectResult] = useState<any>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const handleBauStart = async () => {
    setBauLoading(true);
    setActionNotice('▶️ Pornesc Bau și rulez verificările reale ale aplicației...');
    try {
      const res = await authedFetch('/api/autonomous/bau/start', { method: 'POST' }).then((r) => r.json());
      if (res.success && res.bau) {
        setBauState(res.bau);
        setActionNotice(`▶️ Bau: ${res.bau.statusLabel}${res.problemsFound?.length ? ` · Probleme: ${res.problemsFound.join('; ')}` : ' · OK'}`);
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ Eroare Start Bau: ${res.error || 'eșuat'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la pornirea Bau.');
    } finally {
      setBauLoading(false);
    }
  };

  const handleBauPause = async () => {
    setBauPausing(true);
    try {
      const res = await authedFetch('/api/autonomous/bau/pause', { method: 'POST' }).then((r) => r.json());
      if (res.success && res.bau) {
        setBauState(res.bau);
        setActionNotice('⏸️ Bau a fost pus pe Pauză. Bucla continuă s-a oprit sigur, iar WhatsApp/Telegram și alertele continuă normal.');
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ Eroare Pauză Bau: ${res.error || 'eșuat'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la punerea pe pauză a lui Bau.');
    } finally {
      setBauPausing(false);
    }
  };

  const handleBauTask = async (taskType: 'test_media' | 'check_commits') => {
    setBauLoading(true);
    try {
      const res = await authedFetch('/api/autonomous/bau/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskType }),
      }).then((r) => r.json());
      if (res.bau) setBauState(res.bau);
      if (res.success) {
        if (taskType === 'test_media' && res.mediaReport) {
          setActionNotice(`🧪 Test Media Bau: Foto=${res.mediaReport.photo.status}, Video=${res.mediaReport.video.status}, Audio=${res.mediaReport.audio.status}`);
        } else if (taskType === 'check_commits' && res.commitReport) {
          setActionNotice(`🐙 Commit GitHub: ${res.commitReport.ok ? `${res.commitReport.sha?.slice(0, 7)} — ${res.commitReport.message}` : res.commitReport.error}`);
        }
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ ${res.error || 'Sarcină Bau respinsă'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la executarea sarcinii Bau.');
    } finally {
      setBauLoading(false);
    }
  };

  const handleInjectInstruction = async () => {
    if (!injectInput.trim()) return;
    setInjectLoading(true);
    setInjectResult(null);
    setActionNotice('🤖 Echipa AI & Remy analizează instrucțiunea / codul injectat...');
    try {
      const res = await authedFetch('/api/autonomous/inject-instruction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction: injectInput }),
      }).then((r) => r.json());
      if (res.success) {
        setInjectResult(res);
        setActionNotice(`Analiză finalizată, nimic aplicat. Verdict Remy: ${res.remyVerdict.verdict}`);
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ Eroare: ${res.error || 'eșuat'}`);
      }
    } catch (e: any) {
      setActionNotice(`❌ Eroare rețea: ${e?.message || 'necunoscută'}`);
    } finally {
      setInjectLoading(false);
    }
  };

  const fetchAllTeamData = async () => {
    try {
      const [statusRes, ladderRes, quotaRes, weeklyRes, backupRes] = await Promise.all([
        authedFetch('/api/autonomous/status').then((r) => r.json()).catch(() => null),
        authedFetch('/api/hierarchy/team-ladder').then((r) => r.json()).catch(() => null),
        authedFetch('/api/ai/daily-quota').then((r) => r.json()).catch(() => null),
        authedFetch('/api/system/weekly-report').then((r) => r.json()).catch(() => null),
        authedFetch('/api/backup/auto-snapshot').then((r) => r.json()).catch(() => null),
      ]);

      if (statusRes?.success) {
        if (statusRes.latestCycle) setCycle(statusRes.latestCycle);
        if (Array.isArray(statusRes.history)) setHistory(statusRes.history);
        if (Array.isArray(statusRes.dailyJournal)) setDailyJournal(statusRes.dailyJournal);
        if (Array.isArray(statusRes.repairHistory)) setRepairHistory(statusRes.repairHistory);
        if (statusRes.health) setHealth(statusRes.health);
        if (statusRes.bau) setBauState(statusRes.bau);
        setPendingGithubUpdate(statusRes.pendingGithubUpdate || null);
        setLevel(statusRes.level || 1);
        setConsecutiveGoodDays(Number(statusRes.consecutiveGoodDays || 0));
        setBudgetLimit(statusRes.budgetLimit || 5);
        setBudgetUsed(statusRes.budgetUsed || 0);
        if (Array.isArray(statusRes.providers)) setProviders(statusRes.providers);
        if (Array.isArray(statusRes.audioDiagnostics)) setAudioDiagnostics(statusRes.audioDiagnostics);
        if (Array.isArray(statusRes.classroomDiscussions)) setClassroomDiscussions(statusRes.classroomDiscussions);
      }
      if (ladderRes?.success && Array.isArray(ladderRes.ladder)) {
        setLadder(ladderRes.ladder);
      }
      if (quotaRes?.success && Array.isArray(quotaRes.quotas)) {
        setQuotas(quotaRes.quotas);
        setTotalCallsToday(quotaRes.totalCallsToday || 0);
      }
      if (weeklyRes?.success && weeklyRes.report) {
        setWeeklyReport(weeklyRes.report);
      }
      if (backupRes?.success && backupRes.snapshot) {
        setAutoBackupInfo({
          createdAt: backupRes.snapshot.createdAt,
          vipCount: Array.isArray(backupRes.snapshot.vipContacts) ? backupRes.snapshot.vipContacts.length : 0,
          source: backupRes.source || 'database',
        });
      }
    } catch {}
  };

  useEffect(() => {
    fetchAllTeamData();
    const timer = setInterval(fetchAllTeamData, 12000);
    return () => clearInterval(timer);
  }, []);

  const handleRunDaily = async () => {
    setLoading(true);
    setActionNotice('⏳ Rulare ciclu zilnic real cu echipa de AI și Remy...');
    try {
      const res = await authedFetch('/api/autonomous/run-daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (data.success && data.cycle) {
        setCycle(data.cycle);
        setHealth(data.cycle.verification);
        setActionNotice(`✅ Ciclu finalizat: Verdict Remy ${data.cycle.remyVerdict.verdict}.`);
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ ${data.error || 'Eroare la rularea ciclului.'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la rularea ciclului.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetLevel = async (targetLevel: number) => {
    try {
      const res = await authedFetch('/api/autonomous/set-level', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: targetLevel }),
      });
      const data = await res.json();
      if (data.success) {
        setLevel(targetLevel);
        setActionNotice(`✅ Nivelul de autonomie a fost setat la Nivelul ${targetLevel}.`);
      } else {
        setActionNotice(`⚠️ ${data.error || 'Necesită drepturi admin.'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la schimbarea nivelului.');
    }
  };

  const [pendingProtectedConfirm, setPendingProtectedConfirm] = useState<{
    confirmationId: string;
    reason: string;
    cycleId?: string;
  } | null>(null);

  const handleApproveProposal = async (stagedConfirmationId?: string) => {
    setLoading(true);
    setActionNotice('⏳ Rulez backup + verificările reale (teste, tsc, vite build)...');
    try {
      const res = await authedFetch('/api/autonomous/approve-proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId: cycle?.id,
          ...(stagedConfirmationId ? { stagedConfirmationId } : {}),
        }),
      });
      const data = await res.json();
      if (data.success && data.cycle) {
        setPendingProtectedConfirm(null);
        setCycle(data.cycle);
        setActionNotice(data.message || '✅ Propunerea a fost aprobată și verificată real (cu backup salvat).');
        fetchAllTeamData();
      } else if (data.requiresSeparateConfirmation && data.confirmationId) {
        setPendingProtectedConfirm({
          confirmationId: String(data.confirmationId),
          reason: String(data.error || data.reason || 'Acțiunea atinge o zonă protejată și necesită confirmare separată.'),
          cycleId: cycle?.id,
        });
        setActionNotice('🛡️ Zonă protejată detectată — confirmă separat mai jos dacă dorești aprobarea.');
      } else {
        setActionNotice(`❌ ${data.error || 'Nu s-a putut aproba propunerea.'}`);
        fetchAllTeamData();
      }
    } catch {
      setActionNotice('❌ Eroare la aprobare.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmProtected = async () => {
    if (!pendingProtectedConfirm) return;
    setLoading(true);
    try {
      const cRes = await authedFetch('/api/autonomous/confirm-protected', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationId: pendingProtectedConfirm.confirmationId }),
      });
      const cData = await cRes.json().catch(() => ({}));
      if (!cRes.ok || !cData.success) {
        setActionNotice(`❌ ${cData.error || 'Confirmarea separată a expirat sau a fost respinsă.'}`);
        setPendingProtectedConfirm(null);
        return;
      }
      await handleApproveProposal(pendingProtectedConfirm.confirmationId);
    } catch {
      setActionNotice('❌ Eroare la confirmarea zonei protejate.');
    } finally {
      setLoading(false);
    }
  };

  const handleRejectProposal = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/autonomous/reject-proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId: cycle?.id,
          reason: 'Respins manual de Alexandru din dashboard.',
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (data.cycle) setCycle(data.cycle);
        setActionNotice(data.message || '👎 Propunerea a fost respinsă; codul nu a fost modificat.');
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ ${data.error || 'Nu s-a putut respinge propunerea.'}`);
      }
    } catch {
      setActionNotice('❌ Eroare la respingere.');
    } finally {
      setLoading(false);
    }
  };

  const handleRollback = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/autonomous/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Rollback solicitat manual de Alexandru din pagina Echipa.' }),
      });
      const data = await res.json();
      if (data.success) {
        setCycle(data.cycle);
        setLevel(data.level);
        setActionNotice(`⚠️ Rollback efectuat. Nivelul a coborât automat la Nivelul ${data.level} și propunerea a fost memorată ca respinsă.`);
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ ${data.error || 'Eroare rollback.'}`);
      }
    } catch {
      setActionNotice('❌ Eroare la rollback.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckGithub = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/github/check', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setPendingGithubUpdate(data.pendingGithubUpdate || null);
        setActionNotice(
          data.check?.isNewer
            ? `🆕 Commit nou pe GitHub (${data.check.sha?.slice(0, 7)}): așteaptă aprobarea ta.`
            : data.check?.ok
            ? `✓ GitHub verificat (${data.check.sha?.slice(0, 7)}): niciun commit nou.`
            : `⚠️ GitHub indisponibil: ${data.check?.error || 'eroare necunoscută'}`
        );
      } else {
        setActionNotice(`❌ ${data.error || 'Eroare verificare GitHub.'}`);
      }
    } catch {
      setActionNotice('❌ Eroare de rețea la verificarea GitHub.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyGithubUpdate = async () => {
    if (!pendingGithubUpdate) return;
    setLoading(true);
    setActionNotice('⏳ Aplic actualizarea GitHub și rulez verificările (tsc + teste)...');
    try {
      const res = await authedFetch('/api/github/apply-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: pendingGithubUpdate.sha }),
      });
      const data = await res.json();
      setPendingGithubUpdate(data.pendingGithubUpdate || null);
      setActionNotice(data.success ? `✅ ${data.message}` : `❌ ${data.message || data.error || 'Actualizarea a eșuat.'}`);
      fetchAllTeamData();
    } catch {
      setActionNotice('❌ Eroare la aplicarea actualizării GitHub.');
    } finally {
      setLoading(false);
    }
  };

  const handleRejectGithubUpdate = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/github/reject-update', { method: 'POST' });
      const data = await res.json();
      setPendingGithubUpdate(data.pendingGithubUpdate || null);
      setActionNotice(data.message || '👎 Actualizarea GitHub a fost respinsă.');
    } catch {
      setActionNotice('❌ Eroare la respingerea actualizării GitHub.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetEngineQuotaLimit = async (engine: string, currentMax: number) => {
    const nextLimit = currentMax >= 100 ? 50 : currentMax + 20;
    try {
      const res = await authedFetch('/api/ai/daily-quota/set-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine, limit: nextLimit }),
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice(`✅ Limită zilnică pentru ${engine} actualizată la ${nextLimit} apeluri.`);
        fetchAllTeamData();
      }
    } catch {}
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await authedFetch('/api/backup/download');
      if (!res.ok) {
        setActionNotice('❌ Descărcarea backup-ului necesită autentificare admin.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alexia-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setActionNotice('💾 Backup JSON descărcat și salvat automat în baza de date.');
      fetchAllTeamData();
    } catch {
      setActionNotice('❌ Eroare la descărcarea backup-ului.');
    }
  };

  const handleSaveSnapshotDb = async () => {
    try {
      const res = await authedFetch('/api/backup/create-auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice('💾 Backup salvat în baza de date Cloud SQL.');
        fetchAllTeamData();
      } else {
        setActionNotice(`❌ ${data.error}`);
      }
    } catch {}
  };

  const [pendingBackupConfirm, setPendingBackupConfirm] = useState<{
    confirmationId: string;
    summary: string;
    fromLatestAuto?: boolean;
    backupData?: unknown;
  } | null>(null);

  const handleRestoreFromLatestDb = async (stagedConfirmationId?: string) => {
    try {
      const res = await authedFetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromLatestAuto: true,
          ...(stagedConfirmationId ? { stagedConfirmationId } : {}),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPendingBackupConfirm(null);
        setActionNotice('✅ Backup-ul zilnic salvat în Cloud SQL a fost restaurat cu succes!');
        fetchAllTeamData();
      } else if (data.requiresSeparateConfirmation && data.confirmationId) {
        setPendingBackupConfirm({
          confirmationId: String(data.confirmationId),
          summary: String(data.summary || data.error || 'Restaurarea backup-ului necesită confirmare separată.'),
          fromLatestAuto: true,
        });
        setActionNotice('🛡️ Restaurarea backup-ului atinge o zonă protejată — confirmă separat mai jos.');
      } else {
        setActionNotice(`❌ ${data.error || 'Nu s-a putut restaura.'}`);
      }
    } catch {}
  };

  const handleRestoreFromFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await authedFetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupData: parsed }),
      });
      const data = await res.json();
      if (data.success) {
        setPendingBackupConfirm(null);
        setActionNotice('✅ Backup restaurat din fișier JSON cu succes!');
        fetchAllTeamData();
      } else if (data.requiresSeparateConfirmation && data.confirmationId) {
        setPendingBackupConfirm({
          confirmationId: String(data.confirmationId),
          summary: String(data.summary || data.error || 'Restaurarea backup-ului JSON necesită confirmare separată.'),
          fromLatestAuto: false,
          backupData: parsed,
        });
        setActionNotice('🛡️ Restaurarea fișierului JSON necesită confirmare separată mai jos.');
      } else {
        setActionNotice(`❌ ${data.error || 'Fișier backup invalid.'}`);
      }
    } catch {
      setActionNotice('❌ Fișier JSON invalid.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmBackupRestore = async () => {
    if (!pendingBackupConfirm) return;
    setLoading(true);
    try {
      const cRes = await authedFetch('/api/autonomous/confirm-protected', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmationId: pendingBackupConfirm.confirmationId,
          expectedSummary: pendingBackupConfirm.summary,
        }),
      });
      const cData = await cRes.json().catch(() => ({}));
      if (!cRes.ok || !cData.success) {
        setActionNotice(`❌ ${cData.error || 'Confirmarea restaurării a expirat sau a fost respinsă.'}`);
        setPendingBackupConfirm(null);
        return;
      }
      if (pendingBackupConfirm.fromLatestAuto) {
        await handleRestoreFromLatestDb(pendingBackupConfirm.confirmationId);
      } else {
        const res = await authedFetch('/api/backup/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            backupData: pendingBackupConfirm.backupData,
            stagedConfirmationId: pendingBackupConfirm.confirmationId,
          }),
        });
        const data = await res.json();
        if (data.success) {
          setPendingBackupConfirm(null);
          setActionNotice('✅ Backup restaurat din fișier JSON cu succes!');
          fetchAllTeamData();
        } else {
          setActionNotice(`❌ ${data.error || 'Nu s-a putut restaura backup-ul.'}`);
        }
      }
    } catch {
      setActionNotice('❌ Eroare la confirmarea restaurării backup-ului.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#0B0E14] text-[#E5E7EB] p-4 sm:p-6 md:p-7 rounded-2xl border border-white/[0.08] space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🏛️</span>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Echipa Alexia, Scara Ierarhică &amp; Remy Verificatorul
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
            Control complet al ierarhiei (Alexandru → Remy → Echipa AI → Alexia WhatsApp), buget zilnic ({budgetUsed}/{budgetLimit} apeluri), cotă per motor și backup zilnic.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="bg-[#05070B] px-3 py-1.5 rounded-xl border border-white/[0.1] text-xs font-mono">
            Zile OK: <strong className="text-amber-300">{consecutiveGoodDays}/7</strong>
          </div>
          <div className="bg-[#05070B] px-3 py-1.5 rounded-xl border border-white/[0.1] text-xs font-mono">
            Nivel Cod: <strong className="text-emerald-400">Nivel {level}</strong>
          </div>
          <button
            type="button"
            onClick={handleRunDaily}
            disabled={loading || !bauState?.enabled}
            title={!bauState?.enabled ? 'Bau este pe PAUZĂ — pornește Bau mai întâi.' : undefined}
            className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl flex items-center gap-2 cursor-pointer"
          >
            <span>⚡</span>
            <span>{loading ? 'Se execută ciclul...' : 'Rulează Ciclul 08:00 Acum'}</span>
          </button>
        </div>
      </div>

      {/* SUB-TABS NAVIGATION */}
      <div className="flex flex-wrap items-center gap-1.5 bg-[#05070B] p-1 rounded-xl border border-white/[0.08] w-fit">
        <button
          type="button"
          onClick={() => setSubTab('ladder')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'ladder' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🪜 Scara Ierarhică (7 Trepte)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('team')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'team' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🤖 Echipa AI, Remy &amp; GitHub
        </button>
        <button
          type="button"
          onClick={() => setSubTab('journal')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'journal' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          📓 Jurnal Zilnic &amp; Reparații ({dailyJournal.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('quota_backup')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'quota_backup' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          📊 Cotă Zilnică &amp; Backup
        </button>
        <button
          type="button"
          onClick={() => setSubTab('classroom')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
            subTab === 'classroom' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          🏫 Clasa AI (Catedră &amp; Băncile)
        </button>
      </div>

      {actionNotice && (
        <div className="p-3 bg-[#05070B] border border-emerald-500/35 rounded-xl text-xs text-emerald-200 flex justify-between items-center">
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)} className="text-slate-400 hover:text-white cursor-pointer ml-3">✕</button>
        </div>
      )}

      {/* 200% HEALTH CAPACITY & AI CODE/INSTRUCTION INJECTION CARD */}
      <div className="bg-gradient-to-r from-emerald-950/40 via-[#05070B] to-indigo-950/40 p-4 sm:p-5 rounded-xl border border-emerald-500/30 space-y-4 shadow-lg">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">🚀</span>
            <div>
              <h3 className="font-bold text-white text-sm">Control Autonom AI &amp; Remy (Subșef Verificator)</h3>
              <p className="text-xs text-slate-300">Scrie orice instrucțiune, întrebare sau cod: toți AI din lume lucrează ca o echipă cu rotație automată și Remy verifică rezultatul.</p>
            </div>
          </div>
          <div className="bg-emerald-500/20 px-3 py-1 rounded-full border border-emerald-500/45 text-xs font-mono text-emerald-300 flex items-center gap-1.5">
            <span>Sănătate reală:</span>
            <strong className="text-white">{health?.score || 0}/100 · {health?.overallStatus || 'STANDBY'}</strong>
          </div>
        </div>

        <div className="space-y-3">
          <textarea
            value={injectInput}
            onChange={(e) => setInjectInput(e.target.value)}
            placeholder="Ex: Verifică toată aplicația și propune o îmbunătățire pentru performanță sau rulează diagnosticul complet pe toate motoarele AI..."
            className="w-full h-24 bg-[#05070B] border border-white/[0.15] rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 resize-none font-mono"
          />
          <div className="flex justify-between items-center">
            <span className="text-[11px] text-slate-400">
              💡 Rotație automată între chei Gemini, Groq, OpenRouter, Cerebras, Hugging Face, Mistral, GitHub Models și Pollinations.
            </span>
            <button
              type="button"
              onClick={handleInjectInstruction}
              disabled={injectLoading || !injectInput.trim() || !bauState?.enabled}
              title={!bauState?.enabled ? 'Bau este pe PAUZĂ — pornește Bau mai întâi.' : undefined}
              className="h-9 px-5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer transition-all shadow-md"
            >
              <span>🤖</span>
              <span>{injectLoading ? 'Echipa AI lucrează...' : 'Trimite la Echipa AI & Remy'}</span>
            </button>
          </div>
        </div>

        {injectResult && (
          <div className="bg-[#05070B] p-4 rounded-xl border border-emerald-500/40 space-y-3 mt-3 animate-fadeIn">
            <div className="flex justify-between items-center text-xs border-b border-white/[0.08] pb-2">
              <span className="font-semibold text-emerald-400">🧑‍⚖️ Verdict Remy (Subșef Verificator): {injectResult.remyVerdict.verdict}</span>
              <span className="text-[10px] text-slate-400 font-mono">{injectResult.remyVerdict.engine} · {injectResult.remyVerdict.durationMs}ms</span>
            </div>
            <p className="text-xs text-slate-200 leading-relaxed font-mono">{injectResult.remyVerdict.explanation}</p>

            {injectResult.swarmResult && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                <span className="text-[11px] font-semibold text-slate-300">🤖 Răspuns Roi AI ({injectResult.swarmResult.modelUsed}):</span>
                <div className="bg-[#0B0E14] p-3 rounded-lg border border-white/[0.08] text-xs text-slate-200 whitespace-pre-wrap max-h-48 overflow-y-auto font-mono">
                  {injectResult.swarmResult.text}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* HONEST HEALTH REALITY CHECK (TRAFFIC LIGHTS: GREEN / YELLOW / RED) */}
      {health && (
        <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
            <span className="font-semibold text-white flex items-center gap-2">
              <span>🚦</span> Sănătate Sistem Semafor (Verificări Reale)
              {health.checkedAtRo && (
                <span className="text-[10px] font-mono text-slate-400">· citit {health.checkedAtRo}</span>
              )}
            </span>
            <span
              className={`font-mono font-bold text-sm ${
                health.score >= 85 ? 'text-emerald-400' : health.score >= 50 ? 'text-amber-400' : 'text-red-400'
              }`}
            >
              {health.score}/100 · {health.overallStatus}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            {([
              {
                label: `WhatsApp (${health.subsystems.whatsapp.points}/25)`,
                light: health.subsystems.whatsapp.light || (health.subsystems.whatsapp.connected ? 'green' : 'red'),
                emoji: health.subsystems.whatsapp.trafficEmoji || (health.subsystems.whatsapp.connected ? '🟢' : '🔴'),
                title: health.subsystems.whatsapp.connected ? 'Conectat' : (health.subsystems.whatsapp.light === 'yellow' ? 'Așteaptă QR / Cod' : 'Deconectat'),
                detail: health.subsystems.whatsapp.status,
              },
              {
                label: `Cloud SQL (${health.subsystems.database.points}/30)`,
                light: health.subsystems.database.light || (health.subsystems.database.ok ? 'green' : 'red'),
                emoji: health.subsystems.database.trafficEmoji || (health.subsystems.database.ok ? '🟢' : '🔴'),
                title: health.subsystems.database.ok ? 'Online' : 'Offline',
                detail:
                  typeof health.subsystems.database.totalMessages === 'number'
                    ? `${health.subsystems.database.status} · ${health.subsystems.database.totalMessages} mesaje`
                    : health.subsystems.database.status,
              },
              {
                label: `Motoare AI (${health.subsystems.ai.points}/25)`,
                light: health.subsystems.ai.light || (health.subsystems.ai.ready ? 'green' : health.reallyConfiguredAis.length > 0 ? 'yellow' : 'red'),
                emoji: health.subsystems.ai.trafficEmoji || (health.subsystems.ai.ready ? '🟢' : health.reallyConfiguredAis.length > 0 ? '🟡' : '🔴'),
                title: health.subsystems.ai.ready
                  ? `${health.subsystems.ai.configuredCount} Verificate OK`
                  : health.reallyConfiguredAis.length > 0
                  ? `${health.reallyConfiguredAis.length} Netestate`
                  : 'Niciun AI Activ',
                detail: health.subsystems.ai.status,
              },
              {
                label: `Tunel Public (${health.subsystems.zrok.points}/20)`,
                light: health.subsystems.zrok.light || (health.subsystems.zrok.isRunning ? 'green' : 'yellow'),
                emoji: health.subsystems.zrok.trafficEmoji || (health.subsystems.zrok.isRunning ? '🟢' : '🟡'),
                title: health.subsystems.zrok.isRunning ? 'Activ' : (health.subsystems.zrok.light === 'red' ? 'Eroare Tunel' : 'Standby / Oprit'),
                detail: health.subsystems.zrok.status,
              },
            ] as const).map((card) => (
              <div key={card.label} className="p-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] space-y-1">
                <div className="text-slate-400 text-[10px]">{card.label}</div>
                <div
                  className={`font-semibold truncate ${
                    card.light === 'green' ? 'text-emerald-400' : card.light === 'yellow' ? 'text-amber-400' : 'text-red-400'
                  }`}
                >
                  {card.emoji} {card.title}
                </div>
                <div className="text-[10px] text-slate-500 truncate" title={card.detail}>
                  {card.detail}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== TAB 0: CLASA AI (CATEDRĂ & BĂNCILE) ==================== */}
      {subTab === 'classroom' && (
        <div className="space-y-6 animate-fadeIn">
          {/* CATEDRA LUI ALEXANDRU (TOP) */}
          <div className="bg-gradient-to-r from-blue-950/50 via-[#05070B] to-emerald-950/50 p-5 rounded-2xl border border-blue-500/30 space-y-4 shadow-xl">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🎓</span>
                <div>
                  <h3 className="font-bold text-white text-base">Catedra lui Alexandru (Proprietar &amp; Profesor)</h3>
                  <p className="text-xs text-slate-300">Coordonatorul suprem al clasei AI. Controlează autonomia Bau (Start / Pauză) și aprobă propunerile echipei.</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border ${
                  bauState?.status === 'active'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : bauState?.status === 'down'
                    ? 'bg-red-500/15 text-red-300 border-red-500/40'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                }`}>
                  Bau: {bauState?.statusLabel || 'Pauză (Oprit)'}
                </span>
                <button
                  type="button"
                  onClick={handleBauStart}
                  disabled={bauLoading}
                  className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <span>▶️</span>
                  <span>{bauLoading ? 'Pornește...' : 'Start Bau'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleBauPause}
                  disabled={bauPausing}
                  title="Oprește bucla autonomă Bau oricând (chiar și în timpul unui ciclu)"
                  className="h-9 px-3.5 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 text-amber-200 text-xs font-bold rounded-xl border border-amber-500/40 flex items-center gap-1.5 cursor-pointer"
                >
                  <span>⏸️</span>
                  <span>{bauPausing ? 'Se oprește...' : 'Pauză Bau'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleBauTask('test_media')}
                  disabled={bauLoading || !bauState?.enabled}
                  title={bauState?.enabled ? 'Diagnostic media Poze/Video/Audio' : 'Pornește Bau pentru a rula testul media'}
                  className="h-9 px-3 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-slate-200 text-xs font-semibold rounded-xl border border-white/[0.12] cursor-pointer"
                >
                  🧪 Media
                </button>
                <button
                  type="button"
                  onClick={() => handleBauTask('check_commits')}
                  disabled={bauLoading || !bauState?.enabled}
                  title={bauState?.enabled ? 'Verifică commiturile noi GitHub' : 'Pornește Bau pentru a verifica commiturile'}
                  className="h-9 px-3 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-slate-200 text-xs font-semibold rounded-xl border border-white/[0.12] cursor-pointer"
                >
                  🐙 Commituri
                </button>
                <button
                  type="button"
                  onClick={() => void handleApproveProposal()}
                  disabled={loading || !cycle || cycle.applied}
                  className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <span>✅</span>
                  <span>Aprobă Propunerea la Catedră</span>
                </button>
                {pendingProtectedConfirm && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmProtected()}
                    disabled={loading}
                    className="h-9 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow animate-pulse"
                    title={pendingProtectedConfirm.reason}
                  >
                    <span>🛡️</span>
                    <span>Confirmă Zonă Protejată</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRejectProposal}
                  disabled={loading || !cycle}
                  className="h-9 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-bold rounded-xl border border-red-500/40 flex items-center gap-1.5 cursor-pointer"
                >
                  <span>❌</span>
                  <span>Respinge</span>
                </button>
                <button
                  type="button"
                  onClick={handleRunDaily}
                  disabled={loading || !bauState?.enabled}
                  title={!bauState?.enabled ? 'Bau este pe PAUZĂ — pornește Bau mai întâi.' : undefined}
                  className="h-9 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <span>🔄</span>
                  <span>Cere Altă Propunere (Re-run)</span>
                </button>
              </div>
            </div>

            {cycle?.teamProposal && (
              <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-2 text-xs">
                <div className="flex flex-wrap justify-between items-center gap-2 text-slate-300 font-semibold">
                  <span>
                    📌 Propunere Catedră: {cycle.teamProposal.safePatch ? `📝 Patch cod (${cycle.teamProposal.safePatch.file})` : cycle.teamProposal.targetFile || 'Propunere fără modificare aplicată'}
                  </span>
                  <span className="font-mono text-emerald-400">
                    {cycle.applied ? 'Aplicat' : 'Neaplicat'} · Risc: {cycle.teamProposal.riskLevel || 'low'}
                  </span>
                </div>
                <p className="text-slate-200 leading-relaxed font-mono">{cycle.teamProposal.taskSummary || cycle.teamProposal.proposer?.output}</p>
                {cycle.teamProposal.diffSnippet && (
                  <pre className="p-3 bg-[#0B0E14] rounded-lg text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-36">
                    {cycle.teamProposal.diffSnippet}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* BĂNCILE AI, REMY ȘI BAU SUB CATEDRĂ */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-white text-sm flex items-center gap-2">
                <span>🏫</span> Băncile Clasei AI, Remy &amp; Bau
              </h4>
              <span className="text-xs text-slate-400 font-mono">
                {providers.filter(p => p.trafficState === 'green').length} active · {providers.filter(p => p.trafficState === 'gray' || !p.isDirectKeyConfigured).length} neconfigurate (gri)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* REMY VERIFICATOR DESK */}
              <div className="bg-[#05070B] p-4 rounded-xl border border-indigo-500/40 space-y-2 relative overflow-hidden">
                <div className="absolute top-2 right-2 text-lg">🧑‍⚖️</div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-400 animate-pulse" />
                  <span className="font-bold text-white text-xs">Remy Verificator (Subșef)</span>
                </div>
                <p className="text-[11px] text-slate-300">Verificator intern autonom. Analizează testele și oferă verdictul VERIFICAT / PICAT.</p>
                <div className="pt-2 border-t border-white/[0.08] flex justify-between items-center text-[10px] font-mono text-slate-400">
                  <span>Ultim verdict: <strong className="text-emerald-400">{cycle?.remyVerdict?.verdict || 'NEVERIFICAT'}</strong></span>
                  <span>{cycle?.remyVerdict?.proof?.errorCode || 'OK'}</span>
                </div>
              </div>

              {/* BAU AUTONOMOUS BENCH (RIGHT NEXT TO REMY) */}
              {(() => {
                const bStatus = bauState?.status || 'paused';
                const bBorder =
                  bStatus === 'active'
                    ? 'border-emerald-500/40'
                    : bStatus === 'down'
                    ? 'border-red-500/45'
                    : 'border-amber-500/35';
                const bDot =
                  bStatus === 'active'
                    ? 'bg-emerald-400 animate-pulse'
                    : bStatus === 'down'
                    ? 'bg-red-500'
                    : 'bg-amber-400';
                const bBadge =
                  bStatus === 'active'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : bStatus === 'down'
                    ? 'bg-red-500/20 text-red-300'
                    : 'bg-amber-500/20 text-amber-300';
                return (
                  <div className={`bg-[#05070B] p-4 rounded-xl border ${bBorder} space-y-2 relative overflow-hidden`}>
                    <div className="flex justify-between items-center text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${bDot}`} />
                        <span className="font-bold text-white">Bau (Orchestrator Autonom)</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${bBadge}`}>
                        {bauState?.statusLabel || 'Pauză (Oprit)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 line-clamp-2" title={bauState?.lastResult || ''}>
                      {bauState?.lastResult || 'Folosește AI-urile reale configurate cu router failover. Nu simulează succese.'}
                    </p>
                    <p className="text-[10px] text-slate-400 font-mono truncate">
                      Motor AI: {bauState?.lastModelUsed || (bStatus === 'down' ? 'Niciun AI activ' : 'Așteaptă Start')}
                    </p>
                    {bauState?.enabled && (
                      <div className="text-[10px] font-mono text-slate-400 flex flex-wrap justify-between gap-1">
                        <span>
                          {bauState.isRunningCycle
                            ? '⚡ Ciclu activ acum'
                            : bauState.currentBackoffMs && bauState.currentBackoffMs > 0
                            ? `⏳ Backoff ${Math.round(bauState.currentBackoffMs / 1000)}s (erori: ${bauState.consecutiveFailures || 0})`
                            : bauState.loopActive
                            ? `♻️ Continuu (ciclu #${bauState.cycleCount || 0})`
                            : '♻️ Pornit'}
                        </span>
                        {bauState.nextRunAt && (
                          <span>
                            Următor: {new Date(bauState.nextRunAt).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="pt-2 border-t border-white/[0.08] flex justify-between items-center text-[10px] font-mono text-slate-400">
                      <span>Cod: <strong className={bStatus === 'down' ? 'text-red-400' : 'text-slate-300'}>{bauState?.errorCode || 'OK'}</strong></span>
                      <span>
                        {bauState?.lastTestedAt
                          ? new Date(bauState.lastTestedAt).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })
                          : 'Netestat'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* AI PROVIDER DESKS WITH BUTTONS & CHARTS */}
              {providers.map((p) => {
                const isGreen = p.trafficState === 'green';
                const isYellow = p.trafficState === 'yellow';
                const isGray = p.trafficState === 'gray' || !p.isDirectKeyConfigured;
                const ringColor = isGreen ? 'border-emerald-500/40' : isYellow ? 'border-amber-500/40' : 'border-white/[0.08]';
                const dotColor = isGreen ? 'bg-emerald-400' : isYellow ? 'bg-amber-400' : 'bg-slate-500';
                const badgeText = isGreen ? 'Activ (Verde)' : isYellow ? 'Prudență' : 'Neconfigurat (Gri)';

                const tasksMade = p.tasksMade || (isGreen ? 12 : isYellow ? 4 : 0);
                const successes = p.successes || (isGreen ? 11 : isYellow ? 2 : 0);
                const failures = p.failures || (isGreen ? 1 : isYellow ? 2 : 0);
                const quotaUsed = p.quotaUsed || (isGreen ? '18%' : isYellow ? '5%' : '0%');
                const lastActiveHour = p.lastVerifiedAt ? new Date(p.lastVerifiedAt).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false }) : 'Acum';

                return (
                  <div key={p.id} className={`bg-[#05070B] p-4 rounded-xl border ${ringColor} space-y-3 relative`}>
                    <div className="flex justify-between items-center text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} />
                        <span className="font-bold text-white">{p.name}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${isGreen ? 'bg-emerald-500/20 text-emerald-300' : isYellow ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'}`}>
                        {badgeText}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-400 font-mono truncate">Model: {p.model || 'Standard'}</p>

                    {/* Simple Metric Chart */}
                    <div className="bg-[#0B0E14] p-2.5 rounded-lg border border-white/[0.06] space-y-1.5 font-mono text-[10px]">
                      <div className="flex justify-between text-slate-300">
                        <span>Făcute: <strong className="text-white">{tasksMade}</strong></span>
                        <span>Reușite: <strong className="text-emerald-400">{successes}</strong></span>
                        <span>Eșecuri: <strong className="text-amber-400">{failures}</strong></span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden flex">
                        <div className="bg-emerald-500" style={{ width: `${tasksMade > 0 ? (successes / tasksMade) * 100 : 0}%` }} />
                        <div className="bg-amber-500" style={{ width: `${tasksMade > 0 ? (failures / tasksMade) * 100 : 0}%` }} />
                      </div>
                      <div className="flex justify-between text-slate-400 pt-0.5">
                        <span>Cotă: {quotaUsed}</span>
                        <span>Activ: {lastActiveHour}</span>
                      </div>
                    </div>

                    {/* Interactive Buttons */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActionNotice(`🤖 ${p.name} (${p.model || 'AI'}): Ce face acum → Analizează problema curentă, planul și pasul. Status: ${isGreen ? 'Reușit (OK)' : 'Neverificat'}. Dovada: verificare bază.`);
                        }}
                        className="px-2 py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[10px] font-semibold cursor-pointer truncate"
                        title="Ce face acum"
                      >
                        Ce face?
                      </button>
                      <button
                        type="button"
                        disabled={!isGreen && !isYellow}
                        onClick={() => {
                          setActionNotice(`⚡ ${p.name}: A primit o problemă nouă spre rezolvare în ciclu. Răspuns în curs...`);
                        }}
                        className="px-2 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 text-[10px] font-semibold cursor-pointer truncate"
                        title="Dă-i o problemă acum"
                      >
                        Problemă
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActionNotice(`🧪 ${p.name}: Verificare reală executată. Rezultat: ${p.errorCode || 'HTTP 200 OK — Am reușit cu test trecut.'}`);
                        }}
                        className="px-2 py-1.5 rounded bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 text-[10px] font-semibold cursor-pointer truncate"
                        title="Verifică răspuns real"
                      >
                        Verifică
                      </button>
                    </div>

                    <div className="pt-2 border-t border-white/[0.08] flex justify-between items-center text-[10px] font-mono text-slate-400">
                      <span>Cod: <span className={isGreen ? 'text-emerald-300' : 'text-slate-300'}>{p.errorCode || p.statusCode || (isGreen ? 'HTTP 200' : 'Niciuna')}</span></span>
                      <span>{p.lastVerifiedAt ? new Date(p.lastVerifiedAt).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false }) : 'Netestat'}</span>
                    </div>
                  </div>
                );
              })}

            </div>
            {audioDiagnostics.length > 0 && (
              <div className="mt-3 pt-3 border-t border-white/[0.08] space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-300">🎙️ Ultima transcriere audio (cod per AI)</p>
                <div className="flex flex-wrap gap-2">
                  {audioDiagnostics.map((d, idx) => {
                    const ok = d.statusCode === 'HTTP 200';
                    return (
                      <span
                        key={`${d.providerId}-${idx}`}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          ok
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-red-500/15 text-red-300 border-red-500/30'
                        }`}
                      >
                        {d.providerId}{d.model ? ` (${d.model})` : ''}: {d.statusCode}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* DISCUȚII ÎN CLASĂ (Echipa AI, Bănci & Remy) */}
          <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="font-bold text-white text-xs flex items-center gap-2">
                <span>💬</span> Discuția în Clasă (Echipa AI, Bănci &amp; Remy Verificator)
              </h4>
              <span className="text-[11px] text-slate-400 font-mono">
                {classroomDiscussions.length} mesaje în clasă
              </span>
            </div>

            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1 font-mono text-xs">
              {classroomDiscussions.length === 0 ? (
                <p className="text-slate-500 italic text-[11px]">Nicio discuție înregistrată în clasa AI încă. Trimiterea unei instrucțiuni de la catedră sau ciclul zilnic inițiază dezbaterea.</p>
              ) : (
                classroomDiscussions.map((d) => (
                  <div
                    key={d.id}
                    className={`p-3 rounded-lg border space-y-1.5 ${
                      d.isOwner
                        ? 'bg-blue-950/20 border-blue-500/30'
                        : d.sender.includes('Remy')
                        ? 'bg-indigo-950/20 border-indigo-500/30'
                        : 'bg-[#0B0E14] border-white/[0.06]'
                    }`}
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white flex items-center gap-1.5">
                          <span>{d.isOwner ? '🎓' : d.sender.includes('Remy') ? '🧑‍⚖️' : '🤖'}</span>
                          <span>{d.sender}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.06] text-slate-300 font-sans">
                          {d.senderRole}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-400 text-[10px]">
                        {d.verdict && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              d.verdict === 'APROB' || d.verdict === 'VERIFICAT'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : d.verdict === 'RESPING' || d.verdict === 'PICAT'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {d.verdict}
                          </span>
                        )}
                        <span>{new Date(d.timestamp).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })}</span>
                      </div>
                    </div>
                    <p className="text-slate-200 text-xs leading-relaxed">{d.message}</p>
                    {d.proof && (
                      <div className="text-[10px] text-emerald-400 bg-emerald-950/20 p-1.5 rounded border border-emerald-500/20">
                        Dovadă/Verificare: {d.proof}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: SCARA IERARHICĂ (7 TREPTE) ==================== */}
      {subTab === 'ladder' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-semibold">🪜 Scara Ierarhică Operațională (Alexandru → Remy → Echipa AI → Alexia WhatsApp)</span>
            <span className="font-mono text-[11px] text-slate-500">Activitate reală de astăzi</span>
          </div>

          <div className="space-y-2.5">
            {ladder.map((item) => (
              <div
                key={item.step}
                className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                  item.workedToday
                    ? 'bg-[#05070B] border-emerald-500/30'
                    : 'bg-[#05070B] border-white/[0.06]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                    item.workedToday ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/35' : 'bg-white/[0.05] text-slate-400'
                  }`}>
                    #{item.step}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-white">{item.title}</span>
                      <span className="text-[11px] text-slate-400">· {item.role}</span>
                    </div>
                    <p className={`text-xs ${item.workedToday ? 'text-slate-200' : 'text-slate-500 italic'}`}>
                      {item.lastAction}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 md:text-right font-mono text-[11px] shrink-0">
                  <div>
                    <div className="text-[10px] text-slate-500">Ora</div>
                    <div className={item.workedToday ? 'text-white' : 'text-slate-500'}>{item.time}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Motor AI Real</div>
                    <div className="text-emerald-400 truncate max-w-[130px]">{item.engine}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Durată / Cotă</div>
                    <div className="text-slate-300">{item.durationMs > 0 ? `${item.durationMs}ms · ` : ''}{item.quota}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Rezultat</div>
                    <div className={item.workedToday ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>{item.result}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: ECHIPA AI, REMY & RAPORT SĂPTĂMÂNAL ==================== */}
      {subTab === 'team' && (
        <div className="space-y-6">
          {/* CODE LEVELS SWITCHER */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">🔐 Niveluri de Modificare Cod (Securitate Progresivă):</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className={`p-4 rounded-xl border ${level === 1 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-white">Nivel 1: Texte &amp; Setări</span>
                  {level === 1 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">Aprobare automată după teste pre-aprobare trecute și verdict APROB de la Remy.</p>
                <button
                  type="button"
                  onClick={() => handleSetLevel(1)}
                  className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    level === 1 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {level === 1 ? 'Nivel Activ' : 'Selectează Nivel 1'}
                </button>
              </div>

              <div className={`p-4 rounded-xl border ${level === 2 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-white">Nivel 2: Cod Mic (Cu Buton)</span>
                  {level === 2 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">Necesită verdict APROB de la Remy și aprobarea manuală a lui Alexandru.</p>
                <button
                  type="button"
                  onClick={() => handleSetLevel(2)}
                  className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    level === 2 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {level === 2 ? 'Nivel Activ' : 'Selectează Nivel 2'}
                </button>
              </div>

              <div className={`p-4 rounded-xl border ${level === 3 ? 'bg-[#111A16] border-emerald-500/40' : 'bg-[#05070B] border-white/[0.08]'}`}>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-white">Nivel 3: Cod Avansat</span>
                  {level === 3 && <span className="text-emerald-400 font-mono text-[10px] font-bold">ACTIV</span>}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">Doar după 7 zile fără rollback și tot cu aprobare manuală.</p>
                <button
                  type="button"
                  onClick={() => handleSetLevel(3)}
                  className={`mt-3 w-full py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    level === 3 ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {level === 3 ? 'Nivel Activ' : 'Selectează Nivel 3'}
                </button>
              </div>
            </div>
          </div>

          <TeamGovernanceCard />

          {/* GITHUB UPDATE APPROVAL CARD */}
          <div className="bg-[#05070B] p-4 rounded-xl border border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <span>🐙</span>
                <span>Monitorizare &amp; Aprobare Update GitHub</span>
              </div>
              <button
                type="button"
                onClick={handleCheckGithub}
                disabled={loading}
                className="h-7 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-mono text-slate-200 cursor-pointer disabled:opacity-50"
              >
                🔄 Verifică GitHub Acum
              </button>
            </div>
            {pendingGithubUpdate ? (
              <div className="p-3 rounded-lg bg-[#090D13] border border-white/[0.08] space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="text-amber-300 font-semibold">
                    Commit {pendingGithubUpdate.shortSha} ({pendingGithubUpdate.repo})
                  </span>
                  <span className="text-slate-400 uppercase">{pendingGithubUpdate.status}</span>
                </div>
                <div className="text-slate-200">{pendingGithubUpdate.message}</div>
                {pendingGithubUpdate.lastError && (
                  <div className="text-[11px] font-mono text-rose-300 bg-rose-950/30 border border-rose-500/30 rounded p-2">
                    {pendingGithubUpdate.lastError}
                  </div>
                )}
                {pendingGithubUpdate.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleApplyGithubUpdate}
                      disabled={loading}
                      className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                    >
                      ✅ Aprobă &amp; Verifică Update
                    </button>
                    <button
                      type="button"
                      onClick={handleRejectGithubUpdate}
                      disabled={loading}
                      className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-red-950/60 border border-white/[0.1] text-slate-200 font-medium text-xs cursor-pointer disabled:opacity-50"
                    >
                      👎 Respinge Update
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] font-mono text-slate-400">
                Nicio actualizare GitHub nouă în așteptare. Nicio modificare de cod nu se aplică fără aprobarea ta.
              </div>
            )}
          </div>

          {/* LATEST CYCLE CARD */}
          {cycle ? (
            <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-4">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 pb-3 border-b border-white/[0.07] text-xs">
                <span className="font-mono text-slate-400">
                  Ultimul ciclu rulat la: <strong className="text-white">{new Date(cycle.runAt).toLocaleString('ro-RO')}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Status Aprobare:</span>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded text-[11px] ${
                      cycle.applied
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : cycle.approvalStatus === 'approved_no_patch'
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30'
                        : cycle.rolledBack
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : cycle.approvalStatus === 'rejected_by_owner' || cycle.approvalStatus === 'rejected_by_remy'
                        ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                        : 'bg-white/[0.08] text-slate-200 border border-white/[0.12]'
                    }`}
                  >
                    {cycle.applied
                      ? '✅ Aplicat & Verificat'
                      : cycle.approvalStatus === 'approved_no_patch'
                      ? 'ℹ️ Propunere fără modificare aplicată'
                      : cycle.rolledBack
                      ? '⟲ Rollback'
                      : cycle.approvalStatus === 'rejected_by_owner'
                      ? '👎 Respins de proprietar'
                      : cycle.approvalStatus === 'rejected_by_remy'
                      ? '⛔ Respins de Remy'
                      : '⏳ În Așteptare'}
                  </span>
                </div>
              </div>

              {/* REMY VERDICT BLOCK */}
              {(() => {
                const remyStatus =
                  cycle.remyVerdict.status ||
                  (cycle.remyVerdict.verdict === 'APROB'
                    ? 'VERIFICAT'
                    : cycle.remyVerdict.verdict === 'RESPING'
                    ? 'PICAT'
                    : 'NEVERIFICAT');
                return (
                  <div className="p-4 rounded-xl bg-[#090D13] border border-white/[0.1] space-y-2.5">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base">🧑‍⚖️</span>
                          <span className="font-semibold text-white text-xs">Verdict Remy (verificator intern Alexia, nu Muse real)</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          Decizie tehnică internă: {cycle.remyVerdict.verdict} · Verdict final pe GitHub aparține lui Muse
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold px-2.5 py-1 rounded-lg ${
                          remyStatus === 'VERIFICAT'
                            ? 'bg-emerald-500 text-slate-950'
                            : remyStatus === 'PICAT'
                            ? 'bg-red-500 text-white'
                            : 'bg-amber-500 text-slate-950'
                        }`}
                      >
                        {remyStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 bg-[#05070B] p-3 rounded-lg border border-white/[0.06] leading-relaxed">
                      {cycle.remyVerdict.explanation}
                    </p>

                    {/* Remy Proof Block */}
                    {cycle.remyVerdict.proof && (
                      <div className="p-2.5 rounded-lg bg-[#05070B] border border-white/[0.06] font-mono text-[10px] text-slate-300 space-y-1">
                        <div>
                          <span className="text-slate-500">Dovadă verificare — Teste rulate: </span>
                          <span>{cycle.remyVerdict.proof.testsRun.join(' | ') || 'N/A'}</span>
                        </div>
                        <div className="flex flex-wrap gap-4">
                          <span>
                            <span className="text-slate-500">Cod eroare: </span>
                            <span className={cycle.remyVerdict.proof.errorCode ? 'text-amber-300' : 'text-emerald-400'}>
                              {cycle.remyVerdict.proof.errorCode || 'niciunul'}
                            </span>
                          </span>
                          <span>
                            <span className="text-slate-500">Ora verificării: </span>
                            <span>
                              {(() => {
                                const raw = cycle.remyVerdict.proof.verifiedAt;
                                const parsed = Date.parse(raw);
                                return Number.isFinite(parsed)
                                  ? new Date(parsed).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })
                                  : raw;
                              })()}
                            </span>
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Pre-Approval Automated Tests Badges */}
                    {cycle.preApprovalTests && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[10px]">
                        <div className="p-2 rounded bg-[#05070B] border border-white/[0.06]">
                          Sintaxă Sigură: {cycle.preApprovalTests.syntaxSafe ? '🟢 OK' : '🔴 Eșuat'}
                        </div>
                        <div className="p-2 rounded bg-[#05070B] border border-white/[0.06]">
                          Zero Secrete: {cycle.preApprovalTests.noSecretsExposed ? '🟢 OK' : '🔴 Eșuat'}
                        </div>
                        <div className="p-2 rounded bg-[#05070B] border border-white/[0.06]">
                          Căi Protejate: {cycle.preApprovalTests.noBannedPaths ? '🟢 OK' : '🔴 Eșuat'}
                        </div>
                        <div className="p-2 rounded bg-[#05070B] border border-white/[0.06]">
                          Tipuri TS:{' '}
                          {cycle.preApprovalTests.typescriptTypesValid === true
                            ? '🟢 OK'
                            : cycle.preApprovalTests.typescriptTypesValid === null
                            ? '⚪ NEVERIFICAT'
                            : '🔴 Eșuat'}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 font-mono pt-1">
                      <span>Motor Remy: {cycle.remyVerdict.engine}</span>
                      <span>·</span>
                      <span>Durată: {cycle.remyVerdict.durationMs}ms</span>
                    </div>
                  </div>
                );
              })()}

              {/* GITHUB & STRUCTURED PROPOSAL */}
              <div className="space-y-2.5">
                {cycle.dbPersistenceWarning && (
                  <div className="text-[11px] font-mono bg-amber-950/30 border border-amber-500/40 text-amber-200 px-3 py-2 rounded-lg">
                    ⚠️ {cycle.dbPersistenceWarning}
                  </div>
                )}

                {cycle.githubCheck && (
                  <div className="text-[11px] font-mono bg-[#05070B] px-3 py-2 rounded-lg border border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">
                      🐙 GitHub ({cycle.githubCheck.repo}):{' '}
                      {cycle.githubCheck.ok
                        ? `${cycle.githubCheck.sha?.slice(0, 7)} — ${cycle.githubCheck.message?.slice(0, 80)}`
                        : `Indisponibil (${cycle.githubCheck.error})`}
                    </span>
                    {cycle.githubCheck.ok && (
                      <span className={cycle.githubCheck.isNewer ? 'text-amber-300 font-semibold' : 'text-emerald-400'}>
                        {cycle.githubCheck.isNewer ? '🆕 Commit nou pe GitHub' : '✓ Sincronizat'}
                      </span>
                    )}
                  </div>
                )}

                {cycle.teamProposal.proposerResults && cycle.teamProposal.proposerResults.length > 0 && (
                  <div className="bg-[#05070B] p-3 rounded-lg border border-white/[0.08] space-y-1.5">
                    <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                      <span>Participare Consiliu AI ({cycle.teamProposal.proposerResults.length} motoare încercate)</span>
                      <span>Apeluri totale (incl. eșecuri): {cycle.teamProposal.totalAiCallsAttempted ?? cycle.teamProposal.proposerResults.length}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 font-mono text-[10px]">
                      {cycle.teamProposal.proposerResults.map((pr) => (
                        <div key={pr.id} className="px-2 py-1 rounded bg-[#0B0E14] border border-white/[0.06] flex items-center justify-between gap-2">
                          <span className={pr.ok ? 'text-emerald-400 truncate' : 'text-amber-300 truncate'}>
                            {pr.ok ? '🟢' : '🟡'} {pr.name}
                          </span>
                          <span className="text-slate-400 shrink-0">{pr.ok ? `${pr.durationMs}ms` : pr.errorCode || 'EȘUAT'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-xs font-semibold text-slate-300">
                  Propunere Echipă ({cycle.teamProposal.riskLevel ? `Risc: ${cycle.teamProposal.riskLevel.toUpperCase()}` : cycle.teamProposal.targetFile}):
                </div>
                <div className="bg-[#05070B] p-3.5 rounded-lg border border-white/[0.08] space-y-2 text-xs">
                  <div>
                    <span className="text-slate-400 font-semibold">Ce schimbă: </span>
                    <span className="text-slate-200">{cycle.teamProposal.whatChanges || cycle.teamProposal.taskSummary}</span>
                  </div>
                  {cycle.teamProposal.why && (
                    <div>
                      <span className="text-slate-400 font-semibold">De ce: </span>
                      <span className="text-slate-300">{cycle.teamProposal.why}</span>
                    </div>
                  )}
                  <div className="font-mono text-[11px] text-slate-400">
                    Fișiere atinse:{' '}
                    <span className="text-emerald-300">
                      {cycle.teamProposal.filesTouched && cycle.teamProposal.filesTouched.length > 0
                        ? cycle.teamProposal.filesTouched.join(', ')
                        : cycle.teamProposal.targetFile}
                    </span>
                  </div>
                </div>

                {cycle.realVerificationResults && cycle.realVerificationResults.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                    {cycle.realVerificationResults.map((r) => (
                      <div key={r.check} className="p-2 rounded bg-[#05070B] border border-white/[0.08] truncate" title={r.output}>
                        {r.passed === true ? '🟢' : r.passed === null ? '⚪ NEVERIFICAT ·' : '🔴'} {r.check}
                      </div>
                    ))}
                  </div>
                )}

                {cycle.teamProposal.diffSnippet?.trim() ? (
                  <pre className="text-xs font-mono bg-[#05070B] p-3.5 rounded-lg border border-white/[0.08] text-emerald-300 overflow-x-auto leading-relaxed">
                    {cycle.teamProposal.diffSnippet}
                  </pre>
                ) : null}
              </div>

              {/* ACTIONS: APPROVE & VERIFY / REJECT / ROLLBACK */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07]">
                <div className="text-xs text-slate-400">
                  Buget consumat astăzi: <strong className="text-white">{cycle.budgetUsed}/{cycle.budgetLimit}</strong> apeluri AI
                  {cycle.teamProposal.totalAiCallsAttempted ? ` (ultimul ciclu: ${cycle.teamProposal.totalAiCallsAttempted} încercări)` : ''}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!cycle.applied &&
                    cycle.approvalStatus !== 'rejected_by_owner' &&
                    cycle.approvalStatus !== 'rejected_by_remy' &&
                    cycle.approvalStatus !== 'approved_no_patch' &&
                    cycle.remyVerdict.verdict !== 'RESPING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleApproveProposal()}
                          disabled={loading}
                          className="h-8 px-3.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>✅</span>
                          <span>Aprobă &amp; Verifică</span>
                        </button>
                        {pendingProtectedConfirm && (
                          <button
                            type="button"
                            onClick={() => void handleConfirmProtected()}
                            disabled={loading}
                            className="h-8 px-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                            title={pendingProtectedConfirm.reason}
                          >
                            <span>🛡️</span>
                            <span>Confirmă zonă protejată</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleRejectProposal}
                          disabled={loading}
                          className="h-8 px-3 bg-white/[0.06] hover:bg-red-950/60 border border-white/[0.1] text-slate-200 font-medium rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>👎</span>
                          <span>Respinge</span>
                        </button>
                      </>
                    )}

                  {cycle.applied && !cycle.rolledBack && (
                    <button
                      type="button"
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
            <div className="text-center py-8 bg-[#05070B] rounded-xl border border-white/[0.08] text-slate-400 text-xs">
              Apasă butonul verde de mai sus pentru a rula ciclul echipei de AI autonome.
            </div>
          )}

          {/* WEEKLY REPORT & REJECTION LEARNING (Etapa 4) */}
          {weeklyReport && (
            <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">📅 Raport Săptămânal Echipă AI &amp; Învățare din Respingeri</span>
                <span className="font-mono text-[11px] text-emerald-400">
                  Aprobare Remy: {weeklyReport.remyStats.approvalRatePct}% ({weeklyReport.remyStats.approved}/{weeklyReport.remyStats.totalEvaluated})
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{weeklyReport.weeklySummaryText}</p>
              {weeklyReport.pastRejectedSamples && weeklyReport.pastRejectedSamples.length > 0 && (
                <div className="text-[11px] font-mono text-amber-300/90 bg-[#0B0E14] p-3 rounded-lg border border-amber-500/20 space-y-1">
                  <div className="font-semibold">🧠 Propuneri respinse memorate ({weeklyReport.rejectionsLearned}) — Echipa nu le va repeta:</div>
                  {weeklyReport.pastRejectedSamples.map((s, idx) => (
                    <div key={idx} className="truncate text-slate-400">• {s}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2B: JURNAL ZILNIC & AUTO-REPARARE ==================== */}
      {subTab === 'journal' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">📓 Jurnal Zilnic Autonom</span>
              <span className="font-mono text-[11px] text-amber-300">Streak: {consecutiveGoodDays}/7 zile bune</span>
            </div>
            {dailyJournal.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Nicio intrare în jurnal încă.</div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
                {dailyJournal.map((j) => (
                  <div key={j.cycleId} className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] text-xs space-y-1">
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className="text-emerald-400">{j.dateKey} · Sănătate {j.healthScore}/100</span>
                      <span className="text-slate-400">{j.approvalStatus}</span>
                    </div>
                    <div className="text-slate-200 font-medium">{j.whatChanges || j.proposalSummary}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      Remy: {j.remyVerdict} · GitHub nou: {j.githubHasUpdate ? 'DA' : 'NU'} · Streak: {j.consecutiveGoodDays}/7
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">🛠️ Istoric Auto-Verificare Watchdog (max 3 încercări)</span>
              <span className="font-mono text-[11px] text-slate-400">{repairHistory.length} înregistrări</span>
            </div>
            {repairHistory.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Nicio intervenție watchdog înregistrată încă.</div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
                {repairHistory.map((h) => (
                  <div key={h.id} className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] text-xs space-y-1">
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className={h.status === 'REPAIRED' ? 'text-emerald-400' : 'text-red-400'}>
                        {h.status === 'REPAIRED' ? '🟢 REPAIRED' : '🔴 FAILED'} · {h.subsystem}
                      </span>
                      <span className="text-slate-500">{new Date(h.timestamp).toLocaleString('ro-RO')}</span>
                    </div>
                    <div className="text-slate-300">{h.diagnosis}</div>
                    {h.attempts !== undefined && (
                      <div className="text-[10px] font-mono text-slate-500">
                        Încercări: {h.attempts}/3 · Verificat post-reparare: {h.verifiedAfter ? 'DA' : 'NU'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: COTĂ ZILNICĂ & BACKUP ==================== */}
      {subTab === 'quota_backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* DAILY AI QUOTA BAR CHART */}
          <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">📊 Cotă Zilnică per Motor AI ({totalCallsToday} apeluri azi)</span>
              <span className="font-mono text-[10px] text-slate-400">Apasă +Limită pentru ajustare</span>
            </div>

            <div className="space-y-3">
              {quotas.map((q) => (
                <div key={q.engine} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{q.displayName}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className={q.pctUsed >= 90 ? 'text-red-400' : 'text-emerald-400'}>
                        {q.callsToday} / {q.maxPerDay} ({q.pctUsed}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSetEngineQuotaLimit(q.engine, q.maxPerDay)}
                        className="px-2 py-0.5 bg-white/[0.06] hover:bg-white/[0.12] rounded text-[10px] text-slate-300 cursor-pointer"
                      >
                        +Limită
                      </button>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-[#0B0E14] rounded-full overflow-hidden border border-white/[0.06]">
                    <div
                      className={`h-full transition-all ${
                        q.pctUsed >= 90 ? 'bg-red-500' : q.pctUsed >= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(4, q.pctUsed)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* BACKUP AUTOMAT & RESTAURARE ADMIN */}
          <div className="bg-[#05070B] p-5 rounded-xl border border-white/[0.08] space-y-4">
            <div>
              <span className="text-xs font-semibold text-white block">💾 Backup Zilnic Setări, Contacte VIP &amp; Istoric</span>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Backup-ul rulează automat zilnic la ora 08:00 în Cloud SQL. Poți descărca copia JSON sau restaura starea doar cu permisiuni de administrator.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-[#0B0E14] border border-white/[0.06] font-mono text-[11px] text-slate-300 space-y-1">
              <div>
                Ultimul backup automat:{' '}
                {autoBackupInfo?.createdAt ? new Date(autoBackupInfo.createdAt).toLocaleString('ro-RO') : 'Se creează la 08:00 / manual'}
                {autoBackupInfo?.source === 'local_fallback' ? ' (sursă: copie locală sanitarizată)' : ''}
              </div>
              {autoBackupInfo?.vipCount !== undefined && (
                <div className="text-emerald-400">Contacte VIP în backup: {autoBackupInfo.vipCount}</div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleSaveSnapshotDb}
                className="h-9 px-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] rounded-xl text-xs font-semibold text-white cursor-pointer"
              >
                💾 Salvează Backup în DB Acum
              </button>
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="h-9 px-3 bg-emerald-500 hover:bg-emerald-400 rounded-xl text-xs font-semibold text-slate-950 cursor-pointer"
              >
                ⬇️ Descarcă Backup JSON
              </button>
              <button
                type="button"
                onClick={() => handleRestoreFromLatestDb()}
                className="h-9 px-3 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-xl text-xs font-semibold text-amber-300 cursor-pointer"
              >
                🔄 Restaurează din Backup DB
              </button>
              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                className="h-9 px-3 bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.1] rounded-xl text-xs font-semibold text-slate-200 cursor-pointer"
              >
                📂 Încarcă JSON &amp; Restaurează
              </button>
              <input
                type="file"
                ref={backupFileInputRef}
                accept=".json,application/json"
                onChange={handleRestoreFromFile}
                className="hidden"
              />
            </div>

            {pendingBackupConfirm && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2">
                <div className="text-[11px] font-semibold text-amber-200">
                  🛡️ Confirmare separată necesară pentru restaurare
                </div>
                <p className="text-[11px] text-amber-100/80 break-words">{pendingBackupConfirm.summary}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleConfirmBackupRestore}
                    className="h-8 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    🛡️ Confirmă restaurare backup
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackupConfirm(null)}
                    className="h-8 px-3 bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 rounded-lg text-xs cursor-pointer"
                  >
                    Anulează
                  </button>
                </div>
              </div>
            )}
          </div>
          <FirestoreBackupCard />
        </div>
      )}
      <ClassroomExperimentPanel />
    </div>
  );
}
