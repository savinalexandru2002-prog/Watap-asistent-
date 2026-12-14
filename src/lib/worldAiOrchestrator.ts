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
  catalogModelId?: string;
  sourceUrl?: string;
}

const providerVerificationMap = new Map<
  string,
  { passed: boolean; testedAt: string; error?: string }
>();

export function markProviderTestResult(providerId: string, passed: boolean, error?: string): void {
  providerVerificationMap.set(providerId, {
    passed,
    testedAt: new Date().toISOString(),
    error,
  });
}

export function getVerifiedWorkingProviders(): string[] {
  const active: string[] = [];
  for (const [id, info] of providerVerificationMap.entries()) {
    if (info.passed) active.push(id);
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
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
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
  const hasOllama = Boolean(process.env.OLLAMA_HOST);
  const hasGithub = Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_PAT);

  const rawList: WorldProviderDescriptor[] = [
    {
      id: 'swarm',
      name: 'World AI Swarm (Consiliu)',
      organization: 'Multi-Agent Orchestrator',
      model: 'Parallel Multi-Specialist Consensus',
      specialty: 'Combină simultan motoarele AI configurate și sintetizează răspunsul optim',
      secretEnvVar: null,
      isDirectKeyConfigured: hasGemini || hasOpenAI || hasAnthropic || hasOpenRouter || hasGithub || hasGroq,
      executionMode: 'gemini-primary',
      lifecycle: 'active',
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      organization: 'Google DeepMind',
      model: 'gemini-2.5-flash-lite / gemini-2.5-flash / gemini-1.5-flash',
      specialty: 'Raționament multimodal rapid, transcriere audio, descriere imagini și orchestrare principală',
      secretEnvVar: 'GEMINI_API_KEY',
      isDirectKeyConfigured: hasGemini,
      executionMode: hasGemini ? 'direct-api' : 'universal-router',
      lifecycle: 'active',
    },
    {
      id: 'github',
      name: 'GitHub Models AI (Failover)',
      organization: 'GitHub & Azure AI',
      model: 'gpt-4o / gpt-4o-mini / DeepSeek-R1 / Meta-Llama-3.3-70B-Instruct',
      specialty: 'Failover automat cu rotație de tokenuri când cotele Gemini sunt depășite',
      secretEnvVar: 'GITHUB_TOKEN',
      isDirectKeyConfigured: hasGithub,
      executionMode: hasGithub ? 'direct-api' : 'universal-router',
      lifecycle: 'new',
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
      name: 'Open-Weight Collective (Ollama / Pollinations)',
      organization: hasOllama ? 'Ollama Local & Pollinations' : 'Pollinations Open Gateway',
      model: hasOllama ? `${process.env.OLLAMA_MODEL || 'llama3'} / Pollinations` : 'Pollinations Open Endpoint',
      specialty: 'Redundanță open-weight fără cheie API sau prin Ollama local dacă este configurat',
      secretEnvVar: hasOllama ? 'OLLAMA_HOST' : null,
      isDirectKeyConfigured: hasOllama,
      executionMode: hasOllama ? 'direct-api' : 'open-gateway',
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
    return {
      ...item,
      verifiedWorking: Boolean(v?.passed),
      lastTestPassed: v ? v.passed : null,
      lastTestError: v?.error || null,
      lastVerifiedAt: v?.testedAt,
    };
  });
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  systemInstruction?: string,
  extraHeaders?: Record<string, string>
): Promise<string | null> {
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
  if (!res.ok) return null;
  const json: any = await res.json().catch(() => null);
  const content = json?.choices?.[0]?.message?.content;
  return typeof content === 'string' && content.trim() ? content.trim() : null;
}

async function callAnthropicDirect(
  apiKey: string,
  prompt: string,
  systemInstruction?: string
): Promise<string | null> {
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
  if (!res.ok) return null;
  const json: any = await res.json().catch(() => null);
  const textPart = Array.isArray(json?.content)
    ? json.content.find((c: any) => c?.type === 'text')?.text
    : null;
  return typeof textPart === 'string' && textPart.trim() ? textPart.trim() : null;
}

export async function callOllamaApi(
  prompt: string,
  systemInstruction?: string,
  model?: string
): Promise<string | null> {
  const host = process.env.OLLAMA_HOST;
  if (!host) return null;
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
    if (!res.ok) return null;
    const json: any = await res.json();
    return typeof json?.response === 'string' && json.response.trim() ? json.response.trim() : null;
  } catch {
    return null;
  }
}

async function callOpenSourcePollinations(
  prompt: string,
  systemInstruction?: string
): Promise<string | null> {
  // If user configured local Ollama, prioritize it before external Pollinations
  const ollama = await callOllamaApi(prompt, systemInstruction);
  if (ollama) return ollama;

  try {
    return await callOpenAICompatible(
      'https://text.pollinations.ai/openai',
      undefined,
      'openai',
      prompt,
      systemInstruction
    );
  } catch {
    return null;
  }
}

let geminiQuotaCooldownUntil = 0;

export function getAllGitHubTokens(): string[] {
  const set = new Set<string>();

  // 1. GITHUB_TOKENS comma separated
  const rawList = process.env.GITHUB_TOKENS || '';
  for (const t of rawList.split(',')) {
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
  const single = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_PAT || '';
  if (single.trim()) set.add(single.trim());

  return Array.from(set);
}

export async function callGitHubModelsApi(
  prompt: string,
  systemInstruction?: string,
  preferredModel: string = 'gpt-4o'
): Promise<string | null> {
  const tokens = getAllGitHubTokens();
  if (tokens.length === 0) {
    return await callOpenSourcePollinations(prompt, systemInstruction);
  }

  const endpoints = [
    'https://models.inference.ai.azure.com/chat/completions',
    'https://models.github.ai/inference/chat/completions',
  ];
  const candidates = [preferredModel, 'gpt-4o', 'gpt-4o-mini', 'DeepSeek-R1', 'Meta-Llama-3.3-70B-Instruct', 'Phi-4'];

  for (const token of tokens) {
    for (const endpoint of endpoints) {
      for (const m of candidates) {
        try {
          const text = await callOpenAICompatible(
            endpoint,
            token,
            m,
            prompt,
            systemInstruction,
            { Authorization: `Bearer ${token}` }
          );
          if (text) return text;
        } catch (err: any) {
          const msg = err?.message || String(err);
          // If 429 or token rejected / unauthorized, rotate to next token/endpoint immediately
          if (msg.includes('429') || msg.includes('401') || msg.includes('403') || msg.includes('rate-limits')) {
            break; // break endpoint/model loop for this token and try next token
          }
        }
      }
    }
  }

  // Fallback to Open-Weight collective if all GitHub tokens fail
  return await callOpenSourcePollinations(prompt, systemInstruction);
}

async function callGeminiSafe(
  ai: GoogleGenAI | null,
  preferredModels: string[],
  unavailableIds: Set<string>,
  prompt: string,
  systemInstruction?: string
): Promise<{ text: string; modelId: string } | null> {
  const now = Date.now();
  // If Gemini is currently in quota rate-limit cool-down, switch directly to GitHub Models
  if (now < geminiQuotaCooldownUntil) {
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

  if (ai) {
    const candidates = preferredModels.filter((m) => !unavailableIds.has(m));
    const list =
      candidates.length > 0
        ? candidates
        : ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-1.5-flash'];

    for (const modelId of list) {
      try {
        const res = await ai.models.generateContent({
          model: modelId,
          contents: prompt,
          config: systemInstruction ? { systemInstruction } : undefined,
        });
        if (res.text && res.text.trim()) {
          markProviderTestResult('gemini', true);
          return { text: res.text.trim(), modelId };
        }
      } catch (err: any) {
        const msg = err?.message || String(err);
        if (
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('rate-limits') ||
          msg.includes('Quota limits exceeded')
        ) {
          unavailableIds.add(modelId);
          geminiQuotaCooldownUntil = Date.now() + 60_000;
          break;
        }
        if (msg.includes('NOT_FOUND') || msg.includes('"code":404') || msg.includes('no longer available')) {
          unavailableIds.add(modelId);
        }
      }
    }
  }

  if (ai && process.env.GEMINI_API_KEY) {
    markProviderTestResult('gemini', false, 'Gemini nu a returnat răspuns');
  }

  // Automatic GitHub Models fallback whenever Gemini is rate-limited or fails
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
        ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-1.5-flash'],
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
      const text = await callOpenAICompatible(
        'https://api.openai.com/v1/chat/completions',
        process.env.OPENAI_API_KEY,
        'gpt-4o-mini',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'OpenAI GPT-4o-mini', direct: true };
    }

    if (provider === 'claude' && process.env.ANTHROPIC_API_KEY) {
      const text = await callAnthropicDirect(process.env.ANTHROPIC_API_KEY, prompt, systemInstruction);
      if (text) return { text, modelUsed: 'Anthropic Claude 3.7 Sonnet', direct: true };
    }

    if (provider === 'deepseek' && process.env.DEEPSEEK_API_KEY) {
      const text = await callOpenAICompatible(
        'https://api.deepseek.com/chat/completions',
        process.env.DEEPSEEK_API_KEY,
        'deepseek-chat',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'DeepSeek Chat', direct: true };
    }

    if (provider === 'groq' && process.env.GROQ_API_KEY) {
      const text = await callOpenAICompatible(
        'https://api.groq.com/openai/v1/chat/completions',
        process.env.GROQ_API_KEY,
        'llama-3.3-70b-versatile',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'Meta Llama 3.3 70B (Groq)', direct: true };
    }

    if (provider === 'mistral' && process.env.MISTRAL_API_KEY) {
      const text = await callOpenAICompatible(
        'https://api.mistral.ai/v1/chat/completions',
        process.env.MISTRAL_API_KEY,
        'mistral-large-latest',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'Mistral Large', direct: true };
    }

    if (provider === 'xai' && process.env.XAI_API_KEY) {
      const text = await callOpenAICompatible(
        'https://api.x.ai/v1/chat/completions',
        process.env.XAI_API_KEY,
        'grok-3-mini',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'xAI Grok 3 Mini', direct: true };
    }

    if (provider === 'perplexity' && process.env.PERPLEXITY_API_KEY) {
      const text = await callOpenAICompatible(
        'https://api.perplexity.ai/chat/completions',
        process.env.PERPLEXITY_API_KEY,
        'sonar',
        prompt,
        systemInstruction
      );
      if (text) return { text, modelUsed: 'Perplexity Sonar', direct: true };
    }

    if (openRouterKey && provider !== 'gemini' && provider !== 'opensource') {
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
        const text = await callOpenAICompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          openRouterKey,
          orModel,
          prompt,
          systemInstruction,
          { 'X-Title': 'WhatsOmni AI' }
        );
        if (text) return { text, modelUsed: `${orModel} (OpenRouter)`, direct: true };
      }
    }

    if (provider === 'github' && getAllGitHubTokens().length > 0) {
      const ghText = await callGitHubModelsApi(prompt, systemInstruction);
      if (ghText) {
        markProviderTestResult('github', true);
        return { text: ghText, modelUsed: 'GitHub Models AI (Direct Azure/GitHub)', direct: true };
      }
      markProviderTestResult('github', false, 'Tokenurile GitHub Models nu au răspuns');
      return null;
    }

    if (provider === 'opensource' || provider === 'ollama') {
      const openText = await callOpenSourcePollinations(prompt, systemInstruction);
      if (openText) {
        markProviderTestResult('opensource', true);
        return {
          text: openText,
          modelUsed: process.env.OLLAMA_HOST ? `Ollama (${process.env.OLLAMA_MODEL || 'llama3'}) / Open-Weight` : 'Open-Weight Collective (Pollinations)',
          direct: true,
        };
      }
      markProviderTestResult('opensource', false, 'Gateway open-weight indisponibil');
      return null;
    }

    if (provider === 'muse') {
      const museKey = process.env.MUSE_API_KEY || process.env.META_MUSE_TOKEN;
      if (museKey) {
        const text = await callOpenAICompatible(
          'https://api.muse.ai/v1/chat/completions',
          museKey,
          'muse-api',
          prompt,
          systemInstruction
        );
        if (text) {
          markProviderTestResult('muse', true);
          return { text, modelUsed: 'Muse AI (Direct)', direct: true };
        }
        markProviderTestResult('muse', false, 'Apel Muse API eșuat');
      } else {
        markProviderTestResult('muse', false, 'Neconfigurat (lipsește MUSE_API_KEY)');
      }
      return null;
    }
  } catch (err: any) {
    markProviderTestResult(provider, false, err?.message || 'Eroare apel');
    return null;
  }

  markProviderTestResult(provider, false, 'Cheie API neconfigurată');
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
    { id: 'github', label: 'GitHub Models AI', role: 'Failover Quota & Diagnoză', configured: Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_PAT) },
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

  // Always include 2 parallel core AI specialist nodes via Gemini + 1 Open-Weight check
  const specialistNodes = [
    {
      id: 'gemini_flash_core',
      name: 'Gemini 2.5 Flash',
      role: 'Arhitect Soluții & WhatsApp',
      model: 'gemini-2.5-flash',
      sys:
        systemInstruction ||
        'Ești specialistul Arhitect din Consiliul Global AI. Oferă cea mai practică, naturală și eficientă perspectivă în limba română (concis, 2-3 fraze).',
    },
    {
      id: 'gemini_lite_speed',
      name: 'Gemini 2.5 Flash Lite',
      role: 'Optimizare & Viteză',
      model: 'gemini-2.5-flash-lite',
      sys:
        systemInstruction ||
        'Ești specialistul de Viteză și Claritate din Consiliul Global AI. Răspunde direct la esență în limba română (2 fraze clare).',
    },
  ];

  for (const node of specialistNodes) {
    const t0 = Date.now();
    councilTasks.push(
      callGeminiSafe(ai, [node.model, 'gemini-2.5-flash-lite', 'gemini-1.5-flash'], unavailableIds, prompt, node.sys)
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
    ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-1.5-flash'],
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

/**
 * Răspuns normal cu UN SINGUR apel AI (regula proiectului).
 * Un singur apel Gemini, în ordinea gemini-2.5-flash-lite ->
 * gemini-2.5-flash -> gemini-1.5-flash. La 429 / quota, callGeminiSafe
 * face cooldown 60s și fallback la GitHub Models, apoi Pollinations.
 * Nu pornește niciodată modul swarm / consiliu.
 */
export async function runSingleAiReply(params: {
  prompt: string;
  systemInstruction?: string;
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
}): Promise<WorldAiResult> {
  const start = Date.now();
  // Limită totală 45s: fără chei, lanțul de fallback-uri secvențiale
  // (GitHub Models × 2 endpointuri × 6 modele) poate dura minute întregi,
  // iar handlerul WhatsApp nu trebuie să rămână blocat atât.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      callGeminiSafe(
        params.ai,
        ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-1.5-flash'],
        params.unavailableIds,
        params.prompt,
        params.systemInstruction
      ),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 45_000);
      }),
    ]);
    if (!res) {
      throw new Error('Niciun motor AI nu a putut genera un răspuns momentan.');
    }
    return {
      text: res.text,
      modelUsed: res.modelId,
      routedVia: 'single-call',
      enginesUsed: [res.modelId],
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
