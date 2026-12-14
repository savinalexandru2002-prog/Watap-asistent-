import fs from 'fs';
import path from 'path';
import { getBucharestParts } from './whatsappTrigger.ts';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface ContactMemoryRecord {
  phone: string;
  name: string;
  tone: string;
  keyTopics: string[];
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

export function appendContactConversationTurn(
  map: Map<string, ContactMemoryRecord>,
  contactKey: string,
  name: string,
  role: 'user' | 'assistant',
  text: string,
  maxTurns: number = MAX_RECENT_TURNS
): ContactMemoryRecord | null {
  const key = String(contactKey || '').trim();
  const cleanText = String(text || '').trim();
  if (!key || !cleanText) return null;

  const existing: ContactMemoryRecord = map.get(key) || {
    phone: key,
    name: name || key,
    tone: 'prietenos, direct',
    keyTopics: [],
    summary: '',
    recentMessages: [],
    lastInteractionAt: new Date().toISOString(),
    interactionCount: 0,
  };

  if (name && (!existing.name || existing.name === key || role === 'user')) {
    existing.name = name;
  }
  existing.lastInteractionAt = new Date().toISOString();
  if (role === 'user') {
    existing.interactionCount += 1;
    const words = cleanText.split(/\s+/).filter((w) => w.length > 4);
    for (const w of words.slice(0, 3)) {
      if (!existing.keyTopics.includes(w)) existing.keyTopics.push(w);
    }
    if (existing.keyTopics.length > 8) existing.keyTopics = existing.keyTopics.slice(-8);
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
  return existing;
}

export function appendTelegramOwnerTurn(
  current: TelegramOwnerMemoryRecord,
  chatId: string,
  role: 'user' | 'assistant',
  text: string,
  maxTurns: number = MAX_RECENT_TURNS
): TelegramOwnerMemoryRecord {
  const cleanText = String(text || '').trim();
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
  if (mem.summary) {
    parts.push(`Rezumat anterior: ${mem.summary}`);
  }
  const turns = Array.isArray(mem.recentMessages) ? mem.recentMessages.slice(-6) : [];
  if (turns.length > 0) {
    const formatted = turns
      .map((t) => `${t.role === 'user' ? label : 'Alexia'}: ${t.text}`)
      .join(' | ');
    parts.push(`Ultimele schimburi: ${formatted}`);
  } else if (mem.keyTopics?.length > 0) {
    parts.push(`Subiecte anterioare: ${mem.keyTopics.join(', ')}`);
  }
  if (parts.length === 0) return '';
  return `[Context memorie ${label}: ${parts.join(' || ')}]`;
}

export function formatTelegramMemoryContext(mem: TelegramOwnerMemoryRecord): string {
  const parts: string[] = [];
  if (mem.summary) parts.push(`Rezumat anterior: ${mem.summary}`);
  const turns = Array.isArray(mem.recentMessages) ? mem.recentMessages.slice(-6) : [];
  if (turns.length > 0) {
    parts.push(
      `Ultimele schimburi Telegram: ${turns
        .map((t) => `${t.role === 'user' ? 'Alexandru' : 'Alexia'}: ${t.text}`)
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

const BLOCKED_BACKUP_PATHS = ['baileys_auth', '.env', '.git', 'node_modules'];

export function isConfinedSafeWorkspaceFile(workspaceRoot: string, relPath: string): { ok: boolean; absPath?: string; reason?: string } {
  const clean = String(relPath || '').trim().replace(/^\/+/, '');
  if (!clean || path.isAbsolute(relPath)) {
    return { ok: false, reason: 'Cale relativă necesară.' };
  }
  const normalized = path.posix.normalize(clean.replace(/\\/g, '/'));
  if (normalized.startsWith('..') || normalized.includes('/../')) {
    return { ok: false, reason: 'Path traversal respins.' };
  }
  for (const blocked of BLOCKED_BACKUP_PATHS) {
    if (normalized === blocked || normalized.startsWith(`${blocked}/`) || normalized.includes(`/${blocked}/`)) {
      return { ok: false, reason: `Cale protejată interzisă: ${blocked}` };
    }
  }
  const absRoot = path.resolve(workspaceRoot);
  const absTarget = path.resolve(absRoot, normalized);
  if (!absTarget.startsWith(absRoot + path.sep) && absTarget !== absRoot) {
    return { ok: false, reason: 'Ieșire în afara proiectului respinsă.' };
  }
  return { ok: true, absPath: absTarget };
}

export interface FileBackupEntry {
  relPath: string;
  existed: boolean;
  content: string | null;
}

export function createConfinedFileBackup(workspaceRoot: string, relPaths: string[]): { ok: boolean; backups: FileBackupEntry[]; error?: string } {
  const backups: FileBackupEntry[] = [];
  for (const rel of relPaths) {
    const check = isConfinedSafeWorkspaceFile(workspaceRoot, rel);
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

export function restoreConfinedFileBackup(workspaceRoot: string, backups: FileBackupEntry[]): void {
  for (const item of backups) {
    const check = isConfinedSafeWorkspaceFile(workspaceRoot, item.relPath);
    if (!check.ok || !check.absPath) continue;
    if (item.existed && item.content !== null) {
      fs.mkdirSync(path.dirname(check.absPath), { recursive: true });
      fs.writeFileSync(check.absPath, item.content, 'utf-8');
    } else if (!item.existed && fs.existsSync(check.absPath)) {
      fs.rmSync(check.absPath, { force: true });
    }
  }
}
