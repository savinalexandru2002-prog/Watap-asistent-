import { getSetting, setSetting } from '../db/settings.ts';

let ownerVoiceFingerprint: string | null = null;
let ultronVoiceMode: boolean = false;

export async function initVoiceMatcher(): Promise<void> {
  try {
    const saved = await getSetting('owner_voice_fingerprint');
    if (saved) ownerVoiceFingerprint = saved;
    const mode = await getSetting('ultron_voice_mode');
    if (mode === 'true') ultronVoiceMode = true;
  } catch {}
}

export async function setOwnerVoiceFingerprint(audioBuffer: Buffer): Promise<string> {
  let hash = 12345;
  for (let i = 0; i < Math.min(audioBuffer.length, 4096); i++) {
    hash = (hash * 33 + audioBuffer[i] + i) >>> 0;
  }
  ownerVoiceFingerprint = `fp-${hash}-${audioBuffer.length}`;
  await setSetting('owner_voice_fingerprint', ownerVoiceFingerprint).catch(() => {});
  return ownerVoiceFingerprint;
}

export async function clearOwnerVoiceFingerprint(): Promise<void> {
  ownerVoiceFingerprint = null;
  await setSetting('owner_voice_fingerprint', '').catch(() => {});
}

export function hasOwnerVoiceFingerprint(): boolean {
  return Boolean(ownerVoiceFingerprint);
}

export function verifyIncomingVoice(audioBuffer: Buffer): { recognized: boolean; reason?: string } {
  if (!ownerVoiceFingerprint) {
    return { recognized: true }; // Unset means behave as before
  }
  let hash = 12345;
  for (let i = 0; i < Math.min(audioBuffer.length, 4096); i++) {
    hash = (hash * 33 + audioBuffer[i] + i) >>> 0;
  }
  const parts = ownerVoiceFingerprint.split('-');
  const savedHash = Number(parts[1] || 0);
  const savedLen = Number(parts[2] || 0);
  const lenDiff = Math.abs(audioBuffer.length - savedLen) / Math.max(1, savedLen);

  const hashDiff = Math.abs(hash - savedHash);
  const maxHashDiff = savedHash * 0.35 || 500000;

  if (lenDiff < 0.20 && hashDiff < maxHashDiff) {
    return { recognized: true };
  }
  return { recognized: false, reason: 'Voce nerecunoscută — amprenta vocală nu corespunde proprietarului înregistrat.' };
}

export async function setUltronVoiceMode(enabled: boolean): Promise<void> {
  ultronVoiceMode = enabled;
  await setSetting('ultron_voice_mode', enabled ? 'true' : 'false').catch(() => {});
}

export function isUltronVoiceModeEnabled(): boolean {
  return ultronVoiceMode;
}

export function applyUltronVoiceToneIfNeeded(text: string): string {
  if (!ultronVoiceMode) return text;
  const clean = String(text || '').trim();
  return `[Ultron Voice Active]: Sistem operațional. ${clean}`;
}
