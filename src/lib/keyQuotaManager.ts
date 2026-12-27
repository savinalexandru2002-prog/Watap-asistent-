import crypto from 'crypto';
import { getSetting, setSetting } from '../db/settings.ts';
import { getBucharestDateKey } from './whatsappTrigger.ts';

const KEY_QUOTA_DB_KEY = 'ai_key_quota_counters_v1';

export interface KeyQuotaInfo {
  provider: string;
  model: string;
  keyMasked: string;
  requestsMinute: number;
  requestsDay: number;
  tokensMinute: number;
  tokensDay: number;
  limitRequestsMinute: number | null;
  limitRequestsDay: number | null;
  limitTokensMinute: number | null;
  cooldownUntil: number; // timestamp ms
  inCooldown: boolean;
  lastError: string | null;
  resetAtIso: string | null;
  resetAtLabel: string | null;
}

interface QuotaEntry {
  provider: string;
  model: string;
  keyId: string;
  reqMin: number;
  reqDay: number;
  tokMin: number;
  tokDay: number;
  limitReqMin: number | null;
  limitReqDay: number | null;
  limitTokMin: number | null;
  lastMinReset: number;
  lastDayReset: number;
  lastDayKey: string;
  cooldownUntil: number;
  lastError: string | null;
  resetAtIso: string | null;
  resetAtLabel: string | null;
}

const keyQuotaMap = new Map<string, QuotaEntry>();
let persistChain: Promise<any> = Promise.resolve();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let initialized = false;
let lastPruneAt = 0;

export function pruneStaleKeyQuotaEntries(now: number = Date.now(), force: boolean = false): number {
  if (!force && now - lastPruneAt < 60 * 60_000 && keyQuotaMap.size <= 300) return 0;
  lastPruneAt = now;
  let removed = 0;
  for (const [k, entry] of keyQuotaMap.entries()) {
    rollWindowsIfNeeded(entry, now);
    const isStale =
      entry.reqDay === 0 &&
      entry.tokDay === 0 &&
      entry.cooldownUntil <= now &&
      now - Math.max(entry.lastMinReset, entry.lastDayReset) > 7 * 86_400_000;
    if (isStale) {
      keyQuotaMap.delete(k);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Masks an API key using a one-way truncated SHA-256 fingerprint WITHOUT exposing
 * any real prefix or suffix characters of the key.
 */
export function maskApiKey(apiKey: string): string {
  const clean = String(apiKey || '').trim();
  if (!clean || clean === 'default' || clean === 'no-key') return 'fără-cheie';
  const digest = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 6);
  return `cheie-****#${digest}`;
}

function getStorageKey(provider: string, model: string, apiKey: string): string {
  const p = String(provider || 'unknown').trim().toLowerCase();
  const m = String(model || 'default').trim();
  const id = maskApiKey(apiKey);
  return `${p}::${m}::${id}`;
}

function formatHourLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function createEmptyEntry(provider: string, model: string, keyId: string, now: number): QuotaEntry {
  return {
    provider,
    model,
    keyId,
    reqMin: 0,
    reqDay: 0,
    tokMin: 0,
    tokDay: 0,
    limitReqMin: null,
    limitReqDay: null,
    limitTokMin: null,
    lastMinReset: now,
    lastDayReset: now,
    lastDayKey: getBucharestDateKey(new Date(now)),
    cooldownUntil: 0,
    lastError: null,
    resetAtIso: null,
    resetAtLabel: null,
  };
}

function rollWindowsIfNeeded(entry: QuotaEntry, now: number): void {
  if (now - entry.lastMinReset >= 60_000) {
    entry.reqMin = 0;
    entry.tokMin = 0;
    entry.lastMinReset = now;
  }
  const todayRo = getBucharestDateKey(new Date(now));
  const entryDayKey = entry.lastDayKey || getBucharestDateKey(new Date(entry.lastDayReset || now));
  if (entryDayKey !== todayRo || now - entry.lastDayReset >= 86_400_000) {
    entry.reqDay = 0;
    entry.tokDay = 0;
    entry.lastDayReset = now;
    entry.lastDayKey = todayRo;
  }
}

export async function flushKeyQuotasToDb(): Promise<boolean> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const snapshot = Array.from(keyQuotaMap.entries());
  const payload = JSON.stringify({ version: 1, savedAt: new Date().toISOString(), entries: snapshot });
  let ok = false;
  persistChain = persistChain.then(async () => {
    ok = await setSetting(KEY_QUOTA_DB_KEY, payload);
  }).catch(() => {
    ok = false;
  });
  await persistChain;
  return ok;
}

function schedulePersist(): void {
  pruneStaleKeyQuotaEntries();
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushKeyQuotasToDb();
  }, 150);
  if (typeof (persistTimer as any).unref === 'function') {
    (persistTimer as any).unref();
  }
}

export async function initKeyQuotaManager(): Promise<number> {
  try {
    const raw = await getSetting(KEY_QUOTA_DB_KEY);
    if (!raw) {
      initialized = true;
      return 0;
    }
    const parsed = JSON.parse(raw);
    const list: Array<[string, QuotaEntry]> = Array.isArray(parsed?.entries) ? parsed.entries : [];
    const now = Date.now();
    for (const pair of list) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [k, rawEntry] = pair;
      if (!k || !rawEntry || typeof rawEntry !== 'object') continue;
      const entry: QuotaEntry = {
        ...createEmptyEntry(
          String(rawEntry.provider || 'unknown'),
          String(rawEntry.model || 'default'),
          String(rawEntry.keyId || 'fără-cheie'),
          now
        ),
        reqMin: Math.max(0, Number(rawEntry.reqMin || 0)),
        reqDay: Math.max(0, Number(rawEntry.reqDay || 0)),
        tokMin: Math.max(0, Number(rawEntry.tokMin || 0)),
        tokDay: Math.max(0, Number(rawEntry.tokDay || 0)),
        limitReqMin: typeof rawEntry.limitReqMin === 'number' ? rawEntry.limitReqMin : null,
        limitReqDay: typeof rawEntry.limitReqDay === 'number' ? rawEntry.limitReqDay : null,
        limitTokMin: typeof rawEntry.limitTokMin === 'number' ? rawEntry.limitTokMin : null,
        lastMinReset: Number(rawEntry.lastMinReset || now),
        lastDayReset: Number(rawEntry.lastDayReset || now),
        lastDayKey: typeof rawEntry.lastDayKey === 'string' && rawEntry.lastDayKey
          ? rawEntry.lastDayKey
          : getBucharestDateKey(new Date(Number(rawEntry.lastDayReset || now))),
        cooldownUntil: Number(rawEntry.cooldownUntil || 0),
        lastError: rawEntry.lastError ? String(rawEntry.lastError) : null,
        resetAtIso: rawEntry.resetAtIso ? String(rawEntry.resetAtIso) : null,
        resetAtLabel: rawEntry.resetAtLabel ? String(rawEntry.resetAtLabel) : null,
      };
      rollWindowsIfNeeded(entry, now);
      // Prune stale inactive entries older than 7 days to keep DB key compact
      const isStale = entry.reqDay === 0 && entry.tokDay === 0 && entry.cooldownUntil <= now && (now - Number(rawEntry.lastMinReset || now)) > 7 * 86_400_000;
      if (!isStale) {
        const keyStr = String(k);
        const existing = keyQuotaMap.get(keyStr);
        if (existing) {
          rollWindowsIfNeeded(existing, now);
          const sameDay = existing.lastDayKey === entry.lastDayKey;
          keyQuotaMap.set(keyStr, {
            ...existing,
            reqMin: Math.max(existing.reqMin, entry.reqMin),
            reqDay: sameDay ? Math.max(existing.reqDay, entry.reqDay) : existing.reqDay,
            tokMin: Math.max(existing.tokMin, entry.tokMin),
            tokDay: sameDay ? Math.max(existing.tokDay, entry.tokDay) : existing.tokDay,
            limitReqMin: existing.limitReqMin ?? entry.limitReqMin,
            limitReqDay: existing.limitReqDay ?? entry.limitReqDay,
            limitTokMin: existing.limitTokMin ?? entry.limitTokMin,
            cooldownUntil: Math.max(existing.cooldownUntil, entry.cooldownUntil),
            lastError: existing.lastError || entry.lastError,
            resetAtIso: existing.resetAtIso || entry.resetAtIso,
            resetAtLabel: existing.resetAtLabel || entry.resetAtLabel,
          });
        } else {
          keyQuotaMap.set(keyStr, entry);
        }
      }
    }
    initialized = true;
    return keyQuotaMap.size;
  } catch {
    initialized = true;
    return 0;
  }
}

export function isKeyQuotaInitialized(): boolean {
  return initialized;
}

export function resetKeyQuotasForTest(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  keyQuotaMap.clear();
  initialized = false;
}

function getHeaderValue(headers: Headers | Record<string, string | string[] | undefined> | null | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') {
    const v = (headers as Headers).get(name);
    return v !== null ? String(v).trim() : null;
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && v !== undefined) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v).trim();
    }
  }
  return null;
}

export function parseRetryAfterSecondsFromHeaderOrText(
  retryAfterHeader?: string | null,
  errorMsg?: string | null,
  defaultSeconds: number = 60
): number {
  const hdr = String(retryAfterHeader || '').trim();
  if (hdr) {
    if (/^\d+(?:\.\d+)?$/.test(hdr)) {
      const n = Math.ceil(Number(hdr));
      if (Number.isFinite(n) && n > 0) return Math.min(86_400, n);
    }
    const parsedDate = Date.parse(hdr);
    if (!Number.isNaN(parsedDate)) {
      const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
      if (diffSec > 0) return Math.min(86_400, diffSec);
    }
  }
  const msg = String(errorMsg || '');
  const match = msg.match(/(?:retry[- ]after|retry in|try again in|reset in|wait)\s*(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hr|hours?)/i);
  if (match) {
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      if (unit.startsWith('h')) return Math.min(86_400, val * 3600);
      if (unit.startsWith('m')) return Math.min(86_400, val * 60);
      return Math.min(86_400, val);
    }
  }
  return Math.max(30, defaultSeconds);
}

function parseDurationToSeconds(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return null;
    // Heuristic: epoch timestamp in seconds > 1e9
    if (n > 1_000_000_000) {
      const diff = Math.ceil(n - Date.now() / 1000);
      return diff > 0 ? Math.min(86_400, diff) : null;
    }
    return Math.min(86_400, Math.ceil(n));
  }
  let total = 0;
  const h = s.match(/(\d+(?:\.\d+)?)h/);
  const m = s.match(/(\d+(?:\.\d+)?)m(?!s)/);
  const sec = s.match(/(\d+(?:\.\d+)?)s/);
  if (h) total += Number(h[1]) * 3600;
  if (m) total += Number(m[1]) * 60;
  if (sec) total += Number(sec[1]);
  return total > 0 ? Math.min(86_400, Math.ceil(total)) : null;
}

/**
 * Learns rate-limit ceilings and reset times directly from HTTP response headers
 * (Retry-After, x-ratelimit-limit-requests, x-ratelimit-remaining-requests, x-ratelimit-reset-requests,
 *  x-ratelimit-limit-tokens, x-ratelimit-remaining-tokens, ratelimit-limit, ratelimit-remaining, ratelimit-reset).
 */
export function learnRateLimitFromHeaders(
  provider: string,
  model: string,
  apiKey: string,
  headers: Headers | Record<string, string | string[] | undefined> | null | undefined,
  statusCode?: number
): { retryAfterSeconds: number | null; learnedLimit: boolean } {
  if (!headers) return { retryAfterSeconds: null, learnedLimit: false };

  const k = getStorageKey(provider, model, apiKey);
  const now = Date.now();
  let entry = keyQuotaMap.get(k);
  if (!entry) {
    entry = createEmptyEntry(provider.toLowerCase(), model, maskApiKey(apiKey), now);
    keyQuotaMap.set(k, entry);
  }
  rollWindowsIfNeeded(entry, now);

  let learnedLimit = false;
  const limReq =
    getHeaderValue(headers, 'x-ratelimit-limit-requests') ||
    getHeaderValue(headers, 'ratelimit-limit');
  if (limReq && /^\d+$/.test(limReq)) {
    entry.limitReqMin = Number(limReq);
    learnedLimit = true;
  }

  const limReqDay = getHeaderValue(headers, 'x-ratelimit-limit-requests-day');
  if (limReqDay && /^\d+$/.test(limReqDay)) {
    entry.limitReqDay = Number(limReqDay);
    learnedLimit = true;
  }

  const limTok = getHeaderValue(headers, 'x-ratelimit-limit-tokens');
  if (limTok && /^\d+$/.test(limTok)) {
    entry.limitTokMin = Number(limTok);
    learnedLimit = true;
  }

  const remReq =
    getHeaderValue(headers, 'x-ratelimit-remaining-requests') ||
    getHeaderValue(headers, 'ratelimit-remaining');
  const remTok = getHeaderValue(headers, 'x-ratelimit-remaining-tokens');

  const retryAfterRaw = getHeaderValue(headers, 'retry-after');
  const resetReqRaw =
    getHeaderValue(headers, 'x-ratelimit-reset-requests') ||
    getHeaderValue(headers, 'ratelimit-reset') ||
    getHeaderValue(headers, 'x-ratelimit-reset');

  let retrySec: number | null = null;
  if (retryAfterRaw) {
    retrySec = parseRetryAfterSecondsFromHeaderOrText(retryAfterRaw, null, 60);
  } else if (resetReqRaw) {
    retrySec = parseDurationToSeconds(resetReqRaw);
  }

  // If provider reports 0 remaining requests/tokens or 429, pause ONLY this key until reset time
  const reqExhausted = remReq !== null && /^\d+$/.test(remReq) && Number(remReq) <= 0;
  const tokExhausted = remTok !== null && /^\d+$/.test(remTok) && Number(remTok) <= 0;
  if (statusCode === 429 || reqExhausted || tokExhausted) {
    const waitSec = retrySec ?? 60;
    entry.cooldownUntil = now + waitSec * 1000;
    entry.resetAtIso = new Date(entry.cooldownUntil).toISOString();
    entry.resetAtLabel = formatHourLabel(entry.cooldownUntil);
    entry.lastError = statusCode === 429 ? 'HTTP 429 limită atinsă' : 'Cotă rămasă 0 din antet';
    learnedLimit = true;
  } else if (retrySec !== null && entry.resetAtLabel === null) {
    entry.resetAtIso = new Date(now + retrySec * 1000).toISOString();
    entry.resetAtLabel = formatHourLabel(now + retrySec * 1000);
  }

  keyQuotaMap.set(k, entry);
  schedulePersist();
  return { retryAfterSeconds: retrySec, learnedLimit };
}

export function setKeyQuotaLimits(
  provider: string,
  model: string,
  apiKey: string,
  limits: { limitReqMin?: number | null; limitReqDay?: number | null; limitTokMin?: number | null }
): void {
  const k = getStorageKey(provider, model, apiKey);
  const now = Date.now();
  const entry = keyQuotaMap.get(k) || createEmptyEntry(provider.toLowerCase(), model, maskApiKey(apiKey), now);
  if (limits.limitReqMin !== undefined) entry.limitReqMin = limits.limitReqMin;
  if (limits.limitReqDay !== undefined) entry.limitReqDay = limits.limitReqDay;
  if (limits.limitTokMin !== undefined) entry.limitTokMin = limits.limitTokMin;
  keyQuotaMap.set(k, entry);
  schedulePersist();
}

export function estimateTokensFromStrings(input: string = '', output: string = ''): number {
  const chars = String(input || '').length + String(output || '').length;
  return Math.max(1, Math.ceil(chars / 4));
}

export function recordKeyUsage(provider: string, model: string, apiKey: string, tokens: number = 0): void {
  const k = getStorageKey(provider, model, apiKey);
  const now = Date.now();
  const entry = keyQuotaMap.get(k) || createEmptyEntry(provider.toLowerCase(), model, maskApiKey(apiKey), now);
  rollWindowsIfNeeded(entry, now);

  entry.reqMin += 1;
  entry.reqDay += 1;
  entry.tokMin += Math.max(0, Math.floor(tokens));
  entry.tokDay += Math.max(0, Math.floor(tokens));

  keyQuotaMap.set(k, entry);
  schedulePersist();
}

export function recordKeyCooldown(
  provider: string,
  model: string,
  apiKey: string,
  errorMsg: string,
  retryAfterSeconds: number = 60,
  retryAfterHeader?: string | null
): void {
  const k = getStorageKey(provider, model, apiKey);
  const now = Date.now();
  const parsedSec = parseRetryAfterSecondsFromHeaderOrText(retryAfterHeader, errorMsg, retryAfterSeconds);
  const cooldownUntil = now + Math.max(10, parsedSec) * 1000;
  const resetAtIso = new Date(cooldownUntil).toISOString();
  const resetLabel = formatHourLabel(cooldownUntil);

  const entry = keyQuotaMap.get(k) || createEmptyEntry(provider.toLowerCase(), model, maskApiKey(apiKey), now);
  rollWindowsIfNeeded(entry, now);
  entry.cooldownUntil = cooldownUntil;
  entry.lastError = String(errorMsg || 'HTTP 429').slice(0, 160);
  entry.resetAtIso = resetAtIso;
  entry.resetAtLabel = resetLabel;

  keyQuotaMap.set(k, entry);
  schedulePersist();
}

export function isKeyAvailable(provider: string, model: string, apiKey: string, now: number = Date.now()): boolean {
  const k = getStorageKey(provider, model, apiKey);
  const entry = keyQuotaMap.get(k);
  if (!entry) return true;
  rollWindowsIfNeeded(entry, now);
  if (now < entry.cooldownUntil) return false;
  if (entry.limitReqMin !== null && entry.reqMin >= entry.limitReqMin) return false;
  if (entry.limitReqDay !== null && entry.reqDay >= entry.limitReqDay) return false;
  if (entry.limitTokMin !== null && entry.tokMin >= entry.limitTokMin) return false;
  return true;
}

export function getKeyResetLabel(provider: string, model: string, apiKey: string, now: number = Date.now()): string | null {
  const k = getStorageKey(provider, model, apiKey);
  const entry = keyQuotaMap.get(k);
  if (!entry) return null;
  if (now < entry.cooldownUntil && entry.resetAtLabel) return entry.resetAtLabel;
  if (entry.limitReqMin !== null && entry.reqMin >= entry.limitReqMin) {
    return formatHourLabel(entry.lastMinReset + 60_000);
  }
  if (entry.limitReqDay !== null && entry.reqDay >= entry.limitReqDay) {
    return formatHourLabel(entry.lastDayReset + 86_400_000);
  }
  return null;
}

export function getEarliestAiResetLabel(now: number = Date.now()): string | null {
  let earliest = Infinity;
  for (const entry of keyQuotaMap.values()) {
    if (entry.cooldownUntil > now && entry.cooldownUntil < earliest) {
      earliest = entry.cooldownUntil;
    }
  }
  if (!Number.isFinite(earliest)) return null;
  return formatHourLabel(earliest);
}

export function getKeyDiagnosticsList(now: number = Date.now()): KeyQuotaInfo[] {
  pruneStaleKeyQuotaEntries(now);
  const out: KeyQuotaInfo[] = [];
  for (const entry of keyQuotaMap.values()) {
    rollWindowsIfNeeded(entry, now);
    const inCooldown = now < entry.cooldownUntil;
    const minFull = entry.limitReqMin !== null && entry.reqMin >= entry.limitReqMin;
    const dayFull = entry.limitReqDay !== null && entry.reqDay >= entry.limitReqDay;
    const computedReset = inCooldown
      ? entry.resetAtLabel
      : minFull
      ? formatHourLabel(entry.lastMinReset + 60_000)
      : dayFull
      ? formatHourLabel(entry.lastDayReset + 86_400_000)
      : null;

    out.push({
      provider: entry.provider,
      model: entry.model,
      keyMasked: entry.keyId,
      requestsMinute: entry.reqMin,
      requestsDay: entry.reqDay,
      tokensMinute: entry.tokMin,
      tokensDay: entry.tokDay,
      limitRequestsMinute: entry.limitReqMin,
      limitRequestsDay: entry.limitReqDay,
      limitTokensMinute: entry.limitTokMin,
      cooldownUntil: entry.cooldownUntil,
      inCooldown: inCooldown || minFull || dayFull,
      lastError: entry.lastError,
      resetAtIso: inCooldown ? entry.resetAtIso : null,
      resetAtLabel: computedReset,
    });
  }
  return out;
}
