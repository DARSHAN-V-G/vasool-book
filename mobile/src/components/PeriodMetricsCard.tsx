import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { COLORS } from '../theme/colors';
import { formatCurrency, roundMoney } from '../utils/format';

interface Props {
  title: string;
  badgeText?: string;
  subtitle?: string;
  labels: {
    principal: string;
    profit: string;
    receivable: string;
    upfrontCut: string;
    collected: string;
  };
  values: {
    principal: number;
    profit: number;
    receivable: number;
    upfrontCut: number;
    collected: number;
  };
}

export function PeriodMetricsCard({
  title,
  badgeText,
  subtitle,
  labels,
  values,
}: Props) {
  const { settings, t } = useApp();
  const netBalance = roundMoney(values.collected - values.principal);
  const balanceLabel =
    netBalance > 0
      ? t.common.varavu
      : netBalance < 0
        ? t.common.patru
        : t.common.balanced;
  const balanceColor =
    netBalance > 0
      ? COLORS.success
      : netBalance < 0
        ? COLORS.danger
        : COLORS.textSecondary;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text
          style={styles.title}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
        >
          {title}
        </Text>
        {Boolean(badgeText) && (
          <View style={styles.badgePill}>
            <Ionicons name="calendar-outline" size={12} color={COLORS.primary} />
            <Text style={styles.badgeText}>{badgeText}</Text>
          </View>
        )}
      </View>

      <View style={styles.metricsRow}>
        <View style={styles.col}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {labels.principal}
          </Text>
          <Text
            style={styles.val}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(values.principal, settings.currencySymbol)}
          </Text>
        </View>

        <View style={styles.col}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {labels.profit}
          </Text>
          <Text
            style={[styles.val, { color: COLORS.success }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(values.profit, settings.currencySymbol)}
          </Text>
        </View>

        <View style={[styles.col, { alignItems: 'flex-end' }]}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {labels.receivable}
          </Text>
          <Text
            style={styles.val}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(values.receivable, settings.currencySymbol)}
          </Text>
        </View>
      </View>

      <View style={[styles.metricsRow, styles.secondRow]}>
        <View style={styles.col}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {labels.upfrontCut}
          </Text>
          <Text
            style={[styles.val, { color: COLORS.warning }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(values.upfrontCut, settings.currencySymbol)}
          </Text>
        </View>

        <View style={styles.col}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {labels.collected}
          </Text>
          <Text
            style={[styles.val, { color: COLORS.primary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(values.collected, settings.currencySymbol)}
          </Text>
        </View>

        <View style={[styles.col, { alignItems: 'flex-end' }]}>
          <Text
            style={styles.lbl}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {balanceLabel}
          </Text>
          <Text
            style={[styles.val, { color: balanceColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {formatCurrency(Math.abs(netBalance), settings.currencySymbol)}
          </Text>
        </View>
      </View>

      {Boolean(subtitle) && <Text style={styles.subtitle}>{subtitle}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.primary,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    flexShrink: 0,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  col: {
    flex: 1,
  },
  lbl: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  val: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
    marginTop: 8,
  },
});
