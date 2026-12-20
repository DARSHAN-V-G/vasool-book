import {
  Loan,
  LoanTransaction,
  SyncEntityType,
  SyncRemoteChange,
} from '../types/domain';
import { formatCurrency, roundMoney } from './format';

const UPSERT_ORDER: Record<SyncEntityType, number> = {
  CATEGORY: 0,
  BORROWER: 1,
  LOAN: 2,
  TRANSACTION: 3,
};

const DELETE_ORDER: Record<SyncEntityType, number> = {
  TRANSACTION: 0,
  LOAN: 1,
  BORROWER: 2,
  CATEGORY: 3,
};

export function orderChangesForApply(changes: SyncRemoteChange[]): {
  upserts: SyncRemoteChange[];
  deletes: SyncRemoteChange[];
} {
  const upserts = changes
    .filter((c) => c.action === 'UPSERT')
    .sort((a, b) => {
      const rankDiff =
        (UPSERT_ORDER[a.entityType] ?? 99) - (UPSERT_ORDER[b.entityType] ?? 99);
      if (rankDiff !== 0) return rankDiff;
      return a.serverSeq - b.serverSeq;
    });

  const deletes = changes
    .filter((c) => c.action === 'DELETE')
    .sort((a, b) => {
      const rankDiff =
        (DELETE_ORDER[a.entityType] ?? 99) - (DELETE_ORDER[b.entityType] ?? 99);
      if (rankDiff !== 0) return rankDiff;
      return a.serverSeq - b.serverSeq;
    });

  return { upserts, deletes };
}

export function filterExternalSyncChanges(
  changes: SyncRemoteChange[],
  myDeviceId: string
): {
  externalChanges: SyncRemoteChange[];
  sourceDeviceNames: string[];
} {
  const cleanMyId = myDeviceId.trim();
  const externalChanges = changes.filter((c) => {
    const srcId = (c.sourceDeviceId || '').trim();
    return srcId === '' || srcId !== cleanMyId;
  });

  const nameSet = new Set<string>();
  for (const ch of externalChanges) {
    const name = (ch.sourceDeviceName || '').trim();
    if (name) {
      nameSet.add(name);
    }
  }

  return {
    externalChanges,
    sourceDeviceNames: Array.from(nameSet),
  };
}

export function detectLoanSyncConflict(
  loanAfter: Pick<
    Loan,
    'id' | 'loanType' | 'totalPayable' | 'totalPaid' | 'status' | 'settledByLoanId'
  >,
  txs: Pick<LoanTransaction, 'id' | 'type' | 'amount' | 'createdAt'>[],
  currencySymbol = '₹'
): string | null {
  if (
    loanAfter.loanType !== 'MONTHLY_INTEREST' &&
    roundMoney(loanAfter.totalPaid) > roundMoney(loanAfter.totalPayable)
  ) {
    const excess = roundMoney(loanAfter.totalPaid - loanAfter.totalPayable);
    return `Overpayment of ${formatCurrency(excess, currencySymbol)} after multi-device sync (Total paid ${formatCurrency(
      loanAfter.totalPaid,
      currencySymbol
    )} / Payable ${formatCurrency(loanAfter.totalPayable, currencySymbol)}).`;
  }

  if (loanAfter.status === 'SETTLED') {
    const settlementTx = txs.find((tx) => tx.type === 'SETTLED_BY_RENEWAL');
    if (settlementTx) {
      const paymentTxs = txs.filter(
        (tx) =>
          tx.type === 'PAYMENT' &&
          tx.amount > 0 &&
          tx.createdAt >= settlementTx.createdAt
      );
      if (paymentTxs.length > 0) {
        const extra = paymentTxs.reduce((s, t) => roundMoney(s + t.amount), 0);
        return `Concurrent payment (${formatCurrency(extra, currencySymbol)}) arrived on a loan already settled by renewal.`;
      }
    }
  }

  return null;
}
