import * as Crypto from 'expo-crypto';
import { getTranslations, tFormat } from '../i18n';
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
  Loan,
  LoanStatus,
  LoanTransaction,
  LoanType,
  RestoreSafetySnapshot,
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
  getWeekdayFromIso,
  getWeekdayName,
  isoToDmy,
  roundMoney,
  toIsoDate,
  toTimeString,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  getLoanOutstandingAmount,
  parseDayDefaultsJson,
} from '../utils/loanMath';
import { SCHEMA_VERSION } from './schema';
import { getDb } from './sqlite';

interface SettingsRow {
  language: string;
  currency_symbol: string;
  main_collection_day: number;
  default_upfront_cut_percent: number;
  default_weekly_rate_percent: number;
  default_target_weeks: number;
  day_defaults_json: string;
  pin_enabled: number;
  pin_hash: string | null;
  biometric_enabled: number;
  backup_server_url: string;
  backup_email: string;
  sync_secret: string;
  device_id: string;
  last_backup_at: string | null;
  last_local_change_at: string | null;
  pdf_reminder_enabled: number;
  last_all_time_pdf_at: string | null;
  collections_sort_mode?: string | null;
}

interface BorrowerRow {
  id: string;
  name: string;
  second_name: string;
  phone: string;
  area: string;
  collection_day: number;
  route_order?: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface LoanRow {
  id: string;
  borrower_id: string;
  loan_type: LoanType;
  requested_amount: number;
  upfront_deduction: number;
  disbursed_amount: number;
  settled_old_balance: number;
  net_cash_handed: number;
  weekly_installment: number;
  target_weeks: number;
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
  collection_day: number;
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
  week_number: number | null;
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
    mainCollectionDay: (row.main_collection_day ?? 0) as WeekdayIndex,
    defaultUpfrontCutPercent: Number(row.default_upfront_cut_percent ?? 5),
    defaultWeeklyRatePercent: Number(row.default_weekly_rate_percent ?? 12.5),
    defaultTargetWeeks: Number(row.default_target_weeks ?? 10),
    dayDefaults: parseDayDefaultsJson(row.day_defaults_json),
    pinEnabled: Boolean(row.pin_enabled),
    pinHash: row.pin_hash || null,
    biometricEnabled: Boolean(row.biometric_enabled),
    backupServerUrl: row.backup_server_url || 'https://vasool-book.onrender.com',
    backupEmail: (row.backup_email || '').trim().toLowerCase(),
    syncSecret: row.sync_secret || '',
    lastBackupAt: row.last_backup_at || null,
    lastLocalChangeAt: row.last_local_change_at || null,
    pdfReminderEnabled: row.pdf_reminder_enabled !== 0,
    lastAllTimePdfAt: row.last_all_time_pdf_at || null,
    collectionsSortMode:
      row.collections_sort_mode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE',
  };
}

function mapBorrower(row: BorrowerRow): Borrower {
  return {
    id: row.id,
    name: row.name,
    secondName: row.second_name || '',
    phone: row.phone,
    area: row.area,
    collectionDay: row.collection_day as WeekdayIndex,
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
    loanType: row.loan_type === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'WEEKLY',
    requestedAmount: Number(row.requested_amount),
    upfrontDeduction: Number(row.upfront_deduction),
    disbursedAmount: Number(row.disbursed_amount),
    settledOldBalance: Number(row.settled_old_balance),
    netCashHanded: Number(row.net_cash_handed),
    weeklyInstallment: Number(row.weekly_installment),
    targetWeeks: Number(row.target_weeks),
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
    collectionDay: row.collection_day as WeekdayIndex,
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
    weekNumber: row.week_number,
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
    `financier_pin:${pin}`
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
  'lastBackupAt',
  'lastLocalChangeAt',
  'pdfReminderEnabled',
  'lastAllTimePdfAt',
  'collectionsSortMode',
]);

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
      main_collection_day = ?,
      default_upfront_cut_percent = ?,
      default_weekly_rate_percent = ?,
      default_target_weeks = ?,
      day_defaults_json = ?,
      pin_enabled = ?,
      pin_hash = ?,
      biometric_enabled = ?,
      backup_server_url = ?,
      backup_email = ?,
      sync_secret = ?,
      last_backup_at = ?,
      last_local_change_at = ?,
      pdf_reminder_enabled = ?,
      last_all_time_pdf_at = ?,
      collections_sort_mode = ?
     WHERE id = 1`,
    [
      merged.language,
      merged.currencySymbol,
      merged.mainCollectionDay,
      merged.defaultUpfrontCutPercent,
      merged.defaultWeeklyRatePercent,
      merged.defaultTargetWeeks,
      JSON.stringify(parseDayDefaultsJson(merged.dayDefaults)),
      merged.pinEnabled ? 1 : 0,
      merged.pinHash,
      merged.biometricEnabled ? 1 : 0,
      merged.backupServerUrl,
      merged.backupEmail,
      merged.syncSecret,
      merged.lastBackupAt,
      nextLastLocalChangeAt,
      merged.pdfReminderEnabled ? 1 : 0,
      merged.lastAllTimePdfAt,
      merged.collectionsSortMode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE',
    ]
  );

  return getSettings();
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
  collectionDay: WeekdayIndex;
  notes: string;
}): Promise<Borrower> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = input.id || Crypto.randomUUID();
  const secondName = (input.secondName || '').trim();
  const phone = (input.phone || '').trim();
  const area = (input.area || '').trim();

  if (input.id) {
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE borrowers
         SET name = ?, second_name = ?, phone = ?, area = ?, collection_day = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name.trim(),
          secondName,
          phone,
          area,
          input.collectionDay,
          input.notes.trim(),
          now,
          id,
        ]
      );
      await db.runAsync(
        `UPDATE loans
         SET collection_day = ?, updated_at = ?
         WHERE borrower_id = ? AND status = 'ACTIVE'`,
        [input.collectionDay, now, id]
      );
    });
  } else {
    await db.runAsync(
      `INSERT INTO borrowers (id, name, second_name, phone, area, collection_day, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.name.trim(),
        secondName,
        phone,
        area,
        input.collectionDay,
        input.notes.trim(),
        now,
        now,
      ]
    );
  }

  const saved = await getBorrowerById(id);
  if (!saved) throw new Error('Failed to save borrower.');
  await touchLocalDataChange();
  return saved;
}

export async function changeBorrowerCollectionDay(
  borrowerId: string,
  newDay: WeekdayIndex
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE borrowers
       SET collection_day = ?, route_order = NULL, updated_at = ?
       WHERE id = ?`,
      [newDay, now, borrowerId]
    );
    await db.runAsync(
      `UPDATE loans
       SET collection_day = ?, updated_at = ?
       WHERE borrower_id = ? AND status = 'ACTIVE'`,
      [newDay, now, borrowerId]
    );
  });
  await touchLocalDataChange();
}

export async function saveBorrowerRouteOrders(
  orderedBorrowerIds: string[]
): Promise<void> {
  if (orderedBorrowerIds.length === 0) return;
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (let idx = 0; idx < orderedBorrowerIds.length; idx++) {
      await db.runAsync(
        `UPDATE borrowers
         SET route_order = ?, updated_at = ?
         WHERE id = ?`,
        [idx + 1, now, orderedBorrowerIds[idx]]
      );
    }
  });
  await touchLocalDataChange();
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
  });
  await touchLocalDataChange();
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

/**
 * Recompute total_paid and status inside an open transaction whenever payments change.
 */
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
  requestedAmount: number;
  upfrontDeduction: number;
  weeklyInstallment: number;
  targetWeeks: number;
  totalPayable: number;
  interestRatePercent?: number;
  monthlyInterestAmount?: number;
  monthlyDueDay?: number;
  recalcInterestOnPrincipal?: boolean;
  startDate: string;
  collectionDay: WeekdayIndex;
  notes: string;
  settleLoanIds: string[];
}

/**
 * Atomically creates a new loan and optionally settles selected prior active loans
 * by deducting their remaining balances from cash handed over.
 */
export async function createLoanWithOptionalSettlement(
  input: CreateLoanInput
): Promise<Loan> {
  const db = await getDb();
  const borrower = await getBorrowerById(input.borrowerId);
  if (!borrower) {
    throw new Error('Borrower not found.');
  }
  const effectiveCollectionDay = borrower.collectionDay;
  const newLoanId = Crypto.randomUUID();
  const now = new Date().toISOString();

  const loanType: LoanType =
    input.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'WEEKLY';
  const requestedAmount = roundMoney(input.requestedAmount);
  const upfrontDeduction = roundMoney(input.upfrontDeduction);
  const disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));
  const weeklyInstallment = roundMoney(input.weeklyInstallment);
  const targetWeeks = Math.max(1, Math.round(input.targetWeeks));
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
    const loansToSettle: { id: string; remaining: number; isMonthly: boolean }[] = [];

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
          loansToSettle.push({ id: oldRow.id, remaining, isMonthly });
        }
      }
    }

    if (settledOldBalance > disbursedAmount) {
      throw new Error('Settled old balance exceeds disbursable loan amount.');
    }

    const netCashHanded = roundMoney(disbursedAmount - settledOldBalance);

    await db.runAsync(
      `INSERT INTO loans (
        id, borrower_id, loan_type, requested_amount, upfront_deduction, disbursed_amount,
        settled_old_balance, net_cash_handed, weekly_installment, target_weeks,
        total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
        monthly_due_day, recalc_interest_on_principal, principal_remaining,
        interest_paid_total, principal_returned_total,
        status, settled_by_loan_id, start_date, collection_day, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, 0, 'ACTIVE', NULL, ?, ?, ?, ?, ?)`,
      [
        newLoanId,
        input.borrowerId,
        loanType,
        requestedAmount,
        upfrontDeduction,
        disbursedAmount,
        settledOldBalance,
        netCashHanded,
        weeklyInstallment,
        targetWeeks,
        totalPayable,
        interestRatePercent,
        monthlyInterestAmount,
        monthlyDueDay,
        recalcInterestOnPrincipal ? 1 : 0,
        principalRemaining,
        input.startDate,
        effectiveCollectionDay,
        input.notes.trim(),
        now,
        now,
      ]
    );

    for (const item of loansToSettle) {
      const txId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO transactions (
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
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
    }
  });

  const created = await getLoanById(newLoanId);
  if (!created) throw new Error('Failed to create loan.');
  await touchLocalDataChange();
  return created;
}

async function assertTransactionWeekdayMatchesBorrower(
  loan: Loan,
  txDate: string
): Promise<void> {
  const borrower = await getBorrowerById(loan.borrowerId);
  if (loan.loanType !== 'MONTHLY_INTEREST' && borrower) {
    const txDow = getWeekdayFromIso(txDate);
    if (txDow !== borrower.collectionDay) {
      const settings = await getSettings();
      const dict = getTranslations(settings.language);
      throw new Error(
        tFormat(dict.collectionModal.wrongDayError, {
          day: getWeekdayName(borrower.collectionDay, settings.language),
        })
      );
    }
  }
}

function computeTxPeriodNumber(
  loan: Loan,
  existingTxs: LoanTransaction[],
  txDate: string
): number {
  return loan.loanType === 'MONTHLY_INTEREST'
    ? Math.max(1, computeMonthlyLoanProgress(loan, existingTxs, txDate).monthsElapsed)
    : Math.max(1, computeLoanProgress(loan, existingTxs, txDate).weeksElapsed);
}

export interface UpdateLoanInput {
  loanId: string;
  requestedAmount: number;
  upfrontDeduction: number;
  weeklyInstallment: number;
  targetWeeks: number;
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
  const weeklyInstallment = roundMoney(input.weeklyInstallment);
  const targetWeeks = Math.max(1, Math.round(input.targetWeeks));
  const totalPayable =
    loan.loanType === 'MONTHLY_INTEREST'
      ? requestedAmount
      : roundMoney(input.totalPayable);
  const interestRatePercent = roundMoney(input.interestRatePercent ?? 0);
  const monthlyInterestAmount = roundMoney(input.monthlyInterestAmount ?? 0);
  const monthlyDueDay = Math.min(31, Math.max(1, Math.round(input.monthlyDueDay ?? 1)));
  const recalcInterestOnPrincipal = input.recalcInterestOnPrincipal ?? true;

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
    requestedAmount,
    upfrontDeduction,
    weeklyInstallment:
      loan.loanType === 'MONTHLY_INTEREST' ? monthlyInterestAmount : weeklyInstallment,
    targetWeeks: loan.loanType === 'MONTHLY_INTEREST' ? 1 : targetWeeks,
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
       SET requested_amount = ?,
           upfront_deduction = ?,
           disbursed_amount = ?,
           net_cash_handed = ?,
           weekly_installment = ?,
           target_weeks = ?,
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
        requestedAmount,
        upfrontDeduction,
        disbursedAmount,
        netCashHanded,
        loan.loanType === 'MONTHLY_INTEREST' ? monthlyInterestAmount : weeklyInstallment,
        loan.loanType === 'MONTHLY_INTEREST' ? 1 : targetWeeks,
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

  await assertTransactionWeekdayMatchesBorrower(loan, input.txDate);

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
  const periodNumber = computeTxPeriodNumber(loan, existingTxs, input.txDate);

  const txId = Crypto.randomUUID();
  const now = new Date().toISOString();
  const txTime = input.txTime?.trim() || toTimeString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO transactions (
        id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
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
  });
  await touchLocalDataChange();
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

  await assertTransactionWeekdayMatchesBorrower(loan, input.txDate);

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
  const periodNumber = computeTxPeriodNumber(loan, otherTxs, input.txDate);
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
       SET type = ?, amount = ?, tx_date = ?, tx_time = ?, week_number = ?, note = ?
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
  });
  await touchLocalDataChange();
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
      subtitle: `${loan.loanType === 'MONTHLY_INTEREST' ? 'Monthly' : 'Weekly'} · ${isoToDmy(loan.startDate, '/')} · ${loanTxs.length} entries`,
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
  });
  await touchLocalDataChange();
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
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tx.id,
          tx.loanId,
          tx.borrowerId,
          tx.type,
          tx.amount ?? 0,
          tx.txDate,
          tx.txTime || '',
          tx.weekNumber ?? null,
          tx.note || '',
          tx.relatedLoanId || null,
          tx.createdAt || new Date().toISOString(),
        ]
      );
      await recomputeLoanTotals(tx.loanId);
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
          id, borrower_id, loan_type, requested_amount, upfront_deduction, disbursed_amount,
          settled_old_balance, net_cash_handed, weekly_installment, target_weeks,
          total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
          monthly_due_day, recalc_interest_on_principal, principal_remaining,
          interest_paid_total, principal_returned_total,
          status, settled_by_loan_id, start_date, collection_day, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loan.id,
          loan.borrowerId,
          loan.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'WEEKLY',
          loan.requestedAmount,
          loan.upfrontDeduction ?? 0,
          loan.disbursedAmount,
          loan.settledOldBalance ?? 0,
          loan.netCashHanded ?? loan.disbursedAmount,
          loan.weeklyInstallment ?? 0,
          loan.targetWeeks ?? 10,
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
          loan.collectionDay ?? 0,
          loan.notes || '',
          loan.createdAt || new Date().toISOString(),
          new Date().toISOString(),
        ]
      );
      for (const tx of txs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO transactions (
            id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.loanId,
            tx.borrowerId,
            tx.type,
            tx.amount ?? 0,
            tx.txDate,
            tx.txTime || '',
            tx.weekNumber ?? null,
            tx.note || '',
            tx.relatedLoanId || null,
            tx.createdAt || new Date().toISOString(),
          ]
        );
      }
      await recomputeLoanTotals(loan.id);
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
        `INSERT OR REPLACE INTO borrowers (id, name, second_name, phone, area, collection_day, route_order, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.id,
          b.name,
          b.secondName || '',
          b.phone || '',
          b.area || '',
          b.collectionDay ?? 0,
          b.routeOrder ?? null,
          b.notes || '',
          b.createdAt || new Date().toISOString(),
          new Date().toISOString(),
        ]
      );
      for (const loan of bLoans) {
        await db.runAsync(
          `INSERT OR REPLACE INTO loans (
            id, borrower_id, loan_type, requested_amount, upfront_deduction, disbursed_amount,
            settled_old_balance, net_cash_handed, weekly_installment, target_weeks,
            total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
            monthly_due_day, recalc_interest_on_principal, principal_remaining,
            interest_paid_total, principal_returned_total,
            status, settled_by_loan_id, start_date, collection_day, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            loan.id,
            loan.borrowerId,
            loan.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'WEEKLY',
            loan.requestedAmount,
            loan.upfrontDeduction ?? 0,
            loan.disbursedAmount,
            loan.settledOldBalance ?? 0,
            loan.netCashHanded ?? loan.disbursedAmount,
            loan.weeklyInstallment ?? 0,
            loan.targetWeeks ?? 10,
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
            loan.collectionDay ?? 0,
            loan.notes || '',
            loan.createdAt || new Date().toISOString(),
            new Date().toISOString(),
          ]
        );
      }
      for (const tx of bTxs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO transactions (
            id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.loanId,
            tx.borrowerId,
            tx.type,
            tx.amount ?? 0,
            tx.txDate,
            tx.txTime || '',
            tx.weekNumber ?? null,
            tx.note || '',
            tx.relatedLoanId || null,
            tx.createdAt || new Date().toISOString(),
          ]
        );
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
  todayIso: string = toIsoDate()
): Promise<DashboardMetrics> {
  const todayDow = new Date().getDay() as WeekdayIndex;
  const todayDom = new Date().getDate();

  let activeLoanCount = 0;
  let totalRequestedActive = 0;
  let totalUpfrontCutActive = 0;
  let totalDisbursedActive = 0;
  let totalNetCashHandedActive = 0;
  let totalPayableActive = 0;
  let totalCollectedActive = 0;
  let totalOutstandingActive = 0;
  let projectedProfitActive = 0;
  let expectedTodayRoute = 0;
  let allTimeDisbursed = 0;
  let allTimeCollected = 0;

  for (const loan of loans) {
    allTimeDisbursed = roundMoney(allTimeDisbursed + loan.disbursedAmount);
    allTimeCollected = roundMoney(allTimeCollected + loan.totalPaid);

    if (loan.status === 'ACTIVE') {
      activeLoanCount += 1;
      totalRequestedActive = roundMoney(totalRequestedActive + loan.requestedAmount);
      totalUpfrontCutActive = roundMoney(totalUpfrontCutActive + loan.upfrontDeduction);
      totalDisbursedActive = roundMoney(totalDisbursedActive + loan.disbursedAmount);
      totalNetCashHandedActive = roundMoney(totalNetCashHandedActive + loan.netCashHanded);
      totalCollectedActive = roundMoney(totalCollectedActive + loan.totalPaid);

      const remaining = getLoanOutstandingAmount(loan);
      totalOutstandingActive = roundMoney(totalOutstandingActive + remaining);

      if (loan.loanType === 'MONTHLY_INTEREST') {
        totalPayableActive = roundMoney(
          totalPayableActive + loan.principalRemaining + loan.totalPaid
        );
        projectedProfitActive = roundMoney(
          projectedProfitActive + loan.interestPaidTotal + loan.upfrontDeduction
        );
        if (loan.monthlyDueDay === todayDom && remaining > 0) {
          expectedTodayRoute = roundMoney(
            expectedTodayRoute + loan.monthlyInterestAmount
          );
        }
      } else {
        totalPayableActive = roundMoney(totalPayableActive + loan.totalPayable);
        projectedProfitActive = roundMoney(
          projectedProfitActive + (loan.totalPayable - loan.disbursedAmount)
        );
        if (loan.collectionDay === todayDow) {
          expectedTodayRoute = roundMoney(
            expectedTodayRoute + Math.min(remaining, loan.weeklyInstallment)
          );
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
    borrowerCount: borrowers.length,
    totalRequestedActive,
    totalUpfrontCutActive,
    totalDisbursedActive,
    totalNetCashHandedActive,
    totalPayableActive,
    totalCollectedActive,
    totalOutstandingActive,
    projectedProfitActive,
    collectedToday,
    expectedTodayRoute,
    allTimeDisbursed,
    allTimeCollected,
  };
}

export async function exportFullBackupPayload(note = ''): Promise<BackupPayload> {
  const [settings, borrowers, loans, transactions, trashItems, auditLogs] =
    await Promise.all([
      getSettings(),
      listBorrowers(),
      listLoans(),
      listTransactions(),
      listTrashItems(),
      listAuditLogs({ limit: 200 }),
    ]);

  return {
    email: settings.backupEmail,
    appVersion: '1.0.0',
    schemaVersion: SCHEMA_VERSION,
    clientTimestamp: new Date().toISOString(),
    note,
    data: {
      settings: {
        language: settings.language,
        currencySymbol: settings.currencySymbol,
        mainCollectionDay: settings.mainCollectionDay,
        defaultUpfrontCutPercent: settings.defaultUpfrontCutPercent,
        defaultWeeklyRatePercent: settings.defaultWeeklyRatePercent,
        defaultTargetWeeks: settings.defaultTargetWeeks,
        dayDefaults: settings.dayDefaults,
        pinEnabled: settings.pinEnabled,
        pinHash: settings.pinHash,
        biometricEnabled: settings.biometricEnabled,
      },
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
    const hasLocalData = existingCounts.some((c) => Number(c?.cnt ?? 0) > 0);
    if (hasLocalData) {
      const currentPayload = await exportFullBackupPayload(
        options?.safetyNote || 'Pre-restore safety snapshot'
      );
      const safetyId = `safe_${Crypto.randomUUID()}`;
      const now = new Date().toISOString();
      await db.runAsync(
        `INSERT INTO restore_safety_snapshots (
          id, created_at, note, borrower_count, loan_count, transaction_count, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          safetyId,
          now,
          options?.safetyNote || 'Pre-restore safety snapshot',
          currentPayload.data.borrowers.length,
          currentPayload.data.loans.length,
          currentPayload.data.transactions.length,
          JSON.stringify(currentPayload),
        ]
      );
      // Keep the latest 5 safety snapshots locally
      await db.runAsync(
        `DELETE FROM restore_safety_snapshots
         WHERE id NOT IN (
           SELECT id FROM restore_safety_snapshots ORDER BY created_at DESC LIMIT 5
         )`
      );
      safetySnapshotSaved = true;
    }
  }

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM transactions');
    await db.runAsync('DELETE FROM loans');
    await db.runAsync('DELETE FROM borrowers');

    for (const b of borrowers) {
      await db.runAsync(
        `INSERT INTO borrowers (id, name, second_name, phone, area, collection_day, route_order, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.id,
          b.name,
          b.secondName || '',
          b.phone || '',
          b.area || '',
          b.collectionDay ?? 0,
          b.routeOrder ?? null,
          b.notes || '',
          b.createdAt || new Date().toISOString(),
          b.updatedAt || new Date().toISOString(),
        ]
      );
    }

    for (const l of loans) {
      const loanType: LoanType =
        l.loanType === 'MONTHLY_INTEREST' ? 'MONTHLY_INTEREST' : 'WEEKLY';
      await db.runAsync(
        `INSERT INTO loans (
          id, borrower_id, loan_type, requested_amount, upfront_deduction, disbursed_amount,
          settled_old_balance, net_cash_handed, weekly_installment, target_weeks,
          total_payable, total_paid, interest_rate_percent, monthly_interest_amount,
          monthly_due_day, recalc_interest_on_principal, principal_remaining,
          interest_paid_total, principal_returned_total,
          status, settled_by_loan_id, start_date, collection_day, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          l.id,
          l.borrowerId,
          loanType,
          l.requestedAmount,
          l.upfrontDeduction ?? 0,
          l.disbursedAmount,
          l.settledOldBalance ?? 0,
          l.netCashHanded ?? l.disbursedAmount,
          l.weeklyInstallment ?? 0,
          l.targetWeeks ?? 10,
          l.totalPayable,
          l.totalPaid ?? 0,
          l.interestRatePercent ?? 0,
          l.monthlyInterestAmount ?? 0,
          l.monthlyDueDay ?? 1,
          l.recalcInterestOnPrincipal === false ? 0 : 1,
          l.principalRemaining ?? (loanType === 'MONTHLY_INTEREST' ? l.requestedAmount : 0),
          l.interestPaidTotal ?? 0,
          l.principalReturnedTotal ?? 0,
          l.status || 'ACTIVE',
          l.settledByLoanId || null,
          l.startDate,
          l.collectionDay ?? 0,
          l.notes || '',
          l.createdAt || new Date().toISOString(),
          l.updatedAt || new Date().toISOString(),
        ]
      );
    }

    for (const t of transactions) {
      await db.runAsync(
        `INSERT INTO transactions (
          id, loan_id, borrower_id, type, amount, tx_date, tx_time, week_number, note, related_loan_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          t.id,
          t.loanId,
          t.borrowerId,
          t.type,
          t.amount ?? 0,
          t.txDate,
          t.txTime || '',
          t.weekNumber ?? null,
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
      const restoredDayDefaults = parseDayDefaultsJson(settings.dayDefaults);
      const restoredAt = new Date().toISOString();
      await db.runAsync(
        `UPDATE app_settings SET
          language = ?,
          currency_symbol = COALESCE(?, currency_symbol),
          main_collection_day = COALESCE(?, main_collection_day),
          default_upfront_cut_percent = COALESCE(?, default_upfront_cut_percent),
          default_weekly_rate_percent = COALESCE(?, default_weekly_rate_percent),
          default_target_weeks = COALESCE(?, default_target_weeks),
          day_defaults_json = ?,
          collections_sort_mode = ?,
          last_backup_at = ?,
          last_local_change_at = ?
         WHERE id = 1`,
        [
          lang,
          settings.currencySymbol ?? null,
          settings.mainCollectionDay ?? null,
          settings.defaultUpfrontCutPercent ?? null,
          settings.defaultWeeklyRatePercent ?? null,
          settings.defaultTargetWeeks ?? null,
          JSON.stringify(restoredDayDefaults),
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
