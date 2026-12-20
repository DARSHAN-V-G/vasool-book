import assert from 'node:assert/strict';
import test from 'node:test';
import { en } from '../../i18n/en';
import { ta } from '../../i18n/ta';
import {
  buildAnalyticsTrend,
  computeCurrentWeekSummary,
  computeDailyAnalytics,
  computePeriodAnalytics,
  computeTodaySummaryCard,
  getPeriodWindow,
} from '../analyticsMath';
import {
  dmyToIso,
  formatBorrowerDisplayName,
  formatCollectionSchedule,
  formatDisplayDate,
  formatDisplayTime,
  formatDisplayUserName,
  getUserInitials,
  isoToDmy,
  isValidTimeString,
  parsePhoneNumbers,
  serializePhoneNumbers,
  time12To24,
  time24To12Parts,
} from '../format';
import {
  calculateDcLoanFromCategory,
  calculateTopUpDisbursement,
  computeDailySummaryByCategory,
  computeLoanProgress,
  computeMonthlyLoanProgress,
  DEFAULT_DC_CATEGORIES,
  getEffectiveExcludedDays,
  getFirstDueDate,
  getFirstMonthlyDueDate,
  isScheduledCollectionDay,
  parseExcludedDaysJson,
  splitDailyCollectionsByTerm,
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
  computeDateSequenceRouteOrder,
  sortRouteItems,
} from '../routeOrder';
import {
  detectLoanSyncConflict,
  filterExternalSyncChanges,
  orderChangesForApply,
} from '../syncMath';
import { SyncRemoteChange } from '../../types/domain';

function makeDailyLoan(overrides: Record<string, unknown> = {}) {
  return {
    id: 'l_base',
    borrowerId: 'b1',
    loanType: 'DAILY' as const,
    categoryId: 'dc_100',
    categoryName: '100 Days',
    interestMode: 'UPFRONT_DEDUCT' as const,
    requestedAmount: 10000,
    upfrontDeduction: 1200,
    disbursedAmount: 8800,
    settledOldBalance: 0,
    netCashHanded: 8800,
    dailyInstallment: 100,
    targetDays: 100,
    totalPayable: 10000,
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
    startDate: '2026-09-07',
    notes: '',
    createdAt: '2026-09-07T10:00:00Z',
    updatedAt: '2026-09-07T10:00:00Z',
    ...overrides,
  };
}

function makeBorrower(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    name: 'Ravi',
    secondName: 'Lakshmi',
    area: '',
    phone: '9876543210',
    excludedDays: null,
    routeOrder: null,
    notes: '',
    createdAt: '2026-09-01T10:00:00Z',
    updatedAt: '2026-09-01T10:00:00Z',
    ...overrides,
  };
}

function makeTx(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tx_base',
    loanId: 'l_base',
    borrowerId: 'b1',
    type: 'PAYMENT' as const,
    amount: 100,
    txDate: '2026-09-08',
    txTime: '09:00',
    dayNumber: 1,
    note: '',
    relatedLoanId: null,
    createdAt: '2026-09-08T09:00:00Z',
    ...overrides,
  };
}

function makeSettings(overrides: Record<string, unknown> = {}) {
  return {
    language: 'en' as const,
    currencySymbol: '₹',
    defaultCategoryId: 'dc_100',
    defaultExcludedDays: [] as Array<0 | 1 | 2 | 3 | 4 | 5 | 6>,
    pinEnabled: false,
    pinHash: null,
    biometricEnabled: false,
    backupServerUrl: 'https://vasool-book.onrender.com',
    backupEmail: '',
    syncSecret: '',
    lastBackupAt: null,
    lastLocalChangeAt: null,
    pdfReminderEnabled: true,
    lastAllTimePdfAt: null,
    collectionsSortMode: 'GIVEN_DATE' as const,
    ...overrides,
  };
}

test('default DC categories compute 100-day, 80-day, and 60-day schemes accurately', () => {
  const c100 = DEFAULT_DC_CATEGORIES.find((c) => c.id === 'dc_100')!;
  const calc100 = calculateDcLoanFromCategory({
    requestedAmount: 10000,
    targetDays: c100.targetDays,
    interestMode: c100.interestMode,
    interestPercent: c100.interestPercent,
  });
  assert.equal(calc100.upfrontDeduction, 1200);
  assert.equal(calc100.disbursedAmount, 8800);
  assert.equal(calc100.totalPayable, 10000);
  assert.equal(calc100.dailyInstallment, 100);
  assert.equal(calc100.interestAmount, 1200);

  const c80 = DEFAULT_DC_CATEGORIES.find((c) => c.id === 'dc_80')!;
  const calc80 = calculateDcLoanFromCategory({
    requestedAmount: 10000,
    targetDays: c80.targetDays,
    interestMode: c80.interestMode,
    interestPercent: c80.interestPercent,
  });
  assert.equal(calc80.upfrontDeduction, 0);
  assert.equal(calc80.disbursedAmount, 10000);
  assert.equal(calc80.totalPayable, 12000);
  assert.equal(calc80.dailyInstallment, 150);
  assert.equal(calc80.interestAmount, 2000);

  const c60 = DEFAULT_DC_CATEGORIES.find((c) => c.id === 'dc_60')!;
  const calc60 = calculateDcLoanFromCategory({
    requestedAmount: 10000,
    targetDays: c60.targetDays,
    interestMode: c60.interestMode,
    interestPercent: c60.interestPercent,
  });
  assert.equal(calc60.upfrontDeduction, 0);
  assert.equal(calc60.disbursedAmount, 10000);
  assert.equal(calc60.totalPayable, 12000);
  assert.equal(calc60.dailyInstallment, 200);
  assert.equal(calc60.interestAmount, 2000);
});

test('top-up net-off subtracts old balance from disbursed cash', () => {
  const topup = calculateTopUpDisbursement(10000, 8800, 3500);
  assert.equal(topup.exceedsDisbursed, false);
  assert.equal(topup.netCashHanded, 5300);

  const tooHigh = calculateTopUpDisbursement(10000, 8800, 9000);
  assert.equal(tooHigh.exceedsDisbursed, true);
});

test('excludedDays schedule skips off-days on firstDueDate, progress elapsed, and Nadapu/Nippu split', () => {
  // 2026-09-12 is Saturday. If Sundays [0] are excluded, first due date skips Sunday 09-13 -> Monday 2026-09-14!
  assert.equal(getFirstDueDate('2026-09-12', []), '2026-09-13');
  assert.equal(getFirstDueDate('2026-09-12', [0]), '2026-09-14');
  assert.equal(isScheduledCollectionDay('2026-09-13', [0]), false);
  assert.equal(isScheduledCollectionDay('2026-09-13', []), true);

  assert.deepEqual(parseExcludedDaysJson('[0, 6]'), [0, 6]);
  assert.deepEqual(parseExcludedDaysJson(null), []);
  assert.equal(parseExcludedDaysJson(null, true), null);

  const bDefault = makeBorrower({ excludedDays: null });
  const bNoSun = makeBorrower({ excludedDays: [0] });
  const sAll7 = makeSettings({ defaultExcludedDays: [] });
  const sNoSun = makeSettings({ defaultExcludedDays: [0] });

  assert.deepEqual(getEffectiveExcludedDays(bDefault, sAll7), []);
  assert.deepEqual(getEffectiveExcludedDays(bDefault, sNoSun), [0]);
  assert.deepEqual(getEffectiveExcludedDays(bNoSun, sAll7), [0]);

  // Loan starts Monday 2026-09-07 with targetDays = 5, 100/day = 500
  const loan = makeDailyLoan({
    startDate: '2026-09-07',
    dailyInstallment: 100,
    targetDays: 5,
    totalPayable: 500,
  });

  // Target check date: Monday 2026-09-14 (7 calendar days after 09-07; 6 collection days excluding Sun 09-13)
  const progAll7 = computeLoanProgress(loan, [], '2026-09-14', []);
  const progNoSun = computeLoanProgress(loan, [], '2026-09-14', [0]);
  assert.equal(progAll7.daysElapsed, 7);
  assert.equal(progAll7.isExtendedPastTarget, true);
  assert.equal(progNoSun.daysElapsed, 6);
  assert.equal(progNoSun.isOffDayForSelectedDate, false);

  // Sunday 2026-09-13 check
  const sundayProg = computeLoanProgress(loan, [], '2026-09-13', [0]);
  assert.equal(sundayProg.isOffDayForSelectedDate, true);

  // Split in-term vs post-term when targetDays = 5 and Sun [0] excluded (Due dates: Tue 08, Wed 09, Thu 10, Fri 11, Sat 12 -> Mon 14 is Day 6 = Post-Term!)
  const txs = [
    makeTx({
      id: 't1',
      loanId: loan.id,
      amount: 100,
      txDate: '2026-09-08',
      dayNumber: 1,
      createdAt: '2026-09-08T09:00:00Z',
    }),
    makeTx({
      id: 't2',
      loanId: loan.id,
      amount: 150,
      txDate: '2026-09-14',
      dayNumber: 6,
      createdAt: '2026-09-14T09:00:00Z',
    }),
  ];
  const split = splitDailyCollectionsByTerm(loan, txs, [0]);
  assert.equal(split.inTermTotal, 100);
  assert.equal(split.postTermTotal, 150);

  const schedEn = formatCollectionSchedule(null, [0], 'en', true);
  assert.ok(schedEn.includes('Exclude Sundays'));
});

test('pay-as-you-wish closes daily loan cleanly and tracks overdue balance', () => {
  const loan = makeDailyLoan({
    totalPayable: 10000,
    dailyInstallment: 100,
    targetDays: 100,
    totalPaid: 350,
    startDate: '2026-09-01',
  });
  const txs = [
    makeTx({
      id: 't1',
      loanId: loan.id,
      amount: 200,
      txDate: '2026-09-05',
      txTime: '10:00',
      dayNumber: 4,
      createdAt: '2026-09-05T10:00:00Z',
    }),
    makeTx({
      id: 't2',
      loanId: loan.id,
      amount: 150,
      txDate: '2026-09-06',
      txTime: '10:00',
      dayNumber: 5,
      createdAt: '2026-09-06T10:00:00Z',
    }),
  ];
  const prog = computeLoanProgress(loan, txs, '2026-09-06', []);
  assert.equal(prog.remainingBalance, 9650);
  assert.equal(prog.daysElapsed, 5);
  assert.equal(prog.overdueAmount, 150); // 500 due - 350 paid
  assert.equal(prog.selectedDateStatus, 'PAID');
  assert.equal(prog.selectedDatePaidAmount, 150);
});

test('Tamil and English i18n dictionaries have identical key structure and zero VGS branding', () => {
  const collectKeys = (obj: Record<string, unknown>, prefix = ''): string[] => {
    const out: string[] = [];
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v)) {
        out.push(`${path}[${v.length}]`);
      } else if (v && typeof v === 'object') {
        out.push(...collectKeys(v as Record<string, unknown>, path));
      } else {
        out.push(path);
      }
    }
    return out.sort();
  };

  assert.deepEqual(
    collectKeys(en as unknown as Record<string, unknown>),
    collectKeys(ta as unknown as Record<string, unknown>)
  );
  assert.equal(en.appName, 'Daily Vasool Book');
  assert.equal(JSON.stringify(en).includes('VGS'), false);
  assert.equal(JSON.stringify(ta).includes('VGS'), false);
});

test('DD/MM/YY and 12h time format helpers round-trip cleanly', () => {
  assert.equal(isoToDmy('2026-12-17', '/'), '17/12/26');
  assert.equal(dmyToIso('17/12/26'), '2026-12-17');
  assert.equal(formatDisplayDate('2026-12-17', 'en'), '17/12/26');
  assert.equal(isValidTimeString('09:30'), true);
  assert.equal(isValidTimeString('25:00'), false);
  assert.equal(time12To24('02:15', 'PM'), '14:15');
  assert.deepEqual(time24To12Parts('14:15'), { time12: '02:15', period: 'PM' });
  assert.equal(formatDisplayTime('14:15'), '2:15 PM');

  assert.equal(formatBorrowerDisplayName(makeBorrower()), 'Ravi & Lakshmi');
  const phones = parsePhoneNumbers(serializePhoneNumbers(['9876543210', '9876543210', '9123456789']));
  assert.deepEqual(phones, ['9876543210', '9123456789']);

  assert.equal(formatDisplayUserName('  Karthik Raja ', 'k@gmail.com'), 'Karthik Raja');
  assert.equal(formatDisplayUserName('', 'darshan.vg@gmail.com'), 'Darshan Vg');
  assert.equal(getUserInitials('Darshan V G'), 'DG');
  assert.equal(getUserInitials('Murugan'), 'MU');
});

test('monthly interest loan calculates clamped due dates, elapsed months, and pending interest', () => {
  assert.equal(getFirstMonthlyDueDate('2026-01-31', 31), '2026-02-28');

  const loan = makeDailyLoan({
    id: 'l_m1',
    loanType: 'MONTHLY_INTEREST',
    categoryId: '',
    categoryName: '',
    requestedAmount: 10000,
    upfrontDeduction: 0,
    disbursedAmount: 10000,
    netCashHanded: 10000,
    dailyInstallment: 0,
    targetDays: 0,
    totalPayable: 0,
    totalPaid: 1500,
    interestRatePercent: 5,
    monthlyInterestAmount: 500,
    monthlyDueDay: 5,
    principalRemaining: 10000,
    interestPaidTotal: 1500,
    startDate: '2026-01-05',
  });

  const txs = [
    makeTx({
      id: 'tm1',
      loanId: loan.id,
      type: 'INTEREST_PAYMENT' as const,
      amount: 1500,
      txDate: '2026-04-05',
      txTime: '11:00',
      dayNumber: null,
      createdAt: '2026-04-05T11:00:00Z',
    }),
  ];

  // After 5 months (2026-06-10): totalIntDue = 2500, paid = 1500, pending = 1000
  const mp = computeMonthlyLoanProgress(loan, txs, '2026-06-10');
  assert.equal(mp.monthsElapsed, 5);
  assert.equal(mp.totalInterestDue, 2500);
  assert.equal(mp.pendingInterestTotal, 1000);
  assert.equal(mp.principalRemaining, 10000);
});

test('computeDailySummaryByCategory groups active DC loans by category and excludes closed/monthly loans', () => {
  const l100 = makeDailyLoan({
    id: 'l100',
    categoryId: 'dc_100',
    categoryName: '100 Days',
    requestedAmount: 10000,
    upfrontDeduction: 1200,
    disbursedAmount: 8800,
    totalPayable: 10000,
    totalPaid: 1000,
  });
  const l80 = makeDailyLoan({
    id: 'l80',
    categoryId: 'dc_80',
    categoryName: '80 Days',
    requestedAmount: 10000,
    upfrontDeduction: 0,
    disbursedAmount: 10000,
    totalPayable: 12000,
    totalPaid: 3000,
    dailyInstallment: 150,
    targetDays: 80,
  });
  const closed = makeDailyLoan({ id: 'l_closed', status: 'COMPLETED' });
  const monthly = makeDailyLoan({ id: 'l_monthly', loanType: 'MONTHLY_INTEREST' });

  const summary = computeDailySummaryByCategory(
    [l100, l80, closed, monthly],
    DEFAULT_DC_CATEGORIES
  );
  assert.equal(summary.totalLoans, 2);
  assert.equal(summary.totalRequested, 20000);
  assert.equal(summary.totalUpfrontCut, 1200);
  assert.equal(summary.totalInterest, 3200); // (10000-8800) + (12000-10000)
  assert.equal(summary.totalReceivable, 22000);
  assert.equal(summary.totalPaid, 4000);
  assert.equal(summary.totalRemaining, 18000);
});

test('analytics computes Daily, Weekly, TodayCard, and Trend metrics accurately', () => {
  const sAll7 = makeSettings();
  const b1 = makeBorrower({ id: 'b1' });
  const b2 = makeBorrower({ id: 'b2', excludedDays: [0] }); // excludes Sunday

  const l1 = makeDailyLoan({
    id: 'l1',
    borrowerId: 'b1',
    startDate: '2026-09-07',
    requestedAmount: 10000,
    upfrontDeduction: 1200,
    disbursedAmount: 8800,
    totalPayable: 10000,
    totalPaid: 200,
  });
  const l2 = makeDailyLoan({
    id: 'l2',
    borrowerId: 'b2',
    startDate: '2026-09-08',
    requestedAmount: 10000,
    upfrontDeduction: 0,
    disbursedAmount: 10000,
    totalPayable: 12000,
    dailyInstallment: 150,
    targetDays: 80,
    totalPaid: 0,
  });

  const txs = [
    makeTx({
      id: 'p1',
      loanId: 'l1',
      borrowerId: 'b1',
      amount: 100,
      txDate: '2026-09-13', // Sunday! b2 is off-day, b1 is scheduled
      txTime: '09:00',
      dayNumber: 6,
      createdAt: '2026-09-13T09:00:00Z',
    }),
  ];

  const dStats = computeDailyAnalytics([l1, l2], txs, '2026-09-13', [b1, b2], sAll7);
  assert.equal(dStats.totalCollected, 100);
  assert.equal(dStats.scheduledBorrowerCount, 1); // b2 off-day on Sunday!
  assert.equal(dStats.paidBorrowerCount, 1);
  assert.equal(dStats.pendingBorrowerCount, 0);

  const monthWin = getPeriodWindow('MONTH', '2026-09-13', 0, 'en');
  const mStats = computePeriodAnalytics([l1, l2], txs, monthWin);
  assert.equal(mStats.dailyLoansIssuedCount, 2);
  assert.equal(mStats.dailyGiven, 20000);
  assert.equal(mStats.dailyReturned, 100);
  assert.equal(mStats.issuedProfit, 3200);

  const todayCard = computeTodaySummaryCard([l1, l2], txs, '2026-09-13', 'en');
  assert.equal(todayCard.collection, 100);
  const weekCard = computeCurrentWeekSummary([l1, l2], txs, '2026-09-12', 'en');
  assert.equal(weekCard.principal, 20000);
  const nextWeekCard = computeCurrentWeekSummary([l1, l2], txs, '2026-09-13', 'en');
  assert.equal(nextWeekCard.collection, 100);

  const trend = buildAnalyticsTrend([l1, l2], txs, 'MONTH', '2026-09-13', 0, 2, 'en');
  assert.equal(trend.length, 2);
});

test('buildBackupReportHtml renders Daily Vasool Book HTML with category sheets & wraps >15 payments', () => {
  const settings = makeSettings({ defaultExcludedDays: [0] });
  const b1 = makeBorrower({
    id: 'b1',
    name: 'Murugan',
    secondName: 'Selvi',
    area: 'Gandhi Road',
  });
  const loan = makeDailyLoan({
    id: 'l_wrap',
    borrowerId: 'b1',
    requestedAmount: 10000,
    totalPayable: 10000,
    totalPaid: 1600,
  });

  // 16 payments -> wraps to row pair 1 (15) + pair 2 (1)
  const payments = Array.from({ length: 16 }, (_, idx) => {
    const dayStr = String(idx + 8).padStart(2, '0');
    return makeTx({
      id: `tx_${idx}`,
      loanId: loan.id,
      borrowerId: b1.id,
      amount: 100,
      txDate: `2026-09-${dayStr}`,
      txTime: '09:00',
      dayNumber: idx + 1,
      createdAt: `2026-09-${dayStr}T09:00:00Z`,
    });
  });

  const html = buildBackupReportHtml({
    settings,
    authEmail: 'owner@gmail.com',
    authName: 'Owner',
    categories: DEFAULT_DC_CATEGORIES,
    borrowers: [b1],
    loans: [loan],
    transactions: payments,
    anchorIso: '2026-09-25',
    generatedAtText: '25/09/26 · 7:00 PM',
  });

  assert.ok(html.includes('Daily Vasool Book'));
  assert.equal(html.includes('VGS'), false);
  assert.ok(html.includes('100 Days'));
  assert.ok(html.includes('cont. 16–16'));
  assert.ok(html.includes('Murugan'));
  assert.ok(html.includes('Gandhi Road'));
});

test('auditLogMath tracks 30-day trash expiry and old -> new diffs for Daily transactions and loans', () => {
  const deletedAt = '2026-12-01T10:00:00.000Z';
  const expiresAt = computeTrashExpiryIso(deletedAt);
  assert.equal(expiresAt, '2026-12-31T10:00:00.000Z');
  assert.equal(getTrashDaysRemaining(expiresAt, '2026-12-01T10:00:00.000Z'), 30);

  const txChanges = buildTransactionEditChanges(
    { type: 'PAYMENT', amount: 100, txDate: '2026-12-01', txTime: '09:00', note: 'Cash' },
    { type: 'PAYMENT', amount: 200, txDate: '2026-12-02', txTime: '09:00', note: 'GPay' },
    '₹'
  );
  assert.equal(txChanges.length, 3);
  assert.ok(buildChangesSummary(txChanges).includes('₹100 → ₹200'));

  const loanChanges = buildLoanEditChanges(
    {
      loanType: 'DAILY',
      categoryName: '100 Days',
      requestedAmount: 10000,
      upfrontDeduction: 1200,
      dailyInstallment: 100,
      targetDays: 100,
      totalPayable: 10000,
      interestRatePercent: 0,
      monthlyInterestAmount: 0,
      monthlyDueDay: 1,
      startDate: '2026-12-01',
      notes: '',
    },
    {
      loanType: 'DAILY',
      categoryName: '80 Days',
      requestedAmount: 10000,
      upfrontDeduction: 0,
      dailyInstallment: 150,
      targetDays: 80,
      totalPayable: 12000,
      interestRatePercent: 0,
      monthlyInterestAmount: 0,
      monthlyDueDay: 1,
      startDate: '2026-12-01',
      notes: 'Updated',
    },
    '₹'
  );
  assert.ok(loanChanges.some((c) => c.field === 'Category'));
});

test('pdfReminderMath formats Option C notifications cleanly', () => {
  const neverTa = computePdfReminderContent('ta', null, new Date(2026, 11, 13, 19, 30));
  assert.ok(neverTa.title.includes('PDF'));
  const lastDownload = new Date(2026, 11, 6, 10, 0, 0).toISOString();
  const dueEn = computePdfReminderContent('en', lastDownload, new Date(2026, 11, 13, 19, 30));
  assert.equal(dueEn.title, 'All-Time PDF Backup Due');
  assert.equal(computeNextPdfReminderDates(lastDownload, new Date(2026, 11, 6, 11, 0, 0)).length, 4);
});

test('Option C routeOrder prioritizes explicit order, learns median time-of-day, pushes down, and moves paid below pending', () => {
  const bRavi = makeBorrower({ id: 'b_ravi', name: 'Ravi', routeOrder: 2 });
  const bAnand = makeBorrower({ id: 'b_anand', name: 'Anand', routeOrder: 1 });
  const bBala = makeBorrower({ id: 'b_bala', name: 'Bala', routeOrder: null });

  const lRavi = makeDailyLoan({ id: 'l_ravi', borrowerId: 'b_ravi' });
  const lAnand = makeDailyLoan({ id: 'l_anand', borrowerId: 'b_anand' });
  const lBala = makeDailyLoan({ id: 'l_bala', borrowerId: 'b_bala' });

  const items = [
    {
      loan: lRavi,
      borrower: bRavi,
      txs: [],
      progress: computeLoanProgress(lRavi, [], '2026-09-14', []),
    },
    {
      loan: lAnand,
      borrower: bAnand,
      txs: [
        makeTx({
          id: 'tx_a',
          loanId: lAnand.id,
          borrowerId: 'b_anand',
          amount: 100,
          txDate: '2026-09-14',
          txTime: '08:30',
          dayNumber: 7,
          createdAt: '2026-09-14T08:30:00Z',
        }),
      ],
      progress: computeLoanProgress(
        lAnand,
        [
          makeTx({
            id: 'tx_a',
            loanId: lAnand.id,
            borrowerId: 'b_anand',
            amount: 100,
            txDate: '2026-09-14',
            txTime: '08:30',
            dayNumber: 7,
            createdAt: '2026-09-14T08:30:00Z',
          }),
        ],
        '2026-09-14',
        []
      ),
    },
    {
      loan: lBala,
      borrower: bBala,
      txs: [],
      progress: computeLoanProgress(lBala, [], '2026-09-14', []),
    },
  ];

  const sorted = sortRouteItems(
    items,
    [lRavi, lAnand, lBala],
    items.flatMap((i) => i.txs),
    ['b_ravi'] // push Ravi to bottom of pending!
  );
  // Pending: Bala first (since Ravi is pushed to bottom), then Ravi. Paid: Anand
  assert.deepEqual(
    sorted.pending.map((i) => i.borrower?.id),
    ['b_bala', 'b_ravi']
  );
  assert.deepEqual(
    sorted.paid.map((i) => i.borrower?.id),
    ['b_anand']
  );

  // Save sequence for 2026-09-14: Bala paid at 08:00, Anand paid at 08:30, Ravi did not pay -> Ravi stays first, Bala moves before Anand
  const seqTxs = [
    ...items.flatMap((i) => i.txs),
    makeTx({
      id: 'tx_bala',
      loanId: 'l_bala',
      borrowerId: 'b_bala',
      amount: 100,
      txDate: '2026-09-14',
      txTime: '08:00',
      dayNumber: 7,
      createdAt: '2026-09-14T08:00:00Z',
    }),
  ];
  const nextSeq = computeDateSequenceRouteOrder(
    ['b_ravi', 'b_anand', 'b_bala'],
    '2026-09-14',
    seqTxs,
    new Set(['l_ravi', 'l_anand', 'l_bala'])
  );
  assert.deepEqual(nextSeq, ['b_ravi', 'b_bala', 'b_anand']);
});

test('orderChangesForApply orders UPSERT parent-first and DELETE child-first', () => {
  const mkChange = (
    entityType: SyncRemoteChange['entityType'],
    action: SyncRemoteChange['action'],
    serverSeq: number
  ): SyncRemoteChange => ({
    entityType,
    entityId: `${entityType.toLowerCase()}_${serverSeq}`,
    action,
    payload: {},
    serverSeq,
    syncEpoch: 1,
    sourceDeviceId: 'dev_2',
    sourceDeviceName: 'Pixel 8',
    clientUpdatedAt: '2026-12-20T10:00:00.000Z',
  });

  const { upserts, deletes } = orderChangesForApply([
    mkChange('TRANSACTION', 'UPSERT', 1),
    mkChange('LOAN', 'UPSERT', 2),
    mkChange('BORROWER', 'UPSERT', 3),
    mkChange('CATEGORY', 'UPSERT', 4),
    mkChange('BORROWER', 'DELETE', 5),
    mkChange('TRANSACTION', 'DELETE', 6),
    mkChange('LOAN', 'DELETE', 7),
  ]);

  assert.deepEqual(
    upserts.map((c) => c.entityType),
    ['CATEGORY', 'BORROWER', 'LOAN', 'TRANSACTION']
  );
  assert.deepEqual(
    deletes.map((c) => c.entityType),
    ['TRANSACTION', 'LOAN', 'BORROWER']
  );
});

test('filterExternalSyncChanges excludes own device echo and collects unique external device names', () => {
  const changes: SyncRemoteChange[] = [
    {
      entityType: 'BORROWER',
      entityId: 'b1',
      action: 'UPSERT',
      payload: {},
      serverSeq: 1,
      syncEpoch: 1,
      sourceDeviceId: 'phone_1',
      sourceDeviceName: 'Redmi Note 12',
      clientUpdatedAt: '2026-12-20T10:00:00.000Z',
    },
    {
      entityType: 'TRANSACTION',
      entityId: 't1',
      action: 'UPSERT',
      payload: {},
      serverSeq: 2,
      syncEpoch: 1,
      sourceDeviceId: 'phone_2',
      sourceDeviceName: 'Samsung Galaxy A54',
      clientUpdatedAt: '2026-12-20T10:01:00.000Z',
    },
    {
      entityType: 'TRANSACTION',
      entityId: 't2',
      action: 'UPSERT',
      payload: {},
      serverSeq: 3,
      syncEpoch: 1,
      sourceDeviceId: 'phone_2',
      sourceDeviceName: 'Samsung Galaxy A54',
      clientUpdatedAt: '2026-12-20T10:02:00.000Z',
    },
  ];

  const filtered = filterExternalSyncChanges(changes, 'phone_1');
  assert.equal(filtered.externalChanges.length, 2);
  assert.deepEqual(filtered.sourceDeviceNames, ['Samsung Galaxy A54']);
});

test('detectLoanSyncConflict flags overpayments and renewal settlement conflicts', () => {
  const overpaidMsg = detectLoanSyncConflict(
    {
      id: 'l1',
      loanType: 'DAILY',
      totalPayable: 10000,
      totalPaid: 10200,
      status: 'COMPLETED',
      settledByLoanId: null,
    },
    [],
    '₹'
  );
  assert.ok(overpaidMsg && overpaidMsg.includes('Overpayment'));

  const renewalMsg = detectLoanSyncConflict(
    {
      id: 'l2',
      loanType: 'DAILY',
      totalPayable: 10000,
      totalPaid: 5000,
      status: 'SETTLED',
      settledByLoanId: 'l3',
    },
    [
      makeTx({
        id: 't_settle',
        type: 'SETTLED_BY_RENEWAL',
        amount: 5000,
        createdAt: '2026-12-20T10:00:00.000Z',
      }),
      makeTx({
        id: 't_late_pay',
        type: 'PAYMENT',
        amount: 500,
        createdAt: '2026-12-20T10:01:00.000Z',
      }),
    ],
    '₹'
  );
  assert.ok(renewalMsg && renewalMsg.includes('settled by renewal'));

  const cleanMsg = detectLoanSyncConflict(
    {
      id: 'l4',
      loanType: 'DAILY',
      totalPayable: 10000,
      totalPaid: 2000,
      status: 'ACTIVE',
      settledByLoanId: null,
    },
    [
      makeTx({
        id: 't_ok',
        type: 'PAYMENT',
        amount: 2000,
        createdAt: '2026-12-20T09:00:00.000Z',
      }),
    ],
    '₹'
  );
  assert.equal(cleanMsg, null);
});
