import { Borrower, Loan, LoanProgress, LoanTransaction, WeekdayIndex } from '../types/domain';
import { addDaysIso, diffDaysIso, formatBorrowerDisplayName, roundMoney } from './format';
import { getFirstDueDate } from './loanMath';

export interface SheetCell {
  weekIndex: number; // 1-based (1..N)
  weekDateIso: string; // YYYY-MM-DD
  paidAmount: number;
  hasMissed: boolean;
  inRowSpan: boolean;
}

export interface CollectionSheetRow {
  loan: Loan;
  borrower: Borrower;
  txs: LoanTransaction[];
  progress: LoanProgress;
  name1: string;
  name2: string;
  amountToBePaid: number; // Original loan.totalPayable
  cells: SheetCell[];
}

export interface CollectionSheetSection {
  startDate: string; // YYYY-MM-DD
  weekDates: string[]; // Week 1 .. Week N ISO dates
  rows: CollectionSheetRow[];
  totalAmountToBePaid: number;
  weeklyTotals: number[];
}

export interface SheetLoanInput {
  loan: Loan;
  borrower: Borrower;
  txs: LoanTransaction[];
  progress: LoanProgress;
}

const DEFAULT_WEEK_COLUMNS = 10;

function getTxMaxWeekIndex(firstDueDate: string, txs: LoanTransaction[]): number {
  let maxIdx = 0;
  for (const tx of txs) {
    if (tx.type !== 'PAYMENT' && tx.type !== 'MISSED') continue;
    if (tx.txDate <= firstDueDate) {
      maxIdx = Math.max(maxIdx, 1);
      continue;
    }
    const idx = Math.floor(diffDaysIso(firstDueDate, tx.txDate) / 7) + 1;
    maxIdx = Math.max(maxIdx, idx);
  }
  return maxIdx;
}

/**
 * Group weekly loans by disbursement date (`startDate`) into spreadsheet-style sections.
 * Shows at least 10 weeks (`targetWeeks` default), extending dynamically when any borrower
 * in the batch extends past Week 10.
 */
export function buildCollectionSheetSections(
  items: SheetLoanInput[],
  selectedDay: WeekdayIndex
): CollectionSheetSection[] {
  const grouped = new Map<string, SheetLoanInput[]>();
  for (const item of items) {
    const key = item.loan.startDate || '';
    const arr = grouped.get(key) || [];
    arr.push(item);
    grouped.set(key, arr);
  }

  return Array.from(grouped.entries())
    .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
    .map(([startDate, batch]) => {
      const firstDueDate = getFirstDueDate(startDate, selectedDay);

      const sortedBatch = [...batch].sort((a, b) =>
        formatBorrowerDisplayName(a.borrower).localeCompare(
          formatBorrowerDisplayName(b.borrower)
        )
      );

      let batchMaxWeeks = DEFAULT_WEEK_COLUMNS;
      const rowSpans = sortedBatch.map(({ loan, txs, progress }) => {
        const txMax = getTxMaxWeekIndex(firstDueDate, txs);
        const span = Math.max(
          DEFAULT_WEEK_COLUMNS,
          loan.targetWeeks || DEFAULT_WEEK_COLUMNS,
          progress.weeksElapsed,
          txMax
        );
        if (span > batchMaxWeeks) batchMaxWeeks = span;
        return span;
      });

      const weekDates: string[] = [];
      for (let k = 0; k < batchMaxWeeks; k += 1) {
        weekDates.push(addDaysIso(firstDueDate, k * 7));
      }

      const weeklyTotals = new Array<number>(batchMaxWeeks).fill(0);
      let totalAmountToBePaid = 0;

      const rows: CollectionSheetRow[] = sortedBatch.map((item, rowIdx) => {
        const { loan, borrower, txs, progress } = item;
        const rowSpan = rowSpans[rowIdx];
        const amountToBePaid = roundMoney(loan.totalPayable);
        totalAmountToBePaid = roundMoney(totalAmountToBePaid + amountToBePaid);

        const cells: SheetCell[] = weekDates.map((weekDateIso, k) => {
          const cycleStart =
            k === 0 && loan.startDate < weekDateIso ? loan.startDate : weekDateIso;
          const cycleEnd = addDaysIso(weekDateIso, 6);

          const inCycleTxs = txs.filter(
            (tx) => tx.txDate >= cycleStart && tx.txDate <= cycleEnd
          );
          const paidAmount = roundMoney(
            inCycleTxs
              .filter((tx) => tx.type === 'PAYMENT')
              .reduce((sum, tx) => sum + tx.amount, 0)
          );
          const hasMissed = inCycleTxs.some((tx) => tx.type === 'MISSED');

          if (paidAmount > 0) {
            weeklyTotals[k] = roundMoney(weeklyTotals[k] + paidAmount);
          }

          return {
            weekIndex: k + 1,
            weekDateIso,
            paidAmount,
            hasMissed,
            inRowSpan: k < rowSpan || paidAmount > 0 || hasMissed,
          };
        });

        return {
          loan,
          borrower,
          txs,
          progress,
          name1: borrower.name,
          name2: borrower.secondName || '',
          amountToBePaid,
          cells,
        };
      });

      return {
        startDate,
        weekDates,
        rows,
        totalAmountToBePaid,
        weeklyTotals,
      };
    });
}
