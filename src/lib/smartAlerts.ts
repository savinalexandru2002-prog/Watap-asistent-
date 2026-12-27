import { getSetting, setSetting } from '../db/settings.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { formatRomaniaHour } from './romaniaClock.ts';

const SMART_ALERTS_DB_KEY = 'smart_alerts_state_v1';

export interface SmartAlertEvent {
  shouldNotify: boolean;
  type: 'alert' | 'recovery' | 'suppressed';
  causeKey: string;
  code: string;
  hour: string;
  message: string;
}

interface ActiveAlertState {
  scope: string;
  causeKey: string;
  code: string;
  summary: string;
  suggestion: string;
  alertedAt: string;
  alertedHour: string;
}

const activeAlerts = new Map<string, ActiveAlertState>();

function normalizeKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export async function flushSmartAlertsToDb(): Promise<boolean> {
  try {
    const rows = Array.from(activeAlerts.entries()).map(([scope, st]) => ({ ...st, scope }));
    return await setSetting(SMART_ALERTS_DB_KEY, JSON.stringify(rows));
  } catch {
    return false;
  }
}

export async function initSmartAlerts(): Promise<number> {
  try {
    const raw = await getSetting(SMART_ALERTS_DB_KEY);
    if (!raw) return activeAlerts.size;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const scope = String(item.scope || '').toLowerCase().trim();
        if (!scope || activeAlerts.has(scope)) continue;
        activeAlerts.set(scope, {
          scope,
          causeKey: redactSecretsBeforeAi(String(item.causeKey || 'unknown')).slice(0, 100),
          code: redactSecretsBeforeAi(String(item.code || 'eroare')).slice(0, 40),
          summary: redactSecretsBeforeAi(String(item.summary || '')).slice(0, 180),
          suggestion: redactSecretsBeforeAi(String(item.suggestion || '')).slice(0, 180),
          alertedAt: String(item.alertedAt || new Date().toISOString()),
          alertedHour: String(item.alertedHour || ''),
        });
      }
    }
  } catch {}
  return activeAlerts.size;
}

export function resetSmartAlertsForTest(): void {
  activeAlerts.clear();
}

export function getActiveSmartAlerts(): ActiveAlertState[] {
  return Array.from(activeAlerts.values());
}

/**
 * Deduplicates failure alerts per scope (e.g. 'ai', 'media', 'whatsapp', 'tunnel'):
 * - Same causeKey + code stays silent until it recovers or changes (even across restarts!).
 * - Error description wording changes do NOT re-trigger an alert if causeKey + code match.
 * - Independent of Bau Pause and Experiment Pause.
 */
export function evaluateSmartAlert(params: {
  scope: string;
  causeKey: string;
  code: string;
  whatBroke: string;
  whatOwnerCanDo: string;
  now?: Date;
}): SmartAlertEvent {
  const scope = String(params.scope || 'system').toLowerCase().trim();
  const safeCause = redactSecretsBeforeAi(String(params.causeKey || 'unknown')).slice(0, 100);
  const safeCode = redactSecretsBeforeAi(String(params.code || 'eroare')).slice(0, 40);
  const safeWhat = redactSecretsBeforeAi(String(params.whatBroke || 'Serviciu indisponibil')).slice(0, 180);
  const safeDo = redactSecretsBeforeAi(String(params.whatOwnerCanDo || 'Verifică /status sau cota furnizorului.')).slice(0, 180);
  const now = params.now || new Date();
  const hour = formatRomaniaHour(now);

  const prev = activeAlerts.get(scope);
  if (prev && normalizeKey(prev.causeKey) === normalizeKey(safeCause) && normalizeKey(prev.code) === normalizeKey(safeCode)) {
    return {
      shouldNotify: false,
      type: 'suppressed',
      causeKey: safeCause,
      code: safeCode,
      hour,
      message: '',
    };
  }

  activeAlerts.set(scope, {
    scope,
    causeKey: safeCause,
    code: safeCode,
    summary: safeWhat,
    suggestion: safeDo,
    alertedAt: now.toISOString(),
    alertedHour: hour,
  });
  void flushSmartAlertsToDb();

  const message = [
    `🚨 Alertă (${scope}) la ${hour} · cod: ${safeCode}`,
    `Ce s-a stricat: ${safeWhat}`,
    `Ce poți face: ${safeDo}`,
  ].join('\n');

  return {
    shouldNotify: true,
    type: 'alert',
    causeKey: safeCause,
    code: safeCode,
    hour,
    message,
  };
}

export function rollbackSmartAlertOnDeliveryFailure(scope: string): void {
  const cleanScope = String(scope || 'system').toLowerCase().trim();
  if (activeAlerts.delete(cleanScope)) {
    void flushSmartAlertsToDb();
  }
}

/**
 * Announces recovery ONCE when a previously alerted scope becomes healthy again.
 */
export function evaluateSmartRecovery(params: {
  scope: string;
  summary?: string;
  now?: Date;
}): SmartAlertEvent & { previousState?: ActiveAlertState } {
  const scope = String(params.scope || 'system').toLowerCase().trim();
  const prev = activeAlerts.get(scope);
  const now = params.now || new Date();
  const hour = formatRomaniaHour(now);

  if (!prev) {
    return {
      shouldNotify: false,
      type: 'suppressed',
      causeKey: '',
      code: '200',
      hour,
      message: '',
    };
  }

  activeAlerts.delete(scope);
  void flushSmartAlertsToDb();
  const safeSummary = redactSecretsBeforeAi(
    String(params.summary || `Serviciul ${scope} și-a revenit și răspunde normal.`)
  ).slice(0, 180);

  return {
    shouldNotify: true,
    type: 'recovery',
    causeKey: prev.causeKey,
    code: 'OK',
    hour,
    message: `✅ Revenire (${scope}) la ${hour}: ${safeSummary}`,
    previousState: prev,
  };
}

export function restoreSmartAlertOnRecoveryFailure(previousState?: ActiveAlertState): void {
  if (!previousState || !previousState.scope) return;
  activeAlerts.set(previousState.scope, previousState);
  void flushSmartAlertsToDb();
}
