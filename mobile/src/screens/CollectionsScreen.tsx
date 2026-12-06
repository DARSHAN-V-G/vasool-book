import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useLayoutEffect, useMemo, useState } from 'react';
import {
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

        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t.collections.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
        />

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
});
