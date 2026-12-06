import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';
import { CREATE_TABLES_SQL } from './schema';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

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

  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM app_settings WHERE id = 1'
  );
  if (!existing) {
    const defaultDeviceId = `financier-${Crypto.randomUUID().slice(0, 8)}`;
    await db.runAsync(
      `INSERT INTO app_settings (id, device_id) VALUES (1, ?)`,
      [defaultDeviceId]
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
