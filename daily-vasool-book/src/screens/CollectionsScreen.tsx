import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  SectionList,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { CategorySummaryCards } from '../components/CategorySummaryCards';
import { CalendarPickerModal } from '../components/CalendarPickerModal';
import { CollectionModal } from '../components/CollectionModal';
import { DraggableRouteList } from '../components/DraggableRouteList';
import { useApp } from '../context/AppContext';
import { TourTarget, useTour } from '../context/TourContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  Borrower,
  CollectionsSortMode,
  Loan,
  LoanProgress,
  LoanTransaction,
} from '../types/domain';
import {
  addDaysIso,
  formatBorrowerDisplayName,
  formatCurrency,
  getWeekdayFromIso,
  getWeekdayName,
  isoToDmy,
  toIsoDate,
} from '../utils/format';
import {
  computeDailySummaryByCategory,
  computeLoanProgress,
  computeMonthlyLoanProgress,
  getEffectiveExcludedDays,
} from '../utils/loanMath';
import {
  computeDateSequenceRouteOrder,
  sortRouteItems,
} from '../utils/routeOrder';

type StatusFilter = 'ALL' | 'PENDING' | 'PAID' | 'EXTENDED';
type RouteMode = 'DAILY' | 'MONTHLY';

interface DateSection<T> {
  startDate: string;
  data: T[];
}

function groupByGivenDate<T extends { loan: Loan; borrower?: Borrower }>(
  list: T[]
): DateSection<T>[] {
  const byDate = new Map<string, T[]>();
  for (const item of list) {
    const key = item.loan.startDate || '';
    const arr = byDate.get(key) || [];
    arr.push(item);
    byDate.set(key, arr);
  }
  return Array.from(byDate.entries())
    .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
    .map(([startDate, groupItems]) => ({
      startDate,
      data: [...groupItems].sort((a, b) => {
        const nameA = a.borrower ? formatBorrowerDisplayName(a.borrower) : '';
        const nameB = b.borrower ? formatBorrowerDisplayName(b.borrower) : '';
        return nameA.localeCompare(nameB);
      }),
    }));
}

export function CollectionsScreen() {
  const {
    settings,
    t,
    categories,
    borrowers,
    loans,
    transactions,
    updateAppSettings,
    saveRouteOrders,
  } = useApp();
  const {
    isTourActive,
    currentStep,
    notifyTargetPressed,
    notifyModalClosed,
  } = useTour();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const todayIso = toIsoDate();

  const sortMode: CollectionsSortMode =
    settings.collectionsSortMode === 'ROUTE_ORDER' ? 'ROUTE_ORDER' : 'GIVEN_DATE';

  const [routeMode, setRouteMode] = useState<RouteMode>('DAILY');
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [categoryFilterModalVisible, setCategoryFilterModalVisible] = useState(false);
  const [includeOffDays, setIncludeOffDays] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [statusFilterModalVisible, setStatusFilterModalVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [showSummaryCut, setShowSummaryCut] = useState(false);
  const [editRouteMode, setEditRouteMode] = useState(false);
  const [editingOrderIds, setEditingOrderIds] = useState<string[]>([]);
  const [pushedToBottomIds, setPushedToBottomIds] = useState<string[]>([]);
  const [collectingTarget, setCollectingTarget] = useState<{
    loan: Loan;
    borrower: Borrower;
    txs: LoanTransaction[];
  } | null>(null);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const dailySummary = useMemo(
    () => computeDailySummaryByCategory(loans, categories),
    [loans, categories]
  );

  useEffect(() => {
    if (isTourActive && currentStep?.tab === 'CollectionsTab' && routeMode !== 'DAILY') {
      setRouteMode('DAILY');
    }
  }, [isTourActive, currentStep, routeMode]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TourTarget id="collections_summary_btn" style={{ marginRight: 14 }}>
          <TouchableOpacity
            style={styles.headerSummaryBtn}
            onPress={() => {
              notifyTargetPressed('collections_summary_btn');
              setSummaryVisible(true);
            }}
            activeOpacity={0.75}
          >
            <Ionicons name="stats-chart-outline" size={16} color={COLORS.primary} />
            <Text style={styles.headerSummaryText}>{t.collections.summaryBtn}</Text>
          </TouchableOpacity>
        </TourTarget>
      ),
    });
  }, [navigation, t.collections.summaryBtn, notifyTargetPressed]);

  const txByLoan = useMemo(() => {
    const map = new Map<string, LoanTransaction[]>();
    for (const tx of transactions) {
      const list = map.get(tx.loanId) || [];
      list.push(tx);
      map.set(tx.loanId, list);
    }
    return map;
  }, [transactions]);

  const activeMonthlyLoans = useMemo(
    () =>
      loans
        .filter((l) => l.status === 'ACTIVE' && l.loanType === 'MONTHLY_INTEREST')
        .sort((a, b) => a.monthlyDueDay - b.monthlyDueDay),
    [loans]
  );

  const rawDateDailyItems = useMemo(() => {
    return loans
      .filter((l) => l.status === 'ACTIVE' && l.loanType !== 'MONTHLY_INTEREST')
      .filter(
        (l) =>
          selectedCategoryId === 'ALL' || l.categoryId === selectedCategoryId
      )
      .map((loan) => {
        const borrower = borrowerMap.get(loan.borrowerId);
        const txs = txByLoan.get(loan.id) || [];
        const excludedDays = getEffectiveExcludedDays(borrower, settings);
        const progress = computeLoanProgress(
          loan,
          txs,
          selectedDateIso,
          excludedDays
        );
        return { loan, borrower, txs, progress };
      })
      .filter((item) => Boolean(item.borrower));
  }, [loans, selectedCategoryId, selectedDateIso, borrowerMap, txByLoan, settings]);

  const offDayCount = useMemo(
    () =>
      rawDateDailyItems.filter(
        (item) =>
          item.progress.isOffDayForSelectedDate &&
          item.progress.selectedDateStatus !== 'PAID'
      ).length,
    [rawDateDailyItems]
  );

  const dateDailyItems = useMemo(() => {
    if (includeOffDays) return rawDateDailyItems;
    return rawDateDailyItems.filter(
      (item) =>
        !item.progress.isOffDayForSelectedDate ||
        item.progress.selectedDateStatus === 'PAID'
    );
  }, [rawDateDailyItems, includeOffDays]);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateDailyItems.filter((item) => {
      if (!item.borrower) return false;
      if (q) {
        const hay = `${item.borrower.name} ${item.borrower.secondName} ${item.borrower.area} ${item.borrower.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'PENDING') {
        return item.progress.selectedDateStatus === 'PENDING';
      }
      if (statusFilter === 'PAID') {
        return item.progress.selectedDateStatus === 'PAID';
      }
      if (statusFilter === 'EXTENDED') return item.progress.isExtendedPastTarget;
      return true;
    });
  }, [dateDailyItems, search, statusFilter]);

  const monthlyItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMonthlyLoans
      .map((loan) => {
        const borrower = borrowerMap.get(loan.borrowerId);
        const txs = txByLoan.get(loan.id) || [];
        const monthlyProgress = computeMonthlyLoanProgress(loan, txs);
        return { loan, borrower, txs, monthlyProgress };
      })
      .filter((item) => {
        if (!item.borrower) return false;
        if (!q) return true;
        const hay = `${item.borrower.name} ${item.borrower.secondName} ${item.borrower.area} ${item.borrower.notes}`.toLowerCase();
        return hay.includes(q);
      });
  }, [activeMonthlyLoans, search, borrowerMap, txByLoan]);

  const dailySections = useMemo(() => groupByGivenDate(items), [items]);
  const allDateRouteResult = useMemo(
    () => sortRouteItems(dateDailyItems, loans, transactions),
    [dateDailyItems, loans, transactions]
  );
  const filteredRouteResult = useMemo(
    () => sortRouteItems(items, loans, transactions, pushedToBottomIds),
    [items, loans, transactions, pushedToBottomIds]
  );
  const pushedToBottomSet = useMemo(
    () => new Set(pushedToBottomIds),
    [pushedToBottomIds]
  );
  const activePushedCount = useMemo(() => {
    const seen = new Set<string>();
    for (const item of filteredRouteResult.pending) {
      if (item.borrower && pushedToBottomSet.has(item.borrower.id)) {
        seen.add(item.borrower.id);
      }
    }
    return seen.size;
  }, [filteredRouteResult.pending, pushedToBottomSet]);
  const routeSections = useMemo(() => {
    const sections: {
      kind: 'PENDING' | 'PAID';
      title: string;
      data: typeof items;
    }[] = [];
    if (filteredRouteResult.pending.length > 0) {
      sections.push({
        kind: 'PENDING',
        title: t.collections.routePendingSection,
        data: filteredRouteResult.pending,
      });
    }
    if (filteredRouteResult.paid.length > 0) {
      sections.push({
        kind: 'PAID',
        title: t.collections.routePaidSection,
        data: filteredRouteResult.paid,
      });
    }
    return sections;
  }, [
    filteredRouteResult,
    t.collections.routePendingSection,
    t.collections.routePaidSection,
  ]);

  const dailyLoanIdsInView = useMemo(
    () => new Set(dateDailyItems.map((i) => i.loan.id)),
    [dateDailyItems]
  );
  const hasSelectedDatePayments = useMemo(
    () =>
      transactions.some(
        (tx) =>
          tx.txDate === selectedDateIso &&
          tx.type === 'PAYMENT' &&
          tx.amount > 0 &&
          dailyLoanIdsInView.has(tx.loanId)
      ),
    [transactions, selectedDateIso, dailyLoanIdsInView]
  );

  const dailyLoanSummaryByBorrower = useMemo(() => {
    const map = new Map<string, { count: number; totalDaily: number }>();
    for (const item of dateDailyItems) {
      if (!item.borrower) continue;
      const cur = map.get(item.borrower.id) || { count: 0, totalDaily: 0 };
      cur.count += 1;
      cur.totalDaily += item.loan.dailyInstallment;
      map.set(item.borrower.id, cur);
    }
    return map;
  }, [dateDailyItems]);

  const monthlySections = useMemo(
    () => groupByGivenDate(monthlyItems),
    [monthlyItems]
  );

  const handleSelectSortMode = (mode: CollectionsSortMode) => {
    setEditRouteMode(false);
    void updateAppSettings({ collectionsSortMode: mode });
  };

  const handleStartEditRoute = () => {
    setEditingOrderIds(allDateRouteResult.orderedBorrowers.map((b) => b.id));
    setEditRouteMode(true);
  };

  const handlePushToBottom = (borrowerId: string) => {
    setPushedToBottomIds((prev) => [
      ...prev.filter((id) => id !== borrowerId),
      borrowerId,
    ]);
  };

  const handleResetPushed = () => {
    setPushedToBottomIds([]);
  };

  const handleSaveEditRoute = async () => {
    await saveRouteOrders(editingOrderIds);
    setEditRouteMode(false);
    Alert.alert(t.common.success, t.collections.routeSavedMsg);
  };

  const handleSaveDateSequence = async () => {
    const orderedIds = computeDateSequenceRouteOrder(
      allDateRouteResult.orderedBorrowers.map((b) => b.id),
      selectedDateIso,
      transactions,
      dailyLoanIdsInView
    );
    await saveRouteOrders(orderedIds);
    Alert.alert(t.common.success, t.collections.routeSavedMsg);
  };

  const handleChangeSelectedDate = (nextIso: string) => {
    setEditRouteMode(false);
    setPushedToBottomIds([]);
    setSelectedDateIso(nextIso);
  };

  const renderDailyLoanCard = (
    item: {
      loan: Loan;
      borrower?: Borrower;
      txs: LoanTransaction[];
      progress: LoanProgress;
    },
    rankBadge?: number,
    showGivenDateSub = false
  ) => {
    const { loan, borrower, txs, progress } = item;
    if (!borrower) return null;

    const metaParts: string[] = [];
    if (borrower.area) {
      metaParts.push(borrower.area);
    }
    if (loan.categoryName) {
      metaParts.push(loan.categoryName);
    }
    if (showGivenDateSub && loan.startDate) {
      metaParts.push(
        tFormat(t.collections.givenDateSection, {
          date: isoToDmy(loan.startDate, '/'),
        })
      );
    }

    return (
      <TouchableOpacity
        style={[
          styles.card,
          progress.selectedDateStatus === 'PAID' &&
            sortMode === 'ROUTE_ORDER' &&
            styles.cardPaidMuted,
        ]}
        onPress={() => navigation.navigate('LoanDetail', { loanId: loan.id })}
      >
        <View style={styles.cardTop}>
          {rankBadge !== undefined && (
            <View
              style={[
                styles.routeRankBadge,
                progress.selectedDateStatus === 'PAID' && styles.routeRankBadgePaid,
              ]}
            >
              <Text
                style={[
                  styles.routeRankText,
                  progress.selectedDateStatus === 'PAID' && styles.routeRankTextPaid,
                ]}
              >
                #{rankBadge}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.borrowerName}>
              {formatBorrowerDisplayName(borrower)}
            </Text>
            {(metaParts.length > 0 || progress.isOffDayForSelectedDate) && (
              <Text style={styles.borrowerMeta}>
                {metaParts.join(' · ')}
                {progress.isOffDayForSelectedDate
                  ? `${metaParts.length > 0 ? ' · ' : ''}${t.collections.offDayBadge}`
                  : ''}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={styles.collectBtn}
            onPress={() => setCollectingTarget({ loan, borrower, txs })}
          >
            <Text style={styles.collectBtnText}>{t.collections.collectBtn}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.metricsRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.metricLabel}>{t.collections.remaining}</Text>
            <Text
              style={styles.metricValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(progress.remainingBalance, settings.currencySymbol)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.metricLabel}>{t.collections.guidePerDay}</Text>
            <Text
              style={styles.metricValueSub}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(loan.dailyInstallment, settings.currencySymbol)}
            </Text>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Text
              style={styles.metricLabel}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {progress.isExtendedPastTarget
                ? tFormat(t.collections.extendedBadge, {
                    elapsed: progress.daysElapsed,
                    target: loan.targetDays,
                  })
                : tFormat(t.collections.dayProgress, {
                    elapsed: progress.daysElapsed,
                    target: loan.targetDays,
                  })}
            </Text>
            {progress.overdueAmount > 0 && (
              <Text
                style={[styles.paceText, { color: COLORS.warning }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {tFormat(t.collections.behindPace, {
                  amount: formatCurrency(
                    progress.overdueAmount,
                    settings.currencySymbol
                  ),
                })}
              </Text>
            )}
          </View>
        </View>

        {progress.selectedDateStatus === 'PAID' && (
          <View style={[styles.badge, { backgroundColor: COLORS.successLight }]}>
            <Text style={[styles.badgeText, { color: COLORS.success }]}>
              ✓ {t.collections.paidBadge}:{' '}
              {formatCurrency(progress.selectedDatePaidAmount, settings.currencySymbol)}
            </Text>
          </View>
        )}

        {sortMode === 'ROUTE_ORDER' &&
          progress.selectedDateStatus !== 'PAID' &&
          (pushedToBottomSet.has(borrower.id) ||
            filteredRouteResult.pending.length > 1) && (
            <View style={styles.cardBottomActions}>
              {pushedToBottomSet.has(borrower.id) ? (
                <View style={styles.pushedLaterTag}>
                  <Ionicons name="time-outline" size={12} color={COLORS.warning} />
                  <Text style={styles.pushedLaterText}>
                    {t.collections.pushedToBottomBadge}
                  </Text>
                </View>
              ) : (
                <View />
              )}

              {filteredRouteResult.pending.length > 1 && (
                <TouchableOpacity
                  style={styles.pushBottomBtn}
                  onPress={(e) => {
                    e.stopPropagation();
                    handlePushToBottom(borrower.id);
                  }}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name="arrow-down-outline"
                    size={13}
                    color={COLORS.primary}
                  />
                  <Text style={styles.pushBottomText}>
                    {t.collections.pushToBottomBtn}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
      </TouchableOpacity>
    );
  };

  const renderDateSectionHeader = (startDate: string, count: number) => {
    const weekdayShort = startDate
      ? getWeekdayName(getWeekdayFromIso(startDate), settings.language, true)
      : '';
    return (
      <View style={styles.dateSectionHeader}>
        <View style={styles.dateSectionLeft}>
          <Ionicons name="calendar-outline" size={14} color={COLORS.primary} />
          <Text style={styles.dateSectionText}>
            {tFormat(t.collections.givenDateSection, {
              date: isoToDmy(startDate, '/'),
            })}
            {weekdayShort ? ` · ${weekdayShort}` : ''}
          </Text>
        </View>
        <View style={styles.dateSectionCountPill}>
          <Text style={styles.dateSectionCountText}>{count}</Text>
        </View>
      </View>
    );
  };

  const categoryFilterOptions = useMemo(() => {
    const activeDaily = loans.filter(
      (l) => l.status === 'ACTIVE' && l.loanType !== 'MONTHLY_INTEREST'
    );
    const countsByCat = new Map<string, number>();
    for (const loan of activeDaily) {
      countsByCat.set(loan.categoryId, (countsByCat.get(loan.categoryId) || 0) + 1);
    }
    return [
      {
        key: 'ALL',
        label: t.collections.allCategories,
        count: activeDaily.length,
      },
      ...categories.map((cat) => ({
        key: cat.id,
        label: cat.name,
        count: countsByCat.get(cat.id) || 0,
      })),
    ];
  }, [loans, categories, t.collections.allCategories]);

  const activeCategoryLabel =
    categoryFilterOptions.find((opt) => opt.key === selectedCategoryId)?.label ||
    t.collections.allCategories;

  const filterChips: { key: StatusFilter; label: string; count: number }[] = useMemo(() => {
    let pendingCount = 0;
    let paidCount = 0;
    let extendedCount = 0;
    for (const item of dateDailyItems) {
      if (item.progress.selectedDateStatus === 'PENDING') pendingCount += 1;
      if (item.progress.selectedDateStatus === 'PAID') paidCount += 1;
      if (item.progress.isExtendedPastTarget) extendedCount += 1;
    }
    return [
      { key: 'ALL', label: t.collections.filterAll, count: dateDailyItems.length },
      { key: 'PENDING', label: t.collections.filterPending, count: pendingCount },
      { key: 'PAID', label: t.collections.filterPaid, count: paidCount },
      { key: 'EXTENDED', label: t.collections.filterExtended, count: extendedCount },
    ];
  }, [dateDailyItems, t.collections]);

  const activeFilterLabel =
    filterChips.find((chip) => chip.key === statusFilter)?.label ||
    t.collections.filterAll;

  const selectedDateWeekdayShort = getWeekdayName(
    getWeekdayFromIso(selectedDateIso),
    settings.language,
    true
  );

  return (
    <View style={styles.container}>
      <View style={styles.topPanel}>
        <View style={styles.topControlsRow}>
          <View style={styles.routeModePill}>
            <TouchableOpacity
              style={[
                styles.routeModeBtn,
                routeMode === 'DAILY' && styles.routeModeBtnActive,
              ]}
              onPress={() => setRouteMode('DAILY')}
            >
              <Text
                style={[
                  styles.routeModeText,
                  routeMode === 'DAILY' && styles.routeModeTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {t.collections.dailyTab}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.routeModeBtn,
                routeMode === 'MONTHLY' && styles.routeModeBtnActive,
              ]}
              onPress={() => {
                setEditRouteMode(false);
                setRouteMode('MONTHLY');
              }}
            >
              <Text
                style={[
                  styles.routeModeText,
                  routeMode === 'MONTHLY' && styles.routeModeTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {tFormat(t.collections.monthlyTab, {
                  count: activeMonthlyLoans.length,
                })}
              </Text>
            </TouchableOpacity>
          </View>

          {routeMode === 'DAILY' && (
            <View style={styles.dateBar}>
              <TouchableOpacity
                style={styles.dateArrowBtn}
                onPress={() =>
                  handleChangeSelectedDate(addDaysIso(selectedDateIso, -1))
                }
              >
                <Ionicons name="chevron-back" size={16} color={COLORS.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.daySelectorBtn}
                onPress={() => setDatePickerVisible(true)}
              >
                <Ionicons name="calendar-outline" size={14} color={COLORS.primary} />
                <Text
                  style={styles.daySelectorText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.74}
                >
                  {selectedDateIso === todayIso
                    ? `${t.common.today} (${selectedDateWeekdayShort})`
                    : `${isoToDmy(selectedDateIso, '/')} · ${selectedDateWeekdayShort}`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.dateArrowBtn}
                onPress={() =>
                  handleChangeSelectedDate(addDaysIso(selectedDateIso, 1))
                }
              >
                <Ionicons name="chevron-forward" size={16} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        <TextInput
          style={[styles.searchInput, routeMode === 'MONTHLY' && { marginBottom: 0 }]}
          value={search}
          onChangeText={setSearch}
          placeholder={t.collections.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
        />

        {routeMode === 'DAILY' && (
          <>
            <TourTarget id="collections_filter_bar">
              <View style={styles.categoryFilterBar}>
              <TouchableOpacity
                style={[
                  styles.statusDropdownBtn,
                  selectedCategoryId !== 'ALL' && styles.statusDropdownBtnActive,
                ]}
                onPress={() => setCategoryFilterModalVisible(true)}
                activeOpacity={0.75}
              >
                <View style={styles.statusDropdownLeft}>
                  <Ionicons
                    name="layers-outline"
                    size={13}
                    color={selectedCategoryId !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
                  />
                  <Text
                    style={[
                      styles.statusDropdownText,
                      selectedCategoryId !== 'ALL' && styles.statusDropdownTextActive,
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}
                  >
                    {activeCategoryLabel}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-down"
                  size={14}
                  color={selectedCategoryId !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
                />
              </TouchableOpacity>

              {(offDayCount > 0 || includeOffDays) && (
                <TouchableOpacity
                  style={[
                    styles.offDayToggleChip,
                    includeOffDays && styles.offDayToggleChipActive,
                  ]}
                  onPress={() => setIncludeOffDays((prev) => !prev)}
                >
                  <Ionicons
                    name={includeOffDays ? 'eye-outline' : 'eye-off-outline'}
                    size={12}
                    color={includeOffDays ? COLORS.white : COLORS.warning}
                  />
                  <Text
                    style={[
                      styles.offDayToggleText,
                      includeOffDays && styles.offDayToggleTextActive,
                    ]}
                  >
                    {includeOffDays
                      ? t.collections.hideOffDays
                      : `${t.collections.includeOffDays} (${offDayCount})`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.filterSortRow}>
              <TouchableOpacity
                style={[
                  styles.statusDropdownBtn,
                  statusFilter !== 'ALL' && styles.statusDropdownBtnActive,
                ]}
                onPress={() => setStatusFilterModalVisible(true)}
                activeOpacity={0.75}
              >
                <View style={styles.statusDropdownLeft}>
                  <Ionicons
                    name="funnel-outline"
                    size={13}
                    color={statusFilter !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
                  />
                  <Text
                    style={[
                      styles.statusDropdownText,
                      statusFilter !== 'ALL' && styles.statusDropdownTextActive,
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}
                  >
                    {activeFilterLabel}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-down"
                  size={14}
                  color={statusFilter !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
                />
              </TouchableOpacity>

              <View style={styles.sortTogglePill}>
                <TouchableOpacity
                  style={[
                    styles.sortToggleBtn,
                    sortMode === 'GIVEN_DATE' && styles.sortToggleBtnActive,
                  ]}
                  onPress={() => handleSelectSortMode('GIVEN_DATE')}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={12}
                    color={
                      sortMode === 'GIVEN_DATE' ? COLORS.white : COLORS.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.sortToggleText,
                      sortMode === 'GIVEN_DATE' && styles.sortToggleTextActive,
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.74}
                  >
                    {t.collections.sortByGivenDate}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.sortToggleBtn,
                    sortMode === 'ROUTE_ORDER' && styles.sortToggleBtnActive,
                  ]}
                  onPress={() => handleSelectSortMode('ROUTE_ORDER')}
                >
                  <Ionicons
                    name="swap-vertical-outline"
                    size={12}
                    color={
                      sortMode === 'ROUTE_ORDER' ? COLORS.white : COLORS.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.sortToggleText,
                      sortMode === 'ROUTE_ORDER' && styles.sortToggleTextActive,
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.74}
                  >
                    {t.collections.sortByRouteOrder}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            </TourTarget>

            {sortMode === 'ROUTE_ORDER' &&
              (editRouteMode ||
                hasSelectedDatePayments ||
                allDateRouteResult.orderedBorrowers.length > 1) && (
                <View style={styles.routeActionsBar}>
                  {editRouteMode ? (
                    <>
                      <TouchableOpacity
                        style={styles.routeActionSecondaryBtn}
                        onPress={() => setEditRouteMode(false)}
                      >
                        <Text style={styles.routeActionSecondaryText}>
                          {t.common.cancel}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.routeActionPrimaryBtn}
                        onPress={handleSaveEditRoute}
                      >
                        <Ionicons name="checkmark" size={13} color={COLORS.white} />
                        <Text style={styles.routeActionPrimaryText}>
                          {t.collections.saveRouteBtn}
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      {hasSelectedDatePayments && (
                        <TouchableOpacity
                          style={styles.routeActionSecondaryBtn}
                          onPress={handleSaveDateSequence}
                        >
                          <Ionicons
                            name="bookmark-outline"
                            size={12}
                            color={COLORS.primary}
                          />
                          <Text style={styles.routeActionSecondaryText}>
                            {t.collections.saveTodayOrderBtn}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {allDateRouteResult.orderedBorrowers.length > 1 && (
                        <TouchableOpacity
                          style={styles.routeActionSecondaryBtn}
                          onPress={handleStartEditRoute}
                        >
                          <Ionicons
                            name="reorder-three-outline"
                            size={14}
                            color={COLORS.primary}
                          />
                          <Text style={styles.routeActionSecondaryText}>
                            {t.collections.editRouteBtn}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              )}
          </>
        )}
      </View>

      {routeMode === 'MONTHLY' ? (
        <SectionList
          sections={monthlySections}
          keyExtractor={(item) => item.loan.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t.collections.monthlyEmpty}</Text>
            </View>
          }
          renderSectionHeader={({ section }) =>
            renderDateSectionHeader(section.startDate, section.data.length)
          }
          renderItem={({ item }) => {
            const { loan, borrower, txs, monthlyProgress } = item;
            if (!borrower) return null;

            return (
              <TouchableOpacity
                style={styles.card}
                onPress={() => navigation.navigate('LoanDetail', { loanId: loan.id })}
              >
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.borrowerName}>
                      {formatBorrowerDisplayName(borrower)}
                    </Text>
                    <Text style={styles.borrowerMeta}>
                      {tFormat(t.collections.monthlyDueDay, {
                        day: loan.monthlyDueDay,
                      })}{' '}
                      ·{' '}
                      {tFormat(t.collections.monthsPassedShort, {
                        count: monthlyProgress.monthsElapsed,
                      })}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.collectBtn}
                    onPress={() => setCollectingTarget({ loan, borrower, txs })}
                  >
                    <Text style={styles.collectBtnText}>{t.collections.collectBtn}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.metricsRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.metricLabel}>
                      {t.collections.principalRemaining}
                    </Text>
                    <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {formatCurrency(
                        monthlyProgress.principalRemaining,
                        settings.currencySymbol
                      )}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.metricLabel}>
                      {t.collections.monthlyInterest}
                    </Text>
                    <Text style={styles.metricValueSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {formatCurrency(
                        monthlyProgress.monthlyInterestAmount,
                        settings.currencySymbol
                      )}
                    </Text>
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={styles.metricLabel}>
                      {t.collections.interestEarned}
                    </Text>
                    <Text style={[styles.metricValueSub, { color: COLORS.success }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {formatCurrency(
                        monthlyProgress.interestPaidTotal,
                        settings.currencySymbol
                      )}
                    </Text>
                  </View>
                </View>

                {monthlyProgress.pendingInterestTotal > 0 && (
                  <View style={[styles.badge, { backgroundColor: COLORS.warningLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.warning }]}>
                      {t.collections.pendingInterestShort}:{' '}
                      {formatCurrency(
                        monthlyProgress.pendingInterestTotal,
                        settings.currencySymbol
                      )}{' '}
                      / {formatCurrency(monthlyProgress.totalInterestDue, settings.currencySymbol)}
                    </Text>
                  </View>
                )}
                {monthlyProgress.thisMonthStatus === 'PAID' && (
                  <View style={[styles.badge, { backgroundColor: COLORS.successLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.success }]}>
                      ✓ {t.collections.paidThisMonth}:{' '}
                      {formatCurrency(
                        monthlyProgress.thisMonthInterestPaid,
                        settings.currencySymbol
                      )}
                    </Text>
                  </View>
                )}
                {monthlyProgress.thisMonthStatus === 'PARTIAL' && (
                  <View style={[styles.badge, { backgroundColor: COLORS.accentLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.accent }]}>
                      •{' '}
                      {tFormat(t.collections.partialThisMonth, {
                        amount: formatCurrency(
                          monthlyProgress.thisMonthInterestPaid,
                          settings.currencySymbol
                        ),
                      })}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      ) : sortMode === 'ROUTE_ORDER' && editRouteMode ? (
        <DraggableRouteList
          orderedIds={editingOrderIds}
          headerHint={t.collections.routeEditHint}
          onChangeOrder={setEditingOrderIds}
          getRowInfo={(borrowerId) => {
            const borrower = borrowerMap.get(borrowerId);
            if (!borrower) return null;
            const summaryInfo = dailyLoanSummaryByBorrower.get(borrowerId);
            const parts: string[] = [];
            if (summaryInfo) {
              parts.push(
                `${tFormat(t.collections.summaryLoansCount, { count: summaryInfo.count })} · ${formatCurrency(summaryInfo.totalDaily, settings.currencySymbol)}`
              );
            }
            return {
              name: formatBorrowerDisplayName(borrower),
              meta: parts.join(' · '),
            };
          }}
        />
      ) : sortMode === 'ROUTE_ORDER' ? (
        <SectionList
          sections={routeSections}
          keyExtractor={(item) => item.loan.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t.collections.emptyRoute}</Text>
            </View>
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.dateSectionHeader}>
              <View style={styles.dateSectionLeft}>
                <Ionicons
                  name={
                    section.kind === 'PAID'
                      ? 'checkmark-circle-outline'
                      : 'navigate-outline'
                  }
                  size={15}
                  color={section.kind === 'PAID' ? COLORS.success : COLORS.primary}
                />
                <Text
                  style={[
                    styles.dateSectionText,
                    {
                      color:
                        section.kind === 'PAID' ? COLORS.success : COLORS.primary,
                    },
                  ]}
                >
                  {section.title}
                </Text>
              </View>
              <View style={styles.sectionHeaderRight}>
                {section.kind === 'PENDING' && activePushedCount > 0 && (
                  <TouchableOpacity
                    style={styles.resetPushedBtn}
                    onPress={handleResetPushed}
                  >
                    <Ionicons
                      name="refresh-outline"
                      size={12}
                      color={COLORS.warning}
                    />
                    <Text style={styles.resetPushedText}>
                      {tFormat(t.collections.resetPushedBtn, {
                        count: activePushedCount,
                      })}
                    </Text>
                  </TouchableOpacity>
                )}
                <View style={styles.dateSectionCountPill}>
                  <Text style={styles.dateSectionCountText}>
                    {section.data.length}
                  </Text>
                </View>
              </View>
            </View>
          )}
          renderItem={({ item }) =>
            renderDailyLoanCard(
              item,
              item.borrower
                ? allDateRouteResult.rankByBorrowerId.get(item.borrower.id)
                : undefined,
              true
            )
          }
        />
      ) : (
        <SectionList
          sections={dailySections}
          keyExtractor={(item) => item.loan.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t.collections.emptyRoute}</Text>
            </View>
          }
          renderSectionHeader={({ section }) =>
            renderDateSectionHeader(section.startDate, section.data.length)
          }
          renderItem={({ item }) => renderDailyLoanCard(item)}
        />
      )}

      <CollectionModal
        visible={collectingTarget !== null}
        loan={collectingTarget?.loan || null}
        borrower={collectingTarget?.borrower || null}
        loanTransactions={collectingTarget?.txs || []}
        initialDateIso={selectedDateIso}
        onClose={() => setCollectingTarget(null)}
      />

      <CalendarPickerModal
        visible={datePickerVisible}
        selectedIsoDate={selectedDateIso}
        title={t.analytics.selectAnalyticsDate}
        onSelectDate={handleChangeSelectedDate}
        onClose={() => setDatePickerVisible(false)}
      />

      <Modal
        visible={categoryFilterModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setCategoryFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalBackdropTouch}
            activeOpacity={1}
            onPress={() => setCategoryFilterModalVisible(false)}
          />
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(24, insets.bottom + 12) },
            ]}
          >
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t.newLoanModal.categoryLabel}</Text>
              <TouchableOpacity
                onPress={() => setCategoryFilterModalVisible(false)}
                hitSlop={8}
              >
                <Text style={styles.modalCloseText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {categoryFilterOptions.map((opt) => {
                const selected = selectedCategoryId === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.filterOptionRow,
                      selected && styles.filterOptionRowActive,
                    ]}
                    onPress={() => {
                      setSelectedCategoryId(opt.key);
                      setCategoryFilterModalVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.filterOptionText,
                        selected && styles.filterOptionTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                    <View style={styles.filterOptionRight}>
                      <View
                        style={[
                          styles.filterOptionCountPill,
                          selected && styles.filterOptionCountPillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterOptionCountText,
                            selected && styles.filterOptionCountTextActive,
                          ]}
                        >
                          {opt.count}
                        </Text>
                      </View>
                      {selected && (
                        <Ionicons
                          name="checkmark-circle"
                          size={18}
                          color={COLORS.primary}
                        />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={statusFilterModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setStatusFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalBackdropTouch}
            activeOpacity={1}
            onPress={() => setStatusFilterModalVisible(false)}
          />
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(24, insets.bottom + 12) },
            ]}
          >
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t.collections.filterModalTitle}</Text>
              <TouchableOpacity
                onPress={() => setStatusFilterModalVisible(false)}
                hitSlop={8}
              >
                <Text style={styles.modalCloseText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>
            {filterChips.map((chip) => {
              const selected = statusFilter === chip.key;
              return (
                <TouchableOpacity
                  key={chip.key}
                  style={[
                    styles.filterOptionRow,
                    selected && styles.filterOptionRowActive,
                  ]}
                  onPress={() => {
                    setStatusFilter(chip.key);
                    setStatusFilterModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.filterOptionText,
                      selected && styles.filterOptionTextActive,
                    ]}
                  >
                    {chip.label}
                  </Text>
                  <View style={styles.filterOptionRight}>
                    <View
                      style={[
                        styles.filterOptionCountPill,
                        selected && styles.filterOptionCountPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterOptionCountText,
                          selected && styles.filterOptionCountTextActive,
                        ]}
                      >
                        {chip.count}
                      </Text>
                    </View>
                    {selected && (
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={COLORS.primary}
                      />
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      <Modal
        visible={summaryVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setSummaryVisible(false);
          notifyModalClosed();
        }}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalBackdropTouch}
            activeOpacity={1}
            onPress={() => {
              setSummaryVisible(false);
              notifyModalClosed();
            }}
          />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t.collections.summaryModalTitle}</Text>
              <TouchableOpacity
                style={[styles.showCutPill, showSummaryCut && styles.showCutPillActive]}
                onPress={() => setShowSummaryCut((prev) => !prev)}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={showSummaryCut ? 'eye-off-outline' : 'eye-outline'}
                  size={13}
                  color={showSummaryCut ? COLORS.white : COLORS.primary}
                />
                <Text
                  style={[
                    styles.showCutText,
                    showSummaryCut && styles.showCutTextActive,
                  ]}
                >
                  {showSummaryCut ? t.common.hideCut : t.common.showCut}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setSummaryVisible(false);
                  notifyModalClosed();
                }}
                hitSlop={8}
              >
                <Text style={styles.modalCloseText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <CategorySummaryCards
                summary={dailySummary}
                showCut={showSummaryCut}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topPanel: {
    backgroundColor: COLORS.surface,
    paddingTop: 10,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  routeModePill: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  routeModeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeModeBtnActive: {
    backgroundColor: COLORS.primary,
  },
  routeModeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  routeModeTextActive: {
    color: COLORS.white,
  },
  dateBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateArrowBtn: {
    width: 30,
    height: 33,
    borderRadius: 9,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelectorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 7.5,
  },
  daySelectorText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  categoryFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  offDayToggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: COLORS.warningLight,
    borderWidth: 1,
    borderColor: COLORS.warning,
  },
  offDayToggleChipActive: {
    backgroundColor: COLORS.warning,
  },
  offDayToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.warning,
  },
  offDayToggleTextActive: {
    color: COLORS.white,
  },
  headerSummaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  headerSummaryText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  searchInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  filterSortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusDropdownBtn: {
    flex: 1,
    minWidth: 92,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6.5,
  },
  statusDropdownBtnActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  statusDropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    marginRight: 3,
  },
  statusDropdownText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  statusDropdownTextActive: {
    color: COLORS.primary,
  },
  sortTogglePill: {
    flexDirection: 'row',
    flexShrink: 1,
    maxWidth: '66%',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sortToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    gap: 3,
    paddingVertical: 5.5,
    paddingHorizontal: 7,
    borderRadius: 8,
  },
  sortToggleBtnActive: {
    backgroundColor: COLORS.primary,
  },
  sortToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  sortToggleTextActive: {
    color: COLORS.white,
  },
  routeActionsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginTop: 7,
  },
  filterOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    marginBottom: 8,
  },
  filterOptionRowActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  filterOptionText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
    flex: 1,
    marginRight: 8,
  },
  filterOptionTextActive: {
    fontWeight: '700',
    color: COLORS.primary,
  },
  filterOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterOptionCountPill: {
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  filterOptionCountPillActive: {
    backgroundColor: COLORS.white,
  },
  filterOptionCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  filterOptionCountTextActive: {
    color: COLORS.primary,
  },
  routeActionSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  routeActionSecondaryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  routeActionPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
  },
  routeActionPrimaryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  routeRankBadge: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginRight: 8,
    alignSelf: 'center',
  },
  routeRankBadgePaid: {
    backgroundColor: COLORS.successLight,
    borderColor: COLORS.success,
  },
  routeRankText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  routeRankTextPaid: {
    color: COLORS.success,
  },
  cardPaidMuted: {
    opacity: 0.85,
  },
  cardBottomActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 8,
  },
  pushedLaterTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  pushedLaterText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.warning,
  },
  pushBottomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  pushBottomText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resetPushedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.warningLight,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  resetPushedText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.warning,
  },
  listContent: {
    padding: 14,
    paddingBottom: 32,
  },
  dateSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  dateSectionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateSectionText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  dateSectionCountPill: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dateSectionCountText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    marginTop: 16,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  borrowerName: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  borrowerMeta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  collectBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  collectBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 13,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  metricLabel: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
    marginTop: 2,
  },
  metricValueSub: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  paceText: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  badge: {
    marginTop: 10,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalBackdropTouch: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '86%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 16.5,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modalCloseText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
    flexShrink: 0,
  },
  showCutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    flexShrink: 0,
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
});
