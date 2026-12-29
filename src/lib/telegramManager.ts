import crypto from 'crypto';
import { getSetting, setSetting } from '../db/settings.ts';
import { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS } from './mediaVisionEngine.ts';
import {
  formatSecretCommandReply,
  formatSecretLogLabel,
  isSecretCommand,
  redactSecretForLog,
} from './militaryAlphabet.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { loadSafeLocalFallbackSnapshot, saveSafeLocalFallbackSnapshot } from './memoryManager.ts';
import {
  searchOfficialMusicAsync,
  getMusicFavorites,
  addMusicFavorite,
  removeMusicFavorite,
  formatFavoritesForTelegram,
} from './musicService.ts';

const TG_PENDING_APPROVALS_KEY = 'tg_pending_approvals_v1';

export type TelegramConnectionState = 'unconfigured' | 'connected' | 'stopped' | 'error';

export interface TelegramLogEntry {
  id: string;
  timestamp: string;
  chatId: string;
  senderName: string;
  username?: string;
  isOwner: boolean;
  direction: 'in' | 'out' | 'alert' | 'callback';
  action: 'chat_reply' | 'command' | 'command_denied' | 'alert' | 'approval' | 'rollback' | 'error' | 'code_rewrite' | 'media';
  incomingText: string;
  replyText?: string;
  modelUsed?: string;
  durationMs?: number;
  reason?: string;
}

export interface TelegramStatusSnapshot {
  configured: boolean;
  state: TelegramConnectionState;
  statusLabel: string;
  botUsername: string | null;
  enabledByAdmin: boolean;
  ownerLinked: boolean;
  ownerChatIdMasked: string | null;
  ownerSource: 'env' | 'db' | 'none';
  lastError: string | null;
  lastAdminActionAtRo?: string | null;
  stats: {
    pendingUpdatesCount: number;
    lastCheckAt: string | null;
    lastCheckAtRo: string | null;
    authorizedUsersCount: number;
    groupsSeenCount: number;
  };
  lastMessage: {
    timestamp: string;
    senderName: string;
    incomingText: string;
    replyText?: string;
    action: string;
  } | null;
  commands: Array<{ command: string; description: string; ownerOnly: boolean }>;
  totalLogs: number;
}

export interface TelegramMediaReplyResult {
  text: string;
  modelUsed: string;
  durationMs: number;
  voiceNote?: { buffer: Buffer; mimetype: string } | null;
  photo?: { buffer: Buffer; mimetype: string; caption?: string } | null;
  video?: { buffer: Buffer; mimetype: string; caption?: string } | null;
  omitReplyFromLog?: boolean;
  safeIncomingText?: string;
}

export interface TelegramHooks {
  onChatReply: (params: { text: string; senderName: string; chatId: string; isOwner: boolean }) => Promise<TelegramMediaReplyResult>;
  onVisionReply?: (params: {
    imageBuffer: Buffer;
    mimeType: string;
    caption: string;
    senderName: string;
    chatId: string;
  }) => Promise<TelegramMediaReplyResult>;
  onAudioReply?: (params: {
    audioBuffer: Buffer;
    mimeType: string;
    filename: string;
    durationSeconds?: number;
    fileSize?: number;
    caption: string;
    senderName: string;
    chatId: string;
  }) => Promise<TelegramMediaReplyResult>;
  onVideoReply?: (params: {
    videoBuffer?: Buffer | null;
    mimeType: string;
    durationSeconds?: number;
    fileSize?: number;
    caption: string;
    senderName: string;
    chatId: string;
  }) => Promise<TelegramMediaReplyResult>;
  onCreateReminder?: (params: { text: string; senderName: string; chatId: string }) => Promise<string | null>;
  onStopCommand: (senderName: string) => Promise<string>;
  onStartCommand: (senderName: string) => Promise<string>;
  onBauStartCommand?: (senderName: string) => Promise<string>;
  onBauPauseCommand?: (senderName: string) => Promise<string>;
  onConfirmProtectedCommand?: (confirmationId: string, senderName: string) => Promise<string>;
  isBauEnabled?: () => boolean;
  onBauInstruction?: (params: {
    instruction: string;
    senderName: string;
    chatId: string;
    source: 'command' | 'long_prompt';
  }) => Promise<{
    ok: boolean;
    cycleId?: string;
    message: string;
    needsApproval?: boolean;
  }>;
  onStatusCommand: () => Promise<string>;
  onTeamCommand: () => Promise<string>;
  onVerdictCommand: () => Promise<string>;
  onSummaryCommand: () => Promise<string>;
  onRewriteCode?: (params: {
    rawText: string;
    filePath: string;
    codeContent: string;
    senderName: string;
    chatId: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onStageRewriteCode?: (params: {
    filePath: string;
    codeContent: string;
    senderName: string;
    chatId: string;
  }) => Promise<{ ok: boolean; rewriteId?: string; message: string }>;
  onConfirmRewriteCode?: (params: {
    rewriteId: string;
    confirmationId?: string;
    senderName: string;
    chatId: string;
  }) => Promise<{ ok: boolean; message: string; rolledBack?: boolean }>;
  onCancelRewriteCode?: (params: {
    rewriteId: string;
    senderName: string;
    chatId: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onRollbackCode?: (params: { senderName: string; chatId: string }) => Promise<{ ok: boolean; message: string }>;
  onApproveCycle: (
    cycleId: string,
    confirmationId?: string
  ) => Promise<{
    ok: boolean;
    message: string;
    rolledBack?: boolean;
    requiresSeparateConfirmation?: boolean;
    confirmationId?: string;
  }>;
  onRejectCycle: (cycleId: string) => Promise<{ ok: boolean; message: string }>;
  onApproveGithubUpdate?: (params: { sha: string; senderName: string; chatId: string }) => Promise<{ ok: boolean; message: string; rolledBack?: boolean }>;
  onRejectGithubUpdate?: (params: { sha: string; senderName: string; chatId: string }) => Promise<{ ok: boolean; message: string }>;
  onVoiceCommand?: (params: { subcommand: string; senderName: string; chatId: string }) => Promise<{ reply: string; awaitNextAudio?: boolean }>;
  onLearnVoiceAudio?: (params: { audioBuffer: Buffer; senderName: string; chatId: string }) => Promise<string>;
  verifyVoiceBuffer?: (audioBuffer: Buffer) => { recognized: boolean; hasFingerprint: boolean; reason?: string; disclaimer: string };
  onFactsCommand?: () => Promise<string>;
  onCreatieCommand?: (params: { subcommand: string; senderName: string; chatId: string }) => Promise<string>;
  onPhotoCommand?: (params: { description: string; senderName: string; chatId: string }) => Promise<TelegramMediaReplyResult>;
  onVideoCommand?: (params: { description: string; sourcePhotoBuffer?: Buffer | null; senderName: string; chatId: string }) => Promise<TelegramMediaReplyResult>;
  onReportCommand?: (params: { rawArgs: string; senderName: string; chatId: string }) => Promise<string>;
  onDigestCommand?: (params: { rawArgs: string; senderName: string; chatId: string }) => Promise<string>;
  onFiicaCommand?: (params: { question: string; senderName: string; chatId: string }) => Promise<TelegramMediaReplyResult>;
  onClockCommand?: () => Promise<string>;
  onBackgroundCommand?: (params: { rawArgs: string; senderName: string; chatId: string }) => Promise<TelegramMediaReplyResult>;
  onTelegramRecovery?: () => Promise<void> | void;
}

const TELEGRAM_COMMANDS_LIST = [
  { command: '/start', description: 'Mesaj de bun venit și asociere proprietar', ownerOnly: false },
  { command: '/bau', description: 'Trimite o instrucțiune direct către Bau: /bau <cerință>', ownerOnly: true },
  { command: '/aproba', description: 'Aprobă ultima propunere Bau sau rescriere cod', ownerOnly: true },
  { command: '/respinge', description: 'Respinge ultima propunere Bau sau rescriere cod', ownerOnly: true },
  { command: '/bau_start', description: 'Pornește autonomia lui Bau și a clasei AI', ownerOnly: true },
  { command: '/bau_pauza', description: 'Pune pe pauză autonomia Bau (chatul WA/TG continuă)', ownerOnly: true },
  { command: '/confirmare', description: 'Confirmă separat o zonă protejată: /confirmare <id>', ownerOnly: true },
  { command: '/stop', description: 'Oprește răspunsurile automate Alexia', ownerOnly: true },
  { command: '/porneste', description: 'Pornește răspunsurile automate Alexia', ownerOnly: true },
  { command: '/status', description: 'Sănătate reală WhatsApp / DB / AI / zrok', ownerOnly: true },
  { command: '/ceas', description: 'Ceasul României, regimul zi/noapte și countdown rezumat', ownerOnly: true },
  { command: '/echipa', description: 'Scara ierarhică și activitatea echipei azi', ownerOnly: true },
  { command: '/verdict', description: 'Ultimul verdict Remy și justificarea', ownerOnly: true },
  { command: '/rezumat', description: 'Rezumat de dimineață: acum / ora HH:MM / oprit', ownerOnly: true },
  { command: '/poza', description: 'Generează o poză reală din profilul poze: /poza <descriere>', ownerOnly: true },
  { command: '/video', description: 'Generează video scurt (sau video compus): /video <descriere>', ownerOnly: true },
  { command: '/fundal', description: 'Schimbă fundalul dashboardului: /fundal gta | normal | nou', ownerOnly: true },
  { command: '/raport', description: 'Raport zilnic electrician: nou / lista / <număr>', ownerOnly: true },
  { command: '/fiica', description: 'Întreabă Fiica clasei (model local Markov, fără cotă AI)', ownerOnly: true },
  { command: '/fapte', description: 'Jurnalul faptelor și uneltelor folosite de Bau/Clasa AI', ownerOnly: true },
  { command: '/voce', description: 'Amprentă vocală locală slabă și stil: invata/sterge/ultron/normal', ownerOnly: true },
  { command: '/creatie', description: 'Experimentul clasei: start/pauza/status/invita', ownerOnly: true },
  { command: '/memento', description: 'Creează un memento (ex: /memento mâine la 9 să sun...)', ownerOnly: true },
  { command: '/secret', description: 'Codează/decodează în Alfabetul Militar (L\'Alphabet Militaire)', ownerOnly: true },
  { command: '/scrie', description: 'Rescrie un fișier de cod: /scrie cale\\n[cod]', ownerOnly: true },
  { command: '/rescrie', description: 'Rescrie un fișier de cod (sinonim)', ownerOnly: true },
  { command: '/rollback', description: 'Restaurează versiunea anterioară de cod', ownerOnly: true },
  { command: '/restaureaza', description: 'Restaurează versiunea anterioară de cod', ownerOnly: true },
  { command: '/muzica', description: 'Caută melodie oficială YouTube / YouTube Music: /muzica <melodie>', ownerOnly: true },
  { command: '/favorite', description: 'Afișează melodiile favorite salvate', ownerOnly: true },
  { command: '/adauga_favorita', description: 'Adaugă o melodie la favorite: /adauga_favorita <melodie>', ownerOnly: true },
  { command: '/scoate_favorita', description: 'Scoate o melodie din favorite: /scoate_favorita <titlu>', ownerOnly: true },
];

export function isTelegramForwardedMessage(msg: any): boolean {
  if (!msg || typeof msg !== 'object') return false;
  return Boolean(
    msg.forward_origin ||
    msg.forward_from ||
    msg.forward_from_chat ||
    msg.forward_sender_name ||
    msg.forward_date ||
    msg.is_automatic_forward
  );
}

export function isLongBauPrompt(rawText: string): boolean {
  const text = String(rawText || '').trim();
  if (!text || text.startsWith('/')) return false;
  if (parseTelegramCodeRewrite(text)) return false;
  const lineCount = text.split(/\r?\n/).length;
  return text.length >= 160 || (lineCount >= 4 && text.length >= 80);
}

export function parseTelegramCodeRewrite(rawText: string): { filePath: string; codeContent: string } | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // Pattern 1: /scrie <relPath>\n<code> or /rescrie <relPath>\n<code>
  const cmdMatch = text.match(/^\/(?:scrie|rescrie)\s+([^\s\r\n]+)(?:[\r\n]+([\s\S]*))?$/i);
  if (cmdMatch) {
    const filePath = cmdMatch[1].trim();
    let body = (cmdMatch[2] || '').trim();
    const fenceMatch = body.match(/^```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)\r?\n?```$/);
    if (fenceMatch) {
      body = fenceMatch[1];
    } else if (body.startsWith('```') && body.endsWith('```')) {
      body = body.replace(/^```[a-zA-Z0-9_-]*\r?\n?/, '').replace(/\r?\n?```$/, '');
    }
    return { filePath, codeContent: body };
  }

  // Pattern 2: // file: <relPath> or /* file: <relPath> */ or # file: <relPath>
  const commentMatch = text.match(/^(?:\/\/\s*file:|\/\*\s*file:|#\s*file:)\s*([^\r\n*]+?)(?:\*\/)?[\r\n]+([\s\S]+)$/i);
  if (commentMatch) {
    const filePath = commentMatch[1].trim();
    let body = commentMatch[2].trim();
    const fenceMatch = body.match(/^```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)\r?\n?```$/);
    if (fenceMatch) body = fenceMatch[1];
    return { filePath, codeContent: body };
  }

  // Pattern 3: File: <relPath>\n```...```
  const labeledMatch = text.match(/^(?:File|Fisier|Fișier|Cale):\s*([^\r\n]+)[\r\n]+```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)\r?\n?```$/i);
  if (labeledMatch) {
    return { filePath: labeledMatch[1].trim(), codeContent: labeledMatch[2] };
  }

  return null;
}

function formatBucharestTimeHms(date: Date = new Date()): string {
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

function maskNumericIdentityToken(rawToken: string): string {
  const digits = rawToken.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 2)}***${digits.slice(-3)}`;
}

export function sanitizeForLogs(raw: string): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  let safe = String(raw || '');
  if (token) {
    safe = safe.split(token).join('[TOKEN_ASCUNS]');
  }
  safe = redactSecretsBeforeAi(safe)
    .replace(/\b(parol[aă]|password|pass|pwd)\s*[:=]\s*[^\s,;]+/gi, '$1=[ASCUNS]')
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{25,}\b/g, '[TELEGRAM_TOKEN_ASCUNS]')
    .replace(/(AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{16,}|gsk_[A-Za-z0-9]{16,})/g, '[SECRET_ASCUNS]')
    // Mask any unredacted /secret payload (preserve already formatted "[Comandă /secret — N caractere]" labels)
    .replace(/(^|\s)\/secret(?:@[A-Za-z0-9_]+)?(?:\s+dec)?\s+(?!\[|—)[^\r\n]+/gi, '$1/secret [CONȚINUT_MASCAT]')
    // Mask /start pairing codes
    .replace(/(\/start(?:@[A-Za-z0-9_]+)?\s+)(?!\[)[A-Za-z0-9_-]{4,}/gi, '$1[COD_MASCAT]')
    // Mask WhatsApp JIDs
    .replace(/\b\d{6,15}(?::\d+)?@(?:s\.whatsapp\.net|lid|g\.us)\b/gi, (m) => `[WA:${maskNumericIdentityToken(m)}]`)
    // Mask Telegram supergroup / group negative chat IDs (-100123456 or chat_id=-100...)
    .replace(/(^|[^A-Za-z0-9])(-100\d{4,})\b/g, (_m, prefix, gid) => `${prefix}[GRUP:${maskNumericIdentityToken(gid)}]`)
    .replace(/((?:chat_id|chatId|user_id|from_id)\s*[:=]\s*)(-?\d{5,})\b/gi, (_m, pfx, id) => `${pfx}${maskNumericIdentityToken(id)}`)
    // Mask international / Romanian phone numbers (+40..., 0040..., 07..., formatted +40 712 345 678)
    .replace(/(?:\+|00)[1-9]\d(?:[\s().-]?\d){6,14}\b/g, (m) => `[TEL:${maskNumericIdentityToken(m)}]`)
    .replace(/\b0[237]\d(?:[\s.-]?\d){7}\b/g, (m) => `[TEL:${maskNumericIdentityToken(m)}]`)
    // Mask standalone 8+ digit numbers (user IDs / chat IDs / raw phone numbers)
    .replace(/\b\d{8,15}\b/g, (m) => maskNumericIdentityToken(m));
  return safe;
}

function maskChatId(chatId: string | null): string | null {
  if (!chatId) return null;
  const s = String(chatId).trim();
  if (s === 'dashboard' || s === 'system' || s === 'owner' || s === 'group' || s === 'anon') return s;
  if (s.includes('***') || s.startsWith('[')) return s;
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}***${s.slice(-3)}`;
}

function sanitizeIdentityField(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return trimmed;
  if (/^-?\d{6,15}$/.test(trimmed) || /^\+?\d[\d\s().-]{7,}$/.test(trimmed)) {
    return maskNumericIdentityToken(trimmed);
  }
  return sanitizeForLogs(trimmed);
}

export class TelegramManager {
  private hooks: TelegramHooks | null = null;
  private enabledByAdmin: boolean = true;
  private persistedOwnerChatId: string | null = null;
  private botUsername: string | null = null;
  private connectionState: TelegramConnectionState = 'unconfigured';
  private lastError: string | null = null;
  private updateOffset: number = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private isPollingActive: boolean = false;
  private isShuttingDown: boolean = false;
  private consecutivePollErrors: number = 0;
  private pollGeneration: number = 0;
  private activePollAbort: AbortController | null = null;
  private activePollPromise: Promise<void> | null = null;
  private refreshInFlight: Promise<void> | null = null;
  private conflictRetryCancel: (() => void) | null = null;
  private conflictRetryDelayMs: number = 1500;
  private lastCheckAt: string | null = null;
  private lastCheckAtRo: string | null = null;
  private pendingUpdatesCount: number = 0;
  private groupsSeen: Set<string> = new Set();
  private lastAdminActionAtRo: string | null = null;
  private logs: TelegramLogEntry[] = [];
  private alertCooldowns: Map<string, { signature: string; sentAt: number }> = new Map();
  private activeIncidents: Set<string> = new Set();
  private incidentSyncChain: Promise<any> = Promise.resolve();
  private ownerPairingCode: string | null = null;
  private ownerPairingExpiresAt: number = 0;
  private pairingAttempts: number = 0;
  private pairingLockedUntil: number = 0;
  private lastPendingApproval: { kind: 'cycle' | 'rewrite'; id: string } | null = null;
  private pendingProtectedApproval: { cycleId: string; confirmationId: string } | null = null;
  private pendingMediaRecovery: Array<{
    key: string;
    kind: 'photo' | 'video';
    chatId: string;
    buffer: Buffer;
    caption: string;
    queuedAt: number;
  }> = [];
  private isFlushingRecovery: boolean = false;
  private awaitingVoiceLearn: { chatId: string; expiresAt: number } | null = null;
  private lastOwnerPhoto: { buffer: Buffer; at: number } | null = null;

  public resetAlertStateForTest(): void {
    this.activeIncidents.clear();
    this.alertCooldowns.clear();
    this.incidentSyncChain = Promise.resolve();
    this.lastPendingApproval = null;
    this.pendingProtectedApproval = null;
    this.pendingMediaRecovery = [];
    this.isFlushingRecovery = false;
    this.awaitingVoiceLearn = null;
    this.lastOwnerPhoto = null;
    this.pairingAttempts = 0;
    this.pairingLockedUntil = 0;
  }

  public configureForTest(params: { hooks: TelegramHooks | null; ownerChatId: string | null; enabled?: boolean; botUsername?: string | null }): void {
    this.hooks = params.hooks;
    this.persistedOwnerChatId = params.ownerChatId;
    this.enabledByAdmin = params.enabled ?? true;
    if (params.botUsername !== undefined) this.botUsername = params.botUsername;
    this.pairingAttempts = 0;
    this.pairingLockedUntil = 0;
    this.lastPendingApproval = null;
    this.pendingProtectedApproval = null;
    this.pendingMediaRecovery = [];
    this.isFlushingRecovery = false;
    this.awaitingVoiceLearn = null;
  }

  private persistPendingApprovalsSyncAndDb(): void {
    const payload = {
      lastPendingApproval: this.lastPendingApproval,
      pendingProtectedApproval: this.pendingProtectedApproval,
    };
    try {
      saveSafeLocalFallbackSnapshot(process.cwd(), TG_PENDING_APPROVALS_KEY, payload);
    } catch {}
    void setSetting(TG_PENDING_APPROVALS_KEY, JSON.stringify(payload)).catch(() => {});
  }

  public async loadPendingApprovalsFromStore(): Promise<void> {
    try {
      let parsed: any = null;
      const raw = await getSetting(TG_PENDING_APPROVALS_KEY).catch(() => null);
      if (raw) {
        try {
          parsed = JSON.parse(raw);
        } catch {}
      }
      if (!parsed || typeof parsed !== 'object') {
        const local = loadSafeLocalFallbackSnapshot<any>(process.cwd(), TG_PENDING_APPROVALS_KEY);
        if (local.ok && local.payload && typeof local.payload === 'object') {
          parsed = local.payload;
        }
      }
      if (parsed && typeof parsed === 'object') {
        if (!this.lastPendingApproval && parsed.lastPendingApproval?.id && parsed.lastPendingApproval?.kind) {
          this.lastPendingApproval = parsed.lastPendingApproval;
        }
        if (
          !this.pendingProtectedApproval &&
          parsed.pendingProtectedApproval?.cycleId &&
          parsed.pendingProtectedApproval?.confirmationId
        ) {
          this.pendingProtectedApproval = parsed.pendingProtectedApproval;
        }
      }
    } catch {}
  }

  public getLastPendingApproval(): { kind: 'cycle' | 'rewrite'; id: string } | null {
    return this.lastPendingApproval ? { ...this.lastPendingApproval } : null;
  }

  public setLastPendingApproval(item: { kind: 'cycle' | 'rewrite'; id: string } | null): void {
    this.lastPendingApproval = item ? { ...item } : null;
    this.persistPendingApprovalsSyncAndDb();
  }

  public getPendingProtectedApprovalForTest(): { cycleId: string; confirmationId: string } | null {
    return this.pendingProtectedApproval ? { ...this.pendingProtectedApproval } : null;
  }

  public getPendingMediaRecoveryCountForTest(): number {
    return this.pendingMediaRecovery.length;
  }

  private persistMediaQueueSnapshot(): void {
    try {
      const items = this.pendingMediaRecovery.slice(-10).map((it) => ({
        key: it.key,
        kind: it.kind,
        chatId: String(it.chatId || ''),
        caption: it.caption.slice(0, 900),
        queuedAt: it.queuedAt,
        base64: it.buffer.length <= 300_000 ? it.buffer.toString('base64') : '',
        byteLength: it.buffer.length,
      }));
      saveSafeLocalFallbackSnapshot(process.cwd(), 'telegram_media_queue_v1', items);
      void setSetting('telegram_media_queue_v1', JSON.stringify(items)).catch(() => {});
    } catch {}
  }

  public async initMediaRecoveryQueue(
    loadSettingFn?: (key: string) => Promise<string | null>
  ): Promise<number> {
    let rawList: any = null;
    if (loadSettingFn) {
      try {
        const raw = await loadSettingFn('telegram_media_queue_v1');
        if (raw) rawList = JSON.parse(raw);
      } catch {}
    }
    if (!Array.isArray(rawList)) {
      const snap = loadSafeLocalFallbackSnapshot<any[]>(process.cwd(), 'telegram_media_queue_v1');
      if (snap.ok && Array.isArray(snap.payload)) rawList = snap.payload;
    }
    if (!Array.isArray(rawList)) return 0;
    const now = Date.now();
    let restored = 0;
    for (const it of rawList) {
      if (!it || typeof it !== 'object') continue;
      if (it.kind !== 'photo' && it.kind !== 'video') continue;
      if (!it.key || !it.chatId || !it.base64) continue;
      if (now - Number(it.queuedAt || 0) >= 60 * 60_000) continue;
      if (this.pendingMediaRecovery.some((x) => x.key === it.key)) continue;
      if (this.pendingMediaRecovery.length >= 10) break;
      try {
        const buf = Buffer.from(String(it.base64), 'base64');
        if (buf.length === 0) continue;
        this.pendingMediaRecovery.push({
          key: String(it.key),
          kind: it.kind,
          chatId: String(it.chatId),
          buffer: buf,
          caption: String(it.caption || '').slice(0, 900),
          queuedAt: Number(it.queuedAt || now),
        });
        restored++;
      } catch {}
    }
    return restored;
  }

  private enqueueFailedMedia(params: {
    kind: 'photo' | 'video';
    chatId: string;
    buffer: Buffer;
    caption: string;
  }): boolean {
    const hash = crypto.createHash('sha256').update(params.buffer).digest('hex').slice(0, 16);
    const key = `${params.kind}:${params.chatId}:${hash}`;
    const now = Date.now();
    this.pendingMediaRecovery = this.pendingMediaRecovery.filter((it) => now - it.queuedAt < 60 * 60_000);
    if (this.pendingMediaRecovery.some((it) => it.key === key)) {
      return false;
    }
    while (this.pendingMediaRecovery.length >= 10) {
      this.pendingMediaRecovery.shift();
    }
    this.pendingMediaRecovery.push({
      key,
      kind: params.kind,
      chatId: params.chatId,
      buffer: params.buffer,
      caption: params.caption.slice(0, 900),
      queuedAt: now,
    });
    this.persistMediaQueueSnapshot();
    return true;
  }

  public async flushRecoveryQueues(): Promise<{ mediaSent: number; remaining: number }> {
    if (this.isFlushingRecovery || this.isShuttingDown) {
      return { mediaSent: 0, remaining: this.pendingMediaRecovery.length };
    }
    this.isFlushingRecovery = true;
    let mediaSent = 0;
    const retryItems: typeof this.pendingMediaRecovery = [];
    try {
      if (this.hooks?.onTelegramRecovery) {
        await Promise.resolve(this.hooks.onTelegramRecovery()).catch(() => {});
      }
      const batch = this.pendingMediaRecovery.splice(0, this.pendingMediaRecovery.length);
      for (let i = 0; i < batch.length; i++) {
        const item = batch[i];
        if (this.isShuttingDown) {
          retryItems.push(...batch.slice(i));
          break;
        }
        const ok =
          item.kind === 'photo'
            ? await this.sendPhotoMessage(item.chatId, item.buffer, item.caption)
            : await this.sendVideoMessage(item.chatId, item.buffer, item.caption);
        if (ok) {
          mediaSent += 1;
        } else if (!this.pendingMediaRecovery.some((x) => x.key === item.key)) {
          retryItems.push(item);
        }
      }
      if (retryItems.length > 0) {
        for (const r of retryItems) {
          if (!this.pendingMediaRecovery.some((x) => x.key === r.key)) {
            this.pendingMediaRecovery.push(r);
          }
        }
        if (this.pendingMediaRecovery.length > 10) {
          this.pendingMediaRecovery = this.pendingMediaRecovery.slice(-10);
        }
      }
      this.persistMediaQueueSnapshot();
    } finally {
      this.isFlushingRecovery = false;
    }
    return { mediaSent, remaining: this.pendingMediaRecovery.length };
  }

  public async handleIncomingUpdateForTest(upd: any): Promise<void> {
    await this.handleUpdate(upd);
  }

  private getToken(): string | null {
    const raw = process.env.TELEGRAM_BOT_TOKEN;
    if (!raw) return null;
    const trimmed = raw.trim();
    return trimmed.length > 10 ? trimmed : null;
  }

  public getOwnerChatId(): { chatId: string | null; source: 'env' | 'db' | 'none' } {
    const envId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
    if (envId) return { chatId: envId, source: 'env' };
    if (this.persistedOwnerChatId) return { chatId: this.persistedOwnerChatId, source: 'db' };
    return { chatId: null, source: 'none' };
  }

  public configurePollingForTest(opts: { conflictRetryDelayMs?: number; resetStats?: boolean }): void {
    if (typeof opts.conflictRetryDelayMs === 'number' && opts.conflictRetryDelayMs >= 0) {
      this.conflictRetryDelayMs = opts.conflictRetryDelayMs;
    }
    if (opts.resetStats) {
      this.lastCheckAt = null;
      this.lastCheckAtRo = null;
      this.pendingUpdatesCount = 0;
      this.groupsSeen.clear();
      this.lastError = null;
      this.consecutivePollErrors = 0;
    }
  }

  public isPollingActiveForTest(): boolean {
    return this.isPollingActive;
  }

  private addLog(entry: Omit<TelegramLogEntry, 'id'>) {
    const cleanEntry: TelegramLogEntry = {
      id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...entry,
      chatId: maskChatId(entry.chatId) || 'anon',
      senderName: sanitizeIdentityField(entry.senderName) || 'Utilizator',
      username: sanitizeIdentityField(entry.username),
      incomingText: sanitizeForLogs(entry.incomingText).slice(0, 600),
      replyText: entry.replyText ? sanitizeForLogs(entry.replyText).slice(0, 900) : undefined,
      reason: entry.reason ? sanitizeForLogs(entry.reason).slice(0, 300) : undefined,
    };
    this.logs.unshift(cleanEntry);
    if (this.logs.length > 300) this.logs.pop();
    void setSetting('telegram_logs', JSON.stringify(this.logs.slice(0, 120)))
      .then((ok) => {
        if (!ok) {
          console.warn('[TELEGRAM_DB] telegram_logs nesincronizat în DB — păstrat local cu reîncercare.');
        }
      })
      .catch(() => {});
  }

  public async init(hooks: TelegramHooks): Promise<void> {
    this.hooks = hooks;
    try {
      const enabledRaw = await getSetting('telegram_bot_enabled');
      if (enabledRaw === 'false') this.enabledByAdmin = false;
      else this.enabledByAdmin = true;

      const ownerRaw = await getSetting('telegram_owner_chat_id');
      if (ownerRaw && ownerRaw.trim()) {
        this.persistedOwnerChatId = ownerRaw.trim();
      }

      const logsRaw = await getSetting('telegram_logs');
      if (logsRaw) {
        const parsed = JSON.parse(logsRaw);
        if (Array.isArray(parsed)) {
          this.logs = parsed.map((l: any) => ({
            ...l,
            chatId: maskChatId(l?.chatId || 'anon') || 'anon',
            senderName: sanitizeIdentityField(l?.senderName) || 'Utilizator',
            username: sanitizeIdentityField(l?.username),
            incomingText: sanitizeForLogs(l?.incomingText || '').slice(0, 600),
            replyText: l?.replyText ? sanitizeForLogs(l.replyText).slice(0, 900) : undefined,
            reason: l?.reason ? sanitizeForLogs(l.reason).slice(0, 300) : undefined,
          }));
        }
      }

      const incRaw = await getSetting('telegram_active_incidents');
      if (incRaw) {
        const parsedInc = JSON.parse(incRaw);
        if (Array.isArray(parsedInc)) {
          this.activeIncidents = new Set(parsedInc.map((x) => String(x)));
        }
      }
      await this.loadPendingApprovalsFromStore();
    } catch {}

    await this.refreshAndMaybeStartPolling();
  }

  public async stopPollingCleanly(waitTimeoutMs: number = 1500): Promise<void> {
    this.pollGeneration += 1;
    this.isPollingActive = false;
    if (this.conflictRetryCancel) {
      try {
        this.conflictRetryCancel();
      } catch {}
      this.conflictRetryCancel = null;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activePollAbort) {
      try {
        this.activePollAbort.abort('intentional_stop');
      } catch {}
    }
    if (this.activePollPromise) {
      await Promise.race([
        this.activePollPromise.catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, waitTimeoutMs)),
      ]);
      this.activePollPromise = null;
    }
    this.activePollAbort = null;
  }

  public async refreshAndMaybeStartPolling(): Promise<void> {
    // Serialize concurrent refresh calls so two polling loops can NEVER start simultaneously (prevents self-inflicted 409)
    if (this.refreshInFlight) {
      await this.refreshInFlight.catch(() => {});
      return;
    }
    const run = this.refreshAndMaybeStartPollingInner().finally(() => {
      if (this.refreshInFlight === run) {
        this.refreshInFlight = null;
      }
    });
    this.refreshInFlight = run;
    return run;
  }

  private async refreshAndMaybeStartPollingInner(): Promise<void> {
    // Always stop any previous polling loop & in-flight getUpdates BEFORE starting a new one (prevents 409 overlaps)
    await this.stopPollingCleanly();

    const token = this.getToken();
    if (!token) {
      this.connectionState = 'unconfigured';
      this.botUsername = null;
      this.lastError = null;
      this.consecutivePollErrors = 0;
      return;
    }

    if (!this.enabledByAdmin) {
      this.connectionState = 'stopped';
      this.lastError = null;
      this.consecutivePollErrors = 0;
      return;
    }

    const me = await this.callTelegramApi<{ id: number; username?: string; first_name?: string }>('getMe', undefined, 8000);
    this.lastCheckAt = new Date().toISOString();
    this.lastCheckAtRo = formatBucharestTimeHms();
    if (me.aborted) {
      return;
    }
    if (me.ok && me.result) {
      this.botUsername = me.result.username || me.result.first_name || 'AlexiaBot';
      this.connectionState = 'connected';
      this.lastError = null;
      this.consecutivePollErrors = 0;
      this.startPollingLoop();
    } else {
      this.connectionState = 'error';
      const reason = sanitizeForLogs(me.description || 'Conexiune Telegram eșuată.');
      this.lastError = `${reason} (ora României ${formatBucharestTimeHms()})`;
    }
  }

  public async setEnabledByAdmin(enabled: boolean): Promise<TelegramStatusSnapshot> {
    this.enabledByAdmin = enabled;
    const roTime = formatBucharestTimeHms();
    this.lastAdminActionAtRo = roTime;
    const dbOk = await setSetting('telegram_bot_enabled', String(enabled));
    this.addLog({
      timestamp: new Date().toISOString(),
      chatId: 'dashboard',
      senderName: 'Administrator',
      isOwner: true,
      direction: 'out',
      action: 'command',
      incomingText: `${enabled ? 'Pornire' : 'Oprire'} Telegram din dashboard la ${roTime}`,
      replyText: `${enabled ? `Telegram pornit la ${roTime}.` : `Telegram oprit din dashboard la ${roTime}.`}${dbOk ? '' : ' (⚠️ DB offline — reținut în cache nesincronizat)'}`,
    });
    await this.refreshAndMaybeStartPolling();
    return this.getStatus();
  }

  public async setOwnerChatIdAdmin(chatId: string | null): Promise<TelegramStatusSnapshot> {
    const cleaned = chatId ? chatId.trim() : '';
    this.persistedOwnerChatId = cleaned || null;
    const dbOk = await setSetting('telegram_owner_chat_id', cleaned);
    this.addLog({
      timestamp: new Date().toISOString(),
      chatId: 'dashboard',
      senderName: 'Administrator',
      isOwner: true,
      direction: 'out',
      action: 'command',
      incomingText: cleaned ? `Actualizare Chat ID proprietar (${maskChatId(cleaned)})` : 'Resetare Chat ID proprietar',
      replyText: `${cleaned ? 'Chat ID proprietar salvat.' : 'Chat ID proprietar eliminat.'}${dbOk ? '' : ' (⚠️ DB offline — reținut în cache nesincronizat)'}`,
    });
    return this.getStatus();
  }

  public generateOwnerPairingCode(ttlMs: number = 10 * 60_000): { code: string; expiresAt: string } {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    this.ownerPairingCode = code;
    this.ownerPairingExpiresAt = Date.now() + ttlMs;
    this.pairingAttempts = 0;
    this.pairingLockedUntil = 0;
    return {
      code,
      expiresAt: new Date(this.ownerPairingExpiresAt).toISOString(),
    };
  }

  public getStatus(): TelegramStatusSnapshot {
    const token = this.getToken();
    const ownerInfo = this.getOwnerChatId();

    let state: TelegramConnectionState = this.connectionState;
    let statusLabel = 'Telegram neconfigurat';

    if (!token) {
      state = 'unconfigured';
      statusLabel = 'Telegram neconfigurat';
    } else if (!this.enabledByAdmin) {
      state = 'stopped';
      statusLabel = 'Oprit din dashboard';
    } else if (state === 'connected') {
      statusLabel = this.botUsername ? `Conectat (@${this.botUsername})` : 'Conectat';
    } else if (state === 'error') {
      statusLabel = 'Eroare conexiune Telegram';
    } else {
      statusLabel = 'În conectare...';
    }

    // State coherence: NEVER surface an error / "aborted" message while connected, stopped, or unconfigured
    const coherentLastError =
      token && state === 'error'
        ? this.lastError && !/\baborted\b/i.test(this.lastError)
          ? this.lastError
          : `Eroare conexiune Telegram (ora României ${formatBucharestTimeHms()})`
        : null;

    const lastMsgEntry = this.logs.find((l) => l.direction === 'in' || l.direction === 'callback') || this.logs[0] || null;

    return {
      configured: Boolean(token),
      state,
      statusLabel,
      botUsername: this.botUsername,
      enabledByAdmin: this.enabledByAdmin,
      ownerLinked: Boolean(ownerInfo.chatId),
      ownerChatIdMasked: maskChatId(ownerInfo.chatId),
      ownerSource: ownerInfo.source,
      lastError: coherentLastError,
      lastAdminActionAtRo: this.lastAdminActionAtRo,
      stats: {
        pendingUpdatesCount: this.pendingUpdatesCount,
        lastCheckAt: this.lastCheckAt,
        lastCheckAtRo: this.lastCheckAtRo,
        authorizedUsersCount: ownerInfo.chatId ? 1 : 0,
        groupsSeenCount: this.groupsSeen.size,
      },
      lastMessage: lastMsgEntry
        ? {
            timestamp: lastMsgEntry.timestamp,
            senderName: lastMsgEntry.senderName,
            incomingText: lastMsgEntry.incomingText,
            replyText: lastMsgEntry.replyText,
            action: lastMsgEntry.action,
          }
        : null,
      commands: TELEGRAM_COMMANDS_LIST,
      totalLogs: this.logs.length,
    };
  }

  public getLogs(filters?: { search?: string; sender?: string; action?: string; date?: string }): TelegramLogEntry[] {
    const q = (filters?.search || '').trim().toLowerCase();
    const sender = (filters?.sender || '').trim().toLowerCase();
    const action = (filters?.action || '').trim().toLowerCase();
    const date = (filters?.date || '').trim();

    return this.logs.filter((l) => {
      if (date && !l.timestamp.startsWith(date)) return false;
      if (action && l.action !== action) return false;
      if (sender && !l.senderName.toLowerCase().includes(sender) && !(l.username || '').toLowerCase().includes(sender)) {
        return false;
      }
      if (q) {
        const hay = `${l.senderName} ${l.username || ''} ${l.incomingText} ${l.replyText || ''} ${l.reason || ''} ${l.modelUsed || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  private async callTelegramApi<T = any>(
    method: string,
    body?: Record<string, any>,
    timeoutMs: number = 15_000,
    externalSignal?: AbortSignal
  ): Promise<{ ok: boolean; status?: number; aborted?: boolean; result?: T; description?: string }> {
    const token = this.getToken();
    if (!token) return { ok: false, description: 'Telegram neconfigurat' };

    const controller = new AbortController();
    let timedOut = false;
    let externallyStopped = Boolean(externalSignal?.aborted);
    const onExternalAbort = () => {
      externallyStopped = true;
      try {
        controller.abort('intentional_stop');
      } catch {}
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        return { ok: false, aborted: true, description: '' };
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort('timeout');
      } catch {}
    }, timeoutMs);
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const json: any = await res.json().catch(() => null);
      const httpStatus = typeof json?.error_code === 'number' ? json.error_code : res.status;
      if (!json || !json.ok) {
        return {
          ok: false,
          status: httpStatus,
          description: sanitizeForLogs(json?.description || `HTTP ${res.status}`),
        };
      }
      return { ok: true, status: res.status, result: json.result as T };
    } catch (e: any) {
      if (externallyStopped || controller.signal.reason === 'intentional_stop') {
        return { ok: false, aborted: true, description: '' };
      }
      if (timedOut || e?.name === 'AbortError' || /\babort(ed)?\b/i.test(String(e?.message || ''))) {
        return { ok: false, status: 408, description: 'Timeout conexiune Telegram API (fără răspuns în timp util).' };
      }
      return { ok: false, description: sanitizeForLogs(e?.message || 'Eroare rețea Telegram') };
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private startPollingLoop() {
    if (this.isPollingActive || this.isShuttingDown || !this.enabledByAdmin || !this.getToken()) return;
    this.isPollingActive = true;
    const myGen = ++this.pollGeneration;

    const processUpdatesList = async (updates: any[]) => {
      for (const upd of updates) {
        if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown) break;
        if (typeof upd.update_id === 'number') {
          this.updateOffset = Math.max(this.updateOffset, upd.update_id + 1);
        }
        await this.handleUpdate(upd).catch((err: any) => {
          this.addLog({
            timestamp: new Date().toISOString(),
            chatId: 'system',
            senderName: 'Telegram Polling',
            isOwner: false,
            direction: 'in',
            action: 'error',
            incomingText: 'Eroare procesare update',
            reason: sanitizeForLogs(err?.message || String(err)),
          });
        });
      }
    };

    const tick = async () => {
      if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown) return;
      const token = this.getToken();
      if (!token || !this.enabledByAdmin) {
        if (myGen === this.pollGeneration) {
          this.isPollingActive = false;
        }
        return;
      }

      const runCycle = async () => {
        const pollAbort = new AbortController();
        this.activePollAbort = pollAbort;
        let stopWithoutLoop = false;

        try {
          const res = await this.callTelegramApi<any[]>(
            'getUpdates',
            {
              offset: this.updateOffset,
              timeout: 20,
              allowed_updates: ['message', 'callback_query'],
            },
            28_000,
            pollAbort.signal
          );

          if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown || res.aborted) {
            return;
          }

          this.lastCheckAt = new Date().toISOString();
          this.lastCheckAtRo = formatBucharestTimeHms();

          if (res.ok && Array.isArray(res.result)) {
            const recovered = this.consecutivePollErrors > 0 || this.connectionState === 'error';
            this.consecutivePollErrors = 0;
            this.connectionState = 'connected';
            this.lastError = null;
            this.pendingUpdatesCount = res.result.length;
            if (recovered || this.pendingMediaRecovery.length > 0) {
              void this.flushRecoveryQueues().catch(() => {});
            }
            await processUpdatesList(res.result);
          } else {
            const is409 =
              res.status === 409 ||
              /\b409\b|conflict|terminated by other getUpdates/i.test(res.description || '');

            if (is409) {
              // 409 Conflict auto-resolution: clear any stale webhook cleanly, abortable wait, retry strictly ONCE (never loop)
              await this.callTelegramApi('deleteWebhook', { drop_pending_updates: false }, 5000).catch(() => null);
              if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown || !this.enabledByAdmin) {
                return;
              }
              if (this.conflictRetryDelayMs > 0) {
                await new Promise<void>((resolve) => {
                  const timer = setTimeout(() => {
                    this.conflictRetryCancel = null;
                    resolve();
                  }, this.conflictRetryDelayMs);
                  this.conflictRetryCancel = () => {
                    clearTimeout(timer);
                    resolve();
                  };
                });
              }
              if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown || !this.enabledByAdmin) {
                return;
              }
              const retryAbort = new AbortController();
              this.activePollAbort = retryAbort;
              const retryRes = await this.callTelegramApi<any[]>(
                'getUpdates',
                {
                  offset: this.updateOffset,
                  timeout: 20,
                  allowed_updates: ['message', 'callback_query'],
                },
                28_000,
                retryAbort.signal
              );

              if (myGen !== this.pollGeneration || !this.isPollingActive || this.isShuttingDown || retryRes.aborted) {
                return;
              }

              this.lastCheckAt = new Date().toISOString();
              this.lastCheckAtRo = formatBucharestTimeHms();

              if (retryRes.ok && Array.isArray(retryRes.result)) {
                this.consecutivePollErrors = 0;
                this.connectionState = 'connected';
                this.lastError = null;
                this.pendingUpdatesCount = retryRes.result.length;
                if (this.pendingMediaRecovery.length > 0) {
                  void this.flushRecoveryQueues().catch(() => {});
                }
                await processUpdatesList(retryRes.result);
              } else {
                const retryStill409 =
                  retryRes.status === 409 ||
                  /\b409\b|conflict|terminated by other getUpdates/i.test(retryRes.description || '');
                const roTime = formatBucharestTimeHms();
                if (retryStill409) {
                  // Stop cleanly instead of retrying 409 in an endless loop
                  stopWithoutLoop = true;
                  this.isPollingActive = false;
                  this.connectionState = 'error';
                  this.lastError = `Conflict Telegram 409 la ${roTime} — altă instanță folosește același token; polling oprit fără buclă.`;
                  this.addLog({
                    timestamp: new Date().toISOString(),
                    chatId: 'system',
                    senderName: 'Telegram Polling',
                    isOwner: false,
                    direction: 'in',
                    action: 'error',
                    incomingText: 'Conflict 409 getUpdates',
                    reason: this.lastError,
                  });
                } else {
                  this.consecutivePollErrors += 1;
                  this.connectionState = 'error';
                  this.lastError = `${sanitizeForLogs(retryRes.description || 'Eroare getUpdates')} (ora României ${roTime})`;
                }
              }
            } else {
              this.consecutivePollErrors += 1;
              const roTime = formatBucharestTimeHms();
              const reason = sanitizeForLogs(res.description || 'Eroare getUpdates');
              if (res.status === 401 || res.status === 404 || this.consecutivePollErrors >= 2) {
                this.connectionState = 'error';
                this.lastError = `${reason} (ora României ${roTime})`;
              }
            }
          }
        } catch (e: any) {
          if (myGen === this.pollGeneration && this.isPollingActive && !this.isShuttingDown) {
            this.consecutivePollErrors += 1;
            const roTime = formatBucharestTimeHms();
            const rawMsg = String(e?.message || '');
            const reason = /\babort(ed)?\b/i.test(rawMsg)
              ? 'Timeout conexiune Telegram API'
              : sanitizeForLogs(rawMsg || 'Eroare polling Telegram');
            if (this.consecutivePollErrors >= 2) {
              this.connectionState = 'error';
              this.lastError = `${reason} (ora României ${roTime})`;
            }
          }
        } finally {
          if (this.activePollAbort === pollAbort || myGen === this.pollGeneration) {
            this.activePollAbort = null;
          }
        }

        if (!stopWithoutLoop && myGen === this.pollGeneration && this.isPollingActive && !this.isShuttingDown) {
          const nextDelayMs =
            this.consecutivePollErrors === 0
              ? 1200
              : Math.min(60_000, 2000 * 2 ** Math.min(this.consecutivePollErrors - 1, 5));
          this.pollTimer = setTimeout(tick, nextDelayMs);
        }
      };

      const p = runCycle().finally(() => {
        if (this.activePollPromise === p) {
          this.activePollPromise = null;
        }
      });
      this.activePollPromise = p;
      await p;
    };

    this.pollTimer = setTimeout(tick, 400);
  }

  private stopPollingLoop() {
    this.pollGeneration += 1;
    this.isPollingActive = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activePollAbort) {
      try {
        this.activePollAbort.abort('intentional_stop');
      } catch {}
      this.activePollAbort = null;
    }
  }

  private isSenderOwner(chatId: string, fromId?: string): boolean {
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;
    return ownerInfo.chatId === chatId || (Boolean(fromId) && ownerInfo.chatId === fromId);
  }

  private async handleUpdate(upd: any): Promise<void> {
    if (!this.hooks) return;

    if (upd.callback_query) {
      const cq = upd.callback_query;
      const cqId = String(cq.id || '');
      const data = String(cq.data || '');
      const fromId = String(cq.from?.id || '');
      const chatId = String(cq.message?.chat?.id || fromId);
      const senderName = [cq.from?.first_name, cq.from?.last_name].filter(Boolean).join(' ') || cq.from?.username || 'Utilizator';
      const username = cq.from?.username;

      // Point 2: Inline buttons only work in private chat. In group chats, reject immediately before any action.
      const chatType = cq.message?.chat?.type;
      const isGroupChat = chatType === 'group' || chatType === 'supergroup' || chatType === 'channel';
      if (isGroupChat) {
        if (chatId) {
          if (this.groupsSeen.size >= 200) {
            const first = this.groupsSeen.values().next().value;
            if (first !== undefined) this.groupsSeen.delete(first);
          }
          this.groupsSeen.add(chatId);
        }
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Butoanele inline funcționează doar în chat privat.',
          show_alert: true,
        });
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'group',
          senderName,
          username,
          isOwner: this.isSenderOwner(chatId, fromId),
          direction: 'callback',
          action: 'command_denied',
          incomingText: data,
          reason: 'Buton inline blocat în grup (disponibil doar în chat privat).',
        });
        return;
      }

      const isOwner = this.isSenderOwner(chatId, fromId);
      if (!isOwner) {
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Acces interzis: doar proprietarul poate aproba sau respinge modificări.',
          show_alert: true,
        });
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'anon',
          senderName,
          username,
          isOwner: false,
          direction: 'callback',
          action: 'command_denied',
          incomingText: data,
          reason: 'Buton aprobare/respingere apăsat de un cont străin.',
        });
        return;
      }

      if (data.startsWith('tg_approve:')) {
        const cycleId = data.slice('tg_approve:'.length);
        const autoConfId =
          this.pendingProtectedApproval?.cycleId === cycleId ? this.pendingProtectedApproval.confirmationId : undefined;
        const result = await this.hooks.onApproveCycle(cycleId, autoConfId);
        let replyText = result.message;
        if (result.requiresSeparateConfirmation && result.confirmationId) {
          this.lastPendingApproval = { kind: 'cycle', id: cycleId };
          this.pendingProtectedApproval = { cycleId, confirmationId: result.confirmationId };
          this.persistPendingApprovalsSyncAndDb();
          if (!replyText.includes(result.confirmationId)) {
            replyText += `\n🔐 ID confirmare: ${result.confirmationId}\nConfirmă: /confirmare ${result.confirmationId}\nApoi aprobă: /aproba ${cycleId} ${result.confirmationId}`;
          }
        } else {
          if (this.pendingProtectedApproval?.cycleId === cycleId) {
            this.pendingProtectedApproval = null;
          }
          if (this.lastPendingApproval?.kind === 'cycle' && this.lastPendingApproval.id === cycleId) {
            this.lastPendingApproval = null;
          }
          this.persistPendingApprovalsSyncAndDb();
        }
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: result.ok ? 'Modificare aprobată!' : replyText.slice(0, 180),
        });
        await this.sendTextMessage(chatId, replyText);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: result.rolledBack ? 'rollback' : 'approval',
          incomingText: `Aprobare buton (${cycleId})`,
          replyText,
        });
      } else if (data.startsWith('tg_reject:')) {
        const cycleId = data.slice('tg_reject:'.length);
        const result = await this.hooks.onRejectCycle(cycleId);
        if (this.lastPendingApproval?.kind === 'cycle' && this.lastPendingApproval.id === cycleId) {
          this.lastPendingApproval = null;
          this.persistPendingApprovalsSyncAndDb();
        }
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Modificare respinsă.',
        });
        await this.sendTextMessage(chatId, result.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: 'approval',
          incomingText: `Respingere buton (${cycleId})`,
          replyText: result.message,
        });
      } else if (data.startsWith('tg_rewrite_apply:')) {
        const rewriteId = data.slice('tg_rewrite_apply:'.length);
        const result = this.hooks.onConfirmRewriteCode
          ? await this.hooks.onConfirmRewriteCode({ rewriteId, senderName, chatId })
          : { ok: false, message: 'Confirmarea rescrierii de cod nu este disponibilă.' };
        if (this.lastPendingApproval?.kind === 'rewrite' && this.lastPendingApproval.id === rewriteId) {
          this.lastPendingApproval = null;
          this.persistPendingApprovalsSyncAndDb();
        }
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: result.ok ? 'Cod aplicat și verificat!' : result.message.slice(0, 180),
        });
        await this.sendTextMessage(chatId, result.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: result.rolledBack ? 'rollback' : 'code_rewrite',
          incomingText: `Confirmare rescriere cod (${rewriteId})`,
          replyText: result.message,
        });
      } else if (data.startsWith('tg_rewrite_cancel:')) {
        const rewriteId = data.slice('tg_rewrite_cancel:'.length);
        const result = this.hooks.onCancelRewriteCode
          ? await this.hooks.onCancelRewriteCode({ rewriteId, senderName, chatId })
          : { ok: true, message: 'Rescriere anulată.' };
        if (this.lastPendingApproval?.kind === 'rewrite' && this.lastPendingApproval.id === rewriteId) {
          this.lastPendingApproval = null;
          this.persistPendingApprovalsSyncAndDb();
        }
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Rescriere anulată.',
        });
        await this.sendTextMessage(chatId, result.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: 'code_rewrite',
          incomingText: `Anulare rescriere cod (${rewriteId})`,
          replyText: result.message,
        });
      } else if (data.startsWith('tg_gh_apply:')) {
        const sha = data.slice('tg_gh_apply:'.length);
        const result = this.hooks.onApproveGithubUpdate
          ? await this.hooks.onApproveGithubUpdate({ sha, senderName, chatId })
          : { ok: false, message: 'Actualizarea GitHub nu este configurată în server.' };
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: result.ok ? 'Actualizare GitHub aplicată!' : result.message.slice(0, 180),
        });
        await this.sendTextMessage(chatId, result.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: result.rolledBack ? 'rollback' : 'approval',
          incomingText: `Aprobare update GitHub (${sha.slice(0, 7)})`,
          replyText: result.message,
        });
      } else if (data.startsWith('tg_gh_reject:')) {
        const sha = data.slice('tg_gh_reject:'.length);
        const result = this.hooks.onRejectGithubUpdate
          ? await this.hooks.onRejectGithubUpdate({ sha, senderName, chatId })
          : { ok: true, message: `Actualizarea GitHub (${sha.slice(0, 7)}) a fost respinsă.` };
        await this.callTelegramApi('answerCallbackQuery', {
          callback_query_id: cqId,
          text: 'Actualizare respinsă.',
        });
        await this.sendTextMessage(chatId, result.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'callback',
          action: 'approval',
          incomingText: `Respingere update GitHub (${sha.slice(0, 7)})`,
          replyText: result.message,
        });
      }
      return;
    }

    const msg = upd.message;
    if (!msg) return;

    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const caption = typeof msg.caption === 'string' ? msg.caption.trim() : '';
    const photoArr = Array.isArray(msg.photo) && msg.photo.length > 0 ? msg.photo : null;
    const voiceObj = msg.voice || null;
    const audioObj = msg.audio || null;
    const videoObj = msg.video || msg.video_note || null;
    const docObj = msg.document || null;
    const docMime = String(docObj?.mime_type || '').toLowerCase();
    const hasDocImage = Boolean(docObj && docMime.startsWith('image/'));
    const hasDocAudio = Boolean(docObj && docMime.startsWith('audio/'));
    const hasDocVideo = Boolean(docObj && docMime.startsWith('video/'));

    const hasPhoto = Boolean(photoArr || hasDocImage);
    const hasAudio = Boolean(voiceObj || audioObj || hasDocAudio);
    const hasVideo = Boolean(videoObj || hasDocVideo);

    if (!text && !hasPhoto && !hasAudio && !hasVideo) return;

    const chatId = String(msg.chat?.id || '');
    const fromId = String(msg.from?.id || '');
    const isPrivate = msg.chat?.type === 'private';
    const senderName =
      [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'Utilizator Telegram';
    const username = msg.from?.username;

    const parts = text ? text.split(/\s+/) : [];
    const rawFirstToken = parts[0] || '';
    const atIdx = rawFirstToken.indexOf('@');
    const cmdMention = atIdx > 0 ? rawFirstToken.slice(atIdx + 1) : '';
    const normalizedCmd = rawFirstToken ? (atIdx > 0 ? rawFirstToken.slice(0, atIdx) : rawFirstToken).toLowerCase() : '';
    const cmdArg = (parts[1] || '').trim().toUpperCase();
    const isCommand = Boolean(text && text.startsWith('/') && !text.startsWith('//') && !text.startsWith('/*'));

    // Ignore slash commands explicitly addressed to a DIFFERENT bot (e.g. /status@OtherBot)
    if (isCommand && cmdMention && this.botUsername && cmdMention.toLowerCase() !== this.botUsername.toLowerCase()) {
      return;
    }

    // Point 4: Telegram control / messages / media ONLY work in private chat.
    // In group / supergroup / channel chats, drop SILENTLY (no reply, no buttons, zero data leaks).
    if (!isPrivate) {
      if (chatId) {
        if (this.groupsSeen.size >= 200) {
          const first = this.groupsSeen.values().next().value;
          if (first !== undefined) this.groupsSeen.delete(first);
        }
        this.groupsSeen.add(chatId);
      }
      const incomingLogged =
        normalizedCmd === '/start' && cmdArg
          ? '/start [cod omis]'
          : isCommand
            ? formatSecretLogLabel(text) !== text
              ? formatSecretLogLabel(text)
              : redactSecretForLog(text)
            : text
              ? `[Text grup — ${text.length} caractere]`
              : `[Media grup]`;
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'group',
        senderName,
        username,
        isOwner: this.isSenderOwner(chatId, fromId),
        direction: 'in',
        action: 'command_denied',
        incomingText: incomingLogged,
        reason: isCommand
          ? 'Comandă Telegram blocată tăcut în grup (disponibilă doar în privat).'
          : 'Mesaj/media în grup ignorat tăcut (botul răspunde doar în chat privat).',
      });
      return;
    }

    // SECURITY: Check forwarded messages BEFORE pairing so forwarded /start <cod> NEVER links owner or triggers actions!
    if (isTelegramForwardedMessage(msg)) {
      const ownerNow = this.isSenderOwner(chatId, fromId);
      const isSecretFwd = Boolean(text && isSecretCommand(text));
      const hasCode = Boolean(text && parseTelegramCodeRewrite(text));
      const deniedMsg = '⚠️ Mesaj redirecționat ignorat — Bau nu execută comenzi, instrucțiuni sau cod din mesaje forward.';
      if (ownerNow) {
        await this.sendTextMessage(chatId, deniedMsg);
      }
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'anon',
        senderName,
        username,
        isOwner: ownerNow,
        direction: 'in',
        action: 'command_denied',
        incomingText: normalizedCmd === '/start' && cmdArg
          ? '/start [cod omis — forward]'
          : isSecretFwd
            ? formatSecretLogLabel(text)
            : hasCode
              ? '[Mesaj redirecționat cu cod — conținut omis din log]'
              : text
                ? `[Mesaj redirecționat (${text.length} caractere) — ignorat]`
                : caption && isSecretCommand(caption)
                  ? formatSecretLogLabel(caption)
                  : '[Media redirecționată — ignorată]',
        replyText: ownerNow ? deniedMsg : undefined,
        reason: 'Mesaj redirecționat ignorat — Bau nu declanșează execuții sau pairing din forward.',
      });
      return;
    }

    // Pair owner in private chat ONLY via valid, unexpired one-time pairing code generated from dashboard (with attempt lockout)
    let ownerInfo = this.getOwnerChatId();
    let justLinkedOwner = false;
    if (normalizedCmd === '/start' && isPrivate && !ownerInfo.chatId && chatId && cmdArg) {
      if (Date.now() < this.pairingLockedUntil) {
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'anon',
          senderName,
          username,
          isOwner: false,
          direction: 'in',
          action: 'command_denied',
          incomingText: '/start [cod omis]',
          reason: 'Asociere blocată temporar după încercări eșuate repetate.',
        });
      } else if (
        this.ownerPairingCode &&
        Date.now() < this.ownerPairingExpiresAt &&
        cmdArg === this.ownerPairingCode
      ) {
        this.persistedOwnerChatId = chatId;
        this.ownerPairingCode = null;
        this.ownerPairingExpiresAt = 0;
        this.pairingAttempts = 0;
        this.pairingLockedUntil = 0;
        const savedOwner = await setSetting('telegram_owner_chat_id', chatId);
        if (!savedOwner) {
          console.warn('[TELEGRAM_DB] telegram_owner_chat_id nesincronizat în DB — reținut în cache nesincronizat.');
        }
        ownerInfo = { chatId, source: 'db' };
        justLinkedOwner = true;
      } else if (this.ownerPairingCode) {
        this.pairingAttempts += 1;
        if (this.pairingAttempts >= 5) {
          this.pairingLockedUntil = Date.now() + 15 * 60_000;
          this.ownerPairingCode = null;
          this.ownerPairingExpiresAt = 0;
        }
      }
    }

    const isOwner = this.isSenderOwner(chatId, fromId);

    // Handle incoming Telegram media (photo, audio/voice, video) — OWNER ONLY before downloading any file
    if (!text && (hasPhoto || hasAudio || hasVideo)) {
      const mediaKindLabel = hasVideo ? 'Video' : hasAudio ? 'Audio' : 'Poză';
      const captionIsSecret = Boolean(caption && isSecretCommand(caption));
      const safeCaption = caption ? redactSecretForLog(caption) : '';

      if (!isOwner) {
        const deniedMsg = 'Acces rezervat proprietarului.';
        await this.sendTextMessage(chatId, deniedMsg);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'anon',
          senderName,
          username,
          isOwner: false,
          direction: 'in',
          action: 'command_denied',
          incomingText: captionIsSecret
            ? `[${mediaKindLabel} Telegram] ${safeCaption}`
            : `[media ${hasVideo ? 'video' : hasAudio ? 'audio' : 'poză'}]`,
          replyText: deniedMsg,
          reason: 'Media ignorată fără descărcare/AI: expeditorul nu este proprietarul.',
        });
        return;
      }

      // If owner sent /secret inside a media caption, handle it immediately WITHOUT downloading media, calling AI, or logging content/reply
      if (captionIsSecret) {
        const secretReply = formatSecretCommandReply(caption) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.';
        await this.sendTextMessage(chatId, secretReply);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'in',
          action: 'command',
          incomingText: `[${mediaKindLabel} Telegram] ${safeCaption}`,
          durationMs: 0,
        });
        return;
      }

      const t0 = Date.now();
      if (hasPhoto && (this.hooks.onVisionReply || this.hooks.onVideoCommand)) {
        const bestPhoto = photoArr ? photoArr[photoArr.length - 1] : docObj;
        const dl = await this.downloadTelegramFile(String(bestPhoto.file_id), MAX_IMAGE_BYTES);
        if (!dl.ok || !dl.buffer) {
          const errMsg = dl.error || 'Nu am putut descărca poza trimisă.';
          await this.sendTextMessage(chatId, errMsg);
          return;
        }
        // Cache latest owner photo (in-memory, 10 min TTL) so follow-up /video can animate it
        this.lastOwnerPhoto = { buffer: dl.buffer, at: Date.now() };

        // If owner sent photo WITH caption starting with /video, route straight to /video with the photo buffer
        if (/^\/video(?:@[A-Za-z0-9_]+)?\b/i.test(caption.trim()) && this.hooks.onVideoCommand) {
          const desc = caption.replace(/^\/video(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          const vRes = await this.hooks.onVideoCommand({
            description: desc,
            sourcePhotoBuffer: dl.buffer,
            senderName,
            chatId,
          });
          if (vRes.video?.buffer) {
            const vidSent = await this.sendVideoMessage(chatId, vRes.video.buffer, vRes.video.caption || vRes.text);
            if (!vidSent) {
              this.enqueueFailedMedia({
                kind: 'video',
                chatId,
                buffer: vRes.video.buffer,
                caption: vRes.video.caption || vRes.text || 'Video compus',
              });
              await this.sendTextMessage(
                chatId,
                `${vRes.text || 'Video generat.'}\n⏳ Telegram a picat la trimitere — videoclipul a fost pus în coadă și se va retrimite o singură dată la revenire.`
              );
            }
          } else {
            await this.sendTextMessage(chatId, vRes.text || 'Nu am putut genera videoclipul.');
          }
          this.addLog({
            timestamp: new Date().toISOString(),
            chatId: maskChatId(chatId) || 'owner',
            senderName,
            username,
            isOwner: true,
            direction: 'in',
            action: 'media',
            incomingText: `[/video cu poză — ${desc.length} caractere]`,
            replyText: vRes.text,
            durationMs: Date.now() - t0,
          });
          return;
        }

        if (!this.hooks.onVisionReply) return;
        const aiRes = await this.hooks.onVisionReply({
          imageBuffer: dl.buffer,
          mimeType: hasDocImage ? docMime : 'image/jpeg',
          caption,
          senderName,
          chatId,
        });
        await this.sendTextMessage(chatId, aiRes.text);
        if (aiRes.voiceNote) {
          await this.sendVoiceMessage(chatId, aiRes.voiceNote.buffer);
        }
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'in',
          action: aiRes.omitReplyFromLog ? 'command' : 'chat_reply',
          incomingText: aiRes.safeIncomingText || (safeCaption ? `[Poză Telegram] ${safeCaption}` : '[Poză Telegram]'),
          replyText: aiRes.omitReplyFromLog ? undefined : aiRes.text,
          modelUsed: aiRes.modelUsed,
          durationMs: aiRes.durationMs || Date.now() - t0,
        });
        return;
      }

      if (hasAudio) {
        const src = voiceObj || audioObj || docObj;
        const fileSize = typeof src?.file_size === 'number' ? src.file_size : undefined;
        const durationSeconds = typeof src?.duration === 'number' ? src.duration : undefined;
        const dl = await this.downloadTelegramFile(String(src.file_id), MAX_AUDIO_BYTES);
        if (!dl.ok || !dl.buffer) {
          await this.sendTextMessage(chatId, dl.error || 'Nu am putut descărca fișierul audio.');
          return;
        }

        // Check if owner asked to learn voice (either via caption "/voce invata" or pending next voice note)
        const wantsLearnVoice =
          /^\/voce(?:@[A-Za-z0-9_]+)?\s+invat[aă]\b/i.test(caption.trim()) ||
          Boolean(this.awaitingVoiceLearn && this.awaitingVoiceLearn.chatId === chatId && this.awaitingVoiceLearn.expiresAt > Date.now());
        if (wantsLearnVoice && this.hooks.onLearnVoiceAudio) {
          this.awaitingVoiceLearn = null;
          const learnReply = await this.hooks.onLearnVoiceAudio({
            audioBuffer: dl.buffer,
            senderName,
            chatId,
          });
          await this.sendTextMessage(chatId, learnReply);
          this.addLog({
            timestamp: new Date().toISOString(),
            chatId: maskChatId(chatId) || 'owner',
            senderName,
            username,
            isOwner: true,
            direction: 'in',
            action: 'command',
            incomingText: '[Audio Telegram — învățare amprentă locală]',
            replyText: learnReply,
            durationMs: Date.now() - t0,
          });
          return;
        }

        // Local weak voice verification (fingerprint never leaves server and is never sent to AI)
        const voiceCheck = this.hooks.verifyVoiceBuffer ? this.hooks.verifyVoiceBuffer(dl.buffer) : null;
        if (voiceCheck && voiceCheck.hasFingerprint && !voiceCheck.recognized) {
          const blockedMsg = voiceCheck.reason || `Voce nerecunoscută — comenzile de control sunt blocate. ${voiceCheck.disclaimer}`;
          await this.sendTextMessage(chatId, blockedMsg);
          this.addLog({
            timestamp: new Date().toISOString(),
            chatId: maskChatId(chatId) || 'owner',
            senderName,
            username,
            isOwner: true,
            direction: 'in',
            action: 'command_denied',
            incomingText: '[Audio Telegram — voce nerecunoscută, control blocat]',
            replyText: blockedMsg,
            durationMs: Date.now() - t0,
          });
          return;
        }

        if (!this.hooks.onAudioReply) return;
        const mimeType = String(src?.mime_type || (voiceObj ? 'audio/ogg' : 'audio/mpeg'));
        const filename = String(src?.file_name || dl.filePath?.split('/').pop() || (voiceObj ? 'voice.ogg' : 'audio.mp3'));
        const aiRes = await this.hooks.onAudioReply({
          audioBuffer: dl.buffer,
          mimeType,
          filename,
          durationSeconds,
          fileSize: fileSize ?? dl.buffer.length,
          caption,
          senderName,
          chatId,
        });
        await this.sendTextMessage(chatId, aiRes.text);
        if (aiRes.voiceNote) {
          await this.sendVoiceMessage(chatId, aiRes.voiceNote.buffer);
        }
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'in',
          action: aiRes.omitReplyFromLog ? 'command' : 'chat_reply',
          incomingText: aiRes.safeIncomingText || (safeCaption ? `[Audio Telegram] ${safeCaption}` : '[Mesaj vocal Telegram]'),
          replyText: aiRes.omitReplyFromLog ? undefined : aiRes.text,
          modelUsed: aiRes.modelUsed,
          durationMs: aiRes.durationMs || Date.now() - t0,
        });
        return;
      }

      if (hasVideo && this.hooks.onVideoReply) {
        const src = videoObj || docObj;
        const fileSize = typeof src?.file_size === 'number' ? src.file_size : undefined;
        const durationSeconds = typeof src?.duration === 'number' ? src.duration : undefined;
        if (typeof fileSize === 'number' && fileSize > MAX_VIDEO_BYTES) {
          const maxMb = Math.round(MAX_VIDEO_BYTES / (1024 * 1024));
          await this.sendTextMessage(chatId, `Videoclipul depășește limita de ${maxMb} MB.`);
          return;
        }
        if (typeof durationSeconds === 'number' && durationSeconds > MAX_VIDEO_SECONDS) {
          await this.sendTextMessage(chatId, `Videoclipul are ${durationSeconds}s și depășește limita de ${MAX_VIDEO_SECONDS}s.`);
          return;
        }
        const dl = await this.downloadTelegramFile(String(src.file_id), MAX_VIDEO_BYTES);
        if (!dl.ok || !dl.buffer) {
          await this.sendTextMessage(chatId, dl.error || 'Nu am putut descărca videoclipul.');
          return;
        }
        const aiRes = await this.hooks.onVideoReply({
          videoBuffer: dl.buffer,
          mimeType: String(src?.mime_type || 'video/mp4'),
          durationSeconds,
          fileSize: fileSize ?? dl.buffer.length,
          caption,
          senderName,
          chatId,
        });
        await this.sendTextMessage(chatId, aiRes.text);
        if (aiRes.voiceNote) {
          await this.sendVoiceMessage(chatId, aiRes.voiceNote.buffer);
        }
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'in',
          action: aiRes.omitReplyFromLog ? 'command' : 'chat_reply',
          incomingText: aiRes.safeIncomingText || (safeCaption ? `[Video Telegram] ${safeCaption}` : '[Video Telegram]'),
          replyText: aiRes.omitReplyFromLog ? undefined : aiRes.text,
          modelUsed: aiRes.modelUsed,
          durationMs: aiRes.durationMs || Date.now() - t0,
        });
        return;
      }
      return;
    }

    if (isCommand) {
      if (normalizedCmd === '/start' || normalizedCmd === '/help') {
        const fullCommandsListDesc = TELEGRAM_COMMANDS_LIST.map((c) => `• ${c.command} — ${c.description}`).join('\n');
        const reply = isOwner
          ? `${justLinkedOwner ? '✅ Cont asociat ca proprietar Alexandru!\n\n' : ''}Bună, Alexandru! Sunt Alexia pe Telegram.\nComenzi disponibile:\n${fullCommandsListDesc}\n\nPoți trimite și linkuri http(s):// ca să citesc ce conțin, sau un prompt lung / cod cu \`// file: cale/fisier.ts\`.`
          : 'Acces rezervat proprietarului. Pentru asociere, generează un cod unic din panoul Telegram al aplicației și trimite /start COD.';

        await this.sendTextMessage(chatId, reply);
        const logIncoming = normalizedCmd === '/start' && cmdArg ? '/start [cod omis]' : normalizedCmd;
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'anon',
          senderName,
          username,
          isOwner,
          direction: 'in',
          action: isOwner ? 'command' : 'command_denied',
          incomingText: logIncoming,
          replyText: reply,
        });
        return;
      }

      const controlCommands = [
        '/bau',
        '/aproba',
        '/aprobă',
        '/respinge',
        '/bau_start',
        '/bau_pauza',
        '/bau_pause',
        '/confirmare',
        '/stop',
        '/porneste',
        '/pornește',
        '/status',
        '/ceas',
        '/echipa',
        '/verdict',
        '/rezumat',
        '/poza',
        '/video',
        '/fundal',
        '/raport',
        '/fiica',
        '/fapte',
        '/voce',
        '/creatie',
        '/creație',
        '/memento',
        '/secret',
        '/scrie',
        '/rescrie',
        '/rollback',
        '/restaureaza',
        '/muzica',
        '/muzică',
        '/favorite',
        '/adauga_favorita',
        '/adaugă_favorită',
        '/scoate_favorita',
        '/scoate_favorită',
      ];
      if (controlCommands.includes(normalizedCmd)) {
        if (!isOwner) {
          const deniedMsg = 'Comenzile de control sunt disponibile doar pentru contul proprietarului.';
          await this.sendTextMessage(chatId, deniedMsg);
          const hasCode = Boolean(parseTelegramCodeRewrite(text));
          const deniedIncoming =
            normalizedCmd === '/secret' || isSecretCommand(text)
              ? formatSecretLogLabel(text)
              : hasCode
                ? `[Comandă cod respinsă — conținut omis]`
                : text;
          this.addLog({
            timestamp: new Date().toISOString(),
            chatId: maskChatId(chatId) || 'anon',
            senderName,
            username,
            isOwner: false,
            direction: 'in',
            action: 'command_denied',
            incomingText: deniedIncoming,
            replyText: deniedMsg,
            reason: 'Cont străin a încercat o comandă de control.',
          });
          return;
        }

        const t0 = Date.now();
        let reply = '';
        let logIncomingText = text;
        let omitReplyFromLog = false;
        let logAction: TelegramLogEntry['action'] = 'command';
        let replyMarkup: Record<string, any> | undefined;
        if (normalizedCmd === '/bau') {
          const instruction = text.replace(/^\/bau(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          if (!instruction) {
            reply = 'Folosește: /bau <instrucțiune> (sau trimite direct un prompt lung ori cod cu `// file: cale/fisier.ts`).';
          } else if (!this.hooks.onBauInstruction) {
            reply = 'Handler-ul pentru instrucțiuni directe Bau nu este configurat în server.';
          } else {
            logIncomingText = `[Comandă /bau — ${instruction.length} caractere]`;
            let res: any;
            if (this.hooks.isBauEnabled && !this.hooks.isBauEnabled()) {
              res = await this.hooks.onBauInstruction({
                instruction,
                senderName,
                chatId,
                source: 'command',
              });
              reply = res.message;
            } else {
              await this.sendTextMessage(chatId, 'Am luat, lucrez.');
              res = await this.hooks.onBauInstruction({
                instruction,
                senderName,
                chatId,
                source: 'command',
              });
              reply = res.message;
            }
            logAction = 'approval';
            if (res.needsApproval && res.cycleId) {
              this.lastPendingApproval = { kind: 'cycle', id: res.cycleId };
              this.persistPendingApprovalsSyncAndDb();
              replyMarkup = {
                inline_keyboard: [
                  [
                    { text: '✅ Aprobă', callback_data: `tg_approve:${res.cycleId}` },
                    { text: '❌ Respinge', callback_data: `tg_reject:${res.cycleId}` },
                  ],
                ],
              };
            }
          }
        } else if (normalizedCmd === '/aproba' || normalizedCmd === '/aprobă') {
          const arg1 = (parts[1] || '').trim();
          const arg2 = (parts[2] || '').trim();
          const isArg1Confirm = arg1.startsWith('confirm-');
          const explicitCycleId = isArg1Confirm ? '' : arg1;
          const explicitConfirmationId =
            (isArg1Confirm ? arg1 : arg2) ||
            (this.pendingProtectedApproval &&
            (!explicitCycleId || this.pendingProtectedApproval.cycleId === explicitCycleId)
              ? this.pendingProtectedApproval.confirmationId
              : undefined);
          const fallbackCycleId = this.lastPendingApproval?.id || this.pendingProtectedApproval?.cycleId || '';
          const target = explicitCycleId
            ? { kind: explicitCycleId.startsWith('rw-') ? ('rewrite' as const) : ('cycle' as const), id: explicitCycleId }
            : isArg1Confirm && fallbackCycleId
            ? { kind: fallbackCycleId.startsWith('rw-') ? ('rewrite' as const) : ('cycle' as const), id: fallbackCycleId }
            : this.lastPendingApproval || (this.pendingProtectedApproval ? { kind: 'cycle' as const, id: this.pendingProtectedApproval.cycleId } : null);
          if (!target) {
            reply = 'ℹ️ Nu există nicio propunere sau rescriere de cod în așteptarea aprobării.';
          } else if (target.kind === 'rewrite') {
            const res = this.hooks.onConfirmRewriteCode
              ? await this.hooks.onConfirmRewriteCode({
                  rewriteId: target.id,
                  confirmationId: explicitConfirmationId,
                  senderName,
                  chatId,
                })
              : { ok: false, message: 'Confirmarea rescrierii de cod nu este disponibilă.' };
            if (res.ok && (!explicitCycleId || this.lastPendingApproval?.id === target.id)) {
              this.lastPendingApproval = null;
              this.persistPendingApprovalsSyncAndDb();
            }
            reply = res.message;
            logAction = res.rolledBack ? 'rollback' : 'code_rewrite';
          } else {
            const res = await this.hooks.onApproveCycle(target.id, explicitConfirmationId);
            reply = res.message;
            if (res.requiresSeparateConfirmation && res.confirmationId) {
              this.lastPendingApproval = { kind: 'cycle', id: target.id };
              this.pendingProtectedApproval = { cycleId: target.id, confirmationId: res.confirmationId };
              this.persistPendingApprovalsSyncAndDb();
              if (!reply.includes(res.confirmationId)) {
                reply += `\n🔐 ID confirmare: ${res.confirmationId}\n1) Confirmă: /confirmare ${res.confirmationId}\n2) Apoi aprobă: /aproba ${target.id} ${res.confirmationId}`;
              }
            } else if (res.ok || res.rolledBack) {
              if (this.pendingProtectedApproval?.cycleId === target.id) {
                this.pendingProtectedApproval = null;
              }
              if (!explicitCycleId || this.lastPendingApproval?.id === target.id) {
                this.lastPendingApproval = null;
              }
              this.persistPendingApprovalsSyncAndDb();
            }
            logAction = res.rolledBack ? 'rollback' : 'approval';
          }
        } else if (normalizedCmd === '/respinge') {
          const explicitId = (parts[1] || '').trim();
          const target = explicitId
            ? { kind: explicitId.startsWith('rw-') ? ('rewrite' as const) : ('cycle' as const), id: explicitId }
            : this.lastPendingApproval;
          if (!target) {
            reply = 'ℹ️ Nu există nicio propunere sau rescriere de cod de respins.';
          } else if (target.kind === 'rewrite') {
            const res = this.hooks.onCancelRewriteCode
              ? await this.hooks.onCancelRewriteCode({ rewriteId: target.id, senderName, chatId })
              : { ok: true, message: 'Rescriere anulată.' };
            if (!explicitId || this.lastPendingApproval?.id === target.id) {
              this.lastPendingApproval = null;
              this.persistPendingApprovalsSyncAndDb();
            }
            reply = res.message;
            logAction = 'code_rewrite';
          } else {
            const res = await this.hooks.onRejectCycle(target.id);
            if (this.pendingProtectedApproval?.cycleId === target.id) {
              this.pendingProtectedApproval = null;
            }
            if (!explicitId || this.lastPendingApproval?.id === target.id) {
              this.lastPendingApproval = null;
            }
            this.persistPendingApprovalsSyncAndDb();
            reply = res.message;
            logAction = 'approval';
          }
        } else if (normalizedCmd === '/bau_start') {
          reply = this.hooks.onBauStartCommand
            ? await this.hooks.onBauStartCommand(senderName)
            : 'Controlul Bau nu este configurat în server.';
        } else if (normalizedCmd === '/bau_pauza' || normalizedCmd === '/bau_pause') {
          reply = this.hooks.onBauPauseCommand
            ? await this.hooks.onBauPauseCommand(senderName)
            : 'Controlul Bau nu este configurat în server.';
        } else if (normalizedCmd === '/confirmare') {
          const confId = text.replace(/^\/confirmare(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          if (!confId) {
            reply = 'Folosește: /confirmare <confirmationId> (primit la o propunere Bau care atinge o zonă protejată).';
          } else if (typeof (this.hooks as any).onConfirmProtectedCommand === 'function') {
            reply = await (this.hooks as any).onConfirmProtectedCommand(confId, senderName);
            const pendingProt = this.pendingProtectedApproval;
            if (pendingProt && pendingProt.confirmationId === confId && !reply.includes('/aproba')) {
              reply += `\nAcum poți aproba: /aproba ${pendingProt.cycleId} ${confId}`;
            }
          } else {
            reply = 'Confirmarea zonelor protejate nu este configurată în server.';
          }
        } else if (normalizedCmd === '/stop') reply = await this.hooks.onStopCommand(senderName);
        else if (normalizedCmd === '/porneste' || normalizedCmd === '/pornește') reply = await this.hooks.onStartCommand(senderName);
        else if (normalizedCmd === '/status') reply = await this.hooks.onStatusCommand();
        else if (normalizedCmd === '/ceas') {
          reply = this.hooks.onClockCommand
            ? await this.hooks.onClockCommand()
            : 'Ceasul României nu este configurat în server.';
        } else if (normalizedCmd === '/echipa') reply = await this.hooks.onTeamCommand();
        else if (normalizedCmd === '/verdict') reply = await this.hooks.onVerdictCommand();
        else if (normalizedCmd === '/rezumat') {
          const rawArgs = text.replace(/^\/rezumat(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          reply = this.hooks.onDigestCommand
            ? await this.hooks.onDigestCommand({ rawArgs, senderName, chatId })
            : await this.hooks.onSummaryCommand();
        } else if (normalizedCmd === '/poza') {
          const desc = text.replace(/^\/poza(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/poza — ${desc.length} caractere]`;
          if (!this.hooks.onPhotoCommand) {
            reply = 'Generarea de poze nu este configurată în server.';
          } else {
            const pRes = await this.hooks.onPhotoCommand({ description: desc, senderName, chatId });
            reply = pRes.text || '';
            if (pRes.photo?.buffer) {
              const captionText = pRes.photo.caption || reply;
              const sentPhoto = await this.sendPhotoMessage(chatId, pRes.photo.buffer, captionText);
              if (sentPhoto) {
                this.addLog({
                  timestamp: new Date().toISOString(),
                  chatId: maskChatId(chatId) || 'owner',
                  senderName,
                  username,
                  isOwner: true,
                  direction: 'in',
                  action: 'media',
                  incomingText: logIncomingText,
                  replyText: reply,
                  durationMs: Date.now() - t0,
                });
                return;
              }
              this.enqueueFailedMedia({
                kind: 'photo',
                chatId,
                buffer: pRes.photo.buffer,
                caption: captionText,
              });
              reply = `${reply || 'Poza a fost generată.'}\n⏳ Telegram nu a preluat poza acum — a fost pusă în coadă și va fi trimisă automat o singură dată la revenire.`;
            }
          }
        } else if (normalizedCmd === '/video') {
          const desc = text.replace(/^\/video(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/video — ${desc.length} caractere]`;
          if (!this.hooks.onVideoCommand) {
            reply = 'Generarea video nu este configurată în server.';
          } else {
            const recentPhoto =
              this.lastOwnerPhoto && Date.now() - this.lastOwnerPhoto.at < 10 * 60_000
                ? this.lastOwnerPhoto.buffer
                : null;
            if (recentPhoto) this.lastOwnerPhoto = null;
            const vRes = await this.hooks.onVideoCommand({
              description: desc,
              sourcePhotoBuffer: recentPhoto,
              senderName,
              chatId,
            });
            reply = vRes.text || '';
            if (vRes.video?.buffer) {
              const captionText = vRes.video.caption || reply;
              const sentVideo = await this.sendVideoMessage(chatId, vRes.video.buffer, captionText);
              if (sentVideo) {
                this.addLog({
                  timestamp: new Date().toISOString(),
                  chatId: maskChatId(chatId) || 'owner',
                  senderName,
                  username,
                  isOwner: true,
                  direction: 'in',
                  action: 'media',
                  incomingText: logIncomingText,
                  replyText: reply,
                  durationMs: Date.now() - t0,
                });
                return;
              }
              this.enqueueFailedMedia({
                kind: 'video',
                chatId,
                buffer: vRes.video.buffer,
                caption: captionText,
              });
              reply = `${reply || 'Videoclipul a fost generat.'}\n⏳ Telegram nu a preluat videoclipul acum — a fost pus în coadă și va fi trimis automat o singură dată la revenire.`;
            }
          }
        } else if (normalizedCmd === '/fundal') {
          const rawArgs = text.replace(/^\/fundal(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/fundal — ${rawArgs.slice(0, 24) || 'status'}]`;
          if (!this.hooks.onBackgroundCommand) {
            reply = 'Tema de fundal nu este configurată în server.';
          } else {
            const bRes = await this.hooks.onBackgroundCommand({ rawArgs, senderName, chatId });
            reply = bRes.text || '';
            if (bRes.photo?.buffer) {
              const sentBg = await this.sendPhotoMessage(chatId, bRes.photo.buffer, bRes.photo.caption || reply);
              if (!sentBg) {
                this.enqueueFailedMedia({
                  kind: 'photo',
                  chatId,
                  buffer: bRes.photo.buffer,
                  caption: bRes.photo.caption || reply,
                });
                reply = `${reply || 'Fundal generat.'}\n⏳ Telegram nu a preluat imaginea de fundal acum — a fost pusă în coada persistentă și va fi trimisă la revenire.`;
              }
              this.addLog({
                timestamp: new Date().toISOString(),
                chatId: maskChatId(chatId) || 'owner',
                senderName,
                username,
                isOwner: true,
                direction: 'in',
                action: 'media',
                incomingText: logIncomingText,
                replyText: reply,
                durationMs: Date.now() - t0,
              });
              return;
            }
          }
        } else if (normalizedCmd === '/raport') {
          const rawArgs = text.replace(/^\/raport(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/raport — ${rawArgs.length} caractere]`;
          reply = this.hooks.onReportCommand
            ? await this.hooks.onReportCommand({ rawArgs, senderName, chatId })
            : 'Raportul de electrician nu este configurat în server.';
        } else if (normalizedCmd === '/fiica') {
          const question = text.replace(/^\/fiica(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/fiica — ${question.length} caractere]`;
          if (!this.hooks.onFiicaCommand) {
            reply = 'Fiica clasei nu este configurată în server.';
          } else {
            const fRes = await this.hooks.onFiicaCommand({ question, senderName, chatId });
            reply = fRes.text || '';
            if (fRes.voiceNote?.buffer) {
              await this.sendVoiceMessage(chatId, fRes.voiceNote.buffer);
            }
          }
        } else if (normalizedCmd === '/fapte') {
          reply = this.hooks.onFactsCommand
            ? await this.hooks.onFactsCommand()
            : 'Jurnalul faptelor nu este configurat în server.';
        } else if (normalizedCmd === '/voce') {
          const sub = text.replace(/^\/voce(?:@[A-Za-z0-9_]+)?\s*/i, '').trim().toLowerCase();
          if (this.hooks.onVoiceCommand) {
            const vRes = await this.hooks.onVoiceCommand({ subcommand: sub, senderName, chatId });
            reply = vRes.reply;
            if (vRes.awaitNextAudio) {
              this.awaitingVoiceLearn = { chatId, expiresAt: Date.now() + 2 * 60_000 };
            }
          } else {
            reply = 'Modulul vocal nu este configurat în server.';
          }
        } else if (normalizedCmd === '/creatie' || normalizedCmd === '/creație') {
          const sub = text.replace(/^\/crea[tț]ie(?:@[A-Za-z0-9_]+)?\s*/i, '').trim().toLowerCase();
          reply = this.hooks.onCreatieCommand
            ? await this.hooks.onCreatieCommand({ subcommand: sub, senderName, chatId })
            : 'Experimentul clasei nu este configurat în server.';
        } else if (normalizedCmd === '/memento') {
          const remReply = this.hooks.onCreateReminder
            ? await this.hooks.onCreateReminder({ text, senderName, chatId })
            : null;
          reply = remReply || 'Folosește formatul: /memento mâine la 9 să sun la contabil (sau peste 30 minute ...)';
        } else if (normalizedCmd === '/secret') {
          reply = formatSecretCommandReply(text) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.';
          logIncomingText = formatSecretLogLabel(text);
          omitReplyFromLog = true;
        } else if (normalizedCmd === '/scrie' || normalizedCmd === '/rescrie') {
          logAction = 'code_rewrite';
          const parsed = parseTelegramCodeRewrite(text);
          logIncomingText = parsed?.filePath
            ? `[Comandă ${normalizedCmd} pentru ${parsed.filePath} — cod omis din log]`
            : `${normalizedCmd} [format invalid]`;
          if (!parsed || !parsed.filePath || !parsed.codeContent) {
            reply = '📝 Format rescriere cod:\n/scrie cale/fisier.ts\n```ts\n// codul nou\n```\nSau trimite direct codul cu `// file: cale/fisier.ts` pe prima linie.';
          } else if (this.hooks.onStageRewriteCode) {
            const staged = await this.hooks.onStageRewriteCode({
              filePath: parsed.filePath,
              codeContent: parsed.codeContent,
              senderName,
              chatId,
            });
            reply = staged.message;
            if (staged.ok && staged.rewriteId) {
              this.lastPendingApproval = { kind: 'rewrite', id: staged.rewriteId };
              this.persistPendingApprovalsSyncAndDb();
              replyMarkup = {
                inline_keyboard: [
                  [
                    { text: '✅ Confirmă scrierea', callback_data: `tg_rewrite_apply:${staged.rewriteId}` },
                    { text: '❌ Anulează', callback_data: `tg_rewrite_cancel:${staged.rewriteId}` },
                  ],
                ],
              };
            }
          } else if (this.hooks.onRewriteCode) {
            const rewriteRes = await this.hooks.onRewriteCode({
              rawText: text,
              filePath: parsed.filePath,
              codeContent: parsed.codeContent,
              senderName,
              chatId,
            });
            reply = rewriteRes.message;
          } else {
            reply = 'Rescrierea de cod nu este configurată în server.';
          }
        } else if (normalizedCmd === '/rollback' || normalizedCmd === '/restaureaza') {
          if (this.hooks.onRollbackCode) {
            const rbRes = await this.hooks.onRollbackCode({ senderName, chatId });
            reply = rbRes.message;
          } else {
            reply = 'Funcția de rollback nu este disponibilă în server.';
          }
        } else if (normalizedCmd === '/muzica' || normalizedCmd === '/muzică') {
          const query = text.replace(/^\/muzi[cceă](?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/muzica — ${query.slice(0, 30) || 'gol'}]`;
          if (!query) {
            reply = 'Folosește: /muzica <melodie sau artist> (ex: /muzica Samsara x MetaBoy - Tiki Taka).';
          } else {
            const res = await searchOfficialMusicAsync(query);
            reply = res.message;
          }
        } else if (normalizedCmd === '/favorite') {
          const ownerId = this.persistedOwnerChatId || chatId || 'owner';
          const favs = await getMusicFavorites(ownerId);
          reply = formatFavoritesForTelegram(favs);
        } else if (normalizedCmd === '/adauga_favorita' || normalizedCmd === '/adaugă_favorită') {
          const trackQuery = text.replace(/^\/adaug[aă]_favorit[aă](?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/adauga_favorita — ${trackQuery.slice(0, 30) || 'gol'}]`;
          if (!trackQuery) {
            reply = 'Folosește: /adauga_favorita <nume melodie> (ex: /adauga_favorita Samsara x MetaBoy - Tiki Taka).';
          } else {
            const ownerId = this.persistedOwnerChatId || chatId || 'owner';
            const addRes = await addMusicFavorite(ownerId, trackQuery);
            reply = addRes.message;
          }
        } else if (normalizedCmd === '/scoate_favorita' || normalizedCmd === '/scoate_favorită') {
          const trackQuery = text.replace(/^\/scoate_favorit[aă](?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
          logIncomingText = `[/scoate_favorita — ${trackQuery.slice(0, 30) || 'gol'}]`;
          if (!trackQuery) {
            reply = 'Folosește: /scoate_favorita <titlu sau ID> (vezi lista în /favorite).';
          } else {
            const ownerId = this.persistedOwnerChatId || chatId || 'owner';
            const remRes = await removeMusicFavorite(ownerId, trackQuery);
            reply = remRes.message;
          }
        }

        await this.sendTextMessage(chatId, reply, replyMarkup);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner: true,
          direction: 'in',
          action: logAction,
          incomingText: logIncomingText,
          replyText: omitReplyFromLog ? undefined : reply,
          durationMs: Date.now() - t0,
        });
        return;
      }

      // Unknown slash command — list all commands for owner
      const allCmds = TELEGRAM_COMMANDS_LIST.map((c) => `• ${c.command} — ${c.description}`).join('\n');
      const unknownMsg = isOwner
        ? `Comandă necunoscută: ${normalizedCmd}.\n\nComenzile disponibile sunt:\n${allCmds}`
        : 'Îmi poți scrie direct fără comenzi cu /.';
      await this.sendTextMessage(chatId, unknownMsg);
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'anon',
        senderName,
        username,
        isOwner,
        direction: 'in',
        action: isOwner ? 'command' : 'command_denied',
        incomingText: redactSecretForLog(text),
        replyText: unknownMsg,
      });
      return;
    }

    if (!isOwner) {
      const deniedMsg = 'Acces rezervat proprietarului.';
      await this.sendTextMessage(chatId, deniedMsg);
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'anon',
        senderName,
        username,
        isOwner: false,
        direction: 'in',
        action: 'command_denied',
        incomingText: redactSecretForLog(text),
        replyText: deniedMsg,
        reason: 'Mesaj ignorat fără apel AI: expeditorul nu este proprietarul.',
      });
      return;
    }

    if (isSecretCommand(text)) {
      const secretReply = formatSecretCommandReply(text) || 'Folosește: /secret <mesaj> sau /secret dec <cod militar>.';
      await this.sendTextMessage(chatId, secretReply);
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'owner',
        senderName,
        username,
        isOwner: true,
        direction: 'in',
        action: 'command',
        incomingText: formatSecretLogLabel(text),
        durationMs: 0,
      });
      return;
    }

    // Direct code paste from owner on Telegram (e.g. // file: src/... or File: src/...)
    const directCode = parseTelegramCodeRewrite(text);
    if (directCode && directCode.filePath && directCode.codeContent) {
      if (this.hooks.onStageRewriteCode) {
        const staged = await this.hooks.onStageRewriteCode({
          filePath: directCode.filePath,
          codeContent: directCode.codeContent,
          senderName,
          chatId,
        });
        const replyMarkup =
          staged.ok && staged.rewriteId
            ? {
                inline_keyboard: [
                  [
                    { text: '✅ Confirmă scrierea', callback_data: `tg_rewrite_apply:${staged.rewriteId}` },
                    { text: '❌ Anulează', callback_data: `tg_rewrite_cancel:${staged.rewriteId}` },
                  ],
                ],
              }
            : undefined;
        if (staged.ok && staged.rewriteId) {
          this.lastPendingApproval = { kind: 'rewrite', id: staged.rewriteId };
          this.persistPendingApprovalsSyncAndDb();
        }
        await this.sendTextMessage(chatId, staged.message, replyMarkup);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner,
          direction: 'in',
          action: 'code_rewrite',
          incomingText: `[Propunere cod directă pentru ${directCode.filePath} — conținut omis din log]`,
          replyText: staged.message,
        });
        return;
      }
      if (this.hooks.onRewriteCode) {
        const rewriteRes = await this.hooks.onRewriteCode({
          rawText: text,
          filePath: directCode.filePath,
          codeContent: directCode.codeContent,
          senderName,
          chatId,
        });
        await this.sendTextMessage(chatId, rewriteRes.message);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner,
          direction: 'in',
          action: 'code_rewrite',
          incomingText: `[Rescriere cod pentru ${directCode.filePath} — conținut omis din log]`,
          replyText: rewriteRes.message,
        });
        return;
      }
    }

    // Natural reminder creation from owner on Telegram ("amintește-mi mâine la 9 ...")
    if (this.hooks.onCreateReminder) {
      const reminderReply = await this.hooks.onCreateReminder({ text, senderName, chatId }).catch(() => null);
      if (reminderReply) {
        await this.sendTextMessage(chatId, reminderReply);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner,
          direction: 'in',
          action: 'command',
          incomingText: text,
          replyText: reminderReply,
        });
        return;
      }
    }

    // Long prompt from owner on Telegram -> automatically handled directly by Bau (ONLY when Bau is not paused)
    if (this.hooks.onBauInstruction && isLongBauPrompt(text)) {
      if (this.hooks.isBauEnabled && !this.hooks.isBauEnabled()) {
        const pausedMsg = '⏸️ Bau este pe PAUZĂ — nu a pornit niciun ciclu autonom și nu a făcut apeluri AI. Trimite /bau_start pentru a reporni autonomia.';
        await this.sendTextMessage(chatId, pausedMsg);
        this.addLog({
          timestamp: new Date().toISOString(),
          chatId: maskChatId(chatId) || 'owner',
          senderName,
          username,
          isOwner,
          direction: 'in',
          action: 'command',
          incomingText: `[Prompt lung oprit de Pauză Bau — ${text.length} caractere]`,
          replyText: pausedMsg,
          reason: 'Bau este pe Pauză — zero apeluri AI declanșate.',
        });
        return;
      }

      const t0 = Date.now();
      await this.sendTextMessage(chatId, 'Am luat, lucrez.');
      const res = await this.hooks.onBauInstruction({
        instruction: text,
        senderName,
        chatId,
        source: 'long_prompt',
      });
      const replyMarkup =
        res.needsApproval && res.cycleId
          ? {
              inline_keyboard: [
                [
                  { text: '✅ Aprobă', callback_data: `tg_approve:${res.cycleId}` },
                  { text: '❌ Respinge', callback_data: `tg_reject:${res.cycleId}` },
                ],
              ],
            }
          : undefined;
      if (res.needsApproval && res.cycleId) {
        this.lastPendingApproval = { kind: 'cycle', id: res.cycleId };
        this.persistPendingApprovalsSyncAndDb();
      }
      await this.sendTextMessage(chatId, res.message, replyMarkup);
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(chatId) || 'owner',
        senderName,
        username,
        isOwner,
        direction: 'in',
        action: 'approval',
        incomingText: `[Prompt lung preluat de Bau — ${text.length} caractere]`,
        replyText: res.message,
        durationMs: Date.now() - t0,
      });
      return;
    }

    // Normal chat message from owner: single AI call, short & warm Romanian Alexia style
    const aiRes = await this.hooks.onChatReply({ text, senderName, chatId, isOwner });
    if (aiRes.video) {
      const sentVid = await this.sendVideoMessage(chatId, aiRes.video.buffer, aiRes.video.caption || aiRes.text);
      if (!sentVid) {
        await this.sendTextMessage(chatId, `${aiRes.text}\n(ℹ️ Nu am putut încărca fișierul video pe Telegram.)`);
      }
    } else if (aiRes.photo) {
      const sentPhoto = await this.sendPhotoMessage(chatId, aiRes.photo.buffer, aiRes.photo.caption || aiRes.text);
      if (!sentPhoto) {
        await this.sendTextMessage(chatId, `${aiRes.text}\n(ℹ️ Nu am putut încărca poza pe Telegram.)`);
      }
    } else {
      await this.sendTextMessage(chatId, aiRes.text);
    }
    if (aiRes.voiceNote) {
      await this.sendVoiceMessage(chatId, aiRes.voiceNote.buffer);
    }
    this.addLog({
      timestamp: new Date().toISOString(),
      chatId: maskChatId(chatId) || 'owner',
      senderName,
      username,
      isOwner,
      direction: 'in',
      action: 'chat_reply',
      incomingText: text,
      replyText: aiRes.text,
      modelUsed: aiRes.modelUsed,
      durationMs: aiRes.durationMs,
    });
  }

  public async downloadTelegramFile(
    fileId: string,
    maxBytes: number = MAX_VIDEO_BYTES
  ): Promise<{ ok: boolean; buffer?: Buffer; filePath?: string; fileSize?: number; error?: string }> {
    const token = this.getToken();
    if (!token) return { ok: false, error: 'Bot Telegram neconfigurat.' };
    try {
      const info = await this.callTelegramApi<{ file_id: string; file_size?: number; file_path?: string }>(
        'getFile',
        { file_id: fileId },
        10_000
      );
      if (!info.ok || !info.result?.file_path) {
        return { ok: false, error: sanitizeForLogs(info.description || 'Nu am putut obține fișierul de pe Telegram.') };
      }
      const fileSize = typeof info.result.file_size === 'number' ? info.result.file_size : undefined;
      if (fileSize !== undefined && fileSize > maxBytes) {
        return {
          ok: false,
          fileSize,
          error: `Fișierul depășește limita de ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        };
      }
      const fileUrl = `https://api.telegram.org/file/bot${token}/${info.result.file_path}`;
      const res = await fetch(fileUrl, { signal: AbortSignal.timeout(25_000) });
      if (!res.ok) {
        return { ok: false, error: `Descărcare Telegram HTTP ${res.status}` };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) {
        return {
          ok: false,
          fileSize: buf.length,
          error: `Fișierul depășește limita de ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        };
      }
      return { ok: true, buffer: buf, filePath: info.result.file_path, fileSize: buf.length };
    } catch (err: any) {
      return { ok: false, error: sanitizeForLogs(err?.message || 'Eroare descărcare Telegram') };
    }
  }

  public async sendVoiceMessage(chatId: string, audioBuffer: Buffer, caption?: string): Promise<boolean> {
    const token = this.getToken();
    if (!token || !this.enabledByAdmin) return false;
    try {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('voice', new Blob([new Uint8Array(audioBuffer)], { type: 'audio/ogg' }), 'alexia_voice.ogg');
      if (caption) form.append('caption', caption.slice(0, 900));
      const res = await fetch(`https://api.telegram.org/bot${token}/sendVoice`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(15_000),
      });
      const json: any = await res.json().catch(() => null);
      return Boolean(res.ok && json?.ok);
    } catch {
      return false;
    }
  }

  public async sendPhotoMessage(chatId: string, imageBuffer: Buffer, caption?: string): Promise<boolean> {
    const token = this.getToken();
    if (!token || !this.enabledByAdmin) return false;
    try {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('photo', new Blob([new Uint8Array(imageBuffer)], { type: 'image/jpeg' }), 'alexia_image.jpg');
      if (caption) form.append('caption', caption.slice(0, 900));
      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(15_000),
      });
      const json: any = await res.json().catch(() => null);
      return Boolean(res.ok && json?.ok);
    } catch {
      return false;
    }
  }

  public async sendVideoMessage(chatId: string, videoBuffer: Buffer, caption?: string): Promise<boolean> {
    const token = this.getToken();
    if (!token || !this.enabledByAdmin) return false;
    try {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('video', new Blob([new Uint8Array(videoBuffer)], { type: 'video/mp4' }), 'alexia_video_compus.mp4');
      form.append('supports_streaming', 'true');
      if (caption) form.append('caption', caption.slice(0, 900));
      const res = await fetch(`https://api.telegram.org/bot${token}/sendVideo`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
      const json: any = await res.json().catch(() => null);
      return Boolean(res.ok && json?.ok);
    } catch {
      return false;
    }
  }

  public async sendTextMessage(
    chatId: string,
    text: string,
    replyMarkup?: Record<string, any>
  ): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const payload: Record<string, any> = {
      chat_id: chatId,
      text: text.slice(0, 3900),
    };
    if (replyMarkup) payload.reply_markup = replyMarkup;
    const res = await this.callTelegramApi('sendMessage', payload, 12_000);
    return res.ok;
  }

  public async sendOwnerAlert(
    alertKey: string,
    signature: string,
    text: string,
    cooldownMs: number = 30 * 60_000
  ): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;

    const prev = this.alertCooldowns.get(alertKey);
    const now = Date.now();
    if (this.alertCooldowns.size > 50) {
      const expireBefore = now - 24 * 60 * 60_000;
      for (const [k, v] of this.alertCooldowns.entries()) {
        if (v.sentAt < expireBefore) this.alertCooldowns.delete(k);
      }
    }
    if (prev && prev.signature === signature && now - prev.sentAt < cooldownMs) {
      return false;
    }

    const ok = await this.sendTextMessage(ownerInfo.chatId, text);
    if (ok) {
      this.alertCooldowns.set(alertKey, { signature, sentAt: now });
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(ownerInfo.chatId) || 'owner',
        senderName: 'Alertă Sistem',
        isOwner: true,
        direction: 'alert',
        action: 'alert',
        incomingText: alertKey,
        replyText: text,
      });
    }
    return ok;
  }

  /**
   * Persistent deduplicated incident alerts (serialized so overlapping watchdog runs never double-alert):
   * Sends an immediate alert ONCE when an incident transitions from inactive -> active.
   * DB persistence runs asynchronously in background so DB slowdowns never stall alerts.
   */
  public syncIncidentAlerts(
    incidents: Array<{ key: string; active: boolean; text: string }>
  ): Promise<{ sentKeys: string[]; clearedKeys: string[] }> {
    const task = this.incidentSyncChain.then(async () => {
      const sentKeys: string[] = [];
      const clearedKeys: string[] = [];
      let changed = false;

      const ownerInfo = this.getOwnerChatId();
      const canSend = Boolean(this.getToken() && this.enabledByAdmin && ownerInfo.chatId);

      for (const inc of incidents) {
        const wasActive = this.activeIncidents.has(inc.key);
        if (inc.active && !wasActive) {
          if (canSend && ownerInfo.chatId) {
            this.activeIncidents.add(inc.key);
            const ok = await this.sendTextMessage(ownerInfo.chatId, inc.text);
            if (ok) {
              sentKeys.push(inc.key);
              changed = true;
              this.addLog({
                timestamp: new Date().toISOString(),
                chatId: maskChatId(ownerInfo.chatId) || 'owner',
                senderName: 'Alertă Incident',
                isOwner: true,
                direction: 'alert',
                action: 'alert',
                incomingText: inc.key,
                replyText: inc.text,
              });
            } else {
              this.activeIncidents.delete(inc.key);
            }
          }
        } else if (!inc.active && wasActive) {
          this.activeIncidents.delete(inc.key);
          clearedKeys.push(inc.key);
          changed = true;
        }
      }

      if (changed) {
        void setSetting('telegram_active_incidents', JSON.stringify(Array.from(this.activeIncidents)))
          .then((ok) => {
            if (!ok) {
              console.warn('[TELEGRAM_DB] telegram_active_incidents nesincronizat în DB — păstrat local cu reîncercare.');
            }
          })
          .catch(() => {});
      }
      return { sentKeys, clearedKeys };
    });

    this.incidentSyncChain = task.catch(() => {});
    return task;
  }

  public async sendMorningBriefing(text: string): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;
    const ok = await this.sendTextMessage(ownerInfo.chatId, text);
    if (ok) {
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(ownerInfo.chatId) || 'owner',
        senderName: 'Raport Dimineață 07:00',
        isOwner: true,
        direction: 'alert',
        action: 'alert',
        incomingText: 'Morning Briefing 07:00',
        replyText: text,
      });
    }
    return ok;
  }

  public async sendCycleApprovalNotification(params: {
    cycleId: string;
    level: number;
    remyVerdict: 'APROB' | 'RESPING' | 'NEVERIFICAT';
    remyStatus?: 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT';
    remyProof?: {
      testsRun: string[];
      errorCode: string | null;
      verifiedAt: string;
    };
    remyExplanation: string;
    whatChanges?: string;
    why?: string;
    filesTouched?: string[];
    riskLevel?: 'low' | 'medium' | 'high';
    githubSummary?: string;
    diffSnippet: string;
    testsPassed: boolean;
    needsUserButtonApproval: boolean;
    healthScore: number;
  }): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;

    const cleanDiff = (params.diffSnippet || '').trim();
    const filesLabel = params.filesTouched && params.filesTouched.length > 0 ? params.filesTouched.join(', ') : 'niciun fișier pe disc';
    const remyStatus =
      params.remyStatus ||
      (params.remyVerdict === 'APROB' && params.testsPassed
        ? 'VERIFICAT'
        : params.remyVerdict === 'RESPING'
        ? 'PICAT'
        : 'NEVERIFICAT');
    const proofText = params.remyProof
      ? `Teste: ${params.remyProof.testsRun.join(', ') || 'niciunul'} · Cod: ${params.remyProof.errorCode || 'OK'} · Ora: ${params.remyProof.verifiedAt}`
      : `Ora: ${new Date().toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour12: false })}`;

    const lines = [
      `🤖 Propunere zilnică Alexia (Nivel ${params.level})`,
      `🩺 Sănătate reală: ${params.healthScore}/100`,
      `🧑‍⚖️ Verdict Remy (verificator intern Alexia, nu Muse real): ${remyStatus} (${params.remyVerdict})`,
      `🔍 Dovadă Remy: ${proofText}`,
      params.whatChanges ? `🔧 Ce schimbă: ${params.whatChanges.slice(0, 250)}` : '',
      params.why ? `🎯 De ce: ${params.why.slice(0, 220)}` : '',
      `📁 Fișiere: ${filesLabel} · Risc: ${(params.riskLevel || 'low').toUpperCase()}`,
      params.githubSummary ? `🐙 GitHub: ${params.githubSummary}` : '',
      `💬 Explicație Remy: ${params.remyExplanation.slice(0, 260)}`,
      cleanDiff ? `📄 Diff scurt:\n${cleanDiff.slice(0, 400)}` : '',
    ].filter(Boolean);

    const canApproveWithButtons =
      params.needsUserButtonApproval && remyStatus === 'VERIFICAT' && params.remyVerdict === 'APROB' && params.testsPassed;
    const replyMarkup = canApproveWithButtons
      ? {
          inline_keyboard: [
            [
              { text: '👍 Aprob', callback_data: `tg_approve:${params.cycleId}` },
              { text: '👎 Resping', callback_data: `tg_reject:${params.cycleId}` },
            ],
          ],
        }
      : undefined;

    if (canApproveWithButtons) {
      lines.push('\nApasă unul dintre butoanele de mai jos pentru a aproba sau respinge modificarea:');
    }

    const bodyText = lines.join('\n');
    const ok = await this.sendTextMessage(ownerInfo.chatId, bodyText, replyMarkup);
    if (ok) {
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(ownerInfo.chatId) || 'owner',
        senderName: 'Ciclu Autonom & Remy',
        isOwner: true,
        direction: 'alert',
        action: canApproveWithButtons ? 'approval' : 'alert',
        incomingText: `Ciclu ${params.cycleId} · Remy: ${remyStatus} (${params.remyVerdict})`,
        replyText: bodyText,
      });
    }
    return ok;
  }

  public async sendGithubCommitNotification(params: {
    repo: string;
    sha: string;
    shortSha: string;
    message: string;
    author: string;
    committedAt: string;
  }): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;

    const lines = [
      `🐙 Commit nou detectat pe GitHub`,
      `Repo: ${params.repo}`,
      `Commit: ${params.shortSha} (${params.author})`,
      `Mesaj: ${params.message.slice(0, 200)}`,
      `Data: ${params.committedAt}`,
      `\nAprobi descărcarea, verificarea cu teste și eventual rollback automat dacă pică?`,
    ];

    const replyMarkup = {
      inline_keyboard: [
        [
          { text: '👍 Aprobă actualizarea', callback_data: `tg_gh_apply:${params.sha}` },
          { text: '👎 Respinge', callback_data: `tg_gh_reject:${params.sha}` },
        ],
      ],
    };

    const bodyText = lines.join('\n');
    const ok = await this.sendTextMessage(ownerInfo.chatId, bodyText, replyMarkup);
    if (ok) {
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(ownerInfo.chatId) || 'owner',
        senderName: 'GitHub Commit Watcher',
        isOwner: true,
        direction: 'alert',
        action: 'approval',
        incomingText: `Commit nou GitHub ${params.shortSha}`,
        replyText: bodyText,
      });
    }
    return ok;
  }

  public async sendRollbackNotice(reason: string, newLevel: number): Promise<boolean> {
    if (!this.getToken() || !this.enabledByAdmin) return false;
    const ownerInfo = this.getOwnerChatId();
    if (!ownerInfo.chatId) return false;

    const text = `🔄 ROLLBACK EXECUTAT AUTOMAT/ADMIN\nMotiv: ${reason}\nNivel autonom curent: Nivelul ${newLevel}.`;
    const ok = await this.sendTextMessage(ownerInfo.chatId, text);
    if (ok) {
      this.addLog({
        timestamp: new Date().toISOString(),
        chatId: maskChatId(ownerInfo.chatId) || 'owner',
        senderName: 'Rollback Sistem',
        isOwner: true,
        direction: 'alert',
        action: 'rollback',
        incomingText: reason,
        replyText: text,
      });
    }
    return ok;
  }

  public shutdown(): void {
    this.isShuttingDown = true;
    this.stopPollingLoop();
    this.lastOwnerPhoto = null;
  }

  public isShuttingDownForTest(): boolean {
    return this.isShuttingDown;
  }

  public resetShutdownForTest(): void {
    this.isShuttingDown = false;
  }

  public getAlertCooldownSizeForTest(): number {
    return this.alertCooldowns.size;
  }
}

export const telegramManager = new TelegramManager();
