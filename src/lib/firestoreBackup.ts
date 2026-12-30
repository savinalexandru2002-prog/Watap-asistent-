import {
  collection,
  doc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  writeBatch,
  documentId,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
} from './firebase.ts';

export interface FirestoreGlobalProviderEntry {
  providerId: string;
  name: string;
  organization: string;
  model: string;
  executionMode: 'direct-api' | 'gemini-primary' | 'open-gateway' | 'universal-router';
  isConfigured: boolean;
  verifiedWorking: boolean;
  trafficState: 'green' | 'yellow' | 'grey';
  errorCode: string | null;
  updatedAt: string;
}

export interface FirestoreBackupItem {
  id: string;
  ownerId: string;
  app: string;
  version: string;
  createdAt: string;
  source: 'database' | 'local_fallback' | 'manual_firestore';
  vipCount: number;
  memoriesCount: number;
  cyclesCount: number;
  globalAiTotal: number;
  globalAiConfigured: number;
  globalAiWorking: number;
  summaryJson: string;
}

export interface FirestoreProjectFileDoc {
  entryId: string;
  ownerId: string;
  path: string;
  sizeBytes: number;
  excerpt: string;
  explanation: string;
  updatedAt: string;
}

export interface FirestoreAppMemoryDoc {
  entryId: string;
  ownerId: string;
  label: string;
  excerpt: string;
  explanation: string;
  updatedAt: string;
}

export interface FirestoreCleanupResult {
  deletedTestDocs: number;
  deletedStaleBackups: number;
  deletedInvalidProviders: number;
  deletedInvalidMemoryFiles: number;
  deletedSpecificIds: string[];
  errors: string[];
}

const SENSITIVE_KEY_RE =
  /(api[_-]?key|secret|token|password|passwd|auth|cookie|credential|private[_-]?key|webhook|basicAuth|chat[_-]?id|phone|remoteJid|jid|email)/i;

const ALLOWED_EXEC_MODES = new Set([
  'direct-api',
  'gemini-primary',
  'open-gateway',
  'universal-router',
]);

const ALLOWED_TRAFFIC = new Set(['green', 'yellow', 'grey']);

function sanitizeDeep(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[trimmed]';
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|gsk_[0-9A-Za-z]{20,})\b/g, '[REDACTED]')
      .replace(/\b\d{9,15}@s\.whatsapp\.net\b/g, '[REDACTED_JID]');
    return cleaned.slice(0, 600);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => sanitizeDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeDeep(v, depth + 1);
      }
    }
    return out;
  }
  return null;
}

function normalizeProvider(raw: any, nowIso: string): FirestoreGlobalProviderEntry | null {
  const rawId = String(raw?.id || raw?.providerId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  if (!rawId) return null;

  const execRaw = String(raw?.executionMode || 'open-gateway');
  const executionMode = (
    ALLOWED_EXEC_MODES.has(execRaw) ? execRaw : 'open-gateway'
  ) as FirestoreGlobalProviderEntry['executionMode'];

  const trafficRaw = String(raw?.trafficState || (raw?.verifiedWorking ? 'green' : raw?.isDirectKeyConfigured || raw?.isConfigured ? 'yellow' : 'grey'));
  const trafficState = (
    ALLOWED_TRAFFIC.has(trafficRaw) ? trafficRaw : 'grey'
  ) as FirestoreGlobalProviderEntry['trafficState'];

  const errorCode =
    raw?.errorCode === null || raw?.errorCode === undefined || raw?.errorCode === ''
      ? null
      : String(raw.errorCode).slice(0, 80);

  const rawUpdatedAt = String(raw?.lastVerifiedAt || raw?.updatedAt || '').trim();
  const updatedAt = rawUpdatedAt.length >= 10 ? rawUpdatedAt.slice(0, 64) : nowIso;

  return {
    providerId: rawId,
    name: String(raw?.name || rawId).trim().slice(0, 120) || rawId,
    organization: String(raw?.organization || '').slice(0, 120),
    model: String(raw?.model || '').slice(0, 140),
    executionMode,
    isConfigured: Boolean(raw?.isConfigured ?? raw?.isDirectKeyConfigured),
    verifiedWorking: Boolean(raw?.verifiedWorking),
    trafficState,
    errorCode,
    updatedAt,
  };
}

function buildCompactSummaryJson(snapshot: any, providers: FirestoreGlobalProviderEntry[]): string {
  const safePayload = {
    createdAt: String(snapshot?.createdAt || new Date().toISOString()),
    version: String(snapshot?.version || '2027.5.0'),
    app: String(snapshot?.app || 'Alexia').slice(0, 120),
    vipCount: Array.isArray(snapshot?.vipContacts) ? snapshot.vipContacts.length : 0,
    memoriesCount: Array.isArray(snapshot?.contactMemories) ? snapshot.contactMemories.length : 0,
    cyclesCount: Array.isArray(snapshot?.autonomousCyclesHistory) ? snapshot.autonomousCyclesHistory.length : 0,
    scheduledCount: Array.isArray(snapshot?.scheduledMessages) ? snapshot.scheduledMessages.length : 0,
    remindersCount: Array.isArray(snapshot?.systemReminders) ? snapshot.systemReminders.length : 0,
    aiSettings: sanitizeDeep(snapshot?.aiSettings || {}),
    vipContacts: Array.isArray(snapshot?.vipContacts) ? sanitizeDeep(snapshot.vipContacts.slice(0, 100)) : [],
    contactMemories: Array.isArray(snapshot?.contactMemories) ? sanitizeDeep(snapshot.contactMemories.slice(0, 50)) : [],
    globalAiProviders: providers.map((p) => ({
      id: p.providerId,
      name: p.name,
      model: p.model,
      configured: p.isConfigured,
      working: p.verifiedWorking,
      traffic: p.trafficState,
      errorCode: p.errorCode,
    })),
  };
  const json = JSON.stringify(safePayload);
  if (json.length <= 175_000) return json;
  return JSON.stringify({
    createdAt: safePayload.createdAt,
    version: safePayload.version,
    app: safePayload.app,
    vipCount: safePayload.vipCount,
    memoriesCount: safePayload.memoriesCount,
    cyclesCount: safePayload.cyclesCount,
    globalAiProviders: safePayload.globalAiProviders,
    trimmed: true,
  });
}

export async function checkFirestoreBackupReady(): Promise<{ ok: boolean; message: string }> {
  if (!auth.currentUser) {
    return { ok: false, message: 'Autentifică-te cu contul proprietarului Google pentru backup Firestore.' };
  }
  return await testFirestoreConnection();
}

export async function verifyOwnerConfigDoc(): Promise<{
  ok: boolean;
  exists: boolean;
  matchesUid: boolean;
  message: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      exists: false,
      matchesUid: false,
      message: 'Autentifică-te cu Google pentru a verifica documentul de proprietar.',
    };
  }
  try {
    const snap = await getDoc(doc(db, 'system_config', 'owner'));
    if (!snap.exists()) {
      return {
        ok: false,
        exists: false,
        matchesUid: false,
        message: 'Documentul /system_config/owner lipsește. Creează-l o dată în Firebase Console cu câmpul ownerUid.',
      };
    }
    const data = snap.data() as { ownerUid?: unknown };
    const matchesUid = typeof data?.ownerUid === 'string' && data.ownerUid === user.uid;
    return {
      ok: matchesUid,
      exists: true,
      matchesUid,
      message: matchesUid
        ? 'Documentul de proprietar /system_config/owner este verificat live.'
        : 'Documentul /system_config/owner există, dar nu corespunde sesiunii curente.',
    };
  } catch (error: any) {
    const code = String(error?.code || '');
    if (code.includes('permission-denied')) {
      return {
        ok: false,
        exists: false,
        matchesUid: false,
        message: 'Nu ai acces la /system_config/owner (creează documentul o dată în Firebase Console cu ownerUid-ul tău sau claim owner: true).',
      };
    }
    return {
      ok: false,
      exists: false,
      matchesUid: false,
      message: 'Nu s-a putut verifica /system_config/owner acum.',
    };
  }
}

export async function syncBackupToFirestore(params: {
  snapshot: Record<string, any> | null;
  globalProviders?: any[];
  source?: 'database' | 'local_fallback' | 'manual_firestore';
}): Promise<{
  backupId: string;
  providersSynced: number;
  globalAiConfigured: number;
  globalAiWorking: number;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Autentificare Google necesară pentru backup în Firebase Firestore.');
  }

  const nowIso = new Date().toISOString();
  const safeId = `bak_${nowIso.replace(/[^0-9]/g, '').slice(0, 14)}`;
  const snap = params.snapshot || {};
  const sourceList = Array.isArray(params.globalProviders) && params.globalProviders.length > 0
    ? params.globalProviders
    : Array.isArray(snap.globalAiProviders)
    ? snap.globalAiProviders
    : [];

  const providers: FirestoreGlobalProviderEntry[] = [];
  const seen = new Set<string>();
  for (const raw of sourceList) {
    const norm = normalizeProvider(raw, nowIso);
    if (!norm || seen.has(norm.providerId)) continue;
    seen.add(norm.providerId);
    providers.push(norm);
    if (providers.length >= 120) break;
  }

  const globalAiConfigured = providers.filter((p) => p.isConfigured).length;
  const globalAiWorking = providers.filter((p) => p.verifiedWorking).length;
  const summaryJson = buildCompactSummaryJson(snap, providers);

  const backupDoc: Omit<FirestoreBackupItem, 'id'> = {
    ownerId: user.uid,
    app: String(snap.app || 'Alexia - WhatsApp & Social Profile Sync').trim().slice(0, 120) || 'Alexia',
    version: String(snap.version || '2027.5.0').trim().slice(0, 40) || '2027.5.0',
    createdAt: nowIso,
    source: params.source || 'manual_firestore',
    vipCount: Math.min(10000, Array.isArray(snap.vipContacts) ? snap.vipContacts.length : 0),
    memoriesCount: Math.min(50000, Array.isArray(snap.contactMemories) ? snap.contactMemories.length : 0),
    cyclesCount: Math.min(50000, Array.isArray(snap.autonomousCyclesHistory) ? snap.autonomousCyclesHistory.length : 0),
    globalAiTotal: providers.length,
    globalAiConfigured,
    globalAiWorking,
    summaryJson,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'owner_backups', safeId), backupDoc);
    for (const provider of providers) {
      batch.set(doc(db, 'global_ai_providers', provider.providerId), {
        ownerId: user.uid,
        providerId: provider.providerId,
        name: provider.name,
        organization: provider.organization,
        model: provider.model,
        executionMode: provider.executionMode,
        isConfigured: provider.isConfigured,
        verifiedWorking: provider.verifiedWorking,
        trafficState: provider.trafficState,
        errorCode: provider.errorCode,
        updatedAt: provider.updatedAt,
      });
    }
    await batch.commit();
    return {
      backupId: safeId,
      providersSynced: providers.length,
      globalAiConfigured,
      globalAiWorking,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'owner_backups');
  }
}

export async function listFirestoreBackups(
  pageSize = 10,
  cursor?: QueryDocumentSnapshot<DocumentData> | null
): Promise<{
  items: FirestoreBackupItem[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const user = auth.currentUser;
  if (!user) return { items: [], lastDoc: null, hasMore: false };
  const bounded = Math.max(1, Math.min(25, pageSize));
  const path = 'owner_backups';
  try {
    const q = cursor
      ? query(
          collection(db, path),
          where('ownerId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(cursor),
          limit(bounded + 1)
        )
      : query(
          collection(db, path),
          where('ownerId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(bounded + 1)
        );
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > bounded;
    const docs = hasMore ? snap.docs.slice(0, bounded) : snap.docs;
    return {
      items: docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FirestoreBackupItem, 'id'>),
      })),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listFirestoreGlobalProviders(): Promise<FirestoreGlobalProviderEntry[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'global_ai_providers';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FirestoreGlobalProviderEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteFirestoreBackup(backupId: string): Promise<void> {
  const cleanId = String(backupId || '').trim();
  if (!cleanId) return;
  const path = `owner_backups/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'owner_backups', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function parseFirestoreBackupForRestore(summaryJson: string): {
  ok: boolean;
  backupData?: Record<string, any>;
  error?: string;
} {
  try {
    const parsed = JSON.parse(String(summaryJson || ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Backup Firestore invalid (format JSON neașteptat).' };
    }
    const clean = sanitizeDeep(parsed) as Record<string, any>;
    const normalized: Record<string, any> = {
      version: String(clean.version || '2027.5.0'),
      createdAt: String(clean.createdAt || new Date().toISOString()),
      app: String(clean.app || 'Alexia'),
    };
    if (clean.aiSettings && typeof clean.aiSettings === 'object') {
      normalized.aiSettings = clean.aiSettings;
    }
    if (Array.isArray(clean.vipContacts)) {
      normalized.vipContacts = clean.vipContacts;
    }
    if (Array.isArray(clean.contactMemories)) {
      normalized.contactMemories = clean.contactMemories;
    }
    if (Array.isArray(clean.globalAiProviders)) {
      normalized.globalAiProviders = clean.globalAiProviders;
    }
    return { ok: true, backupData: normalized };
  } catch {
    return { ok: false, error: 'Backup Firestore corupt — nu a putut fi citit.' };
  }
}

export async function restoreBackupFromFirestore(backupId: string): Promise<{
  ok: boolean;
  backupData?: Record<string, any>;
  error?: string;
}> {
  const cleanId = String(backupId || '').trim();
  if (!cleanId) return { ok: false, error: 'ID backup invalid.' };
  const path = `owner_backups/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'owner_backups', cleanId));
    if (!snap.exists()) {
      return { ok: false, error: 'Backup-ul nu există în Firestore.' };
    }
    const data = snap.data() as Partial<FirestoreBackupItem>;
    return parseFirestoreBackupForRestore(String(data.summaryJson || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function deleteSpecificFirestoreDoc(
  collectionName: 'test' | 'owner_backups' | 'global_ai_providers' | 'project_files' | 'app_memory' | 'app_memory_files',
  docId: string
): Promise<boolean> {
  const cleanId = String(docId || '').trim();
  if (!cleanId) return false;
  const path = `${collectionName}/${cleanId}`;
  try {
    const ref = doc(db, collectionName, cleanId);
    const existing = await getDoc(ref);
    if (!existing.exists()) return false;
    await deleteDoc(ref);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cleanupFirestoreJunk(params?: {
  keepLatestBackups?: number;
  specificIds?: string[];
}): Promise<FirestoreCleanupResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Autentificare Google necesară pentru curățarea Firestore.');
  }
  const keepLatest = Math.max(1, Math.min(50, params?.keepLatestBackups ?? 10));
  const specificIds = Array.from(
    new Set((params?.specificIds || []).map((s) => String(s || '').trim()).filter(Boolean))
  );

  const result: FirestoreCleanupResult = {
    deletedTestDocs: 0,
    deletedStaleBackups: 0,
    deletedInvalidProviders: 0,
    deletedInvalidMemoryFiles: 0,
    deletedSpecificIds: [],
    errors: [],
  };

  // 1. Delete requested specific junk doc IDs across allowed collections
  for (const id of specificIds) {
    for (const colName of ['test', 'owner_backups', 'global_ai_providers', 'project_files', 'app_memory', 'app_memory_files'] as const) {
      try {
        const deleted = await deleteSpecificFirestoreDoc(colName, id);
        if (deleted) {
          result.deletedSpecificIds.push(`${colName}/${id}`);
        }
      } catch (e: any) {
        result.errors.push(`${colName}/${id}: ${e?.message || 'eroare'}`);
      }
    }
  }

  // 2. Clean leftover test/* documents
  try {
    const testSnap = await getDocs(query(collection(db, 'test'), limit(50)));
    if (testSnap.docs.length > 0) {
      const batch = writeBatch(db);
      for (const d of testSnap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
      result.deletedTestDocs += testSnap.docs.length;
    }
  } catch (error) {
    result.errors.push(`test: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 3. Prune stale/malformed owner_backups (keep latest N valid backups)
  try {
    const bakSnap = await getDocs(query(collection(db, 'owner_backups'), limit(100)));
    const valid: Array<{ ref: any; createdAt: string }> = [];
    const invalidRefs: any[] = [];
    for (const d of bakSnap.docs) {
      const data = d.data() || {};
      const hasSecretLeak = Object.keys(data).some((k) =>
        /(api[_-]?key|secret|token|password|private[_-]?key)/i.test(k)
      );
      if (
        hasSecretLeak ||
        typeof data.createdAt !== 'string' ||
        typeof data.summaryJson !== 'string' ||
        typeof data.ownerId !== 'string'
      ) {
        invalidRefs.push(d.ref);
      } else {
        valid.push({ ref: d.ref, createdAt: data.createdAt });
      }
    }
    valid.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const toDelete = [...invalidRefs, ...valid.slice(keepLatest).map((v) => v.ref)];
    if (toDelete.length > 0) {
      const batch = writeBatch(db);
      for (const ref of toDelete.slice(0, 400)) {
        batch.delete(ref);
      }
      await batch.commit();
      result.deletedStaleBackups += Math.min(400, toDelete.length);
    }
  } catch (error) {
    result.errors.push(`owner_backups: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 4. Clean malformed global_ai_providers docs
  try {
    const provSnap = await getDocs(query(collection(db, 'global_ai_providers'), limit(150)));
    const badRefs: any[] = [];
    for (const d of provSnap.docs) {
      const data = d.data() || {};
      const hasSecretLeak = Object.keys(data).some((k) =>
        /(api[_-]?key|secret|token|password|private[_-]?key)/i.test(k)
      );
      if (
        hasSecretLeak ||
        typeof data.providerId !== 'string' ||
        !data.providerId ||
        typeof data.name !== 'string' ||
        !data.name
      ) {
        badRefs.push(d.ref);
      }
    }
    if (badRefs.length > 0) {
      const batch = writeBatch(db);
      for (const ref of badRefs.slice(0, 400)) {
        batch.delete(ref);
      }
      await batch.commit();
      result.deletedInvalidProviders += Math.min(400, badRefs.length);
    }
  } catch (error) {
    result.errors.push(`global_ai_providers: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 5. Clean any legacy combined app_memory_files docs
  try {
    const legacySnap = await getDocs(query(collection(db, 'app_memory_files'), limit(200)));
    if (legacySnap.docs.length > 0) {
      const batch = writeBatch(db);
      for (const d of legacySnap.docs.slice(0, 400)) {
        batch.delete(d.ref);
      }
      await batch.commit();
      result.deletedInvalidMemoryFiles += Math.min(400, legacySnap.docs.length);
    }
  } catch (error) {
    result.errors.push(`app_memory_files: ${error instanceof Error ? error.message : String(error)}`);
  }

  return result;
}

function scrubSnippet(raw: unknown): string {
  return String(raw || '')
    .replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|gsk_[0-9A-Za-z]{20,})\b/g, '[REDACTED]')
    .replace(/\b\d{9,15}@s\.whatsapp\.net\b/g, '[REDACTED_JID]')
    .slice(0, 480);
}

export async function syncMemoryFilesToFirestore(
  rawEntries: Array<{
    id: string;
    kind: 'file' | 'memory';
    path: string;
    sizeBytes: number;
    excerpt: string;
    explanation?: string;
    updatedAt: string;
  }>
): Promise<{ syncedCount: number; filesCount: number; memoriesCount: number }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Autentificare Google necesară pentru sincronizarea fișierelor în Firestore.');
  }
  const nowIso = new Date().toISOString();
  const fileDocs: FirestoreProjectFileDoc[] = [];
  const memoryDocs: FirestoreAppMemoryDoc[] = [];
  const seenFiles = new Set<string>();
  const seenMemories = new Set<string>();

  for (const item of rawEntries.slice(0, 150)) {
    const entryId = String(item?.id || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 120);
    if (!entryId) continue;

    if (item?.kind === 'memory') {
      if (seenMemories.has(entryId)) continue;
      seenMemories.add(entryId);
      memoryDocs.push({
        entryId,
        ownerId: user.uid,
        label: String(item?.path || entryId).slice(0, 180),
        excerpt: scrubSnippet(item?.excerpt),
        explanation: scrubSnippet(item?.explanation || 'Memorie mascată a aplicației.').slice(0, 290),
        updatedAt: String(item?.updatedAt || nowIso).slice(0, 64),
      });
    } else {
      if (seenFiles.has(entryId)) continue;
      seenFiles.add(entryId);
      fileDocs.push({
        entryId,
        ownerId: user.uid,
        path: String(item?.path || entryId).slice(0, 240),
        sizeBytes: Math.max(0, Math.min(50_000_000, Math.floor(Number(item?.sizeBytes || 0)))),
        excerpt: scrubSnippet(item?.excerpt),
        explanation: scrubSnippet(item?.explanation || 'Fișier al proiectului inclus în backup Firestore.').slice(0, 290),
        updatedAt: String(item?.updatedAt || nowIso).slice(0, 64),
      });
    }
  }

  try {
    if (fileDocs.length > 0) {
      const fileBatch = writeBatch(db);
      for (const entry of fileDocs) {
        fileBatch.set(doc(db, 'project_files', entry.entryId), entry);
      }
      await fileBatch.commit();
    }
    if (memoryDocs.length > 0) {
      const memBatch = writeBatch(db);
      for (const entry of memoryDocs) {
        memBatch.set(doc(db, 'app_memory', entry.entryId), entry);
      }
      await memBatch.commit();
    }
    return {
      syncedCount: fileDocs.length + memoryDocs.length,
      filesCount: fileDocs.length,
      memoriesCount: memoryDocs.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'project_files / app_memory');
  }
}

export async function listFirestoreProjectFiles(pageSize = 30): Promise<FirestoreProjectFileDoc[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const bounded = Math.max(1, Math.min(100, pageSize));
  const path = 'project_files';
  try {
    const q = query(collection(db, path), where('ownerId', '==', user.uid), limit(bounded));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as FirestoreProjectFileDoc)
      .sort((a, b) => a.path.localeCompare(b.path));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listFirestoreAppMemory(pageSize = 30): Promise<FirestoreAppMemoryDoc[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const bounded = Math.max(1, Math.min(100, pageSize));
  const path = 'app_memory';
  try {
    const q = query(collection(db, path), where('ownerId', '==', user.uid), limit(bounded));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as FirestoreAppMemoryDoc)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
