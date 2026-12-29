import { getSetting, setSetting } from '../db/settings.ts';
import { saveSafeLocalFallbackSnapshot, loadSafeLocalFallbackSnapshot } from './memoryManager.ts';

export interface MusicTrackItem {
  id: string;
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl?: string;
  verified?: boolean;
  addedAt?: string;
}

export interface MusicSearchResult {
  found: boolean;
  verified?: boolean;
  source?: 'youtube_api' | 'youtube_oembed' | 'verified_catalog' | 'none';
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl: string;
  alternatives?: Array<{ title: string; artist: string; url: string }>;
  message: string;
}

interface VerifiedTrackCandidate {
  videoId: string;
  title: string;
  artist: string;
}

const VALID_YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_MUSIC_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

// Known verified fallback catalog (used only for fast offline/sync checks or when network is unavailable)
const KNOWN_TRACKS: Array<{ queryMatch: RegExp; title: string; artist: string; youtubeId: string }> = [
  {
    queryMatch: /samsara.*tiki|tiki.*taka|metaboy.*tiki/i,
    title: 'Tiki Taka',
    artist: 'Samsara x MetaBoy',
    youtubeId: 'y6120QOlsfU',
  },
  {
    queryMatch: /^samsara$/i,
    title: 'Samsara',
    artist: 'KSHMR & DallasK',
    youtubeId: 'xPjF2A1V_5Y',
  },
  {
    queryMatch: /wake.*up.*sky|gucci.*mane.*bruno/i,
    title: 'Wake Up in the Sky',
    artist: 'Gucci Mane, Bruno Mars, Kodak Black',
    youtubeId: 'm4_9TFeMfJE',
  },
];

function isSafeOfficialYouTubeUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return u.protocol === 'https:' && ALLOWED_MUSIC_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function buildOfficialUrls(videoId: string): { officialUrl: string; musicUrl: string } {
  const safeId = VALID_YOUTUBE_ID.test(videoId) ? videoId : '';
  return {
    officialUrl: safeId ? `https://www.youtube.com/watch?v=${safeId}` : '',
    musicUrl: safeId ? `https://music.youtube.com/watch?v=${safeId}` : '',
  };
}

function tokenizeQuery(input: string): string[] {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

function scoreCandidateRelevance(query: string, title: string, artist: string): number {
  const qTokens = tokenizeQuery(query);
  if (qTokens.length === 0) return 0;
  const hay = `${title} ${artist}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  let hits = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok)) hits++;
  }
  return hits / qTokens.length;
}

function cleanArtistFromChannel(channel: string): string {
  return String(channel || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim() || 'Necunoscut';
}

function splitArtistTitle(rawTitle: string, fallbackArtist: string): { title: string; artist: string } {
  const clean = String(rawTitle || '').trim();
  const m = clean.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  if (m && m[1].trim().length >= 2 && m[2].trim().length >= 2) {
    return {
      artist: m[1].trim(),
      title:
        m[2]
          .replace(/\s*\(\s*(?:official|music|video|audio|lyric|lyrics|mv|visualizer|hd|4k)[^)]*\)/gi, '')
          .trim() || m[2].trim(),
    };
  }
  return {
    title: clean,
    artist: cleanArtistFromChannel(fallbackArtist),
  };
}

function lookupCatalog(query: string): MusicSearchResult | null {
  for (const track of KNOWN_TRACKS) {
    if (track.queryMatch.test(query)) {
      const { officialUrl, musicUrl } = buildOfficialUrls(track.youtubeId);
      return {
        found: true,
        verified: true,
        source: 'verified_catalog',
        title: track.title,
        artist: track.artist,
        officialUrl,
        musicUrl,
        alternatives: [
          { title: `${track.title} (Official Audio)`, artist: track.artist, url: officialUrl },
          { title: `${track.title} (YouTube Music)`, artist: track.artist, url: musicUrl },
        ],
        message: `🎵 ${track.artist} — ${track.title}\n▶️ YouTube: ${officialUrl}\n🎧 YouTube Music: ${musicUrl}`,
      };
    }
  }
  return null;
}

function findClosestCatalogAlternatives(query: string): Array<{ title: string; artist: string; url: string }> {
  const scored = KNOWN_TRACKS.map((t) => ({
    track: t,
    score: scoreCandidateRelevance(query, t.title, t.artist),
  }))
    .filter((x) => x.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return scored.map(({ track }) => ({
    title: track.title,
    artist: track.artist,
    url: `https://www.youtube.com/watch?v=${track.youtubeId}`,
  }));
}

/**
 * Sincron: verifică doar catalogul verificat local.
 * Pentru rezultate necunoscute întoarce CINSTIT found: false (niciodată linkuri inventate sau found mereu true).
 */
export function searchOfficialMusic(rawQuery: string): MusicSearchResult {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return {
      found: false,
      verified: false,
      source: 'none',
      title: '',
      artist: '',
      officialUrl: '',
      musicUrl: '',
      message: 'Specifică numele piesei sau artistului (ex: /muzica Samsara x MetaBoy - Tiki Taka).',
    };
  }

  const catalogHit = lookupCatalog(query);
  if (catalogHit) return catalogHit;

  const alternatives = findClosestCatalogAlternatives(query);
  const altText =
    alternatives.length > 0
      ? `\n\nVariante apropiate:\n${alternatives.map((a, i) => `${i + 1}. ${a.artist} — ${a.title} (${a.url})`).join('\n')}`
      : '';

  return {
    found: false,
    verified: false,
    source: 'none',
    title: '',
    artist: '',
    officialUrl: '',
    musicUrl: '',
    alternatives,
    message: `Negăsit: nu am găsit un link oficial verificat pentru "${query}".${altText}`,
  };
}

async function fetchYouTubeOEmbed(
  videoId: string,
  fetchFn: typeof fetch
): Promise<{ title: string; author: string } | null> {
  if (!VALID_YOUTUBE_ID.test(videoId)) return null;
  const target = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(target)}&format=json`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetchFn(oembedUrl, {
      method: 'GET',
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const title = String(data?.title || '').trim();
    const author = String(data?.author_name || '').trim();
    if (!title) return null;
    return { title, author };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchViaYouTubeApi(
  query: string,
  apiKey: string,
  fetchFn: typeof fetch
): Promise<VerifiedTrackCandidate[]> {
  const url =
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=4` +
    `&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetchFn(url, { method: 'GET', signal: ctrl.signal });
    if (!res.ok) return [];
    const data: any = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    const out: VerifiedTrackCandidate[] = [];
    for (const it of items) {
      const vid = String(it?.id?.videoId || '').trim();
      if (!VALID_YOUTUBE_ID.test(vid)) continue;
      const parsed = splitArtistTitle(
        String(it?.snippet?.title || ''),
        String(it?.snippet?.channelTitle || '')
      );
      out.push({ videoId: vid, title: parsed.title, artist: parsed.artist });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchViaYouTubeHtml(
  query: string,
  fetchFn: typeof fetch
): Promise<VerifiedTrackCandidate[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%253D%253D`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetchFn(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AlexiaMusicLookup/1.0)',
        'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const m = html.match(/var ytInitialData = (\{.+?\});<\/script>/s);
    if (!m) return [];
    const json: any = JSON.parse(m[1]);
    const sections: any[] =
      json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const out: VerifiedTrackCandidate[] = [];
    const seen = new Set<string>();
    for (const sec of sections) {
      const items: any[] = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item?.videoRenderer;
        const vid = String(vr?.videoId || '').trim();
        if (!vid || !VALID_YOUTUBE_ID.test(vid) || seen.has(vid)) continue;
        seen.add(vid);
        const rawTitle =
          vr?.title?.runs?.map((r: any) => r?.text || '').join('') ||
          vr?.title?.simpleText ||
          '';
        const channel =
          vr?.ownerText?.runs?.[0]?.text ||
          vr?.longBylineText?.runs?.[0]?.text ||
          vr?.shortBylineText?.runs?.[0]?.text ||
          '';
        if (!rawTitle) continue;
        const parsed = splitArtistTitle(rawTitle, channel);
        out.push({ videoId: vid, title: parsed.title, artist: parsed.artist });
        if (out.length >= 4) return out;
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Căutare muzicală REALĂ online:
 * 1. Caută prin YouTube Data API (dacă există YOUTUBE_API_KEY în Secrets) sau pagina publică YouTube.
 * 2. Verifică linkul oficial prin YouTube oEmbed (titlu și artist reali).
 * 3. Dacă piesa nu există sau nu corespunde, întoarce CINSTIT found: false și cel mult 3 variante apropiate.
 */
export async function searchOfficialMusicAsync(
  rawQuery: string,
  opts?: { fetchImpl?: typeof fetch; allowCatalogFallback?: boolean }
): Promise<MusicSearchResult> {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return {
      found: false,
      verified: false,
      source: 'none',
      title: '',
      artist: '',
      officialUrl: '',
      musicUrl: '',
      message: 'Specifică numele piesei sau artistului (ex: /muzica Samsara x MetaBoy - Tiki Taka).',
    };
  }

  const fetchFn = opts?.fetchImpl || globalThis.fetch;
  const allowCatalogFallback = opts?.allowCatalogFallback !== false;

  const apiKey = String(process.env.YOUTUBE_API_KEY || '').trim();
  let candidates: VerifiedTrackCandidate[] = [];
  let searchSource: 'youtube_api' | 'youtube_oembed' = 'youtube_oembed';

  if (apiKey) {
    candidates = await searchViaYouTubeApi(query, apiKey, fetchFn);
    if (candidates.length > 0) searchSource = 'youtube_api';
  }
  if (candidates.length === 0) {
    candidates = await searchViaYouTubeHtml(query, fetchFn);
  }

  if (candidates.length > 0) {
    const scored = candidates
      .map((c) => ({
        candidate: c,
        score: scoreCandidateRelevance(query, c.title, c.artist),
      }))
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (best.score >= 0.45) {
      const oembed = await fetchYouTubeOEmbed(best.candidate.videoId, fetchFn);
      if (oembed) {
        const verifiedParsed = splitArtistTitle(oembed.title, oembed.author);
        const { officialUrl, musicUrl } = buildOfficialUrls(best.candidate.videoId);
        const alternatives = scored.slice(0, 3).map((s) => ({
          title: s.candidate.title,
          artist: s.candidate.artist,
          url: `https://www.youtube.com/watch?v=${s.candidate.videoId}`,
        }));
        return {
          found: true,
          verified: true,
          source: searchSource,
          title: verifiedParsed.title,
          artist: verifiedParsed.artist,
          officialUrl,
          musicUrl,
          alternatives,
          message: `🎵 ${verifiedParsed.artist} — ${verifiedParsed.title}\n▶️ YouTube (verificat): ${officialUrl}\n🎧 YouTube Music: ${musicUrl}`,
        };
      }
    }

    // Nu am găsit o potrivire clară verificată: întoarcem cinstit negăsit + max 3 variante apropiate
    const closeAlts = scored
      .filter((s) => s.score >= 0.2)
      .slice(0, 3)
      .map((s) => ({
        title: s.candidate.title,
        artist: s.candidate.artist,
        url: `https://www.youtube.com/watch?v=${s.candidate.videoId}`,
      }));

    return {
      found: false,
      verified: false,
      source: 'none',
      title: '',
      artist: '',
      officialUrl: '',
      musicUrl: '',
      alternatives: closeAlts,
      message:
        closeAlts.length > 0
          ? `Negăsit exact pentru "${query}". Variante apropiate pe YouTube:\n${closeAlts
              .map((a, i) => `${i + 1}. ${a.artist} — ${a.title}\n   ▶️ ${a.url}`)
              .join('\n')}`
          : `Negăsit: nu am găsit o piesă oficială verificată pentru "${query}" pe YouTube.`,
    };
  }

  // Fallback doar către catalogul verificat local (niciodată URL-uri inventate)
  if (allowCatalogFallback) {
    const catalogHit = lookupCatalog(query);
    if (catalogHit) return catalogHit;
  }

  return searchOfficialMusic(query);
}

export function sanitizeUserIdForStorage(userId: string): string {
  return String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'default';
}

export async function getMusicFavorites(userId: string = 'default'): Promise<MusicTrackItem[]> {
  const safeId = sanitizeUserIdForStorage(userId);
  const storageKey = `user_music_favorites_${safeId}`;
  let list: any = null;
  try {
    const raw = await getSetting(storageKey);
    if (raw) list = JSON.parse(raw);
  } catch {}

  if (!Array.isArray(list)) {
    const snap = loadSafeLocalFallbackSnapshot<MusicTrackItem[]>(process.cwd(), storageKey);
    if (snap.ok && Array.isArray(snap.payload)) list = snap.payload;
  }

  return Array.isArray(list) ? list : [];
}

export async function addMusicFavorite(
  userId: string = 'default',
  trackOrQuery: string | { title: string; artist?: string; url?: string }
): Promise<{ ok: boolean; favorites: MusicTrackItem[]; item?: MusicTrackItem; message: string }> {
  const current = await getMusicFavorites(userId);
  let item: MusicTrackItem;

  if (typeof trackOrQuery === 'string') {
    const search = await searchOfficialMusicAsync(trackOrQuery);
    if (!search.found || !search.officialUrl || !isSafeOfficialYouTubeUrl(search.officialUrl)) {
      return {
        ok: false,
        favorites: current,
        message: search.message || `Negăsit: nu am putut verifica un link oficial pentru "${trackOrQuery}".`,
      };
    }
    item = {
      id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: search.title,
      artist: search.artist || 'Necunoscut',
      officialUrl: search.officialUrl,
      musicUrl: search.musicUrl,
      verified: Boolean(search.verified),
      addedAt: new Date().toISOString(),
    };
  } else {
    const cleanTitle = String(trackOrQuery.title || '').trim();
    if (!cleanTitle) {
      return {
        ok: false,
        favorites: current,
        message: 'Titlul melodiei lipsește.',
      };
    }
    const candidateUrl = String(trackOrQuery.url || '').trim();
    if (candidateUrl && !isSafeOfficialYouTubeUrl(candidateUrl)) {
      return {
        ok: false,
        favorites: current,
        message: 'Doar linkurile oficiale YouTube sau YouTube Music sunt acceptate la favorite.',
      };
    }
    item = {
      id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      artist: String(trackOrQuery.artist || 'Necunoscut').trim() || 'Necunoscut',
      officialUrl: candidateUrl,
      verified: Boolean(candidateUrl),
      addedAt: new Date().toISOString(),
    };
  }

  // Deduplicate
  const existingIdx = current.findIndex(
    (x) => x.title.toLowerCase() === item.title.toLowerCase() && x.artist.toLowerCase() === item.artist.toLowerCase()
  );
  if (existingIdx !== -1) {
    return {
      ok: true,
      favorites: current,
      item: current[existingIdx],
      message: `Piesa "${current[existingIdx].title}" este deja în favorite.`,
    };
  }

  const updated = [item, ...current].slice(0, 50);
  const safeId = sanitizeUserIdForStorage(userId);
  const storageKey = `user_music_favorites_${safeId}`;
  saveSafeLocalFallbackSnapshot(process.cwd(), storageKey, updated);
  try {
    await setSetting(storageKey, JSON.stringify(updated));
  } catch {}

  return {
    ok: true,
    favorites: updated,
    item,
    message: `✅ Melodia "${item.artist} — ${item.title}" a fost adăugată la favorite!`,
  };
}

export async function removeMusicFavorite(
  userId: string = 'default',
  trackIdOrTitle: string
): Promise<{ ok: boolean; favorites: MusicTrackItem[]; message: string }> {
  const current = await getMusicFavorites(userId);
  const needle = String(trackIdOrTitle || '').trim().toLowerCase();
  const updated = current.filter(
    (x) => x.id !== trackIdOrTitle && x.title.toLowerCase() !== needle && `${x.artist} - ${x.title}`.toLowerCase() !== needle
  );

  if (updated.length === current.length) {
    return {
      ok: false,
      favorites: current,
      message: `Piesa "${trackIdOrTitle}" nu a fost găsită în favorite.`,
    };
  }

  const safeId = sanitizeUserIdForStorage(userId);
  const storageKey = `user_music_favorites_${safeId}`;
  saveSafeLocalFallbackSnapshot(process.cwd(), storageKey, updated);
  try {
    await setSetting(storageKey, JSON.stringify(updated));
  } catch {}

  return {
    ok: true,
    favorites: updated,
    message: `🗑️ Melodia a fost scoasă din favorite.`,
  };
}

export function formatFavoritesForTelegram(favorites: MusicTrackItem[]): string {
  if (!favorites || favorites.length === 0) {
    return '🎶 Nu ai nicio melodie în favorite încă.\nAdaugă cu: /adauga_favorita <nume melodie> sau caută cu: /muzica <melodie>.';
  }
  const lines = favorites.map((f, i) => `${i + 1}. 🎵 ${f.artist} — ${f.title}\n   ▶️ ${f.officialUrl}`);
  return `⭐ Melodiile tale favorite (${favorites.length}):\n\n${lines.join('\n\n')}\n\nFolosește: /scoate_favorita <titlu> pentru a elimina o piesă.`;
}
