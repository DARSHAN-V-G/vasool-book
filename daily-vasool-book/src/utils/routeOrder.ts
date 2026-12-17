import { Borrower, Loan, LoanProgress, LoanTransaction } from '../types/domain';
import { formatBorrowerDisplayName } from './format';

export interface RouteCollectionItem {
  loan: Loan;
  borrower?: Borrower;
  txs: LoanTransaction[];
  progress: LoanProgress;
}

export interface SortedRouteResult<T extends RouteCollectionItem> {
  pending: T[];
  paid: T[];
  orderedBorrowers: Borrower[];
  rankByBorrowerId: Map<string, number>;
}

/**
 * Parse a transaction's visit time-of-day into minutes from midnight [0..1439].
 */
export function parseTxTimeMinutes(txTime: string, createdAt: string): number | null {
  const match = (txTime || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    if (hours >= 0 && hours <= 23 && mins >= 0 && mins <= 59) {
      return hours * 60 + mins;
    }
  }
  if (createdAt) {
    const dt = new Date(createdAt);
    if (!Number.isNaN(dt.getTime())) {
      return dt.getHours() * 60 + dt.getMinutes();
    }
  }
  return null;
}

/**
 * Computes a borrower's typical visit time-of-day (in minutes from midnight)
 * using the median across up to their last 5 distinct paid dates on DAILY loans.
 * Handles skipped days gracefully by falling back to earlier paid days.
 */
export function computeBorrowerTypicalPaymentMinutes(
  borrowerId: string,
  dailyLoanIds: Set<string>,
  transactions: LoanTransaction[]
): number | null {
  const paidTxs = transactions
    .filter(
      (tx) =>
        tx.borrowerId === borrowerId &&
        tx.type === 'PAYMENT' &&
        tx.amount > 0 &&
        dailyLoanIds.has(tx.loanId)
    )
    .sort((a, b) => {
      const dateCmp = b.txDate.localeCompare(a.txDate);
      if (dateCmp !== 0) return dateCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

  if (paidTxs.length === 0) return null;

  const minutesByDate = new Map<string, number>();
  for (const tx of paidTxs) {
    if (minutesByDate.has(tx.txDate)) continue;
    const mins = parseTxTimeMinutes(tx.txTime, tx.createdAt);
    if (mins !== null) {
      minutesByDate.set(tx.txDate, mins);
      if (minutesByDate.size >= 5) break;
    }
  }

  if (minutesByDate.size === 0) return null;
  const sorted = Array.from(minutesByDate.values()).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/**
 * Option C Hybrid Visit Route Sorting for Daily Collection:
 * 1. Explicit `borrower.routeOrder` ascending (saved by Drag Reorder / Save Today).
 * 2. Smart History fallback: median visit time-of-day across recent paid days.
 * 3. Display name + createdAt for brand-new borrowers.
 *
 * Also moves `PAID` items below `PENDING` items, and respects `pushedToBottomIds` (FIFO)
 * so uncollected borrowers can be pushed down to surface the next borrower on top.
 */
export function sortRouteItems<T extends RouteCollectionItem>(
  items: T[],
  allLoans: Loan[],
  allTransactions: LoanTransaction[],
  pushedToBottomIds: string[] = []
): SortedRouteResult<T> {
  const dailyLoanIds = new Set(
    allLoans.filter((l) => l.loanType !== 'MONTHLY_INTEREST').map((l) => l.id)
  );

  const uniqueBorrowers = new Map<string, Borrower>();
  for (const item of items) {
    if (item.borrower && !uniqueBorrowers.has(item.borrower.id)) {
      uniqueBorrowers.set(item.borrower.id, item.borrower);
    }
  }

  const typicalMinutesCache = new Map<string, number | null>();
  for (const bId of uniqueBorrowers.keys()) {
    typicalMinutesCache.set(
      bId,
      computeBorrowerTypicalPaymentMinutes(bId, dailyLoanIds, allTransactions)
    );
  }

  const orderedBorrowers = Array.from(uniqueBorrowers.values()).sort((a, b) => {
    const aHasExplicit = a.routeOrder !== null && a.routeOrder !== undefined;
    const bHasExplicit = b.routeOrder !== null && b.routeOrder !== undefined;
    if (aHasExplicit !== bHasExplicit) {
      return aHasExplicit ? -1 : 1;
    }
    if (aHasExplicit && bHasExplicit && a.routeOrder !== b.routeOrder) {
      return (a.routeOrder as number) - (b.routeOrder as number);
    }

    const aMins = typicalMinutesCache.get(a.id) ?? null;
    const bMins = typicalMinutesCache.get(b.id) ?? null;
    if ((aMins !== null) !== (bMins !== null)) {
      return aMins !== null ? -1 : 1;
    }
    if (aMins !== null && bMins !== null && aMins !== bMins) {
      return aMins - bMins;
    }

    const nameCmp = formatBorrowerDisplayName(a).localeCompare(
      formatBorrowerDisplayName(b)
    );
    if (nameCmp !== 0) return nameCmp;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const rankByBorrowerId = new Map<string, number>();
  orderedBorrowers.forEach((b, idx) => {
    rankByBorrowerId.set(b.id, idx + 1);
  });

  const sortedAll = [...items].sort((a, b) => {
    const rankA = a.borrower ? rankByBorrowerId.get(a.borrower.id) ?? 999999 : 999999;
    const rankB = b.borrower ? rankByBorrowerId.get(b.borrower.id) ?? 999999 : 999999;
    if (rankA !== rankB) return rankA - rankB;
    return b.loan.startDate.localeCompare(a.loan.startDate);
  });

  const pushedOrderMap = new Map<string, number>();
  pushedToBottomIds.forEach((bId, idx) => {
    pushedOrderMap.set(bId, idx);
  });

  const normalPending: T[] = [];
  const pushedPending: T[] = [];
  const paid: T[] = [];
  for (const item of sortedAll) {
    if (item.progress.selectedDateStatus === 'PAID') {
      paid.push(item);
    } else if (item.borrower && pushedOrderMap.has(item.borrower.id)) {
      pushedPending.push(item);
    } else {
      normalPending.push(item);
    }
  }

  pushedPending.sort((a, b) => {
    const posA = a.borrower ? pushedOrderMap.get(a.borrower.id) ?? 0 : 0;
    const posB = b.borrower ? pushedOrderMap.get(b.borrower.id) ?? 0 : 0;
    if (posA !== posB) return posA - posB;
    return b.loan.startDate.localeCompare(a.loan.startDate);
  });

  const pending = [...normalPending, ...pushedPending];

  return {
    pending,
    paid,
    orderedBorrowers,
    rankByBorrowerId,
  };
}

/**
 * Reorders `currentOrderedBorrowerIds` using `targetDateIso`'s PAYMENT chronological sequence
 * for payers while keeping non-payers anchored relative to their prior neighbor.
 */
export function computeDateSequenceRouteOrder(
  currentOrderedBorrowerIds: string[],
  targetDateIso: string,
  transactions: LoanTransaction[],
  dailyLoanIds: Set<string>
): string[] {
  if (currentOrderedBorrowerIds.length === 0) return [];
  const allowedSet = new Set(currentOrderedBorrowerIds);

  const earliestByBorrower = new Map<
    string,
    { mins: number; createdAt: string }
  >();

  for (const tx of transactions) {
    if (
      tx.txDate !== targetDateIso ||
      tx.type !== 'PAYMENT' ||
      tx.amount <= 0 ||
      !dailyLoanIds.has(tx.loanId) ||
      !allowedSet.has(tx.borrowerId)
    ) {
      continue;
    }
    const mins = parseTxTimeMinutes(tx.txTime, tx.createdAt) ?? 9999;
    const existing = earliestByBorrower.get(tx.borrowerId);
    if (
      !existing ||
      mins < existing.mins ||
      (mins === existing.mins && tx.createdAt < existing.createdAt)
    ) {
      earliestByBorrower.set(tx.borrowerId, {
        mins,
        createdAt: tx.createdAt || '',
      });
    }
  }

  if (earliestByBorrower.size === 0) {
    return [...currentOrderedBorrowerIds];
  }

  const result = Array.from(earliestByBorrower.entries())
    .sort(([, a], [, b]) => {
      if (a.mins !== b.mins) return a.mins - b.mins;
      return a.createdAt.localeCompare(b.createdAt);
    })
    .map(([bId]) => bId);

  let lastAnchorId: string | null = null;
  let prefixInsertIdx = 0;

  for (const bId of currentOrderedBorrowerIds) {
    if (earliestByBorrower.has(bId)) {
      lastAnchorId = bId;
      continue;
    }
    if (!lastAnchorId) {
      result.splice(prefixInsertIdx, 0, bId);
      prefixInsertIdx += 1;
      lastAnchorId = bId;
    } else {
      const anchorIdx = result.indexOf(lastAnchorId);
      result.splice(anchorIdx + 1, 0, bId);
      lastAnchorId = bId;
    }
  }

  return result;
}
