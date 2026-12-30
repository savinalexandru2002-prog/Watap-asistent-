import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';

export type UserWaStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface UserWhatsAppSnapshot {
  status: UserWaStatus;
  statusLabel: string;
  isConnected: boolean;
  isRegistered: boolean;
  qrCodeUrl: string | null;
  pairingCode: string | null;
  userPhone: string | null;
  userName: string | null;
  connectedAt: string | null;
  lastError: string | null;
  autoReplyEnabled: boolean;
  autoRepliesSent: number;
  checkedAtRo: string;
}

export type UserWaIncomingHandler = (params: {
  uid: string;
  text: string;
  senderJid: string;
}) => Promise<{ reply: string | null }>;

interface InternalUserWaSession {
  uid: string;
  safeUid: string;
  authDir: string;
  sock: WASocket | null;
  status: UserWaStatus;
  qrCodeUrl: string | null;
  pairingCode: string | null;
  userPhone: string | null;
  userName: string | null;
  connectedAt: string | null;
  lastError: string | null;
  autoReplyEnabled: boolean;
  autoRepliesSent: number;
  incomingHandler: UserWaIncomingHandler | null;
  lastTouchMs: number;
  instanceGen: number;
}

const MAX_USER_WA_SESSIONS = 10;
const sessions = new Map<string, InternalUserWaSession>();
let cachedBaseDir = path.join(process.cwd(), 'auth_info_users');

function formatRoNow(): string {
  try {
    return new Intl.DateTimeFormat('ro-RO', {
      timeZone: 'Europe/Bucharest',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(11, 19);
  }
}

export function sanitizeUserWaUid(rawUid: string): string {
  const clean = String(rawUid || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 96);
  if (clean.length < 3) {
    throw new Error('Identificator utilizator invalid pentru sesiunea WhatsApp.');
  }
  return clean;
}

export function resolveUserWaAuthDir(rawUid: string, ownerAuthDir?: string): { safeUid: string; authDir: string } {
  const safeUid = sanitizeUserWaUid(rawUid);
  const root = path.resolve(cachedBaseDir);
  const authDir = path.resolve(path.join(root, safeUid));
  if (!authDir.startsWith(root + path.sep)) {
    throw new Error('Cale nesigură detectată pentru sesiunea WhatsApp a utilizatorului.');
  }
  if (ownerAuthDir && path.resolve(ownerAuthDir) === authDir) {
    throw new Error('Sesiunea utilizatorului nu poate folosi directorul proprietarului.');
  }
  return { safeUid, authDir };
}

export function configureUserWhatsAppBaseDir(baseDir: string): void {
  cachedBaseDir = path.resolve(baseDir);
}

function getOrCreateSessionRecord(rawUid: string, ownerAuthDir?: string): InternalUserWaSession {
  const { safeUid, authDir } = resolveUserWaAuthDir(rawUid, ownerAuthDir);
  let rec = sessions.get(safeUid);
  if (!rec) {
    if (sessions.size >= MAX_USER_WA_SESSIONS) {
      let oldestKey: string | null = null;
      let oldestTs = Infinity;
      for (const [k, v] of sessions.entries()) {
        if (v.status !== 'connected' && v.lastTouchMs < oldestTs) {
          oldestTs = v.lastTouchMs;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        const victim = sessions.get(oldestKey);
        if (victim?.sock) {
          try {
            victim.sock.end(undefined);
          } catch {}
        }
        sessions.delete(oldestKey);
      }
    }
    let persistedAutoReply = true;
    try {
      const prefsPath = path.join(authDir, 'wa_prefs.json');
      if (fs.existsSync(prefsPath)) {
        const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
        if (typeof parsed?.autoReplyEnabled === 'boolean') {
          persistedAutoReply = parsed.autoReplyEnabled;
        }
      }
    } catch {}
    rec = {
      uid: rawUid,
      safeUid,
      authDir,
      sock: null,
      status: 'disconnected',
      qrCodeUrl: null,
      pairingCode: null,
      userPhone: null,
      userName: null,
      connectedAt: null,
      lastError: null,
      autoReplyEnabled: persistedAutoReply,
      autoRepliesSent: 0,
      incomingHandler: null,
      lastTouchMs: Date.now(),
      instanceGen: 0,
    };
    sessions.set(safeUid, rec);
  }
  rec.lastTouchMs = Date.now();
  return rec;
}

function buildSnapshot(rec: InternalUserWaSession): UserWhatsAppSnapshot {
  const isConnected = rec.status === 'connected';
  const isRegistered = isConnected || fs.existsSync(path.join(rec.authDir, 'creds.json'));
  const statusLabel = isConnected
    ? `Conectat (${rec.userPhone ? `+${rec.userPhone}` : 'activ'})`
    : rec.qrCodeUrl || rec.pairingCode
    ? 'Așteaptă QR / Cod asociere'
    : rec.status === 'connecting' || rec.status === 'reconnecting'
    ? 'Se conectează...'
    : isRegistered
    ? 'Sesiune salvată (Standby)'
    : 'Neasociat';

  return {
    status: rec.status,
    statusLabel,
    isConnected,
    isRegistered,
    qrCodeUrl: rec.qrCodeUrl,
    pairingCode: rec.pairingCode,
    userPhone: rec.userPhone,
    userName: rec.userName,
    connectedAt: rec.connectedAt,
    lastError: rec.lastError,
    autoReplyEnabled: rec.autoReplyEnabled,
    autoRepliesSent: rec.autoRepliesSent,
    checkedAtRo: formatRoNow(),
  };
}

export function setUserWhatsAppAutoReply(
  rawUid: string,
  enabled: boolean,
  ownerAuthDir?: string
): UserWhatsAppSnapshot {
  const rec = getOrCreateSessionRecord(rawUid, ownerAuthDir);
  rec.autoReplyEnabled = Boolean(enabled);
  try {
    fs.mkdirSync(rec.authDir, { recursive: true });
    fs.writeFileSync(
      path.join(rec.authDir, 'wa_prefs.json'),
      JSON.stringify({ autoReplyEnabled: rec.autoReplyEnabled, updatedAt: new Date().toISOString() }),
      'utf8'
    );
  } catch {}
  return buildSnapshot(rec);
}

export async function processUserWaIncomingMessageForTest(
  rawUid: string,
  text: string,
  senderJid: string,
  handler: UserWaIncomingHandler,
  ownerAuthDir?: string
): Promise<{ replied: boolean; reply: string | null }> {
  const rec = getOrCreateSessionRecord(rawUid, ownerAuthDir);
  if (!rec.autoReplyEnabled) return { replied: false, reply: null };
  if (!senderJid || senderJid.endsWith('@g.us') || senderJid === 'status@broadcast') {
    return { replied: false, reply: null };
  }
  const out = await handler({ uid: rawUid, text: String(text || '').trim(), senderJid });
  if (out.reply && out.reply.trim()) {
    rec.autoRepliesSent += 1;
    return { replied: true, reply: out.reply.trim() };
  }
  return { replied: false, reply: null };
}

export function getUserWhatsAppStatus(rawUid: string, ownerAuthDir?: string): UserWhatsAppSnapshot {
  const rec = getOrCreateSessionRecord(rawUid, ownerAuthDir);
  return buildSnapshot(rec);
}

export async function connectUserWhatsApp(
  rawUid: string,
  opts?: { pairingPhone?: string; ownerAuthDir?: string; onIncomingMessage?: UserWaIncomingHandler }
): Promise<UserWhatsAppSnapshot> {
  const rec = getOrCreateSessionRecord(rawUid, opts?.ownerAuthDir);
  if (opts?.onIncomingMessage) {
    rec.incomingHandler = opts.onIncomingMessage;
  }
  if (rec.status === 'connected' && rec.sock) {
    return buildSnapshot(rec);
  }
  if (rec.status === 'connecting' && rec.sock) {
    return buildSnapshot(rec);
  }

  fs.mkdirSync(rec.authDir, { recursive: true });
  const myGen = ++rec.instanceGen;
  rec.status = 'connecting';
  rec.lastError = null;
  rec.qrCodeUrl = null;
  rec.pairingCode = null;

  if (rec.sock) {
    try {
      rec.sock.end(undefined);
    } catch {}
    rec.sock = null;
  }

  const { state, saveCreds } = await useMultiFileAuthState(rec.authDir);
  let version: [number, number, number] | undefined;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch {}

  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Alexia Personal', 'Chrome', '128.0'],
  });
  rec.sock = sock;

  sock.ev.on('creds.update', () => {
    saveCreds().catch(() => {});
  });

  sock.ev.on('connection.update', async (update) => {
    if (rec.instanceGen !== myGen) return;
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      try {
        rec.qrCodeUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 5 });
      } catch {}
    }
    if (connection === 'open') {
      rec.status = 'connected';
      rec.qrCodeUrl = null;
      rec.pairingCode = null;
      rec.lastError = null;
      rec.connectedAt = new Date().toISOString();
      const jid = sock.user?.id || '';
      rec.userPhone = jid.split(':')[0].split('@')[0] || null;
      rec.userName = sock.user?.name || 'Cont personal';
    } else if (connection === 'close') {
      rec.sock = null;
      const code = (lastDisconnect?.error as any)?.output?.statusCode;
      if (code === DisconnectReason.loggedOut || code === 401) {
        rec.status = 'disconnected';
        rec.qrCodeUrl = null;
        rec.pairingCode = null;
        rec.userPhone = null;
        rec.lastError = 'Sesiune deconectată (401). Generează un QR nou.';
      } else if (code === DisconnectReason.restartRequired || code === 515) {
        rec.status = 'reconnecting';
        setTimeout(() => {
          if (rec.instanceGen === myGen) {
            void connectUserWhatsApp(rawUid, { ownerAuthDir: opts?.ownerAuthDir }).catch(() => {});
          }
        }, 800);
      } else {
        rec.status = 'disconnected';
        rec.lastError = `Conexiune închisă (${code || 'eroare rețea'}).`;
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (rec.instanceGen !== myGen || type !== 'notify' || !rec.autoReplyEnabled || !rec.incomingHandler) return;
    for (const msg of messages || []) {
      try {
        if (!msg || msg.key?.fromMe) continue;
        const jid = String(msg.key?.remoteJid || '');
        if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') continue;
        const text =
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          '';
        if (!text || !text.trim()) continue;
        const res = await rec.incomingHandler({ uid: rawUid, text: text.trim().slice(0, 1200), senderJid: jid });
        if (res?.reply && res.reply.trim() && rec.instanceGen === myGen && rec.sock === sock) {
          await sock.sendMessage(jid, { text: res.reply.trim().slice(0, 1500) });
          rec.autoRepliesSent += 1;
        }
      } catch {}
    }
  });

  const cleanPhone = String(opts?.pairingPhone || '').replace(/\D+/g, '');
  if (cleanPhone.length >= 8 && !state.creds?.registered) {
    try {
      const code = await sock.requestPairingCode(cleanPhone);
      rec.pairingCode = code;
    } catch (err: any) {
      rec.lastError = err?.message ? 'Cod pairing indisponibil momentan; încearcă QR.' : 'Eroare pairing.';
    }
  }

  // Give Baileys a brief window to emit the initial QR without hanging the HTTP request
  const startWait = Date.now();
  while (Date.now() - startWait < 2500 && !rec.qrCodeUrl && !rec.pairingCode && rec.status === 'connecting') {
    await new Promise((r) => setTimeout(r, 150));
  }

  return buildSnapshot(rec);
}

export async function disconnectUserWhatsApp(rawUid: string, ownerAuthDir?: string): Promise<UserWhatsAppSnapshot> {
  const rec = getOrCreateSessionRecord(rawUid, ownerAuthDir);
  rec.instanceGen += 1;
  if (rec.sock) {
    try {
      await rec.sock.logout().catch(() => {});
    } catch {}
    try {
      rec.sock.end(undefined);
    } catch {}
    rec.sock = null;
  }
  rec.status = 'disconnected';
  rec.qrCodeUrl = null;
  rec.pairingCode = null;
  rec.userPhone = null;
  rec.userName = null;
  rec.connectedAt = null;
  rec.lastError = null;
  return buildSnapshot(rec);
}

export async function deleteUserWhatsAppSession(
  rawUid: string,
  ownerAuthDir?: string
): Promise<{ ok: boolean; authDirRemoved: boolean }> {
  const { safeUid, authDir } = resolveUserWaAuthDir(rawUid, ownerAuthDir);
  const existing = sessions.get(safeUid);
  if (existing) {
    existing.instanceGen += 1;
    if (existing.sock) {
      try {
        await existing.sock.logout().catch(() => {});
      } catch {}
      try {
        existing.sock.end(undefined);
      } catch {}
      existing.sock = null;
    }
    sessions.delete(safeUid);
  }
  let authDirRemoved = false;
  try {
    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
      authDirRemoved = true;
    }
  } catch {
    authDirRemoved = false;
  }
  return { ok: true, authDirRemoved };
}

export function getActiveUserWaSessionCount(): number {
  return sessions.size;
}

export function resetUserWhatsAppSessionsForTest(): void {
  for (const rec of sessions.values()) {
    rec.instanceGen += 1;
    if (rec.sock) {
      try {
        rec.sock.end(undefined);
      } catch {}
    }
  }
  sessions.clear();
}
