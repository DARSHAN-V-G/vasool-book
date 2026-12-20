import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';
import { getAutoDeviceName } from '../utils/deviceInfo';
import { DEFAULT_DC_CATEGORIES } from '../utils/loanMath';
import { CREATE_TABLES_SQL } from './schema';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function ensureDefaultCategories(db: SQLite.SQLiteDatabase): Promise<void> {
  for (const cat of DEFAULT_DC_CATEGORIES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO dc_categories (
        id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cat.id,
        cat.name,
        cat.targetDays,
        cat.interestMode,
        cat.interestPercent,
        cat.isDefault ? 1 : 0,
        cat.sortOrder,
        cat.createdAt,
        cat.updatedAt,
      ]
    );
  }
}

async function ensureSettingsColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)'
  );
  const names = new Set(columns.map((c) => c.name));
  if (!names.has('has_completed_setup')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN has_completed_setup INTEGER NOT NULL DEFAULT 0'
    );
  }
  if (!names.has('has_seen_tour')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN has_seen_tour INTEGER NOT NULL DEFAULT 0'
    );
  }
  if (!names.has('device_name')) {
    await db.execAsync(
      "ALTER TABLE app_settings ADD COLUMN device_name TEXT NOT NULL DEFAULT ''"
    );
  }
  if (!names.has('last_synced_seq')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN last_synced_seq INTEGER NOT NULL DEFAULT 0'
    );
  }
  if (!names.has('sync_epoch')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN sync_epoch INTEGER NOT NULL DEFAULT 1'
    );
  }
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('daily_vasool.db');
  await db.execAsync(CREATE_TABLES_SQL);
  await ensureSettingsColumns(db);
  await ensureDefaultCategories(db);

  // Purge soft-deleted items older than 30 days on startup
  await db.runAsync('DELETE FROM trash_items WHERE expires_at <= ?', [
    new Date().toISOString(),
  ]);

  const detectedName = getAutoDeviceName();
  const existing = await db.getFirstAsync<{ id: number; device_name?: string }>(
    'SELECT id, device_name FROM app_settings WHERE id = 1'
  );
  if (!existing) {
    const defaultDeviceId = `daily-vasool-${Crypto.randomUUID().slice(0, 8)}`;
    await db.runAsync(
      `INSERT INTO app_settings (id, device_id, device_name) VALUES (1, ?, ?)`,
      [defaultDeviceId, detectedName]
    );
  } else if (!existing.device_name || !existing.device_name.trim()) {
    await db.runAsync(
      'UPDATE app_settings SET device_name = ? WHERE id = 1',
      [detectedName]
    );
  }

  return db;
}

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase();
  }
  return dbPromise;
}
