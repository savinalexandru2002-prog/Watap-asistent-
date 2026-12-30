import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { getSetting, setSetting } from '../db/settings.ts';
import { redactJournalText } from './secretRedactor.ts';

const KALI_JOURNAL_DB_KEY = 'kali_defense_journal_v1';
const MAX_JOURNAL_ENTRIES = 40;
const MAX_PORTS_PER_SCAN = 16;
const PORT_SCAN_TIMEOUT_MS = 450;

export type DefenseFindingStatus = 'gasit' | 'negasit';

export interface KaliJournalEntry {
  id: string;
  atIso: string;
  atRo: string;
  kind: 'port_scan' | 'password_audit' | 'app_audit' | 'journal_clear';
  scope: string;
  result: DefenseFindingStatus;
  summary: string;
}

export interface PortScanItem {
  port: number;
  service: string;
  state: 'deschis' | 'inchis' | 'filtrat';
  risk: 'scazut' | 'mediu' | 'ridicat';
  advice: string;
}

export interface AppAuditFinding {
  id: string;
  title: string;
  status: DefenseFindingStatus;
  severity: 'ok' | 'mediu' | 'ridicat';
  detail: string;
  remediation: string;
}

export interface KaliDefenseLesson {
  id: string;
  title: string;
  level: 'Incepator' | 'Mediu';
  summary: string;
  steps: string[];
}

const PORT_SERVICE_MAP: Record<number, { service: string; risk: 'scazut' | 'mediu' | 'ridicat'; advice: string }> = {
  21: { service: 'FTP', risk: 'ridicat', advice: 'Protocol necriptat. Închide portul sau folosește SFTP (22).' },
  22: { service: 'SSH', risk: 'mediu', advice: 'Folosește autentificare pe bază de cheie și dezactivează parola pentru root.' },
  23: { service: 'Telnet', risk: 'ridicat', advice: 'Foarte nesigur (text simplu). Dezactivează imediat serviciul Telnet.' },
  25: { service: 'SMTP', risk: 'mediu', advice: 'Permite accesul doar dacă rulezi intenționat un server de mail.' },
  53: { service: 'DNS', risk: 'scazut', advice: 'Normal pe routerul local; evită expunerea spre internet.' },
  80: { service: 'HTTP', risk: 'mediu', advice: 'Redirecționează traficul spre HTTPS (443) pe serviciile expuse.' },
  139: { service: 'NetBIOS', risk: 'ridicat', advice: 'Menține partajarea Windows doar în rețeaua locală privată.' },
  443: { service: 'HTTPS', risk: 'scazut', advice: 'Trafic criptat. Păstrează certificatul TLS actualizat.' },
  445: { service: 'SMB', risk: 'ridicat', advice: 'Blochează portul 445 în router/firewall spre exterior.' },
  3000: { service: 'Web Dev / Alexia', risk: 'scazut', advice: 'Aplicația locală Alexia. Expune extern doar cu Basic Auth activ.' },
  3306: { service: 'MySQL', risk: 'ridicat', advice: 'Bazele de date nu trebuie deschise pe toată rețeaua; leagă la 127.0.0.1.' },
  3389: { service: 'RDP', risk: 'ridicat', advice: 'Nu expune Desktop la distanță direct pe internet; folosește VPN.' },
  5432: { service: 'PostgreSQL', risk: 'ridicat', advice: 'Restricționează la localhost sau conexiuni criptate autorizate.' },
  6379: { service: 'Redis', risk: 'ridicat', advice: 'Setează parolă și leagă serviciul exclusiv pe 127.0.0.1.' },
  8080: { service: 'HTTP Alt', risk: 'mediu', advice: 'Verifică ce serviciu ascultă și dacă cere autentificare.' },
  8443: { service: 'HTTPS Alt', risk: 'scazut', advice: 'Verifică validitatea certificatului și autentificarea.' },
};

export const KALI_PORT_PRESETS: Array<{ id: string; label: string; description: string; ports: number[] }> = [
  {
    id: 'local_web',
    label: 'Servicii web locale',
    description: 'Verifică porturile uzuale ale aplicației și serverelor HTTP/HTTPS locale.',
    ports: [80, 443, 3000, 8080, 8443],
  },
  {
    id: 'databases',
    label: 'Baze de date',
    description: 'Verifică dacă bazele de date sunt expuse accidental pe rețeaua ta.',
    ports: [3306, 5432, 6379],
  },
  {
    id: 'remote_admin',
    label: 'Acces la distanță',
    description: 'Verifică porturile riscante pentru administrare sau partajare fișiere.',
    ports: [21, 22, 23, 139, 445, 3389],
  },
];

export const KALI_DEFENSE_LESSONS: KaliDefenseLesson[] = [
  {
    id: 'scope-law',
    title: 'Regula de aur: doar pe ce îți aparține',
    level: 'Incepator',
    summary: 'Testele de apărare se fac exclusiv pe dispozitivele, conturile și aplicația ta — sau cu permisiune scrisă clară.',
    steps: [
      'Scanează doar adrese locale (127.0.0.1, localhost) sau din rețeaua ta de acasă (192.168.x.x, 10.x.x.x).',
      'Nu rula niciodată scanări pe site-uri sau rețele care nu îți aparțin.',
      'Notează ora și ce ai verificat, ca să poți confirma reparația ulterior.',
    ],
  },
  {
    id: 'ports-basics',
    title: 'Ce este un port deschis și cum îl închizi',
    level: 'Incepator',
    summary: 'Un port deschis este o ușă pe care un program ascultă mesaje. Cu cât ai mai puține uși inutile deschise, cu atât ești mai protejat.',
    steps: [
      'Porturile 21 (FTP), 23 (Telnet), 445 (SMB) și 3389 (RDP) nu ar trebui expuse spre internet.',
      'Bazele de date (3306, 5432, 6379) trebuie să asculte doar local (127.0.0.1).',
      'Dacă un port deschis nu îți trebuie, oprește serviciul din setări sau blochează-l în firewall.',
    ],
  },
  {
    id: 'passwords-hygiene',
    title: 'Cum recunoști și repari o parolă slabă',
    level: 'Incepator',
    summary: 'Lungimea și unicitatea bat trucurile complicate. O parolă reutilizată pe două site-uri te expune instant.',
    steps: [
      'Folosește minimum 14 caractere (ideal o frază de 4 cuvinte neobișnuite + cifre/simboluri).',
      'Evită cuvinte comune (parola, admin, nume, an de naștere) și secvențe (1234, qwerty).',
      'Activează verificarea în 2 pași (2FA) pe Google, GitHub, WhatsApp și Telegram.',
    ],
  },
  {
    id: 'sessions-gitignore',
    title: 'Protejarea sesiunilor WhatsApp și a secretelor pe GitHub',
    level: 'Mediu',
    summary: 'Fișierele de sesiune WhatsApp și cheile API nu trebuie să ajungă niciodată într-un repository public sau privat pe GitHub.',
    steps: [
      'Păstrează baileys_auth/, auth_info_users/, creds.json, session-*.json și .env* în .gitignore.',
      'Dacă o sesiune a ajuns din greșeală pe GitHub, scoate-o din repo, deconectează dispozitivul din telefon și regenerează QR.',
      'Nu scrie emailuri sau chei API direct în cod ori în regulile Firestore.',
    ],
  },
];

function formatRoTime(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('ro-RO', {
      timeZone: 'Europe/Bucharest',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function maskAuthorizedTarget(rawTarget: string): string {
  const clean = String(rawTarget || '').trim().toLowerCase();
  if (clean === 'localhost' || clean === '127.0.0.1' || clean === '::1') return 'localhost (local)';
  const ipv4 = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) return `${ipv4[1]}.${ipv4[2]}.x.x`;
  return '[tinta-masc]';
}

export function isAuthorizedDefenseTarget(rawTarget: string): { ok: boolean; host: string; reason?: string } {
  const clean = String(rawTarget || '').trim().toLowerCase();
  if (!clean) {
    return { ok: false, host: '', reason: 'Introdu o adresă locală sau privată (ex: 127.0.0.1 sau 192.168.1.1).' };
  }
  if (clean === 'localhost' || clean === '127.0.0.1') {
    return { ok: true, host: clean === 'localhost' ? '127.0.0.1' : clean };
  }
  const m = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) {
    return {
      ok: false,
      host: '',
      reason: 'Laboratorul de apărare acceptă doar localhost / 127.0.0.1 sau IP-uri din rețeaua privată a patronului (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Adresele publice sunt blocate.',
    };
  }
  const [a, b, c, d] = m.slice(1).map((n) => Number(n));
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return { ok: false, host: '', reason: 'Adresă IPv4 invalidă.' };
  }
  if (a === 169 && b === 254) {
    return { ok: false, host: '', reason: 'Adresele link-local / metadata (169.254.x.x) sunt blocate.' };
  }
  const isPrivate =
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31);
  if (!isPrivate) {
    return {
      ok: false,
      host: '',
      reason: 'Scanarea adreselor externe/publice este blocată. Testează doar rețeaua proprie (127.0.0.1, 192.168.x.x, 10.x.x.x, 172.16-31.x.x).',
    };
  }
  return { ok: true, host: clean };
}

function normalizePorts(rawPorts: unknown): number[] {
  const input = Array.isArray(rawPorts) ? rawPorts : [80, 443, 3000, 8080];
  const unique = new Set<number>();
  for (const item of input) {
    const n = Math.floor(Number(item));
    if (Number.isInteger(n) && n >= 1 && n <= 65535) {
      unique.add(n);
    }
    if (unique.size >= MAX_PORTS_PER_SCAN) break;
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function probeTcpPort(host: string, port: number, timeoutMs = PORT_SCAN_TIMEOUT_MS): Promise<'deschis' | 'inchis' | 'filtrat'> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (state: 'deschis' | 'inchis' | 'filtrat') => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {}
      resolve(state);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish('deschis'));
    socket.once('timeout', () => finish('filtrat'));
    socket.once('error', (err: any) => {
      if (err?.code === 'ECONNREFUSED') finish('inchis');
      else finish('filtrat');
    });
    try {
      socket.connect(port, host);
    } catch {
      finish('filtrat');
    }
  });
}

let inMemoryJournal: KaliJournalEntry[] | null = null;

export function resetKaliJournalCacheForTest(): void {
  inMemoryJournal = null;
}

export async function getKaliJournal(limitCount = 25): Promise<KaliJournalEntry[]> {
  if (inMemoryJournal === null) {
    try {
      const raw = await getSetting(KALI_JOURNAL_DB_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      inMemoryJournal = Array.isArray(parsed) ? parsed.slice(0, MAX_JOURNAL_ENTRIES) : [];
    } catch {
      inMemoryJournal = [];
    }
  }
  return inMemoryJournal.slice(0, Math.max(1, Math.min(MAX_JOURNAL_ENTRIES, limitCount)));
}

async function appendKaliJournal(entry: Omit<KaliJournalEntry, 'id' | 'atIso' | 'atRo'>): Promise<KaliJournalEntry> {
  const current = await getKaliJournal(MAX_JOURNAL_ENTRIES);
  const now = new Date();
  const safeEntry: KaliJournalEntry = {
    id: `kali-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    atIso: now.toISOString(),
    atRo: formatRoTime(now),
    kind: entry.kind,
    scope: redactJournalText(entry.scope).slice(0, 80),
    result: entry.result,
    summary: redactJournalText(entry.summary).slice(0, 260),
  };
  inMemoryJournal = [safeEntry, ...current].slice(0, MAX_JOURNAL_ENTRIES);
  await setSetting(KALI_JOURNAL_DB_KEY, JSON.stringify(inMemoryJournal)).catch(() => false);
  return safeEntry;
}

export async function runAuthorizedPortScan(params: {
  target: string;
  ports?: unknown;
  confirmedByOwner: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  targetMasked?: string;
  checkedAtRo?: string;
  result?: DefenseFindingStatus;
  openCount?: number;
  items?: PortScanItem[];
  summary?: string;
}> {
  if (params.confirmedByOwner !== true) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Confirmă mai întâi că rețeaua/ținta îți aparține sau ai permisiune scrisă.',
    };
  }
  const check = isAuthorizedDefenseTarget(params.target);
  if (!check.ok) {
    return { ok: false, statusCode: 400, error: check.reason };
  }
  const ports = normalizePorts(params.ports);
  if (ports.length === 0) {
    return { ok: false, statusCode: 400, error: 'Selectează cel puțin un port valid (1–65535).' };
  }

  const items: PortScanItem[] = await Promise.all(
    ports.map(async (port) => {
      const state = await probeTcpPort(check.host, port);
      const info = PORT_SERVICE_MAP[port] || {
        service: 'Serviciu necunoscut',
        risk: state === 'deschis' ? ('mediu' as const) : ('scazut' as const),
        advice: 'Verifică ce proces folosește acest port și dacă este necesar.',
      };
      return {
        port,
        service: info.service,
        state,
        risk: state === 'deschis' ? info.risk : 'scazut',
        advice: state === 'deschis' ? info.advice : 'Portul nu acceptă conexiuni acum.',
      };
    })
  );

  const openItems = items.filter((i) => i.state === 'deschis');
  const result: DefenseFindingStatus = openItems.length > 0 ? 'gasit' : 'negasit';
  const targetMasked = maskAuthorizedTarget(params.target);
  const summary =
    openItems.length > 0
      ? `Găsit: ${openItems.length} port(uri) deschis(e) din ${items.length} verificate pe ${targetMasked}.`
      : `Negăsit: niciun port deschis din ${items.length} verificate pe ${targetMasked}.`;

  const journalRow = await appendKaliJournal({
    kind: 'port_scan',
    scope: `rețea proprie (${targetMasked})`,
    result,
    summary,
  });

  return {
    ok: true,
    targetMasked,
    checkedAtRo: journalRow.atRo,
    result,
    openCount: openItems.length,
    items,
    summary,
  };
}

const COMMON_WEAK_PATTERNS = [
  'password',
  'parola',
  'qwerty',
  'admin',
  '1234',
  '12345',
  '123456',
  'alexandru',
  'alexia',
  'welcome',
  'iloveyou',
  'letmein',
  'pass123',
  '0000',
];

export async function auditOwnerPasswordStrength(params: {
  password: string;
  accountLabel?: string;
  confirmedByOwner: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  result?: DefenseFindingStatus;
  score?: number;
  verdictLabel?: string;
  findings?: string[];
  advice?: string[];
  checkedAtRo?: string;
}> {
  if (params.confirmedByOwner !== true) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Confirmă mai întâi că verifici exclusiv o parolă dintr-un cont propriu.',
    };
  }
  const candidate = String(params.password || '');
  if (!candidate) {
    return { ok: false, statusCode: 400, error: 'Introdu o parolă de verificat (nu se salvează și nu intră în jurnal).' };
  }
  if (candidate.length > 256) {
    return { ok: false, statusCode: 400, error: 'Valoare prea lungă pentru audit (maxim 256 caractere).' };
  }

  const findings: string[] = [];
  const advice: string[] = [];
  let score = 0;

  if (candidate.length >= 16) score += 40;
  else if (candidate.length >= 12) score += 28;
  else if (candidate.length >= 8) score += 15;
  else {
    findings.push('Lungime prea mică (sub 8 caractere).');
    advice.push('Folosește minimum 14 caractere.');
  }

  const hasLower = /[a-z]/.test(candidate);
  const hasUpper = /[A-Z]/.test(candidate);
  const hasDigit = /\d/.test(candidate);
  const hasSymbol = /[^A-Za-z0-9]/.test(candidate);
  const classes = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

  score += classes * 12;
  if (!hasUpper) findings.push('Lipsește o literă mare.');
  if (!hasLower) findings.push('Lipsește o literă mică.');
  if (!hasDigit) findings.push('Lipsește o cifră.');
  if (!hasSymbol) findings.push('Lipsește un simbol special (ex: ! @ # %).');

  const lower = candidate.toLowerCase();
  const matchedCommon = COMMON_WEAK_PATTERNS.some((p) => lower.includes(p));
  if (matchedCommon) {
    score = Math.max(0, score - 35);
    findings.push('Conține un cuvânt sau șablon foarte comun.');
    advice.push('Înlocuiește cuvintele previzibile cu o frază unică.');
  }

  if (/(.)\1\1/.test(candidate)) {
    score = Math.max(0, score - 15);
    findings.push('Conține același caracter repetat de 3+ ori.');
  }

  if (candidate.length < 12) {
    advice.push('Combină 3–4 cuvinte neobișnuite + un număr și un simbol.');
  }

  score = Math.max(0, Math.min(100, score));
  const isWeak = score < 70 || matchedCommon || candidate.length < 10;
  const result: DefenseFindingStatus = isWeak ? 'gasit' : 'negasit';
  const verdictLabel = isWeak ? (score < 40 ? 'Foarte slabă' : 'Slabă / de întărit') : score >= 85 ? 'Puternică' : 'Acceptabilă';

  if (isWeak && advice.length === 0) {
    advice.push('Crește lungimea la 14+ caractere și adaugă simboluri variate.');
  }
  if (!isWeak) {
    advice.push('Păstrează parola unică (nu o refolosi pe alt cont) și activează 2FA.');
  }

  const safeLabel = String(params.accountLabel || 'cont propriu')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .slice(0, 40) || 'cont propriu';

  const journalRow = await appendKaliJournal({
    kind: 'password_audit',
    scope: safeLabel,
    result,
    summary: isWeak
      ? `Găsit: parolă slabă/de întărit (${score}/100, ${findings.length} observații). Parola NU a fost salvată.`
      : `Negăsit: nu s-au detectat slăbiciuni majore (${score}/100). Parola NU a fost salvată.`,
  });

  return {
    ok: true,
    result,
    score,
    verdictLabel,
    findings,
    advice,
    checkedAtRo: journalRow.atRo,
  };
}

export async function runOwnAppSecurityAudit(params: {
  confirmedByOwner: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  result?: DefenseFindingStatus;
  findingsCount?: number;
  findings?: AppAuditFinding[];
  checkedAtRo?: string;
  summary?: string;
}> {
  if (params.confirmedByOwner !== true) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Confirmă mai întâi că rulezi auditul pe aplicația ta proprie.',
    };
  }

  const cwd = process.cwd();
  const findings: AppAuditFinding[] = [];

  // 1. .gitignore protection for WhatsApp sessions & env files
  try {
    const gitignore = fs.readFileSync(path.resolve(cwd, '.gitignore'), 'utf8');
    const needed = ['auth_info_users/', 'baileys_auth/', 'creds.json', 'wa_prefs.json', '.env*'];
    const missing = needed.filter((p) => !gitignore.includes(p));
    findings.push({
      id: 'gitignore_sessions',
      title: 'Protecție .gitignore pentru sesiuni WhatsApp & secrete',
      status: missing.length > 0 ? 'gasit' : 'negasit',
      severity: missing.length > 0 ? 'ridicat' : 'ok',
      detail:
        missing.length > 0
          ? `Lipsesc intrări în .gitignore: ${missing.join(', ')}.`
          : 'Toate modelele de sesiune WhatsApp și .env* sunt excluse din git.',
      remediation:
        missing.length > 0
          ? 'Adaugă intrările lipsă în .gitignore și scoate fișierele urcate anterior de pe GitHub.'
          : 'Nicio reparație necesară. Dacă un fișier a fost urcat înainte de această regulă, șterge-l manual de pe GitHub.',
    });
  } catch {
    findings.push({
      id: 'gitignore_sessions',
      title: 'Protecție .gitignore pentru sesiuni WhatsApp & secrete',
      status: 'gasit',
      severity: 'ridicat',
      detail: 'Fișierul .gitignore nu a putut fi citit.',
      remediation: 'Creează/verifică fișierul .gitignore în rădăcina proiectului.',
    });
  }

  // 2. firestore.rules: no hardcoded email & default deny-all
  try {
    const rules = fs.readFileSync(path.resolve(cwd, 'firestore.rules'), 'utf8');
    const hasEmail = /@[a-z0-9.-]+\.[a-z]{2,}/i.test(rules);
    const hasDenyAll = /allow\s+read,\s*write:\s*if\s+false/.test(rules);
    const hasOwnerCheck = rules.includes('system_config/owner');
    const issues: string[] = [];
    if (hasEmail) issues.push('email scris direct în reguli');
    if (!hasDenyAll) issues.push('lipsește regula implicită deny-all');
    if (!hasOwnerCheck) issues.push('lipsește verificarea proprietarului prin system_config/owner');
    findings.push({
      id: 'firestore_rules',
      title: 'Reguli Firebase Firestore fără email hardcodat',
      status: issues.length > 0 ? 'gasit' : 'negasit',
      severity: issues.length > 0 ? 'ridicat' : 'ok',
      detail: issues.length > 0 ? `Probleme detectate: ${issues.join('; ')}.` : 'Fără email scris direct, cu verificare owner și blocare implicită.',
      remediation:
        issues.length > 0
          ? 'Elimină emailul din firestore.rules, adaugă deny-all și republică regulile.'
          : 'Asigură-te că documentul /system_config/owner este creat o dată în Firebase Console cu ownerUid-ul tău.',
    });
  } catch {
    findings.push({
      id: 'firestore_rules',
      title: 'Reguli Firebase Firestore fără email hardcodat',
      status: 'gasit',
      severity: 'mediu',
      detail: 'Fișierul firestore.rules nu a putut fi verificat.',
      remediation: 'Verifică existența firestore.rules.',
    });
  }

  // 3. Leftover test folders inside auth_info_users/
  try {
    const usersAuthDir = path.resolve(cwd, 'auth_info_users');
    if (fs.existsSync(usersAuthDir)) {
      const entries = fs.readdirSync(usersAuthDir);
      const strayTests = entries.filter((name) => /^(bob-full-|ana-full-|pend-full-|uid-delete-)/.test(name));
      findings.push({
        id: 'leftover_test_sessions',
        title: 'Directoare de test rămase în auth_info_users/',
        status: strayTests.length > 0 ? 'gasit' : 'negasit',
        severity: strayTests.length > 0 ? 'mediu' : 'ok',
        detail:
          strayTests.length > 0
            ? `Au rămas ${strayTests.length} directoare sintetice de test în auth_info_users/.`
            : 'Nu există directoare sintetice de test rămase în auth_info_users/.',
        remediation:
          strayTests.length > 0
            ? 'Curăță directoarele de test vechi fără să atingi sesiunile reale.'
            : 'Nicio reparație necesară.',
      });
    } else {
      findings.push({
        id: 'leftover_test_sessions',
        title: 'Directoare de test rămase în auth_info_users/',
        status: 'negasit',
        severity: 'ok',
        detail: 'Directorul auth_info_users/ este curat (nu există sesiuni de test rămase).',
        remediation: 'Nicio reparație necesară.',
      });
    }
  } catch {
    findings.push({
      id: 'leftover_test_sessions',
      title: 'Directoare de test rămase în auth_info_users/',
      status: 'gasit',
      severity: 'mediu',
      detail: 'Nu s-a putut inspecta auth_info_users/.',
      remediation: 'Verifică permisiunile directorului local.',
    });
  }

  // 4. Env secret hygiene check (presence only, never prints values!)
  const hasAdminEmailEnv = Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.trim());
  findings.push({
    id: 'owner_env_config',
    title: 'Identitatea patronului configurată din variabilă de mediu',
    status: hasAdminEmailEnv ? 'negasit' : 'gasit',
    severity: hasAdminEmailEnv ? 'ok' : 'mediu',
    detail: hasAdminEmailEnv
      ? 'ADMIN_EMAIL este setat în mediul serverului (valoarea nu se afișează).'
      : 'ADMIN_EMAIL lipsește din mediul curent al serverului.',
    remediation: hasAdminEmailEnv
      ? 'Nicio reparație necesară.'
      : 'Configurează ADMIN_EMAIL în Settings -> Secrets.',
  });

  const foundCount = findings.filter((f) => f.status === 'gasit').length;
  const result: DefenseFindingStatus = foundCount > 0 ? 'gasit' : 'negasit';
  const summary =
    foundCount > 0
      ? `Găsit: ${foundCount} punct(e) de întărit din ${findings.length} verificări pe aplicația proprie.`
      : `Negăsit: toate cele ${findings.length} verificări defensive pe aplicația proprie sunt curate.`;

  const journalRow = await appendKaliJournal({
    kind: 'app_audit',
    scope: 'aplicația proprie Alexia',
    result,
    summary,
  });

  return {
    ok: true,
    result,
    findingsCount: foundCount,
    findings,
    checkedAtRo: journalRow.atRo,
    summary,
  };
}

export function registerKaliDefenseRoutes(
  app: express.Express,
  requireAdmin: express.RequestHandler
): void {
  app.get('/api/owner/kali/overview', requireAdmin, async (_req, res) => {
    try {
      const journal = await getKaliJournal(25);
      res.json({
        success: true,
        ownerOnly: true,
        scopeNotice: 'Laborator de apărare: teste permise exclusiv pe rețeaua, conturile și aplicația patronului.',
        portPresets: KALI_PORT_PRESETS,
        lessons: KALI_DEFENSE_LESSONS,
        journal,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Eroare la încărcarea laboratorului.' });
    }
  });

  app.post('/api/owner/kali/port-scan', requireAdmin, async (req, res) => {
    const out = await runAuthorizedPortScan({
      target: String(req.body?.target || ''),
      ports: req.body?.ports,
      confirmedByOwner: req.body?.confirmedByOwner === true,
    });
    if (!out.ok) {
      return res.status(out.statusCode || 400).json({ success: false, error: out.error });
    }
    res.json({ success: true, ...out });
  });

  app.post('/api/owner/kali/password-audit', requireAdmin, async (req, res) => {
    const out = await auditOwnerPasswordStrength({
      password: String(req.body?.password || ''),
      accountLabel: typeof req.body?.accountLabel === 'string' ? req.body.accountLabel : undefined,
      confirmedByOwner: req.body?.confirmedByOwner === true,
    });
    if (!out.ok) {
      return res.status(out.statusCode || 400).json({ success: false, error: out.error });
    }
    res.json({ success: true, ...out });
  });

  app.post('/api/owner/kali/app-audit', requireAdmin, async (req, res) => {
    const out = await runOwnAppSecurityAudit({
      confirmedByOwner: req.body?.confirmedByOwner === true,
    });
    if (!out.ok) {
      return res.status(out.statusCode || 400).json({ success: false, error: out.error });
    }
    res.json({ success: true, ...out });
  });

  app.delete('/api/owner/kali/journal', requireAdmin, async (req, res) => {
    if (req.body?.confirmedByOwner !== true && req.query?.confirmed !== '1') {
      return res.status(400).json({ success: false, error: 'Confirmă ștergerea jurnalului mascat.' });
    }
    inMemoryJournal = [];
    await setSetting(KALI_JOURNAL_DB_KEY, JSON.stringify([])).catch(() => false);
    const row = await appendKaliJournal({
      kind: 'journal_clear',
      scope: 'jurnal apărare',
      result: 'negasit',
      summary: 'Jurnal curățat de proprietar.',
    });
    res.json({ success: true, journal: [row] });
  });
}
