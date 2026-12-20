import dns from 'node:dns';
import net from 'node:net';

export interface LinkInspectionResult {
  url: string;
  finalUrl: string;
  ok: boolean;
  blocked?: boolean;
  statusCode?: number;
  contentType: string;
  kindLabel: string;
  title: string;
  siteName?: string;
  description: string;
  excerpt: string;
  byteLength: number;
  error?: string;
}

export interface LinkInspectorOptions {
  fetchFn?: typeof fetch;
  dnsLookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_REDIRECTS = 3;

function defaultDnsLookup(hostname: string): Promise<Array<{ address: string; family: number }>> {
  return dns.promises.lookup(hostname, { all: true, verbatim: true });
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const v4Mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4Mapped) {
    return isPrivateOrReservedIp(v4Mapped[1]);
  }

  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // Loopback
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local
    if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // Link-local
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export function extractHttpUrls(text: string, maxUrls: number = 2): string[] {
  const raw = String(text || '');
  if (!raw || !/https?:\/\//i.test(raw)) return [];
  const matches = raw.match(/https?:\/\/[^\s<>"'`)\]}]+/gi) || [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const m of matches) {
    // Strip trailing sentence punctuation cleanly
    const cleaned = m.replace(/[.,;:!?]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const normalized = parsed.toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= maxUrls) break;
    } catch {
      continue;
    }
  }

  return out;
}

export async function validateSafePublicUrl(
  rawUrl: string,
  dnsLookupFn: (hostname: string) => Promise<Array<{ address: string; family: number }>> = defaultDnsLookup
): Promise<{ ok: boolean; url?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, reason: 'URL invalid' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Doar linkurile http:// sau https:// sunt permise' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Linkurile cu credențiale în URL sunt blocate' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, reason: 'Lipște domeniul din URL' };
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata'
  ) {
    return { ok: false, reason: 'Accesul la adrese interne/locale este blocat' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, reason: 'Accesul la IP-uri private sau rezervate este blocat' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dnsLookupFn(hostname);
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, reason: 'Domeniul nu poate fi rezolvat DNS' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, reason: 'Domeniul indică spre o adresă privată/internă (blocat)' };
      }
    }
    return { ok: true, url: parsed };
  } catch (err: any) {
    return { ok: false, reason: `Eroare DNS: ${err?.code || err?.message || 'necunoscută'}` };
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    });
}

function extractMetaContent(html: string, names: string[]): string {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`, 'i');
    const m1 = html.match(re1);
    if (m1?.[1]?.trim()) return decodeHtmlEntities(m1[1].trim());
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`, 'i');
    const m2 = html.match(re2);
    if (m2?.[1]?.trim()) return decodeHtmlEntities(m2[1].trim());
  }
  return '';
}

function maskSecretsSnippet(raw: string): string {
  return String(raw || '')
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{25,}\b/g, '[TOKEN_ASCUNS]')
    .replace(/(AIza[A-Za-z0-9_-]{30,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,})/g, '[SECRET_ASCUNS]');
}

function classifyLinkKind(contentType: string, finalUrl: string, ogType?: string): string {
  const ct = contentType.toLowerCase();
  const u = finalUrl.toLowerCase();
  const og = (ogType || '').toLowerCase();

  if (ct.includes('pdf') || u.endsWith('.pdf')) return 'Document PDF';
  if (ct.startsWith('image/')) return 'Imagine';
  if (ct.startsWith('video/') || og.includes('video') || /youtube\.com\/watch|youtu\.be\/|tiktok\.com|vimeo\.com/i.test(u)) {
    return 'Videoclip / Pagină video';
  }
  if (ct.startsWith('audio/')) return 'Fișier audio';
  if (ct.includes('json')) return 'Date / API JSON';
  if (ct.includes('xml') || ct.includes('rss') || ct.includes('atom')) return 'Feed XML/RSS';
  if (ct.startsWith('text/plain') || ct.includes('markdown')) return 'Text simplu';
  if (ct.includes('html') || ct.includes('xhtml')) {
    if (og.includes('article')) return 'Articol Web';
    if (og.includes('product')) return 'Produs / Magazin';
    if (/github\.com\//i.test(u)) return 'Repository / Pagină GitHub';
    return 'Pagină Web';
  }
  return 'Fișier extern';
}

function extractReadableHtml(html: string): {
  title: string;
  siteName?: string;
  ogType?: string;
  description: string;
  excerpt: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
  const title = (ogTitle || (titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : '')).slice(0, 180);

  const siteName = extractMetaContent(html, ['og:site_name']) || undefined;
  const ogType = extractMetaContent(html, ['og:type']) || undefined;
  const description = extractMetaContent(html, ['og:description', 'description', 'twitter:description']).slice(0, 400);

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeHtmlEntities(stripped)
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  return {
    title,
    siteName: siteName?.slice(0, 80),
    ogType,
    description,
    excerpt: maskSecretsSnippet(text.slice(0, 1500)),
  };
}

async function readResponseUpToLimit(res: Response, maxBytes: number): Promise<{ buffer: Buffer; truncated: boolean }> {
  const body = res.body;
  if (!body || typeof body.getReader !== 'function') {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > maxBytes) {
      return { buffer: buf.subarray(0, maxBytes), truncated: true };
    }
    return { buffer: buf, truncated: false };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  return { buffer: Buffer.concat(chunks), truncated };
}

export async function inspectPublicLink(
  rawUrl: string,
  options: LinkInspectorOptions = {}
): Promise<LinkInspectionResult> {
  const fetchFn = options.fetchFn || globalThis.fetch;
  const dnsLookupFn = options.dnsLookupFn || defaultDnsLookup;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;

  let currentUrl = String(rawUrl || '').trim();
  const visited = new Set<string>();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await validateSafePublicUrl(currentUrl, dnsLookupFn);
    if (!check.ok || !check.url) {
      return {
        url: rawUrl,
        finalUrl: currentUrl,
        ok: false,
        blocked: true,
        contentType: '',
        kindLabel: 'Link blocat',
        title: '',
        description: '',
        excerpt: '',
        byteLength: 0,
        error: check.reason || 'URL blocat din motive de securitate',
      };
    }

    const normalizedUrl = check.url.toString();
    if (visited.has(normalizedUrl)) {
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: false,
        contentType: '',
        kindLabel: 'Link inaccesibil',
        title: '',
        description: '',
        excerpt: '',
        byteLength: 0,
        error: 'Buclă de redirecționări detectată',
      };
    }
    visited.add(normalizedUrl);

    let res: Response;
    try {
      res = await fetchFn(normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'AlexiaLinkInspector/1.0 (+https://alexia.local)',
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err: any) {
      const msg = String(err?.message || 'timeout');
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: false,
        contentType: '',
        kindLabel: 'Link inaccesibil',
        title: '',
        description: '',
        excerpt: '',
        byteLength: 0,
        error: msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout') ? 'Timeout la accesarea linkului' : maskSecretsSnippet(msg).slice(0, 140),
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return {
          url: rawUrl,
          finalUrl: normalizedUrl,
          ok: false,
          statusCode: res.status,
          contentType: '',
          kindLabel: 'Redirecționare',
          title: '',
          description: '',
          excerpt: '',
          byteLength: 0,
          error: `HTTP ${res.status} fără header Location`,
        };
      }
      if (hop === maxRedirects) {
        return {
          url: rawUrl,
          finalUrl: normalizedUrl,
          ok: false,
          statusCode: res.status,
          contentType: '',
          kindLabel: 'Redirecționare',
          title: '',
          description: '',
          excerpt: '',
          byteLength: 0,
          error: 'Prea multe redirecționări',
        };
      }
      try {
        currentUrl = new URL(location, normalizedUrl).toString();
      } catch {
        return {
          url: rawUrl,
          finalUrl: normalizedUrl,
          ok: false,
          statusCode: res.status,
          contentType: '',
          kindLabel: 'Redirecționare invalidă',
          title: '',
          description: '',
          excerpt: '',
          byteLength: 0,
          error: 'URL de redirecționare invalid',
        };
      }
      continue;
    }

    const contentType = String(res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const { buffer, truncated } = await readResponseUpToLimit(res, maxBytes);
    const kindLabel = classifyLinkKind(contentType, normalizedUrl);

    if (!res.ok) {
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: false,
        statusCode: res.status,
        contentType,
        kindLabel,
        title: '',
        description: '',
        excerpt: '',
        byteLength: buffer.length,
        error: `HTTP ${res.status}`,
      };
    }

    if (contentType.includes('html') || contentType.includes('xhtml')) {
      const html = buffer.toString('utf8');
      const parsedHtml = extractReadableHtml(html);
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: true,
        statusCode: res.status,
        contentType,
        kindLabel: classifyLinkKind(contentType, normalizedUrl, parsedHtml.ogType),
        title: maskSecretsSnippet(parsedHtml.title || check.url.hostname),
        siteName: parsedHtml.siteName ? maskSecretsSnippet(parsedHtml.siteName) : undefined,
        description: maskSecretsSnippet(parsedHtml.description),
        excerpt: parsedHtml.excerpt + (truncated ? ' …' : ''),
        byteLength: buffer.length,
      };
    }

    if (contentType.includes('json')) {
      const rawJson = buffer.toString('utf8');
      let summary = maskSecretsSnippet(rawJson.slice(0, 1200));
      let desc = 'Răspuns JSON';
      try {
        const obj = JSON.parse(rawJson);
        if (Array.isArray(obj)) {
          desc = `Listă JSON (${obj.length} elemente)`;
        } else if (obj && typeof obj === 'object') {
          const keys = Object.keys(obj).slice(0, 10);
          desc = `Obiect JSON (chei: ${keys.join(', ') || 'gol'})`;
        }
        summary = maskSecretsSnippet(JSON.stringify(obj, null, 2).slice(0, 1200));
      } catch {}
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: true,
        statusCode: res.status,
        contentType,
        kindLabel,
        title: check.url.hostname + check.url.pathname.slice(0, 50),
        description: desc,
        excerpt: summary + (truncated ? ' …' : ''),
        byteLength: buffer.length,
      };
    }

    if (contentType.startsWith('text/') || contentType.includes('xml')) {
      const text = maskSecretsSnippet(buffer.toString('utf8').replace(/\s+/g, ' ').trim());
      return {
        url: rawUrl,
        finalUrl: normalizedUrl,
        ok: true,
        statusCode: res.status,
        contentType,
        kindLabel,
        title: check.url.hostname + check.url.pathname.slice(0, 50),
        description: `Conținut text (${buffer.length} bytes)`,
        excerpt: text.slice(0, 1400) + (truncated ? ' …' : ''),
        byteLength: buffer.length,
      };
    }

    // Binary / non-text resources (PDF, image, video, audio, etc.) — report honestly without binary dump
    const contentLenHeader = Number(res.headers.get('content-length') || 0);
    const sizeBytes = contentLenHeader > 0 ? contentLenHeader : buffer.length;
    return {
      url: rawUrl,
      finalUrl: normalizedUrl,
      ok: true,
      statusCode: res.status,
      contentType,
      kindLabel,
      title: decodeURIComponent(check.url.pathname.split('/').filter(Boolean).pop() || check.url.hostname),
      description: `${kindLabel} (${contentType}, ${Math.max(1, Math.round(sizeBytes / 1024))} KB)`,
      excerpt: '',
      byteLength: sizeBytes,
    };
  }

  return {
    url: rawUrl,
    finalUrl: currentUrl,
    ok: false,
    contentType: '',
    kindLabel: 'Link inaccesibil',
    title: '',
    description: '',
    excerpt: '',
    byteLength: 0,
    error: 'Prea multe redirecționări',
  };
}

export async function inspectUrlsInMessage(
  text: string,
  options: LinkInspectorOptions & { maxUrls?: number } = {}
): Promise<LinkInspectionResult[]> {
  const urls = extractHttpUrls(text, options.maxUrls ?? 2);
  if (urls.length === 0) return [];
  return Promise.all(urls.map((u) => inspectPublicLink(u, options)));
}

export function formatLinkInspectionContext(results: LinkInspectionResult[]): string {
  if (!results || results.length === 0) return '';
  const blocks = results.map((r, idx) => {
    if (!r.ok) {
      return `[Link ${idx + 1}: ${r.url} — nu s-a putut citi (${r.error || 'eroare necunoscută'})]`;
    }
    const parts = [
      `[Link ${idx + 1} citit real]`,
      `URL: ${r.finalUrl}`,
      `Tip: ${r.kindLabel} (${r.contentType}, HTTP ${r.statusCode || 200})`,
      r.title ? `Titlu: ${r.title}` : '',
      r.siteName ? `Site: ${r.siteName}` : '',
      r.description ? `Descriere: ${r.description}` : '',
      r.excerpt ? `Extras conținut:\n${r.excerpt.slice(0, 900)}` : '',
    ].filter(Boolean);
    return parts.join('\n');
  });
  return `\n\n--- CONȚINUT REAL LINKURI DIN MESAJ (folosește-l ca să explici ce este și ce se află în link; nu inventa nimic) ---\n${blocks.join('\n\n')}`;
}

export function formatLinkInspectionFallbackReply(results: LinkInspectionResult[]): string {
  if (!results || results.length === 0) return '';
  return results
    .map((r) => {
      if (!r.ok) {
        return `🔗 Nu am putut accesa ${r.url}: ${r.error || 'eroare necunoscută'}.`;
      }
      const lines = [
        `🔗 ${r.kindLabel}${r.title ? ` — ${r.title}` : ''}`,
        r.siteName ? `Site: ${r.siteName}` : '',
        r.description ? `Pe scurt: ${r.description}` : '',
        r.excerpt ? `Extras: ${r.excerpt.slice(0, 380)}${r.excerpt.length > 380 ? '…' : ''}` : '',
      ].filter(Boolean);
      return lines.join('\n');
    })
    .join('\n\n');
}
