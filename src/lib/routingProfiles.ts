import { redactSecretsBeforeAi } from './secretRedactor.ts';

export type RoutingProfileName = 'rapid' | 'destept' | 'poze';

interface StickySession {
  aiId: string;
  provider: string;
  lastActiveAt: number;
  recentMessages: Array<{ role: 'user' | 'assistant'; text: string }>;
}

const stickySessions = new Map<string, StickySession>();
const STICKY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

export function getProfileModelChain(profile: RoutingProfileName): string[] {
  switch (profile) {
    case 'rapid':
      return ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'groq-llama3', 'github-gpt-4o-mini'];
    case 'destept':
      return ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'github-gpt-4o', 'openrouter-claude-3-5-sonnet'];
    case 'poze':
      return ['pollinations-flux', 'gemini-2.5-flash', 'openrouter-flux-schnell'];
    default:
      return ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  }
}

export function getStickySessionAi(conversationKey: string, profile: RoutingProfileName): { aiId: string; summaryContext?: string } {
  const now = Date.now();
  const session = stickySessions.get(conversationKey);
  const chain = getProfileModelChain(profile);

  if (session && now - session.lastActiveAt < STICKY_TIMEOUT_MS && chain.includes(session.aiId)) {
    session.lastActiveAt = now;
    return { aiId: session.aiId };
  }

  // Pick new model from chain
  const newAiId = chain[0] || 'gemini-3.5-flash-lite';
  let summaryContext: string | undefined;

  if (session && session.aiId !== newAiId && session.recentMessages.length > 0) {
    const joined = session.recentMessages
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Utilizator' : 'Asistent'}: ${m.text}`)
      .join('\n');
    summaryContext = redactSecretsBeforeAi(`[Rezumat sesiune anterioară pe ${session.aiId}]:\n${joined}`);
  }

  stickySessions.set(conversationKey, {
    aiId: newAiId,
    provider: 'auto',
    lastActiveAt: now,
    recentMessages: session?.recentMessages || [],
  });

  return { aiId: newAiId, summaryContext };
}

export function recordStickyMessage(conversationKey: string, role: 'user' | 'assistant', text: string, aiId: string): void {
  const now = Date.now();
  let session = stickySessions.get(conversationKey);
  if (!session) {
    session = { aiId, provider: 'auto', lastActiveAt: now, recentMessages: [] };
    stickySessions.set(conversationKey, session);
  }
  session.lastActiveAt = now;
  session.aiId = aiId;
  session.recentMessages.push({ role, text: redactSecretsBeforeAi(text) });
  if (session.recentMessages.length > 20) {
    session.recentMessages = session.recentMessages.slice(-20);
  }
}
