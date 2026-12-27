import fs from 'fs';
import path from 'path';

export interface StoredVipRule {
  phone: string;
  name: string;
  active: boolean;
  quietFromHour?: number;
  quietUntilHour?: number;
}

export function normalizePhoneClient(raw?: string | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = '40' + digits.slice(1);
  return digits;
}

export function getBucharestParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  hour: number;
  minute: number;
  dateKey: string;
} {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = map.year || '1970';
  const month = map.month || '01';
  const day = map.day || '01';
  let hour = Number(map.hour ?? 0);
  if (hour === 24) hour = 0;
  const minute = Number(map.minute ?? 0);
  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${month}-${day}`,
  };
}

export function getBucharestHour(date: Date = new Date()): number {
  return getBucharestParts(date).hour;
}

export function getBucharestDateKey(date: Date = new Date()): string {
  return getBucharestParts(date).dateKey;
}

export function isQuietHour(hour: number, quietFromHour: number = 22, quietUntilHour: number = 7): boolean {
  if (quietFromHour === quietUntilHour) return false;
  if (quietFromHour > quietUntilHour) {
    return hour >= quietFromHour || hour < quietUntilHour;
  }
  return hour >= quietFromHour && hour < quietUntilHour;
}

export function extractMentionedJids(innerMsg: any): string[] {
  const sources = [
    innerMsg?.extendedTextMessage?.contextInfo?.mentionedJid,
    innerMsg?.imageMessage?.contextInfo?.mentionedJid,
    innerMsg?.videoMessage?.contextInfo?.mentionedJid,
    innerMsg?.documentMessage?.contextInfo?.mentionedJid,
    innerMsg?.audioMessage?.contextInfo?.mentionedJid,
    innerMsg?.buttonsResponseMessage?.contextInfo?.mentionedJid,
    innerMsg?.templateButtonReplyMessage?.contextInfo?.mentionedJid,
  ];
  const set = new Set<string>();
  for (const arr of sources) {
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === 'string' && item.trim()) set.add(item.trim());
      }
    }
  }
  return Array.from(set);
}

const EXPLICIT_AT_ALEX_REGEX = /(?:^|[^\p{L}\p{N}_])@alexandru(?=$|[^\p{L}\p{N}_])/iu;

export function hasExplicitAlexandruMention(params: {
  text: string;
  mentionedJids?: string[];
  ownPhoneDigits?: string;
  ownLidDigits?: string;
}): boolean {
  const text = String(params.text || '');
  if (EXPLICIT_AT_ALEX_REGEX.test(text)) {
    return true;
  }

  const ownPhone = normalizePhoneClient(params.ownPhoneDigits || '');
  const ownLid = String(params.ownLidDigits || '').replace(/\D/g, '');

  if (ownPhone) {
    const phoneMentionRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}_])@${ownPhone}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
    if (phoneMentionRegex.test(text)) return true;
  }
  if (ownLid) {
    const lidMentionRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}_])@${ownLid}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
    if (lidMentionRegex.test(text)) return true;
  }

  for (const jid of params.mentionedJids || []) {
    const rawDigits = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
    const normalizedDigits = normalizePhoneClient(rawDigits);
    if (ownPhone && (rawDigits === ownPhone || normalizedDigits === ownPhone)) return true;
    if (ownLid && rawDigits === ownLid) return true;
  }

  return false;
}

export function parseStopStartCommand(text: string): 'stop' | 'start' | null {
  const clean = String(text || '').trim().toLowerCase();
  if (clean === 'stop' || clean === 'opreste' || clean === 'oprește') return 'stop';
  if (clean === 'start' || clean === 'porneste' || clean === 'pornește') return 'start';
  return null;
}

export async function resolveSenderPhoneFromWaKey(params: {
  key: {
    remoteJid?: string | null;
    participant?: string | null;
    participantAlt?: string | null;
    remoteJidAlt?: string | null;
    fromMe?: boolean | null;
  };
  ownPhoneDigits?: string;
  authDir?: string;
  getPNForLID?: (lid: string) => Promise<string | null | undefined> | string | null | undefined;
}): Promise<string> {
  const { key, ownPhoneDigits, authDir, getPNForLID } = params;

  if (key.fromMe) {
    const own = normalizePhoneClient(ownPhoneDigits || '');
    if (own) return own;
  }

  const isGroup = String(key.remoteJid || '').endsWith('@g.us');
  const primaryJid = isGroup ? (key.participant || key.remoteJid || '') : (key.remoteJid || '');
  const altJid = isGroup ? (key.participantAlt || '') : (key.remoteJidAlt || '');

  // If Baileys v7 already gives a phone-number JID directly
  if (primaryJid.endsWith('@s.whatsapp.net')) {
    return normalizePhoneClient(primaryJid.split('@')[0].split(':')[0]);
  }

  // Prefer Baileys v7 *Alt JID when primary is @lid
  if (altJid && !altJid.endsWith('@lid')) {
    const norm = normalizePhoneClient(altJid.split('@')[0].split(':')[0]);
    if (norm) return norm;
  }

  // Handle @lid mapping via signalRepository & local baileys_auth reverse mapping file
  if (primaryJid.endsWith('@lid')) {
    const lidUser = primaryJid.split('@')[0].split(':')[0];

    if (typeof getPNForLID === 'function') {
      try {
        const pn = await getPNForLID(primaryJid);
        if (pn) {
          const norm = normalizePhoneClient(String(pn).split('@')[0].split(':')[0]);
          if (norm) return norm;
        }
      } catch {}
    }

    if (authDir && lidUser) {
      const candidates = [
        path.join(authDir, `lid-mapping-${lidUser}_reverse.json`),
        path.join(authDir, `lid-mapping-${lidUser.replace(/\D/g, '')}_reverse.json`),
      ];
      for (const filePath of candidates) {
        try {
          if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf-8').trim();
            const parsed = JSON.parse(raw);
            const digits = normalizePhoneClient(typeof parsed === 'string' ? parsed : String(parsed || ''));
            if (digits) return digits;
          }
        } catch {}
      }
    }
  }

  return normalizePhoneClient(primaryJid.split('@')[0].split(':')[0]);
}

export function matchVipContact(senderPhone: string, vipList: StoredVipRule[]): StoredVipRule | undefined {
  const normalizedSender = normalizePhoneClient(senderPhone);
  if (!normalizedSender) return undefined;
  return vipList.find((v) => {
    if (v.active === false) return false;
    const cleanVip = normalizePhoneClient(v.phone);
    return Boolean(cleanVip && cleanVip === normalizedSender);
  });
}

export type PreAiFilterDecision =
  | { allow: true; reason: 'vip_stop_start' | 'reply_allowed'; needsMediaBeforeDecision: boolean }
  | { allow: false; action: 'ignored' | 'quiet_hours_ignored'; reason: string };

export function evaluatePreAiMessageFilter(params: {
  isFromMe: boolean;
  isBotSentMessage: boolean;
  isGroup: boolean;
  body: string;
  hasAudio: boolean;
  hasImage: boolean;
  hasVideo?: boolean;
  mentionedJids: string[];
  ownPhoneDigits: string;
  ownLidDigits?: string;
  matchedVip?: StoredVipRule;
  autoUpdateEnabled: boolean;
  quietFromHour: number;
  quietUntilHour: number;
  currentHour: number;
  approvedByOwner?: boolean;
}): PreAiFilterDecision {
  if (params.isBotSentMessage) {
    return { allow: false, action: 'ignored', reason: 'Mesaj trimis anterior de bot.' };
  }

  const hasVisualMedia = Boolean(params.hasImage || params.hasVideo);
  const stopStart = parseStopStartCommand(params.body);
  const isVip = Boolean(params.matchedVip);

  // VIP STOP/START works even when fromMe === true (from owner's own phone)
  if (stopStart && isVip) {
    return { allow: true, reason: 'vip_stop_start', needsMediaBeforeDecision: false };
  }

  const explicitMention = hasExplicitAlexandruMention({
    text: params.body,
    mentionedJids: params.mentionedJids,
    ownPhoneDigits: params.ownPhoneDigits,
    ownLidDigits: params.ownLidDigits,
  });

  if (params.isFromMe) {
    if (!explicitMention) {
      return { allow: false, action: 'ignored', reason: 'Mesaj propriu fără mențiune explicită de test.' };
    }
  }

  if (!params.autoUpdateEnabled) {
    return { allow: false, action: 'ignored', reason: 'Răspunsuri automate OPRITE.' };
  }

  const hasGlobalQuiet = params.quietFromHour !== params.quietUntilHour;
  const globalNight = hasGlobalQuiet && isQuietHour(params.currentHour, params.quietFromHour, params.quietUntilHour);

  // Per-VIP quiet hours enforce REAL silence for that VIP (does not bypass daytime group @Alexandru rule)
  const vip = params.matchedVip;
  if (
    vip &&
    typeof vip.quietFromHour === 'number' &&
    typeof vip.quietUntilHour === 'number' &&
    vip.quietFromHour !== vip.quietUntilHour &&
    isQuietHour(params.currentHour, vip.quietFromHour, vip.quietUntilHour)
  ) {
    return {
      allow: false,
      action: 'quiet_hours_ignored',
      reason: `Ore de liniște per-VIP active (${vip.quietFromHour}:00 - ${vip.quietUntilHour}:00) — tăcere reală.`,
    };
  }

  if (globalNight) {
    if (!isVip) {
      return {
        allow: false,
        action: 'quiet_hours_ignored',
        reason: `Timp de liniște activ (${params.quietFromHour}:00 - ${params.quietUntilHour}:00). Non-VIP ignorat.`,
      };
    }
    return {
      allow: true,
      reason: 'reply_allowed',
      needsMediaBeforeDecision: params.hasAudio || hasVisualMedia,
    };
  }

  // Daytime rules — per-VIP quiet hours never bypass group @Alexandru gate during daytime.
  // Explicit owner dashboard approval bypasses the mention requirement without fabricating @Alexandru text.
  if (params.isGroup) {
    if (!explicitMention && !params.approvedByOwner) {
      return {
        allow: false,
        action: 'ignored',
        reason: 'Grup (zi): Lipsă mențiune explicită @Alexandru.',
      };
    }
    return {
      allow: true,
      reason: 'reply_allowed',
      needsMediaBeforeDecision: params.hasAudio || hasVisualMedia,
    };
  }

  // Private chat daytime
  if (!isVip && !explicitMention) {
    // Only allow audio without text to be transcribed so @Alexandru check can run after;
    // for text, images, or video without caption mention, reject BEFORE downloading/AI!
    if (!params.hasAudio || Boolean(params.body.trim())) {
      return {
        allow: false,
        action: 'ignored',
        reason: 'Chat privat: Fără @Alexandru și expeditorul nu e VIP.',
      };
    }
  }

  return {
    allow: true,
    reason: 'reply_allowed',
    needsMediaBeforeDecision: params.hasAudio || hasVisualMedia,
  };
}

export function isAntiSpamRateLimited(
  rateMap: Map<string, number[]>,
  key: string,
  nowMs: number = Date.now(),
  limit: number = 10,
  windowMs: number = 600_000
): boolean {
  const recent = (rateMap.get(key) || []).filter((t) => nowMs - t < windowMs);
  if (recent.length > 0) rateMap.set(key, recent);
  else rateMap.delete(key);
  return recent.length >= limit;
}

export function recordAntiSpamSentReply(
  rateMap: Map<string, number[]>,
  key: string,
  nowMs: number = Date.now(),
  windowMs: number = 600_000
): number {
  const recent = (rateMap.get(key) || []).filter((t) => nowMs - t < windowMs);
  recent.push(nowMs);
  rateMap.set(key, recent);
  return recent.length;
}

export function isWatchdogVerified(params: {
  timerStarted: boolean;
  lastRunAt: number;
  lastSucceeded: boolean;
  nowMs?: number;
  maxAgeMs?: number;
}): boolean {
  const now = params.nowMs ?? Date.now();
  const maxAge = params.maxAgeMs ?? 90_000;
  return Boolean(
    params.timerStarted &&
      params.lastSucceeded &&
      params.lastRunAt > 0 &&
      now - params.lastRunAt <= maxAge
  );
}

export function shouldCleanWhatsAppSessionOnClose(statusCode: number): boolean {
  // Șterge credențialele DOAR la deconectare confirmată de WhatsApp (401 / loggedOut).
  // Erorile trecătoare de conectare (405, 408, 428, 440, 500, 515, etc.) păstrează sesiunea.
  return statusCode === 401;
}


