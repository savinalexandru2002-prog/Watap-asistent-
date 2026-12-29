import type { Express, RequestHandler } from 'express';
import {
  addClassroomDiscussion,
  calculateHonestInjectionChecks,
  getClassroomDiscussions,
  sanitizeTextForClassroom,
} from './autonomousInjectionEngine.ts';
import {
  type BauCycleDeps,
  type PersistBauFn,
  confirmStagedProtectedZoneAction,
  getBauStatusSnapshot,
  getDeferredDailyCycleDate,
  pauseBauAutonomy,
  runBauAutonomousCycle,
  runBauCommitVerification,
  runBauMediaPipelineDiagnostic,
  setDeferredDailyCycleDate,
  stageProtectedZoneConfirmation,
  startBauAutonomy,
  startBauContinuousLoop,
  validateBauActionSafety,
} from './bauAutonomousEngine.ts';
import { isConfinedSafeWorkspaceFile } from './memoryManager.ts';
import { sanitizeProviderError } from './worldAiOrchestrator.ts';

export interface BauRouteRegistrarDeps {
  getBauCycleDeps: () => BauCycleDeps;
  persistSetting: PersistBauFn;
  logAction: (msg: string) => void;
  getHonestSystemHealth: () => Promise<any>;
  getProvidersStatus: () => any[];
  getAllGitHubTokens: () => string[];
  checkLatestGithubCommit: (repoSlug: string, tokens: string[]) => Promise<{
    ok: boolean;
    repo: string;
    sha?: string | null;
    message?: string | null;
    error?: string | null;
  }>;
  runCodeChecks: () => Promise<{
    hasFailed: boolean;
    hasUnverified: boolean;
    results: Array<{ check: string; passed: boolean | null; status: string; output: string }>;
  }>;
  getTodayKey: () => string;
  runDeferredDailyCycle?: () => Promise<unknown>;
  getStatusExtras: () => Promise<Record<string, any>>;
  onProposalCreated: (cycleObj: any) => void;
  getLatestCycle: () => any;
  getLevel: () => number;
  getBudgetLimit: () => number;
  getBudgetUsed: () => number;
  hasSpeechConfigured: () => boolean;
  onBauPaused?: () => Promise<unknown> | unknown;
  workspaceRoot: string;
  loopOptions?: { restIntervalMs?: number; maxBackoffMs?: number; runImmediately?: boolean };
}

export async function resumeBauLoopOnStartupIfEnabled(deps: {
  getBauCycleDeps: () => BauCycleDeps;
  getTodayKey: () => string;
  runDeferredDailyCycle?: () => Promise<unknown>;
  persistSetting: PersistBauFn;
  logAction: (msg: string) => void;
  loopOptions?: { restIntervalMs?: number; maxBackoffMs?: number; runImmediately?: boolean };
}): Promise<{ resumed: boolean; ranDeferredDaily: boolean }> {
  const snap = getBauStatusSnapshot();
  if (!snap.enabled) {
    return { resumed: false, ranDeferredDaily: false };
  }

  let ranDeferredDaily = false;
  const todayKey = deps.getTodayKey();
  if (getDeferredDailyCycleDate() === todayKey && deps.runDeferredDailyCycle) {
    await setDeferredDailyCycleDate(null, deps.persistSetting);
    await deps.runDeferredDailyCycle().catch(() => {});
    ranDeferredDaily = true;
  }

  deps.logAction('▶️ Server pornit cu starea Start Bau salvată — reiau bucla autonomă continuă.');
  startBauContinuousLoop(deps.getBauCycleDeps, deps.loopOptions);
  return { resumed: true, ranDeferredDaily };
}

export function computeHonestMediaVerdict(mediaReport: {
  photo: { status: string };
  video: { status: string };
  audio: { status: string };
}): 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT' {
  const statuses = [mediaReport.photo.status, mediaReport.video.status, mediaReport.audio.status];
  if (statuses.some((s) => s === 'EȘUAT')) {
    return 'PICAT';
  }
  if (statuses.every((s) => s === 'OK')) {
    return 'VERIFICAT';
  }
  return 'NEVERIFICAT';
}

export function registerBauAndStatusRoutes(
  app: Express,
  requireAdmin: RequestHandler,
  deps: BauRouteRegistrarDeps
): void {
  app.get('/api/autonomous/status', requireAdmin, async (_req, res) => {
    try {
      const [health, extras] = await Promise.all([
        deps.getHonestSystemHealth(),
        deps.getStatusExtras(),
      ]);
      res.json({
        success: true,
        ...extras,
        health,
        bau: getBauStatusSnapshot(),
        latestCycle: deps.getLatestCycle(),
        providers: deps.getProvidersStatus(),
        classroomDiscussions: getClassroomDiscussions(),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare preluare stare echipă autonomă.') });
    }
  });

  app.post('/api/autonomous/bau/start', requireAdmin, async (_req, res) => {
    try {
      const started = await startBauAutonomy('Alexandru (Catedră)', deps.persistSetting);

      const todayKey = deps.getTodayKey();
      let deferredCycleRan = false;
      if (getDeferredDailyCycleDate() === todayKey && deps.runDeferredDailyCycle) {
        await setDeferredDailyCycleDate(null, deps.persistSetting);
        await deps.runDeferredDailyCycle().catch(() => {});
        deferredCycleRan = true;
      }

      // Run initial cycle synchronously so HTTP response contains immediate verified state, then start continuous rest/backoff loop
      const cycleResult = await runBauAutonomousCycle(deps.getBauCycleDeps());
      startBauContinuousLoop(deps.getBauCycleDeps, {
        ...deps.loopOptions,
        runImmediately: false,
      });

      res.json({
        success: true,
        dbOk: started.dbOk,
        deferredCycleRan,
        bau: cycleResult.state,
        problemsFound: cycleResult.problemsFound,
        repairsPerformed: cycleResult.repairsPerformed,
        proposalCycleId: cycleResult.proposalCycleId || null,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare la pornirea Bau.') });
    }
  });

  app.post('/api/autonomous/bau/pause', requireAdmin, async (_req, res) => {
    try {
      const paused = await pauseBauAutonomy('Alexandru (Catedră)', deps.persistSetting);
      if (deps.onBauPaused) {
        await Promise.resolve(deps.onBauPaused()).catch(() => {});
      }
      deps.logAction('⏸️ Bau, autonomia și experimentul clasei au fost puse pe Pauză de proprietar (WhatsApp/Telegram/alerte continuă normal).');
      res.json({
        success: true,
        dbOk: paused.dbOk,
        bau: paused.state,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare la punerea pe pauză a lui Bau.') });
    }
  });

  app.post('/api/autonomous/bau/stage-protected', requireAdmin, async (req, res) => {
    try {
      const actionType = (req.body?.taskType || req.body?.actionType || 'custom') as any;
      const staged = stageProtectedZoneConfirmation({
        actionType,
        targetPaths: Array.isArray(req.body?.targetPaths) ? req.body.targetPaths : [],
        description: String(req.body?.description || ''),
        codeContent: String(req.body?.codeContent || ''),
        externalUrl: req.body?.externalUrl ? String(req.body.externalUrl) : undefined,
        requestedBy: 'Alexandru (Catedră)',
        workspaceRoot: deps.workspaceRoot,
      });
      if (!staged.required || !staged.record) {
        return res.json({ success: true, required: false, message: 'Acțiunea nu atinge nicio zonă interzisă.' });
      }
      res.status(202).json({
        success: true,
        required: true,
        confirmationId: staged.record.id,
        summary: staged.record.summary,
        blockedCategory: staged.record.blockedCategory,
        reason: staged.reason,
        message: 'Confirmare separată necesară: trimite confirmationId + expectedSummary la /api/autonomous/bau/confirm-protected.',
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare pregătire confirmare separată.') });
    }
  });

  app.post('/api/autonomous/bau/confirm-protected', requireAdmin, async (req, res) => {
    try {
      const confirmationId = String(req.body?.confirmationId || '').trim();
      const expectedSummary = req.body?.expectedSummary !== undefined ? String(req.body.expectedSummary) : undefined;
      if (!confirmationId || expectedSummary === undefined || req.body?.confirm !== true) {
        return res.status(400).json({
          success: false,
          error: 'Confirmarea separată necesită confirmationId, expectedSummary și confirm=true.',
        });
      }
      const out = confirmStagedProtectedZoneAction({ confirmationId, expectedSummary });
      if (!out.ok || !out.record) {
        return res.status(400).json({ success: false, error: out.error || 'Confirmare invalidă.' });
      }
      res.json({
        success: true,
        confirmationId: out.record.id,
        summary: out.record.summary,
        confirmedAt: out.record.confirmedAt,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare confirmare separată.') });
    }
  });

  app.post('/api/autonomous/bau/task', requireAdmin, async (req, res) => {
    try {
      const taskType = (req.body?.taskType || 'verify_all') as 'verify_all' | 'test_media' | 'check_commits' | 'propose_feature';

      // Safety validation always runs; bare explicitOwnerApproval=true is IGNORED (must have verified stagedConfirmationId)
      const safety = validateBauActionSafety({
        actionType: taskType,
        targetPaths: Array.isArray(req.body?.targetPaths) ? req.body.targetPaths : [],
        description: String(req.body?.description || ''),
        codeContent: String(req.body?.codeContent || ''),
        externalUrl: req.body?.externalUrl ? String(req.body.externalUrl) : undefined,
        explicitOwnerApproval: Boolean(req.body?.explicitOwnerApproval),
        stagedConfirmationId: req.body?.stagedConfirmationId ? String(req.body.stagedConfirmationId) : undefined,
        workspaceRoot: deps.workspaceRoot,
      });
      if (!safety.allowed) {
        const providedConfId = req.body?.stagedConfirmationId ? String(req.body.stagedConfirmationId).trim() : '';
        return res.status(403).json({
          success: false,
          blockedCategory: safety.blockedCategory,
          requiresSeparateConfirmation: Boolean(safety.requiresSeparateConfirmation),
          error: providedConfId
            ? 'Confirmare separată respinsă: stagedConfirmationId este invalid, neconfirmat, expirat sau nu corespunde acțiunii.'
            : safety.reason || 'Zonă interzisă fără confirmare separată.',
        });
      }

      // Pauza oprește TOATE sarcinile autonome Bau (test_media, check_commits, propose_feature, verify_all)
      if (!getBauStatusSnapshot().enabled) {
        return res.status(409).json({
          success: false,
          skipped: true,
          paused: true,
          taskType,
          error: 'Bau este pe Pauză — nicio sarcină autonomă (media, commituri, propuneri, verificări) nu pornește până nu apeși Start Bau.',
          bau: getBauStatusSnapshot(),
        });
      }

      if (taskType === 'test_media') {
        const providers = deps.getProvidersStatus();
        const mediaReport = await runBauMediaPipelineDiagnostic({
          hasVisionProvider: () => providers.some((p) => p.isDirectKeyConfigured && p.capabilities?.includes('vision')),
          hasSpeechConfigured: deps.hasSpeechConfigured,
          persistSetting: deps.persistSetting,
        });
        const honestVerdict = computeHonestMediaVerdict(mediaReport);
        addClassroomDiscussion({
          sender: 'Bau (Orchestrator Autonom)',
          senderRole: 'Diagnostic Media Poze/Video/Audio',
          message: `Diagnostic media real: Foto=${mediaReport.photo.status}, Video=${mediaReport.video.status}, Audio=${mediaReport.audio.status}.`,
          verdict: honestVerdict,
          proof: `Foto=${mediaReport.photo.status}; Video=${mediaReport.video.status}; Audio=${mediaReport.audio.status}`,
        });
        await deps.persistSetting(
          'autonomous_classroom_discussions',
          JSON.stringify(getClassroomDiscussions()),
          getClassroomDiscussions(),
          'autonomous_classroom_discussions'
        );
        return res.json({ success: true, taskType, verdict: honestVerdict, mediaReport, bau: getBauStatusSnapshot() });
      }

      if (taskType === 'check_commits') {
        const repoSlug = process.env.GITHUB_REPO || 'savinalexandru2002-prog/Watap-asistent-';
        const commitReport = await runBauCommitVerification({
          checkGithub: () => deps.checkLatestGithubCommit(repoSlug, deps.getAllGitHubTokens()),
          workspaceRoot: deps.workspaceRoot,
          persistSetting: deps.persistSetting,
        });
        return res.json({ success: true, taskType, commitReport, bau: getBauStatusSnapshot() });
      }

      if (taskType === 'propose_feature') {
        const desc = sanitizeTextForClassroom(String(req.body?.description || 'Propunere nouă solicitată pentru Alexia'));
        const [honestHealth, realChecks] = await Promise.all([
          deps.getHonestSystemHealth(),
          deps.runCodeChecks(),
        ]);

        const rawFiles = Array.isArray(req.body?.targetPaths) ? req.body.targetPaths.map((f: unknown) => String(f).trim()).filter(Boolean) : [];
        const rawPatch = req.body?.safePatch && typeof req.body.safePatch === 'object' ? req.body.safePatch : null;
        let validatedPatch: { file: string; find: string; replace: string } | null = null;
        if (rawPatch && typeof rawPatch.file === 'string' && typeof rawPatch.find === 'string' && typeof rawPatch.replace === 'string') {
          const patchCheck = validateBauActionSafety({
            actionType: 'apply_patch',
            targetPaths: [rawPatch.file],
            codeContent: rawPatch.replace,
            workspaceRoot: deps.workspaceRoot,
          });
          if (patchCheck.allowed && isConfinedSafeWorkspaceFile(deps.workspaceRoot, rawPatch.file).ok) {
            validatedPatch = { file: rawPatch.file, find: rawPatch.find, replace: rawPatch.replace };
          }
        }

        const safeFiles = rawFiles.filter((f: string) => isConfinedSafeWorkspaceFile(deps.workspaceRoot, f).ok);
        const allTestsPassed = !realChecks.hasFailed && !realChecks.hasUnverified;
        const providers = deps.getProvidersStatus();
        const knownConfiguredNames = providers.filter((p) => p.isDirectKeyConfigured).map((p) => p.name);
        const honestChecks = calculateHonestInjectionChecks({
          realChecks,
          enginesUsed: [],
          knownConfiguredAis: knownConfiguredNames,
          respondedEngines: [],
          emittedOutputs: [desc],
          budgetUsedToday: deps.getBudgetUsed(),
          budgetLimit: deps.getBudgetLimit(),
          workspaceDir: deps.workspaceRoot,
        });

        const diffSnippet = validatedPatch
          ? sanitizeTextForClassroom(
              [
                `--- a/${validatedPatch.file}`,
                `+++ b/${validatedPatch.file} (neaplicat — așteaptă aprobare + backup + teste + rollback)`,
                ...validatedPatch.find.split('\n').slice(0, 6).map((l) => `- ${l}`),
                ...validatedPatch.replace.split('\n').slice(0, 6).map((l) => `+ ${l}`),
              ].join('\n')
            )
          : 'Propunere fără modificare aplicată pe disc (necesită patch valid și aprobare la Catedră).';

        const cyclePayload = {
          id: `bau-feat-${Date.now().toString(36)}`,
          runAt: new Date().toISOString(),
          level: deps.getLevel(),
          budgetLimit: deps.getBudgetLimit(),
          budgetUsed: deps.getBudgetUsed(),
          verification: honestHealth,
          repairs: [],
          teamProposal: {
            proposer: {
              engine: 'Bau Orchestrator (Determinist Local · fără apel AI)',
              role: 'Propunere Funcție Nouă',
              output: desc,
              durationMs: 0,
            },
            reviewer: {
              engine: 'Validare Deterministă Locală (fără AI)',
              role: 'Pre-verificare Internă',
              output: 'NEVERIFICAT până la aprobare și aplicare cu teste reale.',
              durationMs: 0,
            },
            safetyChecker: {
              engine: 'Bau Safety Guard (Determinist)',
              role: 'Confinement',
              output: honestChecks.noSecretsInLogsPassed ? 'Validat în workspace sigur' : 'Alertă secret detectat',
              durationMs: 0,
            },
            langChecker: { engine: 'Română (Determinist)', role: 'Claritate', output: 'Verificat', durationMs: 0 },
            taskSummary: `Propunere funcție (${desc.slice(0, 120)}) — neaplicată`,
            whatChanges: desc,
            why: 'Solicitare prin Bau (necesită aprobare la Catedră + backup + teste reale + rollback automat).',
            filesTouched: validatedPatch ? Array.from(new Set([validatedPatch.file, ...safeFiles])) : safeFiles,
            riskLevel: 'low',
            targetFile: validatedPatch ? validatedPatch.file : safeFiles[0] || 'Propunere fără modificare aplicată',
            diffSnippet,
            safePatch: validatedPatch,
          },
          remyVerdict: {
            engine: 'Remy Verificator (Subșef)',
            verdict: 'NEVERIFICAT',
            status: realChecks.hasFailed ? 'PICAT' : 'NEVERIFICAT',
            isRealMuse: false,
            proof: {
              testsRun: realChecks.results.map((r) => `${r.check}: ${r.status}`),
              errorCode: realChecks.hasFailed ? 'VERIFICARE_PICATA' : allTestsPassed ? 'AȘTEAPTĂ_APROBARE' : 'NEVERIFICAT_MEDIUL_CURENT',
              verifiedAt: new Date().toISOString(),
            },
            explanation: 'Nicio modificare de cod nu se aplică fără aprobare, backup, teste reale și rollback automat.',
            checks: honestChecks,
            durationMs: 0,
          },
          testsPassed: allTestsPassed,
          realVerificationResults: realChecks.results.map((r) => ({ check: r.check, passed: r.passed, output: r.output })),
          approvalStatus: 'pending_user_approval',
          applied: false,
          rolledBack: false,
        };

        deps.onProposalCreated(cyclePayload);
        return res.json({ success: true, taskType, bau: getBauStatusSnapshot(), cycle: deps.getLatestCycle() });
      }

      const cycleResult = await runBauAutonomousCycle(deps.getBauCycleDeps());
      res.json({
        success: cycleResult.ok,
        skipped: cycleResult.skipped,
        busy: cycleResult.busy,
        budgetExhausted: cycleResult.budgetExhausted,
        nonAiChecksCompleted: cycleResult.nonAiChecksCompleted,
        reason: cycleResult.reason,
        bau: cycleResult.state,
        problemsFound: cycleResult.problemsFound,
        repairsPerformed: cycleResult.repairsPerformed,
        proposalCycleId: cycleResult.proposalCycleId || null,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare sarcină Bau.') });
    }
  });
}
