import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { exportBackupPdfReport } from '../services/pdfBackupService';
import { COLORS } from '../theme/colors';
import { getPeriodWindow } from '../utils/analyticsMath';
import {
  addDaysIso,
  diffDaysIso,
  getWeekdayFromIso,
  isoToDmy,
  toIsoDate,
} from '../utils/format';
import { PdfReportGranularity } from '../utils/pdfReportBuilder';
import { CalendarPickerModal } from './CalendarPickerModal';
import { AppText as Text } from './ScaledText';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function PdfExportModal({ visible, onClose }: Props) {
  const { settings, authSession, t, updateAppSettings } = useApp();
  const insets = useSafeAreaInsets();

  const [granularity, setGranularity] = useState<PdfReportGranularity>('ALL');
  const [offset, setOffset] = useState(0);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const todayIso = toIsoDate();

  useEffect(() => {
    if (visible) {
      setGranularity('ALL');
      setOffset(0);
      setCalendarVisible(false);
      setExporting(false);
    }
  }, [visible]);

  const handleSelectGranularity = (next: PdfReportGranularity) => {
    setGranularity(next);
    setOffset(0);
    setCalendarVisible(false);
  };

  const selectedWindow = useMemo(
    () => getPeriodWindow(granularity, todayIso, offset, settings.language),
    [granularity, todayIso, offset, settings.language]
  );

  const handlePickMonth = (pickedYear: number, pickedMonthIdx: number) => {
    const [baseYStr, baseMStr] = todayIso.split('-');
    const baseYear = Number(baseYStr) || new Date().getFullYear();
    const baseMonth = (Number(baseMStr) || 1) - 1;
    setOffset((pickedYear - baseYear) * 12 + (pickedMonthIdx - baseMonth));
  };

  const handlePickWeekDate = (pickedIso: string) => {
    const anchorStart = addDaysIso(todayIso, -getWeekdayFromIso(todayIso));
    const pickedStart = addDaysIso(pickedIso, -getWeekdayFromIso(pickedIso));
    setOffset(Math.round(diffDaysIso(anchorStart, pickedStart) / 7));
  };

  const handlePickYear = (pickedYear: number) => {
    const baseYear = Number(todayIso.split('-')[0]) || new Date().getFullYear();
    setOffset(pickedYear - baseYear);
  };

  const periodRangeDisplay = useMemo(() => {
    if (granularity === 'ALL') return t.analytics.granularityAll;
    if (granularity === 'WEEK') return selectedWindow.label;
    return `${selectedWindow.label} (${isoToDmy(selectedWindow.startIso, '/')} – ${isoToDmy(selectedWindow.endIso, '/')})`;
  }, [granularity, selectedWindow, t.analytics.granularityAll]);

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      await exportBackupPdfReport(
        authSession?.email || settings.backupEmail,
        { granularity, window: selectedWindow },
        authSession?.name
      );
      if (granularity === 'ALL') {
        await updateAppSettings({
          lastAllTimePdfAt: new Date().toISOString(),
        });
      }
      onClose();
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const options: { key: PdfReportGranularity; label: string }[] = [
    { key: 'WEEK', label: t.analytics.granularityWeek },
    { key: 'MONTH', label: t.analytics.granularityMonth },
    { key: 'YEAR', label: t.analytics.granularityYear },
    { key: 'ALL', label: t.analytics.granularityAll },
  ];

  return (
    <>
      <Modal
        visible={visible && !calendarVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!exporting) onClose();
        }}
      >
        <View style={styles.backdrop}>
          <View
            style={[
              styles.card,
              { marginBottom: Math.max(12, insets.bottom) },
            ]}
          >
            <View style={styles.header}>
              <View style={styles.titleRow}>
                <Ionicons name="document-text-outline" size={20} color={COLORS.primary} />
                <Text style={styles.title}>{t.settings.pdfModalTitle}</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                disabled={exporting}
                hitSlop={8}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.subtitle}>{t.settings.pdfModalSubtitle}</Text>

            <View style={styles.pillRow}>
              {options.map((opt) => {
                const active = granularity === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.pillBtn, active && styles.pillBtnActive]}
                    onPress={() => handleSelectGranularity(opt.key)}
                    disabled={exporting}
                  >
                    <Text
                      style={[styles.pillText, active && styles.pillTextActive]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {granularity === 'ALL' ? (
              <View style={styles.infoBox}>
                <Ionicons name="albums-outline" size={16} color={COLORS.primary} />
                <Text style={styles.infoText}>{t.settings.pdfAllTimeNote}</Text>
              </View>
            ) : (
              <View style={styles.periodWrap}>
                <Text style={styles.periodLabel}>
                  {t.settings.pdfSelectPeriodLabel}
                </Text>
                <View style={styles.periodPickerRow}>
                  <TouchableOpacity
                    style={styles.navStepBtn}
                    onPress={() => setOffset((o) => o - 1)}
                    disabled={exporting}
                  >
                    <Ionicons name="chevron-back" size={18} color={COLORS.primary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.calendarTriggerBtn}
                    onPress={() => setCalendarVisible(true)}
                    disabled={exporting}
                  >
                    <Ionicons name="calendar-outline" size={16} color={COLORS.primary} />
                    <Text
                      style={styles.calendarTriggerText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                    >
                      {periodRangeDisplay}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.navStepBtn}
                    onPress={() => setOffset((o) => o + 1)}
                    disabled={exporting}
                  >
                    <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <TouchableOpacity
              style={[styles.exportBtn, exporting && styles.exportBtnDisabled]}
              onPress={handleDownloadPdf}
              disabled={exporting}
            >
              {exporting ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <Ionicons name="download-outline" size={18} color={COLORS.white} />
              )}
              <Text style={styles.exportBtnText}>
                {t.settings.pdfExportNowBtn}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <CalendarPickerModal
        visible={visible && calendarVisible}
        mode={
          granularity === 'WEEK'
            ? 'date'
            : granularity === 'YEAR'
              ? 'year'
              : 'month'
        }
        selectedIsoDate={selectedWindow.startIso}
        onSelectDate={handlePickWeekDate}
        onSelectMonthYear={handlePickMonth}
        onSelectYear={handlePickYear}
        onClose={() => setCalendarVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  closeText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primary,
  },
  subtitle: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginBottom: 12,
  },
  pillRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 3,
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  pillBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnActive: {
    backgroundColor: COLORS.primary,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  pillTextActive: {
    color: COLORS.white,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 16,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  periodWrap: {
    marginBottom: 16,
  },
  periodLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 6,
  },
  periodPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navStepBtn: {
    width: 38,
    height: 42,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarTriggerBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  calendarTriggerText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 13,
  },
  exportBtnDisabled: {
    opacity: 0.7,
  },
  exportBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
  },
});
