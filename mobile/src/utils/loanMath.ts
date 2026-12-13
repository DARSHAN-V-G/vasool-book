import {
  AppSettings,
  DayDefaultsMap,
  DayLoanDefaults,
  Loan,
  LoanProgress,
  LoanTransaction,
  MonthlyLoanProgress,
  WeekdayIndex,
} from '../types/domain';
import {
  addDaysIso,
  diffDaysIso,
  getWeekdayFromIso,
  parseIsoDate,
  roundMoney,
  toIsoDate,
  WEEKDAY_INDICES,
} from './format';

export interface LoanPresetInput {
  requestedAmount: number;
  upfrontCutPercent: number; // default 5 => 500 on 10000
  weeklyRatePercent: number; // default 12.5 => 1250 on 10000
  targetWeeks: number; // default 10 => 12500 total
}

export interface LoanCalculation {
  requestedAmount: number;
  upfrontDeduction: number;
  disbursedAmount: number;
  weeklyInstallment: number;
  targetWeeks: number;
  totalPayable: number;
  interestEarned: number; // totalPayable - disbursedAmount
}

export interface TopUpCalculation {
  disbursedAmount: number;
  settledOldBalance: number;
  totalDeductedFromRequested: number; // upfrontDeduction + settledOldBalance
  netCashHanded: number; // disbursedAmount - settledOldBalance
  exceedsDisbursed: boolean;
}

export function parseDayDefaultsJson(raw: unknown): DayDefaultsMap {
  let source: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      source = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return {};
  }
  const result: DayDefaultsMap = {};
  for (const day of [0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]) {
    const entry = (source as Record<string, unknown>)[String(day)];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const cut = Number(obj.upfrontCutPercent);
    const rate = Number(obj.weeklyRatePercent);
    const weeks = Number(obj.targetWeeks);
    if (
      Number.isFinite(cut) &&
      Number.isFinite(rate) &&
      Number.isFinite(weeks)
    ) {
      result[day] = {
        upfrontCutPercent: Math.max(0, cut),
        weeklyRatePercent: Math.max(0.1, rate),
        targetWeeks: Math.max(1, Math.round(weeks)),
      };
    }
  }
  return result;
}

export function getDayLoanDefaults(
  settings: Pick<
    AppSettings,
    | 'defaultUpfrontCutPercent'
    | 'defaultWeeklyRatePercent'
    | 'defaultTargetWeeks'
    | 'dayDefaults'
  >,
  day: WeekdayIndex
): DayLoanDefaults {
  const custom = settings.dayDefaults?.[day];
  return {
    upfrontCutPercent:
      typeof custom?.upfrontCutPercent === 'number' &&
      Number.isFinite(custom.upfrontCutPercent)
        ? Math.max(0, custom.upfrontCutPercent)
        : settings.defaultUpfrontCutPercent,
    weeklyRatePercent:
      typeof custom?.weeklyRatePercent === 'number' &&
      Number.isFinite(custom.weeklyRatePercent)
        ? Math.max(0.1, custom.weeklyRatePercent)
        : settings.defaultWeeklyRatePercent,
    targetWeeks:
      typeof custom?.targetWeeks === 'number' &&
      Number.isFinite(custom.targetWeeks)
        ? Math.max(1, Math.round(custom.targetWeeks))
        : settings.defaultTargetWeeks,
  };
}

/**
 * Compute smart default loan figures from requested amount and percentage presets.
 * Example: requested=10000, upfrontCut=5%, weeklyRate=12.5%, weeks=10
 * => upfront=500, disbursed=9500, weekly=1250, totalPayable=12500, profit=3000.
 */
export function calculateLoanFromPreset(input: LoanPresetInput): LoanCalculation {
  const requestedAmount = Math.max(0, roundMoney(input.requestedAmount));
  const upfrontDeduction = roundMoney((requestedAmount * input.upfrontCutPercent) / 100);
  const disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));
  const weeklyInstallment = roundMoney((requestedAmount * input.weeklyRatePercent) / 100);
  const targetWeeks = Math.max(1, Math.round(input.targetWeeks));
  const totalPayable = roundMoney(weeklyInstallment * targetWeeks);
  const interestEarned = roundMoney(totalPayable - disbursedAmount);

  return {
    requestedAmount,
    upfrontDeduction,
    disbursedAmount,
    weeklyInstallment,
    targetWeeks,
    totalPayable,
    interestEarned,
  };
}

/**
 * Compute cash actually handed over when settling one or more prior loans.
 * Example: requested=10000, upfront=500 (disbursed=9500), oldBalance=4000
 * => totalDeducted=4500, netCashHanded=5500.
 */
export function calculateTopUpDisbursement(
  requestedAmount: number,
  upfrontDeduction: number,
  settledOldBalance: number
): TopUpCalculation {
  const disbursedAmount = Math.max(0, roundMoney(requestedAmount - upfrontDeduction));
  const settled = Math.max(0, roundMoney(settledOldBalance));
  const totalDeductedFromRequested = roundMoney(upfrontDeduction + settled);
  const netCashHanded = roundMoney(disbursedAmount - settled);

  return {
    disbursedAmount,
    settledOldBalance: settled,
    totalDeductedFromRequested,
    netCashHanded,
    exceedsDisbursed: settled > disbursedAmount,
  };
}

/**
 * First scheduled collection date strictly after startDate on the target collectionDay.
 * If startDate is Sunday and collectionDay is Sunday, first collection is 7 days later.
 */
export function getFirstDueDate(startDate: string, collectionDay: WeekdayIndex): string {
  const startDow = getWeekdayFromIso(startDate);
  let delta = (collectionDay - startDow + 7) % 7;
  if (delta === 0) {
    delta = 7;
  }
  return addDaysIso(startDate, delta);
}

/**
 * Compute the start and end ISO dates of the current 7-day collection cycle ending on or after today.
 * Specifically, finds the most recent occurrence of `collectionDay` on or before `today` as the
 * active collection visit window [anchorDate - 3 days, anchorDate + 3 days] OR week bucket starting
 * from the most recent `collectionDay` through the next 6 days.
 *
 * Using [mostRecentCollectionDay, mostRecentCollectionDay + 6 days] ensures that if a financier
 * visits on Sunday (or collects a day late on Monday), it counts toward that week's visit!
 */
export function getCurrentWeekWindow(
  collectionDay: WeekdayIndex,
  todayIso: string = toIsoDate()
): { weekStartIso: string; weekEndIso: string } {
  const todayDow = getWeekdayFromIso(todayIso);
  const daysSinceCollectionDay = (todayDow - collectionDay + 7) % 7;
  const weekStartIso = addDaysIso(todayIso, -daysSinceCollectionDay);
  const weekEndIso = addDaysIso(weekStartIso, 6);
  return { weekStartIso, weekEndIso };
}

/**
 * Compute full progress, remaining balance, missed visits, and overdue state for a loan.
 * Note: totalPayable stays fixed regardless of missed weeks.
 */
export function computeLoanProgress(
  loan: Loan,
  transactions: LoanTransaction[],
  todayIso: string = toIsoDate()
): LoanProgress {
  const remainingBalance = Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));
  const progressPercent =
    loan.totalPayable > 0
      ? Math.min(100, Math.round((loan.totalPaid / loan.totalPayable) * 100))
      : 100;
  const expectedProfitOverGiven = roundMoney(loan.totalPayable - loan.disbursedAmount);
  const firstDueDate = getFirstDueDate(loan.startDate, loan.collectionDay);

  let weeksElapsed = 0;
  if (todayIso >= firstDueDate) {
    const daysSinceFirstDue = diffDaysIso(firstDueDate, todayIso);
    weeksElapsed = Math.floor(daysSinceFirstDue / 7) + 1;
  }

  const expectedDueByToday =
    loan.status === 'ACTIVE'
      ? Math.min(loan.totalPayable, roundMoney(weeksElapsed * loan.weeklyInstallment))
      : loan.totalPayable;

  const overdueAmount =
    loan.status === 'ACTIVE'
      ? Math.max(0, roundMoney(expectedDueByToday - loan.totalPaid))
      : 0;

  const weeksBehind =
    overdueAmount > 0 && loan.weeklyInstallment > 0
      ? Math.ceil(overdueAmount / loan.weeklyInstallment)
      : 0;

  const isExtendedPastTarget =
    loan.status === 'ACTIVE' && weeksElapsed > loan.targetWeeks && remainingBalance > 0;

  const paidCount = transactions.filter((t) => t.type === 'PAYMENT').length;
  const missedCount = transactions.filter((t) => t.type === 'MISSED').length;

  const { weekStartIso, weekEndIso } = getCurrentWeekWindow(loan.collectionDay, todayIso);
  const thisWeekTxs = transactions.filter(
    (t) => t.txDate >= weekStartIso && t.txDate <= weekEndIso
  );
  const thisWeekPaidAmount = roundMoney(
    thisWeekTxs
      .filter((t) => t.type === 'PAYMENT')
      .reduce((sum, t) => sum + t.amount, 0)
  );

  let thisWeekStatus: LoanProgress['thisWeekStatus'] = 'PENDING';
  if (loan.status !== 'ACTIVE' || remainingBalance <= 0) {
    thisWeekStatus = 'COMPLETED';
  } else if (thisWeekPaidAmount > 0) {
    thisWeekStatus = 'PAID';
  }

  return {
    remainingBalance,
    progressPercent,
    expectedProfitOverGiven,
    firstDueDate,
    weeksElapsed,
    expectedDueByToday,
    overdueAmount,
    weeksBehind,
    isExtendedPastTarget,
    paidCount,
    missedCount,
    visitedThisWeek: thisWeekPaidAmount > 0,
    thisWeekStatus,
    thisWeekPaidAmount,
  };
}

/**
 * Unified remaining balance / principal helper for both WEEKLY and MONTHLY_INTEREST loans.
 */
export function getLoanOutstandingAmount(loan: Loan): number {
  if (loan.status !== 'ACTIVE') return 0;
  if (loan.loanType === 'MONTHLY_INTEREST') {
    return Math.max(0, roundMoney(loan.principalRemaining));
  }
  return Math.max(0, roundMoney(loan.totalPayable - loan.totalPaid));
}

/**
 * Build an ISO date for (year, monthIndex 0..11, desiredDay), clamping to the last day of that month.
 */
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

/**
 * First due date for a MONTHLY_INTEREST loan.
 * If dueDay is at least 15 days after startDate in the same month, uses that month;
 * otherwise schedules for the next calendar month on monthlyDueDay.
 */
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

/**
 * Compute progress, current cycle status, and principal/interest totals for a MONTHLY_INTEREST loan.
 */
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

export interface WeekdayLoanSummaryRow {
  day: WeekdayIndex;
  loanCount: number;
  requestedTotal: number;
  interestTotal: number;
  receivableTotal: number;
  paidTotal: number;
  disbursedTotal: number;
  upfrontCutTotal: number;
  remainingTotal: number;
}

export interface WeekdayLoanSummary {
  rows: WeekdayLoanSummaryRow[];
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
 * Summarize all currently ACTIVE weekly loans grouped across all 7 weekdays (0..6).
 * Monthly interest and non-active (completed/settled) loans are excluded.
 */
export function computeWeeklySummaryByDay(loans: Loan[]): WeekdayLoanSummary {
  const byDay = new Map<WeekdayIndex, WeekdayLoanSummaryRow>();
  for (const day of WEEKDAY_INDICES) {
    byDay.set(day, {
      day,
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
    const row = byDay.get(loan.collectionDay);
    if (!row) continue;

    const interest = Math.max(0, roundMoney(loan.totalPayable - loan.requestedAmount));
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
    rows: WEEKDAY_INDICES.map((day) => byDay.get(day)!),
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

export interface WeeklyTermCollectionSplit {
  inTermTransactions: LoanTransaction[];
  postTermTransactions: LoanTransaction[];
  otherTransactions: LoanTransaction[];
  inTermTotal: number;
  postTermTotal: number;
}

/**
 * Resolve the 1-based collection week number of a weekly loan transaction,
 * preferring the stored weekNumber and falling back to txDate vs firstDueDate.
 */
export function getWeeklyTransactionWeekNumber(
  loan: Loan,
  tx: LoanTransaction
): number {
  if (tx.weekNumber != null && tx.weekNumber > 0) {
    return tx.weekNumber;
  }
  const firstDue = getFirstDueDate(loan.startDate, loan.collectionDay);
  if (tx.txDate < firstDue) {
    return 1;
  }
  return Math.floor(diffDaysIso(firstDue, tx.txDate) / 7) + 1;
}

/**
 * Split weekly loan collections (PAYMENT and SETTLED_BY_RENEWAL) into
 * In-Term (<= loan.targetWeeks) and Post-Term (> loan.targetWeeks).
 */
export function splitWeeklyCollectionsByTerm(
  loan: Loan,
  transactions: LoanTransaction[]
): WeeklyTermCollectionSplit {
  const cutoffWeeks = Math.max(1, Math.round(loan.targetWeeks || 10));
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
    const weekNum = getWeeklyTransactionWeekNumber(loan, tx);
    if (weekNum <= cutoffWeeks) {
      inTermTransactions.push(tx);
      inTermTotal = roundMoney(inTermTotal + tx.amount);
    } else {
      postTermTransactions.push(tx);
      postTermTotal = roundMoney(postTermTotal + tx.amount);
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
