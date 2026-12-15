import { withDbRetry } from './index.ts';
import { appSettings } from './schema.ts';
import { eq } from 'drizzle-orm';

export interface SettingsStoreAdapter {
  readFromDb: (key: string) => Promise<string | null>;
  writeToDb: (key: string, value: string) => Promise<void>;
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

export async function getSetting(key: string): Promise<string | null> {
  try {
    const val = await activeAdapter.readFromDb(key);
    if (val !== null) {
      memorySettings.set(key, {
        value: val,
        dbSynced: true,
        updatedAt: Date.now(),
      });
    } else {
      memorySettings.delete(key);
    }
    return val;
  } catch {
    return memorySettings.get(key)?.value ?? null;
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
