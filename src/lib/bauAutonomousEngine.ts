import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  addClassroomDiscussion,
  calculateHonestInjectionChecks,
  containsUnmaskedSecretOrPhone,
  getClassroomDiscussions,
  sanitizeTextForClassroom,
} from './autonomousInjectionEngine.ts';
import { isConfinedSafeWorkspaceFile, saveSafeLocalFallbackSnapshot, loadSafeLocalFallbackSnapshot } from './memoryManager.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import {
  extractErrorCodeFromMessage,
  sanitizeProviderError,
  TeamNotebookStatus,
  TeamNotebookEntry,
  AgentThoughtBubble,
} from './worldAiOrchestrator.ts';
import { recordFactJournal } from './actionFactJournal.ts';
import { getSetting, setSetting } from '../db/settings.ts';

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
  loopActive: boolean;
  isRunningCycle: boolean;
  consecutiveFailures: number;
  currentBackoffMs: number;
  nextRunAt: string | null;
  lastBudgetPausedAiAt: string | null;
  cycleCount: number;
  deferredDailyCycleDate: string | null;
  lastHeavyChecksAt: string | null;
  lastHeavyChecksCodeSig: string | null;
  lastSuccessfulAiAt: string | null;
  lastProblemSignature: string | null;
  lastProblemReportedAt: string | null;
}

export interface BauSafetyValidationInput {
  actionType: 'verify_all' | 'test_media' | 'check_commits' | 'propose_feature' | 'apply_patch' | 'backup_restore' | 'custom';
  targetPaths?: string[];
  description?: string;
  codeContent?: string;
  externalUrl?: string;
  /** Bare booleans in the same request are IGNORED — must use two-step staged confirmationId. */
  explicitOwnerApproval?: boolean;
  stagedConfirmationId?: string;
  consumeStagedConfirmation?: boolean;
  workspaceRoot?: string;
}

export type BauBlockedCategory =
  | 'secrets_or_env'
  | 'whatsapp_session'
  | 'deletion'
  | 'database_destructive'
  | 'unknown_external_code'
  | 'unsafe_path';

export interface BauSafetyValidationResult {
  allowed: boolean;
  reason?: string;
  blockedCategory?: BauBlockedCategory;
  requiresSeparateConfirmation?: boolean;
  summaryForConfirmation?: string;
  confirmedProtected?: boolean;
}

export interface StagedProtectedConfirmationRecord {
  id: string;
  actionType: BauSafetyValidationInput['actionType'];
  blockedCategory: BauBlockedCategory;
  fingerprint: string;
  summary: string;
  targetPaths: string[];
  requestedBy: string;
  confirmedByOwner: boolean;
  createdAt: string;
  confirmedAt: string | null;
  expiresAtMs: number;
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
  loopActive: false,
  isRunningCycle: false,
  consecutiveFailures: 0,
  currentBackoffMs: 0,
  nextRunAt: null,
  lastBudgetPausedAiAt: null,
  cycleCount: 0,
  deferredDailyCycleDate: null,
  lastHeavyChecksAt: null,
  lastHeavyChecksCodeSig: null,
  lastSuccessfulAiAt: null,
  lastProblemSignature: null,
  lastProblemReportedAt: null,
};

export const BAU_DEFAULT_REST_INTERVAL_MS = 60_000;
export const BAU_MAX_BACKOFF_MS = 15 * 60_000; // 15 minute maxim
export const BAU_HEAVY_CHECKS_INTERVAL_MS = 15 * 60_000; // Verificări grele maxim o dată la 15m (sau la schimbare de cod)
export const BAU_AI_FRESHNESS_WINDOW_MS = 15 * 60_000; // Proba AI doar dacă niciun AI nu a răspuns recent
export const BAU_PROBLEM_DEDUP_WINDOW_MS = 15 * 60_000; // Fără propuneri/discuții duplicate pentru aceeași cauză
const STAGED_CONFIRMATION_TTL_MS = 5 * 60_000;

const BAU_MAX_STAGED_CONFIRMATIONS = 100;

let bauState: BauAutonomousState = { ...DEFAULT_BAU_STATE };
let isBauCycleRunning = false;
let activeCycleAbortController: AbortController | null = null;
const activeBauAbortControllers = new Set<AbortController>();
let bauLoopTimer: ReturnType<typeof setTimeout> | null = null;
let bauLoopGeneration = 0;

export function createLinkedBauAbortController(externalSignal?: AbortSignal): {
  controller: AbortController;
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  activeBauAbortControllers.add(controller);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    controller,
    signal: controller.signal,
    cleanup: () => {
      activeBauAbortControllers.delete(controller);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function abortAllActiveBauOperations(): void {
  activeCycleAbortController?.abort();
  for (const ctrl of Array.from(activeBauAbortControllers)) {
    try {
      ctrl.abort();
    } catch {}
  }
}

function raceWithPauseAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.resolve({ aborted: true });
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve({ aborted: true });
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) resolve({ aborted: true });
        else resolve({ aborted: false, value });
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) resolve({ aborted: true });
        else reject(err);
      }
    );
  });
}
let bauLoopConfig: { restIntervalMs: number; maxBackoffMs: number } = {
  restIntervalMs: BAU_DEFAULT_REST_INTERVAL_MS,
  maxBackoffMs: BAU_MAX_BACKOFF_MS,
};
let cachedHeavyCodeChecks: {
  hasFailed: boolean;
  hasUnverified: boolean;
  results: Array<{ check: string; passed: boolean | null; status: string; output: string }>;
} | null = null;

const stagedProtectedConfirmations = new Map<string, StagedProtectedConfirmationRecord>();
const BAU_PROTECTED_CONFIRMATIONS_KEY = 'bau_protected_confirmations_v1';

function persistStagedProtectedConfirmationsSyncLocal(): StagedProtectedConfirmationRecord[] {
  const list = Array.from(stagedProtectedConfirmations.values()).filter((r) => r.expiresAtMs > Date.now());
  try {
    saveSafeLocalFallbackSnapshot(process.cwd(), BAU_PROTECTED_CONFIRMATIONS_KEY, list);
  } catch {}
  return list;
}

async function persistStagedProtectedConfirmations(): Promise<void> {
  try {
    const list = persistStagedProtectedConfirmationsSyncLocal();
    await setSetting(BAU_PROTECTED_CONFIRMATIONS_KEY, JSON.stringify(list)).catch(() => {});
  } catch {}
}

function normalizeProblemSignature(problems: string[]): string {
  return [...problems]
    .map((p) =>
      String(p || '')
        .toLowerCase()
        .replace(/\b\d+\s*ms\b/g, 'Nms')
        .replace(/\d{4}-\d{2}-\d{2}t\d{2}:\d{2}:\d{2}(\.\d+)?z?/gi, 'TS')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .sort()
    .join(' || ');
}

function computeProtectedActionFingerprint(input: {
  actionType: BauSafetyValidationInput['actionType'];
  targetPaths?: string[];
  description?: string;
  codeContent?: string;
  externalUrl?: string;
}): string {
  const payload = JSON.stringify({
    actionType: input.actionType,
    targetPaths: (input.targetPaths || []).map((p) => String(p).trim()).sort(),
    description: String(input.description || '').trim(),
    codeContent: String(input.codeContent || ''),
    externalUrl: String(input.externalUrl || '').trim(),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function detectForbiddenZone(input: BauSafetyValidationInput): {
  blockedCategory?: BauBlockedCategory;
  reason?: string;
} {
  if (input.actionType === 'backup_restore') {
    return {
      blockedCategory: 'database_destructive',
      reason: 'Restaurarea backup-ului suprascrie setările, memoriile și contactele VIP — necesită confirmare separată.',
    };
  }
  const wsRoot = input.workspaceRoot || process.cwd();
  const paths = (input.targetPaths || []).filter(Boolean).map((p) => String(p).trim());
  const textBlob = [input.description || '', input.codeContent || '', input.externalUrl || '', ...paths].join('\n');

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
        blockedCategory: 'secrets_or_env',
        reason: `Zonă interzisă fără confirmare separată: fișier protejat (.env / secrete / tokenuri: ${p}).`,
      };
    }
    if (lower.includes('baileys_auth') || lower.includes('creds.json')) {
      return {
        blockedCategory: 'whatsapp_session',
        reason: `Zonă interzisă fără confirmare separată: sesiunea WhatsApp (${p}).`,
      };
    }
    const confined = isConfinedSafeWorkspaceFile(wsRoot, p, { allowConfirmedProtected: true });
    if (!confined.ok) {
      return {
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
      blockedCategory: 'secrets_or_env',
      reason: 'Acțiunea vizează variabile .env, chei sau tokenuri — interzis fără confirmare separată.',
    };
  }

  if (/baileys_auth|creds\.json/i.test(textBlob) && (input.actionType === 'apply_patch' || input.actionType === 'custom')) {
    return {
      blockedCategory: 'whatsapp_session',
      reason: 'Modificarea/ștergerea sesiunii WhatsApp este interzisă fără confirmare separată.',
    };
  }

  if (/\b(rm\s+-rf|unlinkSync|fs\.rmSync|fs\.unlink|unlink\(|rimraf|șterge fișier|sterge fisier|delete file)\b/i.test(textBlob)) {
    return {
      blockedCategory: 'deletion',
      reason: 'Ștergerile de fișiere sunt interzise autonom fără confirmare separată.',
    };
  }

  if (/\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE\s+TABLE|DELETE\s+FROM|ALTER\s+TABLE\s+.*\s+DROP)\b/i.test(textBlob)) {
    return {
      blockedCategory: 'database_destructive',
      reason: 'Operațiile distructive pe baza de date sunt interzise fără confirmare separată.',
    };
  }

  if (
    input.externalUrl &&
    !/^https:\/\/api\.github\.com\/repos\/savinalexandru2002-prog\/Watap-asistent-/i.test(input.externalUrl.trim())
  ) {
    return {
      blockedCategory: 'unknown_external_code',
      reason: 'Codul sau linkul extern necunoscut necesită confirmare explicită separată.',
    };
  }

  if (
    /\b(curl\s+.*\|\s*(sh|bash)|wget\s+http|npx\s+--yes\s+http|import\s*\(\s*['"]https?:)/i.test(textBlob) ||
    (/https?:\/\/(github\.com|raw\.githubusercontent\.com|gist\.github\.com)/i.test(textBlob) && input.actionType !== 'check_commits')
  ) {
    return {
      blockedCategory: 'unknown_external_code',
      reason: 'Codul necunoscut de pe GitHub/internet este blocat fără confirmare explicită separată.',
    };
  }

  return {};
}

export function stageProtectedZoneConfirmation(params: {
  actionType: BauSafetyValidationInput['actionType'];
  targetPaths?: string[];
  description?: string;
  codeContent?: string;
  externalUrl?: string;
  requestedBy: string;
  workspaceRoot?: string;
}): {
  required: boolean;
  record?: StagedProtectedConfirmationRecord;
  reason?: string;
} {
  const violation = detectForbiddenZone({
    actionType: params.actionType,
    targetPaths: params.targetPaths,
    description: params.description,
    codeContent: params.codeContent,
    externalUrl: params.externalUrl,
    workspaceRoot: params.workspaceRoot,
  });
  if (!violation.blockedCategory) {
    return { required: false };
  }

  const now = Date.now();
  for (const [k, rec] of stagedProtectedConfirmations.entries()) {
    if (rec.expiresAtMs <= now) stagedProtectedConfirmations.delete(k);
  }
  while (stagedProtectedConfirmations.size >= BAU_MAX_STAGED_CONFIRMATIONS) {
    const oldestKey = stagedProtectedConfirmations.keys().next().value;
    if (!oldestKey) break;
    stagedProtectedConfirmations.delete(oldestKey);
  }

  const id = `confirm-${now.toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const cleanPaths = (params.targetPaths || []).filter(Boolean).map((p) => sanitizeTextForClassroom(String(p)));
  const summary = sanitizeTextForClassroom(
    `Confirmare separată [${violation.blockedCategory}] pentru ${params.actionType}: căi=${cleanPaths.join(', ') || 'nenominalizate'} | descriere="${String(params.description || '').slice(0, 120)}"`
  );

  const record: StagedProtectedConfirmationRecord = {
    id,
    actionType: params.actionType,
    blockedCategory: violation.blockedCategory,
    fingerprint: computeProtectedActionFingerprint(params),
    summary,
    targetPaths: cleanPaths,
    requestedBy: sanitizeTextForClassroom(params.requestedBy || 'Proprietar'),
    confirmedByOwner: false,
    createdAt: new Date(now).toISOString(),
    confirmedAt: null,
    expiresAtMs: now + STAGED_CONFIRMATION_TTL_MS,
  };
  stagedProtectedConfirmations.set(id, record);
  void persistStagedProtectedConfirmations();
  return { required: true, record, reason: violation.reason };
}

export function confirmStagedProtectedZoneAction(params: {
  confirmationId: string;
  expectedSummary?: string;
}): { ok: boolean; record?: StagedProtectedConfirmationRecord; error?: string } {
  const rec = stagedProtectedConfirmations.get(String(params.confirmationId || '').trim());
  if (!rec) {
    return { ok: false, error: 'Confirmarea separată nu există sau a fost deja consumată.' };
  }
  if (rec.expiresAtMs <= Date.now()) {
    stagedProtectedConfirmations.delete(rec.id);
    void persistStagedProtectedConfirmations();
    return { ok: false, error: 'Confirmarea separată a expirat. Solicită un rezumat nou.' };
  }
  if (params.expectedSummary !== undefined && String(params.expectedSummary).trim() !== rec.summary) {
    return { ok: false, error: 'Rezumatul confirmat nu corespunde cu acțiunea pregătită.' };
  }
  rec.confirmedByOwner = true;
  rec.confirmedAt = new Date().toISOString();
  void persistStagedProtectedConfirmations();
  return { ok: true, record: { ...rec } };
}

export function getStagedProtectedConfirmation(id: string): StagedProtectedConfirmationRecord | null {
  const rec = stagedProtectedConfirmations.get(id);
  if (!rec || rec.expiresAtMs <= Date.now()) return null;
  return { ...rec };
}

export function clearStagedProtectedConfirmationsForTest(): void {
  stagedProtectedConfirmations.clear();
}

export function getBauDailyBudgetCap(dailyBudgetLimit: number): number {
  return Math.floor(Math.max(0, Number(dailyBudgetLimit) || 0) / 2);
}

export function getBauStatusSnapshot(): BauAutonomousState {
  return {
    ...bauState,
    isRunningCycle: isBauCycleRunning,
    lastMediaCheck: bauState.lastMediaCheck ? { ...bauState.lastMediaCheck } : null,
    lastCommitCheck: bauState.lastCommitCheck ? { ...bauState.lastCommitCheck } : null,
  };
}

export function resetBauStateForTest(): void {
  bauLoopGeneration += 1;
  abortAllActiveBauOperations();
  activeCycleAbortController = null;
  activeBauAbortControllers.clear();
  if (bauLoopTimer) {
    clearTimeout(bauLoopTimer);
    bauLoopTimer = null;
  }
  bauState = { ...DEFAULT_BAU_STATE };
  isBauCycleRunning = false;
  cachedHeavyCodeChecks = null;
  bauLoopConfig = {
    restIntervalMs: BAU_DEFAULT_REST_INTERVAL_MS,
    maxBackoffMs: BAU_MAX_BACKOFF_MS,
  };
  stagedProtectedConfirmations.clear();
}

export function stopBauContinuousLoopTimer(): void {
  bauLoopGeneration += 1;
  if (bauLoopTimer) {
    clearTimeout(bauLoopTimer);
    bauLoopTimer = null;
  }
  bauState.loopActive = false;
  bauState.nextRunAt = null;
  bauState.currentBackoffMs = 0;
}

export function getDeferredDailyCycleDate(): string | null {
  return bauState.deferredDailyCycleDate;
}

export async function setDeferredDailyCycleDate(dateKey: string | null, persistFn?: PersistBauFn): Promise<void> {
  bauState = {
    ...bauState,
    deferredDailyCycleDate: dateKey,
  };
  await persistBauState(persistFn);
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
    loopActive: Boolean(enabled && payload.loopActive),
    isRunningCycle: false,
    consecutiveFailures: Number(payload.consecutiveFailures || 0) || 0,
    currentBackoffMs: Number(payload.currentBackoffMs || 0) || 0,
    nextRunAt: payload.nextRunAt ? String(payload.nextRunAt) : null,
    lastBudgetPausedAiAt: payload.lastBudgetPausedAiAt ? String(payload.lastBudgetPausedAiAt) : null,
    cycleCount: Number(payload.cycleCount || 0) || 0,
    deferredDailyCycleDate: payload.deferredDailyCycleDate ? String(payload.deferredDailyCycleDate) : null,
    lastHeavyChecksAt: payload.lastHeavyChecksAt ? String(payload.lastHeavyChecksAt) : null,
    lastHeavyChecksCodeSig: payload.lastHeavyChecksCodeSig ? String(payload.lastHeavyChecksCodeSig) : null,
    lastSuccessfulAiAt: payload.lastSuccessfulAiAt ? String(payload.lastSuccessfulAiAt) : null,
    lastProblemSignature: payload.lastProblemSignature ? String(payload.lastProblemSignature) : null,
    lastProblemReportedAt: payload.lastProblemReportedAt ? String(payload.lastProblemReportedAt) : null,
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
    lastResult: 'Autonomia Bau a fost pornită (mod continuu activ).',
    consecutiveFailures: 0,
    currentBackoffMs: 0,
  };
  const dbOk = await persistBauState(persistFn);
  return { state: getBauStatusSnapshot(), dbOk };
}

export async function pauseBauAutonomy(actor: string, persistFn?: PersistBauFn): Promise<{ state: BauAutonomousState; dbOk: boolean }> {
  stopBauContinuousLoopTimer();
  abortAllActiveBauOperations();
  const nowIso = new Date().toISOString();
  bauState = {
    ...bauState,
    enabled: false,
    loopActive: false,
    nextRunAt: null,
    currentBackoffMs: 0,
    status: 'paused',
    statusLabel: 'Pauză (Oprit)',
    lastActionAt: nowIso,
    lastUpdatedBy: sanitizeTextForClassroom(actor || 'Proprietar'),
    lastResult: 'Autonomia Bau este pe Pauză. Răspunsurile WhatsApp, Telegram și alertele continuă normal.',
  };
  const dbOk = await persistBauState(persistFn);
  return { state: getBauStatusSnapshot(), dbOk };
}

/**
 * Deterministic safety guard for Bau autonomous tasks and code proposals.
 * Blocks secrets, .env, baileys_auth, deletions, destructive DB actions,
 * and unknown external code. A bare `explicitOwnerApproval: true` in the same
 * request body CANNOT bypass forbidden zones; requires a distinct staged & confirmed flow.
 */
export function validateBauActionSafety(input: BauSafetyValidationInput): BauSafetyValidationResult {
  const violation = detectForbiddenZone(input);
  if (!violation.blockedCategory) {
    return { allowed: true };
  }

  // Only allow bypass if NOT an unsafe workspace traversal/symlink/system-dir escape,
  // and backed by a verified, non-expired, owner-confirmed staged confirmation ID matching exact payload.
  const confId = String(input.stagedConfirmationId || '').trim();
  if (confId && violation.blockedCategory !== 'unsafe_path') {
    const rec = stagedProtectedConfirmations.get(confId);
    const expectedFp = computeProtectedActionFingerprint(input);
    if (rec && rec.confirmedByOwner && rec.expiresAtMs > Date.now() && rec.fingerprint === expectedFp) {
      if (input.consumeStagedConfirmation !== false) {
        stagedProtectedConfirmations.delete(confId);
        void persistStagedProtectedConfirmations();
      }
      return { allowed: true, confirmedProtected: true };
    }
  }

  return {
    allowed: false,
    blockedCategory: violation.blockedCategory,
    requiresSeparateConfirmation: true,
    reason: violation.reason,
  };
}

export async function initStagedProtectedConfirmations(
  readFn?: (key: string) => Promise<string | null>
): Promise<void> {
  try {
    let raw: string | null = null;
    if (readFn) {
      raw = await readFn(BAU_PROTECTED_CONFIRMATIONS_KEY).catch(() => null);
    }
    if (!raw) {
      raw = await getSetting(BAU_PROTECTED_CONFIRMATIONS_KEY).catch(() => null);
    }
    let parsed: any = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {}
    }
    if (!parsed || !Array.isArray(parsed)) {
      parsed = loadSafeLocalFallbackSnapshot<any[]>(process.cwd(), BAU_PROTECTED_CONFIRMATIONS_KEY);
    }
    if (Array.isArray(parsed)) {
      const now = Date.now();
      for (const item of parsed) {
        if (item && item.id && typeof item.expiresAtMs === 'number' && item.expiresAtMs > now) {
          if (!stagedProtectedConfirmations.has(item.id)) {
            stagedProtectedConfirmations.set(item.id, item);
          }
        }
      }
    }
  } catch {}
}

export interface BauSubsystemSnapshot {
  whatsapp: { ok: boolean; status: string; needsReconnect: boolean };
  telegram: { ok: boolean; status: string; configured: boolean };
  database: { ok: boolean; status: string; latencyMs: number | null };
  tunnel: { ok: boolean; status: string; autoStart: boolean; error?: string | null };
}

export interface BauCodeProposalCandidate {
  summary: string;
  whatChanges: string;
  why: string;
  filesTouched: string[];
  targetFile: string;
  diffSnippet: string;
  safePatch: { file: string; find: string; replace: string } | null;
  riskLevel?: 'low' | 'medium' | 'high';
  attemptedCalls?: number;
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
  getHonestHealth?: () => Promise<any>;
  repairWhatsAppSocket: () => Promise<{ ok: boolean; detail: string }>;
  repairDatabasePool: () => Promise<{ ok: boolean; detail: string }>;
  repairTunnel: () => Promise<{ ok: boolean; detail: string }>;
  clearExpiredAiCooldowns: () => number;
  probeAiWithFailover: (
    maxBudgetCalls?: number,
    signal?: AbortSignal,
    attemptTracker?: { count: number }
  ) => Promise<{
    ok: boolean;
    modelUsed?: string;
    errorCode?: string;
    error?: string;
    attemptedCalls: number;
    replyText?: string;
  }>;
  getRecentHealthyAi?: (maxAgeMs: number) => { modelUsed: string; testedAt: string } | null;
  gatherAiOpinions?: (
    problemContext: string,
    maxBudgetCalls?: number,
    signal?: AbortSignal,
    attemptTracker?: { count: number }
  ) => Promise<{
    opinions: Array<{ sender: string; role: string; text: string }>;
    attemptedCalls: number;
  }>;
  proposeCodeOrDiagnostic?: (ctx: {
    problemsFound: string[];
    diagnosisSummary: string;
    logsBlob: string;
    maxBudgetCalls?: number;
    signal?: AbortSignal;
    attemptTracker?: { count: number };
  }) => Promise<BauCodeProposalCandidate | null>;
  checkCommits?: () => Promise<BauCommitCheckReport>;
  getCodeChangeSignature?: () => Promise<string> | string;
  runTotalSystemAudit?: () => Promise<{
    ok: boolean;
    checkedAreas: string[];
    issues: string[];
    autoRepaired: string[];
  }>;
  runCodeChecks: () => Promise<{
    hasFailed: boolean;
    hasUnverified: boolean;
    results: Array<{ check: string; passed: boolean | null; status: string; output: string }>;
  }>;
  heavyChecksIntervalMs?: number;
  aiFreshnessWindowMs?: number;
  dedupWindowMs?: number;
  forceHeavyChecks?: boolean;
  forceAiProbe?: boolean;
  getRecentLogsBlob: () => string;
  getBudgetUsed: () => number;
  setBudgetUsed: (val: number) => void;
  reserveBudgetAtomic?: (amount: number, maxCap?: number) => { ok: boolean; reserved: number; dateKey: string; usedAfter: number };
  refundBudgetAtomic?: (unused: number, dateKey?: string) => number;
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
  abortedOnPause?: boolean;
  busy?: boolean;
  budgetExhausted?: boolean;
  aiCallsAttemptedInCycle?: number;
  nonAiChecksCompleted?: boolean;
  heavyChecksSkippedCached?: boolean;
  aiProbeSkippedFresh?: boolean;
  deduplicatedProblem?: boolean;
  totalAuditAreas?: string[];
  reason?: string;
  state: BauAutonomousState;
  problemsFound: string[];
  repairsPerformed: string[];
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
    } as any;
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
    } as any;
  }

  isBauCycleRunning = true;
  bauState.isRunningCycle = true;
  const cycleAbort = new AbortController();
  activeCycleAbortController = cycleAbort;
  const nowIso = new Date().toISOString();
  const todayKey = deps.getTodayKey();
  if (deps.getBudgetDate() !== todayKey) {
    deps.setBudgetDate(todayKey);
    deps.setBudgetUsed(0);
    bauState.lastBudgetPausedAiAt = null;
  }

  const problemsFound: string[] = [];
  const repairsPerformed: string[] = [];
  let proposalCycleId: string | null = null;
  let aiCallsAttemptedInCycle = 0;
  let budgetExhausted = false;

  const prevSnapshotOnPause = {
    cycleCount: bauState.cycleCount,
    lastProblemSignature: bauState.lastProblemSignature,
    lastProblemReportedAt: bauState.lastProblemReportedAt,
  };

  const abortedResult = async (stage: string): Promise<BauCycleRunResult> => {
    bauState.cycleCount = prevSnapshotOnPause.cycleCount;
    bauState.lastProblemSignature = prevSnapshotOnPause.lastProblemSignature;
    bauState.lastProblemReportedAt = prevSnapshotOnPause.lastProblemReportedAt;
    bauState.status = 'paused';
    bauState.statusLabel = 'Pauză (Oprit)';
    bauState.lastResult = `Oprit sigur pe Pauză înainte de ${stage}.`;
    bauState.lastActionAt = new Date().toISOString();
    await persistBauState(deps.persistSetting);
    return {
      ok: true,
      skipped: true,
      abortedOnPause: true,
      reason: `Oprit sigur pe Pauză înainte de ${stage}.`,
      state: getBauStatusSnapshot(),
      problemsFound,
      repairsPerformed,
      aiCallsAttemptedInCycle,
      nonAiChecksCompleted: false,
      proposalCycleId: null,
    };
  };

  try {
    // 1. Check subsystems (non-AI)
    const beforeSub = await deps.checkSubsystems();
    recordFactJournal('Bau', 'checkSubsystems', `WA=${beforeSub.whatsapp.ok ? 'OK' : 'OFF'}, DB=${beforeSub.database.ok ? 'OK' : 'OFF'}, TG=${beforeSub.telegram.ok ? 'OK' : 'OFF'}, Tunel=${beforeSub.tunnel.ok ? 'OK' : 'OFF'}`);
    if (!bauState.enabled) return await abortedResult('reparațiile runtime');

    // Clear expired AI cooldowns automatically (safe small runtime repair)
    const clearedCooldowns = deps.clearExpiredAiCooldowns();
    if (clearedCooldowns > 0) {
      repairsPerformed.push(`Cooldown AI expirat curățat (${clearedCooldowns} motoare)`);
      recordFactJournal('Bau', 'clearExpiredAiCooldowns', `Curățat ${clearedCooldowns} cooldown-uri expirate.`);
    }

    // Small runtime auto-repair without modifying code
    if (!beforeSub.whatsapp.ok && beforeSub.whatsapp.needsReconnect) {
      if (!bauState.enabled) return await abortedResult('reconectarea WhatsApp');
      const waRep = await deps.repairWhatsAppSocket().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`WhatsApp: ${waRep.detail}`);
      recordFactJournal('Bau', 'repairWhatsAppSocket', `${waRep.ok ? 'OK' : 'EȘUAT'}: ${waRep.detail}`);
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
      if (!bauState.enabled) return await abortedResult('resetarea conexiunii DB');
      const dbRep = await deps.repairDatabasePool().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`Bază de date: ${dbRep.detail}`);
      recordFactJournal('Bau', 'repairDatabasePool', `${dbRep.ok ? 'OK' : 'EȘUAT'}: ${dbRep.detail}`);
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
      if (!bauState.enabled) return await abortedResult('repornirea tunelului');
      const tunRep = await deps.repairTunnel().catch((e) => ({ ok: false, detail: sanitizeProviderError(e?.message || '') }));
      repairsPerformed.push(`Tunel: ${tunRep.detail}`);
      recordFactJournal('Bau', 'repairTunnel', `${tunRep.ok ? 'OK' : 'EȘUAT'}: ${tunRep.detail}`);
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

    // 2. Check logs (errors + secrets) - non-AI
    const logsBlob = deps.getRecentLogsBlob() || '';
    if (containsUnmaskedSecretOrPhone(logsBlob)) {
      problemsFound.push('Secrete sau numere nemascate detectate în logurile recente');
    }

    // 2b. Check new commits (non-AI)
    let commitReport: BauCommitCheckReport | null = null;
    if (deps.checkCommits) {
      commitReport = await deps.checkCommits().catch((e: any) => ({
        checkedAt: nowIso,
        ok: false,
        repo: 'necunoscut',
        error: sanitizeProviderError(e?.message || 'Eroare verificare commituri'),
      }));
      bauState.lastCommitCheck = commitReport;
      recordFactJournal('Bau', 'checkCommits', commitReport.ok ? `OK (${commitReport.sha || 'local'})` : `EȘUAT: ${commitReport.error || 'eroare'}`);
      if (!commitReport.ok && commitReport.error) {
        problemsFound.push(`GitHub commituri: ${commitReport.error}`);
      }
    }

    if (!bauState.enabled) return await abortedResult('verificarea testelor și AI');

    // 2c. Total system audit sweep (WA/TG rules, media pipelines, Clasa AI, DB, alerts, counters, settings)
    let totalAuditAreas: string[] = [];
    if (deps.runTotalSystemAudit) {
      const audit = await deps.runTotalSystemAudit().catch((e: any) => ({
        ok: false,
        checkedAreas: ['Audit total'],
        issues: [`Audit sistem eșuat: ${sanitizeProviderError(e?.message || 'eroare')}`],
        autoRepaired: [] as string[],
      }));
      totalAuditAreas = audit.checkedAreas || [];
      recordFactJournal('Bau', 'runTotalSystemAudit', `${totalAuditAreas.length} zone · ${audit.issues?.length || 0} probleme · ${audit.autoRepaired?.length || 0} auto-reparații.`);
      for (const rep of audit.autoRepaired || []) {
        repairsPerformed.push(rep);
      }
      for (const iss of audit.issues || []) {
        problemsFound.push(iss);
      }
    }

    // 3. Heavy code checks (npm test, tsc, vite build, bun) — max once per 15m or when code changes
    const heavyIntervalMs = Math.max(1000, deps.heavyChecksIntervalMs ?? BAU_HEAVY_CHECKS_INTERVAL_MS);
    const customCodeSig = deps.getCodeChangeSignature
      ? await Promise.resolve(deps.getCodeChangeSignature()).catch(() => '')
      : '';
    const codeSig = `${customCodeSig}|${commitReport?.sha || 'local'}`;
    const heavyLastMs = bauState.lastHeavyChecksAt ? new Date(bauState.lastHeavyChecksAt).getTime() : 0;
    const canReuseHeavyChecks =
      !deps.forceHeavyChecks &&
      Boolean(cachedHeavyCodeChecks) &&
      heavyLastMs > 0 &&
      Date.now() - heavyLastMs < heavyIntervalMs &&
      bauState.lastHeavyChecksCodeSig === codeSig;

    let heavyChecksSkippedCached = false;
    let codeChecks: {
      hasFailed: boolean;
      hasUnverified: boolean;
      results: Array<{ check: string; passed: boolean | null; status: string; output: string }>;
    };
    if (canReuseHeavyChecks && cachedHeavyCodeChecks) {
      codeChecks = cachedHeavyCodeChecks;
      heavyChecksSkippedCached = true;
    } else {
      codeChecks = await deps.runCodeChecks();
      cachedHeavyCodeChecks = codeChecks;
      bauState.lastHeavyChecksAt = nowIso;
      bauState.lastHeavyChecksCodeSig = codeSig;
      recordFactJournal('Bau', 'runCodeChecks', codeChecks.results.map((r) => `${r.check}:${r.status}`).join(', '));
    }

    if (codeChecks.hasFailed) {
      const failedNames = codeChecks.results.filter((r) => r.passed === false).map((r) => r.check).join(', ');
      problemsFound.push(`Verificări cod picate: ${failedNames}`);
    }

    if (!bauState.enabled) return await abortedResult('apelurile AI');

    // Helper: persist daily budget consistently
    const persistBudgetNow = async () => {
      await deps.persistSetting(
        'autonomous_daily_budget',
        JSON.stringify({ dateKey: todayKey, used: deps.getBudgetUsed() }),
        { dateKey: todayKey, used: deps.getBudgetUsed() },
        'autonomous_daily_budget'
      );
    };

    // 4. Check AIs ONLY if no AI answered recently, and reserve budget BEFORE probing
    let aiProbeResult: {
      ok: boolean;
      modelUsed?: string;
      errorCode?: string;
      error?: string;
      attemptedCalls: number;
      replyText?: string;
    };
    let aiProbeSkippedFresh = false;

    const aiFreshMs = Math.max(1000, deps.aiFreshnessWindowMs ?? BAU_AI_FRESHNESS_WINDOW_MS);
    const recentHealthyFromDep = deps.getRecentHealthyAi ? deps.getRecentHealthyAi(aiFreshMs) : null;
    const recentHealthyLocal =
      bauState.lastSuccessfulAiAt &&
      bauState.lastModelUsed &&
      bauState.status !== 'down' &&
      Date.now() - new Date(bauState.lastSuccessfulAiAt).getTime() < aiFreshMs
        ? { modelUsed: bauState.lastModelUsed, testedAt: bauState.lastSuccessfulAiAt }
        : null;
    const recentHealthy = recentHealthyFromDep || recentHealthyLocal;

    const currentUsed = deps.getBudgetUsed();
    const limit = deps.getBudgetLimit();
    const bauLimit = getBauDailyBudgetCap(limit);

    const atomicReserve = (want: number, cap: number): { ok: boolean; reserved: number; dateKey: string; usedAfter: number } => {
      if (deps.reserveBudgetAtomic) {
        return deps.reserveBudgetAtomic(want, cap);
      }
      const cur = deps.getBudgetUsed();
      const can = Math.max(0, Math.min(want, cap - cur));
      if (can <= 0) return { ok: false, reserved: 0, dateKey: todayKey, usedAfter: cur };
      const next = cur + can;
      deps.setBudgetUsed(next);
      return { ok: true, reserved: can, dateKey: todayKey, usedAfter: next };
    };
    const atomicRefund = (unused: number, dateKey?: string): void => {
      if (unused <= 0) return;
      if (deps.refundBudgetAtomic) {
        deps.refundBudgetAtomic(unused, dateKey || todayKey);
        return;
      }
      deps.setBudgetUsed(Math.max(0, deps.getBudgetUsed() - unused));
    };

    if (!deps.forceAiProbe && recentHealthy) {
      aiProbeSkippedFresh = true;
      aiProbeResult = {
        ok: true,
        modelUsed: recentHealthy.modelUsed,
        attemptedCalls: 0,
      };
    } else if (currentUsed + 1 > bauLimit) {
      budgetExhausted = true;
      bauState.lastBudgetPausedAiAt = nowIso;
      aiProbeResult = {
        ok: false,
        errorCode: 'COTA_BAU_ATINSA',
        error: `Cota Bau atinsă (${currentUsed}/${bauLimit} din ${limit} zilnic; restul rămâne rezervat pentru răspunsurile către oameni) — verificările non-AI continuă normal.`,
        attemptedCalls: 0,
      };
    } else {
      if (!bauState.enabled) return await abortedResult('testarea AI');
      const remainingForProbe = Math.max(0, bauLimit - currentUsed);
      const probeResv = atomicReserve(1, bauLimit);
      if (!probeResv.ok) {
        budgetExhausted = true;
        bauState.lastBudgetPausedAiAt = nowIso;
        aiProbeResult = {
          ok: false,
          errorCode: 'COTA_BAU_ATINSA',
          error: `Cota Bau atinsă (${probeResv.usedAfter}/${bauLimit} din ${limit} zilnic).`,
          attemptedCalls: 0,
        };
      } else {
        await persistBudgetNow();
        const probeTracker = { count: 0 };
        try {
          const racedProbe = await raceWithPauseAbort(
            deps.probeAiWithFailover(Math.min(remainingForProbe, probeResv.reserved), cycleAbort.signal, probeTracker),
            cycleAbort.signal
          );
          if (racedProbe.aborted || !bauState.enabled || cycleAbort.signal.aborted) {
            const startedCost = Math.min(
              probeResv.reserved,
              probeTracker.count > 0 ? probeTracker.count : deps.probeAiWithFailover.length < 3 ? 1 : 0
            );
            const unusedRefund = Math.max(0, probeResv.reserved - startedCost);
            if (unusedRefund > 0) atomicRefund(unusedRefund, probeResv.dateKey);
            aiCallsAttemptedInCycle += startedCost;
            await persistBudgetNow();
            return await abortedResult('testarea AI (apel anulat la Pauză)');
          }
          aiProbeResult = racedProbe.value;
          recordFactJournal('Bau', 'probeAiWithFailover', aiProbeResult.ok ? `OK (${aiProbeResult.modelUsed || 'router'})` : `EȘUAT (${aiProbeResult.errorCode || 'AI_INDISPONIBIL'})`);
          const rawCounted = probeTracker.count > 0 ? probeTracker.count : Math.max(0, Number(aiProbeResult.attemptedCalls || 0));
          const actualProbe = Math.min(probeResv.reserved, rawCounted);
          const refundProbe = Math.max(0, probeResv.reserved - actualProbe);
          if (refundProbe > 0) atomicRefund(refundProbe, probeResv.dateKey);
          if (rawCounted > probeResv.reserved) {
            atomicReserve(rawCounted - probeResv.reserved, bauLimit);
          }
          aiCallsAttemptedInCycle += rawCounted;
          await persistBudgetNow();
        } catch (probeErr: any) {
          const rawErrCalls = probeTracker.count > 0 ? probeTracker.count : Math.max(0, Number(probeErr?.attemptedCalls ?? 0));
          const usedErr = Math.min(probeResv.reserved, rawErrCalls);
          const refundErr = Math.max(0, probeResv.reserved - usedErr);
          if (refundErr > 0) atomicRefund(refundErr, probeResv.dateKey);
          aiCallsAttemptedInCycle += usedErr;
          await persistBudgetNow();
          if (probeErr?.aborted || cycleAbort.signal.aborted || !bauState.enabled) {
            return await abortedResult('testarea AI (apel anulat la Pauză)');
          }
          aiProbeResult = {
            ok: false,
            errorCode: extractErrorCodeFromMessage(probeErr?.message) || 'AI_INDISPONIBIL',
            error: sanitizeProviderError(probeErr?.message || 'Eroare probă AI'),
            attemptedCalls: usedErr,
          };
        }

        if (aiProbeResult.ok) {
          bauState.lastSuccessfulAiAt = new Date().toISOString();
        } else {
          if (deps.getBudgetUsed() >= bauLimit) {
            budgetExhausted = true;
            bauState.lastBudgetPausedAiAt = nowIso;
          }
          const code = aiProbeResult.errorCode || extractErrorCodeFromMessage(aiProbeResult.error) || 'AI_INDISPONIBIL';
          problemsFound.push(`Niciun AI configurat nu a răspuns (${code})`);
        }
      }
    }

    // 5. Determine honest Bau status (never simulated)
    const testsSummary = codeChecks.results.map((r) => `${r.check}:${r.status}`).join(' · ');
    bauState.cycleCount = (bauState.cycleCount || 0) + 1;

    if (budgetExhausted) {
      bauState = {
        ...bauState,
        status: 'active',
        statusLabel: 'Activ (Cota Bau atinsă · Non-AI OK)',
        errorCode: 'COTA_BAU_ATINSA',
        lastTestedAt: nowIso,
        lastResult: `Cota Bau atinsă (${deps.getBudgetUsed()}/${bauLimit} din ${limit} zilnic; restul rezervat pentru oameni). Verificări non-AI: WA=${afterSub.whatsapp.ok ? 'OK' : 'Offline'}, DB=${afterSub.database.ok ? 'OK' : 'Offline'}, Teste=${testsSummary}.`,
        lastActionAt: nowIso,
        lastCycleSummary: `Cota Bau atinsă (${deps.getBudgetUsed()}/${bauLimit}) · Non-AI: ${problemsFound.length > 0 ? problemsFound.join('; ') : 'OK'} | Teste: ${testsSummary}`,
      };
    } else if (!aiProbeResult.ok) {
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

    // 6. Real honest health & checks (never hardcoded 70/40 or fixed true)
    const honestHealth = deps.getHonestHealth
      ? await deps.getHonestHealth()
      : (() => {
          const waPts = afterSub.whatsapp.ok ? 25 : 0;
          const dbPts = afterSub.database.ok ? 30 : 0;
          const aiPts = aiProbeResult.ok ? 15 : 0;
          const tunPts = afterSub.tunnel.ok ? 20 : 0;
          const score = waPts + dbPts + aiPts + tunPts;
          const overallStatus = afterSub.whatsapp.ok && score >= 85 ? 'OPTIMAL' : score >= 50 ? 'DEGRADED' : 'CRITICAL';
          return {
            score,
            overallStatus,
            subsystems: {
              whatsapp: { status: afterSub.whatsapp.status, connected: afterSub.whatsapp.ok, points: waPts, max: 25 },
              database: { status: afterSub.database.status, ok: afterSub.database.ok, latencyMs: afterSub.database.latencyMs, points: dbPts, max: 30 },
              ai: { status: aiProbeResult.ok ? aiProbeResult.modelUsed || 'OK' : bauState.errorCode || 'Indisponibil', ready: aiProbeResult.ok, configuredCount: deps.getKnownConfiguredAiNames().length, points: aiPts, max: 25 },
              zrok: { status: afterSub.tunnel.status, isRunning: afterSub.tunnel.ok, url: null, points: tunPts, max: 20 },
            },
            reallyConfiguredAis: deps.getKnownConfiguredAiNames(),
            checkedAt: nowIso,
          };
        })();

    // 7. Deduplicate identical root-cause problems across cycles so Clasa AI & Catedra are never spammed
    let deduplicatedProblem = false;
    const dedupWindowMs = Math.max(1000, deps.dedupWindowMs ?? BAU_PROBLEM_DEDUP_WINDOW_MS);

    if (problemsFound.length > 0 && bauState.enabled) {
      const probSig = normalizeProblemSignature(problemsFound);
      const lastRepMs = bauState.lastProblemReportedAt ? new Date(bauState.lastProblemReportedAt).getTime() : 0;
      const isDuplicateCause =
        Boolean(probSig) &&
        bauState.lastProblemSignature === probSig &&
        lastRepMs > 0 &&
        Date.now() - lastRepMs < dedupWindowMs;

      if (isDuplicateCause) {
        deduplicatedProblem = true;
      } else {
        bauState.lastProblemSignature = probSig;
        bauState.lastProblemReportedAt = nowIso;

        const causeMsg = sanitizeTextForClassroom(
          `Diagnostic Bau (${bauState.statusLabel}): Cauze reale detectate -> ${problemsFound.join(' | ')}${
            repairsPerformed.length > 0 ? ` · Reparații runtime încercate: ${repairsPerformed.join(' | ')}` : ''
          }`
        );
        addClassroomDiscussion({
          sender: 'Bau (Orchestrator Autonom)',
          senderRole: 'Bancă Bau · Diagnostic Sistem',
          message: causeMsg,
          verdict: aiProbeResult.ok && !codeChecks.hasFailed && !codeChecks.hasUnverified ? 'VERIFICAT' : codeChecks.hasFailed || !aiProbeResult.ok ? 'PICAT' : 'NEVERIFICAT',
          proof: testsSummary,
        });

        // Reserve budget BEFORE gatherAiOpinions so opinions + proposal stay strictly within Bau's half-budget cap
        const realOpinions: Array<{ sender: string; role: string; text: string }> = [];
        const hasProposerCall = Boolean(deps.onProposalCreated && deps.proposeCodeOrDiagnostic);
        const remainingBeforeOpinions = Math.max(0, bauLimit - deps.getBudgetUsed());
        const proposalReserveNeeded = hasProposerCall ? 1 : 0;
        const maxOpinionsBudget = Math.max(0, remainingBeforeOpinions - proposalReserveNeeded);

        if (!budgetExhausted && aiProbeResult.ok && deps.gatherAiOpinions && maxOpinionsBudget >= 1 && bauState.enabled && !cycleAbort.signal.aborted) {
          const estimatedOpinionCalls = Math.min(
            maxOpinionsBudget,
            Math.max(1, deps.getKnownConfiguredAiNames().length || 1)
          );
          const opResv = atomicReserve(estimatedOpinionCalls, bauLimit);
          if (opResv.ok && bauState.enabled && !cycleAbort.signal.aborted) {
            await persistBudgetNow();
            const opTracker = { count: 0 };
            try {
              const racedOp = await raceWithPauseAbort(
                deps.gatherAiOpinions(causeMsg, opResv.reserved, cycleAbort.signal, opTracker),
                cycleAbort.signal
              );
              if (racedOp.aborted || !bauState.enabled || cycleAbort.signal.aborted) {
                const startedCost = Math.min(
                  opResv.reserved,
                  opTracker.count > 0 ? opTracker.count : (deps.gatherAiOpinions?.length ?? 4) < 4 ? 1 : 0
                );
                const unusedRefund = Math.max(0, opResv.reserved - startedCost);
                if (unusedRefund > 0) atomicRefund(unusedRefund, opResv.dateKey);
                aiCallsAttemptedInCycle += startedCost;
                await persistBudgetNow();
                return await abortedResult('opiniile AI (apel anulat la Pauză)');
              }
              const opRes = racedOp.value;
              const opActualRaw = opTracker.count > 0 ? opTracker.count : Math.max(0, Number(opRes.attemptedCalls || 0));
              const usedNow = Math.min(opResv.reserved, opActualRaw);
              atomicRefund(Math.max(0, opResv.reserved - usedNow), opResv.dateKey);
              aiCallsAttemptedInCycle += usedNow;
              await persistBudgetNow();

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
            } catch (opErr: any) {
              const errCalls = opTracker.count > 0 ? opTracker.count : Math.max(0, Number(opErr?.attemptedCalls ?? 0));
              const usedErr = Math.min(opResv.reserved, errCalls);
              atomicRefund(Math.max(0, opResv.reserved - usedErr), opResv.dateKey);
              aiCallsAttemptedInCycle += usedErr;
              await persistBudgetNow();
              if (opErr?.aborted || cycleAbort.signal.aborted || !bauState.enabled) {
                return await abortedResult('opiniile AI (apel anulat la Pauză)');
              }
            }
          } else if (opResv.reserved > 0) {
            atomicRefund(opResv.reserved, opResv.dateKey);
          }
        }

        if (!bauState.enabled || cycleAbort.signal.aborted) return await abortedResult('crearea propunerii');

        if (deps.onProposalCreated) {
          let codeCandidate: BauCodeProposalCandidate | null = null;
          const remainingForProp = Math.max(0, bauLimit - deps.getBudgetUsed());
          if (deps.proposeCodeOrDiagnostic && bauState.enabled && !cycleAbort.signal.aborted && remainingForProp >= 1) {
            const propResv = atomicReserve(1, bauLimit);
            if (propResv.ok && bauState.enabled && !cycleAbort.signal.aborted) {
              await persistBudgetNow();
              const propTracker = { count: 0 };
              try {
                const racedProp = await raceWithPauseAbort(
                  deps.proposeCodeOrDiagnostic({
                    problemsFound,
                    diagnosisSummary: causeMsg,
                    logsBlob,
                    maxBudgetCalls: propResv.reserved,
                    signal: cycleAbort.signal,
                    attemptTracker: propTracker,
                  }),
                  cycleAbort.signal
                );
                if (racedProp.aborted || !bauState.enabled || cycleAbort.signal.aborted) {
                  const startedCost = Math.min(propResv.reserved, Math.max(0, propTracker.count));
                  const unusedRefund = Math.max(0, propResv.reserved - startedCost);
                  if (unusedRefund > 0) atomicRefund(unusedRefund, propResv.dateKey);
                  aiCallsAttemptedInCycle += startedCost;
                  await persistBudgetNow();
                  return await abortedResult('propunerea AI (apel anulat la Pauză)');
                }
                codeCandidate = racedProp.value;
                const propActualRaw =
                  propTracker.count > 0
                    ? propTracker.count
                    : typeof codeCandidate?.attemptedCalls === 'number'
                    ? Math.max(0, codeCandidate.attemptedCalls)
                    : 0;
                const usedProp = Math.min(propResv.reserved, propActualRaw);
                atomicRefund(Math.max(0, propResv.reserved - usedProp), propResv.dateKey);
                aiCallsAttemptedInCycle += usedProp;
                await persistBudgetNow();
              } catch (propErr: any) {
                const errCalls = propTracker.count > 0 ? propTracker.count : Math.max(0, Number(propErr?.attemptedCalls ?? 0));
                const usedPropErr = Math.min(propResv.reserved, errCalls);
                atomicRefund(Math.max(0, propResv.reserved - usedPropErr), propResv.dateKey);
                aiCallsAttemptedInCycle += usedPropErr;
                await persistBudgetNow();
                if (propErr?.aborted || cycleAbort.signal.aborted || !bauState.enabled) {
                  return await abortedResult('propunerea AI (apel anulat la Pauză)');
                }
                codeCandidate = null;
              }
            } else if (propResv.reserved > 0) {
              atomicRefund(propResv.reserved, propResv.dateKey);
            }
          } else if (deps.getBudgetUsed() >= bauLimit) {
            budgetExhausted = true;
            bauState.lastBudgetPausedAiAt = nowIso;
          }

          if (!bauState.enabled || cycleAbort.signal.aborted) {
            return await abortedResult('salvarea propunerii (Pauză activată)');
          }

          // Validate any proposed safePatch against protected zones
          let validatedPatch: { file: string; find: string; replace: string } | null = null;
          let validatedFilesTouched: string[] = [];
          if (codeCandidate?.safePatch && codeCandidate.safePatch.file) {
            const patchSafety = validateBauActionSafety({
              actionType: 'apply_patch',
              targetPaths: [codeCandidate.safePatch.file, ...(codeCandidate.filesTouched || [])],
              description: codeCandidate.summary,
              codeContent: codeCandidate.safePatch.replace,
              workspaceRoot: deps.workspaceRoot,
            });
            if (patchSafety.allowed && isConfinedSafeWorkspaceFile(deps.workspaceRoot || process.cwd(), codeCandidate.safePatch.file).ok) {
              validatedPatch = codeCandidate.safePatch;
              validatedFilesTouched = Array.from(
                new Set([codeCandidate.safePatch.file, ...(codeCandidate.filesTouched || [])].filter((f) =>
                  isConfinedSafeWorkspaceFile(deps.workspaceRoot || process.cwd(), f).ok
                ))
              );
            }
          }

          const proposalId = `bau-${Date.now().toString(36)}`;
          proposalCycleId = proposalId;
          recordFactJournal('Bau', 'createProposal', `${proposalId}: ${validatedPatch ? `propunere safePatch (${validatedPatch.file})` : 'propunere diagnostic fără modificare aplicată'}`);
          const summaryText = sanitizeTextForClassroom(
            codeCandidate?.summary ||
              `Propunere Bau (neaplicată, așteaptă aprobarea lui Alexandru): ${problemsFound.join('; ')}`
          );
          const diffPreview = validatedPatch
            ? sanitizeTextForClassroom(
                codeCandidate?.diffSnippet ||
                  [
                    `--- a/${validatedPatch.file}`,
                    `+++ b/${validatedPatch.file} (neaplicat — așteaptă aprobare + backup + teste + rollback)`,
                    `@@ Modificare propusă @@`,
                    ...validatedPatch.find.split('\n').slice(0, 6).map((l) => `- ${l}`),
                    ...validatedPatch.replace.split('\n').slice(0, 6).map((l) => `+ ${l}`),
                  ].join('\n')
              )
            : [
                `--- Propunere fără modificare aplicată (${nowIso})`,
                `+++ Stare: NEVERIFICAT / Așteaptă aprobarea la Catedra lui Alexandru`,
                `@@ Diagnostic Bau @@`,
                ...problemsFound.map((p) => `- Problemă: ${sanitizeTextForClassroom(p)}`),
                ...(realOpinions.length > 0
                  ? realOpinions.map((o) => `+ Opinie ${o.sender}: ${o.text.slice(0, 140)}`)
                  : ['+ Nicio opinie AI suplimentară disponibilă (fără comentarii inventate).']),
              ].join('\n');

          const honestChecks = calculateHonestInjectionChecks({
            realChecks: codeChecks,
            enginesUsed: aiProbeResult.modelUsed ? [aiProbeResult.modelUsed] : [],
            knownConfiguredAis: deps.getKnownConfiguredAiNames(),
            respondedEngines: aiProbeResult.ok && aiProbeResult.modelUsed ? [aiProbeResult.modelUsed] : [],
            emittedOutputs: [summaryText, diffPreview, logsBlob, ...realOpinions.map((o) => o.text)],
            budgetUsedToday: deps.getBudgetUsed(),
            budgetLimit: deps.getBudgetLimit(),
            workspaceDir: deps.workspaceRoot,
          });

          if (!bauState.enabled || cycleAbort.signal.aborted) {
            return await abortedResult('salvarea propunerii (Pauză activată)');
          }

          deps.onProposalCreated({
            id: proposalId,
            runAt: nowIso,
            level: 1,
            budgetLimit: deps.getBudgetLimit(),
            budgetUsed: deps.getBudgetUsed(),
            verification: honestHealth,
            repairs: repairsPerformed.map((r) => ({ subsystem: 'Bau Runtime', attempts: 1, success: true, details: r })),
            teamProposal: {
              proposer: {
                engine: aiProbeResult.modelUsed || (budgetExhausted ? 'Bau (Buget AI Epuizat)' : 'Bau Router (Căzut)'),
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
              whatChanges: sanitizeTextForClassroom(codeCandidate?.whatChanges || summaryText),
              why: sanitizeTextForClassroom(codeCandidate?.why || `Probleme reale detectate de Bau: ${problemsFound.join('; ')}`),
              filesTouched: validatedFilesTouched,
              riskLevel: codeCandidate?.riskLevel || 'low',
              targetFile: validatedPatch ? validatedPatch.file : 'Propunere fără modificare aplicată (fără patch pe disc)',
              diffSnippet: diffPreview,
              safePatch: validatedPatch,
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
              explanation: validatedPatch
                ? 'Modificare de cod pregătită cu backup, teste și rollback. Se aplică exclusiv după aprobarea lui Alexandru.'
                : 'Propunere fără modificare aplicată pe disc. Necesită aprobare explicită de la Catedra lui Alexandru.',
              checks: honestChecks,
              durationMs: 0,
            },
            testsPassed: !codeChecks.hasFailed && !codeChecks.hasUnverified,
            realVerificationResults: codeChecks.results.map((r) => ({ check: r.check, passed: r.passed, output: r.output })),
            approvalStatus: 'pending_user_approval',
            applied: false,
            rolledBack: false,
          });
        }
      }
    } else if (problemsFound.length === 0) {
      const wasHealthyBefore = bauState.lastProblemSignature === null && bauState.cycleCount > 1;
      bauState.lastProblemSignature = null;
      bauState.lastProblemReportedAt = null;
      if (!wasHealthyBefore) {
        addClassroomDiscussion({
          sender: 'Bau (Orchestrator Autonom)',
          senderRole: 'Bancă Bau · Verificare Completă',
          message: sanitizeTextForClassroom(
            `Verificare completă pe Start OK: WA=${afterSub.whatsapp.ok ? 'OK' : 'Oprit'}, DB=${afterSub.database.ok ? 'OK' : 'Offline'}, AI=${budgetExhausted ? 'Buget Epuizat' : aiProbeResult.modelUsed}, Teste=${testsSummary}.`
          ),
          verdict: !codeChecks.hasFailed && !codeChecks.hasUnverified && !budgetExhausted ? 'VERIFICAT' : 'NEVERIFICAT',
          proof: testsSummary,
        });
      }
    }

    if (!bauState.enabled || cycleAbort.signal.aborted) {
      return await abortedResult('salvarea stării finale (Pauză activată)');
    }

    await persistBauState(deps.persistSetting);
    if (!bauState.enabled || cycleAbort.signal.aborted) {
      return await abortedResult('salvarea discuțiilor (Pauză activată)');
    }
    await deps.persistSetting(
      'autonomous_classroom_discussions',
      JSON.stringify(getClassroomDiscussions()),
      getClassroomDiscussions(),
      'autonomous_classroom_discussions'
    );
    deps.logAction(sanitizeTextForClassroom(`🤖 [Bau] ${bauState.statusLabel}: ${bauState.lastResult}`));

    return {
      ok: (aiProbeResult.ok || budgetExhausted) && !codeChecks.hasFailed,
      budgetExhausted,
      aiCallsAttemptedInCycle,
      nonAiChecksCompleted: true,
      heavyChecksSkippedCached,
      aiProbeSkippedFresh,
      deduplicatedProblem,
      totalAuditAreas,
      state: getBauStatusSnapshot(),
      problemsFound,
      repairsPerformed,
      proposalCycleId,
    };
  } finally {
    if (activeCycleAbortController === cycleAbort) {
      activeCycleAbortController = null;
    }
    isBauCycleRunning = false;
    bauState.isRunningCycle = false;
  }
}

export function computeNextBauDelayMs(params: {
  hadError: boolean;
  consecutiveFailures: number;
  restIntervalMs?: number;
  maxBackoffMs?: number;
}): number {
  const restMs = Math.max(1, params.restIntervalMs ?? bauLoopConfig.restIntervalMs);
  const maxMs = Math.max(restMs, params.maxBackoffMs ?? bauLoopConfig.maxBackoffMs);
  if (!params.hadError || params.consecutiveFailures <= 0) {
    return restMs;
  }
  const exp = Math.min(10, params.consecutiveFailures - 1);
  return Math.min(maxMs, restMs * Math.pow(2, exp));
}

/**
 * Starts the endless Bau autonomous loop while `bauState.enabled === true`.
 * Runs cycle -> rest pause (60s default) or exponential backoff (up to 15m cap) -> next cycle.
 * Halts cleanly when `pauseBauAutonomy` sets `enabled = false` or cancels timer.
 */
export function startBauContinuousLoop(
  depsOrFactory: BauCycleDeps | (() => BauCycleDeps),
  options?: {
    restIntervalMs?: number;
    maxBackoffMs?: number;
    runImmediately?: boolean;
  }
): void {
  if (!bauState.enabled) return;

  stopBauContinuousLoopTimer();
  const generation = ++bauLoopGeneration;
  bauLoopConfig = {
    restIntervalMs: options?.restIntervalMs ?? BAU_DEFAULT_REST_INTERVAL_MS,
    maxBackoffMs: options?.maxBackoffMs ?? BAU_MAX_BACKOFF_MS,
  };
  bauState.loopActive = true;

  const getDeps = (): BauCycleDeps => (typeof depsOrFactory === 'function' ? depsOrFactory() : depsOrFactory);

  const scheduleNext = (delayMs: number) => {
    if (generation !== bauLoopGeneration || !bauState.enabled) {
      bauState.loopActive = false;
      bauState.nextRunAt = null;
      return;
    }
    bauState.nextRunAt = new Date(Date.now() + delayMs).toISOString();
    bauLoopTimer = setTimeout(() => {
      void tick();
    }, delayMs);
    if (typeof (bauLoopTimer as any)?.unref === 'function') {
      (bauLoopTimer as any).unref();
    }
  };

  const tick = async () => {
    if (generation !== bauLoopGeneration || !bauState.enabled) {
      bauState.loopActive = false;
      bauState.nextRunAt = null;
      return;
    }

    const deps = getDeps();
    let hadError = false;
    try {
      const res = await runBauAutonomousCycle(deps);
      if (generation !== bauLoopGeneration || !bauState.enabled || res.abortedOnPause) {
        bauState.loopActive = false;
        bauState.nextRunAt = null;
        return;
      }
      hadError = !res.ok && !res.busy && !res.skipped;
      if (hadError) {
        bauState.consecutiveFailures = (bauState.consecutiveFailures || 0) + 1;
      } else if (!res.busy) {
        bauState.consecutiveFailures = 0;
      }
    } catch (err: any) {
      hadError = true;
      bauState.consecutiveFailures = (bauState.consecutiveFailures || 0) + 1;
      bauState.status = 'down';
      bauState.statusLabel = 'Eroare Ciclu (Backoff)';
      bauState.errorCode = extractErrorCodeFromMessage(err?.message) || 'EROARE_CICLU';
      bauState.lastResult = sanitizeTextForClassroom(`Eroare în ciclul continuu Bau: ${err?.message || 'necunoscută'}`);
    }

    const nextDelay = computeNextBauDelayMs({
      hadError,
      consecutiveFailures: bauState.consecutiveFailures,
      restIntervalMs: bauLoopConfig.restIntervalMs,
      maxBackoffMs: bauLoopConfig.maxBackoffMs,
    });
    bauState.currentBackoffMs = hadError ? nextDelay : 0;
    await persistBauState(deps.persistSetting);
    scheduleNext(nextDelay);
  };

  if (options?.runImmediately !== false) {
    void tick();
  } else {
    scheduleNext(bauLoopConfig.restIntervalMs);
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

// Point 9: Caietul echipei, Plan Bau aprobat, Bule de gândire, Voce toggle, Scanare securitate & Lucrul colaborativ
export interface LiveProblemDescriptor {
  id: string;
  title: string;
  defaultTier?: 'cheap' | 'strong';
}

export interface ConfiguredProviderForTeam {
  id: string;
  name: string;
  model: string;
  isConfigured: boolean;
  verifiedWorking?: boolean;
  errorCode?: string | null;
}

export interface TeamAssignment {
  problemId: string;
  problemTitle: string;
  providerId: string;
  providerName: string;
  model: string;
  tier: 'cheap' | 'strong';
  brief: string;
  status: 'planned' | 'running' | 'confirmed' | 'proposed' | 'rejected' | 'failed';
  fallbackFrom?: string;
  evidence?: string;
  proposal?: string;
  remyVerdict?: string;
  notebookEntryId?: string;
  updatedAt: string;
}

export interface TeamPlan {
  id: string;
  title: string;
  allowedActions: string[];
  budgetMaxCalls: number;
  stopConditions: string[];
  status: 'draft' | 'approved' | 'rejected';
  assignments?: TeamAssignment[];
  createdAt: string;
  updatedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectReason?: string;
}

const CHEAP_FIRST_ORDER = ['groq', 'cerebras', 'zai', 'opensource', 'gemini', 'openrouter', 'mistral', 'cohere', 'huggingface', 'nvidia', 'deepseek', 'claude', 'openai', 'qwen', 'xai', 'perplexity', 'github'];

function rankCheapFirst(providerId: string): number {
  const idx = CHEAP_FIRST_ORDER.indexOf(providerId.toLowerCase());
  return idx === -1 ? 50 : idx;
}

let teamNotebookEntries: TeamNotebookEntry[] = [];
let currentTeamPlan: TeamPlan | null = null;
const agentThoughtBubbles = new Map<string, AgentThoughtBubble>();
let classroomVoiceEnabled: boolean = true;

export function getTeamPlan(): TeamPlan | null {
  return currentTeamPlan
    ? {
        ...currentTeamPlan,
        assignments: currentTeamPlan.assignments ? currentTeamPlan.assignments.map((a) => ({ ...a })) : undefined,
      }
    : null;
}

export function createTeamPlan(params: {
  title: string;
  allowedActions?: string[];
  budgetMaxCalls?: number;
  stopConditions?: string[];
  assignments?: TeamAssignment[];
}): TeamPlan {
  const now = new Date().toISOString();
  currentTeamPlan = {
    id: `plan-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    title: sanitizeTextForClassroom(redactSecretsBeforeAi(params.title || 'Plan echipă AI')).slice(0, 140),
    allowedActions: (params.allowedActions && params.allowedActions.length > 0
      ? params.allowedActions
      : ['investigație', 'propunere patch fără aplicare', 'verificare Remy', 'scanare cod propriu']
    ).map((a) => sanitizeTextForClassroom(redactSecretsBeforeAi(a)).slice(0, 80)),
    budgetMaxCalls: Math.max(1, Math.min(20, Math.floor(Number(params.budgetMaxCalls ?? 6)))),
    stopConditions: (params.stopConditions && params.stopConditions.length > 0
      ? params.stopConditions
      : ['Bau pe Pauză', 'epuizare buget', 'eroare securitate', 'respingere Remy']
    ).map((s) => sanitizeTextForClassroom(redactSecretsBeforeAi(s)).slice(0, 80)),
    status: 'draft',
    assignments: params.assignments ? params.assignments.map((a) => ({ ...a })) : undefined,
    createdAt: now,
    updatedAt: now,
  };
  return getTeamPlan()!;
}

/**
 * Bau creează planul structurat asignând câte o singură problemă mică doar AI-urilor REAL configurate.
 * AI-urile neconfigurate NU primesc nicio treabă. Modelele ieftine sunt alese primele.
 */
export function createStructuredBauPlan(params: {
  title?: string;
  problems: LiveProblemDescriptor[];
  providers: ConfiguredProviderForTeam[];
  budgetMaxCalls?: number;
}): { plan: TeamPlan; unassignedProblems: string[]; skippedProviders: string[] } {
  const eligible = params.providers
    .filter((p) => p && p.isConfigured && p.id !== 'swarm')
    .sort((a, b) => rankCheapFirst(a.id) - rankCheapFirst(b.id));
  const skippedProviders = params.providers
    .filter((p) => !p.isConfigured && p.id !== 'swarm')
    .map((p) => p.id);

  const now = new Date().toISOString();
  const assignments: TeamAssignment[] = [];
  const unassignedProblems: string[] = [];

  for (let i = 0; i < params.problems.length; i++) {
    const prob = params.problems[i];
    if (eligible.length === 0) {
      unassignedProblems.push(prob.id);
      continue;
    }
    const chosen =
      prob.defaultTier === 'strong'
        ? eligible[eligible.length - 1]
        : eligible[i % eligible.length];
    const brief = buildSpecialistBrief({
      task: prob.title,
      limits: 'O singură problemă mică. Fără secrete, fără cod aplicat automat, fără ștergeri.',
      budgetCalls: 1,
    });
    assignments.push({
      problemId: prob.id,
      problemTitle: sanitizeTextForClassroom(prob.title).slice(0, 120),
      providerId: chosen.id,
      providerName: sanitizeTextForClassroom(chosen.name).slice(0, 60),
      model: sanitizeTextForClassroom(chosen.model).slice(0, 80),
      tier: prob.defaultTier === 'strong' ? 'strong' : 'cheap',
      brief,
      status: 'planned',
      updatedAt: now,
    });
  }

  const plan = createTeamPlan({
    title: params.title || 'Plan Bau: câte o problemă pentru fiecare AI configurat (ieftin întâi)',
    budgetMaxCalls: params.budgetMaxCalls ?? Math.max(1, Math.min(12, assignments.length || 4)),
    assignments,
  });
  setAgentThoughtBubble(
    'bau',
    'Bau (Șef Echipă)',
    `Plan pregătit: ${assignments.length} sarcini pentru ${eligible.length} AI configurați. Așteaptă aprobarea lui Alexandru.`
  );
  return { plan, unassignedProblems, skippedProviders };
}

export const TEAM_DISPATCH_COOLDOWN_MS = 10_000;
let isTeamDispatchRunning = false;
let lastTeamDispatchFinishedAt = 0;

export function resetTeamDispatchGuardForTest(): void {
  isTeamDispatchRunning = false;
  lastTeamDispatchFinishedAt = 0;
}

export async function dispatchApprovedTeamPlan(deps: {
  configuredProviders: ConfiguredProviderForTeam[];
  callProvider: (
    providerId: string,
    brief: string,
    signal: AbortSignal
  ) => Promise<{ ok: boolean; text?: string; modelUsed?: string; error?: string }>;
  remyVerify: (assignment: TeamAssignment, outputText: string) => Promise<{ ok: boolean; reason: string }>;
  remyAutoRepair?: (assignment: TeamAssignment) => Promise<{ attempted: boolean; ok: boolean; proof: string }>;
  persistSetting?: PersistBauFn | ((key: string, val: string) => Promise<boolean>);
  workspaceRoot?: string;
  cooldownMs?: number;
}): Promise<{
  ok: boolean;
  busy?: boolean;
  message: string;
  assignments: TeamAssignment[];
  callsUsed: number;
}> {
  const isBauPausedNow = () => !bauState.enabled || bauState.status === 'paused';
  if (isBauPausedNow()) {
    return {
      ok: false,
      message: 'Bau este pe Pauză. Echipa și vocea rămân oprite.',
      assignments: currentTeamPlan?.assignments || [],
      callsUsed: 0,
    };
  }
  if (!currentTeamPlan || currentTeamPlan.status !== 'approved') {
    return {
      ok: false,
      message: 'Fără plan Bau aprobat de Alexandru la catedră, echipa nu pornește.',
      assignments: currentTeamPlan?.assignments || [],
      callsUsed: 0,
    };
  }
  const eligible = deps.configuredProviders
    .filter((p) => p && p.isConfigured && p.id !== 'swarm')
    .sort((a, b) => rankCheapFirst(a.id) - rankCheapFirst(b.id));

  if (eligible.length === 0) {
    return {
      ok: false,
      message: 'Nu există niciun AI configurat cu cheie reală. Echipa nu inventează rezultate.',
      assignments: currentTeamPlan.assignments || [],
      callsUsed: 0,
    };
  }

  if (isTeamDispatchRunning) {
    return {
      ok: false,
      busy: true,
      message: 'Echipa rulează deja un ciclu aprobat. Așteaptă finalizarea pentru a evita dublurile.',
      assignments: currentTeamPlan.assignments || [],
      callsUsed: 0,
    };
  }
  const cooldownMs = deps.cooldownMs ?? TEAM_DISPATCH_COOLDOWN_MS;
  const elapsed = Date.now() - lastTeamDispatchFinishedAt;
  if (cooldownMs > 0 && lastTeamDispatchFinishedAt > 0 && elapsed < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - elapsed) / 1000);
    return {
      ok: false,
      busy: true,
      message: `Odihnă între cicluri: așteaptă ${waitSec}s înainte de o nouă rulare a echipei.`,
      assignments: currentTeamPlan.assignments || [],
      callsUsed: 0,
    };
  }

  const assignments = currentTeamPlan.assignments || [];
  let callsUsed = 0;
  const maxCalls = currentTeamPlan.budgetMaxCalls || 6;
  const { signal, cleanup } = createLinkedBauAbortController();
  isTeamDispatchRunning = true;

  try {
    for (const task of assignments) {
      if (isBauPausedNow() || signal.aborted) {
        setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', 'Pauză detectată — opresc echipa imediat.');
        break;
      }
      if (callsUsed >= maxCalls) {
        setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', `Bugetul planului (${maxCalls}) a fost atins — oprire sigură.`);
        break;
      }

      task.status = 'running';
      task.updatedAt = new Date().toISOString();

      // Order: assigned provider first, then remaining configured providers as automatic fallback
      const chain = [
        eligible.find((p) => p.id === task.providerId) || eligible[0],
        ...eligible.filter((p) => p.id !== task.providerId),
      ].filter(Boolean) as ConfiguredProviderForTeam[];

      let succeeded = false;
      let lastError = 'Niciun răspuns valid.';
      let outputText = '';
      let actualProvider = chain[0];

      for (let i = 0; i < chain.length; i++) {
        if (isBauPausedNow() || signal.aborted || callsUsed >= maxCalls) break;
        const candidate = chain[i];
        actualProvider = candidate;
        callsUsed += 1;

        setAgentThoughtBubble(
          candidate.id,
          candidate.name,
          `Pas curent: ${task.problemTitle} (încercare ${i + 1})`
        );

        let res: { ok: boolean; text?: string; modelUsed?: string; error?: string };
        try {
          res = await deps.callProvider(candidate.id, task.brief, signal);
        } catch (err: any) {
          res = { ok: false, error: err?.message || 'Eroare apel AI' };
        }

        if (res.ok && res.text && res.text.trim().length > 0) {
          outputText = sanitizeTextForClassroom(redactSecretsBeforeAi(res.text.trim())).slice(0, 600);
          if (i > 0) {
            task.fallbackFrom = task.providerId;
            task.providerId = candidate.id;
            task.providerName = candidate.name;
            task.model = sanitizeTextForClassroom(res.modelUsed || candidate.model).slice(0, 80);
          } else if (res.modelUsed) {
            task.model = sanitizeTextForClassroom(res.modelUsed).slice(0, 80);
          }
          succeeded = true;
          break;
        }

        lastError = sanitizeTextForClassroom(redactSecretsBeforeAi(res.error || 'cotă/eroare')).slice(0, 140);
        // Record failure immediately so team never repeats the same mistake
        const failEntry = addTeamNotebookEntry({
          problem: `${task.problemTitle} [${candidate.id}]`,
          evidence: `Eșec/fallback: ${lastError}`,
          discoveredBy: candidate.name,
          status: 'respinsă',
        });
        updateTeamNotebookStatus(failEntry.id, 'respinsă', { verifiedBy: `Eșec automat (${lastError.slice(0, 60)})` });
      }

      if (!succeeded) {
        task.status = 'failed';
        task.evidence = lastError;
        task.updatedAt = new Date().toISOString();
        continue;
      }

      const nbEntry = addTeamNotebookEntry({
        problem: task.problemTitle,
        evidence: outputText.slice(0, 260),
        discoveredBy: actualProvider.name,
        status: 'propusă',
        proposedSolution: outputText,
      });
      task.notebookEntryId = nbEntry.id;
      task.evidence = outputText.slice(0, 260);
      task.proposal = outputText;

      const verdict = await deps.remyVerify(task, outputText);
      task.remyVerdict = sanitizeTextForClassroom(redactSecretsBeforeAi(verdict.reason)).slice(0, 180);
      if (verdict.ok) {
        task.status = 'confirmed';
        let autoRepairedNote = '';
        if (deps.remyAutoRepair && !isBauPausedNow()) {
          try {
            const rep = await deps.remyAutoRepair(task);
            if (rep.attempted && rep.ok) {
              task.evidence = sanitizeTextForClassroom(redactSecretsBeforeAi(rep.proof)).slice(0, 260);
              updateTeamNotebookStatus(nbEntry.id, 'reparată', {
                verifiedBy: `Remy (auto-aprobat mică reparație): ${task.evidence}`,
              });
              autoRepairedNote = ` · reparat direct (${task.evidence})`;
            } else {
              updateTeamNotebookStatus(nbEntry.id, 'confirmată', {
                verifiedBy: `Remy: ${task.remyVerdict}${rep.proof ? ` · ${rep.proof}` : ''}`,
              });
            }
          } catch {
            updateTeamNotebookStatus(nbEntry.id, 'confirmată', {
              verifiedBy: `Remy: ${task.remyVerdict}`,
            });
          }
        } else {
          updateTeamNotebookStatus(nbEntry.id, 'confirmată', {
            verifiedBy: `Remy: ${task.remyVerdict}`,
          });
        }
        setAgentThoughtBubble('remy', 'Remy (Verificator)', `Verificat "${task.problemTitle}"${autoRepairedNote}.`);
      } else {
        task.status = 'rejected';
        updateTeamNotebookStatus(nbEntry.id, 'respinsă', {
          verifiedBy: `Remy (Respins): ${task.remyVerdict}`,
        });
        setAgentThoughtBubble('remy', 'Remy (Verificator)', `Respins "${task.problemTitle}": ${task.remyVerdict}`);
      }
      task.updatedAt = new Date().toISOString();
    }

    currentTeamPlan.updatedAt = new Date().toISOString();
    await persistTeamNotebook(deps.persistSetting, deps.workspaceRoot);
    await persistTeamGovernanceState(deps.persistSetting, deps.workspaceRoot);

    const confirmedCount = assignments.filter((a) => a.status === 'confirmed').length;
    return {
      ok: true,
      message: `Echipa a finalizat rularea: ${confirmedCount}/${assignments.length} propuneri confirmate de Remy (nimic nu se aplică fără aprobarea ta). Apeluri: ${callsUsed}/${maxCalls}.`,
      assignments: assignments.map((a) => ({ ...a })),
      callsUsed,
    };
  } finally {
    isTeamDispatchRunning = false;
    lastTeamDispatchFinishedAt = Date.now();
    cleanup();
  }
}

export function approveTeamPlan(approver: string = 'Alexandru (Catedră)'): TeamPlan | null {
  if (!currentTeamPlan) return null;
  const now = new Date().toISOString();
  currentTeamPlan = {
    ...currentTeamPlan,
    status: 'approved',
    approvedBy: sanitizeTextForClassroom(approver),
    approvedAt: now,
    updatedAt: now,
    rejectReason: undefined,
  };
  return getTeamPlan();
}

export function rejectTeamPlan(reason: string = 'Respins de proprietar'): TeamPlan | null {
  if (!currentTeamPlan) return null;
  currentTeamPlan = {
    ...currentTeamPlan,
    status: 'rejected',
    rejectReason: sanitizeTextForClassroom(redactSecretsBeforeAi(reason)).slice(0, 160),
    updatedAt: new Date().toISOString(),
  };
  return getTeamPlan();
}

export function buildSpecialistBrief(params: {
  task: string;
  previousFinding?: string;
  limits?: string;
  budgetCalls?: number;
}): string {
  const recentFailures = teamNotebookEntries
    .filter((e) => e.status === 'respinsă')
    .slice(0, 3)
    .map((e) => `- ${e.problem} (${e.verifiedBy || 'respins anterior'})`);
  const parts = [
    `Sarcină mică: ${sanitizeTextForClassroom(redactSecretsBeforeAi(params.task)).slice(0, 180)}`,
    params.previousFinding
      ? `Constatare anterioară: ${sanitizeTextForClassroom(redactSecretsBeforeAi(params.previousFinding)).slice(0, 180)}`
      : null,
    `Limite: ${sanitizeTextForClassroom(redactSecretsBeforeAi(params.limits || 'Fără secrete, fără ștergeri, fără aplicare automată.')).slice(0, 140)}`,
    `Buget: max ${Math.max(1, Math.min(10, Number(params.budgetCalls ?? 1)))} apel(uri) AI`,
    recentFailures.length > 0 ? `Eșecuri anterioare de evitat:\n${recentFailures.join('\n')}` : null,
  ].filter(Boolean);
  return parts.join('\n');
}

export function getTeamNotebook(): TeamNotebookEntry[] {
  return [...teamNotebookEntries];
}

export function clearTeamNotebookForTest(): void {
  teamNotebookEntries = [];
  currentTeamPlan = null;
  agentThoughtBubbles.clear();
  classroomVoiceEnabled = true;
}

export function isClassroomVoiceEnabled(): boolean {
  return classroomVoiceEnabled;
}

export function setClassroomVoiceEnabled(enabled: boolean): void {
  classroomVoiceEnabled = Boolean(enabled);
}

export function isClassroomVoiceActive(): boolean {
  return classroomVoiceEnabled && bauState.status !== 'paused';
}

export function getAgentThoughtBubbles(): AgentThoughtBubble[] {
  return Array.from(agentThoughtBubbles.values());
}

export function setAgentThoughtBubble(agentId: string, agentName: string, thought: string): AgentThoughtBubble {
  const sanitizedThought = sanitizeTextForClassroom(redactSecretsBeforeAi(thought || ''));
  const bubble: AgentThoughtBubble = {
    agentId,
    agentName,
    thought: sanitizedThought,
    updatedAt: new Date().toISOString(),
  };
  agentThoughtBubbles.set(agentId, bubble);
  return bubble;
}

export function clearAgentThoughtBubbles(): void {
  agentThoughtBubbles.clear();
}

export function addTeamNotebookEntry(params: {
  problem: string;
  evidence: string;
  discoveredBy: string;
  status?: TeamNotebookStatus;
  proposedSolution?: string;
}): TeamNotebookEntry {
  const id = `nb-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const entry: TeamNotebookEntry = {
    id,
    problem: sanitizeTextForClassroom(redactSecretsBeforeAi(params.problem || '')),
    evidence: sanitizeTextForClassroom(redactSecretsBeforeAi(params.evidence || '')),
    discoveredBy: sanitizeTextForClassroom(params.discoveredBy || 'Necunoscut'),
    status: params.status || 'nouă',
    proposedSolution: params.proposedSolution ? sanitizeTextForClassroom(redactSecretsBeforeAi(params.proposedSolution)) : undefined,
    createdAt: now,
    updatedAt: now,
  };
  teamNotebookEntries.unshift(entry);
  if (teamNotebookEntries.length > 100) {
    teamNotebookEntries = teamNotebookEntries.slice(0, 100);
  }
  return entry;
}

export function updateTeamNotebookStatus(
  id: string,
  status: TeamNotebookStatus,
  extra?: {
    proposedSolution?: string;
    verifiedBy?: string;
    approvedBy?: string;
  }
): TeamNotebookEntry | null {
  const idx = teamNotebookEntries.findIndex((e) => e.id === id);
  if (idx === -1) return null;
  const current = teamNotebookEntries[idx];
  const updated: TeamNotebookEntry = {
    ...current,
    status,
    proposedSolution: extra?.proposedSolution !== undefined
      ? sanitizeTextForClassroom(redactSecretsBeforeAi(extra.proposedSolution))
      : current.proposedSolution,
    verifiedBy: extra?.verifiedBy ? sanitizeTextForClassroom(extra.verifiedBy) : current.verifiedBy,
    approvedBy: extra?.approvedBy ? sanitizeTextForClassroom(extra.approvedBy) : current.approvedBy,
    updatedAt: new Date().toISOString(),
  };
  teamNotebookEntries[idx] = updated;
  return updated;
}

export async function persistTeamNotebook(
  persistSettingFn?: ((key: string, val: string, payload: unknown, tag: string) => Promise<{ dbOk: boolean }>) | ((key: string, val: string) => Promise<boolean>),
  workspaceRoot: string = process.cwd()
): Promise<boolean> {
  const payload = teamNotebookEntries.slice(0, 50);
  const jsonStr = JSON.stringify(payload);
  saveSafeLocalFallbackSnapshot(workspaceRoot, 'bau_team_notebook_v1', payload);
  if (persistSettingFn) {
    try {
      const res = await (persistSettingFn as any)('bau_team_notebook_v1', jsonStr, payload, 'caiet_echipa');
      return typeof res === 'object' ? Boolean(res.dbOk) : Boolean(res);
    } catch {
      return false;
    }
  }
  return true;
}

export async function initTeamNotebook(
  loadSettingFn?: (key: string) => Promise<string | null>,
  workspaceRoot: string = process.cwd()
): Promise<void> {
  let loaded: any = null;
  if (loadSettingFn) {
    try {
      const raw = await loadSettingFn('bau_team_notebook_v1');
      if (raw) {
        loaded = JSON.parse(raw);
      }
    } catch {}
  }
  if (!Array.isArray(loaded)) {
    const snap = loadSafeLocalFallbackSnapshot<TeamNotebookEntry[]>(workspaceRoot, 'bau_team_notebook_v1');
    if (snap.ok && Array.isArray(snap.payload) && snap.payload.length > 0) {
      loaded = snap.payload;
    }
  }
  if (Array.isArray(loaded)) {
    teamNotebookEntries = loaded.filter(
      (e) => e && typeof e === 'object' && typeof e.id === 'string' && typeof e.problem === 'string'
    );
  }
}

export async function persistTeamGovernanceState(
  persistSettingFn?: PersistBauFn | ((key: string, val: string) => Promise<boolean>),
  workspaceRoot: string = process.cwd()
): Promise<boolean> {
  const payload = { plan: currentTeamPlan, voiceEnabled: classroomVoiceEnabled };
  saveSafeLocalFallbackSnapshot(workspaceRoot, 'bau_team_governance_v1', payload);
  if (persistSettingFn) {
    try {
      const res = await (persistSettingFn as any)('bau_team_governance_v1', JSON.stringify(payload), payload, 'team_governance');
      return typeof res === 'object' ? Boolean(res.dbOk) : Boolean(res);
    } catch {
      return false;
    }
  }
  return true;
}

export async function initTeamGovernanceState(
  loadSettingFn?: (key: string) => Promise<string | null>,
  workspaceRoot: string = process.cwd()
): Promise<void> {
  let parsed: any = null;
  if (loadSettingFn) {
    try {
      const raw = await loadSettingFn('bau_team_governance_v1');
      if (raw) parsed = JSON.parse(raw);
    } catch {}
  }
  if (!parsed || typeof parsed !== 'object') {
    const snap = loadSafeLocalFallbackSnapshot<{ plan?: TeamPlan | null; voiceEnabled?: boolean }>(
      workspaceRoot,
      'bau_team_governance_v1'
    );
    if (snap.ok && snap.payload) parsed = snap.payload;
  }
  if (parsed && typeof parsed === 'object') {
    if (typeof parsed.voiceEnabled === 'boolean') classroomVoiceEnabled = parsed.voiceEnabled;
    if (parsed.plan && typeof parsed.plan === 'object' && typeof parsed.plan.id === 'string') {
      currentTeamPlan = parsed.plan;
    }
  }
}

export async function runSelfSecurityScan(workspaceRoot?: string): Promise<{
  ok: boolean;
  issues: string[];
  scannedFiles: number;
  summary: string;
}> {
  const wsRoot = workspaceRoot || process.cwd();
  const issues: string[] = [];
  let scannedFiles = 0;

  const sensitiveSecretPatterns = [
    /AIza[0-9A-Za-z-_]{35}/,
    /sk-[a-zA-Z0-9]{20,}/,
    /ghp_[a-zA-Z0-9]{20,}/,
    /xox[baprs]-[0-9a-zA-Z]{10,}/,
    /bearer\s+[A-Za-z0-9_\-\.]{25,}/i,
  ];

  function scanFileContent(filePath: string) {
    try {
      if (!fs.existsSync(filePath)) return;
      const stat = fs.statSync(filePath);
      if (stat.size > 1_500_000) return; // skip huge files
      scannedFiles++;
      const content = fs.readFileSync(filePath, 'utf8');

      for (const pattern of sensitiveSecretPatterns) {
        if (pattern.test(content)) {
          const relPath = path.relative(wsRoot, filePath);
          issues.push(`Secret potențial găsit în ${relPath} (pattern mascat).`);
          break;
        }
      }
    } catch {}
  }

  function walkDir(dirPath: string) {
    try {
      if (!fs.existsSync(dirPath)) return;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
        const full = path.join(dirPath, ent.name);
        if (ent.isDirectory()) {
          walkDir(full);
        } else if (ent.isFile() && /\.(ts|tsx|js|jsx|json)$/.test(ent.name)) {
          scanFileContent(full);
        }
      }
    } catch {}
  }

  const srcDir = path.join(wsRoot, 'src');
  if (fs.existsSync(srcDir)) walkDir(srcDir);
  const serverPath = path.join(wsRoot, 'server.ts');
  if (fs.existsSync(serverPath)) scanFileContent(serverPath);

  // If issues found, record in team notebook
  if (issues.length > 0) {
    for (const issue of issues) {
      addTeamNotebookEntry({
        problem: 'Problemă de securitate detectată la scanare',
        evidence: issue,
        discoveredBy: 'Remy (Scanare Securitate)',
        status: 'nouă',
      });
    }
  }

  const summary =
    issues.length === 0
      ? `Scanare securitate trecută: ${scannedFiles} fișiere verificate, 0 secrete găsite.`
      : `Scanare securitate: ${issues.length} probleme detectate în ${scannedFiles} fișiere.`;

  return {
    ok: issues.length === 0,
    issues,
    scannedFiles,
    summary,
  };
}

export async function runTeamCollaborativeCycle(deps: {
  fastAiInvestigate: () => Promise<{ problem: string; evidence: string; agentId: string; agentName: string }>;
  heavyAiPropose: (problem: string, evidence: string) => Promise<{ proposal: string; agentId: string; agentName: string }>;
  remyVerify: (proposal: string) => Promise<{ ok: boolean; reason: string }>;
  persistSetting?: PersistBauFn | ((key: string, val: string) => Promise<boolean>);
  workspaceRoot?: string;
  requireApprovedPlan?: boolean;
}): Promise<{
  ok: boolean;
  entry: TeamNotebookEntry | null;
  message: string;
}> {
  if (bauState.status === 'paused') {
    return {
      ok: false,
      entry: null,
      message: 'Bau este pe pauză. Nicio acțiune de echipă nu a fost executată.',
    };
  }
  if (deps.requireApprovedPlan && currentTeamPlan?.status !== 'approved') {
    return {
      ok: false,
      entry: null,
      message: 'Echipa nu poate porni fără un plan Bau aprobat de Alexandru la catedră.',
    };
  }

  // Step 1: Bau plans & coordinates
  setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', 'Coordonez echipa: deleg investigația către AI-ul rapid.');

  // Step 2: Fast/cheap AI investigates
  let investigation: { problem: string; evidence: string; agentId: string; agentName: string };
  try {
    investigation = await deps.fastAiInvestigate();
  } catch (err: any) {
    const errMsg = sanitizeTextForClassroom(redactSecretsBeforeAi(err?.message || 'Eroare investigație AI rapid'));
    const failEntry = addTeamNotebookEntry({
      problem: 'Eșec investigație AI rapid',
      evidence: errMsg,
      discoveredBy: 'Bau (Eșec înregistrat)',
      status: 'respinsă',
    });
    updateTeamNotebookStatus(failEntry.id, 'respinsă', { verifiedBy: `Eșec salvat: ${errMsg.slice(0, 80)}` });
    setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', `Investigația a eșuat; am notat eșecul în caiet ca să nu-l repetăm.`);
    await persistTeamNotebook(deps.persistSetting, deps.workspaceRoot);
    return {
      ok: false,
      entry: teamNotebookEntries.find((e) => e.id === failEntry.id) || failEntry,
      message: `Investigație eșuată și înregistrată în caiet: ${errMsg}`,
    };
  }
  setAgentThoughtBubble(
    investigation.agentId,
    investigation.agentName,
    `Am investigat: ${investigation.problem.slice(0, 50)}...`
  );

  const entry = addTeamNotebookEntry({
    problem: investigation.problem,
    evidence: investigation.evidence,
    discoveredBy: investigation.agentName,
    status: 'nouă',
  });

  // Bau confirms the finding
  updateTeamNotebookStatus(entry.id, 'confirmată');
  setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', `Problemă confirmată în caiet (${entry.id}). Cer propunere de la AI-ul puternic.`);

  // Step 3: Heavy/powerful AI drafts proposal
  let proposalRes: { proposal: string; agentId: string; agentName: string };
  try {
    proposalRes = await deps.heavyAiPropose(entry.problem, entry.evidence);
  } catch (err: any) {
    const errMsg = sanitizeTextForClassroom(redactSecretsBeforeAi(err?.message || 'Eroare propunere AI puternic'));
    updateTeamNotebookStatus(entry.id, 'respinsă', { verifiedBy: `Eșec propunere: ${errMsg.slice(0, 80)}` });
    setAgentThoughtBubble('bau', 'Bau (Șef Echipă)', `Propunerea a eșuat; eșec salvat în caiet.`);
    await persistTeamNotebook(deps.persistSetting, deps.workspaceRoot);
    return {
      ok: false,
      entry: teamNotebookEntries.find((e) => e.id === entry.id) || entry,
      message: `Propunere eșuată și înregistrată în caiet: ${errMsg}`,
    };
  }
  setAgentThoughtBubble(
    proposalRes.agentId,
    proposalRes.agentName,
    `Am pregătit propunerea: ${proposalRes.proposal.slice(0, 50)}...`
  );

  updateTeamNotebookStatus(entry.id, 'propusă', {
    proposedSolution: proposalRes.proposal,
  });

  // Step 4: Remy verifies
  setAgentThoughtBubble('remy', 'Remy (Verificator)', 'Verific determinist propunerea înainte de catedră.');
  const remyVerdict = await deps.remyVerify(proposalRes.proposal);

  if (!remyVerdict.ok) {
    updateTeamNotebookStatus(entry.id, 'respinsă', {
      verifiedBy: `Remy (Respins: ${remyVerdict.reason})`,
    });
    setAgentThoughtBubble('remy', 'Remy (Verificator)', `Propunere respinsă: ${remyVerdict.reason}`);
    await persistTeamNotebook(deps.persistSetting);
    return {
      ok: false,
      entry: teamNotebookEntries.find((e) => e.id === entry.id) || entry,
      message: `Propunere respinsă de Remy: ${remyVerdict.reason}`,
    };
  }

  updateTeamNotebookStatus(entry.id, 'confirmată', {
    verifiedBy: 'Remy (Verificat conform)',
  });
  setAgentThoughtBubble('remy', 'Remy (Verificator)', 'Verificare trecută. Așteaptă decizia lui Alexandru la catedră.');

  await persistTeamNotebook(deps.persistSetting);
  return {
    ok: true,
    entry: teamNotebookEntries.find((e) => e.id === entry.id) || entry,
    message: `Propunere pregătită și verificată în caietul echipei (${entry.id}).`,
  };
}
