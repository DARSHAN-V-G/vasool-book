import React, { useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { COLORS } from '../theme/colors';
import { Borrower, Loan, LoanTransaction } from '../types/domain';
import { getDayActivity } from '../utils/analyticsMath';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  formatDisplayTime,
} from '../utils/format';

interface Props {
  dateIso: string;
  loans: Loan[];
  transactions: LoanTransaction[];
  borrowers: Borrower[];
  collectedTitle: string;
  givenTitle: string;
  emptyCollectedText: string;
  emptyGivenText: string;
  onSelectLoan: (loanId: string) => void;
}

export function DayActivitySections({
  dateIso,
  loans,
  transactions,
  borrowers,
  collectedTitle,
  givenTitle,
  emptyCollectedText,
  emptyGivenText,
  onSelectLoan,
}: Props) {
  const { settings, t } = useApp();
  const [activeTab, setActiveTab] = useState<'COLLECTED' | 'GIVEN'>('COLLECTED');

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const activity = useMemo(
    () => getDayActivity(loans, transactions, dateIso),
    [loans, transactions, dateIso]
  );

  const txTypeLabel = (type: LoanTransaction['type']) => {
    if (type === 'PAYMENT') return t.loanDetail.txPayment;
    if (type === 'INTEREST_PAYMENT') return t.loanDetail.txInterestPayment;
    if (type === 'PRINCIPAL_RETURN') return t.loanDetail.txPrincipalReturn;
    if (type === 'MISSED') return t.loanDetail.txMissed;
    return t.loanDetail.txSettledRenewal;
  };

  return (
    <>
      <View style={styles.toggleRow}>
        <TouchableOpacity
          style={[
            styles.toggleBtn,
            activeTab === 'COLLECTED' && styles.toggleBtnActive,
          ]}
          onPress={() => setActiveTab('COLLECTED')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.toggleBtnText,
              activeTab === 'COLLECTED' && styles.toggleBtnTextActive,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {collectedTitle} ({activity.collectedTransactions.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.toggleBtn,
            activeTab === 'GIVEN' && styles.toggleBtnActive,
          ]}
          onPress={() => setActiveTab('GIVEN')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.toggleBtnText,
              activeTab === 'GIVEN' && styles.toggleBtnTextActive,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {givenTitle} ({activity.givenLoans.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'COLLECTED' ? (
        activity.collectedTransactions.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{emptyCollectedText}</Text>
          </View>
        ) : (
          activity.collectedTransactions.map((tx) => {
            const b = borrowerMap.get(tx.borrowerId);
            return (
              <TouchableOpacity
                key={tx.id}
                style={styles.rowCard}
                onPress={() => onSelectLoan(tx.loanId)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowName}>
                    {b ? formatBorrowerDisplayName(b) : '—'}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {txTypeLabel(tx.type)}
                    {tx.dayNumber ? ` · ${t.common.day} ${tx.dayNumber}` : ''}
                    {tx.txTime ? ` · ${formatDisplayTime(tx.txTime)}` : ''}
                    {tx.note ? ` · ${tx.note}` : ''}
                  </Text>
                </View>
                <Text style={[styles.rowAmount, { color: COLORS.success }]}>
                  {formatCurrency(tx.amount, settings.currencySymbol)}
                </Text>
              </TouchableOpacity>
            );
          })
        )
      ) : activity.givenLoans.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>{emptyGivenText}</Text>
        </View>
      ) : (
        activity.givenLoans.map((loan) => {
          const b = borrowerMap.get(loan.borrowerId);
          const isMonthly = loan.loanType === 'MONTHLY_INTEREST';
          const metaText = isMonthly
            ? `${t.loanDetail.monthlyBadge} · ${t.collections.monthlyInterest}: ${formatCurrency(
                loan.monthlyInterestAmount,
                settings.currencySymbol
              )}`
            : `${loan.categoryName || `${loan.targetDays}d`}${
                loan.upfrontDeduction > 0
                  ? ` · ${t.loanDetail.upfrontCut} ${formatCurrency(
                      loan.upfrontDeduction,
                      settings.currencySymbol
                    )}`
                  : ''
              } · ${t.dashboard.periodReceivable} ${formatCurrency(
                loan.totalPayable,
                settings.currencySymbol
              )}`;
          return (
            <TouchableOpacity
              key={loan.id}
              style={styles.rowCard}
              onPress={() => onSelectLoan(loan.id)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>
                  {b ? formatBorrowerDisplayName(b) : '—'}
                </Text>
                <Text style={styles.rowMeta}>{metaText}</Text>
              </View>
              <Text style={[styles.rowAmount, { color: COLORS.primary }]}>
                {formatCurrency(loan.requestedAmount, settings.currencySymbol)}
              </Text>
            </TouchableOpacity>
          );
        })
      )}
    </>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
    gap: 4,
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBtnActive: {
    backgroundColor: COLORS.primary,
  },
  toggleBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  toggleBtnTextActive: {
    color: COLORS.white,
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  rowMeta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  rowAmount: {
    fontSize: 15,
    fontWeight: '800',
    marginLeft: 10,
  },
});
