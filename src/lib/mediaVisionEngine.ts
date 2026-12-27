import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import {
  routeAudioTranscription,
  routeVisionAnalysis,
  runSingleAiReply,
  sanitizeProviderError,
} from './worldAiOrchestrator.ts';
import { recordFactJournal } from './actionFactJournal.ts';

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_VIDEO_SECONDS = 60; // 60 secunde
export const MAX_AUDIO_BYTES = 16 * 1024 * 1024; // 16 MB
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface OwnerVisualStyleProfile {
  favoriteTags: Record<string, number>;
  recentTopics: string[];
  preferredStyleHint: string;
  updatedAt: string;
}

export const DEFAULT_OWNER_VISUAL_STYLE_PROFILE: OwnerVisualStyleProfile = {
  favoriteTags: {},
  recentTopics: [],
  preferredStyleHint: '',
  updatedAt: new Date(0).toISOString(),
};

function execBinary(
  bin: string,
  args: string[],
  timeoutMs: number = 35_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error((stderr || stdout || err.message || `${bin} failed`).toString()));
      }
      resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
    });
  });
}

export interface ExtractedVideoAssets {
  durationSeconds: number;
  frames: Buffer[];
  audioBuffer: Buffer | null;
  audioMimeType?: string;
}

export type VideoExtractorFn = (params: {
  buffer: Buffer;
  mimeType: string;
  maxFrames?: number;
}) => Promise<ExtractedVideoAssets>;

export async function extractVideoFramesAndAudio(params: {
  buffer: Buffer;
  mimeType: string;
  maxFrames?: number;
}): Promise<ExtractedVideoAssets> {
  const maxFrames = Math.max(1, Math.min(4, params.maxFrames ?? 3));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alexia_vid_in_'));
  const ext = params.mimeType.includes('webm') ? 'webm' : params.mimeType.includes('quicktime') ? 'mov' : 'mp4';
  const inputPath = path.join(tempDir, `input.${ext}`);

  try {
    fs.writeFileSync(inputPath, params.buffer);

    let durationSeconds = 5;
    let hasAudioStream = false;
    try {
      const { stdout } = await execBinary(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration:stream=codec_type',
          '-of',
          'json',
          inputPath,
        ],
        10_000
      );
      const parsed: any = JSON.parse(stdout);
      const dur = Number(parsed?.format?.duration);
      if (Number.isFinite(dur) && dur > 0) {
        durationSeconds = Math.ceil(dur);
      }
      if (Array.isArray(parsed?.streams)) {
        hasAudioStream = parsed.streams.some((s: any) => s?.codec_type === 'audio');
      }
    } catch {
      // fallback duration if ffprobe unavailable
    }

    if (durationSeconds > MAX_VIDEO_SECONDS) {
      throw new Error(`VIDEO_TOO_LONG:${durationSeconds}`);
    }

    const frames: Buffer[] = [];
    const offsets =
      durationSeconds <= 3
        ? [0.1]
        : maxFrames === 2
        ? [0.2, Math.max(0.5, durationSeconds * 0.65)]
        : [0.2, Math.max(0.5, durationSeconds * 0.4), Math.max(1, durationSeconds * 0.8)].slice(0, maxFrames);

    for (let i = 0; i < offsets.length; i++) {
      const framePath = path.join(tempDir, `frame_${i}.jpg`);
      try {
        await execBinary(
          'ffmpeg',
          [
            '-y',
            '-ss',
            offsets[i].toFixed(2),
            '-i',
            inputPath,
            '-frames:v',
            '1',
            '-q:v',
            '4',
            framePath,
          ],
          15_000
        );
        if (fs.existsSync(framePath)) {
          const buf = fs.readFileSync(framePath);
          if (buf.length > 0) frames.push(buf);
        }
      } catch {}
    }

    let audioBuffer: Buffer | null = null;
    if (hasAudioStream) {
      const audioPath = path.join(tempDir, 'audio.mp3');
      try {
        await execBinary(
          'ffmpeg',
          ['-y', '-i', inputPath, '-vn', '-acodec', 'libmp3lame', '-ar', '16000', '-ac', '1', '-b:a', '48k', audioPath],
          20_000
        );
        if (fs.existsSync(audioPath)) {
          const buf = fs.readFileSync(audioPath);
          if (buf.length > 128) audioBuffer = buf;
        }
      } catch {}
    }

    return {
      durationSeconds,
      frames,
      audioBuffer,
      audioMimeType: audioBuffer ? 'audio/mpeg' : undefined,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

export async function analyzePhotoBuffer(params: {
  buffer: Buffer;
  mimeType?: string;
  caption?: string;
  senderName?: string;
  ai?: GoogleGenAI | null;
}): Promise<{
  ok: boolean;
  description: string | null;
  modelUsed?: string;
  honestMessage: string;
  error?: string;
}> {
  if (!params.buffer || params.buffer.length === 0) {
    return {
      ok: false,
      description: null,
      honestMessage: 'Nu am putut descărca poza trimisă.',
      error: 'Buffer gol',
    };
  }
  if (params.buffer.length > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      description: null,
      honestMessage: `Poza depășește limita de ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
      error: 'LIMIT_EXCEEDED',
    };
  }

  const prompt = [
    `Descrie clar și concis ce este în această imagine primită de la ${params.senderName || 'utilizator'}.`,
    'Dacă există text vizibil sau detalii importante pentru conversație, menționează-le exact.',
    params.caption ? `Comentariul utilizatorului: "${params.caption}".` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const vision = await routeVisionAnalysis({
    imageBuffer: params.buffer,
    mimeType: params.mimeType || 'image/jpeg',
    prompt,
    systemInstruction: 'Ești analizorul vizual al Alexiei. Descrii obiectiv și concis în limba română fără să inventezi.',
    ai: params.ai,
  });

  if (vision.ok && vision.text) {
    return {
      ok: true,
      description: vision.text,
      modelUsed: vision.modelUsed,
      honestMessage: vision.text,
    };
  }

  return {
    ok: false,
    description: null,
    honestMessage: 'Nu pot vedea poza acum deoarece niciun motor AI cu vedere configurat nu a răspuns.',
    error: vision.error,
  };
}

export async function analyzeVideoBuffer(params: {
  buffer?: Buffer | null;
  mimeType?: string;
  caption?: string;
  reportedFileLength?: number;
  reportedDurationSeconds?: number;
  senderName?: string;
  ai?: GoogleGenAI | null;
  extractMediaFn?: VideoExtractorFn;
}): Promise<{
  ok: boolean;
  limitExceeded?: boolean;
  visualSummary?: string | null;
  audioTranscript?: string | null;
  combinedContext?: string | null;
  modelsUsed: string[];
  honestMessage: string;
  error?: string;
}> {
  const maxMb = Math.round(MAX_VIDEO_BYTES / (1024 * 1024));
  if (typeof params.reportedFileLength === 'number' && params.reportedFileLength > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      limitExceeded: true,
      modelsUsed: [],
      honestMessage: `Videoclipul depășește limita maximă de ${maxMb} MB. Trimite un clip mai mic (maxim ${maxMb} MB și ${MAX_VIDEO_SECONDS}s).`,
      error: 'VIDEO_SIZE_LIMIT',
    };
  }
  if (typeof params.reportedDurationSeconds === 'number' && params.reportedDurationSeconds > MAX_VIDEO_SECONDS) {
    return {
      ok: false,
      limitExceeded: true,
      modelsUsed: [],
      honestMessage: `Videoclipul are ${Math.round(params.reportedDurationSeconds)}s și depășește limita de ${MAX_VIDEO_SECONDS}s.`,
      error: 'VIDEO_DURATION_LIMIT',
    };
  }
  if (!params.buffer || params.buffer.length === 0) {
    return {
      ok: false,
      modelsUsed: [],
      honestMessage: 'Nu am putut descărca videoclipul primit.',
      error: 'EMPTY_BUFFER',
    };
  }
  if (params.buffer.length > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      limitExceeded: true,
      modelsUsed: [],
      honestMessage: `Videoclipul depășește limita maximă de ${maxMb} MB.`,
      error: 'VIDEO_SIZE_LIMIT',
    };
  }

  const extractor = params.extractMediaFn || extractVideoFramesAndAudio;
  let extracted: ExtractedVideoAssets;
  try {
    extracted = await extractor({
      buffer: params.buffer,
      mimeType: params.mimeType || 'video/mp4',
      maxFrames: 3,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.startsWith('VIDEO_TOO_LONG:')) {
      const secs = msg.split(':')[1] || String(MAX_VIDEO_SECONDS);
      return {
        ok: false,
        limitExceeded: true,
        modelsUsed: [],
        honestMessage: `Videoclipul are ${secs}s și depășește limita de ${MAX_VIDEO_SECONDS}s.`,
        error: 'VIDEO_DURATION_LIMIT',
      };
    }
    return {
      ok: false,
      modelsUsed: [],
      honestMessage: 'Nu am putut extrage cadrele și sunetul din videoclip acum.',
      error: sanitizeProviderError(msg),
    };
  }

  if (extracted.durationSeconds > MAX_VIDEO_SECONDS) {
    return {
      ok: false,
      limitExceeded: true,
      modelsUsed: [],
      honestMessage: `Videoclipul are ${extracted.durationSeconds}s și depășește limita de ${MAX_VIDEO_SECONDS}s.`,
      error: 'VIDEO_DURATION_LIMIT',
    };
  }

  const modelsUsed: string[] = [];
  const frameDescriptions: string[] = [];
  let audioTranscript: string | null = null;

  if (extracted.audioBuffer && extracted.audioBuffer.length > 0) {
    const audioRes = await routeAudioTranscription({
      audioBuffer: extracted.audioBuffer,
      mimeType: extracted.audioMimeType || 'audio/mpeg',
      filename: 'video_audio.mp3',
      ai: params.ai,
    });
    if (audioRes.ok && audioRes.text) {
      audioTranscript = audioRes.text;
      if (audioRes.modelUsed) modelsUsed.push(audioRes.modelUsed);
    }
  }

  for (let i = 0; i < extracted.frames.length; i++) {
    const frameRes = await routeVisionAnalysis({
      imageBuffer: extracted.frames[i],
      mimeType: 'image/jpeg',
      prompt: `Acesta este cadrul ${i + 1} din ${extracted.frames.length} al unui videoclip (${extracted.durationSeconds}s) de la ${params.senderName || 'utilizator'}. Descrie în 1 propoziție scurtă ce se vede.${params.caption ? ` Comentariu: "${params.caption}"` : ''}`,
      systemInstruction: 'Descrii factual cadrul video în limba română, concis, fără invenții.',
      ai: params.ai,
    });
    if (frameRes.ok && frameRes.text) {
      frameDescriptions.push(`Cadru ${i + 1}: ${frameRes.text}`);
      if (frameRes.modelUsed && !modelsUsed.includes(frameRes.modelUsed)) {
        modelsUsed.push(frameRes.modelUsed);
      }
    }
    // If the very first frame failed because NO vision AI responded/is configured, don't retry remaining frames needlessly
    if (!frameRes.ok && i === 0) {
      break;
    }
  }

  const visualSummary = frameDescriptions.length > 0 ? frameDescriptions.join(' | ') : null;
  if (!visualSummary && !audioTranscript) {
    return {
      ok: false,
      modelsUsed: [],
      honestMessage: 'Nu pot analiza videoclipul acum deoarece niciun AI cu vedere sau transcriere audio nu a răspuns.',
      error: 'NO_MULTIMODAL_AI',
    };
  }

  const combinedParts: string[] = [`[Video ${extracted.durationSeconds}s analizat]`];
  if (visualSummary) combinedParts.push(`Ce se vede: ${visualSummary}`);
  if (audioTranscript) combinedParts.push(`Ce se aude: "${audioTranscript}"`);
  if (params.caption) combinedParts.push(`Mesaj însoțitor: "${params.caption}"`);

  return {
    ok: true,
    visualSummary,
    audioTranscript,
    combinedContext: combinedParts.join(' · '),
    modelsUsed,
    honestMessage: combinedParts.join('\n'),
  };
}

export function detectVoiceReplyIntent(text?: string | null): boolean {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return false;
  return (
    /(?:r[ăa]spunde|zi|spune|trimite|vreau|d[ăa]|vorbe[șs]te)(?:-mi|-ne)?[\s\p{L}-]{0,25}\b(vocal|voce|audio)\b/iu.test(lower) ||
    /\b(pe\s+voce|cu\s+voce|mesaj\s+vocal|not[ăa]\s+vocal[ăa]|voice\s*note|audio)\b/iu.test(lower)
  );
}

export function detectImageRequestIntent(text?: string | null): boolean {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return false;
  return /\b(genereaz[ăa]|creeaz[ăa]|f[ăa]-mi|deseneaz[ăa]|imagine|poz[ăa]\s+cu)\b/i.test(lower);
}

export async function transcribeIncomingAudioBuffer(params: {
  buffer: Buffer;
  mimeType?: string;
  filename?: string;
  reportedFileLength?: number;
  ai?: GoogleGenAI | null;
}): Promise<{
  ok: boolean;
  transcript: string | null;
  modelUsed?: string;
  honestMessage: string;
  error?: string;
  errorCodesByProvider?: Record<string, string>;
}> {
  if (typeof params.reportedFileLength === 'number' && params.reportedFileLength > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      transcript: null,
      honestMessage: `Fișierul audio depășește limita de ${Math.round(MAX_AUDIO_BYTES / (1024 * 1024))} MB.`,
      error: 'AUDIO_SIZE_LIMIT',
    };
  }
  if (!params.buffer || params.buffer.length === 0) {
    return {
      ok: false,
      transcript: null,
      honestMessage: 'Nu am putut descărca mesajul audio.',
      error: 'EMPTY_AUDIO',
    };
  }
  if (params.buffer.length > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      transcript: null,
      honestMessage: `Fișierul audio depășește limita de ${Math.round(MAX_AUDIO_BYTES / (1024 * 1024))} MB.`,
      error: 'AUDIO_SIZE_LIMIT',
    };
  }

  let res: Awaited<ReturnType<typeof routeAudioTranscription>>;
  try {
    res = await routeAudioTranscription({
      audioBuffer: params.buffer,
      mimeType: params.mimeType,
      filename: params.filename,
      ai: params.ai,
    });
  } catch (err: any) {
    const safeErr = sanitizeProviderError(err?.message || 'excepție necunoscută');
    recordFactJournal('Media', 'audio:transcriere-exceptie', safeErr.slice(0, 180));
    return {
      ok: false,
      transcript: null,
      honestMessage: `Nu pot transcrie mesajul audio acum (${safeErr}).`,
      error: safeErr,
    };
  }

  if (res.ok && res.text) {
    recordFactJournal('Media', 'audio:transcriere', `OK (${res.modelUsed || 'router'})`);
    return {
      ok: true,
      transcript: res.text,
      modelUsed: res.modelUsed,
      honestMessage: res.text,
      errorCodesByProvider: res.errorCodesByProvider,
    };
  }

  const codeEntries = Object.entries(res.errorCodesByProvider || {});
  const shortCodes =
    codeEntries.length > 0
      ? codeEntries.map(([id, code]) => `${id}: ${code}`).join(', ')
      : sanitizeProviderError(res.error || 'neconfigurat');
  recordFactJournal('Media', 'audio:transcriere-eroare', shortCodes.slice(0, 180));

  return {
    ok: false,
    transcript: null,
    honestMessage: `Nu pot transcrie mesajul audio acum (${shortCodes}).`,
    error: sanitizeProviderError(res.error || shortCodes),
    errorCodesByProvider: res.errorCodesByProvider,
  };
}

export function recordOwnerStyleSelection(
  current: OwnerVisualStyleProfile | null | undefined,
  topicOrQuery: string
): OwnerVisualStyleProfile {
  const base: OwnerVisualStyleProfile = {
    favoriteTags: { ...(current?.favoriteTags || {}) },
    recentTopics: [...(current?.recentTopics || [])],
    preferredStyleHint: current?.preferredStyleHint || '',
    updatedAt: new Date().toISOString(),
  };

  const clean = String(topicOrQuery || '')
    .replace(/[^\p{L}\p{N}\s,-]/gu, ' ')
    .trim();
  if (!clean) return base;

  const stopWords = new Set(['pentru', 'despre', 'imagine', 'poza', 'avatar', 'whatsapp', 'genereaza', 'vreau', 'cu', 'din', 'si', 'de', 'la', 'pe']);
  const tokens = clean
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  for (const t of tokens.slice(0, 6)) {
    base.favoriteTags[t] = (base.favoriteTags[t] || 0) + 1;
  }

  base.recentTopics = [clean, ...base.recentTopics.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 12);

  const topTags = Object.entries(base.favoriteTags)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([tag]) => tag);

  base.preferredStyleHint =
    topTags.length > 0 ? `stil preferat anterior: ${topTags.join(', ')}` : '';
  return base;
}

export async function enhanceImagePromptWithStyle(params: {
  rawPrompt: string;
  styleProfile?: OwnerVisualStyleProfile | null;
  ai?: GoogleGenAI | null;
  unavailableIds?: Set<string>;
}): Promise<{ enhancedPrompt: string; usedAi: boolean; modelUsed?: string }> {
  const clean = String(params.rawPrompt || '').trim() || 'cinematic artistic portrait';
  const styleHint = params.styleProfile?.preferredStyleHint?.trim() || '';

  const aiRes = await runSingleAiReply({
    prompt: [
      `Transformă cererea următoare într-un singur prompt descriptiv detaliat în engleză pentru generare de imagine (subiect clar, lumină, compoziție, atmosferă, detalii realiste/artistice, fără explicații extra):`,
      `Cerere: "${clean}"`,
      styleHint ? `Preferințe vizuale anterioare ale proprietarului: ${styleHint}` : '',
      'Returnează exclusiv promptul optimizat pe o singură linie.',
    ]
      .filter(Boolean)
      .join('\n'),
    systemInstruction: 'Ești expert în prompturi vizuale pentru generatoare AI. Returnezi doar promptul final în engleză.',
    ai: params.ai || null,
    unavailableIds: params.unavailableIds || new Set<string>(),
  }).catch(() => null);

  if (aiRes?.text && aiRes.text.trim().length > 10) {
    return {
      enhancedPrompt: aiRes.text.trim().replace(/^["']|["']$/g, ''),
      usedAi: true,
      modelUsed: aiRes.modelUsed,
    };
  }

  const deterministic = [
    clean,
    styleHint ? `inspired by ${styleHint}` : '',
    'dramatic natural lighting, sharp focus, rich textures, balanced composition, ultra detailed',
  ]
    .filter(Boolean)
    .join(', ');

  return {
    enhancedPrompt: deterministic,
    usedAi: false,
  };
}
