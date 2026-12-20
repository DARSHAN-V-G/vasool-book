import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { formatCurrency } from '../utils/format';
import { DailyCategoryLoanSummary } from '../utils/loanMath';

interface Props {
  summary: DailyCategoryLoanSummary;
  showCut: boolean;
  cardBackgroundColor?: string;
}

export function CategorySummaryCards({
  summary,
  showCut,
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
            <Text style={styles.metricLbl}>{t.newLoanModal.summaryUpfront}</Text>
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
      {summary.rows.map((row) => (
        <View
          key={row.categoryId}
          style={[
            styles.catCard,
            { backgroundColor: cardBackgroundColor },
            row.loanCount > 0 && styles.catCardHighlight,
          ]}
        >
          <View style={styles.catHeader}>
            <View style={styles.catTitleWrap}>
              <Text style={styles.catName}>{row.categoryName}</Text>
              <View style={styles.modeTag}>
                <Text style={styles.modeTagText}>
                  {row.interestMode === 'UPFRONT_DEDUCT'
                    ? t.newLoanModal.summaryUpfront
                    : t.collections.summaryColInterest}
                </Text>
              </View>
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
      ))}

      <View style={styles.totalCard}>
        <View style={styles.catHeader}>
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
  catCard: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catCardHighlight: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  catHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  catTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  catName: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modeTag: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  modeTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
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
