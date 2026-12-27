import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import type { GoogleGenAI } from '@google/genai';
import { createCustomFallbackImageJpeg } from './webImageEngine.ts';
import { isKeyAvailable, recordKeyUsage, recordKeyCooldown, estimateTokensFromStrings } from './keyQuotaManager.ts';
import { recordAnswerAudit } from './actionFactJournal.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';

export interface GeneratedAudioResult {
  buffer: Buffer;
  mimetype: string;
  ptt: boolean;
  seconds: number;
  engine: string;
}

export interface GeneratedVideoResult {
  buffer: Buffer;
  mimetype: 'video/mp4';
  jpegThumbnail: string;
  seconds: number;
  width: number;
  height: number;
  engine: string;
  composed: true;
}

function execBinary(bin: string, args: string[], timeoutMs: number = 45000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error((stderr || stdout || err.message || `${bin} failed`).toString()));
      }
      resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
    });
  });
}

function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/@\s*alex(andru)?/gi, '')
    .replace(/[*_~`#>]/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);
}

function splitSpeechChunks(text: string, maxLen: number = 175): string[] {
  const clean = text.trim();
  if (!clean) return ['Salut! Sunt aici.'];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }
    let splitIdx = -1;
    for (const sep of ['. ', '! ', '? ', ', ', '; ', ' ']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx > Math.floor(maxLen * 0.4)) {
        splitIdx = idx + (sep === ' ' ? 0 : 1);
        break;
      }
    }
    if (splitIdx <= 0) splitIdx = maxLen;
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  return chunks.filter(Boolean);
}

async function generateRawSpeechFile(
  cleanText: string,
  tempDir: string,
  _aiClient: GoogleGenAI | null
): Promise<{ filePath: string; engine: string }> {
  const mp3Path = path.join(tempDir, 'speech.mp3');
  const ttsErrors: string[] = [];

  // 1. Real configured AI TTS (OpenAI tts-1 when OPENAI_API_KEY is configured)
  const openAiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (openAiKey && isKeyAvailable('openai', 'tts-1', openAiKey)) {
    const t0 = Date.now();
    try {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'tts-1',
          input: cleanText.slice(0, 4000),
          voice: 'nova',
          response_format: 'mp3',
        }),
        signal: AbortSignal.timeout(20_000),
      });
      recordKeyUsage('openai', 'tts-1', openAiKey, estimateTokensFromStrings(cleanText, ''));
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 256) {
          fs.writeFileSync(mp3Path, buf);
          recordAnswerAudit({ provider: 'openai', model: 'tts-1', durationMs: Date.now() - t0, statusCode: 200, profile: 'rapid' });
          return { filePath: mp3Path, engine: 'OpenAI TTS-1' };
        }
        recordAnswerAudit({ provider: 'openai', model: 'tts-1', durationMs: Date.now() - t0, statusCode: 502, profile: 'rapid' });
        ttsErrors.push('OpenAI TTS răspuns gol');
      } else {
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          recordKeyCooldown('openai', 'tts-1', openAiKey, `HTTP ${res.status}`, res.status === 429 ? 60 : 300);
        }
        recordAnswerAudit({ provider: 'openai', model: 'tts-1', durationMs: Date.now() - t0, statusCode: res.status, profile: 'rapid' });
        ttsErrors.push(`OpenAI TTS HTTP ${res.status}`);
      }
    } catch (err: any) {
      recordKeyUsage('openai', 'tts-1', openAiKey, estimateTokensFromStrings(cleanText, ''));
      recordAnswerAudit({ provider: 'openai', model: 'tts-1', durationMs: Date.now() - t0, statusCode: 500, profile: 'rapid' });
      ttsErrors.push(`OpenAI TTS ${err?.message || 'timeout'}`);
    }
  }

  // 2. Fallback Google Romanian TTS (only when network returns real audio bytes)
  const gT0 = Date.now();
  const chunks = splitSpeechChunks(cleanText, 175);
  const mp3Parts: Buffer[] = [];
  for (const chunk of chunks) {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=ro&client=tw-ob`;
    let res: Response;
    try {
      res = await fetch(ttsUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(12000),
      });
    } catch (netErr: any) {
      recordKeyUsage('google-tts', 'translate_tts', 'public', estimateTokensFromStrings(chunk, ''));
      recordAnswerAudit({ provider: 'google-tts', model: 'translate_tts-ro', durationMs: Date.now() - gT0, statusCode: 503, profile: 'rapid' });
      const prefix = ttsErrors.length > 0 ? `${ttsErrors.join(', ')}, ` : '';
      throw new Error(`${prefix}Google TTS eroare rețea (${netErr?.message || 'timeout'})`);
    }
    if (!res.ok) {
      recordKeyUsage('google-tts', 'translate_tts', 'public', estimateTokensFromStrings(chunk, ''));
      recordAnswerAudit({ provider: 'google-tts', model: 'translate_tts-ro', durationMs: Date.now() - gT0, statusCode: res.status, profile: 'rapid' });
      const prefix = ttsErrors.length > 0 ? `${ttsErrors.join(', ')}, ` : '';
      throw new Error(`${prefix}Google TTS HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 0) mp3Parts.push(buf);
  }

  if (mp3Parts.length === 0) {
    recordAnswerAudit({ provider: 'google-tts', model: 'translate_tts-ro', durationMs: Date.now() - gT0, statusCode: 502, profile: 'rapid' });
    const prefix = ttsErrors.length > 0 ? `${ttsErrors.join(', ')}, ` : '';
    throw new Error(`${prefix}niciun motor TTS nu a returnat audio real`);
  }

  if (mp3Parts.length === 1) {
    fs.writeFileSync(mp3Path, mp3Parts[0]);
  } else {
    const listLines: string[] = [];
    mp3Parts.forEach((part, idx) => {
      const p = path.join(tempDir, `part_${idx}.mp3`);
      fs.writeFileSync(p, part);
      listLines.push(`file '${p.replace(/'/g, "'\\''")}'`);
    });
    const listFile = path.join(tempDir, 'concat.txt');
    fs.writeFileSync(listFile, listLines.join('\n'));
    await execBinary('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'libmp3lame', '-b:a', '64k', mp3Path]);
  }

  recordKeyUsage('google-tts', 'translate_tts', 'public', estimateTokensFromStrings(cleanText, ''));
  recordAnswerAudit({ provider: 'google-tts', model: 'translate_tts-ro', durationMs: Date.now() - gT0, statusCode: 200, profile: 'rapid' });
  return { filePath: mp3Path, engine: 'Google Romanian TTS' };
}

async function probeDurationSeconds(mediaPath: string, fallbackSeconds: number = 3): Promise<number> {
  try {
    const { stdout } = await execBinary('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      mediaPath,
    ], 8000);
    const parsed = parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(1, Math.ceil(parsed));
    }
  } catch {}
  return fallbackSeconds;
}

/**
 * Generates a true WhatsApp PTT Voice Note (OGG/Opus) from text.
 */
export async function generateWhatsAppVoiceNote(
  text: string,
  aiClient: GoogleGenAI | null
): Promise<GeneratedAudioResult> {
  const cleanText = cleanTextForSpeech(text) || 'Salut! Mesaj audio trimis de Alexandru.';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa_audio_'));

  try {
    const { filePath: rawAudioPath, engine } = await generateRawSpeechFile(cleanText, tempDir, aiClient);
    const oggPath = path.join(tempDir, 'voice_note.ogg');

    try {
      await execBinary('ffmpeg', [
        '-y',
        '-i',
        rawAudioPath,
        '-vn',
        '-c:a',
        'libopus',
        '-b:a',
        '32k',
        '-vbr',
        'on',
        '-ar',
        '48000',
        '-ac',
        '1',
        '-application',
        'voip',
        oggPath,
      ]);

      const oggBuffer = fs.readFileSync(oggPath);
      const seconds = await probeDurationSeconds(oggPath, Math.max(2, Math.ceil(cleanText.length / 13)));
      return {
        buffer: oggBuffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true,
        seconds,
        engine,
      };
    } catch (ffmpegErr: any) {
      console.warn('[MEDIA_TTS] OGG/Opus transcode failed, falling back to audio/mpeg:', redactSecretsBeforeAi(String(ffmpegErr?.message || ffmpegErr)));
      const rawBuf = fs.readFileSync(rawAudioPath);
      const isWav = rawAudioPath.endsWith('.wav');
      return {
        buffer: rawBuf,
        mimetype: isWav ? 'audio/wav' : 'audio/mpeg',
        ptt: false,
        seconds: Math.max(2, Math.ceil(cleanText.length / 13)),
        engine,
      };
    }
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

function extractVideoTopic(promptText: string): string {
  const cleaned = promptText
    .replace(/@\s*alex(andru)?/gi, ' ')
    .replace(
      /\b(trimite|da-mi|dami|fa-mi|fami|vreau|un|o|mesaj|video|videoclip|clip|filmulet|filmuleț|film|cu|despre|pe|whatsapp|te|rog|sa|să|fie|pentru|mine|audio|sunet|voce)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned : 'cinematic neon city aesthetic';
}

/**
 * Generates an honest H.264 + AAC MP4 "video compus" from real generated photos + TTS voiceover.
 * Fails honestly with the exact component(s) and HTTP/error code(s) that failed.
 */
export async function generateWhatsAppVideoClip(options: {
  promptText: string;
  replyText: string;
  aiClient: GoogleGenAI | null;
  fetchImages: (query: string) => Promise<string[]>;
  fetchImageBuffer: (url: string, allowFallback?: boolean) => Promise<Buffer>;
  generateAiFrameBuffers?: (scenePrompts: string[]) => Promise<Array<{ buffer: Buffer; engine: string }>>;
  speechGeneratorFn?: (cleanText: string, tempDir: string) => Promise<{ filePath: string; engine: string }>;
  onImageError?: (err: string) => void;
  scenePrompts?: string[];
  allowFallbackVisuals?: boolean;
}): Promise<GeneratedVideoResult> {
  const {
    promptText,
    replyText,
    aiClient,
    fetchImages,
    fetchImageBuffer,
    generateAiFrameBuffers,
    speechGeneratorFn,
    onImageError,
    scenePrompts,
    allowFallbackVisuals = false,
  } = options;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa_video_'));
  const cleanSpeech = cleanTextForSpeech(replyText) || 'Salut! Iată mesajul tău video de la Alexandru.';
  const topic = extractVideoTopic(promptText);

  try {
    const searchTopic =
      Array.isArray(scenePrompts) && scenePrompts.length > 0 && scenePrompts[0]?.trim()
        ? scenePrompts[0].trim()
        : topic;

    const effectiveScenes = Array.isArray(scenePrompts) && scenePrompts.length > 0 ? scenePrompts : [searchTopic, topic];

    let capturedImageError = '';
    const recordImgErr = (msg: string) => {
      if (msg && !capturedImageError) capturedImageError = msg;
      onImageError?.(msg);
    };

    // Run real Speech TTS + AI Image Generation + Web Image discovery in parallel and collect ALL exact errors
    const [speechSettled, aiFramesSettled, fetchedUrlsSettled] = await Promise.allSettled([
      speechGeneratorFn
        ? speechGeneratorFn(cleanSpeech, tempDir)
        : generateRawSpeechFile(cleanSpeech, tempDir, aiClient),
      generateAiFrameBuffers ? generateAiFrameBuffers(effectiveScenes.slice(0, 3)) : Promise.resolve([]),
      fetchImages(searchTopic),
    ]);

    const speechResult = speechSettled.status === 'fulfilled' ? speechSettled.value : null;
    const speechError =
      speechSettled.status === 'rejected'
        ? String(speechSettled.reason?.message || speechSettled.reason || 'TTS eșuat')
        : '';

    const aiFrames = aiFramesSettled.status === 'fulfilled' ? aiFramesSettled.value : [];
    if (aiFramesSettled.status === 'rejected') {
      recordImgErr(String(aiFramesSettled.reason?.message || aiFramesSettled.reason || 'generare imagini eșuată'));
    }

    const fetchedUrls = fetchedUrlsSettled.status === 'fulfilled' ? fetchedUrlsSettled.value : [];
    if (fetchedUrlsSettled.status === 'rejected' && !capturedImageError) {
      recordImgErr(String(fetchedUrlsSettled.reason?.message || fetchedUrlsSettled.reason || 'imagini web eșuate'));
    }

    const framePaths: string[] = [];
    let visualEngine = '';

    // 1. Prefer real AI-generated frames first
    for (const item of aiFrames) {
      if (framePaths.length >= 4) break;
      try {
        const frameBuf = await sharp(item.buffer, { animated: false, limitInputPixels: 25_000_000 })
          .rotate()
          .flatten({ background: { r: 15, g: 23, b: 42 } })
          .resize(720, 720, { fit: 'cover', position: 'centre' })
          .jpeg({ quality: 88 })
          .toBuffer();
        const framePath = path.join(tempDir, `frame_${framePaths.length}.jpg`);
        fs.writeFileSync(framePath, frameBuf);
        framePaths.push(framePath);
        if (!visualEngine) visualEngine = item.engine;
      } catch (imgErr: any) {
        recordImgErr(`decodare imagine eșuată (${imgErr?.message || 'format invalid'})`);
      }
    }

    // 2. Supplement with real verified web frames if needed
    const candidateUrls = fetchedUrls.filter((u) => !String(u).toLowerCase().includes('pollinations.ai'));
    for (const url of candidateUrls.slice(0, 10)) {
      if (framePaths.length >= 4) break;
      try {
        const rawBuf = await fetchImageBuffer(url, false);
        const frameBuf = await sharp(rawBuf, { animated: false, limitInputPixels: 25_000_000 })
          .rotate()
          .flatten({ background: { r: 15, g: 23, b: 42 } })
          .resize(720, 720, { fit: 'cover', position: 'centre' })
          .jpeg({ quality: 88 })
          .toBuffer();
        const framePath = path.join(tempDir, `frame_${framePaths.length}.jpg`);
        fs.writeFileSync(framePath, frameBuf);
        framePaths.push(framePath);
        if (!visualEngine) visualEngine = 'Web Visuals';
      } catch (webErr: any) {
        if (!capturedImageError) recordImgErr(`imagine web eșuată (${webErr?.message || 'HTTP error'})`);
      }
    }

    // 3. Only use local fallback frames if explicitly opted-in; otherwise fail honestly with exact codes
    if (framePaths.length === 0 && allowFallbackVisuals) {
      for (let i = 0; i < 3; i++) {
        const themeForFrame = scenePrompts?.[i] || topic;
        const createdBuf = await createCustomFallbackImageJpeg({
          theme: themeForFrame,
          variant: i,
          width: 720,
          height: 720,
          aiClient,
        });
        const framePath = path.join(tempDir, `frame_${i}.jpg`);
        fs.writeFileSync(framePath, createdBuf);
        framePaths.push(framePath);
      }
      visualEngine = 'Card Vizual Local';
    }

    if (framePaths.length === 0) {
      const failures: string[] = [`imagini eșuate (${capturedImageError || 'niciun motor nu a returnat imagini valide'})`];
      if (!speechResult) {
        failures.push(`voce TTS eșuată (${speechError || 'eroare necunoscută'})`);
      }
      throw new Error(`Video compus negenerat: ${failures.join('; ')}`);
    }

    const audioDuration = speechResult
      ? Math.max(4, Math.min(45, await probeDurationSeconds(speechResult.filePath, 5)))
      : 5;

    // Build 320x320 JPEG thumbnail for WhatsApp preview
    const thumbBuf = await sharp(framePaths[0]).resize(320, 320, { fit: 'cover' }).jpeg({ quality: 75 }).toBuffer();
    const jpegThumbnail = thumbBuf.toString('base64');

    const outputMp4Path = path.join(tempDir, 'output.mp4');

    if (framePaths.length === 1) {
      const ffArgs: string[] = ['-y', '-loop', '1', '-i', framePaths[0]];
      if (speechResult) {
        ffArgs.push('-i', speechResult.filePath);
      }
      ffArgs.push(
        '-t',
        String(audioDuration),
        '-vf',
        'scale=800:800,crop=720:720:x=\'(iw-ow)/2+20*sin(t)\':y=\'(ih-oh)/2+20*cos(t)\',format=yuv420p',
        '-r',
        '24',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'stillimage'
      );
      if (speechResult) {
        ffArgs.push('-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-shortest');
      } else {
        ffArgs.push('-an');
      }
      ffArgs.push('-movflags', '+faststart', outputMp4Path);
      await execBinary('ffmpeg', ffArgs, 60000);
    } else {
      // Multi-frame slideshow synced across full audio duration
      const perFrame = Math.max(1.5, audioDuration / framePaths.length);
      const concatLines: string[] = [];
      for (const fp of framePaths) {
        concatLines.push(`file '${fp.replace(/'/g, "'\\''")}'`);
        concatLines.push(`duration ${perFrame.toFixed(2)}`);
      }
      // ffmpeg concat demuxer requires repeating the final image without duration
      concatLines.push(`file '${framePaths[framePaths.length - 1].replace(/'/g, "'\\''")}'`);
      const concatPath = path.join(tempDir, 'frames.txt');
      fs.writeFileSync(concatPath, concatLines.join('\n'));

      const ffArgs: string[] = ['-y', '-f', 'concat', '-safe', '0', '-i', concatPath];
      if (speechResult) {
        ffArgs.push('-i', speechResult.filePath);
      }
      ffArgs.push(
        '-t',
        String(audioDuration),
        '-vf',
        'scale=720:720,fps=24,format=yuv420p',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast'
      );
      if (speechResult) {
        ffArgs.push('-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-shortest');
      } else {
        ffArgs.push('-an');
      }
      ffArgs.push('-movflags', '+faststart', outputMp4Path);
      await execBinary('ffmpeg', ffArgs, 60000);
    }

    const mp4Buffer = fs.readFileSync(outputMp4Path);
    const finalSeconds = await probeDurationSeconds(outputMp4Path, audioDuration);
    const audioLabel = speechResult
      ? speechResult.engine
      : `fără audio TTS (${(speechError || 'indisponibil').slice(0, 60)})`;

    return {
      buffer: mp4Buffer,
      mimetype: 'video/mp4',
      jpegThumbnail,
      seconds: finalSeconds,
      width: 720,
      height: 720,
      engine: `video compus (FFmpeg H.264/AAC + ${audioLabel}${visualEngine ? ` + ${visualEngine}` : ''})`,
      composed: true,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}
