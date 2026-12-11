import sharp from 'sharp';

function escXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAnomalyMotifSvg(scpCode: string, cx: number, cy: number, accent: string, slot: number): string {
  const code = scpCode.toUpperCase();
  if (code.includes('173')) {
    return `
      <g opacity="0.9">
        <path d="M ${cx - 28} ${cy + 70} L ${cx - 18} ${cy - 42} Q ${cx} ${cy - 68} ${cx + 18} ${cy - 42} L ${cx + 28} ${cy + 70} Z" fill="rgba(245,158,11,0.12)" stroke="${accent}" stroke-width="2"/>
        <circle cx="${cx - 7}" cy="${cy - 34}" r="3.5" fill="${accent}"/>
        <circle cx="${cx + 7}" cy="${cy - 34}" r="3.5" fill="${accent}"/>
        <ellipse cx="${cx}" cy="${cy - 20}" rx="9" ry="4" fill="none" stroke="${accent}" stroke-width="1.5"/>
        <line x1="${cx - 48}" y1="${cy + 72}" x2="${cx + 48}" y2="${cy + 72}" stroke="${accent}" stroke-width="1.5" stroke-dasharray="4 4"/>
      </g>`;
  }
  if (code.includes('096')) {
    return `
      <g opacity="0.92">
        <rect x="${cx - 46}" y="${cy - 64}" width="92" height="128" fill="rgba(239,68,68,0.1)" stroke="#ef4444" stroke-width="1.8" stroke-dasharray="6 4"/>
        <rect x="${cx - 30}" y="${cy - 44}" width="60" height="22" fill="#05070B" stroke="#ef4444" stroke-width="1.4"/>
        <text x="${cx}" y="${cy - 29}" font-family="monospace" font-size="10" font-weight="bold" fill="#fca5a5" text-anchor="middle">SCRAMBLE REDACTED</text>
        <path d="M ${cx - 22} ${cy - 10} L ${cx} ${cy - 16} L ${cx + 22} ${cy - 10} L ${cx + 28} ${cy + 52} L ${cx - 28} ${cy + 52} Z" fill="rgba(239,68,68,0.14)" stroke="${accent}" stroke-width="1.5"/>
      </g>`;
  }
  if (code.includes('682')) {
    return `
      <g opacity="0.9">
        <path d="M ${cx - 86} ${cy + 26} Q ${cx - 42} ${cy - 36} ${cx} ${cy - 18} Q ${cx + 46} ${cy - 44} ${cx + 88} ${cy + 14} L ${cx + 66} ${cy + 44} L ${cx - 66} ${cy + 44} Z" fill="rgba(239,68,68,0.16)" stroke="${accent}" stroke-width="2"/>
        <line x1="${cx - 95}" y1="${cy + 48}" x2="${cx + 95}" y2="${cy + 48}" stroke="#22d3ee" stroke-width="2" stroke-dasharray="5 3"/>
        <circle cx="${cx + 52}" cy="${cy - 12}" r="4" fill="#ef4444"/>
      </g>`;
  }
  if (code.includes('079')) {
    return `
      <g opacity="0.95">
        <rect x="${cx - 56}" y="${cy - 46}" width="112" height="82" rx="6" fill="rgba(16,185,129,0.1)" stroke="${accent}" stroke-width="2"/>
        <rect x="${cx - 44}" y="${cy - 34}" width="88" height="54" fill="#05070B" stroke="rgba(16,185,129,0.5)" stroke-width="1"/>
        <polyline points="${cx - 36},${cy - 6} ${cx - 18},${cy - 22} ${cx - 4},${cy + 4} ${cx + 12},${cy - 20} ${cx + 36},${cy - 8}" fill="none" stroke="#10b981" stroke-width="2"/>
        <rect x="${cx - 64}" y="${cy + 42}" width="128" height="14" rx="3" fill="rgba(16,185,129,0.15)" stroke="${accent}" stroke-width="1.2"/>
      </g>`;
  }
  if (code.includes('3000')) {
    return `
      <g opacity="0.9">
        <path d="M ${cx - 95} ${cy + 22} C ${cx - 55} ${cy - 48}, ${cx - 10} ${cy + 58}, ${cx + 30} ${cy - 30} C ${cx + 58} ${cy - 64}, ${cx + 84} ${cy + 18}, ${cx + 95} ${cy - 10}" fill="none" stroke="#22d3ee" stroke-width="4" stroke-linecap="round"/>
        <circle cx="${cx + 30}" cy="${cy - 30}" r="22" fill="none" stroke="rgba(34,211,238,0.35)" stroke-width="1.5" stroke-dasharray="4 3"/>
        <circle cx="${cx + 30}" cy="${cy - 30}" r="44" fill="none" stroke="rgba(34,211,238,0.2)" stroke-width="1"/>
      </g>`;
  }
  if (code.includes('049')) {
    return `
      <g opacity="0.9">
        <circle cx="${cx}" cy="${cy - 24}" r="22" fill="rgba(245,158,11,0.14)" stroke="${accent}" stroke-width="2"/>
        <path d="M ${cx + 14} ${cy - 26} L ${cx + 52} ${cy - 14} L ${cx + 12} ${cy - 14} Z" fill="rgba(245,158,11,0.25)" stroke="${accent}" stroke-width="1.6"/>
        <path d="M ${cx - 32} ${cy + 62} L ${cx - 20} ${cy + 2} L ${cx + 20} ${cy + 2} L ${cx + 32} ${cy + 62} Z" fill="rgba(245,158,11,0.1)" stroke="${accent}" stroke-width="1.8"/>
      </g>`;
  }
  if (code.includes('999')) {
    return `
      <g opacity="0.92">
        <path d="M ${cx - 52} ${cy + 44} Q ${cx - 48} ${cy - 38} ${cx} ${cy - 40} Q ${cx + 52} ${cy - 38} ${cx + 52} ${cy + 44} Z" fill="rgba(251,146,60,0.26)" stroke="#fb923c" stroke-width="2.2"/>
        <circle cx="${cx - 14}" cy="${cy - 4}" r="4.5" fill="#fed7aa"/>
        <circle cx="${cx + 14}" cy="${cy - 4}" r="4.5" fill="#fed7aa"/>
      </g>`;
  }
  const rot = (slot * 25) % 90;
  return `
    <g transform="rotate(${rot} ${cx} ${cy})" opacity="0.9">
      <polygon points="${cx},${cy - 54} ${cx + 50},${cy} ${cx},${cy + 54} ${cx - 50},${cy}" fill="rgba(245,158,11,0.12)" stroke="${accent}" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="22" fill="none" stroke="${accent}" stroke-width="1.6" stroke-dasharray="5 3"/>
    </g>`;
}

export async function buildScpCameraFrameJpeg(params: {
  scpCode: string;
  scpTitle?: string;
  site: string;
  objectClass?: string;
  hume?: string;
  slot: number;
  width?: number;
  height?: number;
}): Promise<Buffer> {
  const w = params.width || 720;
  const h = params.height || 480;
  const slot = Math.abs(Math.floor(params.slot || 0)) % 4;
  const scpCode = escXml((params.scpCode || 'SCP-173').toUpperCase());
  const scpTitle = escXml(params.scpTitle || 'Anomalie Clasificată');
  const site = escXml(params.site || 'Site-19');
  const objClass = escXml(params.objectClass || 'Euclid');
  const hume = escXml(params.hume || '1.00 Hm');
  const utc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  const channels = [
    { name: 'CAM-01 · OPTIC CONȚINERE', accent: '#10b981', bg1: '#05080f', bg2: '#0b1420', badge: 'FEED LIVE' },
    { name: 'FLIR-02 · SCANNER TERMAL', accent: '#f59e0b', bg1: '#14080a', bg2: '#231015', badge: 'INFRAROȘU' },
    { name: 'KANT-03 · SENZOR HUME', accent: '#22d3ee', bg1: '#050c14', bg2: '#0a1826', badge: 'REALITATE' },
    { name: 'TAC-04 · PERIMETRU MTF', accent: '#ef4444', bg1: '#090a10', bg2: '#15121d', badge: 'TACTIC' },
  ];
  const ch = channels[slot];
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2) + 4;

  const gridLines: string[] = [];
  for (let gx = 60; gx < w; gx += 60) {
    gridLines.push(`<line x1="${gx}" y1="42" x2="${gx}" y2="${h - 42}" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>`);
  }
  for (let gy = 60; gy < h; gy += 60) {
    gridLines.push(`<line x1="20" y1="${gy}" x2="${w - 20}" y2="${gy}" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>`);
  }

  const slotExtraSvg =
    slot === 1
      ? `<circle cx="${cx}" cy="${cy}" r="96" fill="url(#thermalGlow)" opacity="0.85"/>`
      : slot === 2
      ? `<polyline points="48,${cy + 85} 140,${cy + 62} 220,${cy + 94} 310,${cy + 36} 390,${cy + 78} 480,${cy + 42} 570,${cy + 72} ${w - 48},${cy + 58}" fill="none" stroke="#22d3ee" stroke-width="2.2" opacity="0.85"/>`
      : slot === 3
      ? `<circle cx="${cx}" cy="${cy}" r="118" fill="none" stroke="rgba(239,68,68,0.28)" stroke-width="1.2" stroke-dasharray="6 4"/>
         <circle cx="${cx}" cy="${cy}" r="74" fill="none" stroke="rgba(245,158,11,0.3)" stroke-width="1.2"/>`
      : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${ch.bg1}"/>
        <stop offset="100%" stop-color="${ch.bg2}"/>
      </linearGradient>
      <radialGradient id="thermalGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="rgba(251,191,36,0.34)"/>
        <stop offset="55%" stop-color="rgba(239,68,68,0.18)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#bg)"/>
    ${gridLines.join('')}
    ${slotExtraSvg}

    <!-- Reticle Corners -->
    <path d="M 24 62 L 24 24 L 62 24" fill="none" stroke="${ch.accent}" stroke-width="2" opacity="0.75"/>
    <path d="M ${w - 62} 24 L ${w - 24} 24 L ${w - 24} 62" fill="none" stroke="${ch.accent}" stroke-width="2" opacity="0.75"/>
    <path d="M 24 ${h - 62} L 24 ${h - 24} L 62 ${h - 24}" fill="none" stroke="${ch.accent}" stroke-width="2" opacity="0.75"/>
    <path d="M ${w - 62} ${h - 24} L ${w - 24} ${h - 24} L ${w - 24} ${h - 62}" fill="none" stroke="${ch.accent}" stroke-width="2" opacity="0.75"/>

    <!-- Center Crosshair -->
    <line x1="${cx - 120}" y1="${cy}" x2="${cx + 120}" y2="${cy}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    <line x1="${cx}" y1="${cy - 95}" x2="${cx}" y2="${cy + 95}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>

    ${getAnomalyMotifSvg(scpCode, cx, cy, ch.accent, slot)}

    <!-- Top Telemetry Bar -->
    <text x="38" y="48" font-family="monospace" font-size="14" font-weight="bold" fill="${ch.accent}">${ch.name}</text>
    <text x="${w - 38}" y="48" font-family="monospace" font-size="12" fill="#cbd5e1" text-anchor="end">${utc}</text>

    <!-- Bottom Identification Strip -->
    <text x="38" y="${h - 48}" font-family="sans-serif" font-size="22" font-weight="bold" fill="#f8fafc">${scpCode} · ${scpTitle.slice(0, 34)}</text>
    <text x="38" y="${h - 28}" font-family="monospace" font-size="12" fill="#94a3b8">SECTOR: ${site} · CLASĂ: ${objClass.toUpperCase()} · KANT: ${hume} · ${ch.badge}</text>
  </svg>`;

  return await sharp(Buffer.from(svg))
    .resize(w, h)
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}
