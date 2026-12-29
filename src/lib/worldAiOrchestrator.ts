import { GoogleGenAI } from '@google/genai';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { recordAnswerAudit, recordFactJournal } from './actionFactJournal.ts';
import {
  isKeyAvailable,
  recordKeyUsage,
  recordKeyCooldown,
  learnRateLimitFromHeaders,
  getEarliestAiResetLabel,
  getKeyDiagnosticsList,
  resetKeyQuotasForTest,
} from './keyQuotaManager.ts';
import { getProfileProviderOrder, getProfileRouteChain, RoutingProfileName } from './routingProfiles.ts';

export type AiCapability = 'text' | 'vision' | 'audio' | 'image';

export type WorldAiProviderId =
  | 'swarm'
  | 'world_council'
  | 'gemini'
  | 'github'
  | 'claude'
  | 'openai'
  | 'deepseek'
  | 'groq'
  | 'cerebras'
  | 'huggingface'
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
  capabilities?: AiCapability[];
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
  statusCode?: string | null;
  trafficState?: 'green' | 'yellow' | 'grey';
  cooldownUntil?: string | null;
  catalogModelId?: string;
  sourceUrl?: string;
}
export type TeamNotebookStatus = 'nouă' | 'confirmată' | 'propusă' | 'aprobată' | 'reparată' | 'respinsă';

export interface TeamNotebookEntry {
  id: string;
  problem: string;
  evidence: string;
  discoveredBy: string;
  status: TeamNotebookStatus;
  proposedSolution?: string;
  verifiedBy?: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentThoughtBubble {
  agentId: string;
  agentName: string;
  thought: string;
  updatedAt: string;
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

let gemini503RetryDelayMs: number = 2000;

export function setGemini503RetryDelayMsForTest(ms: number | null): void {
  gemini503RetryDelayMs = ms === null ? 2000 : Math.max(0, Math.min(10_000, ms));
}

const providerVerificationMap = new Map<
  string,
  { passed: boolean; testedAt: string; error?: string; errorCode?: string; statusCode?: string }
>();

const providerCooldownMap = new Map<
  string,
  { until: number; code: string; reason: string }
>();

export interface AudioProviderDiagnosticEntry {
  providerId: string;
  model?: string;
  statusCode: string;
  error?: string;
  testedAt: string;
}

let lastGithubDiagnostics: GithubModelDiagnosticEntry[] = [];
let lastGeminiDiagnostics: GeminiModelDiagnosticEntry[] = [];
let lastAudioTranscriptionDiagnostics: AudioProviderDiagnosticEntry[] = [];
let lastGemini200At: number = 0;

export function getGithubModelsDiagnostics(): GithubModelDiagnosticEntry[] {
  return [...lastGithubDiagnostics];
}

export function getGeminiDiagnostics(): GeminiModelDiagnosticEntry[] {
  return [...lastGeminiDiagnostics];
}

export function getAudioTranscriptionDiagnostics(): AudioProviderDiagnosticEntry[] {
  return [...lastAudioTranscriptionDiagnostics];
}

export function resetAudioTranscriptionDiagnosticsForTest(): void {
  lastAudioTranscriptionDiagnostics = [];
}

export function getLastGeminiSuccessAt(): number {
  return lastGemini200At;
}

export function wasGeminiHealthyRecently(
  windowMs: number = 15 * 60_000,
  nowMs: number = Date.now()
): boolean {
  return lastGemini200At > 0 && nowMs - lastGemini200At < windowMs;
}

export function shouldTriggerAllAisDownAlert(params: {
  verifiedAisCount: number;
  configuredAisCount: number;
  lastProbeAt: number;
  lastGeminiSuccessAt?: number;
  nowMs?: number;
  windowMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  const windowMs = params.windowMs ?? 15 * 60_000;
  const geminiOkAt = params.lastGeminiSuccessAt ?? lastGemini200At;
  if (params.verifiedAisCount > 0) return false;
  if (params.configuredAisCount <= 0) return false;
  if (params.lastProbeAt <= 0) return false;
  if (geminiOkAt > 0 && nowMs - geminiOkAt < windowMs) return false;
  return true;
}

export function formatAllAisDownAlertMessage(baseMessage?: string): string {
  const msg = baseMessage
    ? (baseMessage.includes('Alertă Alexia') ? baseMessage : `⚠️ Alertă Alexia: Niciun motor AI configurat nu a răspuns (${baseMessage}).`)
    : '⚠️ Alertă Alexia: Niciun motor AI configurat nu a răspuns la ultima verificare.';
  const resetAt = getEarliestAiResetLabel();
  return resetAt
    ? `${msg} (reset estimat: ora ${resetAt}).`
    : msg;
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
    process.env.CEREBRAS_API_KEY,
    process.env.HUGGINGFACE_API_KEY,
    process.env.HF_TOKEN,
    process.env.DEEPSEEK_API_KEY,
    process.env.MISTRAL_API_KEY,
    process.env.XAI_API_KEY,
    process.env.PERPLEXITY_API_KEY,
    process.env.DASHSCOPE_API_KEY,
    process.env.COHERE_API_KEY,
    process.env.NVIDIA_API_KEY,
    process.env.ZAI_API_KEY,
    process.env.MUSE_API_KEY,
    process.env.META_MUSE_TOKEN,
    process.env.TELEGRAM_BOT_TOKEN,
  ];
  for (const s of secretKeys) {
    if (s && s.trim().length >= 6) {
      safe = safe.split(s.trim()).join('[SECRET_ASCUNS]');
    }
  }
  return safe.replace(
    /(AIza[A-Za-z0-9_-]{20,}|AQ\.?[A-Za-z0-9_\.-]{12,}|ghp_[A-Za-z0-9]{15,}|gho_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{15,}|gsk_[A-Za-z0-9]{15,}|csk-[A-Za-z0-9_-]{15,}|hf_[A-Za-z0-9]{15,}|nvapi-[A-Za-z0-9_-]{15,})/g,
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
  providerVerificationMap.clear();
  geminiKeyCooldownMap.clear();
  geminiQuotaCooldownUntil = 0;
  lastGemini200At = 0;
  lastAudioTranscriptionDiagnostics = [];
  resetKeyQuotasForTest();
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
  const extractedCode = explicitErrorCode || extractErrorCodeFromMessage(cleanErr) || (passed ? 'HTTP 200' : 'eșuat');
  providerVerificationMap.set(providerId, {
    passed,
    testedAt: new Date().toISOString(),
    error: cleanErr,
    errorCode: passed ? undefined : extractedCode,
    statusCode: passed ? (explicitErrorCode || 'HTTP 200') : extractedCode,
  });
  if (passed) {
    providerCooldownMap.delete(providerId);
    if (providerId === 'gemini') {
      lastGemini200At = Date.now();
    }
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
  providerId?: string;
  profile?: string;
  routedVia: string;
  enginesUsed: string[];
  opinions?: CouncilOpinion[];
  attemptedCalls?: number;
  aborted?: boolean;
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
  const hasCerebras = Boolean(process.env.CEREBRAS_API_KEY);
  const hasHuggingFace = Boolean(process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN);
  const hasMistral = Boolean(process.env.MISTRAL_API_KEY);
  const hasXai = Boolean(process.env.XAI_API_KEY);
  const hasPerplexity = Boolean(process.env.PERPLEXITY_API_KEY);
  const hasQwen = Boolean(process.env.DASHSCOPE_API_KEY);
  const hasCohere = Boolean(process.env.COHERE_API_KEY);
  const hasNvidia = Boolean(process.env.NVIDIA_API_KEY);
  const hasZai = Boolean(process.env.ZAI_API_KEY);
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
      capabilities: ['text', 'vision', 'audio', 'image'],
      secretEnvVar: null,
      isDirectKeyConfigured:
        hasGemini || hasOpenAI || hasAnthropic || hasOpenRouter || hasGithub || hasGroq || hasCerebras || hasHuggingFace || hasOllama,
      executionMode: 'gemini-primary',
      lifecycle: 'active',
    },
    {
      id: 'gemini',
      name: `Google Gemini${geminiKeysCount > 1 ? ` (${geminiKeysCount} chei)` : ''}`,
      organization: 'Google DeepMind',
      model: 'gemini-3.5-flash-lite / gemini-3.8-flash',
      specialty: 'Text, vedere poze/video și transcriere audio cu rotație 3.5 -> 3.8 și chei multiple',
      capabilities: ['text', 'vision', 'audio', 'image'],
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
      specialty: 'Catalog GitHub Models text + vedere cu rotație automată a tokenurilor secret',
      capabilities: ['text', 'vision'],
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
      specialty: 'Router multi-model text & vedere prin OPENROUTER_API_KEY',
      capabilities: ['text', 'vision'],
      secretEnvVar: 'OPENROUTER_API_KEY',
      isDirectKeyConfigured: hasOpenRouter,
      executionMode: hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'active',
    },
    {
      id: 'cerebras',
      name: 'Cerebras Inference',
      organization: 'Cerebras Systems',
      model: 'llama-3.3-70b / llama3.1-8b',
      specialty: 'Inferență gratuită ultra-rapidă pe WSE (CEREBRAS_API_KEY)',
      capabilities: ['text'],
      secretEnvVar: 'CEREBRAS_API_KEY',
      isDirectKeyConfigured: hasCerebras,
      executionMode: hasCerebras ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
    {
      id: 'huggingface',
      name: 'Hugging Face Inference',
      organization: 'Hugging Face Hub',
      model: 'Qwen2.5 / Whisper-large-v3 / FLUX.1-schnell',
      specialty: 'Text, transcriere audio Whisper și generare imagini FLUX (HUGGINGFACE_API_KEY / HF_TOKEN)',
      capabilities: ['text', 'audio', 'image'],
      secretEnvVar: 'HUGGINGFACE_API_KEY',
      isDirectKeyConfigured: hasHuggingFace,
      executionMode: hasHuggingFace ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
    {
      id: 'ollama',
      name: 'Ollama Local',
      organization: 'Local Self-Hosted LLM',
      model: process.env.OLLAMA_MODEL || 'llama3',
      specialty: 'Inferență locală privată dacă OLLAMA_HOST este configurat în secrete',
      capabilities: ['text'],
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
      capabilities: ['text', 'vision'],
      secretEnvVar: 'ANTHROPIC_API_KEY',
      isDirectKeyConfigured: hasAnthropic || hasOpenRouter,
      executionMode: hasAnthropic ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'openai',
      name: 'OpenAI GPT-4o',
      organization: 'OpenAI',
      model: 'gpt-4o-mini / gpt-4o / whisper-1',
      specialty: 'Text, analiză vizuală, transcriere Whisper și imagini (dacă există cheie)',
      capabilities: ['text', 'vision', 'audio', 'image'],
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
      capabilities: ['text'],
      secretEnvVar: 'DEEPSEEK_API_KEY',
      isDirectKeyConfigured: hasDeepSeek || hasOpenRouter,
      executionMode: hasDeepSeek ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'groq',
      name: 'Meta Llama 3.3 + Whisper (Groq LPU)',
      organization: 'Meta & Groq',
      model: 'llama-3.3-70b-versatile / whisper-large-v3-turbo / llama-4-scout',
      specialty: 'Text instant, vedere multimodală și transcriere vocală Whisper gratuită',
      capabilities: ['text', 'vision', 'audio'],
      secretEnvVar: 'GROQ_API_KEY',
      isDirectKeyConfigured: hasGroq || hasOpenRouter,
      executionMode: hasGroq ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'mistral',
      name: 'Mistral Large / Pixtral',
      organization: 'Mistral AI',
      model: 'mistral-large-latest / pixtral-12b-2409',
      specialty: 'Procesare multilingvă europeană în română și analiză vizuală Pixtral',
      capabilities: ['text', 'vision'],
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
      capabilities: ['text'],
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
      capabilities: ['text'],
      secretEnvVar: 'PERPLEXITY_API_KEY',
      isDirectKeyConfigured: hasPerplexity || hasOpenRouter,
      executionMode: hasPerplexity ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'qwen',
      name: 'Alibaba Qwen (qwen-plus / 2.5-72B)',
      organization: 'Alibaba Cloud',
      model: hasQwen ? 'qwen-plus' : hasOpenRouter ? 'qwen/qwen-2.5-72b-instruct' : 'qwen-plus / qwen/qwen-2.5-72b-instruct',
      specialty: 'Multilingv global, cod complex și sinteză matematică avansată',
      capabilities: ['text'],
      secretEnvVar: 'DASHSCOPE_API_KEY',
      isDirectKeyConfigured: hasQwen || hasOpenRouter,
      executionMode: hasQwen ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'cohere',
      name: 'Cohere Command R+',
      organization: 'Cohere',
      model: hasCohere ? 'command-r-plus' : hasOpenRouter ? 'cohere/command-r-plus' : 'command-r-plus / cohere/command-r-plus',
      specialty: 'RAG enterprise, căutare pe documente și rezumate verificate',
      capabilities: ['text'],
      secretEnvVar: 'COHERE_API_KEY',
      isDirectKeyConfigured: hasCohere || hasOpenRouter,
      executionMode: hasCohere ? 'direct-api' : hasOpenRouter ? 'open-gateway' : 'universal-router',
      lifecycle: 'classic',
    },
    {
      id: 'nvidia',
      name: 'NVIDIA NIM',
      organization: 'NVIDIA',
      model: 'meta/llama-3.3-70b-instruct',
      specialty: 'Inferență gratuită / NIM prin NVIDIA_API_KEY',
      capabilities: ['text'],
      secretEnvVar: 'NVIDIA_API_KEY',
      isDirectKeyConfigured: hasNvidia,
      executionMode: hasNvidia ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
    {
      id: 'zai',
      name: 'Z.ai (Zhipu GLM)',
      organization: 'Z.ai / Zhipu',
      model: 'glm-4.5-flash',
      specialty: 'Raționament rapid și sarcini ușoare prin ZAI_API_KEY',
      capabilities: ['text'],
      secretEnvVar: 'ZAI_API_KEY',
      isDirectKeyConfigured: hasZai,
      executionMode: hasZai ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
    },
    {
      id: 'opensource',
      name: 'Pollinations Text (Fără cheie)',
      organization: 'Pollinations Open Endpoint',
      model: 'text.pollinations.ai (catalog / openai-fast)',
      specialty: 'Redundanță text open-weight fără cheie API necesară',
      capabilities: ['text'],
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
      capabilities: ['text'],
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
      statusCode: v ? (v.passed ? (v.statusCode || 'HTTP 200') : errorCode) : null,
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
  attemptedCalls?: number;
  aborted?: boolean;
}

function combineAbortSignals(timeoutMs: number, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController();
  const timer = setTimeout(() => {
    try {
      const err: any = new Error('timeout');
      err.name = 'TimeoutError';
      ac.abort(err);
    } catch {
      ac.abort();
    }
  }, timeoutMs);
  if (typeof (timer as any)?.unref === 'function') (timer as any).unref();

  const onExtAbort = () => {
    try {
      const err: any = new Error('Anulat la Pauză');
      err.name = 'AbortError';
      ac.abort(err);
    } catch {
      ac.abort();
    }
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      onExtAbort();
    } else {
      externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
  }
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
    },
  };
}

async function callGeminiWithAbort(
  client: GoogleGenAI,
  modelId: string,
  contents: string,
  sysInstruction?: string,
  signal?: AbortSignal
) {
  if (signal?.aborted) {
    const err: any = new Error('Anulat la Pauză');
    err.name = 'AbortError';
    err.aborted = true;
    throw err;
  }
  const configObj: any = {};
  if (sysInstruction) configObj.systemInstruction = sysInstruction;
  if (signal) configObj.abortSignal = signal;
  const reqPromise = client.models.generateContent({
    model: modelId,
    contents,
    config: Object.keys(configObj).length > 0 ? configObj : undefined,
  });
  if (!signal) return await reqPromise;
  return await new Promise<Awaited<typeof reqPromise>>((resolve, reject) => {
    const onAbort = () => {
      const err: any = new Error('Anulat la Pauză');
      err.name = 'AbortError';
      err.aborted = true;
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    reqPromise.then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function inferProviderFromEndpoint(endpoint: string, explicitProvider?: string): string {
  if (explicitProvider) return explicitProvider.toLowerCase();
  const l = endpoint.toLowerCase();
  if (l.includes('models.github.ai') || l.includes('models.inference.ai.azure.com')) return 'github';
  if (l.includes('openrouter.ai')) return 'openrouter';
  if (l.includes('api.groq.com')) return 'groq';
  if (l.includes('api.cerebras.ai')) return 'cerebras';
  if (l.includes('huggingface.co')) return 'huggingface';
  if (l.includes('api.openai.com')) return 'openai';
  if (l.includes('api.deepseek.com')) return 'deepseek';
  if (l.includes('api.mistral.ai')) return 'mistral';
  if (l.includes('api.x.ai')) return 'xai';
  if (l.includes('api.perplexity.ai')) return 'perplexity';
  if (l.includes('dashscope')) return 'qwen';
  if (l.includes('cohere')) return 'cohere';
  if (l.includes('pollinations.ai')) return 'opensource';
  return 'openai-compat';
}

function estimateTokensFromStrings(prompt: string, reply?: string | null): number {
  const chars = (prompt?.length || 0) + (reply?.length || 0);
  return Math.max(1, Math.ceil(chars / 4));
}

async function callOpenAICompatibleDetailed(
  endpoint: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  extraHeaders?: Record<string, string>,
  providerOverride?: string,
  externalSignal?: AbortSignal,
  onCallStart?: () => void
): Promise<OpenAICallOutcome> {
  if (externalSignal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: 0, aborted: true };
  }
  const providerId = inferProviderFromEndpoint(endpoint, providerOverride);
  const keyVal = apiKey || 'no-key';
  if (!isKeyAvailable(providerId, model, keyVal)) {
    return { text: null, status: 429, error: `Cheie ${providerId}/${model} în pauză sau limită atinsă`, attemptedCalls: 0 };
  }

  const safePrompt = redactSecretsBeforeAi(prompt);
  const safeSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (safeSys) {
    messages.push({ role: 'system', content: safeSys });
  }
  messages.push({ role: 'user', content: safePrompt });

  const sig = combineAbortSignals(9000, externalSignal);
  try {
    onCallStart?.();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.65,
      }),
      signal: sig.signal,
    });
    const learned = learnRateLimitFromHeaders(providerId, model, keyVal, res.headers, res.status);
    if (!res.ok) {
      recordKeyUsage(providerId, model, keyVal, estimateTokensFromStrings(safePrompt, ''));
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        recordKeyCooldown(
          providerId,
          model,
          keyVal,
          `HTTP ${res.status}`,
          learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300),
          res.headers?.get?.('retry-after')
        );
      }
      return { text: null, status: res.status, error: `HTTP ${res.status}`, attemptedCalls: 1 };
    }
    const json: any = await res.json().catch(() => null);
    const content = json?.choices?.[0]?.message?.content;
    const totalTokens = Number(json?.usage?.total_tokens || 0) || estimateTokensFromStrings(safePrompt, typeof content === 'string' ? content : '');
    recordKeyUsage(providerId, model, keyVal, totalTokens);
    if (typeof content === 'string' && content.trim()) {
      return { text: content.trim(), status: res.status, attemptedCalls: 1 };
    }
    return { text: null, status: res.status, error: 'Răspuns gol', attemptedCalls: 1 };
  } catch (err: any) {
    recordKeyUsage(providerId, model, keyVal, estimateTokensFromStrings(safePrompt, ''));
    if (externalSignal?.aborted || err?.name === 'AbortError') {
      return { text: null, error: 'Anulat la Pauză', attemptedCalls: 1, aborted: true };
    }
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg), attemptedCalls: 1 };
  } finally {
    sig.cleanup();
  }
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  extraHeaders?: Record<string, string>,
  providerOverride?: string,
  externalSignal?: AbortSignal
): Promise<string | null> {
  const out = await callOpenAICompatibleDetailed(endpoint, apiKey, model, prompt, systemInstruction, extraHeaders, providerOverride, externalSignal);
  return out.text;
}

async function callAnthropicDirectDetailed(
  apiKey: string,
  prompt: string,
  systemInstruction?: string,
  externalSignal?: AbortSignal,
  onCallStart?: () => void
): Promise<OpenAICallOutcome> {
  if (externalSignal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: 0, aborted: true };
  }
  const model = 'claude-3-7-sonnet-latest';
  if (!isKeyAvailable('claude', model, apiKey)) {
    return { text: null, status: 429, error: `Cheie claude/${model} în pauză sau limită atinsă`, attemptedCalls: 0 };
  }
  const safePrompt = redactSecretsBeforeAi(prompt);
  const safeSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;
  const sig = combineAbortSignals(9000, externalSignal);
  try {
    onCallStart?.();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 800,
        ...(safeSys ? { system: safeSys } : {}),
        messages: [{ role: 'user', content: safePrompt }],
      }),
      signal: sig.signal,
    });
    const learned = learnRateLimitFromHeaders('claude', model, apiKey, res.headers, res.status);
    if (!res.ok) {
      recordKeyUsage('claude', model, apiKey, estimateTokensFromStrings(safePrompt, ''));
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        recordKeyCooldown(
          'claude',
          model,
          apiKey,
          `HTTP ${res.status}`,
          learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300),
          res.headers?.get?.('retry-after')
        );
      }
      return { text: null, status: res.status, error: `HTTP ${res.status}`, attemptedCalls: 1 };
    }
    const json: any = await res.json().catch(() => null);
    const textPart = Array.isArray(json?.content)
      ? json.content.find((c: any) => c?.type === 'text')?.text
      : null;
    const totalTokens =
      Number(json?.usage?.input_tokens || 0) + Number(json?.usage?.output_tokens || 0) ||
      estimateTokensFromStrings(safePrompt, typeof textPart === 'string' ? textPart : '');
    recordKeyUsage('claude', model, apiKey, totalTokens);
    if (typeof textPart === 'string' && textPart.trim()) {
      return { text: textPart.trim(), status: res.status, attemptedCalls: 1 };
    }
    return { text: null, status: res.status, error: 'Răspuns gol', attemptedCalls: 1 };
  } catch (err: any) {
    if (externalSignal?.aborted || err?.name === 'AbortError') {
      return { text: null, error: 'Anulat la Pauză', attemptedCalls: 1, aborted: true };
    }
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg), attemptedCalls: 1 };
  } finally {
    sig.cleanup();
  }
}

export async function callOllamaApiDetailed(
  prompt: string,
  systemInstruction?: string,
  model?: string,
  externalSignal?: AbortSignal,
  onCallStart?: () => void
): Promise<OpenAICallOutcome> {
  if (externalSignal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: 0, aborted: true };
  }
  const host = process.env.OLLAMA_HOST;
  if (!host) return { text: null, error: 'OLLAMA_HOST neconfigurat', attemptedCalls: 0 };
  const targetModel = model || process.env.OLLAMA_MODEL || 'llama3';
  if (!isKeyAvailable('ollama', targetModel, host)) {
    return { text: null, status: 429, error: `Ollama ${targetModel} în pauză temporară`, attemptedCalls: 0 };
  }
  const safePrompt = redactSecretsBeforeAi(prompt);
  const safeSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;
  const sig = combineAbortSignals(10000, externalSignal);
  try {
    onCallStart?.();
    const res = await fetch(`${host.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: targetModel,
        prompt: safeSys ? `${safeSys}\n\n${safePrompt}` : safePrompt,
        stream: false,
      }),
      signal: sig.signal,
    });
    recordKeyUsage('ollama', targetModel, host, estimateTokensFromStrings(safePrompt, ''));
    if (!res.ok) {
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        recordKeyCooldown('ollama', targetModel, host, `HTTP ${res.status}`, res.status === 429 ? 60 : 300, res.headers?.get?.('retry-after'));
      }
      return { text: null, status: res.status, error: `HTTP ${res.status}`, attemptedCalls: 1 };
    }
    const json: any = await res.json();
    if (typeof json?.response === 'string' && json.response.trim()) {
      return { text: json.response.trim(), status: res.status, attemptedCalls: 1 };
    }
    return { text: null, status: res.status, error: 'Răspuns gol', attemptedCalls: 1 };
  } catch (err: any) {
    if (externalSignal?.aborted || err?.name === 'AbortError') {
      return { text: null, error: 'Anulat la Pauză', attemptedCalls: 1, aborted: true };
    }
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg), attemptedCalls: 1 };
  } finally {
    sig.cleanup();
  }
}

export async function callOllamaApi(
  prompt: string,
  systemInstruction?: string,
  model?: string,
  externalSignal?: AbortSignal
): Promise<string | null> {
  const out = await callOllamaApiDetailed(prompt, systemInstruction, model, externalSignal);
  return out.text;
}

async function discoverValidPollinationsModels(externalSignal?: AbortSignal): Promise<{ models: string[]; callsMade: number }> {
  if (externalSignal?.aborted) return { models: [], callsMade: 0 };
  let callsMade = 0;
  const sig = combineAbortSignals(4000, externalSignal);
  try {
    callsMade += 1;
    recordKeyUsage('opensource', 'models-catalog', 'no-key', 1);
    const res = await fetch('https://text.pollinations.ai/models', {
      method: 'GET',
      signal: sig.signal,
    });
    if (!res.ok) return { models: [], callsMade };
    const data: any = await res.json().catch(() => null);
    if (!Array.isArray(data)) return { models: [], callsMade };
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
    return { models: out, callsMade };
  } catch {
    return { models: [], callsMade };
  } finally {
    sig.cleanup();
  }
}

export interface BudgetAttemptTracker {
  count: number;
  limit?: number;
}

function canSpendBudget(tracker: BudgetAttemptTracker | undefined, needed: number = 1): boolean {
  if (!tracker || typeof tracker.limit !== 'number') return true;
  return tracker.count + needed <= Math.max(0, Math.floor(tracker.limit));
}

function tryReserveBudgetCall(tracker: BudgetAttemptTracker | undefined, needed: number = 1): boolean {
  if (!canSpendBudget(tracker, needed)) return false;
  if (tracker) tracker.count += needed;
  return true;
}

export function getFreshPollinationsNegativeCache(): {
  passed: boolean;
  testedAt: string;
  error?: string;
  errorCode?: string;
  statusCode?: string;
} | null {
  const existing = providerVerificationMap.get('opensource');
  if (!existing || existing.passed || !existing.testedAt) return null;
  const ageMs = Date.now() - new Date(existing.testedAt).getTime();
  if (ageMs >= 0 && ageMs < POLLINATIONS_NEGATIVE_CACHE_MS) {
    return existing;
  }
  return null;
}

export async function callPollinationsDirectDetailed(
  prompt: string,
  systemInstruction?: string,
  options?: {
    budget?: BudgetAttemptTracker;
    maxBudgetCalls?: number;
    bypassNegativeCache?: boolean;
    signal?: AbortSignal;
    onCallStart?: () => void;
  }
): Promise<OpenAICallOutcome> {
  const externalSignal = options?.signal;
  if (externalSignal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: 0, aborted: true };
  }
  if (!options?.bypassNegativeCache) {
    const neg = getFreshPollinationsNegativeCache();
    if (neg) {
      const codeStr = neg.errorCode || neg.statusCode || '';
      const statusMatch = codeStr.match(/\b(\d{3})\b/);
      return {
        text: null,
        status: statusMatch ? Number(statusMatch[1]) : undefined,
        error: neg.error || `Pollinations în cache negativ (${codeStr || 'eroare recentă'}, 5m)`,
        attemptedCalls: 0,
      };
    }
  }

  const localTracker: BudgetAttemptTracker | undefined = options?.budget
    ? options.budget
    : typeof options?.maxBudgetCalls === 'number'
    ? { count: 0, limit: Math.max(0, Math.floor(options.maxBudgetCalls)) }
    : undefined;

  if (localTracker && !canSpendBudget(localTracker, 1)) {
    return {
      text: null,
      error: 'Buget AI atins (Pollinations oprit la plafon)',
      attemptedCalls: 0,
    };
  }

  const safePrompt = redactSecretsBeforeAi(prompt);
  const safeSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;
  const fullPrompt = safeSys ? `${safeSys}\n\n${safePrompt}` : safePrompt;
  let lastStatus: number | undefined;
  let lastError: string | undefined;
  let totalAttempts = 0;

  const tryOpenAiPost = async (modelName: string, timeoutMs: number = 5000): Promise<OpenAICallOutcome> => {
    if (externalSignal?.aborted) {
      return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
    }
    if (!isKeyAvailable('opensource', modelName, 'no-key')) {
      const cooldownInfo = getKeyDiagnosticsList().find(
        (d) => d.provider === 'opensource' && d.model === modelName
      );
      const preservedCode =
        cooldownInfo?.lastError && /\b402\b/.test(cooldownInfo.lastError)
          ? 402
          : 429;
      return {
        text: null,
        status: preservedCode,
        error: `HTTP ${preservedCode} (Pollinations ${modelName} în pauză temporară${cooldownInfo?.resetAtLabel ? `, reset ${cooldownInfo.resetAtLabel}` : ''})`,
        attemptedCalls: totalAttempts,
      };
    }
    if (!tryReserveBudgetCall(localTracker, 1)) {
      return {
        text: null,
        status: lastStatus,
        error: lastError || 'Buget AI atins (Pollinations oprit la plafon)',
        attemptedCalls: totalAttempts,
      };
    }
    totalAttempts += 1;
    options?.onCallStart?.();
    const sig = combineAbortSignals(timeoutMs, externalSignal);
    try {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName, messages: [{ role: 'user', content: fullPrompt }] }),
        signal: sig.signal,
      });
      const learned = learnRateLimitFromHeaders('opensource', modelName, 'no-key', res.headers, res.status);
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const text = json?.choices?.[0]?.message?.content || json?.text || (typeof json === 'string' ? json : null);
        recordKeyUsage('opensource', modelName, 'no-key', estimateTokensFromStrings(fullPrompt, typeof text === 'string' ? text : ''));
        if (text && typeof text === 'string' && text.trim()) {
          return { text: text.trim(), status: res.status, attemptedCalls: totalAttempts };
        }
        return { text: null, status: res.status || 502, error: 'Pollinations răspuns gol', attemptedCalls: totalAttempts };
      }
      recordKeyUsage('opensource', modelName, 'no-key', estimateTokensFromStrings(fullPrompt, ''));
      if (res.status === 429 || res.status === 402) {
        recordKeyCooldown('opensource', modelName, 'no-key', `HTTP ${res.status}`, learned.retryAfterSeconds ?? 120, res.headers?.get?.('retry-after'));
      }
      const errBody = await res.text().catch(() => '');
      return {
        text: null,
        status: res.status,
        error: `HTTP ${res.status}${errBody ? ` (${sanitizeProviderError(errBody).slice(0, 70)})` : ''}`,
        attemptedCalls: totalAttempts,
      };
    } catch (err: any) {
      if (externalSignal?.aborted || err?.name === 'AbortError') {
        return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
      }
      const msg = String(err?.message || err);
      const isTimeout = err?.name === 'TimeoutError' || msg.toLowerCase().includes('timeout');
      return {
        text: null,
        error: isTimeout ? 'timeout' : sanitizeProviderError(msg),
        attemptedCalls: totalAttempts,
      };
    } finally {
      sig.cleanup();
    }
  };

  // 1. Primary OpenAI-compatible POST candidate
  const primaryOut = await tryOpenAiPost('openai', 5000);
  if (primaryOut.aborted || externalSignal?.aborted) {
    return { ...primaryOut, aborted: true, attemptedCalls: totalAttempts };
  }
  if (primaryOut.text) {
    return { ...primaryOut, attemptedCalls: totalAttempts };
  }
  if (primaryOut.status !== undefined) lastStatus = primaryOut.status;
  if (primaryOut.error) lastError = primaryOut.error;

  // If alias 'openai' returned HTTP 400 (model invalid), HTTP 402 (quota/limit), or timeout, query public /models catalog once (if budget permits)
  let catalogModels: string[] = [];
  let catalogChecked = false;
  if (
    !externalSignal?.aborted &&
    canSpendBudget(localTracker, 1) &&
    (primaryOut.status === 400 || primaryOut.status === 402 || primaryOut.error?.includes('timeout') || !primaryOut.text)
  ) {
    if (tryReserveBudgetCall(localTracker, 1)) {
      const cat = await discoverValidPollinationsModels(externalSignal);
      catalogModels = cat.models;
      catalogChecked = true;
      totalAttempts += cat.callsMade;
      if (externalSignal?.aborted) {
        return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
      }
      const postCandidates = primaryOut.error?.includes('timeout') ? catalogModels.slice(0, 1) : catalogModels;
      for (const altModel of postCandidates) {
        if (externalSignal?.aborted || !canSpendBudget(localTracker, 1)) break;
        const altOut = await tryOpenAiPost(altModel, 4000);
        if (altOut.aborted || externalSignal?.aborted) {
          return { ...altOut, aborted: true, attemptedCalls: totalAttempts };
        }
        if (altOut.text) {
          return { ...altOut, attemptedCalls: totalAttempts };
        }
        if (altOut.status !== undefined) {
          lastStatus = altOut.status;
        }
        if (altOut.error) {
          lastError = altOut.error;
        }
      }
    }
  }

  if (externalSignal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
  }

  // 2. Last reserve GET endpoint — use catalog model(s), NEVER hardcoded 'openai'
  let getModelsToTry = catalogModels;
  if (!catalogChecked && canSpendBudget(localTracker, 1) && tryReserveBudgetCall(localTracker, 1)) {
    const cat = await discoverValidPollinationsModels(externalSignal).catch(() => ({ models: [], callsMade: 0 }));
    getModelsToTry = cat.models;
    totalAttempts += cat.callsMade;
  }
  const rawGetModels = getModelsToTry.length > 0 ? getModelsToTry : ['openai-fast'];
  const effectiveGetModels = primaryOut.error?.includes('timeout') ? rawGetModels.slice(0, 1) : rawGetModels;
  const encoded = encodeURIComponent(fullPrompt);

  for (const getModel of effectiveGetModels) {
    if (externalSignal?.aborted) {
      return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
    }
    if (!isKeyAvailable('opensource', getModel, 'no-key')) continue;
    if (!tryReserveBudgetCall(localTracker, 1)) break;
    totalAttempts += 1;
    const getSig = combineAbortSignals(4000, externalSignal);
    try {
      const getRes = await fetch(
        `https://text.pollinations.ai/${encoded}?model=${encodeURIComponent(getModel)}`,
        {
          method: 'GET',
          signal: getSig.signal,
        }
      );
      if (getRes.ok) {
        const rawText = await getRes.text();
        recordKeyUsage('opensource', getModel, 'no-key', estimateTokensFromStrings(fullPrompt, rawText || ''));
        if (
          rawText &&
          rawText.trim() &&
          !rawText.includes('Invalid model or alias') &&
          !rawText.includes('"status":400') &&
          !rawText.includes('402')
        ) {
          return { text: rawText.trim(), status: getRes.status, attemptedCalls: totalAttempts };
        }
      } else {
        recordKeyUsage('opensource', getModel, 'no-key', estimateTokensFromStrings(fullPrompt, ''));
        if (getRes.status === 429) {
          recordKeyCooldown('opensource', getModel, 'no-key', 'HTTP 429', 60);
        }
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
      recordKeyUsage('opensource', getModel, 'no-key', estimateTokensFromStrings(fullPrompt, ''));
      if (externalSignal?.aborted || err?.name === 'AbortError') {
        return { text: null, error: 'Anulat la Pauză', attemptedCalls: totalAttempts, aborted: true };
      }
      if (!lastError) {
        const msg = String(err?.message || err);
        const isTimeout = err?.name === 'TimeoutError' || msg.toLowerCase().includes('timeout');
        lastError = isTimeout ? 'timeout' : sanitizeProviderError(msg);
      }
    } finally {
      getSig.cleanup();
    }
  }

  return {
    text: null,
    status: lastStatus,
    error: `Pollinations endpoint indisponibil (${lastError || (lastStatus ? `HTTP ${lastStatus}` : 'timeout')})`,
    attemptedCalls: totalAttempts,
  };
}

let pollinationsProbeInFlight: Promise<OpenAICallOutcome> | null = null;
const POLLINATIONS_NEGATIVE_CACHE_MS = 5 * 60_000;

/**
 * Ensures Pollinations ('opensource') has a live verified HTTP status code & timestamp
 * so `/status` and dashboard never report "netestat" when Pollinations is visible.
 */
export async function ensurePollinationsProbed(force: boolean = false): Promise<OpenAICallOutcome> {
  const existing = providerVerificationMap.get('opensource');
  const ttlMs = existing?.passed ? PROVIDER_VERIFICATION_TTL_MS : POLLINATIONS_NEGATIVE_CACHE_MS;
  const isFresh =
    existing?.testedAt && Date.now() - new Date(existing.testedAt).getTime() < ttlMs;
  if (!force && existing && isFresh) {
    return {
      text: existing.passed ? 'OK' : null,
      status: existing.statusCode?.startsWith('HTTP ')
        ? Number(existing.statusCode.slice(5))
        : existing.errorCode?.startsWith('HTTP ')
        ? Number(existing.errorCode.slice(5))
        : existing.passed
        ? 200
        : undefined,
      error: existing.error,
      attemptedCalls: 0,
    };
  }
  if (pollinationsProbeInFlight) return pollinationsProbeInFlight;
  pollinationsProbeInFlight = (async () => {
    try {
      const out = await callPollinationsDirectDetailed('Spune doar OK.', undefined, { bypassNegativeCache: true });
      if (out.text) {
        markProviderTestResult('opensource', true, undefined, `HTTP ${out.status || 200}`);
      } else {
        const code = out.status
          ? `HTTP ${out.status}`
          : out.error?.toLowerCase().includes('timeout')
          ? 'timeout'
          : extractErrorCodeFromMessage(out.error) || 'eșuat';
        markProviderTestResult('opensource', false, out.error || code, code);
      }
      return out;
    } finally {
      pollinationsProbeInFlight = null;
    }
  })();
  return pollinationsProbeInFlight;
}

export async function callOpenSourcePollinationsDetailed(
  prompt: string,
  systemInstruction?: string,
  options?: { budget?: BudgetAttemptTracker; maxBudgetCalls?: number; signal?: AbortSignal }
): Promise<OpenAICallOutcome> {
  if (options?.signal?.aborted) {
    return { text: null, error: 'Anulat la Pauză', attemptedCalls: 0, aborted: true };
  }
  if (process.env.OLLAMA_HOST?.trim()) {
    if (canSpendBudget(options?.budget, 1) && (options?.maxBudgetCalls === undefined || options.maxBudgetCalls >= 1)) {
      if (tryReserveBudgetCall(options?.budget, 1)) {
        const ollama = await callOllamaApi(prompt, systemInstruction, undefined, options?.signal);
        if (ollama) return { text: ollama, status: 200, attemptedCalls: 1 };
        if (options?.signal?.aborted) return { text: null, error: 'Anulat la Pauză', attemptedCalls: 1, aborted: true };
      }
    } else {
      return { text: null, error: 'Buget AI atins (Ollama/Pollinations oprit)', attemptedCalls: 0 };
    }
  }

  const poll = await callPollinationsDirectDetailed(prompt, systemInstruction, options);
  if (poll.aborted || options?.signal?.aborted) {
    return poll;
  }
  if (poll.text) {
    markProviderTestResult('opensource', true, undefined, `HTTP ${poll.status || 200}`);
  } else if ((poll.attemptedCalls || 0) > 0) {
    const code = poll.status ? `HTTP ${poll.status}` : poll.error?.toLowerCase().includes('timeout') ? 'timeout' : extractErrorCodeFromMessage(poll.error) || 'eșuat';
    markProviderTestResult('opensource', false, poll.error || code, code);
  }
  return poll;
}

async function callOpenSourcePollinations(
  prompt: string,
  systemInstruction?: string,
  options?: { budget?: BudgetAttemptTracker; maxBudgetCalls?: number; signal?: AbortSignal }
): Promise<string | null> {
  const out = await callOpenSourcePollinationsDetailed(prompt, systemInstruction, options);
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
  preferredModel: string = 'openai/gpt-4o-mini',
  options?: { budget?: BudgetAttemptTracker; maxBudgetCalls?: number; signal?: AbortSignal; onCallStart?: () => void }
): Promise<{
  text: string | null;
  modelUsed?: string;
  errorCode?: string;
  diagnostics?: GithubModelDiagnosticEntry[];
  attemptedCalls?: number;
  aborted?: boolean;
}> {
  if (options?.signal?.aborted) {
    return { text: null, errorCode: 'ANULAT', diagnostics: [], attemptedCalls: 0, aborted: true };
  }
  const tokens = getAllGitHubTokens();
  if (tokens.length === 0) {
    lastGithubDiagnostics = [];
    return { text: null, errorCode: 'neconfigurat', diagnostics: [], attemptedCalls: 0 };
  }

  const localBudget: BudgetAttemptTracker | undefined = options?.budget
    ? options.budget
    : typeof options?.maxBudgetCalls === 'number'
    ? { count: 0, limit: Math.max(0, Math.floor(options.maxBudgetCalls)) }
    : undefined;

  if (localBudget && !canSpendBudget(localBudget, 1)) {
    return { text: null, errorCode: 'BUGET_DEPASIT', diagnostics: [], attemptedCalls: 0 };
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
  let budgetHit = false;
  let wasAborted = false;

  for (let tokenIdx = 0; tokenIdx < tokens.length && !budgetHit && !wasAborted; tokenIdx++) {
    if (options?.signal?.aborted) {
      wasAborted = true;
      break;
    }
    const token = tokens[tokenIdx];
    const tokenLabel = `Token #${tokenIdx + 1}`;
    let tokenDead = false;

    for (const cfg of endpointConfigs) {
      if (tokenDead || budgetHit || wasAborted) break;
      for (const m of cfg.models) {
        if (options?.signal?.aborted) {
          wasAborted = true;
          break;
        }
        if (!isKeyAvailable('github', m, token)) {
          tokenDead = true;
          diagnostics.push({
            tokenLabel,
            endpoint: cfg.endpoint.includes('models.github.ai') ? 'models.github.ai' : 'models.inference.ai.azure.com',
            model: m,
            statusCode: 'pauză 429',
            testedAt: new Date().toISOString(),
          });
          break;
        }
        if (!tryReserveBudgetCall(localBudget, 1)) {
          budgetHit = true;
          break;
        }
        const out = await callOpenAICompatibleDetailed(
          cfg.endpoint,
          token,
          m,
          prompt,
          systemInstruction,
          { Authorization: `Bearer ${token}` },
          'github',
          options?.signal,
          options?.onCallStart
        );
        if (out.aborted || options?.signal?.aborted) {
          wasAborted = true;
          diagnostics.push({
            tokenLabel,
            endpoint: cfg.endpoint.includes('models.github.ai') ? 'models.github.ai' : 'models.inference.ai.azure.com',
            model: m,
            statusCode: 'ANULAT',
            testedAt: new Date().toISOString(),
          });
          break;
        }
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
          return { text: out.text, modelUsed: `github/${m}`, diagnostics: lastGithubDiagnostics, attemptedCalls: diagnostics.length };
        }

        const status = out.status;
        if (status) lastCode = `HTTP ${status}`;
        else if (out.error) lastCode = sanitizeProviderError(out.error);

        // Immediately rotate to the next token on 429 rate-limit or 401/403 rejected token
        if (status === 429 || status === 401 || status === 403) {
          recordKeyCooldown('github', m, token, `HTTP ${status}`, status === 429 ? 60 : 300);
          tokenDead = true;
          break;
        }
      }
    }
  }

  lastGithubDiagnostics = diagnostics.slice(-20);
  if (wasAborted) {
    return { text: null, errorCode: 'ANULAT', diagnostics: lastGithubDiagnostics, attemptedCalls: diagnostics.length, aborted: true };
  }
  return { text: null, errorCode: lastCode, diagnostics: lastGithubDiagnostics, attemptedCalls: diagnostics.length };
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
  systemInstruction?: string,
  attemptCounter?: BudgetAttemptTracker,
  externalSignal?: AbortSignal
): Promise<{ text: string; modelId: string } | null> {
  if (externalSignal?.aborted) return null;
  const safePrompt = redactSecretsBeforeAi(prompt);
  const safeSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;

  const keys = getAllGeminiKeys();
  const baseModels = preferredModels.length > 0 ? preferredModels : [...GEMINI_TEXT_MODELS];
  const filtered = baseModels.filter((m) => !unavailableIds.has(m));
  const list = filtered.length > 0 ? filtered : [...GEMINI_TEXT_MODELS];

  const allInCooldown =
    keys.length > 0 &&
    keys.every((k) => isGeminiKeyInCooldown(k) || list.every((m) => !isKeyAvailable('gemini', m, k)));
  if (allInCooldown) {
    markProviderTestResult('gemini', false, 'Toate cheile Gemini sunt în cooldown temporar (HTTP 429)', 'HTTP 429');
    if (canSpendBudget(attemptCounter, 1) && !externalSignal?.aborted) {
      const ghDirect = await callGitHubModelsDirectOnly(safePrompt, safeSys, 'gpt-4o', { budget: attemptCounter, signal: externalSignal });
      if (ghDirect.text) {
        markProviderTestResult('github', true);
        return { text: ghDirect.text, modelId: 'github/models-failover (Quota Limit Protected)' };
      }
    }
    if (canSpendBudget(attemptCounter, 1) && !externalSignal?.aborted) {
      const openRes = await callOpenSourcePollinations(safePrompt, safeSys, { budget: attemptCounter, signal: externalSignal });
      if (openRes) {
        markProviderTestResult('opensource', true);
        return { text: openRes, modelId: 'opensource/pollinations-failover' };
      }
    }
    return null;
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

  const diagBatch: GeminiModelDiagnosticEntry[] = [];
  let lastFailureSummary = '';
  let lastFailureCode = '';
  let budgetReached = false;
  let aborted = false;

  let retriedAfter503 = false;

  for (let clientIdx = 0; clientIdx < clientEntries.length; clientIdx++) {
    const { client, key, keyLabel } = clientEntries[clientIdx];
    const keyVal = key || 'default';
    if (budgetReached || aborted || externalSignal?.aborted) {
      aborted = aborted || Boolean(externalSignal?.aborted);
      break;
    }
    for (let modelIdx = 0; modelIdx < list.length; modelIdx++) {
      if (externalSignal?.aborted) {
        aborted = true;
        break;
      }
      const modelId = list[modelIdx];
      if (!isKeyAvailable('gemini', modelId, keyVal)) {
        diagBatch.push({ keyLabel, model: modelId, statusCode: 'pauză 429', testedAt: new Date().toISOString() });
        continue;
      }
      if (!tryReserveBudgetCall(attemptCounter, 1)) {
        budgetReached = true;
        break;
      }
      try {
        const res = await callGeminiWithAbort(client, modelId, safePrompt, safeSys, externalSignal);
        recordKeyUsage('gemini', modelId, keyVal, estimateTokensFromStrings(safePrompt, res.text || ''));
        if (res.text && res.text.trim()) {
          diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() });
          lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
          markProviderTestResult('gemini', true);
          return { text: res.text.trim(), modelId };
        }
      } catch (err: any) {
        recordKeyUsage('gemini', modelId, keyVal, estimateTokensFromStrings(safePrompt, ''));
        if (externalSignal?.aborted || err?.aborted || err?.name === 'AbortError') {
          aborted = true;
          break;
        }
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
          if (key) {
            setGeminiKeyCooldown(key, 60_000);
          }
          recordKeyCooldown('gemini', modelId, keyVal, msg, 60);
          break; // try next key immediately without delay
        }
        if (statusNum === 401 || statusNum === 403 || msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
          lastFailureCode = statusNum === 403 || msg.includes('403') ? 'HTTP 403' : 'HTTP 401';
          lastFailureSummary = `${modelId}: ${lastFailureCode}`;
          diagBatch.push({ keyLabel, model: modelId, statusCode: lastFailureCode, testedAt: new Date().toISOString() });
          if (key) {
            setGeminiKeyCooldown(key, 5 * 60_000);
          }
          recordKeyCooldown('gemini', modelId, keyVal, msg, 300);
          break; // try next key immediately
        }
        if (
          statusNum === 503 ||
          msg.includes('503') ||
          msg.toUpperCase().includes('UNAVAILABLE') ||
          msg.toLowerCase().includes('overloaded')
        ) {
          lastFailureCode = 'HTTP 503';
          lastFailureSummary = `${modelId}: HTTP 503`;
          diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 503', testedAt: new Date().toISOString() });
          if (!retriedAfter503) {
            retriedAfter503 = true;
            if (gemini503RetryDelayMs > 0) {
              await new Promise((r) => setTimeout(r, gemini503RetryDelayMs));
            }
            if (externalSignal?.aborted) {
              aborted = true;
              break;
            }
            const hasAnotherModel = modelIdx < list.length - 1;
            const hasAnotherKey = clientIdx < clientEntries.length - 1;
            if (hasAnotherModel) {
              continue; // try next model after short delay
            }
            if (hasAnotherKey) {
              break; // try next key after short delay
            }
            // Only one key + one model: retry once on the same slot
            modelIdx -= 1;
            continue;
          }
          continue;
        }
        if (
          statusNum === 404 ||
          msg.includes('NOT_FOUND') ||
          msg.includes('"code":404') ||
          msg.includes('404') ||
          msg.includes('no longer available')
        ) {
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

  if (aborted || externalSignal?.aborted) {
    return null;
  }

  if (diagBatch.length > 0) {
    lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
  }
  if (keys.length > 0 || ai) {
    markProviderTestResult(
      'gemini',
      false,
      lastFailureSummary || (budgetReached ? 'Buget atins înainte de finalizarea failoverului Gemini' : 'Gemini nu a returnat răspuns'),
      lastFailureCode || 'eșuat'
    );
  }

  if (canSpendBudget(attemptCounter, 1)) {
    const ghFallbackDirect = await callGitHubModelsDirectOnly(prompt, systemInstruction, 'gpt-4o', { budget: attemptCounter, signal: externalSignal });
    if (ghFallbackDirect.text) {
      markProviderTestResult('github', true);
      return { text: ghFallbackDirect.text, modelId: 'github/models-failover' };
    }
  }

  if (canSpendBudget(attemptCounter, 1) && !externalSignal?.aborted) {
    const openFallback = await callOpenSourcePollinations(prompt, systemInstruction, { budget: attemptCounter, signal: externalSignal });
    if (openFallback) {
      markProviderTestResult('opensource', true);
      return { text: openFallback, modelId: 'opensource/pollinations-failover' };
    }
  }

  return null;
}

async function invokeSingleWorldProvider(
  provider: string,
  prompt: string,
  systemInstruction: string | undefined,
  ai: GoogleGenAI | null,
  unavailableIds: Set<string>,
  attemptCounter?: BudgetAttemptTracker,
  externalSignal?: AbortSignal
): Promise<{ text: string; modelUsed: string; direct: boolean } | null> {
  if (externalSignal?.aborted) return null;
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const isDynamicDiscovered = provider.startsWith('net:') || provider.includes('/');
  const dynamicSlug = provider.startsWith('net:') ? provider.slice(4) : provider;

  if (!canSpendBudget(attemptCounter, 1)) {
    return null;
  }

  try {
    if (isDynamicDiscovered) {
      if (openRouterKey && dynamicSlug.includes('/')) {
        if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
        const text = await callOpenAICompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          dynamicSlug,
          prompt,
          systemInstruction,
          { 'X-Title': 'WhatsOmni AI' },
          undefined,
          externalSignal
        );
        if (externalSignal?.aborted) return null;
        if (text) {
          markProviderTestResult(provider, true);
          return { text, modelUsed: `${dynamicSlug} (OpenRouter Live)`, direct: true };
        }
      }
      if (!externalSignal?.aborted) {
        markProviderTestResult(provider, false, 'Necesită OPENROUTER_API_KEY valid');
      }
      return null;
    }

    if (provider === 'gemini') {
      const gem = await callGeminiSafe(
        ai,
        [...GEMINI_TEXT_MODELS],
        unavailableIds,
        prompt,
        systemInstruction,
        attemptCounter,
        externalSignal
      );
      if (gem) {
        return { text: gem.text, modelUsed: gem.modelId, direct: !gem.modelId.includes('failover') };
      }
      return null;
    }

    if (provider === 'openai' && process.env.OPENAI_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.openai.com/v1/chat/completions',
        process.env.OPENAI_API_KEY,
        'gpt-4o-mini',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('openai', true);
        return { text: out.text, modelUsed: 'OpenAI GPT-4o-mini', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'OpenAI eșuat');
      markProviderTestResult('openai', false, code, code);
      return null;
    }

    if (provider === 'claude' && process.env.ANTHROPIC_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callAnthropicDirectDetailed(process.env.ANTHROPIC_API_KEY, prompt, systemInstruction, externalSignal);
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('claude', true);
        return { text: out.text, modelUsed: 'Anthropic Claude 3.7 Sonnet', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Claude eșuat');
      markProviderTestResult('claude', false, code, code);
      return null;
    }

    if (provider === 'deepseek' && process.env.DEEPSEEK_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.deepseek.com/chat/completions',
        process.env.DEEPSEEK_API_KEY,
        'deepseek-chat',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('deepseek', true);
        return { text: out.text, modelUsed: 'DeepSeek Chat', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'DeepSeek eșuat');
      markProviderTestResult('deepseek', false, code, code);
      return null;
    }

    if (provider === 'groq' && process.env.GROQ_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.groq.com/openai/v1/chat/completions',
        process.env.GROQ_API_KEY,
        'llama-3.3-70b-versatile',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('groq', true);
        return { text: out.text, modelUsed: 'Meta Llama 3.3 70B (Groq)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Groq eșuat');
      markProviderTestResult('groq', false, code, code);
      return null;
    }

    if (provider === 'cerebras' && process.env.CEREBRAS_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.cerebras.ai/v1/chat/completions',
        process.env.CEREBRAS_API_KEY,
        'llama-3.3-70b',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('cerebras', true);
        return { text: out.text, modelUsed: 'Cerebras Llama 3.3 70B', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Cerebras eșuat');
      markProviderTestResult('cerebras', false, code, code);
      return null;
    }

    if (provider === 'huggingface') {
      const hfToken = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
      if (hfToken) {
        if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
        const out = await callOpenAICompatibleDetailed(
          'https://router.huggingface.co/v1/chat/completions',
          hfToken,
          'Qwen/Qwen2.5-72B-Instruct',
          prompt,
          systemInstruction,
          undefined,
          undefined,
          externalSignal
        );
        if (out.aborted || externalSignal?.aborted) return null;
        if (out.text) {
          markProviderTestResult('huggingface', true);
          return { text: out.text, modelUsed: 'Hugging Face (Qwen2.5-72B)', direct: true };
        }
        const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Hugging Face eșuat');
        markProviderTestResult('huggingface', false, code, code);
      } else {
        markProviderTestResult('huggingface', false, 'Lipsă HUGGINGFACE_API_KEY / HF_TOKEN', 'neconfigurat');
      }
      return null;
    }

    if (provider === 'mistral' && process.env.MISTRAL_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.mistral.ai/v1/chat/completions',
        process.env.MISTRAL_API_KEY,
        'mistral-large-latest',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('mistral', true);
        return { text: out.text, modelUsed: 'Mistral Large', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Mistral eșuat');
      markProviderTestResult('mistral', false, code, code);
      return null;
    }

    if (provider === 'xai' && process.env.XAI_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.x.ai/v1/chat/completions',
        process.env.XAI_API_KEY,
        'grok-3-mini',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('xai', true);
        return { text: out.text, modelUsed: 'xAI Grok 3 Mini', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'xAI eșuat');
      markProviderTestResult('xai', false, code, code);
      return null;
    }

    if (provider === 'perplexity' && process.env.PERPLEXITY_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.perplexity.ai/chat/completions',
        process.env.PERPLEXITY_API_KEY,
        'sonar',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('perplexity', true);
        return { text: out.text, modelUsed: 'Perplexity Sonar', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Perplexity eșuat');
      markProviderTestResult('perplexity', false, code, code);
      return null;
    }

    if (provider === 'qwen' && process.env.DASHSCOPE_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
        process.env.DASHSCOPE_API_KEY,
        'qwen-plus',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('qwen', true);
        return { text: out.text, modelUsed: 'qwen-plus (DashScope Direct)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Qwen eșuat');
      markProviderTestResult('qwen', false, code, code);
      return null;
    }

    if (provider === 'cohere' && process.env.COHERE_API_KEY) {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://api.cohere.ai/compatibility/v1/chat/completions',
        process.env.COHERE_API_KEY,
        'command-r-plus',
        prompt,
        systemInstruction,
        undefined,
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('cohere', true);
        return { text: out.text, modelUsed: 'command-r-plus (Cohere Direct)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'Cohere eșuat');
      markProviderTestResult('cohere', false, code, code);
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
        if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
        const out = await callOpenAICompatibleDetailed(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          orModel,
          prompt,
          systemInstruction,
          { 'X-Title': 'WhatsOmni AI' },
          provider,
          externalSignal
        );
        if (out.aborted || externalSignal?.aborted) return null;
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
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const out = await callOpenAICompatibleDetailed(
        'https://openrouter.ai/api/v1/chat/completions',
        openRouterKey,
        'openai/gpt-4o-mini',
        prompt,
        systemInstruction,
        { 'X-Title': 'Alexia AI' },
        undefined,
        externalSignal
      );
      if (out.aborted || externalSignal?.aborted) return null;
      if (out.text) {
        markProviderTestResult('openrouter', true);
        return { text: out.text, modelUsed: 'OpenRouter (openai/gpt-4o-mini)', direct: true };
      }
      const code = out.status ? `HTTP ${out.status}` : sanitizeProviderError(out.error || 'OpenRouter nu a răspuns');
      markProviderTestResult('openrouter', false, code, code);
      return null;
    }

    if (provider === 'github' && getAllGitHubTokens().length > 0) {
      const gh = await callGitHubModelsDirectOnly(prompt, systemInstruction, 'openai/gpt-4o-mini', { budget: attemptCounter, signal: externalSignal });
      if (gh.aborted || externalSignal?.aborted) return null;
      if (gh.text) {
        markProviderTestResult('github', true);
        return { text: gh.text, modelUsed: gh.modelUsed || 'GitHub Models AI', direct: true };
      }
      if ((gh.attemptedCalls || 0) > 0) {
        markProviderTestResult('github', false, gh.errorCode || 'Tokenurile GitHub Models nu au răspuns', gh.errorCode);
      }
      return null;
    }

    if (provider === 'ollama') {
      if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
      const ol = await callOllamaApiDetailed(prompt, systemInstruction, undefined, externalSignal);
      if (ol.aborted || externalSignal?.aborted) return null;
      if (ol.text) {
        markProviderTestResult('ollama', true);
        return { text: ol.text, modelUsed: `Ollama (${process.env.OLLAMA_MODEL || 'llama3'})`, direct: true };
      }
      const code = ol.status ? `HTTP ${ol.status}` : sanitizeProviderError(ol.error || 'Ollama indisponibil');
      markProviderTestResult('ollama', false, code, code);
      return null;
    }

    if (provider === 'opensource') {
      const openOut = await callOpenSourcePollinationsDetailed(prompt, systemInstruction, { budget: attemptCounter, signal: externalSignal });
      if (openOut.aborted || externalSignal?.aborted) return null;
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
        if (!tryReserveBudgetCall(attemptCounter, 1)) return null;
        const out = await callOpenAICompatibleDetailed(
          'https://api.muse.ai/v1/chat/completions',
          museKey,
          'muse-api',
          prompt,
          systemInstruction,
          undefined,
          undefined,
          externalSignal
        );
        if (out.aborted || externalSignal?.aborted) return null;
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
    if (externalSignal?.aborted) return null;
    const code = extractErrorCodeFromMessage(err?.message);
    markProviderTestResult(provider, false, err?.message || 'Eroare apel', code);
    return null;
  }

  if (!externalSignal?.aborted) {
    markProviderTestResult(provider, false, 'Cheie API neconfigurată', 'neconfigurat');
  }
  return null;
}

export async function runWorldAiSwarm(params: {
  prompt: string;
  provider?: WorldAiProviderId;
  systemInstruction?: string;
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
  compactMode?: boolean;
  maxBudgetCalls?: number;
  signal?: AbortSignal;
  attemptTracker?: BudgetAttemptTracker;
}): Promise<WorldAiResult> {
  const start = Date.now();
  const { prompt, provider = 'swarm', systemInstruction, ai, unavailableIds, compactMode = false, maxBudgetCalls, signal, attemptTracker } = params;

  if (signal?.aborted) {
    const abortErr: any = new Error('Apel AI oprit la Pauză.');
    abortErr.aborted = true;
    abortErr.attemptedCalls = attemptTracker?.count || 0;
    throw abortErr;
  }

  if (provider !== 'swarm' && provider !== 'world_council') {
    const singleTracker: BudgetAttemptTracker = attemptTracker || {
      count: 0,
      limit: typeof maxBudgetCalls === 'number' ? Math.max(0, Math.floor(maxBudgetCalls)) : undefined,
    };
    const single = await invokeSingleWorldProvider(provider, prompt, systemInstruction, ai, unavailableIds, singleTracker, signal);
    if (signal?.aborted) {
      const abortErr: any = new Error('Apel AI oprit la Pauză.');
      abortErr.aborted = true;
      abortErr.attemptedCalls = singleTracker.count;
      throw abortErr;
    }
    if (!single) {
      const failErr: any = new Error(`Motorul ${provider} nu a putut genera un răspuns momentan.`);
      failErr.attemptedCalls = singleTracker.count;
      throw failErr;
    }
    return {
      text: single.text,
      modelUsed: single.modelUsed,
      routedVia: single.direct ? 'direct' : 'universal-router',
      enginesUsed: [single.modelUsed],
      attemptedCalls: singleTracker.count,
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
    { id: 'cerebras', label: 'Cerebras Inference', role: 'Ultra-Fast WSE LLM', configured: Boolean(process.env.CEREBRAS_API_KEY) },
    { id: 'huggingface', label: 'Hugging Face Router', role: 'Open Models & Media', configured: Boolean(process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN) },
    { id: 'openai', label: 'OpenAI GPT-4o', role: 'Structură & Produs', configured: Boolean(process.env.OPENAI_API_KEY || hasOpenRouter) },
    { id: 'claude', label: 'Anthropic Claude', role: 'Arhitectură & Nuanță', configured: Boolean(process.env.ANTHROPIC_API_KEY || hasOpenRouter) },
    { id: 'deepseek', label: 'DeepSeek R1/Chat', role: 'Inginerie & Logică', configured: Boolean(process.env.DEEPSEEK_API_KEY || hasOpenRouter) },
    { id: 'groq', label: 'Meta Llama 3.3 (Groq)', role: 'Viteză Instant', configured: Boolean(process.env.GROQ_API_KEY || hasOpenRouter) },
    { id: 'mistral', label: 'Mistral Large', role: 'Claritate în Română', configured: Boolean(process.env.MISTRAL_API_KEY || hasOpenRouter) },
    { id: 'xai', label: 'xAI Grok', role: 'Verificare Directă', configured: Boolean(process.env.XAI_API_KEY || hasOpenRouter) },
    { id: 'perplexity', label: 'Perplexity Sonar', role: 'Cercetare Web Live', configured: Boolean(process.env.PERPLEXITY_API_KEY || hasOpenRouter) },
    {
      id: 'qwen',
      label: process.env.DASHSCOPE_API_KEY ? 'Alibaba Qwen (qwen-plus)' : 'Alibaba Qwen (qwen/qwen-2.5-72b-instruct)',
      role: 'Inginerie Multilingvă',
      configured: Boolean(process.env.DASHSCOPE_API_KEY || hasOpenRouter),
    },
    {
      id: 'cohere',
      label: process.env.COHERE_API_KEY ? 'Cohere (command-r-plus)' : 'Cohere (cohere/command-r-plus)',
      role: 'Sinteză RAG',
      configured: Boolean(process.env.COHERE_API_KEY || hasOpenRouter),
    },
    { id: 'muse', label: 'Muse AI', role: 'Stil & Creativitate', configured: Boolean(process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN) },
  ];

  const councilTaskFactories: Array<() => Promise<CouncilOpinion | null>> = [];
  const limitCap = typeof maxBudgetCalls === 'number' ? Math.max(0, Math.floor(maxBudgetCalls)) : undefined;
  const swarmAttemptCounter: BudgetAttemptTracker = attemptTracker || {
    count: 0,
    limit: limitCap,
  };
  if (typeof limitCap === 'number' && swarmAttemptCounter.limit === undefined) {
    swarmAttemptCounter.limit = limitCap;
  }

  for (const ext of directCandidates.filter((c) => c.configured)) {
    councilTaskFactories.push(() => {
      const t0 = Date.now();
      return invokeSingleWorldProvider(ext.id, prompt, systemInstruction, ai, unavailableIds, swarmAttemptCounter, signal)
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
        .catch(() => null);
    });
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
      councilTaskFactories.push(() => {
        const t0 = Date.now();
        return callGeminiSafe(ai, [node.model, ...GEMINI_TEXT_MODELS], unavailableIds, prompt, node.sys, swarmAttemptCounter, signal)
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
          .catch(() => null);
      });
    }
  }

  if (!compactMode) {
    councilTaskFactories.push(() => {
      const tOpen = Date.now();
      return Promise.race([
        callOpenSourcePollinationsDetailed(
          prompt,
          'Răspunde scurt și la obiect în limba română (maxim 2-3 fraze) cu un punct de vedere practic.',
          { budget: swarmAttemptCounter, signal }
        )
          .then((out) =>
            out.text
              ? {
                  providerId: 'opensource',
                  providerName: 'Open-Weight Collective',
                  role: 'Redundanță Open-Source',
                  modelUsed: 'Pollinations Open Endpoint',
                  text: out.text,
                  durationMs: Date.now() - tOpen,
                  direct: true,
                }
              : null
          )
          .catch(() => null),
        new Promise<null>((resolve) => {
          const t = setTimeout(() => resolve(null), 4500);
          signal?.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
        }),
      ]);
    });
  }

  if (typeof maxBudgetCalls === 'number' && maxBudgetCalls <= 0) {
    return {
      text: '',
      modelUsed: 'Consiliul Multi-AI (Buget rezervat epuizat)',
      routedVia: 'budget-cap',
      enginesUsed: [],
      opinions: [],
      attemptedCalls: 0,
      durationMs: Date.now() - start,
    };
  }

  const effectiveLimit =
    typeof maxBudgetCalls === 'number' ? Math.max(1, Math.floor(maxBudgetCalls)) : councilTaskFactories.length;
  const selectedFactories = councilTaskFactories.slice(0, effectiveLimit);
  const councilTasks = selectedFactories.map((fn) => fn());

  const settled = await Promise.allSettled(councilTasks);
  let attemptedCalls = Math.max(0, swarmAttemptCounter.count);
  swarmAttemptCounter.count = attemptedCalls;
  if (signal?.aborted) {
    const abortErr: any = new Error('Apel AI oprit la Pauză.');
    abortErr.aborted = true;
    abortErr.attemptedCalls = Math.max(0, swarmAttemptCounter.count);
    throw abortErr;
  }
  const opinions: CouncilOpinion[] = settled
    .map((r) => (r.status === 'fulfilled' ? r.value : null))
    .filter((x): x is CouncilOpinion => Boolean(x && x.text));

  if (opinions.length === 0) {
    let fallbackEmergency: string | null = null;
    if (canSpendBudget(swarmAttemptCounter, 1) && !signal?.aborted) {
      const ghEmergency = await callGitHubModelsDirectOnly(prompt, systemInstruction, 'gpt-4o', { budget: swarmAttemptCounter, signal });
      fallbackEmergency = ghEmergency.text;
      if (!fallbackEmergency && canSpendBudget(swarmAttemptCounter, 1) && !signal?.aborted) {
        const openEmerg = await callOpenSourcePollinationsDetailed(prompt, systemInstruction, { budget: swarmAttemptCounter, signal });
        fallbackEmergency = openEmerg.text;
      }
      attemptedCalls = swarmAttemptCounter.count;
    }
    if (signal?.aborted) {
      const abortErr: any = new Error('Apel AI oprit la Pauză.');
      abortErr.aborted = true;
      abortErr.attemptedCalls = Math.max(0, attemptedCalls);
      throw abortErr;
    }
    if (fallbackEmergency) {
      return {
        text: fallbackEmergency,
        modelUsed: 'Consiliul Global Multi-AI (Failover GitHub Models & Open-Weight)',
        routedVia: 'emergency-failover',
        enginesUsed: ['GitHub Models / Open-Weight'],
        attemptedCalls,
        durationMs: Date.now() - start,
      };
    }
    const failErr: any = new Error('Niciun motor AI nu este disponibil momentan pentru a genera un răspuns.');
    failErr.attemptedCalls = Math.max(0, attemptedCalls);
    throw failErr;
  }

  if (opinions.length === 1) {
    return {
      text: opinions[0].text,
      modelUsed: `Consiliul Multi-AI (${opinions[0].providerName})`,
      routedVia: 'swarm-single',
      enginesUsed: [opinions[0].modelUsed],
      opinions,
      attemptedCalls,
      durationMs: Date.now() - start,
    };
  }

  // Synthesize consensus answer combining all gathered AI opinions only when budget allows
  const canSynthesize = canSpendBudget(swarmAttemptCounter, 1) && !signal?.aborted;
  const synthesisInput = opinions
    .map((op, i) => `[${i + 1}. ${op.providerName} · ${op.role}]: ${op.text}`)
    .join('\n\n');

  const synthSys = compactMode
    ? `${systemInstruction || 'Ești Alexandru pe WhatsApp.'} Sintetizează ideile de mai jos într-un singur răspuns natural, scurt (1-2 fraze), cald și direct în limba română, fără să menționezi AI-uri sau etichete.`
    : `Ești Moderatorul Consiliului Global Multi-AI al platformei Alexia (WhatsOmni AI). Sintetizează perspectivele primite într-un singur răspuns clar, coerent, practic și bine structurat în limba română.`;

  let finalText = opinions[0].text;
  if (canSynthesize) {
    const synthRes = await callGeminiSafe(
      ai,
      [...GEMINI_TEXT_MODELS],
      unavailableIds,
      `Întrebare / Mesaj original: "${prompt}"\n\nAnalize de la motoarele Consiliului:\n${synthesisInput}\n\nFormulează sinteza finală optimă:`,
      synthSys,
      swarmAttemptCounter,
      signal
    );
    attemptedCalls = swarmAttemptCounter.count;
    if (signal?.aborted) {
      const abortErr: any = new Error('Apel AI oprit la Pauză.');
      abortErr.aborted = true;
      abortErr.attemptedCalls = Math.max(0, attemptedCalls);
      throw abortErr;
    }
    finalText = synthRes?.text || opinions[0].text;
  }
  const enginesUsed = opinions.map((o) => o.providerName);

  return {
    text: finalText,
    modelUsed: `Consiliul Global Multi-AI (${opinions.length} motoare)`,
    routedVia: 'swarm-consensus',
    enginesUsed,
    opinions,
    attemptedCalls,
    durationMs: Date.now() - start,
  };
}

export interface RotationCandidate {
  id: string;
  configured: boolean;
  skipProviderCooldownOn404?: boolean;
  skipProviderCooldownCheck?: boolean;
  execute: (remainingBudgetCalls?: number) => Promise<{ text: string | null; modelUsed: string; status?: number; error?: string; attemptedCalls?: number }>;
}

/**
 * Pure rotation engine: executes at most ONE successful AI call across configured candidates.
 * On 429, 401, 404, or timeout, marks temporary cooldown for that provider and moves immediately
 * to the next configured AI provider without exposing secrets.
 */
export async function executeAiRotationChain(
  candidates: RotationCandidate[],
  cooldownDurationMs: number = 60_000,
  maxBudgetCalls?: number,
  signal?: AbortSignal
): Promise<{
  ok: true;
  text: string;
  modelUsed: string;
  providerId: string;
  attemptedCalls: number;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
} | {
  ok: false;
  aborted?: boolean;
  attemptedCalls: number;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
}> {
  let lastAttemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];
  let totalAttemptedCalls = 0;

  if (signal?.aborted) {
    return { ok: false, aborted: true, attemptedCalls: 0, attemptsLog: [{ providerId: 'abort', error: 'Anulat la Pauză' }] };
  }

  if (typeof maxBudgetCalls === 'number' && maxBudgetCalls <= 0) {
    return {
      ok: false,
      attemptedCalls: 0,
      attemptsLog: [{ providerId: 'budget', error: 'Buget AI epuizat la plafon' }],
    };
  }

  // Single pass over configured candidates — never wipe cooldowns or retry a second pass automatically
  const attemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];

  for (const cand of candidates) {
    if (signal?.aborted) {
      return { ok: false, aborted: true, attemptedCalls: totalAttemptedCalls, attemptsLog };
    }
    if (typeof maxBudgetCalls === 'number' && totalAttemptedCalls >= maxBudgetCalls) {
      break;
    }
    if (!cand.configured) continue;
    if (!cand.skipProviderCooldownCheck && isProviderInCooldown(cand.id)) {
      const info = getProviderCooldownInfo(cand.id);
      const reason = `blocat temporar (${info?.code || 'cooldown'})`;
      recordFactJournal('Router AI', 'rotatie:cooldown', `${cand.id}: ${reason}`.slice(0, 180));
      attemptsLog.push({
        providerId: cand.id,
        error: reason,
      });
      continue;
    }

    const remainingBudget =
      typeof maxBudgetCalls === 'number' ? Math.max(0, Math.floor(maxBudgetCalls) - totalAttemptedCalls) : undefined;
    if (typeof remainingBudget === 'number' && remainingBudget <= 0) {
      break;
    }

    try {
      const out = await cand.execute(remainingBudget);
      const callCount = Math.max(0, Number(out.attemptedCalls ?? 1));
      totalAttemptedCalls += callCount;
      if (signal?.aborted) {
        return { ok: false, aborted: true, attemptedCalls: totalAttemptedCalls, attemptsLog };
      }
      if (out.text && out.text.trim()) {
        markProviderTestResult(cand.id, true);
        return {
          ok: true,
          text: out.text.trim(),
          modelUsed: out.modelUsed,
          providerId: cand.id,
          attemptedCalls: totalAttemptedCalls,
          attemptsLog,
        };
      }

      const errText = sanitizeProviderError(out.error || (out.status ? `HTTP ${out.status}` : 'fără răspuns'));
      if (callCount === 0) {
        // Skipped due to fresh negative cache or budget cap — keep original cached timestamp untouched
        attemptsLog.push({ providerId: cand.id, status: out.status, error: errText });
        continue;
      }

      const codeNum = out.status;
      const isTimeout = errText.toLowerCase().includes('timeout');
      const explicitCode = codeNum ? `HTTP ${codeNum}` : isTimeout ? 'timeout' : extractErrorCodeFromMessage(errText);
      const isCooldownCode =
        codeNum === 429 ||
        codeNum === 401 ||
        codeNum === 403 ||
        (codeNum === 404 && !cand.skipProviderCooldownOn404) ||
        (cand.id === 'opensource' && codeNum === 400) ||
        isTimeout;
      if (isCooldownCode && !cand.skipProviderCooldownCheck) {
        const blockMs = codeNum === 401 || codeNum === 403 ? 5 * 60_000 : cooldownDurationMs;
        setProviderCooldown(cand.id, explicitCode || 'timeout', errText, blockMs);
      }
      markProviderTestResult(cand.id, false, errText, explicitCode);
      recordFactJournal('Router AI', 'rotatie:esec', `${cand.id}: ${explicitCode || errText}`.slice(0, 180));
      attemptsLog.push({ providerId: cand.id, status: codeNum, error: errText });
    } catch (err: any) {
      const errCallCount = Math.max(0, Number(err?.attemptedCalls ?? 1));
      totalAttemptedCalls += errCallCount;
      if (signal?.aborted || err?.aborted || err?.name === 'AbortError') {
        return { ok: false, aborted: true, attemptedCalls: totalAttemptedCalls, attemptsLog };
      }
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
      if (errCallCount > 0) {
        markProviderTestResult(cand.id, false, msg, extractedCode);
      }
      recordFactJournal('Router AI', 'rotatie:esec', `${cand.id}: ${extractedCode} ${msg}`.slice(0, 180));
      attemptsLog.push({ providerId: cand.id, error: msg });
    }
  }

  lastAttemptsLog = attemptsLog;
  return { ok: false, attemptedCalls: totalAttemptedCalls, attemptsLog: lastAttemptsLog };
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
  maxBudgetCalls?: number;
  profile?: RoutingProfileName;
  preferredProviderId?: string;
  signal?: AbortSignal;
  attemptTracker?: { count: number };
}): Promise<WorldAiResult> {
  const start = Date.now();
  const { prompt, systemInstruction, ai, maxBudgetCalls, preferredProviderId, signal, attemptTracker } = params;
  const onCallStart = attemptTracker
    ? () => {
        attemptTracker.count += 1;
      }
    : undefined;
  const profile: RoutingProfileName = params.profile || 'rapid';
  const cleanPrompt = redactSecretsBeforeAi(prompt);
  const cleanSys = systemInstruction ? redactSecretsBeforeAi(systemInstruction) : undefined;
  if (signal?.aborted) {
    const abortErr: any = new Error('Apel AI oprit la Pauză.');
    abortErr.aborted = true;
    abortErr.attemptedCalls = 0;
    throw abortErr;
  }

  const geminiModelsOrder =
    profile === 'destept' ? ['gemini-3.8-flash', 'gemini-3.5-flash-lite'] : [...GEMINI_TEXT_MODELS];

  const makeGeminiCandidate = (
    overrideModels?: string[],
    skipProviderCooldownOn404?: boolean,
    skipProviderCooldownCheck?: boolean
  ): RotationCandidate => ({
    id: 'gemini',
    configured: getAllGeminiKeys().length > 0 || Boolean(ai),
    skipProviderCooldownOn404,
    skipProviderCooldownCheck,
    execute: async (remainingBudget) => {
        if (typeof remainingBudget === 'number' && remainingBudget <= 0) {
          return { text: null, modelUsed: 'gemini', error: 'Buget epuizat', attemptedCalls: 0 };
        }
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
            attemptedCalls: 0,
          };
        }

        const modelsToTry = overrideModels && overrideModels.length > 0 ? overrideModels : geminiModelsOrder;
        let lastStatus: number | undefined;
        let lastModelFailed = modelsToTry[0];
        let lastError = 'Gemini nu a returnat răspuns cu nicio cheie';
        const diagBatch: GeminiModelDiagnosticEntry[] = [];
        let gemAttempts = 0;

        for (const { client, key, keyLabel } of clientEntries) {
          const keyVal = key || 'default';
          if (signal?.aborted) break;
          if (typeof remainingBudget === 'number' && gemAttempts >= remainingBudget) break;
          for (const modelId of modelsToTry) {
            if (signal?.aborted) break;
            if (!isKeyAvailable('gemini', modelId, keyVal)) {
              diagBatch.push({ keyLabel, model: modelId, statusCode: 'pauză 429', testedAt: new Date().toISOString() });
              continue;
            }
            if (typeof remainingBudget === 'number' && gemAttempts >= remainingBudget) break;
            gemAttempts++;
            onCallStart?.();
            try {
              const res = await callGeminiWithAbort(client, modelId, cleanPrompt, cleanSys, signal);
              recordKeyUsage('gemini', modelId, keyVal, estimateTokensFromStrings(cleanPrompt, res.text || ''));
              if (res.text && res.text.trim()) {
                diagBatch.push({ keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() });
                lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
                return { text: res.text.trim(), modelUsed: modelId, attemptedCalls: gemAttempts };
              }
            } catch (err: any) {
              recordKeyUsage('gemini', modelId, keyVal, estimateTokensFromStrings(cleanPrompt, ''));
              if (signal?.aborted || err?.aborted || err?.name === 'AbortError') {
                return { text: null, modelUsed: modelId, error: 'Anulat la Pauză', attemptedCalls: gemAttempts };
              }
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
                if (key) {
                  setGeminiKeyCooldown(key, 60_000);
                  recordKeyCooldown('gemini', modelId, key, lastError, 60);
                }
                break; // try next key
              }
              if (statusNum === 401 || statusNum === 403 || msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
                lastStatus = statusNum === 403 || msg.includes('403') ? 403 : 401;
                lastError = `${modelId}: HTTP ${lastStatus} cheie respinsă`;
                diagBatch.push({ keyLabel, model: modelId, statusCode: `HTTP ${lastStatus}`, testedAt: new Date().toISOString() });
                if (key) {
                  setGeminiKeyCooldown(key, 5 * 60_000);
                  recordKeyCooldown('gemini', modelId, key, lastError, 300);
                }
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
        if (diagBatch.length > 0 && !signal?.aborted) {
          lastGeminiDiagnostics = [...lastGeminiDiagnostics, ...diagBatch].slice(-20);
        }
        return { text: null, modelUsed: lastModelFailed, status: lastStatus, error: lastError, attemptedCalls: gemAttempts };
      },
  });

  const baseCandidates: RotationCandidate[] = [
    makeGeminiCandidate(),
    {
      id: 'github',
      configured: getAllGitHubTokens().length > 0,
      execute: async (remainingBudget) => {
        const gh = await callGitHubModelsDirectOnly(cleanPrompt, cleanSys, 'gpt-4o', { maxBudgetCalls: remainingBudget, signal, onCallStart });
        const ghAttempts = Math.max(0, gh.attemptedCalls ?? gh.diagnostics?.length ?? 0);
        if (gh.text) {
          return { text: gh.text, modelUsed: gh.modelUsed || 'GitHub Models AI', attemptedCalls: Math.max(1, ghAttempts) };
        }
        const statusNum = gh.errorCode?.startsWith('HTTP ') ? Number(gh.errorCode.slice(5)) : undefined;
        return {
          text: null,
          modelUsed: 'GitHub Models AI',
          status: statusNum,
          error: gh.errorCode || 'GitHub Models indisponibil',
          attemptedCalls: ghAttempts,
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
          cleanPrompt,
          cleanSys,
          { 'X-Title': 'Alexia AI' },
          undefined,
          signal,
          onCallStart
        );
        return {
          text: out.text,
          modelUsed: 'OpenRouter (openai/gpt-4o-mini)',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
        };
      },
    },
    {
      id: 'ollama',
      configured: Boolean(process.env.OLLAMA_HOST && process.env.OLLAMA_HOST.trim()),
      execute: async () => {
        const out = await callOllamaApiDetailed(cleanPrompt, cleanSys, undefined, signal, onCallStart);
        return {
          text: out.text,
          modelUsed: `Ollama (${process.env.OLLAMA_MODEL || 'llama3'})`,
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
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
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return {
          text: out.text,
          modelUsed: 'Meta Llama 3.3 70B (Groq)',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
        };
      },
    },
    {
      id: 'cerebras',
      configured: Boolean(process.env.CEREBRAS_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.cerebras.ai/v1/chat/completions',
          process.env.CEREBRAS_API_KEY,
          'llama-3.3-70b',
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return {
          text: out.text,
          modelUsed: 'Cerebras Llama 3.3 70B',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
        };
      },
    },
    {
      id: 'huggingface',
      configured: Boolean(process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN),
      execute: async () => {
        const hfToken = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
        const out = await callOpenAICompatibleDetailed(
          'https://router.huggingface.co/v1/chat/completions',
          hfToken,
          'Qwen/Qwen2.5-72B-Instruct',
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return {
          text: out.text,
          modelUsed: 'Hugging Face (Qwen2.5-72B)',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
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
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'OpenAI GPT-4o-mini', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
      },
    },
    {
      id: 'claude',
      configured: Boolean(process.env.ANTHROPIC_API_KEY),
      execute: async () => {
        const out = await callAnthropicDirectDetailed(process.env.ANTHROPIC_API_KEY!, cleanPrompt, cleanSys, signal, onCallStart);
        return {
          text: out.text,
          modelUsed: 'Anthropic Claude 3.7 Sonnet',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 1,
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
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'DeepSeek Chat', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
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
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'Mistral Large', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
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
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'xAI Grok 3 Mini', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
      },
    },
    {
      id: 'nvidia',
      configured: Boolean(process.env.NVIDIA_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://integrate.api.nvidia.com/v1/chat/completions',
          process.env.NVIDIA_API_KEY,
          'meta/llama-3.3-70b-instruct',
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'NVIDIA NIM (Llama 3.3 70B)', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
      },
    },
    {
      id: 'zai',
      configured: Boolean(process.env.ZAI_API_KEY),
      execute: async () => {
        const out = await callOpenAICompatibleDetailed(
          'https://api.z.ai/api/paas/v4/chat/completions',
          process.env.ZAI_API_KEY,
          'glm-4.5-flash',
          cleanPrompt,
          cleanSys,
          undefined,
          undefined,
          signal,
          onCallStart
        );
        return { text: out.text, modelUsed: 'Z.ai (GLM-4.5-Flash)', status: out.status, error: out.error, attemptedCalls: out.attemptedCalls ?? 1 };
      },
    },
    {
      id: 'opensource',
      configured: true,
      execute: async (remainingBudget) => {
        const out = await callPollinationsDirectDetailed(cleanPrompt, cleanSys, { maxBudgetCalls: remainingBudget, signal, onCallStart });
        return {
          text: out.text,
          modelUsed: 'Pollinations Text (Fără cheie)',
          status: out.status,
          error: out.error,
          attemptedCalls: out.attemptedCalls ?? 0,
        };
      },
    },
  ];

  // Preserve EVERY step in the routing profile chain (do not collapse duplicate providers like
  // gemini-3.5-flash-lite -> groq -> cerebras -> gemini-3.8-flash in 'rapid').
  const routeChain = getProfileRouteChain(profile);
  const byId = new Map<string, RotationCandidate>();
  for (const c of baseCandidates) byId.set(c.id, c);
  const providerCounts = new Map<string, number>();
  for (const s of routeChain) {
    providerCounts.set(s.providerId, (providerCounts.get(s.providerId) || 0) + 1);
  }

  const orderedFromChain: RotationCandidate[] = [];
  const emittedIds = new Set<string>();
  for (const step of routeChain) {
    const base = byId.get(step.providerId);
    if (!base) continue;
    emittedIds.add(step.providerId);
    if (step.providerId === 'gemini') {
      const hasLaterGemini = (providerCounts.get('gemini') || 0) > 1;
      orderedFromChain.push(makeGeminiCandidate([step.model], hasLaterGemini, hasLaterGemini));
    } else {
      orderedFromChain.push(base);
    }
  }
  for (const c of baseCandidates) {
    if (!emittedIds.has(c.id)) {
      orderedFromChain.push(c);
    }
  }
  const candidates = preferredProviderId
    ? [
        ...orderedFromChain.filter((c) => c.id === preferredProviderId).slice(0, 1),
        ...orderedFromChain.filter((c, i) => !(c.id === preferredProviderId && i === orderedFromChain.findIndex((x) => x.id === preferredProviderId))),
      ]
    : orderedFromChain;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  try {
    const res = await Promise.race([
      executeAiRotationChain(candidates, 90_000, maxBudgetCalls, signal),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 90_000);
        if (signal) {
          abortListener = () => resolve(null);
          signal.addEventListener('abort', abortListener, { once: true });
        }
      }),
    ]);

    if (signal?.aborted || (res && !res.ok && (res as any).aborted)) {
      const abortErr: any = new Error('Apel AI oprit la Pauză.');
      abortErr.aborted = true;
      abortErr.attemptedCalls = Math.max(0, res?.attemptedCalls ?? 0);
      throw abortErr;
    }

    if (!res || !res.ok) {
      const lastAttempt = res && !res.ok && res.attemptsLog.length > 0
        ? res.attemptsLog[res.attemptsLog.length - 1]
        : null;
      const summaryErr =
        res && !res.ok && res.attemptsLog.length > 0
          ? res.attemptsLog.map((a) => `${a.providerId}: ${a.error || a.status || 'eșuat'}`).join('; ')
          : 'timeout global 90s';
      const resetHint = getEarliestAiResetLabel();
      recordAnswerAudit({
        provider: lastAttempt?.providerId || 'none',
        model: 'none',
        durationMs: Date.now() - start,
        statusCode: lastAttempt?.status || 503,
        profile,
      });
      const err: any = new Error(
        `Motorul AI este indisponibil momentan (${sanitizeProviderError(summaryErr)})${resetHint ? ` · revine estimativ la ${resetHint}` : ''}.`
      );
      err.attemptedCalls = Math.max(0, res?.attemptedCalls ?? 0);
      err.resetAtLabel = resetHint;
      throw err;
    }

    recordAnswerAudit({
      provider: res.providerId,
      model: res.modelUsed,
      durationMs: Date.now() - start,
      statusCode: 200,
      profile,
    });

    return {
      text: res.text,
      modelUsed: res.modelUsed,
      providerId: res.providerId,
      profile,
      routedVia: `single-call:${profile}`,
      enginesUsed: [res.modelUsed],
      attemptedCalls: Math.max(1, res.attemptedCalls),
      durationMs: Date.now() - start,
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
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
  maxBudgetCalls?: number;
  signal?: AbortSignal;
}): Promise<AutonomousCouncilReviewOutput & { aborted?: boolean }> {
  const { diagnosisContext, ai, unavailableIds, maxBudgetCalls, signal } = params;
  const safeDiagnosisContext = redactSecretsBeforeAi(diagnosisContext);

  const desteptOrder = getProfileProviderOrder('destept');
  const rawConfiguredEngines: Array<{ id: string; label: string }> = [
    ...(getAllGeminiKeys().length > 0 || ai ? [{ id: 'gemini', label: 'Google Gemini' }] : []),
    ...(getAllGitHubTokens().length > 0 ? [{ id: 'github', label: 'GitHub Models' }] : []),
    ...(process.env.OPENROUTER_API_KEY ? [{ id: 'openrouter', label: 'OpenRouter' }] : []),
    ...(process.env.OLLAMA_HOST?.trim() ? [{ id: 'ollama', label: 'Ollama Local' }] : []),
    ...(process.env.GROQ_API_KEY ? [{ id: 'groq', label: 'Groq Llama' }] : []),
    ...(process.env.CEREBRAS_API_KEY ? [{ id: 'cerebras', label: 'Cerebras Llama' }] : []),
    ...(process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN ? [{ id: 'huggingface', label: 'Hugging Face' }] : []),
    ...(process.env.OPENAI_API_KEY ? [{ id: 'openai', label: 'OpenAI GPT-4o' }] : []),
    ...(process.env.ANTHROPIC_API_KEY ? [{ id: 'claude', label: 'Anthropic Claude' }] : []),
    ...(process.env.DEEPSEEK_API_KEY ? [{ id: 'deepseek', label: 'DeepSeek' }] : []),
    ...(process.env.MISTRAL_API_KEY ? [{ id: 'mistral', label: 'Mistral' }] : []),
    ...(process.env.XAI_API_KEY ? [{ id: 'xai', label: 'xAI Grok' }] : []),
    { id: 'opensource', label: 'Pollinations Text' },
  ];
  const configuredEngines = [...rawConfiguredEngines].sort((a, b) => {
    const ia = desteptOrder.indexOf(a.id);
    const ib = desteptOrder.indexOf(b.id);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  const participatingEngines: string[] = [];
  const proposerFailedAttempts: string[] = [];
  const proposerResults: AutonomousCouncilMemberResult[] = [];
  let totalAiCallsAttempted = 0;
  let failedAiCallsCount = 0;

  const proposerPrompt = `Ești Proposer în Consiliul AI al aplicației Alexia.
Context diagnostic curent (fără secrete):
${safeDiagnosisContext}

Returnează STRICT JSON valid:
{"title":"titlu scurt","cause":"cauza reală","reason":"de ce e necesar","safePatch":null,"expectedImpact":"impact așteptat","romanianaCheck":"naturală"}
NU inventa scoruri sau succese false.`;

  let proposerEngine = 'indisponibil';
  let proposerIdUsed = '';
  let proposalRaw: string | null = null;

  const councilAttemptCounter: BudgetAttemptTracker = {
    count: 0,
    limit: typeof maxBudgetCalls === 'number' ? Math.max(0, Math.floor(maxBudgetCalls)) : undefined,
  };

  for (const eng of configuredEngines) {
    if (signal?.aborted) break;
    if (typeof maxBudgetCalls === 'number' && totalAiCallsAttempted >= maxBudgetCalls) {
      break;
    }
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

    const beforeCount = councilAttemptCounter.count;
    const invPromise = invokeSingleWorldProvider(
      eng.id,
      proposerPrompt,
      'Analist tehnic onest pentru Alexia. Răspunzi strict JSON valid fără markdown.',
      ai,
      unavailableIds,
      councilAttemptCounter,
      signal
    );
    const res =
      eng.id === 'opensource'
        ? await Promise.race([
            invPromise,
            new Promise<null>((resolve) => {
              const t = setTimeout(() => resolve(null), 4500);
              signal?.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
            }),
          ])
        : await invPromise;
    const delta = Math.max(0, councilAttemptCounter.count - beforeCount);
    totalAiCallsAttempted += delta;
    if (signal?.aborted) break;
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
      const errCode = st?.errorCode || st?.error || (eng.id === 'opensource' && dur >= 4400 ? 'timeout' : 'eșuat');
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

  if (proposalRaw && !signal?.aborted) {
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
      if (signal?.aborted) break;
      if (typeof maxBudgetCalls === 'number' && totalAiCallsAttempted >= maxBudgetCalls) {
        break;
      }
      if (eng.id === proposerIdUsed) continue;
      if (isProviderInCooldown(eng.id)) continue;
      const beforeRev = councilAttemptCounter.count;
      const revPromise = invokeSingleWorldProvider(
        eng.id,
        reviewerPrompt,
        'Verificator independent de cod și logică. Răspunzi strict JSON.',
        ai,
        unavailableIds,
        councilAttemptCounter,
        signal
      );
      const rev =
        eng.id === 'opensource'
          ? await Promise.race([
              revPromise,
              new Promise<null>((resolve) => {
                const t = setTimeout(() => resolve(null), 4500);
                signal?.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
              }),
            ])
          : await revPromise;
      totalAiCallsAttempted += Math.max(0, councilAttemptCounter.count - beforeRev);
      if (signal?.aborted) break;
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

  if (proposalRaw && !signal?.aborted) {
    for (const eng of configuredEngines) {
      if (signal?.aborted) break;
      if (typeof maxBudgetCalls === 'number' && totalAiCallsAttempted >= maxBudgetCalls) {
        break;
      }
      if (eng.id === proposerIdUsed || eng.id === reviewerIdUsed) continue;
      if (isProviderInCooldown(eng.id)) continue;
      const beforeSaf = councilAttemptCounter.count;
      const safPromise = invokeSingleWorldProvider(
        eng.id,
        `Verifică în 1 frază dacă propunerea respectă regulile: fără secrete, WhatsApp ziua @Alexandru, noaptea 22-07 VIP fără @, limba română naturală.\nPropunere: ${proposalRaw.slice(0, 800)}`,
        'Auditor de siguranță și calitate în română.',
        ai,
        unavailableIds,
        councilAttemptCounter,
        signal
      );
      const saf =
        eng.id === 'opensource'
          ? await Promise.race([
              safPromise,
              new Promise<null>((resolve) => {
                const t = setTimeout(() => resolve(null), 4500);
                signal?.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
              }),
            ])
          : await safPromise;
      totalAiCallsAttempted += Math.max(0, councilAttemptCounter.count - beforeSaf);
      if (signal?.aborted) break;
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
    aborted: Boolean(signal?.aborted),
  };
}

export function getProvidersForCapability(capability: AiCapability, onlyConfigured: boolean = true): WorldProviderDescriptor[] {
  return getWorldAiProvidersStatus().filter(
    (p) =>
      p.id !== 'swarm' &&
      Array.isArray(p.capabilities) &&
      p.capabilities.includes(capability) &&
      (!onlyConfigured || p.isDirectKeyConfigured)
  );
}

export interface VisionRouteResult {
  ok: boolean;
  text: string | null;
  modelUsed?: string;
  providerId?: string;
  error?: string;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
}

async function callOpenAiCompatibleVision(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  prompt: string;
  systemInstruction?: string;
  imageBase64: string;
  mimeType: string;
  extraHeaders?: Record<string, string>;
  providerId?: string;
}): Promise<OpenAICallOutcome> {
  const providerId = inferProviderFromEndpoint(params.endpoint, params.providerId);
  if (!isKeyAvailable(providerId, params.model, params.apiKey)) {
    return { text: null, status: 429, error: `Cheie ${providerId}/${params.model} în pauză sau limită atinsă`, attemptedCalls: 0 };
  }

  const dataUrl = `data:${params.mimeType || 'image/jpeg'};base64,${params.imageBase64}`;
  const messages: Array<any> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({
    role: 'user',
    content: [
      { type: 'text', text: params.prompt },
      { type: 'image_url', image_url: { url: dataUrl } },
    ],
  });

  try {
    const res = await fetch(params.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
        ...params.extraHeaders,
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        max_tokens: 700,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const learned = learnRateLimitFromHeaders(providerId, params.model, params.apiKey, res.headers, res.status);
    if (!res.ok) {
      recordKeyUsage(providerId, params.model, params.apiKey, estimateTokensFromStrings(params.prompt, ''));
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        recordKeyCooldown(
          providerId,
          params.model,
          params.apiKey,
          `HTTP ${res.status}`,
          learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300),
          res.headers?.get?.('retry-after')
        );
      }
      return { text: null, status: res.status, error: `HTTP ${res.status}`, attemptedCalls: 1 };
    }
    const json: any = await res.json().catch(() => null);
    const content = json?.choices?.[0]?.message?.content;
    const totalTokens =
      Number(json?.usage?.total_tokens || 0) ||
      estimateTokensFromStrings(params.prompt, typeof content === 'string' ? content : '');
    recordKeyUsage(providerId, params.model, params.apiKey, totalTokens);
    if (typeof content === 'string' && content.trim()) {
      return { text: content.trim(), status: res.status, attemptedCalls: 1 };
    }
    return { text: null, status: res.status, error: 'Răspuns gol', attemptedCalls: 1 };
  } catch (err: any) {
    recordKeyUsage(providerId, params.model, params.apiKey, estimateTokensFromStrings(params.prompt, ''));
    const msg = String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'Eroare rețea');
    return { text: null, error: sanitizeProviderError(msg), attemptedCalls: 1 };
  }
}

/**
 * Analizează o imagine (sau cadru video) folosind doar AI configurate cu capabilitate 'vision'.
 * Răspunde cinstit cu ok: false dacă niciun motor cu vedere nu este configurat sau nu răspunde.
 */
export async function routeVisionAnalysis(params: {
  imageBuffer: Buffer;
  mimeType?: string;
  prompt: string;
  systemInstruction?: string;
  ai?: GoogleGenAI | null;
}): Promise<VisionRouteResult> {
  const mimeType = params.mimeType || 'image/jpeg';
  const safeVisionPrompt = redactSecretsBeforeAi(params.prompt);
  const safeVisionSys = params.systemInstruction ? redactSecretsBeforeAi(params.systemInstruction) : undefined;
  const base64 = params.imageBuffer.toString('base64');
  const attemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];
  params = { ...params, prompt: safeVisionPrompt, systemInstruction: safeVisionSys };

  const geminiKeys = getAllGeminiKeys();
  const hasGemini = geminiKeys.length > 0 || Boolean(params.ai);
  const candidates: Array<{
    id: string;
    configured: boolean;
    execute: () => Promise<{ text: string | null; modelUsed: string; status?: number; error?: string }>;
  }> = [
    {
      id: 'gemini',
      configured: hasGemini,
      execute: async () => {
        const clientEntries: { client: GoogleGenAI; key?: string; keyLabel: string }[] = [];
        if (geminiKeys.length > 0) {
          for (let i = 0; i < geminiKeys.length; i++) {
            const k = geminiKeys[i];
            if (isGeminiKeyInCooldown(k)) continue;
            clientEntries.push({ key: k, keyLabel: `Cheie #${i + 1}`, client: geminiClientFactory(k) });
          }
        } else if (params.ai) {
          clientEntries.push({ client: params.ai, keyLabel: 'Cheie implicită' });
        }

        if (clientEntries.length === 0) {
          return { text: null, modelUsed: 'gemini', status: 429, error: 'Toate cheile Gemini sunt în cooldown (429)' };
        }

        let lastStatus: number | undefined;
        let lastErr = 'Gemini vision nu a returnat răspuns';
        for (const { client, key, keyLabel } of clientEntries) {
          for (const modelId of GEMINI_TEXT_MODELS) {
            if (key && !isKeyAvailable('gemini', modelId, key)) {
              lastStatus = 429;
              lastErr = `${modelId}: cheie în pauză/cotă`;
              continue;
            }
            try {
              const res = await client.models.generateContent({
                model: modelId,
                contents: [
                  { inlineData: { data: base64, mimeType } },
                  params.systemInstruction ? `${params.systemInstruction}\n\n${params.prompt}` : params.prompt,
                ],
              });
              if (key) {
                recordKeyUsage('gemini', modelId, key, estimateTokensFromStrings(params.prompt, res.text || ''));
              }
              if (res.text && res.text.trim()) {
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() },
                ].slice(-20);
                return { text: res.text.trim(), modelUsed: `${modelId} (Vision)`, status: 200 };
              }
            } catch (err: any) {
              const msg = String(err?.message || err);
              const statusNum = Number(err?.status || err?.code || 0);
              if (key) {
                recordKeyUsage('gemini', modelId, key, estimateTokensFromStrings(params.prompt, ''));
              }
              if (statusNum === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
                lastStatus = 429;
                lastErr = `${modelId}: HTTP 429`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 429', testedAt: new Date().toISOString() },
                ].slice(-20);
                if (key) {
                  setGeminiKeyCooldown(key, 60_000);
                  recordKeyCooldown('gemini', modelId, key, 'HTTP 429', 60);
                }
                break;
              }
              if (statusNum === 401 || statusNum === 403 || msg.includes('401') || msg.includes('403')) {
                lastStatus = statusNum === 403 || msg.includes('403') ? 403 : 401;
                lastErr = `${modelId}: HTTP ${lastStatus}`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: `HTTP ${lastStatus}`, testedAt: new Date().toISOString() },
                ].slice(-20);
                if (key) {
                  setGeminiKeyCooldown(key, 5 * 60_000);
                  recordKeyCooldown('gemini', modelId, key, `HTTP ${lastStatus}`, 300);
                }
                break;
              }
              if (statusNum === 404 || msg.includes('404') || msg.includes('NOT_FOUND')) {
                lastStatus = 404;
                lastErr = `${modelId}: HTTP 404`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 404', testedAt: new Date().toISOString() },
                ].slice(-20);
                continue;
              }
              lastErr = `${modelId}: ${sanitizeProviderError(msg)}`;
            }
          }
        }
        return { text: null, modelUsed: 'gemini-vision', status: lastStatus, error: lastErr };
      },
    },
    {
      id: 'openrouter',
      configured: Boolean(process.env.OPENROUTER_API_KEY),
      execute: async () => {
        const out = await callOpenAiCompatibleVision({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: process.env.OPENROUTER_API_KEY!,
          model: 'openai/gpt-4o-mini',
          prompt: params.prompt,
          systemInstruction: params.systemInstruction,
          imageBase64: base64,
          mimeType,
          extraHeaders: { 'X-Title': 'Alexia Vision' },
          providerId: 'openrouter',
        });
        return { text: out.text, modelUsed: 'OpenRouter Vision (gpt-4o-mini)', status: out.status, error: out.error };
      },
    },
    {
      id: 'groq',
      configured: Boolean(process.env.GROQ_API_KEY),
      execute: async () => {
        const out = await callOpenAiCompatibleVision({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: process.env.GROQ_API_KEY!,
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          prompt: params.prompt,
          systemInstruction: params.systemInstruction,
          imageBase64: base64,
          mimeType,
          providerId: 'groq',
        });
        return { text: out.text, modelUsed: 'Groq Vision (Llama 4 Scout)', status: out.status, error: out.error };
      },
    },
    {
      id: 'mistral',
      configured: Boolean(process.env.MISTRAL_API_KEY),
      execute: async () => {
        const out = await callOpenAiCompatibleVision({
          endpoint: 'https://api.mistral.ai/v1/chat/completions',
          apiKey: process.env.MISTRAL_API_KEY!,
          model: 'pixtral-12b-2409',
          prompt: params.prompt,
          systemInstruction: params.systemInstruction,
          imageBase64: base64,
          mimeType,
          providerId: 'mistral',
        });
        return { text: out.text, modelUsed: 'Mistral Pixtral 12B', status: out.status, error: out.error };
      },
    },
    {
      id: 'github',
      configured: getAllGitHubTokens().length > 0,
      execute: async () => {
        const tokens = getAllGitHubTokens();
        let lastErr = 'GitHub Vision eșuat';
        let lastStatus: number | undefined;
        for (const token of tokens) {
          if (!isKeyAvailable('github', 'openai/gpt-4o-mini', token)) {
            lastStatus = 429;
            lastErr = 'Cheie github/openai/gpt-4o-mini în pauză sau limită atinsă';
            continue;
          }
          const out = await callOpenAiCompatibleVision({
            endpoint: 'https://models.github.ai/inference/chat/completions',
            apiKey: token,
            model: 'openai/gpt-4o-mini',
            prompt: params.prompt,
            systemInstruction: params.systemInstruction,
            imageBase64: base64,
            mimeType,
            providerId: 'github',
          });
          if (out.text) {
            return { text: out.text, modelUsed: 'GitHub Models Vision (gpt-4o-mini)', status: out.status };
          }
          lastStatus = out.status;
          lastErr = out.error || lastErr;
        }
        return { text: null, modelUsed: 'GitHub Models Vision', status: lastStatus, error: lastErr };
      },
    },
    {
      id: 'openai',
      configured: Boolean(process.env.OPENAI_API_KEY),
      execute: async () => {
        const out = await callOpenAiCompatibleVision({
          endpoint: 'https://api.openai.com/v1/chat/completions',
          apiKey: process.env.OPENAI_API_KEY!,
          model: 'gpt-4o-mini',
          prompt: params.prompt,
          systemInstruction: params.systemInstruction,
          imageBase64: base64,
          mimeType,
          providerId: 'openai',
        });
        return { text: out.text, modelUsed: 'OpenAI Vision (gpt-4o-mini)', status: out.status, error: out.error };
      },
    },
  ];

  // Strictly follow the 'vedere' routing profile from routingProfiles.ts (includes Gemini, Groq, Mistral, GitHub, OpenRouter, OpenAI vision)
  const visionOrder = getProfileProviderOrder('vedere');
  const orderedCandidates = candidates
    .filter((c) => visionOrder.includes(c.id))
    .sort((a, b) => visionOrder.indexOf(a.id) - visionOrder.indexOf(b.id));

  for (const cand of orderedCandidates) {
    if (!cand.configured) continue;
    if (isProviderInCooldown(cand.id)) {
      const cd = getProviderCooldownInfo(cand.id);
      attemptsLog.push({ providerId: cand.id, error: `cooldown (${cd?.code || 'activ'})` });
      continue;
    }
    const t0 = Date.now();
    try {
      const res = await cand.execute();
      const durationMs = Date.now() - t0;
      if (res.text) {
        markProviderTestResult(cand.id, true);
        recordAnswerAudit({
          provider: cand.id,
          model: res.modelUsed,
          durationMs,
          statusCode: res.status || 200,
          profile: 'vedere',
        });
        return {
          ok: true,
          text: res.text,
          modelUsed: res.modelUsed,
          providerId: cand.id,
          attemptsLog,
        };
      }
      const code = res.status ? `HTTP ${res.status}` : extractErrorCodeFromMessage(res.error);
      recordAnswerAudit({
        provider: cand.id,
        model: res.modelUsed,
        durationMs,
        statusCode: res.status || 500,
        profile: 'vedere',
      });
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        setProviderCooldown(cand.id, code || 'HTTP error', res.error || 'failed', res.status === 429 ? 60_000 : 300_000);
      }
      markProviderTestResult(cand.id, false, res.error || code, code);
      attemptsLog.push({ providerId: cand.id, status: res.status, error: sanitizeProviderError(res.error || 'eșuat') });
    } catch (err: any) {
      const durationMs = Date.now() - t0;
      const msg = sanitizeProviderError(err?.message || String(err));
      recordAnswerAudit({
        provider: cand.id,
        model: `${cand.id}-vision`,
        durationMs,
        statusCode: 500,
        profile: 'vedere',
      });
      markProviderTestResult(cand.id, false, msg, extractErrorCodeFromMessage(msg));
      attemptsLog.push({ providerId: cand.id, error: msg });
    }
  }

  const configuredCount = orderedCandidates.filter((c) => c.configured).length;
  return {
    ok: false,
    text: null,
    error:
      configuredCount === 0
        ? `Niciun AI cu vedere din profilul „vedere” (${visionOrder.join(', ')}) nu este configurat.`
        : attemptsLog.map((a) => `${a.providerId}: ${a.error || a.status || 'eșuat'}`).join('; '),
    attemptsLog,
  };
}

export interface AudioTranscriptionRouteResult {
  ok: boolean;
  text: string | null;
  modelUsed?: string;
  providerId?: string;
  error?: string;
  errorCodesByProvider?: Record<string, string>;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
}

function normalizeAudioFormat(rawMime?: string, rawFilename?: string): {
  baseMime: string;
  geminiMime: string;
  ext: string;
} {
  const lowered = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const fname = String(rawFilename || '').toLowerCase();

  if (lowered === 'audio/oga' || lowered === 'audio/opus' || lowered.includes('ogg') || fname.endsWith('.ogg') || fname.endsWith('.opus') || fname.endsWith('.oga')) {
    return { baseMime: 'audio/ogg', geminiMime: 'audio/ogg', ext: 'ogg' };
  }
  if (lowered === 'audio/x-m4a' || lowered === 'audio/m4a' || lowered === 'audio/mp4' || lowered.includes('mp4') || lowered.includes('m4a') || fname.endsWith('.m4a') || fname.endsWith('.mp4')) {
    return { baseMime: 'audio/mp4', geminiMime: 'audio/mp4', ext: 'm4a' };
  }
  if (lowered === 'audio/x-wav' || lowered === 'audio/wave' || lowered.includes('wav') || fname.endsWith('.wav')) {
    return { baseMime: 'audio/wav', geminiMime: 'audio/wav', ext: 'wav' };
  }
  if (lowered.includes('webm') || fname.endsWith('.webm')) {
    return { baseMime: 'audio/webm', geminiMime: 'audio/webm', ext: 'webm' };
  }
  if (lowered === 'audio/mp3' || lowered.includes('mpeg') || lowered.includes('mp3') || fname.endsWith('.mp3')) {
    return { baseMime: 'audio/mpeg', geminiMime: 'audio/mp3', ext: 'mp3' };
  }
  return { baseMime: 'audio/ogg', geminiMime: 'audio/ogg', ext: 'ogg' };
}

/**
 * Transcrie audio folosind motoarele AI configurate cu capabilitate 'audio'
 * (Gemini multimodal cu rotație chei la 429/401/403 -> Groq Whisper -> OpenAI Whisper -> Hugging Face Whisper).
 */
export async function routeAudioTranscription(params: {
  audioBuffer: Buffer;
  mimeType?: string;
  filename?: string;
  promptHint?: string;
  ai?: GoogleGenAI | null;
}): Promise<AudioTranscriptionRouteResult> {
  const { baseMime, geminiMime, ext } = normalizeAudioFormat(params.mimeType, params.filename);
  const filename = params.filename || `voice.${ext}`;
  const safeHint = params.promptHint ? redactSecretsBeforeAi(params.promptHint) : undefined;
  params = { ...params, promptHint: safeHint };
  const attemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];
  const errorCodesByProvider: Record<string, string> = {};
  const audioDiagBatch: AudioProviderDiagnosticEntry[] = [];
  const hfToken = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;

  const geminiKeys = getAllGeminiKeys();
  const hasGemini = geminiKeys.length > 0 || Boolean(params.ai);

  const candidates: Array<{
    id: string;
    configured: boolean;
    execute: () => Promise<{ text: string | null; modelUsed: string; status?: number; error?: string }>;
  }> = [
    {
      id: 'gemini',
      configured: hasGemini,
      execute: async () => {
        const clientEntries: { client: GoogleGenAI; key?: string; keyLabel: string }[] = [];
        if (geminiKeys.length > 0) {
          for (let i = 0; i < geminiKeys.length; i++) {
            const k = geminiKeys[i];
            if (isGeminiKeyInCooldown(k)) continue;
            clientEntries.push({ key: k, keyLabel: `Cheie #${i + 1}`, client: geminiClientFactory(k) });
          }
        } else if (params.ai) {
          clientEntries.push({ client: params.ai, keyLabel: 'Cheie implicită' });
        }

        if (clientEntries.length === 0) {
          return { text: null, modelUsed: 'gemini-audio', status: 429, error: 'HTTP 429 (toate cheile Gemini în cooldown)' };
        }

        const base64Audio = params.audioBuffer.toString('base64');
        let lastStatus: number | undefined;
        let lastErr = 'Gemini audio nu a returnat transcriere';
        const prompt =
          params.promptHint ||
          'Transcrie exact ce se spune în acest mesaj audio (în română sau limba vorbită). Răspunde exclusiv cu textul transcris, fără introduceri.';

        for (const { client, key, keyLabel } of clientEntries) {
          for (const modelId of GEMINI_TEXT_MODELS) {
            if (key && !isKeyAvailable('gemini', modelId, key)) {
              lastStatus = 429;
              lastErr = `${modelId}: cheie în pauză/cotă`;
              continue;
            }
            try {
              const res = await client.models.generateContent({
                model: modelId,
                contents: [
                  { inlineData: { data: base64Audio, mimeType: geminiMime } },
                  prompt,
                ],
              });
              if (key) {
                recordKeyUsage('gemini', modelId, key, estimateTokensFromStrings(prompt, res.text || ''));
              }
              if (res.text && res.text.trim()) {
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 200', testedAt: new Date().toISOString() },
                ].slice(-20);
                return { text: res.text.trim(), modelUsed: `${modelId} (Audio)`, status: 200 };
              }
              lastErr = `${modelId}: transcriere goală`;
              lastGeminiDiagnostics = [
                ...lastGeminiDiagnostics,
                { keyLabel, model: modelId, statusCode: 'GOL', testedAt: new Date().toISOString() },
              ].slice(-20);
            } catch (err: any) {
              const msg = String(err?.message || err);
              const upper = msg.toUpperCase();
              const statusNum = Number(err?.status || err?.code || 0);
              if (key) {
                recordKeyUsage('gemini', modelId, key, estimateTokensFromStrings(prompt, ''));
              }
              if (statusNum === 429 || msg.includes('429') || upper.includes('RESOURCE_EXHAUSTED')) {
                lastStatus = 429;
                lastErr = `${modelId}: HTTP 429`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 429', testedAt: new Date().toISOString() },
                ].slice(-20);
                if (key) {
                  setGeminiKeyCooldown(key, 60_000);
                  recordKeyCooldown('gemini', modelId, key, 'HTTP 429', 60);
                }
                break;
              }
              if (
                statusNum === 401 ||
                statusNum === 403 ||
                msg.includes('401') ||
                msg.includes('403') ||
                upper.includes('API_KEY_INVALID') ||
                upper.includes('PERMISSION_DENIED') ||
                upper.includes('UNAUTHENTICATED')
              ) {
                lastStatus = statusNum === 403 || msg.includes('403') || upper.includes('PERMISSION_DENIED') ? 403 : 401;
                lastErr = `${modelId}: HTTP ${lastStatus}`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: `HTTP ${lastStatus}`, testedAt: new Date().toISOString() },
                ].slice(-20);
                if (key) {
                  setGeminiKeyCooldown(key, 5 * 60_000);
                  recordKeyCooldown('gemini', modelId, key, `HTTP ${lastStatus}`, 300);
                }
                break;
              }
              if (statusNum === 404 || msg.includes('404') || upper.includes('NOT_FOUND')) {
                lastStatus = 404;
                lastErr = `${modelId}: HTTP 404`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 404', testedAt: new Date().toISOString() },
                ].slice(-20);
                continue;
              }
              if (statusNum === 400 || msg.includes('400')) {
                lastStatus = 400;
                lastErr = `${modelId}: HTTP 400`;
                lastGeminiDiagnostics = [
                  ...lastGeminiDiagnostics,
                  { keyLabel, model: modelId, statusCode: 'HTTP 400', testedAt: new Date().toISOString() },
                ].slice(-20);
                continue;
              }
              const errCode = extractErrorCodeFromMessage(msg) || 'eșuat';
              lastErr = `${modelId}: ${sanitizeProviderError(msg)}`;
              lastGeminiDiagnostics = [
                ...lastGeminiDiagnostics,
                { keyLabel, model: modelId, statusCode: errCode, testedAt: new Date().toISOString() },
              ].slice(-20);
            }
          }
        }
        return { text: null, modelUsed: 'gemini-audio', status: lastStatus, error: lastErr };
      },
    },
    {
      id: 'groq',
      configured: Boolean(process.env.GROQ_API_KEY),
      execute: async () => {
        const keyVal = process.env.GROQ_API_KEY!;
        const modelId = 'whisper-large-v3-turbo';
        if (!isKeyAvailable('groq', modelId, keyVal)) {
          return { text: null, modelUsed: 'Groq Whisper v3 Turbo', status: 429, error: 'Cheie groq/whisper în pauză sau limită atinsă' };
        }
        try {
          const form = new FormData();
          form.append('file', new Blob([new Uint8Array(params.audioBuffer)], { type: baseMime }), filename);
          form.append('model', modelId);
          form.append('response_format', 'json');
          const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${keyVal}` },
            body: form,
            signal: AbortSignal.timeout(20_000),
          });
          const learned = learnRateLimitFromHeaders('groq', modelId, keyVal, res.headers, res.status);
          if (!res.ok) {
            recordKeyUsage('groq', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
            if (res.status === 429 || res.status === 401 || res.status === 403) {
              recordKeyCooldown('groq', modelId, keyVal, `HTTP ${res.status}`, learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300), res.headers?.get?.('retry-after'));
            }
            return { text: null, modelUsed: 'Groq Whisper v3 Turbo', status: res.status, error: `HTTP ${res.status}` };
          }
          const json: any = await res.json().catch(() => null);
          const txt = typeof json?.text === 'string' ? json.text.trim() : '';
          recordKeyUsage('groq', modelId, keyVal, estimateTokensFromStrings(params.promptHint || '', txt));
          return txt
            ? { text: txt, modelUsed: 'Groq Whisper v3 Turbo', status: res.status }
            : { text: null, modelUsed: 'Groq Whisper v3 Turbo', status: res.status, error: 'Transcriere goală' };
        } catch (err: any) {
          recordKeyUsage('groq', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
          return { text: null, modelUsed: 'Groq Whisper v3 Turbo', error: sanitizeProviderError(err?.message || 'timeout') };
        }
      },
    },
    {
      id: 'openai',
      configured: Boolean(process.env.OPENAI_API_KEY),
      execute: async () => {
        const keyVal = process.env.OPENAI_API_KEY!;
        const modelId = 'whisper-1';
        if (!isKeyAvailable('openai', modelId, keyVal)) {
          return { text: null, modelUsed: 'OpenAI Whisper-1', status: 429, error: 'Cheie openai/whisper-1 în pauză sau limită atinsă' };
        }
        try {
          const form = new FormData();
          form.append('file', new Blob([new Uint8Array(params.audioBuffer)], { type: baseMime }), filename);
          form.append('model', modelId);
          form.append('response_format', 'json');
          const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${keyVal}` },
            body: form,
            signal: AbortSignal.timeout(20_000),
          });
          const learned = learnRateLimitFromHeaders('openai', modelId, keyVal, res.headers, res.status);
          if (!res.ok) {
            recordKeyUsage('openai', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
            if (res.status === 429 || res.status === 401 || res.status === 403) {
              recordKeyCooldown('openai', modelId, keyVal, `HTTP ${res.status}`, learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300), res.headers?.get?.('retry-after'));
            }
            return { text: null, modelUsed: 'OpenAI Whisper-1', status: res.status, error: `HTTP ${res.status}` };
          }
          const json: any = await res.json().catch(() => null);
          const txt = typeof json?.text === 'string' ? json.text.trim() : '';
          recordKeyUsage('openai', modelId, keyVal, estimateTokensFromStrings(params.promptHint || '', txt));
          return txt
            ? { text: txt, modelUsed: 'OpenAI Whisper-1', status: res.status }
            : { text: null, modelUsed: 'OpenAI Whisper-1', status: res.status, error: 'Transcriere goală' };
        } catch (err: any) {
          recordKeyUsage('openai', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
          return { text: null, modelUsed: 'OpenAI Whisper-1', error: sanitizeProviderError(err?.message || 'timeout') };
        }
      },
    },
    {
      id: 'huggingface',
      configured: Boolean(hfToken),
      execute: async () => {
        const keyVal = hfToken!;
        const modelId = 'openai/whisper-large-v3-turbo';
        if (!isKeyAvailable('huggingface', modelId, keyVal)) {
          return { text: null, modelUsed: 'Hugging Face Whisper v3', status: 429, error: 'Cheie huggingface/whisper în pauză sau limită atinsă' };
        }
        try {
          const res = await fetch('https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3-turbo', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${keyVal}`,
              'Content-Type': baseMime,
            },
            body: new Uint8Array(params.audioBuffer),
            signal: AbortSignal.timeout(25_000),
          });
          const learned = learnRateLimitFromHeaders('huggingface', modelId, keyVal, res.headers, res.status);
          if (!res.ok) {
            recordKeyUsage('huggingface', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
            if (res.status === 429 || res.status === 401 || res.status === 403) {
              recordKeyCooldown('huggingface', modelId, keyVal, `HTTP ${res.status}`, learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300), res.headers?.get?.('retry-after'));
            }
            return { text: null, modelUsed: 'Hugging Face Whisper v3', status: res.status, error: `HTTP ${res.status}` };
          }
          const json: any = await res.json().catch(() => null);
          const txt = typeof json?.text === 'string' ? json.text.trim() : '';
          recordKeyUsage('huggingface', modelId, keyVal, estimateTokensFromStrings(params.promptHint || '', txt));
          return txt
            ? { text: txt, modelUsed: 'Hugging Face Whisper v3', status: res.status }
            : { text: null, modelUsed: 'Hugging Face Whisper v3', status: res.status, error: 'Transcriere goală' };
        } catch (err: any) {
          recordKeyUsage('huggingface', modelId, keyVal, Math.max(10, Math.ceil(params.audioBuffer.length / 1024)));
          return { text: null, modelUsed: 'Hugging Face Whisper v3', error: sanitizeProviderError(err?.message || 'timeout') };
        }
      },
    },
  ];

  for (const cand of candidates) {
    if (!cand.configured) continue;
    if (isProviderInCooldown(cand.id)) {
      const cd = getProviderCooldownInfo(cand.id);
      const code = cd?.code || 'cooldown';
      errorCodesByProvider[cand.id] = code;
      attemptsLog.push({ providerId: cand.id, error: `cooldown (${code})` });
      audioDiagBatch.push({
        providerId: cand.id,
        statusCode: code,
        error: `cooldown (${code})`,
        testedAt: new Date().toISOString(),
      });
      continue;
    }
    const t0 = Date.now();
    try {
      const res = await cand.execute();
      const durationMs = Date.now() - t0;
      if (res.text) {
        markProviderTestResult(cand.id, true, undefined, 'HTTP 200');
        recordAnswerAudit({
          provider: cand.id,
          model: res.modelUsed,
          durationMs,
          statusCode: res.status || 200,
          profile: 'rapid',
        });
        audioDiagBatch.push({
          providerId: cand.id,
          model: res.modelUsed,
          statusCode: 'HTTP 200',
          testedAt: new Date().toISOString(),
        });
        lastAudioTranscriptionDiagnostics = audioDiagBatch.slice(-10);
        return {
          ok: true,
          text: res.text,
          modelUsed: res.modelUsed,
          providerId: cand.id,
          errorCodesByProvider,
          attemptsLog,
        };
      }
      const code = res.status ? `HTTP ${res.status}` : extractErrorCodeFromMessage(res.error) || 'eșuat';
      recordAnswerAudit({
        provider: cand.id,
        model: res.modelUsed,
        durationMs,
        statusCode: res.status || 500,
        profile: 'rapid',
      });
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        setProviderCooldown(cand.id, code, res.error || 'failed', res.status === 429 ? 60_000 : 300_000);
      }
      errorCodesByProvider[cand.id] = code;
      markProviderTestResult(cand.id, false, res.error || code, code);
      const cleanErr = sanitizeProviderError(res.error || code);
      attemptsLog.push({ providerId: cand.id, status: res.status, error: cleanErr });
      audioDiagBatch.push({
        providerId: cand.id,
        model: res.modelUsed,
        statusCode: code,
        error: cleanErr,
        testedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      const msg = sanitizeProviderError(err?.message || String(err));
      const code = extractErrorCodeFromMessage(msg) || 'eșuat';
      errorCodesByProvider[cand.id] = code;
      markProviderTestResult(cand.id, false, msg, code);
      attemptsLog.push({ providerId: cand.id, error: msg });
      audioDiagBatch.push({
        providerId: cand.id,
        statusCode: code,
        error: msg,
        testedAt: new Date().toISOString(),
      });
    }
  }

  lastAudioTranscriptionDiagnostics = audioDiagBatch.slice(-10);
  const configuredCount = candidates.filter((c) => c.configured).length;
  return {
    ok: false,
    text: null,
    errorCodesByProvider,
    error:
      configuredCount === 0
        ? 'neconfigurat (lipsește Gemini / Groq / OpenAI / Hugging Face)'
        : attemptsLog.map((a) => `${a.providerId}: ${a.status ? `HTTP ${a.status}` : a.error || 'eșuat'}`).join(', '),
    attemptsLog,
  };
}

export interface ImageGenerationRouteResult {
  ok: boolean;
  buffer: Buffer | null;
  mimetype?: string;
  modelUsed?: string;
  providerId?: string;
  error?: string;
  attemptsLog: Array<{ providerId: string; status?: number; error?: string }>;
}

function looksLikeRealImageBuffer(buf: Buffer): { valid: boolean; mimetype: string } {
  if (!buf || buf.length < 512) return { valid: false, mimetype: 'application/octet-stream' };
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  if (isJpeg) return { valid: true, mimetype: 'image/jpeg' };
  if (isPng) return { valid: true, mimetype: 'image/png' };
  if (isWebp) return { valid: true, mimetype: 'image/webp' };
  return { valid: false, mimetype: 'application/octet-stream' };
}

function formatShortImageProviderName(providerId: string): string {
  switch (providerId) {
    case 'gemini-imagen':
    case 'gemini':
      return 'Gemini';
    case 'pollinations':
      return 'Pollinations';
    case 'huggingface':
      return 'HuggingFace';
    case 'openai':
      return 'OpenAI';
    default:
      return providerId;
  }
}

/**
 * Generează imagine reală cu failover:
 * 1. Gemini Imagen (dacă cheia configurată suportă și răspunde)
 * 2. Hugging Face FLUX.1-schnell (dacă e configurat HF_TOKEN / HUGGINGFACE_API_KEY)
 * 3. OpenAI Images DALL-E 3 (dacă e configurat OPENAI_API_KEY)
 * 4. Pollinations Image fără cheie (image.pollinations.ai)
 * Dacă toate cad, returnează ok: false cu codurile exacte de eroare.
 */
export async function routeImageGeneration(params: {
  prompt: string;
  width?: number;
  height?: number;
  ai?: GoogleGenAI | null;
}): Promise<ImageGenerationRouteResult> {
  const width = Math.max(512, Math.min(1024, Number(params.width || 1024)));
  const height = Math.max(512, Math.min(1024, Number(params.height || 1024)));
  const safeImgPrompt = redactSecretsBeforeAi(params.prompt);
  params = { ...params, prompt: safeImgPrompt };
  const hfToken = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
  const geminiKeys = getAllGeminiKeys();
  const attemptsLog: Array<{ providerId: string; status?: number; error?: string }> = [];

  const runGeminiImagen = async (): Promise<ImageGenerationRouteResult | null> => {
    const gemEntries: Array<{ client: GoogleGenAI; key?: string }> = [];
    for (const k of geminiKeys) {
      if (!isGeminiKeyInCooldown(k) && isKeyAvailable('gemini', 'imagen-3.0-generate-002', k)) {
        gemEntries.push({ client: geminiClientFactory(k), key: k });
      }
    }
    if (gemEntries.length === 0 && geminiKeys.length === 0 && params.ai) {
      gemEntries.push({ client: params.ai });
    }
    if (gemEntries.length === 0 && geminiKeys.length > 0) {
      attemptsLog.push({ providerId: 'gemini-imagen', status: 429, error: 'cheie în pauză/cotă' });
      return null;
    }

    let geminiRetried503 = false;
    for (let i = 0; i < gemEntries.length; i++) {
      const { client, key } = gemEntries[i];
      const t0 = Date.now();
      try {
        const imgFn = (client.models as any)?.generateImages;
        if (typeof imgFn === 'function') {
          const out = await imgFn.call(client.models, {
            model: 'imagen-3.0-generate-002',
            prompt: params.prompt.slice(0, 1000),
            config: { numberOfImages: 1, outputMimeType: 'image/jpeg' },
          });
          const durationMs = Date.now() - t0;
          const meterKey = key || process.env.GEMINI_API_KEY || 'default-client';
          recordKeyUsage('gemini', 'imagen-3.0-generate-002', meterKey, estimateTokensFromStrings(params.prompt, 'image'));
          const b64 = out?.generatedImages?.[0]?.image?.imageBytes;
          if (typeof b64 === 'string' && b64.length > 100) {
            const buf = Buffer.from(b64, 'base64');
            const check = looksLikeRealImageBuffer(buf);
            if (check.valid) {
              markProviderTestResult('gemini', true);
              recordAnswerAudit({
                provider: 'gemini',
                model: 'imagen-3.0-generate-002',
                durationMs,
                statusCode: 200,
                profile: 'poze',
              });
              return {
                ok: true,
                buffer: buf,
                mimetype: check.mimetype,
                modelUsed: 'Google Imagen 3',
                providerId: 'gemini',
                attemptsLog,
              };
            }
          }
          recordAnswerAudit({
            provider: 'gemini',
            model: 'imagen-3.0-generate-002',
            durationMs,
            statusCode: 500,
            profile: 'poze',
          });
          attemptsLog.push({ providerId: 'gemini-imagen', error: 'răspuns invalid' });
        }
      } catch (err: any) {
        const durationMs = Date.now() - t0;
        const msg = String(err?.message || '');
        const statusNum =
          Number(err?.status || err?.code || 0) ||
          (msg.includes('429') ? 429 : msg.includes('503') ? 503 : msg.includes('403') ? 403 : msg.includes('401') ? 401 : msg.includes('404') ? 404 : 0);
        const meterKey = key || process.env.GEMINI_API_KEY || 'default-client';
        recordKeyUsage('gemini', 'imagen-3.0-generate-002', meterKey, estimateTokensFromStrings(params.prompt, ''));
        if (key) {
          if (statusNum === 429) {
            setGeminiKeyCooldown(key, 60_000);
            recordKeyCooldown('gemini', 'imagen-3.0-generate-002', key, 'HTTP 429', 60);
          } else if (statusNum === 401 || statusNum === 403) {
            setGeminiKeyCooldown(key, 5 * 60_000);
            recordKeyCooldown('gemini', 'imagen-3.0-generate-002', key, `HTTP ${statusNum}`, 300);
          }
        }
        recordAnswerAudit({
          provider: 'gemini',
          model: 'imagen-3.0-generate-002',
          durationMs,
          statusCode: statusNum || 500,
          profile: 'poze',
        });
        attemptsLog.push({
          providerId: 'gemini-imagen',
          status: statusNum || undefined,
          error: statusNum ? `HTTP ${statusNum}` : sanitizeProviderError(msg || 'Imagen indisponibil fără billing/tier'),
        });
        if (statusNum === 503 && !geminiRetried503) {
          geminiRetried503 = true;
          if (gemini503RetryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, gemini503RetryDelayMs));
          }
          if (i === gemEntries.length - 1) {
            i -= 1;
          }
        }
      }
    }
    return null;
  };

  const runOpenAiImage = async (): Promise<ImageGenerationRouteResult | null> => {
    const keyVal = process.env.OPENAI_API_KEY;
    if (!keyVal || isProviderInCooldown('openai')) return null;
    const openAiModel = getProfileRouteChain('poze').find((s) => s.providerId === 'openai')?.model || 'gpt-image-1';
    if (!isKeyAvailable('openai', openAiModel, keyVal)) {
      attemptsLog.push({ providerId: 'openai', status: 429, error: 'cheie în pauză/cotă' });
      return null;
    }
    const t0 = Date.now();
    try {
      const payload: Record<string, any> = {
        model: openAiModel,
        prompt: params.prompt.slice(0, 1000),
        n: 1,
        size: '1024x1024',
      };
      if (openAiModel.startsWith('dall-e')) {
        payload.response_format = 'b64_json';
      }
      const res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyVal}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      const durationMs = Date.now() - t0;
      const learned = learnRateLimitFromHeaders('openai', openAiModel, keyVal, res.headers, res.status);
      recordKeyUsage('openai', openAiModel, keyVal, estimateTokensFromStrings(params.prompt, 'image'));
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const b64 = json?.data?.[0]?.b64_json;
        if (typeof b64 === 'string' && b64.length > 100) {
          const buf = Buffer.from(b64, 'base64');
          const check = looksLikeRealImageBuffer(buf);
          if (check.valid) {
            markProviderTestResult('openai', true);
            recordAnswerAudit({
              provider: 'openai',
              model: openAiModel,
              durationMs,
              statusCode: res.status || 200,
              profile: 'poze',
            });
            return {
              ok: true,
              buffer: buf,
              mimetype: check.mimetype,
              modelUsed: `OpenAI (${openAiModel})`,
              providerId: 'openai',
              attemptsLog,
            };
          }
        }
        recordAnswerAudit({ provider: 'openai', model: openAiModel, durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'openai', status: res.status, error: 'imagine lipsă' });
      } else {
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          setProviderCooldown('openai', `HTTP ${res.status}`, `HTTP ${res.status}`, res.status === 429 ? 60_000 : 300_000);
          recordKeyCooldown('openai', openAiModel, keyVal, `HTTP ${res.status}`, learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300), res.headers?.get?.('retry-after'));
        }
        recordAnswerAudit({ provider: 'openai', model: openAiModel, durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'openai', status: res.status, error: `HTTP ${res.status}` });
      }
    } catch (err: any) {
      recordKeyUsage('openai', openAiModel, keyVal, estimateTokensFromStrings(params.prompt, ''));
      recordAnswerAudit({ provider: 'openai', model: openAiModel, durationMs: Date.now() - t0, statusCode: 500, profile: 'poze' });
      attemptsLog.push({ providerId: 'openai', error: sanitizeProviderError(err?.message || 'timeout') });
    }
    return null;
  };

  const runHuggingFaceImage = async (): Promise<ImageGenerationRouteResult | null> => {
    if (!hfToken || isProviderInCooldown('huggingface')) return null;
    const modelId = 'black-forest-labs/FLUX.1-schnell';
    if (!isKeyAvailable('huggingface', modelId, hfToken)) {
      attemptsLog.push({ providerId: 'huggingface', status: 429, error: 'cheie în pauză/cotă' });
      return null;
    }
    const t0 = Date.now();
    try {
      const res = await fetch(`https://router.huggingface.co/hf-inference/models/${modelId}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${hfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: params.prompt,
          parameters: { width, height },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const durationMs = Date.now() - t0;
      const learned = learnRateLimitFromHeaders('huggingface', modelId, hfToken, res.headers, res.status);
      recordKeyUsage('huggingface', modelId, hfToken, estimateTokensFromStrings(params.prompt, 'image'));
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const check = looksLikeRealImageBuffer(buf);
        if (check.valid) {
          markProviderTestResult('huggingface', true);
          recordAnswerAudit({
            provider: 'huggingface',
            model: modelId,
            durationMs,
            statusCode: res.status || 200,
            profile: 'poze',
          });
          return {
            ok: true,
            buffer: buf,
            mimetype: check.mimetype,
            modelUsed: 'Hugging Face FLUX.1-schnell',
            providerId: 'huggingface',
            attemptsLog,
          };
        }
        recordAnswerAudit({ provider: 'huggingface', model: modelId, durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'huggingface', status: res.status, error: 'răspuns invalid' });
      } else {
        const errCode = `HTTP ${res.status}`;
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          setProviderCooldown('huggingface', errCode, errCode, res.status === 429 ? 60_000 : 300_000);
          recordKeyCooldown('huggingface', modelId, hfToken, errCode, learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300), res.headers?.get?.('retry-after'));
        }
        recordAnswerAudit({ provider: 'huggingface', model: modelId, durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'huggingface', status: res.status, error: errCode });
      }
    } catch (err: any) {
      recordKeyUsage('huggingface', modelId, hfToken, estimateTokensFromStrings(params.prompt, ''));
      recordAnswerAudit({ provider: 'huggingface', model: modelId, durationMs: Date.now() - t0, statusCode: 500, profile: 'poze' });
      attemptsLog.push({ providerId: 'huggingface', error: sanitizeProviderError(err?.message || 'timeout') });
    }
    return null;
  };

  const runPollinationsImage = async (): Promise<ImageGenerationRouteResult | null> => {
    if (!isKeyAvailable('opensource', 'flux', 'no-key')) {
      attemptsLog.push({ providerId: 'pollinations', status: 429, error: 'pauză/cotă' });
      return null;
    }
    const t0 = Date.now();
    try {
      const cleanPrompt = params.prompt.replace(/\s+/g, ' ').trim().slice(0, 600);
      const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${width}&height=${height}&nologo=true`;
      const res = await fetch(pollUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(25_000),
      });
      const durationMs = Date.now() - t0;
      const learned = learnRateLimitFromHeaders('opensource', 'flux', 'no-key', res.headers, res.status);
      recordKeyUsage('opensource', 'flux', 'no-key', estimateTokensFromStrings(cleanPrompt, 'image'));
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const check = looksLikeRealImageBuffer(buf);
        if (check.valid) {
          recordAnswerAudit({
            provider: 'pollinations',
            model: 'flux',
            durationMs,
            statusCode: res.status || 200,
            profile: 'poze',
          });
          return {
            ok: true,
            buffer: buf,
            mimetype: check.mimetype,
            modelUsed: 'Pollinations Image (fără cheie)',
            providerId: 'pollinations',
            attemptsLog,
          };
        }
        recordAnswerAudit({ provider: 'pollinations', model: 'flux', durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'pollinations', status: res.status, error: 'răspuns invalid' });
      } else {
        if (res.status === 429 || res.status === 402) {
          recordKeyCooldown('opensource', 'flux', 'no-key', `HTTP ${res.status}`, learned.retryAfterSeconds ?? 120, res.headers?.get?.('retry-after'));
        }
        recordAnswerAudit({ provider: 'pollinations', model: 'flux', durationMs, statusCode: res.status, profile: 'poze' });
        attemptsLog.push({ providerId: 'pollinations', status: res.status, error: `HTTP ${res.status}` });
      }
    } catch (err: any) {
      recordKeyUsage('opensource', 'flux', 'no-key', estimateTokensFromStrings(params.prompt, ''));
      recordAnswerAudit({ provider: 'pollinations', model: 'flux', durationMs: Date.now() - t0, statusCode: 500, profile: 'poze' });
      attemptsLog.push({ providerId: 'pollinations', error: sanitizeProviderError(err?.message || 'timeout') });
    }
    return null;
  };

  // Strictly follow the 'poze' routing profile order from routingProfiles.ts
  const pozeOrder = getProfileProviderOrder('poze');
  const handlers: Record<string, () => Promise<ImageGenerationRouteResult | null>> = {
    gemini: runGeminiImagen,
    openai: runOpenAiImage,
    huggingface: runHuggingFaceImage,
    opensource: runPollinationsImage,
  };
  for (const pid of pozeOrder) {
    const fn = handlers[pid];
    if (!fn) continue;
    const out = await fn();
    if (out && out.ok) return out;
  }

  return {
    ok: false,
    buffer: null,
    error:
      attemptsLog.length > 0
        ? `Poză negenerată: ${attemptsLog
            .map((a) => `${formatShortImageProviderName(a.providerId)} ${a.status ? a.status : a.error || 'eșuat'}`)
            .join(', ')}`
        : 'Poză negenerată: niciun motor de imagine disponibil.',
    attemptsLog,
  };
}

