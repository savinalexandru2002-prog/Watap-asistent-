import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { formatRomaniaHour } from './romaniaClock.ts';

export interface SmartAlertEvent {
  shouldNotify: boolean;
  type: 'alert' | 'recovery' | 'suppressed';
  causeKey: string;
  code: string;
  hour: string;
  message: string;
}

interface ActiveAlertState {
  causeKey: string;
  code: string;
  summary: string;
  suggestion: string;
  alertedAt: string;
  alertedHour: string;
}

const activeAlerts = new Map<string, ActiveAlertState>();

export function resetSmartAlertsForTest(): void {
  activeAlerts.clear();
}

export function getActiveSmartAlerts(): ActiveAlertState[] {
  return Array.from(activeAlerts.values());
}

/**
 * Deduplicates failure alerts per scope (e.g. 'ai', 'media', 'whatsapp', 'tunnel'):
 * - Same causeKey + code stays silent until it recovers or changes.
 * - A new causeKey fires a new alert with code, Romania hour, and simple owner action.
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
  if (prev && prev.causeKey === safeCause && prev.code === safeCode) {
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
    causeKey: safeCause,
    code: safeCode,
    summary: safeWhat,
    suggestion: safeDo,
    alertedAt: now.toISOString(),
    alertedHour: hour,
  });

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

/**
 * Announces recovery ONCE when a previously alerted scope becomes healthy again.
 */
export function evaluateSmartRecovery(params: {
  scope: string;
  summary?: string;
  now?: Date;
}): SmartAlertEvent {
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
  };
}
