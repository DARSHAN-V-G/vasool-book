import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';
import { CREATE_TABLES_SQL } from './schema';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function ensureSettingsColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)'
  );
  const names = new Set(columns.map((c) => c.name));
  if (!names.has('day_defaults_json')) {
    await db.execAsync(
      "ALTER TABLE app_settings ADD COLUMN day_defaults_json TEXT NOT NULL DEFAULT '{}'"
    );
  }
  if (!names.has('backup_email')) {
    await db.execAsync(
      "ALTER TABLE app_settings ADD COLUMN backup_email TEXT NOT NULL DEFAULT ''"
    );
  }
  if (!names.has('last_local_change_at')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN last_local_change_at TEXT'
    );
  }
  if (!names.has('pdf_reminder_enabled')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN pdf_reminder_enabled INTEGER NOT NULL DEFAULT 1'
    );
  }
  if (!names.has('last_all_time_pdf_at')) {
    await db.execAsync(
      'ALTER TABLE app_settings ADD COLUMN last_all_time_pdf_at TEXT'
    );
  }
  if (!names.has('collections_sort_mode')) {
    await db.execAsync(
      "ALTER TABLE app_settings ADD COLUMN collections_sort_mode TEXT NOT NULL DEFAULT 'GIVEN_DATE'"
    );
  }
}

async function ensureTransactionColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(transactions)'
  );
  const names = new Set(columns.map((c) => c.name));
  if (!names.has('tx_time')) {
    await db.execAsync(
      "ALTER TABLE transactions ADD COLUMN tx_time TEXT NOT NULL DEFAULT ''"
    );
  }
}

async function ensureBorrowerColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(borrowers)'
  );
  const names = new Set(columns.map((c) => c.name));
  if (!names.has('second_name')) {
    await db.execAsync(
      "ALTER TABLE borrowers ADD COLUMN second_name TEXT NOT NULL DEFAULT ''"
    );
  }
  if (!names.has('route_order')) {
    await db.execAsync('ALTER TABLE borrowers ADD COLUMN route_order INTEGER');
  }
}

async function ensureLoanColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(loans)'
  );
  const names = new Set(columns.map((c) => c.name));
  const additions: [string, string][] = [
    ['loan_type', "TEXT NOT NULL DEFAULT 'WEEKLY'"],
    ['interest_rate_percent', 'REAL NOT NULL DEFAULT 0'],
    ['monthly_interest_amount', 'REAL NOT NULL DEFAULT 0'],
    ['monthly_due_day', 'INTEGER NOT NULL DEFAULT 1'],
    ['recalc_interest_on_principal', 'INTEGER NOT NULL DEFAULT 1'],
    ['principal_remaining', 'REAL NOT NULL DEFAULT 0'],
    ['interest_paid_total', 'REAL NOT NULL DEFAULT 0'],
    ['principal_returned_total', 'REAL NOT NULL DEFAULT 0'],
  ];
  for (const [col, def] of additions) {
    if (!names.has(col)) {
      await db.execAsync(`ALTER TABLE loans ADD COLUMN ${col} ${def}`);
    }
  }
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('financier.db');
  await db.execAsync(CREATE_TABLES_SQL);
  await ensureSettingsColumns(db);
  await ensureBorrowerColumns(db);
  await ensureLoanColumns(db);
  await ensureTransactionColumns(db);

  // Keep active loans aligned to their borrower's assigned collection day.
  await db.execAsync(`
    UPDATE loans
    SET collection_day = (
      SELECT b.collection_day FROM borrowers b WHERE b.id = loans.borrower_id
    )
    WHERE status = 'ACTIVE'
      AND EXISTS (SELECT 1 FROM borrowers b WHERE b.id = loans.borrower_id)
      AND collection_day != (
        SELECT b.collection_day FROM borrowers b WHERE b.id = loans.borrower_id
      );
  `);

  // Purge soft-deleted items older than 30 days on startup
  await db.runAsync('DELETE FROM trash_items WHERE expires_at <= ?', [
    new Date().toISOString(),
  ]);

  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM app_settings WHERE id = 1'
  );
  if (!existing) {
    const defaultDeviceId = `financier-${Crypto.randomUUID().slice(0, 8)}`;
    await db.runAsync(
      `INSERT INTO app_settings (id, device_id) VALUES (1, ?)`,
      [defaultDeviceId]
    );
  } else {
    await db.runAsync(
      `UPDATE app_settings
       SET backup_server_url = 'https://vasool-book.onrender.com'
       WHERE id = 1
         AND (backup_server_url IS NULL OR backup_server_url = '' OR backup_server_url = 'http://192.168.1.10:4000')`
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
