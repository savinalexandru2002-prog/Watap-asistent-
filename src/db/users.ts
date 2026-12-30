import { withDbRetry } from './index.ts';
import { users } from './schema.ts';
import { getSetting, setSetting } from './settings.ts';
import { redactSecretsBeforeAi } from '../lib/secretRedactor.ts';

export type UserApprovalStatus = 'pending' | 'approved' | 'blocked';

export interface ManagedUserRecord {
  uid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  status: UserApprovalStatus;
  createdAt: string;
  updatedAt: string;
}

const USER_ROLES_KEY = 'alexia_user_roles_v1';
const SAFE_SECTIONS = new Set(['settings', 'reports', 'memory', 'background_theme', 'quota']);

let userRolesCache: Record<string, ManagedUserRecord> = {};
let userRolesLoaded = false;

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null, photoUrl?: string | null) {
  try {
    const result = await withDbRetry(
      (db) =>
        db
          .insert(users)
          .values({
            uid,
            email,
            displayName: displayName || null,
            photoUrl: photoUrl || null,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: {
              email,
              displayName: displayName || null,
              photoUrl: photoUrl || null,
            },
          })
          .returning(),
      'getOrCreateUser'
    );

    return result[0];
  } catch (error) {
    console.error('Database user upsert error:', redactSecretsBeforeAi(error instanceof Error ? error.message : String(error)));
    throw new Error('Failed to sync user with database', { cause: error });
  }
}

async function loadUserRolesMap(): Promise<Record<string, ManagedUserRecord>> {
  if (userRolesLoaded) return userRolesCache;
  try {
    const raw = await getSetting(USER_ROLES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        userRolesCache = parsed;
      }
    }
  } catch {}
  userRolesLoaded = true;
  return userRolesCache;
}

async function saveUserRolesMap(next: Record<string, ManagedUserRecord>): Promise<boolean> {
  userRolesCache = next;
  userRolesLoaded = true;
  try {
    return await setSetting(USER_ROLES_KEY, JSON.stringify(next));
  } catch {
    return false;
  }
}

export async function ensureManagedUser(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
}): Promise<ManagedUserRecord> {
  const uid = String(params.uid || '').trim();
  const map = await loadUserRolesMap();
  const existing = map[uid];
  const now = new Date().toISOString();
  if (existing) {
    const updated: ManagedUserRecord = {
      ...existing,
      email: params.email || existing.email,
      displayName: params.displayName ?? existing.displayName,
      photoUrl: params.photoUrl ?? existing.photoUrl,
      updatedAt: now,
    };
    map[uid] = updated;
    await saveUserRolesMap(map);
    return updated;
  }
  const created: ManagedUserRecord = {
    uid,
    email: params.email,
    displayName: params.displayName ?? null,
    photoUrl: params.photoUrl ?? null,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  map[uid] = created;
  await saveUserRolesMap(map);
  return created;
}

export async function getManagedUserStatus(uid: string): Promise<UserApprovalStatus> {
  const map = await loadUserRolesMap();
  return map[String(uid || '').trim()]?.status || 'pending';
}

export async function listManagedUsers(): Promise<ManagedUserRecord[]> {
  const map = await loadUserRolesMap();
  return Object.values(map).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function setManagedUserStatus(
  uid: string,
  status: UserApprovalStatus | 'rejected'
): Promise<{ ok: boolean; user?: ManagedUserRecord; persistOk?: boolean; error?: string }> {
  const cleanUid = String(uid || '').trim();
  const normalized = status === 'rejected' ? 'blocked' : status;
  if (!cleanUid || !['pending', 'approved', 'blocked'].includes(normalized)) {
    return { ok: false, error: 'Parametri invalizi (status permis: pending, approved, blocked).' };
  }
  const map = await loadUserRolesMap();
  const existing = map[cleanUid];
  if (!existing) {
    return { ok: false, error: 'Utilizator negăsit.' };
  }
  const updated: ManagedUserRecord = {
    ...existing,
    status: normalized,
    updatedAt: new Date().toISOString(),
  };
  map[cleanUid] = updated;
  const persistOk = await saveUserRolesMap(map);
  return { ok: true, user: updated, persistOk };
}

export function isSyntheticTestManagedUser(user: Pick<ManagedUserRecord, 'uid' | 'email'>): boolean {
  const uid = String(user?.uid || '').trim().toLowerCase();
  const email = String(user?.email || '').trim().toLowerCase();
  if (email.endsWith('@example.test') || email.endsWith('@test.local') || email.endsWith('.test')) {
    return true;
  }
  return (
    uid.startsWith('user-test-') ||
    uid.startsWith('user-pending-') ||
    uid.startsWith('user-blocked-') ||
    uid.startsWith('user-sec-') ||
    uid.startsWith('audit-user-') ||
    uid === 'uid-a' ||
    uid === 'uid-b' ||
    uid === 'uid-atomic-q' ||
    uid === 'uid-user-a' ||
    uid === 'uid-user-b'
  );
}

export async function deleteManagedUser(
  uid: string
): Promise<{ ok: boolean; deleted?: ManagedUserRecord; persistOk?: boolean; error?: string }> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    return { ok: false, error: 'ID cont invalid.' };
  }
  const map = { ...(await loadUserRolesMap()) };
  const existing = map[cleanUid];
  if (!existing) {
    return { ok: false, error: 'Utilizator negăsit.' };
  }
  delete map[cleanUid];
  const persistOk = await saveUserRolesMap(map);
  return { ok: true, deleted: existing, persistOk };
}

export async function purgeSyntheticTestManagedUsers(): Promise<{
  ok: boolean;
  removedCount: number;
  keptCount: number;
  persistOk: boolean;
}> {
  const map = await loadUserRolesMap();
  const next: Record<string, ManagedUserRecord> = {};
  let removedCount = 0;
  for (const [uid, record] of Object.entries(map)) {
    if (isSyntheticTestManagedUser(record)) {
      removedCount += 1;
    } else {
      next[uid] = record;
    }
  }
  if (removedCount === 0) {
    return { ok: true, removedCount: 0, keptCount: Object.keys(next).length, persistOk: true };
  }
  const persistOk = await saveUserRolesMap(next);
  return { ok: true, removedCount, keptCount: Object.keys(next).length, persistOk };
}


function normalizeSpaceUid(uid: string): string {
  return String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96);
}

export async function getUserSpaceData<T = any>(uid: string, section: string, fallback: T): Promise<T> {
  const safeUid = normalizeSpaceUid(uid);
  if (!safeUid || !SAFE_SECTIONS.has(section)) {
    throw new Error('Spațiu utilizator invalid.');
  }
  const raw = await getSetting(`user:${safeUid}:${section}`);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function setUserSpaceData(
  uid: string,
  section: string,
  value: unknown,
  opts?: { allowQuotaWrite?: boolean }
): Promise<boolean> {
  const safeUid = normalizeSpaceUid(uid);
  if (!safeUid || !SAFE_SECTIONS.has(section)) {
    throw new Error('Spațiu utilizator invalid.');
  }
  if (section === 'quota' && !opts?.allowQuotaWrite) {
    throw new Error('Cota poate fi modificată doar de proprietar.');
  }
  const serialized = JSON.stringify(value);
  if (serialized.length > 250_000) {
    throw new Error('Datele spațiului personal depășesc limita permisă (250 KB).');
  }
  return await setSetting(`user:${safeUid}:${section}`, serialized);
}

export function resetManagedUsersCacheForTest(): void {
  userRolesCache = {};
  userRolesLoaded = false;
}

