import { redactSecretsBeforeAi } from './secretRedactor.ts';

export type RoutingProfileName = 'rapid' | 'destept' | 'poze' | 'vedere';

export interface ProfileRouteStep {
  providerId: string;
  model: string;
}

interface StickySession {
  providerId: string;
  modelId: string;
  lastActiveAt: number;
  recentMessages: Array<{ role: 'user' | 'assistant'; text: string }>;
}

const stickySessions = new Map<string, StickySession>();
export const STICKY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

/**
 * REAL provider/model chains matching the registry in worldAiOrchestrator.ts.
 * Gemini remains first with gemini-3.5-flash-lite, then gemini-3.8-flash.
 * No invented model names.
 * - rapid: fast WhatsApp & Telegram replies
 * - destept: Bau & Clasa AI (separate order/preference so Bau doesn't burn the rapid chain first)
 * - poze: media generation/vision
 */
export function getProfileRouteChain(profile: RoutingProfileName): ProfileRouteStep[] {
  switch (profile) {
    case 'rapid':
      return [
        { providerId: 'gemini', model: 'gemini-3.5-flash-lite' },
        { providerId: 'groq', model: 'llama-3.3-70b-versatile' },
        { providerId: 'cerebras', model: 'llama-3.3-70b' },
        { providerId: 'gemini', model: 'gemini-3.8-flash' },
        { providerId: 'github', model: 'openai/gpt-4o-mini' },
        { providerId: 'openrouter', model: 'openai/gpt-4o-mini' },
        { providerId: 'ollama', model: 'llama3' },
        { providerId: 'huggingface', model: 'Qwen/Qwen2.5-72B-Instruct' },
        { providerId: 'openai', model: 'gpt-4o-mini' },
        { providerId: 'deepseek', model: 'deepseek-chat' },
        { providerId: 'xai', model: 'grok-3-mini' },
        { providerId: 'opensource', model: 'openai' },
      ];
    case 'destept':
      return [
        { providerId: 'gemini', model: 'gemini-3.8-flash' },
        { providerId: 'gemini', model: 'gemini-3.5-flash-lite' },
        { providerId: 'claude', model: 'claude-3-7-sonnet-latest' },
        { providerId: 'deepseek', model: 'deepseek-chat' },
        { providerId: 'mistral', model: 'mistral-large-latest' },
        { providerId: 'github', model: 'openai/gpt-4o' },
        { providerId: 'openrouter', model: 'openai/gpt-4o-mini' },
        { providerId: 'openai', model: 'gpt-4o-mini' },
        { providerId: 'groq', model: 'llama-3.3-70b-versatile' },
        { providerId: 'cerebras', model: 'llama-3.3-70b' },
        { providerId: 'huggingface', model: 'Qwen/Qwen2.5-72B-Instruct' },
        { providerId: 'ollama', model: 'llama3' },
        { providerId: 'xai', model: 'grok-3-mini' },
        { providerId: 'opensource', model: 'openai' },
      ];
    case 'vedere':
      return [
        { providerId: 'gemini', model: 'gemini-3.5-flash-lite' },
        { providerId: 'gemini', model: 'gemini-3.8-flash' },
        { providerId: 'groq', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
        { providerId: 'mistral', model: 'pixtral-12b-2409' },
        { providerId: 'github', model: 'openai/gpt-4o-mini' },
        { providerId: 'openrouter', model: 'openai/gpt-4o-mini' },
        { providerId: 'openai', model: 'gpt-4o-mini' },
      ];
    case 'poze':
      return [
        { providerId: 'gemini', model: 'imagen-3.0-generate-002' },
        { providerId: 'openai', model: 'gpt-image-1' },
        { providerId: 'huggingface', model: 'black-forest-labs/FLUX.1-schnell' },
        { providerId: 'opensource', model: 'flux' },
      ];
    default:
      return [
        { providerId: 'gemini', model: 'gemini-3.5-flash-lite' },
        { providerId: 'gemini', model: 'gemini-3.8-flash' },
      ];
  }
}

export function getProfileProviderOrder(profile: RoutingProfileName): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const step of getProfileRouteChain(profile)) {
    if (!seen.has(step.providerId)) {
      seen.add(step.providerId);
      out.push(step.providerId);
    }
  }
  return out;
}

export function getProfileModelChain(profile: RoutingProfileName): string[] {
  return getProfileRouteChain(profile).map((s) => `${s.providerId}/${s.model}`);
}

export function resetStickySessionsForTest(): void {
  stickySessions.clear();
}

export function getStickySessionCountForTest(): number {
  return stickySessions.size;
}

export function getStickySessionAi(
  conversationKey: string,
  profile: RoutingProfileName,
  now: number = Date.now(),
  availableProviderIds?: string[]
): {
  aiId: string;
  providerId: string;
  modelId: string;
  switched: boolean;
  summaryContext?: string;
} {
  const chain = getProfileRouteChain(profile);
  const filteredChain =
    availableProviderIds && availableProviderIds.length > 0
      ? chain.filter((c) => availableProviderIds.includes(c.providerId))
      : chain;
  const effectiveChain = filteredChain.length > 0 ? filteredChain : chain;

  const session = stickySessions.get(conversationKey);

  // Keep conversation sticky on same AI for ~30 minutes if still valid for this profile/availability
  if (session && now - session.lastActiveAt < STICKY_TIMEOUT_MS) {
    const matchInChain = effectiveChain.find(
      (c) => c.providerId === session.providerId && (!availableProviderIds || availableProviderIds.includes(c.providerId))
    );
    if (matchInChain) {
      session.lastActiveAt = now;
      return {
        aiId: `${session.providerId}/${session.modelId}`,
        providerId: session.providerId,
        modelId: session.modelId,
        switched: false,
      };
    }
  }

  const next = effectiveChain[0] || { providerId: 'gemini', model: 'gemini-3.5-flash-lite' };
  const prevLabel = session ? `${session.providerId}/${session.modelId}` : null;
  const nextLabel = `${next.providerId}/${next.model}`;
  let summaryContext: string | undefined;
  let switched = false;

  if (session && prevLabel !== nextLabel && session.recentMessages.length > 0) {
    switched = true;
    const joined = session.recentMessages
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Utilizator' : 'Asistent'}: ${redactSecretsBeforeAi(m.text).slice(0, 180)}`)
      .join('\n');
    summaryContext = redactSecretsBeforeAi(
      `[Predare sesiune anterioară de la ${prevLabel} către ${nextLabel} — rezumat scurt fără secrete]:\n${joined}`
    );
  }

  stickySessions.set(conversationKey, {
    providerId: next.providerId,
    modelId: next.model,
    lastActiveAt: now,
    recentMessages: session?.recentMessages || [],
  });

  if (stickySessions.size > 200) {
    for (const [k, v] of stickySessions.entries()) {
      if (now - v.lastActiveAt >= STICKY_TIMEOUT_MS && k !== conversationKey) {
        stickySessions.delete(k);
      }
    }
    if (stickySessions.size > 500) {
      const oldest = Array.from(stickySessions.entries()).sort((a, b) => a[1].lastActiveAt - b[1].lastActiveAt);
      for (const [k] of oldest) {
        if (stickySessions.size <= 500) break;
        if (k !== conversationKey) stickySessions.delete(k);
      }
    }
  }

  return {
    aiId: nextLabel,
    providerId: next.providerId,
    modelId: next.model,
    switched,
    summaryContext,
  };
}

export function recordStickyMessage(
  conversationKey: string,
  role: 'user' | 'assistant',
  text: string,
  aiId: string,
  now: number = Date.now(),
  providerId?: string
): string | undefined {
  const safeText = redactSecretsBeforeAi(String(text || '').slice(0, 500));
  const splitIdx = aiId.indexOf('/');
  const resolvedProvider = providerId || (splitIdx > 0 ? aiId.slice(0, splitIdx) : aiId.toLowerCase());
  const resolvedModel = splitIdx > 0 ? aiId.slice(splitIdx + 1) : aiId;

  let session = stickySessions.get(conversationKey);
  let handoverSummary: string | undefined;

  if (session && session.providerId !== resolvedProvider && session.recentMessages.length > 0) {
    const joined = session.recentMessages
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Utilizator' : 'Asistent'}: ${m.text.slice(0, 180)}`)
      .join('\n');
    handoverSummary = redactSecretsBeforeAi(
      `[Predare sesiune de la ${session.providerId}/${session.modelId} către ${resolvedProvider}/${resolvedModel}]:\n${joined}`
    );
  }

  if (!session) {
    session = {
      providerId: resolvedProvider,
      modelId: resolvedModel,
      lastActiveAt: now,
      recentMessages: [],
    };
    stickySessions.set(conversationKey, session);
  } else {
    session.providerId = resolvedProvider;
    session.modelId = resolvedModel;
    session.lastActiveAt = now;
  }

  session.recentMessages.push({ role, text: safeText });
  if (session.recentMessages.length > 20) {
    session.recentMessages = session.recentMessages.slice(-20);
  }
  return handoverSummary;
}

export function getStickySessionSnapshot(conversationKey: string): {
  providerId: string;
  modelId: string;
  lastActiveAt: number;
  messageCount: number;
} | null {
  const s = stickySessions.get(conversationKey);
  if (!s) return null;
  return {
    providerId: s.providerId,
    modelId: s.modelId,
    lastActiveAt: s.lastActiveAt,
    messageCount: s.recentMessages.length,
  };
}
