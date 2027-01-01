import { spawn, execFile, ChildProcess } from 'child_process';
import https from 'https';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { getSetting, setSetting } from '../db/settings.ts';

const ROOT_DIR = process.cwd();
const BIN_DIR = path.resolve(ROOT_DIR, 'bin');
const ZROK_BIN_PATH = path.resolve(BIN_DIR, 'zrok2');
const ZROK_HOME_DIR = path.resolve(ROOT_DIR, '.zrok_data');
const ZROK_ENV_DESC = 'WhatsOmni-AI-Cloud';
const ZROK_DOWNLOAD_URL =
  'https://github.com/openziti/zrok/releases/download/v2.0.10/zrok_2.0.10_linux_amd64.tar.gz';
const CLOUDFLARED_BIN_PATH = path.resolve(BIN_DIR, 'cloudflared');
const CLOUDFLARED_DOWNLOAD_URL =
  'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';

export interface ZrokSettings {
  token: string;
  customName: string;
  autoStart: boolean;
  basicAuth: string;
  lastPublicUrl: string;
  lastZrokUrl?: string;
  lastCloudflareUrl?: string;
  authPauseUntilMs?: number;
  lastFailedAuthTokenHash?: string;
}

export type ZrokTunnelState = 'activ' | 'oprit_de_proprietar' | 'eroare' | 'oprit';

export interface ZrokStatusSnapshot {
  binaryInstalled: boolean;
  version: string | null;
  isEnabled: boolean;
  isRunning: boolean;
  publicUrl: string | null;
  zrokUrl: string | null;
  cloudflareUrl: string | null;
  tunnelProvider: 'zrok' | 'cloudflare' | null;
  tunnelState?: ZrokTunnelState;
  statusLabel?: string;
  stoppedByOwner?: boolean;
  stoppedAtRo?: string | null;
  authPaused?: boolean;
  fallbackNotice: string | null;
  customName: string;
  autoStart: boolean;
  hasToken: boolean;
  maskedToken: string | null;
  hasBasicAuth: boolean;
  error: string | null;
  errorCode?: string | null;
  errorAt: string | null;
  errorAtRo?: string | null;
  authPauseUntilMs?: number;
  logs: string[];
}

interface LocalZrokEnv {
  zrokToken: string;
  envZId: string;
  apiEndpoint?: string;
  filePath: string;
}

interface OverviewShare {
  shareToken: string;
  shareMode?: string;
  backendProxyEndpoint?: string;
  frontendEndpoints: string[];
}

interface OverviewEnvironment {
  envZId: string;
  description: string;
  shares: OverviewShare[];
}

interface OverviewData {
  environments: OverviewEnvironment[];
  reservedPublicNames: string[];
}

let zrokProcess: ChildProcess | null = null;
let cloudflaredProcess: ChildProcess | null = null;
let zrokRunning = false;
let zrokPublicUrl: string | null = null;
let activeTunnelProvider: 'zrok' | 'cloudflare' | null = null;
let zrokFallbackNotice: string | null = null;
let zrokLastError: string | null = null;
let zrokLastErrorAt: string | null = null;
let zrokLogs: string[] = [];
let zrokVersionCache: string | null = null;
let zrokSettingsCache: ZrokSettings = {
  token: process.env.ZROK_TOKEN || '',
  customName: process.env.ZROK_CUSTOM_NAME || '',
  autoStart: process.env.ZROK_AUTO_START === 'true',
  basicAuth: '',
  lastPublicUrl: '',
};
let settingsLoaded = false;
let hooksRegistered = false;
let syncInFlight: Promise<void> | null = null;
let startInFlight: Promise<ZrokStatusSnapshot> | null = null;
let zrokBackoffAttempts = 0;
let zrokRetryAfterMs = 0;
let authPauseStateVersion = 0;
let settingsPersistChain: Promise<void> = Promise.resolve();
const ZROK_AUTH_PAUSE_MS = 6 * 60 * 60 * 1000;
let deadTunnelAlertHandler: ((info: { code: number | null; signal: string | null; reason: string }) => void | boolean | Promise<void | boolean>) | null = null;
let deadTunnelAlertSentForIncident = false;
let pendingDeadTunnelAlertInfo: { code: number | null; signal: string | null; reason: string } | null = null;
let manualTunnelStop = false;
let manualStoppedAtRo: string | null = null;
let zrokLastErrorCode: string | null = null;
let zrokLastErrorAtRo: string | null = null;
let lastFailedAuthToken: string | null = null;

function formatZrokRoTimeHms(date: Date = new Date()): string {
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

function extractTunnelErrorCode(msg: string | null): string | null {
  if (!msg) return null;
  const m = msg.match(/\bHTTP\s*(401|403|404|429|500|502|503|504)\b|\b(401|403|404|429|502|503|504)\b/i);
  if (m) return `HTTP ${m[1] || m[2]}`;
  return 'EROARE_TUNEL';
}

export function setZrokDeadTunnelAlertHandler(
  handler: ((info: { code: number | null; signal: string | null; reason: string }) => void | boolean | Promise<void | boolean>) | null
): void {
  deadTunnelAlertHandler = handler;
}

export async function emitDeadTunnelAlertOnce(info: {
  code: number | null;
  signal: string | null;
  reason: string;
}): Promise<boolean> {
  if (manualTunnelStop) return false;
  if (deadTunnelAlertSentForIncident) return false;
  if (!deadTunnelAlertHandler) {
    pendingDeadTunnelAlertInfo = { ...info };
    return false;
  }
  deadTunnelAlertSentForIncident = true;
  try {
    const res = await deadTunnelAlertHandler(info);
    if ((res as any) === false) {
      deadTunnelAlertSentForIncident = false;
      pendingDeadTunnelAlertInfo = { ...info };
      return false;
    }
    pendingDeadTunnelAlertInfo = null;
    return true;
  } catch {
    deadTunnelAlertSentForIncident = false;
    pendingDeadTunnelAlertInfo = { ...info };
    return false;
  }
}

export async function flushPendingDeadTunnelAlert(): Promise<boolean> {
  if (manualTunnelStop || !pendingDeadTunnelAlertInfo || deadTunnelAlertSentForIncident) return false;
  const info = pendingDeadTunnelAlertInfo;
  return await emitDeadTunnelAlertOnce(info);
}

export function resetZrokDeadTunnelIncidentForTest(): void {
  deadTunnelAlertSentForIncident = false;
  pendingDeadTunnelAlertInfo = null;
  manualTunnelStop = false;
  manualStoppedAtRo = null;
}

function setZrokLastError(msg: string | null, explicitCode?: string | null): void {
  if (!msg) {
    zrokLastError = null;
    zrokLastErrorAt = null;
    zrokLastErrorAtRo = null;
    zrokLastErrorCode = null;
    return;
  }
  const now = new Date();
  const roTime = formatZrokRoTimeHms(now);
  zrokLastErrorAt = now.toISOString();
  zrokLastErrorAtRo = roTime;
  zrokLastErrorCode = explicitCode || extractTunnelErrorCode(msg);
  zrokLastError = /\d{2}:\d{2}:\d{2}/.test(msg) ? msg : `${msg} (ora României ${roTime})`;
}

export function isZrokUnauthorizedError(raw: string): boolean {
  const s = String(raw || '');
  return /\b401\b|unauthorized|neautorizat|check the account token|retrying will not change the answer|invalid.*token/i.test(s);
}

function buildZrokAuthPausedMessage(roTime: string = formatZrokRoTimeHms()): string {
  return `Tokenul Zrok a fost respins de controller (HTTP 401 neautorizat, ora României ${roTime}). Reînnoiește tokenul în panoul Zrok sau în Secrets; auto-start a fost pus pe pauză.`;
}

export function getEnvZrokToken(): string {
  return String(process.env.ZROK_TOKEN || process.env.ZROK_ENABLE_TOKEN || '').trim();
}

function hashTokenFingerprint(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return crypto.createHash('sha256').update(`zrok-tok:${clean}`).digest('hex').slice(0, 32);
}

export function markZrokAuthPause(failedToken?: string): string {
  const roTime = formatZrokRoTimeHms();
  const msg = buildZrokAuthPausedMessage(roTime);
  authPauseStateVersion += 1;
  zrokBackoffAttempts = 3;
  zrokRetryAfterMs = Date.now() + ZROK_AUTH_PAUSE_MS;
  zrokSettingsCache.authPauseUntilMs = zrokRetryAfterMs;
  const candidateFailed = (failedToken && failedToken.trim()) || (zrokSettingsCache.token && zrokSettingsCache.token.trim()) || getEnvZrokToken();
  if (candidateFailed) {
    lastFailedAuthToken = candidateFailed;
    zrokSettingsCache.lastFailedAuthTokenHash = hashTokenFingerprint(candidateFailed);
  }
  setZrokLastError(msg, 'HTTP 401');
  saveZrokSettings({
    authPauseUntilMs: zrokRetryAfterMs,
    lastFailedAuthTokenHash: zrokSettingsCache.lastFailedAuthTokenHash || '',
  }).catch(() => {});
  return msg;
}

export async function clearZrokAuthPauseAsync(): Promise<void> {
  authPauseStateVersion += 1;
  zrokBackoffAttempts = 0;
  zrokRetryAfterMs = 0;
  lastFailedAuthToken = null;
  zrokSettingsCache.authPauseUntilMs = 0;
  zrokSettingsCache.lastFailedAuthTokenHash = '';
  setZrokLastError(null);
  await saveZrokSettings({ authPauseUntilMs: 0, lastFailedAuthTokenHash: '' });
}

export function resolveEffectiveZrokToken(settingsToken?: string | null): { token: string; envTokenChanged: boolean } {
  const dbToken = String(settingsToken || '').trim();
  const envToken = getEnvZrokToken();
  if (envToken && dbToken && envToken !== dbToken) {
    // Owner updated ZROK_TOKEN/ZROK_ENABLE_TOKEN in Secrets; prefer the fresh env secret over stale saved token
    return { token: envToken, envTokenChanged: true };
  }
  if (envToken && lastFailedAuthToken && envToken !== lastFailedAuthToken) {
    return { token: envToken, envTokenChanged: true };
  }
  const storedFailedHash = String(zrokSettingsCache.lastFailedAuthTokenHash || '').trim();
  if (envToken && storedFailedHash && hashTokenFingerprint(envToken) !== storedFailedHash) {
    return { token: envToken, envTokenChanged: true };
  }
  return { token: dbToken || envToken, envTokenChanged: false };
}

export function clearZrokAuthPause(): void {
  void clearZrokAuthPauseAsync().catch(() => {});
}

export function getZrokLogs(): string[] {
  return [...zrokLogs];
}

export function clearZrokLogsForTest(): void {
  zrokLogs = [];
}

export function getZrokBackoffStateForTest(): { attempts: number; retryAfterMs: number; error: string | null; errorAt: string | null; errorAtRo: string | null } {
  return { attempts: zrokBackoffAttempts, retryAfterMs: zrokRetryAfterMs, error: zrokLastError, errorAt: zrokLastErrorAt, errorAtRo: zrokLastErrorAtRo };
}

export function sanitizeZrokLogLine(raw: string, extraSecrets: string[] = []): string {
  let clean = String(raw || '').replace(/\x1b\[[0-9;]*m/g, '').trim();
  if (!clean) return '';

  // Scrub URL user:pass@ credentials and sensitive query parameters BEFORE preserving clean public tunnel hosts
  clean = clean
    .replace(/(https?:\/\/)([^\s/@:]+):([^\s/@]+)@/gi, '$1[ASCUNS]:[ASCUNS]@')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|password|sig|signature)=)([^&\s"'<>]+)/gi, '$1[ASCUNS]');

  // Preserve clean origin-only public tunnel URLs without paths/query/secrets (keeps existing audit & health logs readable)
  const preservedUrls: string[] = [];
  clean = clean.replace(/https:\/\/[a-zA-Z0-9._-]+(?:\.shares?\.zrok\.io|\.trycloudflare\.com)(?:\/[a-zA-Z0-9_.-]*(?:\?token=\[ASCUNS\])?)?/gi, (match) => {
    const idx = preservedUrls.push(match) - 1;
    return `__ZROK_SAFE_URL_${idx}__`;
  });

  const basicParts = (zrokSettingsCache.basicAuth || '').split(':').filter((p) => p.trim().length >= 3);
  const secrets = [
    zrokSettingsCache.token,
    zrokSettingsCache.basicAuth,
    ...basicParts,
    process.env.ZROK_TOKEN,
    process.env.ZROK_ENABLE_TOKEN,
    process.env.CLOUDFLARE_TUNNEL_TOKEN,
    ...extraSecrets,
  ]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 4);

  for (const secret of secrets) {
    clean = clean.split(secret).join('[ASCUNS]');
  }

  // Mask custom tunnel name mentions (Numele "...", Subdomeniul "...", -n public:...)
  const customName = (zrokSettingsCache.customName || '').trim();
  if (customName && customName.length >= 3) {
    clean = clean.split(`public:${customName}`).join('public:[ASCUNS]');
    clean = clean.split(`"${customName}"`).join('"[ASCUNS]"');
  }

  clean = clean
    .replace(/\b(zrok2?\s+enable)\s+(?!--|-d\b)(\S+)/gi, '$1 [ASCUNS]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[ASCUNS]')
    .replace(/(Basic\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[ASCUNS]')
    .replace(/(basic-auth(?:\s*[:=]\s*|\s+))(\S+)/gi, '$1[ASCUNS]')
    .replace(/(\b-n\s+public:)(\S+)/gi, '$1[ASCUNS]')
    .replace(/((?:--token|-t|--account-token|\?token=|&token=|token:)\s*=?\s*)(\S+)/gi, '$1[ASCUNS]')
    .replace(/((?:zrok_?token|cloudflare_?tunnel_?token|account_?token|parol[aă]|password|pass)\s*[:=]\s*["']?)([^\s"',;]+)/gi, '$1[ASCUNS]')
    // Mask remaining private/external full URLs with paths/queries that are not preserved public tunnel roots
    .replace(/https?:\/\/(?!127\.0\.0\.1|localhost|__ZROK_SAFE_URL_)[^\s"'<>]+/gi, '[URL_MASCAT]');

  preservedUrls.forEach((url, idx) => {
    clean = clean.replace(`__ZROK_SAFE_URL_${idx}__`, url);
  });

  return clean;
}

export async function handleZrokAuthFailureOrFallback(
  port: number,
  deps?: {
    isCfConfigured?: () => boolean;
    startCfFallback?: (p: number, reason: string) => Promise<ZrokStatusSnapshot>;
  }
): Promise<ZrokStatusSnapshot> {
  const pausedMsg = markZrokAuthPause();
  pushZrokLog(pausedMsg);
  const cfConfigured = deps?.isCfConfigured ? deps.isCfConfigured() : isCloudflareFallbackConfigured();
  if (!cfConfigured) {
    throw new Error(pausedMsg);
  }
  pushZrokLog('Token Zrok neautorizat (401) — se comută pe tunelul Cloudflare configurat...');
  try {
    const startCf = deps?.startCfFallback || startCloudflareFallbackTunnel;
    return await startCf(
      port,
      'Token Zrok neautorizat (401). Comutat pe tunelul de rezervă Cloudflare configurat.'
    );
  } catch (cfErr: any) {
    const fallbackErr = sanitizeTunnelError(`${pausedMsg} Failover Cloudflare eșuat: ${cfErr?.message || cfErr}`);
    setZrokLastError(fallbackErr);
    throw new Error(fallbackErr);
  }
}

function getZrokBasicAuthHeader(basicAuth?: string): Record<string, string> {
  const val = (basicAuth || '').trim();
  const colonIdx = val.indexOf(':');
  if (colonIdx > 0 && colonIdx < val.length - 1) {
    return { Authorization: `Basic ${Buffer.from(val, 'utf8').toString('base64')}` };
  }
  return {};
}

export function validateZrokBasicAuthFormat(raw: string): { valid: boolean; normalized: string; error?: string } {
  const val = String(raw || '').trim();
  if (!val) {
    return { valid: true, normalized: '' };
  }
  if (/\s/.test(val)) {
    return { valid: false, normalized: val, error: 'Basic Auth invalid: nu poate conține spații. Folosește formatul user:parola.' };
  }
  const colonIdx = val.indexOf(':');
  if (colonIdx <= 0 || colonIdx >= val.length - 1) {
    return { valid: false, normalized: val, error: 'Basic Auth invalid: folosește exact formatul user:parola (ex: admin:Parola123).' };
  }
  return { valid: true, normalized: val };
}

export function hasConfiguredZrokBasicAuth(expectedBasicAuth?: string): boolean {
  const val = (expectedBasicAuth ?? zrokSettingsCache.basicAuth ?? '').trim();
  return validateZrokBasicAuthFormat(val).valid && val.length > 0;
}

export function setZrokBasicAuthCacheForTest(basicAuth: string): void {
  zrokSettingsCache.basicAuth = String(basicAuth || '').trim();
}

export function isTunnelProxiedRequest(
  headers: Record<string, string | string[] | undefined>,
  options?: { forceCheck?: boolean }
): boolean {
  if (options?.forceCheck) return true;
  const host = String(headers['host'] || '').toLowerCase().split(':')[0].trim();
  const fwdHost = String(headers['x-forwarded-host'] || '').toLowerCase().split(',')[0].split(':')[0].trim();
  const zrokShareHeader = String(headers['x-zrok-share'] || headers['zrok-share'] || '').trim();
  if (zrokShareHeader) return true;
  return (
    /(?:^|\.)zrok\.io$/i.test(host) ||
    /(?:^|\.)zrok\.io$/i.test(fwdHost) ||
    /(?:^|\.)trycloudflare\.com$/i.test(host) ||
    /(?:^|\.)trycloudflare\.com$/i.test(fwdHost)
  );
}

export function verifyZrokBasicAuthHeader(
  authHeader: string | string[] | undefined,
  expectedBasicAuth?: string
): { configured: boolean; authorized: boolean } {
  const expected = (expectedBasicAuth ?? zrokSettingsCache.basicAuth ?? '').trim();
  const colonIdx = expected.indexOf(':');
  if (colonIdx <= 0 || colonIdx >= expected.length - 1) {
    return { configured: false, authorized: true };
  }
  const rawAuth = Array.isArray(authHeader) ? String(authHeader[0] || '') : String(authHeader || '');
  const match = rawAuth.match(/^Basic\s+([A-Za-z0-9+/=]+)$/i);
  if (!match?.[1]) {
    return { configured: true, authorized: false };
  }
  let decoded = '';
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8');
  } catch {
    return { configured: true, authorized: false };
  }
  const a = Buffer.from(decoded, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return { configured: true, authorized: false };
  }
  return { configured: true, authorized: crypto.timingSafeEqual(a, b) };
}

export function sanitizeTunnelError(raw: string): string {
  let clean = String(raw || '').trim();
  if (!clean) return 'Eroare necunoscută tunel.';
  const activeTok = (zrokSettingsCache.token || process.env.ZROK_TOKEN || '').trim();
  const cfTok = (process.env.CLOUDFLARE_TUNNEL_TOKEN || '').trim();
  const basicParts = (zrokSettingsCache.basicAuth || '').split(':').filter((p) => p.trim().length >= 4);
  const customName = (zrokSettingsCache.customName || '').trim();
  for (const secret of [activeTok, cfTok, zrokSettingsCache.basicAuth, ...basicParts, ZROK_BIN_PATH, CLOUDFLARED_BIN_PATH]) {
    if (secret && secret.length >= 4) {
      clean = clean.split(secret).join('[ASCUNS]');
    }
  }
  if (customName && customName.length >= 3) {
    clean = clean.split(`"${customName}"`).join('"[ASCUNS]"').split(`public:${customName}`).join('public:[ASCUNS]');
  }
  clean = clean
    .replace(/(zrok2?\s+(?:enable|share|delete|overview)[^\n]*)/gi, '[comanda_zrok_ascunsa]')
    .replace(/(Bearer\s+[A-Za-z0-9._-]+)/gi, 'Bearer [ASCUNS]')
    .replace(/(Basic\s+[A-Za-z0-9._+/=-]+)/gi, 'Basic [ASCUNS]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL_MASCAT]')
    .replace(/\b[a-zA-Z0-9]{18,}\b/g, (tok) => (/^trycloudflare|localhost|shares$/i.test(tok) ? tok : '[ID_ASCUNS]'));
  return clean.slice(0, 160);
}

export function isCloudflareFallbackConfigured(): boolean {
  return (
    process.env.CLOUDFLARE_FALLBACK === 'true' ||
    Boolean(process.env.CLOUDFLARE_TUNNEL_TOKEN && process.env.CLOUDFLARE_TUNNEL_TOKEN.trim()) ||
    fs.existsSync(CLOUDFLARED_BIN_PATH)
  );
}

export function canWatchdogAutoStartZrok(): boolean {
  if (manualTunnelStop) return false;
  if (zrokRunning || zrokProcess || cloudflaredProcess || startInFlight) return false;
  const pausedUntil = Math.max(zrokRetryAfterMs, Number(zrokSettingsCache.authPauseUntilMs || 0));
  return Date.now() >= pausedUntil;
}

async function fetchPublicTunnelHealth(
  normalizedUrl: string,
  extraHeaders: Record<string, string> = {}
): Promise<{ ok: boolean; status: number; body: any }> {
  try {
    const res = await fetch(`${normalizedUrl}/api/health`, {
      headers: extraHeaders,
      signal: AbortSignal.timeout(6000),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body?.ok === true, status: res.status, body };
  } catch (directErr) {
    // Container metadata DNS (169.254.169.254) can cache negative NXDOMAIN on brand-new *.trycloudflare.com hosts;
    // fall back to Cloudflare DoH A-record lookup while keeping full TLS SNI verification.
    const parsed = new URL(normalizedUrl);
    const hostname = parsed.hostname;
    const dohRes = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
      { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) }
    );
    if (!dohRes.ok) throw directErr;
    const dohJson: any = await dohRes.json();
    const aRecord = Array.isArray(dohJson?.Answer)
      ? dohJson.Answer.find((a: any) => a?.type === 1 && typeof a?.data === 'string')?.data
      : null;
    if (!aRecord) throw directErr;

    return await new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: aRecord,
          port: 443,
          servername: hostname,
          path: '/api/health',
          method: 'GET',
          headers: {
            Host: hostname,
            ...extraHeaders,
          },
          timeout: 7000,
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk.toString();
          });
          res.on('end', () => {
            let body: any = {};
            try {
              body = JSON.parse(raw);
            } catch {}
            const status = res.statusCode || 0;
            resolve({ ok: status >= 200 && status < 300 && body?.ok === true, status, body });
          });
        }
      );
      req.on('timeout', () => {
        req.destroy(new Error('TLS health check timeout'));
      });
      req.on('error', reject);
      req.end();
    });
  }
}

export async function pingZrokPublicHealth(): Promise<boolean> {
  if (!zrokRunning || !zrokPublicUrl) return false;
  const settings = await loadZrokSettings();
  const normalizedUrl = normalizeZrokUrl(zrokPublicUrl);
  try {
    const res = await fetchPublicTunnelHealth(
      normalizedUrl,
      activeTunnelProvider === 'zrok' ? getZrokBasicAuthHeader(settings.basicAuth) : {}
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureCloudflaredBinary(): Promise<void> {
  if (fs.existsSync(CLOUDFLARED_BIN_PATH)) return;
  if (!fs.existsSync(BIN_DIR)) {
    fs.mkdirSync(BIN_DIR, { recursive: true });
  }
  pushZrokLog('Se instalează motorul de rezervă Cloudflare Tunnel (cloudflared)...');
  const res = await fetch(CLOUDFLARED_DOWNLOAD_URL, { redirect: 'follow', signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    throw new Error(`Descărcarea cloudflared a eșuat: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(CLOUDFLARED_BIN_PATH, buf);
  fs.chmodSync(CLOUDFLARED_BIN_PATH, 0o755);
  pushZrokLog('Motorul de rezervă Cloudflare Tunnel a fost instalat.');
}

async function startCloudflareFallbackTunnel(port: number, reason: string): Promise<ZrokStatusSnapshot> {
  await stopTunnelProcessOnly();
  await ensureCloudflaredBinary();
  registerZrokShutdownHooks();

  pushZrokLog('Se pornește tunelul HTTPS de rezervă (Cloudflare Quick Tunnel, fără limită 429)...');

  return new Promise((resolve, reject) => {
    let settled = false;
    const proc = spawn(
      CLOUDFLARED_BIN_PATH,
      ['tunnel', '--url', `http://127.0.0.1:${port}`, '--protocol', 'http2', '--no-autoupdate'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    cloudflaredProcess = proc;
    zrokRunning = true;
    activeTunnelProvider = 'cloudflare';
    zrokPublicUrl = null;
    setZrokLastError(null);
    const hasBasicAuth = Boolean((zrokSettingsCache.basicAuth || '').trim());
    zrokFallbackNotice = hasBasicAuth
      ? `${reason} Atenție: parola Basic Auth Zrok NU este activă pe tunelul Cloudflare Quick Tunnel.`
      : reason;
    if (hasBasicAuth) {
      pushZrokLog('Atenție: parola Basic Auth Zrok NU protejează URL-ul temporar Cloudflare.');
    }

    const clearTimer = () => clearTimeout(startupTimer);

    const handleChunk = (data: Buffer) => {
      const text = data.toString();
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        const clean = line.trim();
        if (!clean) continue;
        const match = clean.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/i);
        if (match?.[0] && !settled) {
          const cfUrl = match[0].replace(/\/+$/, '');
          settled = true;
          clearTimer();
          zrokPublicUrl = cfUrl;
          zrokRunning = true;
          activeTunnelProvider = 'cloudflare';
          setZrokLastError(null);
          pushZrokLog('[FAILOVER_LIVE] Tunelul de rezervă Cloudflare este LIVE 24/7 ([ADRESA_ASCUNSA]).');
          saveZrokSettings({ lastPublicUrl: cfUrl })
            .catch(() => {})
            .finally(async () => {
              // Give Cloudflare edge DNS ~2s to propagate before returning LIVE
              await new Promise((r) => setTimeout(r, 2000));
              resolve(await buildStatusSnapshot());
            });
          return;
        }
        if (/ERR|failed|registered tunnel connection/i.test(clean)) {
          pushZrokLog(`[CF] ${clean.slice(0, 180)}`);
        }
      }
    };

    proc.stdout?.on('data', handleChunk);
    proc.stderr?.on('data', handleChunk);

    proc.on('error', (err) => {
      if (cloudflaredProcess === proc) {
        cloudflaredProcess = null;
        zrokRunning = false;
        zrokPublicUrl = null;
        activeTunnelProvider = null;
      }
      if (!settled) {
        settled = true;
        clearTimer();
        reject(err);
      }
    });

    proc.on('exit', (code, signal) => {
      if (cloudflaredProcess === proc) {
        cloudflaredProcess = null;
        zrokRunning = false;
        zrokPublicUrl = null;
        activeTunnelProvider = null;
      }
      pushZrokLog(`Tunelul Cloudflare oprit (cod=${code ?? 'null'}, signal=${signal ?? 'none'}).`);
      if (!settled) {
        settled = true;
        clearTimer();
        reject(new Error(`Cloudflare Tunnel s-a oprit neașteptat (cod ${code ?? 'unknown'}).`));
      }
    });

    const startupTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          proc.kill('SIGTERM');
        } catch {}
        reject(new Error('Timeout la pornirea tunelului de rezervă Cloudflare (20s).'));
      }
    }, 20000);
  });
}

export function pushZrokLog(line: string, extraSecrets: string[] = []) {
  const clean = sanitizeZrokLogLine(line, extraSecrets);
  if (!clean) return;
  const ts = new Date().toLocaleTimeString('ro-RO', { hour12: false });
  zrokLogs.push(`[${ts}] ${clean}`);
  if (zrokLogs.length > 80) {
    zrokLogs = zrokLogs.slice(-80);
  }
}

export function maskZrokUrlsInLog(line: string): string {
  return String(line || '')
    .replace(/https?:\/\/[a-zA-Z0-9._-]+(?:\.shares?\.zrok\.io|\.trycloudflare\.com)(?:\/[^\s"'<>]*)?/gi, '[ADRESA_ASCUNSA]')
    .replace(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/[^\s"'<>]*)?/gi, '[LOCALHOST]');
}

export function getMaskedZrokJournalForDisplay(): string[] {
  return zrokLogs.map((l) => maskZrokUrlsInLog(l));
}

function getZrokEnv(): NodeJS.ProcessEnv {
  if (!fs.existsSync(ZROK_HOME_DIR)) {
    fs.mkdirSync(ZROK_HOME_DIR, { recursive: true });
  }
  return {
    ...process.env,
    HOME: ZROK_HOME_DIR,
  };
}

function readLocalZrokEnv(): LocalZrokEnv | null {
  const candidates = [
    path.join(ZROK_HOME_DIR, '.zrok2', 'environment.json'),
    path.join(ZROK_HOME_DIR, '.zrok', 'environment.json'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const zrokToken = String(parsed?.zrok_token || parsed?.zrokToken || '').trim();
      const envZId = String(parsed?.ziti_identity || parsed?.env_zid || parsed?.envZId || '').trim();
      if (zrokToken || envZId) {
        return {
          zrokToken,
          envZId,
          apiEndpoint: parsed?.api_endpoint ? String(parsed.api_endpoint) : undefined,
          filePath,
        };
      }
    } catch {}
  }
  return null;
}

function wipeLocalZrokEnv() {
  const dirs = [
    path.join(ZROK_HOME_DIR, '.zrok2'),
    path.join(ZROK_HOME_DIR, '.zrok'),
  ];
  for (const dir of dirs) {
    if (fs.existsSync(dir)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
}

async function killOrphanedZrokShareProcesses(): Promise<void> {
  if (zrokProcess && !zrokProcess.killed) return;
  await new Promise<void>((resolve) => {
    execFile('pkill', ['-INT', '-f', `${ZROK_BIN_PATH} share`], { timeout: 2500 }, () => {
      resolve();
    });
  });
  await new Promise((r) => setTimeout(r, 300));
}

function getZrokCryptoKey(): Buffer | null {
  const secret = (process.env.ADMIN_API_TOKEN || process.env.SESSION_SECRET || '').trim();
  if (secret.length < 8) return null;
  return crypto.createHash('sha256').update(`zrok:${secret}`).digest();
}

function encryptZrokTokenForDb(rawToken: string): string {
  const clean = String(rawToken || '').trim();
  if (!clean) return '';
  const key = getZrokCryptoKey();
  if (!key) return ''; // Never store plaintext token in DB without server encryption key
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptZrokTokenFromDb(stored: string): string {
  const clean = String(stored || '').trim();
  if (!clean) return '';
  if (!clean.startsWith('enc:v1:')) {
    // Legacy plaintext value in DB: accept in-memory once, caller should migrate/stop re-saving plaintext
    return clean;
  }
  const key = getZrokCryptoKey();
  if (!key) return '';
  try {
    const parts = clean.split(':');
    if (parts.length !== 5) return '';
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const enc = Buffer.from(parts[4], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function resetZrokSettingsForTest(): void {
  settingsLoaded = false;
  authPauseStateVersion = 0;
  zrokRetryAfterMs = 0;
  zrokBackoffAttempts = 0;
  lastFailedAuthToken = null;
  zrokSettingsCache = {
    token: getEnvZrokToken(),
    customName: process.env.ZROK_CUSTOM_NAME || '',
    autoStart: process.env.ZROK_AUTO_START === 'true',
    basicAuth: '',
    lastPublicUrl: '',
    lastZrokUrl: '',
    lastCloudflareUrl: '',
    authPauseUntilMs: 0,
    lastFailedAuthTokenHash: '',
  };
  setZrokLastError(null);
}

export async function flushZrokSettingsPersistForTest(): Promise<void> {
  await settingsPersistChain.catch(() => {});
}

async function loadZrokSettings(): Promise<ZrokSettings> {
  if (settingsLoaded) return zrokSettingsCache;
  try {
    const raw = await getSetting('zrok_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      const effectiveAuthPauseUntilMs =
        authPauseStateVersion > 0
          ? Number(zrokSettingsCache.authPauseUntilMs || 0)
          : (typeof parsed.authPauseUntilMs === 'number' ? parsed.authPauseUntilMs : 0);
      const decryptedToken = parsed.tokenEncrypted
        ? decryptZrokTokenFromDb(String(parsed.tokenEncrypted))
        : (parsed.token ? decryptZrokTokenFromDb(String(parsed.token)) : '');
      const decryptedBasicAuth = parsed.basicAuthEncrypted
        ? decryptZrokTokenFromDb(String(parsed.basicAuthEncrypted))
        : (parsed.basicAuth ? decryptZrokTokenFromDb(String(parsed.basicAuth)) : '');
      const envTok = getEnvZrokToken();
      zrokSettingsCache = {
        token: decryptedToken || envTok || '',
        customName: parsed.customName || process.env.ZROK_CUSTOM_NAME || '',
        autoStart: typeof parsed.autoStart === 'boolean' ? parsed.autoStart : process.env.ZROK_AUTO_START === 'true',
        basicAuth: decryptedBasicAuth || '',
        lastPublicUrl: parsed.lastPublicUrl || '',
        lastZrokUrl: parsed.lastZrokUrl || '',
        lastCloudflareUrl: parsed.lastCloudflareUrl || '',
        authPauseUntilMs: effectiveAuthPauseUntilMs,
        lastFailedAuthTokenHash:
          authPauseStateVersion > 0
            ? String(zrokSettingsCache.lastFailedAuthTokenHash || '')
            : String(parsed.lastFailedAuthTokenHash || ''),
      };
      if (
        authPauseStateVersion === 0 &&
        zrokSettingsCache.authPauseUntilMs &&
        zrokSettingsCache.authPauseUntilMs > Date.now()
      ) {
        zrokRetryAfterMs = zrokSettingsCache.authPauseUntilMs;
        zrokBackoffAttempts = 3;
        if (!zrokLastError) setZrokLastError(buildZrokAuthPausedMessage());
      }
    }
  } catch {}
  settingsLoaded = true;
  return zrokSettingsCache;
}

async function saveZrokSettings(partial: Partial<ZrokSettings>): Promise<void> {
  const run = async () => {
    const current = await loadZrokSettings();
    zrokSettingsCache = { ...current, ...partial };
    try {
      const encrypted = encryptZrokTokenForDb(zrokSettingsCache.token);
      const basicAuthEncrypted = encryptZrokTokenForDb(zrokSettingsCache.basicAuth);
      const dbPayload = {
        tokenEncrypted: encrypted,
        hasTokenStored: Boolean(zrokSettingsCache.token),
        customName: zrokSettingsCache.customName,
        autoStart: zrokSettingsCache.autoStart,
        basicAuthEncrypted,
        hasBasicAuthStored: Boolean(zrokSettingsCache.basicAuth),
        lastPublicUrl: zrokSettingsCache.lastPublicUrl,
        lastZrokUrl: zrokSettingsCache.lastZrokUrl || '',
        lastCloudflareUrl: zrokSettingsCache.lastCloudflareUrl || '',
        authPauseUntilMs: zrokSettingsCache.authPauseUntilMs || 0,
        lastFailedAuthTokenHash: zrokSettingsCache.lastFailedAuthTokenHash || '',
      };
      await setSetting('zrok_settings', JSON.stringify(dbPayload));
    } catch (err: any) {
      console.warn('[ZROK] Could not persist zrok_settings to DB:', sanitizeZrokLogLine(err?.message || String(err)));
    }
  };
  settingsPersistChain = settingsPersistChain.then(run, run);
  return settingsPersistChain;
}

function execZrok(
  args: string[],
  timeoutMs: number = 15000,
  extraEnv?: Record<string, string>
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // SECURITY: callers never put token in `args` for `enable`; read it strictly from ZROK_ENABLE_TOKEN env var.
    const envMerged = extraEnv ? { ...getZrokEnv(), ...extraEnv } : getZrokEnv();
    const needsEnvTokenWrapper = args[0] === 'enable' && Boolean(extraEnv?.ZROK_ENABLE_TOKEN) && !args.includes(extraEnv!.ZROK_ENABLE_TOKEN);
    const cmd = needsEnvTokenWrapper ? '/bin/sh' : ZROK_BIN_PATH;
    const cmdArgs = needsEnvTokenWrapper
      ? ['-c', '"$ZROK_BIN_EXEC" enable "$ZROK_ENABLE_TOKEN" "$@"', 'zrok2', ...args.slice(1)]
      : args;
    const cmdEnv = needsEnvTokenWrapper ? { ...envMerged, ZROK_BIN_EXEC: ZROK_BIN_PATH } : envMerged;

    execFile(
      cmd,
      cmdArgs,
      { env: cmdEnv, timeout: timeoutMs },
      (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || stdout || err.message || 'zrok command failed').toString().trim();
          return reject(new Error(msg));
        }
        resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
      }
    );
  });
}

function execCmd(cmd: string, args: string[], timeoutMs: number = 30000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error((stderr || stdout || err.message).toString()));
      }
      resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
    });
  });
}

export async function ensureZrokBinary(): Promise<void> {
  if (fs.existsSync(ZROK_BIN_PATH)) return;

  if (!fs.existsSync(BIN_DIR)) {
    fs.mkdirSync(BIN_DIR, { recursive: true });
  }
  pushZrokLog('Se descarcă binarul oficial zrok2 v2.0.10 pentru Linux...');
  const res = await fetch(ZROK_DOWNLOAD_URL, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    throw new Error(`Descărcarea zrok2 a eșuat: HTTP ${res.status}`);
  }
  const tarPath = '/tmp/zrok2_download.tar.gz';
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(tarPath, buf);
  await execCmd('tar', ['-xzf', tarPath, '-C', BIN_DIR, 'zrok2']);
  fs.unlinkSync(tarPath);
  fs.chmodSync(ZROK_BIN_PATH, 0o755);
  pushZrokLog('Binarul zrok2 a fost instalat cu succes.');
}

async function getZrokVersion(): Promise<string | null> {
  if (!fs.existsSync(ZROK_BIN_PATH)) return null;
  if (zrokVersionCache) return zrokVersionCache;
  try {
    const { stdout } = await execZrok(['version'], 5000);
    const match = stdout.match(/v\d+\.\d+\.\d+/);
    zrokVersionCache = match ? match[0] : 'v2.0.10';
    return zrokVersionCache;
  } catch {
    return null;
  }
}

async function getOverviewJson(): Promise<OverviewData | null> {
  try {
    const { stdout } = await execZrok(['overview', '--json'], 10000);
    const raw = JSON.parse(stdout);
    const environments: OverviewEnvironment[] = [];
    const envList = Array.isArray(raw?.environments) ? raw.environments : [];

    for (const item of envList) {
      const envMeta = item?.environment || item || {};
      const envZId = String(envMeta?.zId || envMeta?.envZId || '').trim();
      if (!envZId) continue;
      const description = String(envMeta?.description || '').trim();
      const rawShares = Array.isArray(item?.shares) ? item.shares : [];
      const shares: OverviewShare[] = rawShares
        .map((s: any) => ({
          shareToken: String(s?.shareToken || s?.token || '').trim(),
          shareMode: s?.shareMode ? String(s.shareMode) : undefined,
          backendProxyEndpoint: s?.backendProxyEndpoint
            ? String(s.backendProxyEndpoint)
            : s?.target
            ? String(s.target)
            : undefined,
          frontendEndpoints: Array.isArray(s?.frontendEndpoints)
            ? s.frontendEndpoints.map((u: any) => String(u))
            : [],
        }))
        .filter((s: OverviewShare) => Boolean(s.shareToken));

      environments.push({ envZId, description, shares });
    }

    const reservedPublicNames: string[] = [];
    const nsList = Array.isArray(raw?.namespaces) ? raw.namespaces : [];
    for (const ns of nsList) {
      const nsToken = String(ns?.namespaceToken || ns?.token || ns?.name || '').toLowerCase();
      const names = Array.isArray(ns?.names) ? ns.names : [];
      for (const n of names) {
        const nameVal = String(typeof n === 'string' ? n : n?.name || '').trim().toLowerCase();
        if (nameVal && (!nsToken || nsToken === 'public')) {
          reservedPublicNames.push(nameVal);
        }
      }
    }

    // Check top-level names array from zrok2 overview --json
    if (Array.isArray(raw?.names)) {
      for (const n of raw.names) {
        const nameVal = String(n?.name || '').trim().toLowerCase();
        const nsToken = String(n?.namespaceToken || '').toLowerCase();
        const nsName = String(n?.namespaceName || '').toLowerCase();
        if (nameVal && (nsToken === 'public' || nsName === 'shares.zrok.io' || (!nsToken && !nsName))) {
          reservedPublicNames.push(nameVal);
        }
      }
    }

    return { environments, reservedPublicNames };
  } catch {
    return null;
  }
}

function normalizeZrokUrl(rawUrl: string): string {
  const clean = rawUrl.trim().replace(/\/+$/, '');
  if (!clean) return clean;
  return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
}

async function findActiveShareForEnv(currentEnvZId?: string): Promise<{ shareToken?: string; publicUrl?: string }> {
  const overview = await getOverviewJson();
  if (overview) {
    const targetEnvs = currentEnvZId
      ? overview.environments.filter((e) => e.envZId === currentEnvZId)
      : overview.environments;
    for (const env of targetEnvs) {
      for (const sh of env.shares) {
        const url = sh.frontendEndpoints.find((u) => /\.zrok\.io/i.test(u));
        if (url) {
          return { shareToken: sh.shareToken, publicUrl: normalizeZrokUrl(url) };
        }
      }
    }
  }
  try {
    const { stdout } = await execZrok(['overview'], 8000);
    const urlMatch = stdout.match(/([a-zA-Z0-9-]+\.shares?\.zrok\.io)/i);
    const shareMatch = stdout.match(/│\s*([a-z0-9]{10,16})\s*│\s*public\s*│/i);
    return {
      shareToken: shareMatch?.[1],
      publicUrl: urlMatch?.[1] ? normalizeZrokUrl(urlMatch[1]) : undefined,
    };
  } catch {
    return {};
  }
}

async function cleanupStaleZrokResources(
  currentEnvZId?: string,
  targetCustomName?: string,
  deleteSharesInCurrentEnv: boolean = false
): Promise<void> {
  const overview = await getOverviewJson();
  if (!overview) return;

  const normalizedCustom = (targetCustomName || '').trim().toLowerCase();

  for (const env of overview.environments) {
    const isStaleWhatsOmniEnv =
      env.description === ZROK_ENV_DESC && Boolean(currentEnvZId) && env.envZId !== currentEnvZId;

    for (const sh of env.shares) {
      const holdsTargetName =
        Boolean(normalizedCustom) &&
        sh.frontendEndpoints.some((u) => {
          const clean = u.toLowerCase();
          return (
            clean.includes(`//${normalizedCustom}.`) ||
            clean.startsWith(`${normalizedCustom}.`)
          );
        });

      const isCurrentEnvShare = Boolean(currentEnvZId) && env.envZId === currentEnvZId && deleteSharesInCurrentEnv;

      if (isStaleWhatsOmniEnv || isCurrentEnvShare || holdsTargetName) {
        try {
          await execZrok(['delete', 'share', sh.shareToken, '--envzid', env.envZId], 8000);
          pushZrokLog(
            holdsTargetName
              ? `Eliberat numele "${normalizedCustom}" de pe conexiunea veche (${sh.shareToken}) pentru conectare directă.`
              : `Curățat share Zrok rezidual (${sh.shareToken}) din mediul ${env.envZId}.`
          );
        } catch {}
      }
    }

    if (isStaleWhatsOmniEnv) {
      try {
        await execZrok(['delete', 'environment', env.envZId, '--force'], 10000);
        pushZrokLog(`Curățat mediu Zrok duplicat (${env.envZId}).`);
      } catch {}
    }
  }
}

async function stopTunnelProcessOnly(isOwnerStop: boolean = false): Promise<void> {
  manualTunnelStop = true;
  if (isOwnerStop) {
    manualStoppedAtRo = formatZrokRoTimeHms();
    setZrokLastError(null);
    zrokBackoffAttempts = 0;
  }
  if (zrokProcess) {
    pushZrokLog(isOwnerStop ? `Tunel oprit de proprietar la ${manualStoppedAtRo}.` : 'Se oprește tunelul Zrok...');
    const proc = zrokProcess;
    zrokProcess = null;
    try {
      proc.kill('SIGINT');
      await new Promise((r) => setTimeout(r, 900));
      try {
        if (!proc.killed) proc.kill('SIGTERM');
      } catch {}
    } catch {}
  } else if (isOwnerStop) {
    pushZrokLog(`Tunel oprit de proprietar la ${manualStoppedAtRo}.`);
  }
  if (cloudflaredProcess) {
    pushZrokLog(isOwnerStop ? `Tunel Cloudflare oprit de proprietar la ${manualStoppedAtRo}.` : 'Se oprește tunelul de rezervă Cloudflare...');
    const cfProc = cloudflaredProcess;
    cloudflaredProcess = null;
    try {
      cfProc.kill('SIGINT');
      await new Promise((r) => setTimeout(r, 600));
      try {
        if (!cfProc.killed) cfProc.kill('SIGTERM');
      } catch {}
    } catch {}
  }
  zrokRunning = false;
  zrokPublicUrl = null;
  activeTunnelProvider = null;
  zrokFallbackNotice = null;
}

async function buildStatusSnapshot(): Promise<ZrokStatusSnapshot> {
  const settings = await loadZrokSettings();
  const activeToken = (settings.token || getEnvZrokToken()).trim();
  const binaryInstalled = fs.existsSync(ZROK_BIN_PATH);
  const [version, isEnabled] = await Promise.all([getZrokVersion(), checkZrokEnabled()]);
  const hasLiveProc = Boolean(zrokProcess || cloudflaredProcess);
  const isLive = zrokRunning && hasLiveProc;
  const pausedUntil = Math.max(zrokRetryAfterMs, Number(settings.authPauseUntilMs || 0));
  const authPaused = pausedUntil > Date.now();

  let tunnelState: ZrokTunnelState = 'oprit';
  let statusLabel = 'Oprit';
  if (isLive) {
    tunnelState = 'activ';
    statusLabel = activeTunnelProvider === 'cloudflare' ? 'Activ (Cloudflare)' : 'Activ (Zrok)';
  } else if (zrokLastError) {
    tunnelState = 'eroare';
    const errCode = zrokLastErrorCode || extractTunnelErrorCode(zrokLastError) || 'EROARE';
    const errRo = zrokLastErrorAtRo || formatZrokRoTimeHms();
    statusLabel = `Eroare (${errCode}, ora României ${errRo})`;
  } else if (manualTunnelStop) {
    tunnelState = 'oprit_de_proprietar';
    statusLabel = manualStoppedAtRo ? `Oprit de proprietar (${manualStoppedAtRo})` : 'Oprit de proprietar';
  }

  const activeZrokUrl = isLive && activeTunnelProvider === 'zrok' ? zrokPublicUrl : null;
  const activeCloudflareUrl = isLive && activeTunnelProvider === 'cloudflare' ? zrokPublicUrl : null;
  const zrokUrl = activeZrokUrl || settings.lastZrokUrl || null;
  const cloudflareUrl = activeCloudflareUrl || settings.lastCloudflareUrl || null;

  if (activeZrokUrl && activeZrokUrl !== settings.lastZrokUrl) {
    await saveZrokSettings({ lastZrokUrl: activeZrokUrl });
  }
  if (activeCloudflareUrl && activeCloudflareUrl !== settings.lastCloudflareUrl) {
    await saveZrokSettings({ lastCloudflareUrl: activeCloudflareUrl });
  }

  return {
    binaryInstalled,
    version,
    isEnabled,
    isRunning: isLive,
    publicUrl: isLive ? zrokPublicUrl : null,
    zrokUrl,
    cloudflareUrl,
    tunnelProvider: isLive ? activeTunnelProvider : null,
    tunnelState,
    statusLabel,
    stoppedByOwner: manualTunnelStop,
    stoppedAtRo: manualStoppedAtRo,
    authPaused,
    fallbackNotice: zrokFallbackNotice,
    customName: settings.customName,
    autoStart: authPaused ? false : settings.autoStart,
    hasToken: Boolean(activeToken),
    maskedToken: maskToken(activeToken),
    hasBasicAuth: hasConfiguredZrokBasicAuth(settings.basicAuth),
    error: zrokLastError,
    errorCode: zrokLastErrorCode,
    errorAt: zrokLastErrorAt,
    errorAtRo: zrokLastErrorAtRo,
    authPauseUntilMs: pausedUntil,
    logs: getMaskedZrokJournalForDisplay(),
  };
}

async function syncLocalEnvWithSettings(fallbackPort?: number): Promise<void> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    if (!fs.existsSync(ZROK_BIN_PATH)) return;
    const settings = await loadZrokSettings();
    const configuredToken = (settings.token || getEnvZrokToken()).trim();
    if (!configuredToken) return;

    const localEnv = readLocalZrokEnv();
    const tokenChanged = Boolean(localEnv && localEnv.zrokToken && localEnv.zrokToken !== configuredToken);
    const pausedUntil = Math.max(zrokRetryAfterMs, Number(settings.authPauseUntilMs || 0));
    if (!tokenChanged && pausedUntil > Date.now()) {
      return;
    }
    if (!localEnv || localEnv.zrokToken !== configuredToken) {
      pushZrokLog('Token Zrok actualizat detectat; se sincronizează mediul local cu noul token...');
      const resolvedFallback = Number.isFinite(fallbackPort) ? Number(fallbackPort) : Number(process.env.PORT || 3000);
      await enableZrok(configuredToken, ZROK_ENV_DESC, { fallbackPort: resolvedFallback });
    }
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

export async function checkZrokEnabled(): Promise<boolean> {
  if (!fs.existsSync(ZROK_BIN_PATH)) return false;
  const settings = await loadZrokSettings();
  const configuredToken = (settings.token || getEnvZrokToken()).trim();
  const localEnv = readLocalZrokEnv();

  if (localEnv) {
    if (configuredToken && localEnv.zrokToken && localEnv.zrokToken !== configuredToken) {
      return false;
    }
    return true;
  }

  try {
    const { stdout } = await execZrok(['status'], 5000);
    return !stdout.includes('To create a local environment') && /Environment|Ziti/i.test(stdout);
  } catch {
    return false;
  }
}

function maskToken(tok: string): string | null {
  const t = tok.trim();
  if (!t) return null;
  if (t.length <= 6) return '***';
  return `${t.slice(0, 3)}••••${t.slice(-3)}`;
}

export async function getZrokStatus(): Promise<ZrokStatusSnapshot> {
  // Strictly read-only: never trigger enable/sync/network side effects from a status read
  return buildStatusSnapshot();
}

export async function enableZrok(
  token: string,
  description: string = ZROK_ENV_DESC,
  opts?: {
    fallbackPort?: number;
    execFn?: (args: string[], timeoutMs: number, extraEnv?: Record<string, string>) => Promise<{ stdout: string; stderr: string }>;
    isCfConfigured?: () => boolean;
    startCfFallback?: (p: number, reason: string) => Promise<ZrokStatusSnapshot>;
  }
): Promise<ZrokStatusSnapshot> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('Introdu un token valid Zrok (obținut din contul tău zrok.io).');
  }

  const runExec = opts?.execFn || execZrok;
  if (!opts?.execFn) {
    await ensureZrokBinary();
  }
  setZrokLastError(null);

  const localEnv = readLocalZrokEnv();
  if (localEnv && localEnv.zrokToken === cleanToken) {
    // Verify existing environment is still authorized on the Zrok controller
    try {
      await runExec(['overview', '--json'], 8000);
      await saveZrokSettings({ token: cleanToken, authPauseUntilMs: 0 });
      if (!opts?.execFn) {
        await cleanupStaleZrokResources(localEnv.envZId);
      }
      await clearZrokAuthPauseAsync();
      pushZrokLog('Mediul Zrok existent este valid și conectat direct (fără duplicate).');
      return buildStatusSnapshot();
    } catch (verifyErr: any) {
      pushZrokLog(
        `Mediul Zrok local necesită re-activare (${sanitizeTunnelError(verifyErr?.message || 'sesiune expirată')})...`,
        [cleanToken]
      );
    }
  } else if (localEnv) {
    pushZrokLog('Token Zrok schimbat: se curăță mediul anterior și se configurează noul token...');
  }

  // Back up existing working environment before switching tokens so failure never destroys it
  const backupDirs: Array<{ dir: string; content: string; file: string }> = [];
  if (!opts?.execFn && localEnv && fs.existsSync(localEnv.filePath)) {
    try {
      backupDirs.push({
        dir: path.dirname(localEnv.filePath),
        file: localEnv.filePath,
        content: fs.readFileSync(localEnv.filePath, 'utf8'),
      });
    } catch {}
  }
  const restoreBackupEnv = () => {
    for (const b of backupDirs) {
      try {
        fs.mkdirSync(b.dir, { recursive: true });
        fs.writeFileSync(b.file, b.content, { encoding: 'utf8', mode: 0o600 });
      } catch {}
    }
  };

  if (!opts?.execFn) {
    await stopTunnelProcessOnly();
    await killOrphanedZrokShareProcesses();
  }

  // Test the new token with a clean environment ONLY after snapshotting old env
  try {
    await runExec(['disable'], 8000);
  } catch {}
  if (!opts?.execFn) {
    wipeLocalZrokEnv();
  }

  pushZrokLog('Se activează mediul Zrok (tokenul este citit din variabila de mediu securizată, fără argument CLI)...');
  try {
    // SECURITY: never pass Zrok token in CLI args array; pass strictly via env vars.
    const { stdout, stderr } = await runExec(
      ['enable', '--headless', '-d', description],
      20000,
      { ZROK_TOKEN: cleanToken, ZROK_ENABLE_TOKEN: cleanToken }
    );
    if (stdout) pushZrokLog(stdout, [cleanToken]);
    if (stderr) pushZrokLog(stderr, [cleanToken]);
    if (!opts?.execFn) {
      const freshEnv = readLocalZrokEnv();
      await cleanupStaleZrokResources(freshEnv?.envZId);
    }
    await saveZrokSettings({ token: cleanToken, authPauseUntilMs: 0 });
    await clearZrokAuthPauseAsync();
    pushZrokLog('Zrok activat cu succes! Conexiunile vechi au fost curățate.');
  } catch (err: any) {
    // Restore previous working environment if activation failed
    if (!opts?.execFn && backupDirs.length > 0) {
      restoreBackupEnv();
      pushZrokLog('Activarea noului token a eșuat; mediul Zrok anterior a fost restaurat intact.');
    }
    const rawMsg = String(err?.message || 'Activarea Zrok a eșuat.');
    if (isZrokUnauthorizedError(rawMsg)) {
      if (typeof opts?.fallbackPort === 'number') {
        return await handleZrokAuthFailureOrFallback(opts.fallbackPort, {
          isCfConfigured: opts.isCfConfigured,
          startCfFallback: opts.startCfFallback,
        });
      }
      const pausedMsg = markZrokAuthPause(cleanToken);
      pushZrokLog(pausedMsg, [cleanToken]);
      throw new Error(pausedMsg);
    }
    const msg = sanitizeTunnelError(rawMsg);
    // Throttle non-401 retries as well so status checks / watchdogs don't hammer Zrok
    zrokBackoffAttempts = Math.min(5, zrokBackoffAttempts + 1);
    zrokRetryAfterMs = Date.now() + Math.min(30 * 60 * 1000, 30_000 * Math.pow(2, zrokBackoffAttempts));
    setZrokLastError(msg);
    pushZrokLog(`EROARE activare: ${msg}`, [cleanToken]);
    throw new Error(msg);
  }

  return buildStatusSnapshot();
}

export async function stopZrokTunnel(): Promise<ZrokStatusSnapshot> {
  await stopTunnelProcessOnly(true);
  return buildStatusSnapshot();
}

export async function disableZrok(): Promise<ZrokStatusSnapshot> {
  await stopTunnelProcessOnly(true);
  await killOrphanedZrokShareProcesses();
  try {
    if (fs.existsSync(ZROK_BIN_PATH)) {
      await execZrok(['disable'], 8000);
    }
  } catch {}
  wipeLocalZrokEnv();
  await saveZrokSettings({ token: '', autoStart: false, lastPublicUrl: '', authPauseUntilMs: 0 });
  setZrokLastError(null);
  pushZrokLog('Mediul Zrok a fost dezactivat de administrator și tokenul șters.');
  return buildStatusSnapshot();
}

export async function updateZrokPreferences(partial: {
  customName?: string;
  autoStart?: boolean;
  basicAuth?: string;
}): Promise<ZrokStatusSnapshot> {
  const cleanName =
    typeof partial.customName === 'string'
      ? partial.customName.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
      : undefined;
  let normalizedBasicAuth: string | undefined = undefined;
  if (typeof partial.basicAuth === 'string') {
    const check = validateZrokBasicAuthFormat(partial.basicAuth);
    if (!check.valid) {
      throw new Error(check.error || 'Format Basic Auth invalid (folosește user:parola).');
    }
    normalizedBasicAuth = check.normalized;
  }
  await saveZrokSettings({
    ...(cleanName !== undefined ? { customName: cleanName } : {}),
    ...(typeof partial.autoStart === 'boolean' ? { autoStart: partial.autoStart } : {}),
    ...(normalizedBasicAuth !== undefined ? { basicAuth: normalizedBasicAuth } : {}),
  });
  return buildStatusSnapshot();
}

export async function startZrokTunnel(
  port: number = 3000,
  opts?: { customName?: string; basicAuth?: string; autoStart?: boolean; token?: string; fromWatchdog?: boolean }
): Promise<ZrokStatusSnapshot> {
  if (startInFlight) {
    if (opts?.fromWatchdog) {
      return startInFlight;
    }
    // Wait for ongoing start attempt before running an explicit user start
    try {
      await startInFlight;
    } catch {}
    if (!opts && zrokRunning && zrokPublicUrl) {
      return buildStatusSnapshot();
    }
  }

  // Validate Basic Auth format BEFORE starting tunnel if supplied
  if (typeof opts?.basicAuth === 'string') {
    const check = validateZrokBasicAuthFormat(opts.basicAuth);
    if (!check.valid) {
      throw new Error(check.error || 'Format Basic Auth invalid (folosește user:parola).');
    }
  }

  // Explicit user start resets manual stop; only clear 401 pause when a DIFFERENT non-empty token is supplied.
  if (!opts?.fromWatchdog) {
    manualTunnelStop = false;
    manualStoppedAtRo = null;
  }
  if (opts?.token && opts.token.trim() && opts.token.trim() !== lastFailedAuthToken) {
    zrokBackoffAttempts = 0;
    zrokRetryAfterMs = 0;
  }

  const runPromise = startZrokTunnelInternal(port, opts).finally(() => {
    if (startInFlight === runPromise) {
      startInFlight = null;
    }
  });
  startInFlight = runPromise;
  return runPromise;
}

async function startZrokTunnelInternal(
  port: number = 3000,
  opts?: { customName?: string; basicAuth?: string; autoStart?: boolean; token?: string; fromWatchdog?: boolean }
): Promise<ZrokStatusSnapshot> {
  registerZrokShutdownHooks();
  const settings = await loadZrokSettings();
  const resolved = resolveEffectiveZrokToken(settings.token);
  const effectiveTokenOverride = opts?.token?.trim() || (resolved.envTokenChanged ? resolved.token : '');
  if (effectiveTokenOverride && effectiveTokenOverride !== lastFailedAuthToken) {
    await clearZrokAuthPauseAsync();
  }
  const pausedUntil = Math.max(zrokRetryAfterMs, Number(zrokSettingsCache.authPauseUntilMs || 0));
  if (!effectiveTokenOverride && pausedUntil > Date.now()) {
    throw new Error(zrokLastError || buildZrokAuthPausedMessage());
  }
  await ensureZrokBinary();

  if (effectiveTokenOverride) {
    const enRes = await enableZrok(effectiveTokenOverride, ZROK_ENV_DESC, { fallbackPort: port });
    if (enRes.tunnelProvider === 'cloudflare' && enRes.isRunning) {
      return enRes;
    }
  } else {
    const savedToken = resolved.token;
    const localEnv = readLocalZrokEnv();

    if (!localEnv) {
      if (!savedToken) {
        if (isCloudflareFallbackConfigured()) {
          pushZrokLog('Niciun ZROK_TOKEN configurat — se pornește tunelul de rezervă Cloudflare configurat...');
          return await startCloudflareFallbackTunnel(
            port,
            'Tunel public activat prin Cloudflare Tunnel configurat (fără ZROK_TOKEN).'
          );
        }
        const msg = 'Lipsește ZROK_TOKEN și fallback-ul Cloudflare nu este configurat.';
        setZrokLastError(msg);
        pushZrokLog(msg);
        throw new Error(msg);
      }
      const enRes = await enableZrok(savedToken, ZROK_ENV_DESC, { fallbackPort: port });
      if (enRes.tunnelProvider === 'cloudflare' && enRes.isRunning) {
        return enRes;
      }
    } else if (savedToken && localEnv.zrokToken !== savedToken) {
      const enRes = await enableZrok(savedToken, ZROK_ENV_DESC, { fallbackPort: port });
      if (enRes.tunnelProvider === 'cloudflare' && enRes.isRunning) {
        return enRes;
      }
    } else {
      // Validate current env doesn't return 401 Unauthorized
      try {
        await execZrok(['overview', '--json'], 8000);
      } catch (authErr: any) {
        if (savedToken) {
          pushZrokLog(`Token local invalid (${sanitizeTunnelError(authErr?.message || '401')}); se re-activează...`);
          const enRes = await enableZrok(savedToken, ZROK_ENV_DESC, { fallbackPort: port });
          if (enRes.tunnelProvider === 'cloudflare' && enRes.isRunning) {
            return enRes;
          }
        } else {
          return await handleZrokAuthFailureOrFallback(port);
        }
      }
    }
  }

  const latestSettings = await loadZrokSettings();
  const rawCustomName = opts?.customName !== undefined ? opts.customName : latestSettings.customName;
  const cleanCustomName = String(rawCustomName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
  const cleanBasicAuth =
    opts?.basicAuth !== undefined ? String(opts.basicAuth).trim() : latestSettings.basicAuth;
  const nextAutoStart =
    typeof opts?.autoStart === 'boolean' ? opts.autoStart : latestSettings.autoStart;

  await saveZrokSettings({
    customName: cleanCustomName,
    basicAuth: cleanBasicAuth,
    autoStart: nextAutoStart,
  });

  if (zrokProcess && zrokRunning) {
    await stopTunnelProcessOnly();
  }
  await killOrphanedZrokShareProcesses();

  // Clean up any stale WhatsOmni environments or lingering shares before launching so we connect DIRECTLY
  const currentLocalEnv = readLocalZrokEnv();
  await cleanupStaleZrokResources(currentLocalEnv?.envZId, cleanCustomName, true);

  setZrokLastError(null);
  const targetUrl = `http://127.0.0.1:${port}`;
  const args = ['share', 'public', targetUrl, '--headless'];

  if (cleanCustomName) {
    if (cleanCustomName.length < 3 || cleanCustomName.length > 32) {
      const msg = `Subdomeniul personalizat "${cleanCustomName}" este prea scurt (Zrok cere minim 3 caractere, ex: alexandru sau alexia-bot). Modifică subdomeniul sau lasă-l gol.`;
      setZrokLastError(msg);
      pushZrokLog(`EROARE subdomeniu: ${msg}`);
      throw new Error(msg);
    }
    const overview = await getOverviewJson();
    const alreadyReserved = overview?.reservedPublicNames?.includes(cleanCustomName);
    if (alreadyReserved) {
      pushZrokLog('Numele rezervat există în cont; se conectează direct la tunel ([ADRESA_ASCUNSA])...');
    } else {
      try {
        pushZrokLog(`Se rezervă numele "${cleanCustomName}" în namespace-ul public...`);
        await execZrok(['create', 'name', cleanCustomName, '-n', 'public'], 10000);
      } catch (nameErr: any) {
        const msg = sanitizeTunnelError(nameErr?.message || '');
        if (/not a valid share name|DNS check|profanity/i.test(msg)) {
          const userMsg = `Subdomeniul "${cleanCustomName}" a fost respins de Zrok (${msg}). Alege alt nume cu minim 3 caractere (ex: alexandru sau alexia-bot).`;
          setZrokLastError(userMsg);
          pushZrokLog(`EROARE subdomeniu: ${userMsg}`);
          throw new Error(userMsg);
        }
        if (!/exist|conflict|taken|409/i.test(msg)) {
          pushZrokLog(`Notă nume personalizat: ${msg}`);
        }
      }
    }
    args.push('-n', `public:${cleanCustomName}`);
  }

  // SECURITY: never pass basic-auth password as a CLI argument (visible in process list / ps aux).
  // Basic auth is saved encrypted in DB and actively verified on tunnel HTTP requests via middleware.
  const colonIdx = cleanBasicAuth.indexOf(':');
  if (colonIdx > 0 && colonIdx < cleanBasicAuth.length - 1) {
    pushZrokLog('Basic auth activat via middleware HTTP (parola este criptată în DB și verificată pe cererile tunelului).');
  }

  let spawnAttempts = 0;
  const spawnOnce = (allowRetry: boolean): Promise<ZrokStatusSnapshot> => {
    spawnAttempts++;
    if (spawnAttempts > 3) {
      return Promise.reject(
        new Error('Serviciul Zrok a refuzat conexiunea temporar (limită 429 / busy). Watchdog-ul va reîncerca automat.')
      );
    }
    pushZrokLog(`Se pornește tunelul Zrok spre ${targetUrl} (încercarea ${spawnAttempts}/3)...`);

    return new Promise((resolve, reject) => {
      let settled = false;
      let staleShareToken: string | null = null;
      let busyDetected = false;
      let unauthorizedDetected = false;
      let attemptLogs: string[] = [];
      let overviewCheckTimer: ReturnType<typeof setTimeout> | null = null;

      const clearTimers = () => {
        clearTimeout(startupTimer);
        if (overviewCheckTimer) clearTimeout(overviewCheckTimer);
      };

      const finishSuccess = async () => {
        if (settled) return;
        settled = true;
        clearTimers();
        zrokBackoffAttempts = 0;
        zrokRetryAfterMs = 0;
        deadTunnelAlertSentForIncident = false;
        pendingDeadTunnelAlertInfo = null;
        manualTunnelStop = false;
        setZrokLastError(null);
        zrokFallbackNotice = null;
        activeTunnelProvider = 'zrok';
        if (zrokPublicUrl) {
          await saveZrokSettings({ lastPublicUrl: zrokPublicUrl });
          // Real health verification after start
          setTimeout(() => {
            void pingZrokPublicHealth().then((healthy) => {
              pushZrokLog(
                healthy
                  ? '[TUNEL_VERIFICAT] Healthcheck real PASS pe [ADRESA_ASCUNSA]'
                  : '[TUNEL_ATENTIE] URL public pornit, încă nu a confirmat /api/health'
              );
            });
          }, 1200);
        }
        resolve(await buildStatusSnapshot());
      };

      const finishError = async (errMsg: string) => {
        if (settled) return;
        settled = true;
        clearTimers();
        const safeErr = sanitizeTunnelError(errMsg);
        setZrokLastError(safeErr);
        reject(new Error(safeErr));
      };

      const proc = spawn(ZROK_BIN_PATH, args, {
        env: getZrokEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      zrokProcess = proc;
      zrokRunning = true;
      zrokPublicUrl = null;
      activeTunnelProvider = 'zrok';

      const handleChunk = (data: Buffer) => {
        const text = data.toString();
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const cleanLine = line.replace(/\x1b\[[0-9;]*m/g, '').trim();
          if (!cleanLine) continue;
          attemptLogs.push(cleanLine);
          pushZrokLog(maskZrokUrlsInLog(cleanLine));

          if (isZrokUnauthorizedError(cleanLine)) {
            unauthorizedDetected = true;
          } else if (/busy|429|503|retry shortly|limit/i.test(cleanLine)) {
            busyDetected = true;
          }

          const inUseMatch = cleanLine.match(/in use by share '([a-z0-9]+)'/i);
          if (inUseMatch?.[1]) {
            staleShareToken = inUseMatch[1];
          }

          const fullUrlMatch = cleanLine.match(/https:\/\/[a-zA-Z0-9._-]+\.zrok\.io[^\s"'<>]*/i);
          const hostOnlyMatch = !fullUrlMatch
            ? cleanLine.match(/\b([a-z0-9-]+\.shares?\.zrok\.io)\b/i)
            : null;
          const resolvedUrl = fullUrlMatch?.[0]
            ? fullUrlMatch[0].replace(/\/+$/, '')
            : hostOnlyMatch?.[1]
            ? `https://${hostOnlyMatch[1]}`
            : null;

          if (resolvedUrl) {
            zrokPublicUrl = resolvedUrl;
            finishSuccess();
          }
        }
      };

      proc.stdout?.on('data', handleChunk);
      proc.stderr?.on('data', handleChunk);

      // Query live controller overview after startup in case headless mode hides the URL banner
      overviewCheckTimer = setTimeout(async () => {
        if (settled || !zrokRunning || zrokPublicUrl) return;
        const info = await findActiveShareForEnv(currentLocalEnv?.envZId);
        if (settled || !zrokRunning || zrokPublicUrl) return;
        if (info.publicUrl) {
          zrokPublicUrl = normalizeZrokUrl(info.publicUrl);
          pushZrokLog('Tunel activ conectat direct ([ADRESA_ASCUNSA]).');
          finishSuccess();
          return;
        }
        if (cleanCustomName) {
          zrokPublicUrl = `https://${cleanCustomName}.shares.zrok.io`;
          pushZrokLog('Tunel activ conectat direct ([ADRESA_ASCUNSA]).');
          finishSuccess();
        }
      }, 3500);

      proc.on('error', (err) => {
        zrokRunning = false;
        zrokProcess = null;
        zrokPublicUrl = null;
        activeTunnelProvider = null;
        pushZrokLog(`EROARE proces zrok2: ${err.message}`);
        finishError(err.message);
      });

      proc.on('exit', async (code, signal) => {
        const wasStarting = !settled;
        zrokRunning = false;
        if (zrokProcess === proc) {
          zrokProcess = null;
          zrokPublicUrl = null;
          activeTunnelProvider = null;
        }
        pushZrokLog(`Tunel Zrok oprit (cod=${code ?? 'null'}, signal=${signal ?? 'none'}).`);

        // Permanent auth failure (HTTP 401): do NOT retry blindly — pause watchdog auto-start or fail over to Cloudflare
        if (wasStarting && (unauthorizedDetected || attemptLogs.some((l) => isZrokUnauthorizedError(l)))) {
          settled = true;
          clearTimers();
          try {
            const cfSnapshot = await handleZrokAuthFailureOrFallback(port);
            resolve(cfSnapshot);
          } catch (authFailErr: any) {
            reject(authFailErr);
          }
          return;
        }

        // If Zrok Cloud controller returned HTTP 429 / busy without stale-share collision
        if (wasStarting && busyDetected && !staleShareToken) {
          settled = true;
          clearTimers();
          zrokBackoffAttempts = Math.min(zrokBackoffAttempts + 1, 3);
          const cooldownSec = zrokBackoffAttempts === 1 ? 120 : zrokBackoffAttempts === 2 ? 300 : 600;
          zrokRetryAfterMs = Date.now() + cooldownSec * 1000;
          if (!isCloudflareFallbackConfigured()) {
            const safeMsg = 'Zrok Cloud a returnat HTTP 429 (busy). Fallback Cloudflare neconfigurat; se așteaptă cooldown.';
            setZrokLastError(safeMsg);
            pushZrokLog(safeMsg);
            reject(new Error(safeMsg));
            return;
          }
          const reason = `Zrok Cloud limitat (HTTP 429). Comutat pe tunelul de rezervă Cloudflare configurat.`;
          pushZrokLog(`Zrok Cloud HTTP 429 (busy). Se pornește tunelul de rezervă Cloudflare configurat...`);
          try {
            const cfSnapshot = await startCloudflareFallbackTunnel(port, reason);
            resolve(cfSnapshot);
          } catch (cfErr: any) {
            const fallbackErr = sanitizeTunnelError(`Zrok 429 și failover Cloudflare eșuat: ${cfErr?.message || cfErr}`);
            setZrokLastError(fallbackErr);
            reject(new Error(fallbackErr));
          }
          return;
        }

        if (wasStarting && allowRetry && !unauthorizedDetected && (staleShareToken || (cleanCustomName && code !== 0 && !busyDetected))) {
          settled = true;
          clearTimers();
          try {
            pushZrokLog('Se curăță sesiunea share anterioară și se reîncearcă pornirea în 2.5s...');
            await new Promise((r) => setTimeout(r, 2500));

            const overview = await getOverviewJson();
            if (staleShareToken) {
              try {
                await execZrok(['delete', 'share', staleShareToken], 10000);
              } catch {}
              if (overview) {
                for (const env of overview.environments) {
                  try {
                    await execZrok(['delete', 'share', staleShareToken, '--envzid', env.envZId], 10000);
                  } catch {}
                }
              }
            }

            if (overview && cleanCustomName) {
              for (const env of overview.environments) {
                for (const sh of env.shares) {
                  const holdsName =
                    sh.shareToken === staleShareToken ||
                    sh.frontendEndpoints.some((u) => {
                      const clean = u.toLowerCase();
                      return clean.includes(`//${cleanCustomName}.`) || clean.startsWith(`${cleanCustomName}.`);
                    });
                  if (holdsName) {
                    try {
                      await execZrok(['delete', 'share', sh.shareToken, '--envzid', env.envZId], 10000);
                    } catch {}
                  }
                }
              }
            }

            const retryResult = await spawnOnce(false);
            resolve(retryResult);
          } catch (retryErr: any) {
            const safeErr = sanitizeTunnelError(retryErr?.message || 'Eroare la relansarea tunelului Zrok');
            setZrokLastError(safeErr);
            reject(new Error(safeErr));
          }
          return;
        }

        if (manualTunnelStop) {
          if (wasStarting) {
            settled = true;
            clearTimers();
            resolve(await buildStatusSnapshot());
          }
          return;
        }

        if (wasStarting) {
          void emitDeadTunnelAlertOnce({
            code: code ?? null,
            signal: signal ?? null,
            reason: `Tunelul Zrok s-a oprit neașteptat la pornire (cod=${code ?? 'null'}, signal=${signal ?? 'none'}).`,
          });
          finishError(
            attemptLogs[attemptLogs.length - 1] ||
              zrokLogs[zrokLogs.length - 1] ||
              `Tunelul Zrok s-a oprit neașteptat (cod ${code ?? 'unknown'}).`
          );
        } else {
          void emitDeadTunnelAlertOnce({
            code: code ?? null,
            signal: signal ?? null,
            reason: `Tunelul Zrok s-a oprit neașteptat (cod=${code ?? 'null'}, signal=${signal ?? 'none'}).`,
          });
        }
      });

      const startupTimer = setTimeout(async () => {
        if (!settled) {
          if (zrokRunning && !zrokPublicUrl) {
            settled = true;
            resolve(await buildStatusSnapshot());
          } else {
            finishError('Timeout la pornirea tunelului Zrok (18s).');
          }
        }
      }, 18000);
    });
  };

  return spawnOnce(true);
}

export async function autoStartZrokIfConfigured(port: number = 3000): Promise<void> {
  registerZrokShutdownHooks();
  const settings = await loadZrokSettings();
  const resolved = resolveEffectiveZrokToken(settings.token);
  const token = resolved.token;
  if (resolved.envTokenChanged && token) {
    await clearZrokAuthPauseAsync();
    pushZrokLog('Detectat ZROK_TOKEN nou în Secrets — pauza 401 a fost ridicată pentru re-activare.');
  }
  const pausedUntil = Math.max(zrokRetryAfterMs, Number(zrokSettingsCache.authPauseUntilMs || 0));

  // Always keep .zrok2 environment synced with latest DB/env token even when autoStart is disabled
  if (token && pausedUntil <= Date.now()) {
    try {
      await syncLocalEnvWithSettings();
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (isZrokUnauthorizedError(msg)) {
        if (isCloudflareFallbackConfigured()) {
          try {
            const cfStatus = await handleZrokAuthFailureOrFallback(port);
            if (cfStatus.publicUrl) {
              console.info('[ZROK] Startup 401 — Cloudflare fallback LIVE.');
            }
            return;
          } catch (cfErr: any) {
            console.warn('[ZROK] Startup 401 Cloudflare fallback error:', sanitizeTunnelError(cfErr?.message || String(cfErr)));
            return;
          }
        }
        markZrokAuthPause(token);
        console.info('[ZROK] Startup token sync paused: controller returned 401 unauthorized (update ZROK_TOKEN in Zrok panel/Secrets).');
        return;
      }
      console.warn('[ZROK] Startup token sync warning:', sanitizeTunnelError(msg));
    }
  }

  const latestPausedUntil = Math.max(zrokRetryAfterMs, Number(zrokSettingsCache.authPauseUntilMs || 0));
  const shouldStart =
    Boolean(token) &&
    Boolean(settings.autoStart) &&
    !manualTunnelStop &&
    latestPausedUntil <= Date.now();
  if (!shouldStart) return;

  // Wait 3 seconds for Express server to fully bind to port before launching tunnel
  setTimeout(async () => {
    try {
      if (zrokRunning || startInFlight || !canWatchdogAutoStartZrok()) return;
      console.log('[ZROK] Auto-starting public Zrok tunnel for entire site...');
      const status = await startZrokTunnel(port, { fromWatchdog: true });
      if (status.publicUrl) {
        console.log('[ZROK] Entire site is LIVE on Zrok.');
      }
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (isZrokUnauthorizedError(msg)) {
        if (isCloudflareFallbackConfigured()) {
          try {
            const cfStatus = await handleZrokAuthFailureOrFallback(port);
            if (cfStatus.publicUrl) {
              console.info('[ZROK] Auto-start 401 — Cloudflare fallback LIVE.');
            }
            return;
          } catch (cfErr: any) {
            console.warn('[ZROK] Auto-start 401 Cloudflare fallback error:', sanitizeTunnelError(cfErr?.message || String(cfErr)));
            return;
          }
        }
        markZrokAuthPause();
        console.info('[ZROK] Auto-start paused: controller returned 401 unauthorized (update ZROK_TOKEN in Zrok panel/Secrets).');
      } else {
        console.warn('[ZROK] Auto-start initial attempt paused:', sanitizeTunnelError(msg));
      }
    }
  }, 3000);
}

export function registerZrokShutdownHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;
  const cleanup = () => {
    if (zrokProcess) {
      try {
        zrokProcess.kill('SIGINT');
      } catch {}
      zrokProcess = null;
    }
    if (cloudflaredProcess) {
      try {
        cloudflaredProcess.kill('SIGINT');
      } catch {}
      cloudflaredProcess = null;
    }
  };
  process.on('exit', cleanup);
}

export interface ZrokDiagnosticCheck {
  id: string;
  name: string;
  passed: boolean;
  status: 'PASS' | 'WARN' | 'FAIL';
  details: string;
  durationMs: number;
}

export interface ZrokDiagnosticReport {
  success: boolean;
  overallStatus: 'READY' | 'NEEDS_TOKEN' | 'LIVE' | 'ISSUE';
  checkedAt: string;
  checks: ZrokDiagnosticCheck[];
}

export async function runZrokDiagnostics(port: number = 3000): Promise<ZrokDiagnosticReport> {
  const checks: ZrokDiagnosticCheck[] = [];

  // 1. Binary & version check
  const t1 = Date.now();
  try {
    await ensureZrokBinary();
    const { stdout } = await execZrok(['version'], 5000);
    const verMatch = stdout.match(/v\d+\.\d+\.\d+/);
    const ver = verMatch ? verMatch[0] : 'v2.0.10';
    checks.push({
      id: 'binary',
      name: 'Binar zrok2 executabil',
      passed: true,
      status: 'PASS',
      details: `Instalat și funcțional (${ver}) la ${ZROK_BIN_PATH}`,
      durationMs: Date.now() - t1,
    });
  } catch (err: any) {
    checks.push({
      id: 'binary',
      name: 'Binar zrok2 executabil',
      passed: false,
      status: 'FAIL',
      details: err?.message || 'Binarul zrok2 nu a putut fi executat.',
      durationMs: Date.now() - t1,
    });
  }

  // 2. Controller connectivity check
  const t2 = Date.now();
  try {
    const ctrlRes = await fetch('https://api-v2.zrok.io', {
      method: 'HEAD',
      signal: AbortSignal.timeout(6000),
    });
    checks.push({
      id: 'controller',
      name: 'Conexiune Controller Zrok (api-v2.zrok.io)',
      passed: ctrlRes.ok || ctrlRes.status < 500,
      status: ctrlRes.ok || ctrlRes.status < 500 ? 'PASS' : 'FAIL',
      details: `Răspuns HTTPS ${ctrlRes.status} de la serverul oficial Zrok`,
      durationMs: Date.now() - t2,
    });
  } catch (err: any) {
    checks.push({
      id: 'controller',
      name: 'Conexiune Controller Zrok (api-v2.zrok.io)',
      passed: false,
      status: 'FAIL',
      details: `Eroare rețea spre api-v2.zrok.io: ${err?.message || 'timeout'}`,
      durationMs: Date.now() - t2,
    });
  }

  // 3. Vite + Express Host Header / Reverse Proxy compatibility check
  const t3 = Date.now();
  try {
    const diagAuthSettings = await loadZrokSettings();
    const diagBasicHeaders = getZrokBasicAuthHeader(diagAuthSettings.basicAuth);
    const [htmlRes, apiRes] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/`, {
        headers: { Host: 'zrok-test.shares.zrok.io', 'X-Forwarded-Proto': 'https', ...diagBasicHeaders },
        signal: AbortSignal.timeout(5000),
      }),
      fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Host: 'zrok-test.shares.zrok.io', 'X-Forwarded-Proto': 'https', ...diagBasicHeaders },
        signal: AbortSignal.timeout(5000),
      }),
    ]);
    const htmlBody = await htmlRes.text();
    const apiJson: any = await apiRes.json().catch(() => ({}));
    const ok = htmlRes.ok && htmlBody.includes('id="root"') && apiRes.ok && apiJson?.ok === true;
    checks.push({
      id: 'proxy_host',
      name: 'Compatibilitate Proxy & Host (*.shares.zrok.io)',
      passed: ok,
      status: ok ? 'PASS' : 'FAIL',
      details: ok
        ? 'Frontend Vite și API Express acceptă domeniile *.zrok.io (HTTP 200).'
        : `Frontend=${htmlRes.status}, API=${apiRes.status}`,
      durationMs: Date.now() - t3,
    });
  } catch (err: any) {
    checks.push({
      id: 'proxy_host',
      name: 'Compatibilitate Proxy & Host (*.shares.zrok.io)',
      passed: false,
      status: 'FAIL',
      details: err?.message || 'Eroare la verificarea locală HTTP proxy.',
      durationMs: Date.now() - t3,
    });
  }

  // 4. Local Zrok environment & token validity check
  const t4 = Date.now();
  try {
    await syncLocalEnvWithSettings();
  } catch {}
  const isEnabled = await checkZrokEnabled();
  let envValid = false;
  let envDetails = 'ZROK_TOKEN nu este setat în AI Studio Env — tunelul folosește automat Cloudflare Quick Tunnel fără configurare.';
  if (isEnabled) {
    const overview = await getOverviewJson();
    const localEnv = readLocalZrokEnv();
    if (overview) {
      envValid = true;
      const whatsOmniEnvs = overview.environments.filter((e) => e.description === ZROK_ENV_DESC);
      envDetails = `Token Zrok valid și sincronizat din server (${localEnv?.envZId || 'activ'}, medii server: ${whatsOmniEnvs.length}).`;
    } else {
      envDetails = 'Tokenul Zrok local este expirat; sistemul folosește automat failover Cloudflare.';
    }
  }
  checks.push({
    id: 'environment',
    name: 'Mediu Zrok & Token Cont',
    passed: envValid,
    status: envValid ? 'PASS' : isEnabled ? 'FAIL' : 'WARN',
    details: envDetails,
    durationMs: Date.now() - t4,
  });

  // 5. End-to-end live public URL reachability check (if tunnel is currently running)
  const t5 = Date.now();
  if (zrokRunning && zrokPublicUrl) {
    const normalizedLiveUrl = normalizeZrokUrl(zrokPublicUrl);
    const diagSettings = await loadZrokSettings();
    let lastLiveErr: any = null;
    let healthResult: { ok: boolean; status: number; body: any } | null = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        healthResult = await fetchPublicTunnelHealth(
          normalizedLiveUrl,
          activeTunnelProvider === 'zrok' ? getZrokBasicAuthHeader(diagSettings.basicAuth) : {}
        );
        if (healthResult.ok || attempt === 2) break;
      } catch (err: any) {
        lastLiveErr = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 2500));
        }
      }
    }

    if (healthResult) {
      checks.push({
        id: 'tunnel_live',
        name: 'Test End-to-End Link Public',
        passed: healthResult.ok,
        status: healthResult.ok ? 'PASS' : 'FAIL',
        details: healthResult.ok
          ? `Site-ul răspunde live prin internet la ${normalizedLiveUrl} (HTTP ${healthResult.status}).`
          : `Tunelul a returnat HTTP ${healthResult.status} la ${normalizedLiveUrl}`,
        durationMs: Date.now() - t5,
      });
    } else {
      checks.push({
        id: 'tunnel_live',
        name: 'Test End-to-End Link Public',
        passed: false,
        status: 'FAIL',
        details: `Nu s-a putut accesa ${normalizedLiveUrl}: ${lastLiveErr?.message || 'eroare'}`,
        durationMs: Date.now() - t5,
      });
    }
  } else {
    checks.push({
      id: 'tunnel_live',
      name: 'Test End-to-End Link Public Zrok',
      passed: false,
      status: 'WARN',
      details: envValid
        ? 'Tunelul este oprit momentan. Apasă "Pornește Site-ul prin Zrok" pentru a testa URL-ul public live.'
        : 'În așteptarea activării tokenului și pornirii tunelului public.',
      durationMs: Date.now() - t5,
    });
  }

  const hasFail = checks.some((c) => c.status === 'FAIL');
  const liveCheck = checks.find((c) => c.id === 'tunnel_live');
  let overallStatus: ZrokDiagnosticReport['overallStatus'] = 'READY';
  if (hasFail) {
    overallStatus = 'ISSUE';
  } else if (liveCheck?.status === 'PASS') {
    overallStatus = 'LIVE';
  } else if (!envValid) {
    overallStatus = 'NEEDS_TOKEN';
  }

  pushZrokLog(
    `Diagnostic Zrok finalizat: ${overallStatus} (${checks.filter((c) => c.status === 'PASS').length}/${checks.length} PASS)`
  );

  return {
    success: !hasFail,
    overallStatus,
    checkedAt: new Date().toISOString(),
    checks,
  };
}
