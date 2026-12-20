import { getTranslations } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  AppLanguage,
  AppSettings,
  Borrower,
  DcCategory,
  Loan,
  LoanTransaction,
} from '../types/domain';
import {
  computeCurrentWeekSummary,
  computePeriodAnalytics,
  PeriodWindow,
} from './analyticsMath';
import {
  formatBorrowerDisplayName,
  formatCollectionSchedule,
  formatCurrency,
  isoToDmy,
  parsePhoneNumbers,
  roundMoney,
  toIsoDate,
} from './format';
import {
  computeDailySummaryByCategory,
  computeMonthlyLoanProgress,
  DEFAULT_DC_CATEGORIES,
  getDailyTransactionDayNumber,
  getEffectiveExcludedDays,
  splitDailyCollectionsByTerm,
} from './loanMath';

const SLOTS_PER_ROW = 15;

export type PdfReportGranularity = 'WEEK' | 'MONTH' | 'YEAR' | 'ALL';

export interface PdfReportPeriod {
  granularity: PdfReportGranularity;
  window: PeriodWindow;
}

export interface PdfReportInput {
  settings: AppSettings;
  authEmail?: string;
  authName?: string;
  categories?: DcCategory[];
  borrowers: Borrower[];
  loans: Loan[];
  transactions: LoanTransaction[];
  period?: PdfReportPeriod;
  anchorIso?: string;
  generatedAtText?: string;
}

interface PdfLabels {
  docSubtitle: string;
  periodBadgeLabel: string;
  allTimeLabel: string;
  generatedLabel: string;
  googleUserLabel: string;
  googleAccountLabel: string;
  offlineLabel: string;
  section1Title: string;
  kpiBorrowers: string;
  kpiBorrowersSub: (daily: number, monthly: number) => string;
  kpiActiveAdappu: string;
  kpiActiveAdappuSub: (magimai: string, cashHanded: string) => string;
  kpiPeriodAdappu: (label: string) => string;
  kpiYetToReceive: string;
  kpiYetToReceiveSub: (daily: string, monthlyPrincipal: string, monthlyInt: string) => string;
  kpiAllTimeAdappu: string;
  kpiAllTimeAdappuSub: (count: number) => string;
  kpiPeriodReceivable: string;
  kpiPeriodReceivableSub: (count: number, profit: string) => string;
  kpiAllTimeVasool: string;
  kpiAllTimeVasoolSub: (daily: string, monthly: string) => string;
  kpiPeriodVasool: (label: string) => string;
  kpiCurrentWeek: (range: string) => string;
  kpiPeriodBalance: (range: string) => string;
  kpiCurrentWeekSub: (adappu: string, vasool: string) => string;
  dailyCategoryTitle: string;
  colCategory: string;
  colLoans: string;
  section2Title: string;
  colIndex: string;
  colBorrowerNames: string;
  colPhones: string;
  colSchedule: string;
  colNotes: string;
  colActiveCount: string;
  colPending: string;
  monthlyDueDayBadge: (day: number) => string;
  plusInterest: (amt: string) => string;
  noBorrowers: string;
  section3Title: string;
  section3FilteredHint: (range: string) => string;
  legendRow1: string;
  legendRow2: string;
  legendPostTerm: string;
  legendWrap: string;
  categorySummaryMeta: (loansCount: number, givenCount: number, adappu: string, paid: string, rem: string) => string;
  givenBanner: (date: string) => string;
  givenLoansCount: (count: number) => string;
  colName1: string;
  colName2: string;
  colAdappu: string;
  colToPay: string;
  colPaid: string;
  colRem: string;
  contSlots: (start: number, end: number) => string;
  totalGivenRow: (date: string) => string;
  termSplitSummary: (inTerm: string, postTerm: string) => string;
  periodTermSplitSummary: (periodTotal: string, inTerm: string, postTerm: string) => string;
  noActiveDailyLoans: string;
  monthlySectionTitle: string;
  colBorrower: string;
  colGivenDate: string;
  colDueDay: string;
  colPrincipal: string;
  colRate: string;
  colMonthsElapsed: string;
  colTotalIntDue: string;
  colIntPaid: string;
  periodPaidSub: (amt: string) => string;
  colPendingInt: string;
  colPrincipalRem: string;
  monthlyRateValue: (pct: number, amt: string) => string;
  monthlyMonthsValue: (count: number) => string;
  dueDayNth: (day: number) => string;
  monthlyTotalRow: string;
  noActiveMonthlyLoans: string;
  footerText: string;
}

function getPdfLabels(language: AppLanguage): PdfLabels {
  if (language === 'ta') {
    return {
      docSubtitle: 'தினசரி வசூல் புக் — முழு கணக்கு அறிக்கை (ஆஃப்லைன் PDF காப்பு)',
      periodBadgeLabel: 'காலம்',
      allTimeLabel: 'எல்லா காலமும்',
      generatedLabel: 'உருவாக்கியது',
      googleUserLabel: 'பயனர்',
      googleAccountLabel: 'Google கணக்கு',
      offlineLabel: 'ஆஃப்லைன்',
      section1Title: 'பிரிவு 1 · மொத்த சுருக்கம்',
      kpiBorrowers: 'கடன் பெற்றவர்கள்',
      kpiBorrowersSub: (daily, monthly) => `நடப்பு தினசரி: ${daily} · நடப்பு மாதம்: ${monthly}`,
      kpiActiveAdappu: 'நடப்பு அடப்பு',
      kpiActiveAdappuSub: (magimai, cashHanded) => `வட்டி கழிவு: ${magimai} · கையில் கொடுத்தது: ${cashHanded}`,
      kpiPeriodAdappu: (label) => `கொடுத்த அடப்பு (${label})`,
      kpiYetToReceive: 'பட்டி பாக்கி',
      kpiYetToReceiveSub: (daily, monthlyPrincipal, monthlyInt) =>
        `தினசரி: ${daily} · மாத அசல்: ${monthlyPrincipal} + வட்டி ${monthlyInt}`,
      kpiAllTimeAdappu: 'மொத்த அடப்பு (எல்லா காலமும்)',
      kpiAllTimeAdappuSub: (count) => `மொத்தம் ${count} கடன்கள்`,
      kpiPeriodReceivable: 'மொத்த தொகை (காலம்)',
      kpiPeriodReceivableSub: (count, profit) => `${count} புதிய கடன்கள் · லாபம்: ${profit}`,
      kpiAllTimeVasool: 'மொத்த வசூல் (எல்லா காலமும்)',
      kpiAllTimeVasoolSub: (daily, monthly) => `தினசரி: ${daily} · மாதம்: ${monthly}`,
      kpiPeriodVasool: (label) => `வசூல் (${label})`,
      kpiCurrentWeek: (range) => `இந்த வாரம் (${range})`,
      kpiPeriodBalance: (range) => `வரவு / பற்று (${range})`,
      kpiCurrentWeekSub: (adappu, vasool) => `அடப்பு: ${adappu} · வசூல்: ${vasool}`,
      dailyCategoryTitle: 'தினசரி கடன் வகை வாரியான நடப்பு சுருக்கம்',
      colCategory: 'கடன் வகை',
      colLoans: 'கடன்கள்',
      section2Title: 'பிரிவு 2 · வாடிக்கையாளர்கள் பட்டியல்',
      colIndex: '#',
      colBorrowerNames: 'பெயர் 1 & பெயர் 2',
      colPhones: 'தொலைபேசி',
      colSchedule: 'வசூல் அட்டவணை',
      colNotes: 'முகவரி / குறிப்பு',
      colActiveCount: 'நடப்பு',
      colPending: 'பாக்கி',
      monthlyDueDayBadge: (day) => `மாதம் (${day}ம் நாள்)`,
      plusInterest: (amt) => `+ வட்டி ${amt}`,
      noBorrowers: 'இந்த கால அளவில் வாடிக்கையாளர்கள் இல்லை.',
      section3Title: 'பிரிவு 3 · நடப்பு தினசரி கடன் அட்டவணை (வகை → கொடுத்த தேதி)',
      section3FilteredHint: (range) =>
        `${range} காலத்தில் கொடுத்த கடன்கள் அல்லது வசூல் பெற்ற கடன்கள் (இந்த காலத்தின் வசூல் மட்டும் காட்டப்பட்டுள்ளது)`,
      legendRow1: 'மேல் வரி: வசூல் கொடுத்த தேதி',
      legendRow2: 'கீழ் வரி: பெயர் 1, பெயர் 2, அடப்பு, மொத்த தொகை, பெற்றது, பாக்கி & வசூல் தொகை',
      legendPostTerm: 'ஆரஞ்சு = இலக்கு நாட்களுக்குப் பின் (நிப்பு வசூல்)',
      legendWrap: `${SLOTS_PER_ROW}-க்கு மேல்: அடுத்த வரியில் தொடரும்`,
      categorySummaryMeta: (loansCount, givenCount, adappu, paid, rem) =>
        `${loansCount} நடப்பு கடன்கள் (${givenCount} தேதிகள்) · அடப்பு: ${adappu} · பெற்றது: ${paid} · பாக்கி: ${rem}`,
      givenBanner: (date) => `கொடுத்த தேதி : ${date}`,
      givenLoansCount: (count) => `${count} நடப்பு தினசரி கடன்கள்`,
      colName1: 'பெயர் 1',
      colName2: 'பெயர் 2',
      colAdappu: 'அடப்பு',
      colToPay: 'மொத்த தொகை',
      colPaid: 'பெற்றது',
      colRem: 'பாக்கி',
      contSlots: (start, end) => `தொடர்ச்சி ${start}–${end}`,
      totalGivenRow: (date) => `மொத்தம் (${date})`,
      termSplitSummary: (inTerm, postTerm) => `நடப்பு வசூல்: ${inTerm} · நிப்பு வசூல்: ${postTerm}`,
      periodTermSplitSummary: (periodTotal, inTerm, postTerm) =>
        `இந்த கால வசூல்: ${periodTotal} (நடப்பு: ${inTerm} · நிப்பு: ${postTerm})`,
      noActiveDailyLoans: 'இந்த கால அளவில் நடப்பு தினசரி கடன்கள் இல்லை.',
      monthlySectionTitle: 'நடப்பு மாத வட்டி கடன்கள்',
      colBorrower: 'வாடிக்கையாளர்',
      colGivenDate: 'கொடுத்த தேதி',
      colDueDay: 'மாத தேதி',
      colPrincipal: 'அசல்',
      colRate: 'வட்டி',
      colMonthsElapsed: 'கடந்த மாதங்கள்',
      colTotalIntDue: 'மொத்த வட்டி',
      colIntPaid: 'பெற்ற வட்டி',
      periodPaidSub: (amt) => `இந்த காலம்: ${amt}`,
      colPendingInt: 'வரவேண்டிய வட்டி',
      colPrincipalRem: 'அசல் பாக்கி',
      monthlyRateValue: (pct, amt) => `${pct}% (${amt}/மாதம்)`,
      monthlyMonthsValue: (count) => `${count} மாதம்`,
      dueDayNth: (day) => `${day}ம் நாள்`,
      monthlyTotalRow: 'மாத வட்டி மொத்தம்',
      noActiveMonthlyLoans: 'இந்த கால அளவில் நடப்பு மாத வட்டி கடன்கள் இல்லை.',
      footerText: 'தினசரி வசூல் புக் · ஆஃப்லைன் PDF காப்பு · சுருக்கம், வாடிக்கையாளர்கள், வகை→தேதி அட்டவணை & மாத வட்டி',
    };
  }

  return {
    docSubtitle: 'Daily Vasool Book — Complete Backup Report (Offline PDF Backup)',
    periodBadgeLabel: 'Period',
    allTimeLabel: 'All-Time',
    generatedLabel: 'Generated',
    googleUserLabel: 'User',
    googleAccountLabel: 'Google Account',
    offlineLabel: 'Offline',
    section1Title: 'Section 1 · Executive Summary',
    kpiBorrowers: 'Borrowers',
    kpiBorrowersSub: (daily, monthly) => `Active Daily: ${daily} · Active Monthly: ${monthly}`,
    kpiActiveAdappu: 'Active Adappu',
    kpiActiveAdappuSub: (magimai, cashHanded) => `Interest Deducted: ${magimai} · Cash Handed: ${cashHanded}`,
    kpiPeriodAdappu: (label) => `Adappu (${label})`,
    kpiYetToReceive: 'Yet to Receive',
    kpiYetToReceiveSub: (daily, monthlyPrincipal, monthlyInt) =>
      `Daily: ${daily} · Monthly Principal: ${monthlyPrincipal} + Int ${monthlyInt}`,
    kpiAllTimeAdappu: 'All-Time Adappu',
    kpiAllTimeAdappuSub: (count) => `Across ${count} total loans`,
    kpiPeriodReceivable: 'Total Receivable (Period)',
    kpiPeriodReceivableSub: (count, profit) => `${count} new loans · Profit: ${profit}`,
    kpiAllTimeVasool: 'All-Time Vasool',
    kpiAllTimeVasoolSub: (daily, monthly) => `Daily: ${daily} · Monthly: ${monthly}`,
    kpiPeriodVasool: (label) => `Vasool (${label})`,
    kpiCurrentWeek: (range) => `Current Week (${range})`,
    kpiPeriodBalance: (range) => `Balance (${range})`,
    kpiCurrentWeekSub: (adappu, vasool) => `Adappu: ${adappu} · Vasool: ${vasool}`,
    dailyCategoryTitle: 'Daily Category Active Loan Summary',
    colCategory: 'Category',
    colLoans: 'Loans',
    section2Title: 'Section 2 · Borrower Master Directory',
    colIndex: '#',
    colBorrowerNames: 'Name 1 & Name 2',
    colPhones: 'Phone(s)',
    colSchedule: 'Collection Schedule',
    colNotes: 'Address / Notes',
    colActiveCount: 'Active',
    colPending: 'Pending',
    monthlyDueDayBadge: (day) => `Monthly (Day ${day})`,
    plusInterest: (amt) => `+ Int ${amt}`,
    noBorrowers: 'No borrowers found for this period.',
    section3Title: 'Section 3 · Active Daily Loan Sheets — Grouped by Category & Given Date',
    section3FilteredHint: (range) =>
      `Includes active loans given or receiving collections within ${range} (slots show payments within this period)`,
    legendRow1: 'Row 1 (Top): Payment Date',
    legendRow2: 'Row 2 (Bottom): Name 1, Name 2, Adappu, To Pay, Paid, Remaining & Daily Payment Amount',
    legendPostTerm: 'Orange = Post-Term (> Target Days / Nippu)',
    legendWrap: `> ${SLOTS_PER_ROW} Payments: Wraps onto next Date/Amount pair`,
    categorySummaryMeta: (loansCount, givenCount, adappu, paid, rem) =>
      `${loansCount} Active Loans (${givenCount} dates) · Adappu: ${adappu} · Received: ${paid} · Remaining: ${rem}`,
    givenBanner: (date) => `Given : ${date}`,
    givenLoansCount: (count) => `${count} Active Daily Loan${count === 1 ? '' : 's'}`,
    colName1: 'Name 1',
    colName2: 'Name 2',
    colAdappu: 'Adappu',
    colToPay: 'To Pay',
    colPaid: 'Paid',
    colRem: 'Rem',
    contSlots: (start, end) => `cont. ${start}–${end}`,
    totalGivenRow: (date) => `Total (Given ${date})`,
    termSplitSummary: (inTerm, postTerm) => `In-Term (Nadapu): ${inTerm} · Post-Term (Nippu): ${postTerm}`,
    periodTermSplitSummary: (periodTotal, inTerm, postTerm) =>
      `Period Vasool: ${periodTotal} (Nadapu: ${inTerm} · Nippu: ${postTerm})`,
    noActiveDailyLoans: 'No active daily loans found for this period.',
    monthlySectionTitle: 'Monthly Interest Loans — Active',
    colBorrower: 'Borrower',
    colGivenDate: 'Given Date',
    colDueDay: 'Due Day',
    colPrincipal: 'Principal',
    colRate: 'Rate',
    colMonthsElapsed: 'Months Elapsed',
    colTotalIntDue: 'Total Int Due',
    colIntPaid: 'Int Paid',
    periodPaidSub: (amt) => `Period: ${amt}`,
    colPendingInt: 'Pending Int',
    colPrincipalRem: 'Principal Rem',
    monthlyRateValue: (pct, amt) => `${pct}% (${amt}/mo)`,
    monthlyMonthsValue: (count) => `${count} mos`,
    dueDayNth: (day) => `Day ${day}`,
    monthlyTotalRow: 'Monthly Total',
    noActiveMonthlyLoans: 'No active monthly interest loans found for this period.',
    footerText: 'Daily Vasool Book · Offline PDF Backup · Summary, Borrowers, Category→Date Sheets & Monthly Loans',
  };
}

export function escapeHtml(raw: string | number | null | undefined): string {
  const s = String(raw ?? '');
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPlainNumber(amount: number): string {
  const rounded = roundMoney(amount);
  const hasDecimals = Math.abs(rounded - Math.round(rounded)) > 0.001;
  return rounded.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

function formatDayMonthShort(isoDate: string): string {
  const dmy = isoToDmy(isoDate, '/');
  const parts = dmy.split('/');
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return dmy;
}

function formatGeneratedStamp(isoDate: string): string {
  const now = new Date();
  const hh = now.getHours();
  const min = String(now.getMinutes()).padStart(2, '0');
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${isoToDmy(isoDate, '/')} · ${h12}:${min} ${period}`;
}

function formatPeriodDisplay(period: PdfReportPeriod | undefined, allLabel: string): string {
  if (!period || period.granularity === 'ALL') {
    return allLabel;
  }
  const { startIso, endIso, label } = period.window;
  if (period.granularity === 'WEEK') {
    return label;
  }
  return `${label} (${isoToDmy(startIso, '/')} – ${isoToDmy(endIso, '/')})`;
}

/**
 * Render the complete offline PDF HTML report using the exact current app language
 * (`settings.language`: 'en' or 'ta'), covering Sections 1–3 only (no Section 4).
 */
export function buildBackupReportHtml(input: PdfReportInput): string {
  const {
    settings,
    authEmail,
    authName,
    categories,
    borrowers,
    loans,
    transactions,
    period,
  } = input;

  const effectiveCategories =
    categories && categories.length > 0 ? categories : DEFAULT_DC_CATEGORIES;

  const lang = settings.language;
  const t = getTranslations(lang);
  const L = getPdfLabels(lang);
  const sym = settings.currencySymbol || '₹';
  const todayIso = input.anchorIso || toIsoDate();
  const generatedText = input.generatedAtText || formatGeneratedStamp(todayIso);
  const nameText = (authName || '').trim();
  const emailText = (authEmail || settings.backupEmail || '').trim() || L.offlineLabel;

  const isFiltered = Boolean(period && period.granularity !== 'ALL');
  const startIso = period?.window.startIso || '';
  const endIso = period?.window.endIso || '';
  const periodDisplayText = formatPeriodDisplay(period, L.allTimeLabel);

  const txByLoan = new Map<string, LoanTransaction[]>();
  const periodTxByLoan = new Map<string, LoanTransaction[]>();
  for (const tx of transactions) {
    const allList = txByLoan.get(tx.loanId) || [];
    allList.push(tx);
    txByLoan.set(tx.loanId, allList);

    if (!isFiltered || (tx.txDate >= startIso && tx.txDate <= endIso)) {
      const pList = periodTxByLoan.get(tx.loanId) || [];
      pList.push(tx);
      periodTxByLoan.set(tx.loanId, pList);
    }
  }

  const borrowerMap = new Map(borrowers.map((b) => [b.id, b]));

  const isDateInPeriod = (iso: string) =>
    !isFiltered || (iso >= startIso && iso <= endIso);

  // Active Daily Loans (Option A: given in period OR received payments in period)
  const activeDailyLoans = loans.filter((l) => {
    if (l.status !== 'ACTIVE' || l.loanType === 'MONTHLY_INTEREST') return false;
    if (!isFiltered) return true;
    if (isDateInPeriod(l.startDate)) return true;
    const pTxs = periodTxByLoan.get(l.id) || [];
    return pTxs.some((tx) => tx.type === 'PAYMENT' && tx.amount > 0);
  });

  // Active Monthly Interest Loans (Option A: given in period OR received interest/principal in period)
  const activeMonthlyLoans = loans
    .filter((l) => {
      if (l.status !== 'ACTIVE' || l.loanType !== 'MONTHLY_INTEREST') return false;
      if (!isFiltered) return true;
      if (isDateInPeriod(l.startDate)) return true;
      const pTxs = periodTxByLoan.get(l.id) || [];
      return pTxs.some(
        (tx) =>
          (tx.type === 'INTEREST_PAYMENT' || tx.type === 'PRINCIPAL_RETURN') &&
          tx.amount > 0
      );
    })
    .sort((a, b) => a.monthlyDueDay - b.monthlyDueDay);

  const monthlyProgressByLoan = new Map(
    activeMonthlyLoans.map((l) => [
      l.id,
      computeMonthlyLoanProgress(l, txByLoan.get(l.id) || [], todayIso),
    ])
  );

  const dailySummary = computeDailySummaryByCategory(
    activeDailyLoans,
    effectiveCategories
  );
  const currentWeek = computeCurrentWeekSummary(loans, transactions, todayIso, lang);
  const periodStats =
    isFiltered && period ? computePeriodAnalytics(loans, transactions, period.window) : null;

  let monthlyPrincipalRemTotal = 0;
  let monthlyPendingIntTotal = 0;
  let monthlyTotalIntDue = 0;
  let monthlyIntPaidTotal = 0;
  for (const loan of activeMonthlyLoans) {
    const prog = monthlyProgressByLoan.get(loan.id);
    if (!prog) continue;
    monthlyPrincipalRemTotal = roundMoney(monthlyPrincipalRemTotal + prog.principalRemaining);
    monthlyPendingIntTotal = roundMoney(monthlyPendingIntTotal + prog.pendingInterestTotal);
    monthlyTotalIntDue = roundMoney(monthlyTotalIntDue + prog.totalInterestDue);
    monthlyIntPaidTotal = roundMoney(monthlyIntPaidTotal + prog.interestPaidTotal);
  }

  const totalYetToReceive = roundMoney(
    dailySummary.totalRemaining + monthlyPrincipalRemTotal + monthlyPendingIntTotal
  );

  // Borrowers included (all when ALL, or matching active/period activity when filtered)
  const visibleBorrowers = (() => {
    if (!isFiltered) return borrowers;
    const ids = new Set<string>();
    for (const l of activeDailyLoans) ids.add(l.borrowerId);
    for (const l of activeMonthlyLoans) ids.add(l.borrowerId);
    for (const l of loans) {
      if (isDateInPeriod(l.startDate)) ids.add(l.borrowerId);
    }
    for (const list of periodTxByLoan.values()) {
      for (const tx of list) {
        if (tx.type !== 'MISSED') ids.add(tx.borrowerId);
      }
    }
    return borrowers.filter((b) => ids.has(b.id));
  })();

  // Executive KPIs (All-Time vs Selected Period)
  let kpiAdappuLbl = L.kpiActiveAdappu;
  let kpiAdappuVal = 0;
  let kpiAdappuSub = '';
  let kpiFourthLbl = L.kpiAllTimeAdappu;
  let kpiFourthVal = 0;
  let kpiFourthSub = '';
  let kpiVasoolLbl = L.kpiAllTimeVasool;
  let kpiVasoolVal = 0;
  let kpiVasoolSub = '';
  let kpiBalanceLbl = L.kpiCurrentWeek(currentWeek.window.label);
  let kpiBalanceNet = roundMoney(currentWeek.collection - currentWeek.principal);
  let kpiBalanceSub = L.kpiCurrentWeekSub(
    formatCurrency(currentWeek.principal, sym),
    formatCurrency(currentWeek.collection, sym)
  );

  if (isFiltered && periodStats && period) {
    kpiAdappuLbl = L.kpiPeriodAdappu(period.window.label);
    kpiAdappuVal = periodStats.totalGiven;
    kpiAdappuSub = L.kpiActiveAdappuSub(
      formatCurrency(periodStats.totalUpfrontCut, sym),
      formatCurrency(periodStats.totalCashHanded, sym)
    );

    kpiFourthLbl = L.kpiPeriodReceivable;
    kpiFourthVal = periodStats.totalReceivable;
    kpiFourthSub = L.kpiPeriodReceivableSub(
      periodStats.loansIssuedCount,
      formatCurrency(periodStats.totalProfit, sym)
    );

    kpiVasoolLbl = L.kpiPeriodVasool(period.window.label);
    kpiVasoolVal = periodStats.totalReturned;
    const periodMonthlyTotal = roundMoney(
      periodStats.monthlyInterestReturned + periodStats.monthlyPrincipalReturned
    );
    kpiVasoolSub = L.kpiAllTimeVasoolSub(
      formatCurrency(periodStats.dailyReturned, sym),
      formatCurrency(periodMonthlyTotal, sym)
    );

    kpiBalanceLbl = L.kpiPeriodBalance(period.window.label);
    kpiBalanceNet = roundMoney(periodStats.totalReturned - periodStats.totalGiven);
    kpiBalanceSub = L.kpiCurrentWeekSub(
      formatCurrency(periodStats.totalGiven, sym),
      formatCurrency(periodStats.totalReturned, sym)
    );
  } else {
    let activeAdappu = 0;
    let activeMagimai = 0;
    let activeCashHanded = 0;
    let allTimeAdappu = 0;
    let allTimeDailyVasool = 0;
    let allTimeMonthlyVasool = 0;

    for (const loan of loans) {
      allTimeAdappu = roundMoney(allTimeAdappu + loan.requestedAmount);
      if (loan.loanType === 'MONTHLY_INTEREST') {
        allTimeMonthlyVasool = roundMoney(allTimeMonthlyVasool + loan.totalPaid);
      } else {
        allTimeDailyVasool = roundMoney(allTimeDailyVasool + loan.totalPaid);
      }
      if (loan.status === 'ACTIVE') {
        activeAdappu = roundMoney(activeAdappu + loan.requestedAmount);
        activeMagimai = roundMoney(activeMagimai + loan.upfrontDeduction);
        activeCashHanded = roundMoney(activeCashHanded + loan.netCashHanded);
      }
    }

    kpiAdappuVal = activeAdappu;
    kpiAdappuSub = L.kpiActiveAdappuSub(
      formatCurrency(activeMagimai, sym),
      formatCurrency(activeCashHanded, sym)
    );

    kpiFourthVal = allTimeAdappu;
    kpiFourthSub = L.kpiAllTimeAdappuSub(loans.length);

    kpiVasoolVal = roundMoney(allTimeDailyVasool + allTimeMonthlyVasool);
    kpiVasoolSub = L.kpiAllTimeVasoolSub(
      formatCurrency(allTimeDailyVasool, sym),
      formatCurrency(allTimeMonthlyVasool, sym)
    );
  }

  const weekBalanceLabel =
    kpiBalanceNet > 0
      ? t.common.varavu
      : kpiBalanceNet < 0
        ? t.common.patru
        : t.common.balanced;
  const weekBalanceColorClass =
    kpiBalanceNet > 0 ? 'green' : kpiBalanceNet < 0 ? 'red' : 'blue';

  // Section 2: Borrowers sorted by name
  const sortedBorrowers = [...visibleBorrowers].sort((a, b) =>
    formatBorrowerDisplayName(a).localeCompare(formatBorrowerDisplayName(b))
  );

  const activeLoansByBorrower = new Map<string, Loan[]>();
  for (const l of [...activeDailyLoans, ...activeMonthlyLoans]) {
    const arr = activeLoansByBorrower.get(l.borrowerId) || [];
    arr.push(l);
    activeLoansByBorrower.set(l.borrowerId, arr);
  }

  const borrowerRowsHtml =
    sortedBorrowers.length === 0
      ? `<tr><td colspan="7" class="center muted">${escapeHtml(L.noBorrowers)}</td></tr>`
      : sortedBorrowers
          .map((b, idx) => {
            const bActiveLoans = activeLoansByBorrower.get(b.id) || [];
            const phones = parsePhoneNumbers(b.phone);
            const phoneHtml =
              phones.length > 0 ? phones.map((p) => escapeHtml(p)).join('<br/>') : '—';

            const monthlyLoan = bActiveLoans.find((l) => l.loanType === 'MONTHLY_INTEREST');
            const scheduleText =
              monthlyLoan && bActiveLoans.every((l) => l.loanType === 'MONTHLY_INTEREST')
                ? L.monthlyDueDayBadge(monthlyLoan.monthlyDueDay)
                : formatCollectionSchedule(
                    b.excludedDays,
                    settings.defaultExcludedDays,
                    lang,
                    false
                  );

            let pendingDaily = 0;
            let pendingMonthlyInt = 0;
            for (const l of bActiveLoans) {
              if (l.loanType === 'MONTHLY_INTEREST') {
                const prog = monthlyProgressByLoan.get(l.id);
                pendingDaily = roundMoney(pendingDaily + l.principalRemaining);
                if (prog) {
                  pendingMonthlyInt = roundMoney(pendingMonthlyInt + prog.pendingInterestTotal);
                }
              } else {
                pendingDaily = roundMoney(
                  pendingDaily + Math.max(0, l.totalPayable - l.totalPaid)
                );
              }
            }

            const name2Line = b.secondName.trim()
              ? `<br/><span class="muted-sub">${escapeHtml(b.secondName.trim())}</span>`
              : '';
            const pendingSub =
              pendingMonthlyInt > 0
                ? `<br/><span class="red-sub">${escapeHtml(L.plusInterest(formatCurrency(pendingMonthlyInt, sym)))}</span>`
                : '';

            const addrAndNotes = [b.area.trim(), b.notes.trim()]
              .filter(Boolean)
              .join(' · ');

            return `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${escapeHtml(b.name)}</strong>${name2Line}</td>
                <td>${phoneHtml}</td>
                <td>${escapeHtml(scheduleText)}</td>
                <td>${addrAndNotes ? escapeHtml(addrAndNotes) : '—'}</td>
                <td class="num">${bActiveLoans.length}</td>
                <td class="num ${pendingDaily > 0 || pendingMonthlyInt > 0 ? 'blue' : 'muted'}">
                  <strong>${escapeHtml(formatCurrency(pendingDaily, sym))}</strong>${pendingSub}
                </td>
              </tr>`;
          })
          .join('');

  // Section 1: Category summary rows
  const summaryRowsHtml = dailySummary.rows
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.categoryName)}</td>
        <td class="num">${r.loanCount}</td>
        <td class="num">${escapeHtml(formatCurrency(r.requestedTotal, sym))}</td>
        <td class="num green">${escapeHtml(formatCurrency(r.interestTotal, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(r.receivableTotal, sym))}</td>
        <td class="num green">${escapeHtml(formatCurrency(r.paidTotal, sym))}</td>
        <td class="num blue">${escapeHtml(formatCurrency(r.remainingTotal, sym))}</td>
        <td class="num amber">${escapeHtml(formatCurrency(r.upfrontCutTotal, sym))}</td>
      </tr>`
    )
    .join('');

  // Section 3: Active Daily Loan Sheets (Category -> Given Date -> 2-row Loan Records, 15 cols/row)
  const categorySectionsList: Array<{ categoryName: string; loans: Loan[] }> = [];
  const usedLoanIds = new Set<string>();
  for (const cat of effectiveCategories) {
    const catLoans = activeDailyLoans.filter((l) => l.categoryId === cat.id);
    if (catLoans.length > 0) {
      catLoans.forEach((l) => usedLoanIds.add(l.id));
      categorySectionsList.push({ categoryName: cat.name, loans: catLoans });
    }
  }
  const leftoverDailyLoans = activeDailyLoans.filter((l) => !usedLoanIds.has(l.id));
  if (leftoverDailyLoans.length > 0) {
    const fallbackBuckets = new Map<string, Loan[]>();
    for (const loan of leftoverDailyLoans) {
      const label = loan.categoryName || `${loan.targetDays} ${t.common.days}`;
      const arr = fallbackBuckets.get(label) || [];
      arr.push(loan);
      fallbackBuckets.set(label, arr);
    }
    for (const [categoryName, catLoans] of fallbackBuckets.entries()) {
      categorySectionsList.push({ categoryName, loans: catLoans });
    }
  }

  const slotColsHtml = Array.from({ length: SLOTS_PER_ROW }, () => '<col style="width: 4.33%;" />').join('\n                ');
  const slotHeadersHtml = Array.from({ length: SLOTS_PER_ROW }, (_, i) => `<th class="slot-hdr">${i + 1}</th>`).join('\n                  ');

  const categorySectionsHtml = categorySectionsList.map(({ categoryName, loans: catLoans }) => {
    const byGivenDate = new Map<string, Loan[]>();
    for (const loan of catLoans) {
      const key = loan.startDate || '';
      const arr = byGivenDate.get(key) || [];
      arr.push(loan);
      byGivenDate.set(key, arr);
    }

    const sortedDates = Array.from(byGivenDate.keys()).sort((a, b) => b.localeCompare(a));

    let catAdappu = 0;
    let catPaid = 0;
    let catRemaining = 0;
    for (const loan of catLoans) {
      catAdappu = roundMoney(catAdappu + loan.requestedAmount);
      catPaid = roundMoney(catPaid + loan.totalPaid);
      catRemaining = roundMoney(catRemaining + Math.max(0, loan.totalPayable - loan.totalPaid));
    }

    const givenCardsHtml = sortedDates
      .map((startDate) => {
        const batch = [...(byGivenDate.get(startDate) || [])].sort((a, b) => {
          const ba = borrowerMap.get(a.borrowerId);
          const bb = borrowerMap.get(b.borrowerId);
          const na = ba ? formatBorrowerDisplayName(ba) : '';
          const nb = bb ? formatBorrowerDisplayName(bb) : '';
          return na.localeCompare(nb);
        });

        let batchAdappu = 0;
        let batchToPay = 0;
        let batchPaid = 0;
        let batchRem = 0;
        let batchInTerm = 0;
        let batchPostTerm = 0;

        const loanGroupsHtml = batch
          .map((loan) => {
            const borrower = borrowerMap.get(loan.borrowerId);
            const excludedDays = getEffectiveExcludedDays(borrower, settings);
            const name1 = borrower?.name?.trim() || '—';
            const name2 = borrower?.secondName?.trim() || '—';
            const adappu = roundMoney(loan.requestedAmount);
            const toPay = roundMoney(loan.totalPayable);
            const paid = roundMoney(loan.totalPaid);
            const rem = Math.max(0, roundMoney(toPay - paid));

            batchAdappu = roundMoney(batchAdappu + adappu);
            batchToPay = roundMoney(batchToPay + toPay);
            batchPaid = roundMoney(batchPaid + paid);
            batchRem = roundMoney(batchRem + rem);

            const scopedTxs = (isFiltered ? periodTxByLoan.get(loan.id) : txByLoan.get(loan.id)) || [];
            const termSplit = splitDailyCollectionsByTerm(loan, scopedTxs, excludedDays);
            batchInTerm = roundMoney(batchInTerm + termSplit.inTermTotal);
            batchPostTerm = roundMoney(batchPostTerm + termSplit.postTermTotal);

            const payments = scopedTxs
              .filter((tx) => tx.type === 'PAYMENT' && tx.amount > 0)
              .sort((a, b) => {
                const d = a.txDate.localeCompare(b.txDate);
                if (d !== 0) return d;
                const tm = (a.txTime || '').localeCompare(b.txTime || '');
                if (tm !== 0) return tm;
                return (a.createdAt || '').localeCompare(b.createdAt || '');
              });

            const cutoffDays = Math.max(1, Math.round(loan.targetDays || 100));
            const chunkCount = Math.max(1, Math.ceil(payments.length / SLOTS_PER_ROW));
            const chunkPairs: string[] = [];

            for (let c = 0; c < chunkCount; c += 1) {
              const startIdx = c * SLOTS_PER_ROW;
              const slice = payments.slice(startIdx, startIdx + SLOTS_PER_ROW);
              const dateCells: string[] = [];
              const amtCells: string[] = [];

              for (let s = 0; s < SLOTS_PER_ROW; s += 1) {
                const tx = slice[s];
                if (!tx) {
                  dateCells.push('<td></td>');
                  amtCells.push('<td class="pay-cell"></td>');
                  continue;
                }
                const dayNum = getDailyTransactionDayNumber(loan, tx, excludedDays);
                const isPost = dayNum > cutoffDays;
                const postCls = isPost ? ' post-cell' : '';
                dateCells.push(
                  `<td class="${isPost ? 'post-cell' : ''}">${escapeHtml(formatDayMonthShort(tx.txDate))}</td>`
                );
                amtCells.push(
                  `<td class="pay-cell${postCls}">${escapeHtml(formatPlainNumber(tx.amount))}</td>`
                );
              }

              if (c === 0) {
                chunkPairs.push(`
                  <tr class="date-subrow">
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    ${dateCells.join('')}
                  </tr>
                  <tr class="amt-subrow">
                    <td class="name-cell">${escapeHtml(name1)}</td>
                    <td class="name2-cell">${escapeHtml(name2)}</td>
                    <td class="num">${escapeHtml(formatPlainNumber(adappu))}</td>
                    <td class="num">${escapeHtml(formatPlainNumber(toPay))}</td>
                    <td class="num green"><strong>${escapeHtml(formatPlainNumber(paid))}</strong></td>
                    <td class="num ${rem > 0 ? 'red' : 'muted'}"><strong>${escapeHtml(formatPlainNumber(rem))}</strong></td>
                    ${amtCells.join('')}
                  </tr>`);
              } else {
                const slotStart = startIdx + 1;
                const slotEnd = startIdx + slice.length;
                chunkPairs.push(`
                  <tr class="date-subrow wrap-cont">
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left cont-lbl">${escapeHtml(L.contSlots(slotStart, slotEnd))}</td>
                    ${dateCells.join('')}
                  </tr>
                  <tr class="amt-subrow">
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    <td class="empty-left"></td>
                    ${amtCells.join('')}
                  </tr>`);
              }
            }

            return `
              <tbody class="loan-record">
                ${chunkPairs.join('')}
                <tr class="spacer-row"><td colspan="${6 + SLOTS_PER_ROW}"></td></tr>
              </tbody>`;
          })
          .join('');

        const formattedDate = isoToDmy(startDate, '/');
        const batchScopedTotal = roundMoney(batchInTerm + batchPostTerm);
        const splitText = isFiltered
          ? L.periodTermSplitSummary(
              formatCurrency(batchScopedTotal, sym),
              formatCurrency(batchInTerm, sym),
              formatCurrency(batchPostTerm, sym)
            )
          : L.termSplitSummary(
              formatCurrency(batchInTerm, sym),
              formatCurrency(batchPostTerm, sym)
            );

        return `
          <div class="given-card">
            <div class="given-header">
              <span>${escapeHtml(L.givenBanner(formattedDate))}</span>
              <span class="given-header-meta">${escapeHtml(L.givenLoansCount(batch.length))}</span>
            </div>
            <table class="sheet-table">
              <colgroup>
                <col style="width: 8.5%;" />
                <col style="width: 7.5%;" />
                <col style="width: 4.8%;" />
                <col style="width: 5.0%;" />
                <col style="width: 4.6%;" />
                <col style="width: 4.6%;" />
                ${slotColsHtml}
              </colgroup>
              <thead>
                <tr>
                  <th>${escapeHtml(L.colName1)}</th>
                  <th>${escapeHtml(L.colName2)}</th>
                  <th class="num">${escapeHtml(L.colAdappu)}</th>
                  <th class="num">${escapeHtml(L.colToPay)}</th>
                  <th class="num">${escapeHtml(L.colPaid)}</th>
                  <th class="num">${escapeHtml(L.colRem)}</th>
                  ${slotHeadersHtml}
                </tr>
              </thead>
              ${loanGroupsHtml}
              <tfoot>
                <tr class="sheet-total">
                  <td colspan="2" class="center">${escapeHtml(L.totalGivenRow(formattedDate))}</td>
                  <td class="num">${escapeHtml(formatCurrency(batchAdappu, sym))}</td>
                  <td class="num">${escapeHtml(formatCurrency(batchToPay, sym))}</td>
                  <td class="num">${escapeHtml(formatCurrency(batchPaid, sym))}</td>
                  <td class="num">${escapeHtml(formatCurrency(batchRem, sym))}</td>
                  <td colspan="${SLOTS_PER_ROW}" class="term-split-cell">${escapeHtml(splitText)}</td>
                </tr>
              </tfoot>
            </table>
          </div>`;
      })
      .join('');

    return `
      <div class="day-banner">
        <span>${escapeHtml(categoryName)}</span>
        <span class="day-banner-sub">${escapeHtml(
          L.categorySummaryMeta(
            catLoans.length,
            sortedDates.length,
            formatCurrency(catAdappu, sym),
            formatCurrency(catPaid, sym),
            formatCurrency(catRemaining, sym)
          )
        )}</span>
      </div>
      ${givenCardsHtml}`;
  }).join('');

  // Monthly interest compact table
  const monthlyRowsHtml =
    activeMonthlyLoans.length === 0
      ? `<tr><td colspan="11" class="center muted">${escapeHtml(L.noActiveMonthlyLoans)}</td></tr>`
      : activeMonthlyLoans
          .map((loan, idx) => {
            const borrower = borrowerMap.get(loan.borrowerId);
            const prog = monthlyProgressByLoan.get(loan.id)!;
            const borrowerName = borrower ? formatBorrowerDisplayName(borrower) : '—';
            const periodIntPaid = isFiltered
              ? roundMoney(
                  (periodTxByLoan.get(loan.id) || [])
                    .filter((tx) => tx.type === 'INTEREST_PAYMENT')
                    .reduce((sum, tx) => sum + tx.amount, 0)
                )
              : 0;
            const periodIntSub =
              isFiltered && periodIntPaid > 0
                ? `<br/><span class="muted-sub">${escapeHtml(L.periodPaidSub(formatCurrency(periodIntPaid, sym)))}</span>`
                : '';

            return `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${escapeHtml(borrowerName)}</strong></td>
                <td>${escapeHtml(isoToDmy(loan.startDate, '/'))}</td>
                <td>${escapeHtml(L.dueDayNth(loan.monthlyDueDay))}</td>
                <td class="num">${escapeHtml(formatCurrency(loan.requestedAmount, sym))}</td>
                <td class="num">${escapeHtml(
                  L.monthlyRateValue(
                    loan.interestRatePercent,
                    formatCurrency(prog.monthlyInterestAmount, sym)
                  )
                )}</td>
                <td class="num blue"><strong>${escapeHtml(L.monthlyMonthsValue(prog.monthsElapsed))}</strong></td>
                <td class="num">${escapeHtml(formatCurrency(prog.totalInterestDue, sym))}</td>
                <td class="num green"><strong>${escapeHtml(formatCurrency(prog.interestPaidTotal, sym))}</strong>${periodIntSub}</td>
                <td class="num ${prog.pendingInterestTotal > 0 ? 'red' : 'muted'}">
                  <strong>${escapeHtml(formatCurrency(prog.pendingInterestTotal, sym))}</strong>
                </td>
                <td class="num"><strong>${escapeHtml(formatCurrency(prog.principalRemaining, sym))}</strong></td>
              </tr>`;
          })
          .join('');

  const monthlyRequestedTotal = activeMonthlyLoans.reduce(
    (sum, l) => roundMoney(sum + l.requestedAmount),
    0
  );

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(t.appName)} — ${escapeHtml(L.docSubtitle)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm 9mm 10mm 9mm;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: "Nirmala UI", "Noto Sans Tamil", "Latha", "Segoe UI", Arial, sans-serif;
      color: #0F172A;
      font-size: 9.5px;
      line-height: 1.4;
      background: #FFFFFF;
    }

    .doc-header {
      background: ${COLORS.primary};
      color: #FFFFFF;
      padding: 12px 16px;
      border-radius: 8px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border: 1px solid ${COLORS.brand};
    }

    .doc-title {
      font-size: 16px;
      font-weight: 800;
      letter-spacing: 0.2px;
    }

    .doc-subtitle {
      font-size: 10.5px;
      color: #BAE6FD;
      margin-top: 2px;
      font-weight: 600;
    }

    .doc-period-pill {
      display: inline-block;
      margin-top: 6px;
      background: rgba(255, 255, 255, 0.16);
      border: 1px solid rgba(186, 230, 253, 0.65);
      color: #FFFFFF;
      font-size: 9px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 10px;
    }

    .doc-meta {
      text-align: right;
      font-size: 8.5px;
      color: #E0F2FE;
      line-height: 1.5;
    }

    .section-title {
      font-size: 11.5px;
      font-weight: 800;
      color: ${COLORS.primary};
      border-bottom: 2px solid ${COLORS.primary};
      padding-bottom: 3px;
      margin: 10px 0 8px 0;
      letter-spacing: 0.25px;
      page-break-after: avoid;
    }

    .section-subhint {
      font-size: 8.5px;
      color: ${COLORS.textSecondary};
      margin: -4px 0 6px 0;
      font-weight: 600;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 10px;
    }

    .kpi-card {
      background: ${COLORS.bg};
      border: 1px solid ${COLORS.border};
      border-left: 4px solid ${COLORS.primary};
      border-radius: 6px;
      padding: 7px 10px;
    }

    .kpi-label {
      font-size: 8.5px;
      color: ${COLORS.textSecondary};
      font-weight: 700;
    }

    .kpi-value {
      font-size: 13px;
      font-weight: 800;
      color: #0F172A;
      margin-top: 2px;
    }

    .kpi-sub {
      font-size: 8px;
      color: ${COLORS.textMuted};
      margin-top: 2px;
    }

    table.std-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 10px;
    }

    table.std-table th {
      background: ${COLORS.primaryLight};
      color: ${COLORS.primary};
      font-weight: 700;
      font-size: 8.5px;
      text-align: left;
      padding: 5px 7px;
      border: 1px solid ${COLORS.border};
    }

    table.std-table td {
      padding: 4.5px 7px;
      border: 1px solid #E2E8F0;
      font-size: 8.5px;
      vertical-align: top;
    }

    table.std-table tbody tr:nth-child(even) td {
      background: #F8FAFC;
    }

    .num {
      text-align: right !important;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .center {
      text-align: center !important;
    }

    .muted {
      color: ${COLORS.textMuted};
    }

    .muted-sub {
      color: ${COLORS.textMuted};
      font-size: 7.8px;
    }

    .red-sub {
      color: #B91C1C;
      font-size: 7.5px;
      font-weight: 700;
    }

    .total-row td {
      background: ${COLORS.primaryLight} !important;
      font-weight: 800;
      color: ${COLORS.primary};
      border-top: 2px solid ${COLORS.primary} !important;
    }

    .green { color: #15803D; }
    .blue { color: ${COLORS.primary}; }
    .amber { color: #B45309; }
    .red { color: #B91C1C; }

    .page-break {
      page-break-before: always;
    }

    .legend-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      align-items: center;
      font-size: 8px;
      color: #475569;
      margin: 4px 0 8px 0;
    }

    .legend-swatch {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 2px;
      vertical-align: middle;
      margin-right: 4px;
      border: 1px solid #FDBA74;
      background: #FFF7ED;
    }

    .day-banner {
      background: ${COLORS.primary};
      color: #FFFFFF;
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      margin: 10px 0 7px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      page-break-after: avoid;
    }

    .day-banner-sub {
      font-size: 8.5px;
      font-weight: 600;
      color: #BAE6FD;
    }

    .given-card {
      border: 1.5px solid #94A3B8;
      border-radius: 6px;
      overflow: hidden;
      margin-bottom: 10px;
    }

    .given-header {
      background: #E0F2FE;
      color: ${COLORS.primary};
      font-size: 10px;
      font-weight: 800;
      padding: 5px 10px;
      border-bottom: 1.5px solid #94A3B8;
      display: flex;
      justify-content: space-between;
      align-items: center;
      page-break-after: avoid;
    }

    .given-header-meta {
      font-size: 8px;
      font-weight: 700;
      color: #334155;
    }

    table.sheet-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    table.sheet-table th {
      background: #F1F5F9;
      color: #0F172A;
      font-size: 7.8px;
      font-weight: 800;
      padding: 4.5px 3px;
      border: 1px solid #CBD5E1;
      text-align: left;
      overflow: hidden;
    }

    table.sheet-table th.slot-hdr {
      text-align: center;
      color: ${COLORS.primary};
      background: #F8FAFC;
    }

    tbody.loan-record {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    tr.date-subrow td {
      border: 1px solid #CBD5E1;
      border-bottom: 1px dashed #CBD5E1;
      padding: 2.5px 2px;
      font-size: 7.3px;
      font-weight: 700;
      text-align: center;
      color: #475569;
      background: #F8FAFC;
      height: 18px;
      vertical-align: middle;
    }

    tr.date-subrow td.empty-left {
      background: #FFFFFF;
    }

    tr.date-subrow td.cont-lbl {
      color: #64748B;
      font-size: 6.8px;
      text-align: right;
      padding-right: 4px;
    }

    tr.date-subrow td.post-cell {
      background: #FFF7ED;
      color: #C2410C;
    }

    tr.amt-subrow td {
      border: 1px solid #CBD5E1;
      border-top: none;
      border-bottom: 1.5px solid #94A3B8;
      padding: 3.5px 4px;
      font-size: 8.3px;
      vertical-align: middle;
      background: #FFFFFF;
      height: 21px;
    }

    tr.amt-subrow td.name-cell {
      font-weight: 700;
      color: #0F172A;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    tr.amt-subrow td.name2-cell {
      font-weight: 600;
      color: #475569;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    tr.amt-subrow td.pay-cell {
      text-align: center;
      font-weight: 800;
      color: #15803D;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    tr.amt-subrow td.pay-cell.post-cell {
      background: #FFF7ED;
      color: #C2410C;
    }

    tr.amt-subrow td.empty-left {
      background: #FFFFFF;
    }

    tr.date-subrow.wrap-cont td {
      border-top: 1px solid #E2E8F0;
    }

    tr.spacer-row td {
      height: 7px;
      background: #F1F5F9;
      border-left: 1px solid #CBD5E1;
      border-right: 1px solid #CBD5E1;
      border-top: none;
      border-bottom: 1px solid #CBD5E1;
      padding: 0;
    }

    table.sheet-table tfoot tr.sheet-total td {
      background: ${COLORS.primaryLight};
      color: ${COLORS.primary};
      font-weight: 800;
      font-size: 8.3px;
      padding: 4.5px 4px;
      border: 1px solid #94A3B8;
      border-top: 2px solid ${COLORS.primary};
    }

    .term-split-cell {
      text-align: right !important;
      font-weight: 700 !important;
      color: #334155 !important;
      font-size: 7.8px !important;
      padding-right: 6px !important;
    }

    .empty-sheet-box {
      padding: 14px;
      text-align: center;
      border: 1px solid ${COLORS.border};
      border-radius: 6px;
      color: ${COLORS.textMuted};
      background: #F8FAFC;
      margin-bottom: 12px;
    }

    .footer-note {
      margin-top: 10px;
      text-align: center;
      font-size: 8px;
      color: ${COLORS.textMuted};
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="doc-title">${escapeHtml(t.appName)}</div>
      <div class="doc-subtitle">${escapeHtml(L.docSubtitle)}</div>
      <div class="doc-period-pill">${escapeHtml(L.periodBadgeLabel)}: ${escapeHtml(periodDisplayText)}</div>
    </div>
    <div class="doc-meta">
      <div><strong>${escapeHtml(L.generatedLabel)}:</strong> ${escapeHtml(generatedText)}</div>
      ${nameText ? `<div><strong>${escapeHtml(L.googleUserLabel)}:</strong> ${escapeHtml(nameText)}</div>` : ''}
      <div><strong>${escapeHtml(L.googleAccountLabel)}:</strong> ${escapeHtml(emailText)}</div>
    </div>
  </div>

  <div class="section-title">${escapeHtml(L.section1Title)}</div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(L.kpiBorrowers)}</div>
      <div class="kpi-value">${visibleBorrowers.length}</div>
      <div class="kpi-sub">${escapeHtml(L.kpiBorrowersSub(activeDailyLoans.length, activeMonthlyLoans.length))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(kpiAdappuLbl)}</div>
      <div class="kpi-value blue">${escapeHtml(formatCurrency(kpiAdappuVal, sym))}</div>
      <div class="kpi-sub">${escapeHtml(kpiAdappuSub)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(L.kpiYetToReceive)}</div>
      <div class="kpi-value red">${escapeHtml(formatCurrency(totalYetToReceive, sym))}</div>
      <div class="kpi-sub">${escapeHtml(
        L.kpiYetToReceiveSub(
          formatCurrency(dailySummary.totalRemaining, sym),
          formatCurrency(monthlyPrincipalRemTotal, sym),
          formatCurrency(monthlyPendingIntTotal, sym)
        )
      )}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(kpiFourthLbl)}</div>
      <div class="kpi-value">${escapeHtml(formatCurrency(kpiFourthVal, sym))}</div>
      <div class="kpi-sub">${escapeHtml(kpiFourthSub)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(kpiVasoolLbl)}</div>
      <div class="kpi-value green">${escapeHtml(formatCurrency(kpiVasoolVal, sym))}</div>
      <div class="kpi-sub">${escapeHtml(kpiVasoolSub)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(kpiBalanceLbl)}</div>
      <div class="kpi-value ${weekBalanceColorClass}">
        ${escapeHtml(weekBalanceLabel)} ${escapeHtml(formatCurrency(Math.abs(kpiBalanceNet), sym))}
      </div>
      <div class="kpi-sub">${escapeHtml(kpiBalanceSub)}</div>
    </div>
  </div>

  <div class="section-title">${escapeHtml(L.dailyCategoryTitle)}</div>
  <table class="std-table">
    <thead>
      <tr>
        <th>${escapeHtml(L.colCategory)}</th>
        <th class="num">${escapeHtml(L.colLoans)}</th>
        <th class="num">${escapeHtml(t.collections.summaryColPrincipal)}</th>
        <th class="num">${escapeHtml(t.collections.summaryColInterest)}</th>
        <th class="num">${escapeHtml(t.collections.summaryColReceivable)}</th>
        <th class="num">${escapeHtml(t.collections.summaryColReceived)}</th>
        <th class="num">${escapeHtml(t.collections.summaryColYetToReceive)}</th>
        <th class="num">${escapeHtml(t.newLoanModal.summaryUpfront)}</th>
      </tr>
    </thead>
    <tbody>
      ${summaryRowsHtml}
      <tr class="total-row">
        <td>${escapeHtml(t.collections.summaryTotalRow)}</td>
        <td class="num">${dailySummary.totalLoans}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalRequested, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalInterest, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalReceivable, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalPaid, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalRemaining, sym))}</td>
        <td class="num">${escapeHtml(formatCurrency(dailySummary.totalUpfrontCut, sym))}</td>
      </tr>
    </tbody>
  </table>

  <div class="section-title">${escapeHtml(L.section2Title)}</div>
  <table class="std-table">
    <thead>
      <tr>
        <th>${escapeHtml(L.colIndex)}</th>
        <th>${escapeHtml(L.colBorrowerNames)}</th>
        <th>${escapeHtml(L.colPhones)}</th>
        <th>${escapeHtml(L.colSchedule)}</th>
        <th>${escapeHtml(L.colNotes)}</th>
        <th class="num">${escapeHtml(L.colActiveCount)}</th>
        <th class="num">${escapeHtml(L.colPending)}</th>
      </tr>
    </thead>
    <tbody>
      ${borrowerRowsHtml}
    </tbody>
  </table>

  <div class="page-break">
    <div class="section-title" style="margin-top: 0;">${escapeHtml(L.section3Title)}</div>
    ${
      isFiltered
        ? `<div class="section-subhint">${escapeHtml(L.section3FilteredHint(periodDisplayText))}</div>`
        : ''
    }
    <div class="legend-bar">
      <span><strong>${escapeHtml(L.legendRow1)}</strong></span>
      <span>${escapeHtml(L.legendRow2)}</span>
      <span><span class="legend-swatch"></span><strong style="color:#C2410C;">${escapeHtml(L.legendPostTerm)}</strong></span>
      <span>${escapeHtml(L.legendWrap)}</span>
    </div>

    ${
      categorySectionsHtml.trim()
        ? categorySectionsHtml
        : `<div class="empty-sheet-box">${escapeHtml(L.noActiveDailyLoans)}</div>`
    }

    <div class="section-title" style="margin-top: 12px;">${escapeHtml(L.monthlySectionTitle)}</div>
    <table class="std-table">
      <thead>
        <tr>
          <th>${escapeHtml(L.colIndex)}</th>
          <th>${escapeHtml(L.colBorrower)}</th>
          <th>${escapeHtml(L.colGivenDate)}</th>
          <th>${escapeHtml(L.colDueDay)}</th>
          <th class="num">${escapeHtml(L.colPrincipal)}</th>
          <th class="num">${escapeHtml(L.colRate)}</th>
          <th class="num">${escapeHtml(L.colMonthsElapsed)}</th>
          <th class="num">${escapeHtml(L.colTotalIntDue)}</th>
          <th class="num">${escapeHtml(L.colIntPaid)}</th>
          <th class="num">${escapeHtml(L.colPendingInt)}</th>
          <th class="num">${escapeHtml(L.colPrincipalRem)}</th>
        </tr>
      </thead>
      <tbody>
        ${monthlyRowsHtml}
        ${
          activeMonthlyLoans.length > 0
            ? `<tr class="total-row">
                <td colspan="4">${escapeHtml(L.monthlyTotalRow)}</td>
                <td class="num">${escapeHtml(formatCurrency(monthlyRequestedTotal, sym))}</td>
                <td class="num">—</td>
                <td class="num">—</td>
                <td class="num">${escapeHtml(formatCurrency(monthlyTotalIntDue, sym))}</td>
                <td class="num">${escapeHtml(formatCurrency(monthlyIntPaidTotal, sym))}</td>
                <td class="num">${escapeHtml(formatCurrency(monthlyPendingIntTotal, sym))}</td>
                <td class="num">${escapeHtml(formatCurrency(monthlyPrincipalRemTotal, sym))}</td>
              </tr>`
            : ''
        }
      </tbody>
    </table>

    <div class="footer-note">${escapeHtml(L.footerText)}</div>
  </div>
</body>
</html>`;
}
