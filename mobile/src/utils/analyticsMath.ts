import { AppLanguage, Loan, LoanTransaction } from '../types/domain';
import {
  addDaysIso,
  getWeekdayFromIso,
  isoToDmy,
  parseIsoDate,
  roundMoney,
  toIsoDate,
} from './format';
import { getFirstDueDate } from './loanMath';

export type AnalyticsGranularity = 'DAILY' | 'MONTH' | 'QUARTER' | 'YEAR' | 'ALL';

export interface DailyAnalytics {
  dateIso: string;
  loansIssuedCount: number;
  totalGiven: number;
  totalCashHanded: number;
  totalCollected: number;
  paidBorrowerCount: number;
  pendingBorrowerCount: number;
  skippedBorrowerCount: number;
  scheduledBorrowerCount: number;
  weeklyCollected: number;
  monthlyInterestCollected: number;
  monthlyPrincipalCollected: number;
}

export interface PeriodWindow {
  key: string;
  label: string;
  startIso: string;
  endIso: string;
}

export interface PeriodAnalytics {
  window: PeriodWindow;
  loansIssuedCount: number;
  weeklyLoansIssuedCount: number;
  monthlyLoansIssuedCount: number;
  totalGiven: number;
  totalCashHanded: number;
  weeklyGiven: number;
  monthlyGiven: number;
  totalReturned: number;
  weeklyReturned: number;
  monthlyInterestReturned: number;
  monthlyPrincipalReturned: number;
  totalProfit: number;
  weeklyProfit: number;
  monthlyProfit: number;
  netCashFlow: number;
}

export function getPeriodWindow(
  granularity: AnalyticsGranularity,
  anchorIso: string = toIsoDate(),
  offset = 0,
  language: AppLanguage = 'en'
): PeriodWindow {
  if (granularity === 'ALL') {
    return {
      key: 'ALL',
      label: language === 'ta' ? 'அனைத்து காலம்' : 'All Time',
      startIso: '0000-01-01',
      endIso: '9999-12-31',
    };
  }

  if (granularity === 'DAILY') {
    const targetIso = addDaysIso(anchorIso, offset);
    return {
      key: targetIso,
      label: isoToDmy(targetIso, '/'),
      startIso: targetIso,
      endIso: targetIso,
    };
  }

  const [yStr, mStr] = anchorIso.split('-');
  const baseYear = Number(yStr) || new Date().getFullYear();
  const baseMonth = (Number(mStr) || 1) - 1; // 0..11

  if (granularity === 'MONTH') {
    const totalMonths = baseYear * 12 + baseMonth + offset;
    const year = Math.floor(totalMonths / 12);
    const monthIdx = ((totalMonths % 12) + 12) % 12;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const mm = String(monthIdx + 1).padStart(2, '0');
    const yy = String(year).slice(-2);

    return {
      key: `${year}-${mm}`,
      label: `${mm}/${yy}`,
      startIso: `${year}-${mm}-01`,
      endIso: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  if (granularity === 'QUARTER') {
    const baseQ = Math.floor(baseMonth / 3); // 0..3
    const totalQ = baseYear * 4 + baseQ + offset;
    const year = Math.floor(totalQ / 4);
    const qIdx = ((totalQ % 4) + 4) % 4; // 0..3
    const startMonthIdx = qIdx * 3;
    const endMonthIdx = startMonthIdx + 2;
    const lastDay = new Date(year, endMonthIdx + 1, 0).getDate();
    const yy = String(year).slice(-2);
    const startMm = String(startMonthIdx + 1).padStart(2, '0');
    const endMm = String(endMonthIdx + 1).padStart(2, '0');

    return {
      key: `${year}-Q${qIdx + 1}`,
      label: `Q${qIdx + 1} ${yy} (${startMm}–${endMm})`,
      startIso: `${year}-${startMm}-01`,
      endIso: `${year}-${endMm}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  const year = baseYear + offset;
  const yy = String(year).slice(-2);
  return {
    key: `${year}`,
    label: yy,
    startIso: `${year}-01-01`,
    endIso: `${year}-12-31`,
  };
}

/**
 * Compute Given, Returned, Pro-Rata Weekly Profit, and Monthly Interest Profit
 * for a specific PeriodWindow.
 */
export function computePeriodAnalytics(
  loans: Loan[],
  transactions: LoanTransaction[],
  window: PeriodWindow
): PeriodAnalytics {
  const loanMap = new Map(loans.map((l) => [l.id, l]));

  let loansIssuedCount = 0;
  let weeklyLoansIssuedCount = 0;
  let monthlyLoansIssuedCount = 0;
  let weeklyGiven = 0;
  let monthlyGiven = 0;
  let totalCashHanded = 0;
  let monthlyUpfrontProfit = 0;

  for (const loan of loans) {
    if (loan.startDate >= window.startIso && loan.startDate <= window.endIso) {
      loansIssuedCount += 1;
      totalCashHanded = roundMoney(totalCashHanded + loan.netCashHanded);
      if (loan.loanType === 'MONTHLY_INTEREST') {
        monthlyLoansIssuedCount += 1;
        monthlyGiven = roundMoney(monthlyGiven + loan.disbursedAmount);
        monthlyUpfrontProfit = roundMoney(monthlyUpfrontProfit + loan.upfrontDeduction);
      } else {
        weeklyLoansIssuedCount += 1;
        weeklyGiven = roundMoney(weeklyGiven + loan.disbursedAmount);
      }
    }
  }

  let weeklyReturned = 0;
  let monthlyInterestReturned = 0;
  let monthlyPrincipalReturned = 0;
  let weeklyProfit = 0;

  for (const tx of transactions) {
    if (tx.txDate < window.startIso || tx.txDate > window.endIso) continue;
    if (tx.type === 'MISSED' || tx.type === 'SETTLED_BY_RENEWAL') continue;

    if (tx.type === 'PAYMENT') {
      weeklyReturned = roundMoney(weeklyReturned + tx.amount);
      const loan = loanMap.get(tx.loanId);
      if (loan && loan.totalPayable > 0) {
        const expectedProfit = Math.max(0, loan.totalPayable - loan.disbursedAmount);
        const ratio = expectedProfit / loan.totalPayable;
        weeklyProfit = roundMoney(weeklyProfit + tx.amount * ratio);
      }
    } else if (tx.type === 'INTEREST_PAYMENT') {
      monthlyInterestReturned = roundMoney(monthlyInterestReturned + tx.amount);
    } else if (tx.type === 'PRINCIPAL_RETURN') {
      monthlyPrincipalReturned = roundMoney(monthlyPrincipalReturned + tx.amount);
    }
  }

  const totalGiven = roundMoney(weeklyGiven + monthlyGiven);
  const totalReturned = roundMoney(
    weeklyReturned + monthlyInterestReturned + monthlyPrincipalReturned
  );
  const monthlyProfit = roundMoney(monthlyInterestReturned + monthlyUpfrontProfit);
  const totalProfit = roundMoney(weeklyProfit + monthlyProfit);
  const netCashFlow = roundMoney(totalReturned - totalGiven);

  return {
    window,
    loansIssuedCount,
    weeklyLoansIssuedCount,
    monthlyLoansIssuedCount,
    totalGiven,
    totalCashHanded,
    weeklyGiven,
    monthlyGiven,
    totalReturned,
    weeklyReturned,
    monthlyInterestReturned,
    monthlyPrincipalReturned,
    totalProfit,
    weeklyProfit,
    monthlyProfit,
    netCashFlow,
  };
}

/**
 * Build chronological trend buckets ending at `selectedOffset` (oldest -> newest).
 */
export function buildAnalyticsTrend(
  loans: Loan[],
  transactions: LoanTransaction[],
  granularity: Exclude<AnalyticsGranularity, 'ALL' | 'DAILY'>,
  anchorIso: string = toIsoDate(),
  selectedOffset = 0,
  count = 6,
  language: AppLanguage = 'en'
): PeriodAnalytics[] {
  const results: PeriodAnalytics[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const win = getPeriodWindow(granularity, anchorIso, selectedOffset - i, language);
    results.push(computePeriodAnalytics(loans, transactions, win));
  }
  return results;
}

/**
 * Compute daily metrics for an exact calendar date (`YYYY-MM-DD`):
 * total given, total collected, borrowers who paid, borrowers pending, and borrowers who skipped.
 */
export function computeDailyAnalytics(
  loans: Loan[],
  transactions: LoanTransaction[],
  targetDateIso: string
): DailyAnalytics {
  const targetDow = getWeekdayFromIso(targetDateIso);
  const targetDom = parseIsoDate(targetDateIso).getDate();
  const loanMap = new Map(loans.map((l) => [l.id, l]));

  let loansIssuedCount = 0;
  let totalGiven = 0;
  let totalCashHanded = 0;

  const scheduledBorrowerIds = new Set<string>();

  for (const loan of loans) {
    if (loan.startDate === targetDateIso) {
      loansIssuedCount += 1;
      totalGiven = roundMoney(totalGiven + loan.disbursedAmount);
      totalCashHanded = roundMoney(totalCashHanded + loan.netCashHanded);
    }

    if (loan.status !== 'ACTIVE') continue;

    if (loan.loanType === 'MONTHLY_INTEREST') {
      if (loan.startDate < targetDateIso && loan.monthlyDueDay === targetDom) {
        scheduledBorrowerIds.add(loan.borrowerId);
      }
    } else if (loan.collectionDay === targetDow) {
      const firstDue = getFirstDueDate(loan.startDate, loan.collectionDay);
      if (firstDue <= targetDateIso) {
        scheduledBorrowerIds.add(loan.borrowerId);
      }
    }
  }

  let totalCollected = 0;
  let weeklyCollected = 0;
  let monthlyInterestCollected = 0;
  let monthlyPrincipalCollected = 0;

  const paidBorrowerIds = new Set<string>();
  const missedBorrowerIds = new Set<string>();

  for (const tx of transactions) {
    if (tx.txDate !== targetDateIso) continue;
    if (tx.type === 'SETTLED_BY_RENEWAL') continue;

    if (tx.type === 'MISSED') {
      missedBorrowerIds.add(tx.borrowerId);
      continue;
    }

    paidBorrowerIds.add(tx.borrowerId);
    totalCollected = roundMoney(totalCollected + tx.amount);

    const loan = loanMap.get(tx.loanId);
    if (loan?.loanType === 'MONTHLY_INTEREST' || tx.type !== 'PAYMENT') {
      if (tx.type === 'INTEREST_PAYMENT') {
        monthlyInterestCollected = roundMoney(monthlyInterestCollected + tx.amount);
      } else if (tx.type === 'PRINCIPAL_RETURN') {
        monthlyPrincipalCollected = roundMoney(monthlyPrincipalCollected + tx.amount);
      }
    } else {
      weeklyCollected = roundMoney(weeklyCollected + tx.amount);
    }
  }

  let skippedBorrowerCount = 0;
  for (const borrowerId of missedBorrowerIds) {
    if (!paidBorrowerIds.has(borrowerId)) {
      skippedBorrowerCount += 1;
    }
  }

  let pendingBorrowerCount = 0;
  for (const borrowerId of scheduledBorrowerIds) {
    if (!paidBorrowerIds.has(borrowerId) && !missedBorrowerIds.has(borrowerId)) {
      pendingBorrowerCount += 1;
    }
  }

  return {
    dateIso: targetDateIso,
    loansIssuedCount,
    totalGiven,
    totalCashHanded,
    totalCollected,
    paidBorrowerCount: paidBorrowerIds.size,
    pendingBorrowerCount,
    skippedBorrowerCount,
    scheduledBorrowerCount: scheduledBorrowerIds.size,
    weeklyCollected,
    monthlyInterestCollected,
    monthlyPrincipalCollected,
  };
}
