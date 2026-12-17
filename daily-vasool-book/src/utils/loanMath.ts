import {
  AppSettings,
  Borrower,
  DcCategory,
  DcInterestMode,
  Loan,
  LoanProgress,
  LoanTransaction,
  MonthlyLoanProgress,
  WeekdayIndex,
} from '../types/domain';
import {
  addDaysIso,
  getWeekdayFromIso,
  parseIsoDate,
  roundMoney,
  toIsoDate,
} from './format';

export const DEFAULT_DC_CATEGORIES: DcCategory[] = [
  {
    id: 'dc_100',
    name: '100 Days',
    targetDays: 100,
    interestMode: 'UPFRONT_DEDUCT',
    interestPercent: 12,
    isDefault: true,
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'dc_80',
    name: '80 Days',
    targetDays: 80,
    interestMode: 'ADD_ON',
    interestPercent: 20,
    isDefault: true,
    sortOrder: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'dc_60',
    name: '60 Days',
    targetDays: 60,
    interestMode: 'ADD_ON',
    interestPercent: 20,
    isDefault: true,
    sortOrder: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export interface DcLoanPresetInput {
  requestedAmount: number;
  targetDays: number;
  interestMode: DcInterestMode;
  interestPercent: number;
}

export interface DcLoanCalculation {
  requestedAmount: number;
  upfrontDeduction: number;
  disbursedAmount: number;
  dailyInstallment: number;
  targetDays: number;
  totalPayable: number;
  interestAmount: number; // totalPayable - disbursedAmount
}

export interface TopUpCalculation {
  disbursedAmount: number;
  settledOldBalance: number;
  totalDeductedFromRequested: number;
  netCashHanded: number;
  exceedsDisbursed: boolean;
}

/**
 * Parse a JSON/array list of excluded weekdays (0=Sun..6=Sat).
 */
export function parseExcludedDaysJson(
  raw: unknown,
  allowNull = false
): WeekdayIndex[] | null {
  if (raw === null || raw === undefined) {
    return allowNull ? null : [];
  }
  let source: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return allowNull ? null : [];
    try {
      source = JSON.parse(trimmed);
    } catch {
      return allowNull ? null : [];
    }
  }
  if (!Array.isArray(source)) {
    return allowNull ? null : [];
  }
  const seen = new Set<WeekdayIndex>();
  for (const val of source) {
    const num = Number(val);
    if (Number.isInteger(num) && num >= 0 && num <= 6) {
      seen.add(num as WeekdayIndex);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Resolve effective excluded collection weekdays for a borrower
 * (borrower override if explicitly configured, otherwise AppSettings default).
 */
export function getEffectiveExcludedDays(
  borrower: Pick<Borrower, 'excludedDays'> | undefined,
  settings: Pick<AppSettings, 'defaultExcludedDays'>
): WeekdayIndex[] {
  if (borrower?.excludedDays !== null && borrower?.excludedDays !== undefined) {
    return borrower.excludedDays;
  }
  return settings.defaultExcludedDays || [];
}

/**
 * Compute DC loan figures from principal asked and category settings:
 * - UPFRONT_DEDUCT (e.g. 100 Days, 12%): given = 8800, totalPayable = 10000, daily = 100.
 * - ADD_ON (e.g. 80/60 Days, 20%): given = 10000, totalPayable = 12000, daily = 150 / 200.
 */
export function calculateDcLoanFromCategory(
  input: DcLoanPresetInput
): DcLoanCalculation {
  const requestedAmount = Math.max(0, roundMoney(input.requestedAmount));
  const targetDays = Math.max(1, Math.round(input.targetDays));
  const interestPercent = Math.max(0, Number(input.interestPercent) || 0);
  const interestAmount = roundMoney((requestedAmount * interestPercent) / 100);

  let upfrontDeduction = 0;
  let disbursedAmount = requestedAmount;
  let totalPayable = requestedAmount;

  if (input.interestMode === 'UPFRONT_DEDUCT') {
    upfrontDeduction = Math.min(requestedAmount, interestAmount);
    disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));
    totalPayable = requestedAmount;
  } else {
    upfrontDeduction = 0;
    disbursedAmount = requestedAmount;
    totalPayable = roundMoney(requestedAmount + interestAmount);
  }

  const dailyInstallment = roundMoney(totalPayable / targetDays);

  return {
    requestedAmount,
    upfrontDeduction,
    disbursedAmount,
    dailyInstallment,
    targetDays,
    totalPayable,
    interestAmount: roundMoney(totalPayable - disbursedAmount),
  };
}

/**
 * Compute cash actually handed over when settling one or more prior loans.
 */
export function calculateTopUpDisbursement(
  requestedAmount: number,
  disbursedAmount: number,
  settledOldBalance: number
): TopUpCalculation {
  const upfrontDeduction = Math.max(0, roundMoney(requestedAmount - disbursedAmount));
  const settled = Math.max(0, roundMoney(settledOldBalance));
  const totalDeductedFromRequested = roundMoney(upfrontDeduction + settled);
  const netCashHanded = roundMoney(disbursedAmount - settled);

  return {
    disbursedAmount: roundMoney(disbursedAmount),
    settledOldBalance: settled,
    totalDeductedFromRequested,
    netCashHanded,
    exceedsDisbursed: settled > disbursedAmount,
  };
}

export function isScheduledCollectionDay(
  isoDate: string,
  excludedDays: WeekdayIndex[] = []
): boolean {
  if (!excludedDays || excludedDays.length === 0) return true;
  if (excludedDays.length >= 7) return true; // Safety guard against locking all 7 days
  return !excludedDays.includes(getWeekdayFromIso(isoDate));
}

/**
 * First eligible collection date strictly after startDate, skipping any excluded weekdays.
 */
export function getFirstDueDate(
  startDate: string,
  excludedDays: WeekdayIndex[] = []
): string {
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidate = addDaysIso(startDate, offset);
    if (isScheduledCollectionDay(candidate, excludedDays)) {
      return candidate;
    }
  }
  return addDaysIso(startDate, 1);
}

/**
 * Counts scheduled (non-excluded) collection days strictly after `startExclusiveIso`
 * up to and including `endInclusiveIso`.
 */
export function countScheduledDaysBetween(
  startExclusiveIso: string,
  endInclusiveIso: string,
  excludedDays: WeekdayIndex[] = []
): number {
  if (endInclusiveIso <= startExclusiveIso) return 0;

  const startDt = parseIsoDate(startExclusiveIso);
  const endDt = parseIsoDate(endInclusiveIso);
  const totalCalendarDays = Math.max(
    0,
    Math.round((endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60 * 24))
  );
  if (totalCalendarDays === 0) return 0;

  const activeExcluded =
    excludedDays && excludedDays.length > 0 && excludedDays.length < 7
      ? new Set(excludedDays)
      : null;
  if (!activeExcluded) {
    return totalCalendarDays;
  }

  const fullWeeks = Math.floor(totalCalendarDays / 7);
  const scheduledPerWeek = 7 - activeExcluded.size;
  let count = fullWeeks * scheduledPerWeek;

  const remainder = totalCalendarDays % 7;
  const startDow = getWeekdayFromIso(startExclusiveIso);
  for (let i = 1; i <= remainder; i += 1) {
    const dow = ((startDow + i) % 7) as WeekdayIndex;
    if (!activeExcluded.has(dow)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Compute full progress, remaining balance, and daily overdue state for a DC loan
 * evaluated on `targetDateIso` (default today).
 */
export function computeLoanProgress(
  loan: Loan,
  transactions: LoanTransaction[],
  targetDateIso: string = toIsoDate(),
  excludedDays: WeekdayIndex[] = []
): LoanProgress {
  const remainingBalance = Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));
  const progressPercent =
    loan.totalPayable > 0
      ? Math.min(100, Math.round((loan.totalPaid / loan.totalPayable) * 100))
      : 100;
  const expectedProfitOverGiven = Math.max(
    0,
    roundMoney(loan.totalPayable - loan.disbursedAmount)
  );
  const firstDueDate = getFirstDueDate(loan.startDate, excludedDays);

  const daysElapsed =
    targetDateIso >= firstDueDate
      ? countScheduledDaysBetween(loan.startDate, targetDateIso, excludedDays)
      : 0;

  const expectedDueByToday =
    loan.status === 'ACTIVE'
      ? Math.min(loan.totalPayable, roundMoney(daysElapsed * loan.dailyInstallment))
      : loan.totalPayable;

  const overdueAmount =
    loan.status === 'ACTIVE'
      ? Math.max(0, roundMoney(expectedDueByToday - loan.totalPaid))
      : 0;

  const daysBehind =
    overdueAmount > 0 && loan.dailyInstallment > 0
      ? Math.ceil(overdueAmount / loan.dailyInstallment)
      : 0;

  const isExtendedPastTarget =
    loan.status === 'ACTIVE' && daysElapsed > loan.targetDays && remainingBalance > 0;

  const paidCount = transactions.filter((t) => t.type === 'PAYMENT').length;
  const missedCount = transactions.filter((t) => t.type === 'MISSED').length;

  const selectedDatePaidAmount = roundMoney(
    transactions
      .filter((t) => t.txDate === targetDateIso && t.type === 'PAYMENT')
      .reduce((sum, t) => sum + t.amount, 0)
  );

  let selectedDateStatus: LoanProgress['selectedDateStatus'] = 'PENDING';
  if (loan.status !== 'ACTIVE' || remainingBalance <= 0) {
    selectedDateStatus = 'COMPLETED';
  } else if (selectedDatePaidAmount > 0) {
    selectedDateStatus = 'PAID';
  }

  return {
    remainingBalance,
    progressPercent,
    expectedProfitOverGiven,
    firstDueDate,
    daysElapsed,
    expectedDueByToday,
    overdueAmount,
    daysBehind,
    isExtendedPastTarget,
    paidCount,
    missedCount,
    visitedOnDate: selectedDatePaidAmount > 0,
    selectedDateStatus,
    selectedDatePaidAmount,
    isOffDayForSelectedDate: !isScheduledCollectionDay(targetDateIso, excludedDays),
  };
}

/**
 * Unified remaining balance helper for DAILY and MONTHLY_INTEREST loans.
 */
export function getLoanOutstandingAmount(loan: Loan): number {
  if (loan.status !== 'ACTIVE') return 0;
  if (loan.loanType === 'MONTHLY_INTEREST') {
    return Math.max(0, roundMoney(loan.principalRemaining));
  }
  return Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));
}

export function buildClampedIsoDate(
  year: number,
  monthIndex: number,
  desiredDay: number
): string {
  const normalizedYear = year + Math.floor(monthIndex / 12);
  const normalizedMonth = ((monthIndex % 12) + 12) % 12;
  const maxDayInMonth = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(Math.max(1, desiredDay), maxDayInMonth);
  return toIsoDate(new Date(normalizedYear, normalizedMonth, clampedDay, 12, 0, 0, 0));
}

export function getFirstMonthlyDueDate(
  startDate: string,
  monthlyDueDay: number
): string {
  const start = parseIsoDate(startDate);
  const year = start.getFullYear();
  const month = start.getMonth();
  const startDay = start.getDate();

  if (monthlyDueDay - startDay >= 15) {
    return buildClampedIsoDate(year, month, monthlyDueDay);
  }
  return buildClampedIsoDate(year, month + 1, monthlyDueDay);
}

export function computeMonthlyLoanProgress(
  loan: Loan,
  transactions: LoanTransaction[],
  todayIso: string = toIsoDate()
): MonthlyLoanProgress {
  const principalRemaining = Math.max(0, roundMoney(loan.principalRemaining));
  const monthlyInterestAmount = roundMoney(loan.monthlyInterestAmount);
  const interestPaidTotal = roundMoney(loan.interestPaidTotal);
  const principalReturnedTotal = roundMoney(loan.principalReturnedTotal);

  const firstDue = getFirstMonthlyDueDate(loan.startDate, loan.monthlyDueDay || 1);
  const firstDt = parseIsoDate(firstDue);

  let monthsElapsed = 0;
  let totalInterestDue = 0;
  let cycleStartIso = loan.startDate;
  let nextDueDate = firstDue;

  const principalReturns =
    loan.recalcInterestOnPrincipal &&
    loan.interestRatePercent > 0 &&
    principalReturnedTotal > 0
      ? transactions.filter((t) => t.type === 'PRINCIPAL_RETURN')
      : [];

  if (todayIso >= firstDue) {
    let idx = 0;
    while (idx < 600) {
      const candidate = buildClampedIsoDate(
        firstDt.getFullYear(),
        firstDt.getMonth() + idx,
        loan.monthlyDueDay || 1
      );
      if (candidate <= todayIso) {
        cycleStartIso = candidate;
        monthsElapsed = idx + 1;

        if (principalReturns.length > 0) {
          const returnedByDate = principalReturns
            .filter((t) => t.txDate <= candidate)
            .reduce((sum, t) => sum + t.amount, 0);
          const principalAtCycle = Math.max(
            0,
            roundMoney(loan.requestedAmount - returnedByDate)
          );
          totalInterestDue = roundMoney(
            totalInterestDue + principalAtCycle * (loan.interestRatePercent / 100)
          );
        } else {
          totalInterestDue = roundMoney(totalInterestDue + monthlyInterestAmount);
        }

        idx += 1;
      } else {
        nextDueDate = candidate;
        break;
      }
    }
  }

  const pendingInterestTotal = Math.max(
    0,
    roundMoney(totalInterestDue - interestPaidTotal)
  );

  const cycleEndIso = addDaysIso(nextDueDate, -1);
  const cycleTxs = transactions.filter(
    (t) => t.txDate >= cycleStartIso && t.txDate <= cycleEndIso
  );

  const thisMonthInterestPaid = roundMoney(
    cycleTxs
      .filter((t) => t.type === 'INTEREST_PAYMENT')
      .reduce((sum, t) => sum + t.amount, 0)
  );
  const thisMonthPrincipalReturned = roundMoney(
    cycleTxs
      .filter((t) => t.type === 'PRINCIPAL_RETURN')
      .reduce((sum, t) => sum + t.amount, 0)
  );

  const thisMonthInterestRemaining = Math.max(
    0,
    roundMoney(monthlyInterestAmount - thisMonthInterestPaid)
  );

  let thisMonthStatus: MonthlyLoanProgress['thisMonthStatus'] = 'PENDING';
  if (loan.status !== 'ACTIVE' || principalRemaining <= 0) {
    thisMonthStatus = 'COMPLETED';
  } else if (thisMonthInterestPaid >= monthlyInterestAmount && monthlyInterestAmount > 0) {
    thisMonthStatus = 'PAID';
  } else if (thisMonthInterestPaid > 0 || thisMonthPrincipalReturned > 0) {
    thisMonthStatus = 'PARTIAL';
  }

  const paymentCount = transactions.filter(
    (t) => t.type === 'INTEREST_PAYMENT' || t.type === 'PRINCIPAL_RETURN'
  ).length;
  const missedCount = transactions.filter((t) => t.type === 'MISSED').length;

  return {
    principalRemaining,
    monthlyInterestAmount,
    interestPaidTotal,
    principalReturnedTotal,
    monthsElapsed,
    totalInterestDue,
    pendingInterestTotal,
    nextDueDate,
    thisMonthInterestPaid,
    thisMonthInterestRemaining,
    thisMonthPrincipalReturned,
    thisMonthStatus,
    missedCount,
    paymentCount,
  };
}

export interface CategoryLoanSummaryRow {
  categoryId: string;
  categoryName: string;
  targetDays: number;
  interestMode: DcInterestMode;
  loanCount: number;
  requestedTotal: number;
  interestTotal: number;
  receivableTotal: number;
  paidTotal: number;
  disbursedTotal: number;
  upfrontCutTotal: number;
  remainingTotal: number;
}

export interface DailyCategoryLoanSummary {
  rows: CategoryLoanSummaryRow[];
  totalLoans: number;
  totalRequested: number;
  totalInterest: number;
  totalReceivable: number;
  totalPaid: number;
  totalDisbursed: number;
  totalUpfrontCut: number;
  totalRemaining: number;
}

/**
 * Summarize all currently ACTIVE daily loans grouped by DC Category.
 */
export function computeDailySummaryByCategory(
  loans: Loan[],
  categories: DcCategory[]
): DailyCategoryLoanSummary {
  const byCategory = new Map<string, CategoryLoanSummaryRow>();
  for (const cat of categories) {
    byCategory.set(cat.id, {
      categoryId: cat.id,
      categoryName: cat.name,
      targetDays: cat.targetDays,
      interestMode: cat.interestMode,
      loanCount: 0,
      requestedTotal: 0,
      interestTotal: 0,
      receivableTotal: 0,
      paidTotal: 0,
      disbursedTotal: 0,
      upfrontCutTotal: 0,
      remainingTotal: 0,
    });
  }

  let totalLoans = 0;
  let totalRequested = 0;
  let totalInterest = 0;
  let totalReceivable = 0;
  let totalPaid = 0;
  let totalDisbursed = 0;
  let totalUpfrontCut = 0;
  let totalRemaining = 0;

  for (const loan of loans) {
    if (loan.status !== 'ACTIVE' || loan.loanType === 'MONTHLY_INTEREST') {
      continue;
    }
    const catKey = loan.categoryId || `custom_${loan.targetDays}`;
    let row = byCategory.get(catKey);
    if (!row) {
      row = {
        categoryId: catKey,
        categoryName: loan.categoryName || `${loan.targetDays} Days`,
        targetDays: loan.targetDays,
        interestMode: loan.interestMode || 'ADD_ON',
        loanCount: 0,
        requestedTotal: 0,
        interestTotal: 0,
        receivableTotal: 0,
        paidTotal: 0,
        disbursedTotal: 0,
        upfrontCutTotal: 0,
        remainingTotal: 0,
      };
      byCategory.set(catKey, row);
    }

    const interest = Math.max(0, roundMoney(loan.totalPayable - loan.disbursedAmount));
    const rem = Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));

    row.loanCount += 1;
    row.requestedTotal = roundMoney(row.requestedTotal + loan.requestedAmount);
    row.interestTotal = roundMoney(row.interestTotal + interest);
    row.receivableTotal = roundMoney(row.receivableTotal + loan.totalPayable);
    row.paidTotal = roundMoney(row.paidTotal + loan.totalPaid);
    row.disbursedTotal = roundMoney(row.disbursedTotal + loan.disbursedAmount);
    row.upfrontCutTotal = roundMoney(row.upfrontCutTotal + loan.upfrontDeduction);
    row.remainingTotal = roundMoney(row.remainingTotal + rem);

    totalLoans += 1;
    totalRequested = roundMoney(totalRequested + loan.requestedAmount);
    totalInterest = roundMoney(totalInterest + interest);
    totalReceivable = roundMoney(totalReceivable + loan.totalPayable);
    totalPaid = roundMoney(totalPaid + loan.totalPaid);
    totalDisbursed = roundMoney(totalDisbursed + loan.disbursedAmount);
    totalUpfrontCut = roundMoney(totalUpfrontCut + loan.upfrontDeduction);
    totalRemaining = roundMoney(totalRemaining + rem);
  }

  return {
    rows: Array.from(byCategory.values()),
    totalLoans,
    totalRequested,
    totalInterest,
    totalReceivable,
    totalPaid,
    totalDisbursed,
    totalUpfrontCut,
    totalRemaining,
  };
}

export interface DailyTermCollectionSplit {
  inTermTransactions: LoanTransaction[];
  postTermTransactions: LoanTransaction[];
  otherTransactions: LoanTransaction[];
  inTermTotal: number;
  postTermTotal: number;
}

/**
 * Resolve 1-based collection day number of a daily loan transaction.
 */
export function getDailyTransactionDayNumber(
  loan: Loan,
  tx: LoanTransaction,
  excludedDays: WeekdayIndex[] = []
): number {
  if (tx.dayNumber !== null && tx.dayNumber !== undefined && tx.dayNumber >= 1) {
    return tx.dayNumber;
  }
  const scheduledDays = countScheduledDaysBetween(
    loan.startDate,
    tx.txDate,
    excludedDays
  );
  return Math.max(1, scheduledDays);
}

/**
 * Split daily loan collections into Nadapu Vasool (<= targetDays) vs Nippu Vasool (> targetDays).
 */
export function splitDailyCollectionsByTerm(
  loan: Loan,
  transactions: LoanTransaction[],
  excludedDays: WeekdayIndex[] = []
): DailyTermCollectionSplit {
  const targetDays = Math.max(1, loan.targetDays || 100);
  const inTermTransactions: LoanTransaction[] = [];
  const postTermTransactions: LoanTransaction[] = [];
  const otherTransactions: LoanTransaction[] = [];

  let inTermTotal = 0;
  let postTermTotal = 0;

  for (const tx of transactions) {
    if (tx.type !== 'PAYMENT' && tx.type !== 'SETTLED_BY_RENEWAL') {
      otherTransactions.push(tx);
      continue;
    }

    const dayNum = getDailyTransactionDayNumber(loan, tx, excludedDays);
    if (dayNum > targetDays) {
      postTermTransactions.push(tx);
      postTermTotal = roundMoney(postTermTotal + tx.amount);
    } else {
      inTermTransactions.push(tx);
      inTermTotal = roundMoney(inTermTotal + tx.amount);
    }
  }

  return {
    inTermTransactions,
    postTermTransactions,
    otherTransactions,
    inTermTotal,
    postTermTotal,
  };
}
