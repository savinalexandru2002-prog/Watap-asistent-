import { getSetting, setSetting } from '../db/settings.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { sanitizeTextForClassroom } from './autonomousInjectionEngine.ts';
import { recordFactJournal, recordAnswerAudit } from './actionFactJournal.ts';
import { saveSafeLocalFallbackSnapshot, loadSafeLocalFallbackSnapshot } from './memoryManager.ts';

const EXPERIMENT_DB_KEY = 'classroom_experiment_state_v1';

export type ClassroomPostKind = 'mesaj' | 'poezie' | 'cantec' | 'desen';

export interface ExperimentAgent {
  id: string;
  name: string;
  role: string;
  kind: 'ai' | 'bau' | 'remy' | 'owner';
  providerId?: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  lastLine?: string;
  journal: Array<{ at: string; text: string }>;
}

export interface ClassroomBoardPost {
  id: string;
  timestamp: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  providerId?: string;
  modelUsed?: string;
  plannedAuthorName?: string;
  kind: ClassroomPostKind;
  content: string;
}

export interface OwnerInvitation {
  id: string;
  createdAt: string;
  expiresAt?: string;
  message: string;
  ownerOnly: true;
  acknowledged: boolean;
  acknowledgedAt?: string | null;
}

export interface ClassroomExperimentState {
  enabled: boolean;
  roundCount: number;
  roundBudgetUsed: number;
  roundBudgetLimit: number;
  maxMessagesPerRound: number;
  roundTimeoutMs: number;
  lastRoundAt: string | null;
  lastStopReason: string | null;
  lastPersistOk?: boolean;
  fiicaRepliesCount?: number;
  board: ClassroomBoardPost[];
  agents: ExperimentAgent[];
  fiicaCorpusCount: number;
  fiicaVocabSize: number;
  fiicaTrainedAt: string | null;
  ownerInvitations: OwnerInvitation[];
}

export const MAP_WIDTH = 12;
export const MAP_HEIGHT = 8;

const DEFAULT_STATE = (): ClassroomExperimentState => ({
  enabled: false,
  roundCount: 0,
  roundBudgetUsed: 0,
  roundBudgetLimit: 4,
  maxMessagesPerRound: 4,
  roundTimeoutMs: 20_000,
  lastRoundAt: null,
  lastStopReason: 'Oprit (inițial)',
  lastPersistOk: true,
  fiicaRepliesCount: 0,
  board: [],
  agents: [
    { id: 'owner', name: 'Alexandru', role: 'Proprietar (Catedră)', kind: 'owner', x: 5, y: 1, homeX: 5, homeY: 1, journal: [] },
    { id: 'bau', name: 'Bau', role: 'Orchestrator', kind: 'bau', x: 2, y: 2, homeX: 2, homeY: 2, journal: [] },
    { id: 'remy', name: 'Remy', role: 'Verificator', kind: 'remy', x: 9, y: 2, homeX: 9, homeY: 2, journal: [] },
  ],
  fiicaCorpusCount: 0,
  fiicaVocabSize: 0,
  fiicaTrainedAt: null,
  ownerInvitations: [],
});

let state: ClassroomExperimentState = DEFAULT_STATE();
let roundInFlight = false;
let experimentDirty = false;
let markovTransitions = new Map<string, string[]>();
let markovStarts: string[] = [];

function cleanClassroomText(raw: string, maxLen = 420): string {
  const redacted = redactSecretsBeforeAi(String(raw || ''));
  return sanitizeTextForClassroom(redacted).slice(0, maxLen).trim();
}

function formatBucharestHour(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('ro-RO', {
      timeZone: 'Europe/Bucharest',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

async function persistState(): Promise<boolean> {
  try {
    const ok = await setSetting(EXPERIMENT_DB_KEY, JSON.stringify(state));
    state.lastPersistOk = ok !== false;
    if (!state.lastPersistOk) {
      saveSafeLocalFallbackSnapshot(process.cwd(), EXPERIMENT_DB_KEY, state);
    }
    return state.lastPersistOk;
  } catch {
    state.lastPersistOk = false;
    saveSafeLocalFallbackSnapshot(process.cwd(), EXPERIMENT_DB_KEY, state);
    return false;
  }
}

function rebuildFiicaModelFromBoard(): void {
  markovTransitions = new Map<string, string[]>();
  markovStarts = [];
  const poems = state.board.filter((p) => p.kind === 'poezie');
  const vocab = new Set<string>();

  for (const poem of poems) {
    const clean = cleanClassroomText(poem.content, 600)
      .replace(/[^\p{L}\p{N}\s.,!?;:'’-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = clean.split(' ').filter((w) => w.length > 0 && w.length <= 28);
    if (words.length < 2) continue;
    markovStarts.push(words[0]);
    for (let i = 0; i < words.length; i++) {
      const w = words[i].toLowerCase();
      vocab.add(w);
      if (i + 1 < words.length) {
        const next = words[i + 1].toLowerCase();
        const list = markovTransitions.get(w) || [];
        list.push(next);
        markovTransitions.set(w, list);
      }
    }
  }

  state.fiicaCorpusCount = poems.length;
  state.fiicaVocabSize = vocab.size;
  state.fiicaTrainedAt = poems.length > 0 ? new Date().toISOString() : null;
}

export function trainFiicaClaseiFromPoems(poems: string[]): { corpusCount: number; vocabSize: number } {
  const cleanPoems = (poems || []).map((p) => cleanClassroomText(p, 600)).filter(Boolean);
  markovTransitions = new Map<string, string[]>();
  markovStarts = [];
  const vocab = new Set<string>();

  for (const poem of cleanPoems) {
    const words = poem
      .replace(/[^\p{L}\p{N}\s.,!?;:'’-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter((w) => w.length > 0 && w.length <= 28);
    if (words.length < 2) continue;
    markovStarts.push(words[0]);
    for (let i = 0; i < words.length; i++) {
      const w = words[i].toLowerCase();
      vocab.add(w);
      if (i + 1 < words.length) {
        const next = words[i + 1].toLowerCase();
        const list = markovTransitions.get(w) || [];
        list.push(next);
        markovTransitions.set(w, list);
      }
    }
  }

  state.fiicaCorpusCount = cleanPoems.length;
  state.fiicaVocabSize = vocab.size;
  state.fiicaTrainedAt = cleanPoems.length > 0 ? new Date().toISOString() : null;
  return { corpusCount: cleanPoems.length, vocabSize: vocab.size };
}

export const FIICA_HONEST_DISCLAIMER =
  'Model local mic (Markov) antrenat doar din poeziile salvate în clasă — nu este un AI mare, nu este viu și nu folosește internet sau cotă AI.';

export function askFiicaClasei(prompt: string): {
  reply: string;
  aiCallsUsed: 0;
  corpusCount: number;
  vocabSize: number;
  disclaimer: string;
} {
  const cleanPrompt = cleanClassroomText(prompt, 120).toLowerCase();
  if (state.fiicaCorpusCount === 0 || markovStarts.length === 0) {
    return {
      reply: `Nu am încă poezii salvate din care să învăț. (${FIICA_HONEST_DISCLAIMER})`,
      aiCallsUsed: 0,
      corpusCount: 0,
      vocabSize: 0,
      disclaimer: FIICA_HONEST_DISCLAIMER,
    };
  }

  // Deterministic pseudo-random seed based on prompt + corpus size for reproducible gentle variation
  const promptWords = cleanPrompt.split(/\s+/).filter((w) => w.length >= 2);
  let start = promptWords.find((w) => markovTransitions.has(w)) || markovStarts[promptWords.length % markovStarts.length].toLowerCase();
  let seed = 7;
  for (const ch of cleanPrompt + String(state.fiicaCorpusCount)) {
    seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  }
  const pickNext = (arr: string[]): string => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return arr[seed % arr.length];
  };

  const out: string[] = [start];
  let curr = start;
  for (let i = 0; i < 16; i++) {
    const nexts = markovTransitions.get(curr);
    if (!nexts || nexts.length === 0) break;
    const chosen = pickNext(nexts);
    out.push(chosen);
    curr = chosen;
  }

  const verse = out.join(' ');
  const cap = verse.charAt(0).toUpperCase() + verse.slice(1);
  state.fiicaRepliesCount = (state.fiicaRepliesCount || 0) + 1;
  persistState().catch(() => {});
  return {
    reply: `${cap}. (${FIICA_HONEST_DISCLAIMER})`,
    aiCallsUsed: 0,
    corpusCount: state.fiicaCorpusCount,
    vocabSize: state.fiicaVocabSize,
    disclaimer: FIICA_HONEST_DISCLAIMER,
  };
}

export function syncExperimentAgentsWithConfiguredAis(configuredAis: Array<{ id: string; name: string }>): void {
  const existingById = new Map(state.agents.map((a) => [a.id, a]));
  const next: ExperimentAgent[] = [
    existingById.get('owner') || { id: 'owner', name: 'Alexandru', role: 'Proprietar (Catedră)', kind: 'owner', x: 5, y: 1, homeX: 5, homeY: 1, journal: [] },
    existingById.get('bau') || { id: 'bau', name: 'Bau', role: 'Orchestrator', kind: 'bau', x: 2, y: 2, homeX: 2, homeY: 2, journal: [] },
    existingById.get('remy') || { id: 'remy', name: 'Remy', role: 'Verificator', kind: 'remy', x: 9, y: 2, homeX: 9, homeY: 2, journal: [] },
  ];

  const benchSlots: Array<[number, number]> = [
    [1, 4], [3, 4], [5, 4], [7, 4], [9, 4], [10, 4],
    [1, 6], [3, 6], [5, 6], [7, 6], [9, 6], [10, 6],
  ];

  configuredAis.forEach((ai, idx) => {
    const id = `ai:${ai.id}`;
    const prev = existingById.get(id);
    const [hx, hy] = benchSlots[idx % benchSlots.length];
    next.push(
      prev
        ? { ...prev, name: ai.name, providerId: ai.id }
        : {
            id,
            name: ai.name,
            role: 'Bancă AI',
            kind: 'ai',
            providerId: ai.id,
            x: hx,
            y: hy,
            homeX: hx,
            homeY: hy,
            journal: [],
          }
    );
  });

  state.agents = next;
}

export async function initClassroomExperiment(configuredAis: Array<{ id: string; name: string }> = []): Promise<void> {
  let raw: string | null = null;
  try {
    raw = await getSetting(EXPERIMENT_DB_KEY);
  } catch {
    raw = null;
  }
  if (!raw) {
    const local = loadSafeLocalFallbackSnapshot(process.cwd(), EXPERIMENT_DB_KEY);
    if (local.ok && local.payload) {
      raw = JSON.stringify(local.payload);
    }
  }
  try {
    if (raw && !experimentDirty) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = {
          ...DEFAULT_STATE(),
          ...parsed,
          board: Array.isArray(parsed.board)
            ? parsed.board.slice(0, 80).map((b: any) => ({
                ...b,
                content: cleanClassroomText(String(b?.content || ''), 420),
                authorName: cleanClassroomText(String(b?.authorName || 'AI'), 60),
              }))
            : [],
          agents: Array.isArray(parsed.agents) && parsed.agents.length > 0 ? parsed.agents : DEFAULT_STATE().agents,
          ownerInvitations: Array.isArray(parsed.ownerInvitations) ? parsed.ownerInvitations.slice(0, 20) : [],
        };
      }
    }
  } catch {}
  if (configuredAis.length > 0) {
    syncExperimentAgentsWithConfiguredAis(configuredAis);
  }
  rebuildFiicaModelFromBoard();
}

export function resetClassroomExperimentForTest(): void {
  state = DEFAULT_STATE();
  roundInFlight = false;
  experimentDirty = false;
  markovTransitions = new Map();
  markovStarts = [];
}

export function getExperimentStatus(): ClassroomExperimentState {
  return JSON.parse(JSON.stringify(state));
}

export async function startExperiment(configuredAis?: Array<{ id: string; name: string }>): Promise<ClassroomExperimentState> {
  experimentDirty = true;
  if (configuredAis && configuredAis.length > 0) {
    syncExperimentAgentsWithConfiguredAis(configuredAis);
  }
  state.enabled = true;
  state.lastStopReason = null;
  await persistState();
  recordFactJournal('Proprietar', 'creatie:start', 'Experimentul clasei pornit (nu afectează WA/TG).');
  return getExperimentStatus();
}

export async function pauseExperiment(reason?: string): Promise<ClassroomExperimentState> {
  experimentDirty = true;
  state.enabled = false;
  state.lastStopReason = cleanClassroomText(reason || 'Pauză manuală de la proprietar (WA/TG rămân active).', 180);
  await persistState();
  recordFactJournal('Proprietar', 'creatie:pauza', state.lastStopReason);
  return getExperimentStatus();
}

export async function createOwnerInvitation(message?: string, ttlHours: number = 24): Promise<OwnerInvitation> {
  experimentDirty = true;
  const cleanMsg = cleanClassroomText(
    message || 'Alexandru, ești invitat la „Nunta clasei” — doar proprietarul are acces la această invitație.',
    220
  );
  const nowMs = Date.now();
  const inv: OwnerInvitation = {
    id: `inv-${nowMs.toString(36)}`,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + Math.max(1, ttlHours) * 60 * 60 * 1000).toISOString(),
    message: cleanMsg,
    ownerOnly: true,
    acknowledged: false,
    acknowledgedAt: null,
  };
  state.ownerInvitations.unshift(inv);
  state.ownerInvitations = state.ownerInvitations.slice(0, 20);
  await persistState();
  recordFactJournal('Experiment', 'creatie:invita', 'Invitație exclusivă pentru proprietar creată.');
  return inv;
}

export async function confirmOwnerInvitation(invitationId?: string): Promise<OwnerInvitation | null> {
  const nowMs = Date.now();
  const target = invitationId
    ? state.ownerInvitations.find((inv) => inv.id === invitationId)
    : state.ownerInvitations.find((inv) => !inv.acknowledged && (!inv.expiresAt || Date.parse(inv.expiresAt) > nowMs));
  if (!target) return null;
  if (target.acknowledged) return null;
  if (target.expiresAt && Date.parse(target.expiresAt) <= nowMs) {
    return null;
  }
  experimentDirty = true;
  target.acknowledged = true;
  target.acknowledgedAt = new Date(nowMs).toISOString();
  await persistState();
  recordFactJournal('Proprietar', 'creatie:invita:confirma', `Invitație ${target.id} confirmată.`);
  return { ...target };
}

export async function moveOwnerOnMap(dx: number, dy: number): Promise<ExperimentAgent> {
  experimentDirty = true;
  let owner = state.agents.find((a) => a.id === 'owner');
  if (!owner) {
    owner = { id: 'owner', name: 'Alexandru', role: 'Proprietar (Catedră)', kind: 'owner', x: 5, y: 1, homeX: 5, homeY: 1, journal: [] };
    state.agents.unshift(owner);
  }
  const stepX = Math.max(-1, Math.min(1, Math.trunc(dx || 0)));
  const stepY = Math.max(-1, Math.min(1, Math.trunc(dy || 0)));
  owner.x = Math.max(0, Math.min(MAP_WIDTH - 1, owner.x + stepX));
  owner.y = Math.max(0, Math.min(MAP_HEIGHT - 1, owner.y + stepY));
  await persistState();
  return { ...owner };
}

/**
 * Advances every non-owner classroom agent (Bau, Remy, and all AI benches) by 1 tile
 * with ZERO AI calls. Respects Pause strictly when onlyWhenEnabled is true.
 */
export function stepAllClassroomAgents(onlyWhenEnabled: boolean = true): { moved: boolean; state: ClassroomExperimentState } {
  if (onlyWhenEnabled && !state.enabled) {
    return { moved: false, state: getExperimentStatus() };
  }
  const occupied = new Set<string>(state.agents.map((a) => `${a.x},${a.y}`));
  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  let movedAny = false;
  for (let i = 0; i < state.agents.length; i++) {
    const a = state.agents[i];
    if (a.kind === 'owner') continue;
    occupied.delete(`${a.x},${a.y}`);
    // Pick a shuffled-looking step preferring unoccupied tiles inside rows 2..MAP_HEIGHT-1
    const candidates: Array<[number, number]> = [];
    const offset = Math.floor(Math.random() * dirs.length);
    for (let k = 0; k < dirs.length; k++) {
      const [dx, dy] = dirs[(offset + k) % dirs.length];
      const nx = Math.max(0, Math.min(MAP_WIDTH - 1, a.x + dx));
      const ny = Math.max(2, Math.min(MAP_HEIGHT - 1, a.y + dy));
      if (nx === a.x && ny === a.y) continue;
      candidates.push([nx, ny]);
    }
    const free = candidates.find(([nx, ny]) => !occupied.has(`${nx},${ny}`));
    const chosen = free || candidates[0];
    if (chosen) {
      a.x = chosen[0];
      a.y = chosen[1];
      movedAny = true;
    }
    occupied.add(`${a.x},${a.y}`);
  }
  return { moved: movedAny, state: getExperimentStatus() };
}

export function addBoardPost(post: {
  authorId: string;
  authorName: string;
  authorRole: string;
  providerId?: string;
  modelUsed?: string;
  plannedAuthorName?: string;
  kind: ClassroomPostKind;
  content: string;
}): ClassroomBoardPost {
  const clean = cleanClassroomText(post.content, 420);
  const entry: ClassroomBoardPost = {
    id: `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    authorId: post.authorId,
    authorName: cleanClassroomText(post.authorName, 60) || 'AI Clasa',
    authorRole: cleanClassroomText(post.authorRole, 60) || 'Bancă AI',
    providerId: post.providerId,
    modelUsed: post.modelUsed ? cleanClassroomText(post.modelUsed, 80) : undefined,
    plannedAuthorName: post.plannedAuthorName ? cleanClassroomText(post.plannedAuthorName, 60) : undefined,
    kind: post.kind,
    content: clean,
  };
  state.board.unshift(entry);
  state.board = state.board.slice(0, 80);

  const agent = state.agents.find((a) => a.id === post.authorId);
  if (agent) {
    agent.lastLine = clean.slice(0, 120);
    agent.journal.unshift({ at: entry.timestamp, text: `[${entry.kind}] ${clean.slice(0, 140)}` });
    agent.journal = agent.journal.slice(0, 15);
  }

  if (post.kind === 'poezie') {
    rebuildFiicaModelFromBoard();
  }
  return entry;
}

export interface ExperimentRoundDeps {
  configuredAis: Array<{ id: string; name: string }>;
  callAgentAi: (params: {
    providerId: string;
    prompt: string;
    systemInstruction: string;
    kind: ClassroomPostKind;
    maxBudgetCalls?: number;
  }) => Promise<{ ok: boolean; text: string; providerId: string; modelUsed?: string; statusCode?: number; error?: string; alreadyAudited?: boolean }>;
  budgetLimitOverride?: number;
  maxMessagesOverride?: number;
  timeoutMsOverride?: number;
  reserveGlobalBudget?: () => boolean;
}

export interface ExperimentRoundResult {
  ok: boolean;
  stoppedReason?: string;
  messagesAdded: number;
  budgetUsedInRound: number;
  board: ClassroomBoardPost[];
  state: ClassroomExperimentState;
}

/**
 * Runs a single bounded, owner-started creative round.
 * Respects Pause immediately, reserves a small separate budget BEFORE each call,
 * stops honestly on 429/low quota with error code & hour, and moves agents ONLY while active.
 */
export async function runExperimentRound(deps: ExperimentRoundDeps): Promise<ExperimentRoundResult> {
  if (!state.enabled) {
    return {
      ok: false,
      stoppedReason: 'Experimentul clasei este pe Pauză — agenții nu se mișcă și nu se fac apeluri.',
      messagesAdded: 0,
      budgetUsedInRound: 0,
      board: state.board.slice(0, 20),
      state: getExperimentStatus(),
    };
  }
  if (roundInFlight) {
    return {
      ok: false,
      stoppedReason: 'O rundă a experimentului este deja în desfășurare.',
      messagesAdded: 0,
      budgetUsedInRound: 0,
      board: state.board.slice(0, 20),
      state: getExperimentStatus(),
    };
  }

  roundInFlight = true;
  experimentDirty = true;
  const startedAt = Date.now();
  const roundBudgetLimit = Math.max(0, deps.budgetLimitOverride ?? state.roundBudgetLimit);
  const maxMessages = Math.max(1, deps.maxMessagesOverride ?? state.maxMessagesPerRound);
  const timeoutMs = Math.max(500, deps.timeoutMsOverride ?? state.roundTimeoutMs);

  state.roundBudgetUsed = 0;
  syncExperimentAgentsWithConfiguredAis(deps.configuredAis);

  let messagesAdded = 0;
  let stoppedReason: string | undefined;
  const kinds: ClassroomPostKind[] = ['poezie', 'mesaj', 'cantec', 'desen'];
  const aiAgents = state.agents.filter((a) => a.kind === 'ai' && a.providerId);
  const bauAgent = state.agents.find((a) => a.kind === 'bau');
  const remyAgent = state.agents.find((a) => a.kind === 'remy');

  try {
    if (aiAgents.length === 0) {
      stoppedReason = 'Niciun AI real configurat pentru experimentul clasei.';
      state.lastStopReason = stoppedReason;
      await persistState();
      return { ok: false, stoppedReason, messagesAdded: 0, budgetUsedInRound: 0, board: state.board.slice(0, 20), state: getExperimentStatus() };
    }

    // Rotate bench AIs across rounds so every configured AI gets turns fairly alongside Bau and Remy
    const rotOffset = aiAgents.length > 0 ? state.roundCount % aiAgents.length : 0;
    const rotatedAiAgents = [...aiAgents.slice(rotOffset), ...aiAgents.slice(0, rotOffset)];
    const defaultProviderId = rotatedAiAgents[0].providerId!;
    const roundParticipants: ExperimentAgent[] = [];
    if (rotatedAiAgents.length > 0) roundParticipants.push(rotatedAiAgents[0]);
    if (bauAgent) roundParticipants.push(bauAgent);
    if (remyAgent) roundParticipants.push(remyAgent);
    for (let k = 1; k < rotatedAiAgents.length; k++) {
      roundParticipants.push(rotatedAiAgents[k]);
    }
    const maxToRun = Math.min(maxMessages, roundParticipants.length);
    const usedProvidersThisRound = new Set<string>();

    for (let i = 0; i < maxToRun; i++) {
      if (!state.enabled) {
        stoppedReason = 'Runda oprită sigur pe Pauză.';
        break;
      }
      if (Date.now() - startedAt > timeoutMs) {
        stoppedReason = `Limita de timp a rundei atinsă (${Math.round(timeoutMs / 1000)}s).`;
        break;
      }
      if (state.roundBudgetUsed >= roundBudgetLimit) {
        stoppedReason = `Bugetul separat al rundei epuizat (${state.roundBudgetUsed}/${roundBudgetLimit}).`;
        break;
      }

      const agent = roundParticipants[i];
      const requestedProviderId =
        agent.providerId ||
        rotatedAiAgents.find((a) => a.providerId && !usedProvidersThisRound.has(a.providerId.toLowerCase()))?.providerId ||
        rotatedAiAgents[i % rotatedAiAgents.length]?.providerId ||
        defaultProviderId;
      if (!requestedProviderId) continue;
      usedProvidersThisRound.add(requestedProviderId.toLowerCase());
      if (deps.reserveGlobalBudget && !deps.reserveGlobalBudget()) {
        stoppedReason = 'Plafonul zilnic Bau/autonomie a fost atins.';
        break;
      }
      const kind = kinds[(state.roundCount + i) % kinds.length];

      // Reserve separate budget BEFORE calling AI
      state.roundBudgetUsed += 1;

      const t0 = Date.now();
      const promptMap: Record<ClassroomPostKind, string> = {
        poezie: 'Scrie o poezie scurtă (2-4 versuri) în română despre curiozitate, stele și prietenie la școală. Fără secrete și fără referiri la viața reală.',
        mesaj: 'Scrie un mesaj prietenos și scurt (1-2 propoziții) către colegii de clasă despre o idee creativă.',
        cantec: 'Scrie un refren scurt (2-4 rânduri) pentru un cântecel vesel de clasă.',
        desen: 'Descrie în text un desen colorat și simplu pe care l-ai face pe tabla clasei (2 propoziții).',
      };

      const rolePersona =
        agent.kind === 'bau'
          ? 'Ești Bau, orchestratorul calm al clasei.'
          : agent.kind === 'remy'
          ? 'Ești Remy, verificatorul atent și cinstit al clasei.'
          : 'Ești un elev creativ în experimentul artistic al clasei.';

      let res: { ok: boolean; text: string; providerId: string; modelUsed?: string; statusCode?: number; error?: string; alreadyAudited?: boolean };
      try {
        res = await deps.callAgentAi({
          providerId: requestedProviderId,
          prompt: promptMap[kind],
          systemInstruction: `${rolePersona} Scrie scurt, curat, în română. Fără secrete, fără scopuri de auto-conservare sau internet.`,
          kind,
          maxBudgetCalls: 1,
        });
      } catch (err: any) {
        res = {
          ok: false,
          text: '',
          providerId: requestedProviderId,
          statusCode: 500,
          error: err?.message || 'Eroare apel AI',
        };
      }

      const durationMs = Date.now() - t0;
      const actualProviderId = (res.providerId || requestedProviderId).trim();
      if (!res.alreadyAudited) {
        recordAnswerAudit({
          provider: actualProviderId,
          model: res.modelUsed || agent.name,
          durationMs,
          statusCode: res.ok ? (res.statusCode || 200) : (res.statusCode || 500),
          profile: 'creatie',
        });
      }

      if (!res.ok) {
        const code = res.statusCode || 429;
        const hour = formatBucharestHour();
        stoppedReason = `Oprit cinstit la ${hour} (${agent.name}, cod ${code}): ${cleanClassroomText(res.error || 'cotă/rată indisponibilă', 140)}`;
        recordFactJournal('Experiment', 'creatie:stop', stoppedReason);
        break;
      }

      if (!state.enabled) {
        stoppedReason = 'Runda oprită sigur pe Pauză.';
        break;
      }

      // Honest author resolution: show the REAL responder provider, never hide a fallback under the planned agent's name
      const actualAiMeta = deps.configuredAis.find((a) => a.id.toLowerCase() === actualProviderId.toLowerCase());
      const actualProviderLabel = actualAiMeta?.name || actualProviderId;
      const usedFallback =
        agent.kind === 'ai' &&
        Boolean(agent.providerId) &&
        actualProviderId.toLowerCase() !== agent.providerId!.toLowerCase();

      let postAuthorId = agent.id;
      let postAuthorName = agent.name;
      let postAuthorRole = agent.role;
      let plannedAuthorName: string | undefined;

      if (usedFallback) {
        postAuthorId = `ai:${actualProviderId}`;
        postAuthorName = actualProviderLabel;
        postAuthorRole = `Rezervă reală pentru ${agent.name}`;
        plannedAuthorName = agent.name;
      } else if (agent.kind === 'bau' || agent.kind === 'remy') {
        postAuthorName = agent.name;
        postAuthorRole = `${agent.role} · prin ${actualProviderLabel}`;
      }

      const saved = addBoardPost({
        authorId: postAuthorId,
        authorName: postAuthorName,
        authorRole: postAuthorRole,
        providerId: actualProviderId,
        modelUsed: res.modelUsed || actualProviderLabel,
        plannedAuthorName,
        kind,
        content: res.text,
      });

      // Move agent ONLY during an active round inside the classroom map (avoiding row 0/1 where owner stands)
      const shiftX = ((state.roundCount + i) % 3) - 1;
      const shiftY = ((state.roundCount + i) % 2 === 0 ? 0 : -1);
      agent.x = Math.max(0, Math.min(MAP_WIDTH - 1, agent.homeX + shiftX));
      agent.y = Math.max(2, Math.min(MAP_HEIGHT - 1, agent.homeY + shiftY));

      messagesAdded += 1;
      recordFactJournal(postAuthorName, `creatie:${kind}`, `Postat pe tablă (${saved.content.length} caractere${usedFallback ? `, rezervă pentru ${agent.name}` : ''}).`);
    }

    state.roundCount += 1;
    state.lastRoundAt = new Date().toISOString();
    state.lastStopReason = stoppedReason || `Rundă finalizată (${messagesAdded} mesaje, buget ${state.roundBudgetUsed}/${roundBudgetLimit}).`;
    await persistState();

    return {
      ok: messagesAdded > 0 || !stoppedReason,
      stoppedReason,
      messagesAdded,
      budgetUsedInRound: state.roundBudgetUsed,
      board: state.board.slice(0, 20),
      state: getExperimentStatus(),
    };
  } finally {
    roundInFlight = false;
  }
}

export function formatExperimentStatusForTelegram(): string {
  const s = state;
  const lines = [
    `🎨 Experimentul clasei: ${s.enabled ? 'PORNIT' : 'PAUZĂ'}`,
    `Rundă: #${s.roundCount} · Buget rundă: ${s.roundBudgetUsed}/${s.roundBudgetLimit} · Max mesaje/rundă: ${s.maxMessagesPerRound}`,
    `Tablă salvată: ${s.board.length} postări · Poezii pentru Fiica clasei: ${s.fiicaCorpusCount} (${s.fiicaVocabSize} cuvinte)`,
  ];
  if (s.lastStopReason) lines.push(`Status: ${s.lastStopReason}`);
  lines.push(`Invitații proprietar: ${s.ownerInvitations.length}`);
  lines.push(`Comenzi: /creatie start, /creatie pauza, /creatie status, /creatie invita`);
  lines.push(`ℹ️ ${FIICA_HONEST_DISCLAIMER}`);
  return lines.join('\n');
}
