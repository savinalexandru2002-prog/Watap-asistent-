import { getSetting, setSetting } from '../db/settings.ts';
import { redactSecretsBeforeAi } from './secretRedactor.ts';
import { getRomaniaClockSnapshot } from './romaniaClock.ts';

const REPORTS_DB_KEY = 'electrician_daily_reports_v1';

export interface ElectricianMaterialItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
}

export interface ElectricianPhotoItem {
  id: string;
  caption: string;
  mimeType: string;
  dataUrl: string; // bounded base64 data URL (owner-attached)
  addedAt: string;
}

export interface ElectricianReport {
  id: string;
  number: number;
  date: string; // YYYY-MM-DD (Romania)
  beneficiary: string;
  location: string;
  workers: string[]; // one worker per row
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  preparedBy: string;
  materials: ElectricianMaterialItem[];
  observations: string;
  photos: ElectricianPhotoItem[];
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ElectricianPhotoItemWithKey extends ElectricianPhotoItem {
  idempotencyKey?: string;
}

let reports: ElectricianReport[] = [];
let nextReportNumber = 1;
const deletedReportIds = new Set<string>();

function cleanText(raw: unknown, maxLen: number = 220): string {
  return redactSecretsBeforeAi(String(raw ?? '')).trim().slice(0, maxLen);
}

function cleanWorkers(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((w) => cleanText(w, 80))
      .filter(Boolean)
      .slice(0, 30);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n|,/)
      .map((w) => cleanText(w, 80))
      .filter(Boolean)
      .slice(0, 30);
  }
  return [];
}

function cleanMaterials(raw: unknown): ElectricianMaterialItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((m: any) => ({
      id: typeof m?.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 40) : `mat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanText(m?.name, 100),
      quantity: cleanText(m?.quantity, 24),
      unit: cleanText(m?.unit || 'buc', 24),
    }))
    .filter((m) => m.name.length > 0)
    .slice(0, 80);
}

function cleanPhotos(raw: unknown): ElectricianPhotoItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p: any) => p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/') && p.dataUrl.length <= 2_500_000)
    .map((p: any) => {
      const item: ElectricianPhotoItemWithKey = {
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 40) : `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        caption: cleanText(p.caption, 140),
        mimeType: cleanText(p.mimeType || 'image/jpeg', 40),
        dataUrl: p.dataUrl,
        addedAt: typeof p.addedAt === 'string' ? p.addedAt : new Date().toISOString(),
      };
      if (typeof p.idempotencyKey === 'string' && p.idempotencyKey.trim()) {
        item.idempotencyKey = p.idempotencyKey.trim().slice(0, 80);
      }
      return item;
    })
    .slice(0, 12);
}

function cleanPhotosStrict(raw: unknown): ElectricianPhotoItem[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error('Lista de poze trebuie să fie un array.');
  }
  if (raw.length > 12) {
    throw new Error('Un raport poate avea cel mult 12 poze.');
  }
  return raw.map((p: any, idx: number) => {
    if (!p || typeof p.dataUrl !== 'string' || !p.dataUrl.startsWith('data:image/')) {
      throw new Error(`Poza #${idx + 1} are format invalid (așteptat data:image/...).`);
    }
    if (p.dataUrl.length > 2_500_000) {
      throw new Error(`Poza #${idx + 1} este prea mare (maxim ~1.8 MB / 2.5M caractere).`);
    }
    const item: ElectricianPhotoItemWithKey = {
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 40) : `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      caption: cleanText(p.caption, 140),
      mimeType: cleanText(p.mimeType || 'image/jpeg', 40),
      dataUrl: p.dataUrl,
      addedAt: typeof p.addedAt === 'string' ? p.addedAt : new Date().toISOString(),
    };
    if (typeof p.idempotencyKey === 'string' && p.idempotencyKey.trim()) {
      item.idempotencyKey = p.idempotencyKey.trim().slice(0, 80);
    }
    return item;
  });
}

let lastPersistOk = true;

async function persistReports(): Promise<boolean> {
  try {
    const ok = await setSetting(REPORTS_DB_KEY, JSON.stringify({ nextReportNumber, reports: reports.slice(0, 200) }));
    lastPersistOk = Boolean(ok);
    return lastPersistOk;
  } catch {
    lastPersistOk = false;
    return false;
  }
}

export function wasLastReportPersistOk(): boolean {
  return lastPersistOk;
}

export function resetElectricianReportsForTest(): void {
  reports = [];
  nextReportNumber = 1;
  deletedReportIds.clear();
  lastPersistOk = true;
}

export async function initElectricianReports(): Promise<number> {
  try {
    const raw = await getSetting(REPORTS_DB_KEY);
    if (!raw) return reports.length;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.reports)) {
      const dbReports: ElectricianReport[] = parsed.reports.slice(0, 200).map((r: any) => ({
        id: String(r.id || `rep-${r.number || Date.now()}`),
        number: Number(r.number || 1),
        date: cleanText(r.date, 20),
        beneficiary: cleanText(r.beneficiary, 120),
        location: cleanText(r.location, 160),
        workers: cleanWorkers(r.workers),
        startTime: cleanText(r.startTime, 10),
        endTime: cleanText(r.endTime, 10),
        preparedBy: cleanText(r.preparedBy, 100),
        materials: cleanMaterials(r.materials),
        observations: cleanText(r.observations, 800),
        photos: cleanPhotos(r.photos),
        ...(typeof r.idempotencyKey === 'string' && r.idempotencyKey.trim()
          ? { idempotencyKey: r.idempotencyKey.trim().slice(0, 80) }
          : {}),
        createdAt: String(r.createdAt || new Date().toISOString()),
        updatedAt: String(r.updatedAt || new Date().toISOString()),
      }));
      const existingIds = new Set(reports.map((r) => r.id));
      for (const dbRep of dbReports) {
        if (!existingIds.has(dbRep.id) && !deletedReportIds.has(dbRep.id)) {
          reports.push(dbRep);
          existingIds.add(dbRep.id);
        }
      }
      reports = reports.slice(0, 200);
      const maxNum = reports.reduce((acc, r) => Math.max(acc, r.number), 0);
      nextReportNumber = Math.max(nextReportNumber, Number(parsed.nextReportNumber || 1), maxNum + 1);
      return reports.length;
    }
  } catch {}
  return reports.length;
}

export function listElectricianReports(): ElectricianReport[] {
  return [...reports].sort((a, b) => b.number - a.number);
}

export function getElectricianReportByNumberOrId(numOrId: number | string): ElectricianReport | null {
  const num = Number(numOrId);
  if (Number.isFinite(num) && num > 0) {
    return reports.find((r) => r.number === Math.trunc(num)) || null;
  }
  const idStr = String(numOrId || '').trim();
  return reports.find((r) => r.id === idStr) || null;
}

export async function createElectricianReportWithStatus(
  input: Partial<ElectricianReport> & { idempotencyKey?: string } = {}
): Promise<{ report: ElectricianReport; persistOk: boolean; deduplicated: boolean }> {
  const idemKey = typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
    ? input.idempotencyKey.trim().slice(0, 80)
    : undefined;
  if (idemKey) {
    const existing = reports.find((r) => r.idempotencyKey === idemKey);
    if (existing) {
      return { report: { ...existing }, persistOk: lastPersistOk, deduplicated: true };
    }
  }
  const validatedPhotos = input.photos !== undefined ? cleanPhotosStrict(input.photos) : [];
  const todayRo = getRomaniaClockSnapshot().dateKey;
  const nowIso = new Date().toISOString();
  const num = nextReportNumber++;
  const report: ElectricianReport = {
    id: `rep-${num}-${Date.now().toString(36)}`,
    number: num,
    date: cleanText(input.date || todayRo, 20) || todayRo,
    beneficiary: cleanText(input.beneficiary, 120),
    location: cleanText(input.location, 160),
    workers: cleanWorkers(input.workers),
    startTime: cleanText(input.startTime || '08:00', 10),
    endTime: cleanText(input.endTime || '16:30', 10),
    preparedBy: cleanText(input.preparedBy || 'Alexandru', 100),
    materials: cleanMaterials(input.materials),
    observations: cleanText(input.observations, 800),
    photos: validatedPhotos,
    ...(idemKey ? { idempotencyKey: idemKey } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  reports.unshift(report);
  reports = reports.slice(0, 200);
  const persistOk = await persistReports();
  return { report: { ...report }, persistOk, deduplicated: false };
}

export async function createElectricianReport(
  input: Partial<ElectricianReport> & { idempotencyKey?: string } = {}
): Promise<ElectricianReport> {
  const { report } = await createElectricianReportWithStatus(input);
  return report;
}

export async function updateElectricianReportWithStatus(
  numOrId: number | string,
  patch: Partial<ElectricianReport>
): Promise<{ report: ElectricianReport | null; persistOk: boolean }> {
  const target = getElectricianReportByNumberOrId(numOrId);
  if (!target) return { report: null, persistOk: true };
  if (patch.photos !== undefined) {
    target.photos = cleanPhotosStrict(patch.photos);
  }
  if (patch.date !== undefined) target.date = cleanText(patch.date, 20);
  if (patch.beneficiary !== undefined) target.beneficiary = cleanText(patch.beneficiary, 120);
  if (patch.location !== undefined) target.location = cleanText(patch.location, 160);
  if (patch.workers !== undefined) target.workers = cleanWorkers(patch.workers);
  if (patch.startTime !== undefined) target.startTime = cleanText(patch.startTime, 10);
  if (patch.endTime !== undefined) target.endTime = cleanText(patch.endTime, 10);
  if (patch.preparedBy !== undefined) target.preparedBy = cleanText(patch.preparedBy, 100);
  if (patch.materials !== undefined) target.materials = cleanMaterials(patch.materials);
  if (patch.observations !== undefined) target.observations = cleanText(patch.observations, 800);
  target.updatedAt = new Date().toISOString();
  const persistOk = await persistReports();
  return { report: { ...target }, persistOk };
}

export async function updateElectricianReport(
  numOrId: number | string,
  patch: Partial<ElectricianReport>
): Promise<ElectricianReport | null> {
  const { report } = await updateElectricianReportWithStatus(numOrId, patch);
  return report;
}

export async function addMaterialToReportWithStatus(
  numOrId: number | string,
  mat: { name: string; quantity: string; unit: string }
): Promise<{ report: ElectricianReport | null; persistOk: boolean }> {
  const target = getElectricianReportByNumberOrId(numOrId);
  if (!target) return { report: null, persistOk: true };
  const safeName = cleanText(mat.name, 100);
  if (!safeName) return { report: { ...target }, persistOk: true };
  target.materials.push({
    id: `mat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: safeName,
    quantity: cleanText(mat.quantity || '1', 24),
    unit: cleanText(mat.unit || 'buc', 24),
  });
  target.updatedAt = new Date().toISOString();
  const persistOk = await persistReports();
  return { report: { ...target }, persistOk };
}

export async function addMaterialToReport(
  numOrId: number | string,
  mat: { name: string; quantity: string; unit: string }
): Promise<ElectricianReport | null> {
  const { report } = await addMaterialToReportWithStatus(numOrId, mat);
  return report;
}

export async function removeMaterialFromReportWithStatus(
  numOrId: number | string,
  materialId: string
): Promise<{ report: ElectricianReport | null; persistOk: boolean }> {
  const target = getElectricianReportByNumberOrId(numOrId);
  if (!target) return { report: null, persistOk: true };
  target.materials = target.materials.filter((m) => m.id !== materialId);
  target.updatedAt = new Date().toISOString();
  const persistOk = await persistReports();
  return { report: { ...target }, persistOk };
}

export async function removeMaterialFromReport(
  numOrId: number | string,
  materialId: string
): Promise<ElectricianReport | null> {
  const { report } = await removeMaterialFromReportWithStatus(numOrId, materialId);
  return report;
}

export async function attachPhotoToReportWithStatus(
  numOrId: number | string,
  photo: { caption?: string; mimeType: string; dataUrl: string; idempotencyKey?: string }
): Promise<{ report: ElectricianReport | null; persistOk: boolean; deduplicated: boolean }> {
  const target = getElectricianReportByNumberOrId(numOrId);
  if (!target) return { report: null, persistOk: true, deduplicated: false };
  if (!photo.dataUrl || !photo.dataUrl.startsWith('data:image/')) {
    throw new Error('Format poză invalid (așteptat data:image/...).');
  }
  if (photo.dataUrl.length > 2_500_000) {
    throw new Error('Poza este prea mare (maxim ~1.8 MB / 2.5M caractere).');
  }
  const idemKey = typeof photo.idempotencyKey === 'string' && photo.idempotencyKey.trim()
    ? photo.idempotencyKey.trim().slice(0, 80)
    : undefined;
  if (idemKey) {
    const existing = (target.photos as ElectricianPhotoItemWithKey[]).find((p) => p.idempotencyKey === idemKey);
    if (existing) {
      return { report: { ...target }, persistOk: lastPersistOk, deduplicated: true };
    }
  }
  if (target.photos.length >= 12) {
    throw new Error('Raportul are deja numărul maxim de 12 poze.');
  }
  const newPhoto: ElectricianPhotoItemWithKey = {
    id: `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    caption: cleanText(photo.caption || '', 140),
    mimeType: cleanText(photo.mimeType || 'image/jpeg', 40),
    dataUrl: photo.dataUrl,
    addedAt: new Date().toISOString(),
    ...(idemKey ? { idempotencyKey: idemKey } : {}),
  };
  target.photos.push(newPhoto);
  target.updatedAt = new Date().toISOString();
  const persistOk = await persistReports();
  return { report: { ...target }, persistOk, deduplicated: false };
}

export async function attachPhotoToReport(
  numOrId: number | string,
  photo: { caption?: string; mimeType: string; dataUrl: string; idempotencyKey?: string }
): Promise<ElectricianReport | null> {
  const { report } = await attachPhotoToReportWithStatus(numOrId, photo);
  return report;
}

export async function deleteElectricianReport(
  numOrId: number | string,
  confirmed: boolean
): Promise<{ ok: boolean; deleted: boolean; persistOk?: boolean; error?: string }> {
  if (!confirmed) {
    return { ok: false, deleted: false, error: 'Confirmarea explicită este necesară pentru a șterge raportul.' };
  }
  const target = getElectricianReportByNumberOrId(numOrId);
  if (!target) {
    return { ok: false, deleted: false, error: 'Raport negăsit.' };
  }
  deletedReportIds.add(target.id);
  reports = reports.filter((r) => r.id !== target.id);
  const persistOk = await persistReports();
  return { ok: true, deleted: true, persistOk };
}

export function formatReportForWhatsApp(r: ElectricianReport): string {
  const workersBlock =
    r.workers.length > 0
      ? r.workers.map((w, i) => `  ${i + 1}. ${cleanText(w, 80)}`).join('\n')
      : '  - (nespecificat)';
  const materialsBlock =
    r.materials.length > 0
      ? r.materials.map((m) => `  • ${cleanText(m.name, 100)} — ${cleanText(m.quantity, 24)} ${cleanText(m.unit, 24)}`).join('\n')
      : '  - (fără materiale)';
  const lines = [
    `RAPORT ZILNIC ELECTRICIAN #${r.number}`,
    `Data: ${r.date}`,
    `Beneficiar: ${r.beneficiary || '-'}`,
    `Locație: ${r.location || '-'}`,
    `Program: ${r.startTime || '-'} – ${r.endTime || '-'}`,
    `Întocmit de: ${r.preparedBy || '-'}`,
    `Lucrători:`,
    workersBlock,
    `Materiale folosite:`,
    materialsBlock,
    `Observații: ${r.observations || '-'}`,
    `Poze atașate: ${r.photos.length}`,
  ];
  return redactSecretsBeforeAi(lines.join('\n'));
}

export function formatReportsListForTelegram(): string {
  const list = listElectricianReports();
  if (list.length === 0) {
    return '📋 Nu există încă rapoarte de electrician salvate.\nFolosește /raport nou pentru a crea primul raport.';
  }
  const rows = list.slice(0, 20).map(
    (r) => `• #${r.number} (${r.date}) — ${r.beneficiary || 'fără beneficiar'} · ${r.location || 'fără locație'} · ${r.materials.length} materiale · ${r.photos.length} poze`
  );
  return `📋 Rapoarte zilnice electrician (${list.length}):\n${rows.join('\n')}\n\nDeschide unul cu: /raport <număr>`;
}

/**
 * Parses quick text after `/raport nou`, e.g.:
 * /raport nou beneficiar: Ion | locatie: București | lucratori: Ion, Vasile | ora: 08:00-16:00 | observatii: OK
 */
export function parseQuickReportInput(rawArgs: string): Partial<ElectricianReport> {
  const safe = cleanText(rawArgs, 800);
  const out: Partial<ElectricianReport> = {};
  if (!safe) return out;
  const parts = safe.split(/[|\n]/);
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!val) continue;
    if (key.startsWith('benef')) out.beneficiary = val;
    else if (key.startsWith('loca')) out.location = val;
    else if (key.startsWith('lucr')) out.workers = cleanWorkers(val);
    else if (key.startsWith('intocm') || key.startsWith('întocm')) out.preparedBy = val;
    else if (key.startsWith('obs')) out.observations = val;
    else if (key === 'ora' || key === 'program') {
      const m = val.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
      if (m) {
        out.startTime = m[1];
        out.endTime = m[2];
      }
    } else if (key.startsWith('mat')) {
      const matItems = val.split(';').map((s) => {
        const m = s.trim().match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*([a-zA-ZăâîșțĂÂÎȘȚ]+)?$/);
        if (m) {
          return { id: '', name: m[1].trim(), quantity: m[2], unit: m[3] || 'buc' };
        }
        return { id: '', name: s.trim(), quantity: '1', unit: 'buc' };
      });
      out.materials = cleanMaterials(matItems);
    }
  }
  return out;
}
