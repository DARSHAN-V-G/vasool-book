import {
  AppLanguage,
  AppSettings,
  Borrower,
  Loan,
  LoanTransaction,
} from '../types/domain';
import {
  addDaysIso,
  getWeekdayFromIso,
  isoToDmy,
  parseIsoDate,
  roundMoney,
  toIsoDate,
} from './format';
import {
  getEffectiveExcludedDays,
  getFirstDueDate,
  isScheduledCollectionDay,
} from './loanMath';

export type AnalyticsGranularity = 'DAILY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL';

export interface DailyAnalytics {
  dateIso: string;
  loansIssuedCount: number;
  totalGiven: number;
  issuedProfit: number;
  totalReceivable: number;
  totalUpfrontCut: number;
  totalDisbursed: number;
  totalCashHanded: number;
  totalCollected: number;
  paidBorrowerCount: number;
  pendingBorrowerCount: number;
  scheduledBorrowerCount: number;
  dailyCollected: number;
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
  dailyLoansIssuedCount: number;
  monthlyLoansIssuedCount: number;
  totalGiven: number;
  issuedProfit: number;
  totalReceivable: number;
  totalUpfrontCut: number;
  totalDisbursed: number;
  totalCashHanded: number;
  dailyGiven: number;
  monthlyGiven: number;
  totalReturned: number;
  dailyReturned: number;
  monthlyInterestReturned: number;
  monthlyPrincipalReturned: number;
  totalProfit: number;
  dailyProfit: number;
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
  const baseMonth = (Number(mStr) || 1) - 1;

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

  if (granularity === 'WEEK') {
    const shifted = addDaysIso(anchorIso, offset * 7);
    const dow = getWeekdayFromIso(shifted);
    const startIso = addDaysIso(shifted, -dow);
    const endIso = addDaysIso(startIso, 6);
    return {
      key: startIso,
      label: `${isoToDmy(startIso, '/')} – ${isoToDmy(endIso, '/')}`,
      startIso,
      endIso,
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

export function computePeriodAnalytics(
  loans: Loan[],
  transactions: LoanTransaction[],
  window: PeriodWindow
): PeriodAnalytics {
  const loanMap = new Map(loans.map((l) => [l.id, l]));

  let loansIssuedCount = 0;
  let dailyLoansIssuedCount = 0;
  let monthlyLoansIssuedCount = 0;
  let dailyGiven = 0;
  let monthlyGiven = 0;
  let issuedProfit = 0;
  let totalReceivable = 0;
  let totalUpfrontCut = 0;
  let totalDisbursed = 0;
  let totalCashHanded = 0;
  let monthlyUpfrontProfit = 0;

  for (const loan of loans) {
    if (loan.startDate >= window.startIso && loan.startDate <= window.endIso) {
      loansIssuedCount += 1;
      const loanInterest = Math.max(
        0,
        roundMoney(loan.totalPayable - loan.disbursedAmount)
      );
      issuedProfit = roundMoney(issuedProfit + loanInterest);
      totalReceivable = roundMoney(totalReceivable + loan.totalPayable);
      totalUpfrontCut = roundMoney(totalUpfrontCut + loan.upfrontDeduction);
      totalDisbursed = roundMoney(totalDisbursed + loan.disbursedAmount);
      totalCashHanded = roundMoney(totalCashHanded + loan.netCashHanded);

      if (loan.loanType === 'MONTHLY_INTEREST') {
        monthlyLoansIssuedCount += 1;
        monthlyGiven = roundMoney(monthlyGiven + loan.requestedAmount);
        monthlyUpfrontProfit = roundMoney(monthlyUpfrontProfit + loan.upfrontDeduction);
      } else {
        dailyLoansIssuedCount += 1;
        dailyGiven = roundMoney(dailyGiven + loan.requestedAmount);
      }
    }
  }

  let dailyReturned = 0;
  let monthlyInterestReturned = 0;
  let monthlyPrincipalReturned = 0;
  let dailyProfit = 0;

  for (const tx of transactions) {
    if (tx.txDate < window.startIso || tx.txDate > window.endIso) continue;
    if (tx.type === 'MISSED' || tx.type === 'SETTLED_BY_RENEWAL') continue;

    if (tx.type === 'PAYMENT') {
      dailyReturned = roundMoney(dailyReturned + tx.amount);
      const loan = loanMap.get(tx.loanId);
      if (loan && loan.totalPayable > 0) {
        const expectedProfit = Math.max(0, loan.totalPayable - loan.disbursedAmount);
        const ratio = expectedProfit / loan.totalPayable;
        dailyProfit = roundMoney(dailyProfit + tx.amount * ratio);
      }
    } else if (tx.type === 'INTEREST_PAYMENT') {
      monthlyInterestReturned = roundMoney(monthlyInterestReturned + tx.amount);
    } else if (tx.type === 'PRINCIPAL_RETURN') {
      monthlyPrincipalReturned = roundMoney(monthlyPrincipalReturned + tx.amount);
    }
  }

  const totalGiven = roundMoney(dailyGiven + monthlyGiven);
  const totalReturned = roundMoney(
    dailyReturned + monthlyInterestReturned + monthlyPrincipalReturned
  );
  const monthlyProfit = roundMoney(monthlyInterestReturned + monthlyUpfrontProfit);
  const totalProfit = roundMoney(dailyProfit + monthlyProfit);
  const netCashFlow = roundMoney(totalReturned - totalDisbursed);

  return {
    window,
    loansIssuedCount,
    dailyLoansIssuedCount,
    monthlyLoansIssuedCount,
    totalGiven,
    issuedProfit,
    totalReceivable,
    totalUpfrontCut,
    totalDisbursed,
    totalCashHanded,
    dailyGiven,
    monthlyGiven,
    totalReturned,
    dailyReturned,
    monthlyInterestReturned,
    monthlyPrincipalReturned,
    totalProfit,
    dailyProfit,
    monthlyProfit,
    netCashFlow,
  };
}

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

export function computeDailyAnalytics(
  loans: Loan[],
  transactions: LoanTransaction[],
  targetDateIso: string,
  borrowers: Borrower[] = [],
  settings: Pick<AppSettings, 'defaultExcludedDays'> = { defaultExcludedDays: [] }
): DailyAnalytics {
  const targetDom = parseIsoDate(targetDateIso).getDate();
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const borrowerMap = new Map(borrowers.map((b) => [b.id, b]));

  let loansIssuedCount = 0;
  let totalGiven = 0;
  let issuedProfit = 0;
  let totalReceivable = 0;
  let totalUpfrontCut = 0;
  let totalDisbursed = 0;
  let totalCashHanded = 0;
  const scheduledBorrowerIds = new Set<string>();

  for (const loan of loans) {
    if (loan.startDate === targetDateIso) {
      loansIssuedCount += 1;
      const loanInterest = Math.max(
        0,
        roundMoney(loan.totalPayable - loan.disbursedAmount)
      );
      totalGiven = roundMoney(totalGiven + loan.requestedAmount);
      issuedProfit = roundMoney(issuedProfit + loanInterest);
      totalReceivable = roundMoney(totalReceivable + loan.totalPayable);
      totalUpfrontCut = roundMoney(totalUpfrontCut + loan.upfrontDeduction);
      totalDisbursed = roundMoney(totalDisbursed + loan.disbursedAmount);
      totalCashHanded = roundMoney(totalCashHanded + loan.netCashHanded);
    }

    if (loan.status !== 'ACTIVE') continue;

    if (loan.loanType === 'MONTHLY_INTEREST') {
      if (loan.startDate < targetDateIso && loan.monthlyDueDay === targetDom) {
        scheduledBorrowerIds.add(loan.borrowerId);
      }
    } else {
      const excluded = getEffectiveExcludedDays(
        borrowerMap.get(loan.borrowerId),
        settings
      );
      if (isScheduledCollectionDay(targetDateIso, excluded)) {
        const firstDue = getFirstDueDate(loan.startDate, excluded);
        if (firstDue <= targetDateIso) {
          scheduledBorrowerIds.add(loan.borrowerId);
        }
      }
    }
  }

  let totalCollected = 0;
  let dailyCollected = 0;
  let monthlyInterestCollected = 0;
  let monthlyPrincipalCollected = 0;

  const paidBorrowerIds = new Set<string>();

  for (const tx of transactions) {
    if (tx.txDate !== targetDateIso) continue;
    if (tx.type === 'SETTLED_BY_RENEWAL' || tx.type === 'MISSED') continue;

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
      dailyCollected = roundMoney(dailyCollected + tx.amount);
    }
  }

  let pendingBorrowerCount = 0;
  for (const borrowerId of scheduledBorrowerIds) {
    if (!paidBorrowerIds.has(borrowerId)) {
      pendingBorrowerCount += 1;
    }
  }

  return {
    dateIso: targetDateIso,
    loansIssuedCount,
    totalGiven,
    issuedProfit,
    totalReceivable,
    totalUpfrontCut,
    totalDisbursed,
    totalCashHanded,
    totalCollected,
    paidBorrowerCount: paidBorrowerIds.size,
    pendingBorrowerCount,
    scheduledBorrowerCount: scheduledBorrowerIds.size,
    dailyCollected,
    monthlyInterestCollected,
    monthlyPrincipalCollected,
  };
}

export interface PeriodSummaryCardData {
  window: PeriodWindow;
  principal: number;
  profit: number;
  totalReceivable: number;
  upfrontCut: number;
  cashGiven: number;
  collection: number;
}

export function computeTodaySummaryCard(
  loans: Loan[],
  transactions: LoanTransaction[],
  anchorIso: string = toIsoDate(),
  language: AppLanguage = 'en'
): PeriodSummaryCardData {
  const window = getPeriodWindow('DAILY', anchorIso, 0, language);
  const stats = computePeriodAnalytics(loans, transactions, window);
  return {
    window: stats.window,
    principal: stats.totalGiven,
    profit: stats.issuedProfit,
    totalReceivable: stats.totalReceivable,
    upfrontCut: stats.totalUpfrontCut,
    cashGiven: stats.totalDisbursed,
    collection: stats.totalReturned,
  };
}

export function computeCurrentWeekSummary(
  loans: Loan[],
  transactions: LoanTransaction[],
  anchorIso: string = toIsoDate(),
  language: AppLanguage = 'en'
): PeriodSummaryCardData {
  const window = getPeriodWindow('WEEK', anchorIso, 0, language);
  const stats = computePeriodAnalytics(loans, transactions, window);
  return {
    window: stats.window,
    principal: stats.totalGiven,
    profit: stats.issuedProfit,
    totalReceivable: stats.totalReceivable,
    upfrontCut: stats.totalUpfrontCut,
    cashGiven: stats.totalDisbursed,
    collection: stats.totalReturned,
  };
}

export interface DayActivity {
  givenLoans: Loan[];
  collectedTransactions: LoanTransaction[];
}

export function getDayActivity(
  loans: Loan[],
  transactions: LoanTransaction[],
  dateIso: string
): DayActivity {
  const givenLoans = loans
    .filter((l) => l.startDate === dateIso)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const collectedTransactions = transactions
    .filter(
      (tx) =>
        tx.txDate === dateIso &&
        (tx.type === 'PAYMENT' ||
          tx.type === 'INTEREST_PAYMENT' ||
          tx.type === 'PRINCIPAL_RETURN')
    )
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  return { givenLoans, collectedTransactions };
}
