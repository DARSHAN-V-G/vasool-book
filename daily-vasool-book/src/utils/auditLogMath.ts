import {
  AuditFieldChange,
  Loan,
  LoanTransaction,
} from '../types/domain';
import { formatCurrency, formatDisplayTime, isoToDmy, roundMoney } from './format';

export const TRASH_RETENTION_DAYS = 30;

export function computeTrashExpiryIso(
  deletedAtIso: string,
  days: number = TRASH_RETENTION_DAYS
): string {
  const base = new Date(deletedAtIso);
  const ts = Number.isNaN(base.getTime()) ? Date.now() : base.getTime();
  return new Date(ts + days * 24 * 60 * 60 * 1000).toISOString();
}

export function getTrashDaysRemaining(
  expiresAtIso: string,
  nowIso: string = new Date().toISOString()
): number {
  const exp = new Date(expiresAtIso).getTime();
  const now = new Date(nowIso).getTime();
  if (Number.isNaN(exp) || Number.isNaN(now) || exp <= now) {
    return 0;
  }
  return Math.max(1, Math.ceil((exp - now) / (1000 * 60 * 60 * 24)));
}

export function buildTransactionEditChanges(
  oldTx: Pick<LoanTransaction, 'type' | 'amount' | 'txDate' | 'txTime' | 'note'>,
  newTx: Pick<LoanTransaction, 'type' | 'amount' | 'txDate' | 'txTime' | 'note'>,
  currencySymbol = '₹'
): AuditFieldChange[] {
  const changes: AuditFieldChange[] = [];

  if (oldTx.type !== newTx.type) {
    changes.push({
      field: 'Type',
      oldVal: oldTx.type,
      newVal: newTx.type,
    });
  }

  if (roundMoney(oldTx.amount) !== roundMoney(newTx.amount)) {
    changes.push({
      field: 'Amount',
      oldVal: formatCurrency(oldTx.amount, currencySymbol),
      newVal: formatCurrency(newTx.amount, currencySymbol),
    });
  }

  if (oldTx.txDate !== newTx.txDate) {
    changes.push({
      field: 'Date',
      oldVal: isoToDmy(oldTx.txDate, '/'),
      newVal: isoToDmy(newTx.txDate, '/'),
    });
  }

  if ((oldTx.txTime || '') !== (newTx.txTime || '')) {
    changes.push({
      field: 'Time',
      oldVal: formatDisplayTime(oldTx.txTime || '') || '—',
      newVal: formatDisplayTime(newTx.txTime || '') || '—',
    });
  }

  if ((oldTx.note || '').trim() !== (newTx.note || '').trim()) {
    changes.push({
      field: 'Note',
      oldVal: (oldTx.note || '').trim() || '—',
      newVal: (newTx.note || '').trim() || '—',
    });
  }

  return changes;
}

export function buildLoanEditChanges(
  oldLoan: Pick<
    Loan,
    | 'loanType'
    | 'categoryName'
    | 'requestedAmount'
    | 'upfrontDeduction'
    | 'dailyInstallment'
    | 'targetDays'
    | 'totalPayable'
    | 'interestRatePercent'
    | 'monthlyInterestAmount'
    | 'monthlyDueDay'
    | 'startDate'
    | 'notes'
  >,
  newLoan: Pick<
    Loan,
    | 'loanType'
    | 'categoryName'
    | 'requestedAmount'
    | 'upfrontDeduction'
    | 'dailyInstallment'
    | 'targetDays'
    | 'totalPayable'
    | 'interestRatePercent'
    | 'monthlyInterestAmount'
    | 'monthlyDueDay'
    | 'startDate'
    | 'notes'
  >,
  currencySymbol = '₹'
): AuditFieldChange[] {
  const changes: AuditFieldChange[] = [];

  if (roundMoney(oldLoan.requestedAmount) !== roundMoney(newLoan.requestedAmount)) {
    changes.push({
      field: 'Adappu / Principal',
      oldVal: formatCurrency(oldLoan.requestedAmount, currencySymbol),
      newVal: formatCurrency(newLoan.requestedAmount, currencySymbol),
    });
  }

  if (roundMoney(oldLoan.upfrontDeduction) !== roundMoney(newLoan.upfrontDeduction)) {
    changes.push({
      field: 'Interest Deducted',
      oldVal: formatCurrency(oldLoan.upfrontDeduction, currencySymbol),
      newVal: formatCurrency(newLoan.upfrontDeduction, currencySymbol),
    });
  }

  if (oldLoan.loanType === 'MONTHLY_INTEREST') {
    if (roundMoney(oldLoan.interestRatePercent) !== roundMoney(newLoan.interestRatePercent)) {
      changes.push({
        field: 'Interest %',
        oldVal: `${oldLoan.interestRatePercent}%`,
        newVal: `${newLoan.interestRatePercent}%`,
      });
    }
    if (roundMoney(oldLoan.monthlyInterestAmount) !== roundMoney(newLoan.monthlyInterestAmount)) {
      changes.push({
        field: 'Monthly Interest',
        oldVal: formatCurrency(oldLoan.monthlyInterestAmount, currencySymbol),
        newVal: formatCurrency(newLoan.monthlyInterestAmount, currencySymbol),
      });
    }
    if (oldLoan.monthlyDueDay !== newLoan.monthlyDueDay) {
      changes.push({
        field: 'Due Day',
        oldVal: String(oldLoan.monthlyDueDay),
        newVal: String(newLoan.monthlyDueDay),
      });
    }
  } else {
    if ((oldLoan.categoryName || '') !== (newLoan.categoryName || '')) {
      changes.push({
        field: 'Category',
        oldVal: oldLoan.categoryName || '—',
        newVal: newLoan.categoryName || '—',
      });
    }
    if (roundMoney(oldLoan.dailyInstallment) !== roundMoney(newLoan.dailyInstallment)) {
      changes.push({
        field: 'Daily Amount',
        oldVal: formatCurrency(oldLoan.dailyInstallment, currencySymbol),
        newVal: formatCurrency(newLoan.dailyInstallment, currencySymbol),
      });
    }
    if (oldLoan.targetDays !== newLoan.targetDays) {
      changes.push({
        field: 'Target Days',
        oldVal: String(oldLoan.targetDays),
        newVal: String(newLoan.targetDays),
      });
    }
    if (roundMoney(oldLoan.totalPayable) !== roundMoney(newLoan.totalPayable)) {
      changes.push({
        field: 'Total Receivable',
        oldVal: formatCurrency(oldLoan.totalPayable, currencySymbol),
        newVal: formatCurrency(newLoan.totalPayable, currencySymbol),
      });
    }
  }

  if (oldLoan.startDate !== newLoan.startDate) {
    changes.push({
      field: 'Start Date',
      oldVal: isoToDmy(oldLoan.startDate, '/'),
      newVal: isoToDmy(newLoan.startDate, '/'),
    });
  }

  if ((oldLoan.notes || '').trim() !== (newLoan.notes || '').trim()) {
    changes.push({
      field: 'Note',
      oldVal: (oldLoan.notes || '').trim() || '—',
      newVal: (newLoan.notes || '').trim() || '—',
    });
  }

  return changes;
}

export function buildChangesSummary(changes: AuditFieldChange[]): string {
  if (changes.length === 0) return '';
  return changes
    .map((c) => `${c.field}: ${c.oldVal} → ${c.newVal}`)
    .join(' · ');
}
