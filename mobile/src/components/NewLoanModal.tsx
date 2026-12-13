import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from './ScaledText';
import { useApp } from '../context/AppContext';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import {
  createLoanWithOptionalSettlement,
  updateLoan,
} from '../db/repository';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Loan, LoanType, WeekdayIndex } from '../types/domain';
import {
  dmyToIso,
  formatBorrowerDisplayName,
  formatCurrency,
  formatDisplayDate,
  getWeekdayName,
  isoToDmy,
  roundMoney,
  toIsoDate,
} from '../utils/format';
import {
  calculateLoanFromPreset,
  calculateTopUpDisbursement,
  getDayLoanDefaults,
  getLoanOutstandingAmount,
} from '../utils/loanMath';
import { CalendarPickerModal } from './CalendarPickerModal';
import { WeekdayPickerModal } from './WeekdayPickerModal';

interface Props {
  visible: boolean;
  initialBorrowerId?: string | null;
  editingLoan?: Loan | null;
  onClose: () => void;
}

export function NewLoanModal({
  visible,
  initialBorrowerId,
  editingLoan = null,
  onClose,
}: Props) {
  const isEdit = Boolean(editingLoan);
  const { settings, t, borrowers, loans, refreshAll } = useApp();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const todayDow = new Date().getDay() as WeekdayIndex;

  const [borrowerId, setBorrowerId] = useState<string>('');
  const [filterDay, setFilterDay] = useState<WeekdayIndex | 'ALL'>(todayDow);
  const [dayFilterVisible, setDayFilterVisible] = useState(false);
  const [borrowerSearch, setBorrowerSearch] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loanType, setLoanType] = useState<LoanType>('WEEKLY');
  const [requestedText, setRequestedText] = useState('');
  const [upfrontText, setUpfrontText] = useState('');
  const [weeklyText, setWeeklyText] = useState('');
  const [weeksText, setWeeksText] = useState(() =>
    String(
      getDayLoanDefaults(settings, settings.mainCollectionDay).targetWeeks
    )
  );
  const [totalPayableText, setTotalPayableText] = useState('');
  const [monthlyRateText, setMonthlyRateText] = useState('3');
  const [monthlyInterestText, setMonthlyInterestText] = useState('');
  const [monthlyDueDayText, setMonthlyDueDayText] = useState(() =>
    String(new Date().getDate())
  );
  const [recalcInterestOnPrincipal, setRecalcInterestOnPrincipal] = useState(true);
  const [startDate, setStartDate] = useState(() => isoToDmy(toIsoDate()));
  const [collectionDay, setCollectionDay] = useState<WeekdayIndex>(
    settings.mainCollectionDay
  );
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [notes, setNotes] = useState('');
  const [selectedSettleIds, setSelectedSettleIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const activeDayDefaults = useMemo(
    () => getDayLoanDefaults(settings, collectionDay),
    [settings, collectionDay]
  );

  const applyPresetFromRequested = (reqVal: number, dayOverride?: WeekdayIndex) => {
    const dayCfg = getDayLoanDefaults(settings, dayOverride ?? collectionDay);
    const calc = calculateLoanFromPreset({
      requestedAmount: reqVal,
      upfrontCutPercent: dayCfg.upfrontCutPercent,
      weeklyRatePercent: dayCfg.weeklyRatePercent,
      targetWeeks: dayCfg.targetWeeks,
    });
    setUpfrontText(String(calc.upfrontDeduction));
    setWeeklyText(String(calc.weeklyInstallment));
    setWeeksText(String(calc.targetWeeks));
    setTotalPayableText(String(calc.totalPayable));
  };

  const syncDefaultsForDay = (nextDay: WeekdayIndex) => {
    if (isEdit || loanType !== 'WEEKLY') return;
    const trimmed = requestedText.trim();
    const num = Number(trimmed);
    if (trimmed.length > 0 && Number.isFinite(num) && num > 0) {
      applyPresetFromRequested(num, nextDay);
    } else {
      setWeeksText(String(getDayLoanDefaults(settings, nextDay).targetWeeks));
    }
  };

  useEffect(() => {
    if (!visible) return;
    if (editingLoan) {
      const targetBorrower =
        borrowers.find((b) => b.id === editingLoan.borrowerId) || null;
      const day = targetBorrower?.collectionDay ?? editingLoan.collectionDay;
      setFilterDay(day);
      setDayFilterVisible(false);
      setBorrowerId(editingLoan.borrowerId);
      setBorrowerSearch(
        targetBorrower ? formatBorrowerDisplayName(targetBorrower) : ''
      );
      setShowSuggestions(false);
      setLoanType(editingLoan.loanType);
      setCollectionDay(day);
      setRequestedText(String(editingLoan.requestedAmount));
      setUpfrontText(String(editingLoan.upfrontDeduction));
      setWeeklyText(String(editingLoan.weeklyInstallment));
      setWeeksText(String(editingLoan.targetWeeks));
      setTotalPayableText(String(editingLoan.totalPayable));
      setMonthlyRateText(String(editingLoan.interestRatePercent));
      setMonthlyInterestText(String(editingLoan.monthlyInterestAmount));
      setMonthlyDueDayText(String(editingLoan.monthlyDueDay));
      setRecalcInterestOnPrincipal(editingLoan.recalcInterestOnPrincipal);
      setStartDate(isoToDmy(editingLoan.startDate));
      setDatePickerVisible(false);
      setNotes(editingLoan.notes);
      setSelectedSettleIds([]);
      return;
    }

    const currentDow = new Date().getDay() as WeekdayIndex;
    const targetBorrower = initialBorrowerId
      ? borrowers.find((b) => b.id === initialBorrowerId) || null
      : null;
    const defaultDay: WeekdayIndex | 'ALL' = initialBorrowerId
      ? targetBorrower?.collectionDay ?? currentDow
      : currentDow;

    const initialColDay = targetBorrower?.collectionDay ?? currentDow;
    setFilterDay(defaultDay);
    setDayFilterVisible(false);
    setBorrowerId(targetBorrower?.id || '');
    setBorrowerSearch('');
    setShowSuggestions(!targetBorrower);
    setLoanType('WEEKLY');
    setCollectionDay(initialColDay);
    setRequestedText('');
    setUpfrontText('');
    setWeeklyText('');
    setWeeksText(String(getDayLoanDefaults(settings, initialColDay).targetWeeks));
    setTotalPayableText('');
    setMonthlyRateText('3');
    setMonthlyInterestText('');
    setMonthlyDueDayText(String(new Date().getDate()));
    setRecalcInterestOnPrincipal(true);
    setStartDate(isoToDmy(toIsoDate()));
    setDatePickerVisible(false);
    setNotes('');
    setSelectedSettleIds([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialBorrowerId, editingLoan]);

  const getMatchingBorrowers = (day: WeekdayIndex | 'ALL', query: string) => {
    const q = query.trim().toLowerCase();
    return borrowers.filter((b) => {
      if (day !== 'ALL' && b.collectionDay !== day) return false;
      if (!q) return true;
      return `${b.name} ${b.secondName} ${b.phone} ${b.notes}`.toLowerCase().includes(q);
    });
  };

  const filteredBorrowers = useMemo(
    () => getMatchingBorrowers(filterDay, borrowerSearch),
    [borrowers, filterDay, borrowerSearch]
  );

  const handleDayFilterChange = (nextDay: WeekdayIndex | 'ALL') => {
    setFilterDay(nextDay);
    const current = borrowers.find((b) => b.id === borrowerId);
    if (current && nextDay !== 'ALL' && current.collectionDay !== nextDay) {
      setBorrowerId('');
      setBorrowerSearch('');
      setSelectedSettleIds([]);
      setCollectionDay(nextDay);
      syncDefaultsForDay(nextDay);
      setShowSuggestions(true);
    } else if (!current) {
      const nextColDay = nextDay === 'ALL' ? todayDow : nextDay;
      setCollectionDay(nextColDay);
      syncDefaultsForDay(nextColDay);
      setShowSuggestions(true);
    }
  };

  const handleBorrowerSearchChange = (text: string) => {
    setBorrowerSearch(text);
    setShowSuggestions(true);
    const trimmed = text.trim();
    if (!trimmed) {
      setBorrowerId('');
      setSelectedSettleIds([]);
      return;
    }
    const matches = getMatchingBorrowers(filterDay, text);
    if (matches.length === 1) {
      setBorrowerId(matches[0].id);
      setSelectedSettleIds([]);
      setCollectionDay(matches[0].collectionDay);
      syncDefaultsForDay(matches[0].collectionDay);
    } else if (!matches.some((m) => m.id === borrowerId)) {
      setBorrowerId('');
      setSelectedSettleIds([]);
    }
  };

  const activeBorrowerLoans = useMemo(
    () =>
      loans.filter((l) => l.borrowerId === borrowerId && l.status === 'ACTIVE'),
    [loans, borrowerId]
  );

  const handleSelectBorrower = (id: string) => {
    Keyboard.dismiss();
    setBorrowerId(id);
    setSelectedSettleIds([]);
    const found = borrowers.find((b) => b.id === id);
    if (found) {
      setCollectionDay(found.collectionDay);
      syncDefaultsForDay(found.collectionDay);
      setBorrowerSearch(formatBorrowerDisplayName(found));
    }
    setShowSuggestions(false);
  };

  const handleSwitchLoanType = (nextType: LoanType) => {
    setLoanType(nextType);
    const trimmed = requestedText.trim();
    const currentNum = Number(trimmed);
    const hasAmount = trimmed.length > 0 && Number.isFinite(currentNum) && currentNum > 0;

    if (nextType === 'MONTHLY_INTEREST') {
      setUpfrontText('0');
      if (hasAmount) {
        const rate = Number(monthlyRateText) || 3;
        setMonthlyInterestText(String(roundMoney((currentNum * rate) / 100)));
      } else {
        setRequestedText('');
        setMonthlyInterestText('');
      }
    } else if (hasAmount) {
      applyPresetFromRequested(currentNum);
    } else {
      setRequestedText('');
      setUpfrontText('');
      setWeeklyText('');
      setWeeksText(String(activeDayDefaults.targetWeeks));
      setTotalPayableText('');
    }
  };

  const handleRequestedChange = (text: string) => {
    setRequestedText(text);
    if (!text.trim()) {
      setUpfrontText('');
      setWeeklyText('');
      setTotalPayableText('');
      setMonthlyInterestText('');
      return;
    }
    const num = Number(text);
    if (Number.isFinite(num) && num >= 0) {
      if (loanType === 'WEEKLY') {
        applyPresetFromRequested(num);
      } else {
        const rate = Number(monthlyRateText) || 0;
        if (rate > 0) {
          setMonthlyInterestText(String(roundMoney((num * rate) / 100)));
        }
      }
    }
  };

  const handleMonthlyRateChange = (text: string) => {
    setMonthlyRateText(text);
    const rate = Number(text);
    const principal = Number(requestedText);
    if (Number.isFinite(rate) && Number.isFinite(principal) && principal >= 0) {
      setMonthlyInterestText(String(roundMoney((principal * rate) / 100)));
    }
  };

  const handleMonthlyInterestChange = (text: string) => {
    setMonthlyInterestText(text);
    const interest = Number(text);
    const principal = Number(requestedText);
    if (Number.isFinite(interest) && Number.isFinite(principal) && principal > 0) {
      setMonthlyRateText(String(roundMoney((interest / principal) * 100)));
    }
  };

  const handleWeeklyOrWeeksChange = (nextWeekly: string, nextWeeks: string) => {
    const w = Number(nextWeekly);
    const k = Number(nextWeeks);
    if (Number.isFinite(w) && Number.isFinite(k) && w >= 0 && k >= 1) {
      setTotalPayableText(String(roundMoney(w * k)));
    }
  };

  const toggleSettleLoan = (loanId: string) => {
    setSelectedSettleIds((prev) =>
      prev.includes(loanId) ? prev.filter((x) => x !== loanId) : [...prev, loanId]
    );
  };

  const requestedVal = roundMoney(Number(requestedText) || 0);
  const upfrontVal = roundMoney(Number(upfrontText) || 0);
  const weeklyVal = roundMoney(Number(weeklyText) || 0);
  const targetWeeksVal = Math.max(1, Math.round(Number(weeksText) || 10));
  const totalPayableVal = roundMoney(Number(totalPayableText) || 0);
  const monthlyRateVal = roundMoney(Number(monthlyRateText) || 0);
  const monthlyInterestVal = roundMoney(Number(monthlyInterestText) || 0);
  const monthlyDueDayVal = Math.min(
    31,
    Math.max(1, Math.round(Number(monthlyDueDayText) || 1))
  );

  const settledOldBalance = useMemo(() => {
    if (editingLoan) return editingLoan.settledOldBalance;
    return roundMoney(
      activeBorrowerLoans
        .filter((l) => selectedSettleIds.includes(l.id))
        .reduce((sum, l) => sum + getLoanOutstandingAmount(l), 0)
    );
  }, [editingLoan, activeBorrowerLoans, selectedSettleIds]);

  const topUp = calculateTopUpDisbursement(
    requestedVal,
    upfrontVal,
    settledOldBalance
  );
  const expectedProfit = roundMoney(totalPayableVal - topUp.disbursedAmount);

  const handleSubmit = async () => {
    if (!borrowerId || requestedVal <= 0) {
      Alert.alert(t.common.error, t.newLoanModal.invalidFields);
      return;
    }
    if (loanType === 'WEEKLY' && (totalPayableVal <= 0 || weeklyVal <= 0)) {
      Alert.alert(t.common.error, t.newLoanModal.invalidFields);
      return;
    }
    if (loanType === 'MONTHLY_INTEREST' && monthlyInterestVal <= 0) {
      Alert.alert(t.common.error, t.newLoanModal.invalidFields);
      return;
    }
    if (topUp.exceedsDisbursed) {
      Alert.alert(
        t.common.error,
        tFormat(t.newLoanModal.exceedsError, {
          old: formatCurrency(settledOldBalance, settings.currencySymbol),
          disbursed: formatCurrency(topUp.disbursedAmount, settings.currencySymbol),
        })
      );
      return;
    }
    const cleanDate = dmyToIso(startDate) || toIsoDate();

    try {
      setSubmitting(true);
      if (editingLoan) {
        await updateLoan({
          loanId: editingLoan.id,
          requestedAmount: requestedVal,
          upfrontDeduction: loanType === 'MONTHLY_INTEREST' ? 0 : upfrontVal,
          weeklyInstallment: loanType === 'WEEKLY' ? weeklyVal : monthlyInterestVal,
          targetWeeks: loanType === 'WEEKLY' ? targetWeeksVal : 1,
          totalPayable: loanType === 'WEEKLY' ? totalPayableVal : requestedVal,
          interestRatePercent: monthlyRateVal,
          monthlyInterestAmount: monthlyInterestVal,
          monthlyDueDay: monthlyDueDayVal,
          recalcInterestOnPrincipal,
          startDate: cleanDate,
          notes,
        });
      } else {
        await createLoanWithOptionalSettlement({
          borrowerId,
          loanType,
          requestedAmount: requestedVal,
          upfrontDeduction: upfrontVal,
          weeklyInstallment: loanType === 'WEEKLY' ? weeklyVal : monthlyInterestVal,
          targetWeeks: loanType === 'WEEKLY' ? targetWeeksVal : 1,
          totalPayable: loanType === 'WEEKLY' ? totalPayableVal : requestedVal,
          interestRatePercent: monthlyRateVal,
          monthlyInterestAmount: monthlyInterestVal,
          monthlyDueDay: monthlyDueDayVal,
          recalcInterestOnPrincipal,
          startDate: cleanDate,
          collectionDay,
          notes,
          settleLoanIds: selectedSettleIds,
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

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          keyboardHeight > 0 && { paddingBottom: keyboardHeight },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.sheet,
            { paddingBottom: keyboardHeight > 0 ? 16 : Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {isEdit ? t.newLoanModal.editTitle : t.newLoanModal.title}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
          >
            {!isEdit && (
              <View style={styles.typeToggleRow}>
                <TouchableOpacity
                  style={[
                    styles.typeToggleBtn,
                    loanType === 'WEEKLY' && styles.typeToggleBtnActive,
                  ]}
                  onPress={() => handleSwitchLoanType('WEEKLY')}
                >
                  <Text
                    style={[
                      styles.typeToggleText,
                      loanType === 'WEEKLY' && styles.typeToggleTextActive,
                    ]}
                  >
                    {t.newLoanModal.loanTypeWeekly}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.typeToggleBtn,
                    loanType === 'MONTHLY_INTEREST' && styles.typeToggleBtnActive,
                  ]}
                  onPress={() => handleSwitchLoanType('MONTHLY_INTEREST')}
                >
                  <Text
                    style={[
                      styles.typeToggleText,
                      loanType === 'MONTHLY_INTEREST' && styles.typeToggleTextActive,
                    ]}
                  >
                    {t.newLoanModal.loanTypeMonthly}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {!isEdit && !initialBorrowerId && (
              <>
                <Text style={styles.fieldLabel}>{t.newLoanModal.collectionDayLabel}</Text>
                <TouchableOpacity
                  style={styles.dateSelectorBtn}
                  onPress={() => setDayFilterVisible(true)}
                  activeOpacity={0.75}
                >
                  <View style={styles.dateSelectorLeft}>
                    <Ionicons
                      name="calendar-outline"
                      size={16}
                      color={COLORS.primary}
                    />
                    <Text style={styles.dateSelectorText}>
                      {filterDay === 'ALL'
                        ? t.borrowers.allDaysFilter
                        : filterDay === todayDow
                          ? `${getWeekdayName(filterDay, settings.language)} (${t.common.today})`
                          : getWeekdayName(filterDay, settings.language)}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={COLORS.textMuted}
                  />
                </TouchableOpacity>

                <View style={[styles.searchRow, borrowerId !== '' && styles.searchRowSelected]}>
                  <TextInput
                    style={styles.searchRowInput}
                    value={borrowerSearch}
                    onFocus={() => setShowSuggestions(true)}
                    onChangeText={handleBorrowerSearchChange}
                    placeholder={t.collectionModal.searchBorrowerPlaceholder}
                    placeholderTextColor={COLORS.textMuted}
                  />
                  {borrowerSearch.length > 0 && (
                    <TouchableOpacity
                      onPress={() => handleBorrowerSearchChange('')}
                      hitSlop={8}
                    >
                      <Ionicons
                        name="close-circle"
                        size={18}
                        color={COLORS.textMuted}
                      />
                    </TouchableOpacity>
                  )}
                </View>

                {showSuggestions && (
                  filteredBorrowers.length === 0 ? (
                    <Text style={styles.noMatchText}>{t.common.noData}</Text>
                  ) : (
                    <ScrollView
                      style={styles.suggestionList}
                      nestedScrollEnabled
                      keyboardShouldPersistTaps="always"
                    >
                      {filteredBorrowers.map((b) => (
                        <TouchableOpacity
                          key={b.id}
                          style={styles.suggestionRow}
                          onPress={() => handleSelectBorrower(b.id)}
                        >
                          <Text style={styles.suggestionName}>
                            {formatBorrowerDisplayName(b)}
                          </Text>
                          {filterDay === 'ALL' && (
                            <Text style={styles.suggestionDay}>
                              {getWeekdayName(b.collectionDay, settings.language, true)}
                            </Text>
                          )}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )
                )}
              </>
            )}

            <Text style={styles.fieldLabel}>
              {loanType === 'WEEKLY'
                ? t.newLoanModal.requestedLabel
                : t.newLoanModal.monthlyPrincipalLabel}
            </Text>
            <TextInput
              style={styles.inputLarge}
              keyboardType="numeric"
              value={requestedText}
              onChangeText={handleRequestedChange}
            />

            {loanType === 'WEEKLY' ? (
              <>
                <TouchableOpacity
                  style={styles.presetBtn}
                  onPress={() => applyPresetFromRequested(requestedVal)}
                >
                  <Text style={styles.presetBtnText}>
                    {tFormat(t.newLoanModal.applyPresetBtn, {
                      cut: activeDayDefaults.upfrontCutPercent,
                      rate: activeDayDefaults.weeklyRatePercent,
                      weeks: activeDayDefaults.targetWeeks,
                    })}
                  </Text>
                </TouchableOpacity>

                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.upfrontCutLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={upfrontText}
                      onChangeText={setUpfrontText}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.disbursedLabel}</Text>
                    <View style={styles.readOnlyBox}>
                      <Text style={styles.readOnlyText}>
                        {formatCurrency(topUp.disbursedAmount, settings.currencySymbol)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.weeklyGuideLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={weeklyText}
                      onChangeText={(txt) => {
                        setWeeklyText(txt);
                        handleWeeklyOrWeeksChange(txt, weeksText);
                      }}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.targetWeeksLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={weeksText}
                      onChangeText={(txt) => {
                        setWeeksText(txt);
                        handleWeeklyOrWeeksChange(weeklyText, txt);
                      }}
                    />
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.totalPayableLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={totalPayableText}
                      onChangeText={setTotalPayableText}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>
                      {t.newLoanModal.expectedProfitLabel}
                    </Text>
                    <View style={styles.readOnlyBox}>
                      <Text style={[styles.readOnlyText, { color: COLORS.success }]}>
                        {formatCurrency(expectedProfit, settings.currencySymbol)}
                      </Text>
                    </View>
                  </View>
                </View>
              </>
            ) : (
              <>
                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.upfrontCutLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={upfrontText}
                      onChangeText={setUpfrontText}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>{t.newLoanModal.disbursedLabel}</Text>
                    <View style={styles.readOnlyBox}>
                      <Text style={styles.readOnlyText}>
                        {formatCurrency(topUp.disbursedAmount, settings.currencySymbol)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>
                      {t.newLoanModal.monthlyRatePercentLabel}
                    </Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={monthlyRateText}
                      onChangeText={handleMonthlyRateChange}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.fieldLabel}>
                      {t.newLoanModal.monthlyInterestRupeesLabel}
                    </Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={monthlyInterestText}
                      onChangeText={handleMonthlyInterestChange}
                    />
                  </View>
                </View>

                <Text style={styles.fieldLabel}>{t.newLoanModal.monthlyDueDayLabel}</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={monthlyDueDayText}
                  onChangeText={setMonthlyDueDayText}
                />

                <View style={styles.recalcRow}>
                  <Text style={styles.recalcLabel}>
                    {t.newLoanModal.recalcOnPrincipalLabel}
                  </Text>
                  <Switch
                    value={recalcInterestOnPrincipal}
                    onValueChange={setRecalcInterestOnPrincipal}
                    trackColor={{ true: COLORS.primary }}
                  />
                </View>
              </>
            )}

            {!isEdit && activeBorrowerLoans.length > 0 && (
              <View style={styles.settleBox}>
                <Text style={styles.settleTitle}>
                  {t.newLoanModal.settleSectionTitle}
                </Text>
                {activeBorrowerLoans.map((oldLoan) => {
                  const rem = getLoanOutstandingAmount(oldLoan);
                  const checked = selectedSettleIds.includes(oldLoan.id);
                  return (
                    <TouchableOpacity
                      key={oldLoan.id}
                      style={[
                        styles.settleItem,
                        checked && styles.settleItemSelected,
                      ]}
                      onPress={() => toggleSettleLoan(oldLoan.id)}
                    >
                      <View
                        style={[styles.checkbox, checked && styles.checkboxChecked]}
                      >
                        {checked && <Text style={styles.checkmark}>✓</Text>}
                      </View>
                      <Text style={styles.settleItemText}>
                        {tFormat(t.newLoanModal.settleLoanOption, {
                          date: formatDisplayDate(oldLoan.startDate, settings.language),
                          remaining: formatCurrency(rem, settings.currencySymbol),
                        })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={styles.twoCol}>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t.newLoanModal.startDateLabel}</Text>
                <TouchableOpacity
                  style={styles.dateSelectorBtn}
                  onPress={() => setDatePickerVisible(true)}
                  activeOpacity={0.75}
                >
                  <View style={styles.dateSelectorLeft}>
                    <Ionicons
                      name="calendar-outline"
                      size={16}
                      color={COLORS.primary}
                    />
                    <Text style={styles.dateSelectorText}>{startDate}</Text>
                  </View>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={COLORS.textMuted}
                  />
                </TouchableOpacity>
              </View>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t.newLoanModal.notesLabel}</Text>
                <TextInput
                  style={styles.input}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder={t.newLoanModal.notesPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>
            </View>

            <View style={styles.summaryCard}>
              <Text style={styles.summaryTitle}>{t.newLoanModal.summaryTitle}</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t.newLoanModal.summaryRequested}</Text>
                <Text style={styles.summaryValue}>
                  {formatCurrency(requestedVal, settings.currencySymbol)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t.newLoanModal.summaryUpfront}</Text>
                <Text style={styles.summaryValue}>
                  - {formatCurrency(upfrontVal, settings.currencySymbol)}
                </Text>
              </View>
              {settledOldBalance > 0 && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>
                    {t.newLoanModal.summaryOldSettled}
                  </Text>
                  <Text style={[styles.summaryValue, { color: COLORS.warning }]}>
                    - {formatCurrency(settledOldBalance, settings.currencySymbol)}
                  </Text>
                </View>
              )}
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryHighlightLabel}>
                  {t.newLoanModal.summaryCashHanded}
                </Text>
                <Text
                  style={[
                    styles.summaryHighlightValue,
                    topUp.exceedsDisbursed && { color: COLORS.danger },
                  ]}
                >
                  {formatCurrency(topUp.netCashHanded, settings.currencySymbol)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>
                  {loanType === 'WEEKLY'
                    ? t.newLoanModal.summaryNewPayable
                    : t.newLoanModal.monthlyInterestRupeesLabel}
                </Text>
                <Text style={[styles.summaryValue, { color: COLORS.primary }]}>
                  {loanType === 'WEEKLY'
                    ? formatCurrency(totalPayableVal, settings.currencySymbol)
                    : `${formatCurrency(monthlyInterestVal, settings.currencySymbol)} / mo`}
                </Text>
              </View>
              {loanType === 'MONTHLY_INTEREST' && (
                <Text style={styles.monthlySummaryHint}>
                  {tFormat(t.newLoanModal.monthlySummaryNote, {
                    interest: formatCurrency(monthlyInterestVal, settings.currencySymbol),
                    principal: formatCurrency(requestedVal, settings.currencySymbol),
                  })}
                </Text>
              )}
            </View>

            <TouchableOpacity
              style={[styles.createBtn, submitting && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              <Text style={styles.createBtnText}>
                {isEdit ? t.newLoanModal.saveLoanBtn : t.newLoanModal.createLoanBtn}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <CalendarPickerModal
        visible={datePickerVisible}
        selectedIsoDate={dmyToIso(startDate) || toIsoDate()}
        title={t.newLoanModal.startDateLabel}
        onSelectDate={(iso) => setStartDate(isoToDmy(iso))}
        onClose={() => setDatePickerVisible(false)}
      />

      <WeekdayPickerModal
        visible={dayFilterVisible}
        allowAll
        selectedDay={filterDay}
        todayIndex={todayDow}
        title={t.borrowers.selectDayTitle}
        onSelect={handleDayFilterChange}
        onClose={() => setDayFilterVisible(false)}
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
    gap: 10,
    marginBottom: 12,
  },
  sheetTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
    flexShrink: 0,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 5,
  },
  inputLarge: {
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  readOnlyBox: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  readOnlyText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  presetBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: COLORS.accentLight,
    borderRadius: 8,
    marginBottom: 12,
  },
  presetBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accent,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  col: {
    flex: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
  },
  searchRowSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  searchRowInput: {
    flex: 1,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  suggestionList: {
    maxHeight: 200,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    marginBottom: 12,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  suggestionName: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  suggestionDay: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  noMatchText: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginBottom: 12,
  },
  settleBox: {
    backgroundColor: COLORS.warningLight,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.brand,
  },
  settleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.warning,
  },
  settleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    marginTop: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  settleItemSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: COLORS.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  checkmark: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  settleItemText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
    flex: 1,
  },
  summaryCard: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  summaryTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  summaryLabel: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 6,
  },
  summaryHighlightLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  summaryHighlightValue: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.primary,
  },
  createBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 20,
  },
  createBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  typeToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  typeToggleBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
  },
  typeToggleBtnActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  typeToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  typeToggleTextActive: {
    color: COLORS.primary,
  },
  recalcRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  recalcLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
    paddingRight: 10,
  },
  monthlySummaryHint: {
    marginTop: 6,
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  dateSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    marginBottom: 12,
  },
  dateSelectorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateSelectorText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
});
