import { GoogleGenAI } from '@google/genai';

export type WorldAiProviderId =
  | 'swarm'
  | 'world_council'
  | 'gemini'
  | 'github'
  | 'claude'
  | 'openai'
  | 'deepseek'
  | 'groq'
  | 'mistral'
  | 'xai'
  | 'perplexity'
  | 'qwen'
  | 'cohere'
  | 'opensource'
  | 'muse'
  | (string & {});

export interface WorldProviderDescriptor {
  id: string;
  name: string;
  organization: string;
  model: string;
  specialty: string;
  secretEnvVar: string | null;
  isDirectKeyConfigured: boolean;
  executionMode: 'direct-api' | 'gemini-primary' | 'open-gateway' | 'universal-router';
  lifecycle?: 'classic' | 'active' | 'new';
  firstSeenAt?: string;
  lastVerifiedAt?: string;
  verifiedWorking?: boolean;
  lastTestPassed?: boolean | null;
  lastTestError?: string | null;
  errorCode?: string | null;
  trafficState?: 'green' | 'yellow' | 'grey';
  cooldownUntil?: string | null;
  catalogModelId?: string;
  sourceUrl?: string;
}

export const GEMINI_TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const;

export interface GithubModelDiagnosticEntry {
  tokenLabel: string;
  endpoint: string;
  model: string;
  statusCode: string;
  testedAt: string;
}

export interface GeminiModelDiagnosticEntry {
  keyLabel: string;
  model: string;
  statusCode: string;
  testedAt: string;
}

type GeminiClientFactory = (apiKey: string) => GoogleGenAI;
let geminiClientFactory: GeminiClientFactory = (apiKey: string) =>
  new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });

export function __setGeminiClientFactoryForTest(factory: GeminiClientFactory | null): void {
  geminiClientFactory =
    factory ??
    ((apiKey: string) =>
      new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } }));
}

const providerVerificationMap = new Map<
  string,
  { passed: boolean; testedAt: string; error?: string; errorCode?: string }
>();

const providerCooldownMap = new Map<
  string,
  { until: number; code: string; reason: string }
>();

let lastGithubDiagnostics: GithubModelDiagnosticEntry[] = [];
let lastGeminiDiagnostics: GeminiModelDiagnosticEntry[] = [];

export function getGithubModelsDiagnostics(): GithubModelDiagnosticEntry[] {
  return [...lastGithubDiagnostics];
}

export function getGeminiDiagnostics(): GeminiModelDiagnosticEntry[] {
  return [...lastGeminiDiagnostics];
}

export function sanitizeProviderError(raw: string): string {
  let safe = String(raw || '');
  const tokens = [...getAllGitHubTokens(), ...getAllGeminiKeys()];
  for (const t of tokens) {
    if (t && t.length >= 6) {
      safe = safe.split(t).join('[TOKEN_ASCUNS]');
    }
  }
  const secretKeys = [
    process.env.GEMINI_API_KEY,
    process.env.OPENAI_API_KEY,
    process.env.ANTHROPIC_API_KEY,
    process.env.OPENROUTER_API_KEY,
    process.env.GROQ_API_KEY,
    process.env.DEEPSEEK_API_KEY,
    process.env.MISTRAL_API_KEY,
    process.env.XAI_API_KEY,
    process.env.PERPLEXITY_API_KEY,
    process.env.DASHSCOPE_API_KEY,
    process.env.COHERE_API_KEY,
    process.env.TELEGRAM_BOT_TOKEN,
  ];
  for (const s of secretKeys) {
    if (s && s.trim().length >= 6) {
      safe = safe.split(s.trim()).join('[SECRET_ASCUNS]');
    }
  }
  return safe.replace(
    /(AIza[A-Za-z0-9_-]{20,}|AQ\.?[A-Za-z0-9_\.-]{12,}|ghp_[A-Za-z0-9]{15,}|gho_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{15,}|gsk_[A-Za-z0-9]{15,})/g,
    '[SECRET_ASCUNS]'
  );
}

export function setProviderCooldown(providerId: string, code: string, reason: string, durationMs: number = 60_000): void {
  providerCooldownMap.set(providerId, {
    until: Date.now() + durationMs,
    code,
    reason: sanitizeProviderError(reason),
  });
}

export function isProviderInCooldown(providerId: string, nowMs: number = Date.now()): boolean {
  const entry = providerCooldownMap.get(providerId);
  if (!entry) return false;
  if (nowMs >= entry.until) {
    providerCooldownMap.delete(providerId);
    return false;
  }
  return true;
}

export function getProviderCooldownInfo(providerId: string, nowMs: number = Date.now()): { until: number; code: string; reason: string } | null {
  if (!isProviderInCooldown(providerId, nowMs)) return null;
  return providerCooldownMap.get(providerId) || null;
}

export function clearExpiredProviderCooldowns(nowMs: number = Date.now()): number {
  let cleared = 0;
  for (const [id, entry] of providerCooldownMap.entries()) {
    if (nowMs >= entry.until) {
      providerCooldownMap.delete(id);
      cleared++;
    }
  }
  return cleared;
}

const geminiKeyCooldownMap = new Map<string, number>();

export function setGeminiKeyCooldown(key: string, durationMs: number = 60_000): void {
  geminiKeyCooldownMap.set(key, Date.now() + durationMs);
}

export function isGeminiKeyInCooldown(key: string, nowMs: number = Date.now()): boolean {
  const until = geminiKeyCooldownMap.get(key);
  if (!until) return false;
  if (nowMs >= until) {
    geminiKeyCooldownMap.delete(key);
    return false;
  }
  return true;
}

export function resetAllProviderCooldownsForTest(): void {
  providerCooldownMap.clear();
  geminiKeyCooldownMap.clear();
  geminiQuotaCooldownUntil = 0;
}

export function extractErrorCodeFromMessage(raw?: string): string | undefined {
  if (!raw) return undefined;
  const httpMatch = raw.match(/\bHTTP\s+(\d{3})\b/i) || raw.match(/\b(401|402|403|404|429|500|502|503|504)\b/);
  if (httpMatch) return `HTTP ${httpMatch[1]}`;
  if (raw.toLowerCase().includes('timeout')) return 'timeout';
  if (raw.toLowerCase().includes('neconfigurat')) return 'neconfigurat';
  return undefined;
}

export const PROVIDER_VERIFICATION_TTL_MS = 30 * 60_000;

export function markProviderTestResult(
  providerId: string,
  passed: boolean,
  error?: string,
  explicitErrorCode?: string
): void {
  const cleanErr = error ? sanitizeProviderError(error) : undefined;
  const extractedCode = explicitErrorCode || extractErrorCodeFromMessage(cleanErr) || (passed ? undefined : 'eșuat');
  providerVerificationMap.set(providerId, {
    passed,
    testedAt: new Date().toISOString(),
    error: cleanErr,
    errorCode: passed ? undefined : extractedCode,
  });
  if (passed) {
    providerCooldownMap.delete(providerId);
  }
}

export function getVerifiedWorkingProviders(): string[] {
  const active: string[] = [];
  const now = Date.now();
  for (const [id, info] of providerVerificationMap.entries()) {
    const isRecent = info.testedAt ? now - new Date(info.testedAt).getTime() < PROVIDER_VERIFICATION_TTL_MS : false;
    if (info.passed && isRecent && !isProviderInCooldown(id, now)) active.push(id);
  }
  return active;
}

export interface CouncilOpinion {
  providerId: string;
  providerName: string;
  role: string;
  modelUsed: string;
  text: string;
  durationMs: number;
  direct: boolean;
}

export interface WorldAiResult {
  text: string;
  modelUsed: string;
  routedVia: string;
  enginesUsed: string[];
  opinions?: CouncilOpinion[];
  durationMs: number;
}

export interface AiEvolutionRecord {
  id: string;
  createdAt: string;
  trigger: 'auto' | 'manual';
  enginesParticipated: string[];
  summary: string;
  appliedOptimizations: string[];
  systemHealthSnapshot: {
    whatsappConnected: boolean;
    cloudSqlOk: boolean;
    zrokRunning: boolean;
    vipCount: number;
    availableGeminiModels: number;
  };
}

export function getWorldAiProvidersStatus(): WorldProviderDescriptor[] {
  const geminiKeys = getAllGeminiKeys();
  const geminiKeysCount = geminiKeys.length;
  const hasGemini = geminiKeysCount > 0;
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasMistral = Boolean(process.env.MISTRAL_API_KEY);
  const hasXai = Boolean(process.env.XAI_API_KEY);
  const hasPerplexity = Boolean(process.env.PERPLEXITY_API_KEY);
  const hasQwen = Boolean(process.env.DASHSCOPE_API_KEY);
  const hasCohere = Boolean(process.env.COHERE_API_KEY);
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
  const hasMuse = Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN);
  const hasOllama = Boolean(process.env.OLLAMA_HOST && process.env.OLLAMA_HOST.trim());
  const githubTokensCount = getAllGitHubTokens().length;
  const hasGithub = githubTokensCount > 0;

  const rawList: WorldProviderDescriptor[] = [
    {
      id: 'swarm',
      name: 'World AI Swarm (Consiliu)',
      organization: 'Multi-Agent Orchestrator',
      model: 'Parallel Multi-Specialist Consensus',
      specialty: 'Combină simultan motoarele AI configurate și sintetizează răspunsul optim',
      secretEnvVar: null,
      isDirectKeyConfigured: hasGemini || hasOpenAI || hasAnthropic || hasOpenRouter || hasGithub || hasGroq || hasOllama,
      executionMode: 'gemini-primary',
      lifecycle: 'active',
    },
    {
      id: 'gemini',
      name: `Google Gemini${geminiKeysCount > 1 ? ` (${geminiKeysCount} chei)` : ''}`,
      organization: 'Google DeepMind',
      model: 'gemini-3.5-flash-lite / gemini-3.8-flash',
      specialty: 'Raționament multimodal rapid cu fallback 3.5 -> 3.8 și rotație între cheile Gemini multiple',
      secretEnvVar: 'GEMINI_API_KEY',
      isDirectKeyConfigured: hasGemini,
      executionMode: hasGemini ? 'direct-api' : 'universal-router',
      lifecycle: 'active',
    },
    {
      id: 'github',
      name: `GitHub Models AI${hasGithub ? ` (${githubTokensCount} tokenuri)` : ''}`,
      organization: 'GitHub & Azure AI',
      model: 'gpt-4o / gpt-4o-mini / DeepSeek-R1 / Meta-Llama-3.3-70B-Instruct',
      specialty: 'Catalog GitHub Models cu rotație automată a tokenurilor secret (scope models:read)',
      secretEnvVar: 'GITHUB_TOKEN',
      isDirectKeyConfigured: hasGithub,
      executionMode: hasGithub ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
    {
      id: 'openrouter',
      name: 'OpenRouter Gateway',
      organization: 'OpenRouter',
      model: 'openai/gpt-4o-mini / meta-llama/llama-3.3-70b-instruct',
      specialty: 'Router multi-model cu acces direct prin OPENROUTER_API_KEY',
      secretEnvVar: 'OPENROUTER_API_KEY',
      isDirectKeyConfigured: hasOpenRouter,
      executionMode: hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'active',
    },
    {
      id: 'ollama',
      name: 'Ollama Local',
      organization: 'Local Self-Hosted LLM',
      model: process.env.OLLAMA_MODEL || 'llama3',
      specialty: 'Inferență locală privată dacă OLLAMA_HOST este configurat în secrete',
      secretEnvVar: 'OLLAMA_HOST',
      isDirectKeyConfigured: hasOllama,
      executionMode: hasOllama ? 'direct-api' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'claude',
      name: 'Anthropic Claude',
      organization: 'Anthropic',
      model: 'claude-3-7-sonnet-latest',
      specialty: 'Arhitectură software, nuanță conversațională și revizie de cod',
      secretEnvVar: 'ANTHROPIC_API_KEY',
      isDirectKeyConfigured: hasAnthropic || hasOpenRouter,
      executionMode: hasAnthropic ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'openai',
      name: 'OpenAI GPT-4o',
      organization: 'OpenAI',
      model: 'gpt-4o-mini / gpt-4o',
      specialty: 'Sinteză generală, planificare de produs și automatizări structurate',
      secretEnvVar: 'OPENAI_API_KEY',
      isDirectKeyConfigured: hasOpenAI || hasOpenRouter,
      executionMode: hasOpenAI ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'deepseek',
      name: 'DeepSeek Reasoning',
      organization: 'DeepSeek AI',
      model: 'deepseek-chat',
      specialty: 'Analiză tehnică profundă, algoritmică și diagnosticare erori',
      secretEnvVar: 'DEEPSEEK_API_KEY',
      isDirectKeyConfigured: hasDeepSeek || hasOpenRouter,
      executionMode: hasDeepSeek ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'groq',
      name: 'Meta Llama 3.3 (Groq LPU)',
      organization: 'Meta & Groq',
      model: 'llama-3.3-70b-versatile',
      specialty: 'Inferență ultra-rapidă pentru fluxuri live și răspunsuri scurte',
      secretEnvVar: 'GROQ_API_KEY',
      isDirectKeyConfigured: hasGroq || hasOpenRouter,
      executionMode: hasGroq ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'mistral',
      name: 'Mistral Large',
      organization: 'Mistral AI',
      model: 'mistral-large-latest',
      specialty: 'Procesare multilingvă europeană și structurare precisă în română',
      secretEnvVar: 'MISTRAL_API_KEY',
      isDirectKeyConfigured: hasMistral || hasOpenRouter,
      executionMode: hasMistral ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'xai',
      name: 'xAI Grok',
      organization: 'xAI',
      model: 'grok-3-mini',
      specialty: 'Perspectivă directă, verificare rapidă de fapte și tone adaptive',
      secretEnvVar: 'XAI_API_KEY',
      isDirectKeyConfigured: hasXai || hasOpenRouter,
      executionMode: hasXai ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'perplexity',
      name: 'Perplexity Sonar',
      organization: 'Perplexity AI',
      model: 'sonar',
      specialty: 'Cercetare web live cu surse verificate și actualizări de cunoștințe',
      secretEnvVar: 'PERPLEXITY_API_KEY',
      isDirectKeyConfigured: hasPerplexity || hasOpenRouter,
      executionMode: hasPerplexity ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'qwen',
      name: 'Alibaba Qwen 2.5 Max',
      organization: 'Alibaba Cloud',
      model: 'qwen-max / qwen-2.5-72b',
      specialty: 'Multilingv global, cod complex și sinteză matematică avansată',
      secretEnvVar: 'DASHSCOPE_API_KEY',
      isDirectKeyConfigured: hasQwen || hasOpenRouter,
      executionMode: hasQwen ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'cohere',
      name: 'Cohere Command A / R+',
      organization: 'Cohere',
      model: 'command-a-03-2025 / command-r-plus',
      specialty: 'RAG enterprise, căutare pe documente și rezumate verificate',
      secretEnvVar: 'COHERE_API_KEY',
      isDirectKeyConfigured: hasCohere || hasOpenRouter,
      executionMode: hasCohere ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'opensource',
      name: 'Pollinations Text (Fără cheie)',
      organization: 'Pollinations Open Endpoint',
      model: 'text.pollinations.ai (catalog / openai-fast)',
      specialty: 'Redundanță text open-weight fără cheie API necesară',
      secretEnvVar: null,
      isDirectKeyConfigured: true,
      executionMode: 'open-gateway',
      lifecycle: 'classic',
    },
    {
      id: 'muse',
      name: 'Muse AI',
      organization: 'Muse API',
      model: 'muse-api (necesită MUSE_API_KEY)',
      specialty: 'Asistent creativ extern (activ doar când există MUSE_API_KEY sau META_MUSE_TOKEN)',
      secretEnvVar: 'MUSE_API_KEY',
      isDirectKeyConfigured: hasMuse,
      executionMode: hasMuse ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
  ];

  return rawList.map((item) => {
    const v = providerVerificationMap.get(item.id);
    const cd = getProviderCooldownInfo(item.id);
    const isRecent = v?.testedAt ? Date.now() - new Date(v.testedAt).getTime() < PROVIDER_VERIFICATION_TTL_MS : false;
    const isWorking = Boolean(v?.passed && isRecent && !cd);
    const expiredSuccess = Boolean(v?.passed && !isRecent);
    const errorCode =
      v?.passed === false
        ? v.errorCode || cd?.code || extractErrorCodeFromMessage(v.error) || 'eșuat'
        : cd?.code || (expiredSuccess ? 'expirat (>30m)' : null);
    const trafficState: 'green' | 'yellow' | 'grey' = !item.isDirectKeyConfigured
      ? 'grey'
      : isWorking
      ? 'green'
      : 'yellow';
    return {
      ...item,
      verifiedWorking: isWorking,
      trafficState,
      errorCode,
      lastTestPassed: v ? (v.passed === false ? false : isRecent ? true : false) : null,
      lastTestError: v?.error || cd?.reason || (expiredSuccess ? 'verificare expirată (>30m)' : null),
      cooldownUntil: cd ? new Date(cd.until).toISOString() : null,
      lastVerifiedAt: v?.testedAt,
    };
  });
}

interface OpenAICallOutcome {
  text: string | null;
  status?: number;
  error?: string;
}

async function callOpenAICompatibleDetailed(
  endpoint: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  extraHeaders?: Record<string, string>
): Promise<OpenAICallOutcome> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.65,
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) {
      return { text: null, status: res.status, error: `HTTP ${res.status}` };
    }
    const json: any = await res.json().catch(() => null);
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) {
      return { text: content.trim(), status: res.status };
    }
    return { text: null, status: res.status, error: 'Răspuns gol' };
  } catch (err: any) {
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg) };
  }
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  extraHeaders?: Record<string, string>
): Promise<string | null> {
  const out = await callOpenAICompatibleDetailed(endpoint, apiKey, model, prompt, systemInstruction, extraHeaders);
  return out.text;
}

async function callAnthropicDirectDetailed(
  apiKey: string,
  prompt: string,
  systemInstruction?: string
): Promise<OpenAICallOutcome> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-7-sonnet-latest',
        max_tokens: 800,
        ...(systemInstruction ? { system: systemInstruction } : {}),
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { text: null, status: res.status, error: `HTTP ${res.status}` };
    const json: any = await res.json().catch(() => null);
    const textPart = Array.isArray(json?.content)
      ? json.content.find((c: any) => c?.type === 'text')?.text
      : null;
    if (typeof textPart === 'string' && textPart.trim()) {
      return { text: textPart.trim(), status: res.status };
    }
    return { text: null, status: res.status, error: 'Răspuns gol' };
  } catch (err: any) {
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg) };
  }
}

export async function callOllamaApiDetailed(
  prompt: string,
  systemInstruction?: string,
  model?: string
): Promise<OpenAICallOutcome> {
  const host = process.env.OLLAMA_HOST;
  if (!host) return { text: null, error: 'OLLAMA_HOST neconfigurat' };
  const targetModel = model || process.env.OLLAMA_MODEL || 'llama3';
  try {
    const res = await fetch(`${host.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: targetModel,
        prompt: systemInstruction ? `${systemInstruction}\n\n${prompt}` : prompt,
        stream: false,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { text: null, status: res.status, error: `HTTP ${res.status}` };
    const json: any = await res.json();
    if (typeof json?.response === 'string' && json.response.trim()) {
      return { text: json.response.trim(), status: res.status };
    }
    return { text: null, status: res.status, error: 'Răspuns gol' };
  } catch (err: any) {
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg) };
  }
}

export async function callOllamaApi(
  prompt: string,
  systemInstruction?: string,
  model?: string
): Promise<string | null> {
  const out = await callOllamaApiDetailed(prompt, systemInstruction, model);
  return out.text;
}

async function discoverValidPollinationsModels(): Promise<string[]> {
  try {
    const res = await fetch('https://text.pollinations.ai/models', {
      method: 'GET',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    if (!Array.isArray(data)) return [];
    const out: string[] = [];
    for (const entry of data) {
      const name = typeof entry === 'string' ? entry : typeof entry?.name === 'string' ? entry.name : entry?.id;
      if (typeof name === 'string' && name.trim() && name.trim() !== 'openai') {
        const clean = name.trim();
        if (!entry?.input_modalities || Array.isArray(entry.input_modalities)) {
          out.push(clean);
        }
      }
      if (out.length >= 2) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function callPollinationsDirectDetailed(
  prompt: string,
  systemInstruction?: string
): Promise<OpenAICallOutcome> {
  const fullPrompt = systemInstruction ? `${systemInstruction}\n\n${prompt}` : prompt;
  let lastStatus: number | undefined;
  let lastError: string | undefined;

  const tryOpenAiPost = async (modelName: string): Promise<OpenAICallOutcome> => {
    try {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName, messages: [{ role: 'user', content: fullPrompt }] }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const text = json?.choices?.[0]?.message?.content || json?.text || (typeof json === 'string' ? json : null);
        if (text && typeof text === 'string' && text.trim()) {
          return { text: text.trim(), status: res.status };
        }
        return { text: null, status: res.status || 502, error: 'Pollinations răspuns gol' };
      }
      const errBody = await res.text().catch(() => '');
      return {
        text: null,
        status: res.status,
        error: `HTTP ${res.status}${errBody ? ` (${sanitizeProviderError(errBody).slice(0, 70)})` : ''}`,
      };
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || msg.toLowerCase().includes('timeout');
      return {
        text: null,
        error: isTimeout ? 'timeout' : sanitizeProviderError(msg),
      };
    }
  };

  // 1. Primary OpenAI-compatible POST candidate
  const primaryOut = await tryOpenAiPost('openai');
  if (primaryOut.text) {
    return primaryOut;
  }
  if (primaryOut.status !== undefined) lastStatus = primaryOut.status;
  if (primaryOut.error) lastError = primaryOut.error;

  // If alias 'openai' returned HTTP 400 (model invalid), try valid models from Pollinations public catalog
  let catalogModels: string[] = [];
  if (primaryOut.status === 400) {
    catalogModels = await discoverValidPollinationsModels();
    for (const altModel of catalogModels) {
      const altOut = await tryOpenAiPost(altModel);
      if (altOut.text) {
        return altOut;
      }
      if (altOut.status !== undefined && lastStatus === undefined) {
        lastStatus = altOut.status;
      }
      if (altOut.error && !lastError) {
        lastError = altOut.error;
      }
    }
  }

  // 2. Last reserve GET endpoint — use catalog model(s), NEVER hardcoded 'openai'
  const getModelsToTry =
    catalogModels.length > 0
      ? catalogModels
      : (await discoverValidPollinationsModels().catch(() => []));
  const effectiveGetModels = getModelsToTry.length > 0 ? getModelsToTry : ['openai-fast'];
  const encoded = encodeURIComponent(fullPrompt);

  for (const getModel of effectiveGetModels) {
    try {
      const getRes = await fetch(
        `https://text.pollinations.ai/${encoded}?model=${encodeURIComponent(getModel)}`,
        {
          method: 'GET',
          signal: AbortSignal.timeout(8000),
        }
      );
      if (getRes.ok) {
        const rawText = await getRes.text();
        if (
          rawText &&
          rawText.trim() &&
          !rawText.includes('Invalid model or alias') &&
          !rawText.includes('"status":400') &&
          !rawText.includes('402')
        ) {
          return { text: rawText.trim(), status: getRes.status };
        }
      } else {
        if (lastStatus === undefined) {
          lastStatus = getRes.status;
        }
        if (!lastError) {
          lastError = `HTTP ${getRes.status} (${getModel})`;
        } else if (getRes.status && !lastError.includes(String(getRes.status))) {
          lastError = `${lastError} / GET(${getModel}) HTTP ${getRes.status}`;
        }
      }
    } catch (err: any) {
      if (!lastError) {
        const msg = String(err?.message || err);
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || msg.toLowerCase().includes('timeout');
        lastError = isTimeout ? 'timeout' : sanitizeProviderError(msg);
      }
    }
  }

  return {
    text: null,
    status: lastStatus,
    error: `Pollinations endpoint indisponibil (${lastError || (lastStatus ? `HTTP ${lastStatus}` : 'timeout')})`,
  };
}

export async function callOpenSourcePollinationsDetailed(
  prompt: string,
  systemInstruction?: string
): Promise<OpenAICallOutcome> {
  if (process.env.OLLAMA_HOST?.trim()) {
    const ollama = await callOllamaApi(prompt, systemInstruction);
    if (ollama) return { text: ollama, status: 200 };
  }

  const poll = await callPollinationsDirectDetailed(prompt, systemInstruction);
  if (poll.text) {
    markProviderTestResult('opensource', true);
  } else {
    const code = poll.status ? `HTTP ${poll.status}` : poll.error?.toLowerCase().includes('timeout') ? 'timeout' : extractErrorCodeFromMessage(poll.error) || 'eșuat';
    markProviderTestResult('opensource', false, poll.error || code, code);
  }
  return poll;
}

async function callOpenSourcePollinations(
  prompt: string,
  systemInstruction?: string
): Promise<string | null> {
  const out = await callOpenSourcePollinationsDetailed(prompt, systemInstruction);
  return out.text;
}

let geminiQuotaCooldownUntil = 0;

export function getAllGitHubTokens(): string[] {
  const set = new Set<string>();

  // 1. GITHUB_TOKENS comma or whitespace separated
  const rawList = process.env.GITHUB_TOKENS || '';
  for (const t of rawList.split(/[,\s]+/)) {
    const clean = t.trim();
    if (clean) set.add(clean);
  }

  // 2. GITHUB_TOKEN_1 through GITHUB_TOKEN_20
  for (let i = 1; i <= 20; i++) {
    const val = process.env[`GITHUB_TOKEN_${i}`];
    if (val && typeof val === 'string' && val.trim()) {
      set.add(val.trim());
    }
  }

  // 3. Single standard tokens
  const singleCandidates = [process.env.GITHUB_TOKEN, process.env.GH_TOKEN, process.env.GITHUB_PAT];
  for (const s of singleCandidates) {
    if (s && s.trim()) set.add(s.trim());
  }

  return Array.from(set);
}

export function getAllGeminiKeys(): string[] {
  const set = new Set<string>();
  const rawList = process.env.GEMINI_API_KEYS || '';
  for (const t of rawList.split(/[,\s]+/)) {
    const clean = t.trim();
    if (clean) set.add(clean);
  }
  for (let i = 1; i <= 10; i++) {
    const val = process.env[`GEMINI_API_KEY_${i}`];
    if (val && typeof val === 'string' && val.trim()) {
      set.add(val.trim());
    }
  }
  const single = process.env.GEMINI_API_KEY;
  if (single && single.trim()) set.add(single.trim());
  return Array.from(set);
}

export async function callGitHubModelsDirectOnly(
  prompt: string,
  systemInstruction?: string,
  preferredModel: string = 'openai/gpt-4o-mini'
): Promise<{
  text: string | null;
  modelUsed?: string;
  errorCode?: string;
  diagnostics?: GithubModelDiagnosticEntry[];
}> {
  const tokens = getAllGitHubTokens();
  if (tokens.length === 0) {
    lastGithubDiagnostics = [];
    return { text: null, errorCode: 'neconfigurat', diagnostics: [] };
  }

  const rawBare = preferredModel.includes('/') ? preferredModel.split('/').slice(1).join('/') : preferredModel;
  const prefixedPreferred = preferredModel.includes('/') ? preferredModel : `openai/${preferredModel}`;

  const endpointConfigs = [
    {
      endpoint: 'https://models.github.ai/inference/chat/completions',
      models: Array.from(
        new Set([
          prefixedPreferred,
          'openai/gpt-4o-mini',
          'openai/gpt-4o',
          'deepseek/DeepSeek-R1',
          'meta/Meta-Llama-3.3-70B-Instruct',
          'microsoft/Phi-4',
        ])
      ),
    },
    {
      endpoint: 'https://models.inference.ai.azure.com/chat/completions',
      models: Array.from(
        new Set([
          rawBare,
          'gpt-4o-mini',
          'gpt-4o',
          'DeepSeek-R1',
          'Meta-Llama-3.3-70B-Instruct',
          'Phi-4',
        ])
      ),
    },
  ];

  const diagnostics: GithubModelDiagnosticEntry[] = [];
  let lastCode = 'error';

  for (let tokenIdx = 0; tokenIdx < tokens.length; tokenIdx++) {
    const token = tokens[tokenIdx];
    const tokenLabel = `Token #${tokenIdx + 1}`;
    let tokenDead = false;

    for (const cfg of endpointConfigs) {
      if (tokenDead) break;
      for (const m of cfg.models) {
        const out = await callOpenAICompatibleDetailed(
          cfg.endpoint,
          token,
          m,
          prompt,
          systemInstruction,
          { Authorization: `Bearer ${token}` }
        );
        const statusCode = out.text ? `HTTP ${out.status || 200}` : out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'error');
        diagnostics.push({
          tokenLabel,
          endpoint: cfg.endpoint.includes('models.github.ai') ? 'models.github.ai' : 'models.inference.ai.azure.com',
          model: m,
          statusCode,
          testedAt: new Date().toISOString(),
        });

        if (out.text) {
          lastGithubDiagnostics = diagnostics.slice(-20);
          return { text: out.text, modelUsed: `github/${m}`, diagnostics: lastGithubDiagnostics };
        }

        const status = out.status;
        if (status) lastCode = `HTTP ${status}`;
        else if (out.error) lastCode = sanitizeProviderError(out.error);

        // Immediately rotate to the next token on 429 rate-limit or 401/403 rejected token
        if (status === 429 || status === 401 || status === 403) {
          tokenDead = true;
          break;
        }
      }
    }
  }

  lastGithubDiagnostics = diagnostics.slice(-20);
  return { text: null, errorCode: lastCode, diagnostics: lastGithubDiagnostics };
}

export async function callGitHubModelsApi(
  prompt: string,
  systemInstruction?: string,
  preferredModel: string = 'gpt-4o'
): Promise<string | null> {
  const gh = await callGitHubModelsDirectOnly(prompt, systemInstruction, preferredModel);
  if (gh.text) return gh.text;

  // Fallback to Open-Weight collective if all GitHub tokens fail
  return await callOpenSourcePollinations(prompt, systemInstruction);
}

export async function callGeminiSafe(
  ai: GoogleGenAI | null,
  preferredModels: string[],
  unavailableIds: Set<string>,
  prompt: string,
  systemInstruction?: string
): Promise<{ text: string; modelId: string } | null> {
  const keys = getAllGeminiKeys();
  const allInCooldown = keys.length > 0 && keys.every((k) => isGeminiKeyInCooldown(k));
  if (allInCooldown) {
    markProviderTestResult('gemini', false, 'Toate cheile Gemini sunt în cooldown temporar (HTTP 429)', 'HTTP 429');
    const ghRes = await callGitHubModelsApi(prompt, systemInstruction);
    if (ghRes) {
      markProviderTestResult('github', true);
      return { text: ghRes, modelId: 'github/models-failover (Quota Limit Protected)' };
    }
    const openRes = await callOpenSourcePollinations(prompt, systemInstruction);
    if (openRes) {
      markProviderTestResult('opensource', true);
      return { text: openRes, modelId: 'opensource/pollinations-failover' };
    }
  }

  const clientEntries: { client: GoogleGenAI; key?: string; keyLabel: string }[] = [];
  if (keys.length > 0) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (isGeminiKeyInCooldown(k)) continue;
      clientEntries.push({
        key: k,
        keyLabel: `Cheie #${i + 1}`,
        client: geminiClientFactory(k),
      });
    }
  } else if (ai) {
    clientEntries.push({ client: ai, keyLabel: 'Cheie implicită' });
  }

  const baseModels = preferredModels.length > 0 ? preferredModels : [...GEMINI_TEXT_MODELS];
  const filtered = baseModels.filter((m) => !unavailableIds.has(m));
  const list = filtered.length > 0 ? filtered : [...GEMINI_TEXT_MODELS];

  const diagBatch: GeminiModelDiagnosticEntry[] = [];
  let lastFailureSummary = '';
  let lastFailureCode = '';

  for (const { client, key, keyLabel } of clientEntries) {
    for (const modelId of list) {
      try {
        const res = await client.models.generateContent({
          model: modelId,
          contents: prompt,
          config: systemInstruction ? { systemInstruction } : undefined,
        });
        if (res.text && res.text.trim()) {
          diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() });
          lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
          markProviderTestResult('gemini', true);
          return { text: res.text.trim(), modelId };
        }
      } catch (err: any) {
        const msg = String(err?.message || err);
        const statusNum = Number(err?.status || err?.code || 0);
        if (
          statusNum === 429 ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('rate-limits') ||
          msg.includes('Quota limits exceeded')
        ) {
          lastFailureCode = 'HTTP 429';
          lastFailureSummary = `${modelId}: HTTP 429`;
          diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 429', testedAt: new Date().toISOString() });
          if (key) setGeminiKeyCooldown(key, 60_000);
          break; // try next key immediately
        }
        if (statusNum === 401 || statusNum === 403 || msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
          lastFailureCode = statusNum === 403 || msg.includes('403') ? 'HTTP 403' : 'HTTP 401';
          lastFailureSummary = `${modelId}: ${lastFailureCode}`;
          diagBatch.push({ keyLabel, model: modelId, statusCode: lastFailureCode, testedAt: new Date().toISOString() });
          if (key) setGeminiKeyCooldown(key, 5 * 60_000);
          break; // try next key immediately
        }
        if (
          statusNum === 404 ||
          msg.includes('NOT_FOUND') ||
          msg.includes('"code":404') ||
          msg.includes('404') ||
          msg.includes('no longer available')
        ) {
          // 404 on a model moves to next model and then next key WITHOUT rejecting/cooling down the key
          lastFailureCode = 'HTTP 404';
          lastFailureSummary = `${modelId}: HTTP 404`;
          diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 404', testedAt: new Date().toISOString() });
          continue;
        }
        const extracted = extractErrorCodeFromMessage(msg) || (msg.toLowerCase().includes('timeout') ? 'timeout' : 'eșuat');
        lastFailureCode = extracted;
        lastFailureSummary = `${modelId}: ${extracted}`;
        diagBatch.push({ keyLabel, model: modelId, statusCode: extracted, testedAt: new Date().toISOString() });
      }
    }
  }

  if (diagBatch.length > 0) {
    lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
  }
  if (keys.length > 0 || ai) {
    markProviderTestResult(
      'gemini',
      false,
      lastFailureSummary || 'Gemini nu a returnat răspuns',
      lastFailureCode || 'eșuat'
    );
  }

  const ghFallback = await callGitHubModelsApi(prompt, systemInstruction);
  if (ghFallback) {
    markProviderTestResult('github', true);
    return { text: ghFallback, modelId: 'github/models-failover' };
  }

  const openFallback = await callOpenSourcePollinations(prompt, systemInstruction);
  if (openFallback) {
    markProviderTestResult('opensource', true);
    return { text: openFallback, modelId: 'opensource/pollinations-failover' };
  }

  return null;
}

async function invokeSingleWorldProvider(
  provider: string,
  prompt: string,
  systemInstruction: string | undefined,
  ai: GoogleGenAI | null,
  unavailableIds: Set<string>
): Promise<{ text: string; modelUsed: string; direct: boolean } | null> {
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const isDynamicDiscovered = provider.startsWith('net:') || provider.includes('/');
  const dynamicSlug = provider.startsWith('net:') ? provider.slice(4) : provider;

  try {
    if (isDynamicDiscovered) {
      if (openRouterKey && dynamicSlug.includes('/')) {
        const text = await callOpenAICompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          dynamicSlug,
          prompt,
          systemInstruction,
          { 'X-Title': 'WhatsOmni AI' }
        );
        if (text) {
          markProviderTestResult(provider, true);
          return { text, modelUsed: `${dynamicSlug} (OpenRouter Live)`, direct: true };
        }
      }
      markProviderTestResult(provider, false, 'Necesită OPENROUTER_API_KEY valid');
      return null;
    }

    if (provider === 'gemini') {
      const gem = await callGeminiSafe(
        ai,
        [...GEMINI_TEXT_MODELS],
        unavailableIds,
        prompt,
        systemInstruction
      );
      if (gem) {
        return { text: gem.text, modelUsed: gem.modelId, direct: !gem.modelId.includes('failover') };
      }
      return null;
    }

    if (provider === 'openai' && process.env.OPENAI_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.openai.com/v1/chat/completions',
        process.env.OPENAI_API_KEY,
        'gpt-4o-mini',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('openai', true);
        return { text: out.text, modelUsed: 'OpenAI GPT-4o-mini', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'OpenAI eșuat');
      markProviderTestResult('openai', false, code, code);
      return null;
    }

    if (provider === 'claude' && process.env.ANTHROPIC_API_KEY) {
      const out = await callAnthropicDirectDetailed(process.env.ANTHROPIC_API_KEY, prompt, systemInstruction);
      if (out.text) {
        markProviderTestResult('claude', true);
        return { text: out.text, modelUsed: 'Anthropic Claude 3.7 Sonnet', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Claude eșuat');
      markProviderTestResult('claude', false, code, code);
      return null;
    }

    if (provider === 'deepseek' && process.env.DEEPSEEK_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.deepseek.com/chat/completions',
        process.env.DEEPSEEK_API_KEY,
        'deepseek-chat',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('deepseek', true);
        return { text: out.text, modelUsed: 'DeepSeek Chat', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'DeepSeek eșuat');
      markProviderTestResult('deepseek', false, code, code);
      return null;
    }

    if (provider === 'groq' && process.env.GROQ_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.groq.com/openai/v1/chat/completions',
        process.env.GROQ_API_KEY,
        'llama-3.3-70b-versatile',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('groq', true);
        return { text: out.text, modelUsed: 'Meta Llama 3.3 70B (Groq)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Groq eșuat');
      markProviderTestResult('groq', false, code, code);
      return null;
    }

    if (provider === 'mistral' && process.env.MISTRAL_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.mistral.ai/v1/chat/completions',
        process.env.MISTRAL_API_KEY,
        'mistral-large-latest',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('mistral', true);
        return { text: out.text, modelUsed: 'Mistral Large', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Mistral eșuat');
      markProviderTestResult('mistral', false, code, code);
      return null;
    }

    if (provider === 'xai' && process.env.XAI_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.x.ai/v1/chat/completions',
        process.env.XAI_API_KEY,
        'grok-3-mini',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('xai', true);
        return { text: out.text, modelUsed: 'xAI Grok 3 Mini', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'xAI eșuat');
      markProviderTestResult('xai', false, code, code);
      return null;
    }

    if (provider === 'perplexity' && process.env.PERPLEXITY_API_KEY) {
      const out = await callOpenAICompatibleDetailed(
        'https://api.perplexity.ai/chat/completions',
        process.env.PERPLEXITY_API_KEY,
        'sonar',
        prompt,
        systemInstruction
      );
      if (out.text) {
        markProviderTestResult('perplexity', true);
        return { text: out.text, modelUsed: 'Perplexity Sonar', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Perplexity eșuat');
      markProviderTestResult('perplexity', false, code, code);
      return null;
    }

    if (openRouterKey && provider !== 'gemini' && provider !== 'opensource' && provider !== 'openrouter') {
      const orModelMap: Record<string, string> = {
        claude: 'anthropic/claude-3.5-sonnet',
        openai: 'openai/gpt-4o-mini',
        deepseek: 'deepseek/deepseek-chat',
        groq: 'meta-llama/llama-3.3-70b-instruct',
        mistral: 'mistralai/mistral-large',
        xai: 'x-ai/grok-2-1212',
        perplexity: 'perplexity/sonar',
        qwen: 'qwen/qwen-2.5-72b-instruct',
        cohere: 'cohere/command-r-plus',
      };
      const orModel = orModelMap[provider];
      if (orModel) {
        const out = await callOpenAICompatibleDetailed(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          orModel,
          prompt,
          systemInstruction,
          { 'X-Title': 'WhatsOmni AI' }
        );
        if (out.text) {
          markProviderTestResult(provider, true);
          return { text: out.text, modelUsed: `${orModel} (OpenRouter)`, direct: true };
        }
        const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'OpenRouter eșuat');
        markProviderTestResult(provider, false, code, code);
        return null;
      }
    }

    if (provider === 'openrouter' && openRouterKey) {
      const out = await callOpenAICompatibleDetailed(
        'https://openrouter.ai/api/v1/chat/completions',
        openRouterKey,
        'openai/gpt-4o-mini',
        prompt,
        systemInstruction,
        { 'X-Title': 'Alexia AI' }
      );
      if (out.text) {
        markProviderTestResult('openrouter', true);
        return { text: out.text, modelUsed: 'OpenRouter (openai/gpt-4o-mini)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'OpenRouter nu a răspuns');
      markProviderTestResult('openrouter', false, code, code);
      return null;
    }

    if (provider === 'github' && getAllGitHubTokens().length > 0) {
      const gh = await callGitHubModelsDirectOnly(prompt, systemInstruction);
      if (gh.text) {
        markProviderTestResult('github', true);
        return { text: gh.text, modelUsed: gh.modelUsed || 'GitHub Models AI', direct: true };
      }
      markProviderTestResult('github', false, gh.errorCode || 'Tokenurile GitHub Models nu au răspuns', gh.errorCode);
      return null;
    }

    if (provider === 'ollama') {
      const ol = await callOllamaApiDetailed(prompt, systemInstruction);
      if (ol.text) {
        markProviderTestResult('ollama', true);
        return { text: ol.text, modelUsed: `Ollama (${process.env.OLLAMA_MODEL || 'llama3'})`, direct: true };
      }
      const code = ol.status ? `HTTP ${ol.status}` : sanitizeProviderError(ol.error || 'Ollama indisponibil');
      markProviderTestResult('ollama', false, code, code);
      return null;
    }

    if (provider === 'opensource') {
      const openOut = await callOpenSourcePollinationsDetailed(prompt, systemInstruction);
      if (openOut.text) {
        return {
          text: openOut.text,
          modelUsed: 'Pollinations Text (Fără cheie)',
          direct: true,
        };
      }
      return null;
    }

    if (provider === 'muse') {
      const museKey = process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN;
      if (museKey) {
        const out = await callOpenAICompatibleDetailed(
          'https://api.muse.ai/v1/chat/completions',
          museKey,
          'muse-api',
          prompt,
          systemInstruction
        );
        if (out.text) {
          markProviderTestResult('muse', true);
          return { text: out.text, modelUsed: 'Muse AI (Direct)', direct: true };
        }
        const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Apel Muse API eșuat');
        markProviderTestResult('muse', false, code, code);
      } else {
        markProviderTestResult('muse', false, 'Neconfigurat (lipsește MUSE_API_KEY)', 'neconfigurat');
      }
      return null;
    }
  } catch (err: any) {
    const code = extractErrorCodeFromMessage(err?.message);
    markProviderTestResult(provider, false, err?.message || 'Eroare apel', code);
    return null;
  }

  markProviderTestResult(provider, false, 'Cheie API neconfigurată', 'neconfigurat');
  return null;
}

export async function runWorldAiSwarm(params: {
  prompt: string;
  provider?: WorldAiProviderId;
  systemInstruction?: string;
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
  compactMode?: boolean;
}): Promise<WorldAiResult> {
  const start = Date.now();
  const { prompt, provider = 'swarm', systemInstruction, ai, unavailableIds, compactMode = false } = params;

  if (provider !== 'swarm' && provider !== 'world_council') {
    const single = await invokeSingleWorldProvider(provider, prompt, systemInstruction, ai, unavailableIds);
    if (!single) {
      throw new Error(`Motorul ${provider} nu a putut genera un răspuns momentan.`);
    }
    return {
      text: single.text,
      modelUsed: single.modelUsed,
      routedVia: single.direct ? 'direct' : 'universal-router',
      enginesUsed: [single.modelUsed],
      durationMs: Date.now() - start,
    };
  }

  // Parallel Swarm Council: query available direct external engines + Gemini + OpenSource
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
  const directCandidates: Array<{
    id: Exclude<WorldAiProviderId, 'swarm' | 'world_council'>;
    label: string;
    role: string;
    configured: boolean;
  }> = [
    { id: 'github', label: 'GitHub Models AI', role: 'Failover Quota & Diagnoză', configured: getAllGitHubTokens().length > 0 },
    { id: 'openai', label: 'OpenAI GPT-4o', role: 'Structură & Produs', configured: Boolean(process.env.OPENAI_API_KEY || hasOpenRouter) },
    { id: 'claude', label: 'Anthropic Claude', role: 'Arhitectură & Nuanță', configured: Boolean(process.env.ANTHROPIC_API_KEY || hasOpenRouter) },
    { id: 'deepseek', label: 'DeepSeek R1/Chat', role: 'Inginerie & Logică', configured: Boolean(process.env.DEEPSEEK_API_KEY || hasOpenRouter) },
    { id: 'groq', label: 'Meta Llama 3.3 (Groq)', role: 'Viteză Instant', configured: Boolean(process.env.GROQ_API_KEY || hasOpenRouter) },
    { id: 'mistral', label: 'Mistral Large', role: 'Claritate în Română', configured: Boolean(process.env.MISTRAL_API_KEY || hasOpenRouter) },
    { id: 'xai', label: 'xAI Grok', role: 'Verificare Directă', configured: Boolean(process.env.XAI_API_KEY || hasOpenRouter) },
    { id: 'perplexity', label: 'Perplexity Sonar', role: 'Cercetare Web Live', configured: Boolean(process.env.PERPLEXITY_API_KEY || hasOpenRouter) },
    { id: 'qwen', label: 'Alibaba Qwen 2.5', role: 'Inginerie Multilingvă', configured: Boolean(process.env.DASHSCOPE_API_KEY || hasOpenRouter) },
    { id: 'cohere', label: 'Cohere Command A', role: 'Sinteză RAG', configured: Boolean(process.env.COHERE_API_KEY || hasOpenRouter) },
    { id: 'muse', label: 'Muse AI', role: 'Stil & Creativitate', configured: Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN) },
  ];

  const councilTasks: Array<Promise<CouncilOpinion | null>> = [];

  for (const ext of directCandidates.filter((c) => c.configured)) {
    const t0 = Date.now();
    councilTasks.push(
      invokeSingleWorldProvider(ext.id, prompt, systemInstruction, ai, unavailableIds)
        .then((res) =>
          res
            ? {
                providerId: ext.id,
                providerName: ext.label,
                role: ext.role,
                modelUsed: res.modelUsed,
                text: res.text,
                durationMs: Date.now() - t0,
                direct: res.direct,
              }
            : null
        )
        .catch(() => null)
    );
  }

  // Only include Gemini specialist nodes when Gemini keys or client are actually configured
  if (getAllGeminiKeys().length > 0 || Boolean(ai)) {
    const specialistNodes = [
      {
        id: 'gemini_lite_speed',
        name: 'Gemini 3.5 Flash Lite',
        role: 'Optimizare & Viteză',
        model: 'gemini-3.5-flash-lite',
        sys:
          systemInstruction ||
          'Ești specialistul de Viteză și Claritate din Consiliul Global AI. Răspunde direct la esență în limba română (2 fraze clare).',
      },
      {
        id: 'gemini_flash_core',
        name: 'Gemini 3.8 Flash',
        role: 'Arhitect Soluții & WhatsApp',
        model: 'gemini-3.8-flash',
        sys:
          systemInstruction ||
          'Ești specialistul Arhitect din Consiliul Global AI. Oferă cea mai practică, naturală și eficientă perspectivă în limba română (concis, 2-3 fraze).',
      },
    ];

    for (const node of specialistNodes) {
      const t0 = Date.now();
      councilTasks.push(
        callGeminiSafe(ai, [node.model, ...GEMINI_TEXT_MODELS], unavailableIds, prompt, node.sys)
          .then((res) =>
            res
              ? {
                  providerId: node.id,
                  providerName: node.name,
                  role: node.role,
                  modelUsed: res.modelId,
                  text: res.text,
                  durationMs: Date.now() - t0,
                  direct: true,
                }
              : null
          )
          .catch(() => null)
      );
    }
  }

  if (!compactMode) {
    const tOpen = Date.now();
    councilTasks.push(
      callOpenSourcePollinations(
        prompt,
        'Răspunde scurt și la obiect în limba română (maxim 2-3 fraze) cu un punct de vedere practic.'
      )
        .then((txt) =>
          txt
            ? {
                providerId: 'opensource',
                providerName: 'Open-Weight Collective',
                role: 'Redundanță Open-Source',
                modelUsed: 'Pollinations Open Endpoint',
                text: txt,
                durationMs: Date.now() - tOpen,
                direct: true,
              }
            : null
        )
        .catch(() => null)
    );
  }

  const settled = await Promise.allSettled(councilTasks);
  const opinions: CouncilOpinion[] = settled
    .map((r) => (r.status === 'fulfilled' ? r.value : null))
    .filter((x): x is CouncilOpinion => Boolean(x && x.text));

  if (opinions.length === 0) {
    const fallbackEmergency =
      (await callGitHubModelsApi(prompt, systemInstruction)) ||
      (await callOpenSourcePollinations(prompt, systemInstruction));
    if (fallbackEmergency) {
      return {
        text: fallbackEmergency,
        modelUsed: 'Consiliul Global Multi-AI (Failover GitHub Models & Open-Weight)',
        routedVia: 'emergency-failover',
        enginesUsed: ['GitHub Models / Open-Weight'],
        durationMs: Date.now() - start,
      };
    }
    throw new Error('Niciun motor AI nu este disponibil momentan pentru a genera un răspuns.');
  }

  if (opinions.length === 1) {
    return {
      text: opinions[0].text,
      modelUsed: `Consiliul Multi-AI (${opinions[0].providerName})`,
      routedVia: 'swarm-single',
      enginesUsed: [opinions[0].modelUsed],
      opinions,
      durationMs: Date.now() - start,
    };
  }

  // Synthesize consensus answer combining all gathered AI opinions
  const synthesisInput = opinions
    .map((op, i) => `[${i + 1}. ${op.providerName} · ${op.role}]: ${op.text}`)
    .join('\n\n');

  const synthSys = compactMode
    ? `${systemInstruction || 'Ești Alexandru pe WhatsApp.'} Sintetizează ideile de mai jos într-un singur răspuns natural, scurt (1-2 fraze), cald și direct în limba română, fără să menționezi AI-uri sau etichete.`
    : `Ești Moderatorul Consiliului Global Multi-AI al platformei Alexia (WhatsOmni AI). Sintetizează perspectivele primite într-un singur răspuns clar, coerent, practic și bine structurat în limba română.`;

  const synthRes = await callGeminiSafe(
    ai,
    [...GEMINI_TEXT_MODELS],
    unavailableIds,
    `Întrebare / Mesaj original: "${prompt}"\n\nAnalize de la motoarele Consiliului:\n${synthesisInput}\n\nFormulează sinteza finală optimă:`,
    synthSys
  );

  const finalText = synthRes?.text || opinions[0].text;
  const enginesUsed = opinions.map((o) => o.providerName);

  return {
    text: finalText,
    modelUsed: `Consiliul Global Multi-AI (${opinions.length} motoare)`,
    routedVia: 'swarm-consensus',
    enginesUsed,
    opinions,
    durationMs: Date.now() - start,
  };
}

export interface RotationCandidate {
  id: string;
  configured: boolean;
  execute: () => Promise<{ text: string | null; modelUsed: string; status?: number; error?: string }>;
}

/**
 * Pure rotation engine: executes at most ONE successful AI call across configured candidates.
 * On 429, 401, 404, or timeout, marks temporary cooldown for that provider and moves immediately
 * to the next configured AI provider without exposing secrets.
 */
export async function executeAiRotationChain(
  candidates: RotationCandidate[],
  cooldownDurationMs: number = 60_000
): Promise<{
  ok: true;
  text: string;
  modelUsed: string;
  providerId: string;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
} | {
  ok: false;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
}> {
  let lastAttemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt === 2) {
      await new Promise((r) => setTimeout(r, 1000));
      for (const [id, entry] of providerCooldownMap.entries()) {
        if (!entry.code.includes('401') && !entry.code.includes('403')) {
          providerCooldownMap.delete(id);
        }
      }
    }
    const attemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];

    for (const cand of candidates) {
      if (!cand.configured) continue;
      if (isProviderInCooldown(cand.id)) {
        const info = getProviderCooldownInfo(cand.id);
        attemptsLog.push({
          providerId: cand.id,
          error: `blocat temporar (${info?.code || 'cooldown'})`,
        });
        continue;
      }

      try {
        const out = await cand.execute();
        if (out.text && out.text.trim()) {
          markProviderTestResult(cand.id, true);
          return {
            ok: true,
            text: out.text.trim(),
            modelUsed: out.modelUsed,
            providerId: cand.id,
            attemptsLog,
          };
        }

        const codeNum = out.status;
        const errText = sanitizeProviderError(out.error || (codeNum ? `HTTP ${codeNum}` : 'fără răspuns'));
        const isTimeout = errText.toLowerCase().includes('timeout');
        const explicitCode = codeNum ? `HTTP ${codeNum}` : isTimeout ? 'timeout' : extractErrorCodeFromMessage(errText);
        const isCooldownCode = codeNum === 429 || codeNum === 401 || codeNum === 403 || codeNum === 404 || isTimeout;
        if (isCooldownCode) {
          const blockMs = codeNum === 401 || codeNum === 403 ? 5 * 60_000 : cooldownDurationMs;
          setProviderCooldown(cand.id, explicitCode || 'timeout', errText, blockMs);
        }
        markProviderTestResult(cand.id, false, errText, explicitCode);
        attemptsLog.push({ providerId: cand.id, status: codeNum, error: errText });
      } catch (err: any) {
        const msg = sanitizeProviderError(err?.message || String(err));
        const codeMatch = msg.match(/\b(400|401|402|403|429|404)\b/);
        const extractedCode = codeMatch ? `HTTP ${codeMatch[1]}` : (msg.toLowerCase().includes('timeout') ? 'timeout' : 'eșuat');
        const isCooldownErr =
          msg.includes('429') ||
          msg.includes('401') ||
          msg.includes('403') ||
          msg.includes('404') ||
          msg.toLowerCase().includes('timeout');
        if (isCooldownErr) {
          const blockMs = extractedCode === 'HTTP 401' || extractedCode === 'HTTP 403' ? 5 * 60_000 : cooldownDurationMs;
          setProviderCooldown(cand.id, extractedCode, msg, blockMs);
        }
        markProviderTestResult(cand.id, false, msg, extractedCode);
        attemptsLog.push({ providerId: cand.id, error: msg });
      }
    }

    lastAttemptsLog = attemptsLog;
  }

  return { ok: false, attemptsLog: lastAttemptsLog };
}

/**
 * Răspuns normal cu UN SINGUR apel AI reușit (regula proiectului).
 * Rotație automată între toate motoarele configurate real:
 * Gemini -> GitHub Models (cu rotație tokenuri) -> OpenRouter -> Ollama -> Groq / OpenAI / Claude / DeepSeek / Mistral / xAI -> Pollinations text (fără cheie).
 * La 429, 401, 404 sau timeout, blochează temporar motorul și trece automat la următorul.
 */
export async function runSingleAiReply(params: {
  prompt: string;
  systemInstruction?: string;
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
}): Promise<WorldAiResult> {
  const start = Date.now();
  const { prompt, systemInstruction, ai, unavailableIds } = params;

  const candidates: RotationCandidate[] = [
    {
      id: 'gemini',
      configured: getAllGeminiKeys().length > 0 || Boolean(ai),
      execute: async () => {
        const keys = getAllGeminiKeys();
        const clientEntries: { client: GoogleGenAI; key?: string; keyLabel: string }[] = [];
        if (keys.length > 0) {
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (isGeminiKeyInCooldown(k)) continue;
            clientEntries.push({
              key: k,
              keyLabel: `Cheie #${i + 1}`,
              client: geminiClientFactory(k),
            });
          }
        } else if (ai) {
          clientEntries.push({ client: ai, keyLabel: 'Cheie implicită' });
        }

        if (clientEntries.length === 0) {
          const anyInCooldown = keys.some((k) => isGeminiKeyInCooldown(k));
          return {
            text: null,
            modelUsed: 'gemini',
            status: anyInCooldown ? 429 : undefined,
            error: anyInCooldown
              ? 'Toate cheile Gemini sunt în cooldown temporar (429)'
              : 'Gemini neconfigurat (lipsesc cheile API)',
          };
        }

        const modelsToTry = [...GEMINI_TEXT_MODELS];
        let lastStatus: number | undefined;
        let lastModelFailed = modelsToTry[0];
        let lastError = 'Gemini nu a returnat răspuns cu nicio cheie';
        const diagBatch: GeminiModelDiagnosticEntry[] = [];

        for (const { client, key, keyLabel } of clientEntries) {
          for (const modelId of modelsToTry) {
            try {
              const res = await client.models.generateContent({
                model: modelId,
                contents: prompt,
                config: systemInstruction ? { systemInstruction } : undefined,
              });
              if (res.text && res.text.trim()) {
                diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() });
                lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
                return { text: res.text.trim(), modelUsed: modelId };
              }
            } catch (err: any) {
              const msg = String(err?.message || err);
              const statusNum = Number(err?.status || err?.code || 0);
              lastModelFailed = modelId;
              if (
                statusNum === 429 ||
                msg.includes('429') ||
                msg.includes('RESOURCE_EXHAUSTED') ||
                msg.includes('rate-limits') ||
                msg.includes('Quota limits exceeded')
              ) {
                lastStatus = 429;
                lastError = `${modelId}: HTTP 429 quota depășită`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 429', testedAt: new Date().toISOString() });
                if (key) setGeminiKeyCooldown(key, 60_000);
                break; // try next key
              }
              if (statusNum === 401 || statusNum === 403 || msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
                lastStatus = statusNum === 403 || msg.includes('403') ? 403 : 401;
                lastError = `${modelId}: HTTP ${lastStatus} cheie respinsă`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: `HTTP ${lastStatus}`, testedAt: new Date().toISOString() });
                if (key) setGeminiKeyCooldown(key, 5 * 60_000);
                break; // try next key
              }
              if (
                statusNum === 404 ||
                msg.includes('NOT_FOUND') ||
                msg.includes('"code":404') ||
                msg.includes('404') ||
                msg.includes('no longer available')
              ) {
                lastStatus = 404;
                lastError = `${modelId}: HTTP 404 model indisponibil`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 404', testedAt: new Date().toISOString() });
                continue; // 404 tries next model and then next key WITHOUT cooling down key
              }
              if (msg.toLowerCase().includes('timeout')) {
                lastError = `${modelId}: timeout`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: 'timeout', testedAt: new Date().toISOString() });
              } else {
                lastError = `${modelId}: ${sanitizeProviderError(msg)}`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: extractErrorCodeFromMessage(msg) || 'eșuat', testedAt: new Date().toISOString() });
              }
            }
          }
        }
        if (diagBatch.length > 0) {
          lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
        }
        return { text: null, modelUsed: lastModelFailed, status: lastStatus, error: lastError };
      },
    },
    {
      id: 'github',
      configured: getAllGitHubTokens().length > 0,
      execute: async () => {
        const gh = await callGitHubModelsDirectOnly(prompt, systemInstruction, 'gpt-4o');
        if (gh.text) {
          return { text: gh.text, modelUsed: gh.modelUsed || 'GitHub Models AI' };
        }
        const statusNum = gh.errorCode?.startsWith('HTTP ') ? Number(gh.errorCode.slice(5)) : undefined;
        return {
          text: null,
          modelUsed: 'GitHub Models AI',
          status: statusNum,
          error: gh.errorCode || 'GitHub Models indisponibil',
        };
      },
    },
    {
      id: 'openrouter',
      configured: Boolean(process.env.OPENROUTER_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://openrouter.ai/api/v1/chat/completions',
          process.env.OPENROUTER_API_KEY,
          'openai/gpt-4o-mini',
          prompt,
          systemInstruction,
          { 'X-Title': 'Alexia AI' }
        );
        return {
          text: out.text,
          modelUsed: 'OpenRouter (openai/gpt-4o-mini)',
          status: out.status,
          error: out.error,
        };
      },
    },
    {
      id: 'ollama',
      configured: Boolean(process.env.OLLAMA_HOST && process.env.OLLAMA_HOST.trim()),
      execute: async () => {
        const out = await callOllamaApiDetailed(prompt, systemInstruction);
        return {
          text: out.text,
          modelUsed: `Ollama (${process.env.OLLAMA_MODEL || 'llama3'})`,
          status: out.status,
          error: out.error,
        };
      },
    },
    {
      id: 'groq',
      configured: Boolean(process.env.GROQ_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.groq.com/openai/v1/chat/completions',
          process.env.GROQ_API_KEY,
          'llama-3.3-70b-versatile',
          prompt,
          systemInstruction
        );
        return {
          text: out.text,
          modelUsed: 'Meta Llama 3.3 70B (Groq)',
          status: out.status,
          error: out.error,
        };
      },
    },
    {
      id: 'openai',
      configured: Boolean(process.env.OPENAI_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.openai.com/v1/chat/completions',
          process.env.OPENAI_API_KEY,
          'gpt-4o-mini',
          prompt,
          systemInstruction
        );
        return { text: out.text, modelUsed: 'OpenAI GPT-4o-mini', status: out.status, error: out.error };
      },
    },
    {
      id: 'claude',
      configured: Boolean(process.env.ANTHROPIC_API_KEY),
      execute: async () => {
        const out = await callAnthropicDirectDetailed(process.env.ANTHROPIC_API_KEY!, prompt, systemInstruction);
        return {
          text: out.text,
          modelUsed: 'Anthropic Claude 3.7 Sonnet',
          status: out.status,
          error: out.error,
        };
      },
    },
    {
      id: 'deepseek',
      configured: Boolean(process.env.DEEPSEEK_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.deepseek.com/chat/completions',
          process.env.DEEPSEEK_API_KEY,
          'deepseek-chat',
          prompt,
          systemInstruction
        );
        return { text: out.text, modelUsed: 'DeepSeek Chat', status: out.status, error: out.error };
      },
    },
    {
      id: 'mistral',
      configured: Boolean(process.env.MISTRAL_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.mistral.ai/v1/chat/completions',
          process.env.MISTRAL_API_KEY,
          'mistral-large-latest',
          prompt,
          systemInstruction
        );
        return { text: out.text, modelUsed: 'Mistral Large', status: out.status, error: out.error };
      },
    },
    {
      id: 'xai',
      configured: Boolean(process.env.XAI_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.x.ai/v1/chat/completions',
          process.env.XAI_API_KEY,
          'grok-3-mini',
          prompt,
          systemInstruction
        );
        return { text: out.text, modelUsed: 'xAI Grok 3 Mini', status: out.status, error: out.error };
      },
    },
    {
      id: 'opensource',
      configured: true,
      execute: async () => {
        const out = await callPollinationsDirectDetailed(prompt, systemInstruction);
        return {
          text: out.text,
          modelUsed: 'Pollinations Text (Fără cheie)',
          status: out.status,
          error: out.error,
        };
      },
    },
  ];

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      executeAiRotationChain(candidates, 90_000),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 90_000);
      }),
    ]);

    if (!res || !res.ok) {
      const summaryErr =
        res && !res.ok && res.attemptsLog.length > 0
          ? res.attemptsLog.map((a) => `${a.providerId}: ${a.error || a.status || 'eșuat'}`).join('; ')
          : 'timeout global 90s';
      throw new Error(`Motorul AI este indisponibil momentan (${sanitizeProviderError(summaryErr)}).`);
    }

    return {
      text: res.text,
      modelUsed: res.modelUsed,
      routedVia: 'single-call',
      enginesUsed: [res.modelUsed],
      durationMs: Date.now() - start,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface AutonomousRepairReport {
  timestamp: string;
  subsystem: string;
  issueDetected: string;
  participatingAis: string[];
  consensusDiagnosis: string;
  autonomousActionsTaken: string[];
  resolved: boolean;
  healthScore: number;
}

export async function runGlobalAiSelfRepairEngine(params: {
  subsystem?: string;
  errorContext?: string;
  ai?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
  extraContext?: any;
  currentHealthScore?: number;
}): Promise<AutonomousRepairReport> {
  const subsystem = params.subsystem || 'core_platform';
  const errorContext = params.errorContext || 'Verificare proactivă automată de integritate';
  const unavailable = params.unavailableIds || new Set<string>();
  const ai = params.ai || null;

  const prompt = `ALERTA DE AUTO-REPARARE PENTRU SUBSISTEMUL: "${subsystem}".
Context incident: "${errorContext}".
Detalii platformă: WhatsApp Baileys, Galerie imagini tematice, Cloud SQL PostgreSQL, Quota Failover GitHub API, Serviciu zrok.
Misiunea ta: Evaluează cauza probabilă și specifică pașii concreți de remediere.`;

  const sysInstruction = `Ești sistemul de diagnostic WhatsOmni AI. Răspunde scurt și cinstit în limba română (2-3 propoziții clare) fără să inventezi reușite neverificate.`;

  const swarmRes = await runWorldAiSwarm({
    prompt,
    provider: 'swarm',
    systemInstruction: sysInstruction,
    ai,
    unavailableIds: unavailable,
    compactMode: false,
  }).catch(() => null);

  const participatingAis =
    swarmRes?.enginesUsed && swarmRes.enginesUsed.length > 0 ? swarmRes.enginesUsed : [];

  const actions = swarmRes?.text
    ? [`Diagnostic AI rulat pentru "${subsystem}" (${participatingAis.length} motoare au răspuns).`]
    : [`Niciun motor AI nu a răspuns la diagnoza pentru "${subsystem}".`];

  return {
    timestamp: new Date().toISOString(),
    subsystem,
    issueDetected: errorContext,
    participatingAis,
    consensusDiagnosis:
      swarmRes?.text ||
      `Nu s-a putut obține o diagnoză AI pentru "${subsystem}" (niciun motor AI nu a răspuns).`,
    autonomousActionsTaken: actions,
    resolved: Boolean(swarmRes?.text),
    healthScore: typeof params.currentHealthScore === 'number' ? params.currentHealthScore : 0,
  };
}

export interface AutonomousCouncilMemberResult {
  providerId: string;
  label: string;
  engineName: string;
  ok: boolean;
  text?: string;
  errorCode?: string;
  durationMs: number;
}

export interface AutonomousCouncilReviewOutput {
  proposerEngine: string;
  proposerFailedAttempts: string[];
  proposerResults: AutonomousCouncilMemberResult[];
  proposalRaw: string | null;
  reviewerEngine: string;
  reviewVerdict: 'APROB' | 'RESPING' | 'NEVERIFICAT';
  reviewReason: string;
  safetyCheckerEngine: string;
  safetySummary: string;
  langCheckerEngine: string;
  participatingEngines: string[];
  totalAiCallsAttempted: number;
  failedAiCallsCount: number;
}

export async function runAutonomousAiCouncilReview(params: {
  diagnosisContext: string;
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
}): Promise<AutonomousCouncilReviewOutput> {
  const { diagnosisContext, ai, unavailableIds } = params;

  const configuredEngines: Array<{ id: string; label: string }> = [
    ...(getAllGeminiKeys().length > 0 || ai ? [{ id: 'gemini', label: 'Google Gemini' }] : []),
    ...(getAllGitHubTokens().length > 0 ? [{ id: 'github', label: 'GitHub Models' }] : []),
    ...(process.env.OPENROUTER_API_KEY ? [{ id: 'openrouter', label: 'OpenRouter' }] : []),
    ...(process.env.OLLAMA_HOST?.trim() ? [{ id: 'ollama', label: 'Ollama Local' }] : []),
    ...(process.env.GROQ_API_KEY ? [{ id: 'groq', label: 'Groq Llama' }] : []),
    ...(process.env.OPENAI_API_KEY ? [{ id: 'openai', label: 'OpenAI GPT-4o' }] : []),
    ...(process.env.ANTHROPIC_API_KEY ? [{ id: 'claude', label: 'Anthropic Claude' }] : []),
    ...(process.env.DEEPSEEK_API_KEY ? [{ id: 'deepseek', label: 'DeepSeek' }] : []),
    ...(process.env.MISTRAL_API_KEY ? [{ id: 'mistral', label: 'Mistral' }] : []),
    ...(process.env.XAI_API_KEY ? [{ id: 'xai', label: 'xAI Grok' }] : []),
    { id: 'opensource', label: 'Pollinations Text' },
  ];

  const participatingEngines: string[] = [];
  const proposerFailedAttempts: string[] = [];
  const proposerResults: AutonomousCouncilMemberResult[] = [];
  let totalAiCallsAttempted = 0;
  let failedAiCallsCount = 0;

  const proposerPrompt = `Ești Proposer în Consiliul AI al aplicației Alexia.
Context diagnostic curent (fără secrete):
${diagnosisContext}

Returnează STRICT JSON valid:
{"title":"titlu scurt","cause":"cauza reală","reason":"de ce e necesar","safePatch":null,"expectedImpact":"impact așteptat","romanianaCheck":"naturală"}
NU inventa scoruri sau succese false.`;

  let proposerEngine = 'indisponibil';
  let proposerIdUsed = '';
  let proposalRaw: string | null = null;

  for (const eng of configuredEngines) {
    const t0 = Date.now();
    if (isProviderInCooldown(eng.id)) {
      const cd = getProviderCooldownInfo(eng.id);
      const code = cd?.code || 'cooldown';
      proposerFailedAttempts.push(`${eng.label}: cooldown (${code})`);
      proposerResults.push({
        providerId: eng.id,
        label: eng.label,
        engineName: eng.label,
        ok: false,
        errorCode: code,
        durationMs: 0,
      });
      continue;
    }

    totalAiCallsAttempted++;
    const res = await invokeSingleWorldProvider(
      eng.id,
      proposerPrompt,
      'Analist tehnic onest pentru Alexia. Răspunzi strict JSON valid fără markdown.',
      ai,
      unavailableIds
    );
    const dur = Date.now() - t0;
    if (res?.text) {
      participatingEngines.push(res.modelUsed);
      proposerResults.push({
        providerId: eng.id,
        label: eng.label,
        engineName: res.modelUsed,
        ok: true,
        text: res.text.slice(0, 600),
        durationMs: dur,
      });
      if (!proposalRaw) {
        proposerEngine = res.modelUsed;
        proposerIdUsed = eng.id;
        proposalRaw = res.text;
      }
    } else {
      failedAiCallsCount++;
      const st = providerVerificationMap.get(eng.id);
      const errCode = st?.errorCode || st?.error || 'eșuat';
      proposerFailedAttempts.push(`${eng.label}: ${errCode}`);
      proposerResults.push({
        providerId: eng.id,
        label: eng.label,
        engineName: eng.label,
        ok: false,
        errorCode: errCode,
        durationMs: dur,
      });
    }
  }

  let reviewerEngine = 'indisponibil (nu a existat al doilea AI)';
  let reviewVerdict: 'APROB' | 'RESPING' | 'NEVERIFICAT' = 'NEVERIFICAT';
  let reviewReason = 'Niciun al doilea motor AI configurat nu a răspuns pentru verificare încrucișată.';
  let reviewerIdUsed = '';

  if (proposalRaw) {
    const reviewerPrompt = `Ești Reviewer (Verificator Independent) în Consiliul AI Alexia.
Verifică propunerea tehnică de mai jos față de starea sistemului:
Stare sistem:
${diagnosisContext}

Propunere de analizat:
${proposalRaw.slice(0, 1200)}

Reguli: nu aproba modificări de secrete, sesiune WhatsApp, sau reguli VIP/noapte; verifică dacă cauza propusă are sens tehnic.
Returnează STRICT JSON valid:
{"verdict":"APROB"|"RESPING","reason":"maxim 2 fraze concise"}`;

    for (const eng of configuredEngines) {
      if (eng.id === proposerIdUsed) continue;
      if (isProviderInCooldown(eng.id)) continue;
      totalAiCallsAttempted++;
      const rev = await invokeSingleWorldProvider(
        eng.id,
        reviewerPrompt,
        'Verificator independent de cod și logică. Răspunzi strict JSON.',
        ai,
        unavailableIds
      );
      if (rev?.text) {
        reviewerEngine = rev.modelUsed;
        reviewerIdUsed = eng.id;
        participatingEngines.push(rev.modelUsed);
        const match = rev.text.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            const parsed = JSON.parse(match[0]);
            if (parsed?.verdict === 'APROB' || parsed?.verdict === 'RESPING') {
              reviewVerdict = parsed.verdict;
            }
            if (typeof parsed?.reason === 'string' && parsed.reason.trim()) {
              reviewReason = parsed.reason.trim().slice(0, 260);
            }
          } catch {
            reviewReason = rev.text.slice(0, 220);
          }
        } else {
          reviewReason = rev.text.slice(0, 220);
        }
        break;
      } else {
        failedAiCallsCount++;
      }
    }
  }

  let safetyCheckerEngine = 'reguli locale deterministe';
  let safetySummary = 'Verificare statică de securitate (secrete/căi) fără al treilea AI liber.';
  let langCheckerEngine = proposerIdUsed ? proposerEngine : 'reguli locale';

  if (proposalRaw) {
    for (const eng of configuredEngines) {
      if (eng.id === proposerIdUsed || eng.id === reviewerIdUsed) continue;
      if (isProviderInCooldown(eng.id)) continue;
      totalAiCallsAttempted++;
      const saf = await invokeSingleWorldProvider(
        eng.id,
        `Verifică în 1 frază dacă propunerea respectă regulile: fără secrete, WhatsApp ziua @Alexandru, noaptea 22-07 VIP fără @, limba română naturală.\nPropunere: ${proposalRaw.slice(0, 800)}`,
        'Auditor de siguranță și calitate în română.',
        ai,
        unavailableIds
      );
      if (saf?.text) {
        safetyCheckerEngine = saf.modelUsed;
        safetySummary = saf.text.trim().slice(0, 220);
        langCheckerEngine = saf.modelUsed;
        participatingEngines.push(saf.modelUsed);
        break;
      } else {
        failedAiCallsCount++;
      }
    }
  }

  return {
    proposerEngine,
    proposerFailedAttempts,
    proposerResults,
    proposalRaw,
    reviewerEngine,
    reviewVerdict,
    reviewReason,
    safetyCheckerEngine,
    safetySummary,
    langCheckerEngine,
    participatingEngines: Array.from(new Set(participatingEngines)),
    totalAiCallsAttempted,
    failedAiCallsCount,
  };
}
