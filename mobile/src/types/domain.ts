export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday .. 6 = Saturday

export type AppLanguage = 'en' | 'ta';

export type LoanStatus = 'ACTIVE' | 'COMPLETED' | 'SETTLED';

export type LoanType = 'WEEKLY' | 'MONTHLY_INTEREST';

export type TransactionType =
  | 'PAYMENT'
  | 'INTEREST_PAYMENT'
  | 'PRINCIPAL_RETURN'
  | 'MISSED'
  | 'SETTLED_BY_RENEWAL';

export interface DayLoanDefaults {
  upfrontCutPercent: number;
  weeklyRatePercent: number;
  targetWeeks: number;
}

export type DayDefaultsMap = Partial<Record<WeekdayIndex, DayLoanDefaults>>;

export interface AppSettings {
  language: AppLanguage;
  currencySymbol: string;
  mainCollectionDay: WeekdayIndex;
  defaultUpfrontCutPercent: number; // e.g. 5 => 9500 given on 10000
  defaultWeeklyRatePercent: number; // e.g. 12.5 => 1250/week on 10000
  defaultTargetWeeks: number; // e.g. 10 => 12500 total return
  dayDefaults: DayDefaultsMap; // Per-weekday overrides (0..6)
  pinEnabled: boolean;
  pinHash: string | null;
  biometricEnabled: boolean;
  backupServerUrl: string;
  backupEmail: string;
  syncSecret: string;
  deviceId: string;
  lastBackupAt: string | null;
  lastLocalChangeAt: string | null;
}

export interface Borrower {
  id: string;
  name: string;
  secondName: string;
  phone: string;
  area: string;
  collectionDay: WeekdayIndex;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Loan {
  id: string;
  borrowerId: string;
  loanType: LoanType;
  requestedAmount: number; // Face value / lump principal e.g. 10000 or 100000
  upfrontDeduction: number; // Upfront cut e.g. 500 or 0
  disbursedAmount: number; // requestedAmount - upfrontDeduction
  settledOldBalance: number; // e.g. 4000 netted off from prior loan(s)
  netCashHanded: number; // disbursedAmount - settledOldBalance
  weeklyInstallment: number; // Weekly guide amount (for WEEKLY loans)
  targetWeeks: number; // Target weeks (for WEEKLY loans)
  totalPayable: number; // Fixed total return (for WEEKLY) or initial principal (for MONTHLY_INTEREST)
  totalPaid: number; // Sum of collections applied
  interestRatePercent: number; // Monthly interest % (e.g. 3 for 3%/month)
  monthlyInterestAmount: number; // Current monthly interest ₹ (e.g. 3000)
  monthlyDueDay: number; // Day of month 1..31 (for MONTHLY_INTEREST)
  recalcInterestOnPrincipal: boolean; // Auto-recalculate monthly interest after partial principal return
  principalRemaining: number; // Remaining lump-sum principal (for MONTHLY_INTEREST)
  interestPaidTotal: number; // Total monthly interest collected (for MONTHLY_INTEREST)
  principalReturnedTotal: number; // Total principal returned (for MONTHLY_INTEREST)
  status: LoanStatus;
  settledByLoanId: string | null;
  startDate: string; // YYYY-MM-DD
  collectionDay: WeekdayIndex;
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
  weekNumber: number | null;
  note: string;
  relatedLoanId: string | null;
  createdAt: string;
}

export interface LoanProgress {
  remainingBalance: number;
  progressPercent: number;
  expectedProfitOverGiven: number; // totalPayable - disbursedAmount (e.g. 12500 - 9500 = 3000)
  firstDueDate: string; // YYYY-MM-DD
  weeksElapsed: number;
  expectedDueByToday: number;
  overdueAmount: number;
  weeksBehind: number;
  isExtendedPastTarget: boolean;
  paidCount: number;
  missedCount: number;
  visitedThisWeek: boolean;
  thisWeekStatus: 'PAID' | 'MISSED' | 'PENDING' | 'COMPLETED';
  thisWeekPaidAmount: number;
}

export interface MonthlyLoanProgress {
  principalRemaining: number;
  monthlyInterestAmount: number;
  interestPaidTotal: number;
  principalReturnedTotal: number;
  monthsElapsed: number;
  nextDueDate: string; // YYYY-MM-DD
  thisMonthInterestPaid: number;
  thisMonthInterestRemaining: number;
  thisMonthPrincipalReturned: number;
  thisMonthStatus: 'PAID' | 'PARTIAL' | 'MISSED' | 'PENDING' | 'COMPLETED';
  missedCount: number;
  paymentCount: number;
}

export interface BorrowerSummary {
  borrower: Borrower;
  activeLoans: Loan[];
  closedLoans: Loan[];
  totalActiveRemaining: number;
  totalActiveWeeklyDue: number;
}

export interface DashboardMetrics {
  activeLoanCount: number;
  borrowerCount: number;
  totalRequestedActive: number;
  totalUpfrontCutActive: number;
  totalDisbursedActive: number;
  totalNetCashHandedActive: number;
  totalPayableActive: number;
  totalCollectedActive: number;
  totalOutstandingActive: number;
  projectedProfitActive: number;
  collectedToday: number;
  expectedTodayRoute: number;
  allTimeDisbursed: number;
  allTimeCollected: number;
}

export interface BackupPayload {
  email?: string;
  legacyDeviceId?: string;
  deviceId?: string;
  appVersion: string;
  schemaVersion: number;
  clientTimestamp: string;
  note?: string;
  data: {
    settings: Partial<AppSettings>;
    borrowers: Borrower[];
    loans: Loan[];
    transactions: LoanTransaction[];
  };
}
