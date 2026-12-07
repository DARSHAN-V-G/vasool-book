import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useLayoutEffect, useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  SectionList,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { CollectionModal } from '../components/CollectionModal';
import { WeekdayPickerModal } from '../components/WeekdayPickerModal';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Borrower, Loan, LoanTransaction, WeekdayIndex } from '../types/domain';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  getWeekdayFromIso,
  getWeekdayName,
  isoToDmy,
} from '../utils/format';
import {
  computeLoanProgress,
  computeMonthlyLoanProgress,
  computeWeeklySummaryByDay,
} from '../utils/loanMath';

type StatusFilter = 'ALL' | 'PENDING' | 'PAID' | 'MISSED' | 'EXTENDED';
type RouteMode = 'WEEKLY' | 'MONTHLY';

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
  const { settings, t, borrowers, loans, transactions } = useApp();
  const navigation = useNavigation<any>();
  const todayDow = new Date().getDay() as WeekdayIndex;

  const [routeMode, setRouteMode] = useState<RouteMode>('WEEKLY');
  const [selectedDay, setSelectedDay] = useState<WeekdayIndex | 'ALL'>(todayDow);
  const [dayPickerVisible, setDayPickerVisible] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [showSummaryCut, setShowSummaryCut] = useState(false);
  const [collectingTarget, setCollectingTarget] = useState<{
    loan: Loan;
    borrower: Borrower;
    txs: LoanTransaction[];
  } | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        routeMode === 'WEEKLY' ? (
          <TouchableOpacity
            style={[
              styles.headerSheetBtn,
              selectedDay === 'ALL' && styles.sheetBtnDisabled,
            ]}
            disabled={selectedDay === 'ALL'}
            onPress={() =>
              navigation.navigate('CollectionSheet', { day: selectedDay })
            }
          >
            <Ionicons
              name="grid-outline"
              size={14}
              color={selectedDay === 'ALL' ? COLORS.textMuted : COLORS.primary}
            />
            <Text
              style={[
                styles.sheetBtnText,
                selectedDay === 'ALL' && styles.sheetBtnTextDisabled,
              ]}
            >
              {t.collections.sheetViewBtn}
            </Text>
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, routeMode, selectedDay, t]);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const weeklySummary = useMemo(
    () => computeWeeklySummaryByDay(loans),
    [loans]
  );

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

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loans
      .filter((l) => l.status === 'ACTIVE' && l.loanType !== 'MONTHLY_INTEREST')
      .filter((l) => selectedDay === 'ALL' || l.collectionDay === selectedDay)
      .map((loan) => {
        const borrower = borrowerMap.get(loan.borrowerId);
        const txs = txByLoan.get(loan.id) || [];
        const progress = computeLoanProgress(loan, txs);
        return { loan, borrower, txs, progress };
      })
      .filter((item) => {
        if (!item.borrower) return false;
        if (q) {
          const hay = `${item.borrower.name} ${item.borrower.secondName} ${item.borrower.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (statusFilter === 'PENDING') return item.progress.thisWeekStatus === 'PENDING';
        if (statusFilter === 'PAID') return item.progress.thisWeekStatus === 'PAID';
        if (statusFilter === 'MISSED') return item.progress.thisWeekStatus === 'MISSED';
        if (statusFilter === 'EXTENDED') return item.progress.isExtendedPastTarget;
        return true;
      });
  }, [loans, selectedDay, search, statusFilter, borrowerMap, txByLoan]);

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
        const hay = `${item.borrower.name} ${item.borrower.secondName} ${item.borrower.notes}`.toLowerCase();
        return hay.includes(q);
      });
  }, [activeMonthlyLoans, search, borrowerMap, txByLoan]);

  const weeklySections = useMemo(() => groupByGivenDate(items), [items]);
  const monthlySections = useMemo(
    () => groupByGivenDate(monthlyItems),
    [monthlyItems]
  );

  const renderDateSectionHeader = (startDate: string, count: number) => {
    const showWeekday = routeMode === 'MONTHLY' || selectedDay === 'ALL';
    const weekdayShort =
      showWeekday && startDate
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

  const renderSummaryMetrics = (
    requested: number,
    upfrontCut: number,
    disbursed: number,
    remaining: number
  ) => (
    <View style={styles.summaryMetricsRow}>
      <View style={styles.summaryMetricCol}>
        <Text style={styles.summaryMetricLbl}>{t.collections.summaryColAsked}</Text>
        <Text
          style={styles.summaryMetricVal}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}
        >
          {formatCurrency(requested, settings.currencySymbol)}
        </Text>
      </View>

      {showSummaryCut && (
        <>
          <View style={styles.summaryMetricCol}>
            <Text style={styles.summaryMetricLbl}>{t.loanDetail.upfrontCut}</Text>
            <Text
              style={[styles.summaryMetricVal, { color: COLORS.warning }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(upfrontCut, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.summaryMetricCol}>
            <Text style={styles.summaryMetricLbl}>
              {t.collections.summaryColGivenOut}
            </Text>
            <Text
              style={[styles.summaryMetricVal, { color: COLORS.accent }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(disbursed, settings.currencySymbol)}
            </Text>
          </View>
        </>
      )}

      <View style={[styles.summaryMetricCol, { alignItems: 'flex-end' }]}>
        <Text style={styles.summaryMetricLbl}>
          {t.collections.summaryColYetToReceive}
        </Text>
        <Text
          style={[styles.summaryMetricVal, { color: COLORS.primary }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}
        >
          {formatCurrency(remaining, settings.currencySymbol)}
        </Text>
      </View>
    </View>
  );

  const filterChips: { key: StatusFilter; label: string }[] = [
    { key: 'ALL', label: t.collections.filterAll },
    { key: 'PENDING', label: t.collections.filterPending },
    { key: 'PAID', label: t.collections.filterPaid },
    { key: 'MISSED', label: t.collections.filterMissed },
    { key: 'EXTENDED', label: t.collections.filterExtended },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.topPanel}>
        <View style={styles.topControlsRow}>
          <View style={styles.routeModePill}>
            <TouchableOpacity
              style={[
                styles.routeModeBtn,
                routeMode === 'WEEKLY' && styles.routeModeBtnActive,
              ]}
              onPress={() => setRouteMode('WEEKLY')}
            >
              <Text
                style={[
                  styles.routeModeText,
                  routeMode === 'WEEKLY' && styles.routeModeTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {t.collections.weeklyTab}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.routeModeBtn,
                routeMode === 'MONTHLY' && styles.routeModeBtnActive,
              ]}
              onPress={() => setRouteMode('MONTHLY')}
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

          {routeMode === 'WEEKLY' && (
            <TouchableOpacity
              style={styles.daySelectorBtn}
              onPress={() => setDayPickerVisible(true)}
            >
              <View style={styles.daySelectorLeft}>
                <Ionicons name="calendar-outline" size={15} color={COLORS.primary} />
                <Text style={styles.daySelectorText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {selectedDay === 'ALL'
                    ? t.common.all
                    : selectedDay === todayDow
                      ? `${getWeekdayName(selectedDay, settings.language, true)} (${t.common.today})`
                      : getWeekdayName(selectedDay, settings.language)}
                </Text>
              </View>
              <Ionicons
                name="chevron-down"
                size={15}
                color={COLORS.textSecondary}
              />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.searchRow}>
          <TextInput
            style={[styles.searchInput, { flex: 1, marginBottom: 0 }]}
            value={search}
            onChangeText={setSearch}
            placeholder={t.collections.searchPlaceholder}
            placeholderTextColor={COLORS.textMuted}
          />
          {routeMode === 'WEEKLY' && (
            <TouchableOpacity
              style={styles.summaryBtn}
              onPress={() => setSummaryVisible(true)}
              activeOpacity={0.75}
            >
              <Ionicons name="stats-chart-outline" size={15} color={COLORS.primary} />
              <Text style={styles.summaryBtnText}>{t.collections.summaryBtn}</Text>
            </TouchableOpacity>
          )}
        </View>

        {routeMode === 'WEEKLY' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterStrip}>
            {filterChips.map((chip) => {
              const active = statusFilter === chip.key;
              return (
                <TouchableOpacity
                  key={chip.key}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setStatusFilter(chip.key)}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {chip.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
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
                {monthlyProgress.thisMonthStatus === 'MISSED' && (
                  <View style={[styles.badge, { backgroundColor: COLORS.warningLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.warning }]}>
                      • {t.status.MISSED}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      ) : (
        <SectionList
          sections={weeklySections}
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
          renderItem={({ item }) => {
            const { loan, borrower, txs, progress } = item;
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
                    {selectedDay === 'ALL' && (
                      <Text style={styles.borrowerMeta}>
                        {getWeekdayName(loan.collectionDay, settings.language, true)}
                      </Text>
                    )}
                  </View>

                  <TouchableOpacity
                    style={styles.collectBtn}
                    onPress={() =>
                      setCollectingTarget({ loan, borrower, txs })
                    }
                  >
                    <Text style={styles.collectBtnText}>{t.collections.collectBtn}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.metricsRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.metricLabel}>{t.collections.remaining}</Text>
                    <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {formatCurrency(progress.remainingBalance, settings.currencySymbol)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.metricLabel}>{t.collections.guidePerWeek}</Text>
                    <Text style={styles.metricValueSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {formatCurrency(loan.weeklyInstallment, settings.currencySymbol)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={styles.metricLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                      {progress.isExtendedPastTarget
                        ? tFormat(t.collections.extendedBadge, {
                            elapsed: progress.weeksElapsed,
                            target: loan.targetWeeks,
                          })
                        : tFormat(t.collections.weekProgress, {
                            elapsed: progress.weeksElapsed,
                            target: loan.targetWeeks,
                          })}
                    </Text>
                    {progress.overdueAmount > 0 && (
                      <Text style={[styles.paceText, { color: COLORS.warning }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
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

                {progress.thisWeekStatus === 'PAID' && (
                  <View style={[styles.badge, { backgroundColor: COLORS.successLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.success }]}>
                      ✓ {t.collections.paidBadge}:{' '}
                      {formatCurrency(progress.thisWeekPaidAmount, settings.currencySymbol)}
                    </Text>
                  </View>
                )}
                {progress.thisWeekStatus === 'MISSED' && (
                  <View style={[styles.badge, { backgroundColor: COLORS.warningLight }]}>
                    <Text style={[styles.badgeText, { color: COLORS.warning }]}>
                      • {t.collections.missedBadge}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      )}

      <CollectionModal
        visible={collectingTarget !== null}
        loan={collectingTarget?.loan || null}
        borrower={collectingTarget?.borrower || null}
        loanTransactions={collectingTarget?.txs || []}
        onClose={() => setCollectingTarget(null)}
      />

      <WeekdayPickerModal
        visible={dayPickerVisible}
        allowAll
        selectedDay={selectedDay}
        todayIndex={todayDow}
        title={t.borrowers.selectDayTitle}
        onSelect={setSelectedDay}
        onClose={() => setDayPickerVisible(false)}
      />

      <Modal
        visible={summaryVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setSummaryVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalBackdropTouch}
            activeOpacity={1}
            onPress={() => setSummaryVisible(false)}
          />
          <View style={styles.modalSheet}>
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
                onPress={() => setSummaryVisible(false)}
                hitSlop={8}
              >
                <Text style={styles.modalCloseText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {weeklySummary.rows.map((row) => {
                const isToday = row.day === todayDow;
                const isSelected = selectedDay === row.day;
                return (
                  <View
                    key={row.day}
                    style={[
                      styles.summaryDayCard,
                      (isToday || isSelected) && styles.summaryDayCardHighlight,
                    ]}
                  >
                    <View style={styles.summaryDayHeader}>
                      <View style={styles.summaryDayTitleWrap}>
                        <Text style={styles.summaryDayName}>
                          {getWeekdayName(row.day, settings.language)}
                        </Text>
                        {isToday && (
                          <View style={styles.summaryTodayBadge}>
                            <Text style={styles.summaryTodayText}>{t.common.today}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.summaryLoanCount}>
                        {tFormat(t.collections.summaryLoansCount, {
                          count: row.loanCount,
                        })}
                      </Text>
                    </View>

                    {renderSummaryMetrics(
                      row.requestedTotal,
                      row.upfrontCutTotal,
                      row.disbursedTotal,
                      row.remainingTotal
                    )}
                  </View>
                );
              })}

              <View style={styles.summaryTotalCard}>
                <View style={styles.summaryDayHeader}>
                  <Text style={styles.summaryTotalTitle}>{t.collections.sheetTotalRow}</Text>
                  <Text style={styles.summaryLoanCount}>
                    {tFormat(t.collections.summaryLoansCount, {
                      count: weeklySummary.totalLoans,
                    })}
                  </Text>
                </View>

                {renderSummaryMetrics(
                  weeklySummary.totalRequested,
                  weeklySummary.totalUpfrontCut,
                  weeklySummary.totalDisbursed,
                  weeklySummary.totalRemaining
                )}
              </View>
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
  daySelectorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7.5,
  },
  daySelectorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    marginRight: 4,
  },
  daySelectorText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  summaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  summaryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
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
  filterStrip: {
    marginBottom: 2,
  },
  filterChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 6,
  },
  filterChipActive: {
    backgroundColor: COLORS.accentLight,
    borderColor: COLORS.accent,
  },
  filterChipText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: COLORS.accent,
  },
  headerSheetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginRight: 14,
  },
  sheetBtnDisabled: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.border,
    opacity: 0.55,
  },
  sheetBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  sheetBtnTextDisabled: {
    color: COLORS.textMuted,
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
  summaryDayCard: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryDayCardHighlight: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  summaryDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryDayTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  summaryDayName: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  summaryTodayBadge: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  summaryTodayText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.white,
  },
  summaryLoanCount: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  summaryMetricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryMetricCol: {
    flex: 1,
  },
  summaryMetricLbl: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '600',
  },
  summaryMetricVal: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  summaryTotalCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    marginTop: 4,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  summaryTotalTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
});
