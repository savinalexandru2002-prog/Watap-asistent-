import { getSetting, setSetting } from '../db/settings.ts';
import { saveSafeLocalFallbackSnapshot, loadSafeLocalFallbackSnapshot } from './memoryManager.ts';

export interface MusicTrackItem {
  id: string;
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl?: string;
  addedAt?: string;
}

export interface MusicSearchResult {
  found: boolean;
  title: string;
  artist: string;
  officialUrl: string;
  musicUrl: string;
  alternatives?: Array<{ title: string; artist: string; url: string }>;
  message: string;
}

// Known official track catalog (popular/frequently requested by owner/class)
const KNOWN_TRACKS: Array<{ queryMatch: RegExp; title: string; artist: string; youtubeId: string }> = [
  {
    queryMatch: /samsara.*tiki|tiki.*taka|metaboy.*tiki/i,
    title: 'Tiki Taka',
    artist: 'Samsara x MetaBoy',
    youtubeId: 'y6120QOlsfU',
  },
  {
    queryMatch: /samsara/i,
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

export function searchOfficialMusic(rawQuery: string): MusicSearchResult {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return {
      found: false,
      title: '',
      artist: '',
      officialUrl: '',
      musicUrl: '',
      message: 'Specifică numele piesei sau artistului (ex: /muzica Samsara x MetaBoy - Tiki Taka).',
    };
  }

  // 1. Check known tracks
  for (const track of KNOWN_TRACKS) {
    if (track.queryMatch.test(query)) {
      const officialUrl = `https://www.youtube.com/watch?v=${track.youtubeId}`;
      const musicUrl = `https://music.youtube.com/watch?v=${track.youtubeId}`;
      return {
        found: true,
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

  // 2. Parse title & artist if provided in "Artist - Title" format
  let artist = 'Necunoscut';
  let title = query;
  if (query.includes(' - ')) {
    const parts = query.split(' - ');
    artist = parts[0].trim();
    title = parts.slice(1).join(' - ').trim();
  } else if (query.includes(' by ')) {
    const parts = query.split(' by ');
    title = parts[0].trim();
    artist = parts[1].trim();
  }

  const encoded = encodeURIComponent(query);
  const officialUrl = `https://www.youtube.com/results?search_query=${encoded}`;
  const musicUrl = `https://music.youtube.com/search?q=${encoded}`;

  return {
    found: true,
    title,
    artist,
    officialUrl,
    musicUrl,
    alternatives: [
      { title: `${title} (Oficial)`, artist, url: officialUrl },
      { title: `${title} (YouTube Music)`, artist, url: musicUrl },
      { title: `${title} (Live / Mix)`, artist, url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query + ' live')}` },
    ],
    message: `🎵 ${artist !== 'Necunoscut' ? `${artist} — ` : ''}${title}\n▶️ Căutare oficială YouTube: ${officialUrl}\n🎧 YouTube Music: ${musicUrl}`,
  };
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
): Promise<{ ok: boolean; favorites: MusicTrackItem[]; item: MusicTrackItem; message: string }> {
  const current = await getMusicFavorites(userId);
  let item: MusicTrackItem;

  if (typeof trackOrQuery === 'string') {
    const search = searchOfficialMusic(trackOrQuery);
    item = {
      id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: search.title || trackOrQuery,
      artist: search.artist || 'Necunoscut',
      officialUrl: search.officialUrl,
      musicUrl: search.musicUrl,
      addedAt: new Date().toISOString(),
    };
  } else {
    item = {
      id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trackOrQuery.title,
      artist: trackOrQuery.artist || 'Necunoscut',
      officialUrl: trackOrQuery.url || `https://www.youtube.com/results?search_query=${encodeURIComponent(trackOrQuery.title)}`,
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
