import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  ScrollView,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text } from '../components/ScaledText';
import { BorrowerFormModal } from '../components/BorrowerFormModal';
import { CollectionModal } from '../components/CollectionModal';
import { NewLoanModal } from '../components/NewLoanModal';
import { WeekdayPickerModal } from '../components/WeekdayPickerModal';
import { useApp } from '../context/AppContext';
import { changeBorrowerCollectionDay, deleteBorrower } from '../db/repository';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Loan, LoanTransaction, WeekdayIndex } from '../types/domain';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  formatDisplayDate,
  getWeekdayName,
  parsePhoneNumbers,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  getLoanOutstandingAmount,
} from '../utils/loanMath';

export function BorrowerDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { borrowerId } = route.params as { borrowerId: string };
  const { settings, t, borrowers, loans, transactions, refreshAll } = useApp();

  const [showEditModal, setShowEditModal] = useState(false);
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [showNewLoanModal, setShowNewLoanModal] = useState(false);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [collectingLoan, setCollectingLoan] = useState<Loan | null>(null);
  const [showCut, setShowCut] = useState(false);

  const borrower = useMemo(
    () => borrowers.find((b) => b.id === borrowerId) || null,
    [borrowers, borrowerId]
  );

  const borrowerLoans = useMemo(
    () => loans.filter((l) => l.borrowerId === borrowerId),
    [loans, borrowerId]
  );

  const activeLoans = useMemo(
    () => borrowerLoans.filter((l) => l.status === 'ACTIVE'),
    [borrowerLoans]
  );
  const closedLoans = useMemo(
    () => borrowerLoans.filter((l) => l.status !== 'ACTIVE'),
    [borrowerLoans]
  );

  const txByLoan = useMemo(() => {
    const map = new Map<string, LoanTransaction[]>();
    for (const tx of transactions) {
      if (tx.borrowerId !== borrowerId) continue;
      const list = map.get(tx.loanId) || [];
      list.push(tx);
      map.set(tx.loanId, list);
    }
    return map;
  }, [transactions, borrowerId]);

  if (!borrower) {
    return (
      <View style={styles.emptyCenter}>
        <Text style={styles.emptyText}>{t.common.noData}</Text>
      </View>
    );
  }

  const totalPending = activeLoans.reduce(
    (sum, l) => sum + getLoanOutstandingAmount(l),
    0
  );
  const totalWeeklyGuide = activeLoans
    .filter((l) => l.loanType !== 'MONTHLY_INTEREST')
    .reduce((sum, l) => sum + l.weeklyInstallment, 0);

  const displayName = formatBorrowerDisplayName(borrower);
  const phones = parsePhoneNumbers(borrower.phone);

  const handleCopyPhone = async (num: string) => {
    await Clipboard.setStringAsync(num);
    Alert.alert(
      t.common.copied,
      tFormat(t.borrowers.copiedToast, { phone: num })
    );
  };

  const handleShareSummary = async () => {
    if (activeLoans.length === 0) {
      Alert.alert(
        t.common.share,
        tFormat(t.borrowerDetail.noPendingToShare, { name: displayName })
      );
      return;
    }

    const lines: string[] = [
      tFormat(t.borrowerDetail.shareMessageHeader, { name: displayName }),
      '---',
    ];
    activeLoans.forEach((loan, idx) => {
      const rem = getLoanOutstandingAmount(loan);
      if (loan.loanType === 'MONTHLY_INTEREST') {
        lines.push(
          `#${idx + 1} (${t.loanDetail.monthlyBadge}): ${t.collections.principalRemaining} ${formatCurrency(rem, settings.currencySymbol)} | ${t.collections.monthlyInterest}: ${formatCurrency(loan.monthlyInterestAmount, settings.currencySymbol)}`
        );
      } else {
        lines.push(
          tFormat(t.borrowerDetail.shareMessageLoan, {
            num: idx + 1,
            remaining: formatCurrency(rem, settings.currencySymbol),
            paid: formatCurrency(loan.totalPaid, settings.currencySymbol),
            total: formatCurrency(loan.totalPayable, settings.currencySymbol),
          })
        );
      }
    });
    lines.push(
      tFormat(t.borrowerDetail.shareMessageFooter, {
        weekly: formatCurrency(totalWeeklyGuide, settings.currencySymbol),
        day: getWeekdayName(borrower.collectionDay, settings.language),
      })
    );

    await Share.share({ message: lines.join('\n') });
  };

  const handleChangeCollectionDay = (nextDay: WeekdayIndex) => {
    if (nextDay === borrower.collectionDay) return;

    const applyDayChange = async () => {
      await changeBorrowerCollectionDay(borrower.id, nextDay);
      await refreshAll();
    };

    if (activeLoans.length > 0) {
      Alert.alert(
        t.borrowerDetail.changeDayConfirmTitle,
        tFormat(t.borrowerDetail.changeDayConfirmBody, {
          name: displayName,
          oldDay: getWeekdayName(borrower.collectionDay, settings.language),
          newDay: getWeekdayName(nextDay, settings.language),
          count: activeLoans.length,
        }),
        [
          { text: t.common.cancel, style: 'cancel' },
          {
            text: t.common.confirm,
            onPress: () => {
              applyDayChange().catch((err) =>
                Alert.alert(t.common.error, (err as Error).message)
              );
            },
          },
        ]
      );
      return;
    }

    applyDayChange().catch((err) =>
      Alert.alert(t.common.error, (err as Error).message)
    );
  };

  const handleDeleteBorrower = () => {
    Alert.alert(
      t.borrowers.deleteConfirmTitle,
      tFormat(t.borrowers.deleteConfirmBody, { name: displayName }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            await deleteBorrower(borrower.id);
            await refreshAll();
            navigation.goBack();
          },
        },
      ]
    );
  };

  const renderLoanCard = (loan: Loan) => {
    const txs = txByLoan.get(loan.id) || [];
    const isMonthly = loan.loanType === 'MONTHLY_INTEREST';
    const progress = !isMonthly ? computeLoanProgress(loan, txs) : null;
    const monthlyProgress = isMonthly ? computeMonthlyLoanProgress(loan, txs) : null;
    const isActive = loan.status === 'ACTIVE';

    return (
      <TouchableOpacity
        key={loan.id}
        style={styles.loanCard}
        onPress={() => navigation.navigate('LoanDetail', { loanId: loan.id })}
      >
        <View style={styles.rowBetween}>
          <Text style={styles.loanDate}>
            {formatDisplayDate(loan.startDate, settings.language)}
            {isMonthly ? ` · ${t.loanDetail.monthlyBadge}` : ''}
          </Text>
          <View
            style={[
              styles.statusPill,
              isActive
                ? { backgroundColor: COLORS.primaryLight }
                : { backgroundColor: COLORS.surfaceMuted },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                isActive ? { color: COLORS.primary } : { color: COLORS.textSecondary },
              ]}
            >
              {t.status[loan.status]}
            </Text>
          </View>
        </View>

        <View style={styles.loanGrid}>
          <View style={styles.loanCell}>
            <Text style={styles.cellLabel}>{t.borrowerDetail.requestedAmount}</Text>
            <Text style={styles.cellValue}>
              {formatCurrency(loan.requestedAmount, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.loanCell}>
            <Text style={styles.cellLabel}>
              {isMonthly ? t.collections.monthlyInterest : t.borrowerDetail.totalReturn}
            </Text>
            <Text style={styles.cellValue}>
              {formatCurrency(
                isMonthly ? loan.monthlyInterestAmount : loan.totalPayable,
                settings.currencySymbol
              )}
            </Text>
          </View>
          <View style={styles.loanCell}>
            <Text style={styles.cellLabel}>
              {isMonthly ? t.collections.principalRemaining : t.borrowerDetail.remaining}
            </Text>
            <Text style={[styles.cellValue, { color: COLORS.primary }]}>
              {formatCurrency(
                isMonthly
                  ? monthlyProgress?.principalRemaining ?? loan.principalRemaining
                  : progress?.remainingBalance ?? 0,
                settings.currencySymbol
              )}
            </Text>
          </View>
        </View>

        {showCut && (
          <Text style={styles.cutInfoNote}>
            {t.loanDetail.upfrontCut}:{' '}
            {formatCurrency(loan.upfrontDeduction, settings.currencySymbol)} ·{' '}
            {t.loanDetail.cashGiven}:{' '}
            {formatCurrency(loan.disbursedAmount, settings.currencySymbol)}
          </Text>
        )}

        {loan.settledOldBalance > 0 && (
          <Text style={styles.settledNote}>
            {t.borrowerDetail.settledOld}:{' '}
            {formatCurrency(loan.settledOldBalance, settings.currencySymbol)}
            {showCut
              ? ` · ${t.borrowerDetail.netCashHanded}: ${formatCurrency(
                  loan.netCashHanded,
                  settings.currencySymbol
                )}`
              : ''}
          </Text>
        )}

        {!isMonthly && progress && (
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${progress.progressPercent}%` }]}
            />
          </View>
        )}

        <View style={styles.cardFooter}>
          <Text style={styles.footerMeta}>
            {isMonthly
              ? `${tFormat(t.collections.monthsPassedShort, {
                  count: monthlyProgress?.monthsElapsed ?? 0,
                })} · ${t.collections.interestEarned}: ${formatCurrency(
                  loan.interestPaidTotal,
                  settings.currencySymbol
                )} · ${t.collections.pendingInterestShort}: ${formatCurrency(
                  monthlyProgress?.pendingInterestTotal ?? 0,
                  settings.currencySymbol
                )}`
              : `${tFormat(t.collections.weekProgress, {
                  elapsed: progress?.weeksElapsed ?? 0,
                  target: loan.targetWeeks,
                })} · ${t.borrowerDetail.paidSoFar}: ${formatCurrency(
                  loan.totalPaid,
                  settings.currencySymbol
                )}`}
          </Text>

          <View style={styles.footerActions}>
            {loan.status !== 'SETTLED' && (
              <TouchableOpacity
                style={styles.miniEditBtn}
                onPress={() => setEditingLoan(loan)}
              >
                <Ionicons name="create-outline" size={16} color={COLORS.primary} />
              </TouchableOpacity>
            )}
            {isActive && (
              <TouchableOpacity
                style={styles.miniCollectBtn}
                onPress={() => setCollectingLoan(loan)}
              >
                <Text style={styles.miniCollectText}>
                  {t.borrowerDetail.collectNow}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.profileCard}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{displayName}</Text>
            <View style={styles.dayRow}>
              <Text style={styles.meta}>
                {getWeekdayName(borrower.collectionDay, settings.language)}
              </Text>
              <TouchableOpacity
                style={styles.changeDayPill}
                onPress={() => setShowDayPicker(true)}
              >
                <Ionicons name="swap-horizontal" size={13} color={COLORS.primary} />
                <Text style={styles.changeDayText}>
                  {t.borrowerDetail.changeDayBtn}
                </Text>
              </TouchableOpacity>
            </View>
            {!!borrower.notes && <Text style={styles.notes}>{borrower.notes}</Text>}
            {phones.length > 0 && (
              <View style={styles.phoneList}>
                {phones.map((num) => (
                  <View key={num} style={styles.phoneRow}>
                    <Text style={styles.phone}>{num}</Text>
                    <TouchableOpacity
                      style={styles.phoneActionBtn}
                      onPress={() => handleCopyPhone(num)}
                    >
                      <Ionicons name="copy-outline" size={14} color={COLORS.primary} />
                      <Text style={styles.phoneActionText}>{t.common.copy}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.phoneActionBtn}
                      onPress={() => Linking.openURL(`tel:${num}`)}
                    >
                      <Ionicons name="call-outline" size={14} color={COLORS.accent} />
                      <Text style={[styles.phoneActionText, { color: COLORS.accent }]}>
                        {t.common.call}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.iconActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => setShowEditModal(true)}
            >
              <Ionicons name="create-outline" size={20} color={COLORS.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={handleDeleteBorrower}>
              <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.summaryRow}>
          <View>
            <Text style={styles.summaryLbl}>{t.borrowerDetail.totalPending}</Text>
            <Text style={styles.summaryVal}>
              {formatCurrency(totalPending, settings.currencySymbol)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.summaryLbl}>{t.borrowerDetail.weeklyGuideTotal}</Text>
            <Text style={styles.summaryValSub}>
              {formatCurrency(totalWeeklyGuide, settings.currencySymbol)}
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1.4 }]}
            onPress={() => setShowNewLoanModal(true)}
          >
            <Ionicons name="add-circle-outline" size={18} color={COLORS.white} />
            <Text style={styles.primaryBtnText}>{t.borrowerDetail.giveNewLoan}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryBtn} onPress={handleShareSummary}>
            <Ionicons name="share-social-outline" size={18} color={COLORS.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
          {t.borrowerDetail.activeLoansSection} ({activeLoans.length})
        </Text>
        {borrowerLoans.length > 0 && (
          <TouchableOpacity
            style={[styles.showCutPill, showCut && styles.showCutPillActive]}
            onPress={() => setShowCut((prev) => !prev)}
            activeOpacity={0.75}
          >
            <Ionicons
              name={showCut ? 'eye-off-outline' : 'eye-outline'}
              size={14}
              color={showCut ? COLORS.white : COLORS.primary}
            />
            <Text style={[styles.showCutText, showCut && styles.showCutTextActive]}>
              {showCut ? t.common.hideCut : t.common.showCut}
            </Text>
          </TouchableOpacity>
        )}
      </View>
      {activeLoans.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>{t.borrowerDetail.noLoans}</Text>
        </View>
      ) : (
        activeLoans.map(renderLoanCard)
      )}

      {closedLoans.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>
            {t.borrowerDetail.closedLoansSection} ({closedLoans.length})
          </Text>
          {closedLoans.map(renderLoanCard)}
        </>
      )}

      <BorrowerFormModal
        visible={showEditModal}
        editingBorrower={borrower}
        onClose={() => setShowEditModal(false)}
      />

      <NewLoanModal
        visible={showNewLoanModal || editingLoan !== null}
        initialBorrowerId={editingLoan ? undefined : borrower.id}
        editingLoan={editingLoan}
        onClose={() => {
          setShowNewLoanModal(false);
          setEditingLoan(null);
        }}
      />

      <CollectionModal
        visible={collectingLoan !== null}
        loan={collectingLoan}
        borrower={borrower}
        loanTransactions={collectingLoan ? txByLoan.get(collectingLoan.id) || [] : []}
        onClose={() => setCollectingLoan(null)}
      />

      <WeekdayPickerModal
        visible={showDayPicker}
        selectedDay={borrower.collectionDay}
        title={t.borrowers.selectDayTitle}
        onSelect={handleChangeCollectionDay}
        onClose={() => setShowDayPicker(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 14,
    paddingBottom: 34,
  },
  emptyCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 14,
  },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  name: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  meta: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 5,
  },
  changeDayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: COLORS.primaryLight,
  },
  changeDayText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  phone: {
    fontSize: 13,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  phoneList: {
    gap: 6,
    marginTop: 8,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  phoneActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
  },
  phoneActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  notes: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 4,
  },
  iconActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    padding: 12,
    marginTop: 14,
    marginBottom: 12,
  },
  summaryLbl: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  summaryVal: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.primary,
    marginTop: 2,
  },
  summaryValSub: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 10,
  },
  primaryBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 14,
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  showCutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  showCutPillActive: {
    backgroundColor: COLORS.primary,
  },
  showCutText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  showCutTextActive: {
    color: COLORS.white,
  },
  cutInfoNote: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    fontWeight: '600',
    marginBottom: 6,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  loanCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  loanDate: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  statusPill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  loanGrid: {
    flexDirection: 'row',
    marginTop: 10,
    marginBottom: 8,
  },
  loanCell: {
    flex: 1,
  },
  cellLabel: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  cellValue: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  settledNote: {
    fontSize: 11,
    color: COLORS.warning,
    fontWeight: '600',
    marginBottom: 8,
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.primary,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerMeta: {
    fontSize: 12,
    color: COLORS.textSecondary,
    flex: 1,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniEditBtn: {
    backgroundColor: COLORS.primaryLight,
    padding: 7,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniCollectBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  miniCollectText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
});
