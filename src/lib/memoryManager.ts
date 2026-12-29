import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getBucharestParts } from './whatsappTrigger.ts';
import {
  redactSecretsBeforeAi,
  redactBackupPii,
  redactJournalText,
  maskContactPhone,
  maskSenderDisplayName,
} from './secretRedactor.ts';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface ContactFactItem {
  id: string;
  label: string; // e.g. 'nume', 'cerere', 'decizie', 'nota'
  value: string;
  createdAt: string;
}

export interface ContactMemoryRecord {
  phone: string;
  name: string;
  tone: string;
  keyTopics: string[];
  facts?: ContactFactItem[];
  summary: string;
  recentMessages: ConversationTurn[];
  lastInteractionAt: string;
  interactionCount: number;
}

export interface TelegramOwnerMemoryRecord {
  chatId: string;
  summary: string;
  recentMessages: ConversationTurn[];
  lastInteractionAt: string;
  interactionCount: number;
}

export interface SystemReminderItem {
  id: string;
  channel: 'whatsapp' | 'telegram';
  targetJidOrChatId: string;
  targetPhone?: string;
  senderName: string;
  taskText: string;
  remindAt: string;
  createdAt: string;
  sent: boolean;
  sentAt?: string;
  cancelled?: boolean;
  error?: string;
}

export interface GithubCommitCheckResult {
  ok: boolean;
  repo: string;
  sha: string | null;
  shortSha: string | null;
  message: string | null;
  author: string | null;
  committedAt: string | null;
  url: string | null;
  error?: string;
}

const MAX_RECENT_TURNS = 10;

function compactOldTurnsIntoSummary(existingSummary: string, droppedTurns: ConversationTurn[]): string {
  if (droppedTurns.length === 0) return existingSummary;
  const snippets = droppedTurns
    .map((t) => `${t.role === 'user' ? 'Contact' : 'Alexia'}: ${t.text.replace(/\s+/g, ' ').slice(0, 75)}`)
    .join(' | ');
  const combined = existingSummary ? `${existingSummary} · ${snippets}` : snippets;
  if (combined.length <= 420) return combined;
  return combined.slice(combined.length - 420);
}

/**
 * Extracts short, useful non-secret facts (name, request, decision) from a user message.
 * Never extracts secrets, passwords, tokens, or full phone numbers.
 */
export function extractContactFactsFromText(rawText: string): Array<{ label: string; value: string }> {
  const safe = redactJournalText(String(rawText || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!safe || safe.includes('[ASCUNS]')) {
    // Still extract safe clauses before/after secret markers if distinct, or skip secret-bearing snippets
    const sanitizedWithoutSecret = safe.replace(/\[ASCUNS\]/g, '').replace(/\s+/g, ' ').trim();
    if (sanitizedWithoutSecret.length < 8) return [];
  }
  const results: Array<{ label: string; value: string }> = [];

  // Name detection: "Mă numesc X", "mă numesc X", "numele meu este X"
  const nameMatch = safe.match(/(?:^|[^\p{L}])(?:[mM][aă]\s+[nN]umesc|[nN]umele\s+meu\s+e(?:ste)?)\s+([A-ZĂÂÎȘȚ][a-zăâîșțA-ZĂÂÎȘȚ-]{1,24}(?:\s+[A-ZĂÂÎȘȚ][a-zăâîșțA-ZĂÂÎȘȚ-]{1,24})?)/u);
  if (nameMatch?.[1] && !nameMatch[1].includes('ASCUNS')) {
    results.push({ label: 'nume', value: nameMatch[1].trim().slice(0, 50) });
  }

  // Request detection: "vreau să ...", "am nevoie de ...", "poți să ...", "te rog să ..."
  const reqMatch = safe.match(/\b(?:am\s+nevoie\s+de|vreau\s+s[aă]|aș\s+vrea\s+s[aă]|as\s+vrea\s+s[aă]|te\s+rog\s+s[aă])\s+([^.!?\n]{4,100})/i);
  if (reqMatch?.[1] && !reqMatch[1].includes('[ASCUNS]') && !/parol|token|secret|pin|otp|api[_\s]?key/i.test(reqMatch[1])) {
    results.push({ label: 'cerere', value: reqMatch[1].trim().slice(0, 100) });
  }

  // Decision detection: "am hotărât ...", "am decis ...", "rămâne ...", "ne vedem ..."
  const decMatch = safe.match(/\b(?:am\s+hot[aă]r[aâ]t(?:\s+s[aă])?|am\s+decis(?:\s+s[aă])?|r[aă]m[aâ]ne(?:\s+s[aă])?|ne\s+vedem)\s+([^.!?\n]{4,100})/i);
  if (decMatch?.[1] && !decMatch[1].includes('[ASCUNS]') && !/parol|token|secret|pin|otp|api[_\s]?key/i.test(decMatch[1])) {
    results.push({ label: 'decizie', value: decMatch[1].trim().slice(0, 100) });
  }

  return results;
}

export function addOrUpdateContactFact(
  map: Map<string, ContactMemoryRecord>,
  contactKey: string,
  name: string,
  label: string,
  value: string
): ContactFactItem | null {
  const key = String(contactKey || '').trim();
  const safeVal = redactJournalText(String(value || ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  const safeLabel = redactJournalText(String(label || 'nota')).trim().slice(0, 24) || 'nota';
  if (!key || !safeVal || safeVal.includes('[ASCUNS]')) return null;

  const existing: ContactMemoryRecord = map.get(key) || {
    phone: key,
    name: maskSenderDisplayName(name, key),
    tone: 'prietenos, direct',
    keyTopics: [],
    facts: [],
    summary: '',
    recentMessages: [],
    lastInteractionAt: new Date().toISOString(),
    interactionCount: 0,
  };
  if (!Array.isArray(existing.facts)) existing.facts = [];

  // Deduplicate by same label + normalized value
  const norm = safeVal.toLowerCase();
  const existingIdx = existing.facts.findIndex(
    (f) => f.label.toLowerCase() === safeLabel.toLowerCase() && f.value.toLowerCase() === norm
  );
  if (existingIdx >= 0) {
    return existing.facts[existingIdx];
  }
  // Keep only latest 'nume' fact
  if (safeLabel.toLowerCase() === 'nume') {
    existing.facts = existing.facts.filter((f) => f.label.toLowerCase() !== 'nume');
  }
  const item: ContactFactItem = {
    id: `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: safeLabel,
    value: safeVal,
    createdAt: new Date().toISOString(),
  };
  existing.facts.unshift(item);
  existing.facts = existing.facts.slice(0, 20);
  existing.lastInteractionAt = new Date().toISOString();
  map.set(key, existing);
  const MAX_CONTACT_MEMORIES = 500;
  if (map.size > MAX_CONTACT_MEMORIES) {
    const entries = Array.from(map.entries()).sort(
      (a, b) => Date.parse(a[1].lastInteractionAt || '') - Date.parse(b[1].lastInteractionAt || '')
    );
    let idx = 0;
    while (map.size > MAX_CONTACT_MEMORIES && idx < entries.length) {
      if (entries[idx][0] !== key) map.delete(entries[idx][0]);
      idx += 1;
    }
  }
  return item;
}

export function deleteContactMemory(
  map: Map<string, ContactMemoryRecord>,
  contactKey: string,
  confirmed: boolean
): { ok: boolean; deleted: boolean; error?: string } {
  if (!confirmed) {
    return { ok: false, deleted: false, error: 'Confirmarea explicită este necesară pentru a șterge memoria contactului.' };
  }
  const resolved = resolveContactMemoryKey(map, contactKey);
  if (!resolved || !map.has(resolved)) {
    return { ok: false, deleted: false, error: 'Contact negăsit în memorie.' };
  }
  map.delete(resolved);
  return { ok: true, deleted: true };
}

export function appendContactConversationTurn(
  map: Map<string, ContactMemoryRecord>,
  contactKey: string,
  name: string,
  role: 'user' | 'assistant',
  text: string,
  maxTurns: number = MAX_RECENT_TURNS
): ContactMemoryRecord | null {
  const key = String(contactKey || '').trim();
  const rawClean = String(text || '').trim();
  const cleanText = redactJournalText(rawClean);
  if (!key || !cleanText) return null;

  const safeIncomingName = maskSenderDisplayName(name, key);
  const existing: ContactMemoryRecord = map.get(key) || {
    phone: key,
    name: safeIncomingName,
    tone: 'prietenos, direct',
    keyTopics: [],
    facts: [],
    summary: '',
    recentMessages: [],
    lastInteractionAt: new Date().toISOString(),
    interactionCount: 0,
  };
  if (!Array.isArray(existing.facts)) existing.facts = [];

  if (
    safeIncomingName &&
    safeIncomingName !== 'Contact anonim' &&
    (!existing.name || existing.name === key || existing.name === 'Contact anonim' || role === 'user')
  ) {
    existing.name = safeIncomingName;
  } else {
    existing.name = maskSenderDisplayName(existing.name, key);
  }
  existing.lastInteractionAt = new Date().toISOString();
  if (role === 'user') {
    existing.interactionCount += 1;
    const words = cleanText
      .split(/\s+/)
      .filter((w) => w.length > 4 && !w.includes('[ASCUNS]') && !/parol|token|secret|api_?key/i.test(w));
    for (const w of words.slice(0, 3)) {
      if (!existing.keyTopics.includes(w)) existing.keyTopics.push(w);
    }
    if (existing.keyTopics.length > 8) existing.keyTopics = existing.keyTopics.slice(-8);

    map.set(key, existing);
    const extracted = extractContactFactsFromText(rawClean);
    for (const f of extracted) {
      addOrUpdateContactFact(map, key, existing.name, f.label, f.value);
    }
  }

  const nextTurns = Array.isArray(existing.recentMessages) ? [...existing.recentMessages] : [];
  nextTurns.push({
    role,
    text: cleanText.slice(0, 500),
    timestamp: new Date().toISOString(),
  });

  if (nextTurns.length > maxTurns) {
    const overflowCount = nextTurns.length - maxTurns;
    const dropped = nextTurns.splice(0, overflowCount);
    existing.summary = compactOldTurnsIntoSummary(existing.summary || '', dropped);
  }

  existing.recentMessages = nextTurns;
  map.set(key, existing);

  const MAX_CONTACT_MEMORIES = 500;
  if (map.size > MAX_CONTACT_MEMORIES) {
    const entries = Array.from(map.entries()).sort(
      (a, b) => Date.parse(a[1].lastInteractionAt || '') - Date.parse(b[1].lastInteractionAt || '')
    );
    let idx = 0;
    while (map.size > MAX_CONTACT_MEMORIES && idx < entries.length) {
      if (entries[idx][0] !== key) map.delete(entries[idx][0]);
      idx += 1;
    }
  }

  return existing;
}

export function hashContactMemoryKey(rawKey: string): string {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex').slice(0, 12);
}

export function resolveContactMemoryKey(
  map: Map<string, ContactMemoryRecord>,
  rawOrMaskedOrRef: string
): string | null {
  const target = String(rawOrMaskedOrRef || '').trim();
  if (!target) return null;
  if (map.has(target)) return target;
  for (const k of map.keys()) {
    if (hashContactMemoryKey(k) === target || maskContactPhone(k) === target) {
      return k;
    }
  }
  return null;
}

export function maskContactMemoryForDisplay(mem: ContactMemoryRecord): ContactMemoryRecord & { contactRef: string } {
  return {
    ...mem,
    contactRef: hashContactMemoryKey(mem.phone),
    phone: maskContactPhone(mem.phone),
    name: maskSenderDisplayName(mem.name, mem.phone),
    tone: redactJournalText(mem.tone || ''),
    keyTopics: Array.isArray(mem.keyTopics) ? mem.keyTopics.map((t) => redactJournalText(String(t || ''))) : [],
    summary: redactJournalText(mem.summary || ''),
    facts: Array.isArray(mem.facts)
      ? mem.facts.map((f) => ({ ...f, value: redactJournalText(String(f?.value || '')) }))
      : [],
    recentMessages: Array.isArray(mem.recentMessages)
      ? mem.recentMessages.map((m) => ({ ...m, text: redactJournalText(String(m?.text || '')) }))
      : [],
  };
}

export function appendTelegramOwnerTurn(
  current: TelegramOwnerMemoryRecord,
  chatId: string,
  role: 'user' | 'assistant',
  text: string,
  maxTurns: number = MAX_RECENT_TURNS
): TelegramOwnerMemoryRecord {
  const rawClean = String(text || '').trim();
  const cleanText = redactSecretsBeforeAi(rawClean);
  const next: TelegramOwnerMemoryRecord = {
    chatId: chatId || current.chatId || 'owner',
    summary: current.summary || '',
    recentMessages: Array.isArray(current.recentMessages) ? [...current.recentMessages] : [],
    lastInteractionAt: new Date().toISOString(),
    interactionCount: current.interactionCount || 0,
  };
  if (!cleanText) return next;

  if (role === 'user') next.interactionCount += 1;
  next.recentMessages.push({
    role,
    text: cleanText.slice(0, 500),
    timestamp: new Date().toISOString(),
  });

  if (next.recentMessages.length > maxTurns) {
    const overflow = next.recentMessages.length - maxTurns;
    const dropped = next.recentMessages.splice(0, overflow);
    next.summary = compactOldTurnsIntoSummary(next.summary, dropped);
  }
  return next;
}

export function formatContactMemoryContext(mem: ContactMemoryRecord | undefined, label: string): string {
  if (!mem) return '';
  const parts: string[] = [];
  if (Array.isArray(mem.facts) && mem.facts.length > 0) {
    const factsLine = mem.facts
      .slice(0, 8)
      .map((f) => `${f.label}: ${redactSecretsBeforeAi(f.value)}`)
      .join('; ');
    parts.push(`Fapte reținute (nu inventa altele): ${factsLine}`);
  }
  if (mem.summary) {
    parts.push(`Rezumat anterior: ${redactSecretsBeforeAi(mem.summary)}`);
  }
  const turns = Array.isArray(mem.recentMessages) ? mem.recentMessages.slice(-6) : [];
  if (turns.length > 0) {
    const formatted = turns
      .map((t) => `${t.role === 'user' ? label : 'Alexia'}: ${redactSecretsBeforeAi(t.text)}`)
      .join(' | ');
    parts.push(`Ultimele schimburi: ${formatted}`);
  } else if (mem.keyTopics?.length > 0) {
    parts.push(`Subiecte anterioare: ${mem.keyTopics.join(', ')}`);
  }
  if (parts.length === 0) return '';
  return `[Context memorie ${label} — folosește doar faptele de aici, nu inventa detalii: ${parts.join(' || ')}]`;
}

export function formatTelegramMemoryContext(mem: TelegramOwnerMemoryRecord): string {
  const parts: string[] = [];
  if (mem.summary) parts.push(`Rezumat anterior: ${redactSecretsBeforeAi(mem.summary)}`);
  const turns = Array.isArray(mem.recentMessages) ? mem.recentMessages.slice(-6) : [];
  if (turns.length > 0) {
    parts.push(
      `Ultimele schimburi Telegram: ${turns
        .map((t) => `${t.role === 'user' ? 'Alexandru' : 'Alexia'}: ${redactSecretsBeforeAi(t.text)}`)
        .join(' | ')}`
    );
  }
  if (parts.length === 0) return '';
  return `[Memorie conversație Telegram proprietar: ${parts.join(' || ')}]`;
}

/**
 * Computes the UTC Date representing a wall-clock YYYY-MM-DD HH:MM in Europe/Bucharest.
 */
export function makeBucharestWallClockDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  // Initial estimate in UTC, then adjust using Intl offset for Europe/Bucharest (handles EET/EEST DST automatically)
  const targetUtcMinutes = Date.UTC(year, month - 1, day, hour, minute, 0) / 60_000;
  let guessMs = Date.UTC(year, month - 1, day, hour, minute, 0);

  for (let i = 0; i < 2; i++) {
    const parts = getBucharestParts(new Date(guessMs));
    const gotUtcMinutes =
      Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), parts.hour, parts.minute, 0) /
      60_000;
    const diffMinutes = targetUtcMinutes - gotUtcMinutes;
    if (diffMinutes === 0) break;
    guessMs += diffMinutes * 60_000;
  }
  return new Date(guessMs);
}

export interface ParsedReminderRequest {
  taskText: string;
  remindAtIso: string;
  displayBucharest: string;
}

const REMINDER_PREFIX_REGEX = /^(?:\/memento\b|aminte[șs]te[- ]?mi\b|adu[- ]?mi\s+aminte\b|memento\b)/i;

export function parseRomanianReminderRequest(
  rawText: string,
  now: Date = new Date()
): ParsedReminderRequest | null {
  const clean = String(rawText || '').trim();
  if (!REMINDER_PREFIX_REGEX.test(clean)) return null;

  let remainder = clean.replace(REMINDER_PREFIX_REGEX, '').trim();
  if (!remainder) return null;

  let remindAt: Date | null = null;

  // 1. Relative: "peste X minute / ore / zile"
  const relMatch = remainder.match(/\bpeste\s+(\d+)\s+(minut(?:e)?|min|or[aăe]|zile|zi)\b/i);
  if (relMatch) {
    const qty = Math.max(1, Number(relMatch[1]));
    const unit = relMatch[2].toLowerCase();
    let addMs = 0;
    if (unit.startsWith('min')) addMs = qty * 60_000;
    else if (unit.startsWith('or')) addMs = qty * 3600_000;
    else addMs = qty * 24 * 3600_000;
    remindAt = new Date(now.getTime() + addMs);
    remainder = remainder.replace(relMatch[0], ' ').trim();
  }

  // 2. Day + time or explicit time: "mâine la 9[:30]", "azi la 18:00", "la ora 14:15", "la 9"
  if (!remindAt) {
    const timeMatch = remainder.match(
      /\b(?:(m[âa]ine|poim[âa]ine|azi|ast[ăa]zi)\s+)?(?:la\s+)?(?:ora\s+)?(\d{1,2})(?::(\d{2}))?\b/i
    );
    if (timeMatch) {
      const dayWord = (timeMatch[1] || '').toLowerCase();
      const hour = Number(timeMatch[2]);
      const minute = timeMatch[3] ? Number(timeMatch[3]) : 0;
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        const bParts = getBucharestParts(now);
        let dayOffset = 0;
        if (dayWord.startsWith('m')) dayOffset = 1;
        else if (dayWord.startsWith('poim')) dayOffset = 2;

        const baseUtc = new Date(Date.UTC(Number(bParts.year), Number(bParts.month) - 1, Number(bParts.day) + dayOffset));
        let candidate = makeBucharestWallClockDate(
          baseUtc.getUTCFullYear(),
          baseUtc.getUTCMonth() + 1,
          baseUtc.getUTCDate(),
          hour,
          minute
        );

        // If no day word was given and the time already passed today in Bucharest, schedule for tomorrow
        if (!dayWord && candidate.getTime() <= now.getTime()) {
          const nextUtc = new Date(baseUtc.getTime() + 24 * 3600_000);
          candidate = makeBucharestWallClockDate(
            nextUtc.getUTCFullYear(),
            nextUtc.getUTCMonth() + 1,
            nextUtc.getUTCDate(),
            hour,
            minute
          );
        }
        remindAt = candidate;
        remainder = remainder.replace(timeMatch[0], ' ').trim();
      }
    }
  }

  if (!remindAt) return null;

  // Clean leading conjunctions like "să", "că", "de", ","
  const taskText = remainder
    .replace(/^[,:\-]+\s*/, '')
    .replace(/^(?:s[ăa]|c[ăa]|de)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!taskText) return null;

  const displayBucharest = remindAt.toLocaleString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    taskText,
    remindAtIso: remindAt.toISOString(),
    displayBucharest,
  };
}

export async function checkLatestGithubRepoCommit(
  repoSlug: string = process.env.GITHUB_REPO || 'savinalexandru2002-prog/Watap-asistent-',
  tokens: string[] = []
): Promise<GithubCommitCheckResult> {
  const cleanRepo = String(repoSlug || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  if (!cleanRepo || !cleanRepo.includes('/')) {
    return {
      ok: false,
      repo: cleanRepo,
      sha: null,
      shortSha: null,
      message: null,
      author: null,
      committedAt: null,
      url: null,
      error: 'Repository GitHub invalid.',
    };
  }

  const endpoint = `https://api.github.com/repos/${cleanRepo}/commits?per_page=1`;
  const attempts: Array<string | undefined> = tokens.length > 0 ? [...tokens, undefined] : [undefined];

  let lastErr = 'Nu s-a putut contacta GitHub API.';
  for (const token of attempts) {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Alexia-WhatsApp-Assistant/1.0',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(7000) });
      if (!res.ok) {
        lastErr = `GitHub HTTP ${res.status}`;
        continue;
      }
      const rows: any = await res.json().catch(() => null);
      const latest = Array.isArray(rows) ? rows[0] : null;
      if (!latest?.sha) {
        lastErr = 'Răspuns GitHub fără commit.';
        continue;
      }
      const sha = String(latest.sha);
      return {
        ok: true,
        repo: cleanRepo,
        sha,
        shortSha: sha.slice(0, 7),
        message: String(latest?.commit?.message || '').split('\n')[0].trim(),
        author: String(latest?.commit?.author?.name || latest?.author?.login || 'GitHub'),
        committedAt: String(latest?.commit?.author?.date || ''),
        url: String(latest?.html_url || `https://github.com/${cleanRepo}/commit/${sha}`),
      };
    } catch (e: any) {
      lastErr = String(e?.message || 'Eroare rețea GitHub');
    }
  }

  return {
    ok: false,
    repo: cleanRepo,
    sha: null,
    shortSha: null,
    message: null,
    author: null,
    committedAt: null,
    url: null,
    error: lastErr,
  };
}

const BLOCKED_BACKUP_PATHS = ['baileys_auth', '.env', '.git', 'node_modules', 'dist', '.aistudio', '.ssh', 'secrets'];
const BLOCKED_SECRET_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.crt', '.secret', '.secrets']);
const ALLOWED_TELEGRAM_CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.css', '.html', '.md', '.sql', '.txt']);
export const MAX_TELEGRAM_CODE_BYTES = 65_536;

function isInsideRealRoot(realRoot: string, candidateRealPath: string): boolean {
  return candidateRealPath === realRoot || candidateRealPath.startsWith(realRoot + path.sep);
}

const ALWAYS_BLOCKED_DIRS = ['.git', 'node_modules', 'dist', '.aistudio', '.ssh'];
const CONFIRMABLE_PROTECTED_SEGMENTS = ['baileys_auth', '.env', 'secrets'];

function isProtectedPathSegmentOrFilename(
  normalizedPosix: string,
  allowConfirmedProtected: boolean = false
): string | null {
  const segments = normalizedPosix.split('/').filter(Boolean);
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (ALWAYS_BLOCKED_DIRS.includes(lower)) {
      return `Director de sistem blocat: ${seg}`;
    }
    if (!allowConfirmedProtected) {
      if (lower === '.env' || lower.startsWith('.env.')) {
        return `Fișier de mediu interzis: ${seg}`;
      }
      if (
        CONFIRMABLE_PROTECTED_SEGMENTS.includes(lower) ||
        BLOCKED_BACKUP_PATHS.includes(lower) ||
        /\b(service[_-]?account|credentials|creds|secrets?|id_(?:rsa|ed25519|ecdsa|dsa))\b/i.test(lower)
      ) {
        return `Cale protejată interzisă: ${seg}`;
      }
    }
  }

  if (!allowConfirmedProtected) {
    const baseName = path.posix.basename(normalizedPosix).toLowerCase();
    const ext = path.posix.extname(baseName);
    if (BLOCKED_SECRET_EXTENSIONS.has(ext)) {
      return `Extensie de cheie/certificat interzisă: ${ext}`;
    }
    if (
      /(?:^|[._-])(creds|credentials|service[_-]?account|firebase-adminsdk|firebase-applet-config|id_rsa|id_ed25519|id_ecdsa|id_dsa)(?:[._-]|$)/i.test(
        baseName
      ) ||
      /(?:secrets?|tokens?|private|keys?|certs?)\.(?:json|txt|env|ya?ml|ini|conf|cfg|pem|key|p12|pfx|jks|crt)$/i.test(baseName) ||
      /\b(service[_-]?account|credentials|creds|id_(?:rsa|ed25519|ecdsa|dsa))\b/i.test(baseName)
    ) {
      return `Fișier de secrete/credențiale interzis: ${baseName}`;
    }
  }
  return null;
}

export function isConfinedSafeWorkspaceFile(
  workspaceRoot: string,
  relPath: string,
  options?: { allowConfirmedProtected?: boolean }
): { ok: boolean; absPath?: string; reason?: string } {
  const raw = String(relPath || '');
  if (!raw.trim() || raw.includes('\0') || path.isAbsolute(raw)) {
    return { ok: false, reason: 'Cale relativă necesară.' };
  }
  const clean = raw.trim().replace(/^\/+/, '');
  const normalized = path.posix.normalize(clean.replace(/\\/g, '/'));
  if (!normalized || normalized === '.' || normalized.startsWith('..') || normalized.includes('/../')) {
    return { ok: false, reason: 'Path traversal respins.' };
  }

  const blockedReason = isProtectedPathSegmentOrFilename(normalized, Boolean(options?.allowConfirmedProtected));
  if (blockedReason) {
    return { ok: false, reason: blockedReason };
  }

  const absRoot = path.resolve(workspaceRoot);
  const absTarget = path.resolve(absRoot, normalized);
  if (!absTarget.startsWith(absRoot + path.sep) && absTarget !== absRoot) {
    return { ok: false, reason: 'Ieșire în afara proiectului respinsă.' };
  }

  let realRoot = absRoot;
  try {
    realRoot = fs.realpathSync(absRoot);
  } catch {
    return { ok: false, reason: 'Rădăcina workspace nu poate fi verificată.' };
  }

  // Check every existing segment along the path so symlinks (including dangling ones) cannot escape workspaceRoot.
  const parts = normalized.split('/').filter(Boolean);
  let cursor = absRoot;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        let resolvedLink = '';
        try {
          resolvedLink = fs.realpathSync(cursor);
        } catch {
          return { ok: false, reason: `Symlink invalid sau rupt respins: ${part}` };
        }
        if (!isInsideRealRoot(realRoot, resolvedLink)) {
          return { ok: false, reason: `Symlink în afara proiectului respins: ${part}` };
        }
      }
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        break;
      }
      return { ok: false, reason: 'Eroare la verificarea căii pe disc.' };
    }
  }

  if (fs.existsSync(absTarget)) {
    try {
      const realTarget = fs.realpathSync(absTarget);
      if (!isInsideRealRoot(realRoot, realTarget)) {
        return { ok: false, reason: 'Ținta reală iese în afara proiectului.' };
      }
    } catch {
      return { ok: false, reason: 'Ținta pe disc nu poate fi rezolvată sigur.' };
    }
  }

  return { ok: true, absPath: absTarget };
}

export interface TelegramCodeWriteSafetyResult {
  ok: boolean;
  absPath?: string;
  normalizedRelPath?: string;
  byteLength?: number;
  lineCount?: number;
  reason?: string;
}

export function validateTelegramCodeWriteSafety(
  workspaceRoot: string,
  relPath: string,
  content: string,
  options?: { allowConfirmedProtected?: boolean }
): TelegramCodeWriteSafetyResult {
  const cleanRel = String(relPath || '').trim().replace(/^\/+/, '').replace(/\\/g, '/');
  const confined = isConfinedSafeWorkspaceFile(workspaceRoot, cleanRel, options);
  if (!confined.ok || !confined.absPath) {
    return { ok: false, reason: confined.reason || 'Cale respinsă.' };
  }

  const ext = path.posix.extname(cleanRel).toLowerCase();
  if (!ALLOWED_TELEGRAM_CODE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      reason: `Extensie nepermisă (${ext || 'fără extensie'}). Permise: ${Array.from(ALLOWED_TELEGRAM_CODE_EXTENSIONS).join(', ')}`,
    };
  }

  const text = String(content ?? '');
  const byteLength = Buffer.byteLength(text, 'utf8');
  if (!text.trim() || byteLength === 0) {
    return { ok: false, reason: 'Conținutul codului este gol.' };
  }
  if (byteLength > MAX_TELEGRAM_CODE_BYTES) {
    return {
      ok: false,
      reason: `Codul depășește limita de siguranță (${byteLength} > ${MAX_TELEGRAM_CODE_BYTES} bytes).`,
    };
  }

  return {
    ok: true,
    absPath: confined.absPath,
    normalizedRelPath: path.posix.normalize(cleanRel),
    byteLength,
    lineCount: text.split('\n').length,
  };
}

export interface NightWindowLogEntryLike {
  timestamp: string;
  status?: string;
  ruleTriggered?: string;
  senderName?: string;
  senderPhone?: string;
  isVip?: boolean;
  errorReason?: string;
}

export interface NightWindowSummary {
  windowStartIso: string;
  windowEndIso: string;
  totalEvents: number;
  vipRepliedCount: number;
  vipContacts: string[];
  ignoredNonVipCount: number;
  errorCount: number;
  errorSummaries: string[];
}

export function summarizeNightWindowLogs(
  logs: NightWindowLogEntryLike[],
  now: Date = new Date()
): NightWindowSummary {
  const todayParts = getBucharestParts(now);
  const todayUtc = new Date(Date.UTC(Number(todayParts.year), Number(todayParts.month) - 1, Number(todayParts.day)));
  const yesterdayUtc = new Date(todayUtc.getTime() - 24 * 3600_000);

  const windowStart = makeBucharestWallClockDate(
    yesterdayUtc.getUTCFullYear(),
    yesterdayUtc.getUTCMonth() + 1,
    yesterdayUtc.getUTCDate(),
    22,
    0
  );
  const windowEnd = makeBucharestWallClockDate(
    todayUtc.getUTCFullYear(),
    todayUtc.getUTCMonth() + 1,
    todayUtc.getUTCDate(),
    7,
    0
  );

  const startMs = windowStart.getTime();
  const endMs = windowEnd.getTime();

  const vipSet = new Set<string>();
  const errorSummaries: string[] = [];
  let totalEvents = 0;
  let vipRepliedCount = 0;
  let ignoredNonVipCount = 0;
  let errorCount = 0;

  for (const item of logs) {
    const ts = new Date(item.timestamp).getTime();
    if (!Number.isFinite(ts) || ts < startMs || ts > endMs) continue;
    totalEvents++;

    const status = String(item.status || '').toLowerCase();
    const rule = String(item.ruleTriggered || '').toLowerCase();
    const hasError = status === 'error' || status === 'failed' || Boolean(item.errorReason);

    if (hasError) {
      errorCount++;
      const label = item.senderName || 'Contact';
      const errText = String(item.errorReason || 'eroare livrare').slice(0, 80);
      if (errorSummaries.length < 5) {
        errorSummaries.push(`${label}: ${errText}`);
      }
      continue;
    }

    if (status === 'replied' && (item.isVip || rule.includes('vip') || rule.includes('night'))) {
      vipRepliedCount++;
      const who = String(item.senderName || '').trim();
      if (who) vipSet.add(who);
    } else if (status === 'ignored' || rule.includes('silent') || rule.includes('ignored')) {
      ignoredNonVipCount++;
    }
  }

  return {
    windowStartIso: windowStart.toISOString(),
    windowEndIso: windowEnd.toISOString(),
    totalEvents,
    vipRepliedCount,
    vipContacts: Array.from(vipSet).slice(0, 8),
    ignoredNonVipCount,
    errorCount,
    errorSummaries,
  };
}

export interface FileBackupEntry {
  relPath: string;
  existed: boolean;
  content: string | null;
}

export function createConfinedFileBackup(
  workspaceRoot: string,
  relPaths: string[],
  options?: { allowConfirmedProtected?: boolean }
): { ok: boolean; backups: FileBackupEntry[]; error?: string } {
  const backups: FileBackupEntry[] = [];
  for (const rel of relPaths) {
    const check = isConfinedSafeWorkspaceFile(workspaceRoot, rel, options);
    if (!check.ok || !check.absPath) {
      return { ok: false, backups: [], error: check.reason || 'Cale nesigură.' };
    }
    if (fs.existsSync(check.absPath)) {
      backups.push({
        relPath: rel,
        existed: true,
        content: fs.readFileSync(check.absPath, 'utf-8'),
      });
    } else {
      backups.push({
        relPath: rel,
        existed: false,
        content: null,
      });
    }
  }
  return { ok: true, backups };
}

export function restoreConfinedFileBackup(
  workspaceRoot: string,
  backups: FileBackupEntry[],
  options?: { allowConfirmedProtected?: boolean }
): void {
  for (const item of backups) {
    const check = isConfinedSafeWorkspaceFile(workspaceRoot, item.relPath, options);
    if (!check.ok || !check.absPath) continue;
    if (item.existed && item.content !== null) {
      fs.mkdirSync(path.dirname(check.absPath), { recursive: true });
      fs.writeFileSync(check.absPath, item.content, 'utf-8');
    } else if (!item.existed && fs.existsSync(check.absPath)) {
      fs.rmSync(check.absPath, { force: true });
    }
  }
}

const LOCAL_STATE_DIR_NAME = '.alexia-local-state';
const SECRET_FIELD_KEY_REGEX = /(?:api[_-]?key|secret|token|password|passwd|auth|credential|creds|session|cookie|private[_-]?key|owner[_-]?phone|owner[_-]?email|telegram[_-]?bot|zrok[_-]?token|baileys)/i;

export function sanitizeNonSecretBackupValue(value: unknown, depth: number = 0): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const preRedacted = value
      .replace(/\bAIza[0-9A-Za-z\-_]{20,}\b/g, '[REDACTED_KEY]')
      .replace(/\bAQ\.[0-9A-Za-z\-_]{20,}\b/g, '[REDACTED_KEY]')
      .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b/g, '[REDACTED_TOKEN]')
      .replace(/\bgithub_pat_[0-9A-Za-z_]{20,}\b/g, '[REDACTED_TOKEN]')
      .replace(/\bsk-(?:or-v1-)?[0-9A-Za-z\-_]{16,}\b/g, '[REDACTED_KEY]')
      .replace(/\bBearer\s+[0-9A-Za-z\-._~+/]+=*/gi, 'Bearer [REDACTED]');
    return redactBackupPii(redactSecretsBeforeAi(preRedacted));
  }
  if (typeof value === 'number') {
    const intStr = Number.isFinite(value) ? String(Math.trunc(Math.abs(value))) : '';
    if (/^(?:407\d{8}|7\d{8}|40\d{9}|[1-9]\d{9,14})$/.test(intStr)) {
      return '[REDACTED_PHONE]';
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 250).map((item) => sanitizeNonSecretBackupValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_KEY_REGEX.test(k)) continue;
      const safeKey = redactBackupPii(redactSecretsBeforeAi(k));
      out[safeKey] = sanitizeNonSecretBackupValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

export function saveSafeLocalFallbackSnapshot(
  workspaceRoot: string,
  snapshotName: string,
  payload: unknown
): { ok: boolean; filePath?: string; error?: string } {
  const safeFileName = String(snapshotName || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/^\.+/, '');
  if (!safeFileName) {
    return { ok: false, error: 'Nume snapshot invalid.' };
  }
  const relPath = `${LOCAL_STATE_DIR_NAME}/${safeFileName}.json`;
  const check = isConfinedSafeWorkspaceFile(workspaceRoot, relPath);
  if (!check.ok || !check.absPath) {
    return { ok: false, error: check.reason || 'Cale locală respinsă.' };
  }
  try {
    const sanitized = sanitizeNonSecretBackupValue(payload);
    fs.mkdirSync(path.dirname(check.absPath), { recursive: true });
    fs.writeFileSync(
      check.absPath,
      JSON.stringify(
        {
          savedAt: new Date().toISOString(),
          sanitized: true,
          payload: sanitized,
        },
        null,
        2
      ),
      'utf-8'
    );
    return { ok: true, filePath: relPath };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'Eroare scriere backup local.') };
  }
}

export function loadSafeLocalFallbackSnapshot<T = any>(
  workspaceRoot: string,
  snapshotName: string
): { ok: boolean; payload?: T; savedAt?: string; error?: string } {
  const safeFileName = String(snapshotName || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/^\.+/, '');
  if (!safeFileName) {
    return { ok: false, error: 'Nume snapshot invalid.' };
  }
  const relPath = `${LOCAL_STATE_DIR_NAME}/${safeFileName}.json`;
  const check = isConfinedSafeWorkspaceFile(workspaceRoot, relPath);
  if (!check.ok || !check.absPath) {
    return { ok: false, error: check.reason || 'Cale locală respinsă.' };
  }
  if (!fs.existsSync(check.absPath)) {
    return { ok: false, error: 'Nu există backup local salvat.' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(check.absPath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || !('payload' in parsed)) {
      return { ok: false, error: 'Format backup local invalid.' };
    }
    return {
      ok: true,
      payload: parsed.payload as T,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'Eroare citire backup local.') };
  }
}

