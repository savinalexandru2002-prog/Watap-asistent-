import { sanitizeProviderError } from './worldAiOrchestrator.ts';

export interface ClassroomDiscussionItem {
  id: string;
  timestamp: string;
  sender: string;
  senderRole: string;
  message: string;
  verdict?: 'APROB' | 'RESPING' | 'VERIFICAT' | 'PICAT' | 'NEVERIFICAT';
  proof?: string;
  isOwner?: boolean;
}

export interface InjectionBudgetState {
  budgetUsedToday: number;
  budgetLimit: number;
  lastBudgetDate: string;
}

// In-memory ring buffer for classroom discussions
let classroomDiscussions: ClassroomDiscussionItem[] = [];

// Rate-limiting and concurrency controls
let isInjectionRunning = false;
let lastInjectionTimestamp = 0;

export function sanitizeTextForClassroom(rawText: string): string {
  if (!rawText) return '';
  let clean = sanitizeProviderError(String(rawText));
  // Strip any raw phone-like sequences (e.g. 407xxxxxxxx)
  clean = clean.replace(/\b40\d{9}\b/g, '[CONFIDENȚIAL_TEL]');
  clean = clean.replace(/\b07\d{8}\b/g, '[CONFIDENȚIAL_TEL]');
  return clean.trim();
}

export function addClassroomDiscussion(
  item: Omit<ClassroomDiscussionItem, 'id' | 'timestamp'>
): ClassroomDiscussionItem {
  const cleanMessage = sanitizeTextForClassroom(item.message);
  const cleanProof = item.proof ? sanitizeTextForClassroom(item.proof) : undefined;

  const discussionItem: ClassroomDiscussionItem = {
    id: `disc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    sender: sanitizeTextForClassroom(item.sender) || 'AI Anonim',
    senderRole: item.senderRole || 'Echipa AI',
    message: cleanMessage,
    verdict: item.verdict,
    proof: cleanProof,
    isOwner: Boolean(item.isOwner),
  };

  classroomDiscussions.unshift(discussionItem);
  if (classroomDiscussions.length > 100) {
    classroomDiscussions.pop();
  }
  return discussionItem;
}

export function getClassroomDiscussions(limit: number = 50): ClassroomDiscussionItem[] {
  return classroomDiscussions.slice(0, limit);
}

export function loadClassroomDiscussionsFromPayload(payload: any): void {
  if (Array.isArray(payload)) {
    classroomDiscussions = payload
      .filter((p) => p && typeof p === 'object' && p.sender && p.message)
      .map((p) => ({
        id: String(p.id || `disc-${Date.now().toString(36)}`),
        timestamp: String(p.timestamp || new Date().toISOString()),
        sender: sanitizeTextForClassroom(p.sender),
        senderRole: String(p.senderRole || 'Echipa AI'),
        message: sanitizeTextForClassroom(p.message),
        verdict: p.verdict,
        proof: p.proof ? sanitizeTextForClassroom(p.proof) : undefined,
        isOwner: Boolean(p.isOwner),
      }))
      .slice(0, 100);
  }
}

export function clearClassroomDiscussionsForTest(): void {
  classroomDiscussions = [];
  isInjectionRunning = false;
  lastInjectionTimestamp = 0;
}

export function getIsInjectionRunning(): boolean {
  return isInjectionRunning;
}

export function setIsInjectionRunning(val: boolean): void {
  isInjectionRunning = val;
}

export function getLastInjectionTimestamp(): number {
  return lastInjectionTimestamp;
}

export function setLastInjectionTimestamp(ts: number): void {
  lastInjectionTimestamp = ts;
}

/**
 * Validates budget, rate-limits, concurrency locks, and payload sizes
 * for autonomous injection without modifying lastAutonomousRunDate.
 */
export function validateInjectionRequest(params: {
  instruction?: string;
  codeSnippet?: string;
  now?: number;
  budgetUsedToday: number;
  budgetLimit: number;
  lastBudgetDate: string;
  todayKey: string;
  activeEnginesCount?: number;
}): {
  allowed: boolean;
  statusCode?: number;
  error?: string;
  prompt?: string;
  updatedBudgetUsed: number;
  updatedBudgetDate: string;
  estimatedSwarmCalls: number;
} {
  const now = params.now ?? Date.now();
  let updatedBudgetUsed = params.budgetUsedToday;
  let updatedBudgetDate = params.lastBudgetDate;

  // Day rollover for budget alone (preserves lastAutonomousRunDate)
  if (params.todayKey && updatedBudgetDate !== params.todayKey) {
    updatedBudgetUsed = 0;
    updatedBudgetDate = params.todayKey;
  }

  // 1. Concurrency lock
  if (isInjectionRunning) {
    return {
      allowed: false,
      statusCode: 429,
      error: 'Sistemul este ocupat cu o altă analiză autonomă în curs. Te rog încearcă din nou în câteva secunde (ocupat).',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 2. Rate limit (3000ms)
  if (now - lastInjectionTimestamp < 3000) {
    return {
      allowed: false,
      statusCode: 429,
      error: 'Prea multe cereri într-un timp scurt. Te rog așteaptă câteva secunde între injecții.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 3. Payload validation
  const prompt = String(params.instruction || params.codeSnippet || '').trim();
  if (!prompt) {
    return {
      allowed: false,
      statusCode: 400,
      error: 'Lipsește instrucțiunea sau codul de rulat pentru echipa AI & Remy.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  if (prompt.length > 20000) {
    return {
      allowed: false,
      statusCode: 400,
      error: 'Instrucțiunea depășește limita maximă de 20.000 de caractere.',
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls: 0,
    };
  }

  // 4. Budget reservation check for swarm (reserves estimated swarm calls)
  const activeCount = params.activeEnginesCount || 2;
  const estimatedSwarmCalls = Math.max(2, Math.min(params.budgetLimit, activeCount));

  if (updatedBudgetUsed + estimatedSwarmCalls > params.budgetLimit) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Bugetul zilnic pentru echipa autonomă a fost atins (${updatedBudgetUsed}/${params.budgetLimit} apeluri AI azi).`,
      updatedBudgetUsed,
      updatedBudgetDate,
      estimatedSwarmCalls,
    };
  }

  return {
    allowed: true,
    prompt,
    updatedBudgetUsed,
    updatedBudgetDate,
    estimatedSwarmCalls,
  };
}
