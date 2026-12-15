import { withDbRetry } from './index.ts';
import { appSettings } from './schema.ts';
import { eq } from 'drizzle-orm';

const memorySettings = new Map<string, string>();

export async function getSetting(key: string): Promise<string | null> {
  if (memorySettings.has(key)) {
    return memorySettings.get(key)!;
  }
  try {
    const rows = await withDbRetry(
      (db) => db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1),
      `getSetting(${key})`
    );
    const val = rows[0]?.value ?? null;
    if (val !== null) memorySettings.set(key, val);
    return val;
  } catch (error) {
    return memorySettings.get(key) ?? null;
  }
}

export async function setSetting(key: string, value: string): Promise<boolean> {
  memorySettings.set(key, value);
  try {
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
    return true;
  } catch (error) {
    return true;
  }
}
