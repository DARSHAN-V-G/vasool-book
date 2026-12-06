import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from './ScaledText';
import { useApp } from '../context/AppContext';
import { CalendarPickerModal } from './CalendarPickerModal';
import {
  recordLoanPaymentOrSkip,
  updateTransaction,
} from '../db/repository';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  Borrower,
  Loan,
  LoanTransaction,
  WeekdayIndex,
} from '../types/domain';
import {
  addDaysIso,
  dmyToIso,
  formatBorrowerDisplayName,
  formatCurrency,
  getMostRecentWeekdayIso,
  getWeekdayFromIso,
  getWeekdayName,
  isoToDmy,
  roundMoney,
  toIsoDate,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  getLoanOutstandingAmount,
} from '../utils/loanMath';

interface Props {
  visible: boolean;
  loan: Loan | null;
  borrower: Borrower | null;
  loanTransactions: LoanTransaction[];
  allowLoanSelect?: boolean;
  initialDateIso?: string;
  editingTransaction?: LoanTransaction | null;
  onClose: () => void;
}

export function CollectionModal({
  visible,
  loan,
  borrower,
  loanTransactions,
  allowLoanSelect = false,
  initialDateIso,
  editingTransaction = null,
  onClose,
}: Props) {
  const isEdit = Boolean(editingTransaction);
  const { settings, t, borrowers, loans, transactions, refreshAll } = useApp();

  const [selectedLoanId, setSelectedLoanId] = useState<string>('');
  const [borrowerSearch, setBorrowerSearch] = useState('');
  const [monthlyPayType, setMonthlyPayType] = useState<
    'INTEREST_PAYMENT' | 'PRINCIPAL_RETURN'
  >('INTEREST_PAYMENT');
  const [amountText, setAmountText] = useState('');
  const [txDate, setTxDate] = useState(() => isoToDmy(toIsoDate()));
  const [note, setNote] = useState('');
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const isManualMode = Boolean(allowLoanSelect && !loan && !editingTransaction);
  const selectedIso = useMemo(() => dmyToIso(txDate) || toIsoDate(), [txDate]);
  const selectedTxDow = useMemo(
    () => getWeekdayFromIso(selectedIso),
    [selectedIso]
  );

  const isLoanEligibleForDay = (targetLoan: Loan, day: WeekdayIndex): boolean => {
    if (targetLoan.loanType === 'MONTHLY_INTEREST') return true;
    const targetBorrower = borrowerMap.get(targetLoan.borrowerId);
    const assignedDay = targetBorrower?.collectionDay ?? targetLoan.collectionDay;
    return assignedDay === day;
  };

  const activeLoanOptions = useMemo(() => {
    const q = borrowerSearch.trim().toLowerCase();
    return loans
      .filter((l) => l.status === 'ACTIVE')
      .map((l) => ({ loan: l, borrower: borrowerMap.get(l.borrowerId) || null }))
      .filter((item) => {
        if (!item.borrower) return false;
        if (isManualMode && !isLoanEligibleForDay(item.loan, selectedTxDow)) {
          return false;
        }
        if (!q) return true;
        const hay = `${item.borrower.name} ${item.borrower.secondName} ${item.borrower.notes}`.toLowerCase();
        return hay.includes(q);
      });
  }, [loans, borrowerMap, borrowerSearch, isManualMode, selectedTxDow]);

  const effectiveLoan: Loan | null = useMemo(() => {
    if (loan) return loan;
    if (!allowLoanSelect) return null;
    return loans.find((l) => l.id === selectedLoanId && l.status === 'ACTIVE') || null;
  }, [loan, allowLoanSelect, loans, selectedLoanId]);

  const effectiveBorrower: Borrower | null = useMemo(() => {
    if (borrower) return borrower;
    if (!effectiveLoan) return null;
    return borrowerMap.get(effectiveLoan.borrowerId) || null;
  }, [borrower, effectiveLoan, borrowerMap]);

  const effectiveTransactions = useMemo(() => {
    if (loan) return loanTransactions;
    if (!effectiveLoan) return [];
    return transactions.filter((tx) => tx.loanId === effectiveLoan.id);
  }, [loan, loanTransactions, effectiveLoan, transactions]);

  const isMonthly = effectiveLoan?.loanType === 'MONTHLY_INTEREST';

  const progress =
    effectiveLoan && !isMonthly
      ? computeLoanProgress(effectiveLoan, effectiveTransactions)
      : null;
  const monthlyProgress =
    effectiveLoan && isMonthly
      ? computeMonthlyLoanProgress(effectiveLoan, effectiveTransactions)
      : null;

  const remaining = effectiveLoan ? getLoanOutstandingAmount(effectiveLoan) : 0;
  const isFinalSmallerThanGuide =
    effectiveLoan !== null &&
    !isMonthly &&
    remaining > 0 &&
    remaining < effectiveLoan.weeklyInstallment;
  const defaultCollectAmount = effectiveLoan
    ? isMonthly
      ? monthlyProgress?.thisMonthInterestRemaining &&
        monthlyProgress.thisMonthInterestRemaining > 0
        ? monthlyProgress.thisMonthInterestRemaining
        : effectiveLoan.monthlyInterestAmount
      : isFinalSmallerThanGuide
        ? remaining
        : Math.min(remaining, effectiveLoan.weeklyInstallment)
    : 0;

  const suggestInitialAmount = (target: Loan, payType: 'INTEREST_PAYMENT' | 'PRINCIPAL_RETURN') => {
    if (target.loanType === 'MONTHLY_INTEREST') {
      return payType === 'PRINCIPAL_RETURN'
        ? target.principalRemaining
        : target.monthlyInterestAmount;
    }
    const rem = Math.max(0, target.totalPayable - target.totalPaid);
    return rem < target.weeklyInstallment ? rem : target.weeklyInstallment;
  };

  useEffect(() => {
    if (!visible) return;

    if (editingTransaction) {
      const payType =
        editingTransaction.type === 'PRINCIPAL_RETURN'
          ? 'PRINCIPAL_RETURN'
          : 'INTEREST_PAYMENT';
      setTxDate(isoToDmy(editingTransaction.txDate));
      setNote(editingTransaction.note || '');
      setCalendarVisible(false);
      setBorrowerSearch('');
      setMonthlyPayType(payType);
      setSelectedLoanId(editingTransaction.loanId);
      if (editingTransaction.amount > 0) {
        setAmountText(String(editingTransaction.amount));
      } else if (loan) {
        const suggested = suggestInitialAmount(loan, payType);
        setAmountText(suggested > 0 ? String(suggested) : '');
      } else {
        setAmountText('');
      }
      return;
    }

    let startIso = initialDateIso || toIsoDate();
    if (loan && loan.loanType !== 'MONTHLY_INTEREST') {
      const targetDay =
        borrower?.collectionDay ??
        borrowerMap.get(loan.borrowerId)?.collectionDay ??
        loan.collectionDay;
      startIso =
        initialDateIso && getWeekdayFromIso(initialDateIso) === targetDay
          ? initialDateIso
          : getMostRecentWeekdayIso(targetDay);
    }

    setTxDate(isoToDmy(startIso));
    setNote('');
    setCalendarVisible(false);
    setBorrowerSearch('');
    setMonthlyPayType('INTEREST_PAYMENT');

    if (loan) {
      setSelectedLoanId(loan.id);
      const suggested = suggestInitialAmount(loan, 'INTEREST_PAYMENT');
      setAmountText(suggested > 0 ? String(suggested) : '');
    } else if (allowLoanSelect) {
      const startDow = getWeekdayFromIso(startIso);
      const firstEligible =
        loans.find(
          (l) => l.status === 'ACTIVE' && isLoanEligibleForDay(l, startDow)
        ) || null;
      setSelectedLoanId(firstEligible?.id || '');
      if (firstEligible) {
        const suggested = suggestInitialAmount(firstEligible, 'INTEREST_PAYMENT');
        setAmountText(suggested > 0 ? String(suggested) : '');
      } else {
        setAmountText('');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, loan, editingTransaction, allowLoanSelect, initialDateIso]);

  const applySelectedDateIso = (nextIso: string) => {
    setTxDate(isoToDmy(nextIso));
    if (isManualMode) {
      const nextDow = getWeekdayFromIso(nextIso);
      const current = loans.find(
        (l) => l.id === selectedLoanId && l.status === 'ACTIVE'
      );
      if (!current || !isLoanEligibleForDay(current, nextDow)) {
        const nextLoan =
          loans.find(
            (l) => l.status === 'ACTIVE' && isLoanEligibleForDay(l, nextDow)
          ) || null;
        setSelectedLoanId(nextLoan?.id || '');
        setMonthlyPayType('INTEREST_PAYMENT');
        if (nextLoan) {
          const suggested = suggestInitialAmount(nextLoan, 'INTEREST_PAYMENT');
          setAmountText(suggested > 0 ? String(suggested) : '');
        } else {
          setAmountText('');
        }
      }
    }
  };

  const handleSelectManualLoan = (target: Loan) => {
    setSelectedLoanId(target.id);
    setMonthlyPayType('INTEREST_PAYMENT');
    const suggested = suggestInitialAmount(target, 'INTEREST_PAYMENT');
    setAmountText(suggested > 0 ? String(suggested) : '');
  };

  if (!visible) return null;

  const validateDate = (): string | null => {
    const cleanDate = dmyToIso(txDate);
    if (!cleanDate) {
      Alert.alert(t.common.error, t.collectionModal.invalidDate);
      return null;
    }
    return cleanDate;
  };

  const handleSavePayment = async () => {
    if (!effectiveLoan || !effectiveBorrower) return;
    const parsed = roundMoney(Number(amountText));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      Alert.alert(t.common.error, t.collectionModal.invalidAmount);
      return;
    }

    const maxWeeklyAllowed =
      editingTransaction && editingTransaction.type === 'PAYMENT'
        ? roundMoney(remaining + editingTransaction.amount)
        : remaining;
    const maxPrincipalAllowed =
      editingTransaction && editingTransaction.type === 'PRINCIPAL_RETURN'
        ? roundMoney(remaining + editingTransaction.amount)
        : remaining;

    if (isMonthly) {
      if (monthlyPayType === 'PRINCIPAL_RETURN' && parsed > maxPrincipalAllowed) {
        Alert.alert(
          t.collectionModal.overpayWarningTitle,
          tFormat(t.collectionModal.principalOverpayBody, {
            remaining: formatCurrency(maxPrincipalAllowed, settings.currencySymbol),
          })
        );
        return;
      }
    } else if (parsed > maxWeeklyAllowed) {
      Alert.alert(
        t.collectionModal.overpayWarningTitle,
        tFormat(t.collectionModal.overpayWarningBody, {
          remaining: formatCurrency(maxWeeklyAllowed, settings.currencySymbol),
        })
      );
      return;
    }

    const cleanDate = validateDate();
    if (!cleanDate) return;

    const txType = isMonthly ? monthlyPayType : 'PAYMENT';

    try {
      setSubmitting(true);
      if (editingTransaction) {
        await updateTransaction({
          txId: editingTransaction.id,
          type: txType,
          amount: parsed,
          txDate: cleanDate,
          note,
        });
      } else {
        await recordLoanPaymentOrSkip({
          loanId: effectiveLoan.id,
          type: txType,
          amount: parsed,
          txDate: cleanDate,
          note,
        });
      }
      await refreshAll();
      onClose();
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkSkipped = () => {
    if (!effectiveLoan || !effectiveBorrower) return;
    const cleanDate = validateDate();
    if (!cleanDate) return;

    Alert.alert(
      t.collectionModal.skipConfirmTitle,
      tFormat(t.collectionModal.skipConfirmBody, {
        name: formatBorrowerDisplayName(effectiveBorrower),
      }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.confirm,
          onPress: async () => {
            try {
              setSubmitting(true);
              if (editingTransaction) {
                await updateTransaction({
                  txId: editingTransaction.id,
                  type: 'MISSED',
                  amount: 0,
                  txDate: cleanDate,
                  note,
                });
              } else {
                await recordLoanPaymentOrSkip({
                  loanId: effectiveLoan.id,
                  type: 'MISSED',
                  amount: 0,
                  txDate: cleanDate,
                  note,
                });
              }
              await refreshAll();
              onClose();
            } catch (err) {
              Alert.alert(t.common.error, (err as Error).message);
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const lockedWeekday: WeekdayIndex | undefined =
    !isManualMode && effectiveLoan && effectiveLoan.loanType !== 'MONTHLY_INTEREST'
      ? effectiveBorrower?.collectionDay ?? effectiveLoan.collectionDay
      : undefined;

  const renderDateField = () => {
    const yesterdayIso = addDaysIso(toIsoDate(), -1);
    const todayIso = toIsoDate();
    const canPickYesterday =
      lockedWeekday === undefined || getWeekdayFromIso(yesterdayIso) === lockedWeekday;
    const canPickToday =
      lockedWeekday === undefined || getWeekdayFromIso(todayIso) === lockedWeekday;

    return (
      <View style={styles.fieldGroup}>
        <View style={styles.labelWithBtns}>
          <Text style={styles.fieldLabel}>{t.collectionModal.dateLabel}</Text>
          {(canPickYesterday || canPickToday) && (
            <View style={styles.miniLinks}>
              {canPickYesterday && (
                <TouchableOpacity
                  style={styles.miniPill}
                  onPress={() => applySelectedDateIso(yesterdayIso)}
                >
                  <Text style={styles.miniLinkText}>
                    {t.collectionModal.yesterdayBtn}
                  </Text>
                </TouchableOpacity>
              )}
              {canPickToday && (
                <TouchableOpacity
                  style={styles.miniPill}
                  onPress={() => applySelectedDateIso(todayIso)}
                >
                  <Text style={styles.miniLinkText}>
                    {t.collectionModal.todayBtn}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
        <TouchableOpacity
          style={styles.datePickerBtn}
          onPress={() => setCalendarVisible(true)}
          activeOpacity={0.75}
        >
          <View style={styles.datePickerLeft}>
            <Ionicons name="calendar-outline" size={18} color={COLORS.primary} />
            <Text style={styles.datePickerText}>
              {txDate} ({getWeekdayName(selectedTxDow, settings.language, true)})
            </Text>
          </View>
          <Ionicons name="chevron-down" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {isEdit
                ? t.collectionModal.editTitle
                : isManualMode
                  ? t.collectionModal.manualTitle
                  : t.collectionModal.title}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
          >
            {isManualMode && (
              <View style={styles.pickerSection}>
                {renderDateField()}
                <TextInput
                  style={styles.input}
                  value={borrowerSearch}
                  onChangeText={setBorrowerSearch}
                  placeholder={t.collectionModal.searchBorrowerPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />
                {activeLoanOptions.length === 0 ? (
                  <Text style={styles.emptyLoansText}>
                    {tFormat(t.collectionModal.noLoansForSelectedDay, {
                      day: getWeekdayName(selectedTxDow, settings.language),
                    })}
                  </Text>
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="always"
                    style={styles.loanChipsScroll}
                  >
                    {activeLoanOptions.map(({ loan: l, borrower: b }) => {
                      if (!b) return null;
                      const active = l.id === selectedLoanId;
                      const rem = getLoanOutstandingAmount(l);
                      return (
                        <TouchableOpacity
                          key={l.id}
                          style={[
                            styles.loanChip,
                            active && styles.loanChipActive,
                          ]}
                          onPress={() => handleSelectManualLoan(l)}
                        >
                          <Text
                            style={[
                              styles.loanChipName,
                              active && styles.loanChipTextActive,
                            ]}
                          >
                            {formatBorrowerDisplayName(b)}
                          </Text>
                          <Text
                            style={[
                              styles.loanChipMeta,
                              active && styles.loanChipTextActive,
                            ]}
                          >
                            {l.loanType === 'MONTHLY_INTEREST'
                              ? `${t.loanDetail.monthlyBadge} · `
                              : `${getWeekdayName(l.collectionDay, settings.language, true)} · `}
                            {formatCurrency(rem, settings.currencySymbol)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            )}

            {effectiveLoan && effectiveBorrower && (progress || monthlyProgress) && (
              <>
                <View style={styles.infoBox}>
                  <Text style={styles.borrowerName}>
                    {formatBorrowerDisplayName(effectiveBorrower)} ·{' '}
                    {isMonthly
                      ? tFormat(t.collections.monthlyDueDay, {
                        day: effectiveLoan.monthlyDueDay,
                      })
                      : getWeekdayName(
                        effectiveLoan.collectionDay,
                        settings.language,
                        true
                      )}
                  </Text>
                  <View style={styles.statsRow}>
                    <View>
                      <Text style={styles.statLabel}>
                        {isMonthly
                          ? t.collectionModal.monthlyPrincipalLabel
                          : t.collectionModal.remainingLabel}
                      </Text>
                      <Text style={styles.statValue}>
                        {formatCurrency(remaining, settings.currencySymbol)}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.statLabel}>
                        {isMonthly
                          ? t.collectionModal.monthlyInterestDueLabel
                          : t.collectionModal.guideLabel}
                      </Text>
                      <Text style={styles.statValueMuted}>
                        {formatCurrency(
                          isMonthly
                            ? effectiveLoan.monthlyInterestAmount
                            : effectiveLoan.weeklyInstallment,
                          settings.currencySymbol
                        )}
                      </Text>
                    </View>
                  </View>
                  {progress && progress.thisWeekPaidAmount > 0 && (
                    <Text style={styles.alreadyPaidText}>
                      {tFormat(t.collectionModal.alreadyPaidThisWeek, {
                        amount: formatCurrency(
                          progress.thisWeekPaidAmount,
                          settings.currencySymbol
                        ),
                      })}
                    </Text>
                  )}
                  {monthlyProgress && monthlyProgress.thisMonthInterestPaid > 0 && (
                    <Text style={styles.alreadyPaidText}>
                      {t.collections.paidThisMonth}:{' '}
                      {formatCurrency(
                        monthlyProgress.thisMonthInterestPaid,
                        settings.currencySymbol
                      )}
                    </Text>
                  )}
                </View>

                {isMonthly && (
                  <>
                    <Text style={styles.fieldLabel}>
                      {t.collectionModal.monthlyTypeLabel}
                    </Text>
                    <View style={styles.methodRow}>
                      <TouchableOpacity
                        style={[
                          styles.methodBtn,
                          monthlyPayType === 'INTEREST_PAYMENT' &&
                          styles.methodBtnActive,
                        ]}
                        onPress={() => {
                          setMonthlyPayType('INTEREST_PAYMENT');
                          setAmountText(
                            String(
                              suggestInitialAmount(effectiveLoan, 'INTEREST_PAYMENT')
                            )
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.methodText,
                            monthlyPayType === 'INTEREST_PAYMENT' &&
                            styles.methodTextActive,
                          ]}
                        >
                          {t.collectionModal.monthlyTypeInterest}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.methodBtn,
                          monthlyPayType === 'PRINCIPAL_RETURN' &&
                          styles.methodBtnActive,
                        ]}
                        onPress={() => {
                          setMonthlyPayType('PRINCIPAL_RETURN');
                          setAmountText(
                            String(
                              suggestInitialAmount(effectiveLoan, 'PRINCIPAL_RETURN')
                            )
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.methodText,
                            monthlyPayType === 'PRINCIPAL_RETURN' &&
                            styles.methodTextActive,
                          ]}
                        >
                          {t.collectionModal.monthlyTypePrincipal}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.monthlyHintText}>
                      {monthlyPayType === 'INTEREST_PAYMENT'
                        ? tFormat(t.collectionModal.monthlyHintInterest, {
                          principal: formatCurrency(
                            remaining,
                            settings.currencySymbol
                          ),
                        })
                        : t.collectionModal.monthlyHintPrincipal}
                    </Text>
                  </>
                )}

                <View style={styles.quickRow}>
                  {isMonthly ? (
                    <TouchableOpacity
                      style={[styles.quickBtn, styles.quickPrimary]}
                      onPress={() =>
                        setAmountText(
                          String(
                            monthlyPayType === 'PRINCIPAL_RETURN'
                              ? remaining
                              : effectiveLoan.monthlyInterestAmount
                          )
                        )
                      }
                    >
                      <Text style={styles.quickPrimaryText}>
                        {monthlyPayType === 'PRINCIPAL_RETURN'
                          ? tFormat(
                            t.collectionModal.monthlyReturnFullPrincipalQuick,
                            {
                              amount: formatCurrency(
                                remaining,
                                settings.currencySymbol
                              ),
                            }
                          )
                          : tFormat(t.collectionModal.monthlyCollectInterestQuick, {
                            amount: formatCurrency(
                              effectiveLoan.monthlyInterestAmount,
                              settings.currencySymbol
                            ),
                          })}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.quickBtn, styles.quickPrimary]}
                      onPress={() => setAmountText(String(defaultCollectAmount))}
                    >
                      <Text style={styles.quickPrimaryText}>
                        {isFinalSmallerThanGuide
                          ? tFormat(t.collectionModal.quickCollectFinal, {
                            amount: formatCurrency(
                              remaining,
                              settings.currencySymbol
                            ),
                          })
                          : tFormat(t.collectionModal.quickCollectFull, {
                            amount: formatCurrency(
                              defaultCollectAmount,
                              settings.currencySymbol
                            ),
                          })}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={styles.fieldLabel}>
                  {t.collectionModal.customAmountLabel}
                </Text>
                <TextInput
                  style={styles.inputLarge}
                  keyboardType="numeric"
                  value={amountText}
                  onChangeText={setAmountText}
                  placeholder={t.collectionModal.customAmountPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />

                {!isManualMode && renderDateField()}

                <Text style={styles.fieldLabel}>{t.collectionModal.noteLabel}</Text>
                <TextInput
                  style={styles.input}
                  value={note}
                  onChangeText={setNote}
                  placeholder={t.collectionModal.notePlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />

                <TouchableOpacity
                  style={[styles.saveBtn, submitting && styles.disabledBtn]}
                  onPress={handleSavePayment}
                  disabled={submitting}
                >
                  <Text style={styles.saveBtnText}>
                    {t.collectionModal.savePaymentBtn}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.skipBtn, submitting && styles.disabledBtn]}
                  onPress={handleMarkSkipped}
                  disabled={submitting}
                >
                  <Text style={styles.skipBtnText}>
                    {t.collectionModal.markSkippedBtn}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <CalendarPickerModal
        visible={calendarVisible}
        selectedIsoDate={selectedIso}
        allowedWeekday={lockedWeekday}
        title={t.collectionModal.dateLabel}
        onSelectDate={applySelectedDateIso}
        onClose={() => setCalendarVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '92%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flex: 1,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
  },
  pickerSection: {
    marginBottom: 12,
  },
  emptyLoansText: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginBottom: 8,
  },
  loanChipsScroll: {
    marginBottom: 4,
  },
  loanChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    marginRight: 8,
  },
  loanChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  loanChipName: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  loanChipMeta: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  loanChipTextActive: {
    color: COLORS.white,
  },
  infoBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  borrowerName: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.primary,
    marginTop: 2,
  },
  statValueMuted: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  alreadyPaidText: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.success,
  },
  methodRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  methodBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
  },
  methodBtnActive: {
    backgroundColor: COLORS.accentLight,
    borderColor: COLORS.accent,
  },
  methodText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  methodTextActive: {
    color: COLORS.accent,
  },
  monthlyHintText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 10,
    marginTop: -4,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  quickBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
  },
  quickPrimary: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  quickPrimaryText: {
    color: COLORS.primary,
    fontWeight: '700',
    fontSize: 13,
  },
  quickBtnText: {
    color: COLORS.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 5,
  },
  fieldGroup: {
    marginBottom: 2,
  },
  labelWithBtns: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  miniLinks: {
    flexDirection: 'row',
    gap: 8,
  },
  miniPill: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLORS.accentLight,
  },
  miniLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accent,
  },
  inputLarge: {
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surface,
    marginBottom: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surface,
    marginBottom: 12,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: COLORS.surface,
    marginBottom: 12,
  },
  datePickerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  datePickerText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  saveBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  skipBtn: {
    backgroundColor: COLORS.warningLight,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  skipBtnText: {
    color: COLORS.warning,
    fontSize: 14,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.6,
  },
});
