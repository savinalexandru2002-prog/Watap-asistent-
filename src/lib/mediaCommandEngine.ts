import { GoogleGenAI } from '@google/genai';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { recordAnswerAudit, recordFactJournal } from './actionFactJournal.ts';
import { routeImageGeneration, ImageGenerationRouteResult } from './worldAiOrchestrator.ts';
import { generateWhatsAppVideoClip } from './mediaGenerator.ts';
import { evaluateSmartAlert, evaluateSmartRecovery } from './smartAlerts.ts';
import { formatRomaniaHour } from './romaniaClock.ts';

export interface MediaPhotoResult {
  ok: boolean;
  buffer: Buffer | null;
  mimetype: string;
  providerId: string;
  modelUsed: string;
  durationMs: number;
  statusCode: number;
  caption: string;
  error?: string;
  alertMessage?: string;
}

export interface MediaVideoResult {
  ok: boolean;
  buffer: Buffer | null;
  mimetype: string;
  kind: 'video_real' | 'video_compus';
  label: string;
  providerId: string;
  modelUsed: string;
  durationMs: number;
  statusCode: number;
  caption: string;
  error?: string;
  alertMessage?: string;
}

export interface MediaCommandDeps {
  ai?: GoogleGenAI | null;
  imageGenerator?: (params: { prompt: string; width?: number; height?: number; ai?: GoogleGenAI | null }) => Promise<ImageGenerationRouteResult>;
  realVideoGenerator?: (params: { prompt: string; sourcePhotoBuffer?: Buffer | null }) => Promise<{
    ok: boolean;
    buffer?: Buffer | null;
    mimetype?: string;
    providerId?: string;
    modelUsed?: string;
    statusCode?: number;
    error?: string;
  } | null>;
  now?: () => Date;
}

export function isRealVideoProviderConfigured(): boolean {
  return Boolean(process.env.VIDEO_GEN_API_URL && process.env.VIDEO_GEN_API_KEY);
}

export async function generateOwnerPhoto(
  rawDescription: string,
  deps: MediaCommandDeps = {}
): Promise<MediaPhotoResult> {
  const safeDesc = redactSecretsBeforeAi(String(rawDescription || '').trim()).slice(0, 600);
  const nowFn = deps.now || (() => new Date());
  if (!safeDesc) {
    return {
      ok: false,
      buffer: null,
      mimetype: 'image/jpeg',
      providerId: 'none',
      modelUsed: 'none',
      durationMs: 0,
      statusCode: 400,
      caption: 'Folosește: /poza <descriere> (ex: /poza clasa Alexiei cu Bau și Remy în bănci, luminițe și ninsoare).',
      error: 'descriere goală',
    };
  }

  const t0 = Date.now();
  const genFn = deps.imageGenerator || routeImageGeneration;
  const imgRes = await genFn({ prompt: safeDesc, width: 1024, height: 1024, ai: deps.ai || null });
  const durationMs = Date.now() - t0;

  if (imgRes.ok && imgRes.buffer) {
    const provider = imgRes.providerId || 'poze';
    const model = imgRes.modelUsed || 'poze';
    evaluateSmartRecovery({ scope: 'media_photo', summary: `Generarea de poze a revenit (${provider}).`, now: nowFn() });
    recordAnswerAudit({ provider, model, durationMs, statusCode: 200, profile: 'poze' });
    recordFactJournal('Media', 'poza:ok', `Poză generată via ${provider} (${durationMs}ms, descriere ${safeDesc.length} ch).`);
    return {
      ok: true,
      buffer: imgRes.buffer,
      mimetype: imgRes.mimetype || 'image/jpeg',
      providerId: provider,
      modelUsed: model,
      durationMs,
      statusCode: 200,
      caption: `🖼️ Poză generată (${provider} · ${model}, ${durationMs}ms)\nDescriere: ${safeDesc.slice(0, 180)}`,
    };
  }

  const lastAttempt = imgRes.attemptsLog?.[imgRes.attemptsLog.length - 1];
  const codeNum = lastAttempt?.status || 503;
  const codeStr = `HTTP ${codeNum}`;
  const errText = redactSecretsBeforeAi(imgRes.error || codeStr).slice(0, 200);
  const hour = formatRomaniaHour(nowFn());

  const alertEv = evaluateSmartAlert({
    scope: 'media_photo',
    causeKey: `${lastAttempt?.providerId || 'poze'}:${codeStr}`,
    code: codeStr,
    whatBroke: errText,
    whatOwnerCanDo: 'Verifică cota cheilor foto din profilul „poze” sau încearcă mai târziu.',
    now: nowFn(),
  });
  recordAnswerAudit({
    provider: lastAttempt?.providerId || 'poze',
    model: 'image-gen',
    durationMs,
    statusCode: codeNum,
    profile: 'poze',
  });
  recordFactJournal('Media', 'poza:eroare', `${codeStr} la ${hour}: ${errText}`);

  return {
    ok: false,
    buffer: null,
    mimetype: 'image/jpeg',
    providerId: lastAttempt?.providerId || 'poze',
    modelUsed: 'image-gen',
    durationMs,
    statusCode: codeNum,
    caption: `⚠️ Poză negenerată la ${hour} (${codeStr}): ${errText}`,
    error: errText,
    alertMessage: alertEv.shouldNotify ? alertEv.message : undefined,
  };
}

/**
 * Generates a short video for the owner:
 * 1. If a real video provider is configured (or injected in tests), calls it and labels 'video real'.
 * 2. Otherwise (or if real video provider fails/quota is down), creates an honest composed MP4
 *    from generated image(s) / owner photo, ALWAYS labeled 'video compus'.
 */
export async function generateOwnerVideo(
  rawDescription: string,
  sourcePhotoBuffer?: Buffer | null,
  deps: MediaCommandDeps = {}
): Promise<MediaVideoResult> {
  const safeDesc = redactSecretsBeforeAi(String(rawDescription || '').trim()).slice(0, 600);
  const nowFn = deps.now || (() => new Date());
  if (!safeDesc && !sourcePhotoBuffer) {
    return {
      ok: false,
      buffer: null,
      mimetype: 'video/mp4',
      kind: 'video_compus',
      label: 'video compus',
      providerId: 'none',
      modelUsed: 'none',
      durationMs: 0,
      statusCode: 400,
      caption: 'Folosește: /video <descriere> (ex: /video clasa Alexiei cu Bau și Remy în bănci care fac cu mâna, luminițe și ninsoare).',
      error: 'descriere goală',
    };
  }

  const effectiveDesc = safeDesc || 'animație scurtă din poza trimisă de proprietar';
  const t0 = Date.now();

  // 1. Real video provider path (only if explicitly configured or injected)
  let realVideoFailNote = '';
  if (deps.realVideoGenerator || isRealVideoProviderConfigured()) {
    try {
      const realRes = deps.realVideoGenerator
        ? await deps.realVideoGenerator({ prompt: effectiveDesc, sourcePhotoBuffer })
        : null;
      if (realRes && realRes.ok && realRes.buffer) {
        const durationMs = Date.now() - t0;
        const provider = realRes.providerId || 'video-provider';
        const model = realRes.modelUsed || 'video-model';
        evaluateSmartRecovery({ scope: 'media_video', summary: `Generarea video a revenit (${provider}).`, now: nowFn() });
        recordAnswerAudit({ provider, model, durationMs, statusCode: 200, profile: 'poze' });
        recordFactJournal('Media', 'video:real', `Video real generat via ${provider} (${durationMs}ms).`);
        return {
          ok: true,
          buffer: realRes.buffer,
          mimetype: realRes.mimetype || 'video/mp4',
          kind: 'video_real',
          label: 'video real',
          providerId: provider,
          modelUsed: model,
          durationMs,
          statusCode: 200,
          caption: `🎬 Video real generat (${provider} · ${model}, ${durationMs}ms)\nDescriere: ${effectiveDesc.slice(0, 180)}`,
        };
      }
      if (realRes && !realRes.ok) {
        realVideoFailNote = ` (furnizor video real indisponibil: ${realRes.statusCode ? `HTTP ${realRes.statusCode}` : redactSecretsBeforeAi(realRes.error || 'eroare')})`;
      }
    } catch (err: any) {
      realVideoFailNote = ` (eroare video real: ${redactSecretsBeforeAi(err?.message || 'eroare')})`;
    }
  }

  // 2. Honest fallback: video compus from generated frame(s) or owner photo (NEVER pretends to be AI video)
  const genFn = deps.imageGenerator || routeImageGeneration;
  const framesCollected: Array<{ buffer: Buffer; engine: string }> = [];
  let frameError = '';
  let lastStatus = 503;
  let lastProvider = 'poze';

  if (sourcePhotoBuffer && sourcePhotoBuffer.length > 256) {
    framesCollected.push({ buffer: sourcePhotoBuffer, engine: 'Poză trimisă de proprietar' });
  } else {
    const img1 = await genFn({ prompt: effectiveDesc, width: 1024, height: 1024, ai: deps.ai || null });
    if (img1.ok && img1.buffer) {
      framesCollected.push({ buffer: img1.buffer, engine: `${img1.providerId || 'poze'} / ${img1.modelUsed || 'poze'}` });
      lastProvider = img1.providerId || 'poze';
      lastStatus = 200;
    } else {
      const last = img1.attemptsLog?.[img1.attemptsLog.length - 1];
      lastStatus = last?.status || 503;
      lastProvider = last?.providerId || 'poze';
      frameError = redactSecretsBeforeAi(img1.error || `HTTP ${lastStatus}`);
    }
  }

  if (framesCollected.length === 0) {
    const durationMs = Date.now() - t0;
    const hour = formatRomaniaHour(nowFn());
    const codeStr = `HTTP ${lastStatus}`;
    const alertEv = evaluateSmartAlert({
      scope: 'media_video',
      causeKey: `${lastProvider}:${codeStr}`,
      code: codeStr,
      whatBroke: frameError || 'Nu s-a putut genera niciun cadru pentru video compus.',
      whatOwnerCanDo: 'Configurează un furnizor video real sau verifică cota foto din profilul „poze”.',
      now: nowFn(),
    });
    recordAnswerAudit({ provider: lastProvider, model: 'video-compus', durationMs, statusCode: lastStatus, profile: 'poze' });
    recordFactJournal('Media', 'video:eroare', `${codeStr} la ${hour}: ${frameError}`);
    return {
      ok: false,
      buffer: null,
      mimetype: 'video/mp4',
      kind: 'video_compus',
      label: 'video compus',
      providerId: lastProvider,
      modelUsed: 'video-compus',
      durationMs,
      statusCode: lastStatus,
      caption: `⚠️ Video negenerat la ${hour} (${codeStr}): ${frameError}${realVideoFailNote}`,
      error: frameError,
      alertMessage: alertEv.shouldNotify ? alertEv.message : undefined,
    };
  }

  try {
    const clip = await generateWhatsAppVideoClip({
      promptText: effectiveDesc,
      replyText: effectiveDesc.slice(0, 120),
      aiClient: deps.ai || null,
      fetchImages: async () => [],
      fetchImageBuffer: async () => framesCollected[0].buffer,
      generateAiFrameBuffers: async () => framesCollected,
      allowFallbackVisuals: false,
      scenePrompts: [effectiveDesc],
    });
    const durationMs = Date.now() - t0;
    if (clip && clip.buffer) {
      evaluateSmartRecovery({ scope: 'media_video', summary: `Generarea de video compus a revenit (${lastProvider}).`, now: nowFn() });
      recordAnswerAudit({
        provider: lastProvider,
        model: 'video compus (MP4)',
        durationMs,
        statusCode: 200,
        profile: 'poze',
      });
      recordFactJournal('Media', 'video:compus', `Video compus creat din ${framesCollected.length} cadru(e) (${durationMs}ms).`);
      return {
        ok: true,
        buffer: clip.buffer,
        mimetype: clip.mimetype || 'video/mp4',
        kind: 'video_compus',
        label: 'video compus',
        providerId: lastProvider,
        modelUsed: 'video compus (MP4)',
        durationMs,
        statusCode: 200,
        caption: `🎞️ Video compus (nu este video AI real${realVideoFailNote}) · cadru: ${framesCollected[0].engine} · ${durationMs}ms\nDescriere: ${effectiveDesc.slice(0, 180)}`,
      };
    }
    throw new Error('ffmpeg/encoder nu a produs buffer video');
  } catch (err: any) {
    const durationMs = Date.now() - t0;
    const hour = formatRomaniaHour(nowFn());
    const errText = redactSecretsBeforeAi(err?.message || 'eroare compunere MP4').slice(0, 180);
    const alertEv = evaluateSmartAlert({
      scope: 'media_video',
      causeKey: `composer:500`,
      code: 'HTTP 500',
      whatBroke: errText,
      whatOwnerCanDo: 'Verifică disponibilitatea ffmpeg pe server sau trimite din nou comanda.',
      now: nowFn(),
    });
    recordAnswerAudit({ provider: lastProvider, model: 'video-compus', durationMs, statusCode: 500, profile: 'poze' });
    return {
      ok: false,
      buffer: null,
      mimetype: 'video/mp4',
      kind: 'video_compus',
      label: 'video compus',
      providerId: lastProvider,
      modelUsed: 'video-compus',
      durationMs,
      statusCode: 500,
      caption: `⚠️ Video compus eșuat la ${hour} (HTTP 500): ${errText}`,
      error: errText,
      alertMessage: alertEv.shouldNotify ? alertEv.message : undefined,
    };
  }
}
