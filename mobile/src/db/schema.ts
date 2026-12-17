export const SCHEMA_VERSION = 1;

export const CREATE_TABLES_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  language TEXT NOT NULL DEFAULT 'ta',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  main_collection_day INTEGER NOT NULL DEFAULT 0,
  default_upfront_cut_percent REAL NOT NULL DEFAULT 5,
  default_weekly_rate_percent REAL NOT NULL DEFAULT 12.5,
  default_target_weeks INTEGER NOT NULL DEFAULT 10,
  day_defaults_json TEXT NOT NULL DEFAULT '{}',
  pin_enabled INTEGER NOT NULL DEFAULT 0,
  pin_hash TEXT,
  biometric_enabled INTEGER NOT NULL DEFAULT 0,
  backup_server_url TEXT NOT NULL DEFAULT 'https://vasool-book.onrender.com',
  backup_email TEXT NOT NULL DEFAULT '',
  sync_secret TEXT NOT NULL DEFAULT '',
  device_id TEXT NOT NULL DEFAULT 'default-financier',
  last_backup_at TEXT,
  last_local_change_at TEXT,
  pdf_reminder_enabled INTEGER NOT NULL DEFAULT 1,
  last_all_time_pdf_at TEXT,
  collections_sort_mode TEXT NOT NULL DEFAULT 'GIVEN_DATE'
);

CREATE TABLE IF NOT EXISTS borrowers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  second_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  area TEXT NOT NULL DEFAULT '',
  collection_day INTEGER NOT NULL DEFAULT 0,
  route_order INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_borrowers_name ON borrowers(name);
CREATE INDEX IF NOT EXISTS idx_borrowers_day ON borrowers(collection_day);

CREATE TABLE IF NOT EXISTS loans (
  id TEXT PRIMARY KEY,
  borrower_id TEXT NOT NULL,
  loan_type TEXT NOT NULL DEFAULT 'WEEKLY',
  requested_amount REAL NOT NULL,
  upfront_deduction REAL NOT NULL DEFAULT 0,
  disbursed_amount REAL NOT NULL,
  settled_old_balance REAL NOT NULL DEFAULT 0,
  net_cash_handed REAL NOT NULL,
  weekly_installment REAL NOT NULL,
  target_weeks INTEGER NOT NULL DEFAULT 10,
  total_payable REAL NOT NULL,
  total_paid REAL NOT NULL DEFAULT 0,
  interest_rate_percent REAL NOT NULL DEFAULT 0,
  monthly_interest_amount REAL NOT NULL DEFAULT 0,
  monthly_due_day INTEGER NOT NULL DEFAULT 1,
  recalc_interest_on_principal INTEGER NOT NULL DEFAULT 1,
  principal_remaining REAL NOT NULL DEFAULT 0,
  interest_paid_total REAL NOT NULL DEFAULT 0,
  principal_returned_total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  settled_by_loan_id TEXT,
  start_date TEXT NOT NULL,
  collection_day INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (borrower_id) REFERENCES borrowers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_loans_borrower ON loans(borrower_id);
CREATE INDEX IF NOT EXISTS idx_loans_status_day ON loans(status, collection_day);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL,
  borrower_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  tx_date TEXT NOT NULL,
  tx_time TEXT NOT NULL DEFAULT '',
  week_number INTEGER,
  note TEXT NOT NULL DEFAULT '',
  related_loan_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
  FOREIGN KEY (borrower_id) REFERENCES borrowers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tx_loan ON transactions(loan_id);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(tx_date);

CREATE TABLE IF NOT EXISTS restore_safety_snapshots (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  borrower_count INTEGER NOT NULL DEFAULT 0,
  loan_count INTEGER NOT NULL DEFAULT 0,
  transaction_count INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_safety_created ON restore_safety_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS trash_items (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trash_expires ON trash_items(expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  loan_id TEXT,
  borrower_id TEXT,
  borrower_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_loan_created ON audit_logs(loan_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
`;
