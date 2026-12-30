import { withDbRetry } from './index.ts';
import { appSettings } from './schema.ts';
import { eq } from 'drizzle-orm';

export interface SettingsStoreAdapter {
  readFromDb: (key: string) => Promise<string | null>;
  writeToDb: (key: string, value: string) => Promise<void>;
  deleteFromDb?: (key: string) => Promise<void>;
}

const defaultAdapter: SettingsStoreAdapter = {
  async readFromDb(key: string): Promise<string | null> {
    const rows = await withDbRetry(
      (db) => db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1),
      `getSetting(${key})`
    );
    return rows[0]?.value ?? null;
  },
  async writeToDb(key: string, value: string): Promise<void> {
    await withDbRetry(
      (db) =>
        db
          .insert(appSettings)
          .values({
            key,
            value,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: appSettings.key,
            set: {
              value,
              updatedAt: new Date(),
            },
          }),
      `setSetting(${key})`
    );
  },
  async deleteFromDb(key: string): Promise<void> {
    await withDbRetry(
      (db) => db.delete(appSettings).where(eq(appSettings.key, key)),
      `deleteSetting(${key})`
    );
  },
};

let activeAdapter: SettingsStoreAdapter = defaultAdapter;

interface CachedSettingEntry {
  value: string;
  dbSynced: boolean;
  updatedAt: number;
}

const memorySettings = new Map<string, CachedSettingEntry>();

export function __setSettingsAdapterForTest(adapter: SettingsStoreAdapter | null): void {
  activeAdapter = adapter ?? defaultAdapter;
}

export function __clearMemorySettingsForTest(): void {
  memorySettings.clear();
}

export function getSettingSyncStatus(key: string): { cached: boolean; dbSynced: boolean } {
  const entry = memorySettings.get(key);
  if (!entry) return { cached: false, dbSynced: true };
  return { cached: true, dbSynced: entry.dbSynced };
}

export function getUnsyncedSettingKeys(): string[] {
  const out: string[] = [];
  for (const [k, entry] of memorySettings.entries()) {
    if (!entry.dbSynced) out.push(k);
  }
  return out;
}

export async function flushPendingSettingsToDb(): Promise<{ flushed: string[]; failed: string[] }> {
  const flushed: string[] = [];
  const failed: string[] = [];
  for (const [k, entry] of Array.from(memorySettings.entries())) {
    if (entry.dbSynced) continue;
    try {
      await activeAdapter.writeToDb(k, entry.value);
      memorySettings.set(k, {
        value: entry.value,
        dbSynced: true,
        updatedAt: Date.now(),
      });
      flushed.push(k);
    } catch {
      failed.push(k);
    }
  }
  return { flushed, failed };
}

export async function getSetting(key: string): Promise<string | null> {
  const cached = memorySettings.get(key);
  if (cached && !cached.dbSynced) {
    try {
      await activeAdapter.writeToDb(key, cached.value);
      memorySettings.set(key, {
        value: cached.value,
        dbSynced: true,
        updatedAt: Date.now(),
      });
    } catch {
      // Remain marked dbSynced: false until DB recovers
    }
    return cached.value;
  }

  try {
    const val = await activeAdapter.readFromDb(key);
    if (val !== null) {
      memorySettings.set(key, {
        value: val,
        dbSynced: true,
        updatedAt: Date.now(),
      });
      return val;
    }
    memorySettings.delete(key);
    return null;
  } catch {
    return cached?.value ?? null;
  }
}

export async function setSetting(key: string, value: string): Promise<boolean> {
  try {
    await activeAdapter.writeToDb(key, value);
    memorySettings.set(key, {
      value,
      dbSynced: true,
      updatedAt: Date.now(),
    });
    // Opportunistically flush any other pending unsynced keys now that DB write succeeded
    void flushPendingSettingsToDb().catch(() => {});
    return true;
  } catch {
    memorySettings.set(key, {
      value,
      dbSynced: false,
      updatedAt: Date.now(),
    });
    return false;
  }
}

export async function deleteSetting(key: string): Promise<boolean> {
  memorySettings.delete(key);
  try {
    if (activeAdapter.deleteFromDb) {
      await activeAdapter.deleteFromDb(key);
    } else {
      await activeAdapter.writeToDb(key, '');
    }
    return true;
  } catch {
    return false;
  }
}


