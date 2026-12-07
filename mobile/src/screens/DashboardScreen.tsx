import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text } from '../components/ScaledText';
import { BorrowerFormModal } from '../components/BorrowerFormModal';
import { NewLoanModal } from '../components/NewLoanModal';
import { useApp } from '../context/AppContext';
import { COLORS } from '../theme/colors';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  formatDisplayDate,
  getWeekdayName,
} from '../utils/format';
import { WeekdayIndex } from '../types/domain';

export function DashboardScreen() {
  const { settings, t, metrics, borrowers, transactions } = useApp();
  const navigation = useNavigation<any>();
  const [showNewLoan, setShowNewLoan] = useState(false);
  const [showAddBorrower, setShowAddBorrower] = useState(false);
  const [showCut, setShowCut] = useState(false);

  const todayDow = new Date().getDay() as WeekdayIndex;
  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers]
  );

  const recentTxs = useMemo(() => transactions.slice(0, 8), [transactions]);

  const txTypeLabel = (type: string) => {
    if (type === 'PAYMENT') return t.loanDetail.txPayment;
    if (type === 'INTEREST_PAYMENT') return t.loanDetail.txInterestPayment;
    if (type === 'PRINCIPAL_RETURN') return t.loanDetail.txPrincipalReturn;
    if (type === 'MISSED') return t.loanDetail.txMissed;
    return t.loanDetail.txSettledRenewal;
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.heroGreeting}>
          {getWeekdayName(todayDow, settings.language)}
        </Text>
        <View style={styles.heroRow}>
          <View style={styles.heroCol}>
            <Text style={styles.heroSubLabel}>{t.dashboard.collectedToday}</Text>
            <Text style={styles.heroBig} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {formatCurrency(metrics.collectedToday, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.heroColRight}>
            <Text style={styles.heroSubLabel}>{t.dashboard.expectedToday}</Text>
            <Text style={styles.heroSecondary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {formatCurrency(metrics.expectedTodayRoute, settings.currencySymbol)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsGrid}>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: COLORS.primary }]}
          onPress={() => navigation.navigate('CollectionsTab')}
        >
          <Ionicons name="checkmark-done-circle" size={19} color={COLORS.white} />
          <Text style={styles.actionBtnText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
            {t.dashboard.openTodayCollection}
          </Text>
        </TouchableOpacity>

        <View style={styles.gridRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: COLORS.primary }]}
            onPress={() => {
              if (borrowers.length === 0) {
                setShowAddBorrower(true);
              } else {
                setShowNewLoan(true);
              }
            }}
          >
            <Ionicons name="add-circle" size={19} color={COLORS.white} />
            <Text style={styles.actionBtnText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t.dashboard.addNewLoan}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.actionBtn,
              {
                backgroundColor: COLORS.surface,
                borderWidth: 1,
                borderColor: COLORS.border,
              },
            ]}
            onPress={() => setShowAddBorrower(true)}
          >
            <Ionicons name="person-add" size={19} color={COLORS.textPrimary} />
            <Text
              style={[styles.actionBtnText, { color: COLORS.textPrimary }]}
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {t.dashboard.addBorrower}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { marginBottom: 0, marginTop: 0 }]}>
          {t.dashboard.activePortfolio}
        </Text>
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
      </View>
      <View style={styles.kpiGrid}>
        <View style={styles.gridRow}>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.dashboard.totalOutstanding}</Text>
            <Text
              style={[styles.kpiValue, { color: COLORS.primary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {formatCurrency(metrics.totalOutstandingActive, settings.currencySymbol)}
            </Text>
          </View>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.dashboard.totalRequestedActive}</Text>
            <Text
              style={[styles.kpiValue, { color: COLORS.primary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {formatCurrency(metrics.totalRequestedActive, settings.currencySymbol)}
            </Text>
          </View>
        </View>

        {showCut && (
          <View style={styles.gridRow}>
            <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
              <Text style={styles.kpiLabel}>{t.dashboard.totalUpfrontCutActive}</Text>
              <Text
                style={[styles.kpiValue, { color: COLORS.primary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {formatCurrency(metrics.totalUpfrontCutActive, settings.currencySymbol)}
              </Text>
            </View>
            <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
              <Text style={styles.kpiLabel}>{t.dashboard.totalGivenActive}</Text>
              <Text
                style={[styles.kpiValue, { color: COLORS.primary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {formatCurrency(metrics.totalDisbursedActive, settings.currencySymbol)}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.gridRow}>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.dashboard.totalCollectedActive}</Text>
            <Text
              style={[styles.kpiValue, { color: COLORS.primary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {formatCurrency(metrics.totalCollectedActive, settings.currencySymbol)}
            </Text>
          </View>
          <View style={[styles.kpiCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.kpiLabel}>{t.dashboard.projectedProfit}</Text>
            <Text
              style={[styles.kpiValue, { color: COLORS.primary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {formatCurrency(metrics.projectedProfitActive, settings.currencySymbol)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.countStrip}>
        <View style={styles.countItem}>
          <Text style={styles.countNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {metrics.activeLoanCount}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.activeLoansCount}</Text>
        </View>
        <View style={styles.countDivider} />
        <View style={styles.countItem}>
          <Text style={styles.countNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {metrics.borrowerCount}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.borrowersCount}</Text>
        </View>
        <View style={styles.countDivider} />
        <View style={styles.countItem}>
          <Text style={styles.countNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {formatCurrency(metrics.allTimeCollected, settings.currencySymbol)}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.allTimeRecovered}</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>{t.dashboard.recentActivity}</Text>
      {recentTxs.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>{t.dashboard.noRecentActivity}</Text>
        </View>
      ) : (
        recentTxs.map((tx) => {
          const b = borrowerMap.get(tx.borrowerId);
          return (
            <TouchableOpacity
              key={tx.id}
              style={styles.txRow}
              onPress={() =>
                navigation.navigate('LoanDetail', { loanId: tx.loanId })
              }
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.txName}>
                  {b ? formatBorrowerDisplayName(b) : '—'}
                </Text>
                <Text style={styles.txMeta}>
                  {txTypeLabel(tx.type)}
                  {' · '}
                  {formatDisplayDate(tx.txDate, settings.language)}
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
                  ? t.status.MISSED
                  : formatCurrency(tx.amount, settings.currencySymbol)}
              </Text>
            </TouchableOpacity>
          );
        })
      )}

      <NewLoanModal visible={showNewLoan} onClose={() => setShowNewLoan(false)} />
      <BorrowerFormModal
        visible={showAddBorrower}
        onClose={() => setShowAddBorrower(false)}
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
    padding: 16,
    paddingBottom: 32,
  },
  heroCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.brand,
  },
  heroGreeting: {
    color: '#E0F4FE',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 10,
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  heroCol: {
    flex: 1,
  },
  heroColRight: {
    alignItems: 'flex-end',
    flexShrink: 1,
    paddingLeft: 8,
  },
  heroSubLabel: {
    color: '#BAE6FD',
    fontSize: 12,
  },
  heroBig: {
    color: COLORS.white,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 2,
  },
  heroSecondary: {
    color: COLORS.white,
    fontSize: 19,
    fontWeight: '700',
    marginTop: 2,
  },
  actionsGrid: {
    gap: 10,
    marginBottom: 20,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 50,
  },
  actionBtnText: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
    marginTop: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 10,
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
  kpiGrid: {
    gap: 10,
    marginBottom: 16,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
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
  countStrip: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
    alignItems: 'center',
  },
  countItem: {
    flex: 1,
    alignItems: 'center',
  },
  countNum: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  countLbl: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  countDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  backupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  backupBannerText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  txName: {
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
    fontWeight: '700',
    color: COLORS.success,
    marginLeft: 10,
  },
});
