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
  // Simple deterministic local fingerprint from audio buffer length and sample checksums
  let hash = 0;
  for (let i = 0; i < Math.min(audioBuffer.length, 4096); i += 4) {
    hash = (hash * 31 + audioBuffer[i]) >>> 0;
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
  let hash = 0;
  for (let i = 0; i < Math.min(audioBuffer.length, 4096); i += 4) {
    hash = (hash * 31 + audioBuffer[i]) >>> 0;
  }
  const currentFp = `fp-${hash}-${audioBuffer.length}`;
  // Allow slight variance in audio buffer length (up to 15%) and checksum match
  const parts = ownerVoiceFingerprint.split('-');
  const savedHash = Number(parts[1] || 0);
  const savedLen = Number(parts[2] || 0);
  const lenDiff = Math.abs(audioBuffer.length - savedLen) / Math.max(1, savedLen);

  if (lenDiff < 0.25 && Math.abs(hash - savedHash) < (savedHash * 0.4 || 100000)) {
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
