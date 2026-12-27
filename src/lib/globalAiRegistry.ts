import { GoogleGenAI } from '@google/genai';
import { getAllGitHubTokens, getWorldAiProvidersStatus, runWorldAiSwarm, WorldProviderDescriptor } from './worldAiOrchestrator.ts';
import { getBucharestDateKey } from './whatsappTrigger.ts';

export type AppPageId = 'connect' | 'avatar' | 'ai' | 'scp' | 'cd' | 'zrok';

export interface DiscoveredGlobalModel {
  id: string;
  name: string;
  org: string;
  contextLength?: number;
  modality?: string;
  createdAtEpoch?: number;
  era: 'classic' | 'new';
}

export interface PageDailyUpdate {
  pageId: AppPageId;
  title: string;
  summary: string;
  recommendation: string;
  actionLabel: string;
  payload?: string;
  updatedAt: string;
}

export interface DailySyncHistoryItem {
  dateKey: string;
  ranAt: string;
  trigger: 'startup' | 'daily' | 'manual';
  totalKnownModelsOnline: number;
  familiesCount: number;
  enginesUsed: string[];
  globalHeadline: string;
  rosterTotal?: number;
  rosterNewCount?: number;
}

export interface RosterSummary {
  totalCount: number;
  classicCount: number;
  activeCount: number;
  newCount: number;
  newlyAddedNames: string[];
  lastRosterSyncAt: string;
}

export interface DailyGlobalSyncState {
  dateKey: string;
  lastRunAt: string;
  nextRunAt: string;
  trigger: 'startup' | 'daily' | 'manual';
  totalKnownModelsOnline: number;
  familiesCount: number;
  featuredGlobalModels: DiscoveredGlobalModel[];
  providersSnapshot: WorldProviderDescriptor[];
  rosterSummary: RosterSummary;
  webSources: Array<{ title: string; uri: string }>;
  partial?: boolean;
  failedSources?: string[];
  liveSummaryText?: string;
  enginesUsed: string[];
  globalHeadline: string;
  recommendedAvatarQuery: string;
  dailyScpTopic: string;
  pageUpdates: Record<AppPageId, PageDailyUpdate>;
  history: DailySyncHistoryItem[];
}

export function getUtcDateKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(from: Date = new Date()): string {
  const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1, 0, 5, 0));
  return next.toISOString();
}

const KNOWN_FAMILY_LABELS: Array<{ prefix: string; org: string }> = [
  { prefix: 'openai/', org: 'OpenAI' },
  { prefix: 'anthropic/', org: 'Anthropic' },
  { prefix: 'google/', org: 'Google DeepMind' },
  { prefix: 'deepseek/', org: 'DeepSeek AI' },
  { prefix: 'meta-llama/', org: 'Meta AI' },
  { prefix: 'mistralai/', org: 'Mistral AI' },
  { prefix: 'x-ai/', org: 'xAI' },
  { prefix: 'qwen/', org: 'Alibaba Qwen' },
  { prefix: 'cohere/', org: 'Cohere' },
  { prefix: 'perplexity/', org: 'Perplexity AI' },
  { prefix: 'nvidia/', org: 'NVIDIA' },
  { prefix: 'microsoft/', org: 'Microsoft AI' },
  { prefix: 'moonshotai/', org: 'Moonshot Kimi' },
  { prefix: 'z-ai/', org: 'Zhipu GLM' },
  { prefix: 'minimax/', org: 'MiniMax AI' },
];

const CURATED_FALLBACK_MODELS: DiscoveredGlobalModel[] = [
  { id: 'google/gemini-3.5-flash-lite', name: 'Google Gemini 3.5 Flash Lite', org: 'Google DeepMind', contextLength: 1000000, era: 'new' },
  { id: 'google/gemini-3.8-flash', name: 'Google Gemini 3.8 Flash', org: 'Google DeepMind', contextLength: 1000000, era: 'new' },
  { id: 'openai/gpt-4o', name: 'OpenAI GPT-4o & o-series', org: 'OpenAI', contextLength: 128000, era: 'classic' },
  { id: 'openai/gpt-3.5-turbo', name: 'OpenAI GPT-3.5 Turbo (Clasic)', org: 'OpenAI', contextLength: 16385, era: 'classic' },
  { id: 'anthropic/claude-3.7-sonnet', name: 'Anthropic Claude 3.7 Sonnet', org: 'Anthropic', contextLength: 200000, era: 'new' },
  { id: 'anthropic/claude-3-haiku', name: 'Anthropic Claude 3 Haiku (Clasic)', org: 'Anthropic', contextLength: 200000, era: 'classic' },
  { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1 / Chat', org: 'DeepSeek AI', contextLength: 128000, era: 'new' },
  { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Meta Llama 3.3 70B Instruct', org: 'Meta AI', contextLength: 131072, era: 'classic' },
  { id: 'mistralai/mistral-large', name: 'Mistral Large Latest', org: 'Mistral AI', contextLength: 128000, era: 'classic' },
  { id: 'x-ai/grok-3', name: 'xAI Grok 3', org: 'xAI', contextLength: 131072, era: 'new' },
  { id: 'qwen/qwen-2.5-max', name: 'Alibaba Qwen 2.5 Max', org: 'Alibaba Qwen', contextLength: 131072, era: 'new' },
  { id: 'cohere/command-a', name: 'Cohere Command A / R+', org: 'Cohere', contextLength: 256000, era: 'new' },
  { id: 'perplexity/sonar', name: 'Perplexity Sonar Web Search', org: 'Perplexity AI', contextLength: 128000, era: 'classic' },
  { id: 'nvidia/llama-3.1-nemotron-70b', name: 'NVIDIA Nemotron 70B', org: 'NVIDIA', contextLength: 131072, era: 'classic' },
  { id: 'microsoft/phi-4', name: 'Microsoft Phi-4', org: 'Microsoft AI', contextLength: 16384, era: 'new' },
];

export async function discoverGlobalAiCatalog(): Promise<{
  totalKnownModelsOnline: number;
  familiesCount: number;
  featuredGlobalModels: DiscoveredGlobalModel[];
  newestDiscoveredModels: DiscoveredGlobalModel[];
  classicDiscoveredModels: DiscoveredGlobalModel[];
  sources: Array<{ title: string; uri: string }>;
  partial: boolean;
  failedSources: string[];
  liveSummaryText: string;
}> {
  const sources: Array<{ title: string; uri: string }> = [
    { title: 'GitHub Models Catalog', uri: 'https://github.com/marketplace/models' },
    { title: 'OpenRouter Global AI Models Index', uri: 'https://openrouter.ai/models' },
  ];
  let totalKnownModelsOnline = 0;
  const featured: DiscoveredGlobalModel[] = [];
  const newestDiscoveredModels: DiscoveredGlobalModel[] = [];
  const classicDiscoveredModels: DiscoveredGlobalModel[] = [];
  const discoveredOrgs = new Set<string>();
  const failedSources: string[] = [];
  let ghSourceOk = false;
  let orSourceOk = false;
  let hfSourceOk = false;

  // 0. Live query to GitHub Models catalog API (primary source)
  try {
    const ghTokens = getAllGitHubTokens();
    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Alexia-WhatsApp-Assistant/1.0',
    };
    if (ghTokens[0]) {
      ghHeaders.Authorization = `Bearer ${ghTokens[0]}`;
    }
    const ghRes = await fetch('https://models.github.ai/catalog/models', {
      headers: ghHeaders,
      signal: AbortSignal.timeout(7000),
    });
    if (ghRes.ok) {
      const ghRows: any = await ghRes.json().catch(() => null);
      if (Array.isArray(ghRows)) {
        ghSourceOk = true;
        totalKnownModelsOnline += ghRows.length;
        for (const item of ghRows.slice(0, 12)) {
          const id = String(item?.id || item?.name || '').trim();
          const publisher = String(item?.publisher || 'GitHub Models').trim();
          if (publisher) discoveredOrgs.add(publisher);
          if (id && !featured.some((f) => f.id === id)) {
            const ghModel: DiscoveredGlobalModel = {
              id,
              name: String(item?.name || id),
              org: publisher,
              contextLength: typeof item?.limits?.max_input_tokens === 'number' ? item.limits.max_input_tokens : undefined,
              era: 'new',
            };
            featured.push(ghModel);
            newestDiscoveredModels.push(ghModel);
          }
        }
      }
    } else {
      failedSources.push(`github_models:HTTP_${ghRes.status}`);
    }
  } catch {
    failedSources.push('github_models:network');
  }

  // 1. Live query to OpenRouter public global AI directory (no API key needed for model catalog)
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      headers: { 'User-Agent': 'WhatsOmni-GlobalAI-Sync/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      orSourceOk = true;
      const json: any = await res.json();
      const rows: any[] = Array.isArray(json?.data) ? json.data : [];
      totalKnownModelsOnline += rows.length;

      for (const row of rows) {
        const id = String(row?.id || '');
        const orgSlug = id.includes('/') ? id.split('/')[0] : '';
        if (orgSlug) discoveredOrgs.add(orgSlug);
      }

      // Newest global AI models (sorted descending by created timestamp)
      const byNewest = [...rows]
        .filter((r) => typeof r?.created === 'number' && r?.id)
        .sort((a, b) => Number(b.created) - Number(a.created));

      for (const topNew of byNewest.slice(0, 12)) {
        const id = String(topNew.id);
        const fam = KNOWN_FAMILY_LABELS.find((f) => id.startsWith(f.prefix));
        const orgName = fam?.org || (id.includes('/') ? id.split('/')[0] : 'Global AI');
        const item: DiscoveredGlobalModel = {
          id,
          name: String(topNew.name || id),
          org: orgName,
          contextLength: typeof topNew.context_length === 'number' ? topNew.context_length : undefined,
          modality: typeof topNew.architecture?.modality === 'string' ? topNew.architecture.modality : undefined,
          createdAtEpoch: Number(topNew.created),
          era: 'new',
        };
        newestDiscoveredModels.push(item);
        if (!featured.some((f) => f.id === id)) featured.push(item);
      }

      // Classic/oldest established models preserved alongside newest releases
      const byOldest = [...rows]
        .filter((r) => typeof r?.created === 'number' && r?.id && KNOWN_FAMILY_LABELS.some((f) => String(r.id).startsWith(f.prefix)))
        .sort((a, b) => Number(a.created) - Number(b.created));

      for (const oldModel of byOldest.slice(0, 6)) {
        const id = String(oldModel.id);
        const fam = KNOWN_FAMILY_LABELS.find((f) => id.startsWith(f.prefix));
        const item: DiscoveredGlobalModel = {
          id,
          name: String(oldModel.name || id),
          org: fam?.org || 'Classic AI',
          contextLength: typeof oldModel.context_length === 'number' ? oldModel.context_length : undefined,
          createdAtEpoch: Number(oldModel.created),
          era: 'classic',
        };
        classicDiscoveredModels.push(item);
      }

      // One representative flagship model per major family
      for (const fam of KNOWN_FAMILY_LABELS) {
        const matches = rows.filter((r) => String(r?.id || '').startsWith(fam.prefix));
        if (matches.length > 0) {
          const sorted = [...matches].sort((a, b) => Number(b?.created || 0) - Number(a?.created || 0));
          const top = sorted[0];
          const id = String(top.id);
          if (!featured.some((f) => f.id === id)) {
            featured.push({
              id,
              name: String(top.name || id),
              org: fam.org,
              contextLength: typeof top.context_length === 'number' ? top.context_length : undefined,
              modality: typeof top.architecture?.modality === 'string' ? top.architecture.modality : undefined,
              createdAtEpoch: typeof top.created === 'number' ? top.created : undefined,
              era: 'new',
            });
          }
        }
      }
    } else {
      failedSources.push(`openrouter:HTTP_${res.status}`);
    }
  } catch {
    failedSources.push('openrouter:network');
  }

  // 2. Live Wikipedia search for global frontier LLM & AI ecosystem breakthroughs
  const wikiSnippets: string[] = [];
  for (const query of ['Large language model', 'Foundation model artificial intelligence']) {
    try {
      const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        query
      )}&utf8=1&format=json&srlimit=2`;
      const r = await fetch(url, {
        headers: { 'User-Agent': 'WhatsOmni-GlobalAI-Sync/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const j: any = await r.json();
        const rows: any[] = j?.query?.search || [];
        for (const row of rows) {
          const title = String(row?.title || '').trim();
          const clean = String(row?.snippet || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (title && clean) {
            wikiSnippets.push(`${title}: ${clean}`);
            sources.push({
              title: `Wikipedia · ${title}`,
              uri: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
            });
          }
        }
      }
    } catch {}
  }

  // 3. Query HuggingFace public trending text-generation models API for new open-weight releases
  try {
    const hfRes = await fetch('https://huggingface.co/api/models?pipeline_tag=text-generation&sort=downloads&direction=-1&limit=10', {
      headers: { 'User-Agent': 'WhatsOmni-GlobalAI-Sync/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (hfRes.ok) {
      const hfRows: any[] = await hfRes.json();
      if (Array.isArray(hfRows) && hfRows.length > 0) {
        hfSourceOk = true;
        sources.push({ title: 'HuggingFace Global Open Models Hub', uri: 'https://huggingface.co/models?pipeline_tag=text-generation' });
        for (const item of hfRows.slice(0, 4)) {
          const id = String(item?.id || item?.modelId || '');
          if (id && !featured.some((f) => f.id === id)) {
            const hfModel: DiscoveredGlobalModel = {
              id,
              name: id.split('/').pop() || id,
              org: 'HuggingFace Open-Weight',
              era: 'new',
            };
            featured.push(hfModel);
            newestDiscoveredModels.push(hfModel);
          }
        }
      } else {
        failedSources.push('huggingface:empty');
      }
    } else {
      failedSources.push(`huggingface:HTTP_${hfRes.status}`);
    }
  } catch {
    failedSources.push('huggingface:network');
  }

  const liveScanOk = totalKnownModelsOnline > 0 || ghSourceOk || orSourceOk || hfSourceOk;
  const partial = failedSources.length > 0;
  const usedFallbackFeatured = featured.length < 6;
  const finalFeatured = !usedFallbackFeatured ? featured.slice(0, 18) : CURATED_FALLBACK_MODELS;
  const finalNewest = newestDiscoveredModels.length > 0 ? newestDiscoveredModels.slice(0, 8) : CURATED_FALLBACK_MODELS.filter((m) => m.era === 'new');
  const finalClassic = classicDiscoveredModels.length > 0 ? classicDiscoveredModels.slice(0, 6) : CURATED_FALLBACK_MODELS.filter((m) => m.era === 'classic');
  const finalTotal = totalKnownModelsOnline;
  const familiesCount = discoveredOrgs.size > 0 ? discoveredOrgs.size : 0;

  const liveSummaryText = liveScanOk && !partial && !usedFallbackFeatured && sources.length >= 2
    ? `Catalog global scanat live: ${finalTotal} modele AI active din ${familiesCount} organizații (Noi: ${finalNewest
        .slice(0, 5)
        .map((m) => m.name)
        .join(', ')}; Clasici păstrați: ${finalClassic
        .slice(0, 4)
        .map((m) => m.name)
        .join(', ')}).${wikiSnippets.length ? ` Web Context: ${wikiSnippets.slice(0, 2).join(' | ')}` : ''}`
    : liveScanOk
    ? `Scanare parțială (surse indisponibile: ${failedSources.join(', ') || 'fallback local'}): ${finalTotal} modele raportate live, ${finalFeatured.length} afișate.${wikiSnippets.length ? ` Web Context: ${wikiSnippets.slice(0, 2).join(' | ')}` : ''}`
    : `Listă de rezervă locală (scanarea live a cataloagelor GitHub Models / OpenRouter nu a răspuns): ${finalFeatured.length} modele de referință.${wikiSnippets.length ? ` Web Context: ${wikiSnippets.slice(0, 2).join(' | ')}` : ''}`;

  return {
    totalKnownModelsOnline: finalTotal,
    familiesCount,
    featuredGlobalModels: finalFeatured,
    newestDiscoveredModels: finalNewest,
    classicDiscoveredModels: finalClassic,
    sources: sources.slice(0, 8),
    partial,
    failedSources,
    liveSummaryText,
  };
}

/**
 * Merges and auto-updates the complete AI roster used by the app:
 * - Preserves ALL existing / classic ("vechi") AI engines and previously discovered AIs
 * - Automatically adds newly discovered ("noi") AI models from global web directories
 * - Makes every single old AND new AI directly selectable and executable in the Council
 */
export function mergeAutoUpdatedAiRoster(params: {
  previousRoster?: WorldProviderDescriptor[];
  newestDiscoveredModels: DiscoveredGlobalModel[];
  classicDiscoveredModels: DiscoveredGlobalModel[];
}): {
  mergedRoster: WorldProviderDescriptor[];
  rosterSummary: RosterSummary;
} {
  const nowIso = new Date().toISOString();
  const baseCore = getWorldAiProvidersStatus();
  const previousMap = new Map<string, WorldProviderDescriptor>();
  for (const prev of params.previousRoster || []) {
    if (prev && prev.id) previousMap.set(prev.id, prev);
  }

  const byId = new Map<string, WorldProviderDescriptor>();
  const newlyAddedNames: string[] = [];

  // 1. Always preserve core + classic built-in AI families (old + core active)
  for (const core of baseCore) {
    const prev = previousMap.get(core.id);
    byId.set(core.id, {
      ...core,
      firstSeenAt: prev?.firstSeenAt || '2025-01-01T00:00:00.000Z',
      lastVerifiedAt: core.lastVerifiedAt || prev?.lastVerifiedAt,
      lifecycle: prev?.lifecycle === 'new' ? 'active' : core.lifecycle || 'classic',
    });
  }

  // 2. Preserve recently active dynamic AIs; expire stale unverified net: entries older than 14 days
  const STALE_DYNAMIC_MS = 14 * 24 * 60 * 60 * 1000;
  for (const prev of params.previousRoster || []) {
    if (!byId.has(prev.id)) {
      const firstMs = prev.firstSeenAt ? Date.parse(prev.firstSeenAt) : 0;
      const lastVerifiedMs = prev.lastVerifiedAt ? Date.parse(prev.lastVerifiedAt) : firstMs;
      if (prev.id.startsWith('net:') && lastVerifiedMs > 0 && Date.now() - lastVerifiedMs > STALE_DYNAMIC_MS) {
        continue;
      }
      const isStillRecent = firstMs > 0 && Date.now() - firstMs < 48 * 60 * 60 * 1000;
      byId.set(prev.id, {
        ...prev,
        lifecycle: isStillRecent ? 'new' : 'classic',
        lastVerifiedAt: prev.lastVerifiedAt,
      });
    }
  }

  // 3. Add newly discovered online models (both classic legacy landmarks and newest global releases)
  const candidatesToIngest = [
    ...params.classicDiscoveredModels.map((m) => ({ ...m, forceClassic: true })),
    ...params.newestDiscoveredModels.map((m) => ({ ...m, forceClassic: false })),
  ];

  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
  const freshlyDiscoveredIds = new Set<string>();
  for (const cand of candidatesToIngest) {
    const providerId = cand.id.startsWith('net:') ? cand.id : `net:${cand.id}`;
    freshlyDiscoveredIds.add(providerId);
    const existing = byId.get(providerId);
    if (existing) {
      byId.set(providerId, {
        ...existing,
        model: cand.id,
      });
    } else {
      const lifecycle: WorldProviderDescriptor['lifecycle'] = cand.forceClassic ? 'classic' : 'new';
      if (lifecycle === 'new') {
        newlyAddedNames.push(cand.name);
      }
      byId.set(providerId, {
        id: providerId,
        name: cand.name,
        organization: cand.org,
        model: cand.id,
        specialty: cand.forceClassic
          ? `Model AI clasic / consacrat păstrat în sistem (${cand.org})`
          : `Model AI nou descoperit automat pe internet (${cand.org}${cand.contextLength ? ` · ${Math.round(cand.contextLength / 1000)}k ctx` : ''})`,
        secretEnvVar: 'OPENROUTER_API_KEY',
        isDirectKeyConfigured: hasOpenRouter,
        executionMode: hasOpenRouter ? 'open-gateway' : 'universal-router',
        lifecycle,
        firstSeenAt: cand.createdAtEpoch ? new Date(cand.createdAtEpoch * 1000).toISOString() : nowIso,
        catalogModelId: cand.id,
        sourceUrl: `https://openrouter.ai/${cand.id}`,
      });
    }
  }

  // Keep roster crisp without churn: preserve core families & freshly discovered models;
  // expire stale dynamic net: entries from previousRoster older than 30 days.
  const mergedList = Array.from(byId.values());
  const coreEntries = mergedList.filter((m) => !m.id.startsWith('net:'));
  const ROSTER_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
  const nowMs = Date.parse(nowIso);
  const dynamicEntries = mergedList
    .filter((m) => {
      if (!m.id.startsWith('net:')) return false;
      if (freshlyDiscoveredIds.has(m.id)) return true;
      const seenMs = Date.parse(String(m.lastVerifiedAt || m.firstSeenAt || ''));
      if (Number.isFinite(seenMs) && nowMs - seenMs > ROSTER_EXPIRY_MS) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.lifecycle === 'new' && b.lifecycle !== 'new') return -1;
      if (b.lifecycle === 'new' && a.lifecycle !== 'new') return 1;
      const cmpTime = String(b.firstSeenAt || b.lastVerifiedAt || '').localeCompare(String(a.firstSeenAt || a.lastVerifiedAt || ''));
      return cmpTime !== 0 ? cmpTime : a.id.localeCompare(b.id);
    })
    .slice(0, 24);

  const mergedRoster = [...coreEntries, ...dynamicEntries];
  const classicCount = mergedRoster.filter((p) => p.lifecycle === 'classic').length;
  const activeCount = mergedRoster.filter((p) => p.lifecycle === 'active').length;
  const newCount = mergedRoster.filter((p) => p.lifecycle === 'new').length;

  return {
    mergedRoster,
    rosterSummary: {
      totalCount: mergedRoster.length,
      classicCount,
      activeCount,
      newCount,
      newlyAddedNames: newlyAddedNames.slice(0, 8),
      lastRosterSyncAt: nowIso,
    },
  };
}

const DAILY_AVATAR_THEMES = [
  'cyberpunk neon city futuristic portrait 2027',
  'minimal dark luxury obsidian aesthetic skyline',
  'spatiu galaxie cosmos james webb nebula',
  'supercar ferrari porsche night neon speed',
  'samurai katana neon tokyo rain aesthetic',
  'dark fantasy gothic knight citadel',
  'solarpunk futuristic skyline floating architecture',
];

const DAILY_SCP_TOPICS = [
  'Care sunt protocoalele reale de conținere pentru SCP-173 și SCP-096 la Site-19?',
  'Cum intervine unitatea MTF Epsilon-11 Nine-Tailed Fox într-o breșă de nivel Keter?',
  'Care este rolul anomaliei Thaumiel SCP-3000 și cum este obținut amnesticul Y-909?',
  'Ce proceduri de securitate memetică aplică MTF Eta-10 See No Evil pentru SCP-096?',
  'Analizează arhitectura digitală a inteligenței SCP-079 și izolarea fără rețea.',
  'Cum funcționează protocolul de calmare pentru SCP-999 și testele din Sectorul Safe?',
  'Care sunt incidentele celebre documentate pentru SCP-682 și acidul clorhidric de conținere?',
];

function extractJsonObject(raw: string): Record<string, any> | null {
  if (!raw) return null;
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function buildDailyGlobalSyncState(params: {
  trigger: 'startup' | 'daily' | 'manual';
  ai: GoogleGenAI | null;
  unavailableIds: Set<string>;
  previousRoster?: WorldProviderDescriptor[];
  systemHealth: {
    whatsappConnected: boolean;
    userPhone: string | null;
    vipCount: number;
    persistedMessages: number;
    cloudSqlOk: boolean;
    zrokRunning: boolean;
    zrokUrl: string | null;
    scpMissionsCount: number;
  };
  previousHistory?: DailySyncHistoryItem[];
}): Promise<DailyGlobalSyncState> {
  const now = new Date();
  const dateKey = getBucharestDateKey(now);
  const nowIso = now.toISOString();
  const nextRunAt = getNextUtcMidnightIso(now);

  const catalog = await discoverGlobalAiCatalog();
  const { mergedRoster, rosterSummary } = mergeAutoUpdatedAiRoster({
    previousRoster: params.previousRoster,
    newestDiscoveredModels: catalog.newestDiscoveredModels,
    classicDiscoveredModels: catalog.classicDiscoveredModels,
  });

  const dayIndex = Math.floor(now.getTime() / (24 * 60 * 60 * 1000));
  const fallbackAvatarTheme = DAILY_AVATAR_THEMES[dayIndex % DAILY_AVATAR_THEMES.length];
  const fallbackScpTopic = DAILY_SCP_TOPICS[dayIndex % DAILY_SCP_TOPICS.length];

  let enginesUsed: string[] = catalog.totalKnownModelsOnline > 0 ? ['OpenRouter / GitHub Models Index'] : ['Listă rezervă locală (fără scanare live)'];
  let globalHeadline = catalog.totalKnownModelsOnline > 0
    ? `Actualizare globală ${dateKey}: ${rosterSummary.totalCount} motoare în listă (${catalog.totalKnownModelsOnline} modele raportate live online).`
    : `Actualizare locală ${dateKey}: ${rosterSummary.totalCount} motoare în listă (scanarea live a cataloagelor nu a răspuns).`;
  let recommendedAvatarQuery = fallbackAvatarTheme;
  let dailyScpTopic = fallbackScpTopic;

  const defaultUpdates: Record<AppPageId, PageDailyUpdate> = {
    connect: {
      pageId: 'connect',
      title: 'Conectare WhatsApp 24/7',
      summary: params.systemHealth.whatsappConnected
        ? `Canal WhatsApp activ cu protecție multi-device în Cloud SQL și ${params.systemHealth.persistedMessages} mesaje persistate.`
        : 'Canalul multi-device este pregătit pentru asociere instant prin Cod QR sau Cod de 8 caractere cu backup automat în Cloud SQL.',
      recommendation: 'Păstrează reconectarea automată activă și monitorizează jurnalele în Cloud SQL.',
      actionLabel: 'Reîmprospătează Conexiunea',
      updatedAt: nowIso,
    },
    avatar: {
      pageId: 'avatar',
      title: 'Studio Poză Profil',
      summary: `Consiliul Multi-AI (${rosterSummary.totalCount} AI vechi + noi) recomandă tema vizuală a zilei (${dateKey}): "${fallbackAvatarTheme}" în format 640×640 JPEG.`,
      recommendation: 'Aplică tema zilnică sau descarcă un nou lot tematic de 5 imagini HD.',
      actionLabel: 'Aplică Tema Zilei',
      payload: fallbackAvatarTheme,
      updatedAt: nowIso,
    },
    ai: {
      pageId: 'ai',
      title: 'Asistenți AI & VIP',
      summary: `Lista AI auto-actualizată: ${rosterSummary.totalCount} motoare (${rosterSummary.classicCount + rosterSummary.activeCount} clasice păstrate + ${rosterSummary.newCount} modele noi descoperite azi pe net). Contacte VIP: ${params.systemHealth.vipCount}.`,
      recommendation: 'Poți selecta și testa în Consiliu atât motoarele vechi consacrate, cât și pe cele noi apărute azi.',
      actionLabel: 'Vezi Lista AI (Vechi + Noi)',
      updatedAt: nowIso,
    },
    scp: {
      pageId: 'scp',
      title: 'S.C.P. Mission PC',
      summary: `Briefing zilnic SCiPNET (${params.systemHealth.scpMissionsCount} misiuni active): harta tactică live, feed optic/FLIR și arhiva de anomalii sincronizate cu cercetare web.`,
      recommendation: fallbackScpTopic,
      actionLabel: 'Rulează Briefing Zilei în SCiPNET',
      payload: fallbackScpTopic,
      updatedAt: nowIso,
    },
    cd: {
      pageId: 'cd',
      title: 'Terminal cd OS',
      summary: `Kernel-ul autonom cd OS v3.8 monitorizează Cloud SQL (${params.systemHealth.cloudSqlOk ? 'Healthy' : 'Sync'}), lista completă de ${rosterSummary.totalCount} AI și integritatea sistemului.`,
      recommendation: 'Rulează comanda "cd fix" pentru audit complet și auto-reparare instant.',
      actionLabel: 'Rulează cd fix',
      payload: 'cd fix',
      updatedAt: nowIso,
    },
    zrok: {
      pageId: 'zrok',
      title: 'Tunel Zrok & QR',
      summary: params.systemHealth.zrokRunning && params.systemHealth.zrokUrl
        ? 'Tunel public LIVE verificat pentru acces instant atât de pe PC cât și de pe telefon (URL afișat doar în sesiunea autentificată).'
        : 'Tunelul public Zrok / Cloudflare este pregătit pentru expunerea securizată a aplicației pe telefon și PC.',
      recommendation: 'Rulează un test complet de sănătate pentru a verifica proxy-ul public.',
      actionLabel: 'Testează Tunelul',
      updatedAt: nowIso,
    },
  };

  if (params.ai) {
    try {
      const prompt = `Ești Consiliul Global al Tuturor AI-urilor din Lume pentru aplicația "Alexia (WhatsOmni AI)".
Astăzi este ${dateKey}. Tocmai am scanat internetul live (${catalog.totalKnownModelsOnline} modele AI globale din ${catalog.familiesCount} organizații) și am auto-actualizat lista noastră combinată de ${rosterSummary.totalCount} AI (păstrând ${rosterSummary.classicCount + rosterSummary.activeCount} modele vechi/clasice + adăugând ${rosterSummary.newCount} modele noi de pe net).
Rezumat web live: ${catalog.liveSummaryText}

Starea aplicației acum:
- WhatsApp: ${params.systemHealth.whatsappConnected ? 'Conectat' : 'În așteptare'}
- Contacte VIP: ${params.systemHealth.vipCount}
- Mesaje în Cloud SQL: ${params.systemHealth.persistedMessages}
- Cloud SQL: ${params.systemHealth.cloudSqlOk ? 'Online' : 'Sync'}
- Misiuni S.C.P.: ${params.systemHealth.scpMissionsCount}
- Tunel Zrok: ${params.systemHealth.zrokRunning ? 'Live (activ)' : 'Oprit'}

Generează EXACT un JSON valid cu actualizarea zilnică în limba română pentru fiecare dintre cele 6 pagini ale aplicației:
{
  "globalHeadline": "1 frază clară despre actualizarea zilnică făcută azi de toți AI-ii (vechi și noi)",
  "recommendedAvatarQuery": "câteva cuvinte cheie pentru tema vizuală de avatar a zilei",
  "dailyScpTopic": "1 întrebare interesantă despre S.C.P. Foundation pentru terminalul SCiPNET azi",
  "pages": {
    "connect": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" },
    "avatar": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" },
    "ai": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" },
    "scp": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" },
    "cd": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" },
    "zrok": { "summary": "actualizare zilnică concisă (1-2 fraze)", "recommendation": "sfat scurt" }
  }
}`;

      const swarm = await runWorldAiSwarm({
        prompt,
        provider: 'swarm',
        systemInstruction:
          'Returnezi DOAR JSON valid în limba română, bine structurat, precis și fără text redundant în afara obiectului JSON.',
        ai: params.ai,
        unavailableIds: params.unavailableIds,
        compactMode: false,
      });

      if (swarm.enginesUsed?.length) {
        enginesUsed = Array.from(new Set([...swarm.enginesUsed, 'Global AI Net Directory']));
      }

      const parsed = extractJsonObject(swarm.text);
      if (parsed) {
        if (typeof parsed.globalHeadline === 'string' && parsed.globalHeadline.trim()) {
          globalHeadline = parsed.globalHeadline.trim();
        }
        if (typeof parsed.recommendedAvatarQuery === 'string' && parsed.recommendedAvatarQuery.trim()) {
          recommendedAvatarQuery = parsed.recommendedAvatarQuery.trim();
          defaultUpdates.avatar.payload = recommendedAvatarQuery;
        }
        if (typeof parsed.dailyScpTopic === 'string' && parsed.dailyScpTopic.trim()) {
          dailyScpTopic = parsed.dailyScpTopic.trim();
          defaultUpdates.scp.payload = dailyScpTopic;
          defaultUpdates.scp.recommendation = dailyScpTopic;
        }
        const pagesObj = parsed.pages || {};
        for (const pageId of ['connect', 'avatar', 'ai', 'scp', 'cd', 'zrok'] as AppPageId[]) {
          const item = pagesObj[pageId];
          if (item && typeof item.summary === 'string' && item.summary.trim()) {
            defaultUpdates[pageId].summary = item.summary.trim();
          }
          if (item && typeof item.recommendation === 'string' && item.recommendation.trim()) {
            defaultUpdates[pageId].recommendation = item.recommendation.trim();
          }
        }
      }
    } catch {}
  }

  const newHistoryEntry: DailySyncHistoryItem = {
    dateKey,
    ranAt: nowIso,
    trigger: params.trigger,
    totalKnownModelsOnline: catalog.totalKnownModelsOnline,
    familiesCount: catalog.familiesCount,
    enginesUsed,
    globalHeadline,
    rosterTotal: rosterSummary.totalCount,
    rosterNewCount: rosterSummary.newCount,
  };

  const mergedHistory = [
    newHistoryEntry,
    ...(params.previousHistory || []).filter((h) => !(h.dateKey === dateKey && params.trigger !== 'manual')),
  ].slice(0, 14);

  return {
    dateKey,
    lastRunAt: nowIso,
    nextRunAt,
    trigger: params.trigger,
    totalKnownModelsOnline: catalog.totalKnownModelsOnline,
    familiesCount: catalog.familiesCount,
    featuredGlobalModels: catalog.featuredGlobalModels,
    providersSnapshot: mergedRoster,
    rosterSummary,
    webSources: catalog.sources,
    partial: catalog.partial,
    failedSources: catalog.failedSources,
    liveSummaryText: catalog.liveSummaryText,
    enginesUsed,
    globalHeadline,
    recommendedAvatarQuery,
    dailyScpTopic,
    pageUpdates: defaultUpdates,
    history: mergedHistory,
  };
}
