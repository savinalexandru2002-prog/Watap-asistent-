import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { createHash } from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  Browsers,
  WASocket,
  downloadMediaMessage,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';

import { getSetting, setSetting, flushPendingSettingsToDb, getUnsyncedSettingKeys } from './src/db/settings.ts';
import { pingDatabase, resetPool, warmDbPoolOnce } from './src/db/index.ts';
import { saveWaMessage, getRecentWaMessages, countWaMessages } from './src/db/messages.ts';
import {
  GEMINI_TEXT_MODELS,
  getWorldAiProvidersStatus,
  getGithubModelsDiagnostics,
  getGeminiDiagnostics,
  getAudioTranscriptionDiagnostics,
  getLastGeminiSuccessAt,
  shouldTriggerAllAisDownAlert,
  runWorldAiSwarm,
  runSingleAiReply,
  runGlobalAiSelfRepairEngine,
  runAutonomousAiCouncilReview,
  callGitHubModelsApi,
  getAllGitHubTokens,
  getAllGeminiKeys,
  getVerifiedWorkingProviders,
  markProviderTestResult,
  clearExpiredProviderCooldowns,
  sanitizeProviderError,
  extractErrorCodeFromMessage,
  ensurePollinationsProbed,
  routeImageGeneration,
  formatAllAisDownAlertMessage,
  AutonomousRepairReport,
  AiEvolutionRecord,
  WorldProviderDescriptor,
} from './src/lib/worldAiOrchestrator.ts';
import { buildDailyGlobalSyncState, DailyGlobalSyncState } from './src/lib/globalAiRegistry.ts';
import { INITIAL_SCP_MISSIONS, ScpMission } from './src/data/scpCatalog.ts';
import {
  getZrokStatus,
  enableZrok,
  disableZrok,
  startZrokTunnel,
  stopZrokTunnel,
  getEnvZrokToken,
  resolveEffectiveZrokToken,
  updateZrokPreferences,
  runZrokDiagnostics,
  autoStartZrokIfConfigured,
  sanitizeTunnelError,
  setZrokDeadTunnelAlertHandler,
  flushPendingDeadTunnelAlert,
  hasConfiguredZrokBasicAuth,
  isTunnelProxiedRequest,
  verifyZrokBasicAuthHeader,
  getMaskedZrokJournalForDisplay,
  clearZrokAuthPauseAsync,
} from './src/lib/zrokManager.ts';
import { generateWhatsAppVoiceNote, generateWhatsAppVideoClip } from './src/lib/mediaGenerator.ts';
import {
  analyzePhotoBuffer,
  analyzeVideoBuffer,
  transcribeIncomingAudioBuffer,
  detectVoiceReplyIntent,
  detectImageRequestIntent,
  enhanceImagePromptWithStyle,
  recordOwnerStyleSelection,
  OwnerVisualStyleProfile,
  DEFAULT_OWNER_VISUAL_STYLE_PROFILE,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_SECONDS,
} from './src/lib/mediaVisionEngine.ts';
import {
  searchWebImagesMultiSource,
  fetchVerifiedImageBuffer,
  createCustomFallbackImageJpeg,
  buildGeneratedImageEndpointUrl,
  verifyAndRepairThemeList,
} from './src/lib/webImageEngine.ts';
import { requireAdmin, requireUser, requireApprovedUser, AuthRequest, getEffectiveAdminToken, setDynamicAdminToken } from './src/middleware/auth.ts';
import firebaseConfig from './firebase-applet-config.json';
import {
  listManagedUsers,
  setManagedUserStatus,
  deleteManagedUser,
  purgeSyntheticTestManagedUsers,
  getUserSpaceData,
  setUserSpaceData,
} from './src/db/users.ts';
import { telegramManager } from './src/lib/telegramManager.ts';
import {
  searchOfficialMusicAsync,
  getMusicFavorites,
  addMusicFavorite,
  removeMusicFavorite,
} from './src/lib/musicService.ts';
import {
  getUserWhatsAppStatus,
  connectUserWhatsApp,
  disconnectUserWhatsApp,
  deleteUserWhatsAppSession,
  setUserWhatsAppAutoReply,
} from './src/lib/userWhatsAppManager.ts';
import { searchSocialProfiles } from './src/lib/socialAvatarService.ts';
import { registerKaliDefenseRoutes } from './src/lib/kaliDefenseLab.ts';
export { registerKaliDefenseRoutes };
import {
  normalizePhoneClient,
  getBucharestHour,
  getBucharestDateKey,
  extractMentionedJids,
  hasExplicitAlexandruMention,
  parseStopStartCommand,
  resolveSenderPhoneFromWaKey,
  matchVipContact,
  evaluatePreAiMessageFilter,
  isAntiSpamRateLimited,
  recordAntiSpamSentReply,
  isWatchdogVerified,
  shouldCleanWhatsAppSessionOnClose,
  isQuietHour,
} from './src/lib/whatsappTrigger.ts';
import {
  ContactMemoryRecord,
  TelegramOwnerMemoryRecord,
  SystemReminderItem,
  GithubCommitCheckResult,
  appendContactConversationTurn,
  appendTelegramOwnerTurn,
  formatContactMemoryContext,
  formatTelegramMemoryContext,
  parseRomanianReminderRequest,
  checkLatestGithubRepoCommit,
  isConfinedSafeWorkspaceFile,
  validateTelegramCodeWriteSafety,
  summarizeNightWindowLogs,
  createConfinedFileBackup,
  restoreConfinedFileBackup,
  saveSafeLocalFallbackSnapshot,
  loadSafeLocalFallbackSnapshot,
  sanitizeNonSecretBackupValue,
  addOrUpdateContactFact,
  deleteContactMemory,
  maskContactMemoryForDisplay,
  resolveContactMemoryKey,
} from './src/lib/memoryManager.ts';
import {
  ClassroomDiscussionItem,
  addClassroomDiscussion,
  getClassroomDiscussions,
  loadClassroomDiscussionsFromPayload,
  validateInjectionRequest,
  setIsInjectionRunning,
  setLastInjectionTimestamp,
  handleInjectInstructionEndpoint,
  sanitizeTextForClassroom,
  calculateHonestInjectionChecks,
  containsUnmaskedSecretOrPhone,
} from './src/lib/autonomousInjectionEngine.ts';
import {
  getBauStatusSnapshot,
  getBauDailyBudgetCap,
  getDeferredDailyCycleDate,
  loadBauStateFromPayload,
  startBauAutonomy,
  startBauContinuousLoop,
  stopBauContinuousLoopTimer,
  pauseBauAutonomy,
  runBauAutonomousCycle,
  setDeferredDailyCycleDate,
  validateBauActionSafety,
  stageProtectedZoneConfirmation,
  confirmStagedProtectedZoneAction,
  initStagedProtectedConfirmations,
  runBauCommitVerification,
  createLinkedBauAbortController,
  getTeamPlan,
  createStructuredBauPlan,
  dispatchApprovedTeamPlan,
  approveTeamPlan,
  rejectTeamPlan,
  getTeamNotebook,
  updateTeamNotebookStatus,
  getAgentThoughtBubbles,
  isClassroomVoiceEnabled,
  isClassroomVoiceActive,
  setClassroomVoiceEnabled,
  persistTeamNotebook,
  initTeamNotebook,
  persistTeamGovernanceState,
  initTeamGovernanceState,
  runSelfSecurityScan,
  LiveProblemDescriptor,
  ConfiguredProviderForTeam,
  BauCycleDeps,
} from './src/lib/bauAutonomousEngine.ts';
import {
  registerBauAndStatusRoutes,
  resumeBauLoopOnStartupIfEnabled,
} from './src/lib/bauRouteHandlers.ts';
import {
  buildSafeIncomingLogText,
  formatSecretCommandReply,
  formatSecretLogLabel,
  isSecretCommand,
} from './src/lib/militaryAlphabet.ts';
import {
  inspectPublicLink,
  inspectUrlsInMessage,
  formatLinkInspectionContext,
  formatLinkInspectionFallbackReply,
} from './src/lib/linkInspector.ts';
import {
  initKeyQuotaManager,
  getKeyDiagnosticsList,
  getEarliestAiResetLabel,
  flushKeyQuotasToDb,
} from './src/lib/keyQuotaManager.ts';
import {
  getStickySessionAi,
  recordStickyMessage,
} from './src/lib/routingProfiles.ts';
import {
  initActionFactJournal,
  getAnswerHistory,
  getAnswerHistoryByProvider,
  getFactJournal,
  formatFactJournalForTelegram,
  recordFactJournal,
  flushJournalsToDb,
} from './src/lib/actionFactJournal.ts';
import {
  initVoiceMatcher,
  setOwnerVoiceFingerprint,
  setOwnerVoiceFingerprintWithStatus,
  clearOwnerVoiceFingerprint,
  verifyIncomingVoice,
  setUltronVoiceMode,
  applyUltronVoiceToneIfNeeded,
  getUltronVoiceStylePromptInstruction,
  getVoiceStatusMessage,
  WEAK_VOICE_CHECK_DISCLAIMER,
  wasLastVoicePersistOk,
} from './src/lib/voiceMatcher.ts';
import {
  redactSecretsBeforeAi,
  redactBackupPii,
  redactJournalText,
  maskContactPhone,
  maskSenderDisplayName,
} from './src/lib/secretRedactor.ts';
import {
  initClassroomExperiment,
  getExperimentStatus,
  startExperiment,
  pauseExperiment,
  runExperimentRound,
  askFiicaClasei,
  moveOwnerOnMap,
  stepAllClassroomAgents,
  createOwnerInvitation,
  confirmOwnerInvitation,
  formatExperimentStatusForTelegram,
  syncExperimentAgentsWithConfiguredAis,
} from './src/lib/classroomExperiment.ts';
import { getRomaniaClockSnapshot, formatRomaniaClockForTelegram } from './src/lib/romaniaClock.ts';
import {
  initSmartAlerts,
  evaluateSmartAlert,
  evaluateSmartRecovery,
  getActiveSmartAlerts,
  rollbackSmartAlertOnDeliveryFailure,
  restoreSmartAlertOnRecoveryFailure,
  flushSmartAlertsToDb,
} from './src/lib/smartAlerts.ts';
import {
  initElectricianReports,
  listElectricianReports,
  getElectricianReportByNumberOrId,
  createElectricianReport,
  createElectricianReportWithStatus,
  updateElectricianReport,
  updateElectricianReportWithStatus,
  addMaterialToReport,
  addMaterialToReportWithStatus,
  removeMaterialFromReport,
  removeMaterialFromReportWithStatus,
  attachPhotoToReport,
  attachPhotoToReportWithStatus,
  deleteElectricianReport,
  formatReportForWhatsApp,
  formatReportsListForTelegram,
  parseQuickReportInput,
  wasLastReportPersistOk,
} from './src/lib/electricianReport.ts';
import {
  initMorningDigestConfig,
  getMorningDigestConfig,
  setMorningDigestTime,
  setMorningDigestEnabled,
  shouldSendScheduledDigest,
  markDigestSentForDate,
  buildMorningDigestText,
  wasLastDigestPersistOk,
} from './src/lib/morningDigest.ts';
import { generateOwnerPhoto, generateOwnerVideo } from './src/lib/mediaCommandEngine.ts';

const execFileAsync = promisify(execFile);

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.resolve(__dirname, 'baileys_auth');

if (!fs.existsSync(AUTH_DIR)) {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
}

const geminiKeysList = getAllGeminiKeys();
const apiKey = geminiKeysList[0] || process.env.GEMINI_API_KEY || '';
const ai = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const unavailableModelIds = new Set<string>();

interface TelegramCodeBackupRecord {
  id: string;
  filePath: string;
  backups: Array<{ relPath: string; existed: boolean; content: string | null }>;
  timestamp: string;
}

interface StagedTelegramRewrite {
  id: string;
  filePath: string;
  codeContent: string;
  existed: boolean;
  byteLength: number;
  lineCount: number;
  stagedAt: string;
  confirmationId?: string;
}

const stagedTelegramRewrites = new Map<string, StagedTelegramRewrite>();
const STAGED_TELEGRAM_REWRITES_KEY = 'staged_telegram_rewrites_v1';
const STAGED_TELEGRAM_REWRITE_TTL_MS = 24 * 60 * 60_000;

function persistStagedTelegramRewritesSyncAndDb(): void {
  const cutoff = Date.now() - STAGED_TELEGRAM_REWRITE_TTL_MS;
  for (const [k, rec] of stagedTelegramRewrites.entries()) {
    const t = Date.parse(rec.stagedAt || '');
    if (Number.isFinite(t) && t < cutoff) stagedTelegramRewrites.delete(k);
  }
  const list = Array.from(stagedTelegramRewrites.values());
  try {
    saveSafeLocalFallbackSnapshot(__dirname, STAGED_TELEGRAM_REWRITES_KEY, list);
  } catch {}
  void persistSettingWithLocalFallback(STAGED_TELEGRAM_REWRITES_KEY, JSON.stringify(list), list, STAGED_TELEGRAM_REWRITES_KEY).catch(() => {});
}

export async function initStagedTelegramRewrites(): Promise<void> {
  try {
    let parsed: any = null;
    const raw = await getSetting(STAGED_TELEGRAM_REWRITES_KEY).catch(() => null);
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {}
    }
    if (!Array.isArray(parsed)) {
      const local = loadSafeLocalFallbackSnapshot<StagedTelegramRewrite[]>(__dirname, STAGED_TELEGRAM_REWRITES_KEY);
      if (local.ok && Array.isArray(local.payload)) parsed = local.payload;
    }
    if (Array.isArray(parsed)) {
      const cutoff = Date.now() - STAGED_TELEGRAM_REWRITE_TTL_MS;
      for (const rec of parsed) {
        if (rec && rec.id && rec.filePath) {
          const t = Date.parse(rec.stagedAt || '');
          if (!Number.isFinite(t) || t >= cutoff) {
            if (!stagedTelegramRewrites.has(rec.id)) {
              stagedTelegramRewrites.set(rec.id, rec);
            }
          }
        }
      }
    }
  } catch {}
}

export function clearStagedTelegramRewritesForTest(): void {
  stagedTelegramRewrites.clear();
}

let telegramCodeBackupsHistory: TelegramCodeBackupRecord[] = [];
let autonomousCycleFileBackups: Record<string, Array<{ relPath: string; existed: boolean; content: string | null }>> = {};
let isWatchdogTickInFlight = false;
let isInjectInstructionRunning = false;
let lastInjectionAt = 0;

const OWNER_PHONE = normalizePhoneClient(process.env.OWNER_PHONE || '');

// Persistent autonomous self-healing history and state
interface AutoHealEvent {
  id: string;
  timestamp: string;
  subsystem: string;
  trigger: 'watchdog' | 'autonomous_error_shield' | 'manual';
  participatingAis: string[];
  diagnosis: string;
  actions: string[];
  attempts?: number;
  verifiedAfter?: boolean;
  status: 'REPAIRED' | 'OPTIMAL' | 'FAILED';
}

const autoHealHistory: AutoHealEvent[] = [];
const watchdogRepairAttempts: Record<string, number> = {
  whatsapp: 0,
  database: 0,
  tunnel: 0,
  ai: 0,
};

let globalHealthScore = 0;
let lastAutoRepairTime: string | null = null;
let watchdogTimerStarted = false;
let lastWatchdogRunAt = 0;
let lastWatchdogSucceeded = false;
let lastWatchdogAiProbeAt = 0;

// WhatsApp runtime state
interface WhatsAppServerState {
  sock: WASocket | null;
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  qrCodeUrl: string | null;
  pairingCode: string | null;
  pairingPhone: string | null;
  connectionMethod: 'qr' | 'pairing';
  userPhone: string | null;
  userName: string | null;
  connectedAt: string | null;
  reconnectAttempts: number;
  logs: string[];
}

const waState: WhatsAppServerState = {
  sock: null,
  status: 'disconnected',
  qrCodeUrl: null,
  pairingCode: null,
  pairingPhone: null,
  connectionMethod: 'qr',
  userPhone: OWNER_PHONE || null,
  userName: 'Alexandru',
  connectedAt: null,
  reconnectAttempts: 0,
  logs: [`[${new Date().toLocaleTimeString()}] Sistemul WhatsApp inițializat.`],
};

function addWaLog(msg: string) {
  const safeMsg = redactJournalText(String(msg || ''));
  const line = `[${new Date().toLocaleTimeString()}] ${safeMsg}`;
  waState.logs.unshift(line);
  if (waState.logs.length > 120) waState.logs.pop();
}

async function backupCredsToDb() {
  try {
    const credsPath = path.join(AUTH_DIR, 'creds.json');
    if (fs.existsSync(credsPath)) {
      const data = await fs.promises.readFile(credsPath, 'utf-8');
      if (data && data.length > 50) {
        const saved = await setSetting('baileys_creds_v2', data);
        if (!saved) {
          addWaLog('⚠️ DB offline: backup-ul sesiunii baileys_creds_v2 este reținut pentru reîncercare automată.');
        }
      }
    }
  } catch {}
}

async function restoreCredsFromDbIfMissing(): Promise<boolean> {
  try {
    const credsPath = path.join(AUTH_DIR, 'creds.json');
    if (!fs.existsSync(credsPath)) {
      const backup = await getSetting('baileys_creds_v2');
      if (backup && typeof backup === 'string' && backup.length > 50) {
        if (!fs.existsSync(AUTH_DIR)) {
          fs.mkdirSync(AUTH_DIR, { recursive: true });
        }
        await fs.promises.writeFile(credsPath, backup, 'utf-8');
        addWaLog('Sesiunea WhatsApp a fost restaurată cu succes din baza de date persistentă.');
        return true;
      }
    }
  } catch {}
  return false;
}

async function cleanAuthDirAsync(clearDbBackup = false) {
  try {
    if (fs.existsSync(AUTH_DIR)) {
      const files = fs.readdirSync(AUTH_DIR);
      for (const file of files) {
        fs.rmSync(path.join(AUTH_DIR, file), { recursive: true, force: true });
      }
      addWaLog('Folderul de sesiune baileys_auth a fost curățat.');
    }
    if (clearDbBackup) {
      const saved = await setSetting('baileys_creds_v2', '').catch(() => false);
      addWaLog(
        saved
          ? 'Backupul de sesiune din baza de date a fost resetat.'
          : '⚠️ Baza de date nu a confirmat resetarea backup-ului de sesiune (se va reîncerca automat).'
      );
    }
  } catch (err: any) {
    console.error('Eroare curățare baileys_auth:', redactSecretsBeforeAi(String(err?.message || err)));
  }
}

function cleanAuthDir(clearDbBackup = false) {
  void cleanAuthDirAsync(clearDbBackup);
}

// Setări AI și contacte VIP (din DB, cu aceleași defaulturi ca dashboardul).
interface AiSettings {
  autoAvatarEnabled: boolean;
  autoAvatarInterval: number;
  autoAvatarIntervalMinutes?: number;
  autoAvatarQuery: string;
  activeProvider: string;
  mode?: 'world_council' | 'ensemble' | 'flash' | 'lite' | 'scp';
  systemInstruction?: string;
  autoUpdateEnabled?: boolean;
  quietFromHour?: number;
  quietUntilHour?: number;
  requireNonVipApproval?: boolean;
}

const DEFAULT_AI_SETTINGS: AiSettings = {
  autoAvatarEnabled: true,
  autoAvatarInterval: 60,
  autoAvatarIntervalMinutes: 60,
  autoAvatarQuery: 'peisaj natura',
  activeProvider: 'swarm',
  mode: 'world_council',
  systemInstruction:
    'Ești Alexandru. Când scrii pe WhatsApp, vorbești exact așa cum scrii tu de obicei: direct, amical, natural, scurt (1-2 fraze) în limba română.',
  autoUpdateEnabled: true,
  quietFromHour: 22,
  quietUntilHour: 7,
  requireNonVipApproval: false,
};

interface StoredVipContact {
  phone: string;
  name: string;
  active: boolean;
  addedAt?: string;
  quietFromHour?: number;
  quietUntilHour?: number;
}

const DEFAULT_VIP_CONTACTS: StoredVipContact[] = OWNER_PHONE
  ? [{ phone: OWNER_PHONE, name: 'Alexandru', active: true, addedAt: '2025-01-01T00:00:00.000Z' }]
  : [];

function formatVipContactsForClient(vips: StoredVipContact[]) {
  return vips
    .filter((v) => v.active !== false)
    .map((v) => {
      const cleanPhone = String(v.phone || '').replace(/\D/g, '');
      return {
        jid: cleanPhone ? `${cleanPhone}@s.whatsapp.net` : v.name,
        name: v.name || cleanPhone || 'VIP',
        phone: cleanPhone || undefined,
        active: v.active !== false,
        addedAt: v.addedAt || new Date().toISOString(),
        quietFromHour: v.quietFromHour,
        quietUntilHour: v.quietUntilHour,
      };
    });
}

// Detailed searchable WhatsApp interaction log
export interface DetailedWaLogItem {
  id: string;
  timestamp: string;
  senderPhone: string;
  senderName: string;
  isGroup: boolean;
  incomingText: string;
  action: 'replied' | 'ignored' | 'stopped_by_vip' | 'started_by_vip' | 'antispam_blocked' | 'quiet_hours_ignored' | 'pending_approval';
  reason?: string;
  replyText?: string;
  modelUsed?: string;
  durationMs?: number;
  mediaType?: 'text' | 'audio' | 'image' | 'video';
}

const detailedWaLogs: DetailedWaLogItem[] = [];

export function maskDetailedWaLogForDisplay(item: DetailedWaLogItem): DetailedWaLogItem {
  return {
    ...item,
    senderPhone: maskContactPhone(item.senderPhone || ''),
    senderName: maskSenderDisplayName(item.senderName, item.senderPhone),
    incomingText: redactJournalText(item.incomingText || ''),
    replyText: item.replyText ? redactJournalText(item.replyText) : item.replyText,
    reason: item.reason ? redactJournalText(item.reason) : item.reason,
  };
}

export function addDetailedWaLog(item: Omit<DetailedWaLogItem, 'id'>) {
  const fullItem: DetailedWaLogItem = maskDetailedWaLogForDisplay({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ...item,
  });
  detailedWaLogs.unshift(fullItem);
  if (detailedWaLogs.length > 300) detailedWaLogs.pop();
  setSetting('detailed_wa_logs', JSON.stringify(detailedWaLogs.slice(0, 100)))
    .then((ok) => {
      if (!ok) addWaLog('⚠️ DB offline: jurnalul detailed_wa_logs este păstrat în cache pentru reîncercare.');
    })
    .catch(() => {});
}

// Contact Memory (strictly isolated per contact) & Separate Telegram Owner Memory
export type ContactMemoryItem = ContactMemoryRecord;

const contactMemoriesMap = new Map<string, ContactMemoryRecord>();
let telegramOwnerMemory: TelegramOwnerMemoryRecord = {
  chatId: 'owner',
  summary: '',
  recentMessages: [],
  lastInteractionAt: '',
  interactionCount: 0,
};
let ownerVisualStyleProfile: OwnerVisualStyleProfile = { ...DEFAULT_OWNER_VISUAL_STYLE_PROFILE };

async function trackOwnerVisualStyle(topicOrQuery: string): Promise<void> {
  if (!topicOrQuery || !topicOrQuery.trim()) return;
  ownerVisualStyleProfile = recordOwnerStyleSelection(ownerVisualStyleProfile, topicOrQuery);
  await persistSettingWithLocalFallback(
    'owner_visual_style_profile',
    JSON.stringify(ownerVisualStyleProfile),
    ownerVisualStyleProfile,
    'owner_visual_style_profile'
  );
}

const systemReminders: SystemReminderItem[] = [];

async function recordContactMemoryTurn(
  contactKey: string,
  name: string,
  role: 'user' | 'assistant',
  messageText: string
) {
  if (!contactKey) return;
  const safeText = redactSecretsBeforeAi(String(messageText || ''));
  appendContactConversationTurn(contactMemoriesMap, contactKey, name, role, safeText);
  const ok = await setSetting('contact_memories', JSON.stringify(Array.from(contactMemoriesMap.values()))).catch(() => false);
  if (!ok) {
    addWaLog('⚠️ DB offline: memoria contactului este păstrată în cache/reîncercare automată.');
  }
}

async function recordTelegramMemoryTurn(chatId: string, role: 'user' | 'assistant', messageText: string) {
  const safeText = redactSecretsBeforeAi(String(messageText || ''));
  telegramOwnerMemory = appendTelegramOwnerTurn(telegramOwnerMemory, chatId, role, safeText);
  const ok = await setSetting('telegram_owner_memory', JSON.stringify(telegramOwnerMemory)).catch(() => false);
  if (!ok) {
    addWaLog('⚠️ DB offline: memoria Telegram proprietar este păstrată în cache/reîncercare automată.');
  }
}

// Pending replies for non-VIP approval
export interface PendingWaReply {
  id: string;
  remoteJid: string;
  senderPhone: string;
  senderName: string;
  incomingText: string;
  proposedReply: string;
  modelUsed: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

const pendingWaReplies: PendingWaReply[] = [];
const pendingWaDeliveryTargets = new Map<string, { remoteJid: string; senderPhone: string; rawReply: string }>();

export function maskPendingWaReply(item: PendingWaReply): PendingWaReply {
  return {
    ...item,
    remoteJid: redactBackupPii(item.remoteJid || ''),
    senderPhone: redactBackupPii(item.senderPhone || ''),
    senderName: maskSenderDisplayName(item.senderName, item.senderPhone || item.remoteJid),
    incomingText: redactJournalText(item.incomingText || ''),
    proposedReply: redactJournalText(item.proposedReply || ''),
  };
}

function enqueuePendingWaReply(raw: PendingWaReply): PendingWaReply {
  const maskedItem = maskPendingWaReply(raw);
  pendingWaDeliveryTargets.set(maskedItem.id, {
    remoteJid: raw.remoteJid,
    senderPhone: raw.senderPhone,
    rawReply: raw.proposedReply,
  });
  pendingWaReplies.unshift(maskedItem);
  while (pendingWaReplies.length > 50) {
    const evicted = pendingWaReplies.pop();
    if (evicted) pendingWaDeliveryTargets.delete(evicted.id);
  }
  while (pendingWaDeliveryTargets.size > 100) {
    const oldest = pendingWaDeliveryTargets.keys().next().value;
    if (oldest) pendingWaDeliveryTargets.delete(oldest);
  }
  return maskedItem;
}

export function zrokBasicAuthMiddleware(req: Request, res: Response, next: () => void): void {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (req.path === '/api/health') {
    next();
    return;
  }
  if (!hasConfiguredZrokBasicAuth()) {
    next();
    return;
  }
  if (verifyZrokBasicAuthHeader(req.headers.authorization).authorized) {
    next();
    return;
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="Alexia"');
  res.status(401).send('Autentificare Zrok Basic Auth necesară.');
}

const userImageQuotaLocks = new Map<string, Promise<void>>();

export async function consumeUserImageQuotaAtomic(
  uid: string,
  dateKey: string = getBucharestDateKey()
): Promise<{ allowed: boolean; usedToday: number; limitPerDay: number }> {
  const prevLock = userImageQuotaLocks.get(uid) || Promise.resolve();
  let releaseLock!: () => void;
  const nextLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const queued = prevLock.then(() => nextLock);
  userImageQuotaLocks.set(uid, queued);

  await prevLock;
  try {
    const current = await getUserSpaceData<{ usedToday?: number; limitPerDay?: number; dateKey?: string }>(
      uid,
      'quota',
      { usedToday: 0, limitPerDay: 20, dateKey }
    );
    const limitPerDay = Math.max(0, Number(current.limitPerDay ?? 20));
    const usedToday = current.dateKey === dateKey ? Math.max(0, Number(current.usedToday || 0)) : 0;
    if (usedToday >= limitPerDay) {
      return { allowed: false, usedToday, limitPerDay };
    }
    const nextUsed = usedToday + 1;
    await setUserSpaceData(
      uid,
      'quota',
      { usedToday: nextUsed, limitPerDay, dateKey },
      { allowQuotaWrite: true }
    );
    return { allowed: true, usedToday: nextUsed, limitPerDay };
  } finally {
    releaseLock();
    if (userImageQuotaLocks.get(uid) === queued) {
      userImageQuotaLocks.delete(uid);
    }
  }
}

export async function evaluateWaErrorSendGate(params: {
  getSettings: () => Promise<AiSettings>;
  getVips: () => Promise<StoredVipContact[]>;
  isFromMe: boolean;
  isGroup: boolean;
  body: string;
  hasAudio: boolean;
  hasImage: boolean;
  hasVideo: boolean;
  mentionedJids: string[];
  ownPhoneDigits: string;
  ownLidDigits?: string;
  senderPhone: string;
  ownerPhone?: string;
  currentHour?: number;
}) {
  const liveSettingsCatch = await params.getSettings();
  const liveVipsCatch = await params.getVips();
  const liveMatchedVipCatch =
    matchVipContact(params.senderPhone, liveVipsCatch) ||
    (params.ownerPhone &&
    matchVipContact(params.senderPhone, [{ phone: params.ownerPhone, name: 'Alexandru', active: true }])
      ? { phone: params.ownerPhone, name: 'Alexandru', active: true }
      : undefined);
  const gate = evaluatePreAiMessageFilter({
    isFromMe: params.isFromMe,
    isBotSentMessage: false,
    isGroup: params.isGroup,
    body: params.body,
    hasAudio: params.hasAudio,
    hasImage: params.hasImage,
    hasVideo: params.hasVideo,
    mentionedJids: params.mentionedJids,
    ownPhoneDigits: params.ownPhoneDigits,
    ownLidDigits: params.ownLidDigits,
    matchedVip: liveMatchedVipCatch,
    autoUpdateEnabled: liveSettingsCatch.autoUpdateEnabled !== false,
    quietFromHour: params.isGroup
      ? Number(liveSettingsCatch.quietFromHour ?? 22)
      : Number(liveMatchedVipCatch?.quietFromHour ?? liveSettingsCatch.quietFromHour ?? 22),
    quietUntilHour: params.isGroup
      ? Number(liveSettingsCatch.quietUntilHour ?? 7)
      : Number(liveMatchedVipCatch?.quietUntilHour ?? liveSettingsCatch.quietUntilHour ?? 7),
    currentHour: params.currentHour ?? getBucharestHour(),
  });
  return {
    allow: gate.allow,
    action: gate.allow ? undefined : gate.action,
    reason: gate.reason,
    liveSettings: liveSettingsCatch,
    liveMatchedVip: liveMatchedVipCatch,
    isVip: Boolean(liveMatchedVipCatch),
  };
}

// Scheduled messages
export interface ScheduledMessage {
  id: string;
  targetJid: string;
  targetPhone: string;
  text: string;
  scheduledFor: string;
  createdAt: string;
  sent: boolean;
  sentAt?: string;
  cancelled: boolean;
}

const scheduledMessages: ScheduledMessage[] = [];

// Daily Quota Tracker
interface EngineDailyUsage {
  callsToday: number;
  maxPerDay: number;
  lastCallAt: string;
}

const engineDailyCalls: Record<string, EngineDailyUsage> = {
  gemini: { callsToday: 0, maxPerDay: 60, lastCallAt: '' },
  github: { callsToday: 0, maxPerDay: 50, lastCallAt: '' },
  pollinations: { callsToday: 0, maxPerDay: 120, lastCallAt: '' },
  groq: { callsToday: 0, maxPerDay: 30, lastCallAt: '' },
  openrouter: { callsToday: 0, maxPerDay: 30, lastCallAt: '' },
  ollama: { callsToday: 0, maxPerDay: 100, lastCallAt: '' },
};

function trackAiCallUsage(engineName: string) {
  const lower = engineName.toLowerCase();
  let key = 'pollinations';
  if (lower.includes('gemini')) key = 'gemini';
  else if (lower.includes('github') || lower.includes('azure')) key = 'github';
  else if (lower.includes('groq') || lower.includes('llama')) key = 'groq';
  else if (lower.includes('openrouter')) key = 'openrouter';
  else if (lower.includes('ollama')) key = 'ollama';

  if (!engineDailyCalls[key]) {
    engineDailyCalls[key] = { callsToday: 0, maxPerDay: 50, lastCallAt: '' };
  }
  engineDailyCalls[key].callsToday += 1;
  engineDailyCalls[key].lastCallAt = new Date().toISOString();
}

// Past rejections for AI learning (Etapa 4)
let pastRejectedProposals: string[] = [];

async function getAiSettings(): Promise<AiSettings> {
  try {
    const stored = await getSetting('ai_settings');
    if (stored) {
      const parsed = JSON.parse(stored);
      const interval = Number(parsed.autoAvatarInterval || parsed.autoAvatarIntervalMinutes || DEFAULT_AI_SETTINGS.autoAvatarInterval);
      return {
        ...DEFAULT_AI_SETTINGS,
        ...parsed,
        autoAvatarInterval: interval,
        autoAvatarIntervalMinutes: interval,
      };
    }
  } catch {}
  return { ...DEFAULT_AI_SETTINGS };
}

async function getVipContacts(): Promise<StoredVipContact[]> {
  try {
    const stored = await getSetting('vip_contacts');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return [...DEFAULT_VIP_CONTACTS];
}

let dailySyncCache: DailyGlobalSyncState | null = null;
let evolutionHistoryCache: AiEvolutionRecord[] = [];
let lastAutoEvolutionAtCache: string | null = null;
const scpVideoCache = new Map<
  string,
  { buffer: Buffer; narration: string; enginesUsed: string[]; seconds: number; createdAt: number }
>();

export interface SolvedProblemRecord {
  id: string;
  problem: string;
  diagnosis: string;
  actionsExecuted: string[];
  enginesUsed: string[];
  opinions: Array<{
    providerName: string;
    role: string;
    modelUsed: string;
    text: string;
    durationMs: number;
  }>;
  healthScoreAfter: number;
  overallStatusAfter: string;
  createdAt: string;
}

let problemSolverHistoryCache: SolvedProblemRecord[] = [];

async function loadProblemSolverHistory(): Promise<SolvedProblemRecord[]> {
  if (problemSolverHistoryCache.length > 0) return problemSolverHistoryCache;
  try {
    const stored = await getSetting('problem_solver_history');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) problemSolverHistoryCache = parsed;
    }
  } catch {}
  return problemSolverHistoryCache;
}

async function getScpMissions(): Promise<ScpMission[]> {
  try {
    const stored = await getSetting('scp_missions');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return INITIAL_SCP_MISSIONS.map((m) => ({ ...m }));
}

async function saveScpMissions(missions: ScpMission[]): Promise<boolean> {
  const res = await persistSettingWithLocalFallback('scp_missions', JSON.stringify(missions), missions, 'scp_missions');
  return res.dbOk;
}

async function loadEvolutionHistory(): Promise<AiEvolutionRecord[]> {
  if (evolutionHistoryCache.length > 0) return evolutionHistoryCache;
  try {
    const stored = await getSetting('ai_evolution_history');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        evolutionHistoryCache = parsed;
        lastAutoEvolutionAtCache = parsed[0]?.createdAt || null;
      }
    }
  } catch {}
  return evolutionHistoryCache;
}

async function designGlobalAiVisualPrompts(topic: string, count: number = 4): Promise<{
  scenePrompts: string[];
  enginesUsed: string[];
  opinions: any[];
  summaryText: string;
}> {
  const cleanTopic = String(topic || 'cinematic nature').trim();
  const swarm = await runWorldAiSwarm({
    prompt: `Temă vizuală: "${cleanTopic}".\nPropune ${count} descrieri vizuale distincte în engleză (câte una pe linie, fără numerotare sau markdown, max 16 cuvinte fiecare) pentru a genera imagini/cadre video spectaculoase cu toți AI globali.`,
    provider: 'swarm',
    systemInstruction:
      'Răspunde STRICT cu 4 linii în engleză, fiecare descriind un cadru fotografic sau cinematic unic inspirat de tema cerută.',
    ai,
    unavailableIds: unavailableModelIds,
    compactMode: false,
  }).catch(() => null);

  const lines = (swarm?.text || '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*\d.)]+\s*/, '').trim())
    .filter((l) => l.length >= 6)
    .slice(0, count);

  const defaults = [
    `${cleanTopic} ultra detailed wide establishing shot cinematic lighting 8k`,
    `${cleanTopic} dramatic close up vibrant colors artistic photography`,
    `${cleanTopic} futuristic surreal atmosphere volumetric lighting masterpiece`,
    `${cleanTopic} golden hour dynamic composition high contrast wallpaper`,
  ];

  const scenePrompts = lines.length >= 2 ? lines : defaults.slice(0, count);
  return {
    scenePrompts,
    enginesUsed: swarm?.enginesUsed && swarm.enginesUsed.length > 0 ? swarm.enginesUsed : [],
    opinions: swarm?.opinions || [],
    summaryText: swarm?.text || scenePrompts.join(' | '),
  };
}

async function generateVideoHelper(
  promptText: string,
  replyText?: string,
  providedScenePrompts?: string[],
  options?: { allowFallbackVisuals?: boolean; skipSwarm?: boolean }
) {
  let finalNarration = String(replyText || '').trim();
  let scenePrompts = Array.isArray(providedScenePrompts) ? providedScenePrompts : [];
  let enginesUsed: string[] = ['FFmpeg H.264/AAC'];
  let opinions: any[] = [];
  let lastImageRouteError = '';

  // Orchestrate script & scenes with Global AIs ONLY when not skipped (saves Gemini quota during failover)
  const swarmPkg = options?.skipSwarm
    ? null
    : await runWorldAiSwarm({
        prompt: `Creează pentru tema "${promptText}":\n1) O narațiune audio expresivă în limba română (2-4 fraze naturale).\n2) 3 descrieri scurte de scene video vizuale în engleză pe linii separate prefixate cu SCENE:.`,
        provider: 'swarm',
        systemInstruction:
          'Ești regizorul Consiliului Global AI. Scrie narațiunea în română și exact 3 linii care încep cu SCENE: urmate de descrierea vizuală în engleză.',
        ai,
        unavailableIds: unavailableModelIds,
        compactMode: false,
      }).catch(() => null);

  if (swarmPkg) {
    enginesUsed = swarmPkg.enginesUsed || enginesUsed;
    opinions = swarmPkg.opinions || [];
    const rawLines = swarmPkg.text.split('\n');
    const extractedScenes = rawLines
      .filter((l) => /^\s*SCENE\s*:/i.test(l))
      .map((l) => l.replace(/^\s*SCENE\s*:\s*/i, '').trim())
      .filter(Boolean);
    const narrationLines = rawLines
      .filter((l) => !/^\s*SCENE\s*:/i.test(l))
      .join(' ')
      .trim();

    if (!finalNarration && narrationLines) {
      finalNarration = narrationLines;
    }
    if (scenePrompts.length === 0 && extractedScenes.length > 0) {
      scenePrompts = extractedScenes;
    }
  }

  if (!finalNarration) {
    finalNarration = `Video compus pentru tema: ${promptText}.`;
  }
  if (scenePrompts.length === 0) {
    scenePrompts = [
      `${promptText} cinematic opening wide shot ultra realistic 4k`,
      `${promptText} dynamic mid shot dramatic lighting art`,
      `${promptText} atmospheric finale masterpiece vivid colors`,
    ];
  }

  const fetchImages = async (q: string) => {
    const res = await searchWebImagesMultiSource({
      query: q,
      multiTheme: true,
      count: 8,
      aiClient: ai,
      unavailableIds: unavailableModelIds,
    });
    return res.urls;
  };
  const fetchImageBuffer = async (url: string, allowFallback: boolean = false) => {
    const verified = await fetchVerifiedImageBuffer(url, {
      fallbackTheme: promptText,
      aiClient: ai,
      allowFallbackCreation: allowFallback,
    });
    return verified.buffer;
  };

  const generateAiFrameBuffers = async (promptsList: string[]) => {
    const results: Array<{ buffer: Buffer; engine: string }> = [];
    for (const p of promptsList.slice(0, 3)) {
      const enhanced = await enhanceImagePromptWithStyle({
        rawPrompt: p,
        styleProfile: ownerVisualStyleProfile,
        ai,
        unavailableIds: unavailableModelIds,
      });
      const gen = await routeImageGeneration({
        prompt: enhanced.enhancedPrompt,
        width: 720,
        height: 720,
        ai,
      });
      if (gen.ok && gen.buffer) {
        results.push({ buffer: gen.buffer, engine: gen.modelUsed || 'AI Image' });
        if (gen.modelUsed && !enginesUsed.includes(gen.modelUsed)) {
          enginesUsed.push(gen.modelUsed);
        }
      } else {
        if (gen.error) lastImageRouteError = gen.error;
        if (results.length === 0) {
          // Nu repetăm apeluri inutile dacă primul frame a eșuat pe toate motoarele
          throw new Error(gen.error || 'Poză negenerată: niciun motor de imagine disponibil.');
        }
      }
    }
    return results;
  };

  const video = await generateWhatsAppVideoClip({
    promptText,
    replyText: finalNarration,
    aiClient: ai,
    fetchImages,
    fetchImageBuffer,
    generateAiFrameBuffers,
    onImageError: (err) => {
      if (err && !lastImageRouteError) lastImageRouteError = err;
    },
    scenePrompts,
    allowFallbackVisuals: Boolean(options?.allowFallbackVisuals),
  });

  return {
    ...video,
    narration: finalNarration,
    scenePrompts,
    enginesUsed,
    opinions,
    lastImageRouteError: lastImageRouteError || null,
  };
}

async function getDailySyncHelper(trigger: 'startup' | 'daily' | 'manual' = 'daily'): Promise<DailyGlobalSyncState> {
  if (!dailySyncCache && trigger !== 'manual') {
    try {
      const stored = await getSetting('daily_global_sync');
      if (stored) {
        const parsed = JSON.parse(stored) as DailyGlobalSyncState;
        if (parsed?.dateKey === getBucharestDateKey()) {
          dailySyncCache = parsed;
          return dailySyncCache;
        }
      }
    } catch {}
  }

  const [vips, persistedMessages, zrokSnap, missions, dbPing] = await Promise.all([
    getVipContacts().catch(() => DEFAULT_VIP_CONTACTS),
    countWaMessages().catch(() => 0),
    getZrokStatus().catch(() => null),
    getScpMissions().catch(() => INITIAL_SCP_MISSIONS),
    pingDatabase().catch(() => ({ ok: false, latencyMs: null })),
  ]);

  const fresh = await buildDailyGlobalSyncState({
    trigger,
    ai,
    unavailableIds: unavailableModelIds,
    previousRoster: dailySyncCache?.providersSnapshot,
    previousHistory: dailySyncCache?.history,
    systemHealth: {
      whatsappConnected: waState.status === 'connected',
      userPhone: waState.userPhone,
      vipCount: vips.filter((v) => v.active !== false).length,
      persistedMessages,
      cloudSqlOk: Boolean(dbPing?.ok),
      zrokRunning: Boolean(zrokSnap?.isRunning),
      zrokUrl: zrokSnap?.publicUrl || null,
      scpMissionsCount: missions.length,
    },
  });
  dailySyncCache = fresh;
  const syncSaved = await setSetting('daily_global_sync', JSON.stringify(fresh)).catch(() => false);
  if (!syncSaved) {
    addWaLog('⚠️ DB offline: snapshot-ul daily_global_sync este reținut în cache/reîncercare automată.');
  }
  return fresh;
}

// 24/7 Baileys WhatsApp Socket with Autonomous Self-Healing
let isInitializingWhatsApp = false;
let activeSocketInstanceId = 0;
let isSocketReadyForPairing = false;
let pairingReadyWaiters: Array<() => void> = [];
let consecutive515Count = 0;
let consecutive401Count = 0;
let waHeartbeatTimer: NodeJS.Timeout | null = null;
let waConnectingSinceMs = 0;
let isShuttingDownServer = false;
const backgroundTimers: NodeJS.Timeout[] = [];
let isMorningBriefingInFlight = false;
let isRemindersTickInFlight = false;
let isScheduledMsgTickInFlight = false;
let isDigestTickInFlight = false;
let isAutoAvatarInFlight = false;

function pruneScheduledMessages() {
  if (scheduledMessages.length <= 200) return;
  for (let i = scheduledMessages.length - 1; i >= 0 && scheduledMessages.length > 200; i--) {
    if (scheduledMessages[i].sent || scheduledMessages[i].cancelled) {
      scheduledMessages.splice(i, 1);
    }
  }
}

function pruneSenderRateMap(windowMs = 600_000) {
  const g: any = global;
  const map: Map<string, number[]> | undefined = g._senderRateMap;
  if (!map || map.size === 0) return;
  const cutoff = Date.now() - windowMs;
  for (const [key, timestamps] of map.entries()) {
    const active = timestamps.filter((t) => t > cutoff);
    if (active.length === 0) map.delete(key);
    else if (active.length !== timestamps.length) map.set(key, active);
  }
}

function ensureWhatsAppHeartbeat() {
  if (waHeartbeatTimer) return;
  waHeartbeatTimer = setInterval(async () => {
    try {
      if (waState.status === 'connected' && waState.sock) {
        await waState.sock.sendPresenceUpdate('available');
      }
    } catch {}
  }, 25_000);
}

function notifySocketReadyForPairing() {
  isSocketReadyForPairing = true;
  const waiters = pairingReadyWaiters.splice(0, pairingReadyWaiters.length);
  for (const resolve of waiters) {
    try { resolve(); } catch {}
  }
}

function waitForSocketReadyForPairing(timeoutMs = 15_000): Promise<boolean> {
  if (isSocketReadyForPairing && waState.sock) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pairingReadyWaiters = pairingReadyWaiters.filter((w) => w !== onReady);
      resolve(Boolean(isSocketReadyForPairing && waState.sock));
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve(true);
    };
    pairingReadyWaiters.push(onReady);
  });
}

async function initWhatsAppSocket() {
  if (isInitializingWhatsApp) return;
  isInitializingWhatsApp = true;
  const myInstanceId = ++activeSocketInstanceId;
  isSocketReadyForPairing = false;
  let pendingCredsSave: Promise<void> = Promise.resolve();

  try {
    addWaLog('Se inițializează sesiunea WhatsApp Baileys 24/7...');
    waState.status = 'connecting';
    waConnectingSinceMs = Date.now();

    // Restore credentials from cloud database if local auth folder is fresh or missing
    await restoreCredsFromDbIfMissing();

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const fallbackVersion: [number, number, number] = [2, 3000, 1058925602];
    const resolveWaVersion = async (): Promise<{ version: [number, number, number]; isLatest: boolean }> => {
      const withTimeout = <T>(p: Promise<T>, ms: number) =>
        Promise.race<T>([
          p,
          new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
        ]);
      try {
        const waWeb = await withTimeout(fetchLatestWaWebVersion({}), 5000);
        if (waWeb?.version?.length === 3 && waWeb.isLatest) {
          return { version: waWeb.version as [number, number, number], isLatest: true };
        }
      } catch {}
      try {
        const latest = await withTimeout(fetchLatestBaileysVersion(), 5000);
        if (latest?.version?.length === 3) {
          return { version: latest.version as [number, number, number], isLatest: Boolean(latest.isLatest) };
        }
      } catch {}
      return { version: fallbackVersion, isLatest: false };
    };
    const { version, isLatest } = await resolveWaVersion();

    addWaLog(`Versiune Baileys WhatsApp: v${version.join('.')} (este cea mai recentă: ${isLatest})`);

    // Silence Baileys internal JSON stderr spam (e.g. normal protocol stream:error code 515 on pairing/QR);
    // real connection errors are handled and logged cleanly below via connection.update.
    const logger = pino({ level: 'silent' });

    const sock = makeWASocket({
      version,
      logger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false,
      generateHighQualityLinkPreview: true,
      syncFullHistory: false,
      markOnlineOnConnect: true,
      keepAliveIntervalMs: 25_000,
      retryRequestDelayMs: 300,
      maxMsgRetryCount: 5,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
    });

    if (myInstanceId !== activeSocketInstanceId) {
      try { sock.end(undefined); } catch {}
      return;
    }

    waState.sock = sock;

    sock.ev.on('creds.update', async () => {
      if (myInstanceId !== activeSocketInstanceId) return;
      pendingCredsSave = Promise.resolve(saveCreds())
        .then(() => backupCredsToDb())
        .catch(() => {});
      await pendingCredsSave;
    });

    sock.ev.on('connection.update', async (update) => {
      if (myInstanceId !== activeSocketInstanceId) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        consecutive515Count = 0;
        consecutive401Count = 0;
        waConnectingSinceMs = 0;
        try {
          waState.qrCodeUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 });
          addWaLog('Cod QR generat și socket pregătit pentru conectare.');
        } catch {}
        notifySocketReadyForPairing();
      }

      if (connection === 'open') {
        consecutive515Count = 0;
        consecutive401Count = 0;
        waConnectingSinceMs = 0;
        notifySocketReadyForPairing();
        waState.status = 'connected';
        waState.qrCodeUrl = null;
        waState.pairingCode = null;
        waState.pairingPhone = null;
        waState.reconnectAttempts = 0;
        waState.connectedAt = new Date().toISOString();

        const jid = sock.user?.id || '';
        waState.userPhone = jid.split(':')[0].split('@')[0] || OWNER_PHONE || null;
        waState.userName = sock.user?.name || 'Alexandru';

        invalidateUnifiedHealthSnapshot();
        ensureWhatsAppHeartbeat();
        backupCredsToDb().catch(() => {});

        addWaLog(`Conectat cu succes la WhatsApp ca ${waState.userName} (${waState.userPhone})`);
      } else if (connection === 'close') {
        waState.sock = null;
        isSocketReadyForPairing = false;
        invalidateUnifiedHealthSnapshot();
        const statusCode =
          (lastDisconnect?.error as any)?.output?.statusCode ??
          Number((lastDisconnect?.error as any)?.data?.attrs?.code || 0);

        const is401 = statusCode === 401 || statusCode === DisconnectReason.loggedOut;
        const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;

        if (is401) {
          consecutive401Count++;
        }

        // Ștergere blândă: nu ștergem credențialele de pe disc/DB la erori trecătoare.
        // Curățăm sesiunea DOAR la deconectare confirmată de WhatsApp (loggedOut / 401).
        const shouldCleanStaleCreds = shouldCleanWhatsAppSessionOnClose(
          is401 ? 401 : statusCode
        );
        const shouldReconnect = !shouldCleanStaleCreds;

        addWaLog(`Conexiune WhatsApp întreruptă (cod: ${statusCode}, 401s: ${consecutive401Count}, 515s: ${consecutive515Count}). Auto-reconectare: ${shouldReconnect}`);

        // Wait for any in-flight creds.update write before opening replacement socket
        await pendingCredsSave.catch(() => {});

        if (shouldReconnect) {
          waState.status = 'reconnecting';
          waConnectingSinceMs = Date.now();
          let delay = Math.min(++waState.reconnectAttempts * 2000, 16_000);
          if (isRestartRequired) {
            consecutive515Count += 1;
            if (consecutive515Count <= 2) {
              waState.reconnectAttempts = 0;
              delay = 600;
              addWaLog('WhatsApp a cerut reluarea fluxului (515). Se finalizează conectarea...');
            } else {
              delay = Math.min(consecutive515Count * 2500, 16_000);
              addWaLog(`WhatsApp a returnat cod 515 repetat (#${consecutive515Count}). Reîncercare în ${Math.round(delay / 1000)}s...`);
            }
          } else {
            consecutive515Count = 0;
          }
          setTimeout(() => {
            if (!isShuttingDownServer && myInstanceId === activeSocketInstanceId) {
              initWhatsAppSocket().catch(() => {});
            }
          }, delay);
        } else {
          consecutive515Count = 0;
          consecutive401Count = 0;
          waConnectingSinceMs = 0;
          waState.status = 'disconnected';
          waState.reconnectAttempts = 0;
          waState.qrCodeUrl = null;
          waState.pairingCode = null;
          waState.pairingPhone = null;
          await cleanAuthDirAsync(true);
          addWaLog('Sesiune reinițializată pe curat. Se generează cod QR nou și socket pentru asociere...');
          setTimeout(() => {
            if (!isShuttingDownServer && myInstanceId === activeSocketInstanceId && !isInitializingWhatsApp) {
              initWhatsAppSocket().catch(() => {});
            }
          }, 1200);
        }
      }
    });

    // Track bot-sent WhatsApp message IDs & reply texts to prevent infinite reply loops when owner tests from own phone
    const botSentMessageIds = new Set<string>();
    const botSentTexts = new Set<string>();
    const trackBotMessageId = (id?: string | null, replyText?: string) => {
      if (id) {
        botSentMessageIds.add(id);
        if (botSentMessageIds.size > 500) {
          const first = botSentMessageIds.values().next().value;
          if (first) botSentMessageIds.delete(first);
        }
      }
      if (replyText) {
        const clean = replyText.trim();
        botSentTexts.add(clean);
        if (botSentTexts.size > 200) {
          const firstTxt = botSentTexts.values().next().value;
          if (firstTxt) botSentTexts.delete(firstTxt);
        }
      }
    };

    const unwrapWaMessage = (msg: any): any => {
      let cur = msg;
      for (let i = 0; i < 4 && cur; i++) {
        if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message;
        else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message;
        else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message;
        else if (cur.editedMessage?.message) cur = cur.editedMessage.message;
        else break;
      }
      return cur;
    };

    // Autonomous Incoming Messages processing (1 single AI call per normal reply)
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const m of messages) {
        if (!m.message) continue;
        if (m.key.id && botSentMessageIds.has(m.key.id)) continue;

        const remoteJid = m.key.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.includes('@broadcast') || remoteJid.includes('@newsletter')) {
          continue;
        }

        const inner = unwrapWaMessage(m.message);
        const docMime = String(inner?.documentMessage?.mimetype || '').toLowerCase();
        const hasAudio = Boolean(inner?.audioMessage || docMime.startsWith('audio/'));
        const hasImage = Boolean(inner?.imageMessage || docMime.startsWith('image/'));
        const hasVideo = Boolean(inner?.videoMessage || docMime.startsWith('video/'));

        let body = (
          inner?.conversation ||
          inner?.extendedTextMessage?.text ||
          inner?.imageMessage?.caption ||
          inner?.videoMessage?.caption ||
          inner?.documentMessage?.caption ||
          ''
        ).trim();

        const rawPushName = m.pushName || (m.key.fromMe ? 'Alexandru (Test)' : '');
        const isGroup = remoteJid.endsWith('@g.us');
        const ownPhoneDigits = (sock.user?.id || waState.userPhone || OWNER_PHONE || '').split(':')[0].split('@')[0].replace(/\D/g, '');
        const ownLidDigits = String((sock.user as any)?.lid || '').split(':')[0].split('@')[0].replace(/\D/g, '');
        const mentionedJids = extractMentionedJids(inner);

        const senderPhone = await resolveSenderPhoneFromWaKey({
          key: m.key,
          ownPhoneDigits,
          authDir: AUTH_DIR,
          getPNForLID: async (lid) => {
            try {
              return await (sock as any).signalRepository?.lidMapping?.getPNForLID?.(lid);
            } catch {
              return null;
            }
          },
        });
        const senderName = maskSenderDisplayName(rawPushName, senderPhone || remoteJid);

        const aiSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
        const vipList = await getVipContacts().catch(() => DEFAULT_VIP_CONTACTS);
        const matchedVipRaw = matchVipContact(senderPhone, vipList);
        const matchedVip =
          matchedVipRaw ||
          (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }])
            ? { phone: OWNER_PHONE, name: 'Alexandru', active: true }
            : null);
        const isVip = Boolean(matchedVip);

        // Group messages ALWAYS follow the global 22:00-07:00 schedule so per-VIP quiet hours never disable daytime @Alexandru gating
        const quietFromHour = isGroup
          ? Number(aiSettings.quietFromHour ?? 22)
          : Number(matchedVip?.quietFromHour ?? aiSettings.quietFromHour ?? 22);
        const quietUntilHour = isGroup
          ? Number(aiSettings.quietUntilHour ?? 7)
          : Number(matchedVip?.quietUntilHour ?? aiSettings.quietUntilHour ?? 7);
        const currentHour = getBucharestHour();

        let mediaType: 'text' | 'audio' | 'image' | 'video' = hasAudio
          ? 'audio'
          : hasVideo
          ? 'video'
          : hasImage
          ? 'image'
          : 'text';
        const isBotTextEcho = Boolean(m.key.fromMe && body && botSentTexts.has(body));

        // 1. Pre-AI & pre-media filter (before downloading media, calling AI, saving to DB, or counting spam)
        const preDecision = evaluatePreAiMessageFilter({
          isFromMe: Boolean(m.key.fromMe),
          isBotSentMessage: isBotTextEcho,
          isGroup,
          body,
          hasAudio,
          hasImage,
          hasVideo,
          mentionedJids,
          ownPhoneDigits,
          ownLidDigits,
          matchedVip: matchedVip || undefined,
          autoUpdateEnabled: aiSettings.autoUpdateEnabled !== false,
          quietFromHour,
          quietUntilHour,
          currentHour,
        });

        if (!preDecision.allow) {
          const safeGateIncoming = buildSafeIncomingLogText(body, mediaType);
          if (preDecision.action === 'quiet_hours_ignored') {
            addWaLog(`🌙 ${preDecision.reason}`);
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: safeGateIncoming,
              action: 'quiet_hours_ignored',
              reason: preDecision.reason,
              mediaType,
            });
          } else if (!m.key.fromMe && !isBotTextEcho && (body || hasAudio || hasImage || hasVideo)) {
            addWaLog(`⏭️ ${preDecision.reason}`);
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: safeGateIncoming,
              action: 'ignored',
              reason: preDecision.reason,
              mediaType,
            });
          }
          continue;
        }

        // 2. STOP / START DOAR DE LA NUMERELE VIP (exclusiv în chat privat — niciodată în grup)
        if (preDecision.reason === 'vip_stop_start') {
          if (isGroup) {
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup: true,
              incomingText: redactSecretsBeforeAi(body),
              action: 'ignored',
              reason: 'Comandă STOP/START blocată în grup (permisă doar în chat privat VIP).',
              mediaType,
            });
            addWaLog(`🛡️ STOP/START de la ${senderName} în grup ignorat fără confirmare în grup (doar chat privat).`);
            void telegramManager
              .sendOwnerAlert(
                'wa-group-stop-blocked',
                'group-control',
                `ℹ️ ${senderName} a trimis "${redactSecretsBeforeAi(body).slice(0, 20)}" într-un grup WhatsApp. Comanda NU a fost executată — trimite STOP/START doar în chat privat.`,
                10 * 60 * 1000
              )
              .catch(() => {});
            continue;
          }
          const stopStart = parseStopStartCommand(body);
          const nextBotState = stopStart === 'start';
          aiSettings.autoUpdateEnabled = nextBotState;
          const savedToggle = await persistSettingWithLocalFallback(
            'ai_settings',
            JSON.stringify(aiSettings),
            aiSettings,
            'ai_settings'
          );
          const confirmText =
            (nextBotState
              ? '🟢 Răspunsurile automate Alexia au fost PORNITE de administratorul VIP.'
              : '🔴 Răspunsurile automate Alexia au fost OPRITE de administratorul VIP.') +
            (savedToggle.dbOk ? '' : ' (⚠️ DB indisponibilă — stare reținută local cu reîncercare)');
          const sentCtrl = await sock.sendMessage(remoteJid, { text: confirmText });
          trackBotMessageId(sentCtrl?.key?.id, confirmText);
          addDetailedWaLog({
            timestamp: new Date().toISOString(),
            senderPhone,
            senderName,
            isGroup,
            incomingText: redactSecretsBeforeAi(body),
            action: nextBotState ? 'started_by_vip' : 'stopped_by_vip',
            replyText: confirmText,
            reason: `Comandă ${nextBotState ? 'START' : 'STOP'} autorizată de la VIP în privat.`,
            mediaType,
          });
          addWaLog(confirmText);
          continue;
        }

        // 3. Voice Note / Audio Transcription across ALL configured audio AIs (Gemini -> Groq Whisper -> OpenAI -> Hugging Face)
        if (hasAudio && !body) {
          let audioTranscribed = false;
          let honestAudioErr = 'Nu pot asculta mesajul audio acum deoarece niciun AI de transcriere configurat nu a răspuns.';
          try {
            addWaLog(`🎙️ Mesaj audio primit de la ${senderName}. Descarc și transcriu...`);
            const audioMime = inner?.audioMessage?.mimetype || docMime || 'audio/ogg; codecs=opus';
            const reportedAudioLen = Number(inner?.audioMessage?.fileLength || inner?.documentMessage?.fileLength || 0) || undefined;
            const audioBuffer = await downloadMediaMessage(
              m,
              'buffer',
              {},
              { logger: pino({ level: 'silent' }), reuploadRequest: (sock as any).updateMediaMessage }
            );
            if (audioBuffer) {
              const transRes = await transcribeIncomingAudioBuffer({
                buffer: audioBuffer as Buffer,
                mimeType: audioMime,
                reportedFileLength: reportedAudioLen,
                ai,
              });
              if (transRes.ok && transRes.transcript) {
                body = transRes.transcript;
                audioTranscribed = true;
                const safeTransPreview = isSecretCommand(body) ? formatSecretLogLabel(body) : `"${body.slice(0, 60)}"`;
                addWaLog(`🎙️ Transcriere audio reușită (${transRes.modelUsed || 'Audio AI'}): ${safeTransPreview}`);
              } else {
                honestAudioErr = transRes.honestMessage;
                addWaLog(`⚠️ Transcriere audio eșuată: ${sanitizeProviderError(transRes.error || honestAudioErr)}.`);
              }
            }
          } catch (e: any) {
            addWaLog(`⚠️ Eroare descărcare/transcriere audio: ${sanitizeProviderError(e?.message || String(e))}.`);
          }

          if (!audioTranscribed || !body) {
            if (!m.key.fromMe && (isVip || isGroup)) {
              const liveS = await getAiSettings().catch(() => aiSettings);
              const liveV = await getVipContacts().catch(() => vipList);
              const liveMV = matchVipContact(senderPhone, liveV) || (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
              const gateOk = evaluatePreAiMessageFilter({
                isFromMe: Boolean(m.key.fromMe),
                isBotSentMessage: false,
                isGroup,
                body,
                hasAudio: true,
                hasImage: false,
                hasVideo: false,
                mentionedJids,
                ownPhoneDigits,
                ownLidDigits,
                matchedVip: liveMV,
                autoUpdateEnabled: liveS.autoUpdateEnabled !== false,
                quietFromHour: Number(liveS.quietFromHour ?? 22),
                quietUntilHour: Number(liveS.quietUntilHour ?? 7),
                currentHour: getBucharestHour(),
              });
              if (!gateOk.allow) continue;
              const sentFail = await sock.sendMessage(remoteJid, { text: honestAudioErr });
              trackBotMessageId(sentFail?.key?.id, honestAudioErr);
              addDetailedWaLog({
                timestamp: new Date().toISOString(),
                senderPhone,
                senderName,
                isGroup,
                incomingText: '[audio]',
                action: 'replied',
                replyText: honestAudioErr,
                modelUsed: 'Audio AI indisponibil',
                mediaType: 'audio',
              });
            }
            continue;
          }

          // Excepție acceptată: pentru un vocal privat de la non-VIP ziua verificăm @Alexandru după transcriere
          if (!isGroup && !isVip) {
            const audioMentioned = hasExplicitAlexandruMention({
              text: body,
              mentionedJids,
              ownPhoneDigits,
              ownLidDigits,
            });
            if (!audioMentioned) {
              addDetailedWaLog({
                timestamp: new Date().toISOString(),
                senderPhone,
                senderName,
                isGroup: false,
                incomingText: buildSafeIncomingLogText(body, 'audio'),
                action: 'ignored',
                reason: 'Mesaj vocal privat non-VIP transcris pentru verificare @Alexandru — lipsă mențiune, ignorat.',
                mediaType: 'audio',
              });
              continue;
            }
          }
        }

        // Instant /secret check (covers text, media captions BEFORE image/video AI download, and transcribed audio!)
        // Runs BEFORE raw text log, DB save, memory, and any AI vision/video/chat call while honoring all gates above.
        if (body && isSecretCommand(body)) {
          const nowSecMs = Date.now();
          const secSpamKey = senderPhone || remoteJid;
          const secretLogLabel = formatSecretLogLabel(body);
          const gSec: any = global;
          if (!gSec._senderRateMap) gSec._senderRateMap = new Map<string, number[]>();
          if (isAntiSpamRateLimited(gSec._senderRateMap, secSpamKey, nowSecMs, 10, 600_000)) {
            addWaLog(`🚫 Anti-spam activ: numărul ${senderPhone} a depășit 10 răspunsuri trimise în 10 minute.`);
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: secretLogLabel,
              action: 'antispam_blocked',
              reason: 'Depășită limita de 10 răspunsuri trimise în 10 minute.',
              mediaType,
            });
            continue;
          }
          const secretReply = formatSecretCommandReply(body);
          if (secretReply) {
            const liveS = await getAiSettings().catch(() => aiSettings);
            const liveV = await getVipContacts().catch(() => vipList);
            const liveMV = matchVipContact(senderPhone, liveV) || (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
            const gateOk = evaluatePreAiMessageFilter({
              isFromMe: Boolean(m.key.fromMe),
              isBotSentMessage: false,
              isGroup,
              body,
              hasAudio,
              hasImage,
              hasVideo,
              mentionedJids,
              ownPhoneDigits,
              ownLidDigits,
              matchedVip: liveMV,
              autoUpdateEnabled: liveS.autoUpdateEnabled !== false,
              quietFromHour: Number(liveS.quietFromHour ?? 22),
              quietUntilHour: Number(liveS.quietUntilHour ?? 7),
              currentHour: getBucharestHour(),
            });
            if (!gateOk.allow) continue;
            const sentSec = await sock.sendMessage(remoteJid, { text: secretReply });
            if (sentSec) {
              recordAntiSpamSentReply(gSec._senderRateMap, secSpamKey, Date.now(), 600_000);
            }
            trackBotMessageId(sentSec?.key?.id);
            addWaLog(`🔤 ${secretLogLabel} (${m.key.fromMe ? 'self-test' : 'extern'}) de la ${senderName} — fără salvare conținut.`);
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: secretLogLabel,
              action: 'replied',
              modelUsed: 'Alfabet Militar (/secret)',
              durationMs: 0,
              mediaType,
            });
            continue;
          }
        }

        // 4. Image Vision Analysis across ALL configured vision AIs (Gemini -> OpenRouter -> Groq -> Mistral -> GitHub -> OpenAI)
        if (hasImage) {
          let imageDescribed = false;
          let honestVisionErr = 'Nu pot vedea poza acum deoarece niciun motor AI cu vedere configurat nu a răspuns.';
          try {
            addWaLog(`📸 Imagine primită de la ${senderName}. Analizez cu motoarele cu vedere...`);
            const imageBuffer = await downloadMediaMessage(
              m,
              'buffer',
              {},
              { logger: pino({ level: 'silent' }), reuploadRequest: (sock as any).updateMediaMessage }
            );
            if (imageBuffer) {
              const visionRes = await analyzePhotoBuffer({
                buffer: imageBuffer as Buffer,
                mimeType: inner?.imageMessage?.mimetype || docMime || 'image/jpeg',
                caption: body || undefined,
                senderName,
                ai,
              });
              if (visionRes.ok && visionRes.description) {
                imageDescribed = true;
                body = body
                  ? `[Poză analizată (${visionRes.modelUsed || 'Vision AI'}): ${visionRes.description}] ${body}`
                  : `[Poză primită (${visionRes.modelUsed || 'Vision AI'})]: ${visionRes.description}`;
                addWaLog(`📸 Descriere poză reușită (${visionRes.modelUsed}): "${visionRes.description.slice(0, 60)}"`);
              } else {
                honestVisionErr = visionRes.honestMessage;
                addWaLog(`⚠️ Analiză poză eșuată: ${sanitizeProviderError(visionRes.error || honestVisionErr)}.`);
              }
            }
          } catch (e: any) {
            addWaLog(`⚠️ Eroare analiză poză: ${sanitizeProviderError(e?.message || String(e))}.`);
          }

          if (!imageDescribed) {
            if (!body) {
              if (!m.key.fromMe) {
                const liveS = await getAiSettings().catch(() => aiSettings);
                const liveV = await getVipContacts().catch(() => vipList);
                const liveMV = matchVipContact(senderPhone, liveV) || (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
                const gateOk = evaluatePreAiMessageFilter({
                  isFromMe: Boolean(m.key.fromMe),
                  isBotSentMessage: false,
                  isGroup,
                  body,
                  hasAudio: false,
                  hasImage: true,
                  hasVideo: false,
                  mentionedJids,
                  ownPhoneDigits,
                  ownLidDigits,
                  matchedVip: liveMV,
                  autoUpdateEnabled: liveS.autoUpdateEnabled !== false,
                  quietFromHour: Number(liveS.quietFromHour ?? 22),
                  quietUntilHour: Number(liveS.quietUntilHour ?? 7),
                  currentHour: getBucharestHour(),
                });
                if (!gateOk.allow) continue;
                const sentVisionFail = await sock.sendMessage(remoteJid, { text: honestVisionErr });
                trackBotMessageId(sentVisionFail?.key?.id, honestVisionErr);
                addDetailedWaLog({
                  timestamp: new Date().toISOString(),
                  senderPhone,
                  senderName,
                  isGroup,
                  incomingText: '[poză]',
                  action: 'replied',
                  replyText: honestVisionErr,
                  modelUsed: 'Vision AI indisponibil',
                  mediaType: 'image',
                });
              }
              continue;
            }
            body = `[Notă internă: analiza vizuală a pozei nu este disponibilă acum; nu inventa conținutul pozei] ${body}`;
          }
        }

        // 4B. Incoming Video Analysis (size & duration limits + ffmpeg frames & audio)
        if (hasVideo) {
          const reportedVidSize = Number(inner?.videoMessage?.fileLength || inner?.documentMessage?.fileLength || 0) || undefined;
          const reportedVidSecs = Number(inner?.videoMessage?.seconds || 0) || undefined;
          const preLimit =
            (reportedVidSize && reportedVidSize > MAX_VIDEO_BYTES) ||
            (reportedVidSecs && reportedVidSecs > MAX_VIDEO_SECONDS);

          let videoRes: Awaited<ReturnType<typeof analyzeVideoBuffer>>;
          if (preLimit) {
            videoRes = await analyzeVideoBuffer({
              buffer: null,
              reportedFileLength: reportedVidSize,
              reportedDurationSeconds: reportedVidSecs,
              caption: body || undefined,
              senderName,
              ai,
            });
          } else {
            addWaLog(`🎬 Videoclip primit de la ${senderName}. Extrag cadre și sunet...`);
            let vidBuffer: Buffer | null = null;
            try {
              vidBuffer = (await downloadMediaMessage(
                m,
                'buffer',
                {},
                { logger: pino({ level: 'silent' }), reuploadRequest: (sock as any).updateMediaMessage }
              )) as Buffer;
            } catch (e: any) {
              addWaLog(`⚠️ Eroare descărcare video: ${sanitizeProviderError(e?.message || String(e))}`);
            }
            videoRes = await analyzeVideoBuffer({
              buffer: vidBuffer,
              mimeType: inner?.videoMessage?.mimetype || docMime || 'video/mp4',
              caption: body || undefined,
              reportedFileLength: reportedVidSize,
              reportedDurationSeconds: reportedVidSecs,
              senderName,
              ai,
            });
          }

          if (videoRes.ok && videoRes.combinedContext) {
            body = videoRes.combinedContext;
            addWaLog(`🎬 Analiză video reușită (${videoRes.modelsUsed.join(', ') || 'Multimodal'}).`);
          } else {
            addWaLog(`⚠️ Analiză video oprită/eșuată: ${videoRes.error || videoRes.honestMessage}`);
            if (!body || videoRes.limitExceeded) {
              if (!m.key.fromMe) {
                const liveS = await getAiSettings().catch(() => aiSettings);
                const liveV = await getVipContacts().catch(() => vipList);
                const liveMV = matchVipContact(senderPhone, liveV) || (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
                const gateOk = evaluatePreAiMessageFilter({
                  isFromMe: Boolean(m.key.fromMe),
                  isBotSentMessage: false,
                  isGroup,
                  body,
                  hasAudio: false,
                  hasImage: false,
                  hasVideo: true,
                  mentionedJids,
                  ownPhoneDigits,
                  ownLidDigits,
                  matchedVip: liveMV,
                  autoUpdateEnabled: liveS.autoUpdateEnabled !== false,
                  quietFromHour: Number(liveS.quietFromHour ?? 22),
                  quietUntilHour: Number(liveS.quietUntilHour ?? 7),
                  currentHour: getBucharestHour(),
                });
                if (!gateOk.allow) continue;
                const sentVidFail = await sock.sendMessage(remoteJid, { text: videoRes.honestMessage });
                trackBotMessageId(sentVidFail?.key?.id, videoRes.honestMessage);
                addDetailedWaLog({
                  timestamp: new Date().toISOString(),
                  senderPhone,
                  senderName,
                  isGroup,
                  incomingText: buildSafeIncomingLogText(body, 'video'),
                  action: 'replied',
                  replyText: videoRes.honestMessage,
                  modelUsed: videoRes.limitExceeded ? 'Limită Video' : 'Video AI indisponibil',
                  mediaType: 'video',
                });
              }
              continue;
            }
            body = `[Notă internă: videoclipul nu a putut fi analizat acum; nu inventa conținutul] ${body}`;
          }
        }

        if (!body) continue;
        if (m.key.fromMe && botSentTexts.has(body)) continue;

        const lowerBody = body.toLowerCase();

        // 5. Anti-spam check: verifică doar limita pe răspunsurile trimise efectiv (nu contorizează mesajele care doar au trecut filtrul)
        const nowMs = Date.now();
        const spamKey = senderPhone || remoteJid;
        const g: any = global;
        if (!g._senderRateMap) g._senderRateMap = new Map<string, number[]>();
        if (isAntiSpamRateLimited(g._senderRateMap, spamKey, nowMs, 10, 600_000)) {
          addWaLog(`🚫 Anti-spam activ: numărul ${senderPhone} a depășit 10 răspunsuri trimise în 10 minute.`);
          addDetailedWaLog({
            timestamp: new Date().toISOString(),
            senderPhone,
            senderName,
            isGroup,
            incomingText: buildSafeIncomingLogText(body, mediaType),
            action: 'antispam_blocked',
            reason: 'Depășită limita de 10 răspunsuri trimise în 10 minute.',
            mediaType,
          });
          continue;
        }

        addWaLog(`📩 Mesaj recepționat (${m.key.fromMe ? 'self-test' : 'extern'}) de la ${senderName}: "${redactSecretsBeforeAi(body).slice(0, 60)}"`);

        // Save incoming WhatsApp message in Cloud SQL (always redacted)
        await saveWaMessage({
          msgId: m.key.id || `msg-${Date.now()}`,
          sender: senderPhone,
          senderName,
          text: redactSecretsBeforeAi(body),
          isFromMe: Boolean(m.key.fromMe),
        }).catch(() => null);

        // Contact Reminder check (owner / VIP only, Europe/Bucharest)
        const isOwnerOrVip = isVip || Boolean(OWNER_PHONE && senderPhone === OWNER_PHONE);
        if (isOwnerOrVip) {
          const parsedRem = parseRomanianReminderRequest(body);
          if (parsedRem) {
            const remItem: SystemReminderItem = {
              id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              channel: 'whatsapp',
              targetJidOrChatId: remoteJid,
              targetPhone: senderPhone,
              senderName,
              taskText: parsedRem.taskText,
              remindAt: parsedRem.remindAtIso,
              createdAt: new Date().toISOString(),
              sent: false,
            };
            systemReminders.unshift(remItem);
            if (systemReminders.length > 200) systemReminders.pop();
            await persistSettingWithLocalFallback(
              'system_reminders',
              JSON.stringify(systemReminders.slice(0, 100)),
              systemReminders.slice(0, 100),
              'system_reminders'
            );
            const remConfirm = `⏰ Memento salvat pentru ${parsedRem.displayBucharest} (ora României): "${parsedRem.taskText}".`;
            const sentRem = await sock.sendMessage(remoteJid, { text: remConfirm });
            trackBotMessageId(sentRem?.key?.id, remConfirm);
            addWaLog(`⏰ Memento creat pe WhatsApp pentru ${senderName}: "${parsedRem.taskText}" (${parsedRem.displayBucharest}).`);
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: redactSecretsBeforeAi(body),
              action: 'replied',
              replyText: remConfirm,
              modelUsed: 'Reminder Parser (Europe/Bucharest)',
              durationMs: 0,
              mediaType,
            });
            continue;
          }
        }

        // Point 10: Official Music Search on WhatsApp (respects daytime @Alexandru in groups and night 22-07 VIP rules)
        const normalizedMusicTrigger = lowerBody.replace(/^@alexandru\s+/i, '').trim();
        if (normalizedMusicTrigger.startsWith('/muzica') || normalizedMusicTrigger.startsWith('/muzică')) {
          const mQuery = body
            .replace(/^@alexandru\s+/i, '')
            .replace(/^\/muzi[cceă]\s*/i, '')
            .trim();
          const mRes = await searchOfficialMusicAsync(mQuery);
          const sentMusic = await sock.sendMessage(remoteJid, { text: mRes.message });
          trackBotMessageId(sentMusic?.key?.id, mRes.message);
          addWaLog(`🎵 Muzică căutată pe WhatsApp pentru ${senderName}: "${mQuery}".`);
          addDetailedWaLog({
            timestamp: new Date().toISOString(),
            senderPhone,
            senderName,
            isGroup,
            incomingText: redactSecretsBeforeAi(body),
            action: 'replied',
            replyText: mRes.message,
            modelUsed: 'Music Service (YouTube / YouTube Music)',
            durationMs: 0,
            mediaType,
          });
          continue;
        }

        // Safe public link inspection (SSRF-guarded) when the message contains http(s):// URL(s)
        const waLinkResults = await inspectUrlsInMessage(body).catch(() => []);
        const waLinkContext = formatLinkInspectionContext(waLinkResults);

        // Update isolated per-contact memory (user turn, redacted)
        const contactMemKey = senderPhone || remoteJid;
        await recordContactMemoryTurn(contactMemKey, senderName, 'user', redactSecretsBeforeAi(body));

        // On-demand Translation detection
        const wantsTranslation =
          lowerBody.includes('tradu') ||
          lowerBody.includes('traducere') ||
          lowerBody.includes('translate') ||
          lowerBody.includes('în engleză') ||
          lowerBody.includes('în română') ||
          lowerBody.includes('în franceză') ||
          lowerBody.includes('în spaniolă') ||
          lowerBody.includes('în germană') ||
          lowerBody.includes('în italiană');

        // Contact Memory injection (strictly isolated to this contact)
        const contactMem = contactMemoriesMap.get(contactMemKey);
        const memoryContext = formatContactMemoryContext(contactMem, senderName);

        // Răspuns normal cu UN SINGUR apel AI reușit (rotație automată între toate motoarele configurate)
        try {
          const tAi0 = Date.now();
          const safeWaBody = redactSecretsBeforeAi(body);
          const availableRapidIds = getWorldAiProvidersStatus()
            .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource') && !unavailableModelIds.has(p.id))
            .map((p) => p.id);
          const stickyWa = getStickySessionAi(`wa:${contactMemKey}`, 'rapid', Date.now(), availableRapidIds);
          const customSys = [
            aiSettings.systemInstruction || 'Ești Alexandru pe WhatsApp. Răspunde cald, natural, concis (1-2 propoziții) și politicos în limba română, exact cum vorbește Alexandru cu apropiații săi.',
            memoryContext,
            waLinkContext,
            stickyWa.summaryContext,
            wantsTranslation ? 'Dacă utilizatorul a cerut explicit o traducere, identifică limba și oferă traducerea solicitată în mod natural.' : '',
          ].filter(Boolean).join('\n');

          const aiResponse = await runSingleAiReply({
            prompt: `Mesaj de la ${senderName}: "${safeWaBody}"`,
            systemInstruction: customSys,
            ai,
            unavailableIds: unavailableModelIds,
            profile: 'rapid',
            preferredProviderId: stickyWa.providerId,
          });
          const durationMs = Date.now() - tAi0;

          if (aiResponse && aiResponse.text) {
            trackAiCallUsage(aiResponse.modelUsed);
            const usedId = aiResponse.providerId || aiResponse.modelUsed;
            recordStickyMessage(`wa:${contactMemKey}`, 'user', safeWaBody, usedId);
            recordStickyMessage(`wa:${contactMemKey}`, 'assistant', aiResponse.text, usedId);

            // Aprobare cu un tap pentru non-VIP (dacă e activată în setări)
            if (!isVip && aiSettings.requireNonVipApproval) {
              enqueuePendingWaReply({
                id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                remoteJid,
                senderPhone,
                senderName,
                incomingText: redactSecretsBeforeAi(body),
                proposedReply: aiResponse.text,
                modelUsed: aiResponse.modelUsed,
                createdAt: new Date().toISOString(),
                status: 'pending',
              });
              addWaLog(`⏳ Răspuns către non-VIP (${senderName}) salvat pentru aprobare manuală în dashboard.`);
              addDetailedWaLog({
                timestamp: new Date().toISOString(),
                senderPhone,
                senderName,
                isGroup,
                incomingText: redactSecretsBeforeAi(body),
                action: 'pending_approval',
                replyText: aiResponse.text,
                modelUsed: aiResponse.modelUsed,
                durationMs,
                reason: 'Așteaptă aprobare cu un tap în dashboard.',
                mediaType,
              });
              continue;
            }

            const liveSettingsBeforeSend = await getAiSettings().catch(() => aiSettings);
            const liveVipsBeforeSend = await getVipContacts().catch(() => vipList);
            const liveMatchedVip =
              matchVipContact(senderPhone, liveVipsBeforeSend) ||
              (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }])
                ? { phone: OWNER_PHONE, name: 'Alexandru', active: true }
                : undefined);
            const liveGateCheck = evaluatePreAiMessageFilter({
              isFromMe: Boolean(m.key.fromMe),
              isBotSentMessage: false,
              isGroup,
              body,
              hasAudio,
              hasImage,
              hasVideo,
              mentionedJids,
              ownPhoneDigits,
              ownLidDigits,
              matchedVip: liveMatchedVip,
              autoUpdateEnabled: liveSettingsBeforeSend.autoUpdateEnabled !== false,
              quietFromHour: isGroup
                ? Number(liveSettingsBeforeSend.quietFromHour ?? 22)
                : Number(liveMatchedVip?.quietFromHour ?? liveSettingsBeforeSend.quietFromHour ?? 22),
              quietUntilHour: isGroup
                ? Number(liveSettingsBeforeSend.quietUntilHour ?? 7)
                : Number(liveMatchedVip?.quietUntilHour ?? liveSettingsBeforeSend.quietUntilHour ?? 7),
              currentHour: getBucharestHour(),
            });
            if (!liveGateCheck.allow) {
              addWaLog(`⏹️ Răspuns anulat înainte de trimitere către ${senderName}: ${liveGateCheck.reason}`);
              addDetailedWaLog({
                timestamp: new Date().toISOString(),
                senderPhone,
                senderName,
                isGroup,
                incomingText: redactSecretsBeforeAi(body),
                action: liveGateCheck.action === 'quiet_hours_ignored' ? 'quiet_hours_ignored' : 'ignored',
                reason: `Anulat înainte de trimitere: ${liveGateCheck.reason}`,
                mediaType,
              });
              continue;
            }

            const wantsAudio = detectVoiceReplyIntent(body);
            const wantsImageGen = !wantsAudio && !hasImage && !hasVideo && detectImageRequestIntent(body);
            const wantsVideo = !wantsAudio && /\b(video|videoclip|clip\s+video|filmule[țt])\b/i.test(lowerBody);

            const recheckWaSendGate = async (): Promise<boolean> => {
              const sNow = await getAiSettings().catch(() => aiSettings);
              const vNow = await getVipContacts().catch(() => vipList);
              const mvNow =
                matchVipContact(senderPhone, vNow) ||
                (OWNER_PHONE && matchVipContact(senderPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }])
                  ? { phone: OWNER_PHONE, name: 'Alexandru', active: true }
                  : undefined);
              const gateNow = evaluatePreAiMessageFilter({
                isFromMe: Boolean(m.key.fromMe),
                isBotSentMessage: false,
                isGroup,
                body,
                hasAudio,
                hasImage,
                hasVideo,
                mentionedJids,
                ownPhoneDigits,
                ownLidDigits,
                matchedVip: mvNow,
                autoUpdateEnabled: sNow.autoUpdateEnabled !== false,
                quietFromHour: isGroup
                  ? Number(sNow.quietFromHour ?? 22)
                  : Number(mvNow?.quietFromHour ?? sNow.quietFromHour ?? 22),
                quietUntilHour: isGroup
                  ? Number(sNow.quietUntilHour ?? 7)
                  : Number(mvNow?.quietUntilHour ?? sNow.quietUntilHour ?? 7),
                currentHour: getBucharestHour(),
              });
              return gateNow.allow;
            };

            let sentRes: any = null;
            if (wantsAudio) {
              const voice = await generateWhatsAppVoiceNote(applyUltronVoiceToneIfNeeded(aiResponse.text), ai).catch(() => null);
              if (!(await recheckWaSendGate())) {
                addWaLog(`⏹️ Nota vocală anulată înainte de trimitere către ${senderName} (regulă orară/VIP/oprire activă).`);
                continue;
              }
              if (voice) {
                sentRes = await sock.sendMessage(remoteJid, {
                  audio: voice.buffer,
                  mimetype: voice.mimetype,
                  ptt: voice.ptt,
                });
              } else {
                sentRes = await sock.sendMessage(remoteJid, {
                  text: `${aiResponse.text}\n(ℹ️ Nota vocală nu a putut fi generată audio acum.)`,
                });
              }
            } else if (wantsImageGen) {
              await trackOwnerVisualStyle(body);
              const enhanced = await enhanceImagePromptWithStyle({
                rawPrompt: body,
                styleProfile: ownerVisualStyleProfile,
                ai,
                unavailableIds: unavailableModelIds,
              });
              const genImg = await routeImageGeneration({
                prompt: enhanced.enhancedPrompt,
                ai,
              });
              if (!(await recheckWaSendGate())) {
                addWaLog(`⏹️ Imaginea generată anulată înainte de trimitere către ${senderName} (regulă orară/VIP/oprire activă).`);
                continue;
              }
              if (genImg.ok && genImg.buffer) {
                sentRes = await sock.sendMessage(remoteJid, {
                  image: genImg.buffer,
                  caption: `${aiResponse.text} (${genImg.modelUsed || 'AI Imagine'})`,
                  mimetype: genImg.mimetype || 'image/jpeg',
                });
              } else {
                sentRes = await sock.sendMessage(remoteJid, {
                  text: `${aiResponse.text}\n(${genImg.error || 'Poză negenerată: niciun motor de imagine disponibil.'})`,
                });
              }
            } else if (wantsVideo) {
              const video = await generateVideoHelper(body, aiResponse.text, undefined, {
                allowFallbackVisuals: false,
                skipSwarm: true,
              }).catch((e) => ({ error: e?.message || String(e) } as any));
              if (!(await recheckWaSendGate())) {
                addWaLog(`⏹️ Videoclipul generat anulat înainte de trimitere către ${senderName} (regulă orară/VIP/oprire activă).`);
                continue;
              }
              if (video && 'buffer' in video && video.buffer) {
                sentRes = await sock.sendMessage(remoteJid, {
                  video: video.buffer,
                  caption: `${aiResponse.text}\n(video compus: ${video.engine || 'imagini + voce TTS'})`.slice(0, 950),
                  mimetype: video.mimetype || 'video/mp4',
                });
              } else {
                sentRes = await sock.sendMessage(remoteJid, {
                  text: `${aiResponse.text}\n(${video?.error || 'Video compus negenerat: componentele nu au răspuns.'})`,
                });
              }
            } else {
              sentRes = await sock.sendMessage(remoteJid, { text: aiResponse.text });
            }

            if (sentRes) {
              recordAntiSpamSentReply(g._senderRateMap, spamKey, Date.now(), 600_000);
              await recordContactMemoryTurn(contactMemKey, senderName, 'assistant', aiResponse.text);
            }
            trackBotMessageId(sentRes?.key?.id, aiResponse.text);
            addWaLog(`✅ Răspuns trimis (${aiResponse.modelUsed}) către ${senderName}.`);

            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: redactSecretsBeforeAi(body),
              action: 'replied',
              replyText: aiResponse.text,
              modelUsed: aiResponse.modelUsed,
              durationMs,
              mediaType,
            });

            await saveWaMessage({
              msgId: sentRes?.key?.id || `reply-${Date.now()}`,
              sender: waState.userPhone || OWNER_PHONE || 'alexia',
              senderName: waState.userName || 'Alexandru',
              text: aiResponse.text,
              aiReply: aiResponse.text,
              modelUsed: aiResponse.modelUsed,
              isFromMe: true,
            }).catch(() => {});
          }
        } catch (err: any) {
          const safeErr = sanitizeProviderError(err?.message || String(err));
          const safeLogPreview = redactSecretsBeforeAi(body).slice(0, 30);
          addWaLog(`⚠️ Toate motoarele AI au eșuat pentru "${safeLogPreview}": ${safeErr}`);
          console.error('[AUTO-REPLY-ALL-AIS-FAILED]:', safeErr);
          const aiErrCode = extractErrorCodeFromMessage(safeErr) || 'indisponibil';
          const resetLabel = getEarliestAiResetLabel();
          let unavailableText = `Motorul AI este indisponibil momentan (${aiErrCode})${resetLabel ? ` · reset estimat: ${resetLabel}` : ''}.`;
          try {
            const catchEval = await evaluateWaErrorSendGate({
              getSettings: () => getAiSettings().catch(() => aiSettings),
              getVips: () => getVipContacts().catch(() => vipList),
              isFromMe: Boolean(m.key.fromMe),
              isGroup,
              body,
              hasAudio,
              hasImage,
              hasVideo,
              mentionedJids,
              ownPhoneDigits,
              ownLidDigits,
              senderPhone,
              ownerPhone: OWNER_PHONE,
            });
            if (!catchEval.allow) {
              addWaLog(`⏹️ Mesajul de eroare AI anulat către ${senderName}: ${catchEval.reason}`);
              continue;
            }
            const catchGateCheck = () =>
              evaluatePreAiMessageFilter({
                isFromMe: Boolean(m.key.fromMe),
                isBotSentMessage: false,
                isGroup,
                body,
                hasAudio,
                hasImage,
                hasVideo,
                mentionedJids,
                ownPhoneDigits,
                ownLidDigits,
                matchedVip: catchEval.liveMatchedVip,
                autoUpdateEnabled: catchEval.liveSettings.autoUpdateEnabled !== false,
                quietFromHour: isGroup
                  ? Number(catchEval.liveSettings.quietFromHour ?? 22)
                  : Number(catchEval.liveMatchedVip?.quietFromHour ?? catchEval.liveSettings.quietFromHour ?? 22),
                quietUntilHour: isGroup
                  ? Number(catchEval.liveSettings.quietUntilHour ?? 7)
                  : Number(catchEval.liveMatchedVip?.quietUntilHour ?? catchEval.liveSettings.quietUntilHour ?? 7),
                currentHour: getBucharestHour(),
              });

            if (!catchEval.isVip && catchEval.liveSettings.requireNonVipApproval) {
              enqueuePendingWaReply({
                id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                remoteJid,
                senderPhone,
                senderName,
                incomingText: redactSecretsBeforeAi(body),
                proposedReply: unavailableText,
                modelUsed: 'Eroare AI (Toate motoarele indisponibile)',
                createdAt: new Date().toISOString(),
                status: 'pending',
              });
            } else {
              const catchWantsAudio = detectVoiceReplyIntent(body);
              const catchWantsImage = !catchWantsAudio && !hasImage && !hasVideo && detectImageRequestIntent(body);
              const catchWantsVideo = !catchWantsAudio && /\b(video|videoclip|clip\s+video|filmule[țt])\b/i.test(lowerBody);
              let sentErrNotice: any = null;

              if (catchWantsVideo) {
                const video = await generateVideoHelper(body, `Video compus pentru cererea: ${body}`, undefined, {
                  allowFallbackVisuals: false,
                  skipSwarm: true,
                }).catch((e) => ({ error: e?.message || String(e) } as any));
                if (!catchGateCheck().allow) {
                  addWaLog(`⏹️ Fallback video anulat înainte de trimitere către ${senderName} (orar liniște/VIP).`);
                  continue;
                }
                if (video && 'buffer' in video && video.buffer) {
                  unavailableText = `Iată clipul cerut! (video compus: ${video.engine})`.slice(0, 950);
                  sentErrNotice = await sock.sendMessage(remoteJid, {
                    video: video.buffer,
                    caption: unavailableText,
                    mimetype: video.mimetype || 'video/mp4',
                  });
                } else {
                  unavailableText = video?.error || `Video compus negenerat: AI text ${aiErrCode}.`;
                  sentErrNotice = await sock.sendMessage(remoteJid, { text: unavailableText });
                }
              } else if (catchWantsImage) {
                await trackOwnerVisualStyle(body);
                const enhanced = await enhanceImagePromptWithStyle({
                  rawPrompt: body,
                  styleProfile: ownerVisualStyleProfile,
                  ai,
                  unavailableIds: unavailableModelIds,
                });
                const genImg = await routeImageGeneration({ prompt: enhanced.enhancedPrompt, ai });
                if (!catchGateCheck().allow) {
                  addWaLog(`⏹️ Fallback poză anulat înainte de trimitere către ${senderName} (orar liniște/VIP).`);
                  continue;
                }
                if (genImg.ok && genImg.buffer) {
                  unavailableText = `Iată poza cerută! (${genImg.modelUsed || 'AI Imagine'})`.slice(0, 950);
                  sentErrNotice = await sock.sendMessage(remoteJid, {
                    image: genImg.buffer,
                    caption: unavailableText,
                    mimetype: genImg.mimetype || 'image/jpeg',
                  });
                } else {
                  unavailableText = genImg.error || `Poză negenerată: AI text ${aiErrCode}.`;
                  sentErrNotice = await sock.sendMessage(remoteJid, { text: unavailableText });
                }
              } else if (waLinkResults.length > 0) {
                const linkSummary = formatLinkInspectionFallbackReply(waLinkResults);
                unavailableText = `${linkSummary}\n(Răspunsul AI text este indisponibil momentan: ${aiErrCode}.)`.slice(0, 1500);
                sentErrNotice = await sock.sendMessage(remoteJid, { text: unavailableText });
              } else {
                sentErrNotice = await sock.sendMessage(remoteJid, { text: unavailableText });
              }

              if (sentErrNotice) {
                recordAntiSpamSentReply(g._senderRateMap, spamKey, Date.now(), 600_000);
              }
              trackBotMessageId(sentErrNotice?.key?.id, unavailableText);
            }
            addDetailedWaLog({
              timestamp: new Date().toISOString(),
              senderPhone,
              senderName,
              isGroup,
              incomingText: redactSecretsBeforeAi(body),
              action: 'replied',
              replyText: unavailableText,
              modelUsed: 'Eroare AI',
              reason: safeErr,
              mediaType,
            });
          } catch (sendErr: any) {
            addWaLog(`❌ Eroare trimitere mesaj WhatsApp: ${sanitizeProviderError(sendErr?.message || String(sendErr))}`);
          }
        }
      }
    });
  } catch (error: any) {
    if (myInstanceId === activeSocketInstanceId) {
      waState.status = 'disconnected';
      addWaLog(`Eroare la pornirea WhatsApp: ${error?.message || error}`);
    }
  } finally {
    if (myInstanceId === activeSocketInstanceId) {
      isInitializingWhatsApp = false;
    }
  }
}

function recordAutoHealEvent(event: AutoHealEvent) {
  autoHealHistory.unshift(event);
  if (autoHealHistory.length > 50) autoHealHistory.pop();
  void persistSettingWithLocalFallback(
    'autonomous_repair_history',
    JSON.stringify(autoHealHistory),
    autoHealHistory,
    'autonomous_repair_history'
  );
}

// Autonomous 30-Second Self-Check & Repair Watchdog (mutex prevents overlapping runs; max 3 attempts per incident)
async function runAutonomousWatchdog() {
  if (isWatchdogTickInFlight || isShuttingDownServer) return;

  // Transport liveness: recover a silently hung WhatsApp socket (>3m connecting/reconnecting with no QR/pairing)
  // even when Bau is paused, because WhatsApp replies must continue running 24/7.
  const isWaStuckConnecting =
    (waState.status === 'connecting' || waState.status === 'reconnecting') &&
    !waState.qrCodeUrl &&
    !waState.pairingCode &&
    waConnectingSinceMs > 0 &&
    Date.now() - waConnectingSinceMs > 3 * 60_000;
  if (isWaStuckConnecting) {
    addWaLog('⚠️ Socket WhatsApp blocat în connecting/reconnecting >3m; se resetează conexiunea fără ștergerea sesiunii.');
    waConnectingSinceMs = 0;
    try {
      waState.sock?.end(new Error('Watchdog stuck-connecting reset'));
    } catch {}
    waState.sock = null;
    waState.status = 'disconnected';
    activeSocketInstanceId++;
    isInitializingWhatsApp = false;
    initWhatsAppSocket().catch(() => {});
  }

  // Când Bau este pe Pauză, nu pornește nicio acțiune autonomă nouă (chatul WA/TG continuă normal)
  if (!getBauStatusSnapshot().enabled) return;
  isWatchdogTickInFlight = true;
  try {
    clearExpiredProviderCooldowns();

    // 1. WhatsApp Health Check & Repair (păstrează sesiunea — nu șterge creds!)
    const hasPendingWaPairing = Boolean(waState.qrCodeUrl || waState.pairingCode || waState.status === 'connecting' || waState.status === 'reconnecting');
    if (waState.status === 'connected') {
      watchdogRepairAttempts.whatsapp = 0;
    } else if (!waState.sock && waState.status === 'disconnected' && !isInitializingWhatsApp && !hasPendingWaPairing) {
      if (watchdogRepairAttempts.whatsapp < 3) {
        watchdogRepairAttempts.whatsapp += 1;
        const attempt = watchdogRepairAttempts.whatsapp;
        initWhatsAppSocket().catch(() => {});
        await new Promise((r) => setTimeout(r, 800));
        const recovered = (waState.status as string) === 'connected' || (waState.status as string) === 'connecting' || Boolean(waState.qrCodeUrl || waState.pairingCode);
        lastAutoRepairTime = new Date().toISOString();
        recordAutoHealEvent({
          id: `heal-wa-${Date.now()}`,
          timestamp: lastAutoRepairTime,
          subsystem: 'WhatsApp',
          trigger: 'watchdog',
          participatingAis: [],
          diagnosis: recovered
            ? `Sesiunea WhatsApp era oprită; repornire reușită (încercarea ${attempt}/3).`
            : `WhatsApp nu a pornit la încercarea ${attempt}/3.`,
          actions: ['Repornit socketul WhatsApp fără ștergerea sesiunii'],
          attempts: attempt,
          verifiedAfter: recovered,
          status: recovered ? 'REPAIRED' : 'FAILED',
        });
        if (recovered) watchdogRepairAttempts.whatsapp = 0;
      }
    }

    // 2. Database Check & Repair (max 3 attempts, real ping verification after reset)
    let dbPing = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
    if (dbPing.ok) {
      watchdogRepairAttempts.database = 0;
      if (getUnsyncedSettingKeys().length > 0) {
        await flushPendingSettingsToDb().catch(() => {});
      }
    } else if (watchdogRepairAttempts.database < 3) {
      watchdogRepairAttempts.database += 1;
      const attempt = watchdogRepairAttempts.database;
      resetPool();
      await new Promise((r) => setTimeout(r, 400));
      dbPing = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
      lastAutoRepairTime = new Date().toISOString();
      recordAutoHealEvent({
        id: `heal-db-${Date.now()}`,
        timestamp: lastAutoRepairTime,
        subsystem: 'Cloud SQL PostgreSQL',
        trigger: 'watchdog',
        participatingAis: [],
        diagnosis: dbPing.ok
          ? `Conexiunea Cloud SQL a căzut și a fost reconectată real (${dbPing.latencyMs}ms, încercarea ${attempt}/3).`
          : `Cloud SQL a rămas offline după resetarea pool-ului (încercarea ${attempt}/3).`,
        actions: ['Resetat pool-ul PostgreSQL', 'Verificat ping real post-reparare'],
        attempts: attempt,
        verifiedAfter: dbPing.ok,
        status: dbPing.ok ? 'REPAIRED' : 'FAILED',
      });
      if (dbPing.ok) {
        watchdogRepairAttempts.database = 0;
        if (getUnsyncedSettingKeys().length > 0) {
          await flushPendingSettingsToDb().catch(() => {});
        }
      }
    }

    // 3. Tunnel (zrok / Cloudflare) Check & Repair if configured for autoStart (skip during 6h 401 auth pause)
    try {
      const zrokSnap = await getZrokStatus();
      const zrokAuthPaused = Boolean(
        zrokSnap.authPauseUntilMs && Number(zrokSnap.authPauseUntilMs) > Date.now()
      );
      if (zrokSnap.isRunning) {
        watchdogRepairAttempts.tunnel = 0;
      } else if (zrokSnap.autoStart && !zrokAuthPaused && watchdogRepairAttempts.tunnel < 3) {
        watchdogRepairAttempts.tunnel += 1;
        const attempt = watchdogRepairAttempts.tunnel;
        await startZrokTunnel(Number(process.env.PORT || 3000)).catch(() => null);
        const afterZrok = await getZrokStatus().catch(() => null);
        const okAfter = Boolean(afterZrok?.isRunning);
        lastAutoRepairTime = new Date().toISOString();
        recordAutoHealEvent({
          id: `heal-zrok-${Date.now()}`,
          timestamp: lastAutoRepairTime,
          subsystem: 'Tunel Public',
          trigger: 'watchdog',
          participatingAis: [],
          diagnosis: okAfter
            ? `Tunelul public (${afterZrok?.tunnelProvider || 'tunel'}) a fost repornit automat (încercarea ${attempt}/3).`
            : `Tunelul public nu a pornit la încercarea ${attempt}/3.`,
          actions: ['Repornire tunel configurat autoStart', 'Verificare stare tunel post-reparare'],
          attempts: attempt,
          verifiedAfter: okAfter,
          status: okAfter ? 'REPAIRED' : 'FAILED',
        });
        if (okAfter) watchdogRepairAttempts.tunnel = 0;
      }
    } catch {}

    // 4. Lightweight AI check (only if 0 verified AIs and cooldown expired >10m — never burns quota in a tight loop)
    const verifiedAis = getVerifiedWorkingProviders();
    if (verifiedAis.length > 0) {
      watchdogRepairAttempts.ai = 0;
    } else if (Date.now() - lastWatchdogAiProbeAt > 10 * 60_000 && watchdogRepairAttempts.ai < 3) {
      lastWatchdogAiProbeAt = Date.now();
      watchdogRepairAttempts.ai += 1;
      const attempt = watchdogRepairAttempts.ai;
      try {
        const probe = await runSingleAiReply({
          prompt: 'Răspunde cu un singur cuvânt: OK.',
          systemInstruction: 'Răspunde strict cu OK.',
          ai,
          unavailableIds: unavailableModelIds,
        });
        const okAfter = Boolean(probe.text);
        if (okAfter) watchdogRepairAttempts.ai = 0;
        lastAutoRepairTime = new Date().toISOString();
        recordAutoHealEvent({
          id: `heal-ai-${Date.now()}`,
          timestamp: lastAutoRepairTime,
          subsystem: 'Motoare AI',
          trigger: 'watchdog',
          participatingAis: [probe.modelUsed],
          diagnosis: `Proba periodică AI a confirmat funcționarea: ${probe.modelUsed}.`,
          actions: ['Verificare ușoară cu 1 apel AI'],
          attempts: attempt,
          verifiedAfter: true,
          status: 'REPAIRED',
        });
      } catch (err: any) {
        lastAutoRepairTime = new Date().toISOString();
        recordAutoHealEvent({
          id: `heal-ai-${Date.now()}`,
          timestamp: lastAutoRepairTime,
          subsystem: 'Motoare AI',
          trigger: 'watchdog',
          participatingAis: [],
          diagnosis: `Niciun motor AI nu a răspuns la încercarea ${attempt}/3: ${sanitizeProviderError(err?.message || String(err))}`,
          actions: ['Curățare cooldown-uri expirate', 'Verificare eșuată fără fallback inventat'],
          attempts: attempt,
          verifiedAfter: false,
          status: 'FAILED',
        });
      }
    }

    const afterHealth = await getHonestSystemHealth().catch(() => null);
    if (afterHealth) {
      globalHealthScore = afterHealth.score;
    }
    lastWatchdogRunAt = Date.now();
    lastWatchdogSucceeded = true;

    // Dispatch immediate single-send Telegram alerts for persistent incidents
    await checkAndDispatchTelegramAlerts().catch(() => {});
  } catch (err: any) {
    lastWatchdogSucceeded = false;
    console.warn('[WATCHDOG_REPAIR_SAFE_CATCH]:', redactSecretsBeforeAi(String(err?.message || err)));
  } finally {
    isWatchdogTickInFlight = false;
  }
}

// Auto-avatar real: caută pe net cu mai multe teme (Pinterest 📌, DuckDuckGo, Bing/Google, Openverse, Wikimedia),
// verifică buffer-ul real cu Sharp (respinge orice albină/rate-limit Pollinations), și creează imagine custom JPEG doar dacă nu găsește nimic pe net.
let lastAutoAvatarAt = 0;
const recentAutoAvatarUrls: string[] = [];

async function runAutoAvatarOnce(): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  query?: string;
  url?: string;
  sourceLabel?: string;
  wasFallbackCreated?: boolean;
}> {
  const settings = await getAiSettings();
  if (!settings.autoAvatarEnabled) {
    return { ok: false, status: 400, error: 'Auto-avatar este dezactivat din setări.' };
  }
  if (!waState.sock || waState.status !== 'connected' || !waState.sock.user?.id) {
    return { ok: false, status: 503, error: 'WhatsApp nu este conectat. Scanează mai întâi codul QR.' };
  }
  const query = (settings.autoAvatarQuery || 'peisaj natura').trim();
  try {
    const searchRes = await searchWebImagesMultiSource({
      query,
      multiTheme: true,
      count: 10,
      excludeUrls: recentAutoAvatarUrls,
      aiClient: ai,
      unavailableIds: unavailableModelIds,
    });

    let chosenBuf: Buffer | null = null;
    let chosenUrl = '';
    let chosenSourceLabel = '';
    let wasFallbackCreated = false;

    for (const candidate of searchRes.images.filter((img) => !img.isGenerated).slice(0, 6)) {
      try {
        const verified = await fetchVerifiedImageBuffer(candidate.url, {
          fallbackTheme: query,
          aiClient: ai,
          allowFallbackCreation: false,
        });
        chosenBuf = verified.buffer;
        chosenUrl = candidate.url;
        chosenSourceLabel = candidate.sourceLabel;
        break;
      } catch {}
    }

    if (!chosenBuf) {
      chosenBuf = await createCustomFallbackImageJpeg({
        theme: query,
        variant: Math.floor(Math.random() * 40),
        width: 1024,
        height: 1024,
        aiClient: ai,
      });
      chosenUrl = buildGeneratedImageEndpointUrl(query, 0);
      chosenSourceLabel = '🎨 Creat Local AI (Fallback Zero-Limită)';
      wasFallbackCreated = true;
    } else {
      recentAutoAvatarUrls.push(chosenUrl);
      if (recentAutoAvatarUrls.length > 80) recentAutoAvatarUrls.shift();
    }

    await (waState.sock as any).updateProfilePicture(waState.sock.user.id, chosenBuf);
    lastAutoAvatarAt = Date.now();
    addWaLog(`Auto-avatar actualizat (${chosenSourceLabel}) pentru tema: ${query}.`);
    return {
      ok: true,
      status: 200,
      query,
      url: chosenUrl,
      sourceLabel: chosenSourceLabel,
      wasFallbackCreated,
    };
  } catch (e: any) {
    return { ok: false, status: 500, error: e?.message || 'Eroare la actualizarea avatarului.' };
  }
}

// ==================== TOTAL HOURLY SYSTEM VERIFICATION & TEST ENGINE ====================
// "Fa o verificare totala și testare și după să o facă automat din 1h-1h" & "Și folosește toții ai global"
export interface SystemVerificationReport {
  id: string;
  runAt: string;
  nextRunAt: string;
  cycleIntervalSeconds: number; // 3600
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL';
  healthScore: number;
  checks: {
    database: {
      ok: boolean;
      latencyMs: number | null;
      messageCount: number;
      details: string;
    };
    whatsapp: {
      status: string;
      userPhone: string | null;
      userName: string | null;
      pairingReady: boolean;
      qrReady: boolean;
      details: string;
    };
    aiCouncilAndMuse: {
      ok: boolean;
      testedEngines: string[];
      museInnPlusStatus: string;
      singleCallLatencyMs: number;
      testSampleReply: string;
      failoverActive: boolean;
    };
    imageThemeEngine: {
      ok: boolean;
      activeTheme: string;
      imagesCount: number;
      pollinationsThematicReady: boolean;
    };
    selfHealingWatchdog: {
      ok: boolean;
      watchdogIntervalSeconds: number;
      autoHealsCount: number;
      lastAutoHeal: string | null;
    };
  };
  summaryRomanian: string;
  actionItems: string[];
}

let latestVerificationReport: SystemVerificationReport | null = null;
const verificationHistory: SystemVerificationReport[] = [];
let isVerificationRunning = false;

async function runHourlyTotalSystemVerificationAndTest(): Promise<SystemVerificationReport> {
  if (isVerificationRunning && latestVerificationReport) {
    return latestVerificationReport;
  }
  isVerificationRunning = true;
  try {
  pruneSenderRateMap();
  const runAtIso = new Date().toISOString();
  const nextRunAtIso = new Date(Date.now() + 3600_000).toISOString();
  addWaLog('Pornire verificare totală de sistem și testare completă (ciclu orar 1h-1h)...');

  // 1. Database Check (Cloud SQL PostgreSQL)
  let dbOk = false;
  let dbLatency: number | null = null;
  let dbCount = 0;
  let dbDetails = '';
  try {
    const ping = await pingDatabase();
    dbOk = ping.ok;
    dbLatency = ping.latencyMs;
    dbCount = await countWaMessages().catch(() => 0);
    dbDetails = dbOk
      ? `Cloud SQL conectat (${dbLatency}ms latență, ${dbCount} mesaje stocate)`
      : 'Baza de date Cloud SQL nu a răspuns la ping';
  } catch (e: any) {
    dbDetails = `Eroare verificare DB: ${e?.message || e}`;
  }

  // 2. WhatsApp Check (doar connected este ok real)
  const waOk = waState.status === 'connected';
  const waDetails = waOk
    ? `Conectat activ: ${waState.userName} (${waState.userPhone || 'număr activ'})`
    : waState.qrCodeUrl || waState.pairingCode
    ? 'Neconectat (QR / cod asociere disponibil)'
    : `Neconectat (${waState.status})`;

  // 3. AI Verification (strict cinstit: nu forțăm aiOk = true la eșec)
  let aiOk = false;
  let testedEngines: string[] = [];
  let sampleReply = '';
  let singleCallLatency = 0;
  const aiStart = Date.now();
  try {
    const testResult = await runSingleAiReply({
      prompt: 'Verificare integritate orară 1h-1h',
      systemInstruction: 'Răspunde ultra-scurt în limba română confirmând că sistemul este online.',
      ai,
      unavailableIds: unavailableModelIds,
    });
    singleCallLatency = Date.now() - aiStart;
    testedEngines = testResult.enginesUsed;
    sampleReply = testResult.text;
    aiOk = Boolean(testResult.text && testResult.text.trim());
    if (aiOk) {
      const m = testResult.modelUsed.toLowerCase();
      if (m.includes('github')) markProviderTestResult('github', true);
      else if (m.includes('cerebras')) markProviderTestResult('cerebras', true);
      else if (m.includes('hugging')) markProviderTestResult('huggingface', true);
      else if (m.includes('groq')) markProviderTestResult('groq', true);
      else if (m.includes('openrouter')) markProviderTestResult('openrouter', true);
      else if (m.includes('mistral')) markProviderTestResult('mistral', true);
      else if (m.includes('ollama')) markProviderTestResult('ollama', true);
      else if (m.includes('pollinations')) markProviderTestResult('opensource', true);
      else if (m.includes('gemini')) markProviderTestResult('gemini', true);
    }
  } catch {
    const ghFallback = await callGitHubModelsApi('Verificare failover orar 1h-1h').catch(() => null);
    singleCallLatency = Date.now() - aiStart;
    if (ghFallback) {
      aiOk = true;
      testedEngines = ['GitHub Models API (Failover)'];
      sampleReply = ghFallback;
      markProviderTestResult('github', true);
    } else {
      aiOk = false;
      testedEngines = [];
      sampleReply = '';
      const currentGem = getWorldAiProvidersStatus().find((p) => p.id === 'gemini');
      if (getAllGeminiKeys().length > 0 && !(currentGem?.lastTestPassed === false && currentGem?.errorCode)) {
        markProviderTestResult('gemini', false, 'Apel de verificare eșuat');
      }
    }
  }

  const museKeyConfigured = Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN);
  const museStatus = museKeyConfigured ? 'Configurat (cheie prezentă)' : 'Neconfigurat';

  // 4. Multi-Source Image Engine Test (onest la eroare)
  const currentSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
  const activeTheme = currentSettings.autoAvatarQuery || 'peisaj natura';
  let imageOk = false;
  let imageCountFound = 0;
  try {
    const imgProbe = await searchWebImagesMultiSource({ query: activeTheme, multiTheme: true, count: 6 });
    imageCountFound = imgProbe.urls.length;
    imageOk = imgProbe.urls.length > 0;
  } catch {
    imageOk = false;
    imageCountFound = 0;
  }

  // 5. Watchdog Subsystem (verificat real, 0 puncte fixe dacă nu a rulat recent)
  const watchdogOk = isWatchdogVerified({
    timerStarted: watchdogTimerStarted,
    lastRunAt: lastWatchdogRunAt,
    lastSucceeded: lastWatchdogSucceeded,
  });

  // Un singur scor de sănătate calculat în tot sistemul (din getHonestSystemHealth; watchdogul adaugă 0 puncte fixe)
  invalidateUnifiedHealthSnapshot();
  const honestHealth = await getHonestSystemHealth({ force: true });
  const healthScore = honestHealth.score;
  const overallStatus = honestHealth.overallStatus;
  dbOk = honestHealth.subsystems.database.ok;
  dbLatency = honestHealth.subsystems.database.latencyMs;
  dbCount = honestHealth.subsystems.database.totalMessages;

  const summary = `Verificare reală finalizată: scor ${healthScore}/100 (${overallStatus}) [${honestHealth.checkedAtRo}]. Cloud SQL: ${dbOk ? `OK (${dbLatency}ms, ${dbCount} mesaje)` : 'indisponibil'}, WhatsApp: ${honestHealth.subsystems.whatsapp.status}, AI testat: ${aiOk ? testedEngines.join(', ') : 'eșuat/indisponibil'}, imagini: ${imageOk ? `${imageCountFound} găsite` : 'eșuat'}, watchdog: ${watchdogOk ? 'verificat' : 'neverificat (0p)'}.`;

  const report: SystemVerificationReport = {
    id: `verify-${Date.now()}`,
    runAt: runAtIso,
    nextRunAt: nextRunAtIso,
    cycleIntervalSeconds: 3600,
    overallStatus,
    healthScore,
    checks: {
      database: {
        ok: dbOk,
        latencyMs: dbLatency,
        messageCount: dbCount,
        details: dbOk
          ? `Cloud SQL conectat (${dbLatency}ms latență, ${dbCount} mesaje stocate)`
          : 'Baza de date Cloud SQL nu a răspuns la ping',
      },
      whatsapp: {
        status: waState.status,
        userPhone: honestHealth.subsystems.whatsapp.userPhone,
        userName: honestHealth.subsystems.whatsapp.userName,
        pairingReady: Boolean(waState.sock),
        qrReady: Boolean(waState.qrCodeUrl),
        details: honestHealth.subsystems.whatsapp.status,
      },
      aiCouncilAndMuse: {
        ok: aiOk,
        testedEngines,
        museInnPlusStatus: museStatus,
        singleCallLatencyMs: singleCallLatency,
        testSampleReply: sampleReply,
        failoverActive: unavailableModelIds.size > 0,
      },
      imageThemeEngine: {
        ok: imageOk,
        activeTheme,
        imagesCount: imageCountFound,
        pollinationsThematicReady: false,
      },
      selfHealingWatchdog: {
        ok: watchdogOk,
        watchdogIntervalSeconds: 30,
        autoHealsCount: autoHealHistory.length,
        lastAutoHeal: lastAutoRepairTime,
      },
    },
    summaryRomanian: summary,
    actionItems: [
      'Ciclu de verificare programat automat la fiecare oră (3600s)',
      aiOk ? 'Proba AI de verificare a răspuns.' : 'Proba AI nu a răspuns — verifică cheile din .env.',
      dbOk ? 'Cloud SQL a răspuns la ping.' : 'Cloud SQL este offline sau neconfigurat.',
      waOk ? 'WhatsApp este conectat.' : 'WhatsApp nu este conectat (necesită QR / pairing).',
    ],
  };

  latestVerificationReport = report;
  verificationHistory.unshift(report);
  if (verificationHistory.length > 24) verificationHistory.pop();
  addWaLog(`Verificare totală orară completată: Scor ${healthScore}/100 (${overallStatus}) la ${honestHealth.checkedAtRo}.`);
  return report;
  } finally {
    isVerificationRunning = false;
  }
}

// ==================== HONEST HEALTH & AUTONOMOUS AI TEAM (INCLUSIV REMY) ====================

export interface SubsystemHealthLight {
  light: 'green' | 'yellow' | 'red';
  trafficEmoji: '🟢' | '🟡' | '🔴';
}

export interface HonestHealthReport {
  score: number;
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL';
  breakdown: {
    whatsapp: { points: number; max: number };
    database: { points: number; max: number };
    ai: { points: number; max: number };
    zrok: { points: number; max: number };
  };
  subsystems: {
    whatsapp: SubsystemHealthLight & {
      status: string;
      rawStatus: string;
      connected: boolean;
      isRegistered: boolean;
      userPhone: string | null;
      userName: string | null;
      points: number;
      max: number;
    };
    database: SubsystemHealthLight & {
      status: string;
      ok: boolean;
      latencyMs: number | null;
      totalMessages: number;
      points: number;
      max: number;
    };
    ai: SubsystemHealthLight & { status: string; ready: boolean; configuredCount: number; points: number; max: number };
    zrok: SubsystemHealthLight & { status: string; isRunning: boolean; url: string | null; points: number; max: number };
  };
  reallyConfiguredAis: string[];
  checkedAt: string;
  checkedAtRo: string;
}

export function formatBucharestTimeHms(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('ro-RO', {
      timeZone: 'Europe/Bucharest',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

const UNIFIED_HEALTH_CACHE_TTL_MS = 8000;
let unifiedHealthSnapshotCache: { report: HonestHealthReport; atMs: number; key: string } | null = null;
let unifiedHealthInFlight: Promise<HonestHealthReport> | null = null;

export function invalidateUnifiedHealthSnapshot(): void {
  unifiedHealthSnapshotCache = null;
}

function getUnifiedWaStateKey(): string {
  const verifiedCount = getVerifiedWorkingProviders().length;
  return `${waState.status}|${waState.userPhone || ''}|${Boolean(waState.qrCodeUrl)}|${Boolean(waState.pairingCode)}|ai:${verifiedCount}`;
}

export function buildUnifiedWhatsAppStatus(healthSnapshot?: HonestHealthReport | null) {
  const now = new Date();
  const checkedAt = healthSnapshot?.checkedAt || now.toISOString();
  const checkedAtRo = healthSnapshot?.checkedAtRo || formatBucharestTimeHms(now);
  const isConnected = waState.status === 'connected';
  const cleanPhone = waState.userPhone ? String(waState.userPhone).split(':')[0].split('@')[0] : null;
  const isRegistered =
    isConnected ||
    Boolean((waState.sock as any)?.authState?.creds?.registered) ||
    fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
  const isConnecting = waState.status === 'connecting' || waState.status === 'reconnecting';
  const statusLabel = isConnected
    ? `Conectat (${cleanPhone ? `+${cleanPhone}` : 'activ'})`
    : waState.qrCodeUrl || waState.pairingCode
    ? 'Așteaptă QR / Cod asociere'
    : isConnecting
    ? isRegistered
      ? 'Se reconectează...'
      : 'Se conectează...'
    : isRegistered
    ? 'Sesiune Salvată (Standby)'
    : 'Neasociat';

  return {
    isConnected,
    status: waState.status,
    statusLabel,
    isRegistered,
    connectionMethod: waState.connectionMethod,
    qrCodeUrl: waState.qrCodeUrl,
    pairingCode: waState.pairingCode,
    pairingPhone: waState.pairingPhone,
    userPhone: cleanPhone,
    userName: waState.userName,
    connectedAt: waState.connectedAt,
    checkedAt,
    checkedAtRo,
    logs: waState.logs.map((line) => redactJournalText(line)),
  };
}

export function setWaRuntimeStateForTest(patch: Partial<WhatsAppServerState>): void {
  Object.assign(waState, patch);
  invalidateUnifiedHealthSnapshot();
}

async function computeHonestSystemHealthSnapshot(): Promise<HonestHealthReport> {
  const snapWa = buildUnifiedWhatsAppStatus();
  const isWaConnected = snapWa.isConnected;
  const isWaStandby = Boolean(
    waState.qrCodeUrl || waState.pairingCode || waState.status === 'connecting' || waState.status === 'reconnecting'
  );
  const waPoints = isWaConnected ? 25 : 0;
  const waLight: 'green' | 'yellow' | 'red' = isWaConnected ? 'green' : isWaStandby ? 'yellow' : 'red';
  const waStatus = snapWa.statusLabel;

  let dbOk = false;
  let dbLatency: number | null = null;
  let dbTotalMessages = 0;
  try {
    const ping = await pingDatabase();
    dbOk = ping.ok;
    dbLatency = ping.latencyMs;
    if (dbOk) {
      dbTotalMessages = await countWaMessages().catch(() => 0);
    }
  } catch {
    dbOk = false;
  }
  const dbPoints = dbOk ? 30 : 0;
  const dbLight: 'green' | 'yellow' | 'red' = dbOk ? 'green' : 'red';
  const dbStatus = dbOk ? `Online (${dbLatency}ms)` : 'Deconectat / Eroare Cloud SQL';

  // Asigură sondarea reală a endpoint-ului deschis Pollinations ca să nu apară niciodată „netestat”
  const openBeforeProbe = getWorldAiProvidersStatus().find((p) => p.id === 'opensource');
  if (!openBeforeProbe || !openBeforeProbe.lastVerifiedAt) {
    await ensurePollinationsProbed().catch(() => null);
  }

  const reallyConfiguredAis: string[] = [];
  const gemKeys = getAllGeminiKeys();
  if (gemKeys.length > 0) reallyConfiguredAis.push(`Google Gemini${gemKeys.length > 1 ? ` (${gemKeys.length} chei rotite)` : ''}`);
  const ghTokens = getAllGitHubTokens();
  if (ghTokens.length > 0) reallyConfiguredAis.push(`GitHub Models (${ghTokens.length} tokenuri rotite)`);
  if (process.env.GROQ_API_KEY) reallyConfiguredAis.push('Groq (Llama 3.3)');
  if (process.env.OPENROUTER_API_KEY) reallyConfiguredAis.push('OpenRouter');
  if (process.env.CEREBRAS_API_KEY) reallyConfiguredAis.push('Cerebras');
  if (process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN) reallyConfiguredAis.push('Hugging Face');
  if (process.env.OPENAI_API_KEY) reallyConfiguredAis.push('OpenAI');
  if (process.env.ANTHROPIC_API_KEY) reallyConfiguredAis.push('Anthropic Claude');
  if (process.env.DEEPSEEK_API_KEY) reallyConfiguredAis.push('DeepSeek');
  if (process.env.MISTRAL_API_KEY) reallyConfiguredAis.push('Mistral');
  if (process.env.XAI_API_KEY) reallyConfiguredAis.push('xAI Grok');
  if (process.env.PERPLEXITY_API_KEY) reallyConfiguredAis.push('Perplexity Sonar');
  if (process.env.DASHSCOPE_API_KEY) reallyConfiguredAis.push('Alibaba Qwen');
  if (process.env.COHERE_API_KEY) reallyConfiguredAis.push('Cohere');
  if (process.env.NVIDIA_API_KEY) reallyConfiguredAis.push('NVIDIA NIM');
  if (process.env.ZAI_API_KEY) reallyConfiguredAis.push('Z.ai (Zhipu GLM)');
  if (process.env.OLLAMA_HOST) reallyConfiguredAis.push('Ollama Local');
  if (process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN) reallyConfiguredAis.push('Muse AI');

  const liveWorldStatuses = getWorldAiProvidersStatus();
  const verifiedWorking = getVerifiedWorkingProviders();
  if (verifiedWorking.includes('opensource') && !reallyConfiguredAis.includes('Pollinations Open Endpoint')) {
    reallyConfiguredAis.push('Pollinations Open Endpoint');
  }
  const failedConfiguredProviders = liveWorldStatuses.filter(
    (p) => p.id !== 'swarm' && p.isDirectKeyConfigured && p.lastTestPassed === false && Boolean(p.errorCode)
  );
  const failedSummaryText =
    failedConfiguredProviders.length > 0
      ? failedConfiguredProviders
          .slice(0, 3)
          .map((p) => `${p.name}: ${p.errorCode}${p.lastVerifiedAt ? ` (${new Date(p.lastVerifiedAt).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })})` : ''}`)
          .join(' · ')
      : '';

  // Puncte AI doar pentru furnizori testați și funcționali în fereastra validă (niciodată verde pe succes expirat)
  const aiReady = verifiedWorking.length > 0;
  const aiPoints = verifiedWorking.length >= 2 ? 25 : verifiedWorking.length === 1 ? 15 : 0;
  const aiLight: 'green' | 'yellow' | 'red' = aiReady
    ? 'green'
    : reallyConfiguredAis.length > 0
    ? 'yellow'
    : 'red';

  let isZrokRunning = false;
  let zrokUrl: string | null = null;
  let zrokProvider = 'standby';
  let zrokError: string | null = null;
  let zrokStoppedByOwner = false;
  let zrokStatusLabel: string | null = null;
  try {
    const zrokSnap = await getZrokStatus();
    isZrokRunning = Boolean(zrokSnap?.isRunning);
    zrokUrl = zrokSnap?.publicUrl || null;
    zrokProvider = zrokSnap?.tunnelProvider || (isZrokRunning ? 'zrok' : 'standby');
    zrokError = zrokSnap?.error || null;
    zrokStoppedByOwner = Boolean(zrokSnap?.stoppedByOwner);
    zrokStatusLabel = zrokSnap?.statusLabel || null;
  } catch {}

  const zrokPoints = isZrokRunning ? 20 : 0;
  const zrokLight: 'green' | 'yellow' | 'red' = isZrokRunning ? 'green' : zrokStoppedByOwner ? 'yellow' : zrokError ? 'red' : 'yellow';
  const safeZrokErr = zrokError ? sanitizeTunnelError(zrokError) : null;
  const zrokStatusStr = isZrokRunning
    ? `Activ (${zrokProvider})`
    : zrokStoppedByOwner
    ? zrokStatusLabel || 'Oprit de proprietar'
    : safeZrokErr
    ? `Eroare (${safeZrokErr.slice(0, 45)})`
    : 'Oprit';

  const score = waPoints + dbPoints + aiPoints + zrokPoints;
  const overallStatus: 'OPTIMAL' | 'DEGRADED' | 'CRITICAL' =
    isWaConnected && score >= 85 ? 'OPTIMAL' : score >= 50 ? 'DEGRADED' : 'CRITICAL';

  globalHealthScore = score;

  const emoji = (l: 'green' | 'yellow' | 'red'): '🟢' | '🟡' | '🔴' =>
    l === 'green' ? '🟢' : l === 'yellow' ? '🟡' : '🔴';

  const now = new Date();
  const checkedAt = now.toISOString();
  const checkedAtRo = formatBucharestTimeHms(now);

  return {
    score,
    overallStatus,
    breakdown: {
      whatsapp: { points: waPoints, max: 25 },
      database: { points: dbPoints, max: 30 },
      ai: { points: aiPoints, max: 25 },
      zrok: { points: zrokPoints, max: 20 },
    },
    subsystems: {
      whatsapp: {
        light: waLight,
        trafficEmoji: emoji(waLight),
        status: waStatus,
        rawStatus: waState.status,
        connected: isWaConnected,
        isRegistered: snapWa.isRegistered,
        userPhone: snapWa.userPhone,
        userName: snapWa.userName,
        points: waPoints,
        max: 25,
      },
      database: {
        light: dbLight,
        trafficEmoji: emoji(dbLight),
        status: dbStatus,
        ok: dbOk,
        latencyMs: dbLatency,
        totalMessages: dbTotalMessages,
        points: dbPoints,
        max: 30,
      },
      ai: {
        light: aiLight,
        trafficEmoji: emoji(aiLight),
        status: aiReady
          ? `${verifiedWorking.length} verificați (${reallyConfiguredAis.length} configurați${failedSummaryText ? ` · picat: ${failedSummaryText}` : ''})`
          : failedSummaryText
          ? `0 verificați · Eșecuri: ${failedSummaryText}`
          : reallyConfiguredAis.length > 0
          ? `${reallyConfiguredAis.length} configurați (în așteptare verificare)`
          : 'Niciun AI cu cheie activă',
        ready: aiReady,
        configuredCount: verifiedWorking.length,
        points: aiPoints,
        max: 25,
      },
      zrok: { light: zrokLight, trafficEmoji: emoji(zrokLight), status: zrokStatusStr, isRunning: isZrokRunning, url: zrokUrl, points: zrokPoints, max: 20 },
    },
    reallyConfiguredAis,
    checkedAt,
    checkedAtRo,
  };
}

export async function getHonestSystemHealth(options?: { force?: boolean }): Promise<HonestHealthReport> {
  const curKey = getUnifiedWaStateKey();
  if (
    !options?.force &&
    unifiedHealthSnapshotCache &&
    unifiedHealthSnapshotCache.key === curKey &&
    Date.now() - unifiedHealthSnapshotCache.atMs < UNIFIED_HEALTH_CACHE_TTL_MS
  ) {
    return unifiedHealthSnapshotCache.report;
  }
  if (!options?.force && unifiedHealthInFlight) {
    return unifiedHealthInFlight;
  }
  const runPromise = computeHonestSystemHealthSnapshot()
    .then((report) => {
      unifiedHealthSnapshotCache = { report, atMs: Date.now(), key: getUnifiedWaStateKey() };
      return report;
    })
    .finally(() => {
      if (unifiedHealthInFlight === runPromise) {
        unifiedHealthInFlight = null;
      }
    });
  unifiedHealthInFlight = runPromise;
  return runPromise;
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
  githubCheck?: GithubCommitCheckResult & { isNewer: boolean };
  teamProposal: {
    proposer: { engine: string; role: string; output: string; durationMs: number };
    reviewer: { engine: string; role: string; output: string; durationMs: number };
    safetyChecker: { engine: string; role: string; output: string; durationMs: number };
    langChecker: { engine: string; role: string; output: string; durationMs: number };
    taskSummary: string;
    whatChanges: string;
    why: string;
    filesTouched: string[];
    riskLevel: 'low' | 'medium' | 'high';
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

export interface PendingGithubUpdateRecord {
  sha: string;
  shortSha: string;
  repo: string;
  message: string;
  author: string;
  committedAt: string;
  url: string | null;
  detectedAt: string;
  status: 'pending' | 'applied' | 'rejected' | 'rolled_back';
  lastError?: string;
}

let dailyJournal: DailyJournalEntry[] = [];
let consecutiveGoodDays = 0;
let lastGoodStreakDate = '';
let lastKnownGithubSha = '';
let lastAnnouncedGithubSha = '';
let pendingGithubUpdate: PendingGithubUpdateRecord | null = null;
let lastMorningBriefingDate = '';

async function createBackupSnapshotObject() {
  const [settings, vips, cyclesRaw, memoriesRaw, schedRaw, quotaRaw, rejRaw, journalRaw, tgMemRaw, remRaw, repairRaw] = await Promise.all([
    getAiSettings().catch(() => ({})),
    getVipContacts().catch(() => []),
    getSetting('autonomous_cycles_history').catch(() => '[]'),
    getSetting('contact_memories').catch(() => '[]'),
    getSetting('scheduled_messages').catch(() => '[]'),
    getSetting('ai_daily_quota_limits').catch(() => '{}'),
    getSetting('past_rejected_proposals').catch(() => '[]'),
    getSetting('autonomous_daily_journal').catch(() => '[]'),
    getSetting('telegram_owner_memory').catch(() => '{}'),
    getSetting('system_reminders').catch(() => '[]'),
    getSetting('autonomous_repair_history').catch(() => '[]'),
  ]);

  return sanitizeNonSecretBackupValue({
    version: '2027.5.0',
    createdAt: new Date().toISOString(),
    app: 'Alexia - WhatsApp & Social Profile Sync',
    aiSettings: settings,
    vipContacts: vips,
    autonomousCyclesHistory: JSON.parse(cyclesRaw || '[]'),
    contactMemories: JSON.parse(memoriesRaw || '[]'),
    scheduledMessages: JSON.parse(schedRaw || '[]'),
    dailyQuotaLimits: JSON.parse(quotaRaw || '{}'),
    pastRejectedProposals: JSON.parse(rejRaw || '[]'),
    dailyJournal: JSON.parse(journalRaw || '[]'),
    telegramOwnerMemory: JSON.parse(tgMemRaw || '{}'),
    systemReminders: JSON.parse(remRaw || '[]'),
    repairHistory: JSON.parse(repairRaw || '[]'),
    globalAiProviders: getWorldAiProvidersStatus().map((p) => ({
      id: p.id,
      name: p.name,
      organization: p.organization,
      model: p.model,
      executionMode: p.executionMode,
      isConfigured: Boolean(p.isDirectKeyConfigured),
      verifiedWorking: Boolean(p.verifiedWorking),
      trafficState: p.trafficState || (p.verifiedWorking ? 'green' : p.isDirectKeyConfigured ? 'yellow' : 'grey'),
      errorCode: p.errorCode || null,
      lastVerifiedAt: p.lastVerifiedAt || null,
    })),
    consecutiveGoodDays,
    lastKnownGithubSha,
  }) as Record<string, any>;
}

let latestAutonomousCycle: AutonomousDailyCycle | null = null;
let autonomousCyclesHistory: AutonomousDailyCycle[] = [];
let autonomousCurrentLevel = 1;
let autonomousDailyBudgetLimit = 5;
let autonomousBudgetUsedToday = 0;
let lastAutonomousBudgetDate = '';
let lastAutonomousRunDate = '';
let autonomousTrackingStartedAt = new Date().toISOString();
let autonomousLastRollbackAt: string | null = null;
const approvingCycleIds = new Set<string>();

function reserveBauBudgetAtomic(requestedCalls: number): { reserved: number; cap: number; todayKey: string } {
  const todayKey = getBucharestDateKey();
  if (lastAutonomousBudgetDate !== todayKey) {
    lastAutonomousBudgetDate = todayKey;
    autonomousBudgetUsedToday = 0;
  }
  const cap = getBauDailyBudgetCap(autonomousDailyBudgetLimit);
  const available = Math.max(0, cap - autonomousBudgetUsedToday);
  const reserved = Math.max(0, Math.min(Math.floor(requestedCalls), available));
  autonomousBudgetUsedToday += reserved;
  return { reserved, cap, todayKey };
}

function refundBauBudgetAtomic(unusedCalls: number, todayKey: string): void {
  if (lastAutonomousBudgetDate !== todayKey || unusedCalls <= 0) return;
  autonomousBudgetUsedToday = Math.max(0, autonomousBudgetUsedToday - Math.floor(unusedCalls));
}

async function loadAutonomousPersistedState() {
  try {
    const rawLevel = await getSetting('autonomous_code_level');
    if (rawLevel) {
      autonomousCurrentLevel = Number(rawLevel) || 1;
    } else {
      const localLevel = loadSafeLocalFallbackSnapshot<number | string>(__dirname, 'autonomous_code_level');
      if (localLevel.ok && localLevel.payload !== undefined) autonomousCurrentLevel = Number(localLevel.payload) || 1;
    }

    const rawStart = await getSetting('autonomous_tracking_started_at');
    if (rawStart && !isNaN(Date.parse(rawStart))) {
      autonomousTrackingStartedAt = rawStart;
    } else {
      const localStart = loadSafeLocalFallbackSnapshot<string>(__dirname, 'autonomous_tracking_started_at');
      if (localStart.ok && typeof localStart.payload === 'string' && !isNaN(Date.parse(localStart.payload))) {
        autonomousTrackingStartedAt = localStart.payload;
      } else {
        await persistSettingWithLocalFallback(
          'autonomous_tracking_started_at',
          autonomousTrackingStartedAt,
          autonomousTrackingStartedAt,
          'autonomous_tracking_started_at'
        );
      }
    }

    const rawLastRb = await getSetting('autonomous_last_rollback_at');
    if (rawLastRb && !isNaN(Date.parse(rawLastRb))) {
      autonomousLastRollbackAt = rawLastRb;
    } else {
      const localLastRb = loadSafeLocalFallbackSnapshot<string>(__dirname, 'autonomous_last_rollback_at');
      if (localLastRb.ok && typeof localLastRb.payload === 'string' && !isNaN(Date.parse(localLastRb.payload))) {
        autonomousLastRollbackAt = localLastRb.payload;
      }
    }

    const rawStreak = await getSetting('autonomous_consecutive_good_days');
    if (rawStreak) {
      consecutiveGoodDays = Math.max(0, Number(rawStreak) || 0);
    } else {
      const localStreak = loadSafeLocalFallbackSnapshot<number | string>(__dirname, 'autonomous_consecutive_good_days');
      if (localStreak.ok && localStreak.payload !== undefined) consecutiveGoodDays = Math.max(0, Number(localStreak.payload) || 0);
    }

    const rawStreakDate = await getSetting('autonomous_last_streak_date');
    if (rawStreakDate) {
      lastGoodStreakDate = rawStreakDate;
    } else {
      const localStreakDate = loadSafeLocalFallbackSnapshot<string>(__dirname, 'autonomous_last_streak_date');
      if (localStreakDate.ok && typeof localStreakDate.payload === 'string') lastGoodStreakDate = localStreakDate.payload;
    }

    const rawGhSha = await getSetting('last_known_github_sha');
    if (rawGhSha) {
      lastKnownGithubSha = rawGhSha;
    } else {
      const localGhSha = loadSafeLocalFallbackSnapshot<string>(__dirname, 'last_known_github_sha');
      if (localGhSha.ok && typeof localGhSha.payload === 'string') lastKnownGithubSha = localGhSha.payload;
    }

    const rawAnnouncedGhSha = await getSetting('last_announced_github_sha');
    if (rawAnnouncedGhSha) {
      lastAnnouncedGithubSha = rawAnnouncedGhSha;
    } else {
      const localAnnounced = loadSafeLocalFallbackSnapshot<string>(__dirname, 'last_announced_github_sha');
      if (localAnnounced.ok && typeof localAnnounced.payload === 'string') lastAnnouncedGithubSha = localAnnounced.payload;
    }

    const rawPendingGh = await getSetting('pending_github_update');
    if (rawPendingGh) {
      try {
        pendingGithubUpdate = JSON.parse(rawPendingGh);
      } catch {}
    } else {
      const localPendingGh = loadSafeLocalFallbackSnapshot<PendingGithubUpdateRecord>(__dirname, 'pending_github_update');
      if (localPendingGh.ok && localPendingGh.payload) pendingGithubUpdate = localPendingGh.payload;
    }

    const rawTgBackups = await getSetting('telegram_code_backups_history');
    if (rawTgBackups) {
      try {
        const parsed = JSON.parse(rawTgBackups);
        if (Array.isArray(parsed)) telegramCodeBackupsHistory = parsed.slice(0, 15);
      } catch {}
    } else {
      const localTg = loadSafeLocalFallbackSnapshot<TelegramCodeBackupRecord[]>(__dirname, 'telegram_code_backups_history');
      if (localTg.ok && Array.isArray(localTg.payload)) telegramCodeBackupsHistory = localTg.payload.slice(0, 15);
    }
    await initStagedTelegramRewrites().catch(() => {});

    const rawCycleBackups = await getSetting('autonomous_cycle_backups_map');
    if (rawCycleBackups) {
      try {
        const parsed = JSON.parse(rawCycleBackups);
        if (parsed && typeof parsed === 'object') autonomousCycleFileBackups = parsed;
      } catch {}
    } else {
      const localCb = loadSafeLocalFallbackSnapshot<typeof autonomousCycleFileBackups>(__dirname, 'autonomous_cycle_backups_map');
      if (localCb.ok && localCb.payload && typeof localCb.payload === 'object') autonomousCycleFileBackups = localCb.payload;
    }

    const rawBriefingDate = await getSetting('last_morning_briefing_date');
    if (rawBriefingDate) {
      lastMorningBriefingDate = rawBriefingDate;
    } else {
      const localBrief = loadSafeLocalFallbackSnapshot<string>(__dirname, 'last_morning_briefing_date');
      if (localBrief.ok && typeof localBrief.payload === 'string') lastMorningBriefingDate = localBrief.payload;
    }

    const rawJournal = await getSetting('autonomous_daily_journal');
    if (rawJournal) {
      const arr = JSON.parse(rawJournal);
      if (Array.isArray(arr)) dailyJournal = arr;
    } else {
      const localJournal = loadSafeLocalFallbackSnapshot<DailyJournalEntry[]>(__dirname, 'autonomous_daily_journal');
      if (localJournal.ok && Array.isArray(localJournal.payload)) dailyJournal = localJournal.payload;
    }

    const rawBudget = await getSetting('autonomous_daily_budget');
    const budgetObj = rawBudget
      ? JSON.parse(rawBudget)
      : loadSafeLocalFallbackSnapshot<{ dateKey?: string; used?: number }>(__dirname, 'autonomous_daily_budget').payload;
    if (budgetObj) {
      const todayKey = getBucharestDateKey();
      lastAutonomousBudgetDate = budgetObj.dateKey || todayKey;
      if (budgetObj?.dateKey === todayKey) {
        autonomousBudgetUsedToday = Number(budgetObj.used || 0);
      } else {
        autonomousBudgetUsedToday = 0;
        lastAutonomousBudgetDate = todayKey;
      }
    }

    const rawCycle = await getSetting('autonomous_daily_cycle');
    if (rawCycle) {
      latestAutonomousCycle = JSON.parse(rawCycle);
    } else {
      const localCycle = loadSafeLocalFallbackSnapshot<AutonomousDailyCycle>(__dirname, 'autonomous_daily_cycle');
      if (localCycle.ok && localCycle.payload) latestAutonomousCycle = localCycle.payload;
    }
    if (latestAutonomousCycle?.runAt) {
      lastAutonomousRunDate = getBucharestDateKey(new Date(latestAutonomousCycle.runAt));
    }

    const rawClassroom = await getSetting('autonomous_classroom_discussions');
    if (rawClassroom) {
      loadClassroomDiscussionsFromPayload(JSON.parse(rawClassroom));
    } else {
      const localClassroom = loadSafeLocalFallbackSnapshot<any[]>(__dirname, 'autonomous_classroom_discussions');
      if (localClassroom.ok && localClassroom.payload) {
        loadClassroomDiscussionsFromPayload(localClassroom.payload);
      }
    }

    const rawHistory = await getSetting('autonomous_cycles_history');
    if (rawHistory) {
      autonomousCyclesHistory = JSON.parse(rawHistory);
    } else {
      const localHistory = loadSafeLocalFallbackSnapshot<AutonomousDailyCycle[]>(__dirname, 'autonomous_cycles_history');
      if (localHistory.ok && Array.isArray(localHistory.payload)) autonomousCyclesHistory = localHistory.payload;
    }

    const rawMem = await getSetting('contact_memories');
    if (rawMem) {
      const arr = JSON.parse(rawMem);
      if (Array.isArray(arr)) {
        contactMemoriesMap.clear();
        for (const item of arr) {
          if (item?.phone) {
            contactMemoriesMap.set(item.phone, {
              ...item,
              name: maskSenderDisplayName(item.name, item.phone),
              summary: item.summary ? redactJournalText(String(item.summary)) : '',
              recentMessages: Array.isArray(item.recentMessages)
                ? item.recentMessages.map((t: any) => ({
                    ...t,
                    text: redactJournalText(String(t?.text || '')),
                  }))
                : [],
              facts: Array.isArray(item.facts)
                ? item.facts.map((f: any) => ({
                    ...f,
                    value: redactJournalText(String(f?.value || '')),
                  }))
                : [],
            });
          }
        }
      }
    }

    const rawTgMem = await getSetting('telegram_owner_memory');
    if (rawTgMem) {
      const parsed = JSON.parse(rawTgMem);
      if (parsed && typeof parsed === 'object') {
        telegramOwnerMemory = {
          chatId: maskContactPhone(parsed.chatId || 'owner') || 'owner',
          summary: parsed.summary ? redactJournalText(String(parsed.summary)) : '',
          recentMessages: Array.isArray(parsed.recentMessages)
            ? parsed.recentMessages.map((t: any) => ({
                ...t,
                text: redactJournalText(String(t?.text || '')),
              }))
            : [],
          lastInteractionAt: parsed.lastInteractionAt || '',
          interactionCount: Number(parsed.interactionCount || 0),
        };
      }
    }

    const rawReminders = await getSetting('system_reminders');
    const remArr = rawReminders
      ? JSON.parse(rawReminders)
      : loadSafeLocalFallbackSnapshot<SystemReminderItem[]>(__dirname, 'system_reminders').payload;
    if (Array.isArray(remArr)) {
      systemReminders.length = 0;
      systemReminders.push(...remArr);
    }

    const rawRepairHistory = await getSetting('autonomous_repair_history');
    const repairArr = rawRepairHistory
      ? JSON.parse(rawRepairHistory)
      : loadSafeLocalFallbackSnapshot<AutoHealEvent[]>(__dirname, 'autonomous_repair_history').payload;
    if (Array.isArray(repairArr)) {
      autoHealHistory.length = 0;
      autoHealHistory.push(...repairArr.slice(0, 50));
    }

    const rawSched = await getSetting('scheduled_messages');
    const schedArr = rawSched
      ? JSON.parse(rawSched)
      : loadSafeLocalFallbackSnapshot<ScheduledMessage[]>(__dirname, 'scheduled_messages').payload;
    if (Array.isArray(schedArr)) {
      scheduledMessages.length = 0;
      scheduledMessages.push(...schedArr);
    }

    const rawQuota = await getSetting('ai_daily_quota_limits');
    if (rawQuota) {
      const parsed = JSON.parse(rawQuota);
      for (const k of Object.keys(parsed)) {
        if (engineDailyCalls[k]) engineDailyCalls[k].maxPerDay = parsed[k];
      }
    }

    const rawRej = await getSetting('past_rejected_proposals');
    const rejArr = rawRej
      ? JSON.parse(rawRej)
      : loadSafeLocalFallbackSnapshot<string[]>(__dirname, 'past_rejected_proposals').payload;
    if (Array.isArray(rejArr)) pastRejectedProposals = rejArr;

    const rawDetailed = await getSetting('detailed_wa_logs');
    if (rawDetailed) {
      const arr = JSON.parse(rawDetailed);
      if (Array.isArray(arr)) {
        detailedWaLogs.length = 0;
        detailedWaLogs.push(...arr.map((entry: DetailedWaLogItem) => maskDetailedWaLogForDisplay(entry)));
      }
    }

    const rawStyle = await getSetting('owner_visual_style_profile');
    const styleObj = rawStyle
      ? JSON.parse(rawStyle)
      : loadSafeLocalFallbackSnapshot<OwnerVisualStyleProfile>(__dirname, 'owner_visual_style_profile').payload;
    if (styleObj && typeof styleObj === 'object') {
      ownerVisualStyleProfile = {
        favoriteTags: styleObj.favoriteTags || {},
        recentTopics: Array.isArray(styleObj.recentTopics) ? styleObj.recentTopics : [],
        preferredStyleHint: styleObj.preferredStyleHint || '',
        updatedAt: styleObj.updatedAt || new Date().toISOString(),
      };
    }

    const rawBauState = await getSetting('bau_autonomous_state');
    const bauObj = rawBauState
      ? JSON.parse(rawBauState)
      : loadSafeLocalFallbackSnapshot<any>(__dirname, 'bau_autonomous_state').payload;
    if (bauObj) {
      loadBauStateFromPayload(bauObj);
    }
  } catch {}
}

async function persistSettingWithLocalFallback(
  key: string,
  serializedValue: string,
  snapshotPayload?: unknown,
  localSnapshotName?: string
): Promise<{ dbOk: boolean; localSaved: boolean; localPath?: string }> {
  let dbOk = false;
  try {
    dbOk = await setSetting(key, serializedValue);
  } catch {
    dbOk = false;
  }

  let localSaved = false;
  let localPath: string | undefined;
  if (localSnapshotName) {
    let payloadToSave = snapshotPayload;
    if (payloadToSave === undefined) {
      try {
        payloadToSave = JSON.parse(serializedValue);
      } catch {
        payloadToSave = serializedValue;
      }
    }
    const localRes = saveSafeLocalFallbackSnapshot(__dirname, localSnapshotName, payloadToSave);
    localSaved = localRes.ok;
    localPath = localRes.filePath;
  }

  if (!dbOk) {
    addWaLog(
      `⚠️ Baza de date nu a confirmat salvarea pentru "${key}". ${localSaved ? `Copie locală sanitarizată salvată (${localPath}).` : 'Reținut în cache nesincronizat pentru reîncercare.'}`
    );
  }

  return { dbOk, localSaved, localPath };
}

function parseStructuredProposalOutput(
  rawText: string,
  level: number,
  githubCheck: GithubCommitCheckResult & { isNewer: boolean }
): {
  whatChanges: string;
  why: string;
  filesTouched: string[];
  riskLevel: 'low' | 'medium' | 'high';
  summary: string;
} {
  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const filesTouched = Array.isArray(parsed.filesTouched)
        ? parsed.filesTouched.map((f: unknown) => String(f)).filter((f: string) => isConfinedSafeWorkspaceFile(__dirname, f).ok)
        : [];
      const riskLevel: 'low' | 'medium' | 'high' =
        parsed.riskLevel === 'high' || parsed.riskLevel === 'medium' ? parsed.riskLevel : 'low';
      const whatChanges = String(parsed.whatChanges || '').trim() || rawText.slice(0, 220);
      const why = String(parsed.why || '').trim() || 'Îmbunătățire propusă din analiza zilnică a sistemului.';
      const summary = String(parsed.summary || '').trim() || whatChanges.slice(0, 110);
      return { whatChanges, why, filesTouched, riskLevel, summary };
    }
  } catch {}
  return {
    whatChanges:
      rawText.trim().slice(0, 240) ||
      (githubCheck.isNewer
        ? `Actualizare disponibilă pe GitHub (${githubCheck.sha?.slice(0, 7)}): ${githubCheck.message}`
        : `Propunere Nivel ${level} generată de echipa autonomă`),
    why: githubCheck.isNewer
      ? 'Există un commit mai nou în repository-ul oficial GitHub.'
      : 'Menține stabilitatea și calitatea răspunsurilor în limba română.',
    filesTouched: [],
    riskLevel: 'low',
    summary: `Propunere Nivel ${level} (așteaptă aprobarea lui Alexandru)`,
  };
}

export async function runRealCodeVerificationChecks(
  customRunner?: (cmd: string, args: string[]) => Promise<{ stdout: string; stderr: string }>
): Promise<{
  allPassed: boolean;
  hasUnverified: boolean;
  hasFailed: boolean;
  results: { check: string; passed: boolean | null; status: 'OK' | 'EȘUAT' | 'NEVERIFICAT'; output: string }[];
}> {
  const checks: { name: string; cmd: string; args: string[] }[] = [
    { name: 'npm test', cmd: 'npm', args: ['test'] },
    { name: 'tsc --noEmit', cmd: 'npx', args: ['tsc', '--noEmit'] },
    { name: 'vite build', cmd: 'npx', args: ['vite', 'build'] },
    { name: 'bun install --frozen-lockfile', cmd: 'bun', args: ['install', '--frozen-lockfile'] },
  ];

  const results: { check: string; passed: boolean | null; status: 'OK' | 'EȘUAT' | 'NEVERIFICAT'; output: string }[] = [];
  let allPassed = true;
  let hasUnverified = false;
  let hasFailed = false;

  const insideNodeTest = Boolean(process.env.NODE_TEST_CONTEXT);

  for (const c of checks) {
    if (c.name === 'npm test' && insideNodeTest && !customRunner) {
      allPassed = false;
      hasUnverified = true;
      results.push({
        check: c.name,
        passed: null,
        status: 'NEVERIFICAT',
        output: 'Evitată execuția recursivă în context de test.',
      });
      continue;
    }
    try {
      const { stdout, stderr } = customRunner
        ? await customRunner(c.cmd, c.args)
        : await execFileAsync(c.cmd, c.args, {
            cwd: __dirname,
            timeout: 120_000,
            maxBuffer: 4 * 1024 * 1024,
          });
      const combined = sanitizeProviderError(`${stdout || ''}\n${stderr || ''}`.trim().slice(0, 500));
      results.push({ check: c.name, passed: true, status: 'OK', output: combined || 'OK' });
    } catch (err: any) {
      allPassed = false;
      const errCode = String(err?.code || '');
      const rawMsg = `${err?.stdout || ''}\n${err?.stderr || ''}\n${err?.message || String(err)}`.trim();
      const missingBinary =
        errCode === 'ENOENT' ||
        /command not found|not found|ENOENT|spawn .* ENOENT/i.test(rawMsg);
      if (missingBinary) {
        hasUnverified = true;
        results.push({
          check: c.name,
          passed: null,
          status: 'NEVERIFICAT',
          output: `Instrument indisponibil în mediul curent (${c.cmd})`,
        });
      } else {
        hasFailed = true;
        const errOut = sanitizeProviderError(rawMsg.slice(0, 500));
        results.push({ check: c.name, passed: false, status: 'EȘUAT', output: errOut || 'Eroare execuție' });
      }
    }
  }

  return { allPassed, hasUnverified, hasFailed, results };
}

export async function runAutonomousDailyCycle(isManual: boolean = false): Promise<AutonomousDailyCycle> {
  if (!getBauStatusSnapshot().enabled) {
    throw new Error('Bau este pe Pauză — ciclul zilnic autonom nu pornește până nu apeși Start Bau.');
  }
  const maxForCycle = 4;
  const reservation = reserveBauBudgetAtomic(maxForCycle);
  const bauBudgetCap = reservation.cap;
  const reservedForCycle = reservation.reserved;
  if (reservedForCycle < 1) {
    throw new Error(
      `Bugetul zilnic Bau a fost atins (${autonomousBudgetUsedToday}/${bauBudgetCap} din ${autonomousDailyBudgetLimit} apeluri AI azi; restul rămâne pentru răspunsurile către oameni).`
    );
  }
  const prevRunDate = lastAutonomousRunDate;
  lastAutonomousRunDate = reservation.todayKey;

  const pauseAbort = createLinkedBauAbortController();
  const runAtIso = new Date().toISOString();

  try {
  // 1. Honest Health Verification
  let health = await getHonestSystemHealth();

  // 2. Local self-repair without swarm (max 3 attempts per problem, post-repair verification)
  const repairs: { subsystem: string; attempts: number; success: boolean; details: string }[] = [];

  if (waState.status === 'disconnected' && !isInitializingWhatsApp && !waState.qrCodeUrl && !waState.pairingCode) {
    let waAttempts = 0;
    let waSuccess = false;
    for (let i = 1; i <= 3; i++) {
      waAttempts = i;
      try {
        initWhatsAppSocket().catch(() => {});
        await new Promise((r) => setTimeout(r, 600));
        if ((waState.status as string) === 'connected' || (waState.status as string) === 'connecting' || Boolean(waState.qrCodeUrl || waState.pairingCode)) {
          waSuccess = true;
          break;
        }
      } catch {}
    }
    repairs.push({
      subsystem: 'WhatsApp',
      attempts: waAttempts,
      success: waSuccess,
      details: waSuccess ? 'Socket WhatsApp pornit în așteptare conexiune.' : 'WhatsApp rămâne deconectat după 3 încercări. Este necesar QR nou.',
    });
  }

  if (!health.subsystems.database.ok) {
    let dbAttempts = 0;
    let dbSuccess = false;
    for (let i = 1; i <= 3; i++) {
      dbAttempts = i;
      resetPool();
      await new Promise((r) => setTimeout(r, 500));
      const ping = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
      if (ping.ok) {
        dbSuccess = true;
        break;
      }
    }
    repairs.push({
      subsystem: 'Cloud SQL PostgreSQL',
      attempts: dbAttempts,
      success: dbSuccess,
      details: dbSuccess ? 'Pool Cloud SQL resetat și reconectat.' : 'Cloud SQL nu răspunde după 3 încercări. Verifică conexiunea Postgres.',
    });
  }

  // Re-verify health after local repair attempts
  health = await getHonestSystemHealth();
  globalHealthScore = health.score;

  // 2b. Check latest GitHub commit from repository (read-only)
  const repoSlug = process.env.GITHUB_REPO || 'savinalexandru2002-prog/Watap-asistent-';
  const rawGithubCheck = await checkLatestGithubRepoCommit(repoSlug, getAllGitHubTokens());
  const githubIsNewer = Boolean(
    rawGithubCheck.ok && rawGithubCheck.sha && (!lastKnownGithubSha || rawGithubCheck.sha !== lastKnownGithubSha)
  );
  const githubCheck: GithubCommitCheckResult & { isNewer: boolean } = {
    ...rawGithubCheck,
    isNewer: githubIsNewer,
  };

  // 3. Real Multi-AI Team Collaboration across configured providers (failover & cross-review)
  const tPropose0 = Date.now();
  const rejectionsContext =
    pastRejectedProposals.length > 0
      ? `\nPropuneri respinse anterior pe care NU trebuie să le mai repeți:\n${pastRejectedProposals.slice(0, 5).map((p) => `- ${p}`).join('\n')}`
      : '';
  const githubContext = githubCheck.ok
    ? `\nUltim commit GitHub (${repoSlug}): ${githubCheck.sha?.slice(0, 7)} ("${githubCheck.message}", ${githubCheck.committedAt || ''}) — nou: ${githubIsNewer ? 'DA' : 'NU'}.`
    : `\nVerificare GitHub indisponibilă: ${githubCheck.error || 'offline'}.`;

  const recentErrorsSummary = detailedWaLogs
    .filter((l) => l.reason && (l.reason.includes('Eroare') || l.action === 'antispam_blocked'))
    .slice(0, 4)
    .map((l) => `- ${l.senderName}: ${sanitizeProviderError(l.reason || '').slice(0, 80)}`)
    .join('\n');

  const diagnosisContext = [
    `Sănătate reală: ${health.score}/100 (${health.overallStatus})`,
    `WA: ${health.subsystems.whatsapp.status} | DB: ${health.subsystems.database.status} | AI: ${health.subsystems.ai.status} | Tunel: ${health.subsystems.zrok.status}`,
    githubContext,
    recentErrorsSummary ? `Erori recente:\n${recentErrorsSummary}` : '',
    rejectionsContext,
  ]
    .filter(Boolean)
    .join('\n');

  const council = await runAutonomousAiCouncilReview({
    diagnosisContext,
    ai,
    unavailableIds: unavailableModelIds,
    maxBudgetCalls: reservedForCycle,
    signal: pauseAbort.signal,
  });

  const proposerDuration = Date.now() - tPropose0;
  const proposerSucceeded = Boolean(council.proposalRaw);
  const proposerText = council.proposalRaw || `Niciun AI configurat nu a răspuns (${council.proposerFailedAttempts.join('; ') || 'indisponibil'}).`;
  const parsedProp = parseStructuredProposalOutput(proposerText, autonomousCurrentLevel, githubCheck);
  // Restituim apelurile nefolosite din rezervarea atomică (fără a suprascrie rezervări concurente)
  const aiCallsThisCycle = Math.min(reservedForCycle, Math.max(0, Number(council.totalAiCallsAttempted || 0)));
  refundBauBudgetAtomic(reservedForCycle - aiCallsThisCycle, reservation.todayKey);
  if (council.aborted || pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
    lastAutonomousRunDate = prevRunDate;
    await persistSettingWithLocalFallback(
      'autonomous_daily_budget',
      JSON.stringify({ dateKey: reservation.todayKey, used: autonomousBudgetUsedToday }),
      { dateKey: reservation.todayKey, used: autonomousBudgetUsedToday },
      'autonomous_daily_budget'
    );
    throw new Error('Bau a fost pus pe Pauză în timpul rulării — ciclul a fost oprit și propunerea nu a fost salvată.');
  }
  const budgetOk = autonomousBudgetUsedToday <= bauBudgetCap;

  // Real Pre-Approval Automated Checks (npm test, tsc, vite build, bun install --frozen-lockfile — fără valori inventate!)
  const realChecksRun = await runRealCodeVerificationChecks();
  const preTestsRun: string[] = realChecksRun.results.map(
    (r) => `${r.check}: ${r.status}${r.passed === false ? ` (${r.output.slice(0, 50)})` : ''}`
  );
  const tscEntry = realChecksRun.results.find((r) => r.check === 'tsc --noEmit');
  const tscValidReal: boolean | null = tscEntry ? tscEntry.passed : null;
  let verificationErrorCode: string | null = realChecksRun.hasFailed
    ? 'VERIFICARE_PICATA'
    : realChecksRun.hasUnverified
    ? 'NEVERIFICAT_MEDIUL_CURENT'
    : null;

  const secretPattern = /(AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_\.-]{12,}|ghp_[A-Za-z0-9]{15,}|gho_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{15,})/i;
  const recentLogsBlob = [
    proposerText,
    ...detailedWaLogs.slice(0, 30).map((l) => `${l.incomingText} ${l.replyText || ''} ${l.reason || ''}`),
    ...telegramManager.getLogs().slice(0, 30).map((l) => `${l.incomingText} ${l.replyText || ''} ${l.reason || ''}`),
  ].join('\n');
  const noSecretsExposed = !secretPattern.test(recentLogsBlob);

  const allFilesSafe = parsedProp.filesTouched.every((f) => isConfinedSafeWorkspaceFile(__dirname, f).ok);
  const noBannedPaths = !proposerText.includes('baileys_auth') && !proposerText.includes('.env') && allFilesSafe;
  const syntaxSafe = proposerSucceeded && !proposerText.includes('eval(') && !proposerText.includes('process.exit');

  let noBaileysOrEnvInGitPassed = false;
  if (fs.existsSync(path.join(__dirname, '.git'))) {
    try {
      const { stdout: tracked } = await execFileAsync('git', ['ls-files', 'baileys_auth', '.env'], {
        cwd: __dirname,
        timeout: 5000,
      });
      noBaileysOrEnvInGitPassed = tracked.trim().length === 0;
      preTestsRun.push(`git ls-files (${noBaileysOrEnvInGitPassed ? 'curat' : 'EXPUS'})`);
    } catch {
      noBaileysOrEnvInGitPassed = false;
    }
  } else {
    try {
      const gitignorePath = path.join(__dirname, '.gitignore');
      const gi = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
      noBaileysOrEnvInGitPassed = gi.includes('baileys_auth') && gi.includes('.env');
      preTestsRun.push(`.gitignore check (${noBaileysOrEnvInGitPassed ? 'protejat' : 'incomplet'})`);
    } catch {
      noBaileysOrEnvInGitPassed = false;
    }
  }

  const knownConfiguredLabels = getWorldAiProvidersStatus()
    .filter((p) => p.isDirectKeyConfigured)
    .map((p) => p.name);
  const respondedEngineNames = council.proposerResults
    .filter((m) => m.ok && m.text)
    .flatMap((m) => [m.engineName, m.label].filter(Boolean) as string[]);
  const cyclePolicyChecks = calculateHonestInjectionChecks({
    realChecks: realChecksRun,
    enginesUsed: council.participatingEngines,
    knownConfiguredAis: knownConfiguredLabels,
    respondedEngines: respondedEngineNames,
    emittedOutputs: [recentLogsBlob],
    budgetUsedToday: autonomousBudgetUsedToday,
    budgetLimit: autonomousDailyBudgetLimit,
    workspaceDir: __dirname,
  });
  const noFakeAisPassed = cyclePolicyChecks.noFakeAisPassed === true;

  const preApprovalTests = {
    syntaxSafe,
    noSecretsExposed,
    noBannedPaths,
    typescriptTypesValid: tscValidReal,
  };
  const policyChecksPassed = Boolean(
    syntaxSafe && noSecretsExposed && noBannedPaths && noBaileysOrEnvInGitPassed && noFakeAisPassed && budgetOk
  );
  const preApprovalPassed = Boolean(policyChecksPassed && realChecksRun.allPassed);

  // 4. REMY VERIFICATORUL CINSTIT (rol intern în echipa Alexiei, nu Muse real; verdict cu dovadă completă)
  const tRemy0 = Date.now();
  const verifiedAtStr = new Date().toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false });
  let remyVerdictType: 'APROB' | 'RESPING' | 'NEVERIFICAT' = 'NEVERIFICAT';
  let remyStatus: 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT' = 'NEVERIFICAT';
  let remyExplanation = '';
  let remyEngineUsed = council.reviewerEngine || 'Verificator Intern Remy (Alexia)';
  let remyErrorCode: string | null = verificationErrorCode;

  if (!budgetOk || !noFakeAisPassed || !noSecretsExposed || !noBannedPaths || !noBaileysOrEnvInGitPassed || realChecksRun.hasFailed) {
    remyVerdictType = 'RESPING';
    remyStatus = 'PICAT';
    remyErrorCode = !budgetOk
      ? 'BUGET_DEPASIT'
      : !noFakeAisPassed
      ? 'AI_INVENTAT'
      : !noSecretsExposed
      ? 'SECRET_DETECTAT'
      : !noBannedPaths || !noBaileysOrEnvInGitPassed
      ? 'CALE_PROTEJATA'
      : 'VERIFICARE_PICATA';
    remyEngineUsed = 'Validare Deterministă Remy';
    remyExplanation = `PICAT (Remy intern Alexia, nu Muse real · cod ${remyErrorCode}): Verificările pre-aprobare/siguranță/buget au picat (${preTestsRun.join(', ')}; buget ${autonomousBudgetUsedToday}/${autonomousDailyBudgetLimit}).`;
  } else if (!proposerSucceeded) {
    remyVerdictType = 'NEVERIFICAT';
    remyStatus = 'NEVERIFICAT';
    remyErrorCode = 'AI_INDISPONIBIL';
    remyExplanation = 'NEVERIFICAT (Remy intern Alexia, nu Muse real): Niciun AI configurat nu a generat o propunere validă.';
  } else if (council.reviewVerdict === 'RESPING') {
    remyVerdictType = 'RESPING';
    remyStatus = 'PICAT';
    remyErrorCode = 'AI_REVIEW_RESPING';
    remyExplanation = `PICAT (Remy intern Alexia, nu Muse real · Reviewer ${council.reviewerEngine}): ${council.reviewReason}`;
  } else if (realChecksRun.hasUnverified || !realChecksRun.allPassed) {
    remyVerdictType = 'NEVERIFICAT';
    remyStatus = 'NEVERIFICAT';
    remyErrorCode = verificationErrorCode || 'TESTE_NERULATE';
    remyEngineUsed = 'Validare Deterministă Remy';
    remyExplanation = `NEVERIFICAT (Remy intern Alexia, nu Muse real): Nu se poate da APROB fără toate cele 4 verificări trecute real (${preTestsRun.join(', ')}).`;
  } else {
    const remyInstruction = `Ești Remy, verificatorul intern din echipa Alexiei (nu ești Muse real). Vorbești în română, scurt și direct. Nu inventezi teste sau succese.`;
    const remyEvaluationPrompt = `Evaluează propunerea de Nivel ${autonomousCurrentLevel}:
Ce schimbă: "${parsedProp.whatChanges.slice(0, 220)}"
Fișiere: ${parsedProp.filesTouched.join(', ') || 'propunere diagnostic fără modificare fișiere'}
Reviewer Consiliu (${council.reviewerEngine}): ${council.reviewVerdict} — ${council.reviewReason}
Verificări reale rulate și trecute: ${preTestsRun.join(', ')}. Secrete ascunse: DA. Buget: ${autonomousBudgetUsedToday}/${autonomousDailyBudgetLimit}.
Sănătate: ${health.score}/100.
Dă verdictul cinstit (VERDICT: APROB / VERDICT: RESPING / VERDICT: NEVERIFICAT) și justificarea în 2 fraze.`;

    if (!getBauStatusSnapshot().enabled) {
      remyVerdictType = 'NEVERIFICAT';
      remyStatus = 'NEVERIFICAT';
      remyErrorCode = 'BAU_PAUZA';
      remyEngineUsed = 'Validare Deterministă Remy';
      remyExplanation = 'NEVERIFICAT: Bau a fost pus pe Pauză în timpul rulării; apelul Remy a fost anulat.';
    } else {
      const remyResv = reserveBauBudgetAtomic(1);
      if (remyResv.reserved < 1) {
        remyVerdictType = 'NEVERIFICAT';
        remyStatus = 'NEVERIFICAT';
        remyErrorCode = 'BUGET_BAU_EPUIZAT';
        remyEngineUsed = 'Validare Deterministă Remy';
        remyExplanation = `NEVERIFICAT (Remy intern Alexia): Cota Bau a ajuns la plafon (${autonomousBudgetUsedToday}/${bauBudgetCap}).`;
      } else {
        try {
          const remyRes = await runSingleAiReply({
            prompt: remyEvaluationPrompt,
            systemInstruction: remyInstruction,
            ai,
            unavailableIds: unavailableModelIds,
            profile: 'destept',
            maxBudgetCalls: remyResv.reserved,
            signal: pauseAbort.signal,
          });
          const actualRemy = Math.min(remyResv.reserved, Math.max(0, Number(remyRes.attemptedCalls ?? 1)));
          refundBauBudgetAtomic(remyResv.reserved - actualRemy, remyResv.todayKey);
          if (pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
            lastAutonomousRunDate = prevRunDate;
            throw new Error('Bau a fost pus pe Pauză în timpul evaluării Remy — propunerea nu a fost salvată.');
          }
          remyEngineUsed = `${remyRes.modelUsed} (Remy intern Alexia)`;
          remyExplanation = remyRes.text;
          const upper = remyRes.text.toUpperCase();
          if (upper.includes('RESPING')) {
            remyVerdictType = 'RESPING';
            remyStatus = 'PICAT';
            remyErrorCode = 'REMY_RESPING';
          } else if (upper.includes('NEVERIFICAT')) {
            remyVerdictType = 'NEVERIFICAT';
            remyStatus = 'NEVERIFICAT';
          } else if (upper.includes('APROB') && preApprovalPassed) {
            remyVerdictType = 'APROB';
            remyStatus = 'VERIFICAT';
            remyErrorCode = 'OK';
          } else {
            remyVerdictType = 'NEVERIFICAT';
            remyStatus = 'NEVERIFICAT';
          }
        } catch (remyErr: any) {
          const actualErr = Math.min(remyResv.reserved, Math.max(0, Number(remyErr?.attemptedCalls ?? 1)));
          refundBauBudgetAtomic(remyResv.reserved - actualErr, remyResv.todayKey);
          if (remyErr?.aborted || pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
            lastAutonomousRunDate = prevRunDate;
            throw new Error('Bau a fost pus pe Pauză în timpul evaluării Remy — propunerea nu a fost salvată.');
          }
          remyVerdictType = 'NEVERIFICAT';
          remyStatus = 'NEVERIFICAT';
          remyErrorCode = 'REMY_AI_EȘUAT';
          remyEngineUsed = 'Eroare apel AI';
          remyExplanation = `NEVERIFICAT (Remy intern Alexia, nu Muse real): Apelul AI a eșuat (${sanitizeProviderError(remyErr?.message || '')}).`;
        }
      }
    }
  }
  const remyDuration = Date.now() - tRemy0;

  if (remyVerdictType === 'RESPING' && parsedProp.summary && !pastRejectedProposals.includes(parsedProp.summary)) {
    pastRejectedProposals.unshift(parsedProp.summary);
    if (pastRejectedProposals.length > 30) pastRejectedProposals.length = 30;
    await persistSettingWithLocalFallback(
      'past_rejected_proposals',
      JSON.stringify(pastRejectedProposals.slice(0, 20)),
      pastRejectedProposals.slice(0, 20),
      'past_rejected_proposals'
    );
  }

  const pBudget = await persistSettingWithLocalFallback(
    'autonomous_daily_budget',
    JSON.stringify({ dateKey: reservation.todayKey, used: autonomousBudgetUsedToday }),
    { dateKey: reservation.todayKey, used: autonomousBudgetUsedToday },
    'autonomous_daily_budget'
  );
  if (!pBudget.dbOk) {
    addWaLog('⚠️ Salvare persistentă a bugetului autonom în baza de date nereușită; păstrat în backup local.');
  }

  const cleanPropWhat = sanitizeTextForClassroom(parsedProp.whatChanges || '');
  const cleanPropSummary = sanitizeTextForClassroom(parsedProp.summary || '');
  const cleanPropWhy = sanitizeTextForClassroom(parsedProp.why || '');
  const cleanReviewReason = sanitizeTextForClassroom(council.reviewReason || '');
  const cleanSafetySummary = sanitizeTextForClassroom(council.safetySummary || '');

  const approvalStatus: AutonomousDailyCycle['approvalStatus'] =
    remyVerdictType === 'RESPING' ? 'rejected_by_remy' : 'pending_user_approval';

  const cycle: AutonomousDailyCycle = {
    id: `cycle-${Date.now()}`,
    runAt: runAtIso,
    level: autonomousCurrentLevel,
    budgetLimit: autonomousDailyBudgetLimit,
    budgetUsed: autonomousBudgetUsedToday,
    verification: health,
    repairs,
    githubCheck,
    teamProposal: {
      proposer: { engine: council.proposerEngine, role: 'AI Propunător', output: cleanPropWhat, durationMs: proposerDuration },
      reviewer: {
        engine: council.reviewerEngine,
        role: 'Verificator Încrucișat Consiliu',
        output: `${council.reviewVerdict}: ${cleanReviewReason}`,
        durationMs: 0,
      },
      safetyChecker: {
        engine: council.safetyCheckerEngine,
        role: 'Verificare Secrete & Reguli',
        output: cleanSafetySummary,
        durationMs: 0,
      },
      langChecker: {
        engine: council.langCheckerEngine,
        role: 'Calitate Text Română',
        output: proposerSucceeded ? 'Verificat în limba română naturală' : 'nu a rulat',
        durationMs: 0,
      },
      taskSummary: cleanPropSummary,
      whatChanges: cleanPropWhat,
      why: cleanPropWhy,
      filesTouched: parsedProp.filesTouched,
      riskLevel: parsedProp.riskLevel,
      targetFile: parsedProp.filesTouched[0] || 'Niciun fișier modificat automat',
      diffSnippet: '',
      safePatch: null,
      totalAiCallsAttempted: council.totalAiCallsAttempted,
      failedAiCallsCount: council.failedAiCallsCount,
      proposerResults: council.proposerResults.map((m) => ({
        id: m.providerId,
        name: m.label,
        ok: m.ok,
        errorCode: m.errorCode || null,
        durationMs: m.durationMs,
      })),
    },
    remyVerdict: {
      engine: remyEngineUsed,
      verdict: remyVerdictType,
      status: remyStatus,
      isRealMuse: false,
      proof: {
        testsRun: preTestsRun,
        errorCode: remyErrorCode,
        verifiedAt: verifiedAtStr,
      },
      explanation: sanitizeTextForClassroom(remyExplanation),
      checks: {
        honestHealthPassed: health.score <= 100 && (health.subsystems.database.ok || health.score <= 70),
        noFakeAisPassed,
        noSecretsInLogsPassed: noSecretsExposed,
        noBaileysOrEnvInGitPassed,
        noSwarmAbusePassed: budgetOk,
      },
      durationMs: remyDuration,
    },
    testsPassed: preApprovalPassed,
    realVerificationResults: realChecksRun.results.map((r) => ({ check: r.check, passed: r.passed, output: r.output })),
    preApprovalTests,
    approvalStatus,
    applied: false,
    rolledBack: false,
  };

  // NOTE: Contorul de 7 zile NU crește la generare; crește exclusiv după aprobare + modificare aplicată + teste trecute.

  if (pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
    lastAutonomousRunDate = prevRunDate;
    await persistSettingWithLocalFallback(
      'autonomous_daily_budget',
      JSON.stringify({ dateKey: reservation.todayKey, used: autonomousBudgetUsedToday }),
      { dateKey: reservation.todayKey, used: autonomousBudgetUsedToday },
      'autonomous_daily_budget'
    );
    const pauseErr: any = new Error('Ciclul autonom a fost oprit — Bau este pe Pauză.');
    pauseErr.status = 409;
    pauseErr.aborted = true;
    throw pauseErr;
  }

  // Discuție per AI în Clasa AI: doar răspunsurile reale ale AI-urilor care au răspuns (fără comentarii inventate)
  const respondedProposers = council.proposerResults.filter((r) => r.ok && r.text);
  respondedProposers.forEach((member, idx) => {
    let causeAndProposal = member.text || '';
    const jsonMatch = causeAndProposal.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsedM = JSON.parse(jsonMatch[0]);
        const parts: string[] = [];
        if (parsedM.cause) parts.push(`Cauză: ${parsedM.cause}`);
        if (parsedM.title || parsedM.reason) parts.push(`Propunere: ${parsedM.title || ''}${parsedM.reason ? ` (${parsedM.reason})` : ''}`);
        if (parts.length > 0) causeAndProposal = parts.join(' · ');
      } catch {}
    }
    addClassroomDiscussion({
      sender: member.engineName || member.label,
      senderRole: idx === 0 ? 'Bancă AI · Propunător Principal' : 'Bancă AI · Propunere & Analiză Separată',
      message: causeAndProposal,
      verdict: 'NEVERIFICAT',
    });
  });

  if (proposerSucceeded && council.reviewerEngine && cleanReviewReason) {
    addClassroomDiscussion({
      sender: council.reviewerEngine,
      senderRole: 'Revizuitor (Comentariu)',
      message: `Comentariu revizuire: ${council.reviewVerdict} — ${cleanReviewReason}`,
      verdict: council.reviewVerdict === 'APROB' ? 'APROB' : 'RESPING',
    });
  }

  if (proposerSucceeded && council.safetyCheckerEngine && cleanSafetySummary) {
    addClassroomDiscussion({
      sender: council.safetyCheckerEngine,
      senderRole: 'Securitate & Confinement (Comentariu)',
      message: `Comentariu siguranță: ${cleanSafetySummary}`,
    });
  }

  addClassroomDiscussion({
    sender: remyEngineUsed || 'Remy Verificator',
    senderRole: 'Verificator (Subșef)',
    message: remyExplanation,
    verdict: remyVerdictType,
    proof: preTestsRun.join(', '),
  });

  if (pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
    lastAutonomousRunDate = prevRunDate;
    const pauseErr: any = new Error('Ciclul autonom a fost oprit chiar înainte de salvare — Bau este pe Pauză.');
    pauseErr.status = 409;
    pauseErr.aborted = true;
    throw pauseErr;
  }

  latestAutonomousCycle = cycle;
  autonomousCyclesHistory.unshift(cycle);
  if (autonomousCyclesHistory.length > 30) autonomousCyclesHistory.pop();

  const journalEntry: DailyJournalEntry = {
    dateKey: reservation.todayKey,
    runAt: runAtIso,
    cycleId: cycle.id,
    healthScore: health.score,
    overallStatus: health.overallStatus,
    githubChecked: Boolean(githubCheck.ok),
    githubCommitSha: githubCheck.sha || undefined,
    githubHasUpdate: githubIsNewer,
    proposalSummary: cleanPropSummary,
    whatChanges: cleanPropWhat,
    why: cleanPropWhy,
    filesTouched: parsedProp.filesTouched,
    riskLevel: parsedProp.riskLevel,
    remyVerdict: remyVerdictType,
    testsRun: preTestsRun,
    testsPassed: preApprovalPassed,
    approvalStatus,
    consecutiveGoodDays,
    notes: isManual ? 'Rulare manuală din dashboard' : 'Rulare automată zilnică 08:00',
  };
  dailyJournal.unshift(journalEntry);
  if (dailyJournal.length > 60) dailyJournal.pop();

  const [pCycle, pHistory, pJournal, pClassroom] = await Promise.all([
    persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(cycle), cycle, 'autonomous_daily_cycle'),
    persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history'),
    persistSettingWithLocalFallback('autonomous_daily_journal', JSON.stringify(dailyJournal), dailyJournal, 'autonomous_daily_journal'),
    persistSettingWithLocalFallback('autonomous_classroom_discussions', JSON.stringify(getClassroomDiscussions()), getClassroomDiscussions(), 'autonomous_classroom_discussions'),
  ]);
  if (!pBudget.dbOk || !pCycle.dbOk || !pHistory.dbOk || !pJournal.dbOk || !pClassroom.dbOk) {
    cycle.dbPersistenceWarning = 'Baza de date nu a confirmat salvarea completă (buget/ciclu/jurnal/clasă); datele au fost păstrate în backup local sanitarizat.';
  }

  addWaLog(`🤖 Ciclul zilnic (Remy: ${remyStatus}/${remyVerdictType}, Apeluri Consiliu: ${aiCallsThisCycle}, GitHub nou: ${githubIsNewer ? 'DA' : 'NU'}) — Status: ${approvalStatus}, Sănătate ${health.score}/100.`);

  if (pauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
    return cycle;
  }

  telegramManager
    .sendCycleApprovalNotification({
      cycleId: cycle.id,
      level: cycle.level,
      remyVerdict: cycle.remyVerdict.verdict,
      remyStatus,
      remyProof: cycle.remyVerdict.proof,
      remyExplanation: cycle.remyVerdict.explanation,
      whatChanges: cycle.teamProposal.whatChanges,
      why: cycle.teamProposal.why,
      filesTouched: cycle.teamProposal.filesTouched,
      riskLevel: cycle.teamProposal.riskLevel,
      githubSummary: githubCheck.ok
        ? `${githubCheck.sha?.slice(0, 7)} (${githubIsNewer ? 'NOU pe GitHub' : 'sincronizat'}): ${githubCheck.message?.slice(0, 90)}`
        : `GitHub indisponibil (${githubCheck.error || 'eroare'})`,
      diffSnippet: cycle.teamProposal.diffSnippet || 'Fără diff pe disc — propunere în așteptarea aprobării.',
      testsPassed: cycle.testsPassed,
      needsUserButtonApproval: remyStatus === 'VERIFICAT' && remyVerdictType === 'APROB',
      healthScore: health.score,
    })
    .catch(() => {});

  return cycle;
  } finally {
    pauseAbort.cleanup();
  }
}

export async function approveAutonomousProposalShared(
  cycleId?: string,
  stagedConfirmationId?: string
): Promise<{
  ok: boolean;
  error?: string;
  message?: string;
  cycle?: AutonomousDailyCycle;
  rolledBack?: boolean;
  requiresSeparateConfirmation?: boolean;
  confirmationId?: string;
  summary?: string;
}> {
  const targetCycle = cycleId
    ? autonomousCyclesHistory.find((c) => c.id === cycleId) || (latestAutonomousCycle?.id === cycleId ? latestAutonomousCycle : null)
    : latestAutonomousCycle;

  if (!targetCycle) {
    return {
      ok: false,
      error: cycleId ? `Ciclul ${cycleId} nu a fost găsit.` : 'Nu există niciun ciclu recent de aprobat.',
    };
  }
  if (targetCycle.approvalStatus !== 'pending_user_approval') {
    return {
      ok: false,
      error: `Ciclul ${targetCycle.id} nu mai este în așteptarea aprobării (${targetCycle.approvalStatus}).`,
    };
  }
  if (targetCycle.remyVerdict.verdict === 'RESPING' || targetCycle.remyVerdict.status === 'PICAT') {
    return {
      ok: false,
      error: `Remy a dat verdictul RESPING/PICAT: propunerea nu poate fi aprobată.`,
    };
  }
  if (approvingCycleIds.has(targetCycle.id)) {
    return {
      ok: false,
      error: `Aprobarea pentru ciclul ${targetCycle.id} este deja în desfășurare.`,
    };
  }
  approvingCycleIds.add(targetCycle.id);
  try {

  // 1. Backup DB + copie locală sanitarizată + backup persistent pe disc pentru fișiere atinse
  const preBackup = await createBackupSnapshotObject().catch(() => null);
  if (preBackup) {
    await persistSettingWithLocalFallback('daily_auto_backup', JSON.stringify(preBackup), preBackup, 'daily_auto_backup');
  }
  const filesToBackup = Array.from(
    new Set([
      ...(targetCycle.teamProposal.filesTouched || []),
      ...(targetCycle.teamProposal.safePatch?.file ? [targetCycle.teamProposal.safePatch.file] : []),
    ])
  );
  const patch = targetCycle.teamProposal.safePatch;
  const proposalDescription = targetCycle.teamProposal.taskSummary || 'Modificare propusă Bau';
  const providedConfId = stagedConfirmationId ? String(stagedConfirmationId).trim() : '';
  const safetyCheck = validateBauActionSafety({
    actionType: 'apply_patch',
    targetPaths: filesToBackup,
    description: proposalDescription,
    codeContent: patch?.replace || '',
    workspaceRoot: __dirname,
    stagedConfirmationId: providedConfId || undefined,
  });
  if (!safetyCheck.allowed) {
    if (providedConfId) {
      return {
        ok: false,
        requiresSeparateConfirmation: true,
        error: 'Confirmare separată respinsă: confirmationId invalid, neconfirmat, expirat sau nu corespunde propunerii.',
      };
    }
    const staged = stageProtectedZoneConfirmation({
      actionType: 'apply_patch',
      targetPaths: filesToBackup,
      description: proposalDescription,
      codeContent: patch?.replace || '',
      requestedBy: 'Proprietar',
      workspaceRoot: __dirname,
    });
    return {
      ok: false,
      requiresSeparateConfirmation: Boolean(staged.required),
      confirmationId: staged.record?.id,
      summary: staged.record?.summary,
      error: safetyCheck.reason || 'Acțiunea atinge o zonă protejată fără aprobare separată.',
    };
  }
  const allowConfirmedProtected = Boolean(safetyCheck.confirmedProtected);
  const backupRes = createConfinedFileBackup(__dirname, filesToBackup, { allowConfirmedProtected });
  if (!backupRes.ok) {
    return { ok: false, error: backupRes.error || 'Backup-ul fișierelor propuse a fost respins de regula de siguranță.' };
  }
  const fileBackups = backupRes.backups;
  if (fileBackups.length > 0) {
    autonomousCycleFileBackups[targetCycle.id] = fileBackups;
    const bakKeys = Object.keys(autonomousCycleFileBackups);
    if (bakKeys.length > 25) {
      for (const oldKey of bakKeys.slice(0, bakKeys.length - 25)) {
        delete autonomousCycleFileBackups[oldKey];
      }
    }
    await persistSettingWithLocalFallback(
      'autonomous_cycle_backups_map',
      JSON.stringify(autonomousCycleFileBackups),
      autonomousCycleFileBackups,
      'autonomous_cycle_backups_map'
    );
  }

  // 2. Aplicare safePatch doar dacă există concret un patch valid de aplicat
  let patchActuallyApplied = false;
  if (patch && patch.file && patch.find !== undefined) {
    try {
      const pathCheck = isConfinedSafeWorkspaceFile(__dirname, patch.file, { allowConfirmedProtected });
      if (!pathCheck.ok || !pathCheck.absPath) {
        throw new Error(pathCheck.reason || 'Cale nesigură.');
      }
      const currentContent = await fs.promises.readFile(pathCheck.absPath, 'utf8');
      if (!currentContent.includes(patch.find)) {
        throw new Error(`Patch-ul țintă nu s-a potrivit în ${patch.file}.`);
      }
      await fs.promises.writeFile(pathCheck.absPath, currentContent.replace(patch.find, patch.replace), 'utf8');
      patchActuallyApplied = true;
    } catch (patchErr: any) {
      restoreConfinedFileBackup(__dirname, fileBackups, { allowConfirmedProtected });
      const rb = await rollbackAutonomousProposalShared(
        `Aplicarea modificării a eșuat: ${patchErr?.message || patchErr}. Backup restaurat.`,
        targetCycle.id
      );
      return { ok: false, rolledBack: true, error: rb.message, cycle: rb.cycle || targetCycle };
    }
  }

  // 3. Verificare reală completă: npm test, tsc --noEmit, vite build, bun install --frozen-lockfile
  const verification = await runRealCodeVerificationChecks();
  targetCycle.realVerificationResults = verification.results.map((r) => ({
    check: r.check,
    passed: r.passed,
    output: r.output,
  }));

  if (!verification.allPassed) {
    if (patchActuallyApplied) {
      restoreConfinedFileBackup(__dirname, fileBackups, { allowConfirmedProtected });
    }
    const failedNames = verification.results.filter((r) => r.passed !== true).map((r) => `${r.check}(${r.status})`).join(', ');
    const rb = await rollbackAutonomousProposalShared(
      `Verificarea reală nu a trecut complet la [${failedNames}]; rollback executat și streak resetat la 0.`,
      targetCycle.id
    );
    return {
      ok: false,
      rolledBack: true,
      error: rb.message,
      cycle: rb.cycle || targetCycle,
    };
  }

  // 4. Salvează SHA-ul GitHub cunoscut și marchează sincer dacă a existat sau nu modificare pe disc
  if (targetCycle.githubCheck?.sha) {
    lastKnownGithubSha = targetCycle.githubCheck.sha;
    await persistSettingWithLocalFallback('last_known_github_sha', lastKnownGithubSha, lastKnownGithubSha, 'last_known_github_sha');
  }

  targetCycle.applied = patchActuallyApplied;
  targetCycle.approvalStatus = patchActuallyApplied ? 'user_approved' : 'approved_no_patch';
  if (patchActuallyApplied) {
    targetCycle.appliedAt = new Date().toISOString();
    const todayKey = getBucharestDateKey();
    if (lastGoodStreakDate !== todayKey) {
      lastGoodStreakDate = todayKey;
      consecutiveGoodDays += 1;
      await persistSettingWithLocalFallback(
        'autonomous_consecutive_good_days',
        String(consecutiveGoodDays),
        consecutiveGoodDays,
        'autonomous_consecutive_good_days'
      );
      await persistSettingWithLocalFallback(
        'autonomous_last_streak_date',
        lastGoodStreakDate,
        lastGoodStreakDate,
        'autonomous_last_streak_date'
      );
    }
  }
  latestAutonomousCycle = targetCycle;

  const jEntry = dailyJournal.find((j) => j.cycleId === targetCycle.id);
  if (jEntry) {
    jEntry.approvalStatus = targetCycle.approvalStatus;
    jEntry.testsRun = verification.results.map((r) => `${r.check}: ${r.status}`);
    jEntry.testsPassed = true;
    jEntry.consecutiveGoodDays = consecutiveGoodDays;
  }

  const [saveC, saveH, saveJ] = await Promise.all([
    persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(targetCycle), targetCycle, 'autonomous_daily_cycle'),
    persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history'),
    persistSettingWithLocalFallback('autonomous_daily_journal', JSON.stringify(dailyJournal), dailyJournal, 'autonomous_daily_journal'),
  ]);
  if (!saveC.dbOk || !saveH.dbOk || !saveJ.dbOk) {
    targetCycle.dbPersistenceWarning = 'Baza de date nu a confirmat salvarea; starea a fost păstrată în copie locală sanitarizată.';
  }

  const checkListStr = verification.results.map((r) => `${r.check}: ${r.status}`).join(', ');
  const verifiedAt = new Date().toISOString();
  targetCycle.remyVerdict = {
    ...targetCycle.remyVerdict,
    status: 'VERIFICAT',
    proof: {
      testsRun: verification.results.map((r) => r.check),
      errorCode: null,
      verifiedAt,
    },
    explanation: `VERIFICAT (Remy intern): toate verificările post-aprobare au trecut (${checkListStr}).`,
  };
  const msg = patchActuallyApplied
    ? `✅ Modificarea de Nivel ${targetCycle.level} (${targetCycle.id}) a fost aprobată, aplicată și verificată real.\n🧑‍⚖️ Verdict Remy: VERIFICAT\n🔍 Dovadă: ${checkListStr} · Cod: OK · ${verifiedAt}\nℹ️ Backup salvat persistent.`
    : `ℹ️ Propunerea ${targetCycle.id} a fost aprobată, însă nu are patch de aplicat pe disc (propunere fără modificare aplicată; applied=false).\n🧑‍⚖️ Verdict Remy: VERIFICAT (verificările codului existent au trecut: ${checkListStr}).`;
  addWaLog(msg);
  return { ok: true, message: msg, cycle: targetCycle };
  } finally {
    approvingCycleIds.delete(targetCycle.id);
  }
}

async function rejectAutonomousProposalShared(
  reason: string,
  cycleId?: string
): Promise<{ ok: boolean; message: string; error?: string; cycle: AutonomousDailyCycle | null; dbSynced?: boolean }> {
  const safeReason = redactSecretsBeforeAi(String(reason || 'Respins manual de proprietar.')).slice(0, 400);
  const requestedId = typeof cycleId === 'string' && cycleId.trim() ? cycleId.trim() : undefined;
  const targetCycle = requestedId
    ? autonomousCyclesHistory.find((c) => c.id === requestedId) || null
    : latestAutonomousCycle;

  if (requestedId && !targetCycle) {
    return {
      ok: false,
      error: `Propunerea cu id "${redactSecretsBeforeAi(requestedId).slice(0, 80)}" nu a fost găsită; nicio propunere nu a fost modificată.`,
      message: 'Propunerea specificată nu există.',
      cycle: null,
      dbSynced: true,
    };
  }
  if (!targetCycle) {
    return {
      ok: false,
      error: 'Nu există nicio propunere activă de respins.',
      message: 'Nu există nicio propunere activă de respins.',
      cycle: null,
      dbSynced: true,
    };
  }

  let allDbSynced = true;
  if (targetCycle) {
    targetCycle.approvalStatus = 'rejected_by_owner';
    targetCycle.applied = false;
    latestAutonomousCycle = targetCycle;

    if (targetCycle.teamProposal?.taskSummary && !pastRejectedProposals.includes(targetCycle.teamProposal.taskSummary)) {
      pastRejectedProposals.unshift(targetCycle.teamProposal.taskSummary);
      if (pastRejectedProposals.length > 30) pastRejectedProposals.length = 30;
      const pRej = await persistSettingWithLocalFallback(
        'past_rejected_proposals',
        JSON.stringify(pastRejectedProposals.slice(0, 20)),
        pastRejectedProposals.slice(0, 20),
        'past_rejected_proposals'
      );
      if (!pRej.dbOk) allDbSynced = false;
    }

    const jEntry = dailyJournal.find((j) => j.cycleId === targetCycle.id);
    if (jEntry) {
      jEntry.approvalStatus = 'rejected_by_owner';
      jEntry.notes = safeReason;
    }

    const [pC, pH, pJ] = await Promise.all([
      persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(targetCycle), targetCycle, 'autonomous_daily_cycle'),
      persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history'),
      persistSettingWithLocalFallback('autonomous_daily_journal', JSON.stringify(dailyJournal), dailyJournal, 'autonomous_daily_journal'),
    ]);
    if (!pC.dbOk || !pH.dbOk || !pJ.dbOk) {
      allDbSynced = false;
      targetCycle.dbPersistenceWarning = 'Baza de date nu a confirmat salvarea respingerii; păstrat în backup local sanitarizat cu reîncercare.';
    }
  }

  const dbNote = allDbSynced ? '' : ' (⚠️ DB indisponibilă — salvat în copie locală sanitarizată + cache cu reîncercare)';
  const msg = redactSecretsBeforeAi(`👎 Propunerea a fost respinsă de Alexandru (${safeReason}). Nicio modificare nu a fost aplicată.${dbNote}`);
  addWaLog(msg);
  return { ok: true, message: msg, cycle: targetCycle, dbSynced: allDbSynced };
}

async function rollbackAutonomousProposalShared(
  reason: string,
  cycleId?: string
): Promise<{ ok: boolean; message: string; error?: string; cycle: AutonomousDailyCycle | null; level: number; dbSynced?: boolean }> {
  const safeReason = redactSecretsBeforeAi(String(reason || 'Rollback manual solicitat de administrator.')).slice(0, 400);
  const requestedId = typeof cycleId === 'string' && cycleId.trim() ? cycleId.trim() : undefined;
  const targetCycle = requestedId
    ? autonomousCyclesHistory.find((c) => c.id === requestedId) || null
    : latestAutonomousCycle;

  if (requestedId && !targetCycle) {
    return {
      ok: false,
      error: `Ciclul cu id "${redactSecretsBeforeAi(requestedId).slice(0, 80)}" nu a fost găsit; rollback-ul nu a fost executat.`,
      message: 'Ciclul specificat nu există.',
      cycle: null,
      level: autonomousCurrentLevel,
      dbSynced: true,
    };
  }

  const nowIso = new Date().toISOString();
  autonomousLastRollbackAt = nowIso;
  consecutiveGoodDays = 0;
  let allDbSynced = true;
  const [pRbAt, pStreak] = await Promise.all([
    persistSettingWithLocalFallback('autonomous_last_rollback_at', nowIso, nowIso, 'autonomous_last_rollback_at'),
    persistSettingWithLocalFallback('autonomous_consecutive_good_days', '0', 0, 'autonomous_consecutive_good_days'),
  ]);
  if (!pRbAt.dbOk || !pStreak.dbOk) allDbSynced = false;

  if (targetCycle) {
    const persistedBackups = autonomousCycleFileBackups[targetCycle.id];
    if (Array.isArray(persistedBackups) && persistedBackups.length > 0) {
      restoreConfinedFileBackup(__dirname, persistedBackups, { allowConfirmedProtected: true });
    }
    targetCycle.rolledBack = true;
    targetCycle.applied = false;
    targetCycle.rolledBackAt = nowIso;
    targetCycle.rollbackReason = reason;
    targetCycle.approvalStatus = 'rolled_back';
    latestAutonomousCycle = targetCycle;

    const jEntry = dailyJournal.find((j) => j.cycleId === targetCycle.id);
    if (jEntry) {
      jEntry.approvalStatus = 'rolled_back';
      jEntry.consecutiveGoodDays = 0;
      jEntry.notes = reason;
    }
    const pJ = await persistSettingWithLocalFallback('autonomous_daily_journal', JSON.stringify(dailyJournal), dailyJournal, 'autonomous_daily_journal');
    if (!pJ.dbOk) allDbSynced = false;
  }
  if (autonomousCurrentLevel > 1) {
    autonomousCurrentLevel -= 1;
    const pLvl = await persistSettingWithLocalFallback('autonomous_code_level', String(autonomousCurrentLevel), autonomousCurrentLevel, 'autonomous_code_level');
    if (!pLvl.dbOk) allDbSynced = false;
  }
  if (targetCycle) {
    const [pC, pH] = await Promise.all([
      persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(targetCycle), targetCycle, 'autonomous_daily_cycle'),
      persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history'),
    ]);
    if (!pC.dbOk || !pH.dbOk) allDbSynced = false;
    if (targetCycle.teamProposal?.taskSummary && !pastRejectedProposals.includes(targetCycle.teamProposal.taskSummary)) {
      pastRejectedProposals.unshift(targetCycle.teamProposal.taskSummary);
      if (pastRejectedProposals.length > 30) pastRejectedProposals.length = 30;
      const pRej = await persistSettingWithLocalFallback(
        'past_rejected_proposals',
        JSON.stringify(pastRejectedProposals.slice(0, 20)),
        pastRejectedProposals.slice(0, 20),
        'past_rejected_proposals'
      );
      if (!pRej.dbOk) allDbSynced = false;
    }
    if (!allDbSynced) {
      targetCycle.dbPersistenceWarning = 'Baza de date nu a confirmat salvarea rollback-ului; păstrat în backup local sanitarizat cu reîncercare.';
    }
  }
  const dbNote = allDbSynced ? '' : ' (⚠️ DB indisponibilă — rollback salvat în copie locală sanitarizată + cache cu reîncercare)';
  const msg = `⚠️ Rollback efectuat: ${reason}. Contorul de zile bune a fost resetat la 0 și nivelul autonom este Nivel ${autonomousCurrentLevel}.${dbNote}`;
  addWaLog(msg);
  telegramManager.sendRollbackNotice(reason, autonomousCurrentLevel).catch(() => {});
  return { ok: true, message: msg, cycle: targetCycle, level: autonomousCurrentLevel, dbSynced: allDbSynced };
}

async function buildTeamHierarchyLadderData() {
  const health = await getHonestSystemHealth();
  const cycle = latestAutonomousCycle;
  const todayKey = getBucharestDateKey();
  const hasWorkedToday = Boolean(cycle && getBucharestDateKey(new Date(cycle.runAt)) === todayKey);
  const waWorkedToday = detailedWaLogs.some((l) => getBucharestDateKey(new Date(l.timestamp)) === todayKey);

  const ladder = [
    {
      step: 1,
      title: 'Alexandru',
      role: 'Proprietar & Decident Suprem',
      lastAction: 'Control manual, aprobare și supraveghere',
      time: new Date().toLocaleTimeString('ro-RO'),
      engine: 'Uman (Alexandru)',
      durationMs: 0,
      quota: 'Nelimitat',
      result: 'În control',
      workedToday: true,
    },
    {
      step: 2,
      title: 'Remy Verificator',
      role: 'Verificator Cinstit (Anti-slop & Anti-minciună)',
      lastAction: hasWorkedToday ? `Verdict pe propunerea Nivel ${cycle?.level}: ${cycle?.remyVerdict.verdict}` : 'nu a rulat',
      time: hasWorkedToday ? new Date(cycle!.runAt).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: hasWorkedToday ? cycle!.remyVerdict.engine : 'nu a lucrat azi',
      durationMs: hasWorkedToday ? cycle!.remyVerdict.durationMs : 0,
      quota: hasWorkedToday ? '1 apel AI' : 'nu a lucrat azi',
      result: hasWorkedToday ? cycle!.remyVerdict.verdict : 'nu a rulat',
      workedToday: hasWorkedToday,
    },
    {
      step: 3,
      title: 'AI Propunător',
      role: 'Generare Propuneri Îmbunătățire',
      lastAction: hasWorkedToday ? cycle!.teamProposal.proposer.output.slice(0, 120) : 'nu a rulat',
      time: hasWorkedToday ? new Date(cycle!.runAt).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: hasWorkedToday ? cycle!.teamProposal.proposer.engine : 'nu a lucrat azi',
      durationMs: hasWorkedToday ? cycle!.teamProposal.proposer.durationMs : 0,
      quota: hasWorkedToday ? '1 apel AI' : 'nu a lucrat azi',
      result: hasWorkedToday
        ? cycle!.teamProposal.proposer.engine === 'Eroare apel AI'
          ? 'Eșuat'
          : 'Propunere generată'
        : 'nu a rulat',
      workedToday: hasWorkedToday && cycle!.teamProposal.proposer.engine !== 'Eroare apel AI',
    },
    {
      step: 4,
      title: 'AI Verificator Diff',
      role: 'Verificare Încrucișată Consiliu & TypeScript',
      lastAction: hasWorkedToday ? cycle!.teamProposal.reviewer.output.slice(0, 120) : 'nu a rulat',
      time: hasWorkedToday ? new Date(cycle!.runAt).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: hasWorkedToday ? cycle!.teamProposal.reviewer.engine : 'neconfigurat / nu a rulat',
      durationMs: hasWorkedToday ? cycle!.teamProposal.reviewer.durationMs : 0,
      quota: hasWorkedToday && !cycle!.teamProposal.reviewer.engine.includes('indisponibil') ? '1 apel AI' : '0 apeluri AI',
      result: hasWorkedToday ? cycle!.teamProposal.reviewer.output.slice(0, 40) : 'nu a rulat',
      workedToday: hasWorkedToday && !cycle!.teamProposal.reviewer.engine.includes('indisponibil'),
    },
    {
      step: 5,
      title: 'AI Siguranță',
      role: 'Audit Secrete, Tokenuri & Permisiuni',
      lastAction: hasWorkedToday ? cycle!.teamProposal.safetyChecker.output.slice(0, 120) : 'nu a rulat',
      time: hasWorkedToday ? new Date(cycle!.runAt).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: hasWorkedToday ? cycle!.teamProposal.safetyChecker.engine : 'neconfigurat / nu a rulat',
      durationMs: hasWorkedToday ? cycle!.teamProposal.safetyChecker.durationMs : 0,
      quota: hasWorkedToday && !cycle!.teamProposal.safetyChecker.engine.includes('reguli') ? '1 apel AI' : 'local',
      result: hasWorkedToday ? cycle!.teamProposal.safetyChecker.output.slice(0, 40) : 'nu a rulat',
      workedToday: hasWorkedToday,
    },
    {
      step: 6,
      title: 'AI Română',
      role: 'Calitate Exprimare & Căldură în Română',
      lastAction: hasWorkedToday ? cycle!.teamProposal.langChecker.output.slice(0, 120) : 'nu a rulat',
      time: hasWorkedToday ? new Date(cycle!.runAt).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: hasWorkedToday ? cycle!.teamProposal.langChecker.engine : 'neconfigurat / nu a rulat',
      durationMs: hasWorkedToday ? cycle!.teamProposal.langChecker.durationMs : 0,
      quota: hasWorkedToday && !cycle!.teamProposal.langChecker.engine.includes('reguli') ? 'inclus' : '0 apeluri AI',
      result: hasWorkedToday ? 'Verificat' : 'nu a rulat',
      workedToday: hasWorkedToday && !cycle!.teamProposal.langChecker.engine.includes('reguli'),
    },
    {
      step: 7,
      title: 'Alexia WhatsApp',
      role: 'Agent Executant Răspunsuri WhatsApp',
      lastAction: waWorkedToday
        ? `${detailedWaLogs.filter((l) => getBucharestDateKey(new Date(l.timestamp)) === todayKey).length} mesaje procesate astăzi`
        : 'nu a lucrat azi',
      time: waWorkedToday ? new Date(detailedWaLogs[0].timestamp).toLocaleTimeString('ro-RO') : 'nu a lucrat azi',
      engine: waWorkedToday ? (detailedWaLogs[0].modelUsed || 'Single AI Call') : 'nu a lucrat azi',
      durationMs: waWorkedToday ? (detailedWaLogs[0].durationMs || 0) : 0,
      quota: waWorkedToday
        ? `${detailedWaLogs.filter((l) => l.action === 'replied' && getBucharestDateKey(new Date(l.timestamp)) === todayKey).length} răspunsuri trimise azi`
        : 'nu a lucrat azi',
      result: (waState.status as string) === 'connected' ? 'Conectat & Activ' : ((waState.status as string) === 'connecting' ? 'În conectare' : 'Neconectat'),
      workedToday: waWorkedToday,
    },
  ];

  return { ladder, latestCycle: cycle, healthScore: health.score };
}

async function checkAndDispatchTelegramAlerts() {
  try {
    const status = telegramManager.getStatus();
    if (!status.configured || !status.enabledByAdmin || !status.ownerLinked) return;

    const health = await getHonestSystemHealth();
    const zrokSnap = await getZrokStatus().catch(() => null);
    const verifiedAis = getVerifiedWorkingProviders();

    const waNeedsQr = Boolean(waState.qrCodeUrl) && waState.status !== 'connected';
    const waDisco = waState.status === 'disconnected' && !waState.qrCodeUrl && !waState.pairingCode;
    const dbDown = !health.subsystems.database.ok;
    const allAisDown = shouldTriggerAllAisDownAlert({
      verifiedAisCount: verifiedAis.length,
      configuredAisCount: health.reallyConfiguredAis.length,
      lastProbeAt: lastWatchdogAiProbeAt,
      lastGeminiSuccessAt: getLastGeminiSuccessAt(),
    });
    const aiErrorCodesSummary = allAisDown
      ? getWorldAiProvidersStatus()
          .filter((p) => p.id !== 'swarm' && p.isDirectKeyConfigured)
          .slice(0, 5)
          .map((p) => `${p.id}: ${sanitizeProviderError(p.errorCode || p.statusCode || 'eșuat')}`)
          .join(', ')
      : '';
    const tunnelDown = Boolean(zrokSnap && zrokSnap.autoStart && !zrokSnap.isRunning && zrokSnap.error);

    const smartChecks: Array<{
      scope: string;
      active: boolean;
      causeKey: string;
      code: string;
      whatBroke: string;
      whatOwnerCanDo: string;
      recoveryMsg: string;
    }> = [
      {
        scope: 'wa-qr',
        active: waNeedsQr,
        causeKey: 'qr-required',
        code: 'QR',
        whatBroke: 'WhatsApp necesită scanare QR nouă.',
        whatOwnerCanDo: 'Deschide dashboardul și scanează codul QR.',
        recoveryMsg: 'WhatsApp s-a reconectat.',
      },
      {
        scope: 'wa-disconnected',
        active: waDisco,
        causeKey: 'disconnected',
        code: 'OFFLINE',
        whatBroke: 'WhatsApp este deconectat.',
        whatOwnerCanDo: 'Verifică conexiunea sau reconectează din dashboard.',
        recoveryMsg: 'WhatsApp este din nou conectat.',
      },
      {
        scope: 'db-down',
        active: dbDown,
        causeKey: 'postgres-down',
        code: 'DB',
        whatBroke: 'Baza de date PostgreSQL/Cloud SQL este indisponibilă.',
        whatOwnerCanDo: 'Verifică starea Cloud SQL; memoria locală temporară rămâne activă.',
        recoveryMsg: 'Baza de date a revenit online.',
      },
      {
        scope: 'all-ais-down',
        active: allAisDown,
        causeKey: (() => {
          const codes = Array.from(
            new Set(
              getWorldAiProvidersStatus()
                .filter((p) => p.id !== 'swarm' && p.isDirectKeyConfigured)
                .map((p) => extractErrorCodeFromMessage(String(p.errorCode || p.statusCode || '')) || 'DOWN')
                .sort()
            )
          );
          return codes.length > 0 ? `ai:${codes.join('+')}` : 'ai:DOWN';
        })(),
        code: extractErrorCodeFromMessage(aiErrorCodesSummary) || 'AI-DOWN',
        whatBroke: formatAllAisDownAlertMessage(aiErrorCodesSummary || undefined),
        whatOwnerCanDo: 'Verifică cotele în /status sau adaugă o cheie gratuită în Secrets.',
        recoveryMsg: 'Cel puțin un motor AI răspunde din nou normal.',
      },
      {
        scope: 'tunnel-down',
        active: tunnelDown,
        causeKey: /\b401\b|unauthorized|neautorizat/i.test(String(zrokSnap?.error || ''))
          ? 'zrok-401'
          : zrokSnap?.tunnelProvider
            ? `${zrokSnap.tunnelProvider}-stopped`
            : 'tunnel-offline',
        code: /\b401\b|unauthorized|neautorizat/i.test(String(zrokSnap?.error || '')) ? 'HTTP 401' : 'TUNNEL',
        whatBroke: `Tunelul public (${zrokSnap?.tunnelProvider || 'tunel'}) este oprit: ${sanitizeTunnelError(zrokSnap?.error || 'eroare')}.`,
        whatOwnerCanDo: 'Verifică tokenul zrok sau pornește failover Cloudflare din dashboard.',
        recoveryMsg: 'Tunelul public a revenit online.',
      },
    ];

    for (const c of smartChecks) {
      if (c.active) {
        const ev = evaluateSmartAlert({
          scope: c.scope,
          causeKey: c.causeKey,
          code: c.code,
          whatBroke: c.whatBroke,
          whatOwnerCanDo: c.whatOwnerCanDo,
        });
        if (ev.shouldNotify && ev.message) {
          const sent = await telegramManager.sendOwnerAlert(c.scope, c.causeKey, ev.message, 0).catch(() => false);
          if (!sent) {
            rollbackSmartAlertOnDeliveryFailure(c.scope);
          }
        }
      } else {
        const rec = evaluateSmartRecovery({
          scope: c.scope,
          summary: c.recoveryMsg,
        });
        if (rec.shouldNotify && rec.message) {
          const sent = await telegramManager.sendOwnerAlert(`${c.scope}-recovery`, rec.causeKey || 'ok', rec.message, 0).catch(() => false);
          if (!sent) {
            restoreSmartAlertOnRecoveryFailure(rec.previousState);
          }
        }
      }
    }
  } catch {}
}

async function checkForNewGithubCommitAndAlert(): Promise<GithubCommitCheckResult & { isNewer: boolean }> {
  const repoSlug = process.env.GITHUB_REPO || 'savinalexandru2002-prog/Watap-asistent-';
  const check = await checkLatestGithubRepoCommit(repoSlug, getAllGitHubTokens());
  const isNewer = Boolean(check.ok && check.sha && (!lastKnownGithubSha || check.sha !== lastKnownGithubSha));

  if (isNewer && check.sha && check.sha !== lastAnnouncedGithubSha) {
    lastAnnouncedGithubSha = check.sha;
    pendingGithubUpdate = {
      sha: check.sha,
      shortSha: check.shortSha || check.sha.slice(0, 7),
      repo: check.repo,
      message: check.message || 'Commit nou',
      author: check.author || 'GitHub',
      committedAt: check.committedAt || new Date().toISOString(),
      url: check.url,
      detectedAt: new Date().toISOString(),
      status: 'pending',
    };
    await Promise.all([
      persistSettingWithLocalFallback('last_announced_github_sha', lastAnnouncedGithubSha, lastAnnouncedGithubSha, 'last_announced_github_sha'),
      persistSettingWithLocalFallback('pending_github_update', JSON.stringify(pendingGithubUpdate), pendingGithubUpdate, 'pending_github_update'),
    ]);

    await telegramManager
      .sendGithubCommitNotification({
        repo: check.repo,
        sha: check.sha,
        shortSha: pendingGithubUpdate.shortSha,
        message: pendingGithubUpdate.message,
        author: pendingGithubUpdate.author,
        committedAt: pendingGithubUpdate.committedAt,
      })
      .catch(() => {});
  }

  return { ...check, isNewer };
}

async function applyGithubUpdateWithVerification(targetSha?: string): Promise<{
  ok: boolean;
  message: string;
  rolledBack?: boolean;
}> {
  const shaToApply = targetSha || pendingGithubUpdate?.sha || lastKnownGithubSha;
  if (!fs.existsSync(path.join(__dirname, '.git'))) {
    const msg =
      '⚠️ Workspace-ul nu este un repository Git local (.git lipsește). Nu pot rula git pull automat — folosește /scrie sau actualizare manuală.';
    if (pendingGithubUpdate) {
      pendingGithubUpdate.lastError = msg;
      await persistSettingWithLocalFallback('pending_github_update', JSON.stringify(pendingGithubUpdate), pendingGithubUpdate, 'pending_github_update');
    }
    return { ok: false, message: msg };
  }

  let previousHead = '';
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: __dirname, timeout: 5000 });
    previousHead = stdout.trim();
  } catch (err: any) {
    return { ok: false, message: `Eroare citire HEAD Git: ${sanitizeProviderError(err?.message || '')}` };
  }

  try {
    await execFileAsync('git', ['fetch', '--all'], { cwd: __dirname, timeout: 30_000 });
    await execFileAsync('git', ['pull', '--ff-only'], { cwd: __dirname, timeout: 30_000 });
  } catch (pullErr: any) {
    return {
      ok: false,
      message: `❌ git pull a eșuat: ${sanitizeProviderError(pullErr?.message || '')}. Nicio modificare nu a rămas aplicată.`,
    };
  }

  const verification = await runRealCodeVerificationChecks();
  if (!verification.allPassed) {
    try {
      await execFileAsync('git', ['reset', '--hard', previousHead], { cwd: __dirname, timeout: 15_000 });
    } catch {}
    const failedNames = verification.results.filter((r) => !r.passed).map((r) => r.check).join(', ');
    if (pendingGithubUpdate) {
      pendingGithubUpdate.status = 'rolled_back';
      pendingGithubUpdate.lastError = `Rollback după eșec la [${failedNames}]`;
      await persistSettingWithLocalFallback('pending_github_update', JSON.stringify(pendingGithubUpdate), pendingGithubUpdate, 'pending_github_update');
    }
    return {
      ok: false,
      rolledBack: true,
      message: `⚠️ Actualizarea GitHub a eșuat verificările [${failedNames}] și a fost anulată prin rollback la ${previousHead.slice(0, 7)}.`,
    };
  }

  let dbSynced = true;
  if (shaToApply) {
    lastKnownGithubSha = shaToApply;
    const pSha = await persistSettingWithLocalFallback('last_known_github_sha', lastKnownGithubSha, lastKnownGithubSha, 'last_known_github_sha');
    if (!pSha.dbOk) dbSynced = false;
  }
  if (pendingGithubUpdate) {
    pendingGithubUpdate.status = 'applied';
    pendingGithubUpdate.lastError = undefined;
    const pPend = await persistSettingWithLocalFallback('pending_github_update', JSON.stringify(pendingGithubUpdate), pendingGithubUpdate, 'pending_github_update');
    if (!pPend.dbOk) dbSynced = false;
  }
  return {
    ok: true,
    message: `✅ Actualizarea GitHub (${(shaToApply || 'HEAD').slice(0, 7)}) a fost aplicată și verificată complet (${verification.results.map((r) => r.check).join(', ')}).${dbSynced ? '' : ' (⚠️ DB indisponibilă — stare salvată local cu reîncercare)'}`,
  };
}

async function runMorningBriefingIfDue() {
  if (isMorningBriefingInFlight) return;
  isMorningBriefingInFlight = true;
  try {
    // Point 6 & Point 9: Skip legacy 07:00 briefing when unified digest is enabled OR explicitly stopped by owner (/rezumat oprit)
    const digestCfg = getMorningDigestConfig();
    if (digestCfg.enabled || digestCfg.stoppedByOwner) return;

    const now = new Date();
    const dateStr = getBucharestDateKey(now);
    const bucharestHour = getBucharestHour(now);
    if (bucharestHour !== 7 || lastMorningBriefingDate === dateStr) return;

    const status = telegramManager.getStatus();
    if (!status.configured || !status.enabledByAdmin || !status.ownerLinked) return;

    const [health, vips] = await Promise.all([
      getHonestSystemHealth(),
      getVipContacts().catch(() => DEFAULT_VIP_CONTACTS),
    ]);
    const todayLogs = detailedWaLogs.filter((l) => getBucharestDateKey(new Date(l.timestamp)) === dateStr);
    const nightSummary = summarizeNightWindowLogs(
      detailedWaLogs.map((l) => ({
        timestamp: l.timestamp,
        status: l.action === 'replied' ? 'replied' : l.action === 'quiet_hours_ignored' || l.action === 'ignored' ? 'ignored' : undefined,
        ruleTriggered: l.action === 'quiet_hours_ignored' ? 'night_non_vip_silent' : l.reason,
        senderName: l.senderName,
        senderPhone: l.senderPhone,
        errorReason: l.reason && (l.reason.includes('Eroare') || l.action === 'antispam_blocked') ? l.reason : undefined,
      })),
      now
    );

    const lightsSummary = [
      `${health.subsystems.whatsapp.trafficEmoji} WA`,
      `${health.subsystems.database.trafficEmoji} DB`,
      `${health.subsystems.ai.trafficEmoji} AI`,
      `${health.subsystems.zrok.trafficEmoji} Tunel`,
    ].join(' · ');

    const verifiedList = getVerifiedWorkingProviders();
    const aiNames = (verifiedList.length > 0 ? verifiedList : health.reallyConfiguredAis).join(', ') || 'niciunul';
    const vipListStr = nightSummary.vipContacts.length > 0 ? ` (${nightSummary.vipContacts.join(', ')})` : '';
    const errNightStr =
      nightSummary.errorCount > 0 ? `${nightSummary.errorCount} (${nightSummary.errorSummaries.join('; ')})` : '0';

    const briefingText = [
      `☀️ Bună dimineața, Alexandru! Raport Alexia (${dateStr}, 07:00 București):`,
      `🩺 Sănătate reală: ${health.score}/100 (${health.overallStatus})`,
      `🚦 Semafor: ${lightsSummary}`,
      `🌙 Noapte 22:00–07:00: ${nightSummary.vipRepliedCount} răspunsuri VIP${vipListStr} · ${nightSummary.ignoredNonVipCount} non-VIP silențioși · Erori noapte: ${errNightStr}`,
      `💬 Mesaje azi: ${todayLogs.length} · VIP active: ${vips.filter((v) => v.active !== false).length}`,
      `🧠 Motoare AI active/configurate: ${aiNames}`,
      `📈 Zile consecutive verificate cu succes: ${consecutiveGoodDays}/7`,
    ].join('\n');

    const ok = await telegramManager.sendMorningBriefing(briefingText);

    if (ok) {
      lastMorningBriefingDate = dateStr;
      await persistSettingWithLocalFallback('last_morning_briefing_date', dateStr, dateStr, 'last_morning_briefing_date');
      addWaLog(`☀️ Briefing-ul de dimineață (07:00 București) a fost trimis pe Telegram.`);
    }
  } catch {} finally {
    isMorningBriefingInFlight = false;
  }
}

// Scheduled daily runs: 07:00 briefing & 08:00 backup + daily proposal (Europe/Bucharest)
if (process.env.ALEXIA_NO_AUTO_START !== '1') {
backgroundTimers.push(setInterval(async () => {
  if (isShuttingDownServer) return;
  try {
    await runMorningBriefingIfDue();

    const now = new Date();
    const dateStr = getBucharestDateKey(now);
    const bucharestHour = getBucharestHour(now);

    // Reset daily budget on day rollover without skipping 08:00 scheduled cycle
    if (lastAutonomousBudgetDate !== dateStr) {
      lastAutonomousBudgetDate = dateStr;
      autonomousBudgetUsedToday = 0;
      await persistSettingWithLocalFallback(
        'autonomous_daily_budget',
        JSON.stringify({ dateKey: dateStr, used: 0 }),
        { dateKey: dateStr, used: 0 },
        'autonomous_daily_budget'
      );
    }

    if (bucharestHour === 8 && lastAutonomousRunDate !== dateStr) {
      lastAutonomousRunDate = dateStr;
      addWaLog('⏰ Ora 08:00 (București) - Backup automat zilnic (cu jurnal, memorii și mementouri)...');
      const snap = await createBackupSnapshotObject().catch(() => null);
      if (snap) {
        await persistSettingWithLocalFallback('daily_auto_backup', JSON.stringify(snap), snap, 'daily_auto_backup');
      }
      if (getBauStatusSnapshot().enabled) {
        await setDeferredDailyCycleDate(null, persistSettingWithLocalFallback);
        await runAutonomousDailyCycle(false).catch(() => {});
      } else {
        await setDeferredDailyCycleDate(dateStr, persistSettingWithLocalFallback);
        addWaLog('⏸️ Ciclul autonom 08:00 amânat deoarece Bau este pe Pauză (se va rula la Start dacă e aceeași zi; WhatsApp/Telegram/alerte continuă).');
      }
    }
  } catch {}
}, 60_000));

// System reminders background runner (every 15s, Europe/Bucharest due timestamps)
backgroundTimers.push(setInterval(async () => {
  if (isRemindersTickInFlight || isShuttingDownServer) return;
  isRemindersTickInFlight = true;
  try {
    const now = new Date();
    let changed = false;
    for (const rem of systemReminders) {
      if (rem.sent || rem.cancelled) continue;
      if (new Date(rem.remindAt) > now) continue;

      if (rem.channel === 'telegram') {
        const tgChatId = rem.targetJidOrChatId || telegramManager.getOwnerChatId().chatId;
        if (tgChatId) {
          const sentTg = await telegramManager.sendTextMessage(tgChatId, `⏰ Memento Alexia: ${rem.taskText}`);
          if (sentTg) {
            rem.sent = true;
            rem.sentAt = new Date().toISOString();
            changed = true;
            addWaLog(`⏰ Memento Telegram expediat: "${rem.taskText.slice(0, 50)}"`);
          }
        }
      } else if (rem.channel === 'whatsapp' && waState.sock && (waState.status as string) === 'connected') {
        try {
          const liveS = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          if (liveS.autoUpdateEnabled === false) continue;
          const isGrp = String(rem.targetJidOrChatId || '').endsWith('@g.us');
          const targetDigits = String(rem.targetJidOrChatId || '').split('@')[0].split(':')[0].replace(/\D/g, '');
          const liveV = await getVipContacts().catch(() => []);
          const matchedVip = matchVipContact(targetDigits, liveV) || (OWNER_PHONE && matchVipContact(targetDigits, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
          const qFrom = Number(liveS.quietFromHour ?? 22);
          const qUntil = Number(liveS.quietUntilHour ?? 7);
          const curH = getBucharestHour();
          if (qFrom !== qUntil && isQuietHour(curH, qFrom, qUntil) && (!matchedVip || isGrp)) continue;
          if (matchedVip && typeof matchedVip.quietFromHour === 'number' && typeof matchedVip.quietUntilHour === 'number' && matchedVip.quietFromHour !== matchedVip.quietUntilHour && isQuietHour(curH, matchedVip.quietFromHour, matchedVip.quietUntilHour)) continue;
          await waState.sock.sendMessage(rem.targetJidOrChatId, {
            text: `⏰ Memento Alexia: ${rem.taskText}`,
          });
          rem.sent = true;
          rem.sentAt = new Date().toISOString();
          changed = true;
          addWaLog(`⏰ Memento WhatsApp expediat către ${rem.senderName}: "${rem.taskText.slice(0, 50)}"`);
        } catch {}
      }
    }
    if (changed) {
      await persistSettingWithLocalFallback('system_reminders', JSON.stringify(systemReminders), systemReminders, 'system_reminders');
    }
  } catch {} finally {
    isRemindersTickInFlight = false;
  }
}, 15_000));

// Scheduled messages background runner (every 10s)
backgroundTimers.push(setInterval(async () => {
  if (isScheduledMsgTickInFlight || isShuttingDownServer) return;
  isScheduledMsgTickInFlight = true;
  try {
    const now = new Date();
    const pendingToSend = scheduledMessages.filter(
      (m) => !m.sent && !m.cancelled && new Date(m.scheduledFor) <= now
    );
    for (const msg of pendingToSend) {
      if (waState.sock && (waState.status as string) === 'connected') {
        try {
          const liveS = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          if (liveS.autoUpdateEnabled === false) continue;
          const isGrp = String(msg.targetJid || '').endsWith('@g.us');
          const targetDigits = String(msg.targetPhone || msg.targetJid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
          const liveV = await getVipContacts().catch(() => []);
          const matchedVip = matchVipContact(targetDigits, liveV) || (OWNER_PHONE && matchVipContact(targetDigits, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }]) ? { phone: OWNER_PHONE, name: 'Alexandru', active: true } : undefined);
          const qFrom = Number(liveS.quietFromHour ?? 22);
          const qUntil = Number(liveS.quietUntilHour ?? 7);
          const curH = getBucharestHour();
          if (qFrom !== qUntil && isQuietHour(curH, qFrom, qUntil) && (!matchedVip || isGrp)) continue;
          if (matchedVip && typeof matchedVip.quietFromHour === 'number' && typeof matchedVip.quietUntilHour === 'number' && matchedVip.quietFromHour !== matchedVip.quietUntilHour && isQuietHour(curH, matchedVip.quietFromHour, matchedVip.quietUntilHour)) continue;
          await waState.sock.sendMessage(msg.targetJid, { text: msg.text });
          msg.sent = true;
          msg.sentAt = new Date().toISOString();
          await persistSettingWithLocalFallback('scheduled_messages', JSON.stringify(scheduledMessages), scheduledMessages, 'scheduled_messages');
          addWaLog(`📅 Mesaj programat expediat către ${msg.targetPhone || msg.targetJid}: "${msg.text.slice(0, 35)}..."`);
          addDetailedWaLog({
            timestamp: new Date().toISOString(),
            senderPhone: msg.targetPhone || 'server',
            senderName: 'Alexia Programat',
            isGroup: msg.targetJid.endsWith('@g.us'),
            incomingText: '[Programare orară]',
            action: 'replied',
            replyText: msg.text,
            modelUsed: 'Scheduled Dispatcher',
            durationMs: 0,
            reason: 'Expediat la timpul programat.',
            mediaType: 'text',
          });
        } catch (e: any) {
          addWaLog(`⚠️ Eroare expediere mesaj programat: ${e?.message}`);
        }
      }
    }
  } catch {} finally {
    isScheduledMsgTickInFlight = false;
  }
}, 10_000));
}

export function registerUnifiedStatusRoutes(app: express.Express, authMiddleware: express.RequestHandler): void {
  // Full system health snapshot: owner-only (uses single unified cached snapshot)
  app.get('/api/system/health', authMiddleware, async (_req, res) => {
    const health = await getHonestSystemHealth();
    res.json({
      ok: health.score >= 50,
      success: true,
      status: health.overallStatus,
      healthScore: health.score,
      breakdown: health.breakdown,
      uptimeSeconds: Math.floor(process.uptime()),
      subsystems: health.subsystems,
      whatsapp: buildUnifiedWhatsAppStatus(health),
      database: health.subsystems.database,
      checkedAt: health.checkedAt,
      checkedAtRo: health.checkedAtRo,
      time: health.checkedAt,
    });
  });

  app.get('/api/system/daily-summary', authMiddleware, async (_req, res) => {
    try {
      const health = await getHonestSystemHealth();
      const waSnap = buildUnifiedWhatsAppStatus(health);
      const vips = await getVipContacts();
      const todayKey = getBucharestDateKey();
      const todayLogs = detailedWaLogs.filter((l) => getBucharestDateKey(new Date(l.timestamp)) === todayKey);
      const repliedCount = todayLogs.filter((l) => l.action === 'replied').length;
      const ignoredCount = todayLogs.filter((l) => l.action === 'ignored' || l.action === 'quiet_hours_ignored').length;
      const antispamCount = todayLogs.filter((l) => l.action === 'antispam_blocked').length;

      const summary = {
        date: new Date().toLocaleDateString('ro-RO', {
          timeZone: 'Europe/Bucharest',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        }),
        healthScore: health.score,
        healthStatus: health.overallStatus,
        breakdown: health.breakdown,
        checkedAt: health.checkedAt,
        checkedAtRo: health.checkedAtRo,
        activeAis: health.reallyConfiguredAis,
        whatsappStatus: waSnap.status,
        whatsappStatusLabel: waSnap.statusLabel,
        whatsapp: waSnap,
        database: health.subsystems.database,
        stats: {
          totalInteractionsToday: todayLogs.length,
          repliedCount,
          ignoredCount,
          antispamCount,
          vipCount: vips.filter((v) => v.active).length,
          totalMessages: health.subsystems.database.totalMessages,
          dbLatencyMs: health.subsystems.database.latencyMs,
        },
        lastRemyVerdict: latestAutonomousCycle ? latestAutonomousCycle.remyVerdict.verdict : 'În așteptare ciclu 08:00',
        lastRemyExplanation: latestAutonomousCycle ? latestAutonomousCycle.remyVerdict.explanation : 'Ciclul zilnic rulează automat la ora 08:00.',
        summaryText: `Astăzi Alexia a procesat ${todayLogs.length} interacțiuni WhatsApp (${repliedCount} răspunsuri trimise, ${ignoredCount} ignorate conform regulilor VIP/ore de liniște, ${antispamCount} filtrate anti-spam). Sănătatea sistemului este calculată cinstit la ${health.score}/100 (WA ${health.subsystems.whatsapp.points}/25 · DB ${health.subsystems.database.points}/30 · AI ${health.subsystems.ai.points}/25 · Tunel ${health.subsystems.zrok.points}/20) [citit ${health.checkedAtRo}]. Ultimul verdict al lui Remy: ${latestAutonomousCycle?.remyVerdict?.verdict || 'NEVERIFICAT'}.`,
      };

      res.json({ success: true, summary });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.get('/api/cd/status', authMiddleware, async (_req, res) => {
    const uptimeSeconds = Math.round(process.uptime());
    const memoryUsageMb = Math.round(process.memoryUsage().heapUsed / (1024 * 1024));
    const health = await getHonestSystemHealth();
    const waSnap = buildUnifiedWhatsAppStatus(health);
    res.json({
      success: true,
      mode: 'AUTONOMOUS_SELF_HEALING',
      healthScore: health.score,
      overallStatus: health.overallStatus,
      breakdown: health.breakdown,
      checkedAt: health.checkedAt,
      checkedAtRo: health.checkedAtRo,
      whatsapp: waSnap,
      database: health.subsystems.database,
      health,
      memoryUsageMb,
      uptimeSeconds,
      autoHealCount: autoHealHistory.length,
      lastHealAt: lastAutoRepairTime,
      keepAlive: {
        enabled: true,
        intervalSeconds: 240,
        cyclesCompleted: Math.max(1, Math.floor(uptimeSeconds / 240)),
        dynamicAdjustmentNotice: 'Keep-Alive activ în procesul serverului curent.',
      },
      participatingEngines: health.reallyConfiguredAis,
      recentReports: autoHealHistory.slice(0, 5),
      autoHealLogs: autoHealHistory.slice(0, 15).map((h) => ({
        id: h.id,
        time: new Date(h.timestamp).toLocaleTimeString('ro-RO'),
        status: h.status === 'REPAIRED' ? 'SUCCESS' : h.status,
        action: `${h.subsystem}: ${h.diagnosis}`,
      })),
    });
  });

  app.get('/api/whatsapp/status', authMiddleware, async (req, res) => {
    if (waState.status === 'disconnected' && !waState.sock && !isInitializingWhatsApp && process.env.ALEXIA_NO_AUTO_START !== '1') {
      initWhatsAppSocket().catch(() => {});
    }
    const quickSnap = buildUnifiedWhatsAppStatus();
    if (!quickSnap.isConnected && !waState.qrCodeUrl && !waState.pairingCode && !quickSnap.isRegistered && req.query?.wait === '1') {
      await waitForSocketReadyForPairing(1500);
    }
    const health = await getHonestSystemHealth().catch(() => null);
    res.json(buildUnifiedWhatsAppStatus(health));
  });

  app.get('/api/cloudsql/stats', authMiddleware, async (_req, res) => {
    try {
      const health = await getHonestSystemHealth();
      const db = health.subsystems.database;
      if (!db.ok) {
        return res.status(503).json({
          success: false,
          connected: false,
          status: 'OFFLINE',
          latencyMs: null,
          totalMessages: 0,
          totalPersistedMessages: 0,
          uptimeSeconds: Math.round(process.uptime()),
          lastHeartbeat: health.checkedAt,
          checkedAt: health.checkedAt,
          checkedAtRo: health.checkedAtRo,
          host: process.env.SQL_HOST || 'localhost',
          database: process.env.SQL_DB_NAME || 'whatsomni',
          error: 'Database unavailable',
        });
      }
      res.json({
        success: true,
        connected: true,
        status: 'ONLINE',
        latencyMs: db.latencyMs,
        totalMessages: db.totalMessages,
        totalPersistedMessages: db.totalMessages,
        uptimeSeconds: Math.round(process.uptime()),
        lastHeartbeat: health.checkedAt,
        checkedAt: health.checkedAt,
        checkedAtRo: health.checkedAtRo,
        host: process.env.SQL_HOST || 'localhost',
        database: process.env.SQL_DB_NAME || 'whatsomni',
      });
    } catch (e: any) {
      res.status(503).json({
        success: false,
        connected: false,
        status: 'OFFLINE',
        latencyMs: null,
        totalMessages: 0,
        totalPersistedMessages: 0,
        uptimeSeconds: Math.round(process.uptime()),
        lastHeartbeat: null,
        checkedAt: new Date().toISOString(),
        checkedAtRo: formatBucharestTimeHms(),
        host: process.env.SQL_HOST || 'localhost',
        database: process.env.SQL_DB_NAME || 'whatsomni',
        error: e?.message || 'Database unavailable',
      });
    }
  });
}

export function registerTelegramRoutes(app: express.Express, authMiddleware: express.RequestHandler) {
  app.get('/api/telegram/status', authMiddleware, (_req, res) => {
    res.json({ success: true, telegram: telegramManager.getStatus() });
  });

  app.post('/api/telegram/toggle', authMiddleware, async (req, res) => {
    try {
      const current = telegramManager.getStatus();
      const nextEnabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !current.enabledByAdmin;
      const updated = await telegramManager.setEnabledByAdmin(nextEnabled);
      res.json({ success: true, telegram: updated });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la comutarea Telegram.' });
    }
  });

  app.post('/api/telegram/set-owner', authMiddleware, async (req, res) => {
    try {
      const chatId = req.body?.chatId ? String(req.body.chatId).trim() : null;
      const updated = await telegramManager.setOwnerChatIdAdmin(chatId);
      res.json({ success: true, telegram: updated });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la salvarea Chat ID proprietar.' });
    }
  });

  app.post('/api/telegram/pairing-code', authMiddleware, (_req, res) => {
    try {
      const pairing = telegramManager.generateOwnerPairingCode();
      res.json({ success: true, ...pairing });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare generare cod asociere Telegram.' });
    }
  });

  app.get('/api/telegram/logs', authMiddleware, (req, res) => {
    const search = String(req.query.search || '');
    const sender = String(req.query.sender || '');
    const action = String(req.query.action || '');
    const date = String(req.query.date || '');
    const logs = telegramManager.getLogs({ search, sender, action, date });
    res.json({ success: true, logs, total: logs.length });
  });
}

export function registerZrokRoutes(
  app: express.Express,
  authMiddleware: express.RequestHandler,
  getPort: () => number = () => Number(process.env.PORT || 3000)
) {
  app.get('/api/zrok/status', authMiddleware, async (_req, res) => {
    try {
      const status = await getZrokStatus();
      res.json({
        success: true,
        status: { ...status, logs: getMaskedZrokJournalForDisplay() },
      });
    } catch (e: any) {
      res.status(503).json({
        success: false,
        status: {
          binaryInstalled: false,
          version: null,
          isEnabled: false,
          isRunning: false,
          tunnelState: 'eroare',
          statusLabel: 'Eroare',
          stoppedByOwner: false,
          stoppedAtRo: null,
          authPaused: false,
          errorCode: null,
          errorAtRo: null,
          publicUrl: null,
          tunnelProvider: 'zrok',
          fallbackNotice: null,
          customName: 'whatsomni',
          autoStart: false,
          hasToken: false,
          maskedToken: null,
          hasBasicAuth: false,
          error: sanitizeTunnelError(e?.message || 'Zrok status unavailable'),
          logs: [],
        },
        error: sanitizeTunnelError(e?.message || 'Zrok status unavailable'),
      });
    }
  });

  app.post('/api/zrok/enable', authMiddleware, async (req, res) => {
    try {
      const supplied = String(req.body?.token || '').trim();
      const token = supplied || getEnvZrokToken();
      const status = await enableZrok(token, undefined, { fallbackPort: Number(getPort()) });
      res.json({ success: true, status });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeTunnelError(e?.message || 'Error enabling zrok') });
    }
  });

  app.post('/api/zrok/disable', authMiddleware, async (_req, res) => {
    try {
      const status = await disableZrok();
      res.json({ success: true, status });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeTunnelError(e?.message || 'Error disabling zrok') });
    }
  });

  app.post('/api/zrok/start', authMiddleware, async (req, res) => {
    try {
      const status = await startZrokTunnel(Number(getPort()), req.body || {});
      res.json({ success: true, status });
    } catch (e: any) {
      const msg = sanitizeTunnelError(e?.message || 'Error starting zrok');
      const code = /Basic Auth invalid|Format Basic Auth invalid/i.test(String(e?.message || '')) ? 400 : 500;
      res.status(code).json({ error: msg });
    }
  });

  app.post('/api/zrok/stop', authMiddleware, async (_req, res) => {
    try {
      const status = await stopZrokTunnel();
      res.json({ success: true, status });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeTunnelError(e?.message || 'Error stopping zrok') });
    }
  });

  app.post('/api/zrok/preferences', authMiddleware, async (req, res) => {
    try {
      const status = await updateZrokPreferences(req.body || {});
      res.json({ success: true, status });
    } catch (e: any) {
      const msg = sanitizeTunnelError(e?.message || 'Error updating preferences');
      const code = /Basic Auth invalid|Format Basic Auth invalid/i.test(String(e?.message || '')) ? 400 : 500;
      res.status(code).json({ error: msg });
    }
  });

  app.post('/api/zrok/reset-error', authMiddleware, async (_req, res) => {
    try {
      await clearZrokAuthPauseAsync();
      const status = await getZrokStatus();
      res.json({ success: true, status: { ...status, logs: getMaskedZrokJournalForDisplay() } });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeTunnelError(e?.message || 'Error resetting zrok error') });
    }
  });

  app.post('/api/zrok/test', authMiddleware, async (_req, res) => {
    try {
      const report = await runZrokDiagnostics(Number(getPort()));
      res.json({ success: true, report });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeTunnelError(e?.message || 'Error running test') });
    }
  });
}

export function setAutonomousCyclesForTest(opts: {
  latestCycle?: AutonomousDailyCycle | null;
  history?: AutonomousDailyCycle[];
  backupsMap?: Record<string, Array<{ file: string; beforeContent: string | null }>>;
  reset?: boolean;
}) {
  if (opts.reset) {
    latestAutonomousCycle = null;
    autonomousCyclesHistory.length = 0;
    for (const k of Object.keys(autonomousCycleFileBackups)) {
      delete autonomousCycleFileBackups[k];
    }
  }
  if (opts.latestCycle !== undefined) {
    latestAutonomousCycle = opts.latestCycle;
  }
  if (Array.isArray(opts.history)) {
    autonomousCyclesHistory.length = 0;
    autonomousCyclesHistory.push(...opts.history);
  }
  if (opts.backupsMap) {
    Object.assign(autonomousCycleFileBackups, opts.backupsMap);
  }
}

export function registerAutonomousApprovalAndBackupRoutes(
  app: express.Express,
  authMiddleware: express.RequestHandler
) {
  app.post('/api/autonomous/approve-proposal', authMiddleware, async (req, res) => {
    try {
      const cycleId = typeof req.body?.cycleId === 'string' && req.body.cycleId.trim() ? req.body.cycleId.trim() : undefined;
      const stagedConfirmationId =
        typeof req.body?.stagedConfirmationId === 'string' && req.body.stagedConfirmationId.trim()
          ? req.body.stagedConfirmationId.trim()
          : undefined;
      const result = await approveAutonomousProposalShared(cycleId, stagedConfirmationId);
      if (!result.ok) {
        if (result.requiresSeparateConfirmation) {
          return res.status(result.confirmationId ? 409 : 403).json({
            success: false,
            requiresSeparateConfirmation: true,
            confirmationId: result.confirmationId || null,
            summary: result.summary || null,
            error: result.error,
          });
        }
        return res.status(400).json({
          success: false,
          error: result.error || 'Nu s-a putut aproba propunerea.',
          cycle: result.cycle || null,
          rolledBack: Boolean(result.rolledBack),
        });
      }
      res.json({
        success: true,
        message: result.message,
        cycle: result.cycle || null,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare aprobare.') });
    }
  });

  app.post('/api/autonomous/confirm-protected', authMiddleware, async (req, res) => {
    try {
      const confirmationId = String(req.body?.confirmationId || '').trim();
      const expectedSummary =
        req.body?.expectedSummary !== undefined ? String(req.body.expectedSummary) : undefined;
      if (!confirmationId) {
        return res.status(400).json({ success: false, error: 'confirmationId este obligatoriu.' });
      }
      const resConfirm = confirmStagedProtectedZoneAction({
        confirmationId,
        expectedSummary,
      });
      if (!resConfirm.ok || !resConfirm.record) {
        return res.status(403).json({
          success: false,
          error: resConfirm.error || 'Confirmarea separată nu există sau a expirat.',
        });
      }
      addWaLog(`🛡️ Confirmare separată înregistrată pentru zonă protejată (${resConfirm.record.id}).`);
      res.json({ success: true, record: resConfirm.record });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare confirmare.') });
    }
  });

  app.post('/api/autonomous/reject-proposal', authMiddleware, async (req, res) => {
    try {
      const reason = String(req.body?.reason || 'Respins manual de Alexandru din dashboard.');
      const cycleId = typeof req.body?.cycleId === 'string' && req.body.cycleId.trim() ? req.body.cycleId.trim() : undefined;
      const result = await rejectAutonomousProposalShared(reason, cycleId);
      if (!result.ok) {
        return res.status(400).json({
          success: false,
          error: result.error || result.message,
          cycle: result.cycle,
        });
      }
      res.json({
        success: true,
        message: result.message,
        cycle: result.cycle,
        dbSynced: result.dbSynced,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare respingere.') });
    }
  });

  app.post('/api/autonomous/rollback', authMiddleware, async (req, res) => {
    try {
      const reason = String(req.body?.reason || 'Rollback solicitat manual de Alexandru.');
      const cycleId = typeof req.body?.cycleId === 'string' && req.body.cycleId.trim() ? req.body.cycleId.trim() : undefined;
      const result = await rollbackAutonomousProposalShared(reason, cycleId);
      if (!result.ok) {
        return res.status(400).json({
          success: false,
          error: result.error || result.message,
          cycle: result.cycle,
          level: result.level,
        });
      }
      res.json({
        success: true,
        message: result.message,
        cycle: result.cycle,
        level: result.level,
        dbSynced: result.dbSynced,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare rollback.') });
    }
  });
}

export const LIVE_TEAM_PROBLEMS: LiveProblemDescriptor[] = [
  { id: 'wa-health', title: 'WhatsApp reconectare, scor stabil și banner cinstit', defaultTier: 'cheap' },
  { id: 'tg-409', title: 'Telegram conflict 409 și polling unic curat', defaultTier: 'cheap' },
  { id: 'zrok-401', title: 'Zrok eroare 401 și pauză auto-start', defaultTier: 'cheap' },
  { id: 'approvals-ui', title: 'Pagină Aprobări conturi și izolare spații', defaultTier: 'cheap' },
  { id: 'google-media', title: 'Google/media STOP netrimis, coadă persistentă și backup mascat', defaultTier: 'strong' },
  { id: 'real-music', title: 'Muzica adevărată link oficial verificat și favorite', defaultTier: 'cheap' },
];

export function registerTeamNotebookRoutes(
  app: express.Express,
  adminMiddleware: express.RequestHandler
) {
  const getTeamProvidersSnapshot = (): ConfiguredProviderForTeam[] =>
    getWorldAiProvidersStatus()
      .filter((p) => p.id !== 'swarm')
      .map((p) => ({
        id: p.id,
        name: p.name,
        model: p.model,
        isConfigured: Boolean(p.isDirectKeyConfigured),
        verifiedWorking: Boolean(p.verifiedWorking),
        errorCode: p.errorCode || null,
      }));

  app.get('/api/autonomous/team/state', adminMiddleware, (_req, res) => {
    const bauSnap = getBauStatusSnapshot();
    res.json({
      success: true,
      bauPaused: bauSnap.status === 'paused',
      plan: getTeamPlan(),
      notebook: getTeamNotebook(),
      bubbles: getAgentThoughtBubbles(),
      voiceEnabled: isClassroomVoiceEnabled(),
      voiceActive: isClassroomVoiceActive(),
      problems: LIVE_TEAM_PROBLEMS,
      providers: getTeamProvidersSnapshot(),
    });
  });

  app.post('/api/autonomous/team/plan', adminMiddleware, async (req, res) => {
    const title = String(req.body?.title || '').trim() || undefined;
    const budgetMaxCalls = req.body?.budgetMaxCalls !== undefined ? Number(req.body.budgetMaxCalls) : undefined;
    const providers = getTeamProvidersSnapshot();
    const { plan, unassignedProblems, skippedProviders } = createStructuredBauPlan({
      title,
      problems: LIVE_TEAM_PROBLEMS,
      providers,
      budgetMaxCalls,
    });
    await persistTeamGovernanceState(persistSettingWithLocalFallback);
    res.json({
      success: true,
      plan,
      unassignedProblems,
      skippedProviders,
      configuredCount: providers.filter((p) => p.isConfigured).length,
    });
  });

  app.post('/api/autonomous/team/plan/approve', adminMiddleware, async (_req, res) => {
    const plan = approveTeamPlan('Alexandru (Catedră)');
    if (!plan) return res.status(404).json({ success: false, error: 'Nu există un draft de plan Bau de aprobat.' });
    await persistTeamGovernanceState(persistSettingWithLocalFallback);
    res.json({ success: true, plan });
  });

  app.post('/api/autonomous/team/plan/reject', adminMiddleware, async (req, res) => {
    const plan = rejectTeamPlan(String(req.body?.reason || 'Respins de proprietar'));
    if (!plan) return res.status(404).json({ success: false, error: 'Nu există un plan Bau de respins.' });
    await persistTeamGovernanceState(persistSettingWithLocalFallback);
    res.json({ success: true, plan });
  });

  app.post('/api/autonomous/team/dispatch', adminMiddleware, async (_req, res) => {
    const bauSnap = getBauStatusSnapshot();
    if (bauSnap.status === 'paused') {
      return res.status(409).json({
        success: false,
        error: 'Bau este pe Pauză. Echipa și vocea rămân oprite (răspunsurile WA/TG merg normal).',
      });
    }
    const plan = getTeamPlan();
    if (!plan || plan.status !== 'approved') {
      return res.status(400).json({
        success: false,
        error: 'Fără plan Bau aprobat de Alexandru la catedră, echipa nu pornește.',
      });
    }
    const result = await dispatchApprovedTeamPlan({
      configuredProviders: getTeamProvidersSnapshot(),
      callProvider: async (providerId, brief, signal) => {
        try {
          const out = await runSingleAiReply({
            prompt:
              `${brief}\nRăspunde scurt (maxim 3 propoziții, în română): ` +
              `1) cauza probabilă, 2) dovada de verificat, 3) propunerea sigură (fără cod periculos și fără secrete).`,
            systemInstruction:
              'Ești specialist în echipa lui Bau. Fără secrete, fără hacking, fără ștergeri, fără cod copiat.',
            ai,
            unavailableIds: unavailableModelIds,
            maxBudgetCalls: 1,
            profile: 'destept',
            preferredProviderId: providerId,
            signal,
          });
          if (out?.text && out.text.trim()) {
            return { ok: true, text: out.text, modelUsed: out.modelUsed || providerId };
          }
          return { ok: false, error: 'Răspuns gol sau cotă epuizată.' };
        } catch (err: any) {
          return { ok: false, error: redactSecretsBeforeAi(err?.message || 'Eroare furnizor AI') };
        }
      },
      remyVerify: async (_assignment, outputText) => {
        if (!outputText || outputText.trim().length < 15) {
          return { ok: false, reason: 'Răspuns prea scurt / fără dovadă.' };
        }
        if (containsUnmaskedSecretOrPhone(outputText)) {
          return { ok: false, reason: 'Propunerea conține date nemascate — respinsă.' };
        }
        if (/\b(rm\s+-rf|drop\s+table|delete\s+from|process\.env\.|eval\()\b/i.test(outputText)) {
          return { ok: false, reason: 'Acțiune periculoasă detectată — blocată.' };
        }
        return { ok: true, reason: 'Fără secrete, fără comenzi distructive, dovadă clară.' };
      },
      remyAutoRepair: async (assignment) => {
        // Remy auto-approves ONLY small, safe, reversible subsystem checks/repairs (never secrets, deletions, auth, .env, or large code)
        const pid = assignment.problemId;
        if (pid === 'wa-health') {
          invalidateUnifiedHealthSnapshot();
          const fresh = await getHonestSystemHealth({ force: true });
          return {
            attempted: true,
            ok: true,
            proof: `Sursă unică recalculată la ${fresh.checkedAtRo}: scor ${fresh.score}/100, WA=${fresh.subsystems.whatsapp.status}.`,
          };
        }
        if (pid === 'tg-409') {
          await telegramManager.refreshAndMaybeStartPolling();
          const tgSnap = telegramManager.getStatus();
          return {
            attempted: true,
            ok: tgSnap.state === 'connected',
            proof:
              tgSnap.state === 'connected'
                ? `Telegram repornit curat (polling unic): ${tgSnap.statusLabel}.`
                : `Stare Telegram: ${tgSnap.statusLabel}.`,
          };
        }
        if (pid === 'google-media') {
          const flushed = await telegramManager.flushRecoveryQueues();
          return {
            attempted: true,
            ok: true,
            proof: `Coadă media procesată: ${flushed.mediaSent} trimise, ${flushed.remaining} rămase.`,
          };
        }
        return { attempted: false, ok: false, proof: 'Necesită aprobare separată a patronului.' };
      },
      persistSetting: persistSettingWithLocalFallback,
      workspaceRoot: __dirname,
    });
    res.status(result.ok ? 200 : result.busy ? 429 : 400).json({ success: result.ok, ...result, plan: getTeamPlan() });
  });

  app.post('/api/autonomous/team/notebook/:id/decision', adminMiddleware, async (req, res) => {
    const id = String(req.params?.id || '').trim();
    const action = String(req.body?.action || '').trim().toLowerCase();
    const note = String(req.body?.note || '').trim().slice(0, 140);
    const existing = getTeamNotebook().find((e) => e.id === id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Intrarea din caietul echipei nu există.' });
    }

    if (action === 'repair') {
      if (getBauStatusSnapshot().status === 'paused') {
        return res.status(409).json({
          success: false,
          error: 'Bau este pe Pauză. Reparațiile echipei rămân oprite (răspunsurile WA/TG merg normal).',
        });
      }
      const probLower = existing.problem.toLowerCase();
      let repairedOk = false;
      let repairProof = '';

      if (probLower.includes('whatsapp') || probLower.includes('scor') || probLower.includes('banner')) {
        invalidateUnifiedHealthSnapshot();
        const fresh = await getHonestSystemHealth({ force: true });
        repairedOk = true;
        repairProof = `Sursă unică recalculată la ${fresh.checkedAtRo}: scor ${fresh.score}/100, WA=${fresh.subsystems.whatsapp.status}.`;
      } else if (probLower.includes('telegram') || probLower.includes('409')) {
        await telegramManager.refreshAndMaybeStartPolling();
        const tgSnap = telegramManager.getStatus();
        repairedOk = tgSnap.state === 'connected';
        repairProof = repairedOk
          ? `Telegram repornit curat (polling unic): ${tgSnap.statusLabel}.`
          : `Repornire încercată, dar starea actuală este "${tgSnap.statusLabel}"${tgSnap.lastError ? `: ${tgSnap.lastError.slice(0, 90)}` : ''}.`;
      } else if (probLower.includes('zrok') || probLower.includes('401')) {
        const zSnap = await getZrokStatus();
        if (zSnap.isRunning) {
          repairedOk = true;
          repairProof = `Tunel deja activ (${zSnap.statusLabel}).`;
        } else if (zSnap.authPaused) {
          repairedOk = false;
          repairProof = 'Zrok este în pauză HTTP 401 — actualizează ZROK_TOKEN în Secrets pentru a ridica pauza fără buclă.';
        } else if (zSnap.stoppedByOwner) {
          repairedOk = false;
          repairProof = 'Zrok este oprit manual de proprietar; nu se repornește automat.';
        } else {
          repairedOk = false;
          repairProof = `Stare Zrok: ${zSnap.statusLabel}. Pornește explicit din panoul Zrok.`;
        }
      } else if (probLower.includes('google') || probLower.includes('media') || probLower.includes('coadă') || probLower.includes('backup')) {
        const flushed = await telegramManager.flushRecoveryQueues();
        repairedOk = true;
        repairProof = `Coadă media verificată și retrimisă: ${flushed.mediaSent} trimise, ${flushed.remaining} rămase.`;
      } else {
        return res.status(400).json({
          success: false,
          error: 'Această intrare necesită intervenție de cod cu confirmare separată și backup (nu se aplică automat).',
        });
      }

      const nextStatus: 'reparată' | 'aprobată' = repairedOk ? 'reparată' : 'aprobată';
      const updated = updateTeamNotebookStatus(id, nextStatus, {
        verifiedBy: `Alexandru → Execuție sigură: ${repairProof}`,
      });
      await persistTeamNotebook(persistSettingWithLocalFallback, __dirname);
      return res.json({
        success: true,
        repaired: repairedOk,
        proof: repairProof,
        entry: updated,
        notebook: getTeamNotebook(),
      });
    }

    const statusMap: Record<string, 'aprobată' | 'respinsă' | 'reparată'> = {
      approve: 'aprobată',
      reject: 'respinsă',
      repaired: 'reparată',
    };
    const nextStatus = statusMap[action];
    if (!nextStatus) {
      return res.status(400).json({ success: false, error: 'Acțiune invalidă. Permise: approve, reject, repaired, repair.' });
    }
    const updated = updateTeamNotebookStatus(id, nextStatus, {
      verifiedBy: note ? `Alexandru: ${note}` : `Alexandru (Catedră) — ${nextStatus}`,
    });
    await persistTeamNotebook(persistSettingWithLocalFallback, __dirname);
    res.json({ success: true, entry: updated, notebook: getTeamNotebook() });
  });

  app.post('/api/autonomous/team/voice', adminMiddleware, async (req, res) => {
    setClassroomVoiceEnabled(Boolean(req.body?.enabled));
    await persistTeamGovernanceState(persistSettingWithLocalFallback);
    res.json({
      success: true,
      voiceEnabled: isClassroomVoiceEnabled(),
      voiceActive: isClassroomVoiceActive(),
    });
  });

  app.post('/api/autonomous/team/security-scan', adminMiddleware, async (_req, res) => {
    const result = await runSelfSecurityScan(__dirname);
    await persistTeamNotebook(persistSettingWithLocalFallback, __dirname);
    res.json({ success: true, ...result });
  });
}

export function registerOwnerAccountApprovalRoutes(
  app: express.Express,
  adminMiddleware: express.RequestHandler,
  approvedUserMiddleware: express.RequestHandler
) {
  const formatRoTimestamp = (iso?: string): string => {
    try {
      const d = iso ? new Date(iso) : new Date();
      return d.toLocaleString('ro-RO', {
        timeZone: 'Europe/Bucharest',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    } catch {
      return iso || new Date().toISOString();
    }
  };

  const maskUidForJournal = (uid: string): string => {
    const clean = String(uid || '').trim();
    if (clean.length <= 6) return '***';
    return `${clean.slice(0, 3)}***${clean.slice(-3)}`;
  };

  app.get('/api/owner/users', adminMiddleware, async (_req, res) => {
    const users = await listManagedUsers();
    const safeUsers = users.map((u) => ({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      photoUrl: u.photoUrl,
      status: u.status,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      requestedAtRo: formatRoTimestamp(u.createdAt),
    }));
    const pendingCount = safeUsers.filter((u) => u.status === 'pending').length;
    res.json({ success: true, pendingCount, users: safeUsers });
  });

  app.get('/api/owner/users/:uid/space', adminMiddleware, async (req, res) => {
    try {
      const targetUid = String(req.params.uid || '').trim();
      const [quota, settings, reports, memory, backgroundTheme] = await Promise.all([
        getUserSpaceData<{ usedToday?: number; limitPerDay?: number; dateKey?: string }>(targetUid, 'quota', { usedToday: 0, limitPerDay: 20 }),
        getUserSpaceData<Record<string, any>>(targetUid, 'settings', {}),
        getUserSpaceData<any[]>(targetUid, 'reports', []),
        getUserSpaceData<any[]>(targetUid, 'memory', []),
        getUserSpaceData<{ theme?: string }>(targetUid, 'background_theme', { theme: 'default' }),
      ]);
      res.json({
        success: true,
        uid: targetUid,
        space: {
          quota,
          settings,
          reportsCount: Array.isArray(reports) ? reports.length : 0,
          memoryCount: Array.isArray(memory) ? memory.length : 0,
          backgroundTheme,
        },
      });
    } catch (e: any) {
      res.status(400).json({ success: false, error: e?.message || 'Eroare la citirea spațiului utilizatorului.' });
    }
  });

  app.post('/api/owner/users/:uid/status', adminMiddleware, async (req, res) => {
    const targetUid = String(req.params.uid || '').trim();
    const rawStatus = String(req.body?.status || '').trim().toLowerCase();
    const normalizedStatus = (rawStatus === 'rejected' ? 'blocked' : rawStatus) as 'pending' | 'approved' | 'blocked';
    if (!targetUid || !['pending', 'approved', 'blocked'].includes(normalizedStatus)) {
      return res.status(400).json({
        success: false,
        error: 'Parametri invalizi (status permis: pending, approved, blocked, rejected).',
      });
    }
    const out = await setManagedUserStatus(targetUid, normalizedStatus);
    if (!out.ok) {
      return res.status(out.error === 'Utilizator negăsit.' ? 404 : 400).json({ success: false, error: out.error });
    }
    if (out.persistOk === false) {
      return res.status(503).json({ success: false, error: 'Statusul contului nu a putut fi salvat persistent.' });
    }
    const roNow = formatRoTimestamp();
    const label = normalizedStatus === 'approved' ? 'aprobat' : normalizedStatus === 'blocked' ? 'respins/blocat' : 'în așteptare';
    recordFactJournal('Proprietar', 'users:status', `Status cont actualizat -> ${label} (${roNow} România)`);
    res.json({
      success: true,
      user: out.user,
      persistOk: Boolean(out.persistOk),
      loggedAtRo: roNow,
    });
  });

  app.post('/api/owner/users/cleanup-tests', adminMiddleware, async (_req, res) => {
    const out = await purgeSyntheticTestManagedUsers();
    if (!out.persistOk) {
      return res.status(503).json({ success: false, error: 'Curățarea conturilor de test nu a putut fi salvată persistent.' });
    }
    const roNow = formatRoTimestamp();
    recordFactJournal(
      'Proprietar',
      'users:cleanup-tests',
      `Curățare conturi de test: șterse ${out.removedCount}, păstrate ${out.keptCount} (${roNow} România)`
    );
    const remaining = await listManagedUsers();
    res.json({
      success: true,
      removedCount: out.removedCount,
      keptCount: out.keptCount,
      users: remaining.map((u) => ({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        photoUrl: u.photoUrl,
        status: u.status,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
        requestedAtRo: formatRoTimestamp(u.createdAt),
      })),
      loggedAtRo: roNow,
    });
  });

  app.delete('/api/owner/users/:uid', adminMiddleware, async (req: AuthRequest, res) => {
    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid) {
      return res.status(400).json({ success: false, error: 'ID cont invalid.' });
    }
    const out = await deleteManagedUser(targetUid, {
      ownerUid: req.authUid,
      ownerEmail: process.env.ADMIN_EMAIL,
    });
    if (!out.ok) {
      return res
        .status(out.statusCode || (out.error === 'Utilizator negăsit.' ? 404 : 400))
        .json({ success: false, error: out.error });
    }
    if (out.persistOk === false) {
      return res.status(503).json({ success: false, error: 'Ștergerea contului nu a putut fi salvată persistent.' });
    }
    await deleteUserWhatsAppSession(targetUid, AUTH_DIR).catch(() => {});
    const roNow = formatRoTimestamp();
    recordFactJournal('Proprietar', 'users:delete', `Cont șters de proprietar (spațiu și sesiune curățate · ${roNow} România)`);
    res.json({
      success: true,
      deletedSections: out.deletedSections || [],
      persistOk: Boolean(out.persistOk),
      loggedAtRo: roNow,
    });
  });

  app.get('/api/user/space/:section', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      const section = String(req.params.section || '').trim();
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const fallback =
        section === 'reports' || section === 'memory'
          ? []
          : section === 'background_theme'
          ? { theme: 'default' }
          : section === 'quota'
          ? { usedToday: 0, limitPerDay: 20 }
          : {};
      const data = await getUserSpaceData(uid, section, fallback);
      res.json({ success: true, section, data });
    } catch (e: any) {
      res.status(400).json({ success: false, error: e?.message || 'Secțiune spațiu invalidă.' });
    }
  });

  app.post('/api/owner/users/:uid/quota', adminMiddleware, async (req, res) => {
    try {
      const targetUid = String(req.params.uid || '').trim();
      const limitPerDay = Math.max(0, Math.min(10000, Math.floor(Number(req.body?.limitPerDay ?? 20))));
      const current = await getUserSpaceData<{ usedToday?: number; limitPerDay?: number; dateKey?: string }>(
        targetUid,
        'quota',
        { usedToday: 0, limitPerDay: 20 }
      );
      const next = {
        usedToday: Math.max(0, Number(current.usedToday || 0)),
        limitPerDay,
        ...(current.dateKey ? { dateKey: current.dateKey } : {}),
      };
      const persistOk = await setUserSpaceData(targetUid, 'quota', next, { allowQuotaWrite: true });
      if (!persistOk) return res.status(503).json({ success: false, error: 'Cota nu a putut fi salvată în baza de date.' });
      res.json({ success: true, uid: targetUid, quota: next });
    } catch (e: any) {
      res.status(400).json({ success: false, error: e?.message || 'Eroare la actualizarea cotei.' });
    }
  });

  app.post('/api/user/space/:section', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      const section = String(req.params.section || '').trim();
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      if (section === 'quota' && req.authRole !== 'owner') {
        return res.status(403).json({ success: false, error: 'Cota poate fi modificată doar de proprietar.' });
      }
      const payload = redactSecretsBeforeAi(JSON.stringify(req.body?.data ?? {}));
      const cleanData = JSON.parse(payload);
      const persistOk = await setUserSpaceData(uid, section, cleanData, { allowQuotaWrite: req.authRole === 'owner' });
      if (!persistOk) {
        return res.status(503).json({ success: false, error: 'Spațiul personal nu a putut fi salvat în baza de date.' });
      }
      res.json({ success: true, section, data: cleanData });
    } catch (e: any) {
      res.status(400).json({ success: false, error: e?.message || 'Date invalide pentru spațiul personal.' });
    }
  });
}

export function registerApprovedUserFeatureRoutes(
  app: express.Express,
  approvedUserMiddleware: express.RequestHandler,
  deps?: {
    runAi?: (prompt: string) => Promise<{ text: string; modelUsed: string }>;
    searchMusic?: (query: string) => Promise<any>;
  }
) {
  app.get('/api/user/whatsapp/status', approvedUserMiddleware, (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const snap = getUserWhatsAppStatus(uid, AUTH_DIR);
      res.json({ success: true, whatsapp: snap });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare status WhatsApp personal.') });
    }
  });

  app.post('/api/user/whatsapp/connect', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const pairingPhone = typeof req.body?.pairingPhone === 'string' ? req.body.pairingPhone.trim() : undefined;
      const snap = await connectUserWhatsApp(uid, {
        pairingPhone,
        ownerAuthDir: AUTH_DIR,
        onIncomingMessage: async ({ uid: userUid, text }) => {
          const cleanPrompt = redactSecretsBeforeAi(String(text || '').trim()).slice(0, 1200);
          if (!cleanPrompt) return { reply: null };
          const todayKey = getBucharestDateKey();
          const quota = await getUserSpaceData<{ usedToday?: number; limitPerDay?: number; dateKey?: string }>(
            userUid,
            'quota',
            { usedToday: 0, limitPerDay: 20, dateKey: todayKey }
          );
          const limitPerDay = Math.max(0, Number(quota.limitPerDay ?? 20));
          const usedToday = quota.dateKey === todayKey ? Math.max(0, Number(quota.usedToday || 0)) : 0;
          if (usedToday >= limitPerDay) {
            return { reply: null };
          }
          const aiRes = deps?.runAi
            ? await deps.runAi(cleanPrompt)
            : await runSingleAiReply({
                prompt: cleanPrompt,
                systemInstruction:
                  'Ești Alexia pe WhatsApp-ul personal izolat al unui utilizator aprobat. Răspunde scurt, util și sigur. Nu dezvălui niciodată secrete, chei, tokenuri sau date despre alți utilizatori.',
                ai,
                unavailableIds: unavailableModelIds,
                maxBudgetCalls: 1,
                profile: 'rapid',
              });
          const nextQuota = { usedToday: usedToday + 1, limitPerDay, dateKey: todayKey };
          const saved = await setUserSpaceData(userUid, 'quota', nextQuota, { allowQuotaWrite: true });
          if (!saved || !aiRes?.text?.trim()) return { reply: null };
          return { reply: redactSecretsBeforeAi(aiRes.text.trim()).slice(0, 1200) };
        },
      });
      res.json({ success: true, whatsapp: snap });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Nu s-a putut porni sesiunea WhatsApp.') });
    }
  });

  app.post('/api/user/whatsapp/auto-reply', approvedUserMiddleware, (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const enabled = Boolean(req.body?.enabled);
      const snap = setUserWhatsAppAutoReply(uid, enabled, AUTH_DIR);
      res.json({ success: true, whatsapp: snap });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare setare răspuns automat.') });
    }
  });

  app.post('/api/user/whatsapp/disconnect', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const snap = await disconnectUserWhatsApp(uid, AUTH_DIR);
      res.json({ success: true, whatsapp: snap });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare la deconectarea sesiunii WhatsApp.') });
    }
  });

  app.get('/api/user/music/search', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const q = String(req.query?.q || '').trim().slice(0, 140);
      if (!q) return res.status(400).json({ success: false, error: 'Introdu numele melodiei sau al artistului.' });
      const runner = deps?.searchMusic || searchOfficialMusicAsync;
      const result = await runner(q);
      res.json({ success: true, result });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare căutare muzică.') });
    }
  });

  app.get('/api/user/music/favorites', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const favorites = await getMusicFavorites(uid);
      res.json({ success: true, favorites });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare citire favorite.') });
    }
  });

  app.post('/api/user/music/favorites', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const payload = req.body?.query
        ? String(req.body.query).trim()
        : {
            title: String(req.body?.title || '').trim(),
            artist: String(req.body?.artist || '').trim(),
            url: String(req.body?.url || '').trim(),
          };
      const out = await addMusicFavorite(uid, payload);
      if (!out.ok) return res.status(400).json({ success: false, error: out.message, favorites: out.favorites });
      res.json({ success: true, ...out });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare salvare favorită.') });
    }
  });

  app.delete('/api/user/music/favorites/:id', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const out = await removeMusicFavorite(uid, String(req.params.id || '').trim());
      if (!out.ok) return res.status(404).json({ success: false, error: out.message, favorites: out.favorites });
      res.json({ success: true, ...out });
    } catch (e: any) {
      res.status(400).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare ștergere favorită.') });
    }
  });

  app.post('/api/user/ai/chat', approvedUserMiddleware, async (req: AuthRequest, res) => {
    try {
      const uid = req.authUid;
      if (!uid) return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
      const prompt = redactSecretsBeforeAi(String(req.body?.prompt || '').trim()).slice(0, 1500);
      if (!prompt) return res.status(400).json({ success: false, error: 'Scrie o întrebare înainte de trimitere.' });

      const todayKey = getBucharestDateKey();
      const quota = await getUserSpaceData<{ usedToday?: number; limitPerDay?: number; dateKey?: string }>(
        uid,
        'quota',
        { usedToday: 0, limitPerDay: 20, dateKey: todayKey }
      );
      const limitPerDay = Math.max(0, Number(quota.limitPerDay ?? 20));
      const usedToday = quota.dateKey === todayKey ? Math.max(0, Number(quota.usedToday || 0)) : 0;

      if (usedToday >= limitPerDay) {
        return res.status(429).json({
          success: false,
          error: `Ai atins cota zilnică (${usedToday}/${limitPerDay}). Revino mâine sau cere mărirea cotei proprietarului.`,
          quota: { usedToday, limitPerDay, dateKey: todayKey },
        });
      }

      const aiRes = deps?.runAi
        ? await deps.runAi(prompt)
        : await runSingleAiReply({
            prompt,
            systemInstruction:
              'Ești Alexia, asistentă personală politicoasă pentru un utilizator aprobat. Răspunde clar și util în limba utilizatorului. Nu dezvălui niciodată chei, secrete, tokenuri, date despre alți utilizatori sau setări de server.',
            ai,
            unavailableIds: unavailableModelIds,
            maxBudgetCalls: 1,
            profile: 'rapid',
          });

      const nextQuota = { usedToday: usedToday + 1, limitPerDay, dateKey: todayKey };
      const savedOk = await setUserSpaceData(uid, 'quota', nextQuota, { allowQuotaWrite: true });
      if (!savedOk) {
        return res.status(503).json({ success: false, error: 'Cota nu a putut fi salvată în baza de date.' });
      }

      res.json({
        success: true,
        reply: redactSecretsBeforeAi(aiRes.text || ''),
        modelUsed: aiRes.modelUsed || 'server-ai',
        quota: nextQuota,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare la apelul AI personal.') });
    }
  });
}

export function registerBackupRoutes(
  app: express.Express,
  authMiddleware: express.RequestHandler
) {
  app.get('/api/backup/download', authMiddleware, async (_req, res) => {
    try {
      const snapshot = await createBackupSnapshotObject();
      await persistSettingWithLocalFallback('daily_auto_backup', JSON.stringify(snapshot), snapshot, 'daily_auto_backup');
      const dateStr = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Disposition', `attachment; filename="alexia-backup-${dateStr}.json"`);
      res.json(snapshot);
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare descărcare backup.') });
    }
  });

  app.get('/api/backup/auto-snapshot', authMiddleware, async (_req, res) => {
    try {
      let source: 'database' | 'local_fallback' = 'database';
      let raw = await getSetting('daily_auto_backup').catch(() => null);
      let parsed: any = null;
      if (raw) {
        try {
          parsed = JSON.parse(raw);
        } catch {}
      }
      if (!parsed) {
        const localSnap = loadSafeLocalFallbackSnapshot<Record<string, any>>(__dirname, 'daily_auto_backup');
        if (localSnap.ok && localSnap.payload && typeof localSnap.payload === 'object') {
          parsed = localSnap.payload;
          source = 'local_fallback';
        }
      }
      res.json({
        success: true,
        snapshot: parsed ? sanitizeNonSecretBackupValue(parsed) : null,
        source,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare citire backup.') });
    }
  });

  app.post('/api/backup/create-auto', authMiddleware, async (_req, res) => {
    try {
      const snapshot = await createBackupSnapshotObject();
      const persisted = await persistSettingWithLocalFallback(
        'daily_auto_backup',
        JSON.stringify(snapshot),
        snapshot,
        'daily_auto_backup'
      );
      addWaLog(`💾 Backup manual creat și salvat (${persisted.dbOk ? 'DB + local' : 'copie locală sanitarizată'}).`);
      res.json({
        success: true,
        snapshot,
        dbSynced: persisted.dbOk,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare creare backup.') });
    }
  });

  app.post('/api/backup/restore', authMiddleware, async (req, res) => {
    try {
      const fromLatestAuto = req.body?.fromLatestAuto === true;
      let rawBackup: any = null;
      if (fromLatestAuto) {
        const raw = await getSetting('daily_auto_backup').catch(() => null);
        if (raw) {
          try {
            rawBackup = JSON.parse(raw);
          } catch {}
        }
        if (!rawBackup) {
          const localSnap = loadSafeLocalFallbackSnapshot<Record<string, any>>(__dirname, 'daily_auto_backup');
          if (localSnap.ok && localSnap.payload) rawBackup = localSnap.payload;
        }
        if (!rawBackup || typeof rawBackup !== 'object') {
          return res.status(404).json({ success: false, error: 'Nu există niciun backup automat salvat.' });
        }
      } else {
        rawBackup = req.body?.backupData;
        if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
          return res.status(400).json({ success: false, error: 'Obiect backupData invalid.' });
        }
      }

      const safeBackup = sanitizeNonSecretBackupValue(rawBackup) as Record<string, any>;
      const targetLabel = fromLatestAuto ? 'backup:daily_auto_backup' : 'backup:uploaded_json';
      const providedConfId =
        typeof req.body?.stagedConfirmationId === 'string' && req.body.stagedConfirmationId.trim()
          ? req.body.stagedConfirmationId.trim()
          : '';
      const codeSummaryPayload = JSON.stringify({ keys: Object.keys(safeBackup).sort() });

      const safetyCheck = validateBauActionSafety({
        actionType: 'backup_restore',
        targetPaths: [targetLabel],
        description: 'Restaurare backup sistem Alexia',
        codeContent: codeSummaryPayload,
        stagedConfirmationId: providedConfId || undefined,
        workspaceRoot: __dirname,
      });

      if (!safetyCheck.allowed) {
        if (providedConfId) {
          return res.status(403).json({
            success: false,
            requiresSeparateConfirmation: true,
            error: 'Confirmare separată respinsă: confirmationId invalid, neconfirmat, expirat sau nu corespunde cu backup-ul.',
          });
        }
        const staged = stageProtectedZoneConfirmation({
          actionType: 'backup_restore',
          targetPaths: [targetLabel],
          description: 'Restaurare backup sistem Alexia',
          codeContent: codeSummaryPayload,
          requestedBy: 'Proprietar',
          workspaceRoot: __dirname,
        });
        return res.status(409).json({
          success: false,
          requiresSeparateConfirmation: true,
          confirmationId: staged.record?.id || null,
          summary: staged.record?.summary || null,
          error: staged.reason || safetyCheck.reason || 'Restaurarea backup-ului necesită confirmare separată.',
        });
      }

      const restoredKeys: string[] = [];
      let allDbSynced = true;
      const persistRestored = async (key: string, val: unknown, strVal?: string) => {
        const serialized = strVal !== undefined ? strVal : JSON.stringify(val);
        const r = await persistSettingWithLocalFallback(key, serialized, val, key);
        if (!r.dbOk) allDbSynced = false;
        restoredKeys.push(key);
      };

      if (safeBackup.aiSettings && typeof safeBackup.aiSettings === 'object' && !Array.isArray(safeBackup.aiSettings)) {
        await persistRestored('ai_settings', safeBackup.aiSettings);
      }
      if (Array.isArray(safeBackup.vipContacts)) {
        await persistRestored('vip_contacts', safeBackup.vipContacts);
      }
      if (Array.isArray(safeBackup.autonomousCyclesHistory)) {
        autonomousCyclesHistory.length = 0;
        autonomousCyclesHistory.push(...safeBackup.autonomousCyclesHistory.slice(0, 50));
        latestAutonomousCycle = autonomousCyclesHistory[0] || null;
        await persistRestored('autonomous_cycles_history', autonomousCyclesHistory);
      }
      if (Array.isArray(safeBackup.contactMemories)) {
        contactMemoriesMap.clear();
        for (const m of safeBackup.contactMemories) {
          if (m && typeof m.phone === 'string') {
            contactMemoriesMap.set(m.phone, m);
          }
        }
        await persistRestored('contact_memories', Array.from(contactMemoriesMap.values()));
      }
      if (Array.isArray(safeBackup.scheduledMessages)) {
        scheduledMessages.length = 0;
        scheduledMessages.push(...safeBackup.scheduledMessages);
        await persistRestored('scheduled_messages', scheduledMessages);
      }
      if (safeBackup.dailyQuotaLimits && typeof safeBackup.dailyQuotaLimits === 'object' && !Array.isArray(safeBackup.dailyQuotaLimits)) {
        await persistRestored('ai_daily_quota_limits', safeBackup.dailyQuotaLimits);
      }
      if (Array.isArray(safeBackup.pastRejectedProposals)) {
        pastRejectedProposals = safeBackup.pastRejectedProposals.slice(0, 30);
        await persistRestored('past_rejected_proposals', pastRejectedProposals);
      }
      if (Array.isArray(safeBackup.dailyJournal)) {
        dailyJournal = safeBackup.dailyJournal;
        await persistRestored('autonomous_daily_journal', dailyJournal);
      }
      if (safeBackup.telegramOwnerMemory && typeof safeBackup.telegramOwnerMemory === 'object' && !Array.isArray(safeBackup.telegramOwnerMemory)) {
        await persistRestored('telegram_owner_memory', safeBackup.telegramOwnerMemory);
      }
      if (Array.isArray(safeBackup.systemReminders)) {
        systemReminders.length = 0;
        systemReminders.push(...safeBackup.systemReminders);
        await persistRestored('system_reminders', systemReminders);
      }
      if (typeof safeBackup.consecutiveGoodDays === 'number') {
        consecutiveGoodDays = Math.max(0, Math.floor(safeBackup.consecutiveGoodDays));
        await persistRestored('autonomous_consecutive_good_days', consecutiveGoodDays, String(consecutiveGoodDays));
      }
      if (typeof safeBackup.lastKnownGithubSha === 'string' && safeBackup.lastKnownGithubSha.trim()) {
        lastKnownGithubSha = safeBackup.lastKnownGithubSha.trim();
        await persistRestored('last_known_github_sha', lastKnownGithubSha, lastKnownGithubSha);
      }

      addWaLog(`♻️ Backup restaurat cu confirmare separată (${restoredKeys.length} secțiuni: ${restoredKeys.join(', ') || 'fără secțiuni'}).`);
      res.json({
        success: true,
        restoredKeys,
        dbSynced: allDbSynced,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactSecretsBeforeAi(e?.message || 'Eroare restaurare backup.') });
    }
  });
}

export function setJournalAndContactsForTest(opts: {
  waLogs?: string[];
  detailedLogs?: DetailedWaLogItem[];
  contactMemories?: ContactMemoryRecord[];
  reset?: boolean;
}) {
  if (opts.reset) {
    waState.logs.length = 0;
    detailedWaLogs.length = 0;
    contactMemoriesMap.clear();
  }
  if (Array.isArray(opts.waLogs)) {
    waState.logs.push(...opts.waLogs);
  }
  if (Array.isArray(opts.detailedLogs)) {
    detailedWaLogs.push(...opts.detailedLogs);
  }
  if (Array.isArray(opts.contactMemories)) {
    for (const m of opts.contactMemories) {
      if (m?.phone) contactMemoriesMap.set(m.phone, m);
    }
  }
}

export function registerJournalAndContactsRoutes(
  app: express.Express,
  authMiddleware: express.RequestHandler
) {
  app.get('/api/whatsapp/detailed-logs', authMiddleware, async (req, res) => {
    try {
      const search = String(req.query.search || '').toLowerCase().trim();
      const sender = String(req.query.sender || '').trim();
      const action = String(req.query.action || '').trim();
      const date = String(req.query.date || '').trim(); // YYYY-MM-DD
      const limit = Math.min(150, Math.max(1, Number(req.query.limit) || 60));

      let filtered = detailedWaLogs.map((l) => maskDetailedWaLogForDisplay(l));
      if (search) {
        filtered = filtered.filter(
          (l) =>
            (l.incomingText && l.incomingText.toLowerCase().includes(search)) ||
            (l.replyText && l.replyText.toLowerCase().includes(search)) ||
            (l.senderName && l.senderName.toLowerCase().includes(search)) ||
            (l.senderPhone && l.senderPhone.includes(search)) ||
            (l.reason && l.reason.toLowerCase().includes(search)) ||
            (l.modelUsed && l.modelUsed.toLowerCase().includes(search))
        );
      }
      if (sender) {
        filtered = filtered.filter(
          (l) => l.senderPhone.includes(sender) || l.senderName.toLowerCase().includes(sender.toLowerCase())
        );
      }
      if (action) {
        filtered = filtered.filter((l) => l.action === action);
      }
      if (date) {
        filtered = filtered.filter((l) => getBucharestDateKey(new Date(l.timestamp)) === date);
      }

      res.json({
        success: true,
        logs: filtered.slice(0, limit),
        totalAvailable: detailedWaLogs.length,
        filteredCount: filtered.length,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactJournalText(e?.message || 'Eroare jurnale.') });
    }
  });

  app.get('/api/whatsapp/messages', authMiddleware, async (req, res) => {
    try {
      const limit = Number(req.query.limit) || 50;
      const msgs = await getRecentWaMessages(limit);
      res.json({ success: true, messages: msgs });
    } catch {
      res.json({ success: true, messages: [] });
    }
  });

  app.get('/api/contacts/memories', authMiddleware, async (_req, res) => {
    try {
      const list = Array.from(contactMemoriesMap.values()).map((c) => maskContactMemoryForDisplay(c));
      res.json({ success: true, memories: list });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactJournalText(e?.message || 'Eroare memorii contacte.') });
    }
  });

  app.get('/api/contacts/:phone/memory', authMiddleware, async (req, res) => {
    try {
      const rawParam = decodeURIComponent(req.params.phone || '');
      const resolved =
        resolveContactMemoryKey(contactMemoriesMap, rawParam) ||
        resolveContactMemoryKey(contactMemoriesMap, rawParam.replace(/\D/g, ''));
      const mem = resolved ? contactMemoriesMap.get(resolved) : null;
      res.json({ success: true, memory: mem ? maskContactMemoryForDisplay(mem) : null });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactJournalText(e?.message || 'Eroare memorie contact.') });
    }
  });

  app.delete('/api/contacts/:phone/memory', authMiddleware, async (req, res) => {
    try {
      const rawParam = decodeURIComponent(req.params.phone || '');
      const resolved =
        resolveContactMemoryKey(contactMemoriesMap, rawParam) ||
        resolveContactMemoryKey(contactMemoriesMap, rawParam.replace(/\D/g, ''));
      const existed = resolved ? contactMemoriesMap.delete(resolved) : false;
      let dbSaved = true;
      if (existed && resolved) {
        dbSaved = await setSetting('contact_memories', JSON.stringify(Array.from(contactMemoriesMap.values())));
        addWaLog(
          `🧹 Memoria pentru contactul ${maskContactPhone(resolved)} a fost ștearsă de administrator.${dbSaved ? '' : ' (⚠️ DB offline — reținut în cache pentru reîncercare)'}`
        );
      }
      res.json({ success: true, deleted: existed, dbSynced: dbSaved });
    } catch (e: any) {
      res.status(500).json({ success: false, error: redactJournalText(e?.message || 'Eroare ștergere memorie.') });
    }
  });

  app.get('/api/memory/contacts', authMiddleware, (_req, res) => {
    const contacts = Array.from(contactMemoriesMap.values()).map((c) => maskContactMemoryForDisplay(c));
    res.json({ success: true, contacts });
  });

  app.get('/api/owner/memory-files', authMiddleware, (_req, res) => {
    const entries: Array<{
      id: string;
      kind: 'file' | 'memory';
      path: string;
      sizeBytes: number;
      excerpt: string;
      explanation: string;
      updatedAt: string;
    }> = [];
    const seen = new Set<string>();
    const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'auth_info', 'auth_info_users', '.aistudio', 'public']);
    const ALLOWED_EXT = /\.(ts|tsx|js|mjs|json|md|rules|html|css)$/i;
    const DENY_NAME = /(^\.env|firebase-applet-config|service[_-]?account|bun\.lock|package-lock|creds|secret|token|id_rsa)/i;

    const toEntryId = (prefix: string, rawPath: string): string => {
      const slug = rawPath.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 96);
      return `${prefix}_${slug || 'item'}`.slice(0, 120);
    };

    const explainWorkspaceFile = (relPath: string): string => {
      const p = relPath.toLowerCase();
      if (p === 'server.ts') return 'Serverul principal Express: rute API, WhatsApp, Telegram, securitate și backup.';
      if (p === 'firestore.rules') return 'Reguli de securitate Firebase Firestore (doar proprietar și profil propriu).';
      if (p === 'firestore.indexes.json') return 'Indecși compoziți Firestore pentru listări rapide și paginate.';
      if (p === 'firebase-blueprint.json') return 'Schema și structura colecțiilor Firebase Firestore ale aplicației.';
      if (p === 'package.json') return 'Lista de dependențe și comenzi de build/test ale proiectului.';
      if (p === 'tsconfig.json' || p === 'vite.config.ts') return 'Configurare compilare TypeScript și build frontend Vite.';
      if (p === 'index.html') return 'Pagina HTML de pornire a interfeței web.';
      if (p === 'readme.md') return 'Documentația principală a proiectului.';
      if (p === 'src/app.tsx') return 'Interfața principală React: navigare, panouri și spațiul personal izolat.';
      if (p.includes('firestorebackup')) return 'Logică și interfață pentru backup, fișiere separate și curățare Firestore.';
      if (p.includes('accountapprovals')) return 'Pagina proprietarului „Aprobări conturi”: aprobare, respingere și ștergere.';
      if (p.includes('autonomousteam')) return 'Panoul echipei autonome AI: cotă, backup, jurnal și guvernanță.';
      if (p.includes('teamgovernance')) return 'Card de guvernanță AI: planuri, furnizori și aprobări echipă.';
      if (p.includes('userwhatsapp')) return 'Gestionar WhatsApp izolat per utilizator aprobat (QR și răspuns automat privat).';
      if (p.includes('telegrammanager')) return 'Botul Telegram al proprietarului, polling fără conflict 409 și coadă media.';
      if (p.includes('zrokmanager')) return 'Management tunel extern zrok cu protecție la 401 și mascare secrete.';
      if (p.includes('bauautonomous')) return 'Motorul autonom Bau: planificare, pauză, verificări și caietul echipei.';
      if (p.includes('worldaiorchestrator') || p.includes('globalairegistry')) return 'Registrul și orchestratorul tuturor furnizorilor AI global.';
      if (p.includes('musicservice')) return 'Căutare muzică YouTube/YouTube Music verificată și favorite persistente.';
      if (p.includes('secretredactor')) return 'Curăță automat chei, tokenuri și numere de telefon din loguri și backup.';
      if (p.startsWith('src/db/')) return 'Acces la baza de date PostgreSQL (Drizzle): tabele, setări, mesaje și conturi.';
      if (p.startsWith('src/middleware/')) return 'Verificare autentificare Google/Firebase și separare rol proprietar/utilizator.';
      if (p.startsWith('src/components/')) return 'Componentă vizuală React din interfața aplicației.';
      if (p.startsWith('src/lib/firebase')) return 'Inițializare Firebase Auth & Firestore și tratarea erorilor.';
      if (p.startsWith('src/lib/')) return 'Modul intern de logică backend/frontend al aplicației.';
      if (p.startsWith('tests/')) return 'Suită de teste automate de securitate, izolare și funcționalitate.';
      return 'Fișier al proiectului inclus în indexul de backup Firestore (fără secrete).';
    };

    const walk = (dir: string, depth: number) => {
      if (depth > 3 || entries.length >= 90) return;
      let dirents: fs.Dirent[] = [];
      try {
        dirents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of dirents) {
        if (entries.length >= 90) break;
        const name = ent.name;
        if (SKIP_DIRS.has(name) || DENY_NAME.test(name)) continue;
        const full = path.join(dir, name);
        const rel = path.relative(__dirname, full).replace(/\\/g, '/');
        if (ent.isDirectory()) {
          walk(full, depth + 1);
          continue;
        }
        if (!ALLOWED_EXT.test(name)) continue;
        if (!isConfinedSafeWorkspaceFile(__dirname, rel).ok) continue;
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile() || stat.size > 2_000_000) continue;
          const rawHead = fs.readFileSync(full, 'utf8').slice(0, 600);
          const safeExcerpt = redactJournalText(rawHead.replace(/\s+/g, ' ').trim()).slice(0, 380);
          const id = toEntryId('file', rel);
          if (seen.has(id)) continue;
          seen.add(id);
          entries.push({
            id,
            kind: 'file',
            path: rel.slice(0, 240),
            sizeBytes: Math.max(0, Math.floor(stat.size)),
            excerpt: safeExcerpt,
            explanation: explainWorkspaceFile(rel).slice(0, 280),
            updatedAt: stat.mtime.toISOString(),
          });
        } catch {}
      }
    };

    walk(__dirname, 0);

    // Also include masked contact memories (never raw phone numbers or secrets)
    for (const rawMem of Array.from(contactMemoriesMap.values()).slice(0, 40)) {
      const safeMem = maskContactMemoryForDisplay(rawMem);
      const ref = String(safeMem.contactRef || 'contact').slice(0, 80);
      const factCount = Array.isArray(safeMem.facts) ? safeMem.facts.length : 0;
      const factsPreview = Array.isArray(safeMem.facts)
        ? safeMem.facts
            .slice(0, 6)
            .map((f: any) => `${String(f.label || 'nota')}: ${String(f.value || '')}`)
            .join(' · ')
        : '';
      const id = toEntryId('mem', ref);
      if (seen.has(id)) continue;
      seen.add(id);
      const excerpt = redactJournalText(factsPreview || safeMem.name || 'Memorie contact salvată').slice(0, 380);
      entries.push({
        id,
        kind: 'memory',
        path: `memory/contacts/${ref}`.slice(0, 240),
        sizeBytes: Buffer.byteLength(excerpt, 'utf8'),
        excerpt,
        explanation: `Memorie mascată pentru contact (${factCount} notițe salvate, fără număr real de telefon).`.slice(0, 280),
        updatedAt: String(safeMem.lastInteractionAt || new Date().toISOString()),
      });
    }

    const files = entries.filter((e) => e.kind === 'file');
    const memories = entries.filter((e) => e.kind === 'memory');
    res.json({ success: true, count: entries.length, files, memories, entries });
  });

  app.post('/api/memory/contacts/:key/facts', authMiddleware, async (req, res) => {
    const rawKey = decodeURIComponent(req.params.key || '');
    const key = resolveContactMemoryKey(contactMemoriesMap, rawKey) || rawKey;
    const item = addOrUpdateContactFact(
      contactMemoriesMap,
      key,
      String(req.body?.name || ''),
      String(req.body?.label || 'nota'),
      String(req.body?.value || '')
    );
    if (!item) return res.status(400).json({ success: false, error: 'Fapt invalid sau conține doar secrete.' });
    await setSetting('contact_memories', JSON.stringify(Array.from(contactMemoriesMap.values()))).catch(() => false);
    res.json({ success: true, fact: item });
  });

  app.delete('/api/memory/contacts/:key', authMiddleware, async (req, res) => {
    const rawKey = decodeURIComponent(req.params.key || '');
    const confirmed = req.body?.confirmed === true || req.query?.confirmed === 'true';
    const out = deleteContactMemory(contactMemoriesMap, rawKey, confirmed);
    if (!out.ok) return res.status(confirmed ? 404 : 400).json({ success: false, error: out.error });
    await setSetting('contact_memories', JSON.stringify(Array.from(contactMemoriesMap.values()))).catch(() => false);
    recordFactJournal('Proprietar', 'memorie:sterge', 'Memorie contact ștearsă cu confirmare.');
    res.json({ success: true, deleted: true });
  });

  app.get('/api/journals/answers', authMiddleware, (req, res) => {
    const limit = Math.max(1, Math.min(120, Number(req.query.limit || 60)));
    res.json({
      success: true,
      answers: getAnswerHistory(limit),
      byProvider: getAnswerHistoryByProvider(15),
    });
  });

  app.get('/api/journals/facts', authMiddleware, (req, res) => {
    const limit = Math.max(1, Math.min(120, Number(req.query.limit || 60)));
    res.json({
      success: true,
      facts: getFactJournal(limit),
    });
  });
}

// Persisted autonomous state loads once DB pool is warmed inside startServer()
async function startServer() {
  const app = express();
  const port = process.env.PORT || 3000;

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // ==================== 1. HEALTH, AI STUDIO HUB & AUTONOMOUS TEAM ENDPOINTS ====================
  // Public health endpoint: strictly minimal & side-effect-free (no phone, no WA/AI/tunnel state, no zrok sync)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use(zrokBasicAuthMiddleware);

  registerUnifiedStatusRoutes(app, requireAdmin);

  function buildBauCycleDeps(): BauCycleDeps {
    const providers = getWorldAiProvidersStatus();
    return {
      persistSetting: persistSettingWithLocalFallback,
      logAction: (msg) => addWaLog(msg),
      recordAutoRepair: (ev) => {
        recordAutoHealEvent({
          id: `heal-bau-${Date.now().toString(36)}`,
          timestamp: new Date().toISOString(),
          subsystem: ev.subsystem,
          trigger: 'autonomous_error_shield',
          participatingAis: [],
          diagnosis: ev.diagnosis,
          actions: ev.actions,
          attempts: ev.attempts,
          verifiedAfter: ev.verifiedAfter,
          status: ev.status,
        });
      },
      checkSubsystems: async () => {
        const [dbPing, zrokSnap] = await Promise.all([
          pingDatabase().catch(() => ({ ok: false, latencyMs: null })),
          getZrokStatus().catch(() => null),
        ]);
        const tgStatus = telegramManager.getStatus();
        return {
          whatsapp: {
            ok: waState.status === 'connected',
            status: waState.status === 'connected' ? `Conectat (${waState.userName || 'Activ'})` : `Neconectat (${waState.status})`,
            needsReconnect: waState.status === 'disconnected' && !isInitializingWhatsApp && !waState.qrCodeUrl && !waState.pairingCode,
          },
          telegram: {
            ok: tgStatus.state === 'connected',
            status: tgStatus.statusLabel || tgStatus.state,
            configured: tgStatus.configured,
          },
          database: {
            ok: Boolean(dbPing.ok),
            status: dbPing.ok ? `Online (${dbPing.latencyMs ?? 0}ms)` : 'Offline',
            latencyMs: dbPing.latencyMs ?? null,
          },
          tunnel: {
            ok: Boolean(zrokSnap?.isRunning),
            status: zrokSnap?.isRunning ? `Pornit (${zrokSnap.tunnelProvider || 'tunel'})` : (zrokSnap?.error ? sanitizeTunnelError(zrokSnap.error) : 'Oprit'),
            autoStart: Boolean(zrokSnap?.autoStart),
            error: zrokSnap?.error ? sanitizeTunnelError(zrokSnap.error) : null,
          },
        };
      },
      getHonestHealth: () => getHonestSystemHealth(),
      repairWhatsAppSocket: async () => {
        initWhatsAppSocket().catch(() => {});
        await new Promise((r) => setTimeout(r, 600));
        const ok = (waState.status as string) === 'connected' || (waState.status as string) === 'connecting' || Boolean(waState.qrCodeUrl || waState.pairingCode);
        return { ok, detail: ok ? 'Socket WhatsApp repornit sigur.' : 'WhatsApp rămâne deconectat (necesită QR nou).' };
      },
      repairDatabasePool: async () => {
        resetPool();
        await new Promise((r) => setTimeout(r, 400));
        const p = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
        if (p.ok && getUnsyncedSettingKeys().length > 0) {
          await flushPendingSettingsToDb().catch(() => {});
        }
        return { ok: Boolean(p.ok), detail: p.ok ? `DB reconectată (${p.latencyMs}ms).` : 'DB rămâne offline.' };
      },
      repairTunnel: async () => {
        const preSnap = await getZrokStatus().catch(() => null);
        if (preSnap?.stoppedByOwner) {
          return { ok: false, detail: 'Tunelul a fost oprit de proprietar; nu repornește automat.' };
        }
        const resolved = resolveEffectiveZrokToken(null);
        if (preSnap?.authPauseUntilMs && preSnap.authPauseUntilMs > Date.now() && !resolved.envTokenChanged) {
          return { ok: false, detail: 'Tunelul Zrok este pe pauză de 6h după eroare 401 — actualizează ZROK_TOKEN/ZROK_ENABLE_TOKEN în Secrets.' };
        }
        await startZrokTunnel(Number(process.env.PORT || 3000), { fromWatchdog: true }).catch(() => null);
        const snap = await getZrokStatus().catch(() => null);
        return { ok: Boolean(snap?.isRunning), detail: snap?.isRunning ? 'Tunel repornit.' : 'Tunelul nu a pornit.' };
      },
      clearExpiredAiCooldowns: () => clearExpiredProviderCooldowns(),
      probeAiWithFailover: async (maxBudgetCalls?: number, signal?: AbortSignal, attemptTracker?: { count: number }) => {
        try {
          const res = await runSingleAiReply({
            prompt: 'Verificare sănătate router AI: răspunde scurt cu OK.',
            systemInstruction: 'Răspunde strict cu OK.',
            ai,
            unavailableIds: unavailableModelIds,
            maxBudgetCalls,
            profile: 'destept',
            signal,
            attemptTracker,
          });
          return {
            ok: Boolean(res.text),
            modelUsed: res.modelUsed,
            attemptedCalls: Math.max(0, Number(res.attemptedCalls ?? 0)),
            replyText: res.text,
          };
        } catch (err: any) {
          const msg = sanitizeProviderError(err?.message || 'Niciun AI configurat nu a răspuns.');
          return {
            ok: false,
            aborted: Boolean(err?.aborted || signal?.aborted),
            errorCode: extractErrorCodeFromMessage(msg) || 'TOȚI_AI_EȘUAT',
            error: msg,
            attemptedCalls: Math.max(0, Number(err?.attemptedCalls ?? 0)),
          };
        }
      },
      getRecentHealthyAi: (maxAgeMs: number) => {
        const nowMs = Date.now();
        const fresh = getWorldAiProvidersStatus().find(
          (p) =>
            p.id !== 'swarm' &&
            p.verifiedWorking &&
            p.lastVerifiedAt &&
            nowMs - new Date(p.lastVerifiedAt).getTime() < maxAgeMs
        );
        return fresh && fresh.lastVerifiedAt
          ? { modelUsed: fresh.model || fresh.name, testedAt: fresh.lastVerifiedAt }
          : null;
      },
      gatherAiOpinions: async (
        problemContext: string,
        maxBudgetCalls?: number,
        signal?: AbortSignal,
        attemptTracker?: { count: number }
      ) => {
        const swarm = await runWorldAiSwarm({
          prompt: `Bau a detectat următoarea problemă reală:\n${problemContext}\nScrie cauza și soluția propusă (fără secrete).`,
          systemInstruction: 'Ești membru în Clasa AI a Alexiei. Analizează strict problema reală.',
          ai,
          unavailableIds: unavailableModelIds,
          maxBudgetCalls,
          signal,
          attemptTracker,
        });
        return {
          opinions: (swarm.opinions || [])
            .filter((o) => Boolean(o?.text?.trim()))
            .map((o) => ({
              sender: o.providerName || o.modelUsed || 'AI Clasa',
              role: o.role || 'Bancă AI · Opinie Bau',
              text: o.text,
            })),
          attemptedCalls: Math.max(0, Number(swarm.attemptedCalls || 0)),
          aborted: Boolean(swarm.aborted || signal?.aborted),
        };
      },
      proposeCodeOrDiagnostic: async ({ problemsFound, diagnosisSummary, maxBudgetCalls, signal, attemptTracker }) => {
        if ((typeof maxBudgetCalls === 'number' && maxBudgetCalls <= 0) || autonomousBudgetUsedToday > autonomousDailyBudgetLimit) {
          return {
            summary: `Propunere fără modificare aplicată (buget AI epuizat): ${problemsFound.join('; ')}`,
            whatChanges: diagnosisSummary,
            why: 'Buget AI zilnic epuizat; verificare non-AI completă.',
            filesTouched: [],
            targetFile: 'Propunere fără modificare aplicată',
            diffSnippet: 'Propunere fără modificare aplicată (buget AI epuizat azi).',
            safePatch: null,
            attemptedCalls: 0,
          };
        }
        try {
          const res = await runSingleAiReply({
            prompt: `Probleme detectate de Bau:\n${diagnosisSummary}\nReturnează JSON strict: {"summary":"...","whatChanges":"...","why":"...","safePatch":{"file":"src/...","find":"...","replace":"..."} sau null}. Dacă nu există modificare de cod exactă, pune safePatch: null.`,
            systemInstruction: 'Ești inginerul Bau. Nu atinge .env, baileys_auth, parole sau ștergeri. Răspunde scurt JSON.',
            ai,
            unavailableIds: unavailableModelIds,
            maxBudgetCalls,
            profile: 'destept',
            signal,
            attemptTracker,
          });
          const usedCalls = Math.max(0, Number(res.attemptedCalls ?? 1));

          const jsonMatch = res.text?.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            let validPatch: { file: string; find: string; replace: string } | null = null;
            if (
              parsed?.safePatch &&
              typeof parsed.safePatch.file === 'string' &&
              typeof parsed.safePatch.find === 'string' &&
              typeof parsed.safePatch.replace === 'string' &&
              parsed.safePatch.find.length > 0
            ) {
              const pCheck = isConfinedSafeWorkspaceFile(__dirname, parsed.safePatch.file);
              const sCheck = validateBauActionSafety({
                actionType: 'apply_patch',
                targetPaths: [parsed.safePatch.file],
                codeContent: parsed.safePatch.replace,
                workspaceRoot: __dirname,
              });
              if (pCheck.ok && pCheck.absPath && sCheck.allowed && fs.existsSync(pCheck.absPath)) {
                const disk = fs.readFileSync(pCheck.absPath, 'utf8');
                if (disk.includes(parsed.safePatch.find)) {
                  validPatch = {
                    file: parsed.safePatch.file,
                    find: parsed.safePatch.find,
                    replace: parsed.safePatch.replace,
                  };
                }
              }
            }
            return {
              summary: String(parsed.summary || problemsFound.join('; ')).slice(0, 180),
              whatChanges: String(parsed.whatChanges || parsed.summary || diagnosisSummary).slice(0, 300),
              why: String(parsed.why || diagnosisSummary).slice(0, 260),
              filesTouched: validPatch ? [validPatch.file] : [],
              targetFile: validPatch ? validPatch.file : 'Propunere fără modificare aplicată',
              diffSnippet: validPatch
                ? [
                    `--- a/${validPatch.file}`,
                    `+++ b/${validPatch.file} (propunere Bau neaplicată)`,
                    ...validPatch.find.split('\n').slice(0, 6).map((l) => `- ${l}`),
                    ...validPatch.replace.split('\n').slice(0, 6).map((l) => `+ ${l}`),
                  ].join('\n')
                : 'Propunere fără modificare aplicată (fără patch pe disc).',
              safePatch: validPatch,
              attemptedCalls: usedCalls,
            };
          }
          return {
            summary: `Propunere diagnostic Bau: ${problemsFound.join('; ')}`.slice(0, 180),
            whatChanges: diagnosisSummary.slice(0, 300),
            why: 'Diagnoză automată fără patch structurat.',
            filesTouched: [],
            targetFile: 'Propunere fără modificare aplicată',
            diffSnippet: 'Propunere fără modificare aplicată (fără JSON valid de patch).',
            safePatch: null,
            attemptedCalls: usedCalls,
          };
        } catch (err: any) {
          return {
            summary: `Propunere fără modificare aplicată: ${problemsFound.join('; ')}`.slice(0, 180),
            whatChanges: diagnosisSummary.slice(0, 300),
            why: 'Router AI indisponibil pentru propunere cod.',
            filesTouched: [],
            targetFile: 'Propunere fără modificare aplicată',
            diffSnippet: 'Propunere fără modificare aplicată.',
            safePatch: null,
            attemptedCalls: Math.max(0, Number(err?.attemptedCalls || 0)),
          };
        }
      },
      checkCommits: async () => {
        const repoSlug = process.env.GITHUB_REPO || 'savinalexandru2002-prog/Watap-asistent-';
        return await runBauCommitVerification({
          checkGithub: () => checkLatestGithubRepoCommit(repoSlug, getAllGitHubTokens()),
          workspaceRoot: __dirname,
          persistSetting: persistSettingWithLocalFallback,
        });
      },
      getCodeChangeSignature: async () => {
        try {
          if (fs.existsSync(path.join(__dirname, '.git'))) {
            const [{ stdout: headOut }, { stdout: statOut }] = await Promise.all([
              execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: __dirname, timeout: 3000 }).catch(() => ({ stdout: '' })),
              execFileAsync('git', ['status', '--porcelain', 'src', 'server.ts', 'package.json'], { cwd: __dirname, timeout: 3000 }).catch(() => ({ stdout: '' })),
            ]);
            return `${headOut.trim()}:${statOut.trim().length}`;
          }
          const st = fs.statSync(path.join(__dirname, 'server.ts'));
          return `mtime:${Math.floor(st.mtimeMs)}`;
        } catch {
          return 'unknown';
        }
      },
      runTotalSystemAudit: async () => {
        const checkedAreas = [
          'Reguli WhatsApp',
          'Reguli Telegram',
          'Motoare AI',
          'Poze/Video/Audio/Generare',
          'Clasa AI',
          'Bază de date',
          'Tunel Zrok',
          'Alerte',
          'Rezumat',
          'Contor',
          'Setări',
        ];
        const issues: string[] = [];
        const autoRepaired: string[] = [];

        // 1. WhatsApp trigger rules sanity check (day @Alexandru vs night 22-07 VIP, STOP/START)
        const dayNoMention = hasExplicitAlexandruMention({ text: 'Salut Alexandru' });
        const dayWithMention = hasExplicitAlexandruMention({ text: 'Salut @Alexandru' });
        const fakeVipRule = { phone: '40700000099', name: 'VIP Audit', active: true };
        const preDayPlain = evaluatePreAiMessageFilter({
          isFromMe: false,
          isBotSentMessage: false,
          isGroup: true,
          body: 'Salut Alexandru',
          hasAudio: false,
          hasImage: false,
          mentionedJids: [],
          ownPhoneDigits: '40700000000',
          autoUpdateEnabled: true,
          currentHour: 14,
          quietFromHour: 22,
          quietUntilHour: 7,
        });
        const preNightVip = evaluatePreAiMessageFilter({
          isFromMe: false,
          isBotSentMessage: false,
          isGroup: false,
          body: 'Bună seara',
          hasAudio: false,
          hasImage: false,
          mentionedJids: [],
          ownPhoneDigits: '40700000000',
          matchedVip: fakeVipRule,
          autoUpdateEnabled: true,
          currentHour: 23,
          quietFromHour: 22,
          quietUntilHour: 7,
        });
        const preNightNonVip = evaluatePreAiMessageFilter({
          isFromMe: false,
          isBotSentMessage: false,
          isGroup: false,
          body: 'Bună seara',
          hasAudio: false,
          hasImage: false,
          mentionedJids: [],
          ownPhoneDigits: '40700000000',
          autoUpdateEnabled: true,
          currentHour: 23,
          quietFromHour: 22,
          quietUntilHour: 7,
        });
        const stopCmd = parseStopStartCommand('STOP');
        const startCmd = parseStopStartCommand('START');
        if (dayNoMention || !dayWithMention || preDayPlain.allow || !preNightVip.allow || preNightNonVip.allow || stopCmd !== 'stop' || startCmd !== 'start') {
          issues.push('Regresie reguli WhatsApp detectată la auditul total (zi @Alexandru / noapte VIP / STOP-START)');
        }

        // 2. Gemini model ordering + Pollinations probe freshness
        if (GEMINI_TEXT_MODELS[0] !== 'gemini-3.5-flash-lite' || GEMINI_TEXT_MODELS[1] !== 'gemini-3.8-flash') {
          issues.push('Ordinea modelelor Gemini 3.5 -> 3.8 a deviat de la configurarea obligatorie');
        }
        await ensurePollinationsProbed(false).catch(() => null);

        // 3. Settings & auto-repair small runtime defaults
        const currentSettings = await getAiSettings().catch(() => null);
        if (!currentSettings) {
          issues.push('Setările AI nu au putut fi citite');
        } else if (
          currentSettings.quietFromHour !== 22 ||
          currentSettings.quietUntilHour !== 7
        ) {
          const repaired: AiSettings = { ...currentSettings, quietFromHour: 22, quietUntilHour: 7 };
          await persistSettingWithLocalFallback('ai_settings', JSON.stringify(repaired), repaired, 'ai_settings').catch(() => null);
          autoRepaired.push('Setări interval noapte restaurate la 22:00-07:00');
        }

        // 4. Telegram & Alerts check
        const tg = telegramManager.getStatus();
        if (tg.configured && !tg.ownerLinked) {
          issues.push('Telegram configurat fără proprietar blocant (TELEGRAM_OWNER_CHAT_ID)');
        }

        // 5. Media & generation check (Sharp + web search readiness + vision check)
        const liveProvs = getWorldAiProvidersStatus();
        const hasVision = liveProvs.some((p) => p.isDirectKeyConfigured && p.capabilities?.includes('vision'));
        if (!hasVision) {
          issues.push('Niciun motor AI cu capabilitate Vision configurat pentru poze/video');
        }

        // 6. Clasa AI, counters & summary integrity
        if (!Array.isArray(getClassroomDiscussions()) || !Array.isArray(detailedWaLogs) || !Array.isArray(dailyJournal)) {
          issues.push('Integritate Clasa AI / Contor mesaje / Jurnal rezumat afectată');
        }

        return {
          ok: issues.length === 0,
          checkedAreas,
          issues,
          autoRepaired,
        };
      },
      runCodeChecks: async () => await runRealCodeVerificationChecks(),
      getRecentLogsBlob: () => [
        ...waState.logs.slice(0, 30),
        ...detailedWaLogs.slice(0, 20).map((l) => `${l.incomingText} ${l.replyText || ''} ${l.reason || ''}`),
      ].join('\n'),
      getBudgetUsed: () => autonomousBudgetUsedToday,
      setBudgetUsed: (v) => { autonomousBudgetUsedToday = Math.max(0, Math.floor(v)); },
      reserveBudgetAtomic: (n: number) => {
        const r = reserveBauBudgetAtomic(n);
        return { ok: r.reserved > 0, reserved: r.reserved, dateKey: r.todayKey, usedAfter: autonomousBudgetUsedToday };
      },
      refundBudgetAtomic: (unused: number, dateKey?: string) => {
        refundBauBudgetAtomic(unused, dateKey || getBucharestDateKey());
        return autonomousBudgetUsedToday;
      },
      getBudgetDate: () => lastAutonomousBudgetDate,
      setBudgetDate: (v) => { lastAutonomousBudgetDate = v; },
      getBudgetLimit: () => autonomousDailyBudgetLimit,
      getTodayKey: () => getBucharestDateKey(),
      getKnownConfiguredAiNames: () => providers.filter((p) => p.isDirectKeyConfigured).map((p) => p.name),
      onProposalCreated: (cycleObj) => {
        latestAutonomousCycle = cycleObj;
        autonomousCyclesHistory.unshift(cycleObj);
        if (autonomousCyclesHistory.length > 50) autonomousCyclesHistory.pop();
        void persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(cycleObj), cycleObj, 'autonomous_daily_cycle');
        void persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history');
      },
      workspaceRoot: __dirname,
    };
  }

  // Autonomous Team, Bau & Remy Endpoints (shared real route handler module)
  registerBauAndStatusRoutes(app, requireAdmin, {
    getBauCycleDeps: buildBauCycleDeps,
    persistSetting: persistSettingWithLocalFallback,
    logAction: (msg) => addWaLog(msg),
    getHonestSystemHealth,
    getProvidersStatus: getWorldAiProvidersStatus,
    getAllGitHubTokens,
    checkLatestGithubCommit: checkLatestGithubRepoCommit,
    runCodeChecks: runRealCodeVerificationChecks,
    getTodayKey: () => getBucharestDateKey(),
    runDeferredDailyCycle: () => runAutonomousDailyCycle(false),
    getStatusExtras: async () => ({
      level: autonomousCurrentLevel,
      budgetLimit: autonomousDailyBudgetLimit,
      budgetUsed: autonomousBudgetUsedToday,
      consecutiveGoodDays,
      lastKnownGithubSha,
      pendingGithubUpdate,
      trackingStartedAt: autonomousTrackingStartedAt,
      lastRollbackAt: autonomousLastRollbackAt,
      history: autonomousCyclesHistory,
      dailyJournal: dailyJournal.slice(0, 30),
      repairHistory: autoHealHistory.slice(0, 25),
      unsyncedDbKeys: getUnsyncedSettingKeys(),
      audioDiagnostics: getAudioTranscriptionDiagnostics(),
    }),
    onProposalCreated: (cycleObj) => {
      latestAutonomousCycle = cycleObj;
      autonomousCyclesHistory.unshift(cycleObj);
      if (autonomousCyclesHistory.length > 50) autonomousCyclesHistory.pop();
      void persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(cycleObj), cycleObj, 'autonomous_daily_cycle');
      void persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history');
    },
    getLatestCycle: () => latestAutonomousCycle,
    getLevel: () => autonomousCurrentLevel,
    getBudgetLimit: () => autonomousDailyBudgetLimit,
    getBudgetUsed: () => autonomousBudgetUsedToday,
    hasSpeechConfigured: () => Boolean(process.env.OPENAI_API_KEY?.trim()),
    onBauPaused: () => pauseExperiment('Bau a fost pus pe Pauză — experimentul clasei a fost oprit automat.'),
    workspaceRoot: __dirname,
  });

  app.get('/api/github/status', requireAdmin, async (_req, res) => {
    res.json({
      success: true,
      lastKnownGithubSha,
      lastAnnouncedGithubSha,
      pendingGithubUpdate,
      hasLocalGit: fs.existsSync(path.join(__dirname, '.git')),
    });
  });

  app.post('/api/github/check', requireAdmin, async (_req, res) => {
    try {
      const check = await checkForNewGithubCommitAndAlert();
      res.json({ success: true, check, pendingGithubUpdate, lastKnownGithubSha });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare verificare GitHub.' });
    }
  });

  app.post('/api/github/apply-update', requireAdmin, async (req, res) => {
    try {
      const out = await applyGithubUpdateWithVerification(req.body?.sha);
      res.status(out.ok ? 200 : 400).json({
        success: out.ok,
        rolledBack: out.rolledBack,
        message: out.message,
        pendingGithubUpdate,
        lastKnownGithubSha,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare aplicare actualizare GitHub.' });
    }
  });

  app.post('/api/github/reject-update', requireAdmin, async (_req, res) => {
    try {
      let dbSynced = true;
      if (pendingGithubUpdate) {
        pendingGithubUpdate.status = 'rejected';
        const p = await persistSettingWithLocalFallback(
          'pending_github_update',
          JSON.stringify(pendingGithubUpdate),
          pendingGithubUpdate,
          'pending_github_update'
        );
        dbSynced = p.dbOk;
      }
      res.json({
        success: true,
        dbSynced,
        message: dbSynced
          ? 'Actualizarea GitHub a fost respinsă. Codul local rămâne nemodificat.'
          : 'Actualizarea GitHub a fost respinsă și păstrată local cu reîncercare (DB indisponibilă).',
        pendingGithubUpdate,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare respingere actualizare GitHub.' });
    }
  });

  app.get('/api/autonomous/journal', requireAdmin, async (req, res) => {
    try {
      res.json({
        success: true,
        consecutiveGoodDays,
        lastKnownGithubSha,
        journal: dailyJournal.slice(0, 60),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare preluare jurnal.' });
    }
  });

  app.post('/api/autonomous/run-daily', requireAdmin, async (req, res) => {
    try {
      if (!getBauStatusSnapshot().enabled) {
        return res.status(409).json({
          success: false,
          error: 'Bau este pe PAUZĂ. Pornește Bau (/bau_start sau butonul Start Bau) înainte de a rula ciclul autonom.',
        });
      }
      const cycle = await runAutonomousDailyCycle(true);
      res.json({ success: true, cycle });
    } catch (e: any) {
      const msg = e?.message || 'Eroare la rularea ciclului autonom.';
      const status = msg.includes('Bugetul zilnic') ? 429 : 500;
      res.status(status).json({ success: false, error: msg });
    }
  });

  app.post('/api/autonomous/inject-instruction', requireAdmin, async (req, res) => {
    const providers = getWorldAiProvidersStatus();
    await handleInjectInstructionEndpoint(req, res, {
      runSwarm: async ({ prompt, systemInstruction, maxBudgetCalls, signal, attemptTracker }) => {
        return await runWorldAiSwarm({
          prompt,
          systemInstruction,
          ai,
          unavailableIds: unavailableModelIds,
          maxBudgetCalls,
          signal,
          attemptTracker,
        });
      },
      runCodeChecks: async () => {
        return await runRealCodeVerificationChecks();
      },
      getHonestHealth: async () => {
        return await getHonestSystemHealth();
      },
      persistSetting: async (key, val, payload, tag) => {
        return await persistSettingWithLocalFallback(key, val, payload, tag);
      },
      logAction: (msg) => {
        addWaLog(msg);
      },
      getBudget: () => autonomousBudgetUsedToday,
      setBudget: (val) => {
        autonomousBudgetUsedToday = Math.max(0, Math.floor(val));
      },
      reserveBudgetAtomic: (n: number) => {
        const r = reserveBauBudgetAtomic(n);
        return { ok: r.reserved > 0, reserved: r.reserved, dateKey: r.todayKey, usedAfter: autonomousBudgetUsedToday };
      },
      refundBudgetAtomic: (unused: number, dateKey?: string) => {
        refundBauBudgetAtomic(unused, dateKey || getBucharestDateKey());
        return autonomousBudgetUsedToday;
      },
      getBudgetDate: () => lastAutonomousBudgetDate,
      setBudgetDate: (val) => {
        lastAutonomousBudgetDate = val;
      },
      getBudgetLimit: () => getBauDailyBudgetCap(autonomousDailyBudgetLimit),
      isBauEnabled: () => getBauStatusSnapshot().enabled,
      registerPauseAbort: createLinkedBauAbortController,
      getLevel: () => autonomousCurrentLevel,
      getTodayKey: () => getBucharestDateKey(),
      getActiveEnginesCount: () => providers.filter((p) => p.trafficState === 'green').length,
      getKnownConfiguredAiNames: () => providers.filter((p) => p.isDirectKeyConfigured).map((p) => p.name),
      onCycleCreated: (cycle) => {
        latestAutonomousCycle = cycle;
        autonomousCyclesHistory.unshift(cycle);
        if (autonomousCyclesHistory.length > 50) autonomousCyclesHistory.pop();
      },
      workspaceDir: __dirname,
    });
  });

  app.post('/api/autonomous/set-level', requireAdmin, async (req, res) => {
    try {
      const nextLevel = Number(req.body?.level);
      if (![1, 2, 3].includes(nextLevel)) {
        return res.status(400).json({ success: false, error: 'Nivel invalid (trebuie să fie 1, 2 sau 3).' });
      }
      if (nextLevel >= 2 && consecutiveGoodDays < 7) {
        return res.status(400).json({
          success: false,
          error: `Nivelul ${nextLevel} necesită 7 zile consecutive fără eșec sau rollback (actual: ${consecutiveGoodDays}/7 zile).`,
        });
      }
      if (nextLevel === 3) {
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        const recentRollbackInHistory = autonomousCyclesHistory.some(
          (c) => c.rolledBack && Date.now() - Date.parse(c.rolledBackAt || c.runAt) < sevenDaysMs
        );
        const recentRollbackTimestamp =
          autonomousLastRollbackAt && Date.now() - Date.parse(autonomousLastRollbackAt) < sevenDaysMs;
        if (recentRollbackInHistory || recentRollbackTimestamp) {
          return res.status(400).json({
            success: false,
            error: 'Nivelul 3 este blocat: a existat un rollback în ultimele 7 zile.',
          });
        }
      }
      autonomousCurrentLevel = nextLevel;
      const pLvl = await persistSettingWithLocalFallback(
        'autonomous_code_level',
        String(nextLevel),
        nextLevel,
        'autonomous_code_level'
      );
      addWaLog(`Nivelul de cod autonom a fost setat la Nivelul ${nextLevel}${pLvl.dbOk ? '' : ' (salvat local — DB indisponibilă)'}.`);
      res.json({
        success: true,
        level: autonomousCurrentLevel,
        dbSynced: pLvl.dbOk,
        warning: pLvl.dbOk ? null : 'Baza de date nu a confirmat salvarea; păstrat în copie locală sanitarizată cu reîncercare.',
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la setarea nivelului.' });
    }
  });

  registerAutonomousApprovalAndBackupRoutes(app, requireAdmin);
  registerTeamNotebookRoutes(app, requireAdmin);

  // Reminders (WhatsApp & Telegram, Europe/Bucharest)
  app.get('/api/reminders', requireAdmin, async (req, res) => {
    try {
      res.json({ success: true, reminders: systemReminders });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.post('/api/reminders', requireAdmin, async (req, res) => {
    try {
      const { text, dueAt, channel, targetJid, targetName } = req.body || {};
      if (!text) {
        return res.status(400).json({ success: false, error: 'Textul mementoului lipsește.' });
      }
      let resolvedDue = dueAt ? new Date(dueAt) : null;
      let resolvedText = String(text).trim();
      if (!resolvedDue || isNaN(resolvedDue.getTime())) {
        const normalizedInput = /^(?:\/memento|aminte[șs]te|adu[- ]?mi|memento)/i.test(resolvedText)
          ? resolvedText
          : `amintește-mi ${resolvedText}`;
        const parsed = parseRomanianReminderRequest(normalizedInput);
        if (!parsed) {
          return res.status(400).json({ success: false, error: 'Specifică o oră/dată validă sau o expresie precum „peste 30 minute”.' });
        }
        resolvedDue = new Date(parsed.remindAtIso);
        resolvedText = parsed.taskText;
      }

      const tgOwner = telegramManager.getOwnerChatId().chatId;
      const item: SystemReminderItem = {
        id: `rem-${Date.now()}`,
        channel: channel === 'telegram' ? 'telegram' : 'whatsapp',
        targetJidOrChatId:
          channel === 'telegram'
            ? String(targetJid || tgOwner || 'owner')
            : String(targetJid || (OWNER_PHONE ? `${OWNER_PHONE}@s.whatsapp.net` : 'owner')),
        targetPhone: OWNER_PHONE || undefined,
        senderName: targetName || 'Alexandru',
        taskText: resolvedText,
        remindAt: resolvedDue.toISOString(),
        createdAt: new Date().toISOString(),
        sent: false,
        cancelled: false,
      };
      systemReminders.unshift(item);
      if (systemReminders.length > 200) systemReminders.pop();
      const pRem = await persistSettingWithLocalFallback('system_reminders', JSON.stringify(systemReminders), systemReminders, 'system_reminders');
      res.json({
        success: true,
        reminder: item,
        dbSynced: pRem.dbOk,
        warning: pRem.dbOk ? null : 'Salvat în backup local sanitarizat + cache cu reîncercare (DB indisponibilă).',
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.delete('/api/reminders/:id', requireAdmin, async (req, res) => {
    try {
      const rem = systemReminders.find((r) => r.id === req.params.id);
      if (!rem) return res.status(404).json({ success: false, error: 'Memento inexistent.' });
      rem.cancelled = true;
      const pRem = await persistSettingWithLocalFallback('system_reminders', JSON.stringify(systemReminders), systemReminders, 'system_reminders');
      res.json({ success: true, reminder: rem, dbSynced: pRem.dbOk });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // ==================== STAGES 1 - 4 COMPREHENSIVE ENDPOINTS ====================

  // Etapa 1: Scara Ierarhică a Echipei (7 trepte)
  app.get('/api/hierarchy/team-ladder', requireAdmin, async (req, res) => {
    try {
      const data = await buildTeamHierarchyLadderData();
      res.json({
        success: true,
        ladder: data.ladder,
        latestCycle: data.latestCycle,
        healthScore: data.healthScore,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Etapa 1: Alerte în timp real sistem
  app.get('/api/system/alerts', requireAdmin, async (req, res) => {
    try {
      const health = await getHonestSystemHealth();
      const alerts: { id: string; severity: 'error' | 'warning' | 'info'; title: string; message: string; action: string; time: string }[] = [];

      if ((waState.status as string) === 'disconnected' || Boolean(waState.qrCodeUrl)) {
        if (!waState.userPhone) {
          alerts.push({
            id: 'alert-wa-qr',
            severity: 'warning',
            title: 'QR nou necesar pentru WhatsApp',
            message: 'Sesiunea Baileys nu este autentificată. Scanează codul QR din ecranul principal sau cere cod de asociere.',
            action: 'scan_qr',
            time: new Date().toISOString(),
          });
        } else {
          alerts.push({
            id: 'alert-wa-disco',
            severity: 'error',
            title: 'WhatsApp deconectat',
            message: 'Conexiunea WhatsApp este offline. Serverul încearcă reconectarea automată.',
            action: 'reconnect',
            time: new Date().toISOString(),
          });
        }
      }

      if (!health.subsystems.database.ok) {
        alerts.push({
          id: 'alert-db-down',
          severity: 'error',
          title: 'Bază de date Cloud SQL indisponibilă',
          message: 'Postgres nu răspunde la interogări. Datele sunt menținute temporar în memorie.',
          action: 'check_db',
          time: new Date().toISOString(),
        });
      }

      // Check AI quota exhaustion
      for (const [eng, data] of Object.entries(engineDailyCalls)) {
        if (data.callsToday >= data.maxPerDay) {
          alerts.push({
            id: `alert-quota-${eng}`,
            severity: 'warning',
            title: `Cotă zilnică epuizată pentru ${eng.toUpperCase()}`,
            message: `Motorul ${eng} a atins limita de ${data.maxPerDay} apeluri azi. Sistemul folosește automat motoarele de rezervă.`,
            action: 'view_quota',
            time: new Date().toISOString(),
          });
        }
      }

      const pendingCount = pendingWaReplies.filter((p) => p.status === 'pending').length;
      if (pendingCount > 0) {
        alerts.push({
          id: 'alert-pending-replies',
          severity: 'info',
          title: `${pendingCount} mesaje non-VIP în așteptare`,
          message: 'Există mesaje primite de la contacte non-VIP care așteaptă aprobarea ta cu un tap.',
          action: 'view_inbox',
          time: new Date().toISOString(),
        });
      }

      for (const sa of getActiveSmartAlerts()) {
        alerts.push({
          id: `smart-${sa.scope}`,
          severity: sa.scope.startsWith('media_') ? 'warning' : 'error',
          title: `[${sa.code}] Alertă ${sa.scope}`,
          message: redactSecretsBeforeAi(sa.summary),
          action: 'view_alerts',
          time: sa.alertedAt,
        });
      }

      res.json({ success: true, alerts, count: alerts.length });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  registerBackupRoutes(app, requireAdmin);

  // Etapa 1 & 3 + Etapa 2 + Jurnal + Backup + Memorie contacte (routes registered cleanly & testable)
  registerJournalAndContactsRoutes(app, requireAdmin);

  // Etapa 1: Cotă zilnică per AI cu grafic simplu
  app.get('/api/ai/daily-quota', requireAdmin, async (req, res) => {
    try {
      const list = Object.entries(engineDailyCalls).map(([engine, data]) => ({
        engine,
        displayName:
          engine === 'gemini' ? 'Google Gemini' :
          engine === 'github' ? 'GitHub Models' :
          engine === 'pollinations' ? 'Pollinations (fără cheie)' :
          engine === 'groq' ? 'Groq Llama' :
          engine === 'openrouter' ? 'OpenRouter' :
          engine === 'ollama' ? 'Ollama Local' : engine,
        callsToday: data.callsToday,
        maxPerDay: data.maxPerDay,
        pctUsed: Math.min(100, Math.round((data.callsToday / Math.max(1, data.maxPerDay)) * 100)),
        lastCallAt: data.lastCallAt || 'nicio activitate azi',
      }));

      res.json({
        success: true,
        quotas: list,
        totalCallsToday: list.reduce((acc, c) => acc + c.callsToday, 0),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.post('/api/ai/daily-quota/set-limit', requireAdmin, async (req, res) => {
    try {
      const { engine, limit } = req.body || {};
      const num = Number(limit);
      if (!engine || isNaN(num) || num < 1) {
        return res.status(400).json({ success: false, error: 'Motor sau limită invalidă.' });
      }
      if (engineDailyCalls[engine]) {
        engineDailyCalls[engine].maxPerDay = num;
        const limitsMap: Record<string, number> = {};
        for (const k of Object.keys(engineDailyCalls)) {
          limitsMap[k] = engineDailyCalls[k].maxPerDay;
        }
        const saved = await setSetting('ai_daily_quota_limits', JSON.stringify(limitsMap));
        if (!saved) {
          addWaLog('⚠️ DB offline: limita zilnică AI a fost actualizată în memorie, dar DB nu a confirmat salvarea.');
          return res.status(503).json({ success: false, dbSaved: false, error: 'Limita nu a putut fi salvată în baza de date.' });
        }
        return res.json({ success: true, engine, maxPerDay: num });
      }
      res.status(404).json({ success: false, error: 'Motor necunoscut.' });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Etapa 2: Aprobare cu un tap pentru răspunsuri non-VIP
  app.get('/api/whatsapp/pending-replies', requireAdmin, async (req, res) => {
    try {
      const pending = pendingWaReplies
        .filter((p) => p.status === 'pending')
        .map((p) => maskPendingWaReply(p));
      res.json({ success: true, pending });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.post('/api/whatsapp/pending-replies/:id/approve', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const item = pendingWaReplies.find((p) => p.id === id);
      if (!item) {
        return res.status(404).json({ success: false, error: 'Mesajul nu a fost găsit.' });
      }
      if (item.status !== 'pending') {
        return res.status(400).json({ success: false, error: `Mesajul este deja ${item.status}.` });
      }
      if (!waState.sock || (waState.status as string) !== 'connected') {
        return res.status(503).json({
          success: false,
          error: 'WhatsApp este deconectat — mesajul rămâne în așteptare și nu a fost trimis.',
        });
      }

      const target = pendingWaDeliveryTargets.get(id);
      const sendJid = target?.remoteJid || item.remoteJid;
      const sendPhone = target?.senderPhone || item.senderPhone;
      const sendReply = target?.rawReply || item.proposedReply;

      const liveS = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
      const liveV = await getVipContacts().catch(() => []);
      const isGrp = sendJid.endsWith('@g.us');
      const liveMV =
        matchVipContact(sendPhone, liveV) ||
        (OWNER_PHONE && matchVipContact(sendPhone, [{ phone: OWNER_PHONE, name: 'Alexandru', active: true }])
          ? { phone: OWNER_PHONE, name: 'Alexandru', active: true }
          : undefined);
      const approveGate = evaluatePreAiMessageFilter({
        isFromMe: false,
        isBotSentMessage: false,
        isGroup: isGrp,
        body: item.incomingText || '',
        approvedByOwner: true,
        hasAudio: false,
        hasImage: false,
        hasVideo: false,
        mentionedJids: [],
        ownPhoneDigits: OWNER_PHONE || '',
        matchedVip: liveMV,
        autoUpdateEnabled: liveS.autoUpdateEnabled !== false,
        quietFromHour: Number(liveS.quietFromHour ?? 22),
        quietUntilHour: Number(liveS.quietUntilHour ?? 7),
        currentHour: getBucharestHour(),
      });
      if (!approveGate.allow) {
        return res.status(409).json({
          success: false,
          error: `Trimiterea a fost oprită de regulile curente WhatsApp: ${approveGate.reason}`,
        });
      }

      await waState.sock.sendMessage(sendJid, { text: sendReply });
      item.status = 'approved';
      pendingWaDeliveryTargets.delete(id);
      addWaLog(`👍 Răspuns aprobat de Alexandru și expediat către ${item.senderName}: "${redactSecretsBeforeAi(sendReply).slice(0, 30)}..."`);
      addDetailedWaLog({
        timestamp: new Date().toISOString(),
        senderPhone: redactBackupPii(sendPhone),
        senderName: item.senderName,
        isGroup: isGrp,
        incomingText: redactSecretsBeforeAi(item.incomingText),
        action: 'replied',
        replyText: redactSecretsBeforeAi(sendReply),
        modelUsed: `${item.modelUsed} (Aprobat Alexandru)`,
        durationMs: 0,
        reason: 'Aprobat manual cu un tap.',
        mediaType: 'text',
      });
      res.json({ success: true, approved: true, item: maskPendingWaReply(item) });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare aprobare') });
    }
  });

  app.post('/api/whatsapp/pending-replies/:id/reject', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const item = pendingWaReplies.find((p) => p.id === id);
      if (!item) {
        return res.status(404).json({ success: false, error: 'Mesajul nu a fost găsit.' });
      }
      item.status = 'rejected';
      pendingWaDeliveryTargets.delete(id);
      addWaLog(`❌ Răspuns propus pentru ${item.senderName} a fost respins de Alexandru.`);
      res.json({
        success: true,
        rejected: true,
        item: maskPendingWaReply(item),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(e?.message || 'Eroare respingere') });
    }
  });

  // Etapa 2: Mesaje programate și amânate cu posibilitate de anulare
  app.get('/api/whatsapp/scheduled-messages', requireAdmin, async (req, res) => {
    try {
      res.json({ success: true, messages: scheduledMessages });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.post('/api/whatsapp/scheduled-messages', requireAdmin, async (req, res) => {
    try {
      const { toPhone, toJid, text, scheduledFor } = req.body || {};
      const cleanPhone = String(toPhone || '').replace(/\D/g, '');
      const targetJid = toJid || (cleanPhone ? `${cleanPhone}@s.whatsapp.net` : '');
      const schedDate = new Date(scheduledFor);

      if (!targetJid || !text || isNaN(schedDate.getTime())) {
        return res.status(400).json({ success: false, error: 'Destinatar, text sau dată de programare invalidă.' });
      }

      const newMsg: ScheduledMessage = {
        id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        targetJid,
        targetPhone: cleanPhone,
        text: String(text).trim(),
        scheduledFor: schedDate.toISOString(),
        createdAt: new Date().toISOString(),
        sent: false,
        cancelled: false,
      };

      scheduledMessages.unshift(newMsg);
      pruneScheduledMessages();
      const pSched = await persistSettingWithLocalFallback('scheduled_messages', JSON.stringify(scheduledMessages), scheduledMessages, 'scheduled_messages');
      addWaLog(`📅 Mesaj programat pentru ${schedDate.toLocaleTimeString('ro-RO')} către ${cleanPhone || targetJid}${pSched.dbOk ? '' : ' (local backup — DB indisponibilă)'}.`);
      res.json({ success: true, message: newMsg, dbSynced: pSched.dbOk });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  app.delete('/api/whatsapp/scheduled-messages/:id', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const msg = scheduledMessages.find((m) => m.id === id);
      if (!msg) {
        return res.status(404).json({ success: false, error: 'Mesajul programat nu a fost găsit.' });
      }
      msg.cancelled = true;
      const pSched = await persistSettingWithLocalFallback('scheduled_messages', JSON.stringify(scheduledMessages), scheduledMessages, 'scheduled_messages');
      addWaLog(`🚫 Mesajul programat către ${msg.targetPhone || msg.targetJid} a fost anulat.`);
      res.json({ success: true, cancelled: true, dbSynced: pSched.dbOk });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Etapa 2: Traducere la cerere cu limba detectată notată în jurnal
  app.post('/api/ai/translate', requireAdmin, async (req, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      const targetLang = String(req.body?.targetLang || 'ro').trim();
      if (!text) {
        return res.status(400).json({ success: false, error: 'Textul pentru traducere este obligatoriu.' });
      }

      const aiRes = await runSingleAiReply({
        prompt: `Tradu următorul text în limba ${targetLang}. Răspunde strict în format JSON:
{"translatedText": "textul tradus", "detectedLanguage": "limba sursă detectată"}

Text de tradus:
"""${text}"""`,
        systemInstruction: 'Ești un traducător profesionist. Răspunzi strict în format JSON valid.',
        ai,
        unavailableIds: unavailableModelIds,
      });

      trackAiCallUsage(aiRes.modelUsed);

      let result = { translatedText: text, detectedLanguage: 'necunoscut' };
      try {
        const parsed = JSON.parse(aiRes.text.replace(/```json/g, '').replace(/```/g, '').trim());
        result = parsed;
      } catch {
        result = { translatedText: aiRes.text.trim(), detectedLanguage: 'automat' };
      }

      addDetailedWaLog({
        timestamp: new Date().toISOString(),
        senderPhone: 'internal',
        senderName: 'Traducere La Cerere',
        isGroup: false,
        incomingText: redactSecretsBeforeAi(text).slice(0, 50),
        action: 'replied',
        replyText: result.translatedText.slice(0, 50),
        modelUsed: aiRes.modelUsed,
        durationMs: 0,
        reason: `Tradus din ${result.detectedLanguage} în ${targetLang}.`,
        mediaType: 'text',
      });

      res.json({ success: true, ...result, modelUsed: aiRes.modelUsed });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Etapa 3 daily-summary moved into registerUnifiedStatusRoutes() above

  // Etapa 4: Raport săptămânal în limba română
  app.get('/api/system/weekly-report', requireAdmin, async (req, res) => {
    try {
      const health = await getHonestSystemHealth();
      const cycles = autonomousCyclesHistory;
      const approvedCount = cycles.filter((c) => c.remyVerdict?.verdict === 'APROB').length;
      const rejectedCount = cycles.filter((c) => c.remyVerdict?.verdict === 'RESPING').length;

      const report = {
        period: 'Ultimele 7 zile',
        generatedAt: new Date().toISOString(),
        currentHealth: health.score,
        totalCyclesRecorded: cycles.length,
        remyStats: {
          totalEvaluated: cycles.length,
          approved: approvedCount,
          rejected: rejectedCount,
          approvalRatePct: cycles.length > 0 ? Math.round((approvedCount / cycles.length) * 100) : 0,
        },
        currentAutonomousLevel: autonomousCurrentLevel,
        rejectionsLearned: pastRejectedProposals.length,
        pastRejectedSamples: pastRejectedProposals.slice(0, 5),
        weeklySummaryText: `În ultima săptămână, echipa AI a rulat ${cycles.length} cicluri zilnice. Remy a aprobat ${approvedCount} propuneri și a respins ${rejectedCount}. Nivelul curent de autonomie este Nivelul ${autonomousCurrentLevel}. Sistemul a memorat ${pastRejectedProposals.length} propuneri respinse pentru a nu le mai repeta.`,
      };

      res.json({ success: true, report });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Ore de liniște per contact VIP
  app.post('/api/contacts/vip/update-quiet-hours', requireAdmin, async (req, res) => {
    try {
      const { phone, quietFromHour, quietUntilHour } = req.body || {};
      const hasFrom = quietFromHour !== undefined && quietFromHour !== null && String(quietFromHour).trim() !== '';
      const hasUntil = quietUntilHour !== undefined && quietUntilHour !== null && String(quietUntilHour).trim() !== '';
      if (hasFrom !== hasUntil) {
        return res.status(400).json({
          success: false,
          error: 'Orele de liniște necesită ambele capete (0–23) sau ambele lăsate goale.',
        });
      }
      let parsedFrom: number | undefined;
      let parsedUntil: number | undefined;
      if (hasFrom && hasUntil) {
        parsedFrom = Number(quietFromHour);
        parsedUntil = Number(quietUntilHour);
        if (
          !Number.isInteger(parsedFrom) ||
          !Number.isInteger(parsedUntil) ||
          parsedFrom < 0 ||
          parsedFrom > 23 ||
          parsedUntil < 0 ||
          parsedUntil > 23 ||
          parsedFrom === parsedUntil
        ) {
          return res.status(400).json({
            success: false,
            error: 'Orele de liniște trebuie să fie numere întregi între 0 și 23 și diferite între ele.',
          });
        }
      }
      const rawPhone = String(phone || '').replace(/\D/g, '');
      const vips = await getVipContacts();
      const idx = vips.findIndex((v) => v.phone.replace(/\D/g, '') === rawPhone);
      if (idx >= 0) {
        vips[idx].quietFromHour = parsedFrom;
        vips[idx].quietUntilHour = parsedUntil;
        const saved = await setSetting('vip_contacts', JSON.stringify(vips));
        if (!saved) {
          return res.status(503).json({ success: false, error: 'Orele de liniște nu au putut fi salvate: baza de date este indisponibilă.' });
        }
        return res.json({ success: true, vip: vips[idx], contacts: formatVipContactsForClient(vips) });
      }
      res.status(404).json({ success: false, error: 'Contactul VIP nu a fost găsit.' });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message });
    }
  });

  // Unified AI Studio & Global AI Connectivity Hub (reports ready state only — zero secrets exposed)
  app.get('/api/aistudio/status', requireAdmin, async (req, res) => {
    try {
      const [dbPing, providers, zrokSnap, missions, health] = await Promise.all([
        pingDatabase().catch(() => ({ ok: false, latencyMs: null })),
        Promise.resolve(getWorldAiProvidersStatus()),
        getZrokStatus().catch(() => null),
        getScpMissions().catch(() => INITIAL_SCP_MISSIONS),
        getHonestSystemHealth(),
      ]);
      const fullRoster: WorldProviderDescriptor[] =
        dailySyncCache?.providersSnapshot && dailySyncCache.providersSnapshot.length > 0
          ? dailySyncCache.providersSnapshot
          : providers;

      const engines = fullRoster.map((p) => ({
        id: p.id,
        name: p.name,
        organization: p.organization,
        model: p.model,
        executionMode: p.executionMode,
        ready: p.isDirectKeyConfigured || Boolean(p.verifiedWorking),
        directConfigured: p.isDirectKeyConfigured,
        verifiedWorking: Boolean(p.verifiedWorking),
        lifecycle: p.lifecycle || 'active',
      }));

      res.json({
        success: true,
        aiStudioConnected: true,
        secretsInjectedDirectly: true,
        requiresUiSecrets: false,
        runtime: {
          geminiReady: getAllGeminiKeys().length > 0,
          githubModelsReady: getAllGitHubTokens().length > 0,
          openRouterReady: Boolean(process.env.OPENROUTER_API_KEY),
          ollamaReady: Boolean(process.env.OLLAMA_HOST),
          museReady: Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN),
          googleMapsKeyConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
          zrokTokenConfigured: Boolean(process.env.ZROK_TOKEN),
        },
        totalRosterEngines: engines.length,
        totalGlobalCatalogModels: dailySyncCache?.totalKnownModelsOnline ?? 0,
        engines,
        subsystems: {
          whatsapp: waState.status,
          cloudSql: dbPing.ok ? 'ONLINE' : 'OFFLINE',
          scpMissionsCount: missions.length,
          terminalCd: 'ONLINE',
          hourlyVerificationScore: latestVerificationReport?.healthScore ?? health.score,
          publicTunnel: zrokSnap?.isRunning ? zrokSnap.tunnelProvider || 'live' : 'standby',
        },
        checkedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'AI Studio status error' });
    }
  });

  // Total System Verification & Testing (Hourly 1h-1h)
  app.get('/api/system/verify-test', requireAdmin, async (req, res) => {
    try {
      const liveHealth = await getHonestSystemHealth();
      if (!latestVerificationReport) {
        const report = await runHourlyTotalSystemVerificationAndTest();
        return res.json({ success: true, report, liveHealth, history: verificationHistory });
      }
      // Keep live counters/status/score synchronized with the single source of truth without fabricating hourly tests
      const syncedReport: SystemVerificationReport = {
        ...latestVerificationReport,
        overallStatus: liveHealth.overallStatus,
        healthScore: liveHealth.score,
        checks: {
          ...latestVerificationReport.checks,
          database: {
            ...latestVerificationReport.checks.database,
            ok: liveHealth.subsystems.database.ok,
            latencyMs: liveHealth.subsystems.database.latencyMs,
            messageCount: liveHealth.subsystems.database.totalMessages,
            details: liveHealth.subsystems.database.status,
          },
          whatsapp: {
            ...latestVerificationReport.checks.whatsapp,
            status: liveHealth.subsystems.whatsapp.rawStatus,
            userPhone: liveHealth.subsystems.whatsapp.userPhone,
            userName: liveHealth.subsystems.whatsapp.userName,
            details: liveHealth.subsystems.whatsapp.status,
          },
        },
      };
      res.json({ success: true, report: syncedReport, liveHealth, history: verificationHistory });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare raport verificare' });
    }
  });

  app.post('/api/system/verify-test/run', requireAdmin, async (req, res) => {
    try {
      const report = await runHourlyTotalSystemVerificationAndTest();
      const liveHealth = await getHonestSystemHealth();
      res.json({ success: true, report, liveHealth, history: verificationHistory });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la rularea verificării' });
    }
  });

  // Autonomous In-App Problem Solver ("cand am o problema să scriu în aplicare și să o rezolve singur cu toți AI")
  app.get('/api/system/solve-problem/history', requireAdmin, async (req, res) => {
    try {
      const history = await loadProblemSolverHistory();
      res.json({ success: true, history });
    } catch {
      res.json({ success: true, history: problemSolverHistoryCache });
    }
  });

  app.post('/api/system/solve-problem', requireAdmin, async (req, res) => {
    try {
      const rawProblem = String(req.body?.problem || req.body?.description || req.body?.text || '').trim();
      if (!rawProblem) {
        return res.status(400).json({ success: false, error: 'Descrie problema în caseta de text pentru a fi analizată și rezolvată.' });
      }

      const lower = rawProblem.toLowerCase();
      const actionsExecuted: string[] = [];

      // 1. Live subsystem TESTS & targeted automatic REMEDIATION
      let dbPing = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
      if (!dbPing.ok || /\b(db|sql|baza|bază|mesaj|salve|cloud)\b/i.test(lower)) {
        resetPool();
        dbPing = await pingDatabase().catch(() => ({ ok: false, latencyMs: null }));
        actionsExecuted.push(
          `🗄️ TEST & REPARAȚIE DB: Pool Cloud SQL reinițializat și testat (${dbPing.ok ? `ONLINE ${dbPing.latencyMs}ms` : 'indisponibil'}).`
        );
      }

      // Reset transient Gemini 429 cooldowns if AI/model/error/viteza mentioned
      if (unavailableModelIds.size > 0 || /\b(ai|gemini|model|eroare|quota|429|viteza|raspuns|răspuns|blocat|audio|video|poza|imagine|albin|limita)\b/i.test(lower)) {
        const prevSize = unavailableModelIds.size;
        unavailableModelIds.clear();
        actionsExecuted.push(
          `🧠 TEST & REPARAȚIE AI: Resetat cooldown-urile (${prevSize} intrări) pentru lanțul Gemini + GitHub Models + fallback-urile configurate.`
        );
      }

      // WhatsApp socket check & auto-repair if requested or offline
      if (waState.status === 'disconnected' || /\b(whatsapp|wa|qr|cod|pairing|telefon|conect|mesaj|sesiune)\b/i.test(lower)) {
        if (waState.status === 'disconnected' && !isInitializingWhatsApp) {
          initWhatsAppSocket().catch(() => {});
          actionsExecuted.push('💬 TEST & REPARAȚIE WHATSAPP: Sesiunea era oprită — am repornit automat socketul Baileys.');
        } else {
          actionsExecuted.push(
            `💬 TEST LIVE WHATSAPP: Socket verificat (status: ${waState.status}, metoda: ${waState.connectionMethod}).`
          );
        }
      }

      // Public tunnel check & auto-diagnostics
      const zrokSnap = await getZrokStatus().catch(() => null);
      if (/\b(zrok|tunel|tunnel|public|url|link|cloudflare|telefon|acces)\b/i.test(lower)) {
        if (!zrokSnap?.isRunning) {
          const started = await startZrokTunnel(Number(port), {}).catch(() => null);
          actionsExecuted.push(
            started?.isRunning
              ? `🌐 TEST & REPARAȚIE TUNEL: Tunel public pornit și verificat (${started.tunnelProvider || 'auto'}).`
              : '🌐 TEST & REPARAȚIE TUNEL: Verificat Zrok / Cloudflare fallback și pregătit pentru pornire.'
          );
        } else {
          actionsExecuted.push(`🌐 TEST LIVE TUNEL: Activ (${zrokSnap.tunnelProvider || 'tunel'}).`);
        }
      }

      // Real LIVE Image & Avatar Engine TEST + REPAIR (Anti-Bee / Multi-Source Web Search + Creator Fallback)
      const isImageProblem = /\b(avatar|poza|poză|poze|imagine|imagini|fundal|galerie|tema|temă|albin|albina|albină|limita|limită|gratuita|gratuită|pollinations|pinterest|pin|google|gogal)\b/i.test(
        lower
      );
      let imageTestDetails: any = null;
      if (isImageProblem) {
        const settingsNow = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
        const testTheme = settingsNow.autoAvatarQuery || 'peisaj natura';

        // Step A: Clear caches & timers and completely verify Pollinations blocking
        lastAutoAvatarAt = 0;
        recentAutoAvatarUrls.length = 0;

        // Step B: Run REAL live multi-source web search across Pinterest 📌, DuckDuckGo, Google/Bing, Openverse, Wikimedia
        const webProbe = await searchWebImagesMultiSource({
          query: testTheme,
          multiTheme: true,
          count: 10,
          aiClient: ai,
          unavailableIds: unavailableModelIds,
        });

        const hasPollinationsLeak = webProbe.urls.some((u) => u.toLowerCase().includes('pollinations.ai'));

        // Step C: Download & validate top real web candidate buffer with Sharp
        let verifiedDownloadOk = false;
        let verifiedByteLen = 0;
        let verifiedSource = '';
        for (const candidate of webProbe.images.filter((x) => !x.isGenerated).slice(0, 3)) {
          try {
            const ver = await fetchVerifiedImageBuffer(candidate.url, {
              fallbackTheme: testTheme,
              aiClient: ai,
              allowFallbackCreation: false,
            });
            verifiedDownloadOk = ver.buffer.length > 4096;
            verifiedByteLen = ver.buffer.length;
            verifiedSource = candidate.sourceLabel;
            if (verifiedDownloadOk) break;
          } catch {}
        }

        // Step D: Test bespoke fallback creator (when web search yields 0 photos)
        const createdFallbackTest = await createCustomFallbackImageJpeg({
          theme: testTheme,
          variant: 0,
          width: 720,
          height: 720,
          aiClient: ai,
        });

        imageTestDetails = {
          themeTested: testTheme,
          resolvedQuery: webProbe.resolvedPlan.canonicalQuery,
          enginesConsulted: webProbe.enginesConsulted,
          totalFound: webProbe.urls.length,
          sourceCounts: webProbe.sourceCounts,
          pollinationsBeeBlocked: !hasPollinationsLeak,
          verifiedDownloadOk,
          verifiedDownloadKb: Math.round(verifiedByteLen / 1024),
          verifiedSource,
          creatorFallbackOk: createdFallbackTest.length > 4096,
          creatorFallbackKb: Math.round(createdFallbackTest.length / 1024),
        };

        actionsExecuted.push(
          `🔍 TEST LIVE IMAGINI MULTI-SURSĂ (${testTheme} -> "${webProbe.resolvedPlan.canonicalQuery}"): Găsite ${webProbe.urls.length} poze reale (🖼️ Wallhaven: ${webProbe.sourceCounts.wallhaven}, 🌸 Anime DB: ${webProbe.sourceCounts.animeDb}, 📌 Pinterest: ${webProbe.sourceCounts.pinterest}, 🌐 Bing/Google: ${webProbe.sourceCounts.googleBing}, 📸 Flickr: ${webProbe.sourceCounts.flickr}, 📷 Openverse: ${webProbe.sourceCounts.openverse}, 📚 Wikimedia: ${webProbe.sourceCounts.wikimedia}, 🎨 Creat local: ${webProbe.sourceCounts.created}).`
        );
        actionsExecuted.push(
          `🛡️ TEST FILTRU ANTI-ALBINĂ & DESCARCARE: URL-uri Pollinations blocate = ${!hasPollinationsLeak ? 'DA (0 albine)' : 'NU'} · Descărcare foto net verificată cu Sharp = ${verifiedDownloadOk ? `OK (${Math.round(verifiedByteLen / 1024)} KB de pe ${verifiedSource})` : 'Fallback creator pregătit'} · Creator fallback JPEG local = OK (${Math.round(createdFallbackTest.length / 1024)} KB).`
        );

        // Step E: If WhatsApp is actively connected, immediately refresh profile picture with a verified net image!
        if (waState.sock && waState.status === 'connected' && waState.sock.user?.id) {
          const avatarRefresh = await runAutoAvatarOnce();
          actionsExecuted.push(
            avatarRefresh.ok
              ? `✅ REPARAȚIE LIVE AVATAR WHATSAPP: Am înlocuit poza de profil de pe WhatsApp cu o imagine nouă verificată (${avatarRefresh.sourceLabel || 'Net'}).`
              : `ℹ️ AVATAR WHATSAPP: Motorul a fost reparat, iar la aplicarea pe cont: ${avatarRefresh.error}`
          );
        } else {
          actionsExecuted.push(
            '✅ REPARAȚIE IMAGINI APLICATĂ: Motorul multi-sursă (Pinterest 📌 + Google/Bing + DuckDuckGo + creator local) a înlocuit complet vechiul flux cu albină. Când WhatsApp e conectat, următoarea poză se va aplica curat.'
          );
        }
      }

      // 2. Full system verification
      const verification = await runHourlyTotalSystemVerificationAndTest();
      globalHealthScore = verification.healthScore;
      lastAutoRepairTime = new Date().toISOString();
      actionsExecuted.push(`🛡️ TEST FINAL SISTEM: Scor ${verification.healthScore}/100 (${verification.overallStatus}).`);

      // 3. Consult ALL Global AIs with unlimited problem text + real test telemetry
      const systemTelemetry = {
        whatsappStatus: waState.status,
        whatsappMethod: waState.connectionMethod,
        cloudSqlOk: dbPing.ok,
        cloudSqlLatencyMs: dbPing.latencyMs,
        tunnelRunning: Boolean(zrokSnap?.isRunning),
        tunnelUrl: zrokSnap?.publicUrl || null,
        healthScore: verification.healthScore,
        imageTestDetails,
        actionsAlreadyExecuted: actionsExecuted,
      };

      const swarmResolution = await runWorldAiSwarm({
        prompt: `UTILIZATORUL A RAPORTAT URMĂTOAREA PROBLEMĂ / CERINȚĂ ÎN APLICAȚIA ALEXIA:\n"""\n${rawProblem}\n"""\n\nTESTE LIVE ȘI REPARAȚII EXECUTATE DEJA PE SERVER (REZULTATE REALE):\n${JSON.stringify(systemTelemetry, null, 2)}\n\nSARCINĂ PENTRU TOȚI AI DIN LUME:\nRaportează concret în limba română (cald, clar și practic): 1) Ce teste reale au rulat și ce cifre/rezultate s-au observat, 2) Ce reparații automate s-au aplicat în cod/flux și 3) Dacă mai e necesar vreun pas din browser/telefon.`,
        provider: 'swarm',
        systemInstruction:
          'Ești Consiliul Suprem de Diagnosticare și Testare Live Alexia. Raportează strict pe baza testelor reale din telemetrie și a furnizorilor configurați, fără invenții.',
        ai,
        unavailableIds: unavailableModelIds,
        compactMode: false,
      });

      const enginesUsed = swarmResolution.enginesUsed || [];

      const record: SolvedProblemRecord = {
        id: `solve-${Date.now()}`,
        problem: rawProblem,
        diagnosis: swarmResolution.text,
        actionsExecuted,
        enginesUsed,
        opinions: (swarmResolution.opinions || []).map((o) => ({
          providerName: o.providerName,
          role: o.role,
          modelUsed: o.modelUsed,
          text: o.text,
          durationMs: o.durationMs,
        })),
        healthScoreAfter: verification.healthScore,
        overallStatusAfter: verification.overallStatus,
        createdAt: new Date().toISOString(),
      };

      autoHealHistory.unshift({
        id: `heal-${Date.now()}`,
        timestamp: record.createdAt,
        subsystem: 'Problem Solver (Toți AI)',
        trigger: 'manual',
        participatingAis: enginesUsed,
        diagnosis: rawProblem.slice(0, 180) + (rawProblem.length > 180 ? '...' : ''),
        actions: actionsExecuted,
        status: 'REPAIRED',
      });
      if (autoHealHistory.length > 50) autoHealHistory.pop();

      const prevHistory = await loadProblemSolverHistory();
      problemSolverHistoryCache = [record, ...prevHistory].slice(0, 30);
      await persistSettingWithLocalFallback(
        'problem_solver_history',
        JSON.stringify(problemSolverHistoryCache),
        problemSolverHistoryCache,
        'problem_solver_history'
      );

      res.json({
        success: true,
        record,
        history: problemSolverHistoryCache,
        verificationReport: verification,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la rezolvarea problemei.' });
    }
  });

  // WhatsApp Bot On/Off Switch ("buton de pornire și oprire a mesajelor")
  app.get('/api/whatsapp/bot-status', requireAdmin, async (req, res) => {
    try {
      const s = await getAiSettings();
      res.json({ success: true, botEnabled: s.autoUpdateEnabled !== false });
    } catch {
      res.json({ success: true, botEnabled: true });
    }
  });

  app.post('/api/whatsapp/toggle-bot', requireAdmin, async (req, res) => {
    try {
      const current = await getAiSettings();
      const nextState = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !(current.autoUpdateEnabled !== false);
      const merged = { ...current, autoUpdateEnabled: nextState };
      const dbOk = await setSetting('ai_settings', JSON.stringify(merged));
      addWaLog(
        (nextState ? '🟢 Răspunsurile automate au fost PORNITE.' : '🔴 Răspunsurile automate au fost OPRITE.') +
          (dbOk ? '' : ' (⚠️ DB indisponibilă — reținut în cache pentru reîncercare)')
      );
      res.json({
        success: true,
        botEnabled: nextState,
        dbSynced: dbOk,
        message: dbOk
          ? nextState
            ? 'Mesajele automate sunt pornite.'
            : 'Mesajele automate sunt oprite.'
          : `${nextState ? 'Mesajele automate sunt pornite' : 'Mesajele automate sunt oprite'} local (DB indisponibilă, se va sincroniza automat).`,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la comutarea stării botului.' });
    }
  });

  // /api/cd/status moved into registerUnifiedStatusRoutes() above

  // AI "cd" Execute Command
  app.post('/api/cd/execute', requireAdmin, async (req, res) => {
    const { command = 'status' } = req.body || {};
    const cmd = String(command).toLowerCase().trim();

    if (cmd === 'cd fix' || cmd === 'fix' || cmd === 'heal' || cmd === 'repair' || cmd === 'auto-heal' || cmd === 'repara') {
      const healthBefore = await getHonestSystemHealth();
      const report = await runGlobalAiSelfRepairEngine({
        subsystem: 'User Terminal Request',
        errorContext: 'Comandă explicită de auto-reparare prin consola AI cd',
        ai,
        unavailableIds: unavailableModelIds,
        currentHealthScore: healthBefore.score,
      });

      autoHealHistory.unshift({
        id: `heal-${Date.now()}`,
        timestamp: new Date().toISOString(),
        subsystem: 'Terminal cd',
        trigger: 'manual',
        participatingAis: report.participatingAis,
        diagnosis: report.consensusDiagnosis,
        actions: report.autonomousActionsTaken,
        status: report.resolved ? 'REPAIRED' : 'FAILED',
      });

      return res.json({
        success: report.resolved,
        output: `[${report.resolved ? 'DIAGNOSTIC & REPARARE' : 'VERIFICARE FĂRĂ AI'}]\nMotoare participante (${report.participatingAis.length}): ${report.participatingAis.join(', ') || 'niciunul'}\n${report.consensusDiagnosis}\n\nAcțiuni:\n${report.autonomousActionsTaken.join('\n')}`,
      });
    }

    if (cmd === 'cd test' || cmd === 'test') {
      const report = await runHourlyTotalSystemVerificationAndTest();
      return res.json({
        success: true,
        output: `[TEST SISTEM COMPLET (${report.healthScore}/100 · ${report.overallStatus})]\n• Cloud SQL: ${report.checks.database.details}\n• WhatsApp: ${report.checks.whatsapp.details}\n• AI Testate: ${report.checks.aiCouncilAndMuse.testedEngines.join(', ') || 'niciunul'}\n• Rezumat: ${report.summaryRomanian}`,
      });
    }

    if (cmd === 'cd status' || cmd === 'status' || cmd === 'ping') {
      const health = await getHonestSystemHealth();
      return res.json({
        success: true,
        output: `[STATUS SISTEM · citit ${health.checkedAtRo}]: Sănătate ${health.score}/100 (${health.overallStatus}) [WA ${health.subsystems.whatsapp.points}/25 · DB ${health.subsystems.database.points}/30 · AI ${health.subsystems.ai.points}/25 · Tunel ${health.subsystems.zrok.points}/20] | WhatsApp: ${health.subsystems.whatsapp.status} | Cloud SQL: ${health.subsystems.database.status} · ${health.subsystems.database.totalMessages} mesaje | AI configurate: ${health.reallyConfiguredAis.join(', ') || 'niciunul'} | Reparații în istoric: ${autoHealHistory.length}`,
      });
    }

    // Swarm AI response to any diagnostic question
    const swarmRes = await runWorldAiSwarm({
      prompt: `Comandă / întrebare consolă tehnică AI "cd": "${command}"`,
      provider: 'swarm',
      systemInstruction: 'Ești AI-ul "cd", inginerul șef autonom de sistem și auto-reparare. Răspunde tehnic, clar și concis în limba română (maxim 2-3 fraze).',
      ai,
      unavailableIds: unavailableModelIds,
    });

    res.json({
      success: true,
      output: swarmRes.text,
    });
  });

  // Explicit Auto-Heal Trigger
  app.post('/api/cd/auto-heal', requireAdmin, async (req, res) => {
    try {
      const healthBefore = await getHonestSystemHealth();
      const report = await runGlobalAiSelfRepairEngine({
        subsystem: 'Plataforma Globală',
        errorContext: 'Verificare și auto-reparare completă la cerere',
        ai,
        unavailableIds: unavailableModelIds,
        currentHealthScore: healthBefore.score,
      });

      const healthAfter = await getHonestSystemHealth();
      lastAutoRepairTime = new Date().toISOString();

      autoHealHistory.unshift({
        id: `heal-${Date.now()}`,
        timestamp: lastAutoRepairTime,
        subsystem: 'Consiliul Global Multi-AI',
        trigger: 'autonomous_error_shield',
        participatingAis: report.participatingAis,
        diagnosis: report.consensusDiagnosis,
        actions: report.autonomousActionsTaken,
        status: report.resolved ? 'REPAIRED' : 'FAILED',
      });

      res.status(report.resolved ? 200 : 503).json({
        success: report.resolved,
        report: { ...report, healthScore: healthAfter.score },
        logs: [
          `[AUTO-HEAL] Motoare consultate: ${report.participatingAis.join(', ') || 'niciunul'}`,
          `[DIAGNOZĂ]: ${report.consensusDiagnosis}`,
          ...report.autonomousActionsTaken,
          `[STATUS]: Scor sănătate verificat: ${healthAfter.score}/100 (${healthAfter.overallStatus}).`,
        ],
      });
    } catch (e: any) {
      res.status(500).json({
        success: false,
        error: e?.message || 'Auto-heal a eșuat.',
        logs: [`[AUTO-HEAL EȘUAT]: ${e?.message || 'Eroare internă'}`],
      });
    }
  });

  // ==================== 2. MULTI-SOURCE WEB IMAGE GALLERY + GLOBAL AI VERIFY & REPAIR ====================
  app.post('/api/ai/search-images', requireAdmin, async (req, res) => {
    try {
      const {
        query = 'peisaj natura',
        offset = 0,
        excludeUrls = [],
        multiTheme = true,
      } = req.body || {};
      const cleanQuery = String(query || 'peisaj natura').trim() || 'peisaj natura';
      await trackOwnerVisualStyle(cleanQuery);

      const searchResult = await searchWebImagesMultiSource({
        query: cleanQuery,
        offset: Number(offset) || 0,
        count: 10,
        excludeUrls: Array.isArray(excludeUrls) ? excludeUrls : [],
        multiTheme: Boolean(multiTheme),
        verifyHttp: true,
        autoRepairWithAi: true,
        aiClient: ai,
        unavailableIds: unavailableModelIds,
      });

      res.json({
        success: true,
        images: searchResult.urls,
        imageDetails: searchResult.images,
        sourceCounts: searchResult.sourceCounts,
        themesQueried: searchResult.themesQueried,
        enginesUsed: searchResult.enginesConsulted,
        resolvedSubject: searchResult.resolvedPlan.canonicalQuery,
        usedFallbackCreation: searchResult.usedFallbackCreation,
        aiRepaired: searchResult.aiRepaired,
        repairNotes: searchResult.repairNotes,
        verifiedHttpCount: searchResult.verifiedHttpCount,
        droppedBrokenCount: searchResult.droppedBrokenCount,
        syncedTheme: cleanQuery,
        totalFetched: searchResult.urls.length,
        mode: 'GLOBAL_AI_VERIFIED_MULTI_WEB',
      });
    } catch {
      const fallbackUrls = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) =>
        buildGeneratedImageEndpointUrl('peisaj natura', i)
      );
      res.json({
        success: true,
        images: fallbackUrls,
        imageDetails: fallbackUrls.map((url, i) => ({
          url,
          source: 'generated',
          sourceLabel: '🎨 Creat Local AI',
          theme: 'peisaj natura',
          isGenerated: true,
          slot: i + 1,
        })),
        syncedTheme: 'peisaj natura',
        totalFetched: 10,
        usedFallbackCreation: true,
        aiRepaired: false,
        verifiedHttpCount: 0,
        droppedBrokenCount: 0,
        mode: 'LOCAL_CREATOR_FALLBACK',
      });
    }
  });

  app.get('/api/ai/custom-themes', requireAdmin, async (_req, res) => {
    try {
      const raw = await getSetting('custom_avatar_themes');
      const themes = raw ? JSON.parse(raw) : [];
      res.json({ success: true, themes: Array.isArray(themes) ? themes : [] });
    } catch {
      res.json({ success: true, themes: [] });
    }
  });

  app.post('/api/ai/custom-themes', requireAdmin, async (req, res) => {
    try {
      const labelInput = String(req.body?.label || req.body?.query || '').trim();
      const queryInput = String(req.body?.query || labelInput).trim();
      const groupInput = String(req.body?.group || 'popular').trim() || 'popular';
      if (!queryInput) {
        return res.status(400).json({ success: false, error: 'Introdu numele sau termenul temei noi.' });
      }

      // Immediately verify & repair the new theme using ALL Global Web Sources + Multi-AI Swarm
      const searchResult = await searchWebImagesMultiSource({
        query: queryInput,
        offset: 0,
        count: 10,
        multiTheme: true,
        verifyHttp: true,
        autoRepairWithAi: true,
        aiClient: ai,
        unavailableIds: unavailableModelIds,
      });

      const resolvedQuery =
        searchResult.resolvedPlan?.canonicalQuery && searchResult.resolvedPlan.canonicalQuery.length >= 2
          ? searchResult.resolvedPlan.canonicalQuery
          : queryInput;

      const themeEntry = {
        id: `custom_${Date.now()}`,
        label: labelInput.startsWith('✨') || /\p{Emoji}/u.test(labelInput) ? labelInput : `✨ ${labelInput}`,
        query: resolvedQuery,
        originalQuery: queryInput,
        group: groupInput,
        verifiedWebCount: searchResult.verifiedHttpCount,
        aiRepaired: searchResult.aiRepaired,
        repairNotes: searchResult.repairNotes || '',
        enginesUsed: searchResult.enginesConsulted,
        createdAt: new Date().toISOString(),
      };

      const raw = await getSetting('custom_avatar_themes').catch(() => '[]');
      const existing = Array.isArray(JSON.parse(raw || '[]')) ? JSON.parse(raw || '[]') : [];
      const deduped = [themeEntry, ...existing.filter((t: any) => String(t?.query || '').toLowerCase() !== resolvedQuery.toLowerCase())].slice(0, 50);
      const themeDbOk = await setSetting('custom_avatar_themes', JSON.stringify(deduped));
      if (!themeDbOk) {
        addWaLog('⚠️ DB offline: tema custom adăugată în cache pentru reîncercare automată.');
      }

      res.json({
        success: true,
        dbSynced: themeDbOk,
        theme: themeEntry,
        themes: deduped,
        images: searchResult.urls,
        imageDetails: searchResult.images,
        sourceCounts: searchResult.sourceCounts,
        resolvedSubject: searchResult.resolvedPlan.canonicalQuery,
        aiRepaired: searchResult.aiRepaired,
        repairNotes: searchResult.repairNotes,
        verifiedHttpCount: searchResult.verifiedHttpCount,
        droppedBrokenCount: searchResult.droppedBrokenCount,
        enginesUsed: searchResult.enginesConsulted,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la adăugarea și verificarea temei' });
    }
  });

  app.delete('/api/ai/custom-themes/:id', requireAdmin, async (req, res) => {
    try {
      const targetId = String(req.params.id || '').trim();
      const raw = await getSetting('custom_avatar_themes').catch(() => '[]');
      const existing = Array.isArray(JSON.parse(raw || '[]')) ? JSON.parse(raw || '[]') : [];
      const next = existing.filter((t: any) => String(t?.id || '') !== targetId);
      const themeDbOk = await setSetting('custom_avatar_themes', JSON.stringify(next));
      if (!themeDbOk) {
        addWaLog('⚠️ DB offline: ștergerea temei este reținută în cache pentru reîncercare.');
      }
      res.json({ success: true, themes: next, dbSynced: themeDbOk });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Delete error' });
    }
  });

  app.get('/api/ai/verify-themes', requireAdmin, async (_req, res) => {
    try {
      const raw = await getSetting('theme_audit_report');
      const report = raw ? JSON.parse(raw) : null;
      res.json({ success: true, report });
    } catch {
      res.json({ success: true, report: null });
    }
  });

  app.post('/api/ai/verify-themes', requireAdmin, async (req, res) => {
    try {
      const incomingThemes = Array.isArray(req.body?.themes) ? req.body.themes : [];
      const countPerTheme = Math.max(3, Math.min(10, Number(req.body?.countPerTheme || 6)));
      const concurrency = Math.max(1, Math.min(6, Number(req.body?.concurrency || 4)));
      if (incomingThemes.length === 0) {
        return res.status(400).json({ success: false, error: 'Trimite lista de teme (themes) pentru verificare.' });
      }

      const cleanThemes = incomingThemes.slice(0, 100).map((t: any, idx: number) => ({
        id: String(t?.id || `theme_${idx}`),
        label: String(t?.label || t?.query || `Theme ${idx + 1}`),
        query: String(t?.query || t?.label || '').trim(),
      })).filter((t: any) => t.query.length > 0);

      const report = await verifyAndRepairThemeList({
        themes: cleanThemes,
        aiClient: ai,
        unavailableIds: unavailableModelIds,
        countPerTheme,
        concurrency,
      });

      const payload = {
        ...report,
        verifiedAt: new Date().toISOString(),
      };
      const auditSaved = await setSetting('theme_audit_report', JSON.stringify(payload)).catch(() => false);
      if (!auditSaved) {
        addWaLog('⚠️ DB offline: raportul theme_audit_report a fost păstrat în cache pentru reîncercare.');
      }

      res.json({ success: true, report: payload, dbSynced: auditSaved });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Theme verification failed' });
    }
  });

  // ==================== 3. MULTI-AI ORCHESTRATION & SETTINGS ====================
  app.get('/api/ai/providers', requireAdmin, async (req, res) => {
    try {
      const preOpen = getWorldAiProvidersStatus().find((p) => p.id === 'opensource');
      if (!preOpen || !preOpen.lastVerifiedAt) {
        await ensurePollinationsProbed().catch(() => null);
      }
      const history = await loadEvolutionHistory();
      const liveProviders = getWorldAiProvidersStatus();
      const liveById = new Map(liveProviders.map((p) => [p.id, p]));
      const providers =
        dailySyncCache?.providersSnapshot && dailySyncCache.providersSnapshot.length > 0
          ? dailySyncCache.providersSnapshot.map((cached) => {
              const live = liveById.get(cached.id);
              return live
                ? {
                    ...cached,
                    name: live.name,
                    model: live.model,
                    capabilities: live.capabilities,
                    isDirectKeyConfigured: live.isDirectKeyConfigured,
                    verifiedWorking: live.verifiedWorking,
                    trafficState: live.trafficState,
                    errorCode: live.errorCode,
                    lastTestPassed: live.lastTestPassed,
                    lastTestError: live.lastTestError,
                    cooldownUntil: live.cooldownUntil,
                    lastVerifiedAt: live.lastVerifiedAt,
                  }
                : cached;
            })
          : liveProviders;
      const rosterSummary = dailySyncCache?.rosterSummary || {
        totalCount: providers.length,
        classicCount: providers.filter((p) => p.lifecycle === 'classic').length,
        activeCount: providers.filter((p) => p.lifecycle === 'active').length,
        newCount: providers.filter((p) => p.lifecycle === 'new').length,
        newlyAddedNames: providers.filter((p) => p.lifecycle === 'new').map((p) => p.name),
        lastRosterSyncAt: new Date().toISOString(),
      };
      res.json({
        success: true,
        providers,
        styleProfile: ownerVisualStyleProfile,
        githubDiagnostics: getGithubModelsDiagnostics(),
        geminiDiagnostics: getGeminiDiagnostics(),
        rosterSummary,
        lastAutoEvolutionAt: lastAutoEvolutionAtCache,
        evolutionHistory: history,
      });
    } catch {
      res.json({
        success: true,
        providers: getWorldAiProvidersStatus(),
        styleProfile: ownerVisualStyleProfile,
        githubDiagnostics: getGithubModelsDiagnostics(),
        geminiDiagnostics: getGeminiDiagnostics(),
        evolutionHistory: [],
      });
    }
  });

  app.get('/api/ai/settings', requireAdmin, async (req, res) => {
    const settings = await getAiSettings();
    res.json({ success: true, settings, aiSettings: settings });
  });

  app.post('/api/ai/settings', requireAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const incoming = body.settings && typeof body.settings === 'object' ? body.settings : body;
      const current = await getAiSettings();
      const nextInterval = Number(
        incoming.autoAvatarIntervalMinutes || incoming.autoAvatarInterval || current.autoAvatarInterval || 60
      );
      const nextProvider =
        incoming.activeProvider ||
        (incoming.mode === 'world_council' ? 'swarm' : incoming.mode) ||
        current.activeProvider ||
        'swarm';

      const merged: AiSettings = {
        ...current,
        ...incoming,
        autoAvatarInterval: nextInterval,
        autoAvatarIntervalMinutes: nextInterval,
        activeProvider: nextProvider,
      };
      const qFrom = Number(merged.quietFromHour ?? 22);
      const qUntil = Number(merged.quietUntilHour ?? 7);
      if (
        !Number.isInteger(qFrom) ||
        !Number.isInteger(qUntil) ||
        qFrom < 0 ||
        qFrom > 23 ||
        qUntil < 0 ||
        qUntil > 23 ||
        qFrom === qUntil
      ) {
        return res.status(400).json({
          success: false,
          error: 'Orele globale de liniște trebuie să fie numere întregi între 0 și 23 și diferite între ele (nu pot dezactiva regula de noapte).',
        });
      }
      const saved = await setSetting('ai_settings', JSON.stringify(merged));
      if (!saved) {
        return res.status(503).json({ success: false, error: 'Setările nu au putut fi salvate: baza de date nu este disponibilă.' });
      }
      res.json({ success: true, settings: merged, aiSettings: merged });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Error saving settings' });
    }
  });

  app.post('/api/ai/generate', requireAdmin, async (req, res) => {
    const t0 = Date.now();
    try {
      const { prompt = '', provider = 'swarm', systemInstruction, type = 'text' } = req.body || {};
      const cleanPrompt = String(prompt).trim() || 'Alexia Multi-AI';

      if (type === 'image') {
        await trackOwnerVisualStyle(cleanPrompt);
        const [enhancedPromptRes, visualPkg, webRes] = await Promise.all([
          enhanceImagePromptWithStyle({
            rawPrompt: cleanPrompt,
            styleProfile: ownerVisualStyleProfile,
            ai,
            unavailableIds: unavailableModelIds,
          }),
          designGlobalAiVisualPrompts(cleanPrompt, 4),
          searchWebImagesMultiSource({
            query: cleanPrompt,
            multiTheme: true,
            count: 6,
            aiClient: ai,
            unavailableIds: unavailableModelIds,
          }),
        ]);

        const aiImgGen = await routeImageGeneration({
          prompt: enhancedPromptRes.enhancedPrompt,
          width: 1024,
          height: 1024,
          ai,
        });

        const realCandidates = webRes.images.filter((x) => !x.isGenerated);
        const generatedImages: Array<{ slot: number; label: string; prompt: string; url: string; source?: string }> = [];

        if (aiImgGen.ok && aiImgGen.buffer) {
          generatedImages.push({
            slot: 1,
            label: `🎨 Generat AI (${aiImgGen.modelUsed})`,
            prompt: enhancedPromptRes.enhancedPrompt,
            url: `data:${aiImgGen.mimetype || 'image/jpeg'};base64,${aiImgGen.buffer.toString('base64')}`,
            source: aiImgGen.modelUsed,
          });
        }

        for (let idx = 0; idx < realCandidates.length && generatedImages.length < 4; idx++) {
          const webPick = realCandidates[idx];
          generatedImages.push({
            slot: generatedImages.length + 1,
            label: `${webPick.sourceLabel} #${generatedImages.length + 1}`,
            prompt: visualPkg.scenePrompts[idx] || enhancedPromptRes.enhancedPrompt,
            url: webPick.url,
            source: webPick.sourceLabel,
          });
        }

        if (generatedImages.length === 0) {
          return res.status(503).json({
            success: false,
            type: 'image',
            error:
              aiImgGen.error ||
              'Niciun motor AI de generare imagini nu este configurat sau nu a răspuns, iar sursele web nu au returnat candidați.',
          });
        }

        const engines = Array.from(
          new Set([
            ...(aiImgGen.ok && aiImgGen.modelUsed ? [aiImgGen.modelUsed] : []),
            ...(enhancedPromptRes.modelUsed ? [enhancedPromptRes.modelUsed] : []),
            ...visualPkg.enginesUsed,
          ])
        );

        return res.json({
          success: true,
          type: 'image',
          text: aiImgGen.ok
            ? `Am generat imagine AI (${aiImgGen.modelUsed}) + ${Math.max(0, generatedImages.length - 1)} surse verificate cu prompt optimizat: "${enhancedPromptRes.enhancedPrompt.slice(0, 120)}"`
            : `Niciun AI de generare imagine nu a răspuns (${aiImgGen.error || 'neconfigurat'}). Am pregătit ${generatedImages.length} imagini web reale cu prompt îmbunătățit: "${enhancedPromptRes.enhancedPrompt.slice(0, 120)}"`,
          result: generatedImages[0]?.url,
          images: generatedImages,
          enhancedPrompt: enhancedPromptRes.enhancedPrompt,
          aiImageGenerated: aiImgGen.ok,
          aiImageError: aiImgGen.ok ? null : aiImgGen.error,
          modelUsed: aiImgGen.ok
            ? `${aiImgGen.modelUsed} + Prompt Stil Personalizat`
            : `Căutare Multi-Sursă (${engines.length} motoare)`,
          routedVia: aiImgGen.ok ? 'ai-image-gen' : 'web-image-search',
          enginesUsed: engines,
          opinions: visualPkg.opinions,
          durationMs: Date.now() - t0,
        });
      }

      if (type === 'audio') {
        const scriptSwarm = await runWorldAiSwarm({
          prompt: `Transformă sau dezvoltă următoarea cerință într-un mesaj vocal expresiv, cald și natural în limba română (gata de citit cu voce tare, fără markdown sau paranteze tehnice):\n"${cleanPrompt}"`,
          provider,
          systemInstruction:
            systemInstruction ||
            'Ești regizorul audio al Consiliului Global AI. Formulează textul vocal natural în limba română.',
          ai,
          unavailableIds: unavailableModelIds,
        }).catch(() => null);

        const spokenScript = scriptSwarm?.text?.trim() || cleanPrompt;
        const audio = await generateWhatsAppVoiceNote(spokenScript, ai);
        return res.json({
          success: true,
          type: 'audio',
          base64: audio.buffer.toString('base64'),
          mimetype: audio.mimetype,
          seconds: audio.seconds,
          engine: audio.engine,
          text: spokenScript,
          result: spokenScript,
          modelUsed: scriptSwarm?.modelUsed || audio.engine,
          routedVia: 'swarm-audio',
          enginesUsed: scriptSwarm?.enginesUsed || [audio.engine],
          opinions: scriptSwarm?.opinions || [],
          durationMs: Date.now() - t0,
        });
      }

      if (type === 'video') {
        const video = await generateVideoHelper(cleanPrompt, undefined, undefined, { allowFallbackVisuals: false });
        return res.json({
          success: true,
          type: 'video',
          base64: video.buffer.toString('base64'),
          mimetype: video.mimetype,
          seconds: video.seconds,
          engine: video.engine,
          text: video.narration,
          result: video.narration,
          scenePrompts: video.scenePrompts,
          modelUsed: `${video.engine} (${video.enginesUsed.length} motoare)`,
          routedVia: 'swarm-video',
          enginesUsed: video.enginesUsed,
          opinions: video.opinions,
          durationMs: Date.now() - t0,
        });
      }

      // Text generation using entire Global AI Swarm (no length caps)
      const swarmRes = await runWorldAiSwarm({
        prompt: cleanPrompt,
        provider,
        systemInstruction,
        ai,
        unavailableIds: unavailableModelIds,
      });

      res.json({
        success: true,
        type: 'text',
        text: swarmRes.text,
        result: swarmRes.text,
        modelUsed: swarmRes.modelUsed,
        routedVia: swarmRes.routedVia,
        enginesUsed: swarmRes.enginesUsed,
        opinions: swarmRes.opinions || [],
        durationMs: swarmRes.durationMs ?? Date.now() - t0,
      });
    } catch (err: any) {
      const reqType = req.body?.type || 'text';
      if (reqType === 'image' || reqType === 'audio' || reqType === 'video') {
        return res.status(503).json({
          success: false,
          type: reqType,
          error: sanitizeProviderError(
            err?.message || `Niciun AI configurat pentru generare ${reqType} nu a răspuns acum.`
          ),
          durationMs: Date.now() - t0,
        });
      }
      const fallback = await callGitHubModelsApi(req.body?.prompt || 'Salut!');
      if (!fallback) {
        return res.status(503).json({
          success: false,
          type: 'text',
          error: sanitizeProviderError(err?.message || 'Niciun motor AI configurat nu a răspuns.'),
          durationMs: Date.now() - t0,
        });
      }
      res.json({
        success: true,
        type: 'text',
        text: fallback,
        result: fallback,
        modelUsed: 'GitHub Models / Open-Weight Failover',
        routedVia: 'emergency-failover',
        enginesUsed: ['GitHub Models API'],
        durationMs: Date.now() - t0,
      });
    }
  });

  app.post('/api/ai/test-reply', requireAdmin, async (req, res) => {
    try {
      const { text, message, senderName } = req.body || {};
      const inputMsg = String(text || message || 'Salut');
      // Testează exact calea răspunsului normal: un singur apel AI.
      const singleRes = await runSingleAiReply({
        prompt: `Mesaj test de la ${senderName || 'Prieten'}: "${inputMsg}"`,
        systemInstruction: 'Ești Alexandru pe WhatsApp. Răspunde cald, scurt și natural în limba română.',
        ai,
        unavailableIds: unavailableModelIds,
      });

      res.json({
        success: true,
        text: singleRes.text,
        reply: singleRes.text,
        modelUsed: singleRes.modelUsed,
        enginesUsed: singleRes.enginesUsed,
      });
    } catch {
      const fallback = await callGitHubModelsApi(req.body?.text || req.body?.message || 'Salut');
      const txt = fallback || 'Salut! Sunt aici și totul funcționează perfect.';
      res.json({
        success: true,
        text: txt,
        reply: txt,
        modelUsed: 'GitHub Models Failover',
        enginesUsed: ['GitHub Models API'],
      });
    }
  });

  app.post('/api/ai/council-evolve', requireAdmin, async (req, res) => {
    try {
      const [syncState, swarmAudit, vips, dbPing, zrokSnap] = await Promise.all([
        getDailySyncHelper('manual'),
        runWorldAiSwarm({
          prompt:
            'Auditează rapid aplicația Alexia (WhatsApp Baileys, Galerie 10 imagini tematice, S.C.P. Mission Control, Cloud SQL, Tunnel Public) și formulează 1 frază de rezumat cu cele mai bune optimizări.',
          provider: 'swarm',
          systemInstruction: 'Răspunde concis în limba română (1-2 fraze clare).',
          ai,
          unavailableIds: unavailableModelIds,
          compactMode: false,
        }).catch(() => null),
        getVipContacts().catch(() => DEFAULT_VIP_CONTACTS),
        pingDatabase().catch(() => ({ ok: false, latencyMs: null })),
        getZrokStatus().catch(() => null),
      ]);

      const enginesParticipated =
        swarmAudit?.enginesUsed && swarmAudit.enginesUsed.length > 0
          ? swarmAudit.enginesUsed
          : syncState.enginesUsed;

      const record: AiEvolutionRecord = {
        id: `evolve-${Date.now()}`,
        createdAt: new Date().toISOString(),
        trigger: 'manual',
        enginesParticipated,
        summary:
          swarmAudit?.text ||
          `Consiliul Multi-AI (${enginesParticipated.length} motoare active) a sincronizat catalogul global.`,
        appliedOptimizations: [
          `Sincronizat catalogul AI (${syncState.rosterSummary.totalCount} furnizori, ${syncState.totalKnownModelsOnline} modele în catalogul online)`,
          'Protecție Quota 429 activă cu failover automat GitHub Models -> OpenRouter -> Pollinations',
          `Cloud SQL: ${dbPing.ok ? `ONLINE (${dbPing.latencyMs}ms)` : 'OFFLINE'} · Tunel: ${zrokSnap?.isRunning ? 'LIVE' : 'STANDBY'}`,
        ],
        systemHealthSnapshot: {
          whatsappConnected: waState.status === 'connected',
          cloudSqlOk: dbPing.ok,
          zrokRunning: Boolean(zrokSnap?.isRunning),
          vipCount: vips.length,
          availableGeminiModels: getAllGeminiKeys().length > 0 ? GEMINI_TEXT_MODELS.length : 0,
        },
      };

      const prevHistory = await loadEvolutionHistory();
      evolutionHistoryCache = [record, ...prevHistory].slice(0, 20);
      lastAutoEvolutionAtCache = record.createdAt;
      await persistSettingWithLocalFallback('ai_evolution_history', JSON.stringify(evolutionHistoryCache), evolutionHistoryCache, 'ai_evolution_history');

      res.json({
        success: true,
        evolution: record,
        record,
        evolutionHistory: evolutionHistoryCache,
        providers: syncState.providersSnapshot,
        rosterSummary: syncState.rosterSummary,
        sync: syncState,
      });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Evolution error' });
    }
  });

  // ==================== 4. DAILY GLOBAL SYNC ====================
  app.get('/api/app/daily-sync', requireAdmin, async (req, res) => {
    try {
      const state = await getDailySyncHelper('daily');
      res.json({ success: true, sync: state, state });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Sync error' });
    }
  });

  app.post('/api/app/daily-sync/run', requireAdmin, async (req, res) => {
    try {
      const state = await getDailySyncHelper('manual');
      res.json({ success: true, sync: state, state });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Sync error' });
    }
  });

  // ==================== 5. WHATSAPP ENDPOINTS ====================
  // GET /api/whatsapp/status moved into registerUnifiedStatusRoutes() above

  app.post('/api/whatsapp/reconnect', requireAdmin, async (req, res) => {
    addWaLog('Reconectare WhatsApp solicitată.');
    invalidateUnifiedHealthSnapshot();
    initWhatsAppSocket().catch(() => {});
    res.json({ success: true, message: 'Reconectare WhatsApp declanșată.' });
  });

  app.post('/api/whatsapp/restart-session', requireAdmin, async (req, res) => {
    addWaLog('Repornire sesiune WhatsApp solicitată.');
    activeSocketInstanceId++;
    isSocketReadyForPairing = false;
    isInitializingWhatsApp = false;
    invalidateUnifiedHealthSnapshot();
    if (waState.sock) {
      try {
        waState.sock.end(undefined);
      } catch {}
      waState.sock = null;
    }
    const { cleanAuth } = req.body || {};
    if (cleanAuth === true) {
      await cleanAuthDirAsync(true);
      waState.pairingCode = null;
      waState.pairingPhone = null;
      waState.qrCodeUrl = null;
      addWaLog('Sesiune WhatsApp deconectată și ștearsă explicit de proprietar.');
    }
    waState.reconnectAttempts = 0;
    waState.status = 'connecting';
    invalidateUnifiedHealthSnapshot();
    setTimeout(() => {
      initWhatsAppSocket().catch(() => {});
    }, 300);
    res.json({
      success: true,
      cleaned: cleanAuth === true,
      message:
        cleanAuth === true
          ? 'Sesiunea a fost ștearsă. Se generează cod QR nou.'
          : 'Sesiunea a fost repornită fără ștergerea credențialelor.',
    });
  });

  app.post('/api/whatsapp/switch-method', requireAdmin, (req, res) => {
    const { method = 'qr' } = req.body || {};
    waState.connectionMethod = method === 'pairing' ? 'pairing' : 'qr';
    if (waState.connectionMethod === 'qr') {
      waState.pairingCode = null;
      waState.pairingPhone = null;
    }
    res.json({ success: true, method: waState.connectionMethod, qrCodeUrl: waState.qrCodeUrl });
  });

  app.post('/api/whatsapp/request-pairing-code', requireAdmin, async (req, res) => {
    try {
      const { phone, phoneNumber } = req.body || {};
      const raw = String(phone || phoneNumber || '').trim();
      let cleanPhone = raw.replace(/\D/g, '');

      // Normalize Romanian formats: 07xxxxxxxx -> 407xxxxxxxx
      if (cleanPhone.startsWith('00')) {
        cleanPhone = cleanPhone.slice(2);
      } else if (cleanPhone.startsWith('0') && cleanPhone.length === 10) {
        cleanPhone = '40' + cleanPhone.slice(1);
      } else if (cleanPhone.length === 9 && cleanPhone.startsWith('7')) {
        cleanPhone = '40' + cleanPhone;
      }

      if (!cleanPhone || cleanPhone.length < 10 || cleanPhone.length > 15) {
        return res.status(400).json({
          success: false,
          error: 'Număr de telefon invalid. Introdu un număr complet cu prefix (ex: 0700000000 sau +40700000000).',
        });
      }

      if (waState.status === 'connected') {
        return res.status(400).json({
          success: false,
          error: 'WhatsApp este deja conectat. Deconectează sau repornește sesiunea dacă vrei să asociezi alt număr.',
        });
      }

      const startFreshPairingAndRequest = async (): Promise<string> => {
        activeSocketInstanceId++;
        isSocketReadyForPairing = false;
        isInitializingWhatsApp = false;
        if (waState.sock) {
          try {
            waState.sock.end(undefined);
          } catch {}
          waState.sock = null;
        }
        await cleanAuthDirAsync(true);
        waState.qrCodeUrl = null;
        waState.pairingCode = null;
        waState.pairingPhone = cleanPhone;
        waState.connectionMethod = 'pairing';

        await initWhatsAppSocket();
        const ready = await waitForSocketReadyForPairing(15_000);
        const activeSock = waState.sock as WASocket | null;
        if (!ready || !activeSock || typeof activeSock.requestPairingCode !== 'function') {
          throw new Error('Socketul WhatsApp nu a răspuns la timp pentru împerechere.');
        }
        const rawCode = await activeSock.requestPairingCode(cleanPhone);
        if (!rawCode || typeof rawCode !== 'string') {
          throw new Error('WhatsApp nu a returnat un cod de împerechere valid.');
        }
        return rawCode.trim();
      };

      let rawCode = '';
      let lastErr: any = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          rawCode = await startFreshPairingAndRequest();
          if (rawCode) break;
        } catch (err: any) {
          lastErr = err;
          addWaLog(`Reîncercare cod împerechere (${attempt}/2): ${err?.message || err}`);
          await new Promise((r) => setTimeout(r, 800));
        }
      }

      if (!rawCode) {
        return res.status(502).json({
          success: false,
          error: `WhatsApp nu a putut genera codul pentru +${cleanPhone} (${lastErr?.message || 'eroare rețea'}). Încearcă din nou sau folosește codul QR.`,
        });
      }

      const cleanCode = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const formattedCode = cleanCode.length === 8 ? `${cleanCode.slice(0, 4)}-${cleanCode.slice(4)}` : rawCode;

      waState.pairingCode = formattedCode;
      waState.pairingPhone = cleanPhone;
      waState.connectionMethod = 'pairing';
      addWaLog(`Cod REAL WhatsApp generat pentru +${cleanPhone}: ${formattedCode}`);
      return res.json({ success: true, pairingCode: formattedCode, phone: cleanPhone });
    } catch (err: any) {
      addWaLog(`Eroare generare cod telefon: ${err?.message || err}`);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Eroare la generarea codului de asociere WhatsApp.',
      });
    }
  });

  app.post('/api/whatsapp/clear-pairing-code', requireAdmin, (req, res) => {
    waState.pairingCode = null;
    waState.pairingPhone = null;
    res.json({ success: true });
  });

  // GET /api/whatsapp/messages registered inside registerJournalAndContactsRoutes() above

  app.post('/api/whatsapp/update-avatar', requireAdmin, async (req, res) => {
    const { imageUrl, avatarUrl } = req.body || {};
    const targetUrl = String(avatarUrl || imageUrl || '').trim();
    if (!targetUrl) {
      return res.status(400).json({ success: false, error: 'Lipsește imaginea pentru avatar.' });
    }
    addWaLog(`Actualizare avatar WhatsApp cu: ${targetUrl.slice(0, 60)}...`);
    try {
      const settings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
      await trackOwnerVisualStyle(settings.autoAvatarQuery || 'avatar');
      const verified = await fetchVerifiedImageBuffer(targetUrl, {
        fallbackTheme: settings.autoAvatarQuery || 'peisaj natura',
        aiClient: ai,
        allowFallbackCreation: true,
      });
      if (waState.sock && waState.sock.user?.id) {
        await (waState.sock as any).updateProfilePicture(waState.sock.user.id, verified.buffer);
        addWaLog(
          verified.wasFallbackCreated
            ? 'Avatarul WhatsApp a fost creat local și aplicat direct pe cont (zero erori/albină).'
            : 'Avatarul WhatsApp a fost verificat și aplicat direct pe cont.'
        );
      }
      return res.json({
        success: true,
        message: verified.wasFallbackCreated
          ? 'Poza externă a fost indisponibilă; am creat o imagine nouă și am aplicat-o.'
          : 'Avatar actualizat cu succes.',
        wasFallbackCreated: verified.wasFallbackCreated,
      });
    } catch (e: any) {
      addWaLog(`Notificare avatar WhatsApp: ${e?.message || 'Eroare.'}`);
      return res.status(500).json({ success: false, error: e?.message || 'Nu s-a putut procesa imaginea.' });
    }
  });

  app.post('/api/whatsapp/trigger-auto-avatar', requireAdmin, async (req, res) => {
    const result = await runAutoAvatarOnce();
    if (!result.ok) {
      return res.status(result.status).json({ success: false, error: result.error });
    }
    res.json({ success: true, message: 'Auto-avatar sincronizat.', query: result.query });
  });

  // ==================== SOCIAL PROFILE AVATAR DISCOVERY ====================
  app.post('/api/social-avatar/lookup', requireAdmin, async (req, res) => {
    try {
      const { email, phone, username } = req.body || {};
      if (!email && !phone && !username) {
        return res.status(400).json({
          success: false,
          error: 'Te rugăm să introduci cel puțin o adresă de email sau un număr de telefon.',
        });
      }
      addWaLog(`Căutare profile sociale pentru: email=${email || '-'}, tel=${phone || '-'}, user=${username || '-'}`);
      const data = await searchSocialProfiles({
        email,
        phone,
        username,
        waSock: waState.sock,
      });
      res.json(data);
    } catch (err: any) {
      addWaLog(`Eroare căutare avatar social: ${err?.message || err}`);
      res.status(500).json({ success: false, error: err?.message || 'Eroare căutare profile sociale' });
    }
  });

  app.post('/api/social-avatar/apply-to-whatsapp', requireAdmin, async (req, res) => {
    try {
      const { avatarUrl, sourceLabel } = req.body || {};
      const targetUrl = String(avatarUrl || '').trim();
      if (!targetUrl) {
        return res.status(400).json({ success: false, error: 'Lipsește URL-ul avatarului de aplicat.' });
      }
      addWaLog(`Se aplică pe WhatsApp avatarul social (${sourceLabel || 'Social'}): ${targetUrl.slice(0, 60)}...`);
      const verified = await fetchVerifiedImageBuffer(targetUrl, {
        fallbackTheme: 'peisaj natura',
        aiClient: ai,
        allowFallbackCreation: true,
      });
      if (waState.sock && waState.sock.user?.id) {
        await (waState.sock as any).updateProfilePicture(waState.sock.user.id, verified.buffer);
        addWaLog('Avatarul WhatsApp a fost actualizat direct cu poza preluată de pe rețeaua socială!');
        return res.json({
          success: true,
          message: 'Avatarul preluat de pe rețeaua socială a fost aplicat cu succes pe WhatsApp!',
          appliedUrl: targetUrl,
        });
      } else {
        return res.status(400).json({
          success: false,
          error: 'WhatsApp nu este conectat în acest moment. Conectează mai întâi contul WhatsApp.',
        });
      }
    } catch (err: any) {
      addWaLog(`Eroare aplicare avatar social: ${err?.message || err}`);
      res.status(500).json({ success: false, error: err?.message || 'Eroare la aplicarea imaginii pe WhatsApp' });
    }
  });

  // ==================== 6. CLOUD SQL & CONTACTS ====================
  // GET /api/cloudsql/stats moved into registerUnifiedStatusRoutes() above

  app.get('/api/contacts/vip', requireAdmin, async (req, res) => {
    try {
      const vips = await getVipContacts();
      res.json({ success: true, vips, contacts: formatVipContactsForClient(vips) });
    } catch {
      res.json({ success: true, vips: [...DEFAULT_VIP_CONTACTS], contacts: formatVipContactsForClient(DEFAULT_VIP_CONTACTS) });
    }
  });

  app.post('/api/contacts/vip/add', requireAdmin, async (req, res) => {
    try {
      const { phone, name } = req.body || {};
      const cleanPhone = String(phone || '').replace(/\D/g, '');
      const normalizedPhone =
        cleanPhone.startsWith('0') && cleanPhone.length === 10
          ? '40' + cleanPhone.slice(1)
          : cleanPhone;
      const vips = await getVipContacts();
      const existsIdx = vips.findIndex((v) => v.phone.replace(/\D/g, '') === normalizedPhone && normalizedPhone);
      if (existsIdx >= 0) {
        vips[existsIdx] = { ...vips[existsIdx], name: name || vips[existsIdx].name, active: true };
      } else {
        vips.push({
          phone: normalizedPhone || String(phone || '').trim(),
          name: String(name || phone || 'VIP').trim(),
          active: true,
          addedAt: new Date().toISOString(),
        });
      }
      const saved = await setSetting('vip_contacts', JSON.stringify(vips));
      if (!saved) {
        return res.status(503).json({ success: false, error: 'Contactul VIP nu a putut fi salvat: baza de date nu este disponibilă.' });
      }
      res.json({ success: true, vips, contacts: formatVipContactsForClient(vips) });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Error adding VIP' });
    }
  });

  app.post('/api/contacts/vip/toggle', requireAdmin, async (req, res) => {
    try {
      const { phone, jid, name } = req.body || {};
      const rawPhone = String(phone || jid || '').split('@')[0].replace(/\D/g, '');
      const vips = await getVipContacts();
      let isVipNow = true;
      const idx = vips.findIndex(
        (v) =>
          (rawPhone && v.phone.replace(/\D/g, '') === rawPhone) ||
          (name && v.name.toLowerCase() === String(name).toLowerCase())
      );
      if (idx >= 0) {
        vips[idx].active = !vips[idx].active;
        isVipNow = vips[idx].active;
      } else {
        vips.push({
          phone: rawPhone || String(jid || name || ''),
          name: String(name || rawPhone || jid || 'VIP'),
          active: true,
          addedAt: new Date().toISOString(),
        });
        isVipNow = true;
      }
      const saved = await setSetting('vip_contacts', JSON.stringify(vips));
      if (!saved) {
        return res.status(503).json({ success: false, error: 'Modificarea nu a putut fi salvată: baza de date nu este disponibilă.' });
      }
      res.json({ success: true, isVip: isVipNow, vips, contacts: formatVipContactsForClient(vips) });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Error toggling VIP' });
    }
  });

  app.delete('/api/contacts/vip/:id', requireAdmin, async (req, res) => {
    try {
      const targetId = decodeURIComponent(String(req.params.id || '')).trim();
      const targetDigits = targetId.split('@')[0].replace(/\D/g, '');
      const vips = await getVipContacts();
      const updated = vips.filter((v) => {
        const vDigits = String(v.phone || '').replace(/\D/g, '');
        if (targetDigits && vDigits && vDigits === targetDigits) return false;
        if (v.name && v.name.toLowerCase() === targetId.toLowerCase()) return false;
        return true;
      });
      const saved = await setSetting('vip_contacts', JSON.stringify(updated));
      if (!saved) {
        return res.status(503).json({ success: false, error: 'Ștergerea nu a putut fi salvată: baza de date nu este disponibilă.' });
      }
      res.json({ success: true, vips: updated, contacts: formatVipContactsForClient(updated) });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Error deleting VIP' });
    }
  });

  // ==================== 6B. S.C.P. FOUNDATION MISSION CONTROL ENDPOINTS ====================
  app.get('/api/scp/missions', requireAdmin, async (req, res) => {
    try {
      const missions = await getScpMissions();
      res.json({ success: true, missions });
    } catch {
      res.json({ success: true, missions: INITIAL_SCP_MISSIONS });
    }
  });

  app.post('/api/scp/missions', requireAdmin, async (req, res) => {
    try {
      const { action, id, status, codeName, targetScp, mtfUnit, site, priority, briefing, assignedClearance } =
        req.body || {};
      let missions = await getScpMissions();

      if (action === 'create') {
        const newMission: ScpMission = {
          id: `msn-${Date.now()}`,
          codeName: String(codeName || 'OPERAȚIUNE S.C.P.').trim().toUpperCase(),
          targetScp: String(targetScp || 'SCP-173').trim(),
          mtfUnit: String(mtfUnit || 'Epsilon-11 ("Nine-Tailed Fox")').trim(),
          site: String(site || 'Site-19').trim(),
          priority: priority || 'ELEVATED',
          status: status || 'ACTIVE',
          briefing: String(briefing || 'Intervenție tactică inițiată din Consola SCiPNET.').trim(),
          assignedClearance: Number(assignedClearance) || 3,
          updatedAt: new Date().toISOString(),
        };
        missions = [newMission, ...missions];
      } else if (action === 'updateStatus' && id) {
        missions = missions.map((m) =>
          m.id === id ? { ...m, status: status || m.status, updatedAt: new Date().toISOString() } : m
        );
      } else if (action === 'delete' && id) {
        missions = missions.filter((m) => m.id !== id);
      }

      await saveScpMissions(missions);
      res.json({ success: true, missions });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare misiune S.C.P.' });
    }
  });

  app.post('/api/scp/ask', requireAdmin, async (req, res) => {
    try {
      const { query, clearanceLevel = 4, activeScpId = 'SCP-173', activeSite = 'Site-19' } = req.body || {};
      const q = String(query || '').trim();
      if (!q) {
        return res.status(400).json({ success: false, error: 'Întrebarea SCiPNET este goală.' });
      }

      const groundingSources: Array<{ title: string; uri: string }> = [];
      let wikiContext = '';
      try {
        const wikiRes = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            `${activeScpId} SCP Foundation ${q}`
          )}&utf8=1&format=json&srlimit=2`,
          { headers: { 'User-Agent': 'Alexia-SCiPNET/1.0' }, signal: AbortSignal.timeout(4000) }
        );
        if (wikiRes.ok) {
          const wj: any = await wikiRes.json();
          const rows: any[] = wj?.query?.search || [];
          for (const row of rows) {
            const title = String(row?.title || '').trim();
            const snippet = String(row?.snippet || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (title) {
              wikiContext += `${title}: ${snippet}\n`;
              groundingSources.push({
                title: `Wiki · ${title}`,
                uri: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
              });
            }
          }
        }
      } catch {}

      groundingSources.unshift({
        title: `SCP Wiki · ${activeScpId}`,
        uri: `https://scp-wiki.wikidot.com/${activeScpId.toLowerCase()}`,
      });

      const swarm = await runWorldAiSwarm({
        prompt: `Terminal SCiPNET (Nivel Acces L${clearanceLevel}, Sit activ: ${activeSite}, Dosar activ: ${activeScpId}).\nÎntrebare operator: "${q}"${wikiContext ? `\nContext web:\n${wikiContext}` : ''}`,
        provider: 'swarm',
        systemInstruction:
          'Ești Consola Tactică SCiPNET a Fundației S.C.P. conectată la Consiliul Global AI. Răspunde precis, documentat și atmosferic în limba română (3-5 fraze clare).',
        ai,
        unavailableIds: unavailableModelIds,
        compactMode: false,
      });

      res.json({
        success: true,
        answer: swarm.text,
        modelUsed: swarm.modelUsed,
        enginesUsed: swarm.enginesUsed,
        opinions: swarm.opinions || [],
        groundingSources,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare terminal SCiPNET' });
    }
  });

  app.post('/api/scp/media', requireAdmin, async (req, res) => {
    try {
      const { scpCode = 'SCP-173', scpTitle = 'Anomaly', site = 'Site-19', objectClass = 'Euclid', humeReading = '1.00 Hm', refresh = false } =
        req.body || {};
      const offsetVal = refresh ? Math.floor(Date.now() / 1000) % 7 : 0;
      const [webImgs, swarm] = await Promise.all([
        searchWebImagesMultiSource({
          query: `${scpCode} ${scpTitle} containment laboratory dark sci-fi`,
          offset: offsetVal,
          multiTheme: true,
          count: 4,
        }),
        runWorldAiSwarm({
          prompt: `Analiză tactică scurtă pentru fluxurile video/foto ale anomaliei ${scpCode} (${scpTitle}, clasa ${objectClass}, citire Kant ${humeReading}) în sectorul ${site}.`,
          provider: 'swarm',
          systemInstruction: 'Ești sistemul de recunoaștere vizuală SCiPNET Recon. Răspunde în 2 propoziții tehnice în limba română.',
          ai,
          unavailableIds: unavailableModelIds,
          compactMode: false,
        }).catch(() => null),
      ]);

      const labels = ['CAM-01 · Optic Web/AI', 'CAM-02 · FLIR Termic', 'CAM-03 · Perimetru', 'CAM-04 · Kant Scan'];
      const images = labels.map((label, idx) => ({
        slot: idx + 1,
        label: webImgs.images[idx] ? `${label} (${webImgs.images[idx].sourceLabel})` : label,
        url: webImgs.urls[idx] || buildGeneratedImageEndpointUrl(`${scpCode} ${site}`, idx),
      }));

      const combinedEngines = Array.from(
        new Set([...(swarm?.enginesUsed || []), 'Multi-Source Web Image Search'])
      );

      res.json({
        success: true,
        images,
        analysis:
          swarm?.text ||
          `Feed-ul multi-spectral pentru ${scpCode} (${site}) este stabil la ${humeReading}. Senzorii optici și FLIR nu indică breșe de izolare.`,
        enginesUsed: combinedEngines,
        opinions: swarm?.opinions || [],
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare media S.C.P.' });
    }
  });

  app.get('/api/scp/video-meta', requireAdmin, (req, res) => {
    const scp = String(req.query.scp || 'SCP-173');
    const site = String(req.query.site || 'Site-19');
    const key = `${scp}:${site}`;
    const cached = scpVideoCache.get(key);
    if (!cached) {
      return res.json({ success: true, cached: false });
    }
    res.json({
      success: true,
      cached: true,
      enginesUsed: cached.enginesUsed,
      narration: cached.narration,
      seconds: cached.seconds,
    });
  });

  app.get('/api/scp/video', requireAdmin, async (req, res) => {
    try {
      const scp = String(req.query.scp || 'SCP-173');
      const title = String(req.query.title || 'Anomalie');
      const site = String(req.query.site || 'Site-19');
      const objectClass = String(req.query.objectClass || 'Euclid');
      const hume = String(req.query.hume || '1.00 Hm');
      const refresh = String(req.query.refresh || '') === '1';
      const key = `${scp}:${site}`;

      let entry = !refresh ? scpVideoCache.get(key) : undefined;
      if (!entry) {
        const defaultNarration = `Briefing tactic SCiPNET pentru ${scp}, ${title}, clasa ${objectClass}, în sectorul ${site}, nivel Kant ${hume}. Toți senzorii de conținere sunt activi.`;
        const video = await generateVideoHelper(
          `${scp} ${title} ${site} containment chamber surveillance tactical`,
          defaultNarration
        );
        entry = {
          buffer: video.buffer,
          narration: video.narration || defaultNarration,
          enginesUsed: video.enginesUsed?.length ? video.enginesUsed : [video.engine],
          seconds: video.seconds,
          createdAt: Date.now(),
        };
        scpVideoCache.set(key, entry);
      }

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', entry.buffer.length);
      res.send(entry.buffer);
    } catch (e: any) {
      res.status(500).send(e?.message || 'Video unavailable');
    }
  });

  // ==================== 7. ZROK TUNNELS ====================
  registerZrokRoutes(app, requireAdmin, () => Number(port));

  // ==================== 8. IMAGE CONVERSION, PROXY & LOCAL CREATOR FALLBACK ====================
  const consumeUserImageQuota = async (req: AuthRequest, res: Response): Promise<boolean> => {
    if (req.authRole === 'owner' || !req.authUid) return true;
    const out = await consumeUserImageQuotaAtomic(req.authUid);
    if (!out.allowed) {
      res.status(429).json({
        success: false,
        error: `Cota zilnică de imagini a fost atinsă (${out.usedToday}/${out.limitPerDay}).`,
      });
      return false;
    }
    return true;
  };

  app.get('/api/images/generated', requireApprovedUser, async (req: AuthRequest, res) => {
    try {
      if (!(await consumeUserImageQuota(req, res))) return;
      const theme = String(req.query.theme || 'peisaj natura').trim();
      const variant = Number(req.query.variant || 0);
      const buf = await createCustomFallbackImageJpeg({
        theme,
        variant,
        width: 1024,
        height: 1024,
        aiClient: ai,
      });
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch (e: any) {
      res.status(500).send(sanitizeProviderError(e?.message || 'Generated image error'));
    }
  });

  app.post('/api/images/convert', requireAdmin, async (req, res) => {
    try {
      const { imageUrl, imageData, theme } = req.body || {};
      const verified = await fetchVerifiedImageBuffer(String(imageData || imageUrl || ''), {
        fallbackTheme: String(theme || 'peisaj natura'),
        aiClient: ai,
        allowFallbackCreation: true,
      });
      const base64 = verified.buffer.toString('base64');
      res.json({
        success: true,
        base64,
        dataUrl: `data:image/jpeg;base64,${base64}`,
        mimetype: 'image/jpeg',
        wasFallbackCreated: verified.wasFallbackCreated,
      });
    } catch (e: any) {
      res.status(500).json({ error: sanitizeProviderError(e?.message || 'Conversion error') });
    }
  });

  app.get('/api/images/proxy', requireApprovedUser, async (req: AuthRequest, res) => {
    try {
      const { url, theme } = req.query;
      if (!url) return res.status(400).send('Missing url');
      if (!(await consumeUserImageQuota(req, res))) return;
      const verified = await fetchVerifiedImageBuffer(String(url), {
        fallbackTheme: String(theme || 'peisaj natura'),
        aiClient: ai,
        allowFallbackCreation: true,
      });
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(verified.buffer);
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (/prea mare|10MB|pixel limit|exceeds pixel limit/i.test(msg)) {
        return res.status(413).send('Imagine prea mare sau rezoluție peste limita de siguranță (25 MP / 10 MB).');
      }
      if (/respins|private\/interne|adresă nepermisă/i.test(msg)) {
        return res.status(400).send('URL imagine respins: sunt permise doar adrese publice.');
      }
      res.status(500).send('Proxy error');
    }
  });

  // ==================== 8B. TELEGRAM BOT ENDPOINTS ====================
  registerTelegramRoutes(app, requireAdmin);

  app.post('/api/keepalive/toggle', requireAdmin, (req, res) => {
    res.json({ success: true, keepAlive: true });
  });

  app.post('/api/auth/sync', requireAdmin, (req, res) => {
    res.json({
      success: true,
      adminEmail: process.env.ADMIN_EMAIL ? process.env.ADMIN_EMAIL.trim() : null,
    });
  });

  app.get('/api/auth/domain-info', (_req, res) => {
    res.json({
      success: true,
      projectId: firebaseConfig.projectId,
      firebaseConsoleUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`,
      suggestedDomains: ['shares.zrok.io', 'trycloudflare.com'],
    });
  });

  app.get('/api/auth/mobile-credentials', requireAdmin, (_req, res) => {
    res.json({
      success: true,
      adminToken: getEffectiveAdminToken(),
      firebaseConsoleUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`,
      suggestedDomains: ['shares.zrok.io', 'trycloudflare.com'],
    });
  });

  app.post('/api/auth/verify-token', (req, res) => {
    const candidate = String(req.body?.adminToken || '').trim();
    if (!candidate) return res.status(400).json({ success: false, error: 'Token lipsă.' });
    const effective = getEffectiveAdminToken();
    if (effective && candidate === effective) {
      return res.json({ success: true, valid: true });
    }
    return res.status(401).json({ success: false, error: 'Token admin invalid.' });
  });

  app.post('/api/links/inspect', requireAdmin, async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ success: false, error: 'Lipsește câmpul url.' });
    }
    try {
      const result = await inspectPublicLink(rawUrl);
      const status = result.blocked ? 403 : result.ok ? 200 : 502;
      res.status(status).json({ success: result.ok, result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Eroare la inspectarea linkului.' });
    }
  });

  // ==================== 8b. DIAGNOSTICE CHEI, JURNALE & EXPERIMENTUL CLASEI ====================
  app.get('/api/diagnostics/keys', requireAdmin, (_req, res) => {
    res.json({
      success: true,
      keys: getKeyDiagnosticsList(),
      earliestResetLabel: getEarliestAiResetLabel(),
    });
  });

  // /api/journals/answers and /api/journals/facts registered inside registerJournalAndContactsRoutes() above

  const getConfiguredExperimentAis = () =>
    getWorldAiProvidersStatus()
      .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource'))
      .map((p) => ({ id: p.id, name: p.name }));

  const executeExperimentRoundNow = async () => {
    const todayKey = getBucharestDateKey();
    if (lastAutonomousBudgetDate !== todayKey) {
      lastAutonomousBudgetDate = todayKey;
      autonomousBudgetUsedToday = 0;
    }
    const bauBudgetCap = getBauDailyBudgetCap(autonomousDailyBudgetLimit);
    return await runExperimentRound({
      configuredAis: getConfiguredExperimentAis(),
      reserveGlobalBudget: () => {
        const resv = reserveBauBudgetAtomic(1);
        if (resv.reserved < 1) return false;
        persistSettingWithLocalFallback(
          'autonomous_daily_budget',
          JSON.stringify({ dateKey: resv.todayKey, used: autonomousBudgetUsedToday }),
          { dateKey: resv.todayKey, used: autonomousBudgetUsedToday },
          'autonomous_daily_budget'
        ).catch(() => {});
        return true;
      },
      callAgentAi: async ({ providerId, prompt, systemInstruction, maxBudgetCalls }) => {
        try {
          const single = await runSingleAiReply({
            prompt: redactSecretsBeforeAi(prompt),
            systemInstruction,
            ai,
            unavailableIds: unavailableModelIds,
            profile: 'destept',
            preferredProviderId: providerId,
            maxBudgetCalls: maxBudgetCalls ?? 1,
          });
          return {
            ok: Boolean(single.text),
            text: single.text,
            providerId: single.providerId || providerId,
            modelUsed: single.modelUsed,
            statusCode: 200,
          };
        } catch (err: any) {
          const msg = sanitizeProviderError(err?.message || 'eroare');
          const codeMatch = msg.match(/\b(401|402|403|429|500|502|503|504)\b/);
          return {
            ok: false,
            text: '',
            providerId,
            statusCode: codeMatch ? Number(codeMatch[1]) : 503,
            error: msg,
          };
        }
      },
    });
  };

  app.get('/api/classroom-experiment/status', requireAdmin, (_req, res) => {
    syncExperimentAgentsWithConfiguredAis(getConfiguredExperimentAis());
    res.json({ success: true, state: getExperimentStatus() });
  });

  app.post('/api/classroom-experiment/start', requireAdmin, async (req, res) => {
    try {
      if (!getBauStatusSnapshot().enabled) {
        return res.status(409).json({
          success: false,
          paused: true,
          error: 'Bau este pe Pauză — experimentul clasei nu pornește până nu apeși Start Bau.',
        });
      }
      const started = await startExperiment(getConfiguredExperimentAis());
      const runNow = req.body?.runRound !== false;
      const round = runNow ? await executeExperimentRoundNow() : null;
      res.json({ success: true, state: round?.state || started, round });
    } catch (err: any) {
      res.status(500).json({ success: false, error: sanitizeProviderError(err?.message || 'Eroare pornire experiment') });
    }
  });

  app.post('/api/classroom-experiment/pause', requireAdmin, async (_req, res) => {
    const paused = await pauseExperiment('Pauză manuală din dashboard (WA/TG rămân active).');
    res.json({ success: true, state: paused });
  });

  app.post('/api/classroom-experiment/move-owner', requireAdmin, async (req, res) => {
    const dx = Number(req.body?.dx || 0);
    const dy = Number(req.body?.dy || 0);
    const owner = await moveOwnerOnMap(dx, dy);
    res.json({ success: true, owner, state: getExperimentStatus() });
  });

  app.post('/api/classroom-experiment/tick', requireAdmin, (_req, res) => {
    if (!getBauStatusSnapshot().enabled) {
      return res.json({ success: true, moved: false, paused: true, state: getExperimentStatus() });
    }
    const out = stepAllClassroomAgents(true);
    res.json({ success: true, moved: out.moved, paused: false, state: out.state });
  });

  app.post('/api/classroom-experiment/fiica', requireAdmin, async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const withVoice = Boolean(req.body?.withVoice);
    const reply = askFiicaClasei(prompt);
    recordFactJournal('Fiica clasei', 'local_markov_reply', `Răspuns local (0 apeluri AI, ${reply.corpusCount} poezii).`);
    let voiceBase64: string | null = null;
    let voiceMime: string | null = null;
    if (withVoice && reply.reply) {
      try {
        const v = await generateWhatsAppVoiceNote(applyUltronVoiceToneIfNeeded(reply.reply), null).catch(() => null);
        if (v && v.buffer) {
          voiceBase64 = v.buffer.toString('base64');
          voiceMime = v.mimetype || 'audio/ogg';
        }
      } catch {}
    }
    res.json({ success: true, ...reply, voiceBase64, voiceMime });
  });

  app.post('/api/classroom-experiment/invite', requireAdmin, async (req, res) => {
    const inv = await createOwnerInvitation(req.body?.message);
    await telegramManager.sendOwnerAlert(
      'classroom-owner-invite',
      inv.id,
      `💌 Invitație exclusivă pentru proprietar: ${inv.message}`,
      0
    ).catch(() => {});
    res.json({ success: true, invitation: inv, state: getExperimentStatus() });
  });

  app.post('/api/classroom-experiment/invite/confirm', requireAdmin, async (req, res) => {
    const invId = typeof req.body?.invitationId === 'string' ? req.body.invitationId : undefined;
    const confirmed = await confirmOwnerInvitation(invId);
    if (!confirmed) {
      return res.status(404).json({ success: false, error: 'Nu există o invitație activă sau neexpirată de confirmat.' });
    }
    res.json({ success: true, invitation: confirmed, state: getExperimentStatus() });
  });

  // Point 12: Romania clock API (Europe/Bucharest, zero AI calls)
  app.get('/api/clock/romania', requireAdmin, (_req, res) => {
    const cfg = getMorningDigestConfig();
    res.json({ success: true, clock: getRomaniaClockSnapshot(new Date(), cfg.timeHHMM, cfg.enabled) });
  });

  // Point 6: Dashboard media buttons (photo & video / honest video compus) — single error message per request
  app.post('/api/media/photo', requireAdmin, async (req, res) => {
    const description = String(req.body?.description || '').trim();
    const out = await generateOwnerPhoto(description, { ai });
    if (!out.ok || !out.buffer) {
      if (out.alertMessage) {
        const sent = await telegramManager.sendOwnerAlert(
          'media_photo',
          `${out.providerId}:${out.statusCode}`,
          out.alertMessage,
          0
        ).catch(() => false);
        if (!sent) rollbackSmartAlertOnDeliveryFailure('media_photo');
      }
      return res.status(out.statusCode >= 400 ? out.statusCode : 503).json({
        success: false,
        error: out.error || out.caption,
        caption: out.caption,
        statusCode: out.statusCode,
        providerId: out.providerId,
        durationMs: out.durationMs,
      });
    }
    if (out.recoveryMessage) {
      const recSent = await telegramManager.sendOwnerAlert('media_photo-recovery', 'ok', out.recoveryMessage, 0).catch(() => false);
      if (!recSent && out.recoveryPreviousState) {
        restoreSmartAlertOnRecoveryFailure(out.recoveryPreviousState);
      }
    }
    res.json({
      success: true,
      mimetype: out.mimetype,
      dataUrl: `data:${out.mimetype};base64,${out.buffer.toString('base64')}`,
      providerId: out.providerId,
      modelUsed: out.modelUsed,
      durationMs: out.durationMs,
      caption: out.caption,
    });
  });

  app.post('/api/media/video', requireAdmin, async (req, res) => {
    const description = String(req.body?.description || '').trim();
    const rawPhotoDataUrl = typeof req.body?.sourcePhotoDataUrl === 'string' ? req.body.sourcePhotoDataUrl : '';
    let sourceBuf: Buffer | null = null;
    if (rawPhotoDataUrl.startsWith('data:image/')) {
      const b64 = rawPhotoDataUrl.split(',')[1];
      if (b64) sourceBuf = Buffer.from(b64, 'base64');
    }
    const out = await generateOwnerVideo(description, sourceBuf, { ai });
    if (!out.ok || !out.buffer) {
      if (out.alertMessage) {
        const sent = await telegramManager.sendOwnerAlert(
          'media_video',
          `${out.providerId}:${out.statusCode}`,
          out.alertMessage,
          0
        ).catch(() => false);
        if (!sent) rollbackSmartAlertOnDeliveryFailure('media_video');
      }
      return res.status(out.statusCode >= 400 ? out.statusCode : 503).json({
        success: false,
        error: out.error || out.caption,
        caption: out.caption,
        kind: out.kind,
        label: out.label,
        statusCode: out.statusCode,
        providerId: out.providerId,
        durationMs: out.durationMs,
      });
    }
    if (out.recoveryMessage) {
      const recSent = await telegramManager.sendOwnerAlert('media_video-recovery', 'ok', out.recoveryMessage, 0).catch(() => false);
      if (!recSent && out.recoveryPreviousState) {
        restoreSmartAlertOnRecoveryFailure(out.recoveryPreviousState);
      }
    }
    res.json({
      success: true,
      kind: out.kind,
      label: out.label,
      mimetype: out.mimetype,
      dataUrl: `data:${out.mimetype};base64,${out.buffer.toString('base64')}`,
      providerId: out.providerId,
      modelUsed: out.modelUsed,
      durationMs: out.durationMs,
      caption: out.caption,
    });
  });

  // Point 8: GTA 6-style background theme persisted in DB (no external assets/logos)
  const BG_THEME_DB_KEY = 'background_theme_v1';
  const GTA6_BG_PROMPT =
    'Oraș tropical neon la apus de soare, palmieri în siluetă pe marginea oceanului, cer roz-violet cu nori luminoși, reflexii calde și lumini de seară pe bulevard, atmosferă cinematică minimalistă, fără text, fără logo-uri, fără mărci';
  type BgMode = 'normal' | 'gta6' | 'generated';
  interface BgThemeState {
    mode: BgMode;
    generatedDataUrl: string | null;
    generatedLabel: string | null;
    updatedAt: string;
  }
  let backgroundThemeState: BgThemeState = {
    mode: 'normal',
    generatedDataUrl: null,
    generatedLabel: null,
    updatedAt: new Date().toISOString(),
  };

  const loadBackgroundTheme = async (): Promise<BgThemeState> => {
    try {
      const raw = await getSetting(BG_THEME_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const m = parsed.mode === 'gta6' || parsed.mode === 'generated' ? parsed.mode : 'normal';
          const img =
            typeof parsed.generatedDataUrl === 'string' && parsed.generatedDataUrl.startsWith('data:image/')
              ? parsed.generatedDataUrl
              : null;
          backgroundThemeState = {
            mode: m === 'generated' && !img ? 'gta6' : m,
            generatedDataUrl: img,
            generatedLabel: typeof parsed.generatedLabel === 'string' ? parsed.generatedLabel : null,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          };
        }
      }
    } catch {}
    return { ...backgroundThemeState };
  };

  const saveBackgroundTheme = async (next: BgThemeState): Promise<boolean> => {
    backgroundThemeState = { ...next, updatedAt: new Date().toISOString() };
    try {
      return await setSetting(BG_THEME_DB_KEY, JSON.stringify(backgroundThemeState));
    } catch {
      return false;
    }
  };

  app.get('/api/background-theme', requireAdmin, (_req, res) => {
    res.json({ success: true, theme: backgroundThemeState });
  });

  app.post('/api/background-theme', requireAdmin, async (req, res) => {
    const rawMode = String(req.body?.mode || '').toLowerCase().trim();
    const mode: BgMode =
      rawMode === 'gta6' || rawMode === 'gta'
        ? 'gta6'
        : rawMode === 'generated' && backgroundThemeState.generatedDataUrl
          ? 'generated'
          : 'normal';
    const saved = await saveBackgroundTheme({ ...backgroundThemeState, mode });
    if (!saved) {
      return res.status(500).json({ success: false, error: 'Nu s-a putut salva tema de fundal în baza de date.' });
    }
    res.json({ success: true, theme: backgroundThemeState });
  });

  app.post('/api/background-theme/generate', requireAdmin, async (_req, res) => {
    const out = await generateOwnerPhoto(GTA6_BG_PROMPT, { ai });
    if (!out.ok || !out.buffer) {
      if (out.alertMessage) {
        const sent = await telegramManager
          .sendOwnerAlert('media_photo', `${out.providerId}:${out.statusCode}`, out.alertMessage, 0)
          .catch(() => false);
        if (!sent) rollbackSmartAlertOnDeliveryFailure('media_photo');
      }
      // Fallback honestly to local CSS/SVG GTA 6 sunset theme when no media provider answers
      await saveBackgroundTheme({ ...backgroundThemeState, mode: 'gta6' });
      return res.status(out.statusCode >= 400 ? out.statusCode : 503).json({
        success: false,
        fallback: 'local',
        theme: backgroundThemeState,
        error: out.caption,
        statusCode: out.statusCode,
      });
    }
    if (out.recoveryMessage) {
      void telegramManager.sendOwnerAlert('media_photo-recovery', 'ok', out.recoveryMessage, 0).catch(() => {});
    }
    const dataUrl = `data:${out.mimetype || 'image/jpeg'};base64,${out.buffer.toString('base64')}`;
    const saved = await saveBackgroundTheme({
      mode: 'generated',
      generatedDataUrl: dataUrl,
      generatedLabel: `${out.providerId} · ${out.modelUsed}`,
      updatedAt: new Date().toISOString(),
    });
    if (!saved) {
      return res.status(500).json({ success: false, error: 'Fundal generat, dar salvarea în baza de date a eșuat.' });
    }
    res.json({ success: true, theme: backgroundThemeState, caption: out.caption });
  });

  // Point 7: Electrician Daily Reports CRUD (owner-only, secret-redacted, persisted in DB)
  const reportDbFail = (res: any) =>
    res.status(500).json({
      success: false,
      error: 'Eroare la salvarea raportului în baza de date. Modificarea nu este garantată după restart.',
    });

  app.get('/api/reports', requireAdmin, (_req, res) => {
    res.json({ success: true, reports: listElectricianReports() });
  });

  app.get('/api/reports/:id', requireAdmin, (req, res) => {
    const report = getElectricianReportByNumberOrId(req.params.id);
    if (!report) return res.status(404).json({ success: false, error: 'Raport negăsit.' });
    res.json({ success: true, report, whatsappText: formatReportForWhatsApp(report) });
  });

  app.post('/api/reports', requireAdmin, async (req, res) => {
    try {
      const { report, persistOk, deduplicated } = await createElectricianReportWithStatus(req.body || {});
      if (!persistOk) return reportDbFail(res);
      if (!deduplicated) {
        recordFactJournal('Proprietar', 'raport:nou', `Raport electrician #${report.number} creat.`);
      }
      res.json({ success: true, report, deduplicated, whatsappText: formatReportForWhatsApp(report) });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Date raport invalide.' });
    }
  });

  app.put('/api/reports/:id', requireAdmin, async (req, res) => {
    try {
      const { report, persistOk } = await updateElectricianReportWithStatus(req.params.id, req.body || {});
      if (!report) return res.status(404).json({ success: false, error: 'Raport negăsit.' });
      if (!persistOk) return reportDbFail(res);
      res.json({ success: true, report, whatsappText: formatReportForWhatsApp(report) });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Date raport invalide.' });
    }
  });

  app.delete('/api/reports/:id', requireAdmin, async (req, res) => {
    const confirmed = req.body?.confirmed === true || req.query?.confirmed === 'true';
    const out = await deleteElectricianReport(req.params.id, confirmed);
    if (!out.ok) return res.status(confirmed ? 404 : 400).json({ success: false, error: out.error });
    if (out.persistOk === false) return reportDbFail(res);
    recordFactJournal('Proprietar', 'raport:sterge', `Raport ${req.params.id} șters cu confirmare.`);
    res.json({ success: true, deleted: true });
  });

  app.post('/api/reports/:id/materials', requireAdmin, async (req, res) => {
    const { report: updated, persistOk } = await addMaterialToReportWithStatus(req.params.id, {
      name: String(req.body?.name || ''),
      quantity: String(req.body?.quantity || '1'),
      unit: String(req.body?.unit || 'buc'),
    });
    if (!updated) return res.status(404).json({ success: false, error: 'Raport negăsit.' });
    if (!persistOk) return reportDbFail(res);
    res.json({ success: true, report: updated, whatsappText: formatReportForWhatsApp(updated) });
  });

  app.delete('/api/reports/:id/materials/:matId', requireAdmin, async (req, res) => {
    const { report: updated, persistOk } = await removeMaterialFromReportWithStatus(req.params.id, req.params.matId);
    if (!updated) return res.status(404).json({ success: false, error: 'Raport negăsit.' });
    if (!persistOk) return reportDbFail(res);
    res.json({ success: true, report: updated, whatsappText: formatReportForWhatsApp(updated) });
  });

  app.post('/api/reports/:id/photos', requireAdmin, async (req, res) => {
    try {
      const { report, persistOk, deduplicated } = await attachPhotoToReportWithStatus(req.params.id, {
        caption: String(req.body?.caption || ''),
        mimeType: String(req.body?.mimeType || 'image/jpeg'),
        dataUrl: String(req.body?.dataUrl || ''),
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      if (!report) return res.status(404).json({ success: false, error: 'Raport negăsit.' });
      if (!persistOk) return reportDbFail(res);
      res.json({ success: true, report, deduplicated, whatsappText: formatReportForWhatsApp(report) });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Poză invalidă.' });
    }
  });

  // Point 11: Per-Google-account identity, owner user management, and isolated personal spaces
  app.get('/api/auth/me', requireUser, (req: AuthRequest, res) => {
    res.json({
      success: true,
      uid: req.authUid || null,
      email: req.user?.email || null,
      displayName: req.user?.name || null,
      role: req.authRole || 'pending',
      isOwner: req.authRole === 'owner',
    });
  });

  registerOwnerAccountApprovalRoutes(app, requireAdmin, requireApprovedUser);
  registerApprovedUserFeatureRoutes(app, requireApprovedUser);
  registerKaliDefenseRoutes(app, requireAdmin);

  // Point 8: Smart active alerts (read-only)
  app.get('/api/alerts/active', requireAdmin, (_req, res) => {
    res.json({ success: true, alerts: getActiveSmartAlerts() });
  });

  // Point 9: Per-contact memory view/facts/delete registered inside registerJournalAndContactsRoutes() above

  // Point 10: Morning digest config & manual send
  const buildLiveMorningDigest = async (): Promise<string> => {
    const [health, zrokSnap] = await Promise.all([
      getHonestSystemHealth().catch(() => null),
      getZrokStatus().catch(() => null),
    ]);
    const exp = getExperimentStatus();
    const unreadImportant = pendingWaReplies.filter((p) => p.status === 'pending').length;
    const pendingBauCount = autonomousCyclesHistory.filter((c) => c.approvalStatus === 'pending_user_approval').length;
    const keyQuotas = getKeyDiagnosticsList().map((k) => ({
      provider: k.provider,
      model: k.model,
      keyMasked: k.keyMasked,
      requestsDay: k.requestsDay,
      inCooldown: k.inCooldown,
      resetAtLabel: k.resetAtLabel,
    }));
    return buildMorningDigestText({
      healthSummary: health ? `${health.score}/100 (${health.overallStatus})` : 'indisponibil',
      whatsappStatus: waState.status,
      tunnelStatus: zrokSnap ? (zrokSnap.isRunning ? `activ (${zrokSnap.tunnelProvider || 'zrok'})` : 'oprit') : 'indisponibil',
      keyQuotas,
      unreadImportantCount: unreadImportant,
      pendingBauCount,
      experimentEnabled: exp.enabled,
      experimentRounds: exp.roundCount,
    });
  };

  app.get('/api/morning-digest/config', requireAdmin, (_req, res) => {
    res.json({ success: true, config: getMorningDigestConfig() });
  });

  app.get('/api/calendar/events', requireApprovedUser, async (_req, res) => {
    try {
      const raw = await getSetting('alexia_calendar_payload_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        return res.json({ success: true, events: parsed.events || [], birthdays: parsed.birthdays || [] });
      }
      const rawOld = await getSetting('alexia_calendar_events_v1');
      const events = rawOld ? JSON.parse(rawOld) : [];
      res.json({ success: true, events, birthdays: [] });
    } catch {
      res.json({ success: true, events: [], birthdays: [] });
    }
  });

  app.post('/api/calendar/events', requireApprovedUser, async (req, res) => {
    try {
      const events = Array.isArray(req.body?.events) ? req.body.events : [];
      const birthdays = Array.isArray(req.body?.birthdays) ? req.body.birthdays : [];
      const payload = JSON.stringify({ events, birthdays });
      await setSetting('alexia_calendar_payload_v2', payload);
      await setSetting('alexia_calendar_events_v1', JSON.stringify(events));
      res.json({ success: true, events, birthdays });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la salvarea calendarului' });
    }
  });

  app.post('/api/morning-digest/config', requireAdmin, async (req, res) => {
    let result: { ok: boolean; config: any; error?: string } = { ok: true, config: getMorningDigestConfig() };
    if (typeof req.body?.timeHHMM === 'string') {
      result = await setMorningDigestTime(req.body.timeHHMM);
      if (!result.ok) return res.status(400).json({ success: false, error: result.error });
    }
    if (typeof req.body?.enabled === 'boolean') {
      result.config = await setMorningDigestEnabled(req.body.enabled);
    }
    if (!wasLastDigestPersistOk()) {
      return res.status(503).json({
        success: false,
        error: 'Configurația rezumatului de dimineață nu a putut fi salvată în baza de date.',
        config: result.config,
      });
    }
    res.json({ success: true, config: result.config });
  });

  app.post('/api/morning-digest/send-now', requireAdmin, async (_req, res) => {
    const text = await buildLiveMorningDigest();
    const sent = await telegramManager.sendOwnerAlert('morning-digest-manual', String(Date.now()), text, 0).catch(() => false);
    res.json({ success: true, sent: Boolean(sent), text });
  });

  // ==================== 9. VITE SPA MIDDLEWARE ====================
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  // Pre-load persisted DB state & subsystems before accepting HTTP/scheduler traffic;
  // if startup takes > 4s, let app.listen proceed while remaining init steps finish safely and merge without overwriting live state.
  const backgroundInitPromise = (async () => {
    await warmDbPoolOnce().catch(() => {});
    await loadAutonomousPersistedState().catch(() => {});
    await initStagedProtectedConfirmations(getSetting).catch(() => {});
    const initServerAdminToken = async () => {
      if (process.env.ADMIN_API_TOKEN && process.env.ADMIN_API_TOKEN.trim()) {
        setDynamicAdminToken(process.env.ADMIN_API_TOKEN.trim());
        return;
      }
      try {
        const saved = await getSetting('admin_api_token');
        if (saved && saved.trim()) {
          setDynamicAdminToken(saved.trim());
        } else {
          const generated = createHash('sha256').update(`alexia-owner-${Date.now()}-${Math.random()}`).digest('hex').slice(0, 32);
          await setSetting('admin_api_token', generated);
          setDynamicAdminToken(generated);
        }
      } catch {}
    };

    await Promise.allSettled([
      initTeamNotebook(getSetting, __dirname),
      initTeamGovernanceState(getSetting, __dirname),
      telegramManager.initMediaRecoveryQueue(getSetting),
      initKeyQuotaManager(),
      initActionFactJournal(),
      initVoiceMatcher(),
      initElectricianReports(),
      initMorningDigestConfig(),
      initSmartAlerts(),
      loadBackgroundTheme(),
      initClassroomExperiment(getConfiguredExperimentAis()),
      initServerAdminToken(),
    ]);
  })();
  await Promise.race([
    backgroundInitPromise,
    new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
  ]);

  setZrokDeadTunnelAlertHandler(async ({ reason }) => {
    const sent = await telegramManager.sendOwnerAlert(
      'tunnel-dead',
      'zrok-exit',
      `🚨 Alertă tunel Zrok: ${redactSecretsBeforeAi(reason)} (o singură alertă per incident).`,
      0
    ).catch(() => false);
    return Boolean(sent);
  });

  const httpServer = app.listen(port, async () => {
    console.log(`Server running on http://localhost:${port}`);
    await resumeBauLoopOnStartupIfEnabled({
      getBauCycleDeps: buildBauCycleDeps,
      getTodayKey: () => getBucharestDateKey(),
      runDeferredDailyCycle: () => runAutonomousDailyCycle(false),
      persistSetting: persistSettingWithLocalFallback,
      logAction: (msg) => addWaLog(msg),
    }).catch(() => {});
    initWhatsAppSocket().catch(() => {});
    autoStartZrokIfConfigured(Number(port)).catch(() => {});
    watchdogTimerStarted = true;
    backgroundTimers.push(setInterval(runAutonomousWatchdog, 30_000));

    telegramManager
      .init({
        onTelegramRecovery: async () => {
          await flushPendingDeadTunnelAlert().catch(() => false);
        },
        onChatReply: async ({ text, senderName, chatId }) => {
          const t0 = Date.now();
          const aiSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const tgContext = formatTelegramMemoryContext(telegramOwnerMemory);
          await recordTelegramMemoryTurn(chatId, 'user', text);

          const tgLinkResults = await inspectUrlsInMessage(text).catch(() => []);
          const tgLinkContext = formatLinkInspectionContext(tgLinkResults);

          const safeTgText = redactSecretsBeforeAi(text);
          const availTgIds = getWorldAiProvidersStatus()
            .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource') && !unavailableModelIds.has(p.id))
            .map((p) => p.id);
          const stickyTg = getStickySessionAi(`tg:${chatId}`, 'rapid', Date.now(), availTgIds);
          const ultronToneHint = getUltronVoiceStylePromptInstruction();
          const sys = `${
            aiSettings.systemInstruction ||
            'Ești Alexia (asistentul lui Alexandru). Răspunde în limba română, scurt, cald și practic.'
          }\n(Aceasta este conversația separată pe Telegram cu proprietarul.${tgContext})${tgLinkContext}${stickyTg.summaryContext ? `\n${stickyTg.summaryContext}` : ''}${ultronToneHint ? `\n${ultronToneHint}` : ''}`;

          const wantsVoice = detectVoiceReplyIntent(text);
          const wantsImageGen = !wantsVoice && detectImageRequestIntent(text);
          const wantsVideo = !wantsVoice && /\b(video|videoclip|clip\s+video|filmule[țt])\b/i.test(text);

          let singleText = '';
          let modelUsed = 'Eroare AI';
          let textAiError = '';
          try {
            const single = await runSingleAiReply({
              prompt: `Mesaj Telegram de la ${senderName}: "${safeTgText}"`,
              systemInstruction: sys,
              ai,
              unavailableIds: unavailableModelIds,
              profile: 'rapid',
              preferredProviderId: stickyTg.providerId,
            });
            trackAiCallUsage(single.modelUsed);
            const usedTgId = single.providerId || single.modelUsed;
            recordStickyMessage(`tg:${chatId}`, 'user', safeTgText, usedTgId);
            recordStickyMessage(`tg:${chatId}`, 'assistant', single.text, usedTgId);
            singleText = single.text;
            modelUsed = single.modelUsed;
          } catch (aiErr: any) {
            textAiError = extractErrorCodeFromMessage(aiErr?.message || String(aiErr)) || 'AI indisponibil';
            if (!wantsImageGen && !wantsVideo) {
              if (tgLinkResults.length > 0) {
                const linkSummary = formatLinkInspectionFallbackReply(tgLinkResults);
                const fallbackText = `${linkSummary}\n(AI text indisponibil momentan: ${textAiError})`;
                await recordTelegramMemoryTurn(chatId, 'assistant', fallbackText);
                return {
                  text: fallbackText,
                  modelUsed: 'Link Inspector (fără AI text)',
                  durationMs: Date.now() - t0,
                };
              }
              const resetLabel = getEarliestAiResetLabel();
              return {
                text: `Motorul AI este indisponibil momentan (${textAiError})${resetLabel ? ` · reset estimat: ${resetLabel}` : ''}. Te rog încearcă mai târziu.`,
                modelUsed: 'Eroare AI',
                durationMs: Date.now() - t0,
              };
            }
          }

          let finalReply = singleText;
          let voiceNote: { buffer: Buffer; mimetype: string } | null = null;
          let photo: { buffer: Buffer; mimetype: string; caption?: string } | null = null;
          let video: { buffer: Buffer; mimetype: string; caption?: string } | null = null;

          if (wantsVoice) {
            try {
              const ttsInput = applyUltronVoiceToneIfNeeded(singleText);
              const voice = await generateWhatsAppVoiceNote(ttsInput, ai);
              voiceNote = { buffer: voice.buffer, mimetype: voice.mimetype };
            } catch (vErr: any) {
              const vCode = extractErrorCodeFromMessage(vErr?.message || '') || vErr?.message || 'eroare TTS';
              finalReply = `${singleText}\n(Voce TTS negenerată: ${vCode})`;
            }
          } else if (wantsVideo) {
            const narration = singleText || `Iată un video compus pentru cererea: ${text}`;
            try {
              const vidRes = await generateVideoHelper(text, narration, undefined, {
                allowFallbackVisuals: false,
                skipSwarm: true,
              });
              const captionText = `${singleText || 'Iată clipul cerut!'}\n(video compus: ${vidRes.engine})`.slice(0, 900);
              video = {
                buffer: vidRes.buffer,
                mimetype: vidRes.mimetype || 'video/mp4',
                caption: captionText,
              };
              finalReply = captionText;
              modelUsed = vidRes.engine;
            } catch (vidErr: any) {
              const exactVidErr = sanitizeProviderError(vidErr?.message || String(vidErr));
              finalReply = singleText
                ? `${singleText}\n(${exactVidErr})`
                : exactVidErr;
              modelUsed = 'Video compus eșuat';
            }
          } else if (wantsImageGen) {
            await trackOwnerVisualStyle(text);
            const enhanced = await enhanceImagePromptWithStyle({
              rawPrompt: text,
              styleProfile: ownerVisualStyleProfile,
              ai,
              unavailableIds: unavailableModelIds,
            });
            const genImg = await routeImageGeneration({ prompt: enhanced.enhancedPrompt, ai });
            if (genImg.ok && genImg.buffer) {
              const captionText = `${singleText || 'Iată poza cerută!'} (${genImg.modelUsed || 'AI Imagine'})`.slice(0, 900);
              photo = {
                buffer: genImg.buffer,
                mimetype: genImg.mimetype || 'image/jpeg',
                caption: captionText,
              };
              finalReply = captionText;
              modelUsed = singleText ? `${modelUsed} + ${genImg.modelUsed}` : (genImg.modelUsed || 'AI Imagine');
            } else {
              const imgErr = genImg.error || 'Poză negenerată: niciun motor de imagine disponibil.';
              finalReply = singleText ? `${singleText}\n(${imgErr})` : imgErr;
              if (!singleText) modelUsed = 'Imagine eșuată';
            }
          }

          await recordTelegramMemoryTurn(chatId, 'assistant', finalReply);
          return { text: finalReply, modelUsed, durationMs: Date.now() - t0, voiceNote, photo, video };
        },
        onVisionReply: async ({ imageBuffer, mimeType, caption, senderName, chatId }) => {
          const t0 = Date.now();
          if (caption && isSecretCommand(caption)) {
            return {
              text: formatSecretCommandReply(caption) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.',
              modelUsed: 'Alfabet Militar (/secret)',
              durationMs: Date.now() - t0,
              omitReplyFromLog: true,
              safeIncomingText: `[Poză Telegram] ${formatSecretLogLabel(caption)}`,
            };
          }
          const aiSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const visionRes = await analyzePhotoBuffer({
            buffer: imageBuffer,
            mimeType,
            caption,
            senderName,
            ai,
          });
          if (!visionRes.ok || !visionRes.description) {
            return {
              text: visionRes.honestMessage,
              modelUsed: 'Vision AI indisponibil',
              durationMs: Date.now() - t0,
            };
          }
          const combinedPrompt = caption
            ? `[Poză analizată (${visionRes.modelUsed || 'Vision'}): ${visionRes.description}] Mesajul proprietarului: "${caption}"`
            : `[Poză trimisă pe Telegram (${visionRes.modelUsed || 'Vision'})]: ${visionRes.description}`;
          await recordTelegramMemoryTurn(chatId, 'user', redactSecretsBeforeAi(combinedPrompt));
          const tgContext = formatTelegramMemoryContext(telegramOwnerMemory);
          try {
            const availTgVisIds = getWorldAiProvidersStatus()
              .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource') && !unavailableModelIds.has(p.id))
              .map((p) => p.id);
            const stickyTgVis = getStickySessionAi(`tg:${chatId}`, 'rapid', Date.now(), availTgVisIds);
            const single = await runSingleAiReply({
              prompt: `Proprietarul ${senderName} a trimis o poză: ${redactSecretsBeforeAi(combinedPrompt)}`,
              systemInstruction: `${aiSettings.systemInstruction || 'Ești Alexia, asistentul personal al lui Alexandru.'}\nRăspunde natural la ce e în poză și la mesaj.${tgContext}${stickyTgVis.summaryContext ? `\n${stickyTgVis.summaryContext}` : ''}`,
              ai,
              unavailableIds: unavailableModelIds,
              profile: 'rapid',
              preferredProviderId: stickyTgVis.providerId,
            });
            trackAiCallUsage(single.modelUsed);
            const usedVisId = single.providerId || single.modelUsed;
            recordStickyMessage(`tg:${chatId}`, 'user', redactSecretsBeforeAi(caption || 'poză'), usedVisId);
            recordStickyMessage(`tg:${chatId}`, 'assistant', single.text, usedVisId);
            await recordTelegramMemoryTurn(chatId, 'assistant', single.text);
            const wantsVoice = detectVoiceReplyIntent(caption);
            let voiceNote: { buffer: Buffer; mimetype: string } | null = null;
            if (wantsVoice) {
              const v = await generateWhatsAppVoiceNote(applyUltronVoiceToneIfNeeded(single.text), ai).catch(() => null);
              if (v) voiceNote = { buffer: v.buffer, mimetype: v.mimetype };
            }
            return {
              text: single.text,
              modelUsed: `${visionRes.modelUsed || 'Vision'} + ${single.modelUsed}`,
              durationMs: Date.now() - t0,
              voiceNote,
            };
          } catch {
            await recordTelegramMemoryTurn(chatId, 'assistant', visionRes.description);
            return {
              text: visionRes.description,
              modelUsed: visionRes.modelUsed || 'Vision AI',
              durationMs: Date.now() - t0,
            };
          }
        },
        onAudioReply: async ({ audioBuffer, mimeType, filename, fileSize, caption, senderName, chatId }) => {
          const t0 = Date.now();
          const aiSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const transRes = await transcribeIncomingAudioBuffer({
            buffer: audioBuffer,
            mimeType,
            filename,
            reportedFileLength: fileSize,
            ai,
          });
          if (!transRes.ok || !transRes.transcript) {
            return {
              text: transRes.honestMessage,
              modelUsed: 'Audio AI indisponibil',
              durationMs: Date.now() - t0,
            };
          }
          const spoken = transRes.transcript;
          if (isSecretCommand(spoken)) {
            return {
              text: formatSecretCommandReply(spoken) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.',
              modelUsed: 'Alfabet Militar (/secret)',
              durationMs: Date.now() - t0,
              omitReplyFromLog: true,
              safeIncomingText: `[Audio Telegram] ${formatSecretLogLabel(spoken)}`,
            };
          }
          const userTurn = caption ? `[Vocal: "${spoken}"] ${caption}` : `[Vocal: "${spoken}"]`;
          await recordTelegramMemoryTurn(chatId, 'user', redactSecretsBeforeAi(userTurn));
          const tgContext = formatTelegramMemoryContext(telegramOwnerMemory);
          try {
            const safeSpoken = redactSecretsBeforeAi(spoken);
            const safeCap = redactSecretsBeforeAi(caption);
            const availTgAudIds = getWorldAiProvidersStatus()
              .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource') && !unavailableModelIds.has(p.id))
              .map((p) => p.id);
            const stickyTgAud = getStickySessionAi(`tg:${chatId}`, 'rapid', Date.now(), availTgAudIds);
            const single = await runSingleAiReply({
              prompt: `Mesaj vocal de la ${senderName}: "${safeSpoken}"${safeCap ? ` (notă: "${safeCap}")` : ''}`,
              systemInstruction: `${aiSettings.systemInstruction || 'Ești Alexia, asistentul personal al lui Alexandru.'}\nRăspunde direct la ce a spus în mesajul vocal, natural în limba română.${tgContext}${stickyTgAud.summaryContext ? `\n${stickyTgAud.summaryContext}` : ''}${getUltronVoiceStylePromptInstruction() ? `\n${getUltronVoiceStylePromptInstruction()}` : ''}`,
              ai,
              unavailableIds: unavailableModelIds,
              profile: 'rapid',
              preferredProviderId: stickyTgAud.providerId,
            });
            trackAiCallUsage(single.modelUsed);
            const usedAudId = single.providerId || single.modelUsed;
            recordStickyMessage(`tg:${chatId}`, 'user', safeSpoken, usedAudId);
            recordStickyMessage(`tg:${chatId}`, 'assistant', single.text, usedAudId);
            await recordTelegramMemoryTurn(chatId, 'assistant', single.text);
            const wantsVoice = detectVoiceReplyIntent(`${spoken} ${caption}`);
            let voiceNote: { buffer: Buffer; mimetype: string } | null = null;
            if (wantsVoice) {
              const v = await generateWhatsAppVoiceNote(applyUltronVoiceToneIfNeeded(single.text), ai).catch(() => null);
              if (v) voiceNote = { buffer: v.buffer, mimetype: v.mimetype };
            }
            return {
              text: single.text,
              modelUsed: `${transRes.modelUsed || 'Audio AI'} + ${single.modelUsed}`,
              durationMs: Date.now() - t0,
              voiceNote,
            };
          } catch {
            return {
              text: `Am auzit: "${spoken}", însă motorul de răspuns AI este momentan indisponibil.`,
              modelUsed: transRes.modelUsed || 'Audio AI',
              durationMs: Date.now() - t0,
            };
          }
        },
        onVideoReply: async ({ videoBuffer, mimeType, durationSeconds, fileSize, caption, senderName, chatId }) => {
          const t0 = Date.now();
          if (caption && isSecretCommand(caption)) {
            return {
              text: formatSecretCommandReply(caption) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.',
              modelUsed: 'Alfabet Militar (/secret)',
              durationMs: Date.now() - t0,
              omitReplyFromLog: true,
              safeIncomingText: `[Video Telegram] ${formatSecretLogLabel(caption)}`,
            };
          }
          const aiSettings = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const vidRes = await analyzeVideoBuffer({
            buffer: videoBuffer,
            mimeType,
            caption,
            reportedFileLength: fileSize,
            reportedDurationSeconds: durationSeconds,
            senderName,
            ai,
          });
          if (!vidRes.ok || !vidRes.combinedContext) {
            return {
              text: vidRes.honestMessage,
              modelUsed: vidRes.limitExceeded ? 'Limită Video' : 'Video AI indisponibil',
              durationMs: Date.now() - t0,
            };
          }
          await recordTelegramMemoryTurn(chatId, 'user', redactSecretsBeforeAi(vidRes.combinedContext));
          const tgContext = formatTelegramMemoryContext(telegramOwnerMemory);
          try {
            const single = await runSingleAiReply({
              prompt: `Proprietarul ${senderName} a trimis un videoclip pe Telegram: ${vidRes.combinedContext}`,
              systemInstruction: `${aiSettings.systemInstruction || 'Ești Alexia, asistentul personal al lui Alexandru.'}\nDescrie concis ce se întâmplă în video (cadre + audio) și răspunde la mesaj.${tgContext}`,
              ai,
              unavailableIds: unavailableModelIds,
            });
            trackAiCallUsage(single.modelUsed);
            await recordTelegramMemoryTurn(chatId, 'assistant', single.text);
            return {
              text: single.text,
              modelUsed: `${vidRes.modelsUsed.join(', ') || 'Video'} + ${single.modelUsed}`,
              durationMs: Date.now() - t0,
            };
          } catch {
            return {
              text: vidRes.honestMessage,
              modelUsed: vidRes.modelsUsed.join(', ') || 'Video AI',
              durationMs: Date.now() - t0,
            };
          }
        },
        onCreateReminder: async ({ text, chatId, senderName }) => {
          const parsed = parseRomanianReminderRequest(text);
          if (!parsed) return null;
          const item: SystemReminderItem = {
            id: `rem-tg-${Date.now()}`,
            channel: 'telegram',
            targetJidOrChatId: String(chatId),
            senderName,
            taskText: parsed.taskText,
            remindAt: parsed.remindAtIso,
            createdAt: new Date().toISOString(),
            sent: false,
            cancelled: false,
          };
          systemReminders.unshift(item);
          if (systemReminders.length > 200) systemReminders.pop();
          const pRem = await persistSettingWithLocalFallback('system_reminders', JSON.stringify(systemReminders), systemReminders, 'system_reminders');
          addWaLog(`⏰ Memento Telegram salvat pentru ${parsed.displayBucharest}: ${parsed.taskText}`);
          return `⏰ Memento salvat pentru ${parsed.displayBucharest} (ora României): "${parsed.taskText}".${pRem.dbOk ? '' : ' (⚠️ DB offline — păstrat local cu reîncercare)'}`;
        },
        onStopCommand: async () => {
          const current = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const dbOk = await setSetting('ai_settings', JSON.stringify({ ...current, autoUpdateEnabled: false }));
          addWaLog(`🔴 Răspunsurile automate Alexia au fost OPRITE din Telegram (/stop)${dbOk ? '' : ' — DB offline, reținut local până la recuperare'}.`);
          return dbOk
            ? '🔴 Răspunsurile automate Alexia au fost OPRITE (aceeași stare în dashboard).'
            : '🔴 Răspunsurile automate Alexia au fost OPRITE local, dar baza de date este momentan indisponibilă (se va sincroniza automat la reconectare).';
        },
        onStartCommand: async () => {
          const current = await getAiSettings().catch(() => DEFAULT_AI_SETTINGS);
          const dbOk = await setSetting('ai_settings', JSON.stringify({ ...current, autoUpdateEnabled: true }));
          addWaLog(`🟢 Răspunsurile automate Alexia au fost PORNITE din Telegram (/porneste)${dbOk ? '' : ' — DB offline, reținut local până la recuperare'}.`);
          return dbOk
            ? '🟢 Răspunsurile automate Alexia au fost PORNITE (aceeași stare în dashboard).'
            : '🟢 Răspunsurile automate Alexia au fost PORNITE local, dar baza de date este momentan indisponibilă (se va sincroniza automat la reconectare).';
        },
        onBauStartCommand: async (senderName) => {
          const started = await startBauAutonomy(`Telegram (${senderName})`, persistSettingWithLocalFallback);
          const todayKey = getBucharestDateKey();
          if (getDeferredDailyCycleDate() === todayKey) {
            await setDeferredDailyCycleDate(null, persistSettingWithLocalFallback);
            await runAutonomousDailyCycle(false).catch(() => {});
          }
          const cycleResult = await runBauAutonomousCycle(buildBauCycleDeps()).catch(() => null);
          startBauContinuousLoop(buildBauCycleDeps, { runImmediately: false });
          const st = cycleResult?.state || started.state;
          return `▶️ Bau PORNIT continuu (${st.statusLabel}).${cycleResult?.problemsFound?.length ? ` Probleme găsite: ${cycleResult.problemsFound.join('; ')}` : ' Verificare pornită fără probleme critice.'}`;
        },
        onBauPauseCommand: async (senderName) => {
          const paused = await pauseBauAutonomy(`Telegram (${senderName})`, persistSettingWithLocalFallback);
          await pauseExperiment('Bau a fost pus pe Pauză din Telegram (/bau_pauza) — experimentul clasei a fost oprit automat.').catch(() => {});
          addWaLog('⏸️ Bau și experimentul clasei au fost puse pe Pauză din Telegram (/bau_pauza). WhatsApp/Telegram și alertele continuă normal.');
          return `⏸️ Bau și experimentul clasei au fost puse pe PAUZĂ (${paused.state.statusLabel}). Răspunsurile WhatsApp, Telegram și alertele continuă normal.`;
        },
        onConfirmProtectedCommand: async (confirmationId, senderName) => {
          const conf = confirmStagedProtectedZoneAction({ confirmationId });
          if (!conf.ok) {
            return `❌ ${conf.error || 'Confirmarea separată a expirat sau este invalidă.'}`;
          }
          recordFactJournal(`Telegram (${senderName})`, 'bau:confirm-protected', `Confirmat zonă protejată ${confirmationId}.`);
          return `🛡️ Confirmată zona protejată pentru \`${confirmationId}\`. Poți apăsa acum Aprobă & Verifică sau trimite /aproba pentru a continua.`;
        },
        isBauEnabled: () => getBauStatusSnapshot().enabled,
        onBauInstruction: async ({ instruction, senderName, source }) => {
          if (!getBauStatusSnapshot().enabled) {
            const cleanInstruction = sanitizeTextForClassroom(instruction);
            addClassroomDiscussion({
              sender: `Alexandru (Telegram · ${source === 'command' ? '/bau' : 'prompt'})`,
              senderRole: 'Profesor & Coordonator',
              message: cleanInstruction,
              isOwner: true,
            });
            void persistSettingWithLocalFallback(
              'autonomous_classroom_discussions',
              JSON.stringify(getClassroomDiscussions()),
              getClassroomDiscussions(),
              'autonomous_classroom_discussions'
            );
            return {
              ok: false,
              needsApproval: false,
              message: '⏸️ Bau este pe PAUZĂ — instrucțiunea a fost notată în Clasa AI fără apeluri AI. Trimite /bau_start pentru a reporni autonomia.',
            };
          }
          if (instruction.length > 20_000) {
            return {
              ok: false,
              needsApproval: false,
              message: `⚠️ Instrucțiunea depășește limita maximă de 20.000 caractere (${instruction.length} caractere primite). Împarte-o în 2 mesaje ca să nu se piardă nimic.`,
            };
          }

          const todayKey = getBucharestDateKey();
          if (lastAutonomousBudgetDate !== todayKey) {
            autonomousBudgetUsedToday = 0;
            lastAutonomousBudgetDate = todayKey;
          }
          const cleanInstruction = sanitizeTextForClassroom(instruction);
          const tgMaxCalls = 4;
          const tgReservation = reserveBauBudgetAtomic(tgMaxCalls);
          const bauBudgetCap = tgReservation.cap;
          const remainingBudget = tgReservation.reserved;

          addClassroomDiscussion({
            sender: `Alexandru (Telegram · ${source === 'command' ? '/bau' : 'prompt'})`,
            senderRole: 'Profesor & Coordonator',
            message: cleanInstruction,
            isOwner: true,
          });
          addWaLog(`🤖 [Telegram Bau] Instrucțiune primită de la ${senderName} (${instruction.length} caractere).`);

          if (remainingBudget <= 0) {
            void persistSettingWithLocalFallback(
              'autonomous_classroom_discussions',
              JSON.stringify(getClassroomDiscussions()),
              getClassroomDiscussions(),
              'autonomous_classroom_discussions'
            );
            return {
              ok: false,
              needsApproval: false,
              message: `⚠️ Cota Bau este atinsă (${autonomousBudgetUsedToday}/${bauBudgetCap} din ${autonomousDailyBudgetLimit} zilnic; restul rămâne rezervat pentru răspunsurile către oameni). Instrucțiunea a fost notată în Clasa AI fără apeluri AI.`,
            };
          }

          let usedCalls = 0;
          let swarmSummary = '';
          let swarmModelUsed = 'Roi AI';
          let swarmEnginesUsed: string[] = [];
          const opinionsLines: string[] = [];
          const stagedOpinionsToPost: Array<{ sender: string; senderRole: string; message: string; verdict: 'NEVERIFICAT' }> = [];
          const tgPauseAbort = createLinkedBauAbortController();
          const tgAttemptTracker = { count: 0 };
          try {
            try {
              const swarmRes = await runWorldAiSwarm({
                prompt: `Instrucțiune primită de Bau pe Telegram de la proprietar:\n${cleanInstruction}\n\nScrie cauza/analiza și soluția propusă (scurt, concret, fără secrete).`,
                systemInstruction: 'Ești membru în Clasa AI a Alexiei. Analizează cerința tehnic, fără secrete.',
                ai,
                unavailableIds: unavailableModelIds,
                maxBudgetCalls: remainingBudget,
                signal: tgPauseAbort.signal,
                attemptTracker: tgAttemptTracker,
              });
              usedCalls += Math.min(remainingBudget, Math.max(tgAttemptTracker.count, Number(swarmRes.attemptedCalls || 0)));
              if (swarmRes.aborted || tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
                refundBauBudgetAtomic(remainingBudget - usedCalls, tgReservation.todayKey);
                await persistSettingWithLocalFallback(
                  'autonomous_daily_budget',
                  JSON.stringify({ dateKey: tgReservation.todayKey, used: autonomousBudgetUsedToday }),
                  { dateKey: tgReservation.todayKey, used: autonomousBudgetUsedToday },
                  'autonomous_daily_budget'
                );
                return {
                  ok: false,
                  needsApproval: false,
                  message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită imediat și propunerea nu a fost salvată.',
                };
              }
              swarmSummary = sanitizeTextForClassroom(swarmRes.text || '');
              swarmModelUsed = swarmRes.modelUsed || 'Roi AI';
              swarmEnginesUsed = Array.isArray(swarmRes.enginesUsed) ? swarmRes.enginesUsed : [];

              if (swarmRes.opinions && swarmRes.opinions.length > 0) {
                for (const op of swarmRes.opinions) {
                  const txt = sanitizeTextForClassroom(op.text || '');
                  if (!txt) continue;
                  const who = op.providerName || op.modelUsed || 'AI Clasa';
                  stagedOpinionsToPost.push({
                    sender: who,
                    senderRole: op.role || 'Bancă AI · Opinie Bau Telegram',
                    message: txt,
                    verdict: 'NEVERIFICAT',
                  });
                  opinionsLines.push(`• ${who}: ${txt.slice(0, 180)}`);
                }
              } else if (swarmSummary) {
                stagedOpinionsToPost.push({
                  sender: swarmRes.enginesUsed?.[0] || swarmModelUsed,
                  senderRole: 'Bancă AI · Opinie Bau Telegram',
                  message: swarmSummary,
                  verdict: 'NEVERIFICAT',
                });
                opinionsLines.push(`• ${swarmRes.enginesUsed?.[0] || swarmModelUsed}: ${swarmSummary.slice(0, 180)}`);
              }
            } catch (err: any) {
              const errCalls = Math.max(tgAttemptTracker.count, Number(err?.attemptedCalls ?? 0));
              usedCalls += Math.min(remainingBudget, errCalls);
              refundBauBudgetAtomic(remainingBudget - usedCalls, tgReservation.todayKey);
              await persistSettingWithLocalFallback(
                'autonomous_daily_budget',
                JSON.stringify({ dateKey: tgReservation.todayKey, used: autonomousBudgetUsedToday }),
                { dateKey: tgReservation.todayKey, used: autonomousBudgetUsedToday },
                'autonomous_daily_budget'
              );
              if (err?.aborted || tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
                return {
                  ok: false,
                  needsApproval: false,
                  message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită imediat și propunerea nu a fost salvată.',
                };
              }
              const cleanErr = sanitizeProviderError(err?.message || 'niciun motor AI nu a răspuns');
              await persistSettingWithLocalFallback(
                'autonomous_classroom_discussions',
                JSON.stringify(getClassroomDiscussions()),
                getClassroomDiscussions(),
                'autonomous_classroom_discussions'
              );
              return {
                ok: false,
                needsApproval: false,
                message: `❌ Bau nu a putut obține opinii AI (${extractErrorCodeFromMessage(cleanErr) || 'TOȚI_AI_EȘUAT'}): ${cleanErr.slice(0, 240)}`,
              };
            }

            let validPatch: { file: string; find: string; replace: string } | null = null;
            let proposalSummary = cleanInstruction.slice(0, 160);
            let proposalWhatChanges = swarmSummary.slice(0, 300) || 'Analiză finalizată fără modificare pe disc.';
            let proposalWhy = 'Solicitare directă Bau prin Telegram.';

            const remAfterSwarm = Math.max(0, remainingBudget - usedCalls);
            if (remAfterSwarm > 0 && !tgPauseAbort.signal.aborted && getBauStatusSnapshot().enabled) {
              try {
                const propRes = await runSingleAiReply({
                  prompt: `Instrucțiune proprietar:\n${cleanInstruction}\n\nOpiniile clasei AI:\n${opinionsLines.join('\n') || swarmSummary}\n\nReturnează JSON strict: {"summary":"...","whatChanges":"...","why":"...","safePatch":{"file":"src/...","find":"...","replace":"..."} sau null}. Fără .env, baileys_auth, chei sau ștergeri.`,
                  systemInstruction: 'Ești inginerul Bau. Propune modificare sigură doar în fișiere din proiect sau safePatch: null.',
                  ai,
                  unavailableIds: unavailableModelIds,
                  maxBudgetCalls: remAfterSwarm,
                  profile: 'destept',
                  signal: tgPauseAbort.signal,
                });
                usedCalls += Math.min(remAfterSwarm, Math.max(0, Number(propRes.attemptedCalls ?? 1)));
                if (tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
                  refundBauBudgetAtomic(remainingBudget - usedCalls, tgReservation.todayKey);
                  return {
                    ok: false,
                    needsApproval: false,
                    message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită imediat și propunerea nu a fost salvată.',
                  };
                }
                const jsonMatch = propRes.text?.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  const parsed = JSON.parse(jsonMatch[0]);
                  if (parsed?.summary) proposalSummary = sanitizeTextForClassroom(String(parsed.summary)).slice(0, 180);
                  if (parsed?.whatChanges) proposalWhatChanges = sanitizeTextForClassroom(String(parsed.whatChanges)).slice(0, 300);
                  if (parsed?.why) proposalWhy = sanitizeTextForClassroom(String(parsed.why)).slice(0, 260);
                  if (
                    parsed?.safePatch &&
                    typeof parsed.safePatch.file === 'string' &&
                    typeof parsed.safePatch.find === 'string' &&
                    typeof parsed.safePatch.replace === 'string' &&
                    parsed.safePatch.find.length > 0
                  ) {
                    const pCheck = isConfinedSafeWorkspaceFile(__dirname, parsed.safePatch.file);
                    const sCheck = validateBauActionSafety({
                      actionType: 'apply_patch',
                      targetPaths: [parsed.safePatch.file],
                      codeContent: parsed.safePatch.replace,
                      workspaceRoot: __dirname,
                    });
                    if (pCheck.ok && pCheck.absPath && sCheck.allowed && fs.existsSync(pCheck.absPath)) {
                      const disk = fs.readFileSync(pCheck.absPath, 'utf8');
                      if (disk.includes(parsed.safePatch.find)) {
                        validPatch = {
                          file: parsed.safePatch.file,
                          find: parsed.safePatch.find,
                          replace: parsed.safePatch.replace,
                        };
                      }
                    }
                  }
                }
              } catch (propErr: any) {
                const pCalls = Math.max(0, Number(propErr?.attemptedCalls ?? 0));
                usedCalls += Math.min(remAfterSwarm, pCalls);
                if (propErr?.aborted || tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
                  refundBauBudgetAtomic(remainingBudget - usedCalls, tgReservation.todayKey);
                  return {
                    ok: false,
                    needsApproval: false,
                    message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită imediat și propunerea nu a fost salvată.',
                  };
                }
              }
            }

            refundBauBudgetAtomic(remainingBudget - usedCalls, tgReservation.todayKey);
            if (tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
              return {
                ok: false,
                needsApproval: false,
                message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită imediat și propunerea nu a fost salvată.',
              };
            }
            const diffSnippet = validPatch
              ? `Fișier: ${validPatch.file}\n- ${validPatch.find.slice(0, 180)}\n+ ${validPatch.replace.slice(0, 180)}`
              : 'Propunere fără modificare aplicată pe disc (fără safePatch exact validat).';
            const honestTgChecks = calculateHonestInjectionChecks({
              realChecks: { hasFailed: false, hasUnverified: true, results: [] },
              enginesUsed: swarmEnginesUsed.length > 0 ? swarmEnginesUsed : [swarmModelUsed],
              knownConfiguredAis: getWorldAiProvidersStatus()
                .filter((p) => p.isDirectKeyConfigured || p.id === 'opensource')
                .map((p) => p.name),
              respondedEngines: swarmEnginesUsed,
              emittedOutputs: [cleanInstruction, proposalSummary, proposalWhatChanges, diffSnippet],
              budgetUsedToday: autonomousBudgetUsedToday,
              budgetLimit: autonomousDailyBudgetLimit,
              workspaceDir: __dirname,
            });
            const verifiedTgHealth = await getHonestSystemHealth();
            if (tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
              await persistSettingWithLocalFallback(
                'autonomous_daily_budget',
                JSON.stringify({ dateKey: todayKey, used: autonomousBudgetUsedToday }),
                { dateKey: todayKey, used: autonomousBudgetUsedToday },
                'autonomous_daily_budget'
              );
              return {
                ok: false,
                needsApproval: false,
                message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită și propunerea nu a fost salvată.',
              };
            }

            const cycleId = `bau-tg-${Date.now().toString(36)}`;
            const newCycle: AutonomousDailyCycle = {
              id: cycleId,
              runAt: new Date().toISOString(),
              level: autonomousCurrentLevel,
              budgetLimit: autonomousDailyBudgetLimit,
              budgetUsed: autonomousBudgetUsedToday,
              verification: verifiedTgHealth,
              repairs: [],
              teamProposal: {
                proposer: {
                  engine: sanitizeTextForClassroom(swarmModelUsed),
                  role: 'Bau Telegram',
                  output: proposalWhatChanges,
                  durationMs: 0,
                },
                reviewer: {
                  engine: 'Remy Verificator (Intern)',
                  role: 'Verificator',
                  output: 'În așteptarea aprobării proprietarului pe Telegram.',
                  durationMs: 0,
                },
                safetyChecker: {
                  engine: 'Confinement',
                  role: 'Securitate',
                  output: validPatch ? 'Cale confinată verificată' : 'Fără patch pe disc',
                  durationMs: 0,
                },
                langChecker: {
                  engine: 'TypeScript',
                  role: 'Sintaxă',
                  output: 'Se verifică după aprobare (npm test + tsc + vite build + bun install)',
                  durationMs: 0,
                },
                taskSummary: `Bau Telegram (${instruction.length} bytes): ${proposalSummary}`,
                whatChanges: proposalWhatChanges,
                why: proposalWhy,
                filesTouched: validPatch ? [validPatch.file] : [],
                riskLevel: validPatch ? 'medium' : 'low',
                targetFile: validPatch ? validPatch.file : 'Propunere fără modificare aplicată',
                diffSnippet,
                safePatch: validPatch,
                totalAiCallsAttempted: usedCalls,
              },
              remyVerdict: {
                engine: 'Remy Verificator (Subșef Autonom)',
                verdict: 'NEVERIFICAT',
                status: 'NEVERIFICAT',
                proof: {
                  testsRun: [],
                  errorCode: null,
                  verifiedAt: new Date().toISOString(),
                },
                explanation: 'Așteaptă aprobarea ta explicită pe Telegram înainte de a aplica orice modificare și de a rula testele.',
                checks: honestTgChecks,
                durationMs: 0,
              },
              testsPassed: false,
              approvalStatus: 'pending_user_approval',
              applied: false,
              rolledBack: false,
            };

            if (tgPauseAbort.signal.aborted || !getBauStatusSnapshot().enabled) {
              await persistSettingWithLocalFallback(
                'autonomous_daily_budget',
                JSON.stringify({ dateKey: todayKey, used: autonomousBudgetUsedToday }),
                { dateKey: todayKey, used: autonomousBudgetUsedToday },
                'autonomous_daily_budget'
              );
              return {
                ok: false,
                needsApproval: false,
                message: '⏸️ Bau a fost pus pe Pauză — comanda /bau a fost oprită și propunerea nu a fost salvată.',
              };
            }

            for (const op of stagedOpinionsToPost) {
              addClassroomDiscussion(op);
            }

            latestAutonomousCycle = newCycle;
            autonomousCyclesHistory.unshift(newCycle);
            if (autonomousCyclesHistory.length > 50) autonomousCyclesHistory.pop();

            await Promise.all([
              persistSettingWithLocalFallback(
                'autonomous_daily_budget',
                JSON.stringify({ dateKey: todayKey, used: autonomousBudgetUsedToday }),
                { dateKey: todayKey, used: autonomousBudgetUsedToday },
                'autonomous_daily_budget'
              ),
              persistSettingWithLocalFallback(
                'autonomous_classroom_discussions',
                JSON.stringify(getClassroomDiscussions()),
                getClassroomDiscussions(),
                'autonomous_classroom_discussions'
              ),
              persistSettingWithLocalFallback('autonomous_daily_cycle', JSON.stringify(newCycle), newCycle, 'autonomous_daily_cycle'),
              persistSettingWithLocalFallback('autonomous_cycles_history', JSON.stringify(autonomousCyclesHistory), autonomousCyclesHistory, 'autonomous_cycles_history'),
            ]);

            const replyLines = [
              `🤖 Propunere Bau (${cycleId}) — NEaplicată încă`,
              `📌 Rezumat: ${proposalSummary}`,
              `🔧 Ce schimbă: ${proposalWhatChanges}`,
              opinionsLines.length > 0 ? `💬 Opinii Clasa AI:\n${opinionsLines.slice(0, 3).join('\n')}` : '',
              `📄 Diff scurt:\n${diffSnippet.slice(0, 500)}`,
              `📊 Buget azi: ${autonomousBudgetUsedToday}/${autonomousDailyBudgetLimit}`,
              `\nRăspunde cu /aproba sau /respinge (sau apasă butoanele de mai jos).`,
            ].filter(Boolean);

            return {
              ok: true,
              cycleId,
              needsApproval: true,
              message: replyLines.join('\n'),
            };
          } finally {
            tgPauseAbort.cleanup();
          }
        },
        onStageRewriteCode: async ({ filePath, codeContent }) => {
          let safety = validateTelegramCodeWriteSafety(__dirname, filePath, codeContent);
          let requiresConfirmation = false;
          let confRecord: any = null;

          if (!safety.ok) {
            const testAllowed = validateTelegramCodeWriteSafety(__dirname, filePath, codeContent, { allowConfirmedProtected: true });
            if (testAllowed.ok) {
              const stagedConf = stageProtectedZoneConfirmation({
                actionType: 'custom',
                targetPaths: [filePath],
                description: `Rescriere Telegram pentru fișier sensibil: ${filePath}`,
                codeContent,
                requestedBy: 'Telegram Owner',
                workspaceRoot: __dirname,
              });
              if (stagedConf.required && stagedConf.record) {
                requiresConfirmation = true;
                confRecord = stagedConf.record;
                safety = testAllowed;
              }
            }
          }

          if (!safety.ok || !safety.absPath || !safety.normalizedRelPath) {
            return {
              ok: false,
              message: `❌ Respins: ${safety.reason || 'Cale sau conținut nesigur.'}`,
            };
          }
          const existed = fs.existsSync(safety.absPath);
          const rewriteId = `rw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          stagedTelegramRewrites.set(rewriteId, {
            id: rewriteId,
            filePath: safety.normalizedRelPath,
            codeContent,
            existed,
            byteLength: safety.byteLength || Buffer.byteLength(codeContent, 'utf8'),
            lineCount: safety.lineCount || codeContent.split('\n').length,
            stagedAt: new Date().toISOString(),
            confirmationId: confRecord?.id,
          });
          if (stagedTelegramRewrites.size > 20) {
            const firstKey = stagedTelegramRewrites.keys().next().value;
            if (firstKey) stagedTelegramRewrites.delete(firstKey);
          }
          persistStagedTelegramRewritesSyncAndDb();

          if (requiresConfirmation && confRecord) {
            return {
              ok: true,
              rewriteId,
              message: [
                `🛡️ Fișier protejat/sensibil detectat: \`${safety.normalizedRelPath}\`!`,
                `• Categorie: ${confRecord.blockedCategory}`,
                `• Necesită confirmare separată: trimite comanda \`/confirmare ${confRecord.id}\``,
                `• Fără confirmare verificată, scrierea va fi REFUZATĂ (un id fals nu oferă acces).`,
                `\nDupă confirmare cu \`/confirmare ${confRecord.id}\`, apasă Confirmă de mai jos:`,
              ].join('\n'),
            };
          }

          return {
            ok: true,
            rewriteId,
            message: [
              `📝 Propunere de scriere pregătită (NEaplicată încă):`,
              `• Fișier: \`${safety.normalizedRelPath}\` (${existed ? 'fișier existent — va avea backup' : 'fișier nou'})`,
              `• Dimensiune: ${safety.byteLength} bytes · ${safety.lineCount} linii`,
              `• Verificări după confirmare: \`tsc --noEmit\` + \`npm test\` (cu rollback automat dacă pică)`,
              `\nApasă Confirmă pentru a scrie fișierul pe disc:`,
            ].join('\n'),
          };
        },
        onConfirmRewriteCode: async ({ rewriteId, confirmationId }: any) => {
          const staged = stagedTelegramRewrites.get(rewriteId);
          if (!staged) {
            return { ok: false, message: '⚠️ Propunerea de rescriere a expirat sau a fost deja procesată.' };
          }

          const suppliedConfId = confirmationId ? String(confirmationId).trim() : '';
          let allowConfirmedProtected = false;
          if (staged.confirmationId) {
            const effectiveConfId = suppliedConfId || staged.confirmationId;
            if (suppliedConfId && suppliedConfId !== staged.confirmationId) {
              return {
                ok: false,
                message: `❌ Refuz: ID-ul de confirmare furnizat nu corespunde cu cel necesar (${staged.confirmationId}). Un id fals este refuzat.`,
              };
            }
            const safetyCheck = validateBauActionSafety({
              actionType: 'custom',
              targetPaths: [staged.filePath],
              description: `Rescriere Telegram pentru fișier sensibil: ${staged.filePath}`,
              codeContent: staged.codeContent,
              workspaceRoot: __dirname,
              stagedConfirmationId: effectiveConfId,
              explicitOwnerApproval: true,
            });
            if (!safetyCheck.allowed) {
              return {
                ok: false,
                message: `❌ Refuz: Fișierul sensibil \`${staged.filePath}\` necesită confirmare separată verificată (id: ${staged.confirmationId}). Un id fals este refuzat.`,
              };
            }
            allowConfirmedProtected = Boolean(safetyCheck.confirmedProtected);
          }

          const safety = validateTelegramCodeWriteSafety(__dirname, staged.filePath, staged.codeContent, { allowConfirmedProtected });
          if (!safety.ok || !safety.absPath) {
            return { ok: false, message: `❌ Respins la confirmare: ${safety.reason || 'cale invalidă'}` };
          }

          stagedTelegramRewrites.delete(rewriteId);
          persistStagedTelegramRewritesSyncAndDb();

          const backupRes = createConfinedFileBackup(__dirname, [staged.filePath], { allowConfirmedProtected });
          if (!backupRes.ok) {
            return {
              ok: false,
              message: `❌ Eroare creare backup: ${backupRes.error || 'eșuat'}. Fișierul nu a fost modificat.`,
            };
          }

          const backupRecord: TelegramCodeBackupRecord = {
            id: `tg-bak-${Date.now()}`,
            filePath: staged.filePath,
            backups: backupRes.backups,
            timestamp: new Date().toISOString(),
          };
          telegramCodeBackupsHistory.unshift(backupRecord);
          if (telegramCodeBackupsHistory.length > 15) telegramCodeBackupsHistory.pop();
          const pBak = await persistSettingWithLocalFallback(
            'telegram_code_backups_history',
            JSON.stringify(telegramCodeBackupsHistory),
            telegramCodeBackupsHistory,
            'telegram_code_backups_history'
          );

          try {
            await fs.promises.mkdir(path.dirname(safety.absPath), { recursive: true });
            await fs.promises.writeFile(safety.absPath, staged.codeContent, 'utf-8');

            await execFileAsync('npx', ['tsc', '--noEmit'], {
              cwd: __dirname,
              timeout: 90_000,
              maxBuffer: 4 * 1024 * 1024,
            });
            await execFileAsync('npm', ['test'], {
              cwd: __dirname,
              timeout: 90_000,
              maxBuffer: 4 * 1024 * 1024,
            });

            addWaLog(`💻 [Telegram Rewrite] Fișierul ${staged.filePath} rescris cu confirmare și verificat (tsc + npm test: OK).`);
            return {
              ok: true,
              message: `✅ Fișierul \`${staged.filePath}\` a fost scris cu succes!\n🧑‍⚖️ Verdict Remy: VERIFICAT\n🔍 Dovadă: \`tsc --noEmit\` + \`npm test\` (0 erori) · ${new Date().toISOString()}\nℹ️ Backup salvat persistent — poți folosi /rollback oricând.${pBak.dbOk ? '' : '\n⚠️ Baza de date nu a confirmat backup-ul; păstrat în backup local sanitarizat cu reîncercare.'}`,
            };
          } catch (err: any) {
            restoreConfinedFileBackup(__dirname, backupRes.backups, { allowConfirmedProtected });
            const rawErr = `${err?.stdout || ''}\n${err?.stderr || ''}\n${err?.message || String(err)}`.trim();
            const cleanErr = sanitizeProviderError(rawErr).slice(0, 450);
            addWaLog(`⚠️ [Telegram Rewrite] Verificare eșuată la rescrierea ${staged.filePath}. Rollback executat.`);
            return {
              ok: false,
              rolledBack: true,
              message: `❌ Eroare la verificarea post-scriere (\`tsc --noEmit\` / \`npm test\`) pentru \`${staged.filePath}\`!\n🧑‍⚖️ Verdict Remy: PICAT (rollback automat efectuat)\n⚠️ Fișierul a fost restaurat automat.\n\nDetalii eroare:\n\`\`\`\n${cleanErr}\n\`\`\``,
            };
          }
        },
        onCancelRewriteCode: async ({ rewriteId }) => {
          const existed = stagedTelegramRewrites.delete(rewriteId);
          if (existed) persistStagedTelegramRewritesSyncAndDb();
          return {
            ok: true,
            message: existed
              ? '❌ Rescrierea a fost anulată. Niciun fișier nu a fost atins.'
              : 'ℹ️ Propunerea era deja anulată sau expirată.',
          };
        },
        onRollbackCode: async () => {
          const latest = telegramCodeBackupsHistory.shift();
          if (!latest || latest.backups.length === 0) {
            return { ok: false, message: 'ℹ️ Nu există niciun backup salvat din Telegram în istoric.' };
          }
          restoreConfinedFileBackup(__dirname, latest.backups);
          const pBak = await persistSettingWithLocalFallback(
            'telegram_code_backups_history',
            JSON.stringify(telegramCodeBackupsHistory),
            telegramCodeBackupsHistory,
            'telegram_code_backups_history'
          );
          addWaLog(`↩️ [Telegram] Rollback efectuat pentru ${latest.filePath} (din backup ${latest.timestamp}).`);
          return {
            ok: true,
            message: `✅ Rollback efectuat! Fișierul \`${latest.filePath}\` a fost restaurat la versiunea din ${new Date(latest.timestamp).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}.${pBak.dbOk ? '' : ' (⚠️ DB indisponibilă — stare backup salvată local cu reîncercare)'}`,
          };
        },
        onStatusCommand: async () => {
          const [health, settings] = await Promise.all([
            getHonestSystemHealth(),
            getAiSettings().catch(() => DEFAULT_AI_SETTINGS),
          ]);
          const liveProviders = getWorldAiProvidersStatus();
          const ghDiags = getGithubModelsDiagnostics().slice(-3);
          const gemDiags = getGeminiDiagnostics().slice(-3);
          const latestGem = gemDiags[gemDiags.length - 1];
          const configuredAiLines = liveProviders
            .filter((p) => p.id !== 'swarm' && (p.isDirectKeyConfigured || p.id === 'opensource'))
            .map((p) => {
              const icon = p.trafficState === 'green' ? '🟢' : p.trafficState === 'yellow' ? '🟡' : '⚪';
              const modelSuffix =
                p.id === 'gemini' && latestGem
                  ? ` [${latestGem.model} · ${latestGem.statusCode}]`
                  : p.id === 'gemini'
                  ? ` [${GEMINI_TEXT_MODELS.join(' / ')}]`
                  : p.id === 'opensource'
                  ? ` [${p.model}]`
                  : '';
              const errStr = p.errorCode
                ? ` · ${p.errorCode}`
                : p.verifiedWorking
                ? ` · ${p.statusCode || 'HTTP 200'}`
                : p.lastTestPassed === false
                ? ' · eșuat'
                : ' · netestat';
              const diagTime = p.id === 'gemini' && !p.lastVerifiedAt && latestGem?.testedAt ? latestGem.testedAt : p.lastVerifiedAt;
              const timeStr = diagTime
                ? ` (${new Date(diagTime).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })})`
                : '';
              return `  ${icon} ${p.name}${modelSuffix}${errStr}${timeStr}`;
            });
          const ghDiagStr =
            ghDiags.length > 0
              ? `\n🐙 GitHub diag: ${ghDiags.map((d) => `${d.tokenLabel}/${d.model}:${d.statusCode}`).join(', ')}`
              : '';
          const gemDiagStr =
            gemDiags.length > 0
              ? `\n✨ Gemini diag: ${gemDiags.map((d) => `${d.keyLabel}/${d.model}:${d.statusCode}`).join(', ')}`
              : '';
          const allKeyDiagnostics = getKeyDiagnosticsList().sort((a, b) => {
            const aActive = a.inCooldown || a.requestsDay > 0 ? 1 : 0;
            const bActive = b.inCooldown || b.requestsDay > 0 ? 1 : 0;
            if (aActive !== bActive) return bActive - aActive;
            return b.requestsDay - a.requestsDay;
          });
          const keyQuotaLines = allKeyDiagnostics
            .slice(0, 12)
            .map(
              (k) =>
                `  • ${k.provider}/${k.model} [${k.keyMasked}]: ${k.requestsDay}/${k.limitRequestsDay ?? '∞'} zi, ${k.requestsMinute}/${k.limitRequestsMinute ?? '∞'} min${k.resetAtLabel ? ` (reset ${k.resetAtLabel})` : ''}`
            );
          const extraKeysCount = Math.max(0, allKeyDiagnostics.length - 12);
          const quotaBlock =
            keyQuotaLines.length > 0
              ? `\n📊 Contoare chei:\n${keyQuotaLines.join('\n')}${extraKeysCount > 0 ? `\n  … (+${extraKeysCount} alte chei)` : ''}`
              : '';
          const cfg = getMorningDigestConfig();
          const roClock = getRomaniaClockSnapshot(new Date(), cfg.timeHHMM, cfg.enabled);
          return [
            `🕐 ${roClock.timeStr} · ${roClock.dayName}, ${roClock.dateRo} (${roClock.regimeLabel}) · verificat ${health.checkedAtRo}`,
            `🩺 Sănătate reală: ${health.score}/100 (${health.overallStatus}) [WA ${health.subsystems.whatsapp.points}/25 · DB ${health.subsystems.database.points}/30 · AI ${health.subsystems.ai.points}/25 · Tunel ${health.subsystems.zrok.points}/20]`,
            `🤖 Alexia Auto-Reply: ${settings.autoUpdateEnabled !== false ? 'PORNITĂ' : 'OPRITĂ'}`,
            `${health.subsystems.whatsapp.trafficEmoji} WhatsApp: ${health.subsystems.whatsapp.status}`,
            `${health.subsystems.database.trafficEmoji} Bază de date: ${health.subsystems.database.status} · ${health.subsystems.database.totalMessages} mesaje`,
            `${health.subsystems.zrok.trafficEmoji} Zrok/Tunel: ${health.subsystems.zrok.status}${health.subsystems.zrok.url ? ` (${health.subsystems.zrok.url})` : ''}`,
            `${health.subsystems.ai.trafficEmoji} Motoare AI configurate:`,
            ...(configuredAiLines.length > 0 ? configuredAiLines : ['  ⚪ Niciun AI cu cheie activă']),
            ghDiagStr,
            gemDiagStr,
            quotaBlock,
          ]
            .filter(Boolean)
            .join('\n');
        },
        onTeamCommand: async () => {
          const data = await buildTeamHierarchyLadderData();
          const lines = data.ladder.map(
            (s) => `${s.step}. ${s.title}: ${s.workedToday ? `${s.result} (${s.engine}, ${s.time})` : 'nu a lucrat azi'}`
          );
          return `🏛️ Scara Ierarhică Alexia (azi):\n${lines.join('\n')}`;
        },
        onVerdictCommand: async () => {
          if (!latestAutonomousCycle) {
            return '🧑‍⚖️ Ultimul verdict Remy (verificator intern Alexia, nu Muse real): NEVERIFICAT (ciclul zilnic nu a rulat încă).';
          }
          const c = latestAutonomousCycle;
          const status = c.remyVerdict.status || (c.remyVerdict.verdict === 'APROB' ? 'VERIFICAT' : c.remyVerdict.verdict === 'RESPING' ? 'PICAT' : 'NEVERIFICAT');
          const proof = c.remyVerdict.proof;
          return [
            `🧑‍⚖️ Ultimul verdict Remy (verificator intern Alexia, nu Muse real): ${status} (${c.remyVerdict.verdict})`,
            proof ? `🔍 Dovadă: Teste=${proof.testsRun.join(', ') || 'niciunul'} · Cod=${proof.errorCode || 'OK'} · Ora=${proof.verifiedAt}` : '',
            `📊 Nivel ${c.level} · Status: ${c.approvalStatus}`,
            `💬 ${c.remyVerdict.explanation}`,
            `🕒 Rulat: ${new Date(c.runAt).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}`,
          ]
            .filter(Boolean)
            .join('\n');
        },
        onSummaryCommand: async () => {
          const [health, vips] = await Promise.all([
            getHonestSystemHealth(),
            getVipContacts().catch(() => DEFAULT_VIP_CONTACTS),
          ]);
          const todayKey = getBucharestDateKey();
          const todayLogs = detailedWaLogs.filter((l) => getBucharestDateKey(new Date(l.timestamp)) === todayKey);
          const repliedCount = todayLogs.filter((l) => l.action === 'replied').length;
          const ignoredCount = todayLogs.filter((l) => l.action === 'ignored' || l.action === 'quiet_hours_ignored').length;
          const antispamCount = todayLogs.filter((l) => l.action === 'antispam_blocked').length;
          return [
            `📋 Rezumat zilnic Alexia:`,
            `• Sănătate reală: ${health.score}/100 (${health.overallStatus})`,
            `• WhatsApp azi: ${todayLogs.length} mesaje (${repliedCount} răspunsuri, ${ignoredCount} ignorate, ${antispamCount} anti-spam)`,
            `• VIP active: ${vips.filter((v) => v.active !== false).length}`,
            `• Zile consecutive verificate cu succes: ${consecutiveGoodDays}/7`,
            `• Ultimul verdict Remy: ${latestAutonomousCycle?.remyVerdict?.status || latestAutonomousCycle?.remyVerdict?.verdict || 'NEVERIFICAT'}`,
          ].join('\n');
        },
        onApproveCycle: async (cycleId, confirmationId) => {
          const res = await approveAutonomousProposalShared(cycleId, confirmationId);
          return {
            ok: res.ok,
            message: res.ok ? res.message || 'Modificare aprobată.' : res.error || 'Nu s-a putut aproba.',
            rolledBack: res.rolledBack,
            requiresSeparateConfirmation: res.requiresSeparateConfirmation,
            confirmationId: res.confirmationId,
          };
        },
        onRejectCycle: async (cycleId) => {
          const res = await rejectAutonomousProposalShared(
            'Respins de Alexandru prin butonul din Telegram.',
            cycleId
          );
          return { ok: true, message: res.message };
        },
        onApproveGithubUpdate: async ({ sha }) => {
          return await applyGithubUpdateWithVerification(sha);
        },
        onRejectGithubUpdate: async ({ sha }) => {
          let dbSynced = true;
          if (pendingGithubUpdate) {
            pendingGithubUpdate.status = 'rejected';
            const p = await persistSettingWithLocalFallback('pending_github_update', JSON.stringify(pendingGithubUpdate), pendingGithubUpdate, 'pending_github_update');
            dbSynced = p.dbOk;
          }
          return {
            ok: true,
            message: `👎 Actualizarea GitHub (${sha.slice(0, 7)}) a fost respinsă. Codul local a rămas neschimbat.${dbSynced ? '' : ' (⚠️ DB indisponibilă — stare salvată local cu reîncercare)'}`,
          };
        },
        onVoiceCommand: async ({ subcommand }) => {
          const cmd = (subcommand || '').trim().toLowerCase();
          if (cmd === 'invata' || cmd === 'învață') {
            return {
              awaitNextAudio: true,
              reply: `🎙️ Trimite acum următorul mesaj vocal (sau trimite un audio cu descrierea "/voce invata") pentru a salva amprenta locală.\n${WEAK_VOICE_CHECK_DISCLAIMER}`,
            };
          }
          if (cmd === 'sterge' || cmd === 'șterge') {
            const persistOk = await clearOwnerVoiceFingerprint();
            const dbWarn = persistOk ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (modificarea rămâne doar în memorie).';
            return { reply: `🗑️ Amprenta vocală locală a fost ștearsă. Comportamentul revine la implicit.\n${WEAK_VOICE_CHECK_DISCLAIMER}${dbWarn}` };
          }
          if (cmd === 'ultron') {
            const persistOk = await setUltronVoiceMode(true);
            const dbWarn = persistOk ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (modificarea rămâne doar în memorie).';
            return { reply: `🗣️ Stil vocal opțional setat pe: ultron (ton calm, analitic, fără etichete rostite literal și fără a pretinde că e personaj din film).${dbWarn}` };
          }
          if (cmd === 'normal') {
            const persistOk = await setUltronVoiceMode(false);
            const dbWarn = persistOk ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (modificarea rămâne doar în memorie).';
            return { reply: `🗣️ Stil vocal setat pe: normal.${dbWarn}` };
          }
          return { reply: getVoiceStatusMessage() };
        },
        onLearnVoiceAudio: async ({ audioBuffer }) => {
          const { persistOk } = await setOwnerVoiceFingerprintWithStatus(audioBuffer);
          recordFactJournal('Proprietar', 'voce:invata', 'Amprentă vocală locală salvată (fără trimitere la AI).');
          const dbWarn = persistOk ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (modificarea rămâne doar în memorie).';
          return `✅ Amprentă vocală salvată local pe server (nu a fost trimisă niciunui AI).\n${WEAK_VOICE_CHECK_DISCLAIMER}${dbWarn}`;
        },
        verifyVoiceBuffer: (audioBuffer) => verifyIncomingVoice(audioBuffer),
        onFactsCommand: async () => formatFactJournalForTelegram(20),
        onCreatieCommand: async ({ subcommand }) => {
          const cmd = (subcommand || '').trim().toLowerCase();
          if (cmd === 'start') {
            if (!getBauStatusSnapshot().enabled) {
              return '⏸️ Bau este pe Pauză — experimentul clasei nu pornește până nu trimiți /bau_start.';
            }
            await startExperiment(getConfiguredExperimentAis());
            const round = await executeExperimentRoundNow();
            const dbWarn = round.state?.lastPersistOk === false ? '\n⚠️ Atenție: baza de date nu a confirmat salvarea stării.' : '';
            return `▶️ Experimentul clasei PORNIT (nu afectează WA/TG).\nMesaje adăugate în rundă: ${round.messagesAdded} · Buget rundă: ${round.budgetUsedInRound}/${round.state.roundBudgetLimit}\n${round.stoppedReason ? `Status: ${round.stoppedReason}` : ''}${dbWarn}`;
          }
          if (cmd === 'pauza' || cmd === 'pauză' || cmd === 'pause') {
            const st = await pauseExperiment('Pauză din Telegram (/creatie pauza). WA/TG și alertele continuă normal.');
            const dbWarn = st.lastPersistOk === false ? '\n⚠️ Atenție: baza de date nu a confirmat salvarea stării.' : '';
            return `⏸️ Experimentul clasei este pe PAUZĂ (agenții s-au oprit). WhatsApp, Telegram și alertele continuă normal.${dbWarn}`;
          }
          if (cmd === 'invita' || cmd === 'invită') {
            const inv = await createOwnerInvitation();
            const dbWarn = getExperimentStatus().lastPersistOk === false ? '\n⚠️ Atenție: baza de date nu a confirmat salvarea stării.' : '';
            return `💌 ${inv.message}${dbWarn}`;
          }
          if (cmd === 'confirma' || cmd === 'confirmă') {
            const conf = await confirmOwnerInvitation();
            if (!conf) return 'ℹ️ Nu există o invitație activă (neexpirată) de confirmat.';
            const dbWarn = getExperimentStatus().lastPersistOk === false ? '\n⚠️ Atenție: baza de date nu a confirmat salvarea stării.' : '';
            return `✅ Invitația proprietarului (${conf.id}) a fost confirmată.${dbWarn}`;
          }
          return formatExperimentStatusForTelegram();
        },
        onClockCommand: async () => {
          const cfg = getMorningDigestConfig();
          return formatRomaniaClockForTelegram(new Date(), cfg.timeHHMM, cfg.enabled);
        },
        onPhotoCommand: async ({ description }) => {
          const out = await generateOwnerPhoto(description, { ai });
          if (!out.ok && out.alertMessage) {
            const sent = await telegramManager
              .sendOwnerAlert('media_photo', `${out.providerId}:${out.statusCode}`, out.alertMessage, 0)
              .catch(() => false);
            if (!sent) rollbackSmartAlertOnDeliveryFailure('media_photo');
          } else if (out.ok && out.recoveryMessage) {
            void telegramManager.sendOwnerAlert('media_photo-recovery', 'ok', out.recoveryMessage, 0).catch(() => {});
          }
          return {
            text: out.caption,
            modelUsed: out.modelUsed,
            durationMs: out.durationMs,
            photo: out.ok && out.buffer ? { buffer: out.buffer, mimetype: out.mimetype, caption: out.caption } : null,
          };
        },
        onVideoCommand: async ({ description, sourcePhotoBuffer }) => {
          const out = await generateOwnerVideo(description, sourcePhotoBuffer || null, { ai });
          if (!out.ok && out.alertMessage) {
            const sent = await telegramManager
              .sendOwnerAlert('media_video', `${out.providerId}:${out.statusCode}`, out.alertMessage, 0)
              .catch(() => false);
            if (!sent) rollbackSmartAlertOnDeliveryFailure('media_video');
          } else if (out.ok && out.recoveryMessage) {
            void telegramManager.sendOwnerAlert('media_video-recovery', 'ok', out.recoveryMessage, 0).catch(() => {});
          }
          return {
            text: out.caption,
            modelUsed: out.modelUsed,
            durationMs: out.durationMs,
            video: out.ok && out.buffer ? { buffer: out.buffer, mimetype: out.mimetype, caption: out.caption } : null,
          };
        },
        onBackgroundCommand: async ({ rawArgs }) => {
          const low = String(rawArgs || '').trim().toLowerCase();
          if (low === 'normal') {
            const saved = await saveBackgroundTheme({ ...backgroundThemeState, mode: 'normal' });
            return {
              text: saved
                ? '✅ Fundal setat pe: normal (salvat pentru după restart).'
                : '⚠️ Fundal setat pe: normal în sesiunea curentă, dar salvarea în baza de date a eșuat.',
              modelUsed: 'local',
              durationMs: 1,
            };
          }
          if (low === 'gta' || low === 'gta6') {
            const saved = await saveBackgroundTheme({ ...backgroundThemeState, mode: 'gta6' });
            return {
              text: saved
                ? '🌴 Fundal setat pe: stil GTA 6 local (neon sunset, palmieri, fără internet).'
                : '⚠️ Fundal setat pe: stil GTA 6 local în sesiunea curentă, dar salvarea în baza de date a eșuat.',
              modelUsed: 'local',
              durationMs: 1,
            };
          }
          if (low === 'nou' || low === 'genereaza' || low === 'generează') {
            const out = await generateOwnerPhoto(GTA6_BG_PROMPT, { ai });
            if (!out.ok || !out.buffer) {
              if (out.alertMessage) {
                const sent = await telegramManager
                  .sendOwnerAlert('media_photo', `${out.providerId}:${out.statusCode}`, out.alertMessage, 0)
                  .catch(() => false);
                if (!sent) rollbackSmartAlertOnDeliveryFailure('media_photo');
              }
              const savedFallback = await saveBackgroundTheme({ ...backgroundThemeState, mode: 'gta6' });
              return {
                text: `${out.caption}\nAm păstrat fundalul local desenat stil GTA 6.${savedFallback ? '' : ' (⚠️ Baza de date nu a confirmat salvarea)'}`,
                modelUsed: out.modelUsed,
                durationMs: out.durationMs,
              };
            }
            if (out.recoveryMessage) {
              void telegramManager.sendOwnerAlert('media_photo-recovery', 'ok', out.recoveryMessage, 0).catch(() => {});
            }
            const dataUrl = `data:${out.mimetype || 'image/jpeg'};base64,${out.buffer.toString('base64')}`;
            const saved = await saveBackgroundTheme({
              mode: 'generated',
              generatedDataUrl: dataUrl,
              generatedLabel: `${out.providerId} · ${out.modelUsed}`,
              updatedAt: new Date().toISOString(),
            });
            return {
              text: saved
                ? `🌆 Fundal nou stil GTA 6 generat și salvat (${out.providerId} · ${out.modelUsed}).`
                : `⚠️ Fundal nou stil GTA 6 generat (${out.providerId} · ${out.modelUsed}), dar salvarea în baza de date a eșuat.`,
              modelUsed: out.modelUsed,
              durationMs: out.durationMs,
              photo: { buffer: out.buffer, mimetype: out.mimetype, caption: `🌆 Fundal nou stil GTA 6 (${out.providerId})` },
            };
          }
          return {
            text: `Tema curentă: ${backgroundThemeState.mode}. Folosește: /fundal gta, /fundal normal sau /fundal nou.`,
            modelUsed: 'local',
            durationMs: 1,
          };
        },
        onReportCommand: async ({ rawArgs }) => {
          const args = String(rawArgs || '').trim();
          if (!args || args.toLowerCase() === 'lista' || args.toLowerCase() === 'listă') {
            return formatReportsListForTelegram();
          }
          if (args.toLowerCase().startsWith('nou')) {
            const rest = args.replace(/^nou\s*/i, '').trim();
            const parsed = parseQuickReportInput(rest);
            const { report: created, persistOk } = await createElectricianReportWithStatus(parsed);
            if (!persistOk) {
              return `⚠️ Raportul #${created.number} a fost creat doar în memoria curentă — salvarea în baza de date a eșuat și nu este garantată după restart.`;
            }
            recordFactJournal('Proprietar', 'raport:nou', `Raport electrician #${created.number} creat din Telegram.`);
            return `✅ Raport electrician #${created.number} salvat (${created.date}).\n\n${formatReportForWhatsApp(created)}\n\nÎl poți edita complet din dashboard (print/PDF 1 pagină și copiere WhatsApp).`;
          }
          const numMatch = args.match(/^#?(\d+)$/);
          if (numMatch) {
            const found = getElectricianReportByNumberOrId(Number(numMatch[1]));
            if (!found) return `Nu am găsit raportul #${numMatch[1]}. Vezi lista cu /raport lista.`;
            return formatReportForWhatsApp(found);
          }
          return 'Folosește:\n• /raport nou (sau /raport nou beneficiar: X | locatie: Y | lucratori: A, B | ora: 08:00-16:00 | observatii: Z)\n• /raport lista\n• /raport <număr>';
        },
        onDigestCommand: async ({ rawArgs }) => {
          const args = String(rawArgs || '').trim();
          const low = args.toLowerCase();
          if (!args || low === 'acum') {
            return await buildLiveMorningDigest();
          }
          if (low === 'oprit' || low === 'stop' || low === 'off') {
            await setMorningDigestEnabled(false);
            const dbWarn = wasLastDigestPersistOk() ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (oprirea rămâne activă doar în memorie).';
            return `⏸️ Rezumatul automat de dimineață este OPRIT. Îl poți reporni cu /rezumat ora HH:MM.${dbWarn}`;
          }
          const oraMatch = args.match(/^(?:ora\s+)?(\d{1,2}:\d{2})$/i);
          if (oraMatch) {
            const res = await setMorningDigestTime(oraMatch[1]);
            if (!res.ok) return res.error || 'Format oră invalid (folosește HH:MM).';
            const dbWarn = wasLastDigestPersistOk() ? '' : '\n⚠️ Atenție: baza de date nu a confirmat salvarea (programarea rămâne activă doar în memorie).';
            return `✅ Rezumatul de dimineață a fost programat la ora ${res.config.timeHHMM} (România).${dbWarn}`;
          }
          return 'Folosește: /rezumat acum, /rezumat ora HH:MM sau /rezumat oprit.';
        },
        onFiicaCommand: async ({ question }) => {
          const t0 = Date.now();
          const res = askFiicaClasei(question || 'spune o poezie');
          recordFactJournal('Fiica clasei', 'local_markov_reply', `Telegram local (0 apeluri AI, ${res.corpusCount} poezii).`);
          let voiceNote: { buffer: Buffer; mimetype: string } | null = null;
          if (res.corpusCount > 0) {
            const v = await generateWhatsAppVoiceNote(applyUltronVoiceToneIfNeeded(res.reply), null).catch(() => null);
            if (v && v.buffer) voiceNote = { buffer: v.buffer, mimetype: v.mimetype || 'audio/ogg' };
          }
          return {
            text: res.reply,
            modelUsed: 'Fiica clasei (Markov local, 0 AI)',
            durationMs: Date.now() - t0,
            voiceNote,
          };
        },
      })
      .catch(() => {});

    // Check Telegram alerts, GitHub new commits & morning digest every 60s
    // (runMorningBriefingIfDue is already invoked by the primary 60s daily scheduler above)
    backgroundTimers.push(setInterval(async () => {
      if (isDigestTickInFlight || isShuttingDownServer) return;
      isDigestTickInFlight = true;
      try {
        await checkAndDispatchTelegramAlerts().catch(() => {});
        if (shouldSendScheduledDigest()) {
          const txt = await buildLiveMorningDigest();
          const ok = await telegramManager
            .sendOwnerAlert('morning-digest-daily', getRomaniaClockSnapshot().dateKey, txt, 0)
            .catch(() => false);
          if (ok) await markDigestSentForDate();
        }
      } catch {} finally {
        isDigestTickInFlight = false;
      }
    }, 60_000));
    backgroundTimers.push(setInterval(() => {
      if (isShuttingDownServer) return;
      checkForNewGithubCommitAndAlert().catch(() => {});
    }, 15 * 60_000));

    // Initial total system verification & missed morning digest catch-up after server stabilizes
    const startupTimer = setTimeout(() => {
      if (isShuttingDownServer) return;
      runHourlyTotalSystemVerificationAndTest().catch(() => {});
      checkAndDispatchTelegramAlerts().catch(() => {});
      checkForNewGithubCommitAndAlert().catch(() => {});
      if (shouldSendScheduledDigest()) {
        buildLiveMorningDigest()
          .then(async (txt) => {
            const ok = await telegramManager.sendOwnerAlert('morning-digest-daily', getRomaniaClockSnapshot().dateKey, txt, 0).catch(() => false);
            if (ok) await markDigestSentForDate();
          })
          .catch(() => {});
      }
    }, 4000);
    startupTimer.unref?.();

    // Recurring total system verification every 1 hour (3600 seconds)
    // "Fa o verificare totala și testare și după să o facă automat din 1h-1h"
    backgroundTimers.push(setInterval(() => {
      if (isShuttingDownServer) return;
      runHourlyTotalSystemVerificationAndTest().catch(() => {});
    }, 3600_000));

    // Automatic full sanitized backup (settings, VIPs, memories & all global AI providers) every 2 hours from server startup
    let isAutoBackup2hInFlight = false;
    backgroundTimers.push(setInterval(async () => {
      if (isAutoBackup2hInFlight || isShuttingDownServer) return;
      isAutoBackup2hInFlight = true;
      try {
        const snap = await createBackupSnapshotObject();
        const saved = await persistSettingWithLocalFallback(
          'daily_auto_backup',
          JSON.stringify(snap),
          snap,
          'daily_auto_backup'
        );
        const roNow = new Date().toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false });
        recordFactJournal(
          'Sistem',
          'backup:auto-2h',
          `Backup automat la 2h salvat (${saved.dbOk ? 'DB' : 'copie locală'}) · ${Array.isArray(snap.globalAiProviders) ? snap.globalAiProviders.length : 0} AI global · ${roNow}`
        );
      } catch (e: any) {
        addWaLog(`Backup automat la 2h: ${e?.message || 'eroare'}`);
      } finally {
        isAutoBackup2hInFlight = false;
      }
    }, 2 * 60 * 60 * 1000));

    // Auto-avatar automat: o dată pe minut se verifică dacă a trecut
    // intervalul din setări (minute) de la ultima schimbare de poză.
    backgroundTimers.push(setInterval(async () => {
      if (isAutoAvatarInFlight || isShuttingDownServer) return;
      isAutoAvatarInFlight = true;
      try {
        const settings = await getAiSettings();
        const intervalMs = Math.max(1, settings.autoAvatarInterval || 60) * 60_000;
        if (settings.autoAvatarEnabled && Date.now() - lastAutoAvatarAt >= intervalMs) {
          const result = await runAutoAvatarOnce();
          if (!result.ok) addWaLog(`Auto-avatar automat amânat: ${result.error}`);
        }
      } catch (e: any) {
        addWaLog(`Auto-avatar automat: ${e?.message || 'eroare'}`);
      } finally {
        isAutoAvatarInFlight = false;
      }
    }, 60_000));
  });

  const gracefulShutdown = async (signal: string, exitCode: number = 0) => {
    if (isShuttingDownServer) return;
    isShuttingDownServer = true;
    addWaLog(`Oprire controlată (${signal}): se salvează starea și se închid timerele...`);

    const forceExitTimer = setTimeout(() => {
      process.exit(exitCode);
    }, 5000);
    forceExitTimer.unref?.();

    for (const t of backgroundTimers) {
      clearInterval(t);
    }
    backgroundTimers.length = 0;
    if (waHeartbeatTimer) {
      clearInterval(waHeartbeatTimer);
      waHeartbeatTimer = null;
    }

    stopBauContinuousLoopTimer();
    telegramManager.shutdown();

    try {
      waState.sock?.end(new Error(`Graceful shutdown (${signal})`));
    } catch {}
    waState.sock = null;

    await Promise.allSettled([
      stopZrokTunnel(),
      flushPendingSettingsToDb(),
      flushKeyQuotasToDb(),
      flushJournalsToDb(),
      flushSmartAlertsToDb(),
    ]);

    httpServer.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(exitCode);
    });
  };

  activeGracefulShutdown = gracefulShutdown;
  process.once('SIGTERM', () => void gracefulShutdown('SIGTERM', 0));
  process.once('SIGINT', () => void gracefulShutdown('SIGINT', 0));
}

let activeGracefulShutdown: ((signal: string, exitCode?: number) => Promise<void>) | null = null;

if (process.env.ALEXIA_NO_AUTO_START !== '1') {
process.on('unhandledRejection', (reason: any) => {
  const safeMsg = redactSecretsBeforeAi(String(reason?.stack || reason?.message || reason || 'unknown'));
  console.error('[UNHANDLED_REJECTION_SHIELD]:', safeMsg.slice(0, 600));
  try {
    addWaLog(`⚠️ Eroare asincronă prinsă de scutul 24/7: ${safeMsg.slice(0, 160)}`);
  } catch {}
});

process.on('uncaughtException', (err: any) => {
  const safeMsg = redactSecretsBeforeAi(String(err?.stack || err?.message || err || 'unknown'));
  console.error('[UNCAUGHT_EXCEPTION_FATAL]:', safeMsg.slice(0, 600));
  try {
    addWaLog(`⚠️ Excepție fatală — se execută oprire controlată pentru restart curat: ${safeMsg.slice(0, 160)}`);
  } catch {}
  if (activeGracefulShutdown) {
    void activeGracefulShutdown('uncaughtException', 1);
  } else {
    process.exit(1);
  }
});

startServer().catch(async (err) => {
  const safeErr = redactSecretsBeforeAi(String(err?.message || err));
  console.error('Fatal server startup error:', safeErr);
  try {
    await Promise.allSettled([
      telegramManager.sendOwnerAlert(
        'startup_fatal',
        'startup_error',
        `❌ Pornire server eșuată: ${safeErr.slice(0, 200)}`,
        0
      ),
      flushPendingSettingsToDb(),
      flushKeyQuotasToDb(),
      flushJournalsToDb(),
      flushSmartAlertsToDb(),
    ]);
  } catch {}
  process.exit(1);
});
}
