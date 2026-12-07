import assert from 'node:assert/strict';
import test from 'node:test';
import { en } from '../../i18n/en';
import { ta } from '../../i18n/ta';
import {
  buildAnalyticsTrend,
  computeDailyAnalytics,
  computePeriodAnalytics,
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
} from '../loanMath';
import { buildCollectionSheetSections } from '../sheetMath';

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
  assert.equal(progress.principalRemaining, 100000);
  assert.equal(progress.thisMonthStatus, 'PENDING');
  assert.equal(progress.nextDueDate, '2027-01-05');
});

test('analytics calculates Monthly, Quarterly, and Yearly Given, Returned, and Profit accurately', () => {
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
  assert.equal(oct.totalGiven, 109500);
  assert.equal(oct.totalReturned, 1250);
  assert.equal(oct.weeklyProfit, 300);
  assert.equal(oct.totalProfit, 300);

  // Q4 2026
  const q4Win = getPeriodWindow('QUARTER', '2026-12-01', 0, 'en');
  assert.equal(q4Win.key, '2026-Q4');
  assert.equal(q4Win.label, 'Q4 26 (10–12)');
  const q4 = computePeriodAnalytics([weeklyLoan, monthlyLoan], txs, q4Win);
  assert.equal(q4.totalGiven, 109500);
  assert.equal(q4.totalReturned, 44250); // 1250 + 3000 + 40000
  assert.equal(q4.weeklyProfit, 300);
  assert.equal(q4.monthlyProfit, 3000);
  assert.equal(q4.totalProfit, 3300);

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

test('buildCollectionSheetSections groups by startDate, defaults to 10 weeks, extends extended rows, and sums totals', () => {
  const b1 = {
    id: 'b1',
    name: 'Arjun',
    secondName: 'Meena',
    phone: '',
    area: '',
    collectionDay: 2 as const,
    notes: '',
    createdAt: '',
    updatedAt: '',
  };
  const b2 = {
    id: 'b2',
    name: 'Ravi',
    secondName: 'Lakshmi',
    phone: '',
    area: '',
    collectionDay: 2 as const,
    notes: '',
    createdAt: '',
    updatedAt: '',
  };

  // Given 2026-09-01 (Tue), Week 1 = 2026-09-08. Payment on Week 11 = 2026-11-17.
  const l1 = makeWeeklyLoan({
    id: 'l1',
    borrowerId: 'b1',
    startDate: '2026-09-01',
    collectionDay: 2 as const,
    totalPayable: 18750,
    targetWeeks: 10,
  });
  const l2 = makeWeeklyLoan({
    id: 'l2',
    borrowerId: 'b2',
    startDate: '2026-09-01',
    collectionDay: 2 as const,
    totalPayable: 30000,
    targetWeeks: 10,
  });

  const txs1 = [
    {
      id: 'tx1',
      loanId: 'l1',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1850,
      txDate: '2026-09-08',
      txTime: '09:00',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
    {
      id: 'tx2',
      loanId: 'l1',
      borrowerId: 'b1',
      type: 'PAYMENT' as const,
      amount: 1750,
      txDate: '2026-11-17', // Week 11!
      txTime: '09:00',
      weekNumber: 11,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
  ];
  const txs2 = [
    {
      id: 'tx3',
      loanId: 'l2',
      borrowerId: 'b2',
      type: 'PAYMENT' as const,
      amount: 2500,
      txDate: '2026-09-08',
      txTime: '09:30',
      weekNumber: 1,
      note: '',
      relatedLoanId: null,
      createdAt: '',
    },
  ];

  // Reference date 2026-09-15 -> l2 only elapsed 2 weeks (span 10), while l1 has tx at Week 11!
  const p1 = computeLoanProgress(l1, txs1, '2026-09-15');
  const p2 = computeLoanProgress(l2, txs2, '2026-09-15');

  const sections = buildCollectionSheetSections(
    [
      { loan: l2, borrower: b2, txs: txs2, progress: p2 },
      { loan: l1, borrower: b1, txs: txs1, progress: p1 },
    ],
    2
  );

  assert.equal(sections.length, 1);
  const sec = sections[0];
  assert.equal(sec.weekDates.length, 11); // Extended from 10 to 11
  assert.equal(sec.weekDates[0], '2026-09-08');
  assert.equal(sec.weekDates[10], '2026-11-17');
  assert.equal(sec.totalAmountToBePaid, 48750);
  assert.equal(sec.weeklyTotals[0], 4350); // 1850 + 2500
  assert.equal(sec.weeklyTotals[10], 1750);
  assert.equal(sec.rows[0].cells[10].inRowSpan, true); // Arjun extended to Week 11
  assert.equal(sec.rows[1].cells[10].inRowSpan, false); // Ravi not extended to Week 11
});

test('computeDailyAnalytics calculates given, collected, paid, pending, and skipped borrowers for a date', () => {
  // Target date: Tuesday 2026-12-01
  const duePaidLoan = makeWeeklyLoan({
    id: 'ld1',
    borrowerId: 'bd1',
    startDate: '2026-11-24',
    collectionDay: 2 as const,
  });
  const dueSkippedLoan = makeWeeklyLoan({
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
    [duePaidLoan, dueSkippedLoan, duePendingLoan, issuedTodayLoan],
    txs,
    '2026-12-01'
  );

  assert.equal(daily.loansIssuedCount, 1);
  assert.equal(daily.totalGiven, 9500);
  assert.equal(daily.totalCollected, 1250);
  assert.equal(daily.paidBorrowerCount, 1);
  assert.equal(daily.skippedBorrowerCount, 1);
  assert.equal(daily.pendingBorrowerCount, 1);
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
  assert.equal(monday.upfrontCutTotal, 1500);
  assert.equal(monday.disbursedTotal, 28500);
  assert.equal(monday.remainingTotal, 35000);

  const friday = summary.rows.find((r) => r.day === 5)!;
  assert.equal(friday.loanCount, 0);
  assert.equal(summary.totalLoans, 2);
  assert.equal(summary.totalRequested, 30000);
  assert.equal(summary.totalDisbursed, 28500);
  assert.equal(summary.totalRemaining, 35000);
});
