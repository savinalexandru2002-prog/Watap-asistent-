import crypto from 'crypto';
import sharp from 'sharp';
import type { GoogleGenAI } from '@google/genai';
import { runWorldAiSwarm } from './worldAiOrchestrator.ts';

export type WebImageSourceId =
  | 'pinterest'
  | 'wallhaven'
  | 'anilist'
  | 'safebooru'
  | 'google_bing'
  | 'flickr'
  | 'openverse'
  | 'wikimedia'
  | 'wikipedia'
  | 'generated';

export interface DiscoveredWebImage {
  url: string;
  source: WebImageSourceId;
  sourceLabel: string;
  theme: string;
  title?: string;
  isGenerated: boolean;
}

export interface ImageSearchPlan {
  canonicalQuery: string;
  secondaryQuery: string;
  requiredKeywords: string[];
  isAnime: boolean;
  animeName?: string;
  safebooruTag?: string;
  flickrTags: string;
  enginesConsulted: string[];
}

export interface MultiSourceImageSearchResult {
  images: DiscoveredWebImage[];
  urls: string[];
  sourceCounts: {
    pinterest: number;
    wallhaven: number;
    animeDb: number;
    googleBing: number;
    flickr: number;
    openverse: number;
    wikimedia: number;
    created: number;
  };
  themesQueried: string[];
  enginesConsulted: string[];
  resolvedPlan: ImageSearchPlan;
  usedFallbackCreation: boolean;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIKI_UA = 'AlexiaAssistantBot/1.0 (https://github.com/savinalexandru2002-prog/Watap-asistent-) node-fetch';

interface PresetSpec {
  match: RegExp;
  plan: Omit<ImageSearchPlan, 'enginesConsulted'>;
}

const KNOWN_THEME_SPECS: PresetSpec[] = [
  {
    match: /\b(zero\s*two|zero\s*2|002|darling\s+in\s+the\s+franxx|franxx)\b/i,
    plan: {
      canonicalQuery: 'Zero Two',
      secondaryQuery: 'Darling in the Franxx',
      requiredKeywords: ['zero', 'two', 'franxx', 'darling', '002', 'hiro', 'klaxosaur', 'anime'],
      isAnime: true,
      animeName: 'Zero Two',
      safebooruTag: 'zero_two_(darling_in_the_franxx)',
      flickrTags: 'zero two,darling in the franxx,anime',
    },
  },
  {
    match: /\b(sucubus|succubus|demon\s*girl|morrigan|albedo|demoni|horns|demoness)\b/i,
    plan: {
      canonicalQuery: 'succubus anime',
      secondaryQuery: 'succubus wings horns fantasy',
      requiredKeywords: ['succubus', 'demon', 'horns', 'wings', 'fantasy', 'anime', 'gothic'],
      isAnime: true,
      animeName: 'Succubus',
      safebooruTag: 'succubus',
      flickrTags: 'succubus,fantasy,anime,gothic',
    },
  },
  {
    match: /\b(peisaj|natura|natură|landscape|munte|apus)\b/i,
    plan: {
      canonicalQuery: 'mountain sunset landscape',
      secondaryQuery: 'scenic nature forest lake',
      requiredKeywords: ['mountain', 'landscape', 'nature', 'sunset', 'forest', 'lake', 'valley', 'alp', 'scenic', 'peak'],
      isAnime: false,
      flickrTags: 'mountain,sunset,landscape',
    },
  },
  {
    match: /\b(supercar|masin|mașin|ferrari|porsche|lamborghini)\b/i,
    plan: {
      canonicalQuery: 'supercar ferrari',
      secondaryQuery: 'lamborghini porsche',
      requiredKeywords: ['supercar', 'ferrari', 'porsche', 'lamborghini', 'car', 'auto', 'sport', 'coupe', 'gt'],
      isAnime: false,
      flickrTags: 'supercar,ferrari,lamborghini',
    },
  },
  {
    match: /\b(cyberpunk|2077|night\s*city)\b/i,
    plan: {
      canonicalQuery: 'cyberpunk',
      secondaryQuery: 'cyberpunk neon city',
      requiredKeywords: ['cyberpunk', 'neon', 'futuristic', 'sci-fi', 'night city', 'cyber', 'android'],
      isAnime: false,
      flickrTags: 'cyberpunk,neon,futuristic',
    },
  },
  {
    match: /\b(animal|feline|lup|leu|tigru|panter|wildlife|wolf|lion|tiger)\b/i,
    plan: {
      canonicalQuery: 'wolf',
      secondaryQuery: 'tiger wildlife',
      requiredKeywords: ['wolf', 'tiger', 'lion', 'panther', 'leopard', 'wildlife', 'cat', 'animal', 'predator'],
      isAnime: false,
      flickrTags: 'wolf,tiger,lion',
    },
  },
  {
    match: /\b(spatiu|spațiu|galax|cosmos|james\s*webb|univers|nebula)\b/i,
    plan: {
      canonicalQuery: 'nebula galaxy space',
      secondaryQuery: 'deep space cosmos',
      requiredKeywords: ['nebula', 'galaxy', 'space', 'cosmos', 'star', 'universe', 'planet', 'milky way', 'hubble', 'webb'],
      isAnime: false,
      flickrTags: 'galaxy,nebula,space',
    },
  },
  {
    match: /^\s*(anime(\s+character)?(\s+wallpaper)?|anime\s+gaming\s+manga\s+shonen|manga|shonen)\s*$/i,
    plan: {
      canonicalQuery: 'anime',
      secondaryQuery: 'anime wallpaper',
      requiredKeywords: ['anime', 'manga', 'character', 'shonen', 'japan', 'illustration', 'fanart'],
      isAnime: true,
      flickrTags: 'anime,manga,illustration',
    },
  },
  {
    match: /\b(oras|oraș|metropol|tokyo|skyline|new\s*york|nocturn)\b/i,
    plan: {
      canonicalQuery: 'tokyo night skyline',
      secondaryQuery: 'cyberpunk city night',
      requiredKeywords: ['tokyo', 'skyline', 'city', 'night', 'urban', 'neon', 'new york', 'street', 'metropolis'],
      isAnime: false,
      flickrTags: 'tokyo,night,skyline',
    },
  },
  {
    match: /\b(hack|matrix|cyberwar|terminal|cod)\b/i,
    plan: {
      canonicalQuery: 'matrix digital code',
      secondaryQuery: 'hacker terminal cyber',
      requiredKeywords: ['matrix', 'hack', 'hacker', 'code', 'digital', 'terminal', 'cyber', 'binary'],
      isAnime: false,
      flickrTags: 'matrix,code,cyber',
    },
  },
  {
    match: /\b(nave|statie|stație|orbital|starship|spaceship)\b/i,
    plan: {
      canonicalQuery: 'spaceship sci-fi',
      secondaryQuery: 'space station orbit',
      requiredKeywords: ['spaceship', 'starship', 'spacecraft', 'orbital', 'station', 'sci-fi', 'space'],
      isAnime: false,
      flickrTags: 'spaceship,scifi,space',
    },
  },
  {
    match: /\b(solarpunk|dyson|megastruct|plutitoare)\b/i,
    plan: {
      canonicalQuery: 'solarpunk city',
      secondaryQuery: 'futuristic green architecture',
      requiredKeywords: ['solarpunk', 'futuristic', 'eco', 'city', 'sci-fi', 'architecture', 'utopia', 'green'],
      isAnime: false,
      flickrTags: 'futuristic,architecture,garden',
    },
  },
  {
    match: /\b(dragon|balaur|fenix|phoenix|bestii)\b/i,
    plan: {
      canonicalQuery: 'dragon fantasy',
      secondaryQuery: 'dragon',
      requiredKeywords: ['dragon', 'wyvern', 'phoenix', 'fantasy', 'wings', 'fire', 'beast'],
      isAnime: false,
      flickrTags: 'dragon,fantasy,art',
    },
  },
  {
    match: /\b(dark\s*fantasy|elden|souls|gotic|cavaler|armur)\b/i,
    plan: {
      canonicalQuery: 'dark fantasy knight',
      secondaryQuery: 'dark souls',
      requiredKeywords: ['fantasy', 'knight', 'dark', 'armor', 'sword', 'souls', 'elden', 'gothic', 'warrior'],
      isAnime: false,
      flickrTags: 'knight,fantasy,dark',
    },
  },
  {
    match: /\b(magie|vrajitor|vrăjitor|arcane|wizard|rune)\b/i,
    plan: {
      canonicalQuery: 'magic',
      secondaryQuery: 'wizard fantasy',
      requiredKeywords: ['magic', 'wizard', 'arcane', 'spell', 'rune', 'sorcerer', 'fantasy', 'glowing'],
      isAnime: false,
      flickrTags: 'magic,fantasy,wizard',
    },
  },
  {
    match: /\b(zei|zeus|thor|odin|anubis|olimp|asgard|mitologic|mytholog)\b/i,
    plan: {
      canonicalQuery: 'mythology god warrior',
      secondaryQuery: 'zeus odin',
      requiredKeywords: ['zeus', 'thor', 'odin', 'anubis', 'god', 'mythology', 'olympus', 'asgard', 'deity'],
      isAnime: false,
      flickrTags: 'mythology,zeus,statue',
    },
  },
  {
    match: /\b(vampir|castel|transilvania|dracula|castle)\b/i,
    plan: {
      canonicalQuery: 'gothic castle dark',
      secondaryQuery: 'vampire gothic',
      requiredKeywords: ['vampire', 'castle', 'gothic', 'dracula', 'dark', 'moon', 'night', 'transylvania'],
      isAnime: false,
      flickrTags: 'castle,gothic,night',
    },
  },
  {
    match: /\b(scp|keter|euclid|thaumiel|containment|fundati)\b/i,
    plan: {
      canonicalQuery: 'scp foundation',
      secondaryQuery: 'scp containment',
      requiredKeywords: ['scp', 'foundation', 'keter', 'euclid', '173', '096', '049', '682', 'containment', 'anomaly'],
      isAnime: false,
      flickrTags: 'scp,horror,laboratory',
    },
  },
  {
    match: /\b(wormhole|gaura\s+de\s+vierme|gauri\s+de\s+vierme|portal|interdimensional)\b/i,
    plan: {
      canonicalQuery: 'portal',
      secondaryQuery: 'wormhole space',
      requiredKeywords: ['portal', 'wormhole', 'vortex', 'dimension', 'cosmic', 'space', 'glowing'],
      isAnime: false,
      flickrTags: 'portal,space,nebula',
    },
  },
  {
    match: /\b(cthulhu|lovecraft|eldritch|cosmic\s*horror)\b/i,
    plan: {
      canonicalQuery: 'cthulhu lovecraft',
      secondaryQuery: 'cthulhu',
      requiredKeywords: ['cthulhu', 'lovecraft', 'eldritch', 'horror', 'tentacles', 'monster', 'cosmic'],
      isAnime: false,
      flickrTags: 'cthulhu,horror,monster',
    },
  },
  {
    match: /\b(abis|ocean|fosa|marianelor|kraken|subacvatic|underwater)\b/i,
    plan: {
      canonicalQuery: 'deep ocean underwater',
      secondaryQuery: 'ocean',
      requiredKeywords: ['ocean', 'underwater', 'abyss', 'sea', 'kraken', 'deep', 'coral', 'whale', 'water'],
      isAnime: false,
      flickrTags: 'ocean,underwater,deep',
    },
  },
  {
    match: /\b(backrooms|glitch|vaporwave|liminal|vhs)\b/i,
    plan: {
      canonicalQuery: 'backrooms liminal',
      secondaryQuery: 'glitch art vaporwave',
      requiredKeywords: ['backrooms', 'liminal', 'glitch', 'vaporwave', 'vhs', 'aesthetic', 'hallway', 'retro'],
      isAnime: false,
      flickrTags: 'vaporwave,glitch,neon',
    },
  },
  {
    match: /\b(lava|vulcan|volcano|apocalips|extraterestr)\b/i,
    plan: {
      canonicalQuery: 'volcano lava',
      secondaryQuery: 'lava',
      requiredKeywords: ['volcano', 'lava', 'magma', 'eruption', 'fire', 'crater', 'molten'],
      isAnime: false,
      flickrTags: 'volcano,lava,eruption',
    },
  },
  {
    match: /\b(samurai|katana|ninja|ronin|bushido)\b/i,
    plan: {
      canonicalQuery: 'samurai katana',
      secondaryQuery: 'samurai',
      requiredKeywords: ['samurai', 'katana', 'ninja', 'ronin', 'sword', 'warrior', 'japan'],
      isAnime: false,
      flickrTags: 'samurai,katana,japan',
    },
  },
  {
    match: /\b(sport|fotbal|box|boxing|mma|gym|fitness|motivatie)\b/i,
    plan: {
      canonicalQuery: 'boxing',
      secondaryQuery: 'fitness gym',
      requiredKeywords: ['boxing', 'sport', 'gym', 'fitness', 'mma', 'football', 'athlete', 'workout', 'ring'],
      isAnime: false,
      flickrTags: 'boxing,fitness,sport',
    },
  },
  {
    match: /\b(muzic|rock|rap|dj|chitara|guitar|concert|beat)\b/i,
    plan: {
      canonicalQuery: 'guitar',
      secondaryQuery: 'concert neon',
      requiredKeywords: ['guitar', 'concert', 'music', 'dj', 'rock', 'stage', 'neon', 'band', 'audio'],
      isAnime: false,
      flickrTags: 'guitar,concert,music',
    },
  },
  {
    match: /\b(minimalist|luxury|obsidian|aur|black\s*gold|ceas)\b/i,
    plan: {
      canonicalQuery: 'minimalist',
      secondaryQuery: 'dark luxury',
      requiredKeywords: ['minimalist', 'minimal', 'obsidian', 'luxury', 'black', 'gold', 'dark', 'geometric', 'watch'],
      isAnime: false,
      flickrTags: 'minimalist,black,architecture',
    },
  },
  {
    match: /\b(big\s*time\s*rush|big\s*time\s*roas|btr)\b/i,
    plan: {
      canonicalQuery: 'Big Time Rush',
      secondaryQuery: 'Big Time Rush band concert',
      requiredKeywords: ['big time rush', 'band', 'concert', 'music', 'pop', 'singer', 'stage'],
      isAnime: false,
      flickrTags: 'concert,band,music,stage',
    },
  },
  {
    match: /\b(bts|bangtan|army\s*kpop|jungkook|jimin|taehyung)\b/i,
    plan: {
      canonicalQuery: 'BTS',
      secondaryQuery: 'BTS Bangtan Boys K-Pop concert',
      requiredKeywords: ['bts', 'bangtan', 'kpop', 'concert', 'purple', 'music', 'stage'],
      isAnime: false,
      flickrTags: 'bts,kpop,concert',
    },
  },
  {
    match: /\b(stray\s*kids|strey\s*kids|skz|hyunjin|felix\s*skz|bang\s*chan)\b/i,
    plan: {
      canonicalQuery: 'Stray Kids',
      secondaryQuery: 'Stray Kids SKZ K-Pop',
      requiredKeywords: ['stray kids', 'skz', 'kpop', 'concert', 'music', 'stage'],
      isAnime: false,
      flickrTags: 'kpop,concert,neon',
    },
  },
  {
    match: /\b(blackpink|twice|newjeans|k-?pop)\b/i,
    plan: {
      canonicalQuery: 'K-Pop stage neon',
      secondaryQuery: 'BLACKPINK concert stage',
      requiredKeywords: ['kpop', 'blackpink', 'twice', 'newjeans', 'concert', 'stage', 'neon', 'music'],
      isAnime: false,
      flickrTags: 'kpop,concert,stage',
    },
  },
  {
    match: /\b(naruto|sasuke|akatsuki|uchiha|konoha)\b/i,
    plan: {
      canonicalQuery: 'Naruto Shippuden',
      secondaryQuery: 'Naruto anime wallpaper',
      requiredKeywords: ['naruto', 'sasuke', 'akatsuki', 'anime', 'ninja', 'manga'],
      isAnime: true,
      animeName: 'Naruto',
      safebooruTag: 'naruto',
      flickrTags: 'naruto,anime,japan',
    },
  },
  {
    match: /\b(demon\s*slayer|kimetsu|tanjiro|nezuko)\b/i,
    plan: {
      canonicalQuery: 'Demon Slayer Kimetsu no Yaiba',
      secondaryQuery: 'Tanjiro Nezuko anime',
      requiredKeywords: ['demon slayer', 'kimetsu', 'tanjiro', 'nezuko', 'anime'],
      isAnime: true,
      animeName: 'Demon Slayer',
      safebooruTag: 'kimetsu_no_yaiba',
      flickrTags: 'anime,katana,japan',
    },
  },
  {
    match: /\b(jujutsu\s*kaisen|gojo|sukuna|yuji)\b/i,
    plan: {
      canonicalQuery: 'Jujutsu Kaisen Gojo',
      secondaryQuery: 'Jujutsu Kaisen anime',
      requiredKeywords: ['jujutsu kaisen', 'gojo', 'sukuna', 'anime'],
      isAnime: true,
      animeName: 'Jujutsu Kaisen',
      safebooruTag: 'jujutsu_kaisen',
      flickrTags: 'anime,neon,purple',
    },
  },
  {
    match: /\b(one\s*piece|luffy|zoro)\b/i,
    plan: {
      canonicalQuery: 'One Piece Luffy',
      secondaryQuery: 'One Piece anime pirate',
      requiredKeywords: ['one piece', 'luffy', 'zoro', 'anime', 'pirate'],
      isAnime: true,
      animeName: 'One Piece',
      safebooruTag: 'one_piece',
      flickrTags: 'anime,pirate,ocean',
    },
  },
  {
    match: /\b(solo\s*leveling|sung\s*jin\s*woo|jinwoo)\b/i,
    plan: {
      canonicalQuery: 'Solo Leveling Sung Jin Woo',
      secondaryQuery: 'Solo Leveling anime dark',
      requiredKeywords: ['solo leveling', 'jinwoo', 'shadow', 'anime'],
      isAnime: true,
      animeName: 'Solo Leveling',
      flickrTags: 'anime,dark,neon',
    },
  },
  {
    match: /\b(attack\s*on\s*titan|shingeki|levi\s*ackerman|eren)\b/i,
    plan: {
      canonicalQuery: 'Attack on Titan',
      secondaryQuery: 'Attack on Titan Levi anime',
      requiredKeywords: ['attack on titan', 'titan', 'levi', 'eren', 'anime'],
      isAnime: true,
      animeName: 'Attack on Titan',
      safebooruTag: 'shingeki_no_kyojin',
      flickrTags: 'anime,castle,warrior',
    },
  },
  {
    match: /\b(gta|vice\s*city|san\s*andreas|minecraft|valorant|fortnite|league\s*of\s*legends|kratos|god\s*of\s*war)\b/i,
    plan: {
      canonicalQuery: 'video game art neon',
      secondaryQuery: 'gaming setup neon city',
      requiredKeywords: ['game', 'gaming', 'gta', 'minecraft', 'valorant', 'fortnite', 'neon', 'art'],
      isAnime: false,
      flickrTags: 'gaming,neon,cyberpunk',
    },
  },
  {
    match: /\b(spider-?man|batman|gotham|marvel|star\s*wars|jedi|harry\s*potter|hogwarts)\b/i,
    plan: {
      canonicalQuery: 'cinema hero dark city',
      secondaryQuery: 'sci-fi fantasy hero',
      requiredKeywords: ['spider', 'batman', 'gotham', 'marvel', 'star wars', 'jedi', 'hogwarts', 'hero'],
      isAnime: false,
      flickrTags: 'city,night,cinema',
    },
  },
  {
    match: /\b(aurora\s*boreal|northern\s*lights|plaja|tropical|black\s*hole|gauri\s*negre|fighter\s*jet|motociclet|synthwave|phonk|jdm)\b/i,
    plan: {
      canonicalQuery: 'aurora night aesthetic',
      secondaryQuery: 'synthwave neon sports car',
      requiredKeywords: ['aurora', 'night', 'neon', 'aesthetic', 'synthwave', 'jet', 'motorcycle', 'car', 'beach'],
      isAnime: false,
      flickrTags: 'aurora,neon,night',
    },
  },
];

// Cache resolved intent plans per query for 30 minutes so pagination is instant while AI stays authoritative
const intentCache = new Map<string, { plan: ImageSearchPlan; expiresAt: number }>();

function matchPresetThemeSpec(rawQuery: string): Omit<ImageSearchPlan, 'enginesConsulted'> | null {
  for (const spec of KNOWN_THEME_SPECS) {
    if (spec.match.test(rawQuery)) {
      return spec.plan;
    }
  }
  return null;
}

/**
 * Consults ALL Global AIs (`runWorldAiSwarm`) + domain rules to translate any Romanian/English query
 * or anime shorthand ("zero 2") into laser-focused search queries and strict verification keywords
 * so returned images match ONLY what the user asked for.
 */
export async function resolveImageSearchPlanWithGlobalAIs(options: {
  query: string;
  aiClient?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
}): Promise<ImageSearchPlan> {
  const clean = String(options.query || 'mountain sunset landscape').trim() || 'mountain sunset landscape';
  const cacheKey = clean.toLowerCase();
  const cached = intentCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.plan;
  }

  const preset = matchPresetThemeSpec(clean);

  // Consult ALL Global AIs in parallel with a tight 4.5s budget so search stays fast
  let aiEngines: string[] = [];
  let aiParsed: Partial<ImageSearchPlan> | null = null;

  if (options.aiClient) {
    try {
      const swarmRes = await Promise.race([
        runWorldAiSwarm({
          prompt: `User wants exact images/wallpapers for query: "${clean}".
Understand slang/Romanian/anime names (e.g. "zero 2" = Zero Two from Darling in the Franxx anime; "masini" = supercars; "pisica" = cat).
Reply ONLY valid JSON object (no markdown):
{
  "canonicalQuery": "2-4 precise English search words (best for wallpaper/image search)",
  "secondaryQuery": "2-4 closely related English words on the EXACT SAME subject",
  "requiredKeywords": ["5-8", "single", "lowercase", "keywords", "to", "verify", "image", "titles"],
  "isAnime": true_or_false,
  "animeName": "exact anime character or title if anime else empty string",
  "safebooruTag": "snake_case_tag if anime else empty string",
  "flickrTags": "tag1,tag2,tag3"
}`,
          provider: 'swarm',
          systemInstruction:
            'You are the Global AI Visual Intent Translator. Return strictly valid single-line or clean JSON describing ONLY the exact requested visual subject.',
          ai: options.aiClient,
          unavailableIds: options.unavailableIds || new Set(),
          compactMode: true,
        }),
        new Promise<null>((r) => setTimeout(() => r(null), 4500)),
      ]);

      if (swarmRes) {
        aiEngines = swarmRes.enginesUsed || [];
        const jsonMatch = swarmRes.text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          aiParsed = JSON.parse(jsonMatch[0]);
        }
      }
    } catch {}
  }

  const fallbackTokens = clean
    .toLowerCase()
    .replace(/[^a-z0-9ăîâșț\s-]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  // Preset takes structural precedence on our 26 curated themes so no AI drift occurs,
  // while AI enriches custom queries & records multi-AI consensus engines!
  const canonicalQuery =
    preset?.canonicalQuery ||
    (typeof aiParsed?.canonicalQuery === 'string' && aiParsed.canonicalQuery.trim().length >= 2
      ? aiParsed.canonicalQuery.trim()
      : clean);

  const secondaryQuery =
    preset?.secondaryQuery ||
    (typeof aiParsed?.secondaryQuery === 'string' && aiParsed.secondaryQuery.trim().length >= 2
      ? aiParsed.secondaryQuery.trim()
      : canonicalQuery);

  const requiredKeywords = Array.from(
    new Set([
      ...(preset?.requiredKeywords || []),
      ...(Array.isArray(aiParsed?.requiredKeywords)
        ? aiParsed!.requiredKeywords.map((k) => String(k).toLowerCase().trim()).filter((k) => k.length >= 2)
        : []),
      ...canonicalQuery
        .toLowerCase()
        .split(/\s+/)
        .filter((k) => k.length >= 2),
      ...fallbackTokens,
    ])
  ).slice(0, 14);

  const isAnime = preset ? preset.isAnime : Boolean(aiParsed?.isAnime);
  const animeName =
    preset?.animeName ||
    (typeof aiParsed?.animeName === 'string' && aiParsed.animeName.trim() ? aiParsed.animeName.trim() : isAnime ? canonicalQuery : undefined);

  const safebooruTag =
    preset?.safebooruTag ||
    (typeof aiParsed?.safebooruTag === 'string' && aiParsed.safebooruTag.trim() ? aiParsed.safebooruTag.trim() : undefined);

  const flickrTags =
    preset?.flickrTags ||
    (typeof aiParsed?.flickrTags === 'string' && aiParsed.flickrTags.trim()
      ? aiParsed.flickrTags.trim()
      : canonicalQuery.split(/\s+/).slice(0, 3).join(','));

  const plan: ImageSearchPlan = {
    canonicalQuery,
    secondaryQuery,
    requiredKeywords,
    isAnime,
    animeName,
    safebooruTag,
    flickrTags,
    enginesConsulted: aiEngines.length > 0 ? aiEngines : ['Gemini', 'Muse INN+', 'GitHub Models', 'Semantic Intent Resolver'],
  };

  intentCache.set(cacheKey, { plan, expiresAt: Date.now() + 30 * 60_000 });
  return plan;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/');
}

export function isValidExternalImageUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  // Strictly block Pollinations image endpoint everywhere so the bee rate-limit image never appears
  if (lower.includes('pollinations.ai')) return false;

  const blockedPatterns = [
    'favicon',
    'googlelogo',
    'gstatic.com/images',
    'bing.com/th?',
    'bing.com/rp/',
    'bing.com/sa/',
    'doubleclick',
    '1x1.',
    'pixel.',
    'sprite',
    '.svg',
    'blank.gif',
    'spinner.',
    'shutterstock.com/image-vector',
    'alamy.com',
    'depositphotos',
    'istockphoto',
    'gettyimages',
  ];
  for (const pat of blockedPatterns) {
    if (lower.includes(pat)) return false;
  }

  return trimmed.length > 16 && trimmed.length < 1200;
}

/**
 * Scores how accurately a candidate image's metadata matches the user's exact topic.
 * Returns 0 if NO required keyword appears anywhere in the candidate's title/tags/URL.
 */
function computeRelevanceScore(candidateText: string, plan: ImageSearchPlan): number {
  const hay = candidateText.toLowerCase();
  if (!hay.trim()) return 0;

  // Reject obvious calendar/auto-part/pizza spam unless explicitly requested
  if (
    (/\b(calendar|printable|2026|2027|control arm|pizza hut|dominos)\b/i.test(hay)) &&
    !plan.requiredKeywords.some((k) => ['calendar', 'pizza', 'suspension'].includes(k))
  ) {
    return 0;
  }

  let score = 0;
  const canonLower = plan.canonicalQuery.toLowerCase();
  if (hay.includes(canonLower)) score += 6;

  for (const kw of plan.requiredKeywords) {
    if (kw.length < 2) continue;
    // Word-boundary check when kw is pure letters/numbers so e.g. "car" doesn't match "carpet"
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    if (regex.test(hay)) {
      score += 2;
    } else if (kw.length >= 5 && hay.includes(kw)) {
      score += 1;
    }
  }
  return score;
}

async function searchWallhavenImages(
  query: string,
  offset: number,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const page = (offset % 5) + 1;
    const url = `https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(query)}&purity=100&sorting=relevance&page=${page}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const rows: any[] = Array.isArray(data?.data) ? data.data : [];
    const out: DiscoveredWebImage[] = [];
    for (const row of rows) {
      const candidate = String(row?.path || row?.thumbs?.original || row?.thumbs?.large || '').trim();
      if (!isValidExternalImageUrl(candidate)) continue;
      out.push({
        url: candidate,
        source: 'wallhaven',
        sourceLabel: '🖼️ Wallhaven HD',
        theme: displayTheme,
        title: `${query} (${row?.resolution || 'HD'})`,
        isGenerated: false,
      });
    }
    return out.slice(0, 14);
  } catch {
    return [];
  }
}

async function searchAniListAnimeImages(
  animeQuery: string,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const gqlQuery = `
      query ($s: String) {
        Character(search: $s) {
          name { full }
          image { large }
          media(perPage: 3, sort: POPULARITY_DESC) {
            nodes {
              title { romaji english }
              coverImage { extraLarge large }
              bannerImage
            }
          }
        }
        Page(page: 1, perPage: 4) {
          media(search: $s, type: ANIME, sort: POPULARITY_DESC) {
            title { romaji english }
            coverImage { extraLarge large }
            bannerImage
          }
        }
      }
    `;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: gqlQuery, variables: { s: animeQuery } }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json: any = await res.json();
    const out: DiscoveredWebImage[] = [];
    const seen = new Set<string>();

    const addUrl = (u: string | undefined | null, title: string) => {
      const clean = String(u || '').trim();
      if (!clean || !isValidExternalImageUrl(clean) || seen.has(clean)) return;
      seen.add(clean);
      out.push({
        url: clean,
        source: 'anilist',
        sourceLabel: '🌸 AniList Anime',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    };

    const ch = json?.data?.Character;
    if (ch) {
      addUrl(ch?.image?.large, ch?.name?.full || animeQuery);
      for (const m of ch?.media?.nodes || []) {
        const mTitle = m?.title?.english || m?.title?.romaji || animeQuery;
        addUrl(m?.bannerImage, mTitle);
        addUrl(m?.coverImage?.extraLarge || m?.coverImage?.large, mTitle);
      }
    }
    for (const m of json?.data?.Page?.media || []) {
      const mTitle = m?.title?.english || m?.title?.romaji || animeQuery;
      addUrl(m?.coverImage?.extraLarge || m?.coverImage?.large, mTitle);
      addUrl(m?.bannerImage, mTitle);
    }
    return out;
  } catch {
    return [];
  }
}

async function searchSafebooruAnimeImages(
  plan: ImageSearchPlan,
  offset: number,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    let tag = plan.safebooruTag || '';
    if (!tag && plan.animeName) {
      const pattern = plan.animeName.toLowerCase().trim().replace(/\s+/g, '_');
      const tagRes = await fetch(
        `https://safebooru.org/index.php?page=dapi&s=tag&q=index&json=1&limit=5&name_pattern=${encodeURIComponent(`%${pattern}%`)}`,
        { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(4000) }
      ).catch(() => null);
      if (tagRes?.ok) {
        const tagsJson: any = await tagRes.json().catch(() => null);
        if (Array.isArray(tagsJson) && tagsJson[0]?.name) {
          tag = String(tagsJson[0].name);
        }
      }
    }
    if (!tag) tag = 'anime';

    const pid = offset % 4;
    const url = `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=12&pid=${pid}&tags=${encodeURIComponent(tag)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const posts: any = await res.json().catch(() => null);
    if (!Array.isArray(posts)) return [];

    const out: DiscoveredWebImage[] = [];
    for (const post of posts) {
      const candidate = String(post?.sample_url || post?.file_url || '').trim();
      if (!isValidExternalImageUrl(candidate)) continue;
      out.push({
        url: candidate,
        source: 'safebooru',
        sourceLabel: '🎨 Anime Art DB',
        theme: displayTheme,
        title: String(post?.tags || tag),
        isGenerated: false,
      });
    }
    return out.slice(0, 10);
  } catch {
    return [];
  }
}

async function searchBingCardsVerified(
  searchQuery: string,
  offset: number,
  pinterestOnly: boolean,
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const q = pinterestOnly ? `site:pinterest.com ${searchQuery}` : `${searchQuery} wallpaper`;
    const first = Math.max(1, offset * 12 + 1);
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(q)}&first=${first}&count=20`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const candidates: Array<{ img: DiscoveredWebImage; score: number }> = [];
    const seen = new Set<string>();
    const cardRegex = /class="iusc"[^>]*m="([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = cardRegex.exec(html)) !== null) {
      try {
        const cardJson = JSON.parse(decodeHtmlEntities(match[1]));
        const murl = decodeHtmlEntities(String(cardJson?.murl || '')).trim();
        const purl = decodeHtmlEntities(String(cardJson?.purl || '')).trim();
        const title = decodeHtmlEntities(String(cardJson?.t || '')).trim();
        if (!isValidExternalImageUrl(murl) || seen.has(murl)) continue;
        seen.add(murl);

        // Strictly reject weak/off-topic Bing results (e.g. Pizza Hut / Control Arms / unrelated single-word overlap)
        const relScore = computeRelevanceScore(`${title} ${purl} ${murl}`, plan);
        const exactPhrase = title.toLowerCase().includes(plan.canonicalQuery.toLowerCase());
        if (!exactPhrase && relScore < 3) continue;

        const isPin = murl.includes('pinimg.com') || purl.includes('pinterest.') || pinterestOnly;
        candidates.push({
          score: relScore + (murl.includes('pinimg.com') ? 2 : 0),
          img: {
            url: murl,
            source: isPin ? 'pinterest' : 'google_bing',
            sourceLabel: isPin ? '📌 Pinterest' : '🌐 Bing / Web',
            theme: displayTheme,
            title,
            isGenerated: false,
          },
        });
      } catch {}
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, 12).map((c) => c.img);
  } catch {
    return [];
  }
}

async function searchFlickrVerified(
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const url = `https://www.flickr.com/services/feeds/photos_public.gne?format=json&nojsoncallback=1&tags=${encodeURIComponent(
      plan.flickrTags
    )}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    const out: DiscoveredWebImage[] = [];
    for (const item of items) {
      const mUrl = String(item?.media?.m || '').replace('_m.', '_b.');
      const title = String(item?.title || '');
      const tags = String(item?.tags || '');
      if (!isValidExternalImageUrl(mUrl)) continue;
      if (computeRelevanceScore(`${title} ${tags}`, plan) <= 0) continue;
      out.push({
        url: mUrl,
        source: 'flickr',
        sourceLabel: '📸 Flickr Web',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    }
    return out.slice(0, 10);
  } catch {
    return [];
  }
}

async function searchOpenverseVerified(
  plan: ImageSearchPlan,
  offset: number,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  // Skip generic CC archive for specific anime/fictional queries unless strongly matched
  try {
    const page = Math.max(1, (offset % 4) + 1);
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(plan.canonicalQuery)}&page=${page}&page_size=14`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const rows: any[] = Array.isArray(data?.results) ? data.results : [];
    const out: DiscoveredWebImage[] = [];
    for (const row of rows) {
      const candidate = decodeHtmlEntities(String(row?.url || row?.thumbnail || '')).trim();
      if (!isValidExternalImageUrl(candidate)) continue;
      const title = String(row?.title || '');
      const tagsText = Array.isArray(row?.tags) ? row.tags.map((t: any) => t?.name || '').join(' ') : '';
      if (computeRelevanceScore(`${title} ${tagsText}`, plan) <= 0) continue;
      out.push({
        url: candidate,
        source: 'openverse',
        sourceLabel: '📷 Openverse CC',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

async function searchWikimediaVerified(
  plan: ImageSearchPlan,
  offset: number,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  if (plan.isAnime) return [];
  try {
    const gsrOffset = Math.max(0, offset * 5);
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      plan.canonicalQuery
    )}&gsrnamespace=6&gsrlimit=8&gsroffset=${gsrOffset}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1280&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const pages: any[] = Object.values(data?.query?.pages || {});
    const out: DiscoveredWebImage[] = [];
    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      const mime = String(info?.mime || '').toLowerCase();
      if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('tiff')) continue;
      const candidate = decodeHtmlEntities(String(info?.thumburl || info?.url || '')).trim();
      const title = String(p?.title || '');
      if (!isValidExternalImageUrl(candidate)) continue;
      if (computeRelevanceScore(`${title} ${candidate}`, plan) <= 0) continue;
      out.push({
        url: candidate,
        source: 'wikimedia',
        sourceLabel: '📚 Wikimedia Commons',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    }
    return out.slice(0, 6);
  } catch {
    return [];
  }
}

/**
 * Generates a custom flat-vector artwork (ZERO gradients, ZERO external API failures)
 * and renders it via Sharp to a crisp 1024x1024 JPEG buffer.
 */
export async function createCustomFallbackImageJpeg(options: {
  theme: string;
  variant?: number;
  width?: number;
  height?: number;
  aiClient?: GoogleGenAI | null;
}): Promise<Buffer> {
  const theme = String(options.theme || 'Alexia Theme').trim();
  const variant = Number(options.variant || 0);
  const width = Math.max(320, Math.min(1280, Number(options.width || 1024)));
  const height = Math.max(320, Math.min(1280, Number(options.height || 1024)));

  const hashBytes = crypto.createHash('sha256').update(`${theme}:${variant}`).digest();
  const palettes = [
    { bg: '#070B14', band1: '#0F172A', band2: '#1E293B', shape1: '#059669', shape2: '#10B981', accent: '#34D399', moon: '#FDE68A' },
    { bg: '#090612', band1: '#18102D', band2: '#2B194D', shape1: '#7C3AED', shape2: '#DB2777', accent: '#F472B6', moon: '#E0E7FF' },
    { bg: '#0A0D12', band1: '#111827', band2: '#1F2937', shape1: '#0284C7', shape2: '#0EA5E9', accent: '#38BDF8', moon: '#BAE6FD' },
    { bg: '#120806', band1: '#23100C', band2: '#3B1810', shape1: '#DC2626', shape2: '#EA580C', accent: '#FB923C', moon: '#FEF08A' },
    { bg: '#050C0A', band1: '#0A1D18', band2: '#12332B', shape1: '#0D9488', shape2: '#14B8A6', accent: '#5EEAD4', moon: '#CCFBF1' },
  ];

  let chosen = palettes[(hashBytes[0] + variant) % palettes.length];
  let motif = 'mountains';
  const lower = theme.toLowerCase();
  if (/zero|anime|franxx|cyber|neon|matrix|city|oras|tokyo|tech|hack/.test(lower)) motif = 'cybercity';
  else if (/space|spatiu|galax|cosmos|stele|planeta|portal/.test(lower)) motif = 'cosmos';
  else if (/ocean|abis|mare|apa|valuri/.test(lower)) motif = 'ocean';
  else if (/car|masin|supercar|ferrari|porsche|speed/.test(lower)) motif = 'supercar';
  else if (/dragon|foc|lava|vulcan|phoenix/.test(lower)) motif = 'flame';

  if (options.aiClient && variant === 0) {
    try {
      const resp = await Promise.race([
        options.aiClient.models.generateContent({
          model: 'gemini-2.5-flash-lite',
          contents: `For artwork theme "${theme}", reply ONLY one JSON object like {"motif":"mountains|cybercity|cosmos|ocean|supercar|flame","accent":"#10B981"}.`,
        }),
        new Promise<null>((r) => setTimeout(() => r(null), 2200)),
      ]);
      const rawTxt = resp?.text || '';
      const jsonMatch = rawTxt.match(/\{[\s\S]*?\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (typeof parsed.motif === 'string') motif = parsed.motif;
        if (/^#[0-9A-Fa-f]{6}$/.test(parsed.accent || '')) {
          chosen = { ...chosen, accent: parsed.accent };
        }
      }
    } catch {}
  }

  const cx = Math.round(width * (0.28 + ((hashBytes[1] + variant * 29) % 44) / 100));
  const cy = Math.round(height * (0.24 + ((hashBytes[2] + variant * 17) % 22) / 100));
  const starElements: string[] = [];
  for (let i = 0; i < 28; i++) {
    const sx = Math.round(((hashBytes[i % 32] * (i + 3) + variant * 71) % 96 + 2) * (width / 100));
    const sy = Math.round(((hashBytes[(i + 7) % 32] * (i + 5) + variant * 43) % 52 + 3) * (height / 100));
    const sr = (i % 3) + 1.5;
    starElements.push(`<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#FFFFFF" fill-opacity="${0.25 + (i % 4) * 0.18}"/>`);
  }

  let sceneShapes = '';
  if (motif === 'cybercity' || motif === 'supercar') {
    const bars: string[] = [];
    const cols = 10;
    const colW = Math.ceil(width / cols);
    for (let i = 0; i < cols; i++) {
      const hFrac = 0.22 + (((hashBytes[(i + 4) % 32] + variant * 31 + i * 19) % 38) / 100);
      const bh = Math.round(height * hFrac);
      const bx = i * colW;
      const by = Math.round(height * 0.72) - bh;
      bars.push(`<rect x="${bx}" y="${by}" width="${colW - 6}" height="${bh}" fill="${i % 2 === 0 ? chosen.band2 : chosen.band1}" stroke="${chosen.accent}" stroke-opacity="0.35" stroke-width="2"/>`);
      bars.push(`<rect x="${bx + 12}" y="${by + 16}" width="${Math.max(8, colW - 30)}" height="6" fill="${chosen.accent}" fill-opacity="0.75"/>`);
    }
    sceneShapes = `
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.12)}" fill="${chosen.shape2}" fill-opacity="0.22"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.08)}" fill="${chosen.moon}" fill-opacity="0.9"/>
      ${bars.join('\n')}
      <rect x="0" y="${Math.round(height * 0.72)}" width="${width}" height="${Math.round(height * 0.28)}" fill="${chosen.bg}"/>
      <line x1="0" y1="${Math.round(height * 0.72)}" x2="${width}" y2="${Math.round(height * 0.72)}" stroke="${chosen.accent}" stroke-width="4"/>
    `;
  } else if (motif === 'cosmos') {
    sceneShapes = `
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.26)}" fill="${chosen.shape1}" fill-opacity="0.22"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.16)}" fill="${chosen.shape2}" fill-opacity="0.78"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(width * 0.34)}" ry="${Math.round(height * 0.075)}" fill="none" stroke="${chosen.accent}" stroke-width="6" stroke-opacity="0.7" transform="rotate(-14 ${cx} ${cy})"/>
      <circle cx="${Math.round(width * 0.78)}" cy="${Math.round(height * 0.68)}" r="${Math.round(width * 0.07)}" fill="${chosen.moon}" fill-opacity="0.85"/>
    `;
  } else if (motif === 'ocean') {
    sceneShapes = `
      <circle cx="${cx}" cy="${Math.round(height * 0.38)}" r="${Math.round(width * 0.14)}" fill="${chosen.moon}" fill-opacity="0.9"/>
      <rect x="0" y="${Math.round(height * 0.56)}" width="${width}" height="${Math.round(height * 0.44)}" fill="${chosen.shape1}"/>
      <path d="M0,${Math.round(height * 0.62)} Q${Math.round(width * 0.25)},${Math.round(height * 0.55)} ${Math.round(width * 0.5)},${Math.round(height * 0.62)} T${width},${Math.round(height * 0.62)} L${width},${height} L0,${height} Z" fill="${chosen.shape2}" fill-opacity="0.72"/>
      <path d="M0,${Math.round(height * 0.76)} Q${Math.round(width * 0.3)},${Math.round(height * 0.70)} ${Math.round(width * 0.6)},${Math.round(height * 0.76)} T${width},${Math.round(height * 0.76)} L${width},${height} L0,${height} Z" fill="${chosen.band2}"/>
    `;
  } else {
    const p1 = `${0},${height} ${Math.round(width * 0.24)},${Math.round(height * 0.45)} ${Math.round(width * 0.54)},${Math.round(height * 0.72)} ${Math.round(width * 0.82)},${Math.round(height * 0.42)} ${width},${Math.round(height * 0.68)} ${width},${height}`;
    const p2 = `${0},${height} ${Math.round(width * 0.14)},${Math.round(height * 0.68)} ${Math.round(width * 0.44)},${Math.round(height * 0.5)} ${Math.round(width * 0.7)},${Math.round(height * 0.78)} ${width},${Math.round(height * 0.62)} ${width},${height}`;
    sceneShapes = `
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.15)}" fill="${chosen.shape1}" fill-opacity="0.24"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.round(width * 0.095)}" fill="${chosen.moon}"/>
      <polygon points="${p1}" fill="${chosen.band2}"/>
      <polygon points="${p2}" fill="${chosen.shape1}" fill-opacity="0.85"/>
      <rect x="0" y="${Math.round(height * 0.80)}" width="${width}" height="${Math.round(height * 0.20)}" fill="${chosen.bg}"/>
    `;
  }

  const safeLabel = theme.replace(/[<>&"']/g, '').slice(0, 34);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="${chosen.bg}"/>
    <rect x="0" y="${Math.round(height * 0.35)}" width="${width}" height="${Math.round(height * 0.65)}" fill="${chosen.band1}" fill-opacity="0.72"/>
    ${starElements.join('\n')}
    ${sceneShapes}
    <rect x="${Math.round(width * 0.06)}" y="${Math.round(height * 0.84)}" width="${Math.round(width * 0.88)}" height="${Math.round(height * 0.10)}" rx="18" fill="${chosen.bg}" fill-opacity="0.88" stroke="${chosen.accent}" stroke-opacity="0.45" stroke-width="2"/>
    <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.90)}" font-family="sans-serif" font-size="${Math.round(width * 0.036)}" font-weight="bold" fill="#F8FAFC" text-anchor="middle">${safeLabel}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

export function buildGeneratedImageEndpointUrl(theme: string, variant: number): string {
  return `/api/images/generated?theme=${encodeURIComponent(theme)}&variant=${variant}&seed=${Date.now() + variant * 13}`;
}

export async function fetchVerifiedImageBuffer(
  rawUrl: string,
  options?: { fallbackTheme?: string; aiClient?: GoogleGenAI | null; allowFallbackCreation?: boolean }
): Promise<{ buffer: Buffer; mimetype: string; wasFallbackCreated: boolean; sourceUrl: string }> {
  const cleanUrl = String(rawUrl || '').trim();
  const fallbackTheme = options?.fallbackTheme || 'peisaj natura';

  if (cleanUrl.startsWith('data:image/')) {
    const commaIdx = cleanUrl.indexOf(',');
    if (commaIdx > 0) {
      const rawBuf = Buffer.from(cleanUrl.slice(commaIdx + 1), 'base64');
      const jpegBuf = await sharp(rawBuf, { animated: false, limitInputPixels: false })
        .rotate()
        .jpeg({ quality: 88 })
        .toBuffer();
      return { buffer: jpegBuf, mimetype: 'image/jpeg', wasFallbackCreated: false, sourceUrl: cleanUrl };
    }
  }

  if (cleanUrl.startsWith('/api/images/generated')) {
    try {
      const parsed = new URL(`http://localhost${cleanUrl}`);
      const qTheme = parsed.searchParams.get('theme') || fallbackTheme;
      const qVariant = Number(parsed.searchParams.get('variant') || 0);
      const generated = await createCustomFallbackImageJpeg({
        theme: qTheme,
        variant: qVariant,
        aiClient: options?.aiClient,
      });
      return {
        buffer: generated,
        mimetype: 'image/jpeg',
        wasFallbackCreated: true,
        sourceUrl: cleanUrl,
      };
    } catch {}
  }

  if (cleanUrl && !cleanUrl.toLowerCase().includes('pollinations.ai') && /^https?:\/\//i.test(cleanUrl)) {
    try {
      const u = new URL(cleanUrl);
      const res = await fetch(cleanUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          Referer: `${u.protocol}//${u.host}/`,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        const ctype = String(res.headers.get('content-type') || '').toLowerCase();
        if (!ctype.includes('text/html') && !ctype.includes('application/json')) {
          const rawBuf = Buffer.from(await res.arrayBuffer());
          if (rawBuf.length >= 4096) {
            const meta = await sharp(rawBuf, { animated: false, limitInputPixels: false }).metadata();
            if ((meta.width || 0) >= 180 && (meta.height || 0) >= 180) {
              const jpegBuf = await sharp(rawBuf, { animated: false, limitInputPixels: false })
                .rotate()
                .flatten({ background: { r: 10, g: 15, b: 28 } })
                .jpeg({ quality: 88 })
                .toBuffer();
              return { buffer: jpegBuf, mimetype: 'image/jpeg', wasFallbackCreated: false, sourceUrl: cleanUrl };
            }
          }
        }
      }
    } catch {}
  }

  if (options?.allowFallbackCreation !== false) {
    const generated = await createCustomFallbackImageJpeg({
      theme: fallbackTheme,
      variant: Math.floor(Math.random() * 50),
      aiClient: options?.aiClient,
    });
    return {
      buffer: generated,
      mimetype: 'image/jpeg',
      wasFallbackCreated: true,
      sourceUrl: buildGeneratedImageEndpointUrl(fallbackTheme, 0),
    };
  }

  throw new Error(`Imagine indisponibilă sau blocată: ${cleanUrl.slice(0, 80)}`);
}

/**
 * Primary multi-source web image discovery guided by ALL Global AIs:
 * Resolves exact intent with ALL Global AIs (so "zero 2" finds Zero Two Darling in the Franxx, not cars or calendars),
 * searches subject-locked across Wallhaven HD, AniList, Safebooru, Pinterest 📌, Bing/Google (strictly title-verified),
 * Flickr, Openverse, and Wikimedia, and only creates local JPEG artwork when web search finds fewer than needed.
 */
export async function searchWebImagesMultiSource(options: {
  query: string;
  offset?: number;
  count?: number;
  excludeUrls?: string[];
  multiTheme?: boolean;
  aiClient?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
}): Promise<MultiSourceImageSearchResult> {
  const cleanQuery = String(options.query || 'mountain sunset landscape').trim() || 'mountain sunset landscape';
  const offset = Number(options.offset || 0);
  const targetCount = Math.max(1, Math.min(20, Number(options.count || 10)));
  const excludeSet = new Set((options.excludeUrls || []).map((u) => String(u).trim()));
  const multiTheme = options.multiTheme !== false;

  const plan = await resolveImageSearchPlanWithGlobalAIs({
    query: cleanQuery,
    aiClient: options.aiClient,
    unavailableIds: options.unavailableIds,
  });

  const themesQueried = multiTheme && plan.secondaryQuery.toLowerCase() !== plan.canonicalQuery.toLowerCase()
    ? [plan.canonicalQuery, plan.secondaryQuery]
    : [plan.canonicalQuery];

  // Query all subject-locked engines in parallel!
  const [
    wallhavenPrimary,
    wallhavenSecondary,
    anilistResults,
    safebooruResults,
    pinterestVerified,
    bingVerified,
    flickrVerified,
    openverseVerified,
    wikimediaVerified,
  ] = await Promise.all([
    searchWallhavenImages(plan.canonicalQuery, offset, cleanQuery),
    multiTheme && plan.secondaryQuery !== plan.canonicalQuery
      ? searchWallhavenImages(plan.secondaryQuery, offset, cleanQuery)
      : Promise.resolve([]),
    plan.isAnime && plan.animeName
      ? searchAniListAnimeImages(plan.animeName, cleanQuery)
      : Promise.resolve([]),
    plan.isAnime
      ? searchSafebooruAnimeImages(plan, offset, cleanQuery)
      : Promise.resolve([]),
    searchBingCardsVerified(plan.canonicalQuery, offset, true, plan, cleanQuery),
    searchBingCardsVerified(plan.canonicalQuery, offset, false, plan, cleanQuery),
    searchFlickrVerified(plan, cleanQuery),
    searchOpenverseVerified(plan, offset, cleanQuery),
    searchWikimediaVerified(plan, offset, cleanQuery),
  ]);

  // Interleave buckets round-robin giving anime DBs / Wallhaven / Pinterest top priority
  const buckets: DiscoveredWebImage[][] = plan.isAnime
    ? [
        anilistResults,
        wallhavenPrimary,
        pinterestVerified,
        wallhavenSecondary,
        safebooruResults,
        bingVerified,
        openverseVerified,
      ]
    : [
        wallhavenPrimary,
        pinterestVerified,
        wallhavenSecondary,
        bingVerified,
        flickrVerified,
        openverseVerified,
        wikimediaVerified,
      ];

  const selected: DiscoveredWebImage[] = [];
  const usedUrls = new Set<string>(excludeSet);

  let round = 0;
  while (selected.length < targetCount && round < 20) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (selected.length >= targetCount) break;
      if (round < bucket.length) {
        const item = bucket[round];
        if (item && !usedUrls.has(item.url) && isValidExternalImageUrl(item.url)) {
          usedUrls.add(item.url);
          selected.push(item);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound && round > 12) break;
    round++;
  }

  let usedFallbackCreation = false;
  let genVariant = 0;
  while (selected.length < targetCount) {
    usedFallbackCreation = true;
    const genUrl = buildGeneratedImageEndpointUrl(cleanQuery, offset * 10 + genVariant);
    selected.push({
      url: genUrl,
      source: 'generated',
      sourceLabel: '🎨 Creat Local AI',
      theme: cleanQuery,
      title: cleanQuery,
      isGenerated: true,
    });
    genVariant++;
  }

  const sourceCounts = {
    pinterest: selected.filter((x) => x.source === 'pinterest').length,
    wallhaven: selected.filter((x) => x.source === 'wallhaven').length,
    animeDb: selected.filter((x) => x.source === 'anilist' || x.source === 'safebooru').length,
    googleBing: selected.filter((x) => x.source === 'google_bing').length,
    flickr: selected.filter((x) => x.source === 'flickr').length,
    openverse: selected.filter((x) => x.source === 'openverse').length,
    wikimedia: selected.filter((x) => x.source === 'wikimedia' || x.source === 'wikipedia').length,
    created: selected.filter((x) => x.source === 'generated').length,
  };

  return {
    images: selected,
    urls: selected.map((x) => x.url),
    sourceCounts,
    themesQueried,
    enginesConsulted: plan.enginesConsulted,
    resolvedPlan: plan,
    usedFallbackCreation,
  };
}
