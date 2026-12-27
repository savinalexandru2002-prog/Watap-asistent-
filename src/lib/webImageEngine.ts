import crypto from 'crypto';
import sharp from 'sharp';
import type { GoogleGenAI } from '@google/genai';
import { runWorldAiSwarm } from './worldAiOrchestrator.ts';
import { isKeyAvailable, recordKeyUsage, recordKeyCooldown, estimateTokensFromStrings } from './keyQuotaManager.ts';
import { validateSafePublicUrl } from './linkInspector.ts';

export const MAX_IMAGE_PROXY_BYTES = 10 * 1024 * 1024; // 10MB hard cap

export type WebImageSourceId =
  | 'pinterest'
  | 'wallhaven'
  | 'anilist'
  | 'jikan'
  | 'safebooru'
  | 'google_bing'
  | 'duckduckgo'
  | 'reddit'
  | 'itunes'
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
  wikipediaTitles?: string[];
  enginesConsulted: string[];
  matchedPresetId?: string;
}

export interface MultiSourceImageSearchResult {
  images: DiscoveredWebImage[];
  urls: string[];
  sourceCounts: {
    pinterest: number;
    wallhaven: number;
    animeDb: number;
    googleBing: number;
    duckduckgo: number;
    reddit: number;
    itunes: number;
    flickr: number;
    openverse: number;
    wikimedia: number;
    wikipedia: number;
    created: number;
  };
  themesQueried: string[];
  enginesConsulted: string[];
  resolvedPlan: ImageSearchPlan;
  usedFallbackCreation: boolean;
  aiRepaired: boolean;
  repairNotes?: string;
  verifiedHttpCount: number;
  droppedBrokenCount: number;
}

export interface ThemeAuditItem {
  id: string;
  label: string;
  query: string;
  resolvedSubject: string;
  themesQueried: string[];
  verifiedWebCount: number;
  createdFallbackCount: number;
  droppedBrokenCount: number;
  aiRepaired: boolean;
  repairNotes?: string;
  enginesConsulted: string[];
  sampleUrls: string[];
  status: 'passed' | 'repaired' | 'partial' | 'failed';
  durationMs: number;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIKI_UA = 'AlexiaAssistantBot/1.0 (https://github.com/savinalexandru2002-prog/Watap-asistent-) node-fetch';

interface PresetSpec {
  id: string;
  match: RegExp;
  plan: Omit<ImageSearchPlan, 'enginesConsulted' | 'matchedPresetId'>;
}

/**
 * Ordered STRICTLY from most specific (bands, exact anime characters, specific games/heroes/places)
 * to most generic (music instruments, cities, generic animals, generic anime) so e.g.
 * "BTS Bangtan Boys K-Pop concert" NEVER gets hijacked by generic "guitar concert"!
 */
const KNOWN_THEME_SPECS: PresetSpec[] = [
  // ==================== 1. SPECIFIC BANDS & K-POP / MUSIC ARTISTS ====================
  {
    id: 'BigTimeRush',
    match: /\b(big\s*time\s*rush|big\s*time\s*roas|btr)\b/i,
    plan: {
      canonicalQuery: 'Big Time Rush band',
      secondaryQuery: 'Big Time Rush',
      requiredKeywords: ['big time rush', 'rush', 'kendall', 'james', 'carlos', 'logan', 'band', 'pop', 'nickelodeon', 'concert'],
      isAnime: false,
      flickrTags: 'big time rush,band,concert',
      wikipediaTitles: ['Big Time Rush'],
    },
  },
  {
    id: 'BTS',
    match: /\b(bts|bangtan|army\s*kpop|jungkook|jimin|taehyung)\b/i,
    plan: {
      canonicalQuery: 'BTS Bangtan Boys',
      secondaryQuery: 'BTS K-Pop concert',
      requiredKeywords: ['bts', 'bangtan', 'jungkook', 'jimin', 'taehyung', 'suga', 'rm', 'jhope', 'jin', 'kpop', 'k-pop'],
      isAnime: false,
      flickrTags: 'bts,kpop,bangtan',
      wikipediaTitles: ['BTS', 'Jungkook', 'Jimin'],
    },
  },
  {
    id: 'StrayKids',
    match: /\b(stray\s*kids|strey\s*kids|skz|hyunjin|felix\s*skz|bang\s*chan)\b/i,
    plan: {
      canonicalQuery: 'Stray Kids SKZ',
      secondaryQuery: 'Stray Kids K-Pop',
      requiredKeywords: ['stray kids', 'stray', 'skz', 'bang chan', 'hyunjin', 'felix', 'han', 'lee know', 'kpop', 'k-pop'],
      isAnime: false,
      flickrTags: 'stray kids,skz,kpop',
      wikipediaTitles: ['Stray Kids'],
    },
  },
  {
    id: 'BLACKPINK',
    match: /\b(blackpink|black\s*pink|lisa\s*kpop|jennie\s*kpop|jisoo|ros[eé]\s*kpop)\b/i,
    plan: {
      canonicalQuery: 'BLACKPINK',
      secondaryQuery: 'BLACKPINK K-Pop stage',
      requiredKeywords: ['blackpink', 'lisa', 'jennie', 'jisoo', 'rose', 'kpop', 'k-pop', 'concert', 'stage'],
      isAnime: false,
      flickrTags: 'blackpink,kpop,concert',
      wikipediaTitles: ['Blackpink'],
    },
  },
  {
    id: 'TWICE',
    match: /\b(twice|newjeans|new\s*jeans|girl\s*group\s*stage)\b/i,
    plan: {
      canonicalQuery: 'TWICE NewJeans K-Pop',
      secondaryQuery: 'TWICE K-Pop group',
      requiredKeywords: ['twice', 'newjeans', 'kpop', 'k-pop', 'girl', 'group', 'stage', 'jihyo', 'nayeon', 'hanni'],
      isAnime: false,
      flickrTags: 'twice,newjeans,kpop',
      wikipediaTitles: ['Twice (group)', 'NewJeans'],
    },
  },
  {
    id: 'KPopNeon',
    match: /\b(lightstick|k-?pop\s*concert|kpop\s*concert\s*arena|k-?pop)\b/i,
    plan: {
      canonicalQuery: 'K-Pop concert lightstick',
      secondaryQuery: 'K-Pop stage arena lights',
      requiredKeywords: ['kpop', 'k-pop', 'lightstick', 'concert', 'stage', 'arena', 'idol', 'korea'],
      isAnime: false,
      flickrTags: 'kpop,concert,stage,neon',
      wikipediaTitles: ['K-pop'],
    },
  },

  // ==================== 2. SPECIFIC ANIME CHARACTERS & SERIES ====================
  {
    id: 'ZeroTwo',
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
    id: 'Succubus',
    match: /\b(sucubus|succubus|demon\s*girl|morrigan|albedo|demoness)\b/i,
    plan: {
      canonicalQuery: 'succubus fantasy anime',
      secondaryQuery: 'demon girl wings horns anime',
      requiredKeywords: ['succubus', 'demon', 'horns', 'wings', 'fantasy', 'anime', 'gothic', 'morrigan', 'albedo'],
      isAnime: true,
      animeName: 'Succubus',
      safebooruTag: 'succubus',
      flickrTags: 'succubus,fantasy,anime,gothic',
    },
  },
  {
    id: 'Naruto',
    match: /\b(naruto|sasuke|akatsuki|uchiha|konoha|shippuden)\b/i,
    plan: {
      canonicalQuery: 'Naruto Shippuden',
      secondaryQuery: 'Naruto Uzumaki anime',
      requiredKeywords: ['naruto', 'sasuke', 'akatsuki', 'uchiha', 'shippuden', 'anime', 'ninja', 'manga'],
      isAnime: true,
      animeName: 'Naruto',
      safebooruTag: 'naruto',
      flickrTags: 'naruto,anime,japan',
    },
  },
  {
    id: 'DemonSlayer',
    match: /\b(demon\s*slayer|kimetsu|tanjiro|nezuko)\b/i,
    plan: {
      canonicalQuery: 'Demon Slayer Kimetsu no Yaiba',
      secondaryQuery: 'Tanjiro Nezuko anime',
      requiredKeywords: ['demon slayer', 'kimetsu', 'tanjiro', 'nezuko', 'zenitsu', 'anime'],
      isAnime: true,
      animeName: 'Demon Slayer',
      safebooruTag: 'kimetsu_no_yaiba',
      flickrTags: 'kimetsu,tanjiro,anime',
    },
  },
  {
    id: 'JujutsuKaisen',
    match: /\b(jujutsu\s*kaisen|gojo|sukuna|yuji|itadori)\b/i,
    plan: {
      canonicalQuery: 'Jujutsu Kaisen Gojo',
      secondaryQuery: 'Satoru Gojo anime',
      requiredKeywords: ['jujutsu', 'kaisen', 'gojo', 'sukuna', 'yuji', 'anime'],
      isAnime: true,
      animeName: 'Jujutsu Kaisen',
      safebooruTag: 'jujutsu_kaisen',
      flickrTags: 'jujutsu kaisen,gojo,anime',
    },
  },
  {
    id: 'OnePiece',
    match: /\b(one\s*piece|luffy|zoro|straw\s*hat)\b/i,
    plan: {
      canonicalQuery: 'One Piece Luffy',
      secondaryQuery: 'Monkey D Luffy anime',
      requiredKeywords: ['one piece', 'luffy', 'zoro', 'nami', 'anime', 'pirate'],
      isAnime: true,
      animeName: 'One Piece',
      safebooruTag: 'one_piece',
      flickrTags: 'one piece,luffy,anime',
    },
  },
  {
    id: 'SoloLeveling',
    match: /\b(solo\s*leveling|sung\s*jin\s*woo|jinwoo|igris)\b/i,
    plan: {
      canonicalQuery: 'Solo Leveling',
      secondaryQuery: 'Sung Jin Woo anime',
      requiredKeywords: ['solo leveling', 'jinwoo', 'sung', 'shadow', 'monarch', 'anime'],
      isAnime: true,
      animeName: 'Solo Leveling',
      flickrTags: 'solo leveling,anime,dark',
    },
  },
  {
    id: 'AttackOnTitan',
    match: /\b(attack\s*on\s*titan|shingeki|levi\s*ackerman|eren\s*yeager|mikasa)\b/i,
    plan: {
      canonicalQuery: 'Attack on Titan',
      secondaryQuery: 'Attack on Titan Levi anime',
      requiredKeywords: ['attack on titan', 'shingeki', 'titan', 'levi', 'eren', 'mikasa', 'anime'],
      isAnime: true,
      animeName: 'Attack on Titan',
      safebooruTag: 'shingeki_no_kyojin',
      flickrTags: 'attack on titan,anime,levi',
    },
  },

  // ==================== 3. SPECIFIC GAMES, MOVIES & HEROES (SPLIT — NEVER COLLAPSED!) ====================
  {
    id: 'GTA',
    match: /\b(gta|grand\s*theft\s*auto|vice\s*city|san\s*andreas)\b/i,
    plan: {
      canonicalQuery: 'GTA Vice City neon',
      secondaryQuery: 'Grand Theft Auto sunset',
      requiredKeywords: ['gta', 'grand theft auto', 'vice city', 'san andreas', 'rockstar', 'palms', 'neon', 'miami'],
      isAnime: false,
      flickrTags: 'vice city,miami,neon,palms',
      wikipediaTitles: ['Grand Theft Auto: Vice City'],
    },
  },
  {
    id: 'Minecraft',
    match: /\b(minecraft|shaders|creeper|voxel)\b/i,
    plan: {
      canonicalQuery: 'Minecraft shaders',
      secondaryQuery: 'Minecraft landscape build',
      requiredKeywords: ['minecraft', 'shaders', 'creeper', 'steve', 'voxel', 'blocks', 'mojang'],
      isAnime: false,
      flickrTags: 'minecraft,voxel,gaming',
      wikipediaTitles: ['Minecraft'],
    },
  },
  {
    id: 'Valorant',
    match: /\b(valorant|esports\s*gaming\s*setup|fps\s*neon|jett\s*valorant)\b/i,
    plan: {
      canonicalQuery: 'Valorant',
      secondaryQuery: 'Valorant Jett Reyna art',
      requiredKeywords: ['valorant', 'jett', 'reyna', 'riot', 'fps', 'agent', 'esports', 'gaming'],
      isAnime: false,
      flickrTags: 'valorant,esports,gaming',
      wikipediaTitles: ['Valorant'],
    },
  },
  {
    id: 'LoL',
    match: /\b(league\s*of\s*legends|arcane\s*(?:lol|champion|jinx|vi|league)|fantasy\s*arena\s*champion|summoner)\b/i,
    plan: {
      canonicalQuery: 'League of Legends',
      secondaryQuery: 'League of Legends Arcane champion',
      requiredKeywords: ['league of legends', 'arcane', 'jinx', 'yasuo', 'ahri', 'champion', 'riot', 'lol'],
      isAnime: false,
      flickrTags: 'league of legends,arcane,fantasy',
      wikipediaTitles: ['League of Legends'],
    },
  },
  {
    id: 'SpiderMan',
    match: /\b(spider-?man|spider\s*hero|peter\s*parker|miles\s*morales)\b/i,
    plan: {
      canonicalQuery: 'Spider-Man',
      secondaryQuery: 'Spider-Man Miles Morales Marvel',
      requiredKeywords: ['spider-man', 'spiderman', 'spider', 'marvel', 'peter parker', 'miles morales', 'web'],
      isAnime: false,
      flickrTags: 'spiderman,spider-man,marvel',
      wikipediaTitles: ['Spider-Man'],
    },
  },
  {
    id: 'Batman',
    match: /\b(batman|gotham|bruce\s*wayne|dark\s*knight)\b/i,
    plan: {
      canonicalQuery: 'Batman Gotham',
      secondaryQuery: 'The Batman dark knight',
      requiredKeywords: ['batman', 'gotham', 'bruce wayne', 'dark knight', 'batmobile', 'dc'],
      isAnime: false,
      flickrTags: 'batman,gotham,dc',
      wikipediaTitles: ['Batman'],
    },
  },
  {
    id: 'StarWars',
    match: /\b(star\s*wars|jedi|lightsaber|darth\s*vader|mandalorian)\b/i,
    plan: {
      canonicalQuery: 'Star Wars Jedi',
      secondaryQuery: 'Star Wars lightsaber Darth Vader',
      requiredKeywords: ['star wars', 'jedi', 'lightsaber', 'vader', 'sith', 'mandalorian', 'galaxy'],
      isAnime: false,
      flickrTags: 'star wars,jedi,lightsaber',
      wikipediaTitles: ['Star Wars'],
    },
  },
  {
    id: 'Hogwarts',
    match: /\b(harry\s*potter|hogwarts|wizard\s*castle)\b/i,
    plan: {
      canonicalQuery: 'Hogwarts castle',
      secondaryQuery: 'Harry Potter Hogwarts magic',
      requiredKeywords: ['hogwarts', 'harry potter', 'potter', 'wizard', 'hermione', 'magic', 'castle'],
      isAnime: false,
      flickrTags: 'hogwarts,harry potter,castle',
      wikipediaTitles: ['Hogwarts'],
    },
  },

  // ==================== 4. SPECIFIC VEHICLES, NATURE, SPACE, ROMANIA, STYLE ====================
  {
    id: 'PhonkJDM',
    match: /\b(phonk|jdm|drift|skyline\s*gtr|supra)\b/i,
    plan: {
      canonicalQuery: 'JDM sports car drift',
      secondaryQuery: 'Nissan Skyline GTR night',
      requiredKeywords: ['jdm', 'drift', 'skyline', 'gtr', 'supra', 'phonk', 'car', 'nissan', 'night'],
      isAnime: false,
      flickrTags: 'jdm,skyline,drift,car',
    },
  },
  {
    id: 'Synthwave',
    match: /\b(synthwave|retrowave|outrun)\b/i,
    plan: {
      canonicalQuery: 'synthwave retrowave',
      secondaryQuery: 'outrun neon retro sunset',
      requiredKeywords: ['synthwave', 'retrowave', 'outrun', 'neon retro', 'vaporwave'],
      isAnime: false,
      flickrTags: 'synthwave,retrowave,outrun',
    },
  },
  {
    id: 'Aurora',
    match: /\b(aurora\s*boreal[aă]?|northern\s*lights)\b/i,
    plan: {
      canonicalQuery: 'aurora borealis',
      secondaryQuery: 'northern lights night sky',
      requiredKeywords: ['aurora', 'borealis', 'northern lights', 'aurora borealis', 'iceland'],
      isAnime: false,
      flickrTags: 'aurora,aurora borealis,northern lights',
      wikipediaTitles: ['Aurora'],
    },
  },
  {
    id: 'Tropical',
    match: /\b(plaja|plajă|tropical|palm\s*trees|maldives)\b/i,
    plan: {
      canonicalQuery: 'tropical beach palm sunset',
      secondaryQuery: 'maldives turquoise ocean beach',
      requiredKeywords: ['tropical', 'beach', 'palm', 'maldives', 'island', 'lagoon'],
      isAnime: false,
      flickrTags: 'tropical,beach,palm',
    },
  },
  {
    id: 'BlackHole',
    match: /\b(black\s*hole|g[aă]uri\s*negre|accretion\s*disk|interstellar|gargantua)\b/i,
    plan: {
      canonicalQuery: 'black hole space',
      secondaryQuery: 'Gargantua black hole accretion disk',
      requiredKeywords: ['black hole', 'accretion', 'gargantua', 'interstellar', 'event horizon', 'space', 'cosmos', 'relativity'],
      isAnime: false,
      flickrTags: 'black hole,space,cosmos',
      wikipediaTitles: ['Black hole'],
    },
  },
  {
    id: 'FighterJet',
    match: /\b(fighter\s*jet|avione|supersonic|f-?22|f-?35|jet\s*aircraft)\b/i,
    plan: {
      canonicalQuery: 'fighter jet aircraft',
      secondaryQuery: 'supersonic military jet clouds',
      requiredKeywords: ['fighter', 'jet', 'aircraft', 'military', 'supersonic', 'plane', 'f-22', 'f-35', 'aviation'],
      isAnime: false,
      flickrTags: 'fighter jet,aircraft,aviation',
      wikipediaTitles: ['Fighter aircraft', 'Lockheed Martin F-22 Raptor'],
    },
  },
  {
    id: 'Moto',
    match: /\b(motociclet|motorcycle|superbike|ducati|kawasaki|motogp)\b/i,
    plan: {
      canonicalQuery: 'sport motorcycle superbike',
      secondaryQuery: 'Ducati Kawasaki superbike night',
      requiredKeywords: ['motorcycle', 'superbike', 'motorbike', 'ducati', 'kawasaki', 'yamaha', 'bike', 'sport'],
      isAnime: false,
      flickrTags: 'motorcycle,superbike,ducati',
    },
  },
  {
    id: 'Romania',
    match: /\b(romania|românia|carpathian|bran\s*castle|peles|transylvania)\b/i,
    plan: {
      canonicalQuery: 'Bran Castle Romania',
      secondaryQuery: 'Carpathian mountains Transylvania Romania',
      requiredKeywords: ['romania', 'bran', 'castle', 'carpathian', 'transylvania', 'peles', 'mountains'],
      isAnime: false,
      flickrTags: 'romania,bran castle,transylvania,carpathian',
      wikipediaTitles: ['Bran Castle', 'Peleș Castle', 'Carpathian Mountains'],
    },
  },
  {
    id: 'Streetwear',
    match: /\b(streetwear|sneakers|hypebeast|urban\s*fashion)\b/i,
    plan: {
      canonicalQuery: 'streetwear sneakers neon',
      secondaryQuery: 'urban sneaker fashion hypebeast',
      requiredKeywords: ['streetwear', 'sneakers', 'sneaker', 'jordan', 'nike', 'fashion', 'urban', 'hoodie'],
      isAnime: false,
      flickrTags: 'sneakers,streetwear,urban',
    },
  },
  {
    id: 'Mecha',
    match: /\b(mecha|gundam|giant\s*robot)\b/i,
    plan: {
      canonicalQuery: 'Gundam mecha robot',
      secondaryQuery: 'giant mecha anime robot',
      requiredKeywords: ['mecha', 'gundam', 'robot', 'mech', 'titan', 'sci-fi', 'armor'],
      isAnime: true,
      animeName: 'Mobile Suit Gundam',
      safebooruTag: 'mecha',
      flickrTags: 'gundam,mecha,robot',
    },
  },
  {
    id: 'Steampunk',
    match: /\b(steampunk|clockwork|airship\s*gears|brass)\b/i,
    plan: {
      canonicalQuery: 'steampunk airship gears',
      secondaryQuery: 'steampunk clockwork victorian',
      requiredKeywords: ['steampunk', 'clockwork', 'gears', 'airship', 'brass', 'victorian', 'mechanical'],
      isAnime: false,
      flickrTags: 'steampunk,clockwork,gears',
    },
  },
  {
    id: 'Androids',
    match: /\b(android|androids|ai\s*robots|humanoid\s*robot|cyborg)\b/i,
    plan: {
      canonicalQuery: 'futuristic android cyborg',
      secondaryQuery: 'sci-fi humanoid robot neon',
      requiredKeywords: ['android', 'cyborg', 'robot', 'futuristic', 'ai', 'sci-fi', 'cybernetic'],
      isAnime: false,
      flickrTags: 'robot,android,cyborg,scifi',
    },
  },
  {
    id: 'Valkirii',
    match: /\b(valkir|valkyrie|angel\s*wings|[îi]ngeri)\b/i,
    plan: {
      canonicalQuery: 'valkyrie angel wings fantasy',
      secondaryQuery: 'armored angel wings warrior',
      requiredKeywords: ['valkyrie', 'angel', 'wings', 'armor', 'fantasy', 'feather', 'warrior'],
      isAnime: false,
      flickrTags: 'angel,wings,valkyrie,fantasy',
    },
  },
  {
    id: 'Elfi',
    match: /\b(elf|elfi|elven|enchanted\s*forest)\b/i,
    plan: {
      canonicalQuery: 'elven enchanted forest',
      secondaryQuery: 'fantasy elf glowing forest',
      requiredKeywords: ['elf', 'elven', 'enchanted', 'forest', 'fantasy', 'glowing', 'magic', 'woodland'],
      isAnime: false,
      flickrTags: 'forest,fantasy,elf,magic',
    },
  },
  {
    id: 'Piramide',
    match: /\b(piramid|pyramid|egypt|egipt|giza|sphinx)\b/i,
    plan: {
      canonicalQuery: 'Egypt pyramids night',
      secondaryQuery: 'Great Pyramid of Giza desert',
      requiredKeywords: ['egypt', 'pyramid', 'pyramids', 'giza', 'sphinx', 'desert', 'stars', 'pharaoh'],
      isAnime: false,
      flickrTags: 'egypt,pyramids,giza,desert',
      wikipediaTitles: ['Great Pyramid of Giza'],
    },
  },

  // ==================== 5. GENERAL CURATED THEMES (SCI-FI, FANTASY, ANOMALIES, STYLE) ====================
  {
    id: 'Peisaje',
    match: /\b(peisaj|natura|natură|landscape|munte|apus|mountain\s*sunset)\b/i,
    plan: {
      canonicalQuery: 'mountain sunset landscape',
      secondaryQuery: 'scenic nature forest lake',
      requiredKeywords: ['mountain', 'landscape', 'nature', 'sunset', 'forest', 'lake', 'valley', 'alp', 'scenic', 'peak'],
      isAnime: false,
      flickrTags: 'mountain,sunset,landscape',
    },
  },
  {
    id: 'Mașini',
    match: /\b(supercar|masin|mașin|ferrari|porsche|lamborghini)\b/i,
    plan: {
      canonicalQuery: 'supercar ferrari',
      secondaryQuery: 'lamborghini porsche',
      requiredKeywords: ['supercar', 'ferrari', 'porsche', 'lamborghini', 'bugatti', 'mclaren', 'pagani'],
      isAnime: false,
      flickrTags: 'supercar,ferrari,lamborghini',
    },
  },
  {
    id: 'Cyberpunk',
    match: /\b(cyberpunk|2077|night\s*city)\b/i,
    plan: {
      canonicalQuery: 'cyberpunk neon city',
      secondaryQuery: 'cyberpunk 2077 futuristic',
      requiredKeywords: ['cyberpunk', 'night city', 'cyberpunk 2077', 'futuristic', 'neon'],
      isAnime: false,
      flickrTags: 'cyberpunk,neon,futuristic',
    },
  },
  {
    id: 'Animale',
    match: /\b(animal|feline|lup|leu|tigru|panter|wildlife|wolf|lion|tiger)\b/i,
    plan: {
      canonicalQuery: 'wolf tiger lion',
      secondaryQuery: 'wildlife predator tiger',
      requiredKeywords: ['wolf', 'tiger', 'lion', 'panther', 'leopard', 'wildlife', 'predator'],
      isAnime: false,
      flickrTags: 'wolf,tiger,lion',
    },
  },
  {
    id: 'Spațiu',
    match: /\b(spatiu|spațiu|galax|cosmos|james\s*webb|univers|nebula|deep\s*space)\b/i,
    plan: {
      canonicalQuery: 'nebula galaxy space',
      secondaryQuery: 'deep space cosmos stars',
      requiredKeywords: ['nebula', 'galaxy', 'cosmos', 'deep space', 'milky way', 'hubble', 'webb', 'planet'],
      isAnime: false,
      flickrTags: 'galaxy,nebula,space',
    },
  },
  {
    id: 'Matrix',
    match: /\b(hack|hacker|matrix|cyberwar|terminal|digital\s*code)\b/i,
    plan: {
      canonicalQuery: 'matrix hacker code',
      secondaryQuery: 'cyber hacker terminal green',
      requiredKeywords: ['matrix', 'hacker', 'cyber', 'binary', 'terminal', 'hack', 'cybersecurity'],
      isAnime: false,
      flickrTags: 'matrix,hacker,cyber',
    },
  },
  {
    id: 'Nave',
    match: /\b(nave|statie|stație|orbital|starship|spaceship)\b/i,
    plan: {
      canonicalQuery: 'spaceship sci-fi',
      secondaryQuery: 'space station orbit',
      requiredKeywords: ['spaceship', 'starship', 'spacecraft', 'orbital', 'space station', 'sci-fi'],
      isAnime: false,
      flickrTags: 'spaceship,scifi,space',
    },
  },
  {
    id: 'Solarpunk',
    match: /\b(solarpunk|dyson|megastruct|plutitoare)\b/i,
    plan: {
      canonicalQuery: 'solarpunk city',
      secondaryQuery: 'solarpunk futuristic eco architecture',
      requiredKeywords: ['solarpunk', 'futuristic', 'eco', 'utopia', 'megastructure', 'solarpunk'],
      isAnime: false,
      flickrTags: 'solarpunk,futuristic,architecture',
    },
  },
  {
    id: 'Dragoni',
    match: /\b(dragon|balaur|fenix|phoenix|bestii)\b/i,
    plan: {
      canonicalQuery: 'dragon fantasy',
      secondaryQuery: 'epic dragon fire wings',
      requiredKeywords: ['dragon', 'wyvern', 'phoenix', 'fantasy', 'wings', 'fire', 'beast'],
      isAnime: false,
      flickrTags: 'dragon,fantasy,art',
    },
  },
  {
    id: 'DarkFantasy',
    match: /\b(dark\s*fantasy|elden|souls|cavaler|armur|knight)\b/i,
    plan: {
      canonicalQuery: 'dark fantasy knight',
      secondaryQuery: 'dark souls armor sword',
      requiredKeywords: ['fantasy', 'knight', 'dark', 'armor', 'sword', 'souls', 'elden', 'gothic', 'warrior'],
      isAnime: false,
      flickrTags: 'knight,fantasy,dark',
    },
  },
  {
    id: 'Magie',
    match: /\b(magie|vrajitor|vrăjitor|arcane|wizard|rune)\b/i,
    plan: {
      canonicalQuery: 'magic wizard arcane',
      secondaryQuery: 'arcane runes sorcerer fantasy',
      requiredKeywords: ['magic', 'wizard', 'arcane', 'spell', 'rune', 'sorcerer', 'fantasy', 'glowing'],
      isAnime: false,
      flickrTags: 'magic,fantasy,wizard',
    },
  },
  {
    id: 'Zei',
    match: /\b(zei|zeus|thor|odin|anubis|olimp|asgard|mitologic|mytholog)\b/i,
    plan: {
      canonicalQuery: 'mythology god zeus odin',
      secondaryQuery: 'greek norse mythology god',
      requiredKeywords: ['zeus', 'thor', 'odin', 'anubis', 'god', 'mythology', 'olympus', 'asgard', 'deity'],
      isAnime: false,
      flickrTags: 'mythology,zeus,statue',
      wikipediaTitles: ['Zeus', 'Odin'],
    },
  },
  {
    id: 'Vampiri',
    match: /\b(vampir|vampire|dracula|gothic\s*dark\s*castle)\b/i,
    plan: {
      canonicalQuery: 'vampire gothic castle',
      secondaryQuery: 'dark gothic castle moon',
      requiredKeywords: ['vampire', 'castle', 'gothic', 'dracula', 'dark', 'moon', 'night'],
      isAnime: false,
      flickrTags: 'castle,gothic,vampire,night',
    },
  },
  {
    id: 'SCP',
    match: /\b(scp|keter|euclid|thaumiel|containment\s*anomaly|fundati)\b/i,
    plan: {
      canonicalQuery: 'SCP Foundation',
      secondaryQuery: 'SCP containment horror anomaly',
      requiredKeywords: ['scp', 'foundation', 'keter', 'euclid', '173', '096', '049', '682', 'containment', 'anomaly'],
      isAnime: false,
      flickrTags: 'scp,horror,laboratory,dark',
    },
  },
  {
    id: 'Portale',
    match: /\b(wormhole|gaura\s+de\s+vierme|gauri\s+de\s+vierme|portal|interdimensional)\b/i,
    plan: {
      canonicalQuery: 'wormhole portal space',
      secondaryQuery: 'cosmic dimension vortex portal',
      requiredKeywords: ['portal', 'wormhole', 'vortex', 'dimension', 'cosmic', 'space', 'glowing'],
      isAnime: false,
      flickrTags: 'portal,wormhole,space,nebula',
    },
  },
  {
    id: 'Cthulhu',
    match: /\b(cthulhu|lovecraft|eldritch|cosmic\s*horror)\b/i,
    plan: {
      canonicalQuery: 'cthulhu lovecraft',
      secondaryQuery: 'lovecraft eldritch cosmic horror',
      requiredKeywords: ['cthulhu', 'lovecraft', 'eldritch', 'horror', 'tentacles', 'monster', 'cosmic'],
      isAnime: false,
      flickrTags: 'cthulhu,horror,monster',
      wikipediaTitles: ['Cthulhu'],
    },
  },
  {
    id: 'Abis',
    match: /\b(abis|ocean|fosa|marianelor|kraken|subacvatic|underwater)\b/i,
    plan: {
      canonicalQuery: 'deep ocean underwater',
      secondaryQuery: 'abyss sea underwater ocean',
      requiredKeywords: ['ocean', 'underwater', 'abyss', 'sea', 'kraken', 'deep', 'coral', 'whale', 'water'],
      isAnime: false,
      flickrTags: 'ocean,underwater,deep',
    },
  },
  {
    id: 'Backrooms',
    match: /\b(backrooms|glitch|vaporwave|liminal|vhs)\b/i,
    plan: {
      canonicalQuery: 'backrooms liminal',
      secondaryQuery: 'liminal space glitch art',
      requiredKeywords: ['backrooms', 'liminal', 'glitch', 'vaporwave', 'vhs', 'aesthetic', 'hallway', 'retro'],
      isAnime: false,
      flickrTags: 'vaporwave,glitch,liminal,neon',
    },
  },
  {
    id: 'Lava',
    match: /\b(lava|vulcan|volcano|eruption)\b/i,
    plan: {
      canonicalQuery: 'volcano lava',
      secondaryQuery: 'volcano magma eruption',
      requiredKeywords: ['volcano', 'lava', 'magma', 'eruption', 'fire', 'crater', 'molten'],
      isAnime: false,
      flickrTags: 'volcano,lava,eruption',
    },
  },
  {
    id: 'Samurai',
    match: /\b(samurai|katana|ninja|ronin|bushido)\b/i,
    plan: {
      canonicalQuery: 'samurai katana',
      secondaryQuery: 'samurai warrior japan',
      requiredKeywords: ['samurai', 'katana', 'ninja', 'ronin', 'sword', 'warrior', 'japan'],
      isAnime: false,
      flickrTags: 'samurai,katana,japan',
    },
  },
  {
    id: 'Sport',
    match: /\b(sport|fotbal|box|boxing|mma|gym|fitness|motivatie)\b/i,
    plan: {
      canonicalQuery: 'boxing fitness',
      secondaryQuery: 'fitness gym workout athlete',
      requiredKeywords: ['boxing', 'sport', 'gym', 'fitness', 'mma', 'football', 'athlete', 'workout', 'ring'],
      isAnime: false,
      flickrTags: 'boxing,fitness,sport',
    },
  },
  {
    id: 'Minimalist',
    match: /\b(minimalist|luxury|obsidian|aur|black\s*gold|ceas)\b/i,
    plan: {
      canonicalQuery: 'minimalist dark luxury',
      secondaryQuery: 'dark obsidian aesthetic minimal',
      requiredKeywords: ['minimalist', 'minimal', 'obsidian', 'luxury', 'black', 'gold', 'dark', 'geometric', 'watch'],
      isAnime: false,
      flickrTags: 'minimalist,black,architecture',
    },
  },
  {
    id: 'Oraș',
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
    id: 'Muzica',
    match: /\b(electric\s*guitar|muzic|rock|rap|dj|chitara|guitar|concert|beat)\b/i,
    plan: {
      canonicalQuery: 'electric guitar concert',
      secondaryQuery: 'dj neon music stage',
      requiredKeywords: ['guitar', 'concert', 'music', 'dj', 'rock', 'stage', 'neon', 'band', 'audio'],
      isAnime: false,
      flickrTags: 'guitar,concert,music',
    },
  },
  {
    id: 'Anime',
    match: /^\s*(anime(\s+character)?(\s+wallpaper)?|anime\s+gaming\s+manga\s+shonen|manga|shonen)\s*$/i,
    plan: {
      canonicalQuery: 'anime',
      secondaryQuery: 'anime wallpaper character',
      requiredKeywords: ['anime', 'manga', 'character', 'shonen', 'japan', 'illustration', 'fanart'],
      isAnime: true,
      flickrTags: 'anime,manga,illustration',
    },
  },
];

// Cache resolved intent plans per query for 30 minutes
const intentCache = new Map<string, { plan: ImageSearchPlan; expiresAt: number }>();

const QUERY_STOPWORDS = new Set([
  'in', 'de', 'cu', 'pe', 'la', 'din', 'sau', 'the', 'and', 'for', 'with', 'of', 'on', 'at', 'to',
  'wallpaper', 'wallpapers', 'art', 'neon', 'dark', 'night', 'hd', '4k', 'epic', 'portrait', 'lights',
]);

function countUncoveredCustomTokens(rawQuery: string, spec: PresetSpec): number {
  const tokens = rawQuery
    .toLowerCase()
    .replace(/[^a-z0-9ăîâșț\s-]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !QUERY_STOPWORDS.has(w));
  if (tokens.length === 0) return 0;
  const knownText = [
    spec.plan.canonicalQuery,
    spec.plan.secondaryQuery,
    ...spec.plan.requiredKeywords,
    ...(spec.plan.wikipediaTitles || []),
  ]
    .join(' ')
    .toLowerCase();

  let uncovered = 0;
  for (const tok of tokens) {
    if (knownText.includes(tok) || spec.match.test(tok)) continue;
    uncovered++;
  }
  return uncovered;
}

function matchPresetThemeSpec(rawQuery: string): (Omit<ImageSearchPlan, 'enginesConsulted'>) | null {
  for (const spec of KNOWN_THEME_SPECS) {
    if (spec.match.test(rawQuery)) {
      // Do not hijack full custom multi-word descriptions (e.g. "pisica astronaut in spatiu") with a single-word preset
      if (countUncoveredCustomTokens(rawQuery, spec) >= 2) {
        continue;
      }
      return { ...spec.plan, matchedPresetId: spec.id };
    }
  }
  return null;
}

/**
 * Detects if a query combines multiple distinct themes/bands (e.g. "Big Time Rush + BTS + Stray Kids"
 * or "Linkin Park + Imagine Dragons") and returns up to 4 individual queries/specs so ALL subjects appear.
 */
function matchCompositePresets(
  rawQuery: string
): Array<{ rawPart: string; preset: (Omit<ImageSearchPlan, 'enginesConsulted'>) | null }> {
  const seenKeys = new Set<string>();
  const out: Array<{ rawPart: string; preset: (Omit<ImageSearchPlan, 'enginesConsulted'>) | null }> = [];

  // 1. Explicit separators (+, &, comma, "și", "and") work for ANY custom or known themes!
  const explicitParts = rawQuery
    .split(/\s*(?:\+|&|,|\bși\b|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);

  if (explicitParts.length >= 2) {
    for (const part of explicitParts) {
      const m = matchPresetThemeSpec(part);
      const key = (m?.matchedPresetId || part.toLowerCase());
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        out.push({ rawPart: part, preset: m });
      }
    }
    if (out.length >= 2) return out.slice(0, 4);
  }

  // 2. Named bands / anime / franchises even without explicit '+' (e.g. "Big Time Rush BTS Stray Kids concert")
  const namedCompositeIds = new Set([
    'BigTimeRush', 'BTS', 'StrayKids', 'BLACKPINK', 'TWICE',
    'ZeroTwo', 'Naruto', 'DemonSlayer', 'JujutsuKaisen', 'OnePiece', 'SoloLeveling', 'AttackOnTitan',
    'SpiderMan', 'Batman', 'StarWars',
  ]);
  for (const spec of KNOWN_THEME_SPECS) {
    if (!namedCompositeIds.has(spec.id)) continue;
    if (spec.match.test(rawQuery) && !seenKeys.has(spec.id)) {
      seenKeys.add(spec.id);
      out.push({ rawPart: spec.plan.canonicalQuery, preset: { ...spec.plan, matchedPresetId: spec.id } });
    }
  }

  return out.length >= 2 ? out.slice(0, 4) : [];
}

/**
 * Consults Global AIs (`runWorldAiSwarm`) + domain rules to translate any query
 * into laser-focused search queries and strict verification keywords.
 * When a curated preset matches directly, returns immediately without burning AI quota,
 * reserving `runWorldAiSwarm` for custom queries and automatic AI repair passes.
 */
const RO_VISUAL_MAP: Record<string, string> = {
  pisica: 'cat', pisici: 'cats', caine: 'dog', câine: 'dog', caini: 'dogs',
  lup: 'wolf', tigru: 'tiger', leu: 'lion', urs: 'bear', vulpe: 'fox',
  spatiu: 'space', spațiu: 'space', galaxie: 'galaxy', stele: 'stars', luna: 'moon', lună: 'moon',
  soare: 'sun', munte: 'mountain', munti: 'mountains', munți: 'mountains', padure: 'forest', pădure: 'forest',
  plaja: 'beach', plajă: 'beach', mare: 'ocean', apus: 'sunset', rasarit: 'sunrise', răsărit: 'sunrise',
  oras: 'city', oraș: 'city', noapte: 'night', cer: 'sky', foc: 'fire', gheata: 'ice', gheață: 'ice',
  masina: 'supercar', mașină: 'supercar', masini: 'supercars', mașini: 'supercars', motocicleta: 'motorcycle', motocicletă: 'motorcycle',
  avion: 'airplane', racheta: 'rocket', rachetă: 'rocket', nava: 'spaceship', navă: 'spaceship',
  inger: 'angel', înger: 'angel', ingeri: 'angels', îngeri: 'angels', demon: 'demon', diavol: 'devil',
  vampir: 'vampire', castel: 'castle', cavaler: 'knight', sabie: 'sword', coroana: 'crown', coroană: 'crown',
  vrajitor: 'wizard', vrăjitor: 'wizard', magie: 'magic', fata: 'girl', fată: 'girl', baiat: 'boy', băiat: 'boy',
  femeie: 'woman', barbat: 'man', bărbat: 'man', craniu: 'skull', flori: 'flowers', trandafir: 'rose',
  fluture: 'butterfly', sarpe: 'snake', șarpe: 'snake', vultur: 'eagle', corb: 'raven', cal: 'horse',
  in: '', cu: '', de: '', pe: '', la: '', din: '', și: '', si: '',
};

function translateRomanianVisualQuery(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9ăîâșț\s-]/gi, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const translated: string[] = [];
  for (const w of words) {
    const ascii = w.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (w in RO_VISUAL_MAP) {
      if (RO_VISUAL_MAP[w]) translated.push(RO_VISUAL_MAP[w]);
    } else if (ascii in RO_VISUAL_MAP) {
      if (RO_VISUAL_MAP[ascii]) translated.push(RO_VISUAL_MAP[ascii]);
    } else {
      translated.push(w);
    }
  }
  const joined = translated.join(' ').trim();
  return joined.length >= 2 ? joined : raw;
}

function tryExtractPlanJson(rawText: string): Partial<ImageSearchPlan> | null {
  if (!rawText) return null;
  const match = rawText.match(/\{[\s\S]*?\}/) || rawText.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

export async function resolveImageSearchPlanWithGlobalAIs(options: {
  query: string;
  aiClient?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
  forceAiSwarm?: boolean;
}): Promise<ImageSearchPlan> {
  const clean = String(options.query || 'mountain sunset landscape').trim() || 'mountain sunset landscape';
  const cacheKey = `${options.forceAiSwarm ? 'ai:' : ''}${clean.toLowerCase()}`;
  const cached = intentCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.plan;
  }

  const preset = options.forceAiSwarm ? null : matchPresetThemeSpec(clean);

  // Fast path for exact curated presets (avoids AI latency & quota burn unless auto-repair invokes AI)
  if (preset && !options.forceAiSwarm) {
    const plan: ImageSearchPlan = {
      ...preset,
      enginesConsulted: ['Semantic Preset Lock', 'Multi-Engine Verification'],
    };
    intentCache.set(cacheKey, { plan, expiresAt: Date.now() + 30 * 60_000 });
    return plan;
  }

  // Consult ALL Global AIs in parallel for custom/repaired queries
  let aiEngines: string[] = [];
  let aiParsed: Partial<ImageSearchPlan> | null = null;

  try {
    const swarmRes = await Promise.race([
      runWorldAiSwarm({
        prompt: `User wants exact images/wallpapers for query: "${clean}".
Understand slang, misspellings ("Big time roas" -> Big Time Rush; "strey kids" -> Stray Kids; "zero 2" -> Zero Two Darling in the Franxx), Romanian terms ("masini" -> supercars; "pisica astronaut in spatiu" -> astronaut cat space).
Reply ONLY valid JSON object (no markdown):
{
  "canonicalQuery": "2-4 precise English search words (best for wallpaper/image search)",
  "secondaryQuery": "2-4 closely related English words on the EXACT SAME subject",
  "requiredKeywords": ["5-8", "single", "lowercase", "keywords", "to", "verify", "image", "titles"],
  "isAnime": true_or_false,
  "animeName": "exact anime character or title if anime else empty string",
  "safebooruTag": "snake_case_tag if anime else empty string",
  "flickrTags": "tag1,tag2,tag3",
  "wikipediaTitles": ["Exact Wikipedia Page Title if notable band/place/franchise else empty array"]
}`,
        provider: 'swarm',
        systemInstruction:
          'You are the Global AI Visual Intent Translator. Reply strictly with one valid JSON object in English describing ONLY the exact requested visual subject.',
        ai: options.aiClient ?? null,
        unavailableIds: options.unavailableIds || new Set(),
        compactMode: false,
      }),
      new Promise<null>((r) => setTimeout(() => r(null), 7500)),
    ]);

    if (swarmRes) {
      aiEngines = swarmRes.enginesUsed || [];
      aiParsed = tryExtractPlanJson(swarmRes.text);
      if (!aiParsed && Array.isArray(swarmRes.opinions)) {
        for (const op of swarmRes.opinions) {
          const parsedOp = tryExtractPlanJson(op.text);
          if (parsedOp?.canonicalQuery) {
            aiParsed = parsedOp;
            break;
          }
        }
      }
    }
  } catch {}

  const translatedBaseline = translateRomanianVisualQuery(clean);
  const fallbackTokens = translatedBaseline
    .toLowerCase()
    .replace(/[^a-z0-9ăîâșț\s-]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const canonicalQuery =
    typeof aiParsed?.canonicalQuery === 'string' && aiParsed.canonicalQuery.trim().length >= 2
      ? aiParsed.canonicalQuery.trim()
      : translatedBaseline;

  const secondaryQuery =
    typeof aiParsed?.secondaryQuery === 'string' && aiParsed.secondaryQuery.trim().length >= 2
      ? aiParsed.secondaryQuery.trim()
      : canonicalQuery;

  const requiredKeywords = Array.from(
    new Set([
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

  const isAnime = Boolean(aiParsed?.isAnime);
  const animeName =
    typeof aiParsed?.animeName === 'string' && aiParsed.animeName.trim()
      ? aiParsed.animeName.trim()
      : isAnime
        ? canonicalQuery
        : undefined;

  const safebooruTag =
    typeof aiParsed?.safebooruTag === 'string' && aiParsed.safebooruTag.trim()
      ? aiParsed.safebooruTag.trim()
      : undefined;

  const flickrTags =
    typeof aiParsed?.flickrTags === 'string' && aiParsed.flickrTags.trim()
      ? aiParsed.flickrTags.trim()
      : canonicalQuery.split(/\s+/).slice(0, 3).join(',');

  const wikipediaTitles = Array.isArray((aiParsed as any)?.wikipediaTitles)
    ? (aiParsed as any).wikipediaTitles.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 3)
    : [];

  const plan: ImageSearchPlan = {
    canonicalQuery,
    secondaryQuery,
    requiredKeywords,
    isAnime,
    animeName,
    safebooruTag,
    flickrTags,
    wikipediaTitles,
    enginesConsulted: aiEngines.length > 0 ? aiEngines : ['Gemini', 'Open-Weight AI', 'Semantic Intent Resolver'],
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
 */
function computeRelevanceScore(candidateText: string, plan: ImageSearchPlan): number {
  const hay = candidateText.toLowerCase();
  if (!hay.trim()) return 0;

  // Reject obvious calendar/auto-part/pizza/logo/sticker spam unless explicitly requested
  if (
    /\b(calendar|printable|2026|2027|control arm|pizza hut|dominos|clipart|car stickers)\b/i.test(hay) &&
    !plan.requiredKeywords.some((k) => ['calendar', 'pizza', 'suspension', 'stickers'].includes(k))
  ) {
    return 0;
  }

  let score = 0;
  let coreHits = 0;
  const canonLower = plan.canonicalQuery.toLowerCase();
  if (hay.includes(canonLower)) {
    score += 6;
    coreHits += 1;
  }

  plan.requiredKeywords.forEach((kw, idx) => {
    if (kw.length < 2) return;
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    if (regex.test(hay)) {
      score += idx < 4 ? 3 : 2;
      if (idx < 5) coreHits++;
    } else if (kw.length >= 5 && hay.includes(kw)) {
      score += 1;
      if (idx < 4) coreHits++;
    }
  });

  if (coreHits === 0 && score < 4) return 0;
  return score;
}

async function searchWallhavenImages(
  query: string,
  offset: number,
  displayTheme: string,
  plan?: ImageSearchPlan
): Promise<DiscoveredWebImage[]> {
  try {
    const page = (offset % 5) + 1;
    const url = `https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(query)}&purity=100&sorting=relevance&page=${page}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const rows: any[] = Array.isArray(data?.data) ? data.data : [];
    const out: DiscoveredWebImage[] = [];
    for (const row of rows) {
      const candidate = String(row?.path || row?.thumbs?.original || row?.thumbs?.large || '').trim();
      if (!isValidExternalImageUrl(candidate)) continue;
      // Verify Wallhaven tag/category relevance when tags are present or query score applies
      const tagNames = Array.isArray(row?.tags) ? row.tags.map((t: any) => t?.name || '').join(' ') : '';
      const category = String(row?.category || '');
      if (plan && tagNames && computeRelevanceScore(`${query} ${tagNames} ${category}`, plan) <= 0) {
        continue;
      }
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

async function searchWikipediaImages(
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const titlesToTry = plan.wikipediaTitles && plan.wikipediaTitles.length > 0
      ? plan.wikipediaTitles
      : [plan.canonicalQuery];

    const out: DiscoveredWebImage[] = [];
    const seen = new Set<string>();

    await Promise.all(
      titlesToTry.slice(0, 2).map(async (title) => {
        try {
          const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
            title
          )}&prop=pageimages|images&piprop=original|thumbnail&pithumbsize=1280&imlimit=12&format=json&redirects=1`;
          const res = await fetch(url, {
            headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
            signal: AbortSignal.timeout(4500),
          });
          if (!res.ok) return;
          const data: any = await res.json();
          const pages: any[] = Object.values(data?.query?.pages || {});
          const fileTitles: string[] = [];

          for (const p of pages) {
            const orig = String(p?.original?.source || p?.thumbnail?.source || '').trim();
            if (isValidExternalImageUrl(orig) && !seen.has(orig)) {
              seen.add(orig);
              out.push({
                url: orig,
                source: 'wikipedia',
                sourceLabel: '📖 Wikipedia HD',
                theme: displayTheme,
                title: String(p?.title || title),
                isGenerated: false,
              });
            }
            for (const im of p?.images || []) {
              const fTitle = String(im?.title || '');
              if (
                fTitle &&
                !/\.(svg|ogg|ogv|webm|pdf|mid)$/i.test(fTitle) &&
                !/commons-logo|wiki|ambox|padlock|crystal|nuvola|question|disambig|flag_of|icon/i.test(fTitle)
              ) {
                fileTitles.push(fTitle);
              }
            }
          }

          if (fileTitles.length > 0) {
            const infoUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
              fileTitles.slice(0, 8).join('|')
            )}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json`;
            const infoRes = await fetch(infoUrl, {
              headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
              signal: AbortSignal.timeout(4500),
            });
            if (infoRes.ok) {
              const infoJson: any = await infoRes.json();
              const infoPages: any[] = Object.values(infoJson?.query?.pages || {});
              for (const ip of infoPages) {
                const ii = ip?.imageinfo?.[0];
                const mime = String(ii?.mime || '').toLowerCase();
                if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('tiff')) continue;
                if ((ii?.width || 0) < 300 || (ii?.height || 0) < 250) continue;
                const candidate = decodeHtmlEntities(String(ii?.thumburl || ii?.url || '')).trim();
                const ipTitle = String(ip?.title || title);
                if (!isValidExternalImageUrl(candidate) || seen.has(candidate)) continue;
                if (computeRelevanceScore(`${ipTitle} ${title}`, plan) <= 0) continue;
                seen.add(candidate);
                out.push({
                  url: candidate,
                  source: 'wikipedia',
                  sourceLabel: '📖 Wikipedia HD',
                  theme: displayTheme,
                  title: ipTitle.replace(/^File:/i, ''),
                  isGenerated: false,
                });
              }
            }
          }
        } catch {}
      })
    );

    return out.slice(0, 8);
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
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(q)}&first=${first}&count=24`;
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

        const relScore = computeRelevanceScore(`${title} ${purl} ${murl}`, plan);
        const exactPhrase = title.toLowerCase().includes(plan.canonicalQuery.toLowerCase());
        if (!exactPhrase && relScore < 2) continue;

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
    return candidates.slice(0, 14).map((c) => c.img);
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
      if (computeRelevanceScore(title, plan) < 2 && computeRelevanceScore(`${title} ${tags}`, plan) < 5) continue;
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
      if (computeRelevanceScore(title, plan) < 2 && computeRelevanceScore(`${title} ${tagsText}`, plan) < 5) continue;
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
    )}&gsrnamespace=6&gsrlimit=10&gsroffset=${gsrOffset}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json`;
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
      if ((info?.width || 0) > 0 && ((info?.width || 0) < 250 || (info?.height || 0) < 200)) continue;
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
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

/**
 * Probes external image URLs in parallel to confirm they actually return HTTP 200
 * with real image bytes (not HTML 403/404 pages, hotlink errors, or tiny icons).
 */
async function probeImageUrlReachable(rawUrl: string): Promise<boolean> {
  if (!isValidExternalImageUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    const res = await fetch(rawUrl, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: `${u.protocol}//${u.host}/`,
        Range: 'bytes=0-65535',
      },
      signal: AbortSignal.timeout(3200),
    });

    if (!res.ok && res.status !== 206) {
      try { await res.body?.cancel(); } catch {}
      return false;
    }

    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    if (
      ctype.includes('text/html') ||
      ctype.includes('application/json') ||
      ctype.includes('text/plain') ||
      ctype.includes('svg')
    ) {
      try { await res.body?.cancel(); } catch {}
      return false;
    }

    const chunk = Buffer.from(await res.arrayBuffer());
    if (chunk.length < 1500) return false;

    // Check magic bytes for JPEG, PNG, GIF, WEBP, AVIF/ISOBMFF, BMP
    const isJpeg = chunk[0] === 0xff && chunk[1] === 0xd8 && chunk[2] === 0xff;
    const isPng = chunk[0] === 0x89 && chunk[1] === 0x50 && chunk[2] === 0x4e && chunk[3] === 0x47;
    const isGif = chunk.slice(0, 4).toString('ascii') === 'GIF8';
    const isWebp =
      chunk.slice(0, 4).toString('ascii') === 'RIFF' && chunk.slice(8, 12).toString('ascii') === 'WEBP';
    const isFtyp = chunk.slice(4, 8).toString('ascii') === 'ftyp';
    const isImageHeader = ctype.startsWith('image/');

    return isJpeg || isPng || isGif || isWebp || isFtyp || isImageHeader;
  } catch {
    return false;
  }
}

async function filterVerifiedCandidates(
  candidates: DiscoveredWebImage[],
  limitNeeded: number
): Promise<{ verified: DiscoveredWebImage[]; droppedCount: number }> {
  const verified: DiscoveredWebImage[] = [];
  let droppedCount = 0;

  // Test up to limitNeeded * 2 + 6 candidates in concurrent batches of 10
  const pool = candidates.slice(0, Math.min(candidates.length, limitNeeded * 2 + 8));
  const batchSize = 10;

  for (let i = 0; i < pool.length && verified.length < limitNeeded; i += batchSize) {
    const slice = pool.slice(i, i + batchSize);
    const checks = await Promise.all(slice.map((item) => probeImageUrlReachable(item.url)));
    for (let j = 0; j < slice.length; j++) {
      if (checks[j]) {
        if (verified.length < limitNeeded) verified.push(slice[j]);
      } else {
        droppedCount++;
      }
    }
  }

  return { verified, droppedCount };
}

async function searchDuckDuckGoImages(
  searchQuery: string,
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const pageRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(searchQuery)}&iax=images&ia=images`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(4000),
    });
    if (!pageRes.ok) return [];
    const html = await pageRes.text();
    const vqdMatch = html.match(/vqd=["']?([0-9-]+)["']?/i) || html.match(/vqd=([0-9-]+)/i);
    if (!vqdMatch?.[1]) return [];

    const imgRes = await fetch(
      `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(searchQuery)}&vqd=${encodeURIComponent(
        vqdMatch[1]
      )}&f=,,,&p=1`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          Referer: 'https://duckduckgo.com/',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!imgRes.ok) return [];
    const json: any = await imgRes.json().catch(() => null);
    const rows: any[] = Array.isArray(json?.results) ? json.results : [];
    const out: DiscoveredWebImage[] = [];
    for (const r of rows) {
      const candidate = String(r?.image || '').trim();
      const title = String(r?.title || '');
      const sourceUrl = String(r?.url || '');
      if (!isValidExternalImageUrl(candidate)) continue;
      if (computeRelevanceScore(`${title} ${sourceUrl} ${candidate}`, plan) < 2) continue;
      const isPin = candidate.includes('pinimg.com') || sourceUrl.includes('pinterest.');
      out.push({
        url: candidate,
        source: isPin ? 'pinterest' : 'duckduckgo',
        sourceLabel: isPin ? '📌 Pinterest' : '🦆 DuckDuckGo Web',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    }
    return out.slice(0, 12);
  } catch {
    return [];
  }
}

async function searchRedditImages(
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const q = `${plan.canonicalQuery} (site:i.redd.it OR site:i.imgur.com OR wallpaper OR photo)`;
    const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(plan.canonicalQuery)}&sort=relevance&limit=18&include_over_18=off`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json: any = await res.json().catch(() => null);
    const children: any[] = Array.isArray(json?.data?.children) ? json.data.children : [];
    const out: DiscoveredWebImage[] = [];
    for (const c of children) {
      const d = c?.data;
      if (!d || d?.over_18) continue;
      const title = String(d?.title || '');
      const sub = String(d?.subreddit || '');
      let candidate = String(d?.url_overridden_by_dest || d?.url || '').trim();
      if (!/\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(candidate)) {
        const previewSrc = d?.preview?.images?.[0]?.source?.url;
        if (previewSrc) candidate = decodeHtmlEntities(String(previewSrc));
      }
      if (!isValidExternalImageUrl(candidate)) continue;
      if (!/\.(jpg|jpeg|png|webp)/i.test(candidate) && !candidate.includes('redd.it')) continue;
      if (computeRelevanceScore(`${title} ${sub} ${q}`, plan) < 2) continue;
      out.push({
        url: candidate,
        source: 'reddit',
        sourceLabel: `🔴 Reddit r/${sub || 'web'}`,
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

async function searchJikanAnimeImages(
  animeQuery: string,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    const [charRes, animeRes] = await Promise.all([
      fetch(`https://api.jikan.moe/v4/characters?q=${encodeURIComponent(animeQuery)}&limit=4`, {
        headers: { 'User-Agent': WIKI_UA },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
      fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(animeQuery)}&limit=4`, {
        headers: { 'User-Agent': WIKI_UA },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
    ]);

    const out: DiscoveredWebImage[] = [];
    const seen = new Set<string>();
    const add = (u: string | undefined, title: string) => {
      const clean = String(u || '').trim();
      if (!clean || !isValidExternalImageUrl(clean) || seen.has(clean)) return;
      seen.add(clean);
      out.push({
        url: clean,
        source: 'jikan',
        sourceLabel: '🎌 MyAnimeList DB',
        theme: displayTheme,
        title,
        isGenerated: false,
      });
    };

    if (charRes?.ok) {
      const cj: any = await charRes.json().catch(() => null);
      for (const item of cj?.data || []) {
        add(item?.images?.jpg?.image_url || item?.images?.webp?.image_url, String(item?.name || animeQuery));
      }
    }
    if (animeRes?.ok) {
      const aj: any = await animeRes.json().catch(() => null);
      for (const item of aj?.data || []) {
        add(
          item?.images?.jpg?.large_image_url || item?.images?.webp?.large_image_url,
          String(item?.title || animeQuery)
        );
      }
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

async function searchItunesMusicArtwork(
  plan: ImageSearchPlan,
  displayTheme: string
): Promise<DiscoveredWebImage[]> {
  try {
    if (plan.isAnime) return [];
    // Query iTunes for bands, K-Pop, singers, or custom non-landscape topics (strictly filtered by artist/album match)
    const nonMusicGeneric = /\b(landscape|mountain|beach|volcano|ocean|aurora|pyramid|knight|castle|wormhole|forest|cat|wolf|supercar)\b/i;
    if (nonMusicGeneric.test(plan.canonicalQuery) && !/\b(concert|band|music|guitar|k-?pop|bts|rush|stray|blackpink)\b/i.test(plan.canonicalQuery)) {
      return [];
    }
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(plan.canonicalQuery)}&media=music&entity=album&limit=8`;
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const out: DiscoveredWebImage[] = [];
    const seen = new Set<string>();
    for (const item of data?.results || []) {
      const artist = String(item?.artistName || '');
      const album = String(item?.collectionName || '');
      if (computeRelevanceScore(`${artist} ${album}`, plan) < 2) continue;
      const art = String(item?.artworkUrl100 || '').replace(/100x100bb/i, '1000x1000bb');
      if (!isValidExternalImageUrl(art) || seen.has(art)) continue;
      seen.add(art);
      out.push({
        url: art,
        source: 'itunes',
        sourceLabel: '🎵 Apple Music HD',
        theme: displayTheme,
        title: `${artist} - ${album}`,
        isGenerated: false,
      });
    }
    return out.slice(0, 6);
  } catch {
    return [];
  }
}

/**
 * Gathers & interleaves candidate buckets across ALL global web image sources for a single ImageSearchPlan.
 */
async function gatherCandidatesForPlan(
  plan: ImageSearchPlan,
  offset: number,
  displayTheme: string,
  multiTheme: boolean
): Promise<DiscoveredWebImage[]> {
  const [
    wallhavenPrimary,
    wallhavenSecondary,
    wikipediaResults,
    anilistResults,
    jikanResults,
    safebooruResults,
    pinterestVerified,
    bingVerified,
    ddgVerified,
    redditVerified,
    itunesVerified,
    flickrVerified,
    openverseVerified,
    wikimediaVerified,
  ] = await Promise.all([
    searchWallhavenImages(plan.canonicalQuery, offset, displayTheme, plan),
    multiTheme && plan.secondaryQuery !== plan.canonicalQuery
      ? searchWallhavenImages(plan.secondaryQuery, offset, displayTheme, plan)
      : Promise.resolve([]),
    searchWikipediaImages(plan, displayTheme),
    plan.isAnime && plan.animeName ? searchAniListAnimeImages(plan.animeName, displayTheme) : Promise.resolve([]),
    plan.isAnime && plan.animeName ? searchJikanAnimeImages(plan.animeName, displayTheme) : Promise.resolve([]),
    plan.isAnime ? searchSafebooruAnimeImages(plan, offset, displayTheme) : Promise.resolve([]),
    searchBingCardsVerified(plan.canonicalQuery, offset, true, plan, displayTheme),
    searchBingCardsVerified(plan.canonicalQuery, offset, false, plan, displayTheme),
    searchDuckDuckGoImages(plan.canonicalQuery, plan, displayTheme),
    searchRedditImages(plan, displayTheme),
    searchItunesMusicArtwork(plan, displayTheme),
    searchFlickrVerified(plan, displayTheme),
    searchOpenverseVerified(plan, offset, displayTheme),
    searchWikimediaVerified(plan, offset, displayTheme),
  ]);

  const buckets: DiscoveredWebImage[][] = plan.isAnime
    ? [
        anilistResults,
        wallhavenPrimary,
        pinterestVerified,
        jikanResults,
        ddgVerified,
        wallhavenSecondary,
        safebooruResults,
        bingVerified,
        redditVerified,
        openverseVerified,
      ]
    : [
        wallhavenPrimary,
        pinterestVerified,
        ddgVerified,
        bingVerified,
        wikipediaResults,
        redditVerified,
        itunesVerified,
        wallhavenSecondary,
        wikimediaVerified,
        flickrVerified,
        openverseVerified,
      ];

  const merged: DiscoveredWebImage[] = [];
  const seen = new Set<string>();
  let round = 0;
  while (merged.length < 34 && round < 20) {
    let added = false;
    for (const bucket of buckets) {
      if (round < bucket.length) {
        const item = bucket[round];
        if (item && !seen.has(item.url) && isValidExternalImageUrl(item.url)) {
          seen.add(item.url);
          merged.push(item);
          added = true;
        }
      }
    }
    if (!added && round > 12) break;
    round++;
  }
  return merged;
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
  if (/zero|anime|franxx|cyber|neon|matrix|city|oras|tokyo|tech|hack|bts|stray|rush|kpop/.test(lower)) motif = 'cybercity';
  else if (/space|spatiu|galax|cosmos|stele|planeta|portal|black\s*hole/.test(lower)) motif = 'cosmos';
  else if (/ocean|abis|mare|apa|valuri|beach|tropical/.test(lower)) motif = 'ocean';
  else if (/car|masin|supercar|ferrari|porsche|speed|jdm|moto/.test(lower)) motif = 'supercar';
  else if (/dragon|foc|lava|vulcan|phoenix/.test(lower)) motif = 'flame';

  if (options.aiClient && variant === 0) {
    const clientKey =
      String((options.aiClient as any)?.apiKey || (options.aiClient as any)?.options?.apiKey || (options.aiClient as any)?._apiKey || '').trim();
    let activeGeminiKey = clientKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!activeGeminiKey) {
      for (let i = 1; i <= 10; i++) {
        const k = (process.env[`GEMINI_API_KEY_${i}`] || '').trim();
        if (k) {
          activeGeminiKey = k;
          break;
        }
      }
    }
    if (!activeGeminiKey) activeGeminiKey = 'primary';
    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-3.8-flash']) {
      if (!isKeyAvailable('gemini', modelName, activeGeminiKey)) continue;
      const motifPrompt = `For artwork theme "${theme}", reply ONLY one JSON object like {"motif":"mountains|cybercity|cosmos|ocean|supercar|flame","accent":"#10B981"}.`;
      try {
        const resp = await Promise.race([
          options.aiClient.models.generateContent({
            model: modelName,
            contents: motifPrompt,
          }),
          new Promise<null>((r) => setTimeout(() => r(null), 2200)),
        ]);
        const rawTxt = resp?.text || '';
        recordKeyUsage('gemini', modelName, activeGeminiKey, estimateTokensFromStrings(motifPrompt, rawTxt));
        const jsonMatch = rawTxt.match(/\{[\s\S]*?\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (typeof parsed.motif === 'string') motif = parsed.motif;
          if (/^#[0-9A-Fa-f]{6}$/.test(parsed.accent || '')) {
            chosen = { ...chosen, accent: parsed.accent };
          }
          break;
        }
      } catch (err: any) {
        recordKeyUsage('gemini', modelName, activeGeminiKey, estimateTokensFromStrings(motifPrompt, ''));
        const msg = String(err?.message || err);
        if (/429|quota|rate|resource_exhausted/i.test(msg)) {
          recordKeyCooldown('gemini', modelName, activeGeminiKey, 'HTTP 429', 60);
        } else if (/\b(401|403)\b|api_key_invalid|permission_denied|unauthorized/i.test(msg)) {
          recordKeyCooldown('gemini', modelName, activeGeminiKey, 'HTTP 401/403', 300);
        }
        if (msg.includes('404') || msg.includes('NOT_FOUND')) {
          continue;
        }
        break;
      }
    }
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
    const safeCheck = await validateSafePublicUrl(cleanUrl);
    if (!safeCheck.ok) {
      throw new Error(`URL imagine respins (protecție adrese private/interne): ${safeCheck.reason || 'adresă nepermisă'}`);
    }
    const maxBytes = MAX_IMAGE_PROXY_BYTES;
    const u = new URL(cleanUrl);
    const res = await fetch(cleanUrl, {
      redirect: 'manual',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: `${u.protocol}//${u.host}/`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const contentLen = Number(res.headers.get('content-length') || 0);
      if (Number.isFinite(contentLen) && contentLen > maxBytes) {
        throw new Error(`Imagine prea mare (${Math.round(contentLen / (1024 * 1024))}MB > limită 10MB).`);
      }
      const ctype = String(res.headers.get('content-type') || '').toLowerCase();
      if (!ctype.includes('text/html') && !ctype.includes('application/json')) {
        const chunks: Buffer[] = [];
        let total = 0;
        if (res.body && typeof (res.body as any).getReader === 'function') {
          const reader = (res.body as ReadableStream<Uint8Array>).getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                total += value.byteLength;
                if (total > maxBytes) {
                  await reader.cancel().catch(() => {});
                  throw new Error('Imagine prea mare (depășește limita de 10MB).');
                }
                chunks.push(Buffer.from(value));
              }
            }
          } finally {
            reader.releaseLock();
          }
        } else {
          const arrBuf = Buffer.from(await res.arrayBuffer());
          if (arrBuf.length > maxBytes) {
            throw new Error('Imagine prea mare (depășește limita de 10MB).');
          }
          chunks.push(arrBuf);
          total = arrBuf.length;
        }
        const rawBuf = Buffer.concat(chunks, total);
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
 * Primary multi-source web image discovery guided by Global AIs:
 * - Resolves exact subject (and supports multi-band / composite queries like "Big Time Rush + BTS + Stray Kids")
 * - Queries Wallhaven HD, Wikipedia, AniList, Safebooru, Pinterest 📌, Bing/Google (strictly title-verified),
 *   Flickr, Openverse, and Wikimedia Commons
 * - HTTP-verifies external image URLs so broken/403/HTML links are removed
 * - Automatically invokes `runWorldAiSwarm` ("cu toți AI") to auto-repair sparse/off-topic results!
 */
export async function searchWebImagesMultiSource(options: {
  query: string;
  offset?: number;
  count?: number;
  excludeUrls?: string[];
  multiTheme?: boolean;
  verifyHttp?: boolean;
  autoRepairWithAi?: boolean;
  aiClient?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
}): Promise<MultiSourceImageSearchResult> {
  const cleanQuery = String(options.query || 'mountain sunset landscape').trim() || 'mountain sunset landscape';
  const offset = Number(options.offset || 0);
  const targetCount = Math.max(1, Math.min(20, Number(options.count || 10)));
  const excludeSet = new Set((options.excludeUrls || []).map((u) => String(u).trim()));
  const multiTheme = options.multiTheme !== false;
  const shouldVerifyHttp = options.verifyHttp !== false;
  const shouldAutoRepair = options.autoRepairWithAi !== false;

  // Check if the query combines multiple subjects (known OR custom e.g. "Linkin Park + Imagine Dragons")
  const compositeParts = matchCompositePresets(cleanQuery);

  let primaryPlan: ImageSearchPlan;
  let themesQueried: string[];
  let mergedCandidates: DiscoveredWebImage[] = [];

  if (compositeParts.length >= 2) {
    const subPlans: ImageSearchPlan[] = await Promise.all(
      compositeParts.map(async (item) => {
        if (item.preset) {
          return {
            ...item.preset,
            enginesConsulted: ['Multi-Subject AI Lock', 'Parallel Group Interleave'],
          };
        }
        return resolveImageSearchPlanWithGlobalAIs({
          query: item.rawPart,
          aiClient: options.aiClient,
          unavailableIds: options.unavailableIds,
        });
      })
    );
    primaryPlan = {
      canonicalQuery: subPlans.map((p) => p.canonicalQuery).join(' + '),
      secondaryQuery: subPlans.map((p) => p.secondaryQuery).join(' + '),
      requiredKeywords: Array.from(new Set(subPlans.flatMap((p) => p.requiredKeywords))).slice(0, 20),
      isAnime: subPlans.every((p) => p.isAnime),
      flickrTags: subPlans.map((p) => p.canonicalQuery).join(','),
      enginesConsulted: Array.from(new Set(['Multi-Subject Global AI', ...subPlans.flatMap((p) => p.enginesConsulted)])),
      matchedPresetId: subPlans.every((p) => Boolean(p.matchedPresetId)) ? 'composite_preset' : undefined,
    };
    themesQueried = subPlans.map((p) => p.canonicalQuery);

    // Search each sub-subject in parallel across ALL web sources and interleave 1-by-1 so ALL requested groups appear!
    const perSubjectLists = await Promise.all(
      subPlans.map((sp) => gatherCandidatesForPlan(sp, offset, sp.canonicalQuery, multiTheme))
    );
    const seen = new Set<string>(excludeSet);
    let round = 0;
    while (mergedCandidates.length < 38 && round < 20) {
      let added = false;
      for (const list of perSubjectLists) {
        if (round < list.length) {
          const item = list[round];
          if (item && !seen.has(item.url)) {
            seen.add(item.url);
            mergedCandidates.push(item);
            added = true;
          }
        }
      }
      if (!added && round > 10) break;
      round++;
    }
  } else {
    primaryPlan = await resolveImageSearchPlanWithGlobalAIs({
      query: cleanQuery,
      aiClient: options.aiClient,
      unavailableIds: options.unavailableIds,
    });
    themesQueried =
      multiTheme && primaryPlan.secondaryQuery.toLowerCase() !== primaryPlan.canonicalQuery.toLowerCase()
        ? [primaryPlan.canonicalQuery, primaryPlan.secondaryQuery]
        : [primaryPlan.canonicalQuery];

    const rawCandidates = await gatherCandidatesForPlan(primaryPlan, offset, cleanQuery, multiTheme);
    mergedCandidates = rawCandidates.filter((c) => !excludeSet.has(c.url));
  }

  let verifiedPool: DiscoveredWebImage[] = mergedCandidates;
  let droppedBrokenCount = 0;

  if (shouldVerifyHttp && mergedCandidates.length > 0) {
    const check = await filterVerifiedCandidates(mergedCandidates, targetCount);
    verifiedPool = check.verified;
    droppedBrokenCount += check.droppedCount;
  } else {
    verifiedPool = mergedCandidates.slice(0, targetCount);
  }

  // Automatic Global Multi-AI Swarm Verification & Repair Loop ("cu toți AI global"):
  // Triggers whenever fewer than min(7, targetCount) verified images came back OR for explicit custom/new theme checks.
  let aiRepaired = false;
  let repairNotes: string | undefined;

  const needsRepair =
    verifiedPool.length < Math.min(7, targetCount) ||
    (!primaryPlan.matchedPresetId && verifiedPool.length < targetCount);

  if (shouldAutoRepair && needsRepair) {
    try {
      const aiPlan = await resolveImageSearchPlanWithGlobalAIs({
        query: cleanQuery,
        aiClient: options.aiClient,
        unavailableIds: options.unavailableIds,
        forceAiSwarm: true,
      });

      const repairedRaw = await gatherCandidatesForPlan(aiPlan, offset + 1, cleanQuery, true);
      const existingUrls = new Set<string>([...excludeSet, ...verifiedPool.map((v) => v.url)]);
      const unseenRepaired = repairedRaw.filter((c) => !existingUrls.has(c.url));

      let repairedVerified: DiscoveredWebImage[] = unseenRepaired;
      if (shouldVerifyHttp && unseenRepaired.length > 0) {
        const repairCheck = await filterVerifiedCandidates(unseenRepaired, targetCount - verifiedPool.length);
        repairedVerified = repairCheck.verified;
        droppedBrokenCount += repairCheck.droppedCount;
      }

      if (repairedVerified.length > 0) {
        verifiedPool = [...verifiedPool, ...repairedVerified].slice(0, targetCount);
        aiRepaired = true;
        repairNotes = `Toți AI Global (${aiPlan.enginesConsulted.join(', ')}) au verificat și reparat căutarea via "${aiPlan.canonicalQuery}" (+${repairedVerified.length} poze HTTP verificate).`;
        primaryPlan = {
          ...aiPlan,
          enginesConsulted: Array.from(new Set([...primaryPlan.enginesConsulted, ...aiPlan.enginesConsulted])),
        };
        themesQueried = Array.from(new Set([...themesQueried, aiPlan.canonicalQuery]));
      } else {
        aiRepaired = aiPlan.enginesConsulted.length > 0;
        repairNotes = `Toți AI Global (${aiPlan.enginesConsulted.join(', ')}) au verificat subiectul "${aiPlan.canonicalQuery}".`;
        primaryPlan = {
          ...aiPlan,
          enginesConsulted: Array.from(new Set([...primaryPlan.enginesConsulted, ...aiPlan.enginesConsulted])),
        };
      }
    } catch {}
  }

  const selected: DiscoveredWebImage[] = verifiedPool.slice(0, targetCount);
  const verifiedHttpCount = selected.filter((s) => !s.isGenerated).length;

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
    animeDb: selected.filter((x) => x.source === 'anilist' || x.source === 'jikan' || x.source === 'safebooru').length,
    googleBing: selected.filter((x) => x.source === 'google_bing').length,
    duckduckgo: selected.filter((x) => x.source === 'duckduckgo').length,
    reddit: selected.filter((x) => x.source === 'reddit').length,
    itunes: selected.filter((x) => x.source === 'itunes').length,
    flickr: selected.filter((x) => x.source === 'flickr').length,
    openverse: selected.filter((x) => x.source === 'openverse').length,
    wikimedia: selected.filter((x) => x.source === 'wikimedia').length,
    wikipedia: selected.filter((x) => x.source === 'wikipedia').length,
    created: selected.filter((x) => x.source === 'generated').length,
  };

  return {
    images: selected,
    urls: selected.map((x) => x.url),
    sourceCounts,
    themesQueried,
    enginesConsulted: primaryPlan.enginesConsulted,
    resolvedPlan: primaryPlan,
    usedFallbackCreation,
    aiRepaired,
    repairNotes,
    verifiedHttpCount,
    droppedBrokenCount,
  };
}

/**
 * Verifies a list of avatar themes end-to-end against real external image sources,
 * drops broken URLs, runs Multi-AI repair if needed, and returns an honest per-theme audit report.
 */
export async function verifyAndRepairThemeList(options: {
  themes: Array<{ id: string; label: string; query: string }>;
  aiClient?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
  countPerTheme?: number;
  concurrency?: number;
}): Promise<{
  totalThemes: number;
  passedCount: number;
  repairedCount: number;
  partialCount: number;
  failedCount: number;
  results: ThemeAuditItem[];
}> {
  const countPerTheme = Math.max(3, Math.min(10, Number(options.countPerTheme || 6)));
  const concurrency = Math.max(1, Math.min(6, Number(options.concurrency || 4)));
  const themes = options.themes || [];
  const results: ThemeAuditItem[] = new Array(themes.length);

  let cursor = 0;
  async function worker() {
    while (cursor < themes.length) {
      const idx = cursor++;
      const t = themes[idx];
      const t0 = Date.now();
      try {
        const res = await searchWebImagesMultiSource({
          query: t.query,
          count: countPerTheme,
          multiTheme: true,
          verifyHttp: true,
          autoRepairWithAi: true,
          aiClient: options.aiClient,
          unavailableIds: options.unavailableIds,
        });

        const webCount = res.verifiedHttpCount;
        const createdCount = res.sourceCounts.created;

        let status: ThemeAuditItem['status'] = 'failed';
        if (webCount >= Math.min(4, countPerTheme)) {
          status = res.aiRepaired ? 'repaired' : 'passed';
        } else if (webCount >= 1) {
          status = 'partial';
        }

        results[idx] = {
          id: t.id,
          label: t.label,
          query: t.query,
          resolvedSubject: res.resolvedPlan.canonicalQuery,
          themesQueried: res.themesQueried,
          verifiedWebCount: webCount,
          createdFallbackCount: createdCount,
          droppedBrokenCount: res.droppedBrokenCount,
          aiRepaired: res.aiRepaired,
          repairNotes: res.repairNotes,
          enginesConsulted: res.enginesConsulted,
          sampleUrls: res.images.filter((i) => !i.isGenerated).slice(0, 3).map((i) => i.url),
          status,
          durationMs: Date.now() - t0,
        };
      } catch (err: any) {
        results[idx] = {
          id: t.id,
          label: t.label,
          query: t.query,
          resolvedSubject: t.query,
          themesQueried: [t.query],
          verifiedWebCount: 0,
          createdFallbackCount: countPerTheme,
          droppedBrokenCount: 0,
          aiRepaired: false,
          repairNotes: err?.message || 'Verification exception',
          enginesConsulted: [],
          sampleUrls: [],
          status: 'failed',
          durationMs: Date.now() - t0,
        };
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return {
    totalThemes: results.length,
    passedCount: results.filter((r) => r.status === 'passed').length,
    repairedCount: results.filter((r) => r.status === 'repaired').length,
    partialCount: results.filter((r) => r.status === 'partial').length,
    failedCount: results.filter((r) => r.status === 'failed').length,
    results,
  };
}
