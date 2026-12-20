import * as Crypto from 'expo-crypto';
import {
  AppLanguage,
  AppSettings,
  AuditAction,
  AuditEntityType,
  AuditFieldChange,
  AuditLogEntry,
  BackupPayload,
  Borrower,
  CollectionsSortMode,
  DashboardMetrics,
  DcCategory,
  DcInterestMode,
  Loan,
  LoanStatus,
  LoanTransaction,
  LoanType,
  RestoreSafetySnapshot,
  SyncAction,
  SyncEntityType,
  SyncOutboxItem,
  SyncRemoteChange,
  TrashEntityType,
  TrashItem,
  WeekdayIndex,
} from '../types/domain';
import {
  buildChangesSummary,
  buildLoanEditChanges,
  buildTransactionEditChanges,
  computeTrashExpiryIso,
} from '../utils/auditLogMath';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  isoToDmy,
  parseIsoDate,
  roundMoney,
  toIsoDate,
  toTimeString,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  DEFAULT_DC_CATEGORIES,
  getEffectiveExcludedDays,
  getFirstDueDate,
  getLoanOutstandingAmount,
  isScheduledCollectionDay,
  parseExcludedDaysJson,
} from '../utils/loanMath';
import {
  detectLoanSyncConflict,
  orderChangesForApply,
} from '../utils/syncMath';
import { SCHEMA_VERSION } from './schema';
import { getDb } from './sqlite';

interface SettingsRow {
  language: string;
  currency_symbol: string;
  default_category_id: string;
  default_excluded_days_json: string;
  pin_enabled: number;
  pin_hash: string | null;
  biometric_enabled: number;
  backup_server_url: string;
  backup_email: string;
  sync_secret: string;
  device_id: string;
  device_name?: string;
  last_synced_seq?: number;
  sync_epoch?: number;
  last_backup_at: string | null;
  last_local_change_at: string | null;
  pdf_reminder_enabled: number;
  last_all_time_pdf_at: string | null;
  collections_sort_mode?: string | null;
  has_completed_setup?: number;
  has_seen_tour?: number;
}

interface DcCategoryRow {
  id: string;
  name: string;
  target_days: number;
  interest_mode: string;
  interest_percent: number;
  is_default: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface BorrowerRow {
  id: string;
  name: string;
  second_name: string;
  phone: string;
  area: string;
  excluded_days_json: string | null;
  route_order?: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface LoanRow {
  id: string;
  borrower_id: string;
  loan_type: LoanType;
  category_id: string;
  category_name: string;
  interest_mode: string;
  requested_amount: number;
  upfront_deduction: number;
  disbursed_amount: number;
  settled_old_balance: number;
  net_cash_handed: number;
  daily_installment: number;
  target_days: number;
  total_payable: number;
  total_paid: number;
  interest_rate_percent: number;
  monthly_interest_amount: number;
  monthly_due_day: number;
  recalc_interest_on_principal: number;
  principal_remaining: number;
  interest_paid_total: number;
  principal_returned_total: number;
  status: LoanStatus;
  settled_by_loan_id: string | null;
  start_date: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface TransactionRow {
  id: string;
  loan_id: string;
  borrower_id: string;
  type: LoanTransaction['type'];
  amount: number;
  tx_date: string;
  tx_time: string;
  day_number: number | null;
  note: string;
  related_loan_id: string | null;
  created_at: string;
}

interface TrashRow {
  id: string;
  entity_type: TrashEntityType;
  entity_id: string;
  title: string;
  subtitle: string;
  amount: number;
  payload_json: string;
  deleted_at: string;
  expires_at: string;
}

interface AuditLogRow {
  id: string;
  entity_type: AuditEntityType;
  entity_id: string;
  loan_id: string | null;
  borrower_id: string | null;
  borrower_name: string;
  action: AuditAction;
  summary: string;
  changes_json: string;
  created_at: string;
}

interface SafetySnapshotRow {
  id: string;
  created_at: string;
  note: string;
  borrower_count: number;
  loan_count: number;
  transaction_count: number;
  payload_json: string;
}

function mapSettings(row: SettingsRow): AppSettings {
  return {
    language: row.language === 'en' ? 'en' : 'ta',
    currencySymbol: row.currency_symbol || '₹',
    defaultCategoryId: row.default_category_id || 'dc_100',
    defaultExcludedDays: parseExcludedDaysJson(row.default_excluded_days_json, false) || [],
    pinEnabled: Boolean(row.pin_enabled),
    pinHash: row.pin_hash || null,
    biometricEnabled: Boolean(row.biometric_enabled),
    backupServerUrl: row.backup_server_url || 'https://vasool-book.onrender.com',
    backupEmail: (row.backup_email || '').trim().toLowerCase(),
    syncSecret: row.sync_secret || '',
    deviceId: row.device_id || '',
    deviceName: row.device_name || '',
    lastSyncedSeq: Math.max(0, Number(row.last_synced_seq ?? 0)),
    syncEpoch: Math.max(1, Number(row.sync_epoch ?? 1)),
    lastBackupAt: row.last_backup_at || null,
    lastLocalChangeAt: row.last_local_change_at || null,
    pdfReminderEnabled: row.pdf_reminder_enabled !== 0,
    lastAllTimePdfAt: row.last_all_time_pdf_at || null,
    collectionsSortMode:
      row.collections_sort_mode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE',
    hasCompletedSetup: Boolean(row.has_completed_setup),
    hasSeenTour: Boolean(row.has_seen_tour),
  };
}

function mapDcCategory(row: DcCategoryRow): DcCategory {
  return {
    id: row.id,
    name: row.name,
    targetDays: Math.max(1, Number(row.target_days ?? 100)),
    interestMode:
      row.interest_mode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON',
    interestPercent: Number(row.interest_percent ?? 20),
    isDefault: Boolean(row.is_default),
    sortOrder: Number(row.sort_order ?? 100),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBorrower(row: BorrowerRow): Borrower {
  return {
    id: row.id,
    name: row.name,
    secondName: row.second_name || '',
    phone: row.phone,
    area: row.area,
    excludedDays: parseExcludedDaysJson(row.excluded_days_json, true),
    routeOrder:
      row.route_order !== null && row.route_order !== undefined
        ? Number(row.route_order)
        : null,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLoan(row: LoanRow): Loan {
  return {
    id: row.id,
    borrowerId: row.borrower_id,
    loanType: row.loan_type === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY',
    categoryId: row.category_id || 'dc_100',
    categoryName: row.category_name || `${row.target_days} Days`,
    interestMode:
      row.interest_mode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON',
    requestedAmount: Number(row.requested_amount),
    upfrontDeduction: Number(row.upfront_deduction),
    disbursedAmount: Number(row.disbursed_amount),
    settledOldBalance: Number(row.settled_old_balance),
    netCashHanded: Number(row.net_cash_handed),
    dailyInstallment: Number(row.daily_installment),
    targetDays: Number(row.target_days),
    totalPayable: Number(row.total_payable),
    totalPaid: Number(row.total_paid),
    interestRatePercent: Number(row.interest_rate_percent ?? 0),
    monthlyInterestAmount: Number(row.monthly_interest_amount ?? 0),
    monthlyDueDay: Number(row.monthly_due_day ?? 1),
    recalcInterestOnPrincipal: Boolean(row.recalc_interest_on_principal ?? 1),
    principalRemaining: Number(row.principal_remaining ?? 0),
    interestPaidTotal: Number(row.interest_paid_total ?? 0),
    principalReturnedTotal: Number(row.principal_returned_total ?? 0),
    status: row.status,
    settledByLoanId: row.settled_by_loan_id,
    startDate: row.start_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransaction(row: TransactionRow): LoanTransaction {
  return {
    id: row.id,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    type: row.type,
    amount: Number(row.amount),
    txDate: row.tx_date,
    txTime: row.tx_time || '',
    dayNumber: row.day_number,
    note: row.note,
    relatedLoanId: row.related_loan_id,
    createdAt: row.created_at,
  };
}

function mapTrashRow(row: TrashRow): TrashItem {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title,
    subtitle: row.subtitle || '',
    amount: Number(row.amount ?? 0),
    payloadJson: row.payload_json,
    deletedAt: row.deleted_at,
    expiresAt: row.expires_at,
  };
}

function mapAuditRow(row: AuditLogRow): AuditLogEntry {
  let changes: AuditFieldChange[] = [];
  try {
    const parsed = JSON.parse(row.changes_json || '[]');
    if (Array.isArray(parsed)) {
      changes = parsed;
    }
  } catch {
    changes = [];
  }
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    loanId: row.loan_id ?? null,
    borrowerId: row.borrower_id ?? null,
    borrowerName: row.borrower_name || '',
    action: row.action,
    summary: row.summary || '',
    changes,
    createdAt: row.created_at,
  };
}

async function insertAuditLogRow(
  db: Awaited<ReturnType<typeof getDb>>,
  entry: {
    entityType: AuditEntityType;
    entityId: string;
    loanId?: string | null;
    borrowerId?: string | null;
    borrowerName: string;
    action: AuditAction;
    summary: string;
    changes?: AuditFieldChange[];
    createdAt?: string;
  }
): Promise<void> {
  const id = `aud_${Crypto.randomUUID()}`;
  const createdAt = entry.createdAt || new Date().toISOString();
  await db.runAsync(
    `INSERT INTO audit_logs (
      id, entity_type, entity_id, loan_id, borrower_id, borrower_name, action, summary, changes_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      entry.entityType,
      entry.entityId,
      entry.loanId ?? null,
      entry.borrowerId ?? null,
      entry.borrowerName,
      entry.action,
      entry.summary,
      JSON.stringify(entry.changes || []),
      createdAt,
    ]
  );
}

async function insertTrashItemRow(
  db: Awaited<ReturnType<typeof getDb>>,
  entry: {
    entityType: TrashEntityType;
    entityId: string;
    title: string;
    subtitle: string;
    amount: number;
    payload: unknown;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const expiresAt = computeTrashExpiryIso(now);
  await db.runAsync('DELETE FROM trash_items WHERE expires_at <= ?', [now]);
  await db.runAsync(
    `INSERT INTO trash_items (
      id, entity_type, entity_id, title, subtitle, amount, payload_json, deleted_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      `tr_${Crypto.randomUUID()}`,
      entry.entityType,
      entry.entityId,
      entry.title,
      entry.subtitle,
      roundMoney(entry.amount),
      JSON.stringify(entry.payload),
      now,
      expiresAt,
    ]
  );
}

export async function hashPin(pin: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `daily_vasool_pin:${pin}`
  );
}

export async function getSettings(): Promise<AppSettings> {
  const db = await getDb();
  const row = await db.getFirstAsync<SettingsRow>(
    'SELECT * FROM app_settings WHERE id = 1'
  );
  if (!row) {
    throw new Error('App settings row missing.');
  }
  return mapSettings(row);
}

const NON_DATA_SETTING_KEYS = new Set<keyof AppSettings>([
  'backupServerUrl',
  'backupEmail',
  'syncSecret',
  'deviceId',
  'deviceName',
  'lastSyncedSeq',
  'syncEpoch',
  'lastBackupAt',
  'lastLocalChangeAt',
  'pdfReminderEnabled',
  'lastAllTimePdfAt',
  'collectionsSortMode',
  'hasCompletedSetup',
  'hasSeenTour',
]);

type OutboxListener = () => void;
const outboxListeners = new Set<OutboxListener>();

export function subscribeOutboxChanges(listener: OutboxListener): () => void {
  outboxListeners.add(listener);
  return () => {
    outboxListeners.delete(listener);
  };
}

function notifyOutboxQueued(): void {
  for (const listener of Array.from(outboxListeners)) {
    try {
      listener();
    } catch {
      // Ignore listener errors so DB mutations always succeed cleanly.
    }
  }
}

async function enqueueOutboxMutation(
  db: Awaited<ReturnType<typeof getDb>>,
  entry: {
    entityType: SyncEntityType;
    entityId: string;
    action: SyncAction;
    payload: unknown;
  }
): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_outbox (
      mutation_id, entity_type, entity_id, action, payload_json, created_at, attempts, last_error
    ) VALUES (?, ?, ?, ?, ?, ?, 0, '')`,
    [
      Crypto.randomUUID(),
      entry.entityType,
      entry.entityId,
      entry.action,
      JSON.stringify(entry.payload ?? {}),
      new Date().toISOString(),
    ]
  );
}

async function touchLocalDataChange(): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE app_settings SET last_local_change_at = ? WHERE id = 1',
    [new Date().toISOString()]
  );
}

export async function updateSettings(
  patch: Partial<AppSettings>
): Promise<AppSettings> {
  const db = await getDb();
  const current = await getSettings();
  const normalizedPatch: Partial<AppSettings> = { ...patch };
  if (normalizedPatch.backupEmail !== undefined) {
    normalizedPatch.backupEmail = normalizedPatch.backupEmail.trim().toLowerCase();
  }
  const merged: AppSettings = { ...current, ...normalizedPatch };

  const hasAppDataEdit = (Object.keys(normalizedPatch) as (keyof AppSettings)[]).some(
    (k) => !NON_DATA_SETTING_KEYS.has(k)
  );
  const emailChanged =
    normalizedPatch.backupEmail !== undefined &&
    normalizedPatch.backupEmail !== current.backupEmail;

  let nextLastLocalChangeAt = merged.lastLocalChangeAt;
  if (normalizedPatch.lastLocalChangeAt === undefined && (hasAppDataEdit || emailChanged)) {
    nextLastLocalChangeAt = new Date().toISOString();
  }

  await db.runAsync(
    `UPDATE app_settings SET
      language = ?,
      currency_symbol = ?,
      default_category_id = ?,
      default_excluded_days_json = ?,
      pin_enabled = ?,
      pin_hash = ?,
      biometric_enabled = ?,
      backup_server_url = ?,
      backup_email = ?,
      sync_secret = ?,
      device_name = ?,
      last_synced_seq = ?,
      sync_epoch = ?,
      last_backup_at = ?,
      last_local_change_at = ?,
      pdf_reminder_enabled = ?,
      last_all_time_pdf_at = ?,
      collections_sort_mode = ?,
      has_completed_setup = ?,
      has_seen_tour = ?
     WHERE id = 1`,
    [
      merged.language,
      merged.currencySymbol,
      merged.defaultCategoryId,
      JSON.stringify(parseExcludedDaysJson(merged.defaultExcludedDays, false) || []),
      merged.pinEnabled ? 1 : 0,
      merged.pinHash,
      merged.biometricEnabled ? 1 : 0,
      merged.backupServerUrl,
      merged.backupEmail,
      merged.syncSecret,
      merged.deviceName ?? '',
      Math.max(0, Number(merged.lastSyncedSeq ?? 0)),
      Math.max(1, Number(merged.syncEpoch ?? 1)),
      merged.lastBackupAt,
      nextLastLocalChangeAt,
      merged.pdfReminderEnabled ? 1 : 0,
      merged.lastAllTimePdfAt,
      merged.collectionsSortMode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE',
      merged.hasCompletedSetup ? 1 : 0,
      merged.hasSeenTour ? 1 : 0,
    ]
  );

  return getSettings();
}

export async function listDcCategories(): Promise<DcCategory[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<DcCategoryRow>(
    'SELECT * FROM dc_categories ORDER BY sort_order ASC, target_days DESC, created_at ASC'
  );
  return rows.map(mapDcCategory);
}

export async function upsertDcCategory(input: {
  id?: string;
  name: string;
  targetDays: number;
  interestMode: DcInterestMode;
  interestPercent: number;
}): Promise<DcCategory> {
  const db = await getDb();
  const now = new Date().toISOString();
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required.');
  const targetDays = Math.max(1, Math.round(input.targetDays));
  const interestMode: DcInterestMode =
    input.interestMode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON';
  const interestPercent = Math.max(0, roundMoney(input.interestPercent));

  const id = input.id || `dc_${Crypto.randomUUID()}`;
  let saved: DcCategoryRow | null = null;
  await db.withTransactionAsync(async () => {
    if (input.id) {
      await db.runAsync(
        `UPDATE dc_categories
         SET name = ?, target_days = ?, interest_mode = ?, interest_percent = ?, updated_at = ?
         WHERE id = ?`,
        [name, targetDays, interestMode, interestPercent, now, id]
      );
    } else {
      const maxOrderRow = await db.getFirstAsync<{ max_order: number | null }>(
        'SELECT MAX(sort_order) as max_order FROM dc_categories'
      );
      const sortOrder = Number(maxOrderRow?.max_order ?? 10) + 1;
      await db.runAsync(
        `INSERT INTO dc_categories (
          id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [id, name, targetDays, interestMode, interestPercent, sortOrder, now, now]
      );
    }

    saved = await db.getFirstAsync<DcCategoryRow>(
      'SELECT * FROM dc_categories WHERE id = ?',
      [id]
    );
    if (!saved) throw new Error('Failed to save category.');
    await enqueueOutboxMutation(db, {
      entityType: 'CATEGORY',
      entityId: id,
      action: 'UPSERT',
      payload: mapDcCategory(saved),
    });
  });

  if (!saved) throw new Error('Failed to save category.');
  await touchLocalDataChange();
  notifyOutboxQueued();
  return mapDcCategory(saved);
}

export async function deleteDcCategory(id: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<DcCategoryRow>(
    'SELECT * FROM dc_categories WHERE id = ?',
    [id]
  );
  if (!row) return;
  if (row.is_default) {
    throw new Error('Default categories cannot be deleted.');
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM dc_categories WHERE id = ?', [id]);
    await enqueueOutboxMutation(db, {
      entityType: 'CATEGORY',
      entityId: id,
      action: 'DELETE',
      payload: { id },
    });
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function listBorrowers(): Promise<Borrower[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<BorrowerRow>(
    'SELECT * FROM borrowers ORDER BY name COLLATE NOCASE ASC'
  );
  return rows.map(mapBorrower);
}

export async function getBorrowerById(id: string): Promise<Borrower | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<BorrowerRow>(
    'SELECT * FROM borrowers WHERE id = ?',
    [id]
  );
  return row ? mapBorrower(row) : null;
}

export async function upsertBorrower(input: {
  id?: string;
  name: string;
  secondName?: string;
  phone?: string;
  area?: string;
  excludedDays?: WeekdayIndex[] | null;
  notes: string;
}): Promise<Borrower> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = input.id || Crypto.randomUUID();
  const secondName = (input.secondName || '').trim();
  const phone = (input.phone || '').trim();
  const area = (input.area || '').trim();
  const excludedDaysJson =
    input.excludedDays === undefined || input.excludedDays === null
      ? null
      : JSON.stringify(parseExcludedDaysJson(input.excludedDays, false) || []);

  let savedRow: BorrowerRow | null = null;
  await db.withTransactionAsync(async () => {
    if (input.id) {
      await db.runAsync(
        `UPDATE borrowers
         SET name = ?, second_name = ?, phone = ?, area = ?, excluded_days_json = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name.trim(),
          secondName,
          phone,
          area,
          excludedDaysJson,
          input.notes.trim(),
          now,
          id,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO borrowers (
          id, name, second_name, phone, area, excluded_days_json, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name.trim(),
          secondName,
          phone,
          area,
          excludedDaysJson,
          input.notes.trim(),
          now,
          now,
        ]
      );
    }
    savedRow = await db.getFirstAsync<BorrowerRow>(
      'SELECT * FROM borrowers WHERE id = ?',
      [id]
    );
    if (!savedRow) throw new Error('Failed to save borrower.');
    await enqueueOutboxMutation(db, {
      entityType: 'BORROWER',
      entityId: id,
      action: 'UPSERT',
      payload: mapBorrower(savedRow),
    });
  });

  if (!savedRow) throw new Error('Failed to save borrower.');
  await touchLocalDataChange();
  notifyOutboxQueued();
  return mapBorrower(savedRow);
}

export async function saveBorrowerRouteOrders(
  orderedBorrowerIds: string[]
): Promise<void> {
  if (orderedBorrowerIds.length === 0) return;
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (let idx = 0; idx < orderedBorrowerIds.length; idx++) {
      const bId = orderedBorrowerIds[idx];
      await db.runAsync(
        `UPDATE borrowers
         SET route_order = ?, updated_at = ?
         WHERE id = ?`,
        [idx + 1, now, bId]
      );
      const bRow = await db.getFirstAsync<BorrowerRow>(
        'SELECT * FROM borrowers WHERE id = ?',
        [bId]
      );
      if (bRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'BORROWER',
          entityId: bId,
          action: 'UPSERT',
          payload: mapBorrower(bRow),
        });
      }
    }
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function deleteBorrower(id: string): Promise<void> {
  const db = await getDb();
  const borrower = await getBorrowerById(id);
  if (!borrower) return;

  const settings = await getSettings();
  const bLoans = await listLoans(id);
  const loanIds = new Set(bLoans.map((l) => l.id));
  const bTxs = (await listTransactions()).filter(
    (tx) => tx.borrowerId === id || loanIds.has(tx.loanId)
  );
  const displayName = formatBorrowerDisplayName(borrower);
  const totalAmount = bLoans.reduce((s, l) => roundMoney(s + l.requestedAmount), 0);

  await db.withTransactionAsync(async () => {
    await insertTrashItemRow(db, {
      entityType: 'BORROWER',
      entityId: borrower.id,
      title: displayName,
      subtitle: `${bLoans.length} loans · ${bTxs.length} entries`,
      amount: totalAmount,
      payload: { borrower, loans: bLoans, transactions: bTxs },
    });
    await insertAuditLogRow(db, {
      entityType: 'BORROWER',
      entityId: borrower.id,
      borrowerId: borrower.id,
      borrowerName: displayName,
      action: 'DELETE',
      summary: `${displayName} (${bLoans.length} loans, ${formatCurrency(totalAmount, settings.currencySymbol)})`,
    });
    await db.runAsync('DELETE FROM borrowers WHERE id = ?', [id]);
    await enqueueOutboxMutation(db, {
      entityType: 'BORROWER',
      entityId: id,
      action: 'DELETE',
      payload: { id },
    });
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function listLoans(borrowerId?: string): Promise<Loan[]> {
  const db = await getDb();
  const rows = borrowerId
    ? await db.getAllAsync<LoanRow>(
        'SELECT * FROM loans WHERE borrower_id = ? ORDER BY created_at DESC',
        [borrowerId]
      )
    : await db.getAllAsync<LoanRow>(
        'SELECT * FROM loans ORDER BY created_at DESC'
      );
  return rows.map(mapLoan);
}

export async function getLoanById(id: string): Promise<Loan | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<LoanRow>(
    'SELECT * FROM loans WHERE id = ?',
    [id]
  );
  return row ? mapLoan(row) : null;
}

export async function listTransactions(loanId?: string): Promise<LoanTransaction[]> {
  const db = await getDb();
  const rows = loanId
    ? await db.getAllAsync<TransactionRow>(
        'SELECT * FROM transactions WHERE loan_id = ? ORDER BY tx_date DESC, tx_time DESC, created_at DESC',
        [loanId]
      )
    : await db.getAllAsync<TransactionRow>(
        'SELECT * FROM transactions ORDER BY tx_date DESC, tx_time DESC, created_at DESC'
      );
  return rows.map(mapTransaction);
}

async function recomputeLoanTotals(loanId: string): Promise<void> {
  const db = await getDb();
  const loanRow = await db.getFirstAsync<LoanRow>(
    'SELECT * FROM loans WHERE id = ?',
    [loanId]
  );
  if (!loanRow) return;

  if (loanRow.loan_type === 'MONTHLY_INTEREST') {
    const intRow = await db.getFirstAsync<{ total: number | null }>(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE loan_id = ? AND type = 'INTEREST_PAYMENT'`,
      [loanId]
    );
    const prinRow = await db.getFirstAsync<{ total: number | null }>(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE loan_id = ? AND type IN ('PRINCIPAL_RETURN', 'SETTLED_BY_RENEWAL')`,
      [loanId]
    );

    const interestPaidTotal = roundMoney(Number(intRow?.total ?? 0));
    const principalReturnedTotal = roundMoney(Number(prinRow?.total ?? 0));
    const principalRemaining = Math.max(
      0,
      roundMoney(Number(loanRow.requested_amount) - principalReturnedTotal)
    );
    const totalPaid = roundMoney(interestPaidTotal + principalReturnedTotal);

    let monthlyInterestAmount = roundMoney(Number(loanRow.monthly_interest_amount));
    const rate = Number(loanRow.interest_rate_percent ?? 0);
    if (Boolean(loanRow.recalc_interest_on_principal) && rate > 0) {
      monthlyInterestAmount = roundMoney((principalRemaining * rate) / 100);
    }

    let nextStatus: LoanStatus = loanRow.status;
    if (loanRow.settled_by_loan_id) {
      nextStatus = 'SETTLED';
    } else if (principalRemaining <= 0) {
      nextStatus = 'COMPLETED';
    } else {
      nextStatus = 'ACTIVE';
    }

    await db.runAsync(
      `UPDATE loans
       SET total_paid = ?,
           principal_remaining = ?,
           interest_paid_total = ?,
           principal_returned_total = ?,
           monthly_interest_amount = ?,
           status = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        totalPaid,
        principalRemaining,
        interestPaidTotal,
        principalReturnedTotal,
        monthlyInterestAmount,
        nextStatus,
        new Date().toISOString(),
        loanId,
      ]
    );
    return;
  }

  const sumRow = await db.getFirstAsync<{ total: number | null }>(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE loan_id = ? AND type IN ('PAYMENT', 'SETTLED_BY_RENEWAL')`,
    [loanId]
  );

  const totalPaid = roundMoney(Number(sumRow?.total ?? 0));
  const totalPayable = roundMoney(Number(loanRow.total_payable));

  let nextStatus: LoanStatus = loanRow.status;
  if (loanRow.settled_by_loan_id) {
    nextStatus = 'SETTLED';
  } else if (totalPaid >= totalPayable) {
    nextStatus = 'COMPLETED';
  } else {
    nextStatus = 'ACTIVE';
  }

  await db.runAsync(
    `UPDATE loans SET total_paid = ?, status = ?, updated_at = ? WHERE id = ?`,
    [totalPaid, nextStatus, new Date().toISOString(), loanId]
  );
}

export interface CreateLoanInput {
  borrowerId: string;
  loanType?: LoanType;
  categoryId: string;
  categoryName: string;
  interestMode: DcInterestMode;
  requestedAmount: number;
  upfrontDeduction: number;
  dailyInstallment: number;
  targetDays: number;
  totalPayable: number;
  interestRatePercent?: number;
  monthlyInterestAmount?: number;
  monthlyDueDay?: number;
  recalcInterestOnPrincipal?: boolean;
  startDate: string;
  notes: string;
  settleLoanIds: string[];
}

export async function createLoanWithOptionalSettlement(
  input: CreateLoanInput
): Promise<Loan> {
  const db = await getDb();
  const borrower = await getBorrowerById(input.borrowerId);
  if (!borrower) {
    throw new Error('Borrower not found.');
  }

  const newLoanId = Crypto.randomUUID();
  const now = new Date().toISOString();

  const loanType: LoanType =
    input.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY';
  const requestedAmount = roundMoney(input.requestedAmount);
  const upfrontDeduction = roundMoney(input.upfrontDeduction);
  const disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));
  const dailyInstallment = roundMoney(input.dailyInstallment);
  const targetDays = Math.max(1, Math.round(input.targetDays));
  const totalPayable =
    loanType === 'MONTHLY_INTEREST'
      ? requestedAmount
      : roundMoney(input.totalPayable);
  const interestRatePercent = roundMoney(input.interestRatePercent ?? 0);
  const monthlyInterestAmount = roundMoney(input.monthlyInterestAmount ?? 0);
  const monthlyDueDay = Math.min(31, Math.max(1, Math.round(input.monthlyDueDay ?? 1)));
  const recalcInterestOnPrincipal = input.recalcInterestOnPrincipal ?? true;
  const principalRemaining = loanType === 'MONTHLY_INTEREST' ? requestedAmount : 0;

  await db.withTransactionAsync(async () => {
    let settledOldBalance = 0;
    const loansToSettle: { id: string; remaining: number }[] = [];

    for (const oldLoanId of input.settleLoanIds) {
      const oldRow = await db.getFirstAsync<LoanRow>(
        'SELECT * FROM loans WHERE id = ? AND borrower_id = ? AND status = ?',
        [oldLoanId, input.borrowerId, 'ACTIVE']
      );
      if (oldRow) {
        const isMonthly = oldRow.loan_type === 'MONTHLY_INTEREST';
        const remaining = isMonthly
          ? Math.max(0, roundMoney(Number(oldRow.principal_remaining)))
          : Math.max(
              0,
              roundMoney(Number(oldRow.total_payable) - Number(oldRow.total_paid))
            );
        if (remaining > 0) {
          settledOldBalance = roundMoney(settledOldBalance + remaining);
          loansToSettle.push({ id: oldRow.id, remaining });
        }
      }
    }

    if (settledOldBalance > disbursedAmount) {
      throw new Error('Settled old balance exceeds disbursable loan amount.');
    }

    const netCashHanded = roundMoney(disbursedAmount - settledOldBalance);

    await db.runAsync(
      `INSERT INTO loans (
        id, borrower_id, loan_type, category_id, category_name, interest_mode,
        requested_amount, upfront_deduction, disbursed_amount,
        settled_old_balance, net_cash_handed, daily_installment, target_days,
        total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
        monthly_due_day, recalc_interest_on_principal, principal_remaining,
        interest_paid_total, principal_returned_total,
        status, settled_by_loan_id, start_date, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, 0, 'ACTIVE', NULL, ?, ?, ?, ?)`,
      [
        newLoanId,
        input.borrowerId,
        loanType,
        input.categoryId || (loanType === 'MONTHLY_INTEREST' ? 'monthly' : 'dc_100'),
        input.categoryName || (loanType === 'MONTHLY_INTEREST' ? 'Monthly' : `${targetDays} Days`),
        input.interestMode || 'ADD_ON',
        requestedAmount,
        upfrontDeduction,
        disbursedAmount,
        settledOldBalance,
        netCashHanded,
        dailyInstallment,
        targetDays,
        totalPayable,
        interestRatePercent,
        monthlyInterestAmount,
        monthlyDueDay,
        recalcInterestOnPrincipal ? 1 : 0,
        principalRemaining,
        input.startDate,
        input.notes.trim(),
        now,
        now,
      ]
    );

    const newLoanRow = await db.getFirstAsync<LoanRow>(
      'SELECT * FROM loans WHERE id = ?',
      [newLoanId]
    );
    if (newLoanRow) {
      await enqueueOutboxMutation(db, {
        entityType: 'LOAN',
        entityId: newLoanId,
        action: 'UPSERT',
        payload: mapLoan(newLoanRow),
      });
    }

    for (const item of loansToSettle) {
      const txId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO transactions (
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
        ) VALUES (?, ?, ?, 'SETTLED_BY_RENEWAL', ?, ?, ?, NULL, ?, ?, ?)`,
        [
          txId,
          item.id,
          input.borrowerId,
          item.remaining,
          input.startDate,
          toTimeString(),
          'Settled by renewal loan',
          newLoanId,
          now,
        ]
      );

      await db.runAsync(
        `UPDATE loans
         SET status = 'SETTLED', settled_by_loan_id = ?, updated_at = ?
         WHERE id = ?`,
        [newLoanId, now, item.id]
      );
      await recomputeLoanTotals(item.id);

      const settledTxRow = await db.getFirstAsync<TransactionRow>(
        'SELECT * FROM transactions WHERE id = ?',
        [txId]
      );
      if (settledTxRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'TRANSACTION',
          entityId: txId,
          action: 'UPSERT',
          payload: mapTransaction(settledTxRow),
        });
      }
      const settledLoanRow = await db.getFirstAsync<LoanRow>(
        'SELECT * FROM loans WHERE id = ?',
        [item.id]
      );
      if (settledLoanRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'LOAN',
          entityId: item.id,
          action: 'UPSERT',
          payload: mapLoan(settledLoanRow),
        });
      }
    }
  });

  const created = await getLoanById(newLoanId);
  if (!created) throw new Error('Failed to create loan.');
  await touchLocalDataChange();
  notifyOutboxQueued();
  return created;
}

async function computeTxPeriodNumber(
  loan: Loan,
  existingTxs: LoanTransaction[],
  txDate: string
): Promise<number> {
  if (loan.loanType === 'MONTHLY_INTEREST') {
    return Math.max(
      1,
      computeMonthlyLoanProgress(loan, existingTxs, txDate).monthsElapsed
    );
  }
  const [borrower, settings] = await Promise.all([
    getBorrowerById(loan.borrowerId),
    getSettings(),
  ]);
  const excluded = getEffectiveExcludedDays(borrower ?? undefined, settings);
  return Math.max(
    1,
    computeLoanProgress(loan, existingTxs, txDate, excluded).daysElapsed
  );
}

export interface UpdateLoanInput {
  loanId: string;
  categoryId?: string;
  categoryName?: string;
  interestMode?: DcInterestMode;
  requestedAmount: number;
  upfrontDeduction: number;
  dailyInstallment: number;
  targetDays: number;
  totalPayable: number;
  interestRatePercent?: number;
  monthlyInterestAmount?: number;
  monthlyDueDay?: number;
  recalcInterestOnPrincipal?: boolean;
  startDate: string;
  notes: string;
}

export async function updateLoan(input: UpdateLoanInput): Promise<Loan> {
  const db = await getDb();
  const loan = await getLoanById(input.loanId);
  if (!loan) throw new Error('Loan not found.');
  if (loan.status === 'SETTLED') {
    throw new Error('Settled renewal loans cannot be edited directly.');
  }

  const requestedAmount = roundMoney(input.requestedAmount);
  const upfrontDeduction = roundMoney(input.upfrontDeduction);
  const disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));

  if (disbursedAmount < loan.settledOldBalance) {
    throw new Error(
      `Disbursable cash (${disbursedAmount}) cannot be less than settled old balance (${loan.settledOldBalance}).`
    );
  }

  const netCashHanded = roundMoney(disbursedAmount - loan.settledOldBalance);
  const dailyInstallment = roundMoney(input.dailyInstallment);
  const targetDays = Math.max(1, Math.round(input.targetDays));
  const totalPayable =
    loan.loanType === 'MONTHLY_INTEREST'
      ? requestedAmount
      : roundMoney(input.totalPayable);
  const interestRatePercent = roundMoney(input.interestRatePercent ?? 0);
  const monthlyInterestAmount = roundMoney(input.monthlyInterestAmount ?? 0);
  const monthlyDueDay = Math.min(31, Math.max(1, Math.round(input.monthlyDueDay ?? 1)));
  const recalcInterestOnPrincipal = input.recalcInterestOnPrincipal ?? true;
  const categoryId = input.categoryId ?? loan.categoryId;
  const categoryName = input.categoryName ?? loan.categoryName;
  const interestMode = input.interestMode ?? loan.interestMode;

  if (loan.loanType === 'MONTHLY_INTEREST') {
    if (requestedAmount < loan.principalReturnedTotal) {
      throw new Error(
        `Principal (${requestedAmount}) cannot be less than already returned principal (${loan.principalReturnedTotal}).`
      );
    }
  } else if (totalPayable < loan.totalPaid) {
    throw new Error(
      `Total payable (${totalPayable}) cannot be less than already paid amount (${loan.totalPaid}).`
    );
  }

  const now = new Date().toISOString();
  const [borrower, settings] = await Promise.all([
    getBorrowerById(loan.borrowerId),
    getSettings(),
  ]);
  const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : '';

  const previewNewLoan: Loan = {
    ...loan,
    categoryId,
    categoryName,
    interestMode,
    requestedAmount,
    upfrontDeduction,
    dailyInstallment:
      loan.loanType === 'MONTHLY_INTEREST' ? monthlyInterestAmount : dailyInstallment,
    targetDays: loan.loanType === 'MONTHLY_INTEREST' ? 1 : targetDays,
    totalPayable,
    interestRatePercent,
    monthlyInterestAmount,
    monthlyDueDay,
    startDate: input.startDate,
    notes: input.notes.trim(),
  };
  const changes = buildLoanEditChanges(loan, previewNewLoan, settings.currencySymbol);

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE loans
       SET category_id = ?,
           category_name = ?,
           interest_mode = ?,
           requested_amount = ?,
           upfront_deduction = ?,
           disbursed_amount = ?,
           net_cash_handed = ?,
           daily_installment = ?,
           target_days = ?,
           total_payable = ?,
           interest_rate_percent = ?,
           monthly_interest_amount = ?,
           monthly_due_day = ?,
           recalc_interest_on_principal = ?,
           start_date = ?,
           notes = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        categoryId,
        categoryName,
        interestMode,
        requestedAmount,
        upfrontDeduction,
        disbursedAmount,
        netCashHanded,
        loan.loanType === 'MONTHLY_INTEREST' ? monthlyInterestAmount : dailyInstallment,
        loan.loanType === 'MONTHLY_INTEREST' ? 1 : targetDays,
        totalPayable,
        interestRatePercent,
        monthlyInterestAmount,
        monthlyDueDay,
        recalcInterestOnPrincipal ? 1 : 0,
        input.startDate,
        input.notes.trim(),
        now,
        loan.id,
      ]
    );
    await recomputeLoanTotals(loan.id);
    const updatedLoanRow = await db.getFirstAsync<LoanRow>(
      'SELECT * FROM loans WHERE id = ?',
      [loan.id]
    );
    if (updatedLoanRow) {
      await enqueueOutboxMutation(db, {
        entityType: 'LOAN',
        entityId: loan.id,
        action: 'UPSERT',
        payload: mapLoan(updatedLoanRow),
      });
    }
    if (changes.length > 0) {
      await insertAuditLogRow(db, {
        entityType: 'LOAN',
        entityId: loan.id,
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        borrowerName,
        action: 'EDIT',
        summary: buildChangesSummary(changes),
        changes,
        createdAt: now,
      });
    }
  });

  const updated = await getLoanById(loan.id);
  if (!updated) throw new Error('Failed to load updated loan.');
  await touchLocalDataChange();
  notifyOutboxQueued();
  return updated;
}

export async function recordLoanPaymentOrSkip(input: {
  loanId: string;
  type: 'PAYMENT' | 'INTEREST_PAYMENT' | 'PRINCIPAL_RETURN' | 'MISSED';
  amount: number;
  txDate: string;
  txTime?: string;
  note: string;
}): Promise<void> {
  const db = await getDb();
  const loan = await getLoanById(input.loanId);
  if (!loan) throw new Error('Loan not found.');

  const amount = input.type === 'MISSED' ? 0 : roundMoney(input.amount);
  if (input.type !== 'MISSED') {
    if (amount <= 0) throw new Error('Payment amount must be greater than zero.');
    if (loan.loanType === 'MONTHLY_INTEREST') {
      if (input.type === 'PRINCIPAL_RETURN' && amount > loan.principalRemaining) {
        throw new Error(
          `Principal return exceeds remaining principal (${loan.principalRemaining}).`
        );
      }
    } else {
      const remaining = Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));
      if (amount > remaining) {
        throw new Error(`Payment exceeds remaining balance (${remaining}).`);
      }
    }
  }

  const existingTxs = await listTransactions(loan.id);
  const periodNumber = await computeTxPeriodNumber(loan, existingTxs, input.txDate);

  const txId = Crypto.randomUUID();
  const now = new Date().toISOString();
  const txTime = input.txTime?.trim() || toTimeString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO transactions (
        id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        txId,
        loan.id,
        loan.borrowerId,
        input.type,
        amount,
        input.txDate,
        txTime,
        periodNumber,
        input.note.trim(),
        now,
      ]
    );
    await recomputeLoanTotals(loan.id);
    const savedTxRow = await db.getFirstAsync<TransactionRow>(
      'SELECT * FROM transactions WHERE id = ?',
      [txId]
    );
    if (savedTxRow) {
      await enqueueOutboxMutation(db, {
        entityType: 'TRANSACTION',
        entityId: txId,
        action: 'UPSERT',
        payload: mapTransaction(savedTxRow),
      });
    }
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function updateTransaction(input: {
  txId: string;
  type: 'PAYMENT' | 'INTEREST_PAYMENT' | 'PRINCIPAL_RETURN' | 'MISSED';
  amount: number;
  txDate: string;
  txTime?: string;
  note: string;
}): Promise<void> {
  const db = await getDb();
  const existingRow = await db.getFirstAsync<TransactionRow>(
    'SELECT * FROM transactions WHERE id = ?',
    [input.txId]
  );
  if (!existingRow) throw new Error('Transaction not found.');
  if (existingRow.type === 'SETTLED_BY_RENEWAL') {
    throw new Error('Cannot edit a renewal settlement entry directly.');
  }

  const loan = await getLoanById(existingRow.loan_id);
  if (!loan) throw new Error('Loan not found.');

  const amount = input.type === 'MISSED' ? 0 : roundMoney(input.amount);
  if (input.type !== 'MISSED') {
    if (amount <= 0) throw new Error('Payment amount must be greater than zero.');
    if (loan.loanType === 'MONTHLY_INTEREST') {
      if (input.type === 'PRINCIPAL_RETURN') {
        const credit =
          existingRow.type === 'PRINCIPAL_RETURN' ? Number(existingRow.amount) : 0;
        const maxPrincipal = roundMoney(loan.principalRemaining + credit);
        if (amount > maxPrincipal) {
          throw new Error(
            `Principal return exceeds remaining principal (${maxPrincipal}).`
          );
        }
      }
    } else {
      const credit = existingRow.type === 'PAYMENT' ? Number(existingRow.amount) : 0;
      const maxAllowed = roundMoney(
        Math.max(0, loan.totalPayable - loan.totalPaid) + credit
      );
      if (amount > maxAllowed) {
        throw new Error(`Payment exceeds remaining balance (${maxAllowed}).`);
      }
    }
  }

  const otherTxs = (await listTransactions(loan.id)).filter(
    (tx) => tx.id !== input.txId
  );
  const periodNumber = await computeTxPeriodNumber(loan, otherTxs, input.txDate);
  const txTime = input.txTime?.trim() || existingRow.tx_time || toTimeString();
  const [borrower, settings] = await Promise.all([
    getBorrowerById(loan.borrowerId),
    getSettings(),
  ]);
  const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : '';
  const oldTx = mapTransaction(existingRow);
  const changes = buildTransactionEditChanges(
    oldTx,
    {
      type: input.type,
      amount,
      txDate: input.txDate,
      txTime,
      note: input.note,
    },
    settings.currencySymbol
  );

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE transactions
       SET type = ?, amount = ?, tx_date = ?, tx_time = ?, day_number = ?, note = ?
       WHERE id = ?`,
      [
        input.type,
        amount,
        input.txDate,
        txTime,
        periodNumber,
        input.note.trim(),
        input.txId,
      ]
    );
    await recomputeLoanTotals(loan.id);
    const savedTxRow = await db.getFirstAsync<TransactionRow>(
      'SELECT * FROM transactions WHERE id = ?',
      [input.txId]
    );
    if (savedTxRow) {
      await enqueueOutboxMutation(db, {
        entityType: 'TRANSACTION',
        entityId: input.txId,
        action: 'UPSERT',
        payload: mapTransaction(savedTxRow),
      });
    }
    if (changes.length > 0) {
      await insertAuditLogRow(db, {
        entityType: 'TRANSACTION',
        entityId: input.txId,
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        borrowerName,
        action: 'EDIT',
        summary: buildChangesSummary(changes),
        changes,
      });
    }
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function deleteTransaction(txId: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<TransactionRow>(
    'SELECT * FROM transactions WHERE id = ?',
    [txId]
  );
  if (!row) return;
  if (row.type === 'SETTLED_BY_RENEWAL') {
    throw new Error('Cannot delete a renewal settlement entry directly.');
  }

  const tx = mapTransaction(row);
  const [borrower, settings] = await Promise.all([
    getBorrowerById(row.borrower_id),
    getSettings(),
  ]);
  const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : '';

  await db.withTransactionAsync(async () => {
    await insertTrashItemRow(db, {
      entityType: 'TRANSACTION',
      entityId: tx.id,
      title: borrowerName || 'Payment',
      subtitle: `${tx.type} · ${isoToDmy(tx.txDate, '/')}`,
      amount: tx.amount,
      payload: { transaction: tx },
    });
    await insertAuditLogRow(db, {
      entityType: 'TRANSACTION',
      entityId: tx.id,
      loanId: tx.loanId,
      borrowerId: tx.borrowerId,
      borrowerName,
      action: 'DELETE',
      summary: `${formatCurrency(tx.amount, settings.currencySymbol)} (${isoToDmy(tx.txDate, '/')})`,
    });
    await db.runAsync('DELETE FROM transactions WHERE id = ?', [txId]);
    await recomputeLoanTotals(row.loan_id);
    await enqueueOutboxMutation(db, {
      entityType: 'TRANSACTION',
      entityId: txId,
      action: 'DELETE',
      payload: { id: txId },
    });
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function deleteLoan(loanId: string): Promise<void> {
  const db = await getDb();
  const loan = await getLoanById(loanId);
  if (!loan) return;

  const [borrower, loanTxs, settings] = await Promise.all([
    getBorrowerById(loan.borrowerId),
    listTransactions(loanId),
    getSettings(),
  ]);
  const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : '';

  await db.withTransactionAsync(async () => {
    await insertTrashItemRow(db, {
      entityType: 'LOAN',
      entityId: loan.id,
      title: borrowerName || 'Loan',
      subtitle: `${loan.loanType === 'MONTHLY_INTEREST' ? 'Monthly' : loan.categoryName || 'Daily'} · ${isoToDmy(loan.startDate, '/')} · ${loanTxs.length} entries`,
      amount: loan.requestedAmount,
      payload: { loan, transactions: loanTxs },
    });
    await insertAuditLogRow(db, {
      entityType: 'LOAN',
      entityId: loan.id,
      loanId: loan.id,
      borrowerId: loan.borrowerId,
      borrowerName,
      action: 'DELETE',
      summary: `${formatCurrency(loan.requestedAmount, settings.currencySymbol)} (${isoToDmy(loan.startDate, '/')})`,
    });
    await db.runAsync('DELETE FROM loans WHERE id = ?', [loanId]);
    await enqueueOutboxMutation(db, {
      entityType: 'LOAN',
      entityId: loanId,
      action: 'DELETE',
      payload: { id: loanId },
    });
  });
  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function listTrashItems(): Promise<TrashItem[]> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync('DELETE FROM trash_items WHERE expires_at <= ?', [now]);
  const rows = await db.getAllAsync<TrashRow>(
    'SELECT * FROM trash_items ORDER BY deleted_at DESC'
  );
  return rows.map(mapTrashRow);
}

export async function permanentlyDeleteTrashItem(trashId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM trash_items WHERE id = ?', [trashId]);
}

export async function emptyTrash(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM trash_items');
}

export async function restoreTrashItem(trashId: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<TrashRow>(
    'SELECT * FROM trash_items WHERE id = ?',
    [trashId]
  );
  if (!row) throw new Error('Deleted item not found or expired.');

  const item = mapTrashRow(row);
  const parsed = JSON.parse(item.payloadJson);
  const settings = await getSettings();

  if (item.entityType === 'TRANSACTION') {
    const tx = parsed.transaction as LoanTransaction;
    const parentLoan = await getLoanById(tx.loanId);
    if (!parentLoan) {
      throw new Error('Restore the parent loan from Trash before restoring this payment.');
    }
    const borrower = await getBorrowerById(tx.borrowerId);
    const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : item.title;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO transactions (
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tx.id,
          tx.loanId,
          tx.borrowerId,
          tx.type,
          tx.amount ?? 0,
          tx.txDate,
          tx.txTime || '',
          tx.dayNumber ?? null,
          tx.note || '',
          tx.relatedLoanId || null,
          tx.createdAt || new Date().toISOString(),
        ]
      );
      await recomputeLoanTotals(tx.loanId);
      const restoredTxRow = await db.getFirstAsync<TransactionRow>(
        'SELECT * FROM transactions WHERE id = ?',
        [tx.id]
      );
      if (restoredTxRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'TRANSACTION',
          entityId: tx.id,
          action: 'UPSERT',
          payload: mapTransaction(restoredTxRow),
        });
      }
      await db.runAsync('DELETE FROM trash_items WHERE id = ?', [trashId]);
      await insertAuditLogRow(db, {
        entityType: 'TRANSACTION',
        entityId: tx.id,
        loanId: tx.loanId,
        borrowerId: tx.borrowerId,
        borrowerName,
        action: 'RESTORE',
        summary: `${formatCurrency(tx.amount, settings.currencySymbol)} (${isoToDmy(tx.txDate, '/')})`,
      });
    });
  } else if (item.entityType === 'LOAN') {
    const loan = parsed.loan as Loan;
    const txs = (parsed.transactions || []) as LoanTransaction[];
    const parentBorrower = await getBorrowerById(loan.borrowerId);
    if (!parentBorrower) {
      throw new Error('Restore the borrower from Trash before restoring this loan.');
    }
    const borrowerName = formatBorrowerDisplayName(parentBorrower);

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO loans (
          id, borrower_id, loan_type, category_id, category_name, interest_mode,
          requested_amount, upfront_deduction, disbursed_amount,
          settled_old_balance, net_cash_handed, daily_installment, target_days,
          total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
          monthly_due_day, recalc_interest_on_principal, principal_remaining,
          interest_paid_total, principal_returned_total,
          status, settled_by_loan_id, start_date, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loan.id,
          loan.borrowerId,
          loan.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY',
          loan.categoryId || 'dc_100',
          loan.categoryName || `${loan.targetDays || 100} Days`,
          loan.interestMode || 'ADD_ON',
          loan.requestedAmount,
          loan.upfrontDeduction ?? 0,
          loan.disbursedAmount,
          loan.settledOldBalance ?? 0,
          loan.netCashHanded ?? loan.disbursedAmount,
          loan.dailyInstallment ?? 0,
          loan.targetDays ?? 100,
          loan.totalPayable,
          loan.totalPaid ?? 0,
          loan.interestRatePercent ?? 0,
          loan.monthlyInterestAmount ?? 0,
          loan.monthlyDueDay ?? 1,
          loan.recalcInterestOnPrincipal === false ? 0 : 1,
          loan.principalRemaining ?? 0,
          loan.interestPaidTotal ?? 0,
          loan.principalReturnedTotal ?? 0,
          loan.status || 'ACTIVE',
          loan.settledByLoanId || null,
          loan.startDate,
          loan.notes || '',
          loan.createdAt || new Date().toISOString(),
          new Date().toISOString(),
        ]
      );
      for (const tx of txs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO transactions (
            id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.loanId,
            tx.borrowerId,
            tx.type,
            tx.amount ?? 0,
            tx.txDate,
            tx.txTime || '',
            tx.dayNumber ?? null,
            tx.note || '',
            tx.relatedLoanId || null,
            tx.createdAt || new Date().toISOString(),
          ]
        );
      }
      await recomputeLoanTotals(loan.id);
      const restoredLoanRow = await db.getFirstAsync<LoanRow>(
        'SELECT * FROM loans WHERE id = ?',
        [loan.id]
      );
      if (restoredLoanRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'LOAN',
          entityId: loan.id,
          action: 'UPSERT',
          payload: mapLoan(restoredLoanRow),
        });
      }
      for (const tx of txs) {
        const restoredTxRow = await db.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?',
          [tx.id]
        );
        if (restoredTxRow) {
          await enqueueOutboxMutation(db, {
            entityType: 'TRANSACTION',
            entityId: tx.id,
            action: 'UPSERT',
            payload: mapTransaction(restoredTxRow),
          });
        }
      }
      await db.runAsync('DELETE FROM trash_items WHERE id = ?', [trashId]);
      await insertAuditLogRow(db, {
        entityType: 'LOAN',
        entityId: loan.id,
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        borrowerName,
        action: 'RESTORE',
        summary: `${formatCurrency(loan.requestedAmount, settings.currencySymbol)} (${txs.length} entries)`,
      });
    });
  } else if (item.entityType === 'BORROWER') {
    const b = parsed.borrower as Borrower;
    const bLoans = (parsed.loans || []) as Loan[];
    const bTxs = (parsed.transactions || []) as LoanTransaction[];
    const borrowerName = formatBorrowerDisplayName(b);

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO borrowers (
          id, name, second_name, phone, area, excluded_days_json, route_order, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.id,
          b.name,
          b.secondName || '',
          b.phone || '',
          b.area || '',
          b.excludedDays === undefined || b.excludedDays === null
            ? null
            : JSON.stringify(parseExcludedDaysJson(b.excludedDays, false) || []),
          b.routeOrder ?? null,
          b.notes || '',
          b.createdAt || new Date().toISOString(),
          new Date().toISOString(),
        ]
      );
      for (const loan of bLoans) {
        await db.runAsync(
          `INSERT OR REPLACE INTO loans (
            id, borrower_id, loan_type, category_id, category_name, interest_mode,
            requested_amount, upfront_deduction, disbursed_amount,
            settled_old_balance, net_cash_handed, daily_installment, target_days,
            total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
            monthly_due_day, recalc_interest_on_principal, principal_remaining,
            interest_paid_total, principal_returned_total,
            status, settled_by_loan_id, start_date, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            loan.id,
            loan.borrowerId,
            loan.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY',
            loan.categoryId || 'dc_100',
            loan.categoryName || `${loan.targetDays || 100} Days`,
            loan.interestMode || 'ADD_ON',
            loan.requestedAmount,
            loan.upfrontDeduction ?? 0,
            loan.disbursedAmount,
            loan.settledOldBalance ?? 0,
            loan.netCashHanded ?? loan.disbursedAmount,
            loan.dailyInstallment ?? 0,
            loan.targetDays ?? 100,
            loan.totalPayable,
            loan.totalPaid ?? 0,
            loan.interestRatePercent ?? 0,
            loan.monthlyInterestAmount ?? 0,
            loan.monthlyDueDay ?? 1,
            loan.recalcInterestOnPrincipal === false ? 0 : 1,
            loan.principalRemaining ?? 0,
            loan.interestPaidTotal ?? 0,
            loan.principalReturnedTotal ?? 0,
            loan.status || 'ACTIVE',
            loan.settledByLoanId || null,
            loan.startDate,
            loan.notes || '',
            loan.createdAt || new Date().toISOString(),
            new Date().toISOString(),
          ]
        );
      }
      for (const tx of bTxs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO transactions (
            id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.loanId,
            tx.borrowerId,
            tx.type,
            tx.amount ?? 0,
            tx.txDate,
            tx.txTime || '',
            tx.dayNumber ?? null,
            tx.note || '',
            tx.relatedLoanId || null,
            tx.createdAt || new Date().toISOString(),
          ]
        );
      }
      const restoredBorrowerRow = await db.getFirstAsync<BorrowerRow>(
        'SELECT * FROM borrowers WHERE id = ?',
        [b.id]
      );
      if (restoredBorrowerRow) {
        await enqueueOutboxMutation(db, {
          entityType: 'BORROWER',
          entityId: b.id,
          action: 'UPSERT',
          payload: mapBorrower(restoredBorrowerRow),
        });
      }
      for (const loan of bLoans) {
        const restoredLoanRow = await db.getFirstAsync<LoanRow>(
          'SELECT * FROM loans WHERE id = ?',
          [loan.id]
        );
        if (restoredLoanRow) {
          await enqueueOutboxMutation(db, {
            entityType: 'LOAN',
            entityId: loan.id,
            action: 'UPSERT',
            payload: mapLoan(restoredLoanRow),
          });
        }
      }
      for (const tx of bTxs) {
        const restoredTxRow = await db.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?',
          [tx.id]
        );
        if (restoredTxRow) {
          await enqueueOutboxMutation(db, {
            entityType: 'TRANSACTION',
            entityId: tx.id,
            action: 'UPSERT',
            payload: mapTransaction(restoredTxRow),
          });
        }
      }
      await db.runAsync('DELETE FROM trash_items WHERE id = ?', [trashId]);
      await insertAuditLogRow(db, {
        entityType: 'BORROWER',
        entityId: b.id,
        borrowerId: b.id,
        borrowerName,
        action: 'RESTORE',
        summary: `${borrowerName} (${bLoans.length} loans)`,
      });
    });
  }

  await touchLocalDataChange();
  notifyOutboxQueued();
}

export async function listAuditLogs(options?: {
  loanId?: string;
  limit?: number;
}): Promise<AuditLogEntry[]> {
  const db = await getDb();
  const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
  const rows = options?.loanId
    ? await db.getAllAsync<AuditLogRow>(
        'SELECT * FROM audit_logs WHERE loan_id = ? ORDER BY created_at DESC LIMIT ?',
        [options.loanId, limit]
      )
    : await db.getAllAsync<AuditLogRow>(
        'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?',
        [limit]
      );
  return rows.map(mapAuditRow);
}

export async function listRestoreSafetySnapshots(): Promise<RestoreSafetySnapshot[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Omit<SafetySnapshotRow, 'payload_json'>>(
    `SELECT id, created_at, note, borrower_count, loan_count, transaction_count
     FROM restore_safety_snapshots
     ORDER BY created_at DESC`
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    note: r.note,
    borrowerCount: r.borrower_count,
    loanCount: r.loan_count,
    transactionCount: r.transaction_count,
  }));
}

export async function restoreFromSafetySnapshot(
  safetyId: string
): Promise<{ borrowers: number; loans: number; transactions: number }> {
  const db = await getDb();
  const row = await db.getFirstAsync<SafetySnapshotRow>(
    'SELECT * FROM restore_safety_snapshots WHERE id = ?',
    [safetyId]
  );
  if (!row) {
    throw new Error('Safety snapshot not found.');
  }
  const payload = JSON.parse(row.payload_json) as BackupPayload;
  return restoreFromBackupPayload(payload, {
    safetyNote: 'Pre-undo safety snapshot',
  });
}

export async function computeDashboardMetrics(
  borrowers: Borrower[],
  loans: Loan[],
  transactions: LoanTransaction[],
  todayIso: string = toIsoDate(),
  settings: Pick<AppSettings, 'defaultExcludedDays'> = { defaultExcludedDays: [] }
): Promise<DashboardMetrics> {
  const todayDom = parseIsoDate(todayIso).getDate();
  const borrowerMap = new Map(borrowers.map((b) => [b.id, b]));
  const txByLoan = new Map<string, LoanTransaction[]>();
  for (const tx of transactions) {
    const arr = txByLoan.get(tx.loanId) || [];
    arr.push(tx);
    txByLoan.set(tx.loanId, arr);
  }

  let activeLoanCount = 0;
  let activeDailyLoanCount = 0;
  let activeMonthlyLoanCount = 0;
  let totalRequestedActive = 0;
  let totalUpfrontCutActive = 0;
  let totalDisbursedActive = 0;
  let totalPayableActive = 0;
  let totalCollectedActive = 0;
  let totalOutstandingActive = 0;
  let monthlyPrincipalActive = 0;
  let monthlyPendingInterestTotal = 0;
  let expectedTotalProfit = 0;
  let expectedTodayRoute = 0;

  for (const loan of loans) {
    if (loan.status === 'ACTIVE') {
      activeLoanCount += 1;
      totalRequestedActive = roundMoney(totalRequestedActive + loan.requestedAmount);
      totalUpfrontCutActive = roundMoney(totalUpfrontCutActive + loan.upfrontDeduction);
      totalDisbursedActive = roundMoney(totalDisbursedActive + loan.disbursedAmount);
      totalCollectedActive = roundMoney(totalCollectedActive + loan.totalPaid);

      const remaining = getLoanOutstandingAmount(loan);
      totalOutstandingActive = roundMoney(totalOutstandingActive + remaining);

      if (loan.loanType === 'MONTHLY_INTEREST') {
        activeMonthlyLoanCount += 1;
        monthlyPrincipalActive = roundMoney(monthlyPrincipalActive + remaining);
        const monthlyProg = computeMonthlyLoanProgress(
          loan,
          txByLoan.get(loan.id) || [],
          todayIso
        );
        monthlyPendingInterestTotal = roundMoney(
          monthlyPendingInterestTotal + monthlyProg.pendingInterestTotal
        );
        totalOutstandingActive = roundMoney(
          totalOutstandingActive + monthlyProg.pendingInterestTotal
        );
        totalPayableActive = roundMoney(
          totalPayableActive + loan.principalRemaining + loan.totalPaid
        );
        expectedTotalProfit = roundMoney(
          expectedTotalProfit + loan.interestPaidTotal + loan.upfrontDeduction
        );
        if (loan.monthlyDueDay === todayDom && remaining > 0) {
          expectedTodayRoute = roundMoney(
            expectedTodayRoute + loan.monthlyInterestAmount
          );
        }
      } else {
        activeDailyLoanCount += 1;
        totalPayableActive = roundMoney(totalPayableActive + loan.totalPayable);
        expectedTotalProfit = roundMoney(
          expectedTotalProfit + Math.max(0, loan.totalPayable - loan.disbursedAmount)
        );
        const excluded = getEffectiveExcludedDays(
          borrowerMap.get(loan.borrowerId),
          settings
        );
        if (isScheduledCollectionDay(todayIso, excluded)) {
          const firstDue = getFirstDueDate(loan.startDate, excluded);
          if (firstDue <= todayIso && remaining > 0) {
            expectedTodayRoute = roundMoney(
              expectedTodayRoute + Math.min(remaining, loan.dailyInstallment)
            );
          }
        }
      }
    }
  }

  const collectedToday = roundMoney(
    transactions
      .filter(
        (t) =>
          (t.type === 'PAYMENT' ||
            t.type === 'INTEREST_PAYMENT' ||
            t.type === 'PRINCIPAL_RETURN') &&
          t.txDate === todayIso
      )
      .reduce((sum, t) => sum + t.amount, 0)
  );

  return {
    activeLoanCount,
    activeDailyLoanCount,
    activeMonthlyLoanCount,
    borrowerCount: borrowers.length,
    totalRequestedActive,
    totalUpfrontCutActive,
    totalDisbursedActive,
    totalPayableActive,
    totalCollectedActive,
    totalOutstandingActive,
    monthlyPrincipalActive,
    monthlyPendingInterestTotal,
    expectedTotalProfit,
    collectedToday,
    expectedTodayRoute,
  };
}

export async function exportFullBackupPayload(note = ''): Promise<BackupPayload> {
  const [settings, categories, borrowers, loans, transactions, trashItems, auditLogs] =
    await Promise.all([
      getSettings(),
      listDcCategories(),
      listBorrowers(),
      listLoans(),
      listTransactions(),
      listTrashItems(),
      listAuditLogs({ limit: 200 }),
    ]);

  return {
    email: settings.backupEmail,
    appType: 'daily',
    appVersion: '1.0.0',
    schemaVersion: SCHEMA_VERSION,
    clientTimestamp: new Date().toISOString(),
    note,
    data: {
      settings: {
        language: settings.language,
        currencySymbol: settings.currencySymbol,
        defaultCategoryId: settings.defaultCategoryId,
        defaultExcludedDays: settings.defaultExcludedDays,
        collectionsSortMode: settings.collectionsSortMode,
        pinEnabled: settings.pinEnabled,
        pinHash: settings.pinHash,
        biometricEnabled: settings.biometricEnabled,
      },
      categories,
      borrowers,
      loans,
      transactions,
      trashItems,
      auditLogs,
    },
  };
}

export async function restoreFromBackupPayload(
  payload: BackupPayload,
  options?: { skipSafetySnapshot?: boolean; safetyNote?: string }
): Promise<{
  borrowers: number;
  loans: number;
  transactions: number;
  safetySnapshotSaved: boolean;
}> {
  const db = await getDb();
  const {
    settings,
    categories,
    borrowers = [],
    loans = [],
    transactions = [],
    trashItems,
    auditLogs,
  } = payload.data;

  let safetySnapshotSaved = false;
  if (!options?.skipSafetySnapshot) {
    const existingCounts = await Promise.all([
      db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM borrowers'),
      db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM loans'),
      db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM transactions'),
    ]);
    const bCnt = Number(existingCounts[0]?.cnt ?? 0);
    const lCnt = Number(existingCounts[1]?.cnt ?? 0);
    const tCnt = Number(existingCounts[2]?.cnt ?? 0);

    if (bCnt > 0 || lCnt > 0 || tCnt > 0) {
      const currentPayload = await exportFullBackupPayload('Auto pre-restore safety snapshot');
      await db.runAsync(
        `INSERT INTO restore_safety_snapshots (
          id, created_at, note, borrower_count, loan_count, transaction_count, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          `safe_${Crypto.randomUUID()}`,
          new Date().toISOString(),
          options?.safetyNote || 'Auto-saved before restore',
          currentPayload.data.borrowers.length,
          currentPayload.data.loans.length,
          currentPayload.data.transactions.length,
          JSON.stringify(currentPayload),
        ]
      );
      await db.runAsync(
        `DELETE FROM restore_safety_snapshots
         WHERE id NOT IN (
           SELECT id FROM restore_safety_snapshots ORDER BY created_at DESC LIMIT 10
         )`
      );
      safetySnapshotSaved = true;
    }
  }

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM sync_outbox');
    await db.runAsync('DELETE FROM transactions');
    await db.runAsync('DELETE FROM loans');
    await db.runAsync('DELETE FROM borrowers');

    if (Array.isArray(categories) && categories.length > 0) {
      await db.runAsync('DELETE FROM dc_categories');
      for (const cat of categories) {
        await db.runAsync(
          `INSERT OR REPLACE INTO dc_categories (
            id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            cat.id,
            cat.name,
            Math.max(1, Math.round(cat.targetDays)),
            cat.interestMode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON',
            Number(cat.interestPercent ?? 20),
            cat.isDefault ? 1 : 0,
            Number(cat.sortOrder ?? 100),
            cat.createdAt || new Date().toISOString(),
            cat.updatedAt || new Date().toISOString(),
          ]
        );
      }
      for (const defCat of DEFAULT_DC_CATEGORIES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO dc_categories (
            id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            defCat.id,
            defCat.name,
            defCat.targetDays,
            defCat.interestMode,
            defCat.interestPercent,
            1,
            defCat.sortOrder,
            defCat.createdAt,
            defCat.updatedAt,
          ]
        );
      }
    }

    for (const b of borrowers) {
      await db.runAsync(
        `INSERT INTO borrowers (
          id, name, second_name, phone, area, excluded_days_json, route_order, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.id,
          b.name,
          b.secondName || '',
          b.phone || '',
          b.area || '',
          b.excludedDays === undefined || b.excludedDays === null
            ? null
            : JSON.stringify(parseExcludedDaysJson(b.excludedDays, false) || []),
          b.routeOrder ?? null,
          b.notes || '',
          b.createdAt || new Date().toISOString(),
          b.updatedAt || new Date().toISOString(),
        ]
      );
    }

    for (const l of loans) {
      const loanType: LoanType =
        l.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY';
      await db.runAsync(
        `INSERT INTO loans (
          id, borrower_id, loan_type, category_id, category_name, interest_mode,
          requested_amount, upfront_deduction, disbursed_amount,
          settled_old_balance, net_cash_handed, daily_installment, target_days,
          total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
          monthly_due_day, recalc_interest_on_principal, principal_remaining,
          interest_paid_total, principal_returned_total,
          status, settled_by_loan_id, start_date, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          l.id,
          l.borrowerId,
          loanType,
          l.categoryId || (loanType === 'MONTHLY_INTEREST' ? 'monthly' : 'dc_100'),
          l.categoryName || (loanType === 'MONTHLY_INTEREST' ? 'Monthly' : `${l.targetDays || 100} Days`),
          l.interestMode || 'ADD_ON',
          l.requestedAmount,
          l.upfrontDeduction ?? 0,
          l.disbursedAmount,
          l.settledOldBalance ?? 0,
          l.netCashHanded ?? l.disbursedAmount,
          l.dailyInstallment ?? 0,
          l.targetDays ?? 100,
          l.totalPayable,
          l.totalPaid ?? 0,
          l.interestRatePercent ?? 0,
          l.monthlyInterestAmount ?? 0,
          l.monthlyDueDay ?? 1,
          l.recalcInterestOnPrincipal === false ? 0 : 1,
          l.principalRemaining ?? 0,
          l.interestPaidTotal ?? 0,
          l.principalReturnedTotal ?? 0,
          l.status || 'ACTIVE',
          l.settledByLoanId || null,
          l.startDate,
          l.notes || '',
          l.createdAt || new Date().toISOString(),
          l.updatedAt || new Date().toISOString(),
        ]
      );
    }

    for (const t of transactions) {
      await db.runAsync(
        `INSERT INTO transactions (
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          t.id,
          t.loanId,
          t.borrowerId,
          t.type,
          t.amount ?? 0,
          t.txDate,
          t.txTime || '',
          t.dayNumber ?? null,
          t.note || '',
          t.relatedLoanId || null,
          t.createdAt || new Date().toISOString(),
        ]
      );
    }

    if (Array.isArray(trashItems)) {
      await db.runAsync('DELETE FROM trash_items');
      const now = new Date().toISOString();
      for (const ti of trashItems) {
        if (ti.expiresAt <= now) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO trash_items (
            id, entity_type, entity_id, title, subtitle, amount, payload_json, deleted_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ti.id,
            ti.entityType,
            ti.entityId,
            ti.title,
            ti.subtitle || '',
            ti.amount ?? 0,
            ti.payloadJson,
            ti.deletedAt,
            ti.expiresAt,
          ]
        );
      }
    }

    if (Array.isArray(auditLogs)) {
      await db.runAsync('DELETE FROM audit_logs');
      for (const entry of auditLogs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO audit_logs (
            id, entity_type, entity_id, loan_id, borrower_id, borrower_name, action, summary, changes_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.id,
            entry.entityType,
            entry.entityId,
            entry.loanId ?? null,
            entry.borrowerId ?? null,
            entry.borrowerName || '',
            entry.action,
            entry.summary || '',
            JSON.stringify(entry.changes || []),
            entry.createdAt,
          ]
        );
      }
    }

    await insertAuditLogRow(db, {
      entityType: 'RESTORE',
      entityId: payload.clientTimestamp || new Date().toISOString(),
      borrowerName: options?.safetyNote || 'Cloud Restore',
      action: 'RESTORE',
      summary: `${borrowers.length} borrowers, ${loans.length} loans, ${transactions.length} entries`,
    });

    if (settings && typeof settings === 'object') {
      const lang: AppLanguage = settings.language === 'en' ? 'en' : 'ta';
      const sortMode: CollectionsSortMode =
        settings.collectionsSortMode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE';
      const restoredExcluded =
        parseExcludedDaysJson(settings.defaultExcludedDays, false) || [];
      const restoredAt = new Date().toISOString();
      await db.runAsync(
        `UPDATE app_settings SET
          language = ?,
          currency_symbol = COALESCE(?, currency_symbol),
          default_category_id = COALESCE(?, default_category_id),
          default_excluded_days_json = ?,
          collections_sort_mode = ?,
          last_backup_at = ?,
          last_local_change_at = ?
         WHERE id = 1`,
        [
          lang,
          settings.currencySymbol ?? null,
          settings.defaultCategoryId ?? null,
          JSON.stringify(restoredExcluded),
          sortMode,
          restoredAt,
          restoredAt,
        ]
      );
    } else {
      const restoredAt = new Date().toISOString();
      await db.runAsync(
        'UPDATE app_settings SET last_backup_at = ?, last_local_change_at = ? WHERE id = 1',
        [restoredAt, restoredAt]
      );
    }
  });

  return {
    borrowers: borrowers.length,
    loans: loans.length,
    transactions: transactions.length,
    safetySnapshotSaved,
  };
}

interface SyncOutboxRow {
  id: number;
  mutation_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  action: SyncAction;
  payload_json: string;
  created_at: string;
  attempts: number;
  last_error: string;
}

export async function listOutboxMutations(limit = 100): Promise<SyncOutboxItem[]> {
  const db = await getDb();
  const safeLimit = Math.max(1, Math.min(500, Math.round(limit)));
  const rows = await db.getAllAsync<SyncOutboxRow>(
    'SELECT * FROM sync_outbox ORDER BY id ASC LIMIT ?',
    [safeLimit]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    mutationId: row.mutation_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    payloadJson: row.payload_json,
    createdAt: row.created_at,
    attempts: Number(row.attempts ?? 0),
    lastError: row.last_error || '',
  }));
}

export async function getOutboxCount(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM sync_outbox'
  );
  return Number(row?.cnt ?? 0);
}

export async function ackOutboxMutations(mutationIds: string[]): Promise<void> {
  if (!mutationIds || mutationIds.length === 0) return;
  const db = await getDb();
  const placeholders = mutationIds.map(() => '?').join(',');
  await db.runAsync(
    `DELETE FROM sync_outbox WHERE mutation_id IN (${placeholders})`,
    mutationIds
  );
}

export async function recordOutboxErrors(
  mutationIds: string[],
  errorMessage: string
): Promise<void> {
  if (!mutationIds || mutationIds.length === 0) return;
  const db = await getDb();
  const placeholders = mutationIds.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE mutation_id IN (${placeholders})`,
    [errorMessage.slice(0, 300), ...mutationIds]
  );
}

export async function applyIncomingSyncChanges(params: {
  changes: SyncRemoteChange[];
  nextSeq: number;
  syncEpoch: number;
  replaceSnapshotBeforeApply?: boolean;
  currencySymbol?: string;
}): Promise<{ appliedCount: number; conflictCount: number }> {
  const db = await getDb();
  const currencySymbol = params.currencySymbol || '₹';
  const { upserts, deletes } = orderChangesForApply(params.changes);
  const touchedLoanIds = new Set<string>();
  const deletedLoanIds = new Set<string>();
  let appliedCount = 0;
  let conflictCount = 0;

  await db.withTransactionAsync(async () => {
    if (params.replaceSnapshotBeforeApply) {
      await db.runAsync('DELETE FROM sync_outbox');
      await db.runAsync('DELETE FROM transactions');
      await db.runAsync('DELETE FROM loans');
      await db.runAsync('DELETE FROM borrowers');
      await db.runAsync('DELETE FROM dc_categories');
      for (const defCat of DEFAULT_DC_CATEGORIES) {
        await db.runAsync(
          `INSERT OR IGNORE INTO dc_categories (
            id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            defCat.id,
            defCat.name,
            defCat.targetDays,
            defCat.interestMode,
            defCat.interestPercent,
            1,
            defCat.sortOrder,
            defCat.createdAt,
            defCat.updatedAt,
          ]
        );
      }
    }

    for (const ch of upserts) {
      const p = ch.payload || {};
      const now = new Date().toISOString();

      if (ch.entityType === 'CATEGORY') {
        const id = String(p.id || ch.entityId);
        await db.runAsync(
          `INSERT INTO dc_categories (
            id, name, target_days, interest_mode, interest_percent, is_default, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            target_days = excluded.target_days,
            interest_mode = excluded.interest_mode,
            interest_percent = excluded.interest_percent,
            is_default = excluded.is_default,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at`,
          [
            id,
            String(p.name || 'Category'),
            Math.max(1, Math.round(Number(p.targetDays ?? 100))),
            p.interestMode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON',
            Number(p.interestPercent ?? 20),
            p.isDefault ? 1 : 0,
            Number(p.sortOrder ?? 100),
            String(p.createdAt || now),
            String(p.updatedAt || now),
          ]
        );
        appliedCount++;
      } else if (ch.entityType === 'BORROWER') {
        const id = String(p.id || ch.entityId);
        const excludedVal =
          p.excludedDays === undefined || p.excludedDays === null
            ? null
            : JSON.stringify(parseExcludedDaysJson(p.excludedDays, false) || []);
        await db.runAsync(
          `INSERT INTO borrowers (
            id, name, second_name, phone, area, excluded_days_json, route_order, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            second_name = excluded.second_name,
            phone = excluded.phone,
            area = excluded.area,
            excluded_days_json = excluded.excluded_days_json,
            route_order = excluded.route_order,
            notes = excluded.notes,
            updated_at = excluded.updated_at`,
          [
            id,
            String(p.name || ''),
            String(p.secondName || ''),
            String(p.phone || ''),
            String(p.area || ''),
            excludedVal,
            p.routeOrder !== undefined && p.routeOrder !== null
              ? Number(p.routeOrder)
              : null,
            String(p.notes || ''),
            String(p.createdAt || now),
            String(p.updatedAt || now),
          ]
        );
        appliedCount++;
      } else if (ch.entityType === 'LOAN') {
        const id = String(p.id || ch.entityId);
        const borrowerId = String(p.borrowerId || '');
        const parentBorrower = await db.getFirstAsync<{ id: string }>(
          'SELECT id FROM borrowers WHERE id = ?',
          [borrowerId]
        );
        if (!parentBorrower) continue;

        const loanType: LoanType =
          p.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'DAILY';
        await db.runAsync(
          `INSERT INTO loans (
            id, borrower_id, loan_type, category_id, category_name, interest_mode,
            requested_amount, upfront_deduction, disbursed_amount,
            settled_old_balance, net_cash_handed, daily_installment, target_days,
            total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
            monthly_due_day, recalc_interest_on_principal, principal_remaining,
            interest_paid_total, principal_returned_total,
            status, settled_by_loan_id, start_date, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            borrower_id = excluded.borrower_id,
            loan_type = excluded.loan_type,
            category_id = excluded.category_id,
            category_name = excluded.category_name,
            interest_mode = excluded.interest_mode,
            requested_amount = excluded.requested_amount,
            upfront_deduction = excluded.upfront_deduction,
            disbursed_amount = excluded.disbursed_amount,
            settled_old_balance = excluded.settled_old_balance,
            net_cash_handed = excluded.net_cash_handed,
            daily_installment = excluded.daily_installment,
            target_days = excluded.target_days,
            total_payable = excluded.total_payable,
            interest_rate_percent = excluded.interest_rate_percent,
            monthly_interest_amount = excluded.monthly_interest_amount,
            monthly_due_day = excluded.monthly_due_day,
            recalc_interest_on_principal = excluded.recalc_interest_on_principal,
            status = excluded.status,
            settled_by_loan_id = excluded.settled_by_loan_id,
            start_date = excluded.start_date,
            notes = excluded.notes,
            updated_at = excluded.updated_at`,
          [
            id,
            borrowerId,
            loanType,
            String(
              p.categoryId || (loanType === 'MONTHLY_INTEREST' ? 'monthly' : 'dc_100')
            ),
            String(
              p.categoryName ||
                (loanType === 'MONTHLY_INTEREST'
                  ? 'Monthly'
                  : `${Number(p.targetDays ?? 100)} Days`)
            ),
            p.interestMode === 'UPFRONT_DEDUCT' ? 'UPFRONT_DEDUCT' : 'ADD_ON',
            Number(p.requestedAmount ?? 0),
            Number(p.upfrontDeduction ?? 0),
            Number(p.disbursedAmount ?? p.requestedAmount ?? 0),
            Number(p.settledOldBalance ?? 0),
            Number(p.netCashHanded ?? p.disbursedAmount ?? 0),
            Number(p.dailyInstallment ?? 0),
            Number(p.targetDays ?? 100),
            Number(p.totalPayable ?? 0),
            Number(p.totalPaid ?? 0),
            Number(p.interestRatePercent ?? 0),
            Number(p.monthlyInterestAmount ?? 0),
            Number(p.monthlyDueDay ?? 1),
            p.recalcInterestOnPrincipal === false ? 0 : 1,
            Number(p.principalRemaining ?? 0),
            Number(p.interestPaidTotal ?? 0),
            Number(p.principalReturnedTotal ?? 0),
            String(p.status || 'ACTIVE'),
            p.settledByLoanId ? String(p.settledByLoanId) : null,
            String(p.startDate || toIsoDate()),
            String(p.notes || ''),
            String(p.createdAt || now),
            String(p.updatedAt || now),
          ]
        );
        touchedLoanIds.add(id);
        appliedCount++;
      } else if (ch.entityType === 'TRANSACTION') {
        const id = String(p.id || ch.entityId);
        const loanId = String(p.loanId || '');
        const borrowerId = String(p.borrowerId || '');
        const parentLoan = await db.getFirstAsync<{ id: string }>(
          'SELECT id FROM loans WHERE id = ?',
          [loanId]
        );
        if (!parentLoan) continue;

        await db.runAsync(
          `INSERT INTO transactions (
            id, loan_id, borrower_id, type, amount, tx_date, tx_time, day_number, note, related_loan_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            loan_id = excluded.loan_id,
            borrower_id = excluded.borrower_id,
            type = excluded.type,
            amount = excluded.amount,
            tx_date = excluded.tx_date,
            tx_time = excluded.tx_time,
            day_number = excluded.day_number,
            note = excluded.note,
            related_loan_id = excluded.related_loan_id,
            created_at = excluded.created_at`,
          [
            id,
            loanId,
            borrowerId,
            String(p.type || 'PAYMENT'),
            Number(p.amount ?? 0),
            String(p.txDate || toIsoDate()),
            String(p.txTime || ''),
            p.dayNumber !== undefined && p.dayNumber !== null
              ? Number(p.dayNumber)
              : null,
            String(p.note || ''),
            p.relatedLoanId ? String(p.relatedLoanId) : null,
            String(p.createdAt || now),
          ]
        );
        touchedLoanIds.add(loanId);
        appliedCount++;
      }
    }

    for (const ch of deletes) {
      if (ch.entityType === 'TRANSACTION') {
        const existing = await db.getFirstAsync<{ loan_id: string }>(
          'SELECT loan_id FROM transactions WHERE id = ?',
          [ch.entityId]
        );
        if (existing) {
          touchedLoanIds.add(existing.loan_id);
        }
        await db.runAsync('DELETE FROM transactions WHERE id = ?', [ch.entityId]);
        appliedCount++;
      } else if (ch.entityType === 'LOAN') {
        deletedLoanIds.add(ch.entityId);
        touchedLoanIds.delete(ch.entityId);
        await db.runAsync('DELETE FROM loans WHERE id = ?', [ch.entityId]);
        appliedCount++;
      } else if (ch.entityType === 'BORROWER') {
        await db.runAsync('DELETE FROM borrowers WHERE id = ?', [ch.entityId]);
        appliedCount++;
      } else if (ch.entityType === 'CATEGORY') {
        await db.runAsync('DELETE FROM dc_categories WHERE id = ?', [ch.entityId]);
        appliedCount++;
      }
    }

    for (const loanId of touchedLoanIds) {
      if (deletedLoanIds.has(loanId)) continue;
      await recomputeLoanTotals(loanId);
      const loanRow = await db.getFirstAsync<LoanRow>(
        'SELECT * FROM loans WHERE id = ?',
        [loanId]
      );
      if (!loanRow) continue;
      const txRows = await db.getAllAsync<TransactionRow>(
        'SELECT * FROM transactions WHERE loan_id = ?',
        [loanId]
      );
      const mappedLoan = mapLoan(loanRow);
      const mappedTxs = txRows.map(mapTransaction);
      const conflictMsg = detectLoanSyncConflict(
        mappedLoan,
        mappedTxs,
        currencySymbol
      );
      if (conflictMsg) {
        conflictCount++;
        const bRow = await db.getFirstAsync<BorrowerRow>(
          'SELECT * FROM borrowers WHERE id = ?',
          [mappedLoan.borrowerId]
        );
        const borrowerName = bRow ? formatBorrowerDisplayName(mapBorrower(bRow)) : '';
        await insertAuditLogRow(db, {
          entityType: 'LOAN',
          entityId: loanId,
          loanId,
          borrowerId: mappedLoan.borrowerId,
          borrowerName,
          action: 'SYNC_ALERT',
          summary: conflictMsg,
        });
      }
    }

    await db.runAsync(
      `UPDATE app_settings SET
        sync_epoch = ?,
        last_synced_seq = ?,
        last_backup_at = ?
       WHERE id = 1`,
      [
        Math.max(1, Math.round(params.syncEpoch)),
        Math.max(0, Math.round(params.nextSeq)),
        new Date().toISOString(),
      ]
    );
  });

  return { appliedCount, conflictCount };
}
