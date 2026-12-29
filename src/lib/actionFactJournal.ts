import { getSetting, setSetting } from '../db/settings.ts';
import { redactSecretsBeforeAi, redactJournalText } from './secretRedactor.ts';

const ANSWER_AUDIT_DB_KEY = 'ai_answer_audit_journal_v1';
const FACT_JOURNAL_DB_KEY = 'ai_fact_audit_journal_v1';

export interface AnswerAuditItem {
  id: string;
  timestamp: string;
  provider: string; // Real provider id: gemini, github, groq, claude, openrouter, opensource, etc.
  model: string;
  durationMs: number;
  statusCode: number;
  profile: string; // rapid | destept | poze | media | creatie
}

export interface FactAuditItem {
  id: string;
  timestamp: string;
  actor: string; // Bau, Clasa AI, Remy, Proprietar, Experiment
  toolName: string;
  resultSummary: string;
}

let answerHistory: AnswerAuditItem[] = [];
let factJournal: FactAuditItem[] = [];
let answerPersistTimer: ReturnType<typeof setTimeout> | null = null;
let factPersistTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleAnswerPersist(): void {
  if (answerPersistTimer) return;
  answerPersistTimer = setTimeout(() => {
    answerPersistTimer = null;
    void setSetting(ANSWER_AUDIT_DB_KEY, JSON.stringify(answerHistory.slice(0, 120))).catch(() => {});
  }, 150);
  if (typeof (answerPersistTimer as any).unref === 'function') {
    (answerPersistTimer as any).unref();
  }
}

function scheduleFactPersist(): void {
  if (factPersistTimer) return;
  factPersistTimer = setTimeout(() => {
    factPersistTimer = null;
    void setSetting(FACT_JOURNAL_DB_KEY, JSON.stringify(factJournal.slice(0, 120))).catch(() => {});
  }, 150);
  if (typeof (factPersistTimer as any).unref === 'function') {
    (factPersistTimer as any).unref();
  }
}

export async function flushJournalsToDb(): Promise<{ answersOk: boolean; factsOk: boolean }> {
  if (answerPersistTimer) {
    clearTimeout(answerPersistTimer);
    answerPersistTimer = null;
  }
  if (factPersistTimer) {
    clearTimeout(factPersistTimer);
    factPersistTimer = null;
  }
  const [answersOk, factsOk] = await Promise.all([
    setSetting(ANSWER_AUDIT_DB_KEY, JSON.stringify(answerHistory.slice(0, 120))).catch(() => false),
    setSetting(FACT_JOURNAL_DB_KEY, JSON.stringify(factJournal.slice(0, 120))).catch(() => false),
  ]);
  return { answersOk, factsOk };
}

export async function initActionFactJournal(): Promise<{ answersLoaded: number; factsLoaded: number }> {
  let answersLoaded = 0;
  let factsLoaded = 0;
  try {
    const rawAns = await getSetting(ANSWER_AUDIT_DB_KEY);
    if (rawAns) {
      const parsed = JSON.parse(rawAns);
      if (Array.isArray(parsed)) {
        const dbAns = parsed.filter((x) => x && typeof x === 'object' && x.provider);
        const existingIds = new Set(answerHistory.map((x) => x.id));
        answerHistory = [...answerHistory, ...dbAns.filter((x) => !existingIds.has(x.id))].slice(0, 120);
        answersLoaded = dbAns.length;
      }
    }
  } catch {}
  try {
    const rawFacts = await getSetting(FACT_JOURNAL_DB_KEY);
    if (rawFacts) {
      const parsed = JSON.parse(rawFacts);
      if (Array.isArray(parsed)) {
        const dbFacts = parsed.filter((x) => x && typeof x === 'object' && x.toolName);
        const existingIds = new Set(factJournal.map((x) => x.id));
        factJournal = [...factJournal, ...dbFacts.filter((x) => !existingIds.has(x.id))].slice(0, 120);
        factsLoaded = dbFacts.length;
      }
    }
  } catch {}
  return { answersLoaded, factsLoaded };
}

export function resetJournalsForTest(): void {
  if (answerPersistTimer) {
    clearTimeout(answerPersistTimer);
    answerPersistTimer = null;
  }
  if (factPersistTimer) {
    clearTimeout(factPersistTimer);
    factPersistTimer = null;
  }
  answerHistory = [];
  factJournal = [];
}

export function recordAnswerAudit(item: Omit<AnswerAuditItem, 'id' | 'timestamp'>): AnswerAuditItem {
  const safeProvider = redactSecretsBeforeAi(String(item.provider || 'necunoscut')).slice(0, 60);
  const safeModel = redactSecretsBeforeAi(String(item.model || 'necunoscut')).slice(0, 100);
  const safeProfile = redactSecretsBeforeAi(String(item.profile || 'rapid')).slice(0, 40);
  const entry: AnswerAuditItem = {
    id: `ans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    provider: safeProvider,
    model: safeModel,
    durationMs: Math.max(0, Math.round(Number(item.durationMs || 0))),
    statusCode: Math.round(Number(item.statusCode || 0)),
    profile: safeProfile,
  };
  answerHistory.unshift(entry);
  if (answerHistory.length > 120) answerHistory.pop();
  scheduleAnswerPersist();
  return entry;
}

export function recordFactJournal(item: Omit<FactAuditItem, 'id' | 'timestamp'>): FactAuditItem;
export function recordFactJournal(actor: string, toolName: string, resultSummary: string): FactAuditItem;
export function recordFactJournal(
  actorOrItem: string | Omit<FactAuditItem, 'id' | 'timestamp'>,
  toolName?: string,
  resultSummary?: string
): FactAuditItem {
  const item =
    typeof actorOrItem === 'string'
      ? { actor: actorOrItem, toolName: toolName || 'unealta', resultSummary: resultSummary || '' }
      : actorOrItem;
  const entry: FactAuditItem = {
    id: `fact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: redactJournalText(String(item.actor || 'Sistem')).slice(0, 80),
    toolName: redactJournalText(String(item.toolName || 'unealta')).slice(0, 80),
    resultSummary: redactJournalText(String(item.resultSummary || '')).slice(0, 220),
  };
  factJournal.unshift(entry);
  if (factJournal.length > 120) factJournal.pop();
  scheduleFactPersist();
  return entry;
}

export function getAnswerHistory(limit: number = 30): AnswerAuditItem[] {
  return answerHistory.slice(0, Math.max(1, limit)).map((a) => ({
    ...a,
    provider: redactJournalText(a.provider),
    model: redactJournalText(a.model),
    profile: redactJournalText(a.profile),
  }));
}

export function getAnswerHistoryByProvider(limitPerProvider: number = 5): Record<string, AnswerAuditItem[]> {
  const grouped: Record<string, AnswerAuditItem[]> = {};
  for (const item of answerHistory) {
    const key = redactJournalText(item.provider).toLowerCase();
    if (!grouped[key]) grouped[key] = [];
    if (grouped[key].length < limitPerProvider) {
      grouped[key].push(item);
    }
  }
  return grouped;
}

export function getFactJournal(limit: number = 30): FactAuditItem[] {
  return factJournal.slice(0, Math.max(1, limit)).map((f) => ({
    ...f,
    actor: redactJournalText(f.actor),
    toolName: redactJournalText(f.toolName),
    resultSummary: redactJournalText(f.resultSummary),
  }));
}

export function formatFactJournalForTelegram(limit: number = 12): string {
  const items = getFactJournal(limit);
  if (items.length === 0) return 'ℹ️ Caietul de fapte este gol momentan.';
  const lines = items.map((f, idx) => {
    const hhmm = new Date(f.timestamp).toLocaleTimeString('ro-RO', {
      timeZone: 'Europe/Bucharest',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return `${idx + 1}. [${hhmm}] ${f.actor} -> ${f.toolName}: ${f.resultSummary}`;
  });
  return `📋 Caiet de fapte & unelte (Bau / Clasa AI):\n\n${lines.join('\n')}`;
}
