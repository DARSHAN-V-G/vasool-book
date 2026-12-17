import assert from 'node:assert/strict';
import test from 'node:test';
import { en } from '../../i18n/en';
import { ta } from '../../i18n/ta';
import {
  buildAnalyticsTrend,
  computeCurrentWeekSummary,
  computeDailyAnalytics,
  computePeriodAnalytics,
  getDayActivity,
  getPeriodWindow,
} from '../analyticsMath';
import {
  dmyToIso,
  formatBorrowerDisplayName,
  formatDisplayDate,
  formatDisplayTime,
  getMostRecentWeekdayIso,
  getWeekdayFromIso,
  isoToDmy,
  isValidTimeString,
  parsePhoneNumbers,
  serializePhoneNumbers,
  time12To24,
  time24To12Parts,
} from '../format';
import {
  calculateLoanFromPreset,
  calculateTopUpDisbursement,
  computeLoanProgress,
  computeMonthlyLoanProgress,
  computeWeeklySummaryByDay,
  getDayLoanDefaults,
  getFirstDueDate,
  getFirstMonthlyDueDate,
  parseDayDefaultsJson,
  splitWeeklyCollectionsByTerm,
} from '../loanMath';
import { buildBackupReportHtml } from '../pdfReportBuilder';
import {
  buildChangesSummary,
  buildLoanEditChanges,
  buildTransactionEditChanges,
  computeTrashExpiryIso,
  getTrashDaysRemaining,
} from '../auditLogMath';
import {
  computeNextPdfReminderDates,
  computePdfReminderContent,
} from '../pdfReminderMath';
import {
  computeTodaySequenceRouteOrder,
  sortRouteItems,
} from '../routeOrder';

function makeWeeklyLoan(overrides: Record<string, unknown> = {}) {
  return {
    id: 'l_base',
    borrowerId: 'b1',
    loanType: 'WEEKLY' as const,
    requestedAmount: 10000,
    upfrontDeduction: 500,
    disbursedAmount: 9500,
    settledOldBalance: 0,
    netCashHanded: 9500,
    weeklyInstallment: 1250,
    targetWeeks: 10,
    totalPayable: 12500,
    totalPaid: 0,
    interestRatePercent: 0,
    monthlyInterestAmount: 0,
    monthlyDueDay: 1,
    recalcInterestOnPrincipal: true,
    principalRemaining: 0,
    interestPaidTotal: 0,
    principalReturnedTotal: 0,
    status: 'ACTIVE' as const,
    settledByLoanId: null,
    startDate: '2026-09-06',
    collectionDay: 0 as const,
    notes: '',
    createdAt: '2026-09-06T10:00:00Z',
    updatedAt: '2026-09-06T10:00:00Z',
    ...overrides,
  };
}

test('default 10000 loan calculates 9500 given, 1250 weekly x 10 = 12500 (3000 profit)', () => {
  const calc = calculateLoanFromPreset({
    requestedAmount: 10000,
    upfrontCutPercent: 5,
    weeklyRatePercent: 12.5,
    targetWeeks: 10,
  });
  assert.equal(calc.upfrontDeduction, 500);
  assert.equal(calc.disbursedAmount, 9500);
  assert.equal(calc.weeklyInstallment, 1250);
  assert.equal(calc.totalPayable, 12500);
  assert.equal(calc.interestEarned, 3000);
});

test('top-up net-off subtracts 4000 pending balance from 9500 disbursed => 5500 handed over', () => {
  const topUp = calculateTopUpDisbursement(10000, 500, 4000);
  assert.equal(topUp.disbursedAmount, 9500);
  assert.equal(topUp.totalDeductedFromRequested, 4500);
  assert.equal(topUp.netCashHanded, 5500);
  assert.equal(topUp.exceedsDisbursed, false);
});

test('first due date falls on next collection day strictly after startDate', () => {
  assert.equal(getFirstDueDate('2026-12-06', 0), '2026-12-13');
  assert.equal(getFirstDueDate('2026-12-01', 0), '2026-12-06');
});

test('pay-as-you-wish: 1000 in week 10 and 250 in week 11 closes 12500 loan cleanly', () => {
  const baseLoan = makeWeeklyLoan({
    id: 'l2',
    totalPaid: 12250,
    updatedAt: '2026-11-15T10:00:00Z',
  });

  const beforeFinal = computeLoanProgress(baseLoan, [], '2026-11-22');
  assert.equal(beforeFinal.remainingBalance, 250);
  assert.equal(beforeFinal.weeksElapsed, 11);
  assert.equal(beforeFinal.isExtendedPastTarget, true);

  const closedLoan = { ...baseLoan, totalPaid: 12500, status: 'COMPLETED' as const };
  const afterFinal = computeLoanProgress(closedLoan, [], '2026-11-22');
  assert.equal(afterFinal.remainingBalance, 0);
  assert.equal(afterFinal.progressPercent, 100);
  assert.equal(afterFinal.thisWeekStatus, 'COMPLETED');
  assert.equal(afterFinal.overdueAmount, 0);
});

test('missed weeks keep totalPayable fixed and track overdue & extended weeks accurately', () => {
  const loan = makeWeeklyLoan({
    id: 'l1',
    totalPaid: 2500,
  });

  const txs = [
    {
      id: 't1',
      loanId: 'l1',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-09-13',
      txTime: '10:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-09-13T10:00:00Z',
    },
    {
      id: 't2',
      loanId: 'l1',
      borrowerId: 'b1',
      type: 'MISSED' as const,
      amount: 0,
      txDate: '2026-09-20',
      txTime: '10:30',
      weekNumber: 2,
      note: 'பணம் இல்லை',
      relatedLoanId: null,
      createdAt: '2026-09-20T10:00:00Z',
    },
    {
      id: 't3',
      loanId: 'l1',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-09-27',
      txTime: '11:15',
      weekNumber: 3,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-09-27T10:00:00Z',
    },
  ];

  const progress = computeLoanProgress(loan, txs, '2026-11-29');
  assert.equal(progress.remainingBalance, 10000);
  assert.equal(progress.weeksElapsed, 12);
  assert.equal(progress.isExtendedPastTarget, true);
  assert.equal(progress.expectedDueByToday, 12500);
  assert.equal(progress.overdueAmount, 10000);
  assert.equal(progress.paidCount, 2);
  assert.equal(progress.missedCount, 1);
  assert.equal(progress.thisWeekStatus, 'PENDING');
});

test('Tamil and English i18n dictionaries have identical keys and 7 weekdays', () => {
  function checkKeys(objA: Record<string, unknown>, objB: Record<string, unknown>, prefix = '') {
    assert.deepEqual(Object.keys(objA).sort(), Object.keys(objB).sort(), `Mismatch at ${prefix}`);
    for (const key of Object.keys(objA)) {
      const aVal = objA[key];
      const bVal = objB[key];
      if (Array.isArray(aVal)) {
        assert.ok(Array.isArray(bVal) && aVal.length === bVal.length, `Array mismatch at ${prefix}.${key}`);
      } else if (aVal && typeof aVal === 'object') {
        checkKeys(
          aVal as Record<string, unknown>,
          bVal as Record<string, unknown>,
          `${prefix}.${key}`
        );
      } else {
        assert.equal(typeof bVal, typeof aVal, `Type mismatch at ${prefix}.${key}`);
      }
    }
  }
  checkKeys(en as unknown as Record<string, unknown>, ta as unknown as Record<string, unknown>);
  assert.equal(ta.weekdays.short.length, 7);
  assert.equal(ta.weekdays.full.length, 7);
});

test('Tuesday borrower paying on Thursday marks Tuesday week as PAID and formats time', () => {
  assert.equal(isValidTimeString('14:35'), true);
  assert.equal(isValidTimeString('25:00'), false);
  assert.equal(formatDisplayTime('14:35'), '2:35 PM');
  assert.equal(formatDisplayTime('00:05'), '12:05 AM');

  // 2026-12-01 is Tuesday (collectionDay = 2). Borrower pays on Thursday 2026-12-03.
  const tuesdayLoan = makeWeeklyLoan({
    id: 'l_tue',
    totalPaid: 1250,
    startDate: '2026-11-24',
    collectionDay: 2 as const,
    updatedAt: '2026-12-03T14:35:00Z',
  });

  const thursdayTx = [
    {
      id: 't_thu',
      loanId: 'l_tue',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-12-03',
      txTime: '14:35',
      weekNumber: 1,
      note: 'Paid on Thursday',
      relatedLoanId: null,
      createdAt: '2026-12-03T14:35:00Z',
    },
  ];

  const progress = computeLoanProgress(tuesdayLoan, thursdayTx, '2026-12-03');
  assert.equal(progress.thisWeekStatus, 'PAID');
  assert.equal(progress.thisWeekPaidAmount, 1250);
});

test('DD/MM/YY date helpers format numeric month and 2-digit year cleanly', () => {
  assert.equal(isoToDmy('2026-12-01'), '01/12/26');
  assert.equal(formatDisplayDate('2026-12-05', 'en'), '05/12/26');
  assert.equal(formatDisplayDate('2026-12-05', 'ta'), '05/12/26');
  assert.equal(dmyToIso('01/12/26'), '2026-12-01');
  assert.equal(dmyToIso('01-12-2026'), '2026-12-01');
  assert.equal(dmyToIso('1/12/2026'), '2026-12-01');
  assert.equal(dmyToIso('31-02-2026'), null);

  assert.deepEqual(time24To12Parts('21:44'), { time12: '09:44', period: 'PM' });
  assert.deepEqual(time24To12Parts('00:05'), { time12: '12:05', period: 'AM' });
  assert.deepEqual(time24To12Parts('12:30'), { time12: '12:30', period: 'PM' });

  assert.equal(time12To24('9:44', 'PM'), '21:44');
  assert.equal(time12To24('12:05', 'AM'), '00:05');
  assert.equal(time12To24('12:30', 'PM'), '12:30');
  assert.equal(time12To24('13:00', 'PM'), null);
});

test('monthly interest loan tracks interest payments, clamped due dates, and principal remaining', () => {
  // Started Jan 31 with dueDay 31 -> February clamps safely to Feb 28!
  assert.equal(getFirstMonthlyDueDate('2026-01-31', 31), '2026-02-28');
  // Started Dec 2 with dueDay 20 -> same month Dec 20 (>= 15 days away)
  assert.equal(getFirstMonthlyDueDate('2026-12-02', 20), '2026-12-20');

  const monthlyLoan = makeWeeklyLoan({
    id: 'l_month',
    loanType: 'MONTHLY_INTEREST' as const,
    requestedAmount: 100000,
    upfrontDeduction: 0,
    disbursedAmount: 100000,
    netCashHanded: 100000,
    weeklyInstallment: 3000,
    targetWeeks: 1,
    totalPayable: 100000,
    totalPaid: 3000,
    interestRatePercent: 3,
    monthlyInterestAmount: 3000,
    monthlyDueDay: 5,
    principalRemaining: 100000,
    interestPaidTotal: 3000,
    principalReturnedTotal: 0,
    startDate: '2026-10-05',
  });

  const txs = [
    {
      id: 'tm1',
      loanId: 'l_month',
      borrowerId: 'b1',
      type: 'INTEREST_PAYMENT' as const,
      amount: 3000,
      txDate: '2026-11-05',
      txTime: '11:00',
      weekNumber: 1,
      note: 'Nov interest',
      relatedLoanId: null,
      createdAt: '2026-11-05T11:00:00Z',
    },
  ];

  const progress = computeMonthlyLoanProgress(monthlyLoan, txs, '2026-12-06');
  assert.equal(progress.monthsElapsed, 2);
  assert.equal(progress.totalInterestDue, 6000);
  assert.equal(progress.pendingInterestTotal, 3000);
  assert.equal(progress.principalRemaining, 100000);
  assert.equal(progress.thisMonthStatus, 'PENDING');
  assert.equal(progress.nextDueDate, '2027-01-05');

  // 45-month scenario: ₹10,000 loan, ₹500/mo, ₹17,500 paid -> ₹22,500 due, ₹5,000 pending
  const longLoan = makeWeeklyLoan({
    id: 'l_long_month',
    loanType: 'MONTHLY_INTEREST' as const,
    requestedAmount: 10000,
    disbursedAmount: 10000,
    netCashHanded: 10000,
    totalPayable: 10000,
    interestRatePercent: 5,
    monthlyInterestAmount: 500,
    monthlyDueDay: 5,
    principalRemaining: 10000,
    interestPaidTotal: 17500,
    principalReturnedTotal: 0,
    startDate: '2023-03-05',
  });
  // From Apr 2023 (1) through Dec 2026 (45) = 45 elapsed monthly cycles
  const longProgress = computeMonthlyLoanProgress(longLoan, [], '2026-12-12');
  assert.equal(longProgress.monthsElapsed, 45);
  assert.equal(longProgress.totalInterestDue, 22500);
  assert.equal(longProgress.pendingInterestTotal, 5000);
});

test('analytics calculates Weekly, Monthly, and Yearly Given, Returned, and Profit accurately', () => {
  const weeklyLoan = makeWeeklyLoan({
    id: 'w1',
    startDate: '2026-10-01', // Q4 / Oct 2026
  });
  const monthlyLoan = makeWeeklyLoan({
    id: 'm1',
    loanType: 'MONTHLY_INTEREST' as const,
    requestedAmount: 100000,
    upfrontDeduction: 0,
    disbursedAmount: 100000,
    netCashHanded: 100000,
    totalPayable: 100000,
    interestRatePercent: 3,
    monthlyInterestAmount: 3000,
    principalRemaining: 60000,
    interestPaidTotal: 3000,
    principalReturnedTotal: 40000,
    startDate: '2026-10-02', // Q4 / Oct 2026
  });

  const txs = [
    {
      id: 'tw1',
      loanId: 'w1',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1250, // pro-rata profit = 1250 * (3000/12500) = 300
      txDate: '2026-10-15',
      txTime: '10:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-10-15T10:00:00Z',
    },
    {
      id: 'tm1',
      loanId: 'm1',
      borrowerId: 'b1',
      type: 'INTEREST_PAYMENT' as const,
      amount: 3000, // 100% profit
      txDate: '2026-11-02',
      txTime: '15:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-11-02T15:00:00Z',
    },
    {
      id: 'tm2',
      loanId: 'm1',
      borrowerId: 'b1',
      type: 'PRINCIPAL_RETURN' as const,
      amount: 40000, // principal return (not profit)
      txDate: '2026-11-02',
      txTime: '15:05',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-11-02T15:05:00Z',
    },
  ];

  // October 2026
  const octWin = getPeriodWindow('MONTH', '2026-10-15', 0, 'en');
  assert.equal(octWin.label, '10/26');
  const oct = computePeriodAnalytics([weeklyLoan, monthlyLoan], txs, octWin);
  assert.equal(oct.totalGiven, 110000);
  assert.equal(oct.issuedProfit, 2500);
  assert.equal(oct.totalReceivable, 112500);
  assert.equal(oct.totalUpfrontCut, 500);
  assert.equal(oct.totalReturned, 1250);
  assert.equal(oct.weeklyProfit, 300);
  assert.equal(oct.totalProfit, 300);

  // Weekly window containing Thu 2026-10-15 (Sun 11/10/26 – Sat 17/10/26)
  const wkWin = getPeriodWindow('WEEK', '2026-10-15', 0, 'en');
  assert.equal(wkWin.startIso, '2026-10-11');
  assert.equal(wkWin.endIso, '2026-10-17');
  assert.equal(wkWin.label, '11/10/26 – 17/10/26');
  const wk = computePeriodAnalytics([weeklyLoan, monthlyLoan], txs, wkWin);
  assert.equal(wk.totalGiven, 0);
  assert.equal(wk.totalReturned, 1250);
  assert.equal(wk.weeklyProfit, 300);
  assert.equal(wk.totalProfit, 300);

  // Full Year 2026
  const yrWin = getPeriodWindow('YEAR', '2026-12-01', 0, 'en');
  const yr = computePeriodAnalytics([weeklyLoan, monthlyLoan], txs, yrWin);
  assert.equal(yr.totalGiven, 110000);
  assert.equal(yr.totalReturned, 44250); // 1250 + 3000 + 40000
  assert.equal(yr.weeklyProfit, 300);
  assert.equal(yr.monthlyProfit, 3000);
  assert.equal(yr.totalProfit, 3300);

  // Daily label
  const dailyWin = getPeriodWindow('DAILY', '2026-12-05', 0, 'ta');
  assert.equal(dailyWin.label, '05/12/26');

  // Yearly trend
  const trend = buildAnalyticsTrend([weeklyLoan, monthlyLoan], txs, 'YEAR', '2026-12-01', 0, 2, 'en');
  assert.equal(trend.length, 2);
  assert.equal(trend[1].window.key, '2026');
  assert.equal(trend[1].window.label, '26');
  assert.equal(trend[1].totalProfit, 3300);
});

test('formatBorrowerDisplayName joins Name 1 and Name 2 cleanly', () => {
  assert.equal(formatBorrowerDisplayName({ name: 'Ravi', secondName: 'Lakshmi' }), 'Ravi & Lakshmi');
  assert.equal(formatBorrowerDisplayName({ name: 'ரவி', secondName: 'லட்சுமி' }), 'ரவி & லட்சுமி');
  assert.equal(formatBorrowerDisplayName({ name: 'Ravi', secondName: '' }), 'Ravi');
});

test('getMostRecentWeekdayIso snaps to assigned weekday on or before reference date', () => {
  // 2026-12-04 is Friday (5). Target Tuesday (2) -> 2026-12-01.
  assert.equal(getWeekdayFromIso('2026-12-04'), 5);
  assert.equal(getMostRecentWeekdayIso(2, '2026-12-04'), '2026-12-01');
  // Target Friday (5) on Friday -> same day 2026-12-04.
  assert.equal(getMostRecentWeekdayIso(5, '2026-12-04'), '2026-12-04');
  // Target Saturday (6) on Friday -> previous Saturday 2026-11-28.
  assert.equal(getMostRecentWeekdayIso(6, '2026-12-04'), '2026-11-28');
});

test('computeDailyAnalytics calculates given, collected, paid, and unpaid borrowers for a date', () => {
  // Target date: Tuesday 2026-12-01
  const duePaidLoan = makeWeeklyLoan({
    id: 'ld1',
    borrowerId: 'bd1',
    startDate: '2026-11-24',
    collectionDay: 2 as const,
  });
  const dueLegacyMissedLoan = makeWeeklyLoan({
    id: 'ld2',
    borrowerId: 'bd2',
    startDate: '2026-11-10',
    collectionDay: 2 as const,
  });
  const duePendingLoan = makeWeeklyLoan({
    id: 'ld3',
    borrowerId: 'bd3',
    startDate: '2026-11-17',
    collectionDay: 2 as const,
  });
  const issuedTodayLoan = makeWeeklyLoan({
    id: 'ld4',
    borrowerId: 'bd4',
    startDate: '2026-12-01', // First due 2026-12-08, so NOT pending on 2026-12-01
    collectionDay: 2 as const,
    disbursedAmount: 9500,
    netCashHanded: 9500,
  });

  const txs = [
    {
      id: 'txd1',
      loanId: 'ld1',
      borrowerId: 'bd1',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-12-01',
      txTime: '09:30',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
    {
      id: 'txd2',
      loanId: 'ld2',
      borrowerId: 'bd2',
      type: 'MISSED' as const,
      amount: 0,
      txDate: '2026-12-01',
      txTime: '11:00',
      weekNumber: 3,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
  ];

  const daily = computeDailyAnalytics(
    [duePaidLoan, dueLegacyMissedLoan, duePendingLoan, issuedTodayLoan],
    txs,
    '2026-12-01'
  );

  assert.equal(daily.loansIssuedCount, 1);
  assert.equal(daily.totalGiven, 10000);
  assert.equal(daily.issuedProfit, 2500);
  assert.equal(daily.totalReceivable, 12500);
  assert.equal(daily.totalUpfrontCut, 500);
  assert.equal(daily.totalCollected, 1250);
  assert.equal(daily.paidBorrowerCount, 1);
  // Scheduled borrowers without a payment (including any legacy MISSED row) count as payment not made
  assert.equal(daily.pendingBorrowerCount, 2);
});

test('parsePhoneNumbers and serializePhoneNumbers handle single, multiple, empty, and JSON formats', () => {
  assert.deepEqual(parsePhoneNumbers(''), []);
  assert.deepEqual(parsePhoneNumbers(null), []);
  assert.deepEqual(parsePhoneNumbers('9876543210'), ['9876543210']);
  assert.deepEqual(
    parsePhoneNumbers('9876543210, 9123456780; 9000011111\n9876543210'),
    ['9876543210', '9123456780', '9000011111']
  );
  assert.deepEqual(
    parsePhoneNumbers('["9876543210", " 9123456780 "]'),
    ['9876543210', '9123456780']
  );
  assert.equal(
    serializePhoneNumbers([' 9876543210 ', '', '9123456780', '9876543210']),
    '9876543210, 9123456780'
  );
  assert.equal(serializePhoneNumbers(['', '   ']), '');
});

test('per-day loan defaults keep other days isolated and restore cleanly from old or new backups', () => {
  const parsed = parseDayDefaultsJson({
    '2': { upfrontCutPercent: 0, weeklyRatePercent: 10, targetWeeks: 12 },
    invalid: { foo: 1 },
  });
  assert.deepEqual(parsed, {
    2: { upfrontCutPercent: 0, weeklyRatePercent: 10, targetWeeks: 12 },
  });

  // Old backup without dayDefaults returns empty map and falls back cleanly
  assert.deepEqual(parseDayDefaultsJson(undefined), {});
  assert.deepEqual(parseDayDefaultsJson('not-json'), {});

  const settings = {
    defaultUpfrontCutPercent: 5,
    defaultWeeklyRatePercent: 12.5,
    defaultTargetWeeks: 10,
    dayDefaults: parsed,
  };

  assert.deepEqual(getDayLoanDefaults(settings, 2), {
    upfrontCutPercent: 0,
    weeklyRatePercent: 10,
    targetWeeks: 12,
  });
  assert.deepEqual(getDayLoanDefaults(settings, 4), {
    upfrontCutPercent: 5,
    weeklyRatePercent: 12.5,
    targetWeeks: 10,
  });
});

test('computeWeeklySummaryByDay sums active weekly loans for all 7 days and excludes monthly or closed loans', () => {
  const monLoan1 = makeWeeklyLoan({
    id: 'w_mon1',
    collectionDay: 1 as const,
    requestedAmount: 10000,
    upfrontDeduction: 500,
    disbursedAmount: 9500,
    totalPayable: 12500,
    totalPaid: 2500,
  });
  const monLoan2 = makeWeeklyLoan({
    id: 'w_mon2',
    collectionDay: 1 as const,
    requestedAmount: 20000,
    upfrontDeduction: 1000,
    disbursedAmount: 19000,
    totalPayable: 25000,
    totalPaid: 0,
  });
  const friClosed = makeWeeklyLoan({
    id: 'w_fri_closed',
    collectionDay: 5 as const,
    status: 'COMPLETED',
    requestedAmount: 10000,
    disbursedAmount: 9500,
    totalPayable: 12500,
    totalPaid: 12500,
  });
  const monMonthly = makeWeeklyLoan({
    id: 'm_mon',
    loanType: 'MONTHLY_INTEREST' as const,
    collectionDay: 1 as const,
    requestedAmount: 50000,
    disbursedAmount: 50000,
    totalPayable: 50000,
    totalPaid: 0,
  });

  const summary = computeWeeklySummaryByDay([
    monLoan1,
    monLoan2,
    friClosed,
    monMonthly,
  ] as never);

  assert.equal(summary.rows.length, 7);
  const monday = summary.rows.find((r) => r.day === 1)!;
  assert.equal(monday.loanCount, 2);
  assert.equal(monday.requestedTotal, 30000);
  assert.equal(monday.interestTotal, 7500);
  assert.equal(monday.receivableTotal, 37500);
  assert.equal(monday.paidTotal, 2500);
  assert.equal(monday.upfrontCutTotal, 1500);
  assert.equal(monday.disbursedTotal, 28500);
  assert.equal(monday.remainingTotal, 35000);

  const friday = summary.rows.find((r) => r.day === 5)!;
  assert.equal(friday.loanCount, 0);
  assert.equal(summary.totalLoans, 2);
  assert.equal(summary.totalRequested, 30000);
  assert.equal(summary.totalInterest, 7500);
  assert.equal(summary.totalReceivable, 37500);
  assert.equal(summary.totalPaid, 2500);
  assert.equal(summary.totalDisbursed, 28500);
  assert.equal(summary.totalRemaining, 35000);
});

test('splitWeeklyCollectionsByTerm splits payments and renewals into in-term vs post-term adapting to targetWeeks', () => {
  // Start Tue 2026-09-01 -> Week 1 = 2026-09-08, Week 10 = 2026-11-10, Week 11 = 2026-11-17
  const loan10 = makeWeeklyLoan({
    id: 'l_split10',
    startDate: '2026-09-01',
    collectionDay: 2 as const,
    targetWeeks: 10,
  });
  const txs10 = [
    {
      id: 't1',
      loanId: 'l_split10',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-11-10',
      txTime: '09:00',
      weekNumber: 10,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
    {
      id: 't2',
      loanId: 'l_split10',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1000,
      txDate: '2026-11-17',
      txTime: '09:00',
      weekNumber: 11,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
    {
      id: 't3_renew_late',
      loanId: 'l_split10',
      borrowerId: 'b1',
      type: 'SETTLED_BY_RENEWAL' as const,
      amount: 2500,
      txDate: '2026-11-24', // Week 12 (> 10), weekNumber null
      txTime: '10:00',
      weekNumber: null,
      note: '',
      relatedLoanId: 'l_new',
      createdAt: '',
    },
  ];

  const split10 = splitWeeklyCollectionsByTerm(loan10 as never, txs10 as never);
  assert.equal(split10.inTermTransactions.length, 1);
  assert.equal(split10.inTermTotal, 1250);
  assert.equal(split10.postTermTransactions.length, 2);
  assert.equal(split10.postTermTotal, 3500);

  // Custom 12-week loan treats week 12 renewal as in-term
  const loan12 = { ...loan10, targetWeeks: 12 };
  const split12 = splitWeeklyCollectionsByTerm(loan12 as never, txs10 as never);
  assert.equal(split12.inTermTransactions.length, 3);
  assert.equal(split12.inTermTotal, 4750);
  assert.equal(split12.postTermTransactions.length, 0);
  assert.equal(split12.postTermTotal, 0);
});

test('computeCurrentWeekSummary computes current week Adappu, Profit, Receivable, Upfront Cut, and Vasool strictly within Sun-Sat', () => {
  // Anchor: Saturday 2026-12-12 -> Current week: Sun 2026-12-06 .. Sat 2026-12-12
  const thisWeekLoan = makeWeeklyLoan({
    id: 'lw_curr',
    startDate: '2026-12-11',
    requestedAmount: 10000,
    upfrontDeduction: 500,
    disbursedAmount: 9500,
    totalPayable: 12500,
  });
  const lastWeekLoan = makeWeeklyLoan({
    id: 'lw_prev',
    startDate: '2026-12-04',
    requestedAmount: 20000,
    upfrontDeduction: 1000,
    disbursedAmount: 19000,
    totalPayable: 25000,
  });

  const txs = [
    {
      id: 'tc1',
      loanId: 'lw_prev',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 2500,
      txDate: '2026-12-11', // In current week
      txTime: '09:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
    {
      id: 'tc2',
      loanId: 'lw_prev',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 9999,
      txDate: '2026-12-04', // Previous week (excluded)
      txTime: '09:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
  ];

  const summary = computeCurrentWeekSummary(
    [thisWeekLoan, lastWeekLoan] as never,
    txs as never,
    '2026-12-12',
    'en'
  );
  assert.equal(summary.window.label, '06/12/26 – 12/12/26');
  assert.equal(summary.weeklyPrincipal, 10000);
  assert.equal(summary.weeklyProfit, 2500);
  assert.equal(summary.totalReceivable, 12500);
  assert.equal(summary.weeklyUpfrontCut, 500);
  assert.equal(summary.weeklyCollection, 2500);

  const dayAct = getDayActivity(
    [thisWeekLoan, lastWeekLoan] as never,
    txs as never,
    '2026-12-11'
  );
  assert.equal(dayAct.givenLoans.length, 1);
  assert.equal(dayAct.givenLoans[0].id, 'lw_curr');
  assert.equal(dayAct.collectedTransactions.length, 1);
  assert.equal(dayAct.collectedTransactions[0].id, 'tc1');
});

test('buildBackupReportHtml renders active Day->GivenDate 2-row sheets, wraps >10 payments, excludes Section 4, and follows app language', () => {
  const baseSettings = {
    language: 'ta' as const,
    currencySymbol: '₹',
    mainCollectionDay: 0 as const,
    defaultUpfrontCutPercent: 5,
    defaultWeeklyRatePercent: 12.5,
    defaultTargetWeeks: 10,
    dayDefaults: {},
    pinEnabled: false,
    pinHash: null,
    biometricEnabled: false,
    backupServerUrl: 'https://vasool-book.onrender.com',
    backupEmail: 'owner@example.com',
    syncSecret: '',
    lastBackupAt: null,
    lastLocalChangeAt: null,
    pdfReminderEnabled: true,
    lastAllTimePdfAt: null,
  };

  const borrowers = [
    {
      id: 'b1',
      name: 'ரவி <Shop>',
      secondName: 'லட்சுமி',
      phone: '9876543210, 9876501234',
      area: '',
      collectionDay: 0 as const,
      notes: 'Corner & Main',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'b2',
      name: 'சுரேஷ்',
      secondName: '',
      phone: '9789011223',
      area: '',
      collectionDay: 5 as const,
      notes: 'Monthly',
      createdAt: '',
      updatedAt: '',
    },
  ];

  // 12 payments on active weekly loan -> triggers wrap-cont row (slots 11-12) and post-cell highlight
  const weeklyLoan = makeWeeklyLoan({
    id: 'l_sun',
    borrowerId: 'b1',
    collectionDay: 0 as const,
    startDate: '2026-09-20',
    requestedAmount: 10000,
    upfrontDeduction: 500,
    disbursedAmount: 9500,
    netCashHanded: 9500,
    totalPayable: 12500,
    totalPaid: 11500,
    targetWeeks: 10,
  });

  const closedLoan = makeWeeklyLoan({
    id: 'l_closed',
    borrowerId: 'b1',
    status: 'COMPLETED',
    collectionDay: 1 as const,
    startDate: '2026-08-02',
    requestedAmount: 5000,
    totalPayable: 6250,
    totalPaid: 6250,
  });

  const monthlyLoan = makeWeeklyLoan({
    id: 'l_mon_int',
    borrowerId: 'b2',
    loanType: 'MONTHLY_INTEREST' as const,
    startDate: '2023-03-05',
    requestedAmount: 10000,
    principalRemaining: 10000,
    interestRatePercent: 5,
    monthlyInterestAmount: 500,
    monthlyDueDay: 5,
    interestPaidTotal: 17500,
    totalPayable: 10000,
    totalPaid: 17500,
  });

  const paymentDates = [
    '2026-09-27',
    '2026-10-04',
    '2026-10-11',
    '2026-10-18',
    '2026-10-25',
    '2026-11-01',
    '2026-11-08',
    '2026-11-15',
    '2026-11-22',
    '2026-11-29',
    '2026-12-06',
    '2026-12-13',
  ];

  const txs = paymentDates.map((dt, idx) => ({
    id: `tx_${idx}`,
    loanId: 'l_sun',
    borrowerId: 'b1',
    type: 'PAYMENT' as const,
    amount: idx < 10 ? 1000 : 750,
    txDate: dt,
    txTime: '09:00',
    weekNumber: idx + 1,
    note: '',
    relatedLoanId: null,
    createdAt: '',
  }));

  const tamilHtml = buildBackupReportHtml({
    settings: baseSettings,
    borrowers: borrowers as never,
    loans: [weeklyLoan, closedLoan, monthlyLoan] as never,
    transactions: txs as never,
    anchorIso: '2026-12-13',
    generatedAtText: '13/12/26 · 03:00 PM',
  });

  assert.ok(tamilHtml.includes('<html lang="ta">'));
  assert.ok(tamilHtml.includes('VGS வசூல் புக்'));
  assert.ok(tamilHtml.includes('பிரிவு 1 · மொத்த சுருக்கம்'));
  assert.ok(tamilHtml.includes('பிரிவு 2 · வாடிக்கையாளர்கள் பட்டியல்'));
  assert.ok(tamilHtml.includes('பிரிவு 3 · நடப்பு வாரக் கடன் அட்டவணை'));
  assert.ok(tamilHtml.includes('கொடுத்த தேதி : 20/09/26'));
  assert.ok(tamilHtml.includes('தொடர்ச்சி 11–12'));
  assert.ok(tamilHtml.includes('post-cell'));
  assert.ok(tamilHtml.includes('ரவி &lt;Shop&gt;'));
  assert.ok(tamilHtml.includes('45 மாதம்'));
  // Active-only weekly sheets should NOT include Monday (l_closed)
  assert.ok(!tamilHtml.includes('கொடுத்த தேதி : 02/08/26'));
  // Section 4 must NOT be present
  assert.ok(!tamilHtml.includes('பிரிவு 4'));
  assert.ok(!tamilHtml.includes('Section 4'));
  assert.ok(!tamilHtml.includes('Device ID'));

  const englishHtml = buildBackupReportHtml({
    settings: { ...baseSettings, language: 'en' },
    authEmail: 'owner@example.com',
    authName: 'Darshan V G',
    borrowers: borrowers as never,
    loans: [weeklyLoan, closedLoan, monthlyLoan] as never,
    transactions: txs as never,
    anchorIso: '2026-12-13',
    generatedAtText: '13/12/26 · 03:00 PM',
  });

  assert.ok(englishHtml.includes('<html lang="en">'));
  assert.ok(englishHtml.includes('VGS Vasool Book'));
  assert.ok(englishHtml.includes('Darshan V G'));
  assert.ok(englishHtml.includes('Section 1 · Executive Summary'));
  assert.ok(englishHtml.includes('Section 2 · Borrower Master Directory'));
  assert.ok(englishHtml.includes('Section 3 · Active Weekly Loan Sheets'));
  assert.ok(englishHtml.includes('Given : 20/09/26'));
  assert.ok(englishHtml.includes('cont. 11–12'));
  assert.ok(englishHtml.includes('45 mos'));
  assert.ok(!englishHtml.includes('பிரிவு 1'));
  assert.ok(!englishHtml.includes('Section 4'));

  // Option A: Month-wise filter (Nov 2026) keeps Sep loan that received Nov payments,
  // and shows ONLY Nov dates (01/11..29/11) in its 2-row payment slots.
  const novWindow = getPeriodWindow('MONTH', '2026-12-13', -1, 'en');
  const novHtml = buildBackupReportHtml({
    settings: { ...baseSettings, language: 'en' },
    borrowers: borrowers as never,
    loans: [weeklyLoan, closedLoan, monthlyLoan] as never,
    transactions: txs as never,
    period: { granularity: 'MONTH', window: novWindow },
    anchorIso: '2026-12-13',
    generatedAtText: '13/12/26 · 03:00 PM',
  });

  assert.ok(novHtml.includes('11/26 (01/11/26 – 30/11/26)'));
  assert.ok(novHtml.includes('Given : 20/09/26'));
  assert.ok(novHtml.includes('>01/11<'));
  assert.ok(novHtml.includes('>29/11<'));
  assert.ok(!novHtml.includes('>27/09<'));
  assert.ok(!novHtml.includes('>06/12<'));
});

test('auditLogMath tracks 30-day trash expiry and old -> new diffs for transactions and loans', () => {
  const deletedAt = '2026-12-01T10:00:00.000Z';
  const expiresAt = computeTrashExpiryIso(deletedAt);
  assert.equal(expiresAt, '2026-12-31T10:00:00.000Z');
  assert.equal(getTrashDaysRemaining(expiresAt, '2026-12-01T10:00:00.000Z'), 30);
  assert.equal(getTrashDaysRemaining(expiresAt, '2026-12-30T10:00:00.000Z'), 1);
  assert.equal(getTrashDaysRemaining(expiresAt, '2026-12-31T10:00:00.000Z'), 0);

  const txChanges = buildTransactionEditChanges(
    {
      type: 'PAYMENT',
      amount: 1250,
      txDate: '2026-12-01',
      txTime: '09:00',
      note: 'Cash',
    },
    {
      type: 'PAYMENT',
      amount: 1500,
      txDate: '2026-12-02',
      txTime: '09:00',
      note: 'GPay',
    },
    '₹'
  );
  assert.equal(txChanges.length, 3);
  assert.deepEqual(txChanges[0], { field: 'Amount', oldVal: '₹1,250', newVal: '₹1,500' });
  assert.ok(buildChangesSummary(txChanges).includes('₹1,250 → ₹1,500'));

  const loanChanges = buildLoanEditChanges(
    {
      loanType: 'WEEKLY',
      requestedAmount: 10000,
      upfrontDeduction: 500,
      weeklyInstallment: 1250,
      targetWeeks: 10,
      totalPayable: 12500,
      interestRatePercent: 0,
      monthlyInterestAmount: 0,
      monthlyDueDay: 1,
      startDate: '2026-12-01',
      notes: '',
    },
    {
      loanType: 'WEEKLY',
      requestedAmount: 12000,
      upfrontDeduction: 600,
      weeklyInstallment: 1500,
      targetWeeks: 10,
      totalPayable: 15000,
      interestRatePercent: 0,
      monthlyInterestAmount: 0,
      monthlyDueDay: 1,
      startDate: '2026-12-01',
      notes: 'Increased',
    },
    '₹'
  );
  assert.equal(loanChanges.length, 5);
  assert.deepEqual(loanChanges[0], {
    field: 'Adappu / Principal',
    oldVal: '₹10,000',
    newVal: '₹12,000',
  });
});

test('pdfReminderMath formats Option C days-since-PDF notifications and schedules future evening triggers', () => {
  const neverTa = computePdfReminderContent('ta', null, new Date(2026, 11, 13, 19, 30));
  assert.ok(neverTa.title.includes('PDF'));
  assert.ok(neverTa.body.includes('பதிவிறக்கவில்லை'));

  const lastDownload = new Date(2026, 11, 6, 10, 0, 0).toISOString();
  const trigger7 = new Date(2026, 11, 13, 19, 30, 0);
  const dueEn = computePdfReminderContent('en', lastDownload, trigger7);
  assert.equal(dueEn.title, 'All-Time PDF Backup Due');
  assert.ok(dueEn.body.includes('7 days'));

  const dueTa = computePdfReminderContent('ta', lastDownload, trigger7);
  assert.ok(dueTa.body.includes('7 நாட்களாகிறது'));

  const now = new Date(2026, 11, 6, 11, 0, 0);
  const dates = computeNextPdfReminderDates(lastDownload, now);
  assert.equal(dates.length, 4);
  assert.equal(dates[0].getDate(), 13);
  assert.equal(dates[0].getHours(), 19);
  assert.equal(dates[0].getMinutes(), 30);
});

test('Option C routeOrder learns from past payment times even across skipped weeks, prioritizes explicit routeOrder, and moves paid below pending', () => {
  const bRavi = {
    id: 'b_ravi',
    name: 'Ravi',
    secondName: '',
    phone: '',
    area: '',
    collectionDay: 0 as const,
    routeOrder: null,
    notes: '',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '',
  };
  const bKumar = {
    ...bRavi,
    id: 'b_kumar',
    name: 'Kumar',
  };
  const bMani = {
    ...bRavi,
    id: 'b_mani',
    name: 'Mani',
  };

  const lRavi = makeWeeklyLoan({ id: 'l_ravi', borrowerId: 'b_ravi', startDate: '2026-11-01' });
  const lKumar = makeWeeklyLoan({ id: 'l_kumar', borrowerId: 'b_kumar', startDate: '2026-11-08' });
  const lMani = makeWeeklyLoan({ id: 'l_mani', borrowerId: 'b_mani', startDate: '2026-11-15' });

  // Kumar paid at 09:00, Mani at 09:30, Ravi skipped last week but paid at 08:30 two weeks ago
  const txs = [
    {
      id: 't1',
      loanId: 'l_ravi',
      borrowerId: 'b_ravi',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-11-29',
      txTime: '08:30',
      weekNumber: 4,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-11-29T08:30:00.000Z',
    },
    {
      id: 't2',
      loanId: 'l_kumar',
      borrowerId: 'b_kumar',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-12-06',
      txTime: '09:00',
      weekNumber: 4,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-12-06T09:00:00.000Z',
    },
    {
      id: 't3',
      loanId: 'l_mani',
      borrowerId: 'b_mani',
      type: 'PAYMENT' as const,
      amount: 1250,
      txDate: '2026-12-06',
      txTime: '09:30',
      weekNumber: 3,
      note: '',
      relatedLoanId: null,
      createdAt: '2026-12-06T09:30:00.000Z',
    },
  ];

  const makeItems = (borrowersList: typeof bRavi[], paidIds: Set<string>) =>
    [
      { loan: lKumar as never, borrower: borrowersList[1], txs: [], progress: { thisWeekStatus: paidIds.has('l_kumar') ? ('PAID' as const) : ('PENDING' as const) } as never },
      { loan: lMani as never, borrower: borrowersList[2], txs: [], progress: { thisWeekStatus: paidIds.has('l_mani') ? ('PAID' as const) : ('PENDING' as const) } as never },
      { loan: lRavi as never, borrower: borrowersList[0], txs: [], progress: { thisWeekStatus: paidIds.has('l_ravi') ? ('PAID' as const) : ('PENDING' as const) } as never },
    ];

  // Smart history order: Ravi (08:30, 2 wks ago) -> Kumar (09:00) -> Mani (09:30)
  const initialRes = sortRouteItems(
    makeItems([bRavi, bKumar, bMani], new Set()),
    [lRavi, lKumar, lMani] as never,
    txs
  );
  assert.deepEqual(
    initialRes.pending.map((i) => i.borrower?.id),
    ['b_ravi', 'b_kumar', 'b_mani']
  );
  assert.equal(initialRes.paid.length, 0);

  // After collecting Ravi today -> Ravi moves down into paid, Kumar moves to top of pending
  const afterRaviPaid = sortRouteItems(
    makeItems([bRavi, bKumar, bMani], new Set(['l_ravi'])),
    [lRavi, lKumar, lMani] as never,
    txs
  );
  assert.deepEqual(
    afterRaviPaid.pending.map((i) => i.borrower?.id),
    ['b_kumar', 'b_mani']
  );
  assert.deepEqual(
    afterRaviPaid.paid.map((i) => i.borrower?.id),
    ['b_ravi']
  );

  // Explicit routeOrder overrides history
  const pinnedRes = sortRouteItems(
    makeItems(
      [
        { ...bRavi, routeOrder: 3 } as never,
        { ...bKumar, routeOrder: 1 } as never,
        { ...bMani, routeOrder: 2 } as never,
      ],
      new Set()
    ),
    [lRavi, lKumar, lMani] as never,
    txs
  );
  assert.deepEqual(
    pinnedRes.pending.map((i) => i.borrower?.id),
    ['b_kumar', 'b_mani', 'b_ravi']
  );

  // Save today's sequence keeps non-payers anchored cleanly
  const todayTxs = [
    { ...txs[2], txDate: '2026-12-13', txTime: '08:05', createdAt: '2026-12-13T08:05:00.000Z' }, // Mani paid first
    { ...txs[0], txDate: '2026-12-13', txTime: '08:20', createdAt: '2026-12-13T08:20:00.000Z' }, // Ravi paid second (Kumar skipped)
  ];
  const savedOrder = computeTodaySequenceRouteOrder(
    ['b_ravi', 'b_kumar', 'b_mani'],
    '2026-12-13',
    todayTxs,
    new Set(['l_ravi', 'l_kumar', 'l_mani'])
  );
  assert.deepEqual(savedOrder, ['b_mani', 'b_ravi', 'b_kumar']);

  // Push to bottom moves uncollected borrower down so the next borrower sits at top
  const afterPushRavi = sortRouteItems(
    makeItems([bRavi, bKumar, bMani], new Set()),
    [lRavi, lKumar, lMani] as never,
    txs,
    ['b_ravi']
  );
  assert.deepEqual(
    afterPushRavi.pending.map((i) => i.borrower?.id),
    ['b_kumar', 'b_mani', 'b_ravi']
  );
});
