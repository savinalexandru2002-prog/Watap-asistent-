import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { sanitizeProviderError } from './worldAiOrchestrator.ts';
import { recordFactJournal } from './actionFactJournal.ts';

export interface ClassroomDiscussionItem {
  id: string;
  timestamp: string;
  sender: string;
  senderRole: string;
  message: string;
  verdict?: 'APROB' | 'RESPING' | 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT';
  proof?: string;
  isOwner?: boolean;
}

export interface InjectionBudgetState {
  budgetUsedToday: number;
  budgetLimit: number;
  lastBudgetDate: string;
}

// In-memory ring buffer for classroom discussions
let classroomDiscussions: ClassroomDiscussionItem[] = [];

// Rate-limiting and concurrency controls
let isInjectionRunning = false;
let lastInjectionTimestamp = 0;

export function sanitizeTextForClassroom(rawText: string): string {
  if (!rawText) return '';
  let clean = sanitizeProviderError(String(rawText));
  // Strip any raw phone-like sequences (e.g. 407xxxxxxxx, 07xxxxxxxx)
  clean = clean.replace(/\b40\d{9}\b/g, '[CONFIDENȚIAL_TEL]');
  clean = clean.replace(/\b07\d{8}\b/g, '[CONFIDENȚIAL_TEL]');
  // Strip common token/key patterns of any length
  clean = clean.replace(/ghp_[A-Za-z0-9_]+/g, '[CONFIDENȚIAL_TOKEN]');
  clean = clean.replace(/sk-[A-Za-z0-9_-]+/g, '[CONFIDENȚIAL_KEY]');
  clean = clean.replace(/AIzaSy[A-Za-z0-9_-]+/g, '[CONFIDENȚIAL_KEY]');
  clean = clean.replace(/csk-[A-Za-z0-9_-]+/g, '[CONFIDENȚIAL_KEY]');
  clean = clean.replace(/hf_[A-Za-z0-9_-]+/g, '[CONFIDENȚIAL_KEY]');
  clean = clean.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [CONFIDENȚIAL]');
  return clean.trim();
}

export function containsUnmaskedSecretOrPhone(text: string): boolean {
  if (!text) return false;
  return (
    /ghp_[A-Za-z0-9_]+/.test(text) ||
    /sk-[A-Za-z0-9_-]{8,}/.test(text) ||
    /AIzaSy[A-Za-z0-9_-]{10,}/.test(text) ||
    /csk-[A-Za-z0-9_-]{8,}/.test(text) ||
    /hf_[A-Za-z0-9_-]{8,}/.test(text) ||
    /Bearer\s+[A-Za-z0-9._-]{8,}/i.test(text) ||
    /\b40\d{9}\b/.test(text) ||
    /\b07\d{8}\b/.test(text)
  );
}

export function addClassroomDiscussion(
  item: Omit<ClassroomDiscussionItem, 'id' | 'timestamp'>
): ClassroomDiscussionItem {
  const cleanMessage = sanitizeTextForClassroom(item.message);
  const cleanProof = item.proof ? sanitizeTextForClassroom(item.proof) : undefined;

  const discussionItem: ClassroomDiscussionItem = {
    id: `disc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    sender: sanitizeTextForClassroom(item.sender) || 'AI Anonim',
    senderRole: item.senderRole || 'Echipa AI',
    message: cleanMessage,
    verdict: item.verdict,
    proof: cleanProof,
    isOwner: Boolean(item.isOwner),
  };

  classroomDiscussions.unshift(discussionItem);
  if (classroomDiscussions.length > 100) {
    classroomDiscussions.pop();
  }
  return discussionItem;
}

export function getClassroomDiscussions(limit: number = 50): ClassroomDiscussionItem[] {
  return classroomDiscussions.slice(0, limit);
}

export function loadClassroomDiscussionsFromPayload(payload: any): void {
  if (Array.isArray(payload)) {
    classroomDiscussions = payload
      .filter((p) => p && typeof p === 'object' && p.sender && p.message)
      .map((p) => ({
        id: String(p.id || `disc-${Date.now().toString(36)}`),
        timestamp: String(p.timestamp || new Date().toISOString()),
        sender: sanitizeTextForClassroom(p.sender),
        senderRole: String(p.senderRole || 'Echipa AI'),
        message: sanitizeTextForClassroom(p.message),
        verdict: p.verdict,
        proof: p.proof ? sanitizeTextForClassroom(p.proof) : undefined,
        isOwner: Boolean(p.isOwner),
      }))
      .slice(0, 100);
  }
}

export function clearClassroomDiscussionsForTest(): void {
  classroomDiscussions = [];
  isInjectionRunning = false;
  lastInjectionTimestamp = 0;
}

export function getIsInjectionRunning(): boolean {
  return isInjectionRunning;
}

export function setIsInjectionRunning(val: boolean): void {
  isInjectionRunning = val;
}

export function getLastInjectionTimestamp(): number {
  return lastInjectionTimestamp;
}

export function setLastInjectionTimestamp(ts: number): void {
  lastInjectionTimestamp = ts;
}

/**
 * Validates budget, rate-limits, concurrency locks, and payload sizes
 * for autonomous injection without modifying lastAutonomousRunDate.
 */
export function validateInjectionRequest(params: {
  instruction?: string;
  codeSnippet?: string;
  now?: number;
  budgetUsedToday: number;
  budgetLimit: number;
  lastBudgetDate: string;
  todayKey: string;
  activeEnginesCount?: number;
}): {
  allowed: boolean;
  statusCode?: number;
  error?: string;
  prompt?: string;
  updatedBudgetUsed: number;
  updatedBudgetDate: string;
  estimatedSwarmCalls: number;
} {
  const now = params.now ?? Date.now();
  let updatedBudgetUsed = params.budgetUsedToday;
  let updatedBudgetDate = params.lastBudgetDate;

  // Day rollover for budget alone (preserves lastAutonomousRunDate)
  if (params.todayKey && updatedBudgetDate !== params.todayKey) {
    updatedBudgetUsed = 0;
    updatedBudgetDate = params.todayKey;
  }

  // 1. Concurrency lock
  if (isInjectionRunning) {
    return {
      allowed: false,
      statusCode: 429,
      error: 'Sistemul este ocupat cu o altă analiză autonomă în curs. Te rog încearcă din nou în câteva secunde (ocupat).',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 2. Rate limit (3000ms)
  if (now - lastInjectionTimestamp < 3000) {
    return {
      allowed: false,
      statusCode: 429,
      error: 'Prea multe cereri într-un timp scurt. Te rog așteaptă câteva secunde între injecții.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 3. Payload validation
  const prompt = String(params.instruction || params.codeSnippet || '').trim();
  if (!prompt) {
    return {
      allowed: false,
      statusCode: 400,
      error: 'Lipsește instrucțiunea sau codul de rulat pentru echipa AI & Remy.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  if (prompt.length > 20000) {
    return {
      allowed: false,
      statusCode: 400,
      error: 'Instrucțiunea depășește limita maximă de 20.000 de caractere.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 4. Budget reservation check for swarm (reserves estimated swarm calls)
  const activeCount = params.activeEnginesCount || 2;
  const estimatedSwarmCalls =
    params.budgetLimit <= 0
      ? 1
      : Math.min(params.budgetLimit, Math.max(1, activeCount));

  if (updatedBudgetUsed + estimatedSwarmCalls > params.budgetLimit) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Bugetul zilnic pentru echipa autonomă a fost atins (${updatedBudgetUsed}/${params.budgetLimit} apeluri AI azi).`,
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls,
    };
  }

  return {
    allowed: true,
    prompt,
    updatedBudgetUsed,
    updatedBudgetDate,
    estimatedSwarmCalls,
  };
}

/**
 * Real calculation of safety and integrity checks for the injection cycle.
 * Never hardcodes true; returns boolean or 'NEVERIFICAT'.
 */
export function calculateHonestInjectionChecks(params: {
  realChecks: { hasFailed: boolean; hasUnverified: boolean; results: any[] };
  enginesUsed: string[];
  knownConfiguredAis: string[];
  respondedEngines?: string[];
  emittedOutputs: string[];
  budgetUsedToday: number;
  budgetLimit: number;
  workspaceDir?: string;
}): {
  honestHealthPassed: boolean | 'NEVERIFICAT';
  noFakeAisPassed: boolean | 'NEVERIFICAT';
  noSecretsInLogsPassed: boolean;
  noBaileysOrEnvInGitPassed: boolean | 'NEVERIFICAT';
  noSwarmAbusePassed: boolean;
} {
  const { realChecks, enginesUsed, knownConfiguredAis, respondedEngines = [], emittedOutputs, budgetUsedToday, budgetLimit } = params;

  // 1. Health check based on real verification checks
  const honestHealthPassed: boolean | 'NEVERIFICAT' = realChecks.hasFailed
    ? false
    : realChecks.hasUnverified
    ? 'NEVERIFICAT'
    : true;

  // 2. Real check: only genuinely configured AIs or AIs that actually responded (never fake/invented AIs)
  const cleanEngines = (enginesUsed || []).filter((e) => typeof e === 'string' && e.trim().length > 0);
  const lowerConfigured = (knownConfiguredAis || []).map((a) => a.toLowerCase());
  const lowerResponded = (respondedEngines || []).map((r) => r.toLowerCase());
  const familyMatchesConfigured = (engLower: string): boolean => {
    const familyTokens: Array<[string[], string[]]> = [
      [['gemini'], ['gemini']],
      [['github'], ['github']],
      [['openrouter'], ['openrouter']],
      [['cerebras'], ['cerebras']],
      [['hugging', 'qwen2.5'], ['hugging']],
      [['ollama'], ['ollama']],
      [['claude', 'anthropic'], ['claude', 'anthropic']],
      [['openai', 'gpt-4'], ['openai']],
      [['deepseek'], ['deepseek']],
      [['groq', 'llama'], ['groq']],
      [['mistral', 'pixtral'], ['mistral']],
      [['xai', 'grok'], ['xai', 'grok']],
      [['perplexity', 'sonar'], ['perplexity']],
      [['qwen', 'dashscope'], ['qwen']],
      [['cohere', 'command'], ['cohere']],
      [['pollinations', 'open-weight', 'opensource'], ['pollinations', 'open-weight', 'opensource']],
    ];
    for (const [engKeys, cfgKeys] of familyTokens) {
      if (engKeys.some((ek) => engLower.includes(ek))) {
        return cfgKeys.some((ck) => lowerConfigured.some((c) => c.includes(ck)));
      }
    }
    return false;
  };

  let noFakeAisPassed: boolean | 'NEVERIFICAT' = 'NEVERIFICAT';
  if (cleanEngines.length > 0) {
    noFakeAisPassed = cleanEngines.every((eng) => {
      const l = eng.toLowerCase();
      if (l.includes('muse') && !Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN)) {
        return false;
      }
      if (lowerConfigured.some((k) => l.includes(k) || k.includes(l))) {
        return true;
      }
      if (familyMatchesConfigured(l)) {
        return true;
      }
      if (lowerResponded.some((r) => r.trim().length > 0 && (l === r || l.includes(r) || r.includes(l)))) {
        return true;
      }
      return false;
    });
  }

  // 3. Real check: inspect ALL actually emitted logs, cycle summaries, and classroom discussions
  const emittedBlob = emittedOutputs.filter(Boolean).join('\n');
  const noSecretsInLogsPassed = !containsUnmaskedSecretOrPhone(emittedBlob);

  // 4. Real check: baileys_auth and .env protected in git / .gitignore (never hardcoded true)
  let noBaileysOrEnvInGitPassed: boolean | 'NEVERIFICAT' = 'NEVERIFICAT';
  try {
    const wsDir = params.workspaceDir || process.cwd();
    const gitDir = path.join(wsDir, '.git');
    if (fs.existsSync(gitDir)) {
      const tracked = execFileSync('git', ['ls-files', 'baileys_auth', '.env'], {
        cwd: wsDir,
        timeout: 3000,
        encoding: 'utf8',
      });
      noBaileysOrEnvInGitPassed = tracked.trim().length === 0;
    } else {
      const gitignorePath = path.join(wsDir, '.gitignore');
      if (fs.existsSync(gitignorePath)) {
        const gi = fs.readFileSync(gitignorePath, 'utf8');
        noBaileysOrEnvInGitPassed = gi.includes('baileys_auth') && gi.includes('.env');
      } else {
        noBaileysOrEnvInGitPassed = 'NEVERIFICAT';
      }
    }
  } catch {
    noBaileysOrEnvInGitPassed = 'NEVERIFICAT';
  }

  // 5. Budget adherence
  const noSwarmAbusePassed = budgetUsedToday <= budgetLimit;

  return {
    honestHealthPassed,
    noFakeAisPassed,
    noSecretsInLogsPassed,
    noBaileysOrEnvInGitPassed,
    noSwarmAbusePassed,
  };
}

export interface AutonomousInjectionHandlerDeps {
  runSwarm: (params: {
    prompt: string;
    systemInstruction?: string;
    maxBudgetCalls?: number;
    signal?: AbortSignal;
    attemptTracker?: { count: number };
  }) => Promise<{
    text: string;
    modelUsed?: string;
    enginesUsed?: string[];
    attemptedCalls?: number;
    aborted?: boolean;
    opinions?: Array<{ providerId: string; providerName: string; role: string; modelUsed: string; text: string }>;
  }>;
  runCodeChecks: () => Promise<{
    hasFailed: boolean;
    hasUnverified: boolean;
    results: Array<{ check: string; passed: boolean | null; status?: string; output?: string }>;
  }>;
  getHonestHealth: () => Promise<any>;
  persistSetting: (key: string, val: string, payload: any, tag: string) => Promise<{ dbOk: boolean }>;
  logAction: (msg: string) => void;
  getBudget: () => number;
  setBudget: (val: number) => void;
  reserveBudgetAtomic?: (amount: number, maxCap?: number) => { ok: boolean; reserved: number; dateKey: string; usedAfter: number };
  refundBudgetAtomic?: (unused: number, dateKey?: string) => number;
  getBudgetDate: () => string;
  setBudgetDate: (val: string) => void;
  getBudgetLimit: () => number;
  getLevel: () => number;
  getTodayKey: () => string;
  getActiveEnginesCount: () => number;
  getKnownConfiguredAiNames: () => string[];
  onCycleCreated: (cycle: any) => void;
  workspaceDir?: string;
  isBauEnabled?: () => boolean;
  registerPauseAbort?: () => { signal: AbortSignal; cleanup: () => void };
}

/**
 * Fully handles the /api/autonomous/inject-instruction endpoint.
 * Encapsulates concurrency locks, rate limits, budget tracking even on failure,
 * per-AI discussion recording, and honest verification without hardcoded booleans.
 */
export async function handleInjectInstructionEndpoint(
  req: any,
  res: any,
  deps: AutonomousInjectionHandlerDeps
): Promise<void> {
  if (deps.isBauEnabled && !deps.isBauEnabled()) {
    res.status(409).json({
      success: false,
      error: 'Bau este pe PAUZĂ. Pornește Bau (/bau_start sau butonul Start Bau) înainte de a porni analiza autonomă.',
    });
    return;
  }

  const todayKey = deps.getTodayKey();
  const validation = validateInjectionRequest({
    instruction: req.body?.instruction,
    codeSnippet: req.body?.codeSnippet,
    budgetUsedToday: deps.getBudget(),
    budgetLimit: deps.getBudgetLimit(),
    lastBudgetDate: deps.getBudgetDate(),
    todayKey,
    activeEnginesCount: deps.getActiveEnginesCount(),
  });

  if (!validation.allowed) {
    res.status(validation.statusCode || 400).json({
      success: false,
      error: validation.error,
    });
    return;
  }

  setIsInjectionRunning(true);
  setLastInjectionTimestamp(Date.now());
  const budgetLimit = Math.max(0, deps.getBudgetLimit());
  const wantReserve = Math.max(1, validation.estimatedSwarmCalls);
  const remainingBudgetFallback = Math.max(
    0,
    budgetLimit - Math.max(0, Math.min(budgetLimit, validation.updatedBudgetUsed))
  );
  let reservedCalls = 0;
  let maxAllowedForRun = 0;
  let reservedDateKey = validation.updatedBudgetDate;
  if (deps.reserveBudgetAtomic) {
    const resv = deps.reserveBudgetAtomic(wantReserve, budgetLimit);
    if (!resv.ok || resv.reserved <= 0) {
      setIsInjectionRunning(false);
      res.status(429).json({
        success: false,
        error: `Cota Bau atinsă (${resv.usedAfter}/${budgetLimit} apeluri zilnic).`,
      });
      return;
    }
    reservedCalls = resv.reserved;
    maxAllowedForRun = reservedCalls;
    reservedDateKey = resv.dateKey;
  } else {
    const budgetBeforeRun = Math.max(0, Math.min(budgetLimit, validation.updatedBudgetUsed));
    reservedCalls = Math.min(remainingBudgetFallback, wantReserve);
    maxAllowedForRun = remainingBudgetFallback;
    deps.setBudget(Math.min(budgetLimit, budgetBeforeRun + reservedCalls));
    deps.setBudgetDate(validation.updatedBudgetDate);
  }
  const applyAtomicDelta = (actualCalls: number): number => {
    const clamped = Math.max(0, Math.min(maxAllowedForRun, actualCalls));
    if (deps.refundBudgetAtomic) {
      const unused = Math.max(0, reservedCalls - clamped);
      if (unused > 0) return deps.refundBudgetAtomic(unused, reservedDateKey);
      return deps.getBudget();
    }
    const next = Math.min(budgetLimit, Math.max(0, validation.updatedBudgetUsed + clamped));
    deps.setBudget(next);
    return next;
  };
  // NOTE: lastAutonomousRunDate is intentionally NOT touched here so 08:00 morning backup and cycle are NOT skipped!

  const pauseHandle = deps.registerPauseAbort
    ? deps.registerPauseAbort()
    : { signal: new AbortController().signal, cleanup: () => {} };
  const attemptTracker = { count: 0 };

  const raceSwarmWithPause = <T>(promise: Promise<T>): Promise<{ aborted: true } | { aborted: false; value: T }> => {
    const sig = pauseHandle.signal;
    if (sig.aborted) {
      promise.catch(() => {});
      return Promise.resolve({ aborted: true });
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => resolve({ aborted: true });
      sig.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (value) => {
          sig.removeEventListener('abort', onAbort);
          if (sig.aborted) resolve({ aborted: true });
          else resolve({ aborted: false, value });
        },
        (err) => {
          sig.removeEventListener('abort', onAbort);
          if (sig.aborted) resolve({ aborted: true });
          else reject(err);
        }
      );
    });
  };

  try {
    const prompt = validation.prompt!;

    const racedSwarm = await raceSwarmWithPause(
      deps.runSwarm({
        prompt: `Instrucțiune/Cod injectat de proprietar pentru clasa AI:\n${prompt}\n\nFiecare AI configurat scrie separat: 1) Cauza identificată, 2) Propunerea ta concretă, 3) Comentariu/Observație față de abordare. Scurt și la obiect.`,
        systemInstruction: 'Ești motorul central al clasei AI a Alexiei. Analizează solicitarea tehnic, fără secrete.',
        maxBudgetCalls: maxAllowedForRun,
        signal: pauseHandle.signal,
        attemptTracker,
      })
    );
    if (racedSwarm.aborted || pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled())) {
      const startedCalls = Math.min(maxAllowedForRun, Math.max(0, attemptTracker.count));
      const updatedBudgetPause = applyAtomicDelta(startedCalls);
      const pPause = await deps.persistSetting(
        'autonomous_daily_budget',
        JSON.stringify({ dateKey: todayKey, used: updatedBudgetPause }),
        { dateKey: todayKey, used: updatedBudgetPause },
        'autonomous_daily_budget'
      );
      res.status(409).json({
        success: false,
        abortedOnPause: true,
        budgetPersisted: pPause.dbOk,
        attemptedCallsCounted: startedCalls,
        budgetUsed: updatedBudgetPause,
        error: 'Instrucțiunea a fost oprită imediat pe Pauză; propunerea nu a fost salvată.',
      });
      return;
    }

    const swarmRes = racedSwarm.value;
    if (swarmRes.aborted || pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled())) {
      const startedCalls = Math.min(
        maxAllowedForRun,
        attemptTracker.count > 0 ? attemptTracker.count : Math.max(0, Number(swarmRes.attemptedCalls || 0))
      );
      const updatedBudgetPause = applyAtomicDelta(startedCalls);
      const pPause = await deps.persistSetting(
        'autonomous_daily_budget',
        JSON.stringify({ dateKey: todayKey, used: updatedBudgetPause }),
        { dateKey: todayKey, used: updatedBudgetPause },
        'autonomous_daily_budget'
      );
      res.status(409).json({
        success: false,
        abortedOnPause: true,
        budgetPersisted: pPause.dbOk,
        attemptedCallsCounted: startedCalls,
        budgetUsed: updatedBudgetPause,
        error: 'Instrucțiunea a fost oprită imediat pe Pauză; propunerea nu a fost salvată.',
      });
      return;
    }

    recordFactJournal('Clasa AI', 'runSwarm', `Motoare: ${(swarmRes.enginesUsed || []).join(', ') || swarmRes.modelUsed || 'necunoscut'} · ${prompt.length} bytes.`);

    const rawCountedCalls =
      attemptTracker.count > 0 ? attemptTracker.count : Math.max(0, Number(swarmRes.attemptedCalls || 0));
    const totalCountedCalls = Math.min(maxAllowedForRun, rawCountedCalls);
    const updatedBudget = applyAtomicDelta(totalCountedCalls);

    // Salvează persistent bugetul imediat și nu ignora rezultatul
    const pBudget = await deps.persistSetting(
      'autonomous_daily_budget',
      JSON.stringify({ dateKey: todayKey, used: updatedBudget }),
      { dateKey: todayKey, used: updatedBudget },
      'autonomous_daily_budget'
    );
    const warnings: string[] = [];
    if (!pBudget.dbOk) {
      const w = 'Salvare persistentă a bugetului în baza de date nereușită; păstrat în fallback local.';
      warnings.push(w);
      deps.logAction(`⚠️ ${w}`);
    }

    // Loghează doar mărimea și rezultatul, fără conținut brut sau secrete
    const logMessage = `🤖 Solicitare autonomă injectată procesată: ${prompt.length} bytes · Apeluri AI: ${totalCountedCalls} · Buget total: ${updatedBudget}/${deps.getBudgetLimit()}`;
    deps.logAction(logMessage);

    const realChecks = await deps.runCodeChecks();
    recordFactJournal('Clasa AI', 'runCodeChecks', realChecks.results.map((r) => `${r.check}:${r.status || (r.passed ? 'OK' : 'PICAT')}`).join(', '));
    const tRemy0 = Date.now();
    const allTestsPassed = !realChecks.hasFailed && !realChecks.hasUnverified;

    const remyVerdictStatus = allTestsPassed ? 'VERIFICAT' : realChecks.hasFailed ? 'PICAT' : 'NEVERIFICAT';
    recordFactJournal('Remy', 'remyVerdict', `Verdict ${remyVerdictStatus} (${realChecks.results.length} verificări).`);
    const remyExplanation = sanitizeTextForClassroom(
      allTestsPassed
        ? `VERIFICAT (Remy verificator subșef): Analiza instrucțiunii și testele codului existent au trecut (${realChecks.results.map((r) => r.check).join(', ')}). Propunerea rămâne NEVERIFICAT până la aprobarea explicită și aplicarea cu teste.`
        : realChecks.hasFailed
        ? `PICAT (Remy verificator subșef): Testele de verificare au detectat probleme.`
        : `NEVERIFICAT (Remy verificator subșef): Unele verificări nu au putut rula complet.`
    );

    // Sanitizare completă pentru textul roiului salvat în ciclu (ca în discuție)
    const cleanSwarmText = sanitizeTextForClassroom(swarmRes.text || '');
    const cleanTaskSummary = `Analiză autonomă la cerere (${prompt.length} bytes): ${swarmRes.enginesUsed?.length || 1} AI`;
    const cleanDiffSnippet = 'Nicio modificare de fișier directă propusă (propunere fără modificare aplicată)';

    if (pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled())) {
      res.status(409).json({
        success: false,
        abortedOnPause: true,
        attemptedCallsCounted: totalCountedCalls,
        budgetUsed: updatedBudget,
        error: 'Bau este pe Pauză — propunerea nu a fost salvată.',
      });
      return;
    }

    const verificationSnapshot = await deps.getHonestHealth();
    if (pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled())) {
      res.status(409).json({
        success: false,
        abortedOnPause: true,
        attemptedCallsCounted: totalCountedCalls,
        budgetUsed: updatedBudget,
        error: 'Bau este pe Pauză — propunerea nu a fost salvată.',
      });
      return;
    }

    // Discuție per AI în Clasa AI: fiecare AI configurat scrie separat cauza/propunerea, ceilalți comentează
    const createdDiscussions: ClassroomDiscussionItem[] = [];
    createdDiscussions.push(
      addClassroomDiscussion({
        sender: 'Alexandru (Catedră)',
        senderRole: 'Profesor & Coordonator',
        message: `Instrucțiune trimisă spre analiză autonomă (${prompt.length} bytes).`,
        isOwner: true,
      })
    );

    if (swarmRes.opinions && swarmRes.opinions.length > 0) {
      const proposerName = swarmRes.opinions[0].providerName || swarmRes.opinions[0].modelUsed || 'Primul AI';
      swarmRes.opinions.forEach((op, idx) => {
        const isProposer = idx === 0;
        const cleanOpText = sanitizeTextForClassroom(op.text);
        if (!cleanOpText) return;
        createdDiscussions.push(
          addClassroomDiscussion({
            sender: op.providerName || op.modelUsed || 'AI Clasa',
            senderRole: isProposer
              ? `${op.role || 'Bancă AI'} · Cauză & Propunere`
              : `${op.role || 'Bancă AI'} · Cauză, Propunere & Comentariu la ${proposerName}`,
            message: cleanOpText,
            verdict: 'NEVERIFICAT',
          })
        );
      });
    } else if (swarmRes.enginesUsed && swarmRes.enginesUsed.length > 0 && cleanSwarmText) {
      // Doar răspunsul real existent — FĂRĂ comentarii inventate pentru alte motoare fără răspuns propriu
      createdDiscussions.push(
        addClassroomDiscussion({
          sender: swarmRes.enginesUsed[0],
          senderRole: 'Bancă AI · Cauză & Propunere',
          message: cleanSwarmText,
          verdict: 'NEVERIFICAT',
        })
      );
    } else if (cleanSwarmText) {
      createdDiscussions.push(
        addClassroomDiscussion({
          sender: swarmRes.modelUsed || 'Roi AI (Clasa AI)',
          senderRole: 'Echipa AI (Bănci)',
          message: cleanSwarmText,
          verdict: 'NEVERIFICAT',
        })
      );
    }

    createdDiscussions.push(
      addClassroomDiscussion({
        sender: 'Remy Verificator (Subșef)',
        senderRole: 'Verificator Autonom',
        message: remyExplanation,
        verdict: 'NEVERIFICAT',
        proof: realChecks.results.map((r) => r.check).join(', '),
      })
    );

    const pClassroom = await deps.persistSetting(
      'autonomous_classroom_discussions',
      JSON.stringify(getClassroomDiscussions()),
      getClassroomDiscussions(),
      'autonomous_classroom_discussions'
    );
    if (!pClassroom.dbOk) {
      const w = 'Salvare persistentă a discuțiilor clasei în baza de date nereușită; păstrat în fallback local.';
      warnings.push(w);
      deps.logAction(`⚠️ ${w}`);
    }

    const respondedReal = (swarmRes.opinions || [])
      .filter((o) => Boolean(o?.text?.trim()))
      .flatMap((o) => [o.providerName, o.modelUsed].filter(Boolean));
    if (respondedReal.length === 0 && cleanSwarmText && swarmRes.enginesUsed?.length) {
      respondedReal.push(swarmRes.enginesUsed[0]);
    }

    // Calculează cinstit verificările de politică pe ieșirile reale salvate (niciodată true fix)
    const honestChecks = calculateHonestInjectionChecks({
      realChecks,
      enginesUsed: swarmRes.enginesUsed || [],
      knownConfiguredAis: deps.getKnownConfiguredAiNames(),
      respondedEngines: respondedReal,
      emittedOutputs: [
        logMessage,
        cleanTaskSummary,
        cleanSwarmText,
        cleanDiffSnippet,
        remyExplanation,
        ...createdDiscussions.map((d) => `${d.sender}: ${d.message}`),
      ],
      budgetUsedToday: updatedBudget,
      budgetLimit: deps.getBudgetLimit(),
      workspaceDir: deps.workspaceDir,
    });

    const newCycleId = `inj-${Date.now().toString(36)}`;
    const newCycle: any = {
      id: newCycleId,
      runAt: new Date().toISOString(),
      level: deps.getLevel(),
      budgetLimit: deps.getBudgetLimit(),
      budgetUsed: updatedBudget,
      verification: verificationSnapshot,
      repairs: [],
      teamProposal: {
        proposer: {
          engine: sanitizeTextForClassroom(swarmRes.modelUsed || 'Roi AI'),
          role: 'Propunere Injectată',
          output: cleanSwarmText,
          durationMs: 0,
        },
        reviewer: { engine: 'Remy', role: 'Verificator', output: remyExplanation, durationMs: 0 },
        safetyChecker: { engine: 'Confinement', role: 'Securitate', output: honestChecks.noSecretsInLogsPassed ? 'Verificat (curat)' : 'Alertă secret', durationMs: 0 },
        langChecker: { engine: 'TypeScript', role: 'Sintaxă', output: realChecks.hasFailed ? 'Eroare' : 'Verificat', durationMs: 0 },
        taskSummary: cleanTaskSummary,
        whatChanges: cleanSwarmText,
        why: 'Solicitare manuală de la catedră',
        filesTouched: [],
        riskLevel: 'low',
        targetFile: 'Sistem',
        diffSnippet: cleanDiffSnippet,
        safePatch: null,
        totalAiCallsAttempted: totalCountedCalls,
      },
      remyVerdict: {
        engine: 'Remy Verificator (Subșef Autonom)',
        verdict: 'NEVERIFICAT',
        status: remyVerdictStatus,
        proof: {
          testsRun: realChecks.results.map((r) => r.check),
          errorCode: realChecks.hasFailed ? 'EȘUAT' : null,
          verifiedAt: new Date().toISOString(),
        },
        explanation: remyExplanation,
        checks: honestChecks,
        durationMs: Date.now() - tRemy0,
      },
      testsPassed: allTestsPassed,
      dbPersistenceWarning: warnings.length > 0 ? warnings.join(' ') : null,
      approvalStatus: 'pending_user_approval',
      applied: false,
      rolledBack: false,
    };

    if (pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled())) {
      res.status(409).json({
        success: false,
        abortedOnPause: true,
        attemptedCallsCounted: totalCountedCalls,
        budgetUsed: updatedBudget,
        error: 'Bau este pe Pauză — propunerea nu a fost salvată.',
      });
      return;
    }

    deps.onCycleCreated(newCycle);

    res.json({
      success: true,
      instructionSize: prompt.length,
      budgetPersisted: pBudget.dbOk,
      dbPersistenceWarning: warnings.length > 0 ? warnings.join(' ') : null,
      swarmResult: {
        ok: Boolean(swarmRes.text),
        text: cleanSwarmText || 'Niciun răspuns de la AI.',
        modelUsed: swarmRes.modelUsed || 'Roi AI',
        enginesUsed: swarmRes.enginesUsed || [],
      },
      remyVerdict: {
        verdict: 'NEVERIFICAT',
        status: remyVerdictStatus,
        engine: 'Remy Verificator (Subșef Autonom)',
        explanation: remyExplanation,
        durationMs: Date.now() - tRemy0,
      },
      verification: realChecks,
      time: new Date().toISOString(),
    });
  } catch (e: any) {
    // DACĂ ROIUL CADE CU EROARE: apelurile încercate se numără cu plafon dur la limita zilnică și se salvează persistent
    const isPausedAbort = Boolean(e?.aborted || pauseHandle.signal.aborted || (deps.isBauEnabled && !deps.isBauEnabled()));
    const hasExplicitAttempted = typeof e?.attemptedCalls === 'number' && Number.isFinite(e.attemptedCalls);
    const rawAttemptedCalls =
      attemptTracker.count > 0
        ? attemptTracker.count
        : hasExplicitAttempted
        ? Math.max(0, e.attemptedCalls)
        : 0;
    const attemptedCalls = Math.min(maxAllowedForRun, rawAttemptedCalls);
    const updatedBudgetFail = applyAtomicDelta(attemptedCalls);

    const pFail = await deps.persistSetting(
      'autonomous_daily_budget',
      JSON.stringify({ dateKey: todayKey, used: updatedBudgetFail }),
      { dateKey: todayKey, used: updatedBudgetFail },
      'autonomous_daily_budget'
    );
    let persistWarn: string | null = null;
    if (!pFail.dbOk) {
      persistWarn = 'Salvare persistentă a bugetului după eșec în baza de date nereușită; păstrat în fallback local.';
      deps.logAction(`⚠️ ${persistWarn}`);
    }

    const sanitized = sanitizeProviderError(e?.message || 'Eroare necunoscută');
    res.status(isPausedAbort ? 409 : 500).json({
      success: false,
      abortedOnPause: isPausedAbort,
      budgetPersisted: pFail.dbOk,
      attemptedCallsCounted: attemptedCalls,
      budgetUsed: updatedBudgetFail,
      dbPersistenceWarning: persistWarn,
      error: isPausedAbort
        ? 'Execuția a fost oprită imediat pe Pauză; apelurile pornite au fost contorizate și propunerea nu a fost salvată.'
        : `Eroare la execuția instrucțiunii autonome: ${sanitized}`,
    });
  } finally {
    pauseHandle.cleanup();
    setIsInjectionRunning(false);
  }
}
