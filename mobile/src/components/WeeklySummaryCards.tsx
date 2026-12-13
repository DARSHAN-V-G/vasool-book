import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { WeekdayIndex } from '../types/domain';
import { formatCurrency, getWeekdayName } from '../utils/format';
import { WeekdayLoanSummary } from '../utils/loanMath';

interface Props {
  summary: WeekdayLoanSummary;
  showCut: boolean;
  todayDow: WeekdayIndex;
  selectedDay?: WeekdayIndex | 'ALL';
  cardBackgroundColor?: string;
}

export function WeeklySummaryCards({
  summary,
  showCut,
  todayDow,
  selectedDay,
  cardBackgroundColor = COLORS.bg,
}: Props) {
  const { settings, t } = useApp();

  const renderMetrics = (
    requested: number,
    interest: number,
    receivable: number,
    paid: number,
    remaining: number,
    upfrontCut: number,
    disbursed: number
  ) => (
    <View style={styles.metricsContainer}>
      <View style={styles.metricsRow}>
        <View style={styles.metricCol}>
          <Text
            style={styles.metricLbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t.collections.summaryColPrincipal}
          </Text>
          <Text
            style={styles.metricVal}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(requested, settings.currencySymbol)}
          </Text>
        </View>

        <View style={styles.metricCol}>
          <Text
            style={styles.metricLbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t.collections.summaryColInterest}
          </Text>
          <Text
            style={[styles.metricVal, { color: COLORS.success }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(interest, settings.currencySymbol)}
          </Text>
        </View>

        <View style={[styles.metricCol, { alignItems: 'flex-end' }]}>
          <Text
            style={styles.metricLbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t.collections.summaryColReceivable}
          </Text>
          <Text
            style={styles.metricVal}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(receivable, settings.currencySymbol)}
          </Text>
        </View>
      </View>

      <View style={[styles.metricsRow, styles.secondRow]}>
        <View style={styles.metricCol}>
          <Text
            style={styles.metricLbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t.collections.summaryColReceived}
          </Text>
          <Text
            style={[styles.metricVal, { color: COLORS.success }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(paid, settings.currencySymbol)}
          </Text>
        </View>

        <View style={[styles.metricCol, { alignItems: 'flex-end' }]}>
          <Text
            style={styles.metricLbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t.collections.summaryColYetToReceive}
          </Text>
          <Text
            style={[styles.metricVal, { color: COLORS.primary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(remaining, settings.currencySymbol)}
          </Text>
        </View>
      </View>

      {showCut && (
        <View style={[styles.metricsRow, styles.secondRow]}>
          <View style={styles.metricCol}>
            <Text style={styles.metricLbl}>{t.loanDetail.upfrontCut}</Text>
            <Text
              style={[styles.metricVal, { color: COLORS.warning }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(upfrontCut, settings.currencySymbol)}
            </Text>
          </View>
          <View style={[styles.metricCol, { alignItems: 'flex-end' }]}>
            <Text style={styles.metricLbl}>{t.collections.summaryColGivenOut}</Text>
            <Text
              style={[styles.metricVal, { color: COLORS.accent }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {formatCurrency(disbursed, settings.currencySymbol)}
            </Text>
          </View>
        </View>
      )}
    </View>
  );

  return (
    <>
      {summary.rows.map((row) => {
        const isToday = row.day === todayDow;
        const isSelected = selectedDay === row.day;
        return (
          <View
            key={row.day}
            style={[
              styles.dayCard,
              { backgroundColor: cardBackgroundColor },
              (isToday || isSelected) && styles.dayCardHighlight,
            ]}
          >
            <View style={styles.dayHeader}>
              <View style={styles.dayTitleWrap}>
                <Text style={styles.dayName}>
                  {getWeekdayName(row.day, settings.language)}
                </Text>
                {isToday && (
                  <View style={styles.todayBadge}>
                    <Text style={styles.todayText}>{t.common.today}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.loanCount}>
                {tFormat(t.collections.summaryLoansCount, { count: row.loanCount })}
              </Text>
            </View>

            {renderMetrics(
              row.requestedTotal,
              row.interestTotal,
              row.receivableTotal,
              row.paidTotal,
              row.remainingTotal,
              row.upfrontCutTotal,
              row.disbursedTotal
            )}
          </View>
        );
      })}

      <View style={styles.totalCard}>
        <View style={styles.dayHeader}>
          <Text style={styles.totalTitle}>{t.collections.summaryTotalRow}</Text>
          <Text style={styles.loanCount}>
            {tFormat(t.collections.summaryLoansCount, { count: summary.totalLoans })}
          </Text>
        </View>

        {renderMetrics(
          summary.totalRequested,
          summary.totalInterest,
          summary.totalReceivable,
          summary.totalPaid,
          summary.totalRemaining,
          summary.totalUpfrontCut,
          summary.totalDisbursed
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  dayCard: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dayCardHighlight: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  dayTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayName: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  todayBadge: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  todayText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.white,
  },
  loanCount: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  metricsContainer: {
    gap: 8,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondRow: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  metricCol: {
    flex: 1,
  },
  metricLbl: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '600',
  },
  metricVal: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  totalCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    marginTop: 4,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  totalTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
});
