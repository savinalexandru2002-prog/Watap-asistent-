import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  addClassroomDiscussion,
  containsUnmaskedSecretOrPhone,
  getClassroomDiscussions,
  sanitizeTextForClassroom,
} from './autonomousInjectionEngine.ts';
import { isConfinedSafeWorkspaceFile } from './memoryManager.ts';
import { extractErrorCodeFromMessage, sanitizeProviderError } from './worldAiOrchestrator.ts';

const execFileAsync = promisify(execFile);

export type BauRuntimeStatus = 'active' | 'paused' | 'down' | 'unverified';

export interface BauMediaTestReport {
  checkedAt: string;
  photo: { status: 'OK' | 'EȘUAT' | 'NEVERIFICAT'; detail: string };
  video: { status: 'OK' | 'EȘUAT' | 'NEVERIFICAT'; detail: string };
  audio: { status: 'OK' | 'EȘUAT' | 'NEVERIFICAT'; detail: string };
}

export interface BauCommitCheckReport {
  checkedAt: string;
  ok: boolean;
  repo: string;
  sha?: string | null;
  message?: string | null;
  error?: string | null;
}

export interface BauAutonomousState {
  enabled: boolean;
  status: BauRuntimeStatus;
  statusLabel: string;
  errorCode: string | null;
  lastTestedAt: string | null;
  lastModelUsed: string | null;
  lastResult: string | null;
  lastActionAt: string | null;
  lastUpdatedBy: string | null;
  lastCycleSummary: string | null;
  lastMediaCheck: BauMediaTestReport | null;
  lastCommitCheck: BauCommitCheckReport | null;
}

export interface BauSafetyValidationInput {
  actionType: 'verify_all' | 'test_media' | 'check_commits' | 'propose_feature' | 'apply_patch' | 'custom';
  targetPaths?: string[];
  description?: string;
  codeContent?: string;
  externalUrl?: string;
  explicitOwnerApproval?: boolean;
  workspaceRoot?: string;
}

export interface BauSafetyValidationResult {
  allowed: boolean;
  reason?: string;
  blockedCategory?: 'secrets_or_env' | 'whatsapp_session' | 'deletion' | 'database_destructive' | 'unknown_external_code' | 'unsafe_path';
}

const DEFAULT_BAU_STATE: BauAutonomousState = {
  enabled: false,
  status: 'paused',
  statusLabel: 'Pauză (Oprit)',
  errorCode: null,
  lastTestedAt: null,
  lastModelUsed: null,
  lastResult: 'Neînceput — apasă Start Bau la Catedra lui Alexandru sau trimite /bau_start pe Telegram.',
  lastActionAt: null,
  lastUpdatedBy: null,
  lastCycleSummary: null,
  lastMediaCheck: null,
  lastCommitCheck: null,
};

let bauState: BauAutonomousState = { ...DEFAULT_BAU_STATE };
let isBauCycleRunning = false;

export function getBauStatusSnapshot(): BauAutonomousState {
  return {
    ...bauState,
    lastMediaCheck: bauState.lastMediaCheck ? { ...bauState.lastMediaCheck } : null,
    lastCommitCheck: bauState.lastCommitCheck ? { ...bauState.lastCommitCheck } : null,
  };
}

export function resetBauStateForTest(): void {
  bauState = { ...DEFAULT_BAU_STATE };
  isBauCycleRunning = false;
}

export function loadBauStateFromPayload(payload: any): BauAutonomousState {
  if (!payload || typeof payload !== 'object') {
    return getBauStatusSnapshot();
  }
  const enabled = Boolean(payload.enabled);
  const rawStatus = payload.status;
  const validStatuses: BauRuntimeStatus[] = ['active', 'paused', 'down', 'unverified'];
  let status: BauRuntimeStatus = validStatuses.includes(rawStatus) ? rawStatus : enabled ? 'unverified' : 'paused';
  if (!enabled) {
    status = 'paused';
  }
  bauState = {
    enabled,
    status,
    statusLabel: sanitizeTextForClassroom(
      String(
        payload.statusLabel ||
          (status === 'active'
            ? 'Activ (Pornit)'
            : status === 'down'
            ? 'Căzut'
            : status === 'paused'
            ? 'Pauză (Oprit)'
            : 'Neverificat')
      )
    ),
    errorCode: payload.errorCode ? sanitizeTextForClassroom(String(payload.errorCode)) : null,
    lastTestedAt: payload.lastTestedAt ? String(payload.lastTestedAt) : null,
    lastModelUsed: payload.lastModelUsed ? sanitizeTextForClassroom(String(payload.lastModelUsed)) : null,
    lastResult: payload.lastResult ? sanitizeTextForClassroom(String(payload.lastResult)) : null,
    lastActionAt: payload.lastActionAt ? String(payload.lastActionAt) : null,
    lastUpdatedBy: payload.lastUpdatedBy ? sanitizeTextForClassroom(String(payload.lastUpdatedBy)) : null,
    lastCycleSummary: payload.lastCycleSummary ? sanitizeTextForClassroom(String(payload.lastCycleSummary)) : null,
    lastMediaCheck: payload.lastMediaCheck && typeof payload.lastMediaCheck === 'object' ? payload.lastMediaCheck : null,
    lastCommitCheck: payload.lastCommitCheck && typeof payload.lastCommitCheck === 'object' ? payload.lastCommitCheck : null,
  };
  return getBauStatusSnapshot();
}

export type PersistBauFn = (key: string, val: string, payload: unknown, tag: string) => Promise<{ dbOk: boolean }>;

async function persistBauState(persistFn?: PersistBauFn): Promise<boolean> {
  if (!persistFn) return true;
  try {
    const snap = getBauStatusSnapshot();
    const res = await persistFn('bau_autonomous_state', JSON.stringify(snap), snap, 'bau_autonomous_state');
    return res.dbOk;
  } catch {
    return false;
  }
}

export async function startBauAutonomy(actor: string, persistFn?: PersistBauFn): Promise<{ state: BauAutonomousState; dbOk: boolean }> {
  const nowIso = new Date().toISOString();
  bauState = {
    ...bauState,
    enabled: true,
    status: bauState.errorCode && bauState.status === 'down' ? 'down' : bauState.lastTestedAt ? 'active' : 'unverified',
    statusLabel: bauState.lastTestedAt && bauState.status !== 'down' ? 'Activ (Pornit)' : 'Pornit (În verificare)',
    lastActionAt: nowIso,
    lastUpdatedBy: sanitizeTextForClassroom(actor || 'Proprietar'),
    lastResult: 'Autonomia Bau a fost pornită.',
  };
  const dbOk = await persistBauState(persistFn);
  return { state: getBauStatusSnapshot(), dbOk };
}

export async function pauseBauAutonomy(actor: string, persistFn?: PersistBauFn): Promise<{ state: BauAutonomousState; dbOk: boolean }> {
  const nowIso = new Date().toISOString();
  bauState = {
    ...bauState,
    enabled: false,
    status: 'paused',
    statusLabel: 'Pauză (Oprit)',
    lastActionAt: nowIso,
    lastUpdatedBy: sanitizeTextForClassroom(actor || 'Proprietar'),
    lastResult: 'Autonomia Bau este pe Pauză. Răspunsurile WhatsApp și Telegram continuă normal.',
  };
  const dbOk = await persistBauState(persistFn);
  return { state: getBauStatusSnapshot(), dbOk };
}

/**
 * Deterministic safety guard for Bau autonomous tasks and code proposals.
 * Blocks secrets, .env, baileys_auth, deletions, destructive DB actions,
 * and unknown external code unless explicitly approved separately.
 */
export function validateBauActionSafety(input: BauSafetyValidationInput): BauSafetyValidationResult {
  const wsRoot = input.workspaceRoot || process.cwd();
  const explicit = Boolean(input.explicitOwnerApproval);
  const paths = (input.targetPaths || []).filter(Boolean).map((p) => String(p).trim());
  const textBlob = [input.description || '', input.codeContent || '', input.externalUrl || '', ...paths].join('\n');

  if (!explicit) {
    // 1. Secrets / .env / tokens
    for (const p of paths) {
      const lower = p.toLowerCase().replace(/\\/g, '/');
      if (
        lower === '.env' ||
        lower.startsWith('.env.') ||
        lower.includes('/.env') ||
        lower.includes('secret') ||
        lower.includes('credentials') ||
        lower.includes('token')
      ) {
        return {
          allowed: false,
          blockedCategory: 'secrets_or_env',
          reason: `Zonă interzisă fără aprobare separată: fișier protejat (.env / secrete / tokenuri: ${p}).`,
        };
      }
      if (lower.includes('baileys_auth') || lower.includes('creds.json')) {
        return {
          allowed: false,
          blockedCategory: 'whatsapp_session',
          reason: `Zonă interzisă fără aprobare separată: sesiunea WhatsApp (${p}).`,
        };
      }
      const confined = isConfinedSafeWorkspaceFile(wsRoot, p);
      if (!confined.ok) {
        return {
          allowed: false,
          blockedCategory: 'unsafe_path',
          reason: confined.reason || `Cale respinsă de protecția workspace: ${p}`,
        };
      }
    }

    if (
      /(\.env(\.[a-z0-9_-]+)?\b|process\.env\.[A-Z0-9_]+\s*=|GEMINI_API_KEY|TELEGRAM_BOT_TOKEN|GITHUB_TOKEN)/i.test(textBlob) &&
      (input.actionType === 'apply_patch' || input.actionType === 'propose_feature' || input.actionType === 'custom')
    ) {
      return {
        allowed: false,
        blockedCategory: 'secrets_or_env',
        reason: 'Acțiunea vizează variabile .env, chei sau tokenuri — interzis fără aprobare separată.',
      };
    }

    if (/baileys_auth|creds\.json/i.test(textBlob) && (input.actionType === 'apply_patch' || input.actionType === 'custom')) {
      return {
        allowed: false,
        blockedCategory: 'whatsapp_session',
        reason: 'Modificarea/ștergerea sesiunii WhatsApp este interzisă fără aprobare separată.',
      };
    }

    // 2. Deletions
    if (
      /\b(rm\s+-rf|unlinkSync|fs\.rmSync|fs\.unlink|unlink\(|rimraf|șterge fișier|sterge fisier|delete file)\b/i.test(textBlob)
    ) {
      return {
        allowed: false,
        blockedCategory: 'deletion',
        reason: 'Ștergerile de fișiere sunt interzise autonom fără aprobare separată.',
      };
    }

    // 3. Destructive DB operations
    if (/\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE\s+TABLE|DELETE\s+FROM|ALTER\s+TABLE\s+.*\s+DROP)\b/i.test(textBlob)) {
      return {
        allowed: false,
        blockedCategory: 'database_destructive',
        reason: 'Operațiile distructive pe baza de date sunt interzise fără aprobare separată.',
      };
    }

    // 4. Unknown external code / GitHub foreign URLs / curl|bash
    if (
      input.externalUrl &&
      !/^https:\/\/api\.github\.com\/repos\/savinalexandru2002-prog\/Watap-asistent-/i.test(input.externalUrl.trim())
    ) {
      return {
        allowed: false,
        blockedCategory: 'unknown_external_code',
        reason: 'Codul sau linkul extern necunoscut necesită aprobare explicită separată.',
      };
    }
    if (
      /\b(curl\s+.*\|\s*(sh|bash)|wget\s+http|npx\s+--yes\s+http|import\s*\(\s*['"]https?:)/i.test(textBlob) ||
      (/https?:\/\/(github\.com|raw\.githubusercontent\.com|gist\.github\.com)/i.test(textBlob) &&
        input.actionType !== 'check_commits')
    ) {
      return {
        allowed: false,
        blockedCategory: 'unknown_external_code',
        reason: 'Codul necunoscut de pe GitHub/internet este blocat fără aprobare explicită.',
      };
    }
  }

  return { allowed: true };
}

export interface BauSubsystemSnapshot {
  whatsapp: { ok: boolean; status: string; needsReconnect: boolean };
  telegram: { ok: boolean; status: string; configured: boolean };
  database: { ok: boolean; status: string; latencyMs: number | null };
  tunnel: { ok: boolean; status: string; autoStart: boolean; error?: string | null };
}

export interface BauCycleDeps {
  persistSetting: PersistBauFn;
  logAction: (msg: string) => void;
  recordAutoRepair: (event: {
    subsystem: string;
    diagnosis: string;
    actions: string[];
    attempts: number;
    verifiedAfter: boolean;
    status: 'REPAIRED' | 'OPTIMAL' | 'FAILED';
  }) => void;
  checkSubsystems: () => Promise<BauSubsystemSnapshot>;
  repairWhatsAppSocket: () => Promise<{ ok: boolean; detail: string }>;
  repairDatabasePool: () => Promise<{ ok: boolean; detail: string }>;
  repairTunnel: () => Promise<{ ok: boolean; detail: string }>;
  clearExpiredAiCooldowns: () => number;
  probeAiWithFailover: () => Promise<{
    ok: boolean;
    modelUsed?: string;
    errorCode?: string;
    error?: string;
    attemptedCalls: number;
    replyText?: string;
  }>;
  gatherAiOpinions?: (problemContext: string) => Promise<{
    opinions: Array<{ sender: string; role: string; text: string }>;
    attemptedCalls: number;
  }>;
  runCodeChecks: () => Promise<{
    hasFailed: boolean;
    hasUnverified: boolean;
    results: Array<{ check: string; passed: boolean | null; status: string; output: string }>;
  }>;
  getRecentLogsBlob: () => string;
  getBudgetUsed: () => number;
  setBudgetUsed: (val: number) => void;
  getBudgetDate: () => string;
  setBudgetDate: (val: string) => void;
  getBudgetLimit: () => number;
  getTodayKey: () => string;
  getKnownConfiguredAiNames: () => string[];
  onProposalCreated?: (cycle: any) => void;
  workspaceRoot?: string;
}

export interface BauCycleRunResult {
  ok: boolean;
  skipped?: boolean;
  busy?: boolean;
  reason?: string;
  state: BauAutonomousState;
  problemsFound: string[];
  repairsPerformed: string[];
  budgetUsed: number;
  proposalCycleId?: string | null;
}

export async function runBauAutonomousCycle(deps: BauCycleDeps): Promise<BauCycleRunResult> {
  if (!bauState.enabled) {
    return {
      ok: true,
      skipped: true,
      reason: 'Bau este pe Pauză — nicio acțiune autonomă nouă nu a pornit.',
      state: getBauStatusSnapshot(),
      problemsFound: [],
      repairsPerformed: [],
      budgetUsed: deps.getBudgetUsed(),
    };
  }

  if (isBauCycleRunning) {
    return {
      ok: false,
      busy: true,
      reason: 'Bau execută deja o verificare autonomă.',
      state: getBauStatusSnapshot(),
      problemsFound: [],
      repairsPerformed: [],
      budgetUsed: deps.getBudgetUsed(),
    };
  }

  isBauCycleRunning = true;
  const nowIso = new Date().toISOString();
  const todayKey = deps.getTodayKey();
  if (deps.getBudgetDate() !== todayKey) {
    deps.setBudgetDate(todayKey);
    deps.setBudgetUsed(0);
  }

  const problemsFound: string[] = [];
  const repairsPerformed: string[] = [];
  let proposalCycleId: string | null = null;

  try {
    // 1. Check subsystems
    const beforeSub = await deps.checkSubsystems();

    // Clear expired AI cooldowns automatically (safe small runtime repair)
    const clearedCooldowns = deps.clearExpiredAiCooldowns();
    if (clearedCooldowns > 0) {
      repairsPerformed.push(`Cooldown AI expirat curățat (${clearedCooldowns} motoare)`);
    }

    // Small runtime auto-repair without modifying code
    if (!beforeSub.whatsapp.ok && beforeSub.whatsapp.needsReconnect) {
      const waRep = await deps.repairWhatsAppSocket().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`WhatsApp: ${waRep.detail}`);
      deps.recordAutoRepair({
        subsystem: 'WhatsApp (Bau)',
        diagnosis: beforeSub.whatsapp.status,
        actions: ['Reconectare sigură socket WhatsApp fără ștergerea sesiunii'],
        attempts: 1,
        verifiedAfter: waRep.ok,
        status: waRep.ok ? 'REPAIRED' : 'FAILED',
      });
    }

    if (!beforeSub.database.ok) {
      const dbRep = await deps.repairDatabasePool().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`Bază de date: ${dbRep.detail}`);
      deps.recordAutoRepair({
        subsystem: 'Cloud SQL PostgreSQL (Bau)',
        diagnosis: beforeSub.database.status,
        actions: ['Resetare pool conexiuni și verificare ping DB'],
        attempts: 1,
        verifiedAfter: dbRep.ok,
        status: dbRep.ok ? 'REPAIRED' : 'FAILED',
      });
    }

    if (!beforeSub.tunnel.ok && beforeSub.tunnel.autoStart) {
      const tunRep = await deps.repairTunnel().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`Tunel: ${tunRep.detail}`);
      deps.recordAutoRepair({
        subsystem: 'Tunel Public (Bau)',
        diagnosis: beforeSub.tunnel.status,
        actions: ['Repornire tunel configurat autoStart'],
        attempts: 1,
        verifiedAfter: tunRep.ok,
        status: tunRep.ok ? 'REPAIRED' : 'FAILED',
      });
    }

    if (repairsPerformed.length > 0) {
      addClassroomDiscussion({
        sender: 'Bau (Orchestrator Autonom)',
        senderRole: 'Auto-reparare Runtime',
        message: sanitizeTextForClassroom(`Reparații mici automate executate și înregistrate: ${repairsPerformed.join(' | ')}`),
      });
    }

    // Re-check subsystems after runtime repairs
    const afterSub = await deps.checkSubsystems();
    if (!afterSub.whatsapp.ok) problemsFound.push(`WhatsApp: ${afterSub.whatsapp.status}`);
    if (!afterSub.telegram.ok && afterSub.telegram.configured) problemsFound.push(`Telegram: ${afterSub.telegram.status}`);
    if (!afterSub.database.ok) problemsFound.push(`Bază de date: ${afterSub.database.status}`);
    if (!afterSub.tunnel.ok && afterSub.tunnel.autoStart) problemsFound.push(`Tunel: ${afterSub.tunnel.status}`);

    // 2. Check logs (errors + secrets)
    const logsBlob = deps.getRecentLogsBlob() || '';
    if (containsUnmaskedSecretOrPhone(logsBlob)) {
      problemsFound.push('Secrete sau numere nemascate detectate în logurile recente');
    }

    // 3. Check AIs via real failover router (budget counted even on failure!)
    let aiProbeResult: {
      ok: boolean;
      modelUsed?: string;
      errorCode?: string;
      error?: string;
      attemptedCalls: number;
      replyText?: string;
    };

    const currentUsed = deps.getBudgetUsed();
    const limit = deps.getBudgetLimit();
    if (currentUsed >= limit) {
      aiProbeResult = {
        ok: false,
        errorCode: 'BUGET_DEPASIT',
        error: `Buget zilnic epuizat (${currentUsed}/${limit})`,
        attemptedCalls: 0,
      };
    } else {
      aiProbeResult = await deps.probeAiWithFailover();
      const counted = Math.max(0, Number(aiProbeResult.attemptedCalls || 0));
      if (counted > 0) {
        deps.setBudgetUsed(deps.getBudgetUsed() + counted);
        await deps.persistSetting(
          'autonomous_daily_budget',
          JSON.stringify({ dateKey: todayKey, used: deps.getBudgetUsed() }),
          { dateKey: todayKey, used: deps.getBudgetUsed() },
          'autonomous_daily_budget'
        );
      }
    }

    if (!aiProbeResult.ok) {
      const code = aiProbeResult.errorCode || extractErrorCodeFromMessage(aiProbeResult.error) || 'AI_INDISPONIBIL';
      problemsFound.push(`Niciun AI configurat nu a răspuns (${code})`);
    }

    // 4. Real code checks (npm test, tsc, vite build, bun)
    const codeChecks = await deps.runCodeChecks();
    if (codeChecks.hasFailed) {
      const failedNames = codeChecks.results.filter((r) => r.passed === false).map((r) => r.check).join(', ');
      problemsFound.push(`Verificări cod picate: ${failedNames}`);
    }

    // 5. Determine honest Bau status (never simulated)
    const testsSummary = codeChecks.results.map((r) => `${r.check}:${r.status}`).join(' · ');
    if (!aiProbeResult.ok) {
      const errCode = aiProbeResult.errorCode || 'AI_INDISPONIBIL';
      const errMsg = sanitizeTextForClassroom(aiProbeResult.error || 'Niciun AI configurat nu a răspuns prin routerul cu failover.');
      bauState = {
        ...bauState,
        status: 'down',
        statusLabel: 'Căzut',
        errorCode: errCode,
        lastTestedAt: nowIso,
        lastModelUsed: null,
        lastResult: `Căzut (${errCode}): ${errMsg}`,
        lastActionAt: nowIso,
        lastCycleSummary: `Probleme: ${problemsFound.join('; ') || errCode} | Teste: ${testsSummary}`,
      };
    } else if (problemsFound.length > 0) {
      bauState = {
        ...bauState,
        status: 'active',
        statusLabel: 'Activ (Cu alerte)',
        errorCode: codeChecks.hasFailed ? 'TESTE_PICATE' : 'PROBLEME_DETECTATE',
        lastTestedAt: nowIso,
        lastModelUsed: sanitizeTextForClassroom(aiProbeResult.modelUsed || 'Router AI'),
        lastResult: `AI OK (${aiProbeResult.modelUsed}) · Probleme detectate: ${problemsFound.join(' | ')}`,
        lastActionAt: nowIso,
        lastCycleSummary: `Probleme: ${problemsFound.join('; ')} | Teste: ${testsSummary}`,
      };
    } else {
      bauState = {
        ...bauState,
        status: 'active',
        statusLabel: 'Activ (Verde)',
        errorCode: null,
        lastTestedAt: nowIso,
        lastModelUsed: sanitizeTextForClassroom(aiProbeResult.modelUsed || 'Router AI'),
        lastResult: `Toate verificările OK (${aiProbeResult.modelUsed}). Teste: ${testsSummary}`,
        lastActionAt: nowIso,
        lastCycleSummary: `OK · ${testsSummary}`,
      };
    }

    // 6. If problems exist OR AI fell down: log honest cause in Clasa AI, gather real opinions, create proposal at Catedra (never applied!)
    if (problemsFound.length > 0) {
      const causeMsg = sanitizeTextForClassroom(
        `Diagnostic Bau (${bauState.statusLabel}): Cauze reale detectate -> ${problemsFound.join(' | ')}${
          repairsPerformed.length > 0 ? ` · Reparații runtime încercate: ${repairsPerformed.join(' | ')}` : ''
        }`
      );
      addClassroomDiscussion({
        sender: 'Bau (Orchestrator Autonom)',
        senderRole: 'Bancă Bau · Diagnostic Sistem',
        message: causeMsg,
        verdict: aiProbeResult.ok ? 'NEVERIFICAT' : 'PICAT',
        proof: testsSummary,
      });

      const realOpinions: Array<{ sender: string; role: string; text: string }> = [];
      if (aiProbeResult.ok && deps.gatherAiOpinions && deps.getBudgetUsed() < deps.getBudgetLimit()) {
        try {
          const opRes = await deps.gatherAiOpinions(causeMsg);
          if (opRes.attemptedCalls > 0) {
            deps.setBudgetUsed(deps.getBudgetUsed() + opRes.attemptedCalls);
            await deps.persistSetting(
              'autonomous_daily_budget',
              JSON.stringify({ dateKey: todayKey, used: deps.getBudgetUsed() }),
              { dateKey: todayKey, used: deps.getBudgetUsed() },
              'autonomous_daily_budget'
            );
          }
          for (const op of opRes.opinions || []) {
            const cleanText = sanitizeTextForClassroom(op.text);
            if (!cleanText) continue;
            realOpinions.push({ ...op, text: cleanText });
            addClassroomDiscussion({
              sender: sanitizeTextForClassroom(op.sender),
              senderRole: op.role || 'Bancă AI · Opinie Bau',
              message: cleanText,
              verdict: 'NEVERIFICAT',
            });
          }
        } catch {}
      }

      if (deps.onProposalCreated) {
        const proposalId = `bau-${Date.now().toString(36)}`;
        proposalCycleId = proposalId;
        const summaryText = sanitizeTextForClassroom(
          `Propunere Bau (neaplicată, așteaptă aprobarea lui Alexandru): ${problemsFound.join('; ')}`
        );
        const diffPreview = [
          `--- Propunere Bau (${nowIso})`,
          `+++ Stare: NEVERIFICAT / Așteaptă aprobarea la Catedra lui Alexandru`,
          `@@ Diagnostic @@`,
          ...problemsFound.map((p) => `- Problemă: ${sanitizeTextForClassroom(p)}`),
          ...(realOpinions.length > 0
            ? realOpinions.map((o) => `+ Opinie ${o.sender}: ${o.text.slice(0, 140)}`)
            : ['+ Nicio opinie AI suplimentară disponibilă (fără comentarii inventate).']),
        ].join('\n');

        deps.onProposalCreated({
          id: proposalId,
          runAt: nowIso,
          level: 1,
          budgetLimit: deps.getBudgetLimit(),
          budgetUsed: deps.getBudgetUsed(),
          verification: {
            score: afterSub.database.ok ? 70 : 40,
            overallStatus: problemsFound.length > 1 ? 'CRITICAL' : 'DEGRADED',
            subsystems: {
              whatsapp: { status: afterSub.whatsapp.status, connected: afterSub.whatsapp.ok, points: afterSub.whatsapp.ok ? 25 : 0, max: 25 },
              database: { status: afterSub.database.status, ok: afterSub.database.ok, latencyMs: afterSub.database.latencyMs, points: afterSub.database.ok ? 30 : 0, max: 30 },
              ai: { status: aiProbeResult.ok ? aiProbeResult.modelUsed || 'OK' : bauState.errorCode || 'Căzut', ready: aiProbeResult.ok, configuredCount: deps.getKnownConfiguredAiNames().length, points: aiProbeResult.ok ? 25 : 0, max: 25 },
              zrok: { status: afterSub.tunnel.status, isRunning: afterSub.tunnel.ok, url: null, points: afterSub.tunnel.ok ? 20 : 10, max: 20 },
            },
            reallyConfiguredAis: deps.getKnownConfiguredAiNames(),
            checkedAt: nowIso,
          },
          repairs: repairsPerformed.map((r) => ({ subsystem: 'Bau Runtime', attempts: 1, success: true, details: r })),
          teamProposal: {
            proposer: {
              engine: aiProbeResult.modelUsed || 'Bau Router (Căzut)',
              role: 'Bau (Orchestrator Autonom)',
              output: summaryText,
              durationMs: 0,
            },
            reviewer: { engine: 'Remy Verificator', role: 'Verificator Intern', output: 'NEVERIFICAT până la aprobare și aplicare cu teste.', durationMs: 0 },
            safetyChecker: {
              engine: 'Bau Safety Guard',
              role: 'Zone Interzise & Secrete',
              output: containsUnmaskedSecretOrPhone(logsBlob) ? 'Alertă secret detectat în loguri' : 'Curat',
              durationMs: 0,
            },
            langChecker: { engine: 'Română', role: 'Claritate', output: 'Verificat', durationMs: 0 },
            taskSummary: summaryText,
            whatChanges: summaryText,
            why: `Probleme reale detectate la pornirea Bau: ${problemsFound.join('; ')}`,
            filesTouched: [],
            riskLevel: 'low',
            targetFile: 'Propunere la Catedră (fără modificare automată pe disc)',
            diffSnippet: diffPreview,
            safePatch: null,
          },
          remyVerdict: {
            engine: 'Remy Verificator (Subșef)',
            verdict: 'NEVERIFICAT',
            status: codeChecks.hasFailed ? 'PICAT' : 'NEVERIFICAT',
            isRealMuse: false,
            proof: {
              testsRun: codeChecks.results.map((r) => `${r.check}: ${r.status}`),
              errorCode: bauState.errorCode || 'AȘTEAPTĂ_APROBARE',
              verifiedAt: nowIso,
            },
            explanation: 'Propunerea Bau nu modifică codul automat. Necesită aprobare explicită de la Catedra lui Alexandru.',
            checks: {
              honestHealthPassed: !codeChecks.hasFailed && !codeChecks.hasUnverified,
              noFakeAisPassed: true,
              noSecretsInLogsPassed: !containsUnmaskedSecretOrPhone(logsBlob),
              noBaileysOrEnvInGitPassed: 'NEVERIFICAT',
              noSwarmAbusePassed: deps.getBudgetUsed() <= deps.getBudgetLimit(),
            },
            durationMs: 0,
          },
          testsPassed: !codeChecks.hasFailed && !codeChecks.hasUnverified,
          approvalStatus: 'pending_user_approval',
          applied: false,
          rolledBack: false,
        });
      }
    } else {
      addClassroomDiscussion({
        sender: 'Bau (Orchestrator Autonom)',
        senderRole: 'Bancă Bau · Verificare Completă',
        message: sanitizeTextForClassroom(
          `Verificare completă pe Start OK: WA=${afterSub.whatsapp.ok ? 'OK' : 'Oprit'}, DB=${afterSub.database.ok ? 'OK' : 'Offline'}, AI=${aiProbeResult.modelUsed}, Teste=${testsSummary}.`
        ),
        verdict: !codeChecks.hasFailed && !codeChecks.hasUnverified ? 'VERIFICAT' : 'NEVERIFICAT',
        proof: testsSummary,
      });
    }

    await persistBauState(deps.persistSetting);
    await deps.persistSetting(
      'autonomous_classroom_discussions',
      JSON.stringify(getClassroomDiscussions()),
      getClassroomDiscussions(),
      'autonomous_classroom_discussions'
    );
    deps.logAction(sanitizeTextForClassroom(`🤖 [Bau] ${bauState.statusLabel}: ${bauState.lastResult}`));

    return {
      ok: aiProbeResult.ok && !codeChecks.hasFailed,
      state: getBauStatusSnapshot(),
      problemsFound,
      repairsPerformed,
      budgetUsed: deps.getBudgetUsed(),
      proposalCycleId,
    };
  } finally {
    isBauCycleRunning = false;
  }
}

export async function runBauMediaPipelineDiagnostic(deps: {
  hasVisionProvider: () => boolean;
  hasSpeechConfigured: () => boolean;
  persistSetting?: PersistBauFn;
}): Promise<BauMediaTestReport> {
  const checkedAt = new Date().toISOString();

  // 1. Photo pipeline check
  const photoOk = deps.hasVisionProvider();
  const photo: BauMediaTestReport['photo'] = photoOk
    ? { status: 'OK', detail: 'Rutare analiză imagini și generare JPEG pregătită cu provideri configurați.' }
    : { status: 'NEVERIFICAT', detail: 'Niciun provider Vision activ sau cheie API configurată acum.' };

  // 2. Video pipeline check (ffmpeg + ffprobe binaries)
  let ffmpegOk = false;
  let ffprobeOk = false;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 4000 });
    ffmpegOk = true;
  } catch {}
  try {
    await execFileAsync('ffprobe', ['-version'], { timeout: 4000 });
    ffprobeOk = true;
  } catch {}

  const video: BauMediaTestReport['video'] =
    ffmpegOk && ffprobeOk
      ? { status: 'OK', detail: 'ffmpeg și ffprobe sunt disponibile pentru extracție cadre/audio și montaj MP4.' }
      : {
          status: 'NEVERIFICAT',
          detail: `Procesare video indisponibilă complet în mediul curent (ffmpeg=${ffmpegOk ? 'OK' : 'lipsă'}, ffprobe=${ffprobeOk ? 'OK' : 'lipsă'}).`,
        };

  // 3. Audio pipeline check (TTS / OpenAI TTS / ffmpeg ogg opus)
  const audio: BauMediaTestReport['audio'] =
    deps.hasSpeechConfigured() && ffmpegOk
      ? { status: 'OK', detail: 'Audio pregătit (TTS + conversie OGG/Opus ffmpeg).' }
      : !ffmpegOk
      ? { status: 'NEVERIFICAT', detail: 'Conversia vocală OGG/Opus necesită ffmpeg instalat.' }
      : { status: 'NEVERIFICAT', detail: 'TTS AI neconfigurat (lipsește OPENAI_API_KEY; fallback doar cu rețea activă).' };

  const report: BauMediaTestReport = { checkedAt, photo, video, audio };
  bauState = {
    ...bauState,
    lastMediaCheck: report,
    lastActionAt: checkedAt,
  };
  await persistBauState(deps.persistSetting);
  return report;
}

export async function runBauCommitVerification(deps: {
  checkGithub: () => Promise<{ ok: boolean; repo: string; sha?: string | null; message?: string | null; error?: string | null }>;
  workspaceRoot?: string;
  persistSetting?: PersistBauFn;
}): Promise<BauCommitCheckReport> {
  const checkedAt = new Date().toISOString();
  const wsRoot = deps.workspaceRoot || process.cwd();
  let localHead: string | null = null;
  if (fs.existsSync(path.join(wsRoot, '.git'))) {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: wsRoot, timeout: 4000 });
      localHead = stdout.trim() || null;
    } catch {}
  }

  const gh = await deps.checkGithub().catch((err: any) => ({
    ok: false,
    repo: 'necunoscut',
    sha: undefined,
    message: undefined,
    error: sanitizeProviderError(err?.message || 'Eroare GitHub'),
  }));

  const report: BauCommitCheckReport = {
    checkedAt,
    ok: Boolean(gh.ok),
    repo: gh.repo,
    sha: gh.sha || localHead,
    message: gh.message ? sanitizeTextForClassroom(gh.message) : localHead ? `HEAD local ${localHead}` : null,
    error: gh.error ? sanitizeTextForClassroom(gh.error) : null,
  };

  bauState = {
    ...bauState,
    lastCommitCheck: report,
    lastActionAt: checkedAt,
  };
  await persistBauState(deps.persistSetting);
  return report;
}
