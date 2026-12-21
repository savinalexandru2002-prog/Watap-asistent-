import { redactSecretsBeforeAi } from './secretRedactor.ts';

export interface AnswerAuditItem {
  id: string;
  timestamp: string;
  provider: string;
  model: string;
  durationMs: number;
  statusCode: number;
  profile: string;
}

export interface FactAuditItem {
  id: string;
  timestamp: string;
  actor: string; // Bau, ClassAI, Proprietar
  toolName: string;
  resultSummary: string;
}

const answerHistory: AnswerAuditItem[] = [];
const factJournal: FactAuditItem[] = [];

export function recordAnswerAudit(item: Omit<AnswerAuditItem, 'id' | 'timestamp'>): void {
  answerHistory.unshift({
    id: `ans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...item,
  });
  if (answerHistory.length > 100) answerHistory.pop();
}

export function recordFactJournal(item: Omit<FactAuditItem, 'id' | 'timestamp'>): void {
  factJournal.unshift({
    id: `fact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: redactSecretsBeforeAi(item.actor),
    toolName: redactSecretsBeforeAi(item.toolName),
    resultSummary: redactSecretsBeforeAi(item.resultSummary),
  });
  if (factJournal.length > 100) factJournal.pop();
}

export function getAnswerHistory(limit: number = 20): AnswerAuditItem[] {
  return answerHistory.slice(0, limit);
}

export function getFactJournal(limit: number = 20): FactAuditItem[] {
  return factJournal.slice(0, limit);
}

export function formatFactJournalForTelegram(limit: number = 10): string {
  const items = getFactJournal(limit);
  if (items.length === 0) return 'ℹ️ Jurnalul de fapte este gol momentan.';
  const lines = items.map((f, idx) => `${idx + 1}. [${f.timestamp.slice(11, 19)}] <b>${f.actor}</b> -> <code>${f.toolName}</code>: ${f.resultSummary}`);
  return `📋 <b>Jurnal Fapte & Unelte Bau / AI</b>:\n\n${lines.join('\n')}`;
}
