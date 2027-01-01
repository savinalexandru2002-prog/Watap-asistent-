import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  QrCode,
  MessageCircle,
  RefreshCw,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  Sparkles,
  LogOut,
  Bot,
  Check,
  Upload,
  Image,
  KeyRound,
  ArrowLeftRight,
  Copy,
  CheckCheck,
  Cloud,
  Cpu,
  Zap,
  Brain,
  Database,
  User,
  Terminal,
  Monitor,
  Wrench,
  Play,
  Crown,
  Plus,
  X,
  UserPlus,
  UserCheck,
  Search,
  Shield,
  Eye,
  Shuffle,
  Flame,
  Globe,
  ExternalLink,
  Square,
  Radar,
  Radio,
  Send,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import { authedFetch } from './lib/authedFetch.ts';
import { syncBackupToFirestore, syncMemoryFilesToFirestore } from './lib/firestoreBackup.ts';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import { ScpMissionControl } from './components/ScpMissionControl.tsx';
import { MilitaryAlphabetPanel } from './components/MilitaryAlphabetPanel.tsx';
import { AuthGate2027 } from './components/AuthGate2027.tsx';
import { AutonomousTeamDashboard } from './components/AutonomousTeamDashboard.tsx';
import { SmartMessagingPanel } from './components/SmartMessagingPanel.tsx';
import { TelegramPanel } from './components/TelegramPanel.tsx';
import { GoogleTasksPanel } from './components/GoogleTasksPanel.tsx';
import { SocialAvatarLookup } from './components/SocialAvatarLookup.tsx';
import { AccountApprovalsPanel } from './components/AccountApprovalsPanel.tsx';
import { UserPersonalWorkspaceTabs } from './components/UserPersonalWorkspaceTabs.tsx';
import { KaliDefenseLabPage } from './components/KaliDefenseLabPage.tsx';
import { OwnerDesktopPage } from './components/OwnerDesktopPage.tsx';
import { CalendarPage } from './components/CalendarPage.tsx';
import adminAvatar2027 from './assets/images/admin_avatar_2027_1797006931562.jpg';

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface VipContact {
  jid: string;
  name: string;
  phone?: string;
  addedAt: string;
  quietFromHour?: number;
  quietUntilHour?: number;
}

interface WhatsAppStatus {
  isConnected: boolean;
  status?: string;
  statusLabel?: string;
  isRegistered?: boolean;
  connectionMethod?: 'qr' | 'pairing';
  qrCodeUrl: string | null;
  pairingCode: string | null;
  pairingPhone?: string | null;
  userPhone: string | null;
  userName: string | null;
  connectedAt: string | null;
  checkedAt?: string;
  checkedAtRo?: string;
  currentAvatarUrl?: string;
  lastAvatarUpdated?: string | null;
  avatarCooldownRemaining?: number;
  avatarBatch?: string[];
  avatarBatchApplied?: string[];
  avatarBatchNumber?: number;
  avatarActiveThemeQuery?: string;
  logs: Array<{
    id: string;
    sender: 'contact' | 'ai' | 'system';
    from: string;
    text: string;
    time: string;
  }>;
}

interface AISettings {
  mode: 'world_council' | 'ensemble' | 'flash' | 'lite' | 'scp';
  systemInstruction: string;
  autoAvatarEnabled: boolean;
  autoAvatarQuery: string;
  autoAvatarIntervalMinutes: number;
  autoUpdateEnabled?: boolean;
  quietFromHour?: number;
  quietUntilHour?: number;
  requireNonVipApproval?: boolean;
}

interface WorldAiProviderItem {
  id: string;
  name: string;
  organization: string;
  model: string;
  specialty: string;
  isDirectKeyConfigured: boolean;
  executionMode: 'direct-api' | 'gemini-primary' | 'open-gateway' | 'universal-router';
  lifecycle?: 'classic' | 'active' | 'new';
  firstSeenAt?: string;
  lastVerifiedAt?: string;
  verifiedWorking?: boolean;
  trafficState?: 'green' | 'yellow' | 'grey';
  errorCode?: string | null;
  cooldownUntil?: string | null;
  lastTestPassed?: boolean | null;
  lastTestError?: string | null;
  capabilities?: Array<'text' | 'vision' | 'audio' | 'image'>;
  catalogModelId?: string;
  sourceUrl?: string;
}

interface GithubDiagnosticItem {
  tokenLabel: string;
  endpoint: string;
  model: string;
  statusCode: string;
  testedAt: string;
}

interface GeminiDiagnosticItem {
  keyLabel: string;
  model: string;
  statusCode: string;
  testedAt: string;
}

interface RosterSummaryData {
  totalCount: number;
  classicCount: number;
  activeCount: number;
  newCount: number;
  newlyAddedNames: string[];
  lastRosterSyncAt: string;
}

interface AiEvolutionItem {
  id: string;
  createdAt: string;
  trigger: 'auto' | 'manual';
  enginesParticipated: string[];
  summary: string;
  appliedOptimizations: string[];
}

export interface SystemVerificationReportData {
  id: string;
  runAt: string;
  nextRunAt: string;
  cycleIntervalSeconds: number;
  overallStatus: 'OPTIMAL' | 'DEGRADED' | 'REPAIRED';
  healthScore: number;
  checks: {
    database: { ok: boolean; latencyMs: number | null; messageCount: number; details: string };
    whatsapp: { status: string; userPhone: string | null; userName: string | null; pairingReady: boolean; qrReady: boolean; details: string };
    aiCouncilAndMuse: { ok: boolean; testedEngines: string[]; museInnPlusStatus: string; singleCallLatencyMs: number; testSampleReply: string; failoverActive: boolean };
    imageThemeEngine: { ok: boolean; activeTheme: string; imagesCount: number; pollinationsThematicReady: boolean };
    selfHealingWatchdog: { ok: boolean; watchdogIntervalSeconds: number; autoHealsCount: number; lastAutoHeal: string };
  };
  summaryRomanian: string;
  actionItems: string[];
}

type DailySyncPageId = 'connect' | 'avatar' | 'ai' | 'scp' | 'cd' | 'zrok';
type AppPageId = DailySyncPageId | 'alphabet' | 'autonomous' | 'telegram' | 'tasks' | 'approvals' | 'kali' | 'pc' | 'calendar';

interface DailyGlobalSyncData {
  dateKey: string;
  lastRunAt: string;
  nextRunAt: string;
  trigger: 'startup' | 'daily' | 'manual';
  totalKnownModelsOnline: number;
  familiesCount: number;
  featuredGlobalModels: Array<{
    id: string;
    name: string;
    org: string;
    contextLength?: number;
    modality?: string;
    era?: 'classic' | 'new';
  }>;
  providersSnapshot?: WorldAiProviderItem[];
  rosterSummary?: RosterSummaryData;
  webSources: Array<{ title: string; uri: string }>;
  enginesUsed: string[];
  globalHeadline: string;
  recommendedAvatarQuery: string;
  dailyScpTopic: string;
  pageUpdates: Record<
    string,
    {
      pageId: string;
      title: string;
      summary: string;
      recommendation: string;
      actionLabel: string;
      payload?: string;
      updatedAt: string;
    }
  >;
  partial?: boolean;
  failedSources?: string[];
  liveSummaryText?: string;
  history: Array<{
    dateKey: string;
    ranAt: string;
    trigger: string;
    totalKnownModelsOnline: number;
    familiesCount: number;
    enginesUsed: string[];
    globalHeadline: string;
  }>;
}

interface CloudSqlStats {
  success: boolean;
  connected?: boolean;
  database: string;
  status: string;
  latencyMs?: number | null;
  uptimeSeconds: number;
  totalMessages?: number;
  totalPersistedMessages: number;
  lastHeartbeat: any;
  checkedAt?: string;
  checkedAtRo?: string;
}

interface PersistentMessage {
  id: number;
  msgId: string;
  sender: string;
  senderName: string | null;
  text: string;
  aiReply: string | null;
  modelUsed: string | null;
  isFromMe: boolean;
  createdAt: string;
}

interface ZrokStatus {
  binaryInstalled: boolean;
  version: string | null;
  isEnabled: boolean;
  isRunning: boolean;
  tunnelState?: 'activ' | 'oprit_de_proprietar' | 'eroare' | 'oprit';
  statusLabel?: string;
  stoppedByOwner?: boolean;
  stoppedAtRo?: string | null;
  authPaused?: boolean;
  errorCode?: string | null;
  errorAtRo?: string | null;
  publicUrl: string | null;
  zrokUrl?: string | null;
  cloudflareUrl?: string | null;
  tunnelProvider?: 'zrok' | 'cloudflare' | null;
  fallbackNotice?: string | null;
  customName: string;
  autoStart: boolean;
  hasToken: boolean;
  maskedToken: string | null;
  hasBasicAuth: boolean;
  error: string | null;
  errorAt?: string | null;
  logs: string[];
}

const LOCAL_FALLBACK_AVATAR_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#0B0E14"/><circle cx="100" cy="78" r="30" fill="#10b981" opacity="0.35"/><path d="M48 168c0-28 23-46 52-46s52 18 52 46" fill="#10b981" opacity="0.25"/></svg>`
  );

function AuthedImg({
  src,
  fallbackSrc,
  proxyFallbackSrc,
  alt,
  className,
  referrerPolicy,
}: {
  src: string;
  fallbackSrc: string;
  proxyFallbackSrc?: string;
  alt: string;
  className?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
}) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    src.startsWith('/api/images/') ? LOCAL_FALLBACK_AVATAR_SVG : src
  );
  const stageRef = useRef<number>(0);

  useEffect(() => {
    stageRef.current = 0;
    let active = true;
    let objectUrl: string | null = null;
    if (!src) {
      setResolvedSrc(fallbackSrc.startsWith('/api/images/') ? LOCAL_FALLBACK_AVATAR_SVG : fallbackSrc);
      return;
    }
    if (!src.startsWith('/api/images/')) {
      setResolvedSrc(src);
      return;
    }
    (async () => {
      try {
        const res = await authedFetch(src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      } catch {
        if (active) {
          setResolvedSrc(fallbackSrc.startsWith('/api/images/') ? LOCAL_FALLBACK_AVATAR_SVG : fallbackSrc);
        }
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, fallbackSrc]);

  const loadAuthed = async (url: string) => {
    try {
      const res = await authedFetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  };

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      referrerPolicy={referrerPolicy}
      onError={async () => {
        if (stageRef.current === 0 && proxyFallbackSrc && src.startsWith('http')) {
          stageRef.current = 1;
          const obj = await loadAuthed(proxyFallbackSrc);
          if (obj) {
            setResolvedSrc(obj);
            return;
          }
        }
        if (stageRef.current < 2 && fallbackSrc.startsWith('/api/images/')) {
          stageRef.current = 2;
          const obj = await loadAuthed(fallbackSrc);
          if (obj) {
            setResolvedSrc(obj);
            return;
          }
        }
        setResolvedSrc(LOCAL_FALLBACK_AVATAR_SVG);
      }}
    />
  );
}

function normalizePhoneClient(raw?: string | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = '40' + digits.slice(1);
  return digits;
}

function phonesMatchClient(aRaw?: string | null, bRaw?: string | null): boolean {
  const a = normalizePhoneClient(aRaw);
  const b = normalizePhoneClient(bRaw);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (a.length >= 9 && b.length >= 9 && a.slice(-9) === b.slice(-9)) return true;
  return false;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppPageId>('connect');
  const [bgTheme, setBgTheme] = useState<{ mode: 'normal' | 'gta6' | 'generated'; generatedDataUrl?: string | null }>({
    mode: 'normal',
    generatedDataUrl: null,
  });
  const [zrokStatus, setZrokStatus] = useState<ZrokStatus | null>(null);
  const [zrokTokenInput, setZrokTokenInput] = useState('');
  const [zrokCustomNameInput, setZrokCustomNameInput] = useState('');
  const [zrokBasicAuthInput, setZrokBasicAuthInput] = useState('');
  const [zrokAutoStartInput, setZrokAutoStartInput] = useState(false);
  const [zrokActionLoading, setZrokActionLoading] = useState(false);
  const [zrokCopiedUrl, setZrokCopiedUrl] = useState(false);
  const [zrokTestLoading, setZrokTestLoading] = useState(false);
  const [zrokQrDataUrl, setZrokQrDataUrl] = useState<string | null>(null);
  const [mobileAdminToken, setMobileAdminToken] = useState<string | null>(null);
  const [zrokTestReport, setZrokTestReport] = useState<{
    success: boolean;
    overallStatus: string;
    checkedAt: string;
    checks: Array<{
      id: string;
      name: string;
      passed: boolean;
      status: 'PASS' | 'WARN' | 'FAIL';
      details: string;
      durationMs: number;
    }>;
  } | null>(null);

  const [user, setUser] = useState<AppUser | FirebaseUser | null>(() => {
    try {
      const cached = localStorage.getItem('alexia_active_user');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [authLoading, setAuthLoading] = useState<boolean>(() => {
    try {
      return !localStorage.getItem('alexia_active_user');
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const onThemeUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail && typeof detail === 'object' && detail.mode) {
        setBgTheme({
          mode: detail.mode === 'gta6' || detail.mode === 'generated' ? detail.mode : 'normal',
          generatedDataUrl: typeof detail.generatedDataUrl === 'string' ? detail.generatedDataUrl : null,
        });
      }
    };
    window.addEventListener('alexia-bg-theme-updated', onThemeUpdated);
    return () => window.removeEventListener('alexia-bg-theme-updated', onThemeUpdated);
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authedFetch('/api/background-theme')
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (!cancelled && d?.theme?.mode) {
          setBgTheme({
            mode: d.theme.mode === 'gta6' || d.theme.mode === 'generated' ? d.theme.mode : 'normal',
            generatedDataUrl: typeof d.theme.generatedDataUrl === 'string' ? d.theme.generatedDataUrl : null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);
  const [roTimeLabel, setRoTimeLabel] = useState<string>(() => {
    try {
      return new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    } catch {
      return '';
    }
  });
  useEffect(() => {
    const updateClock = () => {
      try {
        setRoTimeLabel(
          new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
        );
      } catch {}
    };
    updateClock();
    const t = setInterval(updateClock, 30_000);
    return () => clearInterval(t);
  }, []);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // VIP Contacts & Sub-View Usability State
  const [vipContacts, setVipContacts] = useState<VipContact[]>([]);
  const [vipFilterOnly, setVipFilterOnly] = useState(false);
  const [aiSubTab, setAiSubTab] = useState<'engines' | 'council' | 'vip' | 'journal'>('engines');
  const [msgSearchQuery, setMsgSearchQuery] = useState('');
  const [zrokLogsOpen, setZrokLogsOpen] = useState(false);
  const [newVipPhone, setNewVipPhone] = useState('');
  const [newVipName, setNewVipName] = useState('');
  const [vipActionLoading, setVipActionLoading] = useState(false);

  // Stage 1-4 Dashboard Controls State
  const [botEnabled, setBotEnabled] = useState<boolean>(true);
  const [systemAlerts, setSystemAlerts] = useState<Array<{ id: string; severity: string; title: string; message: string; action: string }>>([]);
  const [dailySummary, setDailySummary] = useState<{
    date: string;
    healthScore: number;
    healthStatus: string;
    checkedAt?: string;
    checkedAtRo?: string;
    breakdown?: {
      whatsapp: { points: number; max: number };
      database: { points: number; max: number };
      ai: { points: number; max: number };
      zrok: { points: number; max: number };
    };
    whatsappStatus?: string;
    whatsappStatusLabel?: string;
    lastRemyVerdict: string;
    summaryText: string;
    stats: { repliedCount: number; ignoredCount: number; antispamCount: number; vipCount: number; totalMessages?: number; dbLatencyMs?: number | null };
  } | null>(null);
  const [mobileSimpleView, setMobileSimpleView] = useState<boolean>(false);
  const [telegramSummary, setTelegramSummary] = useState<{
    configured: boolean;
    state: 'unconfigured' | 'connected' | 'stopped' | 'error';
    statusLabel: string;
  } | null>(null);

  // World AI Council & Autonomous Evolution State
  const [worldProviders, setWorldProviders] = useState<WorldAiProviderItem[]>([]);
  const [githubDiagnostics, setGithubDiagnostics] = useState<GithubDiagnosticItem[]>([]);
  const [geminiDiagnostics, setGeminiDiagnostics] = useState<GeminiDiagnosticItem[]>([]);
  const [evolutionHistory, setEvolutionHistory] = useState<AiEvolutionItem[]>([]);
  const [lastEvolutionAt, setLastEvolutionAt] = useState<string | null>(null);
  const [councilSelectedProvider, setCouncilSelectedProvider] = useState<string>('swarm');
  const [councilMediaType, setCouncilMediaType] = useState<'text' | 'image' | 'audio' | 'video'>('text');
  const [councilPrompt, setCouncilPrompt] = useState('Analizează aplicația Alexia și propune 3 optimizări rapide pentru WhatsApp și S.C.P. Mission PC.');
  const [councilRunning, setCouncilRunning] = useState(false);
  const [evolvingNow, setEvolvingNow] = useState(false);
  const [councilResult, setCouncilResult] = useState<{
    type?: 'text' | 'image' | 'audio' | 'video';
    text: string;
    modelUsed: string;
    routedVia: string;
    enginesUsed: string[];
    opinions?: Array<{ providerName: string; role: string; text: string; durationMs: number; modelUsed: string }>;
    images?: Array<{ slot: number; label: string; prompt: string; url: string }>;
    base64?: string;
    mimetype?: string;
    seconds?: number;
    scenePrompts?: string[];
    durationMs: number;
  } | null>(null);
  const [dailySync, setDailySync] = useState<DailyGlobalSyncData | null>(null);
  const [dailySyncRunning, setDailySyncRunning] = useState(false);
  const [rosterSummary, setRosterSummary] = useState<RosterSummaryData | null>(null);
  const [rosterFilter, setRosterFilter] = useState<'all' | 'new' | 'classic'>('all');
  const [scpExternalSignal, setScpExternalSignal] = useState<{ query: string; nonce: number } | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [verificationReport, setVerificationReport] = useState<SystemVerificationReportData | null>(null);
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [aiStudioStatus, setAiStudioStatus] = useState<{
    aiStudioConnected: boolean;
    totalRosterEngines: number;
    totalGlobalCatalogModels: number;
    engines: Array<{ id: string; name: string; organization: string; model: string; ready: boolean }>;
  } | null>(null);
  const [problemInput, setProblemInput] = useState('');
  const [solvingProblem, setSolvingProblem] = useState(false);
  const [solvedProblemsHistory, setSolvedProblemsHistory] = useState<
    Array<{
      id: string;
      problem: string;
      diagnosis: string;
      actionsExecuted: string[];
      enginesUsed: string[];
      opinions?: Array<{ providerName: string; role: string; modelUsed: string; text: string; durationMs: number }>;
      healthScoreAfter: number;
      overallStatusAfter: string;
      createdAt: string;
    }>
  >([]);

  const [status, setStatus] = useState<WhatsAppStatus>({
    isConnected: false,
    isRegistered: false,
    connectionMethod: 'qr',
    qrCodeUrl: null,
    pairingCode: null,
    userPhone: null,
    userName: null,
    connectedAt: null,
    logs: [],
  });

  const [persistentMessages, setPersistentMessages] = useState<PersistentMessage[]>([]);
  const [cloudSqlStats, setCloudSqlStats] = useState<CloudSqlStats | null>(null);

  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    if (!actionNotice) return;
    const timer = setTimeout(() => setActionNotice(null), 4800);
    return () => clearTimeout(timer);
  }, [actionNotice]);

  // Connection mode switch: 'qr' vs 'pairing'
  const [activeMethod, setActiveMethod] = useState<'qr' | 'pairing'>('qr');
  const [appTypeGuide, setAppTypeGuide] = useState<'messenger' | 'business'>('messenger');
  const [phoneNumberInput, setPhoneNumberInput] = useState('');
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [waStatusError, setWaStatusError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Profile Picture state
  const [currentAvatarUrl, setCurrentAvatarUrl] = useState<string>(adminAvatar2027);
  const [searchResults, setSearchResults] = useState<string[]>([]);
  const [imageDetailsMap, setImageDetailsMap] = useState<Record<string, { sourceLabel: string; theme: string; isGenerated?: boolean }>>({});
  const [multiThemeMode, setMultiThemeMode] = useState(true);
  const [generatingAvatar, setGeneratingAvatar] = useState(false);
  const [updatingAvatar, setUpdatingAvatar] = useState(false);
  const [selectedThemeCategory, setSelectedThemeCategory] = useState('Peisaje');
  const [activeThemeQuery, setActiveThemeQuery] = useState('peisaj natura landscape munte apus');
  const [customSearchQuery, setCustomSearchQuery] = useState('');
  const [galleryPageOffset, setGalleryPageOffset] = useState(0);
  const [appliedInBatch, setAppliedInBatch] = useState<string[]>([]);
  const [seenGalleryUrls, setSeenGalleryUrls] = useState<string[]>([]);
  const [autoNextBatchAfter5, setAutoNextBatchAfter5] = useState(true);
  const [themeGroupFilter, setThemeGroupFilter] = useState<'all' | 'music' | 'popular' | 'gaming' | 'scifi' | 'fantasy' | 'anomalies' | 'style'>('all');
  const [avatarSubTab, setAvatarSubTab] = useState<'studio' | 'social'>('studio');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInitializedRef = useRef(false);

  const ALL_THEMES = [
    // Muzică & Trupe
    { id: 'BigTimeRush', label: '🎤 Big Time Rush', query: 'Big Time Rush band concert', group: 'music' },
    { id: 'BTS', label: '💜 BTS (Bangtan)', query: 'BTS Bangtan Boys K-Pop concert', group: 'music' },
    { id: 'StrayKids', label: '⚡ Stray Kids (SKZ)', query: 'Stray Kids SKZ K-Pop', group: 'music' },
    { id: 'BTR_BTS_SKZ', label: '🎶 Big Time Rush + BTS + Stray Kids', query: 'Big Time Rush BTS Stray Kids concert', group: 'music' },
    { id: 'BLACKPINK', label: '🖤💗 BLACKPINK', query: 'BLACKPINK K-Pop stage concert', group: 'music' },
    { id: 'TWICE', label: '🍭 TWICE & NewJeans', query: 'TWICE NewJeans K-Pop group', group: 'music' },
    { id: 'Muzica', label: '🎸 Rock, Rap & DJ Neon', query: 'electric guitar concert dj neon', group: 'music' },
    { id: 'PhonkJDM', label: '🏎️ Phonk & JDM Drift', query: 'jdm sports car neon night drift', group: 'music' },
    { id: 'Synthwave', label: '🌆 Synthwave & Retrowave', query: 'synthwave retrowave neon sunset', group: 'music' },
    { id: 'KPopNeon', label: '✨ K-Pop Concert Arena', query: 'kpop concert lightstick stage lights', group: 'music' },

    // Populare
    { id: 'Peisaje', label: '🏔️ Peisaje & Natură', query: 'mountain sunset nature landscape', group: 'popular' },
    { id: 'Mașini', label: '🏁 Supercars & Viteză', query: 'supercar ferrari', group: 'popular' },
    { id: 'Cyberpunk', label: '🦾 Cyberpunk 2077', query: 'cyberpunk neon city', group: 'popular' },
    { id: 'ZeroTwo', label: '🌸 Zero Two (Anime)', query: 'Zero Two Darling in the Franxx', group: 'popular' },
    { id: 'Animale', label: '🐺 Animale & Feline', query: 'wolf tiger lion wildlife', group: 'popular' },
    { id: 'Spațiu', label: '🌌 Spațiu & Galaxii', query: 'nebula galaxy deep space', group: 'popular' },
    { id: 'Anime', label: '⛩️ Anime & Shonen', query: 'anime character wallpaper', group: 'popular' },
    { id: 'Oraș', label: '🌃 Metropole Nocturne', query: 'tokyo night skyline city', group: 'popular' },
    { id: 'Aurora', label: '❄️ Aurora Boreală', query: 'aurora borealis northern lights night', group: 'popular' },
    { id: 'Tropical', label: '🏝️ Plajă Tropicală & Apus', query: 'tropical beach palm trees sunset', group: 'popular' },

    // Anime, Gaming & Filme
    { id: 'Naruto', label: '🍥 Naruto & Akatsuki', query: 'Naruto Shippuden anime wallpaper', group: 'gaming' },
    { id: 'DemonSlayer', label: '⚔️ Demon Slayer', query: 'Demon Slayer Kimetsu no Yaiba anime', group: 'gaming' },
    { id: 'JujutsuKaisen', label: '🟣 Jujutsu Kaisen (Gojo)', query: 'Jujutsu Kaisen Gojo anime', group: 'gaming' },
    { id: 'OnePiece', label: '🏴‍☠️ One Piece (Luffy)', query: 'One Piece Luffy anime', group: 'gaming' },
    { id: 'SoloLeveling', label: '🗡️ Solo Leveling', query: 'Solo Leveling Sung Jin Woo anime', group: 'gaming' },
    { id: 'AttackOnTitan', label: '🛡️ Attack on Titan', query: 'Attack on Titan Levi anime', group: 'gaming' },
    { id: 'GTA', label: '🌴 GTA & Vice City Neon', query: 'vice city neon palms night car', group: 'gaming' },
    { id: 'Minecraft', label: '🧱 Minecraft Shaders', query: 'minecraft shaders landscape castle', group: 'gaming' },
    { id: 'Valorant', label: '🎯 Valorant & FPS Neon', query: 'Valorant Jett gaming neon art', group: 'gaming' },
    { id: 'LoL', label: '🏆 League of Legends', query: 'League of Legends Arcane champion art', group: 'gaming' },
    { id: 'SpiderMan', label: '🕷️ Spider-Man & Marvel', query: 'Spider-Man Marvel hero city', group: 'gaming' },
    { id: 'Batman', label: '🦇 Batman & Gotham', query: 'dark gotham city rain night hero', group: 'gaming' },
    { id: 'StarWars', label: '✨ Star Wars & Jedi', query: 'jedi lightsaber galaxy sci-fi', group: 'gaming' },
    { id: 'Hogwarts', label: '🪄 Harry Potter & Hogwarts', query: 'hogwarts wizard castle magic night', group: 'gaming' },

    // Sci-Fi
    { id: 'Matrix', label: '💻 Hacking & Matrix', query: 'matrix digital hacker code', group: 'scifi' },
    { id: 'Nave', label: '🚀 Nave & Stații Orbitale', query: 'spaceship sci-fi orbital station', group: 'scifi' },
    { id: 'Solarpunk', label: '🌿 Solarpunk & Megastructuri', query: 'solarpunk futuristic city', group: 'scifi' },
    { id: 'Mecha', label: '🤖 Mecha & Gundam', query: 'giant mecha robot sci-fi', group: 'scifi' },
    { id: 'Steampunk', label: '⚙️ Steampunk Clockwork', query: 'steampunk airship gears brass', group: 'scifi' },
    { id: 'Androids', label: '🧬 AI Robots & Androids', query: 'futuristic android robot neon portrait', group: 'scifi' },

    // Fantezie
    { id: 'Succubus', label: '😈 Succubus Fantasy', query: 'succubus anime wings horns', group: 'fantasy' },
    { id: 'Dragoni', label: '🐉 Dragoni & Bestii Mitice', query: 'dragon fantasy epic', group: 'fantasy' },
    { id: 'DarkFantasy', label: '⚔️ Dark Fantasy & Souls', query: 'dark fantasy knight', group: 'fantasy' },
    { id: 'Magie', label: '🔮 Magie & Runice Arcane', query: 'magic wizard arcane runes', group: 'fantasy' },
    { id: 'Zei', label: '⚡ Zei Mitologici', query: 'mythology god zeus odin', group: 'fantasy' },
    { id: 'Vampiri', label: '🧛 Castele & Vampiri', query: 'vampire gothic dark castle', group: 'fantasy' },
    { id: 'Valkirii', label: '🪽 Îngeri & Valkirii', query: 'valkyrie angel wings armor fantasy', group: 'fantasy' },
    { id: 'Elfi', label: '🧝 Păduri Elfi & Regate', query: 'elven enchanted forest glowing', group: 'fantasy' },

    // Anomalii & SCP
    { id: 'SCP', label: '☢️ SCP Foundation (Keter)', query: 'SCP Foundation containment anomaly', group: 'anomalies' },
    { id: 'Portale', label: '🌀 Găuri de Vierme & Portale', query: 'wormhole cosmic portal', group: 'anomalies' },
    { id: 'Cthulhu', label: '🐙 Cosmic Horror & Cthulhu', query: 'cthulhu lovecraft horror', group: 'anomalies' },
    { id: 'Abis', label: '🌊 Abis Subacvatic & Fosa', query: 'deep ocean underwater abyss', group: 'anomalies' },
    { id: 'Backrooms', label: '📼 Glitch Art & Backrooms', query: 'backrooms liminal glitch art', group: 'anomalies' },
    { id: 'Lava', label: '🌋 Planete de Lavă & Vulcan', query: 'volcano lava eruption', group: 'anomalies' },
    { id: 'BlackHole', label: '🕳️ Găuri Negre (Interstellar)', query: 'black hole accretion disk space', group: 'anomalies' },
    { id: 'Piramide', label: '🏺 Piramide & Egipt Antic', query: 'egypt pyramids night stars desert', group: 'anomalies' },

    // Stil & Estetică
    { id: 'Samurai', label: '🥷 Samurai & Katana', query: 'samurai katana warrior', group: 'style' },
    { id: 'Sport', label: '🥊 Sport & Fitness', query: 'boxing fitness gym', group: 'style' },
    { id: 'Minimalist', label: '🖤 Dark Luxury & Obsidian', query: 'minimalist dark obsidian luxury', group: 'style' },
    { id: 'Moto', label: '🏍️ Motociclete Sport', query: 'sport motorcycle superbike night', group: 'style' },
    { id: 'FighterJet', label: '✈️ Avioane Fighter Jet', query: 'fighter jet supersonic clouds', group: 'style' },
    { id: 'Romania', label: '🇷🇴 Castele & Munți România', query: 'romania carpathian mountains bran castle', group: 'style' },
    { id: 'Streetwear', label: '👟 Streetwear & Sneakers', query: 'streetwear urban fashion sneakers neon', group: 'style' },
  ];

  const [customThemes, setCustomThemes] = useState<Array<{ id: string; label: string; query: string; group: string; verifiedWebCount?: number; aiRepaired?: boolean }>>([]);
  const [newThemeInput, setNewThemeInput] = useState('');
  const [newThemeGroup, setNewThemeGroup] = useState('popular');
  const [addingCustomTheme, setAddingCustomTheme] = useState(false);
  const [verifyingThemes, setVerifyingThemes] = useState(false);
  const [themeAuditReport, setThemeAuditReport] = useState<any>(null);
  const [lastSearchVerification, setLastSearchVerification] = useState<{
    resolvedSubject: string;
    verifiedHttpCount: number;
    droppedBrokenCount: number;
    aiRepaired: boolean;
    repairNotes?: string;
    enginesUsed: string[];
  } | null>(null);
  const combinedThemes = [...customThemes, ...ALL_THEMES];

  // Multi-AI Settings state
  const [aiSettings, setAiSettings] = useState<AISettings>({
    mode: 'world_council',
    systemInstruction:
      'Ești Alexandru. Când scrii pe WhatsApp, vorbești exact așa cum scrii tu de obicei: direct, amical, natural, scurt (1-2 fraze) în limba română. Păstrează ideea și intenția mesajului primit, dar răspunde exact cum ar scrie un om real de pe telefon pe WhatsApp. Nu folosi etichete de bot, introduceri artificiale sau limbaj robotic.',
    autoAvatarEnabled: true,
    autoAvatarQuery: 'pinterest aesthetic wallpaper',
    autoAvatarIntervalMinutes: 5,
    autoUpdateEnabled: true,
    quietFromHour: 22,
    quietUntilHour: 7,
    requireNonVipApproval: false,
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [autoTimerSeconds, setAutoTimerSeconds] = useState(300);

  useEffect(() => {
    const timer = setInterval(() => {
      setAutoTimerSeconds((prev) => {
        if (prev <= 1) {
          if (status.isConnected) {
            handleTriggerAutoAvatar();
          }
          return 300;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [status.isConnected]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // AI Sandbox Testing state
  const [testMsgInput, setTestMsgInput] = useState('Salut @Alexandru, cum mă poți ajuta?');
  const [testMsgLoading, setTestMsgLoading] = useState(false);
  const [testMsgReply, setTestMsgReply] = useState<{ text: string; modelUsed: string } | null>(null);

  // AI Agent "cd" Autonomous Terminal State
  const [cdCommand, setCdCommand] = useState('');
  const [cdExecuting, setCdExecuting] = useState(false);
  const [cdStatus, setCdStatus] = useState<any>(null);
  const [cdTerminalLogs, setCdTerminalLogs] = useState<Array<{ id: string; text: string; sender: 'user' | 'cd' | 'system'; time: string }>>([
    {
      id: 'init_1',
      text: 'AI Agent "cd" Kernel v3.8 Autonomous PC Workstation initialized.',
      sender: 'system',
      time: new Date().toLocaleTimeString(),
    },
    {
      id: 'init_2',
      text: 'Sunt AI "cd". Monitorizez sistemul, scriu cod, rulez teste și rezolv autonom orice problemă! Tastează "cd fix" pentru auto-reparare sau pune-mi orice întrebare tehnică.',
      sender: 'cd',
      time: new Date().toLocaleTimeString(),
    },
  ]);

  const inFlightRequestsRef = useRef<Set<string>>(new Set());

  // Apeluri API cu autentificare: token Firebase ID când utilizatorul e
  // logat cu Google, sau X-Admin-Token (ADMIN_API_TOKEN din .env, introdus
  // o dată la loginul direct) pentru „Intră Direct ca Alexandru".
  // Rutele sensibile (POST) cer una dintre ele, altfel răspund 401.
  const authedFetch = async (url: string, options?: RequestInit): Promise<Response> => {
    const headers = new Headers(options?.headers || {});
    try {
      const token = await auth.currentUser?.getIdToken();
      if (token) headers.set('X-Firebase-Authorization', `Bearer ${token}`);
    } catch {}
    if (!headers.has('X-Firebase-Authorization')) {
      try {
        const adminToken = localStorage.getItem('alexia_admin_token');
        if (adminToken) headers.set('X-Admin-Token', adminToken);
      } catch {}
    }
    return fetch(url, { ...options, headers });
  };

  const fetchJsonSafe = async <T = any>(
    url: string,
    options?: RequestInit,
    timeoutMs: number = 9000
  ): Promise<{ ok: boolean; data?: T; transient?: boolean; status?: number; error?: string }> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, transient: true };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await authedFetch(url, { ...options, signal: controller.signal });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        let errText: string | undefined;
        if (contentType.includes('application/json')) {
          try {
            const errJson = await res.json();
            errText = errJson?.error || errJson?.message;
          } catch {}
        }
        if ([502, 503, 504, 429].includes(res.status) || !contentType.includes('application/json')) {
          return { ok: false, transient: true, status: res.status, error: errText };
        }
        return { ok: false, status: res.status, error: errText };
      }
      const data = (await res.json()) as T;
      return { ok: true, data, status: res.status };
    } catch {
      return { ok: false, transient: true };
    } finally {
      clearTimeout(timer);
    }
  };

  // Detectează tokenul admin în URL pentru autologin instant de pe telefon/tunel
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      let extractedToken: string | null = null;
      if (hash.includes('adm=')) {
        const match = hash.match(/adm=([a-zA-Z0-9_-]+)/);
        if (match && match[1]) extractedToken = match[1];
      } else if (search.includes('adm=')) {
        const match = search.match(/adm=([a-zA-Z0-9_-]+)/);
        if (match && match[1]) extractedToken = match[1];
      }
      if (extractedToken) {
        localStorage.setItem('alexia_admin_token', extractedToken);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
        handleDirectLogin(extractedToken);
      }
    } catch {}
  }, []);

  // Încarcă credențialele de acces mobil pentru proprietar
  useEffect(() => {
    if (user) {
      authedFetch('/api/auth/mobile-credentials')
        .then((r) => r.json())
        .then((d) => {
          if (d?.success && d?.adminToken) {
            setMobileAdminToken(d.adminToken);
            try {
              if (!localStorage.getItem('alexia_admin_token')) {
                localStorage.setItem('alexia_admin_token', d.adminToken);
              }
            } catch {}
          }
        })
        .catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const base = zrokStatus?.publicUrl || window.location.href;
    const targetUrl = mobileAdminToken ? `${base}#adm=${mobileAdminToken}` : base;
    QRCode.toDataURL(targetUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#05070B', light: '#ffffff' },
    })
      .then(setZrokQrDataUrl)
      .catch(() => setZrokQrDataUrl(null));
  }, [zrokStatus?.publicUrl, mobileAdminToken, activeTab]);

  const fetchCdStatus = async () => {
    if (inFlightRequestsRef.current.has('cd')) return;
    inFlightRequestsRef.current.add('cd');
    try {
      const result = await fetchJsonSafe<any>('/api/cd/status');
      if (result.ok && result.data?.success) {
        setCdStatus(result.data);
      }
    } finally {
      inFlightRequestsRef.current.delete('cd');
    }
  };

  const handleExecuteCdCommand = async (cmdToRun?: string) => {
    const targetCmd = cmdToRun || cdCommand;
    if (!targetCmd || !targetCmd.trim()) return;

    const timeStr = new Date().toLocaleTimeString();
    const userLog = { id: Date.now().toString(), text: targetCmd, sender: 'user' as const, time: timeStr };

    setCdTerminalLogs((prev) => [...prev, userLog]);
    if (!cmdToRun) setCdCommand('');
    setCdExecuting(true);

    if (targetCmd.trim().toLowerCase() === 'cd clear' || targetCmd.trim().toLowerCase() === 'clear') {
      setCdTerminalLogs([{ id: Date.now().toString(), text: 'Consolă curățată de AI "cd".', sender: 'system', time: timeStr }]);
      setCdExecuting(false);
      return;
    }

    try {
      const res = await authedFetch('/api/cd/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: targetCmd }),
      });
      const data = await res.json();
      if (data.success && data.output) {
        setCdTerminalLogs((prev) => [
          ...prev,
          { id: (Date.now() + 1).toString(), text: data.output, sender: 'cd', time: new Date().toLocaleTimeString() },
        ]);
      } else {
        setCdTerminalLogs((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            text: `[Eroare cd]: ${data.error || 'Nu s-a putut executa comanda'}`,
            sender: 'system',
            time: new Date().toLocaleTimeString(),
          },
        ]);
      }
    } catch {
      setCdTerminalLogs((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          text: '[Eroare Rețea]: Nu s-a putut comunica cu nucleul AI "cd".',
          sender: 'system',
          time: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setCdExecuting(false);
      fetchCdStatus();
    }
  };

  const handleRunCdAutoHeal = async () => {
    setCdExecuting(true);
    const timeStr = new Date().toLocaleTimeString();
    setCdTerminalLogs((prev) => [
      ...prev,
      { id: Date.now().toString(), text: '[AUTONOMOUS_REPAIR] AI "cd" declanșează auto-repararea sistemului...', sender: 'system', time: timeStr },
    ]);
    try {
      const res = await authedFetch('/api/cd/auto-heal', { method: 'POST' });
      const data = await res.json();
      if (data.success && data.logs) {
        setCdTerminalLogs((prev) => [
          ...prev,
          { id: (Date.now() + 1).toString(), text: data.logs.join('\n'), sender: 'cd', time: new Date().toLocaleTimeString() },
        ]);
        setActionNotice({ type: 'success', text: 'Diagnosticul și auto-repararea au fost executate de AI "cd".' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la auto-reparare AI cd.' });
    } finally {
      setCdExecuting(false);
      fetchCdStatus();
      fetchStatus();
    }
  };

  const handleTestAiReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testMsgInput.trim()) return;
    setTestMsgLoading(true);
    setTestMsgReply(null);
    try {
      const res = await authedFetch('/api/ai/test-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: testMsgInput, senderName: user?.displayName || 'Alexandru' }),
      });
      const data = await res.json();
      if (data.success) {
        setTestMsgReply({ text: data.text, modelUsed: data.modelUsed });
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Eroare la testare AI.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare de comunicare cu serverul.' });
    } finally {
      setTestMsgLoading(false);
    }
  };

  const loadPinterestGallery = async (customQuery?: string, isNextPage: boolean = false) => {
    setGeneratingAvatar(true);
    const queryToUse = (
      customQuery ||
      customSearchQuery ||
      activeThemeQuery ||
      selectedThemeCategory ||
      aiSettings.autoAvatarQuery ||
      'peisaj natura'
    ).trim();
    if (customQuery) {
      setActiveThemeQuery(customQuery.trim());
    }
    const nextOffset = isNextPage ? galleryPageOffset + 1 : 0;
    setGalleryPageOffset(nextOffset);
    const excludeList = isNextPage ? seenGalleryUrls : [];

    try {
      const res = await authedFetch('/api/ai/search-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: queryToUse,
          offset: nextOffset,
          excludeUrls: excludeList,
          multiTheme: multiThemeMode,
          syncTheme: true,
        }),
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (data && Array.isArray(data.images) && data.images.length > 0) {
        const images10: string[] = data.images.slice(0, 10);
        if (Array.isArray(data.imageDetails)) {
          const nextMap: Record<string, { sourceLabel: string; theme: string; isGenerated?: boolean }> = {};
          for (const d of data.imageDetails) {
            if (d?.url) {
              nextMap[d.url] = {
                sourceLabel: d.sourceLabel || '🌐 Web',
                theme: d.theme || queryToUse,
                isGenerated: Boolean(d.isGenerated),
              };
            }
          }
          setImageDetailsMap((prev) => ({ ...prev, ...nextMap }));
        }
        setSearchResults(images10);
        setAppliedInBatch([]);
        setSeenGalleryUrls((prev) => (isNextPage ? [...prev, ...images10].slice(-200) : images10));
        setCurrentAvatarUrl(images10[0]);
        if (data.syncedTheme) {
          setAiSettings((prev) => ({ ...prev, autoAvatarQuery: data.syncedTheme }));
        }
        setLastSearchVerification({
          resolvedSubject: String(data.resolvedSubject || queryToUse),
          verifiedHttpCount: Number(data.verifiedHttpCount ?? images10.length),
          droppedBrokenCount: Number(data.droppedBrokenCount ?? 0),
          aiRepaired: Boolean(data.aiRepaired),
          repairNotes: data.repairNotes,
          enginesUsed: Array.isArray(data.enginesUsed) ? data.enginesUsed : [],
        });
        setGeneratingAvatar(false);
        return;
      }
    } catch {
      // Fall through to local custom generated fallback (never Pollinations)
    }

    try {
      const selfHealed10: string[] = Array.from({ length: 10 }, (_, i) =>
        `/api/images/generated?theme=${encodeURIComponent(queryToUse)}&variant=${nextOffset * 10 + i}&seed=${Date.now() + i}`
      );
      const fallbackMap: Record<string, { sourceLabel: string; theme: string; isGenerated?: boolean }> = {};
      selfHealed10.forEach((u) => {
        fallbackMap[u] = { sourceLabel: '🎨 Creat Local AI', theme: queryToUse, isGenerated: true };
      });
      setImageDetailsMap((prev) => ({ ...prev, ...fallbackMap }));
      setSearchResults(selfHealed10);
      setAppliedInBatch([]);
      setSeenGalleryUrls((prev) => (isNextPage ? [...prev, ...selfHealed10].slice(-200) : selfHealed10));
      setCurrentAvatarUrl(selfHealed10[0]);
      authedFetch('/api/cd/auto-heal', { method: 'POST' }).catch(() => {});
    } finally {
      setGeneratingAvatar(false);
    }
  };

  const handleRandomTheme = () => {
    const randomTheme = combinedThemes[Math.floor(Math.random() * combinedThemes.length)];
    setSelectedThemeCategory(randomTheme.id);
    setActiveThemeQuery(randomTheme.query);
    setCustomSearchQuery('');
    loadPinterestGallery(randomTheme.query, false);
    setActionNotice({ type: 'info', text: `Temă aleatorie activată: "${randomTheme.label}". S-au verificat 10 imagini noi de pe net.` });
  };

  const handleAddAndVerifyCustomTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newThemeInput.trim();
    if (!raw || addingCustomTheme) return;
    setAddingCustomTheme(true);
    try {
      const res = await authedFetch('/api/ai/custom-themes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: raw, query: raw, group: newThemeGroup }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (Array.isArray(data.themes)) setCustomThemes(data.themes);
        const created = data.theme;
        if (created) {
          setSelectedThemeCategory(created.id);
          setActiveThemeQuery(created.query);
        }
        if (Array.isArray(data.images) && data.images.length > 0) {
          const images10 = data.images.slice(0, 10);
          if (Array.isArray(data.imageDetails)) {
            const nextMap: Record<string, { sourceLabel: string; theme: string; isGenerated?: boolean }> = {};
            for (const d of data.imageDetails) {
              if (d?.url) nextMap[d.url] = { sourceLabel: d.sourceLabel || '🌐 Web', theme: d.theme || raw, isGenerated: Boolean(d.isGenerated) };
            }
            setImageDetailsMap((prev) => ({ ...prev, ...nextMap }));
          }
          setSearchResults(images10);
          setCurrentAvatarUrl(images10[0]);
          setAppliedInBatch([]);
        }
        setLastSearchVerification({
          resolvedSubject: String(data.resolvedSubject || raw),
          verifiedHttpCount: Number(data.verifiedHttpCount ?? 0),
          droppedBrokenCount: Number(data.droppedBrokenCount ?? 0),
          aiRepaired: Boolean(data.aiRepaired),
          repairNotes: data.repairNotes,
          enginesUsed: Array.isArray(data.enginesUsed) ? data.enginesUsed : [],
        });
        setNewThemeInput('');
        setActionNotice({
          type: 'success',
          text: `Tema "${raw}" a fost adăugată și verificată cu toți AI (${data.verifiedHttpCount || 0}/10 poze reale HTTP).`,
        });
      } else {
        setActionNotice({ type: 'error', text: data?.error || 'Nu am putut adăuga tema nouă.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la verificarea temei noi.' });
    } finally {
      setAddingCustomTheme(false);
    }
  };

  const handleVerifyAllThemes = async () => {
    if (verifyingThemes) return;
    setVerifyingThemes(true);
    try {
      const res = await authedFetch('/api/ai/verify-themes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ themes: combinedThemes, countPerTheme: 6, concurrency: 4 }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.report) {
        setThemeAuditReport(data.report);
        setActionNotice({
          type: data.report.failedCount === 0 ? 'success' : 'info',
          text: `Audit complet (${data.report.totalThemes} teme): ${data.report.passedCount} OK, ${data.report.repairedCount} reparate cu AI, ${data.report.partialCount} parțiale, ${data.report.failedCount} eșuate.`,
        });
      } else {
        setActionNotice({ type: 'error', text: data?.error || 'Verificarea temelor a eșuat.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la rularea auditului pentru teme.' });
    } finally {
      setVerifyingThemes(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'avatar') {
      if (searchResults.length === 0) {
        loadPinterestGallery(activeThemeQuery || selectedThemeCategory);
      }
      authedFetch('/api/ai/custom-themes')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d?.themes && Array.isArray(d.themes)) setCustomThemes(d.themes); })
        .catch(() => {});
      authedFetch('/api/ai/verify-themes')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d?.report) setThemeAuditReport(d.report); })
        .catch(() => {});
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'cd') {
      fetchCdStatus();
      fetchVerificationReport();
      const interval = setInterval(() => {
        fetchCdStatus();
        fetchVerificationReport();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  const zrokPrefilledRef = useRef(false);
  const fetchZrokStatus = async () => {
    try {
      const res = await fetchJsonSafe<any>('/api/zrok/status');
      if (res.ok && res.data?.success) {
        const zData = (res.data.status || res.data) as ZrokStatus;
        setZrokStatus(zData);
        if (!zrokPrefilledRef.current) {
          zrokPrefilledRef.current = true;
          if (zData.customName) setZrokCustomNameInput(zData.customName);
          setZrokAutoStartInput(Boolean(zData.autoStart));
        }
      }
    } catch {}
  };

  useEffect(() => {
    if (activeTab === 'zrok') {
      fetchZrokStatus();
      const interval = setInterval(fetchZrokStatus, 4000);
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  const handleEnableZrok = async () => {
    setZrokActionLoading(true);
    try {
      const res = await authedFetch('/api/zrok/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: zrokTokenInput.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Activarea Zrok a eșuat.');
      }
      setZrokStatus((data.status || data) as ZrokStatus);
      setZrokTokenInput('');
      setActionNotice({ type: 'success', text: 'Tunel public pregătit automat.' });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Tunel: ${err.message}` });
    } finally {
      setZrokActionLoading(false);
    }
  };

  const handleStartZrok = async () => {
    setZrokActionLoading(true);
    setActionNotice({ type: 'info', text: 'Se pornește tunelul public automat (Zrok / Cloudflare)...' });
    try {
      const res = await authedFetch('/api/zrok/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customName: zrokCustomNameInput.trim(),
          basicAuth: zrokBasicAuthInput.trim(),
          autoStart: zrokAutoStartInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Nu s-a putut porni tunelul public.');
      }
      const nextStatus = (data.status || data) as ZrokStatus;
      setZrokStatus(nextStatus);
      setActionNotice({
        type: 'success',
        text: nextStatus.publicUrl
          ? `Site-ul este LIVE: ${nextStatus.publicUrl}`
          : 'Tunelul a pornit! Aștept alocarea adresei publice...',
      });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Tunel: ${err.message}` });
      await fetchZrokStatus();
    } finally {
      setZrokActionLoading(false);
    }
  };

  const handleStopZrok = async () => {
    setZrokActionLoading(true);
    try {
      const res = await authedFetch('/api/zrok/stop', { method: 'POST' });
      const data = await res.json();
      setZrokStatus((data.status || data) as ZrokStatus);
      setActionNotice({ type: 'info', text: 'Tunelul public a fost oprit.' });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Tunel: ${err.message}` });
    } finally {
      setZrokActionLoading(false);
    }
  };

  const handleDisableZrok = async () => {
    setZrokActionLoading(true);
    try {
      const res = await authedFetch('/api/zrok/disable', { method: 'POST' });
      const data = await res.json();
      setZrokStatus((data.status || data) as ZrokStatus);
      setZrokCustomNameInput('');
      setZrokBasicAuthInput('');
      setZrokAutoStartInput(false);
      setActionNotice({ type: 'info', text: 'Mediul tunel a fost resetat.' });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Tunel: ${err.message}` });
    } finally {
      setZrokActionLoading(false);
    }
  };

  const handleCopyZrokUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    setZrokCopiedUrl(true);
    setTimeout(() => setZrokCopiedUrl(false), 2500);
  };

  const handleTestZrok = async () => {
    setZrokTestLoading(true);
    try {
      const res = await authedFetch('/api/zrok/test', { method: 'POST' });
      const data = await res.json();
      const reportData = data.report || data;
      setZrokTestReport(reportData);
      await fetchZrokStatus();
      setActionNotice({
        type: reportData.overallStatus === 'ISSUE' ? 'error' : 'success',
        text:
          reportData.overallStatus === 'LIVE'
            ? 'Test Tunel complet: Site-ul răspunde LIVE.'
            : reportData.overallStatus === 'ISSUE'
            ? 'Test Tunel a detectat o atenționare. Verifică diagnosticul.'
            : 'Test Tunel finalizat: configurația este pregătită.',
      });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Eroare test tunel: ${err?.message || 'necunoscută'}` });
    } finally {
      setZrokTestLoading(false);
    }
  };

  useEffect(() => {
    try {
      const cached = localStorage.getItem('alexia_active_user');
      if (cached) {
        setUser(JSON.parse(cached));
        setAuthLoading(false);
      }
    } catch {}

    const safetyTimer = setTimeout(() => setAuthLoading(false), 1800);

    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      clearTimeout(safetyTimer);
      if (u) {
        const uData: AppUser = { uid: u.uid, email: u.email, displayName: u.displayName, photoURL: u.photoURL };
        try {
          localStorage.setItem('alexia_active_user', JSON.stringify(uData));
        } catch {}
        setUser(u);
      }
      setAuthLoading(false);
      if (u) {
        try {
          const token = await u.getIdToken();
          await fetchJsonSafe('/api/auth/sync', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
        } catch {}
      }
    });

    return () => {
      clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const [accountRole, setAccountRole] = useState<'owner' | 'approved' | 'pending' | 'blocked' | null>(null);
  const [userSpaceTheme, setUserSpaceTheme] = useState('default');
  const [userSpaceNote, setUserSpaceNote] = useState('');
  const [userSpaceReports, setUserSpaceReports] = useState<string[]>([]);
  const [userSpaceMemory, setUserSpaceMemory] = useState<string[]>([]);
  const [userSpaceQuota, setUserSpaceQuota] = useState<{ usedToday: number; limitPerDay: number }>({ usedToday: 0, limitPerDay: 20 });
  const [userSpaceCompact, setUserSpaceCompact] = useState<boolean>(false);
  const [userSpaceLang, setUserSpaceLang] = useState<string>('ro');
  const [userSpaceNotice, setUserSpaceNotice] = useState<string | null>(null);
  const [ownerUsersList, setOwnerUsersList] = useState<Array<{ uid: string; email: string; displayName: string | null; status: string }>>([]);
  const [ownerQuotaInputs, setOwnerQuotaInputs] = useState<Record<string, string>>({});
  const [showOwnerUsersModal, setShowOwnerUsersModal] = useState(false);
  const [userSpaceBgPreviewUrl, setUserSpaceBgPreviewUrl] = useState<string | null>(null);
  const [userSpaceBgLoading, setUserSpaceBgLoading] = useState(false);
  const [inspectedUserSpace, setInspectedUserSpace] = useState<{
    uid: string;
    email?: string;
    loading?: boolean;
    error?: string;
    quota?: { usedToday: number; limitPerDay: number };
    settings?: { compact?: boolean; language?: string };
    reportsCount?: number;
    memoryCount?: number;
    backgroundTheme?: { theme?: string } | null;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setAccountRole(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await authedFetch('/api/auth/me');
        const d = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && d.role) {
          setAccountRole(d.role);
          if (d.role === 'approved') {
            const [tRes, rRes, mRes, qRes, sRes] = await Promise.all([
              authedFetch('/api/user/space/background_theme').then((r) => r.json()).catch(() => ({})),
              authedFetch('/api/user/space/reports').then((r) => r.json()).catch(() => ({})),
              authedFetch('/api/user/space/memory').then((r) => r.json()).catch(() => ({})),
              authedFetch('/api/user/space/quota').then((r) => r.json()).catch(() => ({})),
              authedFetch('/api/user/space/settings').then((r) => r.json()).catch(() => ({})),
            ]);
            if (cancelled) return;
            if (tRes?.data?.theme) setUserSpaceTheme(String(tRes.data.theme));
            if (Array.isArray(rRes?.data)) setUserSpaceReports(rRes.data);
            if (Array.isArray(mRes?.data)) setUserSpaceMemory(mRes.data);
            if (qRes?.data && typeof qRes.data.limitPerDay === 'number') setUserSpaceQuota(qRes.data);
            if (sRes?.data && typeof sRes.data === 'object') {
              if (typeof sRes.data.compact === 'boolean') setUserSpaceCompact(sRes.data.compact);
              if (typeof sRes.data.language === 'string' && sRes.data.language) setUserSpaceLang(sRes.data.language);
            }
          }
        } else {
          setAccountRole('pending');
        }
      } catch {
        if (!cancelled) setAccountRole('pending');
      }
    })();
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user || accountRole !== 'owner') return;
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
    const saveNextAt = (ts: number) => {
      try {
        localStorage.setItem('alexia_next_firestore_auto_backup_at', new Date(ts).toISOString());
      } catch {}
    };
    saveNextAt(Date.now() + TWO_HOURS_MS);

    let running = false;
    const runSyncNow = async () => {
      if (running || !auth.currentUser) return;
      running = true;
      try {
        const [snapRes, provRes, memRes] = await Promise.all([
          authedFetch('/api/backup/auto-snapshot').then((r) => r.json()).catch(() => null),
          authedFetch('/api/ai/providers').then((r) => r.json()).catch(() => null),
          authedFetch('/api/owner/memory-files').then((r) => r.json()).catch(() => null),
        ]);
        await syncBackupToFirestore({
          snapshot: snapRes?.snapshot || null,
          globalProviders: Array.isArray(provRes?.providers) ? provRes.providers : undefined,
          source: snapRes?.source === 'local_fallback' ? 'local_fallback' : 'manual_firestore',
        });
        if (Array.isArray(memRes?.entries) && memRes.entries.length > 0) {
          await syncMemoryFilesToFirestore(memRes.entries);
        }
        try {
          localStorage.setItem('alexia_last_firestore_auto_backup_at', new Date().toISOString());
        } catch {}
      } catch {
        // Non-fatal background backup retry on next 2-hour cycle
      } finally {
        saveNextAt(Date.now() + TWO_HOURS_MS);
        running = false;
      }
    };

    try {
      const lastIso = localStorage.getItem('alexia_last_firestore_auto_backup_at');
      const lastMs = lastIso ? Date.parse(lastIso) : 0;
      if (!lastMs || Date.now() - lastMs >= TWO_HOURS_MS) {
        void runSyncNow();
      }
    } catch {
      void runSyncNow();
    }

    const timer = window.setInterval(() => {
      void runSyncNow();
    }, TWO_HOURS_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [user, accountRole]);

  useEffect(() => {
    if (!user || accountRole !== 'owner') return;
    const runFastPoll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchStatus();
      fetchCloudSqlStats();
    };
    const runSlowPoll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchPersistentMessages();
      fetchVipContacts();
      fetchOverviewTelemetry();
      fetchCdStatus();
    };

    fetchStatus();
    fetchAISettings();
    fetchWorldAiProviders();
    fetchDailyGlobalSync();
    fetchCloudSqlStats();
    fetchPersistentMessages();
    fetchVipContacts();
    fetchZrokStatus();
    fetchAiStudioStatus();
    fetchSolvedProblemsHistory();
    fetchOverviewTelemetry();
    fetchCdStatus();
    fetchVerificationReport();

    const fastInterval = setInterval(runFastPoll, 3000);
    const slowInterval = setInterval(runSlowPoll, 8000);
    const dailyPollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchDailyGlobalSync();
    }, 60000);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        fetchStatus();
        fetchCloudSqlStats();
        fetchOverviewTelemetry();
        fetchCdStatus();
        fetchPersistentMessages();
        fetchVipContacts();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
      clearInterval(dailyPollInterval);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [user, accountRole]);

  const fetchStatus = async () => {
    if (inFlightRequestsRef.current.has('status')) return;
    inFlightRequestsRef.current.add('status');
    try {
      const result = await fetchJsonSafe<WhatsAppStatus>('/api/whatsapp/status');
      if (result.ok && result.data) {
        setWaStatusError(null);
        setStatus(result.data);
        if (result.data.currentAvatarUrl && !avatarInitializedRef.current) {
          setCurrentAvatarUrl(result.data.currentAvatarUrl);
          avatarInitializedRef.current = true;
        }
        if (result.data.pairingPhone) {
          setPhoneNumberInput((prev) => prev || result.data!.pairingPhone || '');
        }
        if (result.data.pairingCode) {
          setActiveMethod('pairing');
        }
      } else if (result.status === 401) {
        const msg =
          'Acces neautorizat (401): serverul cere ADMIN_EMAIL (în .env / Secrets pentru login Google) sau ADMIN_API_TOKEN (introdus la conectarea directă).';
        setWaStatusError(msg);
      } else if (result.error) {
        setWaStatusError(result.error);
      }
    } finally {
      inFlightRequestsRef.current.delete('status');
    }
  };

  const fetchAISettings = async () => {
    if (inFlightRequestsRef.current.has('ai_settings')) return;
    inFlightRequestsRef.current.add('ai_settings');
    try {
      const result = await fetchJsonSafe<any>('/api/ai/settings');
      if (result.ok && result.data) {
        const raw = result.data.settings || result.data;
        setAiSettings((prev) => ({
          ...prev,
          ...raw,
          autoAvatarIntervalMinutes:
            raw.autoAvatarIntervalMinutes || raw.autoAvatarInterval || prev.autoAvatarIntervalMinutes || 5,
          autoAvatarQuery: raw.autoAvatarQuery || prev.autoAvatarQuery || 'peisaj natura',
          systemInstruction: raw.systemInstruction || prev.systemInstruction || '',
          mode: raw.mode || prev.mode || 'world_council',
          autoUpdateEnabled: raw.autoUpdateEnabled ?? prev.autoUpdateEnabled ?? true,
          quietFromHour: raw.quietFromHour ?? prev.quietFromHour ?? 22,
          quietUntilHour: raw.quietUntilHour ?? prev.quietUntilHour ?? 7,
          requireNonVipApproval: raw.requireNonVipApproval ?? prev.requireNonVipApproval ?? false,
        }));
        if (raw.autoUpdateEnabled !== undefined) setBotEnabled(raw.autoUpdateEnabled !== false);
      }
    } finally {
      inFlightRequestsRef.current.delete('ai_settings');
    }
  };

  const fetchDailyGlobalSync = async () => {
    if (inFlightRequestsRef.current.has('daily_sync')) return;
    inFlightRequestsRef.current.add('daily_sync');
    try {
      const result = await fetchJsonSafe<{
        success: boolean;
        inFlight?: boolean;
        sync?: DailyGlobalSyncData | null;
      }>('/api/app/daily-sync');
      if (result.ok && result.data?.success && result.data.sync) {
        setDailySync(result.data.sync);
        if (result.data.sync.rosterSummary) {
          setRosterSummary(result.data.sync.rosterSummary);
        }
        if (Array.isArray(result.data.sync.providersSnapshot) && result.data.sync.providersSnapshot.length > 0) {
          setWorldProviders(result.data.sync.providersSnapshot);
        }
      }
    } finally {
      inFlightRequestsRef.current.delete('daily_sync');
    }
  };

  const handleRunDailyGlobalSync = async () => {
    if (dailySyncRunning) return;
    setDailySyncRunning(true);
    setActionNotice({
      type: 'info',
      text: 'Se caută pe internet AI-ii vechi și noi și se actualizează toate cele 6 pagini...',
    });
    try {
      const res = await authedFetch('/api/app/daily-sync/run', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success && data.sync) {
        setDailySync(data.sync);
        if (data.sync.rosterSummary) setRosterSummary(data.sync.rosterSummary);
        await fetchWorldAiProviders();
        setActionNotice({
          type: 'success',
          text: `Toate cele 6 pagini și lista AI (${data.sync.rosterSummary?.totalCount || worldProviders.length} motoare vechi + noi) au fost actualizate (${data.sync.dateKey}).`,
        });
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Actualizarea zilnică globală a eșuat.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Nu s-a putut executa sincronizarea zilnică cu AI-ii globali.' });
    } finally {
      setDailySyncRunning(false);
    }
  };

  const handleApplyDailyPageAction = async () => {
    if (!dailySync) return;
    if (activeTab === 'connect') {
      await fetchStatus();
      setActionNotice({ type: 'info', text: 'Starea sesiunii WhatsApp a fost sincronizată.' });
    } else if (activeTab === 'avatar') {
      const theme = dailySync.recommendedAvatarQuery;
      setActiveThemeQuery(theme);
      setCustomSearchQuery(theme);
      await loadPinterestGallery(theme, false);
      setActionNotice({ type: 'success', text: `Tema zilnică recomandată ("${theme}") a fost încărcată.` });
    } else if (activeTab === 'ai') {
      setAiSubTab('council');
      await fetchWorldAiProviders();
    } else if (activeTab === 'scp') {
      if (dailySync.dailyScpTopic) {
        setScpExternalSignal({ query: dailySync.dailyScpTopic, nonce: Date.now() });
      }
    } else if (activeTab === 'cd') {
      await handleExecuteCdCommand('cd fix');
    } else if (activeTab === 'zrok') {
      await handleTestZrok();
    }
  };

  const fetchWorldAiProviders = async () => {
    if (inFlightRequestsRef.current.has('world_providers')) return;
    inFlightRequestsRef.current.add('world_providers');
    try {
      const result = await fetchJsonSafe<{
        success: boolean;
        providers: WorldAiProviderItem[];
        githubDiagnostics?: GithubDiagnosticItem[];
        geminiDiagnostics?: GeminiDiagnosticItem[];
        rosterSummary?: RosterSummaryData;
        lastAutoEvolutionAt?: string | null;
        evolutionHistory?: AiEvolutionItem[];
      }>('/api/ai/providers');
      if (result.ok && result.data?.success) {
        setWorldProviders(result.data.providers || []);
        setGithubDiagnostics(result.data.githubDiagnostics || []);
        setGeminiDiagnostics(result.data.geminiDiagnostics || []);
        if (result.data.rosterSummary) setRosterSummary(result.data.rosterSummary);
        setEvolutionHistory(result.data.evolutionHistory || []);
        setLastEvolutionAt(result.data.lastAutoEvolutionAt || null);
      }
    } finally {
      inFlightRequestsRef.current.delete('world_providers');
    }
  };

  const handleRunWorldCouncil = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!councilPrompt.trim() || councilRunning) return;
    setCouncilRunning(true);
    try {
      const res = await authedFetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: councilPrompt.trim(),
          provider: councilSelectedProvider,
          type: councilMediaType,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setCouncilResult({
          type: data.type || councilMediaType,
          text: data.text || data.result || '',
          modelUsed: data.modelUsed || 'Consiliul Global AI',
          routedVia: data.routedVia || councilMediaType,
          enginesUsed: data.enginesUsed || [],
          opinions: data.opinions || [],
          images: data.images || undefined,
          base64: data.base64 || undefined,
          mimetype: data.mimetype || undefined,
          seconds: data.seconds || undefined,
          scenePrompts: data.scenePrompts || undefined,
          durationMs: data.durationMs || 0,
        });
      } else {
        setCouncilResult(null);
        setActionNotice({ type: 'error', text: data.error || 'Motorul solicitat nu a răspuns momentan.' });
      }
    } catch {
      setCouncilResult(null);
      setActionNotice({ type: 'error', text: 'Nu s-a putut contacta orchestratorul Multi-AI.' });
    } finally {
      setCouncilRunning(false);
    }
  };

  const handleRunCouncilEvolve = async () => {
    if (evolvingNow) return;
    setEvolvingNow(true);
    setActionNotice({ type: 'info', text: 'Consiliul Global Multi-AI auditează și optimizează aplicația...' });
    try {
      const res = await authedFetch('/api/ai/council-evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.success) {
        if (Array.isArray(data.evolutionHistory)) setEvolutionHistory(data.evolutionHistory);
        if (Array.isArray(data.providers)) setWorldProviders(data.providers);
        if (data.rosterSummary) setRosterSummary(data.rosterSummary);
        if (data.sync) setDailySync(data.sync);
        if (data.record?.createdAt) setLastEvolutionAt(data.record.createdAt);
        setActionNotice({
          type: 'success',
          text: `Lista AI (${data.providers?.length || worldProviders.length} vechi + noi) și toate paginile au fost sincronizate.`,
        });
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Optimizarea nu a reușit.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la rularea auto-actualizării AI.' });
    } finally {
      setEvolvingNow(false);
    }
  };

  const fetchCloudSqlStats = async () => {
    if (inFlightRequestsRef.current.has('cloudsql')) return;
    inFlightRequestsRef.current.add('cloudsql');
    try {
      const result = await fetchJsonSafe<CloudSqlStats>('/api/cloudsql/stats');
      if (result.ok && result.data) {
        setCloudSqlStats(result.data);
      }
    } finally {
      inFlightRequestsRef.current.delete('cloudsql');
    }
  };

  const fetchAiStudioStatus = async () => {
    try {
      const res = await fetchJsonSafe<any>('/api/aistudio/status');
      if (res.ok && res.data?.success) {
        setAiStudioStatus(res.data);
      }
    } catch {}
  };

  const fetchSolvedProblemsHistory = async () => {
    try {
      const res = await fetchJsonSafe<any>('/api/system/solve-problem/history');
      if (res.ok && res.data?.success && Array.isArray(res.data.history)) {
        setSolvedProblemsHistory(res.data.history);
      }
    } catch {}
  };

  const handleSolveProblem = async (e?: React.FormEvent, overrideProblem?: string) => {
    if (e) e.preventDefault();
    const targetText = (overrideProblem ?? problemInput).trim();
    if (!targetText || solvingProblem) return;
    setSolvingProblem(true);
    setActionNotice({
      type: 'info',
      text: '🤖 Toți AI-ii globali analizează problema și execută reparațiile automat...',
    });
    try {
      const res = await authedFetch('/api/system/solve-problem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problem: targetText, autoRepair: true }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.record) {
        if (Array.isArray(data.history)) {
          setSolvedProblemsHistory(data.history);
        } else {
          setSolvedProblemsHistory((prev) => [data.record, ...prev]);
        }
        if (data.verificationReport) {
          setVerificationReport(data.verificationReport);
        }
        if (!overrideProblem) setProblemInput('');
        setCdTerminalLogs((prev) => [
          ...prev,
          { id: `${Date.now()}_u`, text: `🛠️ PROBLEMĂ: ${targetText}`, sender: 'user', time: new Date().toLocaleTimeString() },
          {
            id: `${Date.now()}_r`,
            text: `✅ REZOLVAT AUTONOM (${data.record.enginesUsed.join(' + ')})\n\nAcțiuni executate:\n${data.record.actionsExecuted.join('\n')}\n\nExplicație:\n${data.record.diagnosis}`,
            sender: 'cd',
            time: new Date().toLocaleTimeString(),
          },
        ]);
        setActionNotice({
          type: 'success',
          text: `✅ Problema a fost rezolvată autonom cu ${data.record.enginesUsed.length} motoare AI (Scor ${data.record.healthScoreAfter}/100).`,
        });
        fetchCdStatus();
        fetchStatus();
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Nu s-a putut procesa problema.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare de conexiune cu motorul autonom de rezolvare.' });
    } finally {
      setSolvingProblem(false);
    }
  };

  const fetchVerificationReport = async () => {
    try {
      const res = await fetchJsonSafe<{ success: boolean; report: SystemVerificationReportData }>('/api/system/verify-test');
      if (res.ok && res.data?.success && res.data.report) {
        setVerificationReport(res.data.report);
      }
    } catch {}
  };

  const handleTriggerManualVerification = async () => {
    if (verificationLoading) return;
    setVerificationLoading(true);
    setActionNotice({ type: 'info', text: 'Se rulează verificarea totală a sistemului și a tuturor AI-urilor...' });
    try {
      const res = await authedFetch('/api/system/verify-test/run', { method: 'POST' });
      const data = await res.json();
      if (data?.success && data.report) {
        setVerificationReport(data.report);
        setActionNotice({
          type: 'success',
          text: `Verificare totală orară completată cu succes! Scor: ${data.report.healthScore}/100 (${data.report.overallStatus}).`,
        });
      } else {
        setActionNotice({ type: 'error', text: data?.error || 'Eroare la rularea verificării de sistem.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Nu s-a putut executa verificarea de sistem.' });
    } finally {
      setVerificationLoading(false);
    }
  };

  const fetchPersistentMessages = async () => {
    if (inFlightRequestsRef.current.has('messages')) return;
    inFlightRequestsRef.current.add('messages');
    try {
      const result = await fetchJsonSafe<{ success: boolean; messages: PersistentMessage[] }>('/api/whatsapp/messages?limit=50');
      if (result.ok && result.data?.success && Array.isArray(result.data.messages)) {
        setPersistentMessages(result.data.messages);
      }
    } finally {
      inFlightRequestsRef.current.delete('messages');
    }
  };

  const fetchVipContacts = async () => {
    if (inFlightRequestsRef.current.has('vip')) return;
    inFlightRequestsRef.current.add('vip');
    try {
      const result = await fetchJsonSafe<{ success: boolean; contacts: VipContact[] }>('/api/contacts/vip');
      if (result.ok && result.data?.success && result.data.contacts) {
        setVipContacts(result.data.contacts);
      }
    } finally {
      inFlightRequestsRef.current.delete('vip');
    }
  };

  const isVipContact = (sender: string, senderName?: string | null): boolean => {
    if (!sender && !senderName) return false;
    return vipContacts.some((v) => {
      if (v.jid && sender && (v.jid === sender || sender.includes(v.jid) || v.jid.includes(sender))) return true;
      if (v.phone && phonesMatchClient(v.phone, sender)) return true;
      if (v.jid && phonesMatchClient(v.jid, sender)) return true;
      if (v.name && senderName && v.name.trim().toLowerCase() === senderName.trim().toLowerCase()) return true;
      return false;
    });
  };

  const handleToggleVip = async (sender: string, senderName?: string | null) => {
    setVipActionLoading(true);
    try {
      const res = await authedFetch('/api/contacts/vip/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jid: sender, name: senderName || sender }),
      });
      const data = await res.json();
      if (data.success) {
        setVipContacts(data.contacts);
        setActionNotice({
          type: 'success',
          text: data.isVip
            ? `Contactul "${senderName || sender}" este VIP — primește răspuns automat fără @Alexandru.`
            : `Contactul "${senderName || sender}" a fost eliminat din lista VIP.`,
        });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la modificarea statusului VIP.' });
    } finally {
      setVipActionLoading(false);
    }
  };

  const handleAddVipManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVipPhone.trim() && !newVipName.trim()) return;
    setVipActionLoading(true);
    try {
      const res = await authedFetch('/api/contacts/vip/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: newVipPhone.trim(),
          name: newVipName.trim() || newVipPhone.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setVipContacts(data.contacts);
        setNewVipPhone('');
        setNewVipName('');
        setActionNotice({
          type: 'success',
          text: 'Contact VIP adăugat. Acum răspunde automat la orice mesaj fără să mai scrie @Alexandru.',
        });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la adăugarea contactului VIP.' });
    } finally {
      setVipActionLoading(false);
    }
  };

  const handleDeleteVip = async (id: string, name?: string) => {
    setVipActionLoading(true);
    try {
      const res = await authedFetch(`/api/contacts/vip/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setVipContacts(data.contacts);
        setActionNotice({ type: 'info', text: `Contactul "${name || id}" a fost eliminat din lista VIP.` });
      }
    } catch {
    } finally {
      setVipActionLoading(false);
    }
  };

  const fetchOverviewTelemetry = async () => {
    try {
      const [alertsRes, summaryRes, botRes, tgRes] = await Promise.all([
        fetchJsonSafe<any>('/api/system/alerts'),
        fetchJsonSafe<any>('/api/system/daily-summary'),
        fetchJsonSafe<any>('/api/whatsapp/bot-status'),
        fetchJsonSafe<any>('/api/telegram/status'),
      ]);
      if (alertsRes.ok && alertsRes.data?.success && Array.isArray(alertsRes.data.alerts)) {
        setSystemAlerts(alertsRes.data.alerts);
      }
      if (summaryRes.ok && summaryRes.data?.success && summaryRes.data.summary) {
        setDailySummary(summaryRes.data.summary);
      }
      if (botRes.ok && botRes.data?.success) {
        setBotEnabled(botRes.data.botEnabled !== false);
      }
      if (tgRes.ok && tgRes.data?.success && tgRes.data.telegram) {
        setTelegramSummary(tgRes.data.telegram);
      }
    } catch {}
  };

  const handleToggleBot = async () => {
    try {
      const next = !botEnabled;
      const res = await authedFetch('/api/whatsapp/toggle-bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await res.json();
      if (data.success) {
        setBotEnabled(data.botEnabled !== false);
        setAiSettings((prev) => ({ ...prev, autoUpdateEnabled: data.botEnabled !== false }));
        setActionNotice({
          type: 'success',
          text: data.botEnabled ? '🟢 Răspunsurile automate WhatsApp sunt PORNITE.' : '🔴 Răspunsurile automate WhatsApp sunt OPRITE.',
        });
      }
    } catch {}
  };

  const handleUpdateVipQuietHours = async (phone: string, fromH?: number, untilH?: number) => {
    try {
      const res = await authedFetch('/api/contacts/vip/update-quiet-hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, quietFromHour: fromH, quietUntilHour: untilH }),
      });
      const data = await res.json();
      if (data.success) {
        setVipContacts(data.contacts);
        setActionNotice({ type: 'success', text: '🌙 Orele de liniște pentru contactul VIP au fost actualizate.' });
      }
    } catch {}
  };

  const handleLogin = async () => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      if (result.user) {
        const uData: AppUser = {
          uid: result.user.uid,
          email: result.user.email,
          displayName: result.user.displayName,
          photoURL: result.user.photoURL,
        };
        try {
          localStorage.setItem('alexia_active_user', JSON.stringify(uData));
        } catch {}
        setUser(result.user);
      }
    } catch (e: any) {
      const errCode = e?.code || '';
      let msg = 'Eroare la autentificare cu Google.';
      if (errCode.includes('popup-blocked')) {
        msg = 'Fereastra popup a fost blocată. Folosește butonul "Intră Direct ca Alexandru".';
      } else if (errCode.includes('unauthorized-domain')) {
        msg = 'Domeniul nu este autorizat în Firebase Auth. Folosește accesul direct Admin.';
      } else if (e?.message) {
        msg = `Autentificare: ${e.message}`;
      }
      setLoginError(msg);
      setActionNotice({ type: 'error', text: msg });
    } finally {
      setLoginLoading(false);
    }
  };

  const handleDirectLogin = async (adminToken?: string, name: string = 'Alexandru') => {
    const adminUser: AppUser = {
      uid: 'alexandru_admin',
      email: null,
      displayName: name,
      photoURL: adminAvatar2027,
    };
    try {
      localStorage.setItem('alexia_active_user', JSON.stringify(adminUser));
      const effectiveToken = adminToken || localStorage.getItem('alexia_admin_token');
      if (effectiveToken) localStorage.setItem('alexia_admin_token', effectiveToken);
    } catch {}
    setUser(adminUser);
    setAuthLoading(false);
    setLoginError(null);
    setActionNotice({ type: 'success', text: `Bun venit, ${name}.` });
    try {
      const syncRes = await fetchJsonSafe<{ success?: boolean; adminEmail?: string | null }>('/api/auth/sync', {
        method: 'POST',
      });
      if (syncRes.ok && syncRes.data?.adminEmail) {
        const syncedUser: AppUser = { ...adminUser, email: syncRes.data.adminEmail };
        try {
          localStorage.setItem('alexia_active_user', JSON.stringify(syncedUser));
        } catch {}
        setUser(syncedUser);
      }
    } catch {}
  };

  const handleLogout = async () => {
    try {
      localStorage.removeItem('alexia_active_user');
      localStorage.removeItem('alexia_admin_token');
      setUser(null);
      await signOut(auth);
    } catch {}
  };

  const handleSaveAISettings = async (updates: Partial<AISettings>) => {
    setSavingSettings(true);
    const newSettings = { ...aiSettings, ...updates };
    try {
      const res = await authedFetch('/api/ai/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSettings),
      });
      const data = await res.json();
      if (data.success && data.aiSettings) {
        setAiSettings(data.aiSettings);
        setActionNotice({ type: 'success', text: 'Configurația AI a fost salvată în Cloud SQL.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la salvarea setărilor.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRestartSession = async (cleanAuth: boolean = false) => {
    setLoading(true);
    setActionNotice({
      type: 'info',
      text: cleanAuth
        ? 'Se deconectează și se șterge sesiunea WhatsApp...'
        : 'Se repornește conexiunea WhatsApp (sesiunea rămâne salvată)...',
    });
    try {
      const res = await authedFetch('/api/whatsapp/restart-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanAuth ? { cleanAuth: true } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setWaStatusError(null);
        setActionNotice({
          type: 'success',
          text: cleanAuth
            ? 'Sesiunea a fost ștearsă. Se generează un cod QR nou.'
            : 'Conexiunea a fost repornită fără ștergerea sesiunii.',
        });
        await fetchStatus();
      } else {
        const errMsg =
          res.status === 401
            ? 'Acces neautorizat (401): setează ADMIN_EMAIL în Secrets/.env sau introdu ADMIN_API_TOKEN la login.'
            : data?.error || 'Nu s-a putut reporni sesiunea WhatsApp.';
        setWaStatusError(errMsg);
        setActionNotice({ type: 'error', text: errMsg });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare la repornirea sesiunii.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchMethod = async (targetMethod: 'qr' | 'pairing') => {
    setActiveMethod(targetMethod);
    setActionNotice(null);
    setPairingError(null);
    setLoading(true);
    try {
      const res = await authedFetch('/api/whatsapp/switch-method', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: targetMethod }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.success) {
          if (targetMethod === 'qr') {
            setStatus((prev) => ({
              ...prev,
              connectionMethod: 'qr',
              pairingCode: null,
              pairingPhone: null,
              qrCodeUrl: data.qrCodeUrl ?? prev.qrCodeUrl,
            }));
          } else {
            setStatus((prev) => ({ ...prev, connectionMethod: 'pairing' }));
          }
          await fetchStatus();
        }
      }
    } catch {} finally {
      setLoading(false);
    }
  };

  const handleRequestPairingCode = async (e?: React.FormEvent, overridePhone?: string) => {
    if (e) e.preventDefault();
    const targetPhone = (overridePhone ?? phoneNumberInput).trim();
    if (!targetPhone) {
      const msg = 'Introdu numărul de telefon (ex: 40712345678 sau 0712345678).';
      setPairingError(msg);
      setActionNotice({ type: 'error', text: msg });
      return;
    }

    setLoading(true);
    setPairingError(null);
    setActionNotice({ type: 'info', text: 'Se generează codul de asociere...' });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 32000);
    try {
      const res = await authedFetch('/api/whatsapp/request-pairing-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: targetPhone, phoneNumber: targetPhone }),
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Serverul se reinițializează. Încearcă din nou în câteva secunde.');
      }
      const data = await res.json();
      if (res.ok && data.success && data.pairingCode) {
        const usedPhone = data.phone || targetPhone.replace(/[^0-9]/g, '');
        setPhoneNumberInput(usedPhone);
        setActiveMethod('pairing');
        setStatus((prev) => ({
          ...prev,
          connectionMethod: 'pairing',
          pairingCode: data.pairingCode,
          pairingPhone: usedPhone,
        }));
        setActionNotice({ type: 'success', text: `Cod generat pentru +${usedPhone}: ${data.pairingCode}` });
        await fetchStatus();
      } else {
        const errText = data.error || 'Nu s-a putut genera codul de asociere.';
        setPairingError(errText);
        setActionNotice({ type: 'error', text: errText });
      }
    } catch (err: any) {
      const errText =
        err?.name === 'AbortError'
          ? 'Serverele WhatsApp au răspuns prea greu. Încearcă din nou.'
          : err?.message || 'Eroare de conexiune la generarea codului.';
      setPairingError(errText);
      setActionNotice({ type: 'error', text: errText });
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  };

  const handleClearPairingCode = async () => {
    setPairingError(null);
    setActionNotice(null);
    setStatus((prev) => ({ ...prev, pairingCode: null, pairingPhone: null }));
    try {
      await authedFetch('/api/whatsapp/clear-pairing-code', { method: 'POST' });
    } catch {}
  };

  const copyPairingCodeToClipboard = () => {
    if (!status.pairingCode) return;
    navigator.clipboard.writeText(status.pairingCode.replace('-', ''));
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const processImageFileToJpeg = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Eroare la citirea fișierului.'));
      reader.onload = (e) => {
        const img = new window.Image();
        img.onerror = () => reject(new Error('Formatul imaginii nu a putut fi procesat.'));
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 640;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(e.target?.result as string);
              return;
            }
            ctx.fillStyle = '#05070B';
            ctx.fillRect(0, 0, 640, 640);
            const minDim = Math.min(img.width, img.height);
            const startX = Math.floor((img.width - minDim) / 2);
            const startY = Math.floor((img.height - minDim) / 2);
            ctx.drawImage(img, startX, startY, minDim, minDim, 0, 0, 640, 640);
            resolve(canvas.toDataURL('image/jpeg', 0.88));
          } catch {
            resolve(e.target?.result as string);
          }
        };
        img.src = e.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const looksLikeImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|avif|svg|gif|heic|heif|tiff?|bmp|ico|jfif)$/i.test(file.name);

    if (!looksLikeImage) {
      setActionNotice({ type: 'error', text: 'Selectează un fișier imagine valid (JPG, PNG, WebP, AVIF, SVG, GIF, HEIC).' });
      return;
    }

    try {
      setActionNotice({ type: 'info', text: 'Se optimizează imaginea în format 640×640 JPEG...' });
      let optimizedJpeg: string;
      try {
        optimizedJpeg = await processImageFileToJpeg(file);
      } catch {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onerror = () => reject(new Error('Nu s-a putut citi fișierul.'));
          r.onload = () => resolve(String(r.result || ''));
          r.readAsDataURL(file);
        });
        const convRes = await authedFetch('/api/images/convert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageData: rawDataUrl }),
        });
        const convData = await convRes.json();
        if (!convRes.ok || !convData.success || !convData.dataUrl) {
          throw new Error(convData.error || 'Formatul imaginii nu a putut fi convertit.');
        }
        optimizedJpeg = convData.dataUrl;
      }
      setCurrentAvatarUrl(optimizedJpeg);
      setActionNotice({ type: 'success', text: 'Poză optimizată (640×640 JPEG). Apasă "Aplică pe WhatsApp Acum".' });
    } catch (err: any) {
      setActionNotice({ type: 'error', text: `Eroare: ${err.message || 'Nu s-a putut procesa imaginea.'}` });
    }
  };

  const handleUpdateWhatsAppAvatar = async () => {
    setUpdatingAvatar(true);
    setActionNotice({ type: 'info', text: 'Se transmite poza către profilul WhatsApp...' });
    try {
      const res = await authedFetch('/api/whatsapp/update-avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarUrl: currentAvatarUrl }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) throw new Error('Răspuns invalid de la server.');
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.rateLimited || data.pendingSync) {
          setActionNotice({ type: 'info', text: data.message || 'Poza a fost salvată; WhatsApp aplică o pauză de siguranță.' });
        } else {
          const isInCurrentRow = searchResults.includes(currentAvatarUrl);
          const nextApplied =
            isInCurrentRow && !appliedInBatch.includes(currentAvatarUrl)
              ? [...appliedInBatch, currentAvatarUrl]
              : appliedInBatch;
          setAppliedInBatch(nextApplied);

          if (data.nextBatchDownloaded && Array.isArray(data.batchImages) && data.batchImages.length > 0) {
            const new10 = data.batchImages.slice(0, 10);
            setSearchResults(new10);
            setAppliedInBatch([]);
            setGalleryPageOffset((prev) => (data.batchNumber ? Math.max(0, data.batchNumber - 1) : prev + 1));
            setSeenGalleryUrls((prev) => [...prev, ...new10].slice(-200));
            setActionNotice({ type: 'success', text: data.message });
          } else if (autoNextBatchAfter5 && isInCurrentRow && nextApplied.length >= Math.min(10, searchResults.length)) {
            setActionNotice({ type: 'success', text: 'Lot complet 10/10 aplicat. Se caută următoarele 10 imagini noi de pe net...' });
            await loadPinterestGallery(activeThemeQuery, true);
          } else {
            setActionNotice({ type: 'success', text: data.message || 'Imaginea de profil a fost actualizată pe WhatsApp.' });
          }
        }
        await fetchStatus();
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Nu s-a putut actualiza imaginea.' });
      }
    } catch (e: any) {
      setActionNotice({ type: 'error', text: e?.message || 'Eroare la comunicarea cu serverul.' });
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const handleTriggerAutoAvatar = async () => {
    setUpdatingAvatar(true);
    setActionNotice({ type: 'info', text: 'Se aplică următoarea poză din lotul tematic...' });
    try {
      const res = await authedFetch('/api/whatsapp/trigger-auto-avatar', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        if (data.url) setCurrentAvatarUrl(data.url);
        if (data.rateLimited || data.pendingSync) {
          setActionNotice({ type: 'info', text: data.message });
        } else {
          if (data.nextBatchDownloaded && Array.isArray(data.batchImages) && data.batchImages.length > 0) {
            const new5 = data.batchImages.slice(0, 5);
            setSearchResults(new5);
            setAppliedInBatch([]);
            setGalleryPageOffset((prev) => (data.batchNumber ? Math.max(0, data.batchNumber - 1) : prev + 1));
            setSeenGalleryUrls((prev) => [...prev, ...new5].slice(-150));
          } else if (data.url && searchResults.includes(data.url)) {
            setAppliedInBatch((prev) => (prev.includes(data.url) ? prev : [...prev, data.url]));
          }
          setActionNotice({ type: 'success', text: data.message || 'Avatar actualizat cu succes.' });
        }
        await fetchStatus();
      } else {
        setActionNotice({ type: 'error', text: data.error || 'Eroare la schimbarea imaginii.' });
      }
    } catch {
      setActionNotice({ type: 'error', text: 'Eroare de conexiune.' });
    } finally {
      setUpdatingAvatar(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#05070B] flex flex-col items-center justify-center text-white gap-4">
        <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
          <MessageCircle className="w-5 h-5" />
        </div>
        <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">Inițializare Spatial OS 2027...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate2027
        loginError={loginError}
        loginLoading={loginLoading}
        onGoogleLogin={handleLogin}
        onDirectAdminLogin={(token) => handleDirectLogin(token)}
      />
    );
  }

  if (accountRole && accountRole !== 'owner') {
    const isEn = userSpaceLang === 'en';
    const saveSection = async (section: string, data: unknown, okMsg: string) => {
      setUserSpaceNotice(null);
      try {
        const res = await authedFetch(`/api/user/space/${section}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUserSpaceNotice(d.error || (isEn ? 'Could not save to your personal space.' : 'Nu s-a putut salva în spațiul tău personal.'));
          return false;
        }
        setUserSpaceNotice(okMsg);
        return true;
      } catch {
        setUserSpaceNotice(isEn ? 'Network error.' : 'Eroare de rețea.');
        return false;
      }
    };

    const refreshUserSpaceQuota = async () => {
      const qRes = await authedFetch('/api/user/space/quota').then((r) => r.json()).catch(() => ({}));
      if (qRes?.data && typeof qRes.data.limitPerDay === 'number') {
        setUserSpaceQuota(qRes.data);
      }
    };

    const generateUserThemeBackground = async (themeKey: string) => {
      setUserSpaceBgLoading(true);
      setUserSpaceNotice(null);
      try {
        const res = await authedFetch(
          `/api/images/generated?theme=${encodeURIComponent(`abstract minimalist ${themeKey} wallpaper`)}&variant=1&seed=${Date.now()}`,
        );
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          setUserSpaceNotice(errText || (isEn ? 'Daily quota reached or generation failed.' : 'Cota zilnică atinsă sau eroare la generare.'));
          await refreshUserSpaceQuota();
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        setUserSpaceBgPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        await refreshUserSpaceQuota();
        setUserSpaceNotice(isEn ? 'Personal background generated (1 quota unit used).' : 'Fundal personal generat (1 acțiune din cotă folosită).');
      } catch {
        setUserSpaceNotice(isEn ? 'Network error.' : 'Eroare de rețea.');
      } finally {
        setUserSpaceBgLoading(false);
      }
    };

    return (
      <div
        className={`min-h-screen text-slate-100 ${userSpaceCompact ? 'p-3 sm:p-5' : 'p-6 sm:p-10'} ${
          userSpaceTheme === 'slate' ? 'bg-slate-900' : userSpaceTheme === 'emerald' ? 'bg-[#041411]' : 'bg-[#05070B]'
        }`}
        style={
          userSpaceBgPreviewUrl
            ? {
                backgroundImage: `linear-gradient(rgba(5, 7, 11, 0.82), rgba(5, 7, 11, 0.9)), url(${userSpaceBgPreviewUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        <div className={`max-w-3xl mx-auto ${userSpaceCompact ? 'space-y-3' : 'space-y-6'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
            <div>
              <h1 className="font-display text-2xl font-semibold text-white">
                {isEn ? 'Alexia · Personal Space' : 'Alexia · Spațiul Tău Personal'}
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                {isEn ? 'Signed in as' : 'Autentificat ca'} {user.email || user.displayName || (isEn ? 'Google user' : 'utilizator Google')} · {isEn ? 'Role' : 'Rol'}:{' '}
                {accountRole === 'approved'
                  ? isEn ? 'Approved' : 'Aprobat'
                  : accountRole === 'blocked'
                    ? isEn ? 'Blocked' : 'Blocat'
                    : isEn ? 'Pending approval' : 'În așteptarea aprobării'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium cursor-pointer"
            >
              {isEn ? 'Sign out' : 'Deconectare'}
            </button>
          </div>

          {accountRole !== 'approved' ? (
            <div className="p-5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-sm text-amber-200 space-y-2">
              <div className="font-semibold">
                {accountRole === 'blocked'
                  ? isEn ? 'Your account has been blocked by the administrator.' : 'Contul tău a fost blocat de administrator.'
                  : isEn ? 'Your account is pending owner approval.' : 'Contul tău este în așteptarea aprobării proprietarului.'}
              </div>
              <p className="text-xs text-amber-100/80">
                {isEn
                  ? 'Your personal space (reports, memory, theme, settings) is isolated and unlocks once approved. You do not have access to the owner WhatsApp, Telegram, secrets, backups, or server settings.'
                  : 'Spațiul personal (rapoarte, memorie, teme și setări) este izolat și se activează după aprobare. Nu ai acces la WhatsApp, Telegram, secrete, backup sau setări de server ale proprietarului.'}
              </p>
            </div>
          ) : (
            <div className={userSpaceCompact ? 'space-y-2.5' : 'space-y-4'}>
              {userSpaceNotice && (
                <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-500/30 text-xs text-emerald-200">
                  {userSpaceNotice}
                </div>
              )}

              <div className={`${userSpaceCompact ? 'p-3' : 'p-4'} rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2`}>
                <div>
                  <div className="text-xs font-semibold text-white">{isEn ? 'Daily personal quota' : 'Cota zilnică personală'}</div>
                  <div className="text-xs text-slate-300 font-mono">
                    {userSpaceQuota.usedToday} / {userSpaceQuota.limitPerDay} {isEn ? 'actions today' : 'acțiuni astăzi'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={refreshUserSpaceQuota}
                  className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] text-slate-200 cursor-pointer"
                >
                  {isEn ? 'Refresh' : 'Actualizează'}
                </button>
              </div>

              <UserPersonalWorkspaceTabs isEn={isEn} onQuotaUpdated={refreshUserSpaceQuota} />

              <div className={`${userSpaceCompact ? 'p-3' : 'p-4'} rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2`}>
                <div className="text-xs font-semibold text-white">{isEn ? 'Personal background theme' : 'Temă fundal personală'}</div>
                <div className="flex flex-wrap items-center gap-2">
                  {['default', 'slate', 'emerald'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={async () => {
                        setUserSpaceTheme(t);
                        await saveSection(
                          'background_theme',
                          { theme: t },
                          isEn ? `Theme "${t}" saved.` : `Tema „${t}” a fost salvată.`,
                        );
                      }}
                      className={`h-8 px-3 rounded-lg text-xs border cursor-pointer ${
                        userSpaceTheme === t
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                          : 'bg-white/[0.04] border-white/[0.1] text-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={userSpaceBgLoading}
                    onClick={() => generateUserThemeBackground(userSpaceTheme)}
                    className="h-8 px-3 rounded-lg text-xs bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-emerald-300 cursor-pointer disabled:opacity-50"
                  >
                    {userSpaceBgLoading
                      ? isEn ? 'Generating...' : 'Generez...'
                      : isEn ? 'Generate AI theme wallpaper (1 quota)' : 'Generează fundal AI tematic (1 cotă)'}
                  </button>
                </div>
              </div>

              <div className={`${userSpaceCompact ? 'p-3' : 'p-4'} rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2`}>
                <div className="text-xs font-semibold text-white">{isEn ? 'Personal settings' : 'Setări personale'}</div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={userSpaceCompact}
                      onChange={async (e) => {
                        const next = e.target.checked;
                        setUserSpaceCompact(next);
                        await saveSection(
                          'settings',
                          { compact: next, language: userSpaceLang },
                          isEn ? 'Personal settings saved.' : 'Setările personale au fost salvate.',
                        );
                      }}
                    />
                    {isEn ? 'Compact layout' : 'Mod compact'}
                  </label>
                  <select
                    value={userSpaceLang}
                    onChange={async (e) => {
                      const next = e.target.value;
                      setUserSpaceLang(next);
                      await saveSection(
                        'settings',
                        { compact: userSpaceCompact, language: next },
                        next === 'en' ? 'Language saved.' : 'Limba personală a fost salvată.',
                      );
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#0B0E14] border border-white/[0.12] text-xs text-white"
                  >
                    <option value="ro">Română</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>

              <div className={`${userSpaceCompact ? 'p-3' : 'p-4'} rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3`}>
                <div className="text-xs font-semibold text-white">
                  {isEn ? 'Reports & Personal Memory (isolated per Google account)' : 'Rapoarte & Memorie personală (izolate per cont Google)'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={userSpaceNote}
                    onChange={(e) => setUserSpaceNote(e.target.value)}
                    placeholder={isEn ? 'Write a personal report or note...' : 'Scrie un raport sau o notă personală...'}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-[#0B0E14] border border-white/[0.12] text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = userSpaceNote.trim();
                      if (!clean) return;
                      const nextRep = [clean, ...userSpaceReports].slice(0, 50);
                      if (await saveSection('reports', nextRep, isEn ? 'Personal report saved.' : 'Raport personal salvat izolat.')) {
                        setUserSpaceReports(nextRep);
                        setUserSpaceNote('');
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
                  >
                    {isEn ? 'Save report' : 'Salvează raport'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = userSpaceNote.trim();
                      if (!clean) return;
                      const nextMem = [clean, ...userSpaceMemory].slice(0, 50);
                      if (await saveSection('memory', nextMem, isEn ? 'Personal memory saved.' : 'Memorie personală salvată izolat.')) {
                        setUserSpaceMemory(nextMem);
                        setUserSpaceNote('');
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium cursor-pointer"
                  >
                    {isEn ? 'Save memory' : 'Salvează în memorie'}
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400 mb-1">
                      {isEn ? `My reports (${userSpaceReports.length})` : `Rapoartele mele (${userSpaceReports.length})`}
                    </div>
                    <ul className="space-y-1">
                      {userSpaceReports.slice(0, 10).map((r, i) => (
                        <li key={i} className="p-2 rounded bg-[#0B0E14] border border-white/[0.05] text-slate-200 flex items-start justify-between gap-2">
                          <span className="break-words">{r}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextRep = userSpaceReports.filter((_, idx) => idx !== i);
                              if (await saveSection('reports', nextRep, isEn ? 'Report removed.' : 'Raport șters.')) {
                                setUserSpaceReports(nextRep);
                              }
                            }}
                            className="text-[10px] text-slate-400 hover:text-red-300 cursor-pointer shrink-0"
                            title={isEn ? 'Delete' : 'Șterge'}
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400 mb-1">
                      {isEn ? `My memory (${userSpaceMemory.length})` : `Memoria mea (${userSpaceMemory.length})`}
                    </div>
                    <ul className="space-y-1">
                      {userSpaceMemory.slice(0, 10).map((m, i) => (
                        <li key={i} className="p-2 rounded bg-[#0B0E14] border border-white/[0.05] text-slate-200 flex items-start justify-between gap-2">
                          <span className="break-words">{m}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextMem = userSpaceMemory.filter((_, idx) => idx !== i);
                              if (await saveSection('memory', nextMem, isEn ? 'Memory removed.' : 'Notă ștearsă.')) {
                                setUserSpaceMemory(nextMem);
                              }
                            }}
                            className="text-[10px] text-slate-400 hover:text-red-300 cursor-pointer shrink-0"
                            title={isEn ? 'Delete' : 'Șterge'}
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const NAV_ITEMS: Array<{
    id: AppPageId;
    label: string;
    mobileLabel: string;
    hint: string;
    icon?: React.ComponentType<{ className?: string }>;
    emoji?: string;
  }> = [
    { id: 'connect', label: 'Conectare WhatsApp', mobileLabel: 'Conectare', hint: status.isConnected ? 'Online' : 'Standby', icon: QrCode },
    { id: 'avatar', label: 'Studio Poză Profil', mobileLabel: 'Avatar', hint: '640px', icon: Sparkles },
    { id: 'ai', label: 'Asistenți AI & VIP', mobileLabel: 'AI & VIP', hint: `${vipContacts.length} VIP`, icon: Brain },
    {
      id: 'telegram',
      label: 'Bot Telegram',
      mobileLabel: 'Telegram',
      hint: telegramSummary?.state === 'connected' ? 'Conectat' : telegramSummary?.state === 'stopped' ? 'Oprit' : 'Neconfig.',
      emoji: '✈️',
    },
    { id: 'autonomous', label: 'Echipă AI & Remy', mobileLabel: 'Echipă', hint: 'Autonom', icon: Bot },
    { id: 'scp', label: 'S.C.P. Mission PC', mobileLabel: 'S.C.P.', hint: 'SCiPNET', icon: Radar },
    { id: 'alphabet', label: 'Alfabet Militar (/secret)', mobileLabel: 'Secret', hint: '/secret', icon: Radio },
    { id: 'cd', label: 'Terminal cd OS', mobileLabel: 'Term cd', hint: 'v3.8', icon: Terminal },
    { id: 'zrok', label: 'Tunel Zrok & QR', mobileLabel: 'Zrok', hint: zrokStatus?.isRunning ? 'Live' : 'Tunel', icon: Globe },
    {
      id: 'approvals',
      label: 'Aprobări conturi',
      mobileLabel: 'Aprobări',
      hint: 'Proprietar',
      icon: UserCheck,
    },
    {
      id: 'kali',
      label: 'Kali Apărare',
      mobileLabel: 'Kali',
      hint: 'Proprietar',
      icon: Shield,
    },
    {
      id: 'pc',
      label: 'PC Virtual',
      mobileLabel: 'PC',
      hint: 'Proprietar',
      icon: Monitor,
    },
    {
      id: 'tasks',
      label: 'Sarcini Locale',
      mobileLabel: 'Tasks',
      hint: 'Simulare',
      emoji: '📝',
    },
    {
      id: 'calendar',
      label: 'Calendar & Memento',
      mobileLabel: 'Calendar',
      hint: 'Lunar',
      emoji: '🗓️',
    },
  ];

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const activeAiLabel =
    aiSettings.mode === 'world_council'
      ? 'Consiliul Global (Toți AI)'
      : aiSettings.mode === 'scp'
      ? 'S.C.P. Foundation AI (SCiPNET)'
      : aiSettings.mode === 'flash'
      ? 'Gemini 3.8 Flash'
      : aiSettings.mode === 'lite'
      ? 'Gemini 3.5 Flash Lite'
      : 'Ansamblu Multi-AI (Auto-Switch)';

  const displayedMessages = persistentMessages.filter((msg) => {
    if (vipFilterOnly && !isVipContact(msg.sender, msg.senderName)) return false;
    const q = msgSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (msg.senderName || '').toLowerCase().includes(q) ||
      msg.sender.toLowerCase().includes(q) ||
      msg.text.toLowerCase().includes(q)
    );
  });

  return (
    <div
      className={`min-h-screen text-slate-100 flex selection:bg-emerald-500 selection:text-slate-950 relative ${
        bgTheme.mode === 'gta6' ? 'alexia-bg-gta6' : 'bg-[#05070B]'
      }`}
    >
      {bgTheme.mode === 'generated' && bgTheme.generatedDataUrl && (
        <>
          <img
            src={bgTheme.generatedDataUrl}
            alt=""
            aria-hidden="true"
            className="fixed inset-0 w-full h-full object-cover pointer-events-none z-0 print:hidden"
          />
          <div className="alexia-bg-scrim print:hidden" aria-hidden="true" />
        </>
      )}
      {/* ==================== DESKTOP 2027 LEFT COMMAND RAIL ==================== */}
      <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen bg-[#06080C]/90 backdrop-blur-sm border-r border-white/[0.07] relative z-10 print:hidden">
        {/* Brand Anchor */}
        <div className="h-14 px-5 flex items-center justify-between border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold text-white leading-none truncate">Alexia</div>
              <div className="font-mono text-[10px] text-slate-500 mt-1">Spatial OS · 2027</div>
            </div>
          </div>
        </div>

        {/* Navigation Destinations */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto custom-scrollbar">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isScp = item.id === 'scp';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full h-10 px-3 rounded-xl text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isActive
                    ? isScp
                      ? 'bg-amber-500/12 text-amber-300 border border-amber-500/25'
                      : 'bg-white/[0.08] text-white border border-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  {item.emoji ? (
                    <span className="w-4 text-center text-sm leading-none shrink-0">{item.emoji}</span>
                  ) : (
                    Icon && <Icon className={`w-4 h-4 shrink-0 ${isActive ? (isScp ? 'text-amber-400' : 'text-emerald-400') : 'text-slate-500'}`} />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`font-mono text-[10px] tabular-nums shrink-0 ${
                    isActive ? (isScp ? 'text-amber-300' : 'text-emerald-400') : 'text-slate-600'
                  }`}
                >
                  {item.hint}
                </span>
              </button>
            );
          })}
        </nav>

        {/* System Readout & Operator Footer */}
        <div className="p-4 border-t border-white/[0.07] space-y-3">
          <div className="font-mono text-[10px] text-slate-500 space-y-1 tabular-nums">
            <div className="flex items-center justify-between">
              <span>Cloud SQL</span>
              <span className={cloudSqlStats?.success ? 'text-emerald-400' : 'text-amber-400'}>
                {cloudSqlStats?.success ? '● Online' : '○ Sync'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>WhatsApp</span>
              <span className={status.isConnected ? 'text-emerald-400' : 'text-slate-400'}>
                {status.isConnected ? (status.userPhone ? `+${status.userPhone}` : 'Conectat') : (status.statusLabel || 'Standby')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Telegram</span>
              <span
                className={
                  telegramSummary?.state === 'connected'
                    ? 'text-emerald-400'
                    : telegramSummary?.state === 'stopped'
                    ? 'text-amber-400'
                    : 'text-slate-400'
                }
              >
                {telegramSummary?.statusLabel || 'Neconfigurat'}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={user.photoURL || adminAvatar2027}
                alt=""
                onError={(e) => {
                  (e.target as HTMLImageElement).src = adminAvatar2027 || LOCAL_FALLBACK_AVATAR_SVG;
                }}
                className="w-8 h-8 rounded-full border border-white/[0.15] object-cover shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{user.displayName || 'Alexandru'}</div>
                <div className="text-[10px] text-slate-500 truncate">{user.email || 'Admin autentificat'}</div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  setShowOwnerUsersModal(true);
                  const res = await authedFetch('/api/owner/users').catch(() => null);
                  const d = res ? await res.json().catch(() => ({})) : {};
                  if (Array.isArray(d.users)) setOwnerUsersList(d.users);
                }}
                className="p-1.5 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer text-[11px]"
                title="Conturi Google (aprobare / blocare)"
              >
                👥
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="p-1.5 text-slate-500 hover:text-red-400 transition-colors cursor-pointer shrink-0"
                title="Deconectare"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
          {showOwnerUsersModal && (
            <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
              <div className="w-full max-w-lg rounded-2xl bg-[#0B0E14] border border-white/[0.12] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Conturi Google înregistrate</h2>
                  <button
                    type="button"
                    onClick={() => setShowOwnerUsersModal(false)}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Închide
                  </button>
                </div>
                {ownerUsersList.length === 0 ? (
                  <div className="text-xs text-slate-400">Niciun alt cont Google înregistrat încă.</div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {ownerUsersList.map((u) => (
                      <div key={u.uid} className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">{u.displayName || u.email}</div>
                          <div className="text-[11px] text-slate-400 truncate">{u.email} · {u.status}</div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={10000}
                            placeholder="cotă"
                            value={ownerQuotaInputs[u.uid] ?? ''}
                            onChange={(e) => setOwnerQuotaInputs((prev) => ({ ...prev, [u.uid]: e.target.value }))}
                            className="w-16 h-7 px-2 rounded bg-[#05070B] border border-white/[0.14] text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const rawVal = Number(ownerQuotaInputs[u.uid] ?? 20);
                              if (!Number.isFinite(rawVal) || rawVal < 0) return;
                              await authedFetch(`/api/owner/users/${encodeURIComponent(u.uid)}/quota`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ limitPerDay: Math.floor(rawVal) }),
                              });
                            }}
                            className="h-7 px-2 rounded bg-white/[0.1] hover:bg-white/[0.16] text-white border border-white/[0.14] cursor-pointer"
                          >
                            Cotă
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setInspectedUserSpace({ uid: u.uid, email: u.email, loading: true });
                              try {
                                const r = await authedFetch(`/api/owner/users/${encodeURIComponent(u.uid)}/space`);
                                const d = await r.json().catch(() => ({}));
                                if (r.ok && d.success) {
                                  const sp = d.space || d;
                                  setInspectedUserSpace({
                                    uid: u.uid,
                                    email: u.email,
                                    quota: sp.quota,
                                    settings: sp.settings,
                                    reportsCount: sp.reportsCount,
                                    memoryCount: sp.memoryCount,
                                    backgroundTheme: sp.backgroundTheme,
                                  });
                                } else {
                                  setInspectedUserSpace({ uid: u.uid, email: u.email, error: d.error || 'Eroare la citirea spațiului.' });
                                }
                              } catch {
                                setInspectedUserSpace({ uid: u.uid, email: u.email, error: 'Eroare de rețea.' });
                              }
                            }}
                            className="h-7 px-2 rounded bg-sky-900/60 hover:bg-sky-800/70 text-sky-200 border border-sky-500/40 cursor-pointer"
                          >
                            Spațiu
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await authedFetch(`/api/owner/users/${encodeURIComponent(u.uid)}/status`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: 'approved' }),
                              });
                              const d = await r.json().catch(() => ({}));
                              if (r.ok && d.user) {
                                setOwnerUsersList((prev) => prev.map((x) => (x.uid === u.uid ? d.user : x)));
                              }
                            }}
                            className="h-7 px-2.5 rounded bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                          >
                            Aprobă
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await authedFetch(`/api/owner/users/${encodeURIComponent(u.uid)}/status`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: 'blocked' }),
                              });
                              const d = await r.json().catch(() => ({}));
                              if (r.ok && d.user) {
                                setOwnerUsersList((prev) => prev.map((x) => (x.uid === u.uid ? d.user : x)));
                              }
                            }}
                            className="h-7 px-2.5 rounded bg-red-900/70 text-red-200 border border-red-500/40 cursor-pointer"
                          >
                            Blochează
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {inspectedUserSpace && (
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-sky-500/30 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-300">
                        Spațiu personal · {inspectedUserSpace.email || inspectedUserSpace.uid}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInspectedUserSpace(null)}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    {inspectedUserSpace.loading ? (
                      <div className="text-slate-400">Se încarcă...</div>
                    ) : inspectedUserSpace.error ? (
                      <div className="text-red-300">{inspectedUserSpace.error}</div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300 font-mono">
                        <div>Cotă: {inspectedUserSpace.quota?.usedToday ?? 0}/{inspectedUserSpace.quota?.limitPerDay ?? 20}</div>
                        <div>Temă: {inspectedUserSpace.backgroundTheme?.theme || 'default'}</div>
                        <div>Rapoarte: {inspectedUserSpace.reportsCount ?? 0}</div>
                        <div>Memorie: {inspectedUserSpace.memoryCount ?? 0}</div>
                        <div>Limbă: {inspectedUserSpace.settings?.language || 'ro'}</div>
                        <div>Compact: {inspectedUserSpace.settings?.compact ? 'Da' : 'Nu'}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* ==================== RIGHT FLUID WORKSPACE STAGE ==================== */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-10">
        {gmpQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* 3-ZONE STICKY TOP BAR */}
        <header className="sticky top-0 z-30 h-12 lg:h-14 bg-[#05070B]/90 backdrop-blur-md border-b border-white/[0.07] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          {/* Zone 1: Breadcrumb / Page Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
              <MessageCircle className="w-3.5 h-3.5" />
            </span>
            <div className="font-mono text-[11px] text-slate-500 hidden sm:block">Alexia /</div>
            <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {activeNav.label}
            </h1>
            {roTimeLabel && (
              <span
                className="md:hidden font-mono text-[10px] text-slate-400 tabular-nums shrink-0 ml-1"
                title="Ora oficială a României (Europe/Bucharest)"
              >
                🇷🇴 {roTimeLabel}
              </span>
            )}
          </div>

          {/* Zone 2: Quiet Unboxed Telemetry */}
          <div className="hidden md:flex items-center gap-3 font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
            {roTimeLabel && <span title="Ora oficială a României (Europe/Bucharest)">🇷🇴 {roTimeLabel}</span>}
            {roTimeLabel && <span className="text-white/15">·</span>}
            <span>{activeAiLabel}</span>
            <span className="text-white/15">·</span>
            <span>VIP {vipContacts.length}</span>
            <span className="text-white/15">·</span>
            <span>Mesaje {cloudSqlStats?.totalPersistedMessages ?? dailySummary?.stats?.totalMessages ?? persistentMessages.length}</span>
            {cloudSqlStats?.latencyMs != null && (
              <>
                <span className="text-white/15">·</span>
                <span>DB {cloudSqlStats.latencyMs}ms</span>
              </>
            )}
            <span className="text-white/15">·</span>
            <span className={status.isConnected ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
              {status.isConnected ? `● Conectat (${status.userPhone ? `+${status.userPhone}` : 'activ'})` : `○ ${status.statusLabel || 'În așteptare'}`}
            </span>
          </div>

          {/* Zone 3: Single Primary Action + Mobile Quick Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const prevTheme = bgTheme;
                const nextMode = bgTheme.mode === 'gta6' ? 'normal' : 'gta6';
                setBgTheme((prev) => ({ ...prev, mode: nextMode }));
                try {
                  const res = await authedFetch('/api/background-theme', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: nextMode }),
                  });
                  if (!res.ok) {
                    setBgTheme(prevTheme);
                  }
                } catch {
                  setBgTheme(prevTheme);
                }
              }}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap inline-flex items-center gap-1 print:hidden ${
                bgTheme.mode !== 'normal'
                  ? 'bg-fuchsia-500/25 text-fuchsia-200 border-fuchsia-400/50'
                  : 'bg-[#0B0E14] text-slate-300 border-white/[0.1] hover:text-white'
              }`}
              title="Schimbă între fundal normal și fundal stil GTA 6"
            >
              🌴 {bgTheme.mode === 'generated' ? 'GTA 6 (AI)' : bgTheme.mode === 'gta6' ? 'GTA 6' : 'Normal'}
            </button>

            <button
              type="button"
              onClick={() => setMobileSimpleView((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                mobileSimpleView
                  ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                  : 'bg-[#0B0E14] text-slate-300 border-white/[0.1] hover:text-white'
              }`}
              title="Mod simplu de telefon"
            >
              📱 {mobileSimpleView ? 'Mod Complet' : 'Telefon'}
            </button>

            {activeTab === 'ai' ? (
              <button
                type="button"
                onClick={() => setAiSubTab('vip')}
                className="h-8 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adaugă VIP</span>
              </button>
            ) : activeTab !== 'scp' ? (
              <button
                type="button"
                onClick={() => setActiveTab('scp')}
                className="h-8 px-3 bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.1] text-amber-300 font-medium text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Radar className="w-3.5 h-3.5 text-amber-400" />
                <span>S.C.P. PC</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('ai')}
                className="h-8 px-3 bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 font-medium text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Brain className="w-3.5 h-3.5 text-emerald-400" />
                <span>AI &amp; VIP</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden w-8 h-8 rounded-lg border border-white/[0.08] flex items-center justify-center text-slate-400 hover:text-red-400 cursor-pointer"
              title="Deconectare"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* NON-JUMPING FLOATING NOTIFICATION TOAST */}
        {actionNotice && (
          <div className="fixed top-14 lg:top-16 right-4 sm:right-6 z-50 max-w-md w-[calc(100%-2rem)] sm:w-auto animate-fadeIn">
            <div
              className={`px-4 py-3 rounded-xl flex items-center justify-between gap-4 text-xs border backdrop-blur-md shadow-xl shadow-black/40 ${
                actionNotice.type === 'success'
                  ? 'bg-[#0B1612]/95 border-emerald-500/40 text-emerald-100'
                  : actionNotice.type === 'error'
                  ? 'bg-[#190B0E]/95 border-red-500/40 text-red-100'
                  : 'bg-[#0B0E14]/95 border-white/[0.14] text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 ${
                    actionNotice.type === 'success'
                      ? 'text-emerald-400'
                      : actionNotice.type === 'error'
                      ? 'text-red-400'
                      : 'text-emerald-400'
                  }`}
                />
                <span className="leading-snug">{actionNotice.text}</span>
              </div>
              <button
                onClick={() => setActionNotice(null)}
                className="text-slate-400 hover:text-white cursor-pointer shrink-0 p-0.5"
                aria-label="Închide notificarea"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* MAIN FLUID WORKSPACE CANVAS */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 overflow-x-hidden">
          {/* LIVE SYSTEM ALERTS STRIP (Etapa 1) */}
          {systemAlerts.length > 0 && (
            <section className="space-y-2">
              {systemAlerts.map((al) => (
                <div
                  key={al.id}
                  className={`px-4 py-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                    al.severity === 'error'
                      ? 'bg-[#190B0E] border-red-500/40 text-red-200'
                      : al.severity === 'warning'
                      ? 'bg-[#1A1508] border-amber-500/40 text-amber-200'
                      : 'bg-[#0B1612] border-emerald-500/35 text-emerald-200'
                  }`}
                >
                  <div>
                    <strong className="font-semibold">
                      {al.severity === 'error' ? '🔴 ' : al.severity === 'warning' ? '⚠️ ' : 'ℹ️ '}
                      {al.title}:
                    </strong>{' '}
                    <span className="text-slate-300">{al.message}</span>
                  </div>
                  {al.action === 'view_inbox' && (
                    <button
                      type="button"
                      onClick={() => { setActiveTab('ai'); setAiSubTab('journal'); }}
                      className="px-3 py-1 bg-emerald-500 text-slate-950 font-semibold rounded-lg text-xs shrink-0 cursor-pointer"
                    >
                      Vezi Aprobări
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}

          {/* MOBILE ERGONOMIC SIMPLE VIEW (Etapa 3: Pornit/Oprit/Liniște, sănătate, VIP, verdict Remy, zero scroll lateral) */}
          {mobileSimpleView && (
            <section className="bg-[#0B0E14] border border-emerald-500/35 rounded-2xl p-5 space-y-5 animate-fadeIn">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">📱 Control Rapid Alexia</h2>
                  <p className="text-xs text-slate-400">Ecran simplu optimizat pentru telefon</p>
                </div>
                <span className={`font-mono tabular-nums text-sm font-bold ${
                  !dailySummary
                    ? 'text-slate-400'
                    : dailySummary.healthScore >= 85 && dailySummary.healthStatus === 'OPTIMAL'
                    ? 'text-emerald-400'
                    : dailySummary.healthScore >= 50
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}>
                  🛡️ {dailySummary ? `${dailySummary.healthScore}/100 (${dailySummary.healthStatus})${dailySummary.checkedAtRo ? ` · ${dailySummary.checkedAtRo}` : ''}` : '--/100 NEVERIFICAT'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleToggleBot}
                  className={`h-14 px-5 rounded-2xl text-sm font-bold flex items-center justify-between cursor-pointer ${
                    botEnabled
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-red-950/70 border border-red-500/40 text-red-200'
                  }`}
                >
                  <span>{botEnabled ? '🟢 Răspunsuri PORNITE' : '🔴 Răspunsuri OPRITE'}</span>
                  <span className="text-xs opacity-80">Apasă</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('autonomous')}
                  className="h-14 px-5 rounded-2xl bg-[#05070B] border border-white/[0.12] text-white text-sm font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span>🧑‍⚖️ Verdict Remy</span>
                  <span className="font-mono text-emerald-400">{dailySummary?.lastRemyVerdict || 'NEVERIFICAT'}</span>
                </button>

                <div className="p-4 rounded-2xl bg-[#05070B] border border-white/[0.08] flex items-center justify-between">
                  <span className="text-xs text-slate-300">🌙 Ore de liniște VIP</span>
                  <span className="font-mono text-sm font-bold text-amber-300">
                    {aiSettings.quietFromHour ?? 22}:00 – {String(aiSettings.quietUntilHour ?? 7).padStart(2, '0')}:00
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => { setActiveTab('ai'); setAiSubTab('vip'); setMobileSimpleView(false); }}
                  className="p-4 rounded-2xl bg-[#05070B] border border-white/[0.08] flex items-center justify-between cursor-pointer"
                >
                  <span className="text-xs text-slate-300">👑 Contacte VIP active</span>
                  <span className="font-mono text-sm font-bold text-amber-400">{vipContacts.length} VIP &rarr;</span>
                </button>
              </div>

              {dailySummary && (
                <div className="p-4 rounded-xl bg-[#05070B] border border-white/[0.08] text-xs text-slate-300 leading-relaxed">
                  <div className="font-semibold text-white mb-1">📋 Rezumat Azi ({dailySummary.date}):</div>
                  {dailySummary.summaryText}
                </div>
              )}
            </section>
          )}

          {/* QUICK CONTROL BAR: BOT ON/OFF + QUIET HOURS 22:00-07:00 + DAILY SUMMARY */}
          <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl px-4 py-3.5 sm:px-5 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleToggleBot}
                  className={`h-9 px-4 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                    botEnabled
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-red-950/70 hover:bg-red-900 border border-red-500/40 text-red-200'
                  }`}
                >
                  <span>{botEnabled ? '🟢 Alexia PORNITĂ' : '🔴 Alexia OPRITĂ (STOP)'}</span>
                </button>

                <div className="flex items-center gap-1.5 bg-[#05070B] px-3 py-1.5 rounded-xl border border-white/[0.08] text-xs">
                  <span>🌙 Liniște VIP:</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={aiSettings.quietFromHour ?? 22}
                    onChange={(e) => handleSaveAISettings({ quietFromHour: Number(e.target.value) })}
                    className="w-11 px-1.5 py-0.5 bg-[#0B0E14] border border-white/[0.1] rounded text-center font-mono text-amber-300"
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={aiSettings.quietUntilHour ?? 7}
                    onChange={(e) => handleSaveAISettings({ quietUntilHour: Number(e.target.value) })}
                    className="w-11 px-1.5 py-0.5 bg-[#0B0E14] border border-white/[0.1] rounded text-center font-mono text-amber-300"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('autonomous')}
                  className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-emerald-300 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  🏛️ Echipa &amp; Scara ({dailySummary?.lastRemyVerdict || 'Remy'})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('cd')}
                  className="h-8 px-3 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  🛠️ Auto-Reparare
                </button>
                <button
                  type="button"
                  onClick={handleRunDailyGlobalSync}
                  disabled={dailySyncRunning}
                  className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 font-semibold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${dailySyncRunning ? 'animate-spin' : ''}`} />
                  <span>{dailySyncRunning ? 'Scanez...' : 'Actualizează AI'}</span>
                </button>
              </div>
            </div>

            {dailySummary && (
              <div className="text-xs text-slate-300 pt-2 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>📋 {dailySummary.summaryText}</span>
                <span className={`font-mono tabular-nums text-[11px] shrink-0 ${
                  dailySummary.healthScore >= 85 && dailySummary.healthStatus === 'OPTIMAL'
                    ? 'text-emerald-400'
                    : dailySummary.healthScore >= 50
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}>
                  Sănătate: {dailySummary.healthScore}/100 ({dailySummary.healthStatus}){dailySummary.checkedAtRo ? ` · ${dailySummary.checkedAtRo}` : ''}
                </span>
              </div>
            )}
          </section>

          {/* ==================== TAB 1: CONECTARE WHATSAPP ==================== */}
          {activeTab === 'connect' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Primary Session Control Bar */}
              <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                      <Cloud className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display text-lg font-semibold text-white">Panou Cloud 24/7 WhatsApp</h2>
                        <span className={`font-mono text-xs tabular-nums ${status.isConnected ? 'text-emerald-400' : 'text-amber-400'}`}>
                          · {status.isConnected ? `Conectat (${status.userPhone ? `+${status.userPhone}` : 'activ'})` : (status.statusLabel || (status.isRegistered ? 'Sesiune Salvată' : 'Neasociat'))}
                          {status.checkedAtRo ? ` · verificat ${status.checkedAtRo}` : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Sesiunea multi-device este salvată continuu în Cloud SQL. Numerele VIP primesc răspuns automat fără @Alexandru. Excepție acceptată vocal: mesajele vocale private de la non-VIP ziua se transcriu cu Gemini (dacă există cheie) doar pentru a verifica @Alexandru; vocalele în grup fără mențiune în caption rămân ignorate.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      onClick={async () => {
                        setLoading(true);
                        setActionNotice({ type: 'info', text: 'Se reconectează sesiunea din Cloud SQL...' });
                        await authedFetch('/api/whatsapp/reconnect', { method: 'POST' });
                        setTimeout(fetchStatus, 1800);
                        setLoading(false);
                      }}
                      disabled={loading}
                      className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold rounded-xl text-xs flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                      <span>Reconectează Acum</span>
                    </button>
                    <button
                      onClick={() => handleRestartSession(false)}
                      disabled={loading}
                      className="h-10 px-4 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 font-medium rounded-xl text-xs flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span>🔄 Repornește sesiunea</span>
                    </button>
                    <button
                      onClick={() => handleRestartSession(true)}
                      disabled={loading}
                      className="h-10 px-4 bg-[#05070B] hover:bg-red-950/50 hover:text-red-300 border border-white/[0.1] hover:border-red-500/35 text-slate-300 font-medium rounded-xl text-xs flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span>🗑️ Deconectează și șterge sesiunea</span>
                    </button>
                  </div>
                </div>

                {/* Method Switcher (Integrated cleanly by hairline divider) */}
                {!status.isConnected && (
                  <div className="pt-5 border-t border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <ArrowLeftRight className="w-4 h-4 text-emerald-400" />
                        <span>Metodă de Asociere Dispozitiv</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">Comută instant între cod QR și codul oficial de 8 caractere.</p>
                    </div>

                    <div className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1 shrink-0">
                      <button
                        onClick={() => handleSwitchMethod('qr')}
                        className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                          activeMethod === 'qr' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>1. Cod QR</span>
                      </button>
                      <button
                        onClick={() => handleSwitchMethod('pairing')}
                        className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                          activeMethod === 'pairing' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>2. Cod 8 Caractere</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {!status.isConnected ? (
                activeMethod === 'qr' ? (
                  <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    <div className="lg:col-span-5 flex flex-col items-center space-y-5 lg:pr-8 lg:border-r lg:border-white/[0.07]">
                      <div className="flex items-center justify-between w-full text-xs font-mono">
                        <span className="text-emerald-400 font-semibold">QR WhatsApp Web Oficial</span>
                        <span className="text-slate-500">Multi-Device</span>
                      </div>

                      {status.qrCodeUrl ? (
                        <div className="bg-white p-3.5 rounded-2xl border border-emerald-500/40">
                          <img src={status.qrCodeUrl} alt="WhatsApp QR Code" className="w-60 h-60 sm:w-64 sm:h-64 object-contain" />
                        </div>
                      ) : waStatusError ? (
                        <div className="w-60 sm:w-64 min-h-60 bg-[#05070B] rounded-2xl flex flex-col items-center justify-center text-red-300 text-xs p-5 text-center gap-3 border border-red-500/35">
                          <span className="text-lg">⚠️</span>
                          <span className="leading-relaxed">{waStatusError}</span>
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white font-semibold cursor-pointer"
                          >
                            🔑 Reautentificare
                          </button>
                        </div>
                      ) : (
                        <div className="w-60 h-60 sm:w-64 sm:h-64 bg-[#05070B] rounded-2xl flex flex-col items-center justify-center text-slate-400 text-xs p-6 text-center gap-3 border border-white/[0.07]">
                          <RefreshCw className="w-6 h-6 animate-spin text-emerald-400" />
                          <span>Se inițializează conexiunea către serverele WhatsApp...</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2.5 w-full">
                        <button
                          onClick={() => handleRestartSession(false)}
                          disabled={loading}
                          className="flex-1 h-10 bg-white/[0.06] hover:bg-white/[0.1] text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer border border-white/[0.1]"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                          <span>Repornește conexiunea</span>
                        </button>
                        <button
                          onClick={() => handleSwitchMethod('pairing')}
                          className="h-10 px-4 bg-[#05070B] hover:bg-white/[0.06] text-slate-200 border border-white/[0.1] rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Cod 8 Caractere
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRestartSession(true)}
                        disabled={loading}
                        className="w-full h-9 bg-[#05070B] hover:bg-red-950/40 text-slate-300 hover:text-red-300 border border-white/[0.08] hover:border-red-500/30 rounded-xl text-[11px] font-medium cursor-pointer"
                      >
                        🗑️ Deconectează și șterge sesiunea (generează QR nou)
                      </button>
                    </div>

                    <div className="lg:col-span-7 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
                        <div>
                          <h3 className="font-display text-lg font-semibold text-white">Pași de Conectare</h3>
                          <p className="text-xs text-slate-400">Valabil pentru WhatsApp Messenger sau Business</p>
                        </div>
                        <div className="flex items-center gap-1 bg-[#05070B] p-1 rounded-xl border border-white/[0.08]">
                          <button
                            onClick={() => setAppTypeGuide('messenger')}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                              appTypeGuide === 'messenger' ? 'bg-white/[0.1] text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            Messenger
                          </button>
                          <button
                            onClick={() => setAppTypeGuide('business')}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                              appTypeGuide === 'business' ? 'bg-white/[0.1] text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            Business
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-white/[0.06] text-xs">
                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 font-mono font-bold flex items-center justify-center shrink-0">1</span>
                          <div>
                            <strong className="text-white block">Deschide {appTypeGuide === 'business' ? 'WhatsApp Business' : 'WhatsApp Messenger'}</strong>
                            <span className="text-slate-400 mt-0.5 block">Pe telefonul tău Android sau iPhone.</span>
                          </div>
                        </div>
                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 font-mono font-bold flex items-center justify-center shrink-0">2</span>
                          <div>
                            <strong className="text-white block">Accesează Dispozitive Conectate</strong>
                            <span className="text-slate-400 mt-0.5 block">Meniu (3 puncte) / Setări &rarr; Dispozitive conectate &rarr; Conectează un dispozitiv.</span>
                          </div>
                        </div>
                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 font-mono font-bold flex items-center justify-center shrink-0">3</span>
                          <div>
                            <strong className="text-white block">Scanează și Salvează Permanent</strong>
                            <span className="text-slate-400 mt-0.5 block">Rămâne conectat 24/7 cu suport pentru @Alexandru și auto-reply instant pentru contactele VIP.</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    <div className="lg:col-span-6 space-y-5 lg:pr-8 lg:border-r lg:border-white/[0.07]">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-emerald-400 font-semibold flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Cod Asociere 8 Caractere</span>
                        </span>
                        <span className="text-slate-500">Fără Cameră</span>
                      </div>

                      {status.pairingCode ? (
                        <div className="space-y-4 text-center py-2">
                          <div className="text-xs text-slate-400">
                            Cod pentru +{((status.pairingPhone || phoneNumberInput).replace(/[^0-9]/g, ''))}:
                          </div>
                          <div className="font-mono text-3xl font-bold text-emerald-400 tracking-widest py-3.5 bg-[#05070B] rounded-xl border border-emerald-500/30 select-all tabular-nums">
                            {status.pairingCode}
                          </div>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={copyPairingCodeToClipboard}
                              className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                              {copiedCode ? <CheckCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedCode ? 'Copiat' : 'Copiază Codul'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRequestPairingCode(undefined, status.pairingPhone || phoneNumberInput)}
                              disabled={loading}
                              className="h-9 px-3.5 bg-white/[0.06] hover:bg-white/[0.1] text-white rounded-xl text-xs font-semibold cursor-pointer border border-white/[0.1]"
                            >
                              Cod Nou
                            </button>
                            <button
                              type="button"
                              onClick={handleClearPairingCode}
                              disabled={loading}
                              className="h-9 px-3.5 bg-[#05070B] hover:bg-white/[0.05] text-slate-300 rounded-xl text-xs font-semibold cursor-pointer border border-white/[0.08]"
                            >
                              Schimbă Numărul
                            </button>
                          </div>
                        </div>
                      ) : (
                        <form onSubmit={(e) => handleRequestPairingCode(e)} className="space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-300 block">Numărul tău WhatsApp:</label>
                            <input
                              type="tel"
                              value={phoneNumberInput}
                              onChange={(e) => {
                                setPhoneNumberInput(e.target.value);
                                if (pairingError) setPairingError(null);
                              }}
                              placeholder="ex: 0712345678 sau +40712345678"
                              className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
                            />
                            <p className="text-[11px] text-slate-500">Acceptă format România (07xxxxxxxx) sau E.164 (407xxxxxxxx).</p>
                          </div>

                          {(pairingError || waStatusError) && (
                            <div className="p-3 bg-red-950/50 border border-red-500/30 rounded-xl text-xs text-red-300 space-y-2">
                              <div>⚠️ {pairingError || waStatusError}</div>
                              {waStatusError && (
                                <button
                                  type="button"
                                  onClick={handleLogout}
                                  className="px-3 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white font-semibold cursor-pointer"
                                >
                                  🔑 Reautentificare
                                </button>
                              )}
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={loading || !phoneNumberInput.trim()}
                            className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                            <span>{loading ? 'Se generează codul...' : 'Generează Cod de Asociere'}</span>
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="lg:col-span-6 space-y-4">
                      <h3 className="font-display text-lg font-semibold text-white">Asociere cu Număr de Telefon</h3>
                      <div className="divide-y divide-white/[0.06] text-xs">
                        <div className="py-3">
                          <strong className="text-white block">1. Deschide Dispozitive conectate</strong>
                          <span className="text-slate-400">Meniu / Setări &rarr; Dispozitive conectate pe telefon.</span>
                        </div>
                        <div className="py-3">
                          <strong className="text-white block">2. Alege &ldquo;Asociază folosind numărul de telefon&rdquo;</strong>
                          <span className="text-slate-400">Opțiunea apare sub ecranul de scanare QR.</span>
                        </div>
                        <div className="py-3">
                          <strong className="text-white block">3. Introdu cele 8 caractere</strong>
                          <span className="text-slate-400">Conexiunea se salvează automat pe Cloud 24/7.</span>
                        </div>
                      </div>
                    </div>
                  </section>
                )
              ) : (
                /* CONNECTED WORKSPACE OVERVIEW (Interactive & Effortless) */
                <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6 sm:p-8 space-y-7">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-6 border-b border-white/[0.07]">
                    <div className="flex items-center gap-4">
                      <img
                        src={currentAvatarUrl}
                        alt="Avatar WhatsApp Conectat"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = adminAvatar2027 || LOCAL_FALLBACK_AVATAR_SVG;
                        }}
                        className="w-14 h-14 rounded-2xl object-cover border border-emerald-500/45 bg-[#05070B] shrink-0"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="font-display text-xl font-semibold text-white">WhatsApp Conectat 24/7</h2>
                          <span className="font-mono text-xs text-emerald-400">● Online</span>
                        </div>
                        <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
                          +{status.userPhone} · {status.userName || 'Alexandru'} · {activeAiLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('ai');
                          setAiSubTab('vip');
                        }}
                        className="h-10 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>Adaugă Număr VIP</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('zrok')}
                        className="h-10 px-4 bg-[#05070B] hover:bg-white/[0.06] text-white border border-white/[0.1] rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Deschide pe Telefon</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Stats Row (Unboxed Tabular Telemetry) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pb-6 border-b border-white/[0.07]">
                    <div>
                      <div className="text-[11px] font-mono text-slate-500 uppercase">Contacte VIP</div>
                      <div className="font-display text-2xl font-semibold text-amber-300 tabular-nums mt-1">{vipContacts.length}</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-mono text-slate-500 uppercase">Mesaje Salvate</div>
                      <div className="font-display text-2xl font-semibold text-white tabular-nums mt-1">
                        {cloudSqlStats?.totalPersistedMessages ?? persistentMessages.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-mono text-slate-500 uppercase">Motor Activ</div>
                      <div className="font-display text-2xl font-semibold text-emerald-400 mt-1 uppercase">{aiSettings.mode}</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-mono text-slate-500 uppercase">Rotire Avatar</div>
                      <div className="font-display text-2xl font-semibold text-slate-200 tabular-nums mt-1">
                        {aiSettings.autoAvatarEnabled ? `${aiSettings.autoAvatarIntervalMinutes}m` : 'Oprit'}
                      </div>
                    </div>
                  </div>

                  {/* Clickable Quick Navigation Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('ai');
                        setAiSubTab('council');
                      }}
                      className="text-left p-4 rounded-xl bg-[#05070B] hover:bg-white/[0.04] border border-white/[0.08] hover:border-emerald-500/40 transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-white">
                        <span className="flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-emerald-400" />
                          <span>Toți AI din Lume</span>
                        </span>
                        <span className="text-slate-500">&rarr;</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Orchestrare Swarm între Gemini, Claude, GPT-4o, DeepSeek, Llama, Mistral și auto-update.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('ai');
                        setAiSubTab('vip');
                      }}
                      className="text-left p-4 rounded-xl bg-[#05070B] hover:bg-white/[0.04] border border-white/[0.08] hover:border-amber-500/40 transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-white">
                        <span className="flex items-center gap-2">
                          <Crown className="w-4 h-4 text-amber-400" />
                          <span>VIP Fără @Alexandru</span>
                        </span>
                        <span className="text-slate-500">&rarr;</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Adaugă orice număr VIP și primește răspuns instant automat fără etichetă.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('avatar')}
                      className="text-left p-4 rounded-xl bg-[#05070B] hover:bg-white/[0.04] border border-white/[0.08] hover:border-emerald-500/40 transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-white">
                        <span className="flex items-center gap-2">
                          <Image className="w-4 h-4 text-emerald-400" />
                          <span>Schimbă Poza WhatsApp</span>
                        </span>
                        <span className="text-slate-500">&rarr;</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Alege din 26 de teme sau încarcă direct o imagine de pe dispozitiv.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('scp')}
                      className="text-left p-4 rounded-xl bg-[#05070B] hover:bg-white/[0.04] border border-white/[0.08] hover:border-amber-500/40 transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-white">
                        <span className="flex items-center gap-2">
                          <Radar className="w-4 h-4 text-amber-400" />
                          <span>S.C.P. Mission Control PC</span>
                        </span>
                        <span className="text-slate-500">&rarr;</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Misiuni MTF, radar anomalii, dosare clasificate și SCiPNET Live Web Search.
                      </p>
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* ==================== TAB 2: STUDIO POZĂ PROFIL ==================== */}
          {activeTab === 'avatar' && (
            <section className="bg-[#0B0E14] rounded-2xl p-6 sm:p-8 border border-white/[0.08] space-y-6 animate-fadeIn">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
                <div>
                  <h2 className="font-display text-xl font-semibold text-white flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-400" />
                    <span>Studio Poză de Profil WhatsApp & Social Sync</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Loturi automate de 5 imagini tematice · Preluare avatare din rețele sociale (email / telefon) · Format 640×640 JPEG
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAvatarSubTab('studio')}
                      className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        avatarSubTab === 'studio' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🎨</span>
                      <span>Studio Teme & Loturi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAvatarSubTab('social')}
                      className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        avatarSubTab === 'social' ? 'bg-purple-600/30 text-purple-200 border border-purple-500/40' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🔍</span>
                      <span>Preluare Social (Email / Tel)</span>
                    </button>
                  </div>

                  <div className="hidden sm:flex items-center gap-2 text-xs font-mono tabular-nums">
                    <span className={status.isConnected ? 'text-emerald-400' : 'text-amber-400'}>
                      {status.isConnected ? `● WhatsApp (+${status.userPhone})` : '○ Salvare Profil'}
                    </span>
                  </div>
                </div>
              </div>

              {avatarSubTab === 'social' ? (
                <SocialAvatarLookup
                  authedFetch={authedFetch}
                  onSelectAvatar={(url) => {
                    setCurrentAvatarUrl(url);
                    setAvatarSubTab('studio');
                    setActionNotice({ type: 'success', text: 'Imaginea preluată din social a fost încărcată în Studio!' });
                  }}
                  defaultEmail={user?.email || ''}
                  defaultPhone={status.userPhone || ''}
                  isWhatsAppConnected={status.isConnected}
                />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left 4-Col Preview Column */}
                <div className="lg:col-span-4 space-y-5 lg:pr-8 lg:border-r lg:border-white/[0.07]">
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Previzualizare Live</span>
                    </span>
                    <span>640×640 JPEG</span>
                  </div>

                  <div className="relative mx-auto w-48 h-48 sm:w-52 sm:h-52">
                    <AuthedImg
                      src={currentAvatarUrl}
                      proxyFallbackSrc={currentAvatarUrl.startsWith('http') ? `/api/images/proxy?url=${encodeURIComponent(currentAvatarUrl)}` : undefined}
                      fallbackSrc={adminAvatar2027 || LOCAL_FALLBACK_AVATAR_SVG}
                      alt="Avatar WhatsApp"
                      className="w-full h-full rounded-full object-cover border-2 border-emerald-500/60 bg-[#05070B]"
                      referrerPolicy="no-referrer"
                    />
                    {updatingAvatar && (
                      <div className="absolute inset-0 bg-[#05070B]/80 rounded-full flex flex-col items-center justify-center text-xs gap-2">
                        <RefreshCw className="w-6 h-6 animate-spin text-emerald-400" />
                        <span className="text-emerald-300 font-semibold">Se aplică...</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <button
                      onClick={handleUpdateWhatsAppAvatar}
                      disabled={updatingAvatar}
                      className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {updatingAvatar ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>{status.isConnected ? 'Aplică pe WhatsApp Acum' : 'Salvează Poză în Profil'}</span>
                    </button>

                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      accept="image/*,.heic,.heif,.avif,.webp,.svg,.tiff,.tif,.bmp,.ico,.jfif"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-10 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 text-xs font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Încarcă din Dispozitiv (Orice Format)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAvatarSubTab('social')}
                      className="w-full h-10 bg-[#141A23] hover:bg-[#1E2633] text-purple-300 border border-purple-500/30 text-xs font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>🔍</span>
                      <span>Preluare din Social (Email / Tel)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handleTriggerAutoAvatar();
                        setAutoTimerSeconds(300);
                      }}
                      disabled={updatingAvatar}
                      className="w-full py-2.5 bg-[#05070B] hover:bg-white/[0.05] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${updatingAvatar ? 'animate-spin' : ''}`} />
                        <span>Următoarea Poză din Lot</span>
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                        Rotire auto în {formatCountdown(autoTimerSeconds)}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Right 8-Col Gallery + Auto-Rotation */}
                <div className="lg:col-span-8 space-y-6">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                        <span>🔥 Teme &amp; Căutare Web (De Oriunde)</span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleVerifyAllThemes}
                          disabled={verifyingThemes || generatingAvatar}
                          className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] disabled:opacity-50 border border-emerald-500/35 text-emerald-300 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>{verifyingThemes ? '⏳ Verific toate temele...' : `🧪 Verifică & Repară Toate (${combinedThemes.length})`}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleRandomTheme}
                          disabled={generatingAvatar}
                          className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-white rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>🎲 Temă Aleatorie</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {[
                        { id: 'all', label: `Toate (${combinedThemes.length})` },
                        { id: 'music', label: '🎵 Muzică & Trupe' },
                        { id: 'popular', label: '🔥 Populare' },
                        { id: 'gaming', label: '🎮 Anime & Gaming' },
                        { id: 'scifi', label: '🚀 Sci-Fi' },
                        { id: 'fantasy', label: '🐉 Fantezie' },
                        { id: 'anomalies', label: '☢️ Anomalii & SCP' },
                        { id: 'style', label: '✨ Stil' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setThemeGroupFilter(tab.id as any)}
                          className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                            themeGroupFilter === tab.id
                              ? 'bg-emerald-500 text-slate-950 font-semibold'
                              : 'bg-[#05070B] text-slate-400 hover:text-white border border-white/[0.07]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {combinedThemes.filter((cat) => themeGroupFilter === 'all' || cat.group === themeGroupFilter).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setSelectedThemeCategory(cat.id);
                            setActiveThemeQuery(cat.query);
                            setCustomSearchQuery('');
                            loadPinterestGallery(cat.query, false);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
                            selectedThemeCategory === cat.id
                              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 font-semibold'
                              : 'bg-[#05070B] border-white/[0.07] text-slate-300 hover:border-white/[0.22]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (customSearchQuery.trim()) {
                          const q = customSearchQuery.trim();
                          setSelectedThemeCategory(q);
                          setActiveThemeQuery(q);
                          loadPinterestGallery(q, false);
                        }
                      }}
                      className="flex gap-2"
                    >
                      <div className="relative flex-1">
                        <span className="text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 text-xs">🔍</span>
                        <input
                          type="text"
                          value={customSearchQuery}
                          onChange={(e) => setCustomSearchQuery(e.target.value)}
                          placeholder="Caută orice pe net (Pinterest, Wallhaven, DuckDuckGo, Reddit, Wiki) sau lipește URL..."
                          className="w-full h-10 pl-9 pr-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={generatingAvatar}
                        className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs cursor-pointer shrink-0"
                      >
                        Caută &amp; Verifică
                      </button>
                    </form>

                    {/* Add New Custom Theme (Auto-Verified & Repaired with All Global AIs) */}
                    <form onSubmit={handleAddAndVerifyCustomTheme} className="flex flex-wrap gap-2 items-center bg-[#05070B] border border-white/[0.08] rounded-xl p-2.5">
                      <input
                        type="text"
                        value={newThemeInput}
                        onChange={(e) => setNewThemeInput(e.target.value)}
                        placeholder="➕ Adaugă temă nouă (ex: Linkin Park + Evanescence) — verificare & reparare automată cu Toți AI..."
                        className="flex-1 min-w-[200px] h-8 px-3 bg-[#0B0F17] border border-white/[0.08] rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
                      />
                      <select
                        value={newThemeGroup}
                        onChange={(e) => setNewThemeGroup(e.target.value)}
                        className="h-8 px-2.5 bg-[#0B0F17] border border-white/[0.08] rounded-lg text-xs text-slate-200 focus:outline-none"
                      >
                        <option value="music">🎵 Muzică</option>
                        <option value="popular">🔥 Populare</option>
                        <option value="gaming">🎮 Anime/Gaming</option>
                        <option value="scifi">🚀 Sci-Fi</option>
                        <option value="fantasy">🐉 Fantezie</option>
                        <option value="anomalies">☢️ Anomalii</option>
                        <option value="style">✨ Stil</option>
                      </select>
                      <button
                        type="submit"
                        disabled={addingCustomTheme || !newThemeInput.trim()}
                        className="h-8 px-3 bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-500/40 text-emerald-300 font-semibold rounded-lg text-xs cursor-pointer shrink-0"
                      >
                        {addingCustomTheme ? '⏳ Verific cu AI...' : '➕ Adaugă & Verifică'}
                      </button>
                    </form>

                    {lastSearchVerification && (
                      <div className="text-[11px] bg-[#05070B] border border-white/[0.08] rounded-xl px-3 py-2 text-slate-300 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          ✅ Subiect verificat: <strong className="text-emerald-300">{lastSearchVerification.resolvedSubject}</strong>
                          {' · '}
                          <span>{lastSearchVerification.verifiedHttpCount}/10 poze reale HTTP verificate</span>
                          {lastSearchVerification.droppedBrokenCount > 0 && (
                            <span className="text-amber-300"> ({lastSearchVerification.droppedBrokenCount} link-uri moarte eliminate)</span>
                          )}
                        </span>
                        {lastSearchVerification.aiRepaired && (
                          <span className="text-emerald-400 font-medium">
                            🛠️ {lastSearchVerification.repairNotes || 'Verificat și reparat cu Toți AI Global'}
                          </span>
                        )}
                      </div>
                    )}

                    {themeAuditReport && (
                      <details className="bg-[#05070B] border border-white/[0.08] rounded-xl p-2.5 text-xs text-slate-300">
                        <summary className="cursor-pointer font-semibold text-emerald-300 select-none">
                          🧪 Ultimul audit teme ({themeAuditReport.totalThemes} teme): {themeAuditReport.passedCount} OK · {themeAuditReport.repairedCount} reparate AI · {themeAuditReport.partialCount} parțiale · {themeAuditReport.failedCount} eșuate
                        </summary>
                        <div className="mt-2 max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                          {(themeAuditReport.results || []).map((r: any) => (
                            <div key={r.id} className="px-2 py-1 rounded bg-[#0B0F17] border border-white/[0.06] flex items-center justify-between gap-2">
                              <span className="truncate">{r.status === 'passed' ? '✅' : r.status === 'repaired' ? '🛠️' : r.status === 'partial' ? '⚠️' : '❌'} {r.label} → {r.resolvedSubject}</span>
                              <span className="font-mono text-slate-400 shrink-0">{r.verifiedWebCount} web</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {/* 10-image multi-source web gallery with 1-click hover select */}
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-300 tabular-nums">
                          Lot #{galleryPageOffset + 1} · {appliedInBatch.length}/{Math.min(10, searchResults.length) || 10} aplicate · 🌐 De Oriunde de pe Net
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1.5 text-[11px] text-emerald-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={multiThemeMode}
                              onChange={(e) => setMultiThemeMode(e.target.checked)}
                              className="accent-emerald-500"
                            />
                            <span>🌐 Mai multe teme (Pin 📌 + Google + Net)</span>
                          </label>
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoNextBatchAfter5}
                              onChange={(e) => setAutoNextBatchAfter5(e.target.checked)}
                              className="accent-emerald-500"
                            />
                            <span>Lot nou automat</span>
                          </label>
                        </div>
                      </div>

                      {generatingAvatar ? (
                        <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-xs gap-2.5">
                          <RefreshCw className="w-6 h-6 animate-spin text-emerald-400" />
                          <span>🔍 Caut 10 poze reale pe Pinterest 📌, Google, DuckDuckGo &amp; toate site-urile...</span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          {searchResults.slice(0, 10).map((url, i) => {
                            const isAppliedOnWa = appliedInBatch.includes(url);
                            const isSelected = currentAvatarUrl === url;
                            const detail = imageDetailsMap[url];
                            return (
                              <div
                                key={`${galleryPageOffset}_${i}`}
                                onClick={() => setCurrentAvatarUrl(url)}
                                className={`rounded-xl overflow-hidden aspect-square border-2 cursor-pointer relative group transition-transform duration-150 hover:scale-[1.02] ${
                                  isSelected ? 'border-emerald-400' : 'border-white/[0.08] hover:border-white/[0.3]'
                                }`}
                              >
                                <AuthedImg
                                  src={url}
                                  proxyFallbackSrc={url.startsWith('http') ? `/api/images/proxy?url=${encodeURIComponent(url)}&theme=${encodeURIComponent(activeThemeQuery)}` : undefined}
                                  fallbackSrc={`/api/images/generated?theme=${encodeURIComponent(activeThemeQuery)}&variant=${i}`}
                                  alt={`Poză ${i + 1}`}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                                <div className="absolute top-1.5 left-1.5 bg-[#05070B]/85 px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-200 tabular-nums">
                                  #{i + 1}
                                </div>
                                {detail?.sourceLabel && (
                                  <div className="absolute bottom-1.5 left-1.5 max-w-[90%] truncate bg-[#05070B]/85 px-1.5 py-0.5 rounded text-[9px] font-mono text-emerald-300">
                                    {detail.sourceLabel}
                                  </div>
                                )}
                                {isAppliedOnWa && (
                                  <div className="absolute top-1.5 right-1.5 bg-emerald-500 px-1.5 py-0.5 rounded text-[9px] font-bold text-slate-950">
                                    ✓ Aplicată
                                  </div>
                                )}
                                {isSelected && (
                                  <div className="absolute inset-0 bg-emerald-500/20 flex items-center justify-center">
                                    <div className="w-7 h-7 rounded-full bg-emerald-500 flex items-center justify-center">
                                      <Check className="w-4 h-4 text-slate-950 stroke-[3]" />
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          onClick={() => loadPinterestGallery(activeThemeQuery, true)}
                          disabled={generatingAvatar}
                          className="h-9 px-3.5 bg-[#05070B] hover:bg-white/[0.05] text-emerald-400 border border-white/[0.1] text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${generatingAvatar ? 'animate-spin' : ''}`} />
                          <span>🔍 Încarcă Alte 10 Poze Noi de pe Net</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Auto-Rotation Section separated cleanly by hairline */}
                  <div className="pt-6 border-t border-white/[0.07] space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-white flex items-center gap-2">
                          <Shield className="w-4 h-4 text-emerald-400" />
                          <span>Rotire Automată Poză WhatsApp 24/7</span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Schimbă automat avatarul la intervalul ales, cu protecție anti-rate-limit.
                        </p>
                      </div>

                      <button
                        onClick={() => handleSaveAISettings({ autoAvatarEnabled: !aiSettings.autoAvatarEnabled })}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                          aiSettings.autoAvatarEnabled ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            aiSettings.autoAvatarEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-mono text-slate-400">Interval (minute)</label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="1"
                            value={aiSettings.autoAvatarIntervalMinutes ?? 5}
                            onChange={(e) =>
                              setAiSettings((prev) => ({
                                ...prev,
                                autoAvatarIntervalMinutes: Math.max(1, parseInt(e.target.value) || 1),
                              }))
                            }
                            className="w-full h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-lg text-xs font-mono text-white"
                          />
                          {[5, 15, 30].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setAiSettings((prev) => ({ ...prev, autoAvatarIntervalMinutes: mins }))}
                              className={`px-2.5 h-9 rounded-lg text-xs font-mono cursor-pointer ${
                                (aiSettings.autoAvatarIntervalMinutes ?? 5) === mins
                                  ? 'bg-emerald-500 text-slate-950 font-bold'
                                  : 'bg-[#05070B] text-slate-400 border border-white/[0.08]'
                              }`}
                            >
                              {mins}m
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-mono text-slate-400">Temă rotire automată</label>
                        <input
                          type="text"
                          value={aiSettings.autoAvatarQuery ?? ''}
                          onChange={(e) => setAiSettings((prev) => ({ ...prev, autoAvatarQuery: e.target.value }))}
                          className="w-full h-9 px-3 bg-[#05070B] border border-white/[0.1] rounded-lg text-xs text-white"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        onClick={() =>
                          handleSaveAISettings({
                            autoAvatarEnabled: aiSettings.autoAvatarEnabled,
                            autoAvatarQuery: aiSettings.autoAvatarQuery,
                            autoAvatarIntervalMinutes: aiSettings.autoAvatarIntervalMinutes,
                          })
                        }
                        className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Salvează Setările</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

          {/* ==================== TAB 3: ASISTENȚI AI, VIP & JURNAL ==================== */}
          {activeTab === 'ai' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Sub-view switcher for zero scroll fatigue */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center bg-[#0B0E14] p-1 rounded-xl border border-white/[0.08] gap-1">
                  <button
                    type="button"
                    onClick={() => setAiSubTab('engines')}
                    className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                      aiSubTab === 'engines' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Brain className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Motoare AI &amp; Test</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiSubTab('council');
                      fetchWorldAiProviders();
                    }}
                    className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                      aiSubTab === 'council' ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Toți AI din Lume ({worldProviders.length || 12})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiSubTab('vip')}
                    className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                      aiSubTab === 'vip' ? 'bg-amber-500/15 text-amber-300' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    <span>Contacte VIP ({vipContacts.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiSubTab('journal')}
                    className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
                      aiSubTab === 'journal' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Jurnal Mesaje ({persistentMessages.length})</span>
                  </button>
                </div>

                <div className="font-mono text-xs text-slate-400 tabular-nums">
                  Motor activ: <strong className="text-emerald-400">{activeAiLabel}</strong>
                </div>
              </div>

              {/* SUB-VIEW 1: ENGINES, SYSTEM PROMPT & SANDBOX */}
              {aiSubTab === 'engines' && (
                <section className="bg-[#0B0E14] rounded-2xl p-6 sm:p-8 border border-white/[0.08] space-y-7 animate-fadeIn">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-white">Orchestrare Motoare AI (Consiliu Global + S.C.P.)</h2>
                      <p className="text-xs text-slate-400 mt-1">
                        Selectează modul în care răspunde Alexia pe WhatsApp: de la Consiliul tuturor AI-urilor la S.C.P. Foundation AI.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAiSubTab('council');
                        fetchWorldAiProviders();
                      }}
                      className="h-9 px-3.5 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-emerald-400 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Vezi Toți AI din Lume &rarr;</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {[
                      {
                        id: 'world_council',
                        name: 'Consiliul Global (Toți AI)',
                        desc: 'Combină în paralel Gemini, Open-Weight și orice motoare externe configurate (Claude, GPT-4o, DeepSeek, Groq, Mistral, Grok) cu sinteză unică.',
                        tag: 'Toți AI · Recomandat',
                        icon: Globe,
                      },
                      {
                        id: 'ensemble',
                        name: 'Ansamblu Auto-Switch',
                        desc: 'Comută automat între Gemini 3.5 Flash Lite, Gemini 3.8 Flash și fallback-urile configurate (Groq, Cerebras, Hugging Face, GitHub Models, Pollinations) pentru disponibilitate 24/7.',
                        tag: 'Failover 24/7',
                        icon: Cpu,
                      },
                      {
                        id: 'flash',
                        name: 'Gemini 3.8 Flash',
                        desc: 'Viteză ridicată, viziune foto/video și răspunsuri naturale în limba română pentru orice conversație.',
                        tag: 'Rapid · Multimodal',
                        icon: Zap,
                      },
                      {
                        id: 'lite',
                        name: 'Gemini 3.5 Flash Lite',
                        desc: 'Latență minimă și eficiență maximă ca prim model pentru conversații rapide, grupuri și audio.',
                        tag: 'Primar · Eficient',
                        icon: Sparkles,
                      },
                      {
                        id: 'scp',
                        name: 'S.C.P. Foundation AI',
                        desc: 'Asistent tactic SCiPNET cu toate informațiile S.C.P. și căutare live pe internet.',
                        tag: 'SCiPNET · Web Search',
                        icon: Radar,
                      },
                    ].map((m) => {
                      const Icon = m.icon;
                      const isActive = aiSettings.mode === m.id;
                      const isScp = m.id === 'scp';
                      return (
                        <div
                          key={m.id}
                          onClick={() => handleSaveAISettings({ mode: m.id as any })}
                          className={`p-4 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                            isActive
                              ? isScp
                                ? 'border-amber-400/60 bg-amber-500/10'
                                : 'border-emerald-500/60 bg-emerald-500/10'
                              : 'border-white/[0.08] bg-[#05070B] hover:border-white/[0.22]'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                  isActive
                                    ? isScp
                                      ? 'bg-amber-500 text-slate-950'
                                      : 'bg-emerald-500 text-slate-950'
                                    : 'bg-white/[0.06] text-slate-300'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <span className="text-[10px] font-mono text-slate-400">{m.tag}</span>
                            </div>
                            <div className="font-display text-sm font-semibold text-white">{m.name}</div>
                            <p className="text-xs text-slate-400 leading-relaxed">{m.desc}</p>
                          </div>

                          <div className="flex items-center justify-between pt-2.5 border-t border-white/[0.06]">
                            <span className={`text-[11px] font-mono font-semibold ${isActive ? (isScp ? 'text-amber-300' : 'text-emerald-400') : 'text-slate-500'}`}>
                              {isActive ? '● Activ WhatsApp' : 'Apasă pentru activare'}
                            </span>
                            {isScp && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTab('scp');
                                }}
                                className="text-[11px] font-mono text-amber-300 hover:underline cursor-pointer"
                              >
                                PC Misiuni &rarr;
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* System Prompt + Sandbox divided by hairline */}
                  <div className="pt-6 border-t border-white/[0.07] grid grid-cols-1 lg:grid-cols-2 gap-8">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">Instrucțiuni Personalitate Asistent</span>
                        <span className="text-slate-500 font-mono">System Prompt</span>
                      </div>
                      <textarea
                        value={aiSettings.systemInstruction ?? ''}
                        onChange={(e) => setAiSettings((prev) => ({ ...prev, systemInstruction: e.target.value }))}
                        rows={4}
                        className="w-full p-3.5 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500/60"
                      />
                      <div className="flex justify-end">
                        <button
                          onClick={() => handleSaveAISettings({ systemInstruction: aiSettings.systemInstruction })}
                          disabled={savingSettings}
                          className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold rounded-xl cursor-pointer"
                        >
                          {savingSettings ? 'Se salvează...' : 'Salvează Instrucțiuni'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 lg:pl-8 lg:border-l lg:border-white/[0.07]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white flex items-center gap-1.5">
                          <Bot className="w-4 h-4 text-emerald-400" />
                          <span>Testare Instant AI (Sandbox)</span>
                        </span>
                        <span className="text-[11px] font-mono text-emerald-400">Mod: {aiSettings.mode}</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setTestMsgInput('@Alexandru trimite un mesaj vocal cu Salut, ce faci?')}
                          className="px-2.5 py-1 bg-[#05070B] hover:bg-white/[0.06] text-slate-300 rounded-lg border border-white/[0.08] cursor-pointer"
                        >
                          Audio PTT
                        </button>
                        <button
                          type="button"
                          onClick={() => setTestMsgInput('@Alexandru trimite un video cu masini')}
                          className="px-2.5 py-1 bg-[#05070B] hover:bg-white/[0.06] text-slate-300 rounded-lg border border-white/[0.08] cursor-pointer"
                        >
                          Video MP4
                        </button>
                        <button
                          type="button"
                          onClick={() => setTestMsgInput('Raportează protocoalele de conținere pentru SCP-173')}
                          className="px-2.5 py-1 bg-[#05070B] hover:bg-white/[0.06] text-amber-300 rounded-lg border border-white/[0.08] cursor-pointer"
                        >
                          Test S.C.P.
                        </button>
                      </div>

                      <form onSubmit={handleTestAiReply} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                        <div className="flex-1 space-y-1">
                          <textarea
                            value={testMsgInput}
                            onChange={(e) => setTestMsgInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleTestAiReply(e as any);
                              }
                            }}
                            rows={2}
                            placeholder="Scrie un mesaj de test oricât de lung (Shift+Enter pentru rând nou)..."
                            className="w-full min-h-[44px] max-h-[240px] p-3 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500/60 resize-y"
                          />
                          <div className="text-[10px] font-mono text-slate-500 px-1">
                            ∞ Fără limite · {testMsgInput.length} caractere
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={testMsgLoading || !testMsgInput.trim()}
                          className="h-11 px-4 bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] disabled:opacity-50 text-white font-semibold rounded-xl text-xs cursor-pointer shrink-0"
                        >
                          {testMsgLoading ? 'Generez...' : 'Testează'}
                        </button>
                      </form>

                      {testMsgReply && (
                        <div className="p-3.5 bg-[#05070B] rounded-xl border border-emerald-500/30 space-y-1 text-xs">
                          <div className="flex items-center justify-between text-[11px] font-mono text-emerald-400">
                            <span>Răspuns generat</span>
                            <span>{testMsgReply.modelUsed}</span>
                          </div>
                          <p className="text-slate-200 leading-relaxed">{testMsgReply.text}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* SUB-VIEW 2: GLOBAL MULTI-AI COUNCIL & AUTONOMOUS SELF-UPDATE */}
              {aiSubTab === 'council' && (
                <section className="bg-[#0B0E14] rounded-2xl p-6 sm:p-8 border border-white/[0.08] space-y-7 animate-fadeIn">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-white flex items-center gap-2">
                        <Globe className="w-5 h-5 text-emerald-400" />
                        <span>Consiliul Global AI · Toți AI din Lume</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">
                        Caută zilnic pe internet cataloagele AI publice ({dailySync?.totalKnownModelsOnline ?? 0} modele raportate din {dailySync?.familiesCount ?? 0} organizații) și afișează cinstit doar motoarele configurate și testate.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={aiSettings.autoUpdateEnabled ?? true}
                          onChange={(e) => handleSaveAISettings({ autoUpdateEnabled: e.target.checked })}
                          className="accent-emerald-500"
                        />
                        <span>Auto-Actualizare 24/7</span>
                      </label>
                      <button
                        type="button"
                        onClick={handleRunCouncilEvolve}
                        disabled={evolvingNow}
                        className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl flex items-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${evolvingNow ? 'animate-spin' : ''}`} />
                        <span>{evolvingNow ? 'Se actualizează cu Toți AI...' : 'Actualizează Aplicația cu Toți AI'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Auto-Updated AI Roster (Preserves Old/Classic AIs + Adds Newly Discovered AIs Online) */}
                  <div className="space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="font-semibold text-xs text-white">
                          Lista Auto-Actualizată Toți AI — Vechi &amp; Noi ({worldProviders.length})
                        </span>
                        <p className="text-[11px] text-slate-400">
                          Păstrează toate modelele vechi/clasice consacrate și adaugă automat modelele noi descoperite zilnic pe internet. Apasă pe orice AI pentru a-l folosi.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1 text-[11px] font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() => setRosterFilter('all')}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                              rosterFilter === 'all' ? 'bg-white/[0.1] text-white font-semibold' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Toți ({worldProviders.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setRosterFilter('new')}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                              rosterFilter === 'new' ? 'bg-emerald-500/20 text-emerald-300 font-semibold' : 'text-slate-400 hover:text-emerald-300'
                            }`}
                          >
                            Noi ({worldProviders.filter((p) => p.lifecycle === 'new').length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setRosterFilter('classic')}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                              rosterFilter === 'classic' ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-slate-400 hover:text-amber-300'
                            }`}
                          >
                            Vechi / Clasici ({worldProviders.filter((p) => p.lifecycle !== 'new').length})
                          </button>
                        </div>

                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          Activ: <strong className="text-emerald-400 uppercase">{councilSelectedProvider}</strong>
                        </span>
                      </div>
                    </div>

                    {rosterSummary?.newlyAddedNames && rosterSummary.newlyAddedNames.length > 0 && (
                      <div className="text-[11px] font-mono text-emerald-300 bg-[#05070B] border border-emerald-500/25 rounded-xl px-3.5 py-2">
                        Adăugate automat în ultima scanare globală: {rosterSummary.newlyAddedNames.join(' · ')}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {worldProviders
                        .filter((p) => {
                          if (rosterFilter === 'new') return p.lifecycle === 'new';
                          if (rosterFilter === 'classic') return p.lifecycle !== 'new';
                          return true;
                        })
                        .map((p) => {
                          const selected = councilSelectedProvider === p.id;
                          const eraLabel =
                            p.lifecycle === 'new'
                              ? 'NOU DESCOPERIT'
                              : p.lifecycle === 'active'
                              ? 'NUCLEU ACTIV'
                              : 'CLASIC / VECHI';
                          const eraColor =
                            p.lifecycle === 'new'
                              ? 'text-cyan-300'
                              : p.lifecycle === 'active'
                              ? 'text-emerald-400'
                              : 'text-amber-300';
                          const isTestedOk = p.trafficState === 'green' || Boolean(p.verifiedWorking);
                          const isConfigured = Boolean(p.isDirectKeyConfigured);
                          const isOpenGateway = p.id === 'opensource' || p.id === 'swarm';
                          const isUnconfigured = p.trafficState === 'grey' || (!isConfigured && !isOpenGateway && !isTestedOk);
                          const isTestedFail = !isUnconfigured && (p.lastTestPassed === false || Boolean(p.errorCode));
                          const statusLabel = isTestedOk
                            ? 'Activ & Răspunde'
                            : isUnconfigured
                            ? 'Neconfigurat'
                            : isTestedFail
                            ? p.errorCode
                              ? `Eroare (${p.errorCode})`
                              : 'Eroare / Cooldown'
                            : isOpenGateway
                            ? 'Gateway Deschis (Netestat)'
                            : 'Configurat (Netestat)';
                          const statusColor = isTestedOk
                            ? 'text-emerald-400'
                            : isUnconfigured
                            ? 'text-slate-500'
                            : isTestedFail
                            ? 'text-amber-400'
                            : 'text-amber-300';
                          const statusSymbol = isTestedOk ? '🟢' : isUnconfigured ? '⚪' : '🟡';
                          const verifiedTimeLabel = p.lastVerifiedAt
                            ? new Date(p.lastVerifiedAt).toLocaleTimeString('ro-RO', {
                                timeZone: 'Europe/Bucharest',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })
                            : null;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setCouncilSelectedProvider(p.id)}
                              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                                selected
                                  ? 'bg-emerald-500/10 border-emerald-500/60'
                                  : isUnconfigured
                                  ? 'bg-[#05070B]/70 border-white/[0.05] opacity-75 hover:opacity-100 hover:border-white/[0.16]'
                                  : 'bg-[#05070B] border-white/[0.08] hover:border-white/[0.22]'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display text-xs font-semibold text-white truncate">{p.name}</span>
                                  <span className={`font-mono text-[9px] font-semibold shrink-0 ${eraColor}`}>{eraLabel}</span>
                                </div>
                                <div className="font-mono text-[10px] text-slate-500 truncate">{p.organization}</div>
                                <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">{p.specialty}</p>
                                {Array.isArray(p.capabilities) && p.capabilities.length > 0 && (
                                  <div className="font-mono text-[9px] text-cyan-300/80 pt-0.5 truncate">
                                    {p.capabilities
                                      .map((cap) =>
                                        cap === 'text'
                                          ? 'Text'
                                          : cap === 'vision'
                                          ? 'Vedere'
                                          : cap === 'audio'
                                          ? 'Audio'
                                          : 'Imagine'
                                      )
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
                                <span className={`${statusColor} truncate`} title={p.lastTestError || undefined}>
                                  {statusSymbol} {statusLabel}
                                </span>
                                {verifiedTimeLabel && (
                                  <span className="text-slate-500 shrink-0" title={new Date(p.lastVerifiedAt!).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}>
                                    {verifiedTimeLabel}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                    </div>

                    {githubDiagnostics.length > 0 && (
                      <div className="bg-[#05070B] border border-white/[0.08] rounded-xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-200">Diagnostic GitHub Models (fără tokenuri)</span>
                          <span className="font-mono text-[10px] text-slate-500">{githubDiagnostics.length} verificări</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[10px]">
                          {githubDiagnostics.slice(0, 6).map((d, idx) => {
                            const ok200 = d.statusCode.includes('200');
                            return (
                              <div key={`${d.tokenLabel}-${d.model}-${idx}`} className="px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] flex items-center justify-between gap-2">
                                <span className={ok200 ? 'text-emerald-400 truncate' : 'text-amber-300 truncate'} title={`${d.endpoint} · ${d.testedAt}`}>
                                  {ok200 ? '🟢' : '🟡'} {d.tokenLabel} · {d.model}
                                </span>
                                <span className="text-slate-400 shrink-0">{d.statusCode}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {geminiDiagnostics.length > 0 && (
                      <div className="bg-[#05070B] border border-white/[0.08] rounded-xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-200">Diagnostic Modele Gemini (fără chei)</span>
                          <span className="font-mono text-[10px] text-slate-500">{geminiDiagnostics.length} încercări recente</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[10px]">
                          {geminiDiagnostics.slice(0, 6).map((d, idx) => {
                            const ok200 = d.statusCode.includes('200');
                            return (
                              <div key={`${d.keyLabel}-${d.model}-${idx}`} className="px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-white/[0.06] flex items-center justify-between gap-2">
                                <span className={ok200 ? 'text-emerald-400 truncate' : 'text-amber-300 truncate'} title={d.testedAt}>
                                  {ok200 ? '🟢' : '🟡'} {d.keyLabel} · {d.model}
                                </span>
                                <span className="text-slate-400 shrink-0">{d.statusCode}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Parallel Council Prompt & Multi-AI Media Generator Sandbox (Text, Poze, Audio, Video) */}
                  <div className="pt-6 border-t border-white/[0.07] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold text-white">
                          🤖 Studio Multi-AI Global — Text, Poze, Audio &amp; Video
                        </h3>
                        <p className="text-xs text-slate-400">
                          Orice text, poză, audio sau video este orchestrat exclusiv de motoarele AI configurate și funcționale din acest server.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCouncilSelectedProvider('swarm')}
                        className={`h-8 px-3 rounded-lg text-xs font-mono cursor-pointer border ${
                          councilSelectedProvider === 'swarm'
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                            : 'bg-[#05070B] text-slate-300 border-white/[0.1]'
                        }`}
                      >
                        🌐 Mod Toți AI (Swarm)
                      </button>
                    </div>

                    {/* Media Generation Mode Selector */}
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { id: 'text', label: '📝 Text & Analiză (Toți AI)' },
                          { id: 'image', label: '🖼️ Generează Poze (Toți AI)' },
                          { id: 'audio', label: '🎙️ Generează Audio (Toți AI)' },
                          { id: 'video', label: '🎬 Generează Video MP4 (Toți AI)' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCouncilMediaType(tab.id)}
                          className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            councilMediaType === tab.id
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : 'bg-[#05070B] text-slate-300 border-white/[0.1] hover:border-white/[0.25]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <form onSubmit={handleRunWorldCouncil} className="space-y-2.5">
                      <textarea
                        value={councilPrompt}
                        onChange={(e) => setCouncilPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            handleRunWorldCouncil();
                          }
                        }}
                        rows={4}
                        placeholder="Scrie fără limite cerința ta pentru text, poze, audio sau video (Ctrl+Enter pentru execuție rapidă)..."
                        className="w-full min-h-[96px] p-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 resize-y leading-relaxed"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-500">
                          ∞ Fără limită de caractere · {councilPrompt.length} caractere · {councilPrompt.trim() ? councilPrompt.trim().split(/\s+/).length : 0} cuvinte
                        </span>
                        <button
                          type="submit"
                          disabled={councilRunning || !councilPrompt.trim()}
                          className="h-10 px-5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer shrink-0"
                        >
                          {councilRunning ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          <span>
                            {councilRunning
                              ? 'Toți AI generează...'
                              : councilMediaType === 'image'
                              ? '🖼️ Generează Poze cu Toți AI'
                              : councilMediaType === 'audio'
                              ? '🎙️ Generează Audio cu Toți AI'
                              : councilMediaType === 'video'
                              ? '🎬 Generează Video cu Toți AI'
                              : '🚀 Execută cu Toți AI'}
                          </span>
                        </button>
                      </div>
                    </form>

                    {councilResult && (
                      <div className="space-y-4 pt-2 animate-fadeIn">
                        <div className="p-4 bg-[#05070B] rounded-xl border border-emerald-500/35 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-emerald-400 tabular-nums">
                            <span>✅ {councilResult.modelUsed}</span>
                            <span>{councilResult.durationMs}ms · {councilResult.enginesUsed.join(' + ')}</span>
                          </div>

                          {councilResult.text && (
                            <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-wrap">{councilResult.text}</p>
                          )}

                          {/* Generated Multi-AI Images Grid */}
                          {councilResult.images && councilResult.images.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                              {councilResult.images.map((img) => (
                                <div key={img.slot} className="bg-[#0B0E14] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col">
                                  <img
                                    src={img.url}
                                    alt={img.label}
                                    referrerPolicy="no-referrer"
                                    className="w-full aspect-square object-cover bg-[#05070B]"
                                  />
                                  <div className="p-2.5 space-y-1.5 flex-1 flex flex-col justify-between">
                                    <div className="text-[11px] font-mono text-emerald-300">{img.label}</div>
                                    <p className="text-[10px] text-slate-400 line-clamp-2">{img.prompt}</p>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCurrentAvatarUrl(img.url);
                                        setActiveTab('avatar');
                                        setActionNotice({ type: 'success', text: 'Poza generată a fost încărcată în Studio Avatar WhatsApp!' });
                                      }}
                                      className="w-full h-7 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                                    >
                                      📲 Folosește ca Poză WhatsApp
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Generated Multi-AI Audio Player */}
                          {councilResult.type === 'audio' && councilResult.base64 && (
                            <div className="p-3 bg-[#0B0E14] rounded-xl border border-white/[0.08] space-y-2">
                              <div className="text-[11px] font-mono text-amber-300">
                                🎙️ Audio generat ({councilResult.seconds || 0}s · {councilResult.mimetype})
                              </div>
                              <audio
                                controls
                                className="w-full"
                                src={`data:${councilResult.mimetype || 'audio/ogg'};base64,${councilResult.base64}`}
                              />
                            </div>
                          )}

                          {/* Generated Multi-AI Video Player */}
                          {councilResult.type === 'video' && councilResult.base64 && (
                            <div className="p-3 bg-[#0B0E14] rounded-xl border border-white/[0.08] space-y-2">
                              <div className="text-[11px] font-mono text-amber-300">
                                🎬 Video MP4 regizat de Toți AI ({councilResult.seconds || 0}s · H.264/AAC)
                              </div>
                              <video
                                controls
                                playsInline
                                className="w-full max-w-xl rounded-xl border border-white/[0.1] bg-black"
                                src={`data:${councilResult.mimetype || 'video/mp4'};base64,${councilResult.base64}`}
                              />
                              {councilResult.scenePrompts && councilResult.scenePrompts.length > 0 && (
                                <div className="text-[10px] font-mono text-slate-400 pt-1">
                                  Scene AI: {councilResult.scenePrompts.join(' · ')}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {councilResult.opinions && councilResult.opinions.length > 1 && (
                          <div className="divide-y divide-white/[0.06] border-y border-white/[0.07]">
                            {councilResult.opinions.map((op, idx) => (
                              <div key={idx} className="py-3 space-y-1 text-xs">
                                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                                  <span className="text-amber-300 font-semibold">
                                    {op.providerName} · {op.role}
                                  </span>
                                  <span className="text-slate-500">{op.durationMs}ms</span>
                                </div>
                                <p className="text-slate-300 leading-relaxed">{op.text}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Autonomous Evolution History */}
                  <div className="pt-6 border-t border-white/[0.07] space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">Istoric Auto-Actualizări &amp; Optimizări AI (Cloud SQL)</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {lastEvolutionAt
                          ? `Ultima sincronizare: ${new Date(lastEvolutionAt).toLocaleString('ro-RO')}`
                          : 'Pregătit pentru prima rulare'}
                      </span>
                    </div>

                    {evolutionHistory.length > 0 ? (
                      <div className="divide-y divide-white/[0.06] border-y border-white/[0.07]">
                        {evolutionHistory.slice(0, 5).map((evo) => (
                          <div key={evo.id} className="py-3.5 space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span className="text-emerald-400 font-semibold">
                                {evo.trigger === 'auto' ? 'Auto-Sync' : 'Optimizare Manuală'} · {evo.enginesParticipated.join(', ')}
                              </span>
                              <span className="text-slate-500">{new Date(evo.createdAt).toLocaleString('ro-RO')}</span>
                            </div>
                            <p className="text-slate-200 leading-relaxed">{evo.summary}</p>
                            {evo.appliedOptimizations.length > 0 && (
                              <div className="text-[11px] text-slate-400 font-mono">
                                {evo.appliedOptimizations.join(' · ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400 border-y border-white/[0.07]">
                        Apasă <strong className="text-white">&ldquo;Actualizează Aplicația cu Toți AI&rdquo;</strong> pentru a rula primul audit complet multi-AI și a salva raportul în Cloud SQL.
                      </div>
                    )}
                  </div>

                  {/* Daily All-Pages Web AI Report & Live Global Catalog Discovered Online */}
                  {dailySync && (
                    <div className="pt-6 border-t border-white/[0.07] space-y-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-base font-semibold text-white">
                            Matrice Actualizare Zilnică — Toate cele 6 Pagini
                          </h3>
                          <p className="text-xs text-slate-400 mt-0.5">{dailySync.globalHeadline}</p>
                        </div>
                        <div className="font-mono text-[11px] text-emerald-400 tabular-nums shrink-0">
                          Ziua {dailySync.dateKey} · Următoarea sincronizare {new Date(dailySync.nextRunAt).toLocaleString('ro-RO')}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {(['connect', 'avatar', 'ai', 'scp', 'cd', 'zrok'] as AppPageId[]).map((pid) => {
                          const upd = dailySync.pageUpdates[pid];
                          if (!upd) return null;
                          return (
                            <button
                              key={pid}
                              type="button"
                              onClick={() => setActiveTab(pid)}
                              className="text-left p-4 rounded-xl bg-[#05070B] border border-white/[0.08] hover:border-emerald-500/40 transition-colors cursor-pointer space-y-1.5 flex flex-col justify-between"
                            >
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display text-xs font-semibold text-white">{upd.title}</span>
                                  <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
                                    {new Date(upd.updatedAt).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-300 leading-relaxed">{upd.summary}</p>
                              </div>
                              <div className="pt-2 border-t border-white/[0.06] font-mono text-[10px] text-amber-300 truncate">
                                Deschide pagina → {upd.actionLabel}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-3">
                        {(dailySync.partial || (dailySync.failedSources && dailySync.failedSources.length > 0)) && (
                          <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/40 text-xs text-amber-200 space-y-1">
                            <div className="font-semibold">
                              Scanare parțială{dailySync.failedSources && dailySync.failedSources.length > 0 ? ` — surse indisponibile: ${dailySync.failedSources.join(', ')}` : ''}
                            </div>
                            {dailySync.liveSummaryText && (
                              <div className="text-[11px] text-amber-100/85">{dailySync.liveSummaryText}</div>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white tabular-nums">
                            {dailySync.partial
                              ? `Catalog Global (Scanare parțială: ${dailySync.totalKnownModelsOnline} modele · ${dailySync.familiesCount} organizații)`
                              : `Catalog Global Modele Găsite Live pe Net (${dailySync.totalKnownModelsOnline} modele · ${dailySync.familiesCount} organizații)`}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            Motoare folosite: {dailySync.enginesUsed.join(' + ')}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          {dailySync.featuredGlobalModels.slice(0, 12).map((m) => (
                            <div
                              key={m.id}
                              className="p-3 rounded-xl bg-[#05070B] border border-white/[0.07] space-y-1"
                            >
                              <div className="text-xs font-semibold text-white truncate">{m.name}</div>
                              <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                                <span className="text-emerald-400 truncate">{m.org}</span>
                                {m.contextLength && <span>{Math.round(m.contextLength / 1000)}k ctx</span>}
                              </div>
                            </div>
                          ))}
                        </div>

                        {dailySync.webSources.length > 0 && (
                          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono text-slate-400">
                            <span className="text-slate-500">Surse Web Live:</span>
                            {dailySync.webSources.map((src, idx) => (
                              <a
                                key={`${src.uri}_${idx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 underline"
                              >
                                <span>{src.title}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* SUB-VIEW 2: INSTANT VIP CONTACTS MANAGER (NO @Alexandru REQUIRED) */}
              {aiSubTab === 'vip' && (
                <section className="bg-[#0B0E14] rounded-2xl p-6 sm:p-8 border border-white/[0.08] space-y-6 animate-fadeIn">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-white/[0.07]">
                    <div className="flex items-start sm:items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                        <Crown className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-display text-lg font-semibold text-white flex flex-wrap items-center gap-2">
                          <span>Contacte VIP ({vipContacts.length})</span>
                          <span className="font-mono text-xs text-emerald-400">· Auto-Reply Fără @Alexandru</span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Introdu orice număr de telefon mai jos: persoanele VIP primesc răspuns automat instant fără să scrie @Alexandru.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Always-visible 1-Step Add VIP Form */}
                  <form onSubmit={handleAddVipManual} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5 space-y-1.5">
                      <label className="text-[11px] font-mono text-slate-400 block">Număr Telefon WhatsApp</label>
                      <input
                        type="text"
                        value={newVipPhone}
                        onChange={(e) => setNewVipPhone(e.target.value)}
                        placeholder="ex: 0712345678 sau +40712345678"
                        className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
                      />
                    </div>
                    <div className="md:col-span-4 space-y-1.5">
                      <label className="text-[11px] font-mono text-slate-400 block">Nume Contact</label>
                      <input
                        type="text"
                        value={newVipName}
                        onChange={(e) => setNewVipName(e.target.value)}
                        placeholder="ex: Mama, Șefu, Client Prioritar"
                        className="w-full h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="submit"
                        disabled={vipActionLoading || (!newVipPhone.trim() && !newVipName.trim())}
                        className="w-full h-10 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Adaugă în VIP</span>
                      </button>
                    </div>
                  </form>

                  {/* Clean VIP Directory List */}
                  <div className="pt-4 border-t border-white/[0.07]">
                    {vipContacts.length > 0 ? (
                      <div className="divide-y divide-white/[0.06]">
                        {vipContacts.map((vip, idx) => (
                          <div key={vip.jid || idx} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                                <Crown className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-white truncate">{vip.name}</div>
                                <div className="font-mono text-xs text-slate-400 tabular-nums">
                                  {vip.phone ? `+${vip.phone}` : vip.jid} · Auto-Reply fără @Alexandru
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {vip.phone && (
                                <div className="flex items-center gap-1 bg-[#05070B] px-2.5 py-1 rounded-lg border border-white/[0.08] text-[11px] font-mono">
                                  <span>🌙</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={23}
                                    placeholder={String(aiSettings.quietFromHour ?? 22)}
                                    defaultValue={vip.quietFromHour ?? ''}
                                    onBlur={(e) => {
                                      const val = e.target.value ? Number(e.target.value) : undefined;
                                      if (val !== vip.quietFromHour) {
                                        handleUpdateVipQuietHours(vip.phone!, val, vip.quietUntilHour);
                                      }
                                    }}
                                    className="w-9 bg-[#0B0E14] border border-white/[0.1] rounded text-center text-amber-300"
                                    title="Oră început liniște VIP"
                                  />
                                  <span>-</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={23}
                                    placeholder={String(aiSettings.quietUntilHour ?? 7)}
                                    defaultValue={vip.quietUntilHour ?? ''}
                                    onBlur={(e) => {
                                      const val = e.target.value ? Number(e.target.value) : undefined;
                                      if (val !== vip.quietUntilHour) {
                                        handleUpdateVipQuietHours(vip.phone!, vip.quietFromHour, val);
                                      }
                                    }}
                                    className="w-9 bg-[#0B0E14] border border-white/[0.1] rounded text-center text-amber-300"
                                    title="Oră sfârșit liniște VIP"
                                  />
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteVip(vip.jid || vip.name, vip.name)}
                                disabled={vipActionLoading}
                                className="h-8 px-3 rounded-lg bg-[#05070B] hover:bg-red-950/50 border border-white/[0.08] hover:border-red-500/40 text-xs text-slate-300 hover:text-red-300 flex items-center gap-1.5 cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Elimină</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-10 text-center text-slate-400 text-xs space-y-2">
                        <Crown className="w-7 h-7 text-amber-400 mx-auto opacity-80" />
                        <p className="font-semibold text-white">Niciun contact VIP salvat încă</p>
                        <p className="text-[11px] text-slate-500">
                          Adaugă un număr de telefon mai sus sau apasă „Marchează VIP” lângă orice mesaj din Jurnal.
                        </p>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* SUB-VIEW 3: SEARCHABLE MESSAGE JOURNAL */}
              {aiSubTab === 'journal' && (
                <section className="bg-[#0B0E14] rounded-2xl p-6 sm:p-8 border border-white/[0.08] space-y-5 animate-fadeIn">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2.5 font-display text-lg font-semibold text-white">
                      <Database className="w-5 h-5 text-emerald-400" />
                      <span className="tabular-nums">Jurnal Cloud SQL ({persistentMessages.length})</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative flex-1 sm:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={msgSearchQuery}
                          onChange={(e) => setMsgSearchQuery(e.target.value)}
                          placeholder="Caută după nume, număr sau text..."
                          className="w-full h-9 pl-8 pr-3 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
                        />
                      </div>

                      <div className="flex items-center bg-[#05070B] p-1 rounded-xl border border-white/[0.08] gap-1">
                        <button
                          onClick={() => setVipFilterOnly(false)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                            !vipFilterOnly ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Toate ({persistentMessages.length})
                        </button>
                        <button
                          onClick={() => setVipFilterOnly(true)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                            vipFilterOnly ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-amber-300'
                          }`}
                        >
                          <Crown className="w-3.5 h-3.5 text-amber-400" />
                          <span>Doar VIP ({persistentMessages.filter((m) => isVipContact(m.sender, m.senderName)).length})</span>
                        </button>
                      </div>

                      <button
                        onClick={() => {
                          fetchPersistentMessages();
                          fetchVipContacts();
                        }}
                        className="w-9 h-9 bg-[#05070B] border border-white/[0.08] rounded-xl text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                        title="Actualizează mesaje"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {displayedMessages.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs space-y-2">
                      <Bot className="w-7 h-7 text-emerald-400 mx-auto" />
                      <p className="font-semibold text-white">Niciun mesaj găsit</p>
                      <p className="text-[11px] text-slate-500">
                        Mesajele cu @Alexandru și mesajele automate de la numerele VIP apar automat aici.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] max-h-[560px] overflow-y-auto pr-1 custom-scrollbar">
                      {displayedMessages.map((msg) => {
                        const isAi = msg.sender === 'ai';
                        const isVip = !isAi && isVipContact(msg.sender, msg.senderName);
                        return (
                          <div key={msg.id} className="py-3.5 px-1 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span
                                  className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                                    isVip
                                      ? 'bg-amber-500 text-slate-950'
                                      : isAi
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-white/[0.07] text-slate-300'
                                  }`}
                                >
                                  {isVip ? <Crown className="w-3.5 h-3.5" /> : isAi ? <Bot className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                                </span>
                                <span className={`font-semibold ${isVip ? 'text-amber-300' : isAi ? 'text-emerald-400' : 'text-white'}`}>
                                  {msg.senderName || msg.sender}
                                </span>
                                {isVip && <span className="font-mono text-[10px] text-amber-300">· VIP Auto</span>}
                                {msg.modelUsed && <span className="font-mono text-[10px] text-slate-500">· {msg.modelUsed}</span>}
                              </div>

                              <div className="flex items-center gap-2.5">
                                {!isAi && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleVip(msg.sender, msg.senderName)}
                                    disabled={vipActionLoading}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer border ${
                                      isVip
                                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                        : 'bg-[#05070B] border-white/[0.1] text-slate-300 hover:text-amber-300'
                                    }`}
                                  >
                                    <Crown className="w-3 h-3" />
                                    <span>{isVip ? 'VIP Activ' : 'Marchează VIP'}</span>
                                  </button>
                                )}
                                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {new Date(msg.createdAt).toLocaleString('ro-RO', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-200 leading-relaxed pl-8">{msg.text}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {status.logs.filter((l) => l.sender === 'system').length > 0 && (
                    <div className="pt-4 border-t border-white/[0.07] space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Evenimente Sistem Live</div>
                      <div className="divide-y divide-white/[0.05]">
                        {status.logs
                          .filter((l) => l.sender === 'system')
                          .slice(0, 5)
                          .map((log) => (
                            <div key={log.id} className="flex items-center gap-2.5 text-[11px] text-slate-400 py-1.5">
                              <span className="font-mono text-slate-500 tabular-nums">{log.time}</span>
                              <span>·</span>
                              <span className="truncate">{log.text}</span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* SMART MESSAGING HUB (Etapa 1-3: Jurnal detaliat căutabil, Aprobare 1-Tap non-VIP, Programate, Memorie, Traducere) */}
              {aiSubTab === 'journal' && (
                <SmartMessagingPanel
                  requireNonVipApproval={Boolean(aiSettings.requireNonVipApproval)}
                  onToggleRequireNonVipApproval={(next) => handleSaveAISettings({ requireNonVipApproval: next })}
                />
              )}
            </div>
          )}

          {/* ==================== TAB 4: DEDICATED S.C.P. FOUNDATION MISSION PC ==================== */}
          {activeTab === 'scp' && (
            <ScpMissionControl
              activeAiMode={aiSettings.mode}
              onActivateScpAi={() => {
                handleSaveAISettings({ mode: 'scp' });
                setActionNotice({
                  type: 'success',
                  text: 'S.C.P. Foundation AI activat pe WhatsApp și SCiPNET.',
                });
              }}
              onNotify={setActionNotice}
              dailyScpTopic={dailySync?.dailyScpTopic}
              externalAskSignal={scpExternalSignal}
            />
          )}

          {/* ==================== TAB: ALFABET MILITAR (/secret) ==================== */}
          {activeTab === 'alphabet' && (
            <MilitaryAlphabetPanel onNotify={setActionNotice} />
          )}

          {/* ==================== TAB 5: TERMINAL PC "cd" ==================== */}
          {activeTab === 'cd' && (
            <section className="bg-[#0B0E14] rounded-2xl border border-white/[0.08] overflow-hidden font-mono animate-fadeIn">
              <div className="px-6 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-emerald-400 font-semibold">
                  <Terminal className="w-4 h-4" />
                  <span className="font-display text-sm text-white">cd OS v3.8 · Autonomous Workstation</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                  <span className="text-emerald-400">● ONLINE</span>
                  <span>·</span>
                  <span>HEAP {cdStatus?.memoryUsageMb || 24}MB</span>
                  <span>·</span>
                  <span>UPTIME {cdStatus?.uptimeSeconds || 0}s</span>
                </div>
              </div>

              <div className="px-6 py-3 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleRunCdAutoHeal}
                    disabled={cdExecuting}
                    className="h-8 px-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>cd fix (Auto-Reparare)</span>
                  </button>
                  <button
                    onClick={() => handleExecuteCdCommand('cd test')}
                    disabled={cdExecuting}
                    className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    <span>cd test</span>
                  </button>
                  <button
                    onClick={() => handleExecuteCdCommand('cd status')}
                    disabled={cdExecuting}
                    className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Monitor className="w-3.5 h-3.5 text-emerald-400" />
                    <span>cd status</span>
                  </button>
                </div>
                <button
                  onClick={() => handleExecuteCdCommand('cd clear')}
                  className="h-8 px-3 bg-[#05070B] hover:bg-white/[0.05] text-slate-400 text-xs rounded-lg border border-white/[0.08] cursor-pointer"
                >
                  Curăță Consola
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3">
                <div className="lg:col-span-2 p-6 bg-[#05070B] space-y-4 border-b lg:border-b-0 lg:border-r border-white/[0.07] flex flex-col justify-between min-h-[480px]">
                  <div className="divide-y divide-white/[0.05] overflow-y-auto max-h-[440px] pr-2 custom-scrollbar text-xs">
                    {cdTerminalLogs.map((log) => (
                      <div key={log.id} className="py-3 first:pt-1 last:pb-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                          <span
                            className={
                              log.sender === 'cd'
                                ? 'text-emerald-400 font-semibold'
                                : log.sender === 'user'
                                ? 'text-amber-300 font-semibold'
                                : 'text-slate-500'
                            }
                          >
                            {log.sender === 'cd' ? 'AI AGENT cd' : log.sender === 'user' ? 'OPERATOR' : 'SYSTEM'}
                          </span>
                          <span className="tabular-nums">{log.time}</span>
                        </div>
                        <pre className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200 overflow-x-auto">{log.text}</pre>
                      </div>
                    ))}
                    {cdExecuting && (
                      <div className="py-3 text-emerald-300 text-xs flex items-center gap-2">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>AI &ldquo;cd&rdquo; procesează comanda...</span>
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleExecuteCdCommand();
                    }}
                    className="space-y-2 pt-3 border-t border-white/[0.07]"
                  >
                    <div className="relative">
                      <span className="absolute left-3.5 top-3 text-emerald-400 font-bold">$</span>
                      <textarea
                        value={cdCommand}
                        onChange={(e) => setCdCommand(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleExecuteCdCommand();
                          }
                        }}
                        rows={3}
                        placeholder="Scrie oricât de mult fără limite pentru AI 'cd' (Shift+Enter pentru rând nou)..."
                        className="w-full min-h-[68px] pl-8 pr-3 py-2.5 bg-[#0B0E14] border border-white/[0.1] rounded-xl text-xs text-emerald-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 resize-y"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono text-slate-500">
                        ∞ Scrie fără limite · {cdCommand.length} caractere
                      </span>
                      <button
                        type="submit"
                        disabled={cdExecuting || !cdCommand.trim()}
                        className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl cursor-pointer shrink-0"
                      >
                        🚀 Execută
                      </button>
                    </div>
                  </form>

                  {/* AUTONOMOUS IN-APP PROBLEM SOLVER (NO LIMITS · ALL GLOBAL AIs) */}
                  <div className="pt-5 border-t border-white/[0.08] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-white">
                          🛠️ Rezolvă Orice Problemă Singur — Scrie Fără Limite (Toți AI Global)
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Descrie problema (oricât de detaliat, fără limită de cuvinte). Aplicația verifică și repară automat serverul, WhatsApp, baza de date, pozele și tunelul folosind toți AI-ii din lume.
                        </p>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-400">∞ Fără limite</span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {[
                        'Imaginile de fundal WhatsApp arată o albină și limită gratuită — testează și repară',
                        'WhatsApp nu se conectează sau nu trimite codul',
                        'Verifică baza de date Cloud SQL și cotele AI 429',
                        'Pornește și verifică tunelul public pentru telefon',
                      ].map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => setProblemInput(sample)}
                          className="px-2.5 py-1 rounded-lg bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.08] text-slate-300 cursor-pointer text-left"
                        >
                          ⚡ {sample}
                        </button>
                      ))}
                    </div>

                    <form onSubmit={(e) => handleSolveProblem(e)} className="space-y-2.5">
                      <textarea
                        value={problemInput}
                        onChange={(e) => setProblemInput(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            handleSolveProblem();
                          }
                        }}
                        rows={5}
                        placeholder="Scrie aici problema ta completă, erorile văzute sau ce vrei să testeze și să repare aplicația singură (fără nicio limită de text, Ctrl+Enter pentru testare & reparare)..."
                        className="w-full min-h-[120px] p-3.5 bg-[#0B0E14] border border-white/[0.12] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 resize-y leading-relaxed"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-500">
                          ∞ Text nelimitat · {problemInput.length} caractere · {problemInput.trim() ? problemInput.trim().split(/\s+/).length : 0} cuvinte
                        </span>
                        <button
                          type="submit"
                          disabled={solvingProblem || !problemInput.trim()}
                          className="h-10 px-5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl cursor-pointer shrink-0"
                        >
                          {solvingProblem ? '🧪 Se testează & se repară acum...' : '🤖 Testează & Repară Singur cu Toți AI'}
                        </button>
                      </div>
                    </form>

                    {solvedProblemsHistory.length > 0 && (
                      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
                        {solvedProblemsHistory.slice(0, 5).map((item) => (
                          <div key={item.id} className="p-3.5 bg-[#0B0E14] border border-emerald-500/30 rounded-xl space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-emerald-400">
                              <span>✅ Rezolvat · Scor {item.healthScoreAfter}/100 ({item.overallStatusAfter})</span>
                              <span>{new Date(item.createdAt).toLocaleString('ro-RO')}</span>
                            </div>
                            <div className="text-[11px] text-amber-300 font-semibold whitespace-pre-wrap">
                              📝 Problemă: {item.problem}
                            </div>
                            {item.actionsExecuted.length > 0 && (
                              <div className="p-2.5 bg-[#05070B] rounded-lg border border-white/[0.06] space-y-1 text-[11px] text-emerald-300">
                                {item.actionsExecuted.map((act, idx) => (
                                  <div key={idx}>{act}</div>
                                ))}
                              </div>
                            )}
                            <div className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">{item.diagnosis}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              🤖 Motoare AI implicate ({item.enginesUsed.length}): {item.enginesUsed.join(' · ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Diagnostics */}
                <div className="p-6 space-y-6 bg-[#0B0E14]">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-3">Monitor Servicii</div>
                    <div className="divide-y divide-white/[0.06] text-xs border-y border-white/[0.07]">
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-300">WhatsApp Socket</span>
                        <span className={status.isConnected ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                          {status.isConnected
                            ? `ONLINE (${status.userPhone ? `+${status.userPhone}` : 'activ'})`
                            : (cdStatus?.whatsapp?.statusLabel || status.statusLabel || 'STANDBY')}
                          {(status.checkedAtRo || cdStatus?.checkedAtRo) ? ` · ${status.checkedAtRo || cdStatus?.checkedAtRo}` : ''}
                        </span>
                      </div>
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-300">Cloud SQL DB</span>
                        <span
                          className={
                            !cloudSqlStats && !cdStatus?.database
                              ? 'text-slate-400 font-semibold'
                              : (cloudSqlStats?.connected || cloudSqlStats?.status === 'ONLINE' || cdStatus?.database?.ok)
                              ? 'text-emerald-400 font-semibold'
                              : 'text-rose-400 font-semibold'
                          }
                        >
                          {!cloudSqlStats && !cdStatus?.database
                            ? 'NEVERIFICAT'
                            : (cloudSqlStats?.connected || cloudSqlStats?.status === 'ONLINE' || cdStatus?.database?.ok)
                            ? `ONLINE (${cdStatus?.database?.latencyMs ?? cloudSqlStats?.latencyMs ?? 0}ms · ${cdStatus?.database?.totalMessages ?? cloudSqlStats?.totalPersistedMessages ?? 0} msj)`
                            : 'OFFLINE'}
                        </span>
                      </div>
                      <div className="py-2.5 flex items-center justify-between">
                        <span className="text-slate-300">Multi-AI + S.C.P.</span>
                        <span
                          className={
                            !verificationReport
                              ? 'text-slate-400 font-semibold'
                              : verificationReport.checks.aiCouncilAndMuse.ok
                              ? 'text-emerald-400 font-semibold'
                              : 'text-rose-400 font-semibold'
                          }
                        >
                          {!verificationReport
                            ? 'NEVERIFICAT'
                            : verificationReport.checks.aiCouncilAndMuse.ok
                            ? 'ACTIV'
                            : 'EȘUAT'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Verificare Totală și Testare (Ciclu orar 1h-1h) */}
                  <div className="space-y-3 pt-1 pb-5 border-b border-white/[0.07]">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🛡️</span>
                        <div>
                          <div className="text-xs font-semibold text-white">Verificare Totală (1h - 1h)</div>
                          <div className="text-[10px] text-slate-400">Ciclu orar automat activ</div>
                        </div>
                      </div>
                      <span className={`font-mono tabular-nums text-[10px] font-semibold px-2 py-0.5 rounded ${
                        !dailySummary
                          ? 'text-slate-400 bg-white/[0.05]'
                          : dailySummary.healthScore >= 85 && dailySummary.healthStatus === 'OPTIMAL'
                          ? 'text-emerald-400 bg-emerald-500/10'
                          : dailySummary.healthScore >= 50
                          ? 'text-amber-400 bg-amber-500/10'
                          : 'text-rose-400 bg-rose-500/10'
                      }`}>
                        {dailySummary
                          ? `${dailySummary.healthScore}/100 ${dailySummary.healthStatus}${dailySummary.checkedAtRo ? ` · ${dailySummary.checkedAtRo}` : ''}`
                          : '--/100 NEVERIFICAT'}
                      </span>
                    </div>

                    {verificationReport && (
                      <div className="space-y-1.5 text-[11px] bg-[#05070B] p-2.5 rounded-lg border border-white/[0.06] font-mono">
                        <div className="flex justify-between text-slate-300">
                          <span>🗄️ Cloud SQL:</span>
                          <span className={verificationReport.checks.database.ok ? 'text-emerald-400' : 'text-rose-400'}>
                            {verificationReport.checks.database.ok
                              ? `OK (${cdStatus?.database?.latencyMs ?? cloudSqlStats?.latencyMs ?? verificationReport.checks.database.latencyMs}ms · ${cdStatus?.database?.totalMessages ?? cloudSqlStats?.totalPersistedMessages ?? verificationReport.checks.database.messageCount} msj)`
                              : 'Eroare'}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>💬 WhatsApp:</span>
                          <span className={status.isConnected || verificationReport.checks.whatsapp.status === 'connected' ? 'text-emerald-400' : 'text-amber-400'}>
                            {status.isConnected ? (status.statusLabel || 'Conectat') : (status.statusLabel || verificationReport.checks.whatsapp.status)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>🧠 Motoare AI Testate:</span>
                          <span className={verificationReport.checks.aiCouncilAndMuse.ok ? 'text-emerald-400 truncate max-w-[150px]' : 'text-rose-400 truncate max-w-[150px]'}>
                            {verificationReport.checks.aiCouncilAndMuse.testedEngines.length > 0
                              ? verificationReport.checks.aiCouncilAndMuse.testedEngines.join(', ')
                              : 'Niciunul testat OK'}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>🖼️ Temă Galerie 10:</span>
                          <span className="text-slate-200 truncate max-w-[150px]">
                            {verificationReport.checks.imageThemeEngine.activeTheme}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 pt-1 border-t border-white/[0.05]">
                          Următoarea verificare automată: <span className="text-emerald-300 tabular-nums">{new Date(verificationReport.nextRunAt).toLocaleTimeString('ro-RO')}</span>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleTriggerManualVerification}
                      disabled={verificationLoading}
                      className="w-full h-8 px-3 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-slate-200 text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <span>{verificationLoading ? '⏳' : '⚡'}</span>
                      <span>{verificationLoading ? 'Se testează sistemul...' : 'Rulează Verificarea Totală Acum'}</span>
                    </button>
                  </div>

                  {/* Keep-Alive Heartbeat Setting */}
                  <div className="space-y-2.5 pb-5 border-b border-white/[0.07]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-emerald-400">Keep-Alive 24/7 Heartbeat</div>
                        <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                          Interval: <strong className="text-white">{cdStatus?.keepAlive?.intervalSeconds || 240}s</strong> ·{' '}
                          {cdStatus?.keepAlive?.cyclesCompleted || 0} cicli
                        </div>
                      </div>
                      <button
                        onClick={async () => {
                          const nextState = !(cdStatus?.keepAlive?.enabled ?? true);
                          try {
                            const res = await authedFetch('/api/keepalive/toggle', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ enabled: nextState }),
                            });
                            const data = await res.json();
                            if (data.success) {
                              fetchCdStatus();
                              setActionNotice({ type: 'success', text: `Keep-Alive 24/7 ${nextState ? 'activat' : 'oprit'}.` });
                            }
                          } catch {
                            setActionNotice({ type: 'error', text: 'Eroare la comutarea Keep-Alive.' });
                          }
                        }}
                        className={`relative inline-flex h-5 w-10 items-center rounded-full transition-colors cursor-pointer ${
                          cdStatus?.keepAlive?.enabled ?? true ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            cdStatus?.keepAlive?.enabled ?? true ? 'translate-x-5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                    {cdStatus?.keepAlive?.dynamicAdjustmentNotice && (
                      <div className="text-[11px] text-slate-400">{cdStatus.keepAlive.dynamicAdjustmentNotice}</div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500">Jurnal Auto-Reparare</div>
                    <div className="divide-y divide-white/[0.06] max-h-44 overflow-y-auto custom-scrollbar">
                      {cdStatus?.autoHealLogs?.map((log: any) => (
                        <div key={log.id} className="py-2 text-[11px] space-y-0.5">
                          <div className="flex justify-between text-slate-500 tabular-nums">
                            <span>{log.time}</span>
                            <span className={log.status === 'SUCCESS' ? 'text-emerald-400' : 'text-amber-400'}>{log.status}</span>
                          </div>
                          <div className="text-slate-300">{log.action}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ==================== TAB 6: TUNEL ZROK & ACCES TELEFON / PC ==================== */}
          {activeTab === 'zrok' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Cross-device instant access with QR */}
              <section className="bg-[#0B0E14] rounded-2xl border border-white/[0.08] p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="space-y-3 flex-1 min-w-0 w-full">
                  <div className="flex items-center gap-2.5">
                    <Smartphone className="w-5 h-5 text-emerald-400" />
                    <h3 className="font-display text-lg font-semibold text-white">Acces Telefon &amp; PC (Cross-Device)</h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    Scanează codul QR din dreapta cu camera telefonului sau copiază linkul pentru administrare simultană de pe mobil și PC.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      readOnly
                      value={
                        mobileAdminToken
                          ? `${zrokStatus?.publicUrl || (typeof window !== 'undefined' ? window.location.href : '')}#adm=${mobileAdminToken}`
                          : (zrokStatus?.publicUrl || (typeof window !== 'undefined' ? window.location.href : ''))
                      }
                      className="flex-1 h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs font-mono text-emerald-300 select-all"
                    />
                    <button
                      onClick={() => {
                        const base = zrokStatus?.publicUrl || (typeof window !== 'undefined' ? window.location.href : '');
                        const target = mobileAdminToken ? `${base}#adm=${mobileAdminToken}` : base;
                        navigator.clipboard.writeText(target);
                        setActionNotice({ type: 'success', text: 'Link mobil cu autologin copiat.' });
                      }}
                      className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiază Link Mobil</span>
                    </button>
                  </div>

                  <div className="p-3.5 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-slate-300 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <span>🔐</span>
                        <span>Autorizare Google Login pentru Tunel (Firebase Auth)</span>
                      </span>
                      <a
                        href="https://console.firebase.google.com/project/adroit-timer-dz37z/authentication/settings"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-emerald-400 hover:underline flex items-center gap-1"
                      >
                        <span>Firebase Console</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Pentru a permite autentificarea Google pe mobil/tunel fără erori de domeniu neautorizat, adaugă în Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains domeniile:
                    </p>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {['shares.zrok.io', 'trycloudflare.com'].map((dom) => (
                        <button
                          key={dom}
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(dom);
                            setActionNotice({ type: 'success', text: `Domeniul ${dom} a fost copiat în clipboard.` });
                          }}
                          className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.1] hover:border-emerald-500/50 text-[11px] font-mono text-emerald-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{dom}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {zrokQrDataUrl && (
                  <div className="bg-white p-2.5 rounded-2xl border border-white/20 shrink-0">
                    <img src={zrokQrDataUrl} alt="QR Acces Mobil" className="w-32 h-32 object-contain" />
                  </div>
                )}
              </section>

              {/* Zrok Tunnel Controls */}
              <section className="bg-[#0B0E14] rounded-2xl border border-white/[0.08] p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
                  <div className="flex items-center gap-3">
                    <Globe className="w-5 h-5 text-emerald-400" />
                    <div>
                      <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
                        <span>Tunel Public Zrok / Cloudflare</span>
                        <span className="font-mono text-xs text-slate-400">{zrokStatus?.version || 'v2.0.9'}</span>
                      </h2>
                      <p className="text-xs text-slate-400">Expune interfața și API-ul printr-o adresă HTTPS publică.</p>
                    </div>
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold ${
                      zrokStatus?.isRunning
                        ? 'text-emerald-400'
                        : zrokStatus?.tunnelState === 'eroare' || zrokStatus?.error
                        ? 'text-red-400'
                        : zrokStatus?.stoppedByOwner || zrokStatus?.tunnelState === 'oprit_de_proprietar'
                        ? 'text-amber-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {zrokStatus?.isRunning && zrokStatus?.publicUrl
                      ? zrokStatus.tunnelProvider === 'cloudflare'
                        ? '● ACTIV (CLOUDFLARE)'
                        : '● ACTIV (ZROK)'
                      : zrokStatus?.stoppedByOwner || zrokStatus?.tunnelState === 'oprit_de_proprietar'
                      ? zrokStatus?.stoppedAtRo
                        ? `Oprit de proprietar (${zrokStatus.stoppedAtRo})`
                        : 'Oprit de proprietar'
                      : zrokStatus?.error || zrokStatus?.tunnelState === 'eroare'
                      ? zrokStatus?.statusLabel || 'Eroare tunel'
                      : zrokStatus?.statusLabel || 'Oprit'}
                  </span>
                </div>

                {(zrokStatus?.zrokUrl || zrokStatus?.cloudflareUrl || zrokStatus?.publicUrl) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {zrokStatus?.zrokUrl && (
                      <div className="p-4 bg-[#05070B] border border-emerald-500/35 rounded-xl flex flex-col justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-emerald-400 uppercase flex items-center gap-1.5">
                            <span>🌐</span>
                            <span>Tunel Zrok Public</span>
                            {zrokStatus.tunnelProvider === 'zrok' && zrokStatus.isRunning && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">Activ acum</span>
                            )}
                          </div>
                          <div className="font-mono text-sm font-semibold text-white truncate mt-1">{zrokStatus.zrokUrl}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyZrokUrl(zrokStatus.zrokUrl!)}
                            className="h-8 px-3 bg-white/[0.06] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiază</span>
                          </button>
                          <a
                            href={zrokStatus.zrokUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-3 bg-emerald-500 text-slate-950 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Deschide</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {(zrokStatus?.cloudflareUrl || (zrokStatus?.tunnelProvider === 'cloudflare' && zrokStatus?.publicUrl)) && (
                      <div className="p-4 bg-[#05070B] border border-sky-500/35 rounded-xl flex flex-col justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-sky-400 uppercase flex items-center gap-1.5">
                            <span>☁️</span>
                            <span>Tunel Cloudflare Quick</span>
                            {zrokStatus.tunnelProvider === 'cloudflare' && zrokStatus.isRunning && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px]">Activ acum</span>
                            )}
                          </div>
                          <div className="font-mono text-sm font-semibold text-white truncate mt-1">
                            {zrokStatus.cloudflareUrl || zrokStatus.publicUrl}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyZrokUrl(zrokStatus.cloudflareUrl || zrokStatus.publicUrl!)}
                            className="h-8 px-3 bg-white/[0.06] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiază</span>
                          </button>
                          <a
                            href={zrokStatus.cloudflareUrl || zrokStatus.publicUrl!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-3 bg-sky-500 text-slate-950 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Deschide</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <span>🔐</span>
                        <span>1. Secrete &amp; Tunel Gestionate Automat</span>
                      </span>
                      <span className="font-mono text-emerald-400">
                        {zrokStatus?.hasToken ? 'Token .env Activ' : 'Cloudflare Auto-Ready'}
                      </span>
                    </div>
                    <div className="p-3.5 bg-[#05070B] border border-white/[0.08] rounded-xl text-xs text-slate-300 space-y-1.5">
                      <div>
                        ✅ Aplicația folosește direct configurația din server fără să îți mai ceară chei sau tokenuri manuale.
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Dacă <code className="text-emerald-300">ZROK_TOKEN</code> este prezent în mediu, pornește Zrok; altfel pornește automat tunelul Cloudflare Quick fără autentificare manuală.
                      </div>
                    </div>
                    {zrokStatus?.isEnabled && (
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-emerald-400">Mediu zrok2 activat automat</span>
                        <button onClick={handleDisableZrok} disabled={zrokActionLoading} className="text-red-400 hover:underline cursor-pointer">
                          Resetează
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 lg:pl-8 lg:border-l lg:border-white/[0.07]">
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-amber-400" />
                      <span>2. Control Tunel Public</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={zrokCustomNameInput}
                        onChange={(e) => setZrokCustomNameInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                        placeholder="Subdomeniu (opțional)"
                        className="h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white"
                      />
                      <input
                        type="text"
                        value={zrokBasicAuthInput}
                        onChange={(e) => setZrokBasicAuthInput(e.target.value)}
                        placeholder="user:parola (Basic Auth opțional)"
                        className={`h-10 px-3.5 bg-[#05070B] border rounded-xl text-xs text-white ${
                          zrokBasicAuthInput.trim().length > 0 &&
                          (!zrokBasicAuthInput.includes(':') ||
                            zrokBasicAuthInput.trim().startsWith(':') ||
                            zrokBasicAuthInput.trim().endsWith(':'))
                            ? 'border-amber-500/60 focus:border-amber-400'
                            : 'border-white/[0.1]'
                        }`}
                      />
                    </div>
                    {zrokBasicAuthInput.trim().length > 0 &&
                      (!zrokBasicAuthInput.includes(':') ||
                        zrokBasicAuthInput.trim().startsWith(':') ||
                        zrokBasicAuthInput.trim().endsWith(':')) && (
                        <div className="text-[11px] text-amber-300 font-medium flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-lg">
                          <span>⚠️</span>
                          <span>Format necesar: <strong>utilizator:parolă</strong> (exemplu: <code>admin:Secret123</code>). Fără două puncte, Basic Auth nu se va activa.</span>
                        </div>
                    )}
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={zrokAutoStartInput}
                        onChange={async (e) => {
                          const checked = e.target.checked;
                          setZrokAutoStartInput(checked);
                          try {
                            await authedFetch('/api/zrok/preferences', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ autoStart: checked }),
                            });
                          } catch {}
                        }}
                        className="accent-emerald-500"
                      />
                      <span>Pornește automat la restart</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={handleStartZrok}
                        disabled={zrokActionLoading}
                        className="flex-1 h-10 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        {zrokStatus?.isRunning ? 'Repornește Tunel' : 'Pornește Tunel'}
                      </button>
                      {zrokStatus?.isRunning && (
                        <button
                          onClick={handleStopZrok}
                          disabled={zrokActionLoading}
                          className="h-10 px-3.5 bg-red-500/80 hover:bg-red-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3 h-3" />
                          <span>Oprește</span>
                        </button>
                      )}
                      <button
                        onClick={handleTestZrok}
                        disabled={zrokTestLoading}
                        className="h-10 px-3.5 bg-[#05070B] hover:bg-white/[0.06] border border-white/[0.1] text-emerald-300 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        {zrokTestLoading ? 'Testez...' : 'Diagnostic'}
                      </button>
                    </div>
                  </div>
                </div>

                {zrokTestReport && (
                  <div className="pt-5 border-t border-white/[0.07] space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">Raport Diagnostic Zrok</span>
                      <span className="font-mono text-emerald-400">{zrokTestReport.overallStatus}</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {zrokTestReport.checks.map((chk) => (
                        <div key={chk.id} className="p-3 bg-[#05070B] rounded-xl border border-white/[0.07] text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">{chk.name}</span>
                            <span className={`font-mono text-[11px] tabular-nums ${chk.status === 'PASS' ? 'text-emerald-400' : 'text-amber-400'}`}>
                              {chk.status} ({chk.durationMs}ms)
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{chk.details}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {zrokStatus?.fallbackNotice && (
                  <div className="p-3 bg-amber-950/40 border border-amber-500/30 rounded-xl text-xs text-amber-200">{zrokStatus.fallbackNotice}</div>
                )}
                {zrokStatus?.error && (
                  <div className="p-3 bg-red-950/40 border border-red-500/30 rounded-xl text-xs text-red-200 space-y-1">
                    <div>{zrokStatus.error}</div>
                    {(zrokStatus.errorAtRo || zrokStatus.errorAt) && (
                      <div className="text-[11px] text-red-300/80">
                        Ora erorii: {zrokStatus.errorAtRo || new Date(zrokStatus.errorAt!).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}
                      </div>
                    )}
                    {zrokStatus.authPaused && (
                      <div className="text-[11px] text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1.5">
                        <span>Repornirea automată este oprită după 401 până la introducerea unui token nou sau resetare.</span>
                        <button
                          type="button"
                          onClick={async () => {
                            setZrokActionLoading(true);
                            try {
                              const res = await authedFetch('/api/zrok/reset-error', { method: 'POST' });
                              const data = await res.json();
                              if (res.ok) {
                                setZrokStatus((data.status || data) as ZrokStatus);
                                setActionNotice({ type: 'success', text: 'Eroarea și pauza 401 au fost resetate. Poți porni tunelul sau Cloudflare.' });
                              } else {
                                setActionNotice({ type: 'error', text: data?.error || 'Eroare la resetarea erorii.' });
                              }
                            } catch (e: any) {
                              setActionNotice({ type: 'error', text: e?.message || 'Eroare de rețea la resetarea erorii.' });
                            } finally {
                              setZrokActionLoading(false);
                            }
                          }}
                          disabled={zrokActionLoading}
                          className="h-7 px-3 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 rounded-lg font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          Resetează Pauza 401
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-5 border-t border-white/[0.07] space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                    <button
                      type="button"
                      onClick={() => setZrokLogsOpen((v) => !v)}
                      className="text-slate-300 hover:text-white flex items-center gap-2 cursor-pointer"
                    >
                      <span>{zrokLogsOpen ? 'Ascunde Jurnal Tehnic zrok2' : 'Vezi Jurnal Tehnic Live zrok2'}</span>
                    </button>
                    {zrokLogsOpen && (
                      <button onClick={fetchZrokStatus} className="hover:text-white cursor-pointer flex items-center gap-1">
                        <RefreshCw className="w-3 h-3" />
                        <span>Refresh</span>
                      </button>
                    )}
                  </div>
                  {zrokLogsOpen && (
                    <div className="bg-[#05070B] rounded-xl border border-white/[0.07] p-3.5 font-mono text-[11px] text-slate-300 max-h-44 overflow-y-auto space-y-1 custom-scrollbar animate-fadeIn">
                      {zrokStatus?.logs && zrokStatus.logs.length > 0 ? (
                        zrokStatus.logs.map((line, idx) => (
                          <div key={idx} className="break-all leading-relaxed">
                            {line}
                          </div>
                        ))
                      ) : (
                        <div className="text-slate-500">Niciun eveniment înregistrat încă.</div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 7: ECHIPĂ AI AUTONOMĂ & REMY ==================== */}
          {activeTab === 'autonomous' && (
            <div className="space-y-6 animate-fadeIn">
              <AutonomousTeamDashboard />
            </div>
          )}

          {/* ==================== TAB 8: BOT TELEGRAM & JURNAL SEPARAT ==================== */}
          {activeTab === 'telegram' && (
            <div className="space-y-6 animate-fadeIn">
              <TelegramPanel />
            </div>
          )}

          {/* ==================== TAB 9: APROBĂRI CONTURI (DOAR PROPRIETAR) ==================== */}
          {activeTab === 'approvals' && (
            <div className="space-y-6 animate-fadeIn">
              <AccountApprovalsPanel />
            </div>
          )}

          {/* ==================== TAB KALI: LABORATOR DE APĂRARE (DOAR PROPRIETAR) ==================== */}
          {activeTab === 'kali' && (
            <div className="space-y-6 animate-fadeIn">
              <KaliDefenseLabPage />
            </div>
          )}

          {/* ==================== TAB PC: BIROU VIRTUAL (DOAR PROPRIETAR) ==================== */}
          {activeTab === 'pc' && (
            <div className="space-y-6 animate-fadeIn">
              <OwnerDesktopPage />
            </div>
          )}

          {/* ==================== TAB 10: GOOGLE TASKS WORKSPACE ==================== */}
          {activeTab === 'tasks' && (
            <div className="space-y-6 animate-fadeIn">
              <GoogleTasksPanel />
            </div>
          )}

          {/* ==================== TAB 11: CALENDAR PAGE ==================== */}
          {activeTab === 'calendar' && (
            <div className="space-y-6 animate-fadeIn">
              <CalendarPage />
            </div>
          )}
        </main>
      </div>

      {/* ==================== MOBILE BOTTOM ERGONOMIC TAB BAR ==================== */}
      <nav
        aria-label="Navigație Mobil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#05070B]/95 backdrop-blur-md border-t border-white/[0.08] flex items-center overflow-x-auto px-1.5 gap-1 scrollbar-none"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const isScp = item.id === 'scp';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] min-w-[54px] shrink-0 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                isActive ? (isScp ? 'text-amber-400' : 'text-emerald-400') : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {item.emoji ? (
                <span className="text-sm leading-none">{item.emoji}</span>
              ) : (
                Icon && <Icon className="w-4 h-4" />
              )}
              <span className="text-[10px] font-medium tracking-tight truncate max-w-[46px]">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
