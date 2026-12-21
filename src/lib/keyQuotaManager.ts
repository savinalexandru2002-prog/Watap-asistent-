import { getSetting, setSetting } from '../db/settings.ts';

export interface KeyQuotaInfo {
  provider: string;
  model: string;
  keyMasked: string;
  requestsMinute: number;
  requestsDay: number;
  tokensMinute: number;
  tokensDay: number;
  cooldownUntil: number; // timestamp ms
  lastError: string | null;
  resetAtLabel: string | null;
}

interface QuotaEntry {
  reqMin: number;
  reqDay: number;
  tokMin: number;
  tokDay: number;
  lastMinReset: number;
  lastDayReset: number;
  cooldownUntil: number;
  lastError: string | null;
  resetAtLabel: string | null;
}

const keyQuotaMap = new Map<string, QuotaEntry>();

export function resetKeyQuotasForTest(): void {
  keyQuotaMap.clear();
}

export function maskApiKey(apiKey: string): string {
  if (!apiKey || apiKey.length < 8) return '****...****';
  return `****...${apiKey.slice(-4)}`;
}

function getKeyKey(provider: string, model: string, apiKey: string): string {
  const masked = maskApiKey(apiKey);
  return `${provider}:${model}:${masked}`;
}

export function recordKeyUsage(provider: string, model: string, apiKey: string, tokens: number = 0): void {
  const k = getKeyKey(provider, model, apiKey);
  const now = Date.now();
  let entry = keyQuotaMap.get(k);
  if (!entry) {
    entry = {
      reqMin: 0,
      reqDay: 0,
      tokMin: 0,
      tokDay: 0,
      lastMinReset: now,
      lastDayReset: now,
      cooldownUntil: 0,
      lastError: null,
      resetAtLabel: null,
    };
  }

  if (now - entry.lastMinReset > 60_000) {
    entry.reqMin = 0;
    entry.tokMin = 0;
    entry.lastMinReset = now;
  }
  if (now - entry.lastDayReset > 86_400_000) {
    entry.reqDay = 0;
    entry.tokDay = 0;
    entry.lastDayReset = now;
  }

  entry.reqMin += 1;
  entry.reqDay += 1;
  entry.tokMin += Math.max(0, tokens);
  entry.tokDay += Math.max(0, tokens);

  keyQuotaMap.set(k, entry);
}

export function recordKeyCooldown(provider: string, model: string, apiKey: string, errorMsg: string, retryAfterSeconds: number = 300): void {
  const k = getKeyKey(provider, model, apiKey);
  const now = Date.now();

  let parsedSec = retryAfterSeconds;
  const match = errorMsg.match(/(?:retry[- ]after|in|wait)\s+(\d+)\s*(?:s|sec|seconds?|m|min)/i);
  if (match) {
    const val = Number(match[1]);
    if (!isNaN(val) && val > 0) {
      parsedSec = errorMsg.includes('m') || errorMsg.includes('min') ? val * 60 : val;
    }
  }

  const cooldownUntil = now + Math.max(30, parsedSec) * 1000;
  const resetLabel = new Date(cooldownUntil).toLocaleTimeString('ro-RO', { hour12: false });

  let entry = keyQuotaMap.get(k);
  if (!entry) {
    entry = {
      reqMin: 0,
      reqDay: 0,
      tokMin: 0,
      tokDay: 0,
      lastMinReset: now,
      lastDayReset: now,
      cooldownUntil,
      lastError: errorMsg,
      resetAtLabel: resetLabel,
    };
  } else {
    entry.cooldownUntil = cooldownUntil;
    entry.lastError = errorMsg;
    entry.resetAtLabel = resetLabel;
  }

  keyQuotaMap.set(k, entry);
}

export function isKeyAvailable(provider: string, model: string, apiKey: string): boolean {
  const k = getKeyKey(provider, model, apiKey);
  const entry = keyQuotaMap.get(k);
  if (!entry) return true;
  if (Date.now() < entry.cooldownUntil) return false;
  return true;
}

export function getKeyDiagnosticsList(): KeyQuotaInfo[] {
  const out: KeyQuotaInfo[] = [];
  const now = Date.now();
  for (const [k, entry] of keyQuotaMap.entries()) {
    const parts = k.split(':');
    const provider = parts[0] || 'unknown';
    const model = parts[1] || 'unknown';
    const keyMasked = parts.slice(2).join(':') || '****...****';
    const inCooldown = now < entry.cooldownUntil;
    out.push({
      provider,
      model,
      keyMasked,
      requestsMinute: entry.reqMin,
      requestsDay: entry.reqDay,
      tokensMinute: entry.tokMin,
      tokensDay: entry.tokDay,
      cooldownUntil: entry.cooldownUntil,
      lastError: entry.lastError,
      resetAtLabel: inCooldown ? entry.resetAtLabel : null,
    });
  }
  return out;
}
