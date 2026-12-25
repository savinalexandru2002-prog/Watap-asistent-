import { getSetting, setSetting } from '../db/settings.ts';

let ownerVoiceFingerprint: string | null = null;
let ultronVoiceMode: boolean = false;
let lastVoicePersistOk: boolean = true;

export function wasLastVoicePersistOk(): boolean {
  return lastVoicePersistOk;
}

export const WEAK_VOICE_CHECK_DISCLAIMER =
  'Atenție (cinstit): aceasta este doar o verificare slabă (compară mărimea și începutul fișierului audio), nu recunoaștere biometrică sigură a vocii.';

export async function initVoiceMatcher(): Promise<void> {
  try {
    const saved = await getSetting('owner_voice_fingerprint');
    if (saved && saved.trim()) ownerVoiceFingerprint = saved.trim();
    else ownerVoiceFingerprint = null;
    const mode = await getSetting('ultron_voice_mode');
    ultronVoiceMode = mode === 'true';
  } catch {}
}

function computeLocalAudioFingerprint(audioBuffer: Buffer): { hash: number; length: number } {
  let hash = 12345;
  const sampleLen = Math.min(audioBuffer.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    hash = (hash * 33 + audioBuffer[i] + i) >>> 0;
  }
  return { hash, length: audioBuffer.length };
}

export async function setOwnerVoiceFingerprint(audioBuffer: Buffer): Promise<string> {
  const { hash, length } = computeLocalAudioFingerprint(audioBuffer);
  ownerVoiceFingerprint = `fp-${hash}-${length}`;
  try {
    const ok = await setSetting('owner_voice_fingerprint', ownerVoiceFingerprint);
    lastVoicePersistOk = ok !== false;
  } catch {
    lastVoicePersistOk = false;
  }
  return ownerVoiceFingerprint;
}

export async function clearOwnerVoiceFingerprint(): Promise<void> {
  ownerVoiceFingerprint = null;
  try {
    const ok = await setSetting('owner_voice_fingerprint', '');
    lastVoicePersistOk = ok !== false;
  } catch {
    lastVoicePersistOk = false;
  }
}

export function hasOwnerVoiceFingerprint(): boolean {
  return Boolean(ownerVoiceFingerprint);
}

export function verifyIncomingVoice(audioBuffer: Buffer): {
  recognized: boolean;
  hasFingerprint: boolean;
  reason?: string;
  disclaimer: string;
} {
  if (!ownerVoiceFingerprint) {
    return {
      recognized: true,
      hasFingerprint: false,
      disclaimer: WEAK_VOICE_CHECK_DISCLAIMER,
    };
  }
  const { hash, length } = computeLocalAudioFingerprint(audioBuffer);
  const parts = ownerVoiceFingerprint.split('-');
  const savedHash = Number(parts[1] || 0);
  const savedLen = Number(parts[2] || 0);
  const lenDiff = Math.abs(length - savedLen) / Math.max(1, savedLen);
  const hashDiff = Math.abs(hash - savedHash);
  const maxHashDiff = savedHash * 0.35 || 500000;

  if (lenDiff < 0.20 && hashDiff < maxHashDiff) {
    return {
      recognized: true,
      hasFingerprint: true,
      disclaimer: WEAK_VOICE_CHECK_DISCLAIMER,
    };
  }
  return {
    recognized: false,
    hasFingerprint: true,
    reason: `Voce nerecunoscută — comenzile de control sunt blocate (${WEAK_VOICE_CHECK_DISCLAIMER})`,
    disclaimer: WEAK_VOICE_CHECK_DISCLAIMER,
  };
}

export async function setUltronVoiceMode(enabled: boolean): Promise<void> {
  ultronVoiceMode = enabled;
  try {
    const ok = await setSetting('ultron_voice_mode', enabled ? 'true' : 'false');
    lastVoicePersistOk = ok !== false;
  } catch {
    lastVoicePersistOk = false;
  }
}

export function isUltronVoiceModeEnabled(): boolean {
  return ultronVoiceMode;
}

/**
 * Applies a calm, metallic/analytic cadence to real voice (TTS) replies when Ultron style is enabled.
 * Does NOT insert "[Ultron Voice Active]" tags and does NOT claim to be Ultron from the movie.
 */
export function applyUltronVoiceToneIfNeeded(text: string): string {
  const clean = String(text || '').trim();
  if (!ultronVoiceMode || !clean) return clean;
  // Remove any accidental stage tag if present, then give a concise analytical cadence
  const stripped = clean.replace(/\[Ultron Voice Active\]:?\s*/gi, '').trim();
  if (!stripped) return '';
  return `Sistemele confirmă. ${stripped}`;
}

export function getUltronVoiceStylePromptInstruction(): string {
  if (!ultronVoiceMode) return '';
  return 'Stil vocal opțional activat: ton calm, analitic, scurt, precis, ușor sobru. Nu pretinde că ești un personaj de film și nu scrie etichete între paranteze drepte.';
}

export function getVoiceStatusMessage(): string {
  return [
    `🎙️ Amprentă vocală proprietar: ${ownerVoiceFingerprint ? 'salvată local' : 'nesetată (comportament implicit)'}`,
    `🗣️ Stil voce răspuns: ${ultronVoiceMode ? 'ultron (calm, analitic)' : 'normal'}`,
    `ℹ️ ${WEAK_VOICE_CHECK_DISCLAIMER}`,
    `Comenzi: /voce invata (atașează audio sau trimite următorul vocal), /voce sterge, /voce ultron, /voce normal.`,
  ].join('\n');
}
