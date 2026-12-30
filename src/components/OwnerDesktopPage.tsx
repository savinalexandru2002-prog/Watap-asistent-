import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Home,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Terminal,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch.ts';
import { KaliDefenseLabPage } from './KaliDefenseLabPage.tsx';

type DesktopAppId =
  | 'browser'
  | 'notes'
  | 'planner'
  | 'console'
  | 'defense'
  | 'health'
  | 'calculator'
  | 'settings';

type WallpaperId = 'midnight' | 'slate' | 'forest' | 'graphite';

interface DesktopWindowState {
  id: DesktopAppId;
  title: string;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

interface LocalNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

interface PlannerStep {
  id: string;
  title: string;
  specialist: 'Verificare (ieftin)' | 'Analiză cod' | 'Raport final (puternic)';
  brief: string;
  done: boolean;
  report: string;
}

interface ConsoleEntry {
  id: string;
  type: 'cmd' | 'out' | 'err';
  text: string;
}

interface HealthCheckState {
  loading: boolean;
  ok: boolean | null;
  statusCode: number | null;
  latencyMs: number | null;
  checkedAtRo: string | null;
  error: string | null;
}

interface BrowserPage {
  kind: 'home' | 'youtube' | 'wiki' | 'external';
  input: string;
  label: string;
  url?: string;
  videoId?: string;
  wikiTitle?: string;
}

interface YtTrack {
  title: string;
  artist: string;
  url: string;
  videoId: string;
}

interface WikiSearchHit {
  pageid: number;
  title: string;
  snippet: string;
}

interface WikiSummary {
  title: string;
  extract: string;
  url: string;
  thumbnail?: string;
}

const NOTES_STORAGE_KEY = 'owner_desktop_notes_v1';
const PLANNER_STORAGE_KEY = 'owner_desktop_planner_v1';
const WALLPAPER_STORAGE_KEY = 'owner_desktop_wallpaper_v1';

const WALLPAPERS: Record<WallpaperId, { label: string; className: string }> = {
  midnight: {
    label: 'Albastru noapte',
    className:
      'bg-[radial-gradient(circle_at_20%_15%,rgba(30,58,138,0.34),transparent_48%),radial-gradient(circle_at_85%_85%,rgba(15,23,42,0.94),#020617_68%)]',
  },
  slate: {
    label: 'Ardezie',
    className:
      'bg-[radial-gradient(circle_at_75%_18%,rgba(51,65,85,0.45),transparent_50%),linear-gradient(145deg,#0f172a,#1e293b_55%,#0f172a)]',
  },
  forest: {
    label: 'Pădure închisă',
    className:
      'bg-[radial-gradient(circle_at_22%_80%,rgba(6,78,59,0.36),transparent_50%),linear-gradient(155deg,#022c22,#0f172a_62%,#020617)]',
  },
  graphite: {
    label: 'Grafit',
    className:
      'bg-[radial-gradient(circle_at_50%_0%,rgba(63,63,70,0.35),transparent_52%),linear-gradient(180deg,#09090b,#18181b_60%,#09090b)]',
  },
};

const QUICK_BOOKMARKS: Array<{
  id: string;
  label: string;
  url: string;
  note: string;
  mode: 'external' | 'youtube' | 'wiki';
}> = [
  { id: 'google', label: 'Google', url: 'https://www.google.com', note: 'Căutare web', mode: 'external' },
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com', note: 'Player integrat + căutare', mode: 'youtube' },
  { id: 'ytmusic', label: 'YT Music', url: 'https://music.youtube.com', note: 'Muzică oficială', mode: 'external' },
  { id: 'wiki', label: 'Wikipedia', url: 'https://ro.wikipedia.org', note: 'Cititor integrat RO', mode: 'wiki' },
  { id: 'gmail', label: 'Gmail', url: 'https://mail.google.com', note: 'Email Google', mode: 'external' },
  { id: 'maps', label: 'Hărți', url: 'https://maps.google.com', note: 'Google Maps', mode: 'external' },
  { id: 'translate', label: 'Traducere', url: 'https://translate.google.com', note: 'Google Translate', mode: 'external' },
  { id: 'github', label: 'GitHub', url: 'https://github.com', note: 'Proiecte & cod', mode: 'external' },
];

const DEFAULT_NOTES: LocalNote[] = [
  {
    id: 'note-welcome',
    title: 'Bun venit în PC Virtual',
    content:
      'Birou virtual izolat al proprietarului.\n\nAplicații incluse:\n- Browser (YouTube integrat, Wikipedia RO live, linkuri rapide Google / Gmail / Hărți / GitHub)\n- Fișiere & Notițe locale (salvate în browser, export .txt)\n- Planificator Echipă (șef + specialiști cu memorie curată)\n- Consolă sigură (comenzi read-only)\n- Laborator Apărare (audit propriu)\n- Status Server, Calculator & Setări PC',
    updatedAt: 'Astăzi',
  },
];

const DEFAULT_PLANNER_STEPS: PlannerStep[] = [
  {
    id: 'step-1',
    title: 'Verifică starea serverului și a tunelului',
    specialist: 'Verificare (ieftin)',
    brief: 'Confirmă că /api/health răspunde cu 200 și că nu există blocaje active.',
    done: false,
    report: '',
  },
  {
    id: 'step-2',
    title: 'Revizuiește regulile de acces și fișierele sensibile',
    specialist: 'Analiză cod',
    brief: 'Verifică .gitignore, lipsa secretelor în jurnal și separarea conturilor noi.',
    done: false,
    report: '',
  },
  {
    id: 'step-3',
    title: 'Scrie rezumatul scurt pentru proprietar',
    specialist: 'Raport final (puternic)',
    brief: 'Adună doar constatările reale din pașii anteriori și propune reparații mici.',
    done: false,
    report: '',
  },
];

function makeInitialWindows(): Record<DesktopAppId, DesktopWindowState> {
  return {
    browser: {
      id: 'browser',
      title: 'Browser Web',
      open: true,
      minimized: false,
      maximized: false,
      x: 112,
      y: 22,
      w: 760,
      h: 490,
      z: 3,
    },
    notes: {
      id: 'notes',
      title: 'Fișiere & Notițe',
      open: false,
      minimized: false,
      maximized: false,
      x: 140,
      y: 54,
      w: 580,
      h: 390,
      z: 2,
    },
    planner: {
      id: 'planner',
      title: 'Planificator Echipă',
      open: false,
      minimized: false,
      maximized: false,
      x: 168,
      y: 72,
      w: 640,
      h: 430,
      z: 1,
    },
    console: {
      id: 'console',
      title: 'Consolă Sistem (Sigură)',
      open: false,
      minimized: false,
      maximized: false,
      x: 210,
      y: 112,
      w: 560,
      h: 340,
      z: 1,
    },
    defense: {
      id: 'defense',
      title: 'Laborator Apărare (Kali)',
      open: false,
      minimized: false,
      maximized: false,
      x: 72,
      y: 26,
      w: 820,
      h: 490,
      z: 1,
    },
    health: {
      id: 'health',
      title: 'Status Server',
      open: false,
      minimized: false,
      maximized: false,
      x: 310,
      y: 84,
      w: 410,
      h: 290,
      z: 1,
    },
    calculator: {
      id: 'calculator',
      title: 'Calculator',
      open: false,
      minimized: false,
      maximized: false,
      x: 420,
      y: 90,
      w: 310,
      h: 390,
      z: 1,
    },
    settings: {
      id: 'settings',
      title: 'Setări PC',
      open: false,
      minimized: false,
      maximized: false,
      x: 250,
      y: 92,
      w: 430,
      h: 340,
      z: 1,
    },
  };
}

const DESKTOP_SHORTCUTS: Array<{
  id: DesktopAppId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'browser', label: 'Browser', icon: Globe },
  { id: 'notes', label: 'Notițe', icon: FolderOpen },
  { id: 'planner', label: 'Planificator', icon: CheckSquare },
  { id: 'console', label: 'Consolă', icon: Terminal },
  { id: 'defense', label: 'Apărare', icon: Shield },
  { id: 'health', label: 'Status', icon: Activity },
  { id: 'calculator', label: 'Calculator', icon: Calculator },
  { id: 'settings', label: 'Setări PC', icon: Settings },
];

function formatBucharestClock(date: Date): { time: string; dateLabel: string } {
  const time = date.toLocaleTimeString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const dateLabel = date.toLocaleDateString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    day: '2-digit',
    month: 'short',
  });
  return { time, dateLabel };
}

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function extractYouTubeVideoId(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v') || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function toSafeHttpsUrl(raw: string): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  const candidate = /^https?:\/\//i.test(val) ? val : `https://${val}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname.includes('.')) return null;
    // Always upgrade http:// external links to safe scheme when valid
    return parsed.href;
  } catch {
    return null;
  }
}

function stripHtmlTags(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export const OwnerDesktopPage: React.FC = () => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);
  const zCounterRef = useRef<number>(4);
  const dragRef = useRef<{
    id: DesktopAppId;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [windows, setWindows] = useState<Record<DesktopAppId, DesktopWindowState>>(makeInitialWindows);
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [startSearch, setStartSearch] = useState('');
  const [clock, setClock] = useState(() => formatBucharestClock(new Date()));
  const [wallpaper, setWallpaper] = useState<WallpaperId>(() => {
    const saved = loadStoredJson<WallpaperId>(WALLPAPER_STORAGE_KEY, 'midnight');
    return saved in WALLPAPERS ? saved : 'midnight';
  });

  // Browser state
  const [browserHistory, setBrowserHistory] = useState<BrowserPage[]>([
    { kind: 'home', input: '', label: 'Acasă' },
  ]);
  const [browserIndex, setBrowserIndex] = useState(0);
  const [addressInput, setAddressInput] = useState('');
  const [ytQuery, setYtQuery] = useState('');
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytResults, setYtResults] = useState<YtTrack[]>([]);
  const [activeVideo, setActiveVideo] = useState<YtTrack | null>(null);

  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiError, setWikiError] = useState<string | null>(null);
  const [wikiHits, setWikiHits] = useState<WikiSearchHit[]>([]);
  const [wikiArticle, setWikiArticle] = useState<WikiSummary | null>(null);

  // Local Notes state
  const [notes, setNotes] = useState<LocalNote[]>(() =>
    loadStoredJson<LocalNote[]>(NOTES_STORAGE_KEY, DEFAULT_NOTES)
  );
  const [activeNoteId, setActiveNoteId] = useState<string>(() => {
    const loaded = loadStoredJson<LocalNote[]>(NOTES_STORAGE_KEY, DEFAULT_NOTES);
    return loaded[0]?.id ?? DEFAULT_NOTES[0].id;
  });
  const [notesSearch, setNotesSearch] = useState('');
  const [confirmResetNotes, setConfirmResetNotes] = useState(false);

  // Defensive Multi-Agent Planner state
  const [steps, setSteps] = useState<PlannerStep[]>(() =>
    loadStoredJson<PlannerStep[]>(PLANNER_STORAGE_KEY, DEFAULT_PLANNER_STEPS)
  );
  const [plannerFilter, setPlannerFilter] = useState<'all' | 'active' | 'done'>('all');
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepSpecialist, setNewStepSpecialist] =
    useState<PlannerStep['specialist']>('Verificare (ieftin)');
  const [newStepBrief, setNewStepBrief] = useState('');

  // Safe allowlisted console state
  const [consoleInput, setConsoleInput] = useState('');
  const [consoleHistory, setConsoleHistory] = useState<ConsoleEntry[]>([
    {
      id: 'init-1',
      type: 'out',
      text: 'Consolă locală sigură (read-only). Nu rulează shell pe server și nu conține unelte de atac.',
    },
    { id: 'init-2', type: 'out', text: 'Scrie "help" pentru lista de comenzi disponibile.' },
  ]);

  // Live Health state
  const [health, setHealth] = useState<HealthCheckState>({
    loading: false,
    ok: null,
    statusCode: null,
    latencyMs: null,
    checkedAtRo: null,
    error: null,
  });

  // Calculator state
  const [calcDisplay, setCalcDisplay] = useState('0');
  const [calcPrev, setCalcPrev] = useState<number | null>(null);
  const [calcOp, setCalcOp] = useState<'+' | '-' | '*' | '/' | null>(null);
  const [calcFresh, setCalcFresh] = useState(true);

  const currentPage = browserHistory[browserIndex] || browserHistory[0];

  useEffect(() => {
    const timer = window.setInterval(() => setClock(formatBucharestClock(new Date())), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch {}
  }, [notes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(steps));
    } catch {}
  }, [steps]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WALLPAPER_STORAGE_KEY, JSON.stringify(wallpaper));
    } catch {}
  }, [wallpaper]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [consoleHistory]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      const nextX = Math.max(0, Math.min(rect.width - 180, drag.origX + (e.clientX - drag.startX)));
      const nextY = Math.max(0, Math.min(rect.height - 80, drag.origY + (e.clientY - drag.startY)));
      setWindows((prev) => ({
        ...prev,
        [drag.id]: { ...prev[drag.id], x: Math.round(nextX), y: Math.round(nextY) },
      }));
    };
    const onPointerUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const runHealthCheck = async () => {
    setHealth((prev) => ({ ...prev, loading: true, error: null }));
    const started = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const latencyMs = Math.round(performance.now() - started);
      let ok = false;
      try {
        const json = await res.json();
        ok = Boolean(res.ok && json?.ok === true);
      } catch {
        ok = false;
      }
      const checkedAtRo = formatBucharestClock(new Date()).time;
      setHealth({
        loading: false,
        ok,
        statusCode: res.status,
        latencyMs,
        checkedAtRo,
        error: ok ? null : `Răspuns neașteptat HTTP ${res.status}`,
      });
      return { ok, statusCode: res.status, latencyMs, checkedAtRo };
    } catch {
      const checkedAtRo = formatBucharestClock(new Date()).time;
      setHealth({
        loading: false,
        ok: false,
        statusCode: null,
        latencyMs: null,
        checkedAtRo,
        error: 'Serverul nu a răspuns.',
      });
      return { ok: false, statusCode: null, latencyMs: null, checkedAtRo };
    }
  };

  useEffect(() => {
    void runHealthCheck();
  }, []);

  const pushBrowserPage = (page: BrowserPage) => {
    setBrowserHistory((prev) => {
      const sliced = prev.slice(0, browserIndex + 1);
      return [...sliced, page].slice(-30);
    });
    setBrowserIndex((prev) => Math.min(29, prev + 1));
    setAddressInput(page.url || page.input || '');
  };

  const runYouTubeSearch = async (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setYtQuery(clean);
    setYtLoading(true);
    setYtError(null);
    const directId = extractYouTubeVideoId(clean);
    if (directId) {
      const track: YtTrack = {
        title: `Video YouTube (${directId})`,
        artist: 'Link direct',
        url: `https://www.youtube.com/watch?v=${directId}`,
        videoId: directId,
      };
      setActiveVideo(track);
      setYtResults([track]);
      setYtLoading(false);
      pushBrowserPage({
        kind: 'youtube',
        input: clean,
        url: track.url,
        label: track.title,
        videoId: directId,
      });
      return;
    }

    pushBrowserPage({
      kind: 'youtube',
      input: clean,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`,
      label: `YouTube: ${clean}`,
    });

    try {
      const res = await authedFetch(`/api/user/music/search?q=${encodeURIComponent(clean)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setYtError(data?.error || `Căutarea nu a răspuns (HTTP ${res.status}).`);
        setYtResults([]);
        setYtLoading(false);
        return;
      }
      const r = data?.result;
      const items: YtTrack[] = [];
      const seen = new Set<string>();
      const pushCandidate = (title: string, artist: string, url: string) => {
        const vid = extractYouTubeVideoId(url);
        if (!vid || seen.has(vid)) return;
        seen.add(vid);
        items.push({ title: title || 'Video YouTube', artist: artist || 'YouTube', url, videoId: vid });
      };
      if (r?.found && r?.officialUrl) {
        pushCandidate(r.title, r.artist, r.officialUrl);
      }
      if (Array.isArray(r?.alternatives)) {
        for (const alt of r.alternatives) {
          pushCandidate(alt?.title, alt?.artist, alt?.url);
        }
      }
      setYtResults(items);
      if (items.length > 0) {
        setActiveVideo(items[0]);
      } else {
        setActiveVideo(null);
        setYtError('Nu s-au găsit clipuri verificate pentru această căutare. Poți deschide direct în YouTube.');
      }
    } catch {
      setYtError('Eroare de rețea la căutarea YouTube. Folosește linkul direct către YouTube.');
      setYtResults([]);
    } finally {
      setYtLoading(false);
    }
  };

  const openWikiArticle = async (title: string) => {
    const clean = title.trim();
    if (!clean) return;
    setWikiLoading(true);
    setWikiError(null);
    try {
      const res = await fetch(
        `https://ro.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(clean)}`
      );
      if (!res.ok) {
        setWikiError('Nu am putut încărca articolul Wikipedia.');
        setWikiLoading(false);
        return;
      }
      const data = await res.json();
      setWikiArticle({
        title: String(data?.title || clean),
        extract: String(data?.extract || 'Nu există rezumat disponibil.'),
        url:
          data?.content_urls?.desktop?.page ||
          `https://ro.wikipedia.org/wiki/${encodeURIComponent(clean)}`,
        thumbnail: data?.thumbnail?.source || undefined,
      });
    } catch {
      setWikiError('Wikipedia nu a putut fi accesată din browser în acest moment.');
    } finally {
      setWikiLoading(false);
    }
  };

  const runWikiSearch = async (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setWikiQuery(clean);
    setWikiLoading(true);
    setWikiError(null);
    setWikiArticle(null);
    pushBrowserPage({
      kind: 'wiki',
      input: clean,
      url: `https://ro.wikipedia.org/w/index.php?search=${encodeURIComponent(clean)}`,
      label: `Wikipedia: ${clean}`,
    });
    try {
      const res = await fetch(
        `https://ro.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=8&srsearch=${encodeURIComponent(clean)}`
      );
      if (!res.ok) {
        setWikiError('Căutarea Wikipedia a eșuat.');
        setWikiHits([]);
        setWikiLoading(false);
        return;
      }
      const json = await res.json();
      const rawHits = Array.isArray(json?.query?.search) ? json.query.search : [];
      const parsed: WikiSearchHit[] = rawHits.map((h: any) => ({
        pageid: Number(h.pageid || 0),
        title: String(h.title || ''),
        snippet: stripHtmlTags(h.snippet || ''),
      }));
      setWikiHits(parsed);
      if (parsed.length === 0) {
        setWikiError(`Niciun articol găsit pentru „${clean}”.`);
      }
    } catch {
      setWikiError('Conexiunea către Wikipedia a eșuat.');
      setWikiHits([]);
    } finally {
      setWikiLoading(false);
    }
  };

  const handleBrowserNavigate = (rawInput: string) => {
    const val = rawInput.trim();
    if (!val) {
      pushBrowserPage({ kind: 'home', input: '', label: 'Acasă' });
      return;
    }
    const ytId = extractYouTubeVideoId(val);
    if (ytId) {
      void runYouTubeSearch(val);
      return;
    }
    const maybeUrl = toSafeHttpsUrl(val);
    if (maybeUrl && !val.includes(' ')) {
      try {
        const host = new URL(maybeUrl).hostname.replace(/^www\./i, '').toLowerCase();
        if (host.includes('wikipedia.org')) {
          pushBrowserPage({ kind: 'wiki', input: val, url: maybeUrl, label: 'Wikipedia' });
          return;
        }
        if (host.includes('youtube.com')) {
          const sq = new URL(maybeUrl).searchParams.get('search_query');
          if (sq) {
            void runYouTubeSearch(sq);
            return;
          }
          pushBrowserPage({ kind: 'youtube', input: '', url: maybeUrl, label: 'YouTube' });
          return;
        }
        pushBrowserPage({ kind: 'external', input: val, url: maybeUrl, label: host });
        return;
      } catch {}
    }
    // Plain text -> search hub with live Google/YouTube/Wikipedia actions
    pushBrowserPage({
      kind: 'external',
      input: val,
      url: `https://www.google.com/search?q=${encodeURIComponent(val)}`,
      label: `Căutare: ${val}`,
    });
  };

  const browserGoBack = () => {
    if (browserIndex <= 0) return;
    const nextIdx = browserIndex - 1;
    setBrowserIndex(nextIdx);
    const page = browserHistory[nextIdx];
    setAddressInput(page?.url || page?.input || '');
  };

  const browserGoForward = () => {
    if (browserIndex >= browserHistory.length - 1) return;
    const nextIdx = browserIndex + 1;
    setBrowserIndex(nextIdx);
    const page = browserHistory[nextIdx];
    setAddressInput(page?.url || page?.input || '');
  };

  const browserReload = () => {
    if (currentPage.kind === 'youtube' && currentPage.input) {
      void runYouTubeSearch(currentPage.input);
    } else if (currentPage.kind === 'wiki' && currentPage.input) {
      void runWikiSearch(currentPage.input);
    } else {
      void runHealthCheck();
    }
  };

  const focusWindow = (id: DesktopAppId) => {
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: true, minimized: false, z: nextZ },
    }));
    setStartMenuOpen(false);
  };

  const minimizeWindow = (id: DesktopAppId) => {
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], minimized: true },
    }));
  };

  const toggleMaximize = (id: DesktopAppId) => {
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], maximized: !prev[id].maximized, minimized: false, z: nextZ },
    }));
  };

  const closeWindow = (id: DesktopAppId) => {
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: false, minimized: false, maximized: false },
    }));
  };

  const resetWindowLayout = () => {
    zCounterRef.current = 4;
    setWindows(makeInitialWindows());
    setStartMenuOpen(false);
  };

  const closeAllWindows = () => {
    setWindows((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next) as DesktopAppId[]) {
        next[k] = { ...next[k], open: false, minimized: false, maximized: false };
      }
      return next;
    });
    setStartMenuOpen(false);
  };

  const handleTitleBarPointerDown = (id: DesktopAppId, e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    focusWindow(id);
    const win = windows[id];
    if (win.maximized) return;
    dragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
    };
  };

  const filteredNotes = useMemo(() => {
    const q = notesSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, notesSearch]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || filteredNotes[0] || notes[0] || null,
    [notes, activeNoteId, filteredNotes]
  );

  const createNote = () => {
    const id = `note-${Date.now()}`;
    const item: LocalNote = {
      id,
      title: `Notiță ${notes.length + 1}`,
      content: '',
      updatedAt: formatBucharestClock(new Date()).time,
    };
    setNotes((prev) => [item, ...prev]);
    setActiveNoteId(id);
    setNotesSearch('');
  };

  const updateActiveNote = (patch: Partial<Pick<LocalNote, 'title' | 'content'>>) => {
    if (!activeNote) return;
    const updatedAt = formatBucharestClock(new Date()).time;
    setNotes((prev) =>
      prev.map((n) => (n.id === activeNote.id ? { ...n, ...patch, updatedAt } : n))
    );
  };

  const deleteNote = (id: string) => {
    setNotes((prev) => {
      const remaining = prev.filter((n) => n.id !== id);
      if (activeNoteId === id) {
        setActiveNoteId(remaining[0]?.id ?? '');
      }
      return remaining;
    });
  };

  const downloadActiveNote = () => {
    if (!activeNote) return;
    const safeName =
      activeNote.title
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'notita';
    const blob = new Blob([activeNote.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeName}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const filteredSteps = useMemo(() => {
    if (plannerFilter === 'active') return steps.filter((s) => !s.done);
    if (plannerFilter === 'done') return steps.filter((s) => s.done);
    return steps;
  }, [steps, plannerFilter]);

  const addPlannerStep = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newStepTitle.trim();
    if (!title) return;
    const step: PlannerStep = {
      id: `step-${Date.now()}`,
      title,
      specialist: newStepSpecialist,
      brief: newStepBrief.trim() || 'O singură sarcină clară, memorie separată, raport scurt.',
      done: false,
      report: '',
    };
    setSteps((prev) => [...prev, step]);
    setNewStepTitle('');
    setNewStepBrief('');
  };

  const appendConsole = (entries: ConsoleEntry[]) => {
    setConsoleHistory((prev) => [...prev.slice(-120), ...entries]);
  };

  const handleConsoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = consoleInput.trim();
    if (!raw) return;
    setConsoleInput('');
    const cmdId = `c-${Date.now()}`;
    const [cmd, ...rest] = raw.split(/\s+/);
    const normalized = cmd.toLowerCase();
    const argText = rest.join(' ').trim();

    if (normalized === 'clear') {
      setConsoleHistory([]);
      return;
    }

    appendConsole([{ id: `${cmdId}-cmd`, type: 'cmd', text: `patron@desktop:~$ ${raw}` }]);

    switch (normalized) {
      case 'help':
        appendConsole([
          {
            id: `${cmdId}-o`,
            type: 'out',
            text: [
              'Comenzi sigure permise:',
              '  help            - afișează această listă',
              '  whoami          - utilizatorul sesiunii curente',
              '  time            - ora curentă din România',
              '  health          - verifică live /api/health',
              '  status          - rezumatul PC-ului virtual',
              '  ls              - listează notițele locale',
              '  cat <nr>        - afișează o notiță după număr',
              '  browser         - deschide Browser Web',
              '  yt <căutare>    - caută și redă clip pe YouTube',
              '  wiki <subiect>  - caută în Wikipedia RO',
              '  google <text>   - pregătește căutarea Google',
              '  audit           - deschide Laborator Apărare',
              '  clear           - curăță consola',
            ].join('\n'),
          },
        ]);
        break;
      case 'whoami':
        appendConsole([{ id: `${cmdId}-o`, type: 'out', text: 'proprietar (mediu local izolat)' }]);
        break;
      case 'time': {
        const c = formatBucharestClock(new Date());
        appendConsole([{ id: `${cmdId}-o`, type: 'out', text: `Ora România: ${c.time} (${c.dateLabel})` }]);
        break;
      }
      case 'health': {
        const res = await runHealthCheck();
        appendConsole([
          {
            id: `${cmdId}-o`,
            type: res.ok ? 'out' : 'err',
            text: res.ok
              ? `GET /api/health -> HTTP ${res.statusCode} · ok: true · ${res.latencyMs} ms · ${res.checkedAtRo}`
              : `GET /api/health -> eșec (${res.statusCode ?? 'fără răspuns'}) · ${res.checkedAtRo}`,
          },
        ]);
        break;
      }
      case 'status': {
        const openCount = Object.values(windows).filter((w) => w.open).length;
        const doneSteps = steps.filter((s) => s.done).length;
        appendConsole([
          {
            id: `${cmdId}-o`,
            type: 'out',
            text: `Ferestre deschise: ${openCount} · Notițe: ${notes.length} · Planificator: ${doneSteps}/${steps.length} gata · Server: ${
              health.ok === null ? 'neverificat' : health.ok ? 'ok' : 'eroare'
            }`,
          },
        ]);
        break;
      }
      case 'ls':
        appendConsole([
          {
            id: `${cmdId}-o`,
            type: 'out',
            text:
              notes.length === 0
                ? '(nu există notițe salvate)'
                : notes.map((n, i) => `${i + 1}. ${n.title}  [${n.updatedAt}]`).join('\n'),
          },
        ]);
        break;
      case 'cat': {
        const idx = Number.parseInt(argText, 10) - 1;
        if (Number.isNaN(idx) || idx < 0 || idx >= notes.length) {
          appendConsole([
            { id: `${cmdId}-e`, type: 'err', text: 'Folosește: cat <număr> (ex: cat 1).' },
          ]);
        } else {
          appendConsole([
            { id: `${cmdId}-o`, type: 'out', text: `--- ${notes[idx].title} ---\n${notes[idx].content || '(gol)'}` },
          ]);
        }
        break;
      }
      case 'browser':
        focusWindow('browser');
        appendConsole([{ id: `${cmdId}-o`, type: 'out', text: 'Am deschis Browser Web.' }]);
        break;
      case 'yt':
        focusWindow('browser');
        if (argText) {
          void runYouTubeSearch(argText);
          appendConsole([{ id: `${cmdId}-o`, type: 'out', text: `Caut pe YouTube: ${argText}` }]);
        } else {
          pushBrowserPage({ kind: 'youtube', input: '', url: 'https://www.youtube.com', label: 'YouTube' });
          appendConsole([{ id: `${cmdId}-o`, type: 'out', text: 'Am deschis secțiunea YouTube.' }]);
        }
        break;
      case 'wiki':
        focusWindow('browser');
        if (argText) {
          void runWikiSearch(argText);
          appendConsole([{ id: `${cmdId}-o`, type: 'out', text: `Caut pe Wikipedia RO: ${argText}` }]);
        } else {
          pushBrowserPage({ kind: 'wiki', input: '', url: 'https://ro.wikipedia.org', label: 'Wikipedia' });
          appendConsole([{ id: `${cmdId}-o`, type: 'out', text: 'Am deschis secțiunea Wikipedia.' }]);
        }
        break;
      case 'google':
        focusWindow('browser');
        handleBrowserNavigate(argText || 'https://www.google.com');
        appendConsole([{ id: `${cmdId}-o`, type: 'out', text: `Am pregătit pagina Google pentru: ${argText || 'Google'}` }]);
        break;
      case 'audit':
        focusWindow('defense');
        appendConsole([{ id: `${cmdId}-o`, type: 'out', text: 'Am deschis Laboratorul de Apărare.' }]);
        break;
      default:
        appendConsole([
          { id: `${cmdId}-e`, type: 'err', text: `Comanda „${normalized}” nu este disponibilă. Scrie „help”.` },
        ]);
        break;
    }
  };

  // Calculator handlers
  const handleCalcDigit = (digit: string) => {
    setCalcDisplay((prev) => {
      if (calcFresh) {
        setCalcFresh(false);
        return digit === '.' ? '0.' : digit;
      }
      if (digit === '.' && prev.includes('.')) return prev;
      return prev === '0' && digit !== '.' ? digit : prev + digit;
    });
  };

  const computeCalc = (a: number, b: number, op: '+' | '-' | '*' | '/'): number | null => {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? null : a / b;
    return b;
  };

  const handleCalcOp = (op: '+' | '-' | '*' | '/') => {
    const current = Number(calcDisplay);
    if (calcPrev !== null && calcOp && !calcFresh) {
      const result = computeCalc(calcPrev, current, calcOp);
      if (result === null) {
        setCalcDisplay('Eroare');
        setCalcPrev(null);
        setCalcOp(null);
        setCalcFresh(true);
        return;
      }
      setCalcPrev(result);
      setCalcDisplay(String(Number(result.toFixed(8))));
    } else {
      setCalcPrev(current);
    }
    setCalcOp(op);
    setCalcFresh(true);
  };

  const handleCalcEqual = () => {
    if (calcPrev === null || !calcOp) return;
    const result = computeCalc(calcPrev, Number(calcDisplay), calcOp);
    setCalcDisplay(result === null ? 'Eroare' : String(Number(result.toFixed(8))));
    setCalcPrev(null);
    setCalcOp(null);
    setCalcFresh(true);
  };

  const handleCalcPercent = () => {
    const v = Number(calcDisplay);
    if (!Number.isFinite(v)) return;
    setCalcDisplay(String(Number((v / 100).toFixed(8))));
  };

  const handleCalcBackspace = () => {
    setCalcDisplay((prev) => {
      if (calcFresh || prev === 'Eroare' || prev.length <= 1) return '0';
      return prev.slice(0, -1);
    });
  };

  const handleCalcClear = () => {
    setCalcDisplay('0');
    setCalcPrev(null);
    setCalcOp(null);
    setCalcFresh(true);
  };

  const filteredStartApps = useMemo(() => {
    const q = startSearch.trim().toLowerCase();
    if (!q) return DESKTOP_SHORTCUTS;
    return DESKTOP_SHORTCUTS.filter((a) => a.label.toLowerCase().includes(q));
  }, [startSearch]);

  const openWindowList = (Object.values(windows) as DesktopWindowState[]).filter((w) => w.open);
  const topZ = openWindowList.reduce((max, w) => (w.minimized ? max : Math.max(max, w.z)), 0);
  const searchTermForLinks = (currentPage.input || addressInput || '').trim();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            PC Virtual (Proprietar)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Browser cu YouTube integrat, Wikipedia RO live, acces rapid Google/Gmail/Hărți/GitHub, notițe, planificator și verificări defensive.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {health.ok === null
            ? 'Verificare server...'
            : health.ok
              ? `Server ok · ${health.latencyMs} ms · ${health.checkedAtRo}`
              : `Server eroare · ${health.checkedAtRo ?? '—'}`}
        </div>
      </div>

      {/* Virtual Desktop Frame */}
      <div className="rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-950 overflow-hidden select-none">
        <div
          ref={stageRef}
          onClick={() => startMenuOpen && setStartMenuOpen(false)}
          className={`relative min-h-[600px] h-[75vh] max-h-[800px] w-full overflow-hidden ${WALLPAPERS[wallpaper].className}`}
        >
          {/* Subtle desktop grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.06] bg-[linear-gradient(to_right,#cbd5e1_1px,transparent_1px),linear-gradient(to_bottom,#cbd5e1_1px,transparent_1px)] bg-[size:40px_40px]"
          />

          {/* Desktop Icons Column */}
          <div className="relative z-[1] grid grid-cols-4 sm:grid-cols-1 gap-1.5 p-3 w-full sm:w-28">
            {DESKTOP_SHORTCUTS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    focusWindow(item.id);
                  }}
                  className="flex flex-col items-center gap-1 rounded-lg p-2 text-slate-200 hover:bg-slate-800/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 transition-colors"
                >
                  <Icon className="w-5 h-5 text-sky-300" />
                  <span className="text-[11px] font-medium whitespace-nowrap truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Open Windows */}
          {openWindowList
            .filter((win) => !win.minimized)
            .map((win) => {
              const isFocused = win.z === topZ;
              return (
                <section
                  key={win.id}
                  aria-label={win.title}
                  onPointerDown={() => {
                    if (!isFocused) focusWindow(win.id);
                  }}
                  style={
                    win.maximized
                      ? { inset: 8, zIndex: win.z }
                      : {
                          left: `min(${win.x}px, calc(100% - 220px))`,
                          top: `min(${win.y}px, calc(100% - 120px))`,
                          width: `min(${win.w}px, calc(100% - 16px))`,
                          height: `min(${win.h}px, calc(100% - 16px))`,
                          zIndex: win.z,
                        }
                  }
                  className={`absolute flex flex-col rounded-lg border bg-slate-900 text-slate-100 shadow-2xl overflow-hidden select-text ${
                    isFocused ? 'border-sky-500/60' : 'border-slate-700'
                  }`}
                >
                  {/* Window Title Bar */}
                  <div
                    onPointerDown={(e) => handleTitleBarPointerDown(win.id, e)}
                    onDoubleClick={() => toggleMaximize(win.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 border-b cursor-move select-none ${
                      isFocused
                        ? 'bg-slate-800 border-slate-700 text-slate-100'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="text-xs font-semibold whitespace-nowrap truncate">
                      {win.title}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Minimizează ${win.title}`}
                        onClick={() => minimizeWindow(win.id)}
                        className="p-1.5 rounded hover:bg-slate-700 text-slate-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={win.maximized ? `Restaurează ${win.title}` : `Maximizează ${win.title}`}
                        onClick={() => toggleMaximize(win.id)}
                        className="p-1.5 rounded hover:bg-slate-700 text-slate-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
                      >
                        {win.maximized ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Închide ${win.title}`}
                        onClick={() => closeWindow(win.id)}
                        className="p-1.5 rounded hover:bg-red-600/80 text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-red-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Window Body */}
                  <div className="flex-1 min-h-0 overflow-auto bg-slate-950/90 p-3">
                    {win.id === 'browser' && (
                      <div className="flex flex-col gap-2.5 h-full min-h-[300px]">
                        {/* Browser Toolbar */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleBrowserNavigate(addressInput);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <button
                            type="button"
                            onClick={browserGoBack}
                            disabled={browserIndex <= 0}
                            aria-label="Înapoi"
                            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={browserGoForward}
                            disabled={browserIndex >= browserHistory.length - 1}
                            aria-label="Înainte"
                            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={browserReload}
                            aria-label="Reîncarcă"
                            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${ytLoading || wikiLoading ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => pushBrowserPage({ kind: 'home', input: '', label: 'Acasă' })}
                            aria-label="Acasă"
                            className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800"
                          >
                            <Home className="w-3.5 h-3.5" />
                          </button>
                          <div className="relative flex-1 min-w-0">
                            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={addressInput}
                              onChange={(e) => setAddressInput(e.target.value)}
                              placeholder="Caută pe Google, lipește link YouTube sau scrie o adresă..."
                              className="w-full rounded-md border border-slate-800 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                            />
                          </div>
                          <button
                            type="submit"
                            className="rounded-md bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0"
                          >
                            Mergi
                          </button>
                        </form>

                        {/* Quick Bookmarks Bar */}
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-800">
                          {QUICK_BOOKMARKS.map((bm) => (
                            <button
                              key={bm.id}
                              type="button"
                              onClick={() => {
                                if (bm.mode === 'youtube') {
                                  pushBrowserPage({ kind: 'youtube', input: '', url: bm.url, label: 'YouTube' });
                                } else if (bm.mode === 'wiki') {
                                  pushBrowserPage({ kind: 'wiki', input: '', url: bm.url, label: 'Wikipedia' });
                                } else {
                                  pushBrowserPage({ kind: 'external', input: '', url: bm.url, label: bm.label });
                                }
                              }}
                              className={`rounded-md px-2.5 py-1 text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                                currentPage.label === bm.label
                                  ? 'bg-slate-800 text-sky-300 font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/80'
                              }`}
                            >
                              {bm.label}
                            </button>
                          ))}
                        </div>

                        {/* Browser Viewport */}
                        <div className="flex-1 min-h-0 overflow-y-auto space-y-3">
                          {currentPage.kind === 'home' && (
                            <div className="space-y-4 py-2">
                              <div className="text-center space-y-2">
                                <h3 className="text-lg font-semibold text-slate-100">
                                  Browserul PC Virtual
                                </h3>
                                <p className="text-xs text-slate-400">
                                  Redă clipuri YouTube direct în fereastră, citește Wikipedia RO live și deschide instant Google, Gmail, Hărți sau GitHub.
                                </p>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {QUICK_BOOKMARKS.map((bm) => (
                                  <button
                                    key={bm.id}
                                    type="button"
                                    onClick={() => {
                                      if (bm.mode === 'youtube') {
                                        pushBrowserPage({ kind: 'youtube', input: '', url: bm.url, label: 'YouTube' });
                                      } else if (bm.mode === 'wiki') {
                                        pushBrowserPage({ kind: 'wiki', input: '', url: bm.url, label: 'Wikipedia' });
                                      } else {
                                        pushBrowserPage({ kind: 'external', input: '', url: bm.url, label: bm.label });
                                      }
                                    }}
                                    className="rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 p-3 text-left transition-colors"
                                  >
                                    <div className="text-xs font-semibold text-slate-100">{bm.label}</div>
                                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">{bm.note}</div>
                                  </button>
                                ))}
                              </div>

                              <div className="flex flex-wrap justify-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void runYouTubeSearch('muzica romaneasca')}
                                  className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-200"
                                >
                                  <Youtube className="w-3.5 h-3.5 text-red-400" />
                                  Încearcă YouTube integrat
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void runWikiSearch('România')}
                                  className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-200"
                                >
                                  <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                                  Citește Wikipedia RO
                                </button>
                              </div>
                            </div>
                          )}

                          {currentPage.kind === 'youtube' && (
                            <div className="space-y-3">
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void runYouTubeSearch(ytQuery);
                                }}
                                className="flex items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={ytQuery}
                                  onChange={(e) => setYtQuery(e.target.value)}
                                  placeholder="Caută melodie, artist sau lipește un link YouTube..."
                                  className="flex-1 min-w-0 rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-red-500"
                                />
                                <button
                                  type="submit"
                                  disabled={ytLoading}
                                  className="rounded-md bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 whitespace-nowrap"
                                >
                                  {ytLoading ? 'Caut...' : 'Caută YouTube'}
                                </button>
                                <a
                                  href={
                                    ytQuery.trim()
                                      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery.trim())}`
                                      : 'https://www.youtube.com'
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 whitespace-nowrap"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Tab nou
                                </a>
                              </form>

                              {activeVideo && (
                                <div className="space-y-2">
                                  <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-800 bg-black">
                                    <iframe
                                      title={activeVideo.title}
                                      src={`https://www.youtube-nocookie.com/embed/${activeVideo.videoId}?rel=0`}
                                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                      allowFullScreen
                                      className="w-full h-full"
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0">
                                      <span className="font-semibold text-slate-100">{activeVideo.title}</span>
                                      <span className="text-slate-400"> · {activeVideo.artist}</span>
                                    </div>
                                    <a
                                      href={activeVideo.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex items-center gap-1 text-sky-400 hover:underline whitespace-nowrap"
                                    >
                                      Deschide pe YouTube
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>
                              )}

                              {ytError && <div className="text-xs text-amber-300">{ytError}</div>}

                              {ytResults.length > 0 && (
                                <div className="divide-y divide-slate-800 border-t border-slate-800">
                                  {ytResults.map((track) => (
                                    <div
                                      key={track.videoId}
                                      className="flex items-center justify-between gap-2 py-2"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => setActiveVideo(track)}
                                        className="flex items-center gap-2 text-left min-w-0 flex-1 hover:text-sky-300"
                                      >
                                        <Play className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                        <span className="text-xs truncate">
                                          <strong className="font-medium">{track.title}</strong>
                                          <span className="text-slate-400"> · {track.artist}</span>
                                        </span>
                                      </button>
                                      <a
                                        href={track.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[11px] text-slate-400 hover:text-white shrink-0"
                                      >
                                        Link
                                      </a>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {currentPage.kind === 'wiki' && (
                            <div className="space-y-3">
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void runWikiSearch(wikiQuery);
                                }}
                                className="flex items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={wikiQuery}
                                  onChange={(e) => setWikiQuery(e.target.value)}
                                  placeholder="Caută un articol pe Wikipedia (RO)..."
                                  className="flex-1 min-w-0 rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                                />
                                <button
                                  type="submit"
                                  disabled={wikiLoading}
                                  className="rounded-md bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 whitespace-nowrap"
                                >
                                  {wikiLoading ? 'Caut...' : 'Caută'}
                                </button>
                              </form>

                              {wikiError && <div className="text-xs text-amber-300">{wikiError}</div>}

                              {wikiArticle && (
                                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 space-y-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <h4 className="text-sm font-semibold text-slate-100">
                                      {wikiArticle.title}
                                    </h4>
                                    <button
                                      type="button"
                                      onClick={() => setWikiArticle(null)}
                                      className="text-xs text-slate-400 hover:text-white"
                                    >
                                      Înapoi la rezultate
                                    </button>
                                  </div>
                                  <p className="text-xs leading-relaxed text-slate-300">
                                    {wikiArticle.extract}
                                  </p>
                                  <a
                                    href={wikiArticle.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
                                  >
                                    Citește articolul complet pe Wikipedia
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              )}

                              {!wikiArticle && wikiHits.length > 0 && (
                                <div className="divide-y divide-slate-800">
                                  {wikiHits.map((hit) => (
                                    <button
                                      key={hit.pageid}
                                      type="button"
                                      onClick={() => void openWikiArticle(hit.title)}
                                      className="w-full text-left py-2 hover:bg-slate-900/70 px-1 rounded transition-colors"
                                    >
                                      <div className="text-xs font-semibold text-sky-300">
                                        {hit.title}
                                      </div>
                                      <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                                        {hit.snippet}
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {currentPage.kind === 'external' && (
                            <div className="space-y-4 py-2">
                              <div className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2.5">
                                <div className="text-sm font-semibold text-slate-100">
                                  {currentPage.label}
                                </div>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                  Site-urile precum Google, Gmail, Hărți și GitHub blochează din motive de securitate afișarea în interiorul unui cadru (`iframe`). Folosește butoanele de mai jos pentru a deschide direct pagina sau pentru a căuta live în interiorul PC-ului pe YouTube ori Wikipedia.
                                </p>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {currentPage.url && (
                                    <a
                                      href={currentPage.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white"
                                    >
                                      Deschide în tab nou
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  {searchTermForLinks && !/^https?:\/\//i.test(searchTermForLinks) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void runYouTubeSearch(searchTermForLinks)}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-red-600/90 hover:bg-red-500 px-3 py-1.5 text-xs font-medium text-white"
                                      >
                                        <Youtube className="w-3.5 h-3.5" />
                                        Caută aici pe YouTube
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void runWikiSearch(searchTermForLinks)}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-100"
                                      >
                                        <BookOpen className="w-3.5 h-3.5" />
                                        Caută aici pe Wikipedia
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {QUICK_BOOKMARKS.filter((b) => b.mode === 'external').map((bm) => (
                                  <a
                                    key={bm.id}
                                    href={bm.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 p-2.5 text-xs text-slate-200 flex items-center justify-between gap-2"
                                  >
                                    <span className="truncate">{bm.label}</span>
                                    <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {win.id === 'notes' && (
                      <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 h-full min-h-[240px]">
                        <div className="flex flex-col border-b sm:border-b-0 sm:border-r border-slate-800 pb-2 sm:pb-0 sm:pr-2 gap-1.5 overflow-y-auto">
                          <button
                            type="button"
                            onClick={createNote}
                            className="flex items-center justify-center gap-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Notiță nouă
                          </button>
                          <input
                            type="text"
                            value={notesSearch}
                            onChange={(e) => setNotesSearch(e.target.value)}
                            placeholder="Caută notițe..."
                            className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-sky-500"
                          />
                          <div className="space-y-1 mt-0.5">
                            {filteredNotes.map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => setActiveNoteId(n.id)}
                                className={`w-full text-left rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                                  activeNote?.id === n.id
                                    ? 'bg-slate-800 text-white'
                                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                                }`}
                              >
                                <div className="font-medium truncate">{n.title || 'Fără titlu'}</div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {n.updatedAt}
                                </div>
                              </button>
                            ))}
                            {filteredNotes.length === 0 && (
                              <div className="text-[11px] text-slate-500 px-2 py-2">
                                Niciun rezultat.
                              </div>
                            )}
                          </div>
                        </div>

                        {activeNote ? (
                          <div className="flex flex-col gap-2 min-h-0 h-full">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={activeNote.title}
                                onChange={(e) => updateActiveNote({ title: e.target.value })}
                                placeholder="Titlul notiței"
                                className="flex-1 min-w-0 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                              <button
                                type="button"
                                onClick={downloadActiveNote}
                                title="Descarcă .txt"
                                className="p-2 rounded-md border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteNote(activeNote.id)}
                                title="Șterge notița"
                                className="p-2 rounded-md border border-slate-800 bg-slate-900 text-slate-400 hover:text-red-300 hover:bg-slate-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              value={activeNote.content}
                              onChange={(e) => updateActiveNote({ content: e.target.value })}
                              placeholder="Scrie notițe locale (salvate automat în browser)..."
                              className="flex-1 min-h-[160px] w-full resize-none rounded-md border border-slate-800 bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-200 focus:outline-none focus:border-sky-500"
                            />
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                            <FileText className="w-6 h-6 text-slate-600" />
                            <span>Nicio notiță selectată. Apasă „Notiță nouă”.</span>
                          </div>
                        )}
                      </div>
                    )}

                    {win.id === 'planner' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 p-0.5 bg-slate-900 rounded-md border border-slate-800">
                            {(
                              [
                                ['all', `Toate (${steps.length})`],
                                ['active', `Active (${steps.filter((s) => !s.done).length})`],
                                ['done', `Gata (${steps.filter((s) => s.done).length})`],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setPlannerFilter(id)}
                                className={`px-2.5 py-1 text-[11px] rounded transition-colors ${
                                  plannerFilter === id
                                    ? 'bg-slate-700 text-white font-medium'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => setSteps(DEFAULT_PLANNER_STEPS)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Pași impliciți
                          </button>
                        </div>

                        <form onSubmit={addPlannerStep} className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-b border-slate-800 pb-3">
                          <input
                            type="text"
                            value={newStepTitle}
                            onChange={(e) => setNewStepTitle(e.target.value)}
                            placeholder="Pas nou pentru echipă..."
                            className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                          />
                          <select
                            value={newStepSpecialist}
                            onChange={(e) =>
                              setNewStepSpecialist(e.target.value as PlannerStep['specialist'])
                            }
                            className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                          >
                            <option value="Verificare (ieftin)">Verificare (ieftin)</option>
                            <option value="Analiză cod">Analiză cod</option>
                            <option value="Raport final (puternic)">Raport final (puternic)</option>
                          </select>
                          <input
                            type="text"
                            value={newStepBrief}
                            onChange={(e) => setNewStepBrief(e.target.value)}
                            placeholder="Brief scurt (context curat)"
                            className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
                          >
                            Adaugă pas
                          </button>
                        </form>

                        <div className="divide-y divide-slate-800">
                          {filteredSteps.map((step) => (
                            <div key={step.id} className="py-2.5 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <label className="flex items-start gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={step.done}
                                    onChange={() =>
                                      setSteps((prev) =>
                                        prev.map((s) =>
                                          s.id === step.id ? { ...s, done: !s.done } : s
                                        )
                                      )
                                    }
                                    className="mt-0.5 accent-sky-500"
                                  />
                                  <span
                                    className={`text-xs font-medium ${
                                      step.done ? 'line-through text-slate-500' : 'text-slate-100'
                                    }`}
                                  >
                                    {step.title}
                                  </span>
                                </label>
                                <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                                  <span>{step.specialist}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSteps((prev) => prev.filter((s) => s.id !== step.id))
                                    }
                                    className="text-slate-500 hover:text-red-300"
                                    aria-label="Elimină pas"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <div className="pl-5 text-[11px] text-slate-400">
                                Brief: {step.brief}
                              </div>
                              <div className="pl-5">
                                <input
                                  type="text"
                                  value={step.report}
                                  onChange={(e) =>
                                    setSteps((prev) =>
                                      prev.map((s) =>
                                        s.id === step.id ? { ...s, report: e.target.value } : s
                                      )
                                    )
                                  }
                                  placeholder="Raport scurt lăsat de specialist..."
                                  className="w-full rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-sky-500"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {win.id === 'console' && (
                      <div className="flex flex-col h-full min-h-[220px] font-mono text-xs">
                        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                          {consoleHistory.map((entry) => (
                            <pre
                              key={entry.id}
                              className={`whitespace-pre-wrap break-words ${
                                entry.type === 'cmd'
                                  ? 'text-sky-300'
                                  : entry.type === 'err'
                                    ? 'text-amber-300'
                                    : 'text-slate-200'
                              }`}
                            >
                              {entry.text}
                            </pre>
                          ))}
                          <div ref={consoleEndRef} />
                        </div>
                        <form
                          onSubmit={handleConsoleSubmit}
                          className="mt-2 pt-2 border-t border-slate-800 flex items-center gap-2"
                        >
                          <span className="text-emerald-400 whitespace-nowrap shrink-0">
                            patron@desktop:~$
                          </span>
                          <input
                            type="text"
                            value={consoleInput}
                            onChange={(e) => setConsoleInput(e.target.value)}
                            placeholder="help, yt muzica, wiki Romania, google..., health..."
                            autoComplete="off"
                            className="flex-1 min-w-0 bg-transparent text-slate-100 focus:outline-none"
                          />
                        </form>
                      </div>
                    )}

                    {win.id === 'defense' && (
                      <div className="bg-slate-950 rounded-md p-1">
                        <KaliDefenseLabPage />
                      </div>
                    )}

                    {win.id === 'health' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-medium text-slate-100">
                            Verificare live server
                          </div>
                          <button
                            type="button"
                            onClick={() => void runHealthCheck()}
                            disabled={health.loading}
                            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-100 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${health.loading ? 'animate-spin' : ''}`} />
                            Verifică
                          </button>
                        </div>
                        <div className="divide-y divide-slate-800 text-xs">
                          <div className="flex justify-between py-2">
                            <span className="text-slate-400">Endpoint</span>
                            <span className="font-mono text-slate-200">GET /api/health</span>
                          </div>
                          <div className="flex justify-between py-2">
                            <span className="text-slate-400">Stare</span>
                            <span className={health.ok ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                              {health.ok === null ? 'Se verifică...' : health.ok ? 'OK' : 'Eroare'}
                            </span>
                          </div>
                          <div className="flex justify-between py-2">
                            <span className="text-slate-400">Cod HTTP</span>
                            <span className="font-mono tabular-nums text-slate-200">
                              {health.statusCode ?? '—'}
                            </span>
                          </div>
                          <div className="flex justify-between py-2">
                            <span className="text-slate-400">Timp răspuns</span>
                            <span className="font-mono tabular-nums text-slate-200">
                              {health.latencyMs !== null ? `${health.latencyMs} ms` : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between py-2">
                            <span className="text-slate-400">Ora verificării (RO)</span>
                            <span className="font-mono tabular-nums text-slate-200">
                              {health.checkedAtRo ?? '—'}
                            </span>
                          </div>
                        </div>
                        {health.error && (
                          <div className="text-xs text-amber-300">{health.error}</div>
                        )}
                      </div>
                    )}

                    {win.id === 'calculator' && (
                      <div className="flex flex-col gap-2 h-full">
                        <div className="rounded-md border border-slate-800 bg-slate-900 px-3 py-3 text-right font-mono text-2xl tabular-nums text-slate-100 truncate">
                          {calcDisplay}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            onClick={handleCalcClear}
                            className="rounded-md py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-amber-300"
                          >
                            C
                          </button>
                          <button
                            type="button"
                            onClick={handleCalcBackspace}
                            className="rounded-md py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
                          >
                            ⌫
                          </button>
                          <button
                            type="button"
                            onClick={handleCalcPercent}
                            className="rounded-md py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-sky-300"
                          >
                            %
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCalcOp('/')}
                            className="rounded-md py-2 text-sm font-mono bg-slate-800 hover:bg-slate-700 text-sky-300"
                          >
                            /
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 flex-1">
                          {['7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '='].map(
                            (key) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => {
                                  if (key === '=') handleCalcEqual();
                                  else if (key === '+' || key === '-' || key === '*')
                                    handleCalcOp(key);
                                  else handleCalcDigit(key);
                                }}
                                className={`rounded-md py-2 text-sm font-mono tabular-nums transition-colors ${
                                  key === '='
                                    ? 'col-span-2 bg-sky-600 hover:bg-sky-500 text-white'
                                    : key === '+' || key === '-' || key === '*'
                                      ? 'bg-slate-800 hover:bg-slate-700 text-sky-300'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-800'
                                }`}
                              >
                                {key}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {win.id === 'settings' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <div className="text-xs font-semibold text-slate-200">
                            Fundal desktop
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {(Object.keys(WALLPAPERS) as WallpaperId[]).map((id) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setWallpaper(id)}
                                className={`rounded-md border px-3 py-2 text-xs text-left transition-colors ${
                                  wallpaper === id
                                    ? 'border-sky-500 bg-sky-500/15 text-white font-medium'
                                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                                }`}
                              >
                                {WALLPAPERS[id].label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="border-t border-slate-800 pt-3 space-y-2">
                          <div className="text-xs font-semibold text-slate-200">
                            Ferestre & spațiu local
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={resetWindowLayout}
                              className="rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-100"
                            >
                              Aranjează ferestrele
                            </button>
                            <button
                              type="button"
                              onClick={closeAllWindows}
                              className="rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-300"
                            >
                              Închide toate
                            </button>
                          </div>
                          <div className="pt-1">
                            {!confirmResetNotes ? (
                              <button
                                type="button"
                                onClick={() => setConfirmResetNotes(true)}
                                className="text-xs text-amber-300 hover:underline"
                              >
                                Resetează notițele la textul implicit
                              </button>
                            ) : (
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-300">Sigur?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotes(DEFAULT_NOTES);
                                    setActiveNoteId(DEFAULT_NOTES[0].id);
                                    setConfirmResetNotes(false);
                                  }}
                                  className="rounded bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-white"
                                >
                                  Da, resetează
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmResetNotes(false)}
                                  className="rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-slate-300"
                                >
                                  Renunță
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              );
            })}

          {/* Start Menu Popover */}
          {startMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-2 left-2 z-[9999] w-68 rounded-lg border border-slate-700 bg-slate-900/95 p-2 shadow-2xl space-y-2"
            >
              <div className="px-1.5 pt-1 text-xs font-semibold text-slate-200 flex items-center gap-2">
                <Monitor className="w-3.5 h-3.5 text-sky-400" />
                Aplicații PC Virtual
              </div>
              <input
                type="text"
                value={startSearch}
                onChange={(e) => setStartSearch(e.target.value)}
                placeholder="Caută aplicație..."
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <div className="space-y-0.5 max-h-56 overflow-y-auto">
                {filteredStartApps.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => focusWindow(item.id)}
                      className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Icon className="w-4 h-4 text-sky-300 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-slate-800 pt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={resetWindowLayout}
                  className="text-slate-300 hover:text-white px-2 py-1 rounded hover:bg-slate-800"
                >
                  Aranjează ferestre
                </button>
                <button
                  type="button"
                  onClick={closeAllWindows}
                  className="text-slate-400 hover:text-amber-300 px-2 py-1 rounded hover:bg-slate-800"
                >
                  Închide tot
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Taskbar */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
            <button
              type="button"
              onClick={() => setStartMenuOpen((prev) => !prev)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                startMenuOpen
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Meniu
            </button>

            <span aria-hidden="true" className="h-5 w-px bg-slate-700 mx-0.5 shrink-0" />

            {openWindowList.map((w) => {
              const active = !w.minimized && w.z === topZ;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => (active ? minimizeWindow(w.id) : focusWindow(w.id))}
                  className={`rounded-md px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-slate-700 text-white font-medium'
                      : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {w.title}
                </button>
              );
            })}
          </div>

          <div className="text-right font-mono tabular-nums text-[11px] leading-tight text-slate-300 shrink-0 pl-2">
            <div>{clock.time}</div>
            <div className="text-slate-500">{clock.dateLabel}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
