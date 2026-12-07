import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text } from '../components/ScaledText';
import { CalendarPickerModal } from '../components/CalendarPickerModal';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  AnalyticsGranularity,
  buildAnalyticsTrend,
  computeDailyAnalytics,
  computePeriodAnalytics,
  getPeriodWindow,
} from '../utils/analyticsMath';
import {
  addDaysIso,
  formatCurrency,
  getWeekdayFromIso,
  getWeekdayName,
  isoToDmy,
  toIsoDate,
} from '../utils/format';

export function AnalyticsScreen() {
  const { settings, t, loans, transactions } = useApp();
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('MONTH');
  const [offset, setOffset] = useState(0);
  const [selectedDailyIso, setSelectedDailyIso] = useState(() => toIsoDate());
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [periodPickerVisible, setPeriodPickerVisible] = useState(false);
  const todayIso = toIsoDate();

  const handleGranularityChange = (next: AnalyticsGranularity) => {
    setGranularity(next);
    setOffset(0);
    setPeriodPickerVisible(false);
  };

  const handlePickPeriodMonth = (pickedYear: number, pickedMonthIdx: number) => {
    const [baseYStr, baseMStr] = todayIso.split('-');
    const baseYear = Number(baseYStr) || new Date().getFullYear();
    const baseMonth = (Number(baseMStr) || 1) - 1;
    setOffset((pickedYear - baseYear) * 12 + (pickedMonthIdx - baseMonth));
  };

  const handlePickPeriodYear = (pickedYear: number) => {
    const baseYear = Number(todayIso.split('-')[0]) || new Date().getFullYear();
    setOffset(pickedYear - baseYear);
  };

  const selectedWindow = useMemo(
    () => getPeriodWindow(granularity, todayIso, offset, settings.language),
    [granularity, todayIso, offset, settings.language]
  );

  const stats = useMemo(
    () => computePeriodAnalytics(loans, transactions, selectedWindow),
    [loans, transactions, selectedWindow]
  );

  const dailyStats = useMemo(
    () => computeDailyAnalytics(loans, transactions, selectedDailyIso),
    [loans, transactions, selectedDailyIso]
  );

  const trend = useMemo(() => {
    const trendGranularity: Exclude<AnalyticsGranularity, 'ALL' | 'DAILY'> =
      granularity === 'ALL' || granularity === 'DAILY' ? 'YEAR' : granularity;
    const trendCount = trendGranularity === 'YEAR' ? 4 : trendGranularity === 'QUARTER' ? 4 : 6;
    const trendOffset = granularity === 'ALL' || granularity === 'DAILY' ? 0 : offset;
    return buildAnalyticsTrend(
      loans,
      transactions,
      trendGranularity,
      todayIso,
      trendOffset,
      trendCount,
      settings.language
    );
  }, [loans, transactions, granularity, todayIso, offset, settings.language]);

  const maxTrendVal = useMemo(() => {
    let m = 1;
    for (const item of trend) {
      m = Math.max(m, item.totalGiven, item.totalReturned, item.totalProfit);
    }
    return m;
  }, [trend]);

  const granularityOptions: { key: AnalyticsGranularity; label: string }[] = [
    { key: 'DAILY', label: t.analytics.granularityDaily },
    { key: 'MONTH', label: t.analytics.granularityMonth },
    { key: 'QUARTER', label: t.analytics.granularityQuarter },
    { key: 'YEAR', label: t.analytics.granularityYear },
    { key: 'ALL', label: t.analytics.granularityAll },
  ];

  const selectedDailyWeekday = getWeekdayName(
    getWeekdayFromIso(selectedDailyIso),
    settings.language,
    true
  );

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.granularityRow}
      >
        {granularityOptions.map((opt) => {
          const active = granularity === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.granBtn, active && styles.granBtnActive]}
              onPress={() => handleGranularityChange(opt.key)}
            >
              <Text
                style={[styles.granText, active && styles.granTextActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {granularity === 'DAILY' ? (
        <>
          <View style={styles.navigatorCard}>
            <TouchableOpacity
              style={styles.navArrow}
              onPress={() => setSelectedDailyIso((prev) => addDaysIso(prev, -1))}
            >
              <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.calendarCenterBtn}
              onPress={() => setCalendarVisible(true)}
            >
              <Ionicons name="calendar-outline" size={18} color={COLORS.primary} />
              <Text style={styles.navLabel}>
                {isoToDmy(selectedDailyIso, '/')} · {selectedDailyWeekday}
              </Text>
              <Ionicons name="chevron-down" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.navArrow}
              onPress={() => setSelectedDailyIso((prev) => addDaysIso(prev, 1))}
            >
              <Ionicons name="chevron-forward" size={20} color={COLORS.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.kpiGrid}>
            <View style={styles.gridRow}>
              <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
                <Text style={styles.kpiLabel}>{t.analytics.totalGiven}</Text>
                <Text style={[styles.kpiValue, { color: COLORS.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {formatCurrency(dailyStats.totalGiven, settings.currencySymbol)}
                </Text>
                <Text style={styles.kpiSub}>
                  {tFormat(t.analytics.issuedCount, {
                    count: dailyStats.loansIssuedCount,
                  })}
                </Text>
              </View>

              <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
                <Text style={styles.kpiLabel}>{t.analytics.dailyCollected}</Text>
                <Text style={[styles.kpiValue, { color: COLORS.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {formatCurrency(dailyStats.totalCollected, settings.currencySymbol)}
                </Text>
                
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={[styles.countKpiCard, { borderTopColor: COLORS.primary }]}>
                <Text style={[styles.countKpiValue, { color: COLORS.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {dailyStats.paidBorrowerCount}
                </Text>
                <Text style={styles.countKpiLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {t.analytics.dailyBorrowersPaid}
                </Text>
              </View>

              <View style={[styles.countKpiCard, { borderTopColor: COLORS.primary }]}>
                <Text
                  style={[styles.countKpiValue, { color: COLORS.primary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                >
                  {dailyStats.pendingBorrowerCount}
                </Text>
                <Text style={styles.countKpiLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {t.analytics.dailyBorrowersPending}
                </Text>
              </View>

              <View style={[styles.countKpiCard, { borderTopColor: COLORS.primary }]}>
                <Text
                  style={[styles.countKpiValue, { color: COLORS.primary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                >
                  {dailyStats.skippedBorrowerCount}
                </Text>
                <Text style={styles.countKpiLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78}>
                  {t.analytics.dailyBorrowersSkipped}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t.analytics.dailyBreakdownTitle}</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.dailyScheduledLabel}</Text>
              <Text style={styles.detailVal}>{dailyStats.scheduledBorrowerCount}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.dailyBorrowersPaid}</Text>
              <Text style={[styles.detailVal, { color: COLORS.success }]}>
                {dailyStats.paidBorrowerCount}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.dailyBorrowersPending}</Text>
              <Text style={[styles.detailVal, { color: COLORS.primary }]}>
                {dailyStats.pendingBorrowerCount}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.dailyBorrowersSkipped}</Text>
              <Text style={[styles.detailVal, { color: COLORS.warning }]}>
                {dailyStats.skippedBorrowerCount}
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.weeklySection}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(dailyStats.weeklyCollected, settings.currencySymbol)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.interestCollectedLabel}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(
                  dailyStats.monthlyInterestCollected,
                  settings.currencySymbol
                )}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLbl}>{t.analytics.principalReturnedLabel}</Text>
              <Text style={styles.detailVal}>
                {formatCurrency(
                  dailyStats.monthlyPrincipalCollected,
                  settings.currencySymbol
                )}
              </Text>
            </View>
          </View>

          <CalendarPickerModal
            visible={calendarVisible}
            selectedIsoDate={selectedDailyIso}
            title={t.analytics.selectAnalyticsDate}
            onSelectDate={setSelectedDailyIso}
            onClose={() => setCalendarVisible(false)}
          />
        </>
      ) : (
        <>
          {granularity !== 'ALL' && (
        <View style={styles.navigatorCard}>
          <TouchableOpacity
            style={styles.navArrow}
            onPress={() => setOffset((prev) => prev - 1)}
          >
            <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
          </TouchableOpacity>
          {granularity === 'MONTH' || granularity === 'YEAR' ? (
            <TouchableOpacity
              style={styles.calendarCenterBtn}
              onPress={() => setPeriodPickerVisible(true)}
            >
              <Ionicons name="calendar-outline" size={18} color={COLORS.primary} />
              <Text style={styles.navLabel}>{selectedWindow.label}</Text>
              <Ionicons name="chevron-down" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : (
            <Text style={styles.navLabel}>{selectedWindow.label}</Text>
          )}
          <TouchableOpacity
            style={styles.navArrow}
            onPress={() => setOffset((prev) => prev + 1)}
          >
            <Ionicons name="chevron-forward" size={20} color={COLORS.primary} />
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.kpiGrid}>
        <View style={styles.gridRow}>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.analytics.totalGiven}</Text>
            <Text style={[styles.kpiValue, { color: COLORS.primary }]}>
              {formatCurrency(stats.totalGiven, settings.currencySymbol)}
            </Text>
            <Text style={styles.kpiSub}>
              {tFormat(t.analytics.issuedCount, { count: stats.loansIssuedCount })}
            </Text>
          </View>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.analytics.totalReturned}</Text>
            <Text style={[styles.kpiValue, { color: COLORS.primary }]}>
              {formatCurrency(stats.totalReturned, settings.currencySymbol)}
            </Text>
          </View>
        </View>

        <View style={styles.gridRow}>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.analytics.totalProfit}</Text>
            <Text style={[styles.kpiValue, { color: COLORS.primary }]}>
              {formatCurrency(stats.totalProfit, settings.currencySymbol)}
            </Text>
          </View>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.analytics.netCashFlow}</Text>
            <Text style={[styles.kpiValue, { color: COLORS.primary }]}>
              {formatCurrency(stats.netCashFlow, settings.currencySymbol)}
            </Text>
          </View>
        </View>
      </View>

      {/* Trend Card */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.analytics.trendTitle}</Text>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.accent }]} />
            <Text style={styles.legendText}>{t.analytics.givenLabel}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.primary }]} />
            <Text style={styles.legendText}>{t.analytics.returnedLabel}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.success }]} />
            <Text style={styles.legendText}>{t.analytics.profitLabel}</Text>
          </View>
        </View>

        {trend.map((item) => {
          const isSelected = item.window.key === selectedWindow.key;
          const givenPct = Math.round((item.totalGiven / maxTrendVal) * 100);
          const returnedPct = Math.round((item.totalReturned / maxTrendVal) * 100);
          const profitPct = Math.round((item.totalProfit / maxTrendVal) * 100);

          return (
            <View
              key={item.window.key}
              style={[styles.trendRow, isSelected && styles.trendRowSelected]}
            >
              <View style={styles.trendHeader}>
                <Text style={styles.trendLabel}>{item.window.label}</Text>
                <Text style={styles.trendValues}>
                  {formatCurrency(item.totalProfit, settings.currencySymbol)}
                </Text>
              </View>
              <View style={styles.barGroup}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${givenPct}%`, backgroundColor: COLORS.accent },
                    ]}
                  />
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${returnedPct}%`, backgroundColor: COLORS.primary },
                    ]}
                  />
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${profitPct}%`, backgroundColor: COLORS.success },
                    ]}
                  />
                </View>
              </View>
            </View>
          );
        })}
      </View>

      {/* Loan Type Breakdown */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.analytics.breakdownTitle}</Text>

        <View style={styles.subSection}>
          <Text style={styles.subTitle}>
            {t.analytics.weeklySection} ({stats.weeklyLoansIssuedCount})
          </Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.givenLabel}</Text>
            <Text style={styles.detailVal}>
              {formatCurrency(stats.weeklyGiven, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.returnedLabel}</Text>
            <Text style={styles.detailVal}>
              {formatCurrency(stats.weeklyReturned, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.profitLabel}</Text>
            <Text style={[styles.detailVal, { color: COLORS.success }]}>
              {formatCurrency(stats.weeklyProfit, settings.currencySymbol)}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.subSection}>
          <Text style={styles.subTitle}>
            {t.analytics.monthlySection} ({stats.monthlyLoansIssuedCount})
          </Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.givenLabel}</Text>
            <Text style={styles.detailVal}>
              {formatCurrency(stats.monthlyGiven, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.interestCollectedLabel}</Text>
            <Text style={[styles.detailVal, { color: COLORS.success }]}>
              {formatCurrency(stats.monthlyInterestReturned, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLbl}>{t.analytics.principalReturnedLabel}</Text>
            <Text style={styles.detailVal}>
              {formatCurrency(stats.monthlyPrincipalReturned, settings.currencySymbol)}
            </Text>
          </View>
        </View>
        <Text style={styles.noteText}>{t.analytics.profitNote}</Text>
      </View>

      <CalendarPickerModal
        visible={periodPickerVisible}
        mode={granularity === 'YEAR' ? 'year' : 'month'}
        selectedIsoDate={selectedWindow.startIso}
        onSelectMonthYear={handlePickPeriodMonth}
        onSelectYear={handlePickPeriodYear}
        onClose={() => setPeriodPickerVisible(false)}
      />
        </>
      )}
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
  granularityRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
    minWidth: '100%',
  },
  granBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  granBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  granText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  granTextActive: {
    color: COLORS.white,
  },
  navigatorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  navArrow: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: COLORS.primaryLight,
  },
  navLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  calendarCenterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countKpiCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderTopWidth: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  countKpiValue: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.success,
  },
  countKpiLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  kpiGrid: {
    gap: 10,
    marginBottom: 14,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 13,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 4,
  },
  kpiSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 3,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  trendRow: {
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 4,
  },
  trendRowSelected: {
    backgroundColor: COLORS.bg,
  },
  trendHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  trendLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  trendValues: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  barGroup: {
    gap: 3,
  },
  barTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.surfaceMuted,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  subSection: {
    marginBottom: 6,
  },
  subTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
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
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 10,
  },
  modeBox: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeVal: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 4,
  },
  noteText: {
    fontSize: 11.5,
    color: COLORS.textMuted,
    marginTop: 10,
  },
});
