import { getSetting, setSetting } from '../db/settings.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { getRomaniaClockSnapshot } from './romaniaClock.ts';

const DIGEST_CFG_DB_KEY = 'morning_digest_config_v1';

export interface MorningDigestConfig {
  enabled: boolean;
  timeHHMM: string; // Europe/Bucharest HH:MM, default '08:00'
  lastSentDateKey: string | null;
  stoppedByOwner?: boolean;
}

export interface MorningDigestSnapshotData {
  healthSummary: string;
  whatsappStatus: string;
  tunnelStatus: string;
  keyQuotas: Array<{ provider: string; model: string; keyMasked: string; requestsDay: number; inCooldown: boolean; resetAtLabel: string | null }>;
  unreadImportantCount: number;
  pendingBauCount: number;
  experimentEnabled: boolean;
  experimentRounds: number;
  now?: Date;
}

let config: MorningDigestConfig = {
  enabled: true,
  timeHHMM: '08:00',
  lastSentDateKey: null,
  stoppedByOwner: false,
};
let lastDigestPersistOk = true;
let digestDirty = false;

async function persistDigestConfig(): Promise<boolean> {
  try {
    const res = await setSetting(DIGEST_CFG_DB_KEY, JSON.stringify(config));
    lastDigestPersistOk = res !== false;
    return lastDigestPersistOk;
  } catch {
    lastDigestPersistOk = false;
    return false;
  }
}

export function wasLastDigestPersistOk(): boolean {
  return lastDigestPersistOk;
}

export function resetMorningDigestForTest(): void {
  config = { enabled: true, timeHHMM: '08:00', lastSentDateKey: null, stoppedByOwner: false };
  lastDigestPersistOk = true;
  digestDirty = false;
}

export async function initMorningDigestConfig(): Promise<MorningDigestConfig> {
  try {
    const raw = await getSetting(DIGEST_CFG_DB_KEY);
    if (raw && !digestDirty) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        config = {
          enabled: parsed.enabled !== false,
          timeHHMM: validateHHMM(parsed.timeHHMM) || '08:00',
          lastSentDateKey: typeof parsed.lastSentDateKey === 'string' ? parsed.lastSentDateKey : null,
          stoppedByOwner: Boolean(parsed.stoppedByOwner || parsed.enabled === false),
        };
      }
    }
  } catch {}
  return { ...config };
}

export function validateHHMM(raw: unknown): string | null {
  const m = String(raw ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function getMorningDigestConfig(): MorningDigestConfig {
  return { ...config };
}

export async function setMorningDigestTime(timeHHMM: string): Promise<{ ok: boolean; config: MorningDigestConfig; persisted?: boolean; error?: string }> {
  const valid = validateHHMM(timeHHMM);
  if (!valid) {
    return { ok: false, config: getMorningDigestConfig(), persisted: true, error: 'Ora invalidă. Folosește formatul HH:MM (ex: 08:00).' };
  }
  digestDirty = true;
  config.timeHHMM = valid;
  config.enabled = true;
  config.stoppedByOwner = false;
  const persisted = await persistDigestConfig();
  return { ok: true, config: getMorningDigestConfig(), persisted };
}

export async function setMorningDigestEnabled(enabled: boolean): Promise<MorningDigestConfig> {
  digestDirty = true;
  config.enabled = Boolean(enabled);
  config.stoppedByOwner = !config.enabled;
  await persistDigestConfig();
  return getMorningDigestConfig();
}

export function shouldSendScheduledDigest(now: Date = new Date()): boolean {
  if (!config.enabled) return false;
  const clock = getRomaniaClockSnapshot(now, config.timeHHMM, config.enabled);
  if (config.lastSentDateKey === clock.dateKey) return false;
  // Catch-up: send at scheduled time OR at first startup later on the same day if the server was offline
  return clock.hhmm >= config.timeHHMM;
}

export async function markDigestSentForDate(now: Date = new Date()): Promise<void> {
  digestDirty = true;
  const clock = getRomaniaClockSnapshot(now, config.timeHHMM, config.enabled);
  config.lastSentDateKey = clock.dateKey;
  await persistDigestConfig();
}

/**
 * Pure non-AI morning digest builder — always works even when AI quota is completely exhausted.
 */
export function buildMorningDigestText(data: MorningDigestSnapshotData): string {
  const clock = getRomaniaClockSnapshot(data.now || new Date(), config.timeHHMM, config.enabled);
  const quotaLines =
    data.keyQuotas.length > 0
      ? data.keyQuotas.slice(0, 8).map((k) => {
          const resetPart = k.inCooldown && k.resetAtLabel ? ` · revine la ${k.resetAtLabel}` : '';
          const statePart = k.inCooldown ? 'PAUZĂ' : 'OK';
          return `  • ${k.provider}/${k.model} (${k.keyMasked}): ${k.requestsDay} cereri azi · ${statePart}${resetPart}`;
        })
      : ['  • Nicio cheie folosită încă azi.'];

  const lines = [
    `☀️ Rezumat de dimineață (${clock.dayName}, ${clock.dateRo} · ${clock.hhmm} ora României)`,
    `Sănătate: ${redactSecretsBeforeAi(data.healthSummary)}`,
    `WhatsApp: ${redactSecretsBeforeAi(data.whatsappStatus)}`,
    `Tunel: ${redactSecretsBeforeAi(data.tunnelStatus)}`,
    `Regim: ${clock.regimeLabel} (${clock.switchCountdownLabel})`,
    `Cotă per cheie:`,
    ...quotaLines,
    `Mesaje importante necitite: ${data.unreadImportantCount}`,
    `Propuneri Bau în așteptare: ${data.pendingBauCount}`,
    `Experimentul clasei: ${data.experimentEnabled ? 'PORNIT' : 'PAUZĂ'} (${data.experimentRounds} runde)`,
    `Program rezumat: ${config.enabled ? `activ la ${config.timeHHMM}` : 'oprit'}`,
  ];
  return lines.join('\n');
}
