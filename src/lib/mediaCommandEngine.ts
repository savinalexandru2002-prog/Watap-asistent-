import { GoogleGenAI } from '@google/genai';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { recordAnswerAudit, recordFactJournal } from './actionFactJournal.ts';
import { routeImageGeneration, ImageGenerationRouteResult } from './worldAiOrchestrator.ts';
import { generateWhatsAppVideoClip } from './mediaGenerator.ts';
import { evaluateSmartAlert, evaluateSmartRecovery } from './smartAlerts.ts';
import { formatRomaniaHour } from './romaniaClock.ts';
import { isKeyAvailable, learnRateLimitFromHeaders, recordKeyCooldown, recordKeyUsage } from './keyQuotaManager.ts';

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
  recoveryMessage?: string;
  recoveryPreviousState?: any;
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
  recoveryMessage?: string;
  recoveryPreviousState?: any;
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
  return Boolean(process.env.VIDEO_GEN_API_URL?.trim() && process.env.VIDEO_GEN_API_KEY?.trim());
}

async function callConfiguredRealVideoProvider(params: {
  prompt: string;
  sourcePhotoBuffer?: Buffer | null;
}): Promise<{
  ok: boolean;
  buffer?: Buffer | null;
  mimetype?: string;
  providerId: string;
  modelUsed: string;
  statusCode?: number;
  error?: string;
}> {
  const endpoint = String(process.env.VIDEO_GEN_API_URL || '').trim();
  const apiKey = String(process.env.VIDEO_GEN_API_KEY || '').trim();
  const modelId = String(process.env.VIDEO_GEN_MODEL || 'video-gen').trim();
  const providerId = 'video-gen';

  if (!isKeyAvailable(providerId, modelId, apiKey)) {
    return {
      ok: false,
      providerId,
      modelUsed: modelId,
      statusCode: 429,
      error: 'cheie în pauză/cotă',
    };
  }

  try {
    const body: Record<string, any> = {
      model: modelId,
      prompt: redactSecretsBeforeAi(params.prompt).slice(0, 800),
    };
    if (params.sourcePhotoBuffer && params.sourcePhotoBuffer.length > 256) {
      body.image_base64 = params.sourcePhotoBuffer.toString('base64');
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    const learned = learnRateLimitFromHeaders(providerId, modelId, apiKey, res.headers, res.status);
    recordKeyUsage(providerId, modelId, apiKey, Math.max(10, Math.ceil(params.prompt.length / 4)));

    if (!res.ok) {
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        recordKeyCooldown(
          providerId,
          modelId,
          apiKey,
          `HTTP ${res.status}`,
          learned.retryAfterSeconds ?? (res.status === 429 ? 60 : 300),
          res.headers?.get?.('retry-after')
        );
      }
      return {
        ok: false,
        providerId,
        modelUsed: modelId,
        statusCode: res.status,
        error: `HTTP ${res.status}`,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('video/')) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 1024) {
        return {
          ok: true,
          buffer: buf,
          mimetype: contentType.split(';')[0] || 'video/mp4',
          providerId,
          modelUsed: modelId,
          statusCode: res.status || 200,
        };
      }
    } else {
      const json: any = await res.json().catch(() => null);
      const b64 = json?.video_base64 || json?.data?.[0]?.b64_json || json?.b64_mp4;
      if (typeof b64 === 'string' && b64.length > 500) {
        return {
          ok: true,
          buffer: Buffer.from(b64, 'base64'),
          mimetype: 'video/mp4',
          providerId,
          modelUsed: modelId,
          statusCode: res.status || 200,
        };
      }
    }

    return {
      ok: false,
      providerId,
      modelUsed: modelId,
      statusCode: 502,
      error: 'răspuns video invalid',
    };
  } catch (err: any) {
    recordKeyUsage(providerId, modelId, apiKey, Math.max(5, Math.ceil(params.prompt.length / 4)));
    return {
      ok: false,
      providerId,
      modelUsed: modelId,
      statusCode: 500,
      error: redactSecretsBeforeAi(err?.message || 'eroare rețea video'),
    };
  }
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
  const usedDefaultRouter = !deps.imageGenerator;
  const genFn = deps.imageGenerator || routeImageGeneration;
  const imgRes = await genFn({ prompt: safeDesc, width: 1024, height: 1024, ai: deps.ai || null });
  const durationMs = Date.now() - t0;

  if (imgRes.ok && imgRes.buffer) {
    const provider = imgRes.providerId || 'poze';
    const model = imgRes.modelUsed || 'poze';
    const recovery = evaluateSmartRecovery({ scope: 'media_photo', summary: `Generarea de poze a revenit (${provider}).`, now: nowFn() });
    // routeImageGeneration already records the audit entry when used directly; avoid double logging
    if (!usedDefaultRouter) {
      recordAnswerAudit({ provider, model, durationMs, statusCode: 200, profile: 'poze' });
    }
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
      recoveryMessage: recovery.shouldNotify ? recovery.message : undefined,
      recoveryPreviousState: recovery.shouldNotify ? recovery.previousState : undefined,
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
  if (!usedDefaultRouter || !imgRes.attemptsLog?.length) {
    recordAnswerAudit({
      provider: lastAttempt?.providerId || 'poze',
      model: 'image-gen',
      durationMs,
      statusCode: codeNum,
      profile: 'poze',
    });
  }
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
 * 1. If a real video provider is configured (VIDEO_GEN_API_URL + VIDEO_GEN_API_KEY) or injected in tests,
 *    calls it with per-key quota/cooldowns and labels 'video real'.
 * 2. Otherwise (or if real video provider fails/quota is down), creates an honest composed MP4
 *    from generated image(s) or owner photo, ALWAYS labeled 'video compus'.
 * Writes EXACTLY ONE recordAnswerAudit entry per generation.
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
  let realVideoFailStatus: number | null = null;
  let realVideoFailProvider: string | null = null;
  if (deps.realVideoGenerator || isRealVideoProviderConfigured()) {
    try {
      const realRes = deps.realVideoGenerator
        ? await deps.realVideoGenerator({ prompt: effectiveDesc, sourcePhotoBuffer })
        : await callConfiguredRealVideoProvider({ prompt: effectiveDesc, sourcePhotoBuffer });
      if (realRes && realRes.ok && realRes.buffer) {
        const durationMs = Date.now() - t0;
        const provider = realRes.providerId || 'video-gen';
        const model = realRes.modelUsed || 'video-model';
        const recovery = evaluateSmartRecovery({ scope: 'media_video', summary: `Generarea video a revenit (${provider}).`, now: nowFn() });
        recordAnswerAudit({ provider, model, durationMs, statusCode: realRes.statusCode || 200, profile: 'poze' });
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
          recoveryMessage: recovery.shouldNotify ? recovery.message : undefined,
          recoveryPreviousState: recovery.shouldNotify ? recovery.previousState : undefined,
        };
      }
      if (realRes && !realRes.ok) {
        const failCode = realRes.statusCode || 503;
        const provName = realRes.providerId || 'video-gen';
        realVideoFailStatus = failCode;
        realVideoFailProvider = provName;
        realVideoFailNote = ` (furnizor video real ${provName} indisponibil: HTTP ${failCode})`;
        recordFactJournal('Media', 'video:real-eroare', `${provName} HTTP ${failCode}: ${redactSecretsBeforeAi(realRes.error || 'indisponibil').slice(0, 160)}`);
      }
    } catch (err: any) {
      const safeErr = redactSecretsBeforeAi(err?.message || 'eroare').slice(0, 160);
      realVideoFailStatus = 502;
      realVideoFailProvider = 'video-gen';
      realVideoFailNote = ` (eroare video real: ${safeErr})`;
      recordFactJournal('Media', 'video:real-eroare', `excepție video real: ${safeErr}`);
    }
  }

  // 2. Honest fallback: video compus from generated frame(s) or owner photo (NEVER pretends to be AI video)
  const usedDefaultRouter = !deps.imageGenerator;
  const genFn = deps.imageGenerator || routeImageGeneration;
  const framesCollected: Array<{ buffer: Buffer; engine: string }> = [];
  let frameError = '';
  let lastStatus = realVideoFailStatus ?? 503;
  let lastProvider = 'poze';
  let frameAlreadyAudited = false;

  if (sourcePhotoBuffer && sourcePhotoBuffer.length > 256) {
    framesCollected.push({ buffer: sourcePhotoBuffer, engine: 'Poză trimisă de proprietar' });
    lastProvider = 'Poză proprietar';
    lastStatus = 200;
  } else {
    const img1 = await genFn({ prompt: effectiveDesc, width: 1024, height: 1024, ai: deps.ai || null });
    frameAlreadyAudited = usedDefaultRouter && Boolean(img1.attemptsLog?.length || img1.ok);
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
    if (!frameAlreadyAudited) {
      recordAnswerAudit({ provider: lastProvider, model: 'video-compus', durationMs, statusCode: lastStatus, profile: 'poze' });
    }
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
      const recovery = evaluateSmartRecovery({ scope: 'media_video', summary: `Generarea de video compus a revenit (${lastProvider}).`, now: nowFn() });
      // Write exactly ONE audit entry per video generation when routeImageGeneration hasn't already written one
      if (!frameAlreadyAudited) {
        recordAnswerAudit({
          provider: lastProvider,
          model: 'video compus (MP4)',
          durationMs,
          statusCode: 200,
          profile: 'poze',
        });
      }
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
        caption: `🎞️ ${clip.engine} (nu este video AI real${realVideoFailNote}) · cadru: ${framesCollected[0].engine} · ${durationMs}ms\nDescriere: ${effectiveDesc.slice(0, 180)}`,
        recoveryMessage: recovery.shouldNotify ? recovery.message : undefined,
        recoveryPreviousState: recovery.shouldNotify ? recovery.previousState : undefined,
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
    if (!frameAlreadyAudited) {
      recordAnswerAudit({ provider: lastProvider, model: 'video-compus', durationMs, statusCode: 500, profile: 'poze' });
    }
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
