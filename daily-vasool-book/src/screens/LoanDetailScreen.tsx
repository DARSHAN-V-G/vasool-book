import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text } from '../components/ScaledText';
import { CollectionModal } from '../components/CollectionModal';
import { NewLoanModal } from '../components/NewLoanModal';
import { SafetyRecoveryModal } from '../components/SafetyRecoveryModal';
import { useApp } from '../context/AppContext';
import { deleteLoan, deleteTransaction, listAuditLogs } from '../db/repository';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { LoanTransaction } from '../types/domain';
import {
  formatBorrowerDisplayName,
  formatCollectionSchedule,
  formatCurrency,
  formatDisplayDate,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  getDailyTransactionDayNumber,
  getEffectiveExcludedDays,
  splitDailyCollectionsByTerm,
} from '../utils/loanMath';

export function LoanDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { loanId } = route.params as { loanId: string };
  const { settings, t, borrowers, loans, transactions, refreshAll } = useApp();
  const [showCollect, setShowCollect] = useState(false);
  const [showEditLoan, setShowEditLoan] = useState(false);
  const [editingTx, setEditingTx] = useState<LoanTransaction | null>(null);
  const [showCut, setShowCut] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditCount, setAuditCount] = useState(0);

  useEffect(() => {
    let active = true;
    listAuditLogs({ loanId, limit: 100 })
      .then((rows) => {
        if (active) setAuditCount(rows.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loanId, transactions.length, loans]);

  const loan = useMemo(() => loans.find((l) => l.id === loanId) || null, [loans, loanId]);
  const borrower = useMemo(
    () => (loan ? borrowers.find((b) => b.id === loan.borrowerId) || null : null),
    [borrowers, loan]
  );
  const loanTxs = useMemo(
    () => transactions.filter((tx) => tx.loanId === loanId),
    [transactions, loanId]
  );

  if (!loan || !borrower) {
    return (
      <View style={styles.emptyCenter}>
        <Text style={styles.emptyText}>{t.common.noData}</Text>
      </View>
    );
  }

  const isMonthly = loan.loanType === 'MONTHLY_INTEREST';
  const effectiveExcludedDays = getEffectiveExcludedDays(borrower, settings);
  const progress = !isMonthly
    ? computeLoanProgress(loan, loanTxs, undefined, effectiveExcludedDays)
    : null;
  const monthlyProgress = isMonthly
    ? computeMonthlyLoanProgress(loan, loanTxs)
    : null;
  const dailySplit = !isMonthly
    ? splitDailyCollectionsByTerm(loan, loanTxs, effectiveExcludedDays)
    : null;

  const txLabel = (tx: LoanTransaction) => {
    if (tx.type === 'PAYMENT') return t.loanDetail.txPayment;
    if (tx.type === 'INTEREST_PAYMENT') return t.loanDetail.txInterestPayment;
    if (tx.type === 'PRINCIPAL_RETURN') return t.loanDetail.txPrincipalReturn;
    if (tx.type === 'MISSED') return t.loanDetail.txMissed;
    return t.loanDetail.txSettledRenewal;
  };

  const handleDeleteTx = (tx: LoanTransaction) => {
    if (tx.type === 'SETTLED_BY_RENEWAL') return;
    Alert.alert(
      t.loanDetail.undoTxTitle,
      tFormat(t.loanDetail.undoTxBody, {
        type: txLabel(tx),
        amount: formatCurrency(tx.amount, settings.currencySymbol),
      }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            await deleteTransaction(tx.id);
            await refreshAll();
          },
        },
      ]
    );
  };

  const handleDeleteLoan = () => {
    Alert.alert(
      t.loanDetail.deleteLoanConfirmTitle,
      t.loanDetail.deleteLoanConfirmBody,
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            await deleteLoan(loan.id);
            await refreshAll();
            navigation.goBack();
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.borrowerName}>
              {formatBorrowerDisplayName(borrower)}
            </Text>
            <Text style={styles.meta}>
              {formatDisplayDate(loan.startDate, settings.language)} ·{' '}
              {isMonthly
                ? tFormat(t.loanDetail.monthlyDueDay, { day: loan.monthlyDueDay })
                : `${loan.categoryName || t.newLoanModal.loanTypeDaily} · ${formatCollectionSchedule(
                    borrower.excludedDays,
                    settings.defaultExcludedDays,
                    settings.language,
                    false
                  )}`}
            </Text>
          </View>
          <View style={styles.statusPill}>
            <Text style={styles.statusText}>{t.status[loan.status]}</Text>
          </View>
        </View>

        {loan.status === 'SETTLED' && (
          <View style={[styles.banner, { backgroundColor: COLORS.accentLight }]}>
            <Text style={[styles.bannerText, { color: COLORS.accent }]}>
              {t.loanDetail.settledByBanner}
            </Text>
          </View>
        )}
        {loan.status === 'COMPLETED' && (
          <View style={[styles.banner, { backgroundColor: COLORS.successLight }]}>
            <Text style={[styles.bannerText, { color: COLORS.success }]}>
              {t.loanDetail.completedBanner}
            </Text>
          </View>
        )}

        <View style={styles.bigRemainingBox}>
          <Text style={styles.bigLabel}>
            {isMonthly ? t.loanDetail.principalRemaining : t.loanDetail.remaining}
          </Text>
          <Text style={styles.bigValue}>
            {formatCurrency(
              isMonthly
                ? monthlyProgress?.principalRemaining ?? loan.principalRemaining
                : progress?.remainingBalance ?? 0,
              settings.currencySymbol
            )}
          </Text>
          {!isMonthly && progress ? (
            <>
              <View style={styles.progressTrack}>
                <View
                  style={[styles.progressFill, { width: `${progress.progressPercent}%` }]}
                />
              </View>
              <Text style={styles.progressMeta}>
                {tFormat(t.loanDetail.progressMeta, {
                  elapsed: progress.daysElapsed,
                  target: loan.targetDays,
                  paidCount: progress.paidCount,
                })}
              </Text>
            </>
          ) : (
            <Text style={styles.progressMeta}>
              {t.loanDetail.monthsElapsedLabel}:{' '}
              {tFormat(t.loanDetail.monthsElapsedValue, {
                count: monthlyProgress?.monthsElapsed ?? 0,
              })}{' '}
              · {t.loanDetail.pendingInterestTotal}:{' '}
              {formatCurrency(
                monthlyProgress?.pendingInterestTotal ?? 0,
                settings.currencySymbol
              )}
            </Text>
          )}
        </View>

        <View style={styles.detailRow}>
          <Text style={styles.detailLbl}>{t.loanDetail.requested}</Text>
          <View style={styles.requestedRight}>
            <Text style={styles.detailVal}>
              {formatCurrency(loan.requestedAmount, settings.currencySymbol)}
            </Text>
            <TouchableOpacity
              style={[styles.showCutPill, showCut && styles.showCutPillActive]}
              onPress={() => setShowCut((prev) => !prev)}
              activeOpacity={0.75}
            >
              <Ionicons
                name={showCut ? 'eye-off-outline' : 'eye-outline'}
                size={13}
                color={showCut ? COLORS.white : COLORS.primary}
              />
              <Text style={[styles.showCutText, showCut && styles.showCutTextActive]}>
                {showCut ? t.common.hideCut : t.common.showCut}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        {showCut && (
          <>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.upfrontCut}</Text>
              <Text style={styles.detailVal}>
                - {formatCurrency(loan.upfrontDeduction, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.cashGiven}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(loan.disbursedAmount, settings.currencySymbol)}
              </Text>
            </View>
          </>
        )}
        {loan.settledOldBalance > 0 && (
          <>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.oldSettled}</Text>
              <Text style={[styles.detailVal, { color: COLORS.warning }]}>
                - {formatCurrency(loan.settledOldBalance, settings.currencySymbol)}
              </Text>
            </View>
            {showCut && (
              <View style={styles.detailRow}>
                <Text style={styles.detailLbl}>{t.loanDetail.cashHanded}</Text>
                <Text style={styles.detailVal}>
                  {formatCurrency(loan.netCashHanded, settings.currencySymbol)}
                </Text>
              </View>
            )}
          </>
        )}
        <View style={styles.divider} />
        {isMonthly ? (
          <>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>
                {tFormat(t.loanDetail.monthlyInterestAmount, {
                  rate: loan.interestRatePercent,
                })}
              </Text>
              <Text style={styles.detailVal}>
                {formatCurrency(loan.monthlyInterestAmount, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.monthsElapsedLabel}</Text>
              <Text style={styles.detailVal}>
                {tFormat(t.loanDetail.monthsElapsedValue, {
                  count: monthlyProgress?.monthsElapsed ?? 0,
                })}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.totalInterestDue}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(
                  monthlyProgress?.totalInterestDue ?? 0,
                  settings.currencySymbol
                )}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.interestCollectedTotal}</Text>
              <Text style={[styles.detailVal, { color: COLORS.success }]}>
                {formatCurrency(loan.interestPaidTotal, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.pendingInterestTotal}</Text>
              <Text
                style={[
                  styles.detailVal,
                  {
                    color:
                      (monthlyProgress?.pendingInterestTotal ?? 0) > 0
                        ? COLORS.danger
                        : COLORS.success,
                  },
                ]}
              >
                {formatCurrency(
                  monthlyProgress?.pendingInterestTotal ?? 0,
                  settings.currencySymbol
                )}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.principalReturned}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(loan.principalReturnedTotal, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.firstDue}</Text>
              <Text style={styles.detailVal}>
                {formatDisplayDate(
                  monthlyProgress?.nextDueDate || loan.startDate,
                  settings.language
                )}
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.dailyGuide}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(loan.dailyInstallment, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.totalPayable}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(loan.totalPayable, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.totalPaid}</Text>
              <Text style={[styles.detailVal, { color: COLORS.success }]}>
                {formatCurrency(loan.totalPaid, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.totalInTerm}</Text>
              <Text style={[styles.detailVal, { color: COLORS.success }]}>
                {formatCurrency(
                  dailySplit?.inTermTotal ?? 0,
                  settings.currencySymbol
                )}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.totalPostTerm}</Text>
              <Text
                style={[
                  styles.detailVal,
                  {
                    color:
                      (dailySplit?.postTermTotal ?? 0) > 0
                        ? COLORS.accent
                        : COLORS.textPrimary,
                  },
                ]}
              >
                {formatCurrency(
                  dailySplit?.postTermTotal ?? 0,
                  settings.currencySymbol
                )}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.loanDetail.firstDue}</Text>
              <Text style={styles.detailVal}>
                {formatDisplayDate(
                  progress?.firstDueDate || loan.startDate,
                  settings.language
                )}
              </Text>
            </View>
          </>
        )}

        <View style={styles.actionsRow}>
          {loan.status === 'ACTIVE' && (
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1 }]}
              onPress={() => setShowCollect(true)}
            >
              <Text style={styles.primaryBtnText}>{t.loanDetail.collectBtn}</Text>
            </TouchableOpacity>
          )}
          {loan.status !== 'SETTLED' && (
            <TouchableOpacity style={styles.editBtn} onPress={() => setShowEditLoan(true)}>
              <Ionicons name="create-outline" size={20} color={COLORS.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteLoan}>
            <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.sectionTitle}>
        {t.loanDetail.historyTitle} ({loanTxs.length})
      </Text>
      {(() => {
        const renderTxCard = (tx: LoanTransaction) => {
          const displayDay = !isMonthly
            ? getDailyTransactionDayNumber(loan, tx, effectiveExcludedDays)
            : null;
          return (
            <View key={tx.id} style={styles.txCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.txType}>{txLabel(tx)}</Text>
                <Text style={styles.txMeta}>
                  {formatDisplayDate(tx.txDate, settings.language)}
                  {!isMonthly && displayDay ? ` · ${t.common.day} ${displayDay}` : ''}
                  {tx.note ? ` · ${tx.note}` : ''}
                </Text>
              </View>
              <Text
                style={[
                  styles.txAmount,
                  tx.type === 'MISSED' && { color: COLORS.warning },
                  tx.type === 'SETTLED_BY_RENEWAL' && { color: COLORS.accent },
                ]}
              >
                {tx.type === 'MISSED'
                  ? '₹0'
                  : formatCurrency(tx.amount, settings.currencySymbol)}
              </Text>
              {tx.type !== 'SETTLED_BY_RENEWAL' && (
                <View style={styles.txActionBtns}>
                  <TouchableOpacity
                    style={styles.txDeleteBtn}
                    onPress={() => setEditingTx(tx)}
                  >
                    <Ionicons name="create-outline" size={19} color={COLORS.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.txDeleteBtn}
                    onPress={() => handleDeleteTx(tx)}
                  >
                    <Ionicons name="close-circle-outline" size={20} color={COLORS.textMuted} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        };

        if (isMonthly) {
          return loanTxs.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>{t.loanDetail.noHistory}</Text>
            </View>
          ) : (
            loanTxs.map(renderTxCard)
          );
        }

        const inTermTxs = dailySplit?.inTermTransactions ?? [];
        const postTermTxs = dailySplit?.postTermTransactions ?? [];
        const otherTxs = dailySplit?.otherTransactions ?? [];

        return (
          <>
            <View style={styles.splitSectionHeader}>
              <Text style={styles.splitSectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {tFormat(t.loanDetail.inTermSection, { target: loan.targetDays })} ({inTermTxs.length})
              </Text>
              <Text style={[styles.splitSectionTotal, { color: COLORS.success }]}>
                {formatCurrency(dailySplit?.inTermTotal ?? 0, settings.currencySymbol)}
              </Text>
            </View>
            {inTermTxs.length === 0 ? (
              <View style={styles.emptySplitCard}>
                <Text style={styles.emptyText}>{t.loanDetail.noInTermHistory}</Text>
              </View>
            ) : (
              inTermTxs.map(renderTxCard)
            )}

            <View style={[styles.splitSectionHeader, { marginTop: 12 }]}>
              <Text style={styles.splitSectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {tFormat(t.loanDetail.postTermSection, { target: loan.targetDays })} ({postTermTxs.length})
              </Text>
              <Text
                style={[
                  styles.splitSectionTotal,
                  {
                    color:
                      (dailySplit?.postTermTotal ?? 0) > 0
                        ? COLORS.accent
                        : COLORS.textSecondary,
                  },
                ]}
              >
                {formatCurrency(dailySplit?.postTermTotal ?? 0, settings.currencySymbol)}
              </Text>
            </View>
            {postTermTxs.length === 0 ? (
              <View style={styles.emptySplitCard}>
                <Text style={styles.emptyText}>{t.loanDetail.noPostTermHistory}</Text>
              </View>
            ) : (
              postTermTxs.map(renderTxCard)
            )}

            {otherTxs.length > 0 && (
              <>
                <View style={[styles.splitSectionHeader, { marginTop: 12 }]}>
                  <Text style={styles.splitSectionTitle}>
                    {t.loanDetail.otherHistorySection} ({otherTxs.length})
                  </Text>
                </View>
                {otherTxs.map(renderTxCard)}
              </>
            )}
          </>
        );
      })()}

      <CollectionModal
        visible={showCollect || editingTx !== null}
        loan={loan}
        borrower={borrower}
        loanTransactions={loanTxs}
        editingTransaction={editingTx}
        onClose={() => {
          setShowCollect(false);
          setEditingTx(null);
        }}
      />

      <NewLoanModal
        visible={showEditLoan}
        editingLoan={loan}
        onClose={() => setShowEditLoan(false)}
      />

      <TouchableOpacity
        style={styles.auditBtn}
        onPress={() => setShowAuditModal(true)}
      >
        <Ionicons name="time-outline" size={16} color={COLORS.primary} />
        <Text style={styles.auditBtnText}>
          {tFormat(t.loanDetail.editHistoryBtn, { count: auditCount })}
        </Text>
      </TouchableOpacity>

      <SafetyRecoveryModal
        visible={showAuditModal}
        initialMode="AUDIT"
        loanIdFilter={loan.id}
        onClose={() => setShowAuditModal(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  auditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  auditBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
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
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  borrowerName: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  meta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  statusPill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  banner: {
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  bannerText: {
    fontSize: 13,
    fontWeight: '700',
  },
  bigRemainingBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  bigLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  bigValue: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.primary,
    marginTop: 2,
    marginBottom: 10,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.primary,
  },
  progressMeta: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  detailLbl: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  detailVal: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  requestedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  showCutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  showCutPillActive: {
    backgroundColor: COLORS.primary,
  },
  showCutText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  showCutTextActive: {
    color: COLORS.white,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 6,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  editBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  splitSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  splitSectionTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  splitSectionTotal: {
    fontSize: 14,
    fontWeight: '800',
  },
  emptySplitCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  txType: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  txMeta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  txAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.success,
    marginLeft: 8,
  },
  txActionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 4,
  },
  txDeleteBtn: {
    padding: 6,
  },
});
