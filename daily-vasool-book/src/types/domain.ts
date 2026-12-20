export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday .. 6 = Saturday

export type AppLanguage = 'en' | 'ta';

export type CollectionsSortMode = 'GIVEN_DATE' | 'ROUTE_ORDER';

export type LoanStatus = 'ACTIVE' | 'COMPLETED' | 'SETTLED';

export type LoanType = 'DAILY' | 'MONTHLY_INTEREST';

export type DcInterestMode = 'UPFRONT_DEDUCT' | 'ADD_ON';

export type TransactionType =
  | 'PAYMENT'
  | 'INTEREST_PAYMENT'
  | 'PRINCIPAL_RETURN'
  | 'MISSED'
  | 'SETTLED_BY_RENEWAL';

export interface DcCategory {
  id: string;
  name: string;
  targetDays: number;
  interestMode: DcInterestMode;
  interestPercent: number;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  language: AppLanguage;
  currencySymbol: string;
  defaultCategoryId: string; // e.g. 'dc_100'
  defaultExcludedDays: WeekdayIndex[]; // [] = All 7 Days, [0] = Exclude Sundays
  pinEnabled: boolean;
  pinHash: string | null;
  biometricEnabled: boolean;
  backupServerUrl: string;
  backupEmail: string;
  syncSecret: string;
  deviceId?: string;
  deviceName?: string;
  lastSyncedSeq?: number;
  syncEpoch?: number;
  lastBackupAt: string | null;
  lastLocalChangeAt: string | null;
  pdfReminderEnabled: boolean;
  lastAllTimePdfAt: string | null;
  collectionsSortMode?: CollectionsSortMode;
  hasCompletedSetup?: boolean;
  hasSeenTour?: boolean;
}

export interface Borrower {
  id: string;
  name: string;
  secondName: string;
  phone: string;
  area: string;
  /**
   * null/undefined = follow AppSettings.defaultExcludedDays;
   * [] = All 7 Days; [0] = Exclude Sundays; etc.
   */
  excludedDays?: WeekdayIndex[] | null;
  routeOrder?: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Loan {
  id: string;
  borrowerId: string;
  loanType: LoanType;
  categoryId: string;
  categoryName: string;
  interestMode: DcInterestMode;
  requestedAmount: number; // Face value / amount asked by borrower
  upfrontDeduction: number; // Cut upfront (e.g. 1200 on 10000 for 100 Days)
  disbursedAmount: number; // requestedAmount - upfrontDeduction
  settledOldBalance: number; // Netted off from prior active loan(s)
  netCashHanded: number; // disbursedAmount - settledOldBalance
  dailyInstallment: number; // Daily payment amount (e.g. 100 / 150 / 200)
  targetDays: number; // e.g. 100, 80, 60, or custom
  totalPayable: number; // Fixed total collectible (for DAILY) or initial principal (for MONTHLY_INTEREST)
  totalPaid: number; // Sum of collections applied
  interestRatePercent: number; // Category interest % (DAILY) or monthly interest % (MONTHLY_INTEREST)
  monthlyInterestAmount: number;
  monthlyDueDay: number;
  recalcInterestOnPrincipal: boolean;
  principalRemaining: number;
  interestPaidTotal: number;
  principalReturnedTotal: number;
  status: LoanStatus;
  settledByLoanId: string | null;
  startDate: string; // YYYY-MM-DD
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoanTransaction {
  id: string;
  loanId: string;
  borrowerId: string;
  type: TransactionType;
  amount: number;
  txDate: string; // YYYY-MM-DD
  txTime: string; // HH:MM (24-hour)
  dayNumber: number | null;
  note: string;
  relatedLoanId: string | null;
  createdAt: string;
}

export interface LoanProgress {
  remainingBalance: number;
  progressPercent: number;
  expectedProfitOverGiven: number; // totalPayable - disbursedAmount
  firstDueDate: string; // YYYY-MM-DD
  daysElapsed: number;
  expectedDueByToday: number;
  overdueAmount: number;
  daysBehind: number;
  isExtendedPastTarget: boolean;
  paidCount: number;
  missedCount: number;
  visitedOnDate: boolean;
  selectedDateStatus: 'PAID' | 'PENDING' | 'COMPLETED';
  selectedDatePaidAmount: number;
  isOffDayForSelectedDate: boolean;
}

export interface MonthlyLoanProgress {
  principalRemaining: number;
  monthlyInterestAmount: number;
  interestPaidTotal: number;
  principalReturnedTotal: number;
  monthsElapsed: number;
  totalInterestDue: number;
  pendingInterestTotal: number;
  nextDueDate: string;
  thisMonthInterestPaid: number;
  thisMonthInterestRemaining: number;
  thisMonthPrincipalReturned: number;
  thisMonthStatus: 'PAID' | 'PARTIAL' | 'PENDING' | 'COMPLETED';
  missedCount: number;
  paymentCount: number;
}

export interface DashboardMetrics {
  activeLoanCount: number;
  activeDailyLoanCount: number;
  activeMonthlyLoanCount: number;
  borrowerCount: number;
  totalRequestedActive: number;
  totalUpfrontCutActive: number;
  totalDisbursedActive: number;
  totalPayableActive: number;
  totalCollectedActive: number;
  totalOutstandingActive: number;
  monthlyPrincipalActive: number;
  monthlyPendingInterestTotal: number;
  expectedTotalProfit: number;
  collectedToday: number;
  expectedTodayRoute: number;
}

export type TrashEntityType = 'BORROWER' | 'LOAN' | 'TRANSACTION';

export interface TrashItem {
  id: string;
  entityType: TrashEntityType;
  entityId: string;
  title: string;
  subtitle: string;
  amount: number;
  payloadJson: string;
  deletedAt: string;
  expiresAt: string;
}

export type AuditAction = 'EDIT' | 'DELETE' | 'RESTORE' | 'SYNC_ALERT';
export type AuditEntityType = 'BORROWER' | 'LOAN' | 'TRANSACTION' | 'RESTORE';

export interface AuditFieldChange {
  field: string;
  oldVal: string;
  newVal: string;
}

export interface AuditLogEntry {
  id: string;
  entityType: AuditEntityType;
  entityId: string;
  loanId: string | null;
  borrowerId: string | null;
  borrowerName: string;
  action: AuditAction;
  summary: string;
  changes: AuditFieldChange[];
  createdAt: string;
}

export interface RestoreSafetySnapshot {
  id: string;
  createdAt: string;
  note: string;
  borrowerCount: number;
  loanCount: number;
  transactionCount: number;
}

export interface BackupPayload {
  email?: string;
  userName?: string;
  appType?: 'daily' | 'weekly';
  appVersion: string;
  schemaVersion: number;
  clientTimestamp: string;
  note?: string;
  data: {
    settings: Partial<AppSettings>;
    categories?: DcCategory[];
    borrowers: Borrower[];
    loans: Loan[];
    transactions: LoanTransaction[];
    trashItems?: TrashItem[];
    auditLogs?: AuditLogEntry[];
  };
}

export type SyncEntityType = 'CATEGORY' | 'BORROWER' | 'LOAN' | 'TRANSACTION';
export type SyncAction = 'UPSERT' | 'DELETE';

export interface SyncOutboxItem {
  id: number;
  mutationId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncAction;
  payloadJson: string;
  createdAt: string;
  attempts: number;
  lastError: string;
}

export interface SyncRemoteChange {
  entityType: SyncEntityType;
  entityId: string;
  action: SyncAction;
  payload: Record<string, unknown>;
  serverSeq: number;
  syncEpoch: number;
  sourceDeviceId: string;
  sourceDeviceName: string;
  clientUpdatedAt: string;
}
