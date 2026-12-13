import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { WeekdayIndex } from '../types/domain';
import {
  addDaysIso,
  getWeekdayFromIso,
  getWeekdayName,
  isValidIsoDate,
  parseIsoDate,
  toIsoDate,
  WEEKDAY_INDICES,
} from '../utils/format';

export type CalendarPickerMode = 'date' | 'month' | 'year';
type PickerStep = 'DAY' | 'YEAR' | 'MONTH';

interface CalendarPickerModalProps {
  visible: boolean;
  selectedIsoDate: string;
  mode?: CalendarPickerMode;
  title?: string;
  allowedWeekday?: WeekdayIndex;
  onSelectDate?: (isoDate: string) => void;
  onSelectMonthYear?: (year: number, monthIndex: number) => void;
  onSelectYear?: (year: number) => void;
  onClose: () => void;
}

interface CalendarCell {
  isoDate: string;
  dayNumber: number;
  dayOfWeek: WeekdayIndex;
  inCurrentMonth: boolean;
}

export const CalendarPickerModal: React.FC<CalendarPickerModalProps> = ({
  visible,
  selectedIsoDate,
  mode = 'date',
  title,
  allowedWeekday,
  onSelectDate,
  onSelectMonthYear,
  onSelectYear,
  onClose,
}) => {
  const { settings, t } = useApp();
  const insets = useSafeAreaInsets();

  const validSelectedIso = useMemo(
    () => (isValidIsoDate(selectedIsoDate) ? selectedIsoDate : toIsoDate()),
    [selectedIsoDate]
  );

  const selectedTargetYear = parseIsoDate(validSelectedIso).getFullYear();
  const selectedTargetMonth = parseIsoDate(validSelectedIso).getMonth();

  const [displayYear, setDisplayYear] = useState<number>(() => selectedTargetYear);
  const [displayMonth, setDisplayMonth] = useState<number>(() => selectedTargetMonth);
  const [step, setStep] = useState<PickerStep>(() =>
    mode === 'date' ? 'DAY' : 'YEAR'
  );
  const [yearPageStart, setYearPageStart] = useState<number>(() =>
    Math.floor(selectedTargetYear / 12) * 12
  );

  useEffect(() => {
    if (visible) {
      const target = parseIsoDate(validSelectedIso);
      const yr = target.getFullYear();
      setDisplayYear(yr);
      setDisplayMonth(target.getMonth());
      setYearPageStart(Math.floor(yr / 12) * 12);
      setStep(mode === 'date' ? 'DAY' : 'YEAR');
    }
  }, [visible, validSelectedIso, mode]);

  const todayIso = useMemo(() => toIsoDate(), [visible]);
  const yesterdayIso = useMemo(() => addDaysIso(todayIso, -1), [todayIso]);

  const weeks = useMemo(() => {
    const firstOfMonth = new Date(displayYear, displayMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(displayYear, displayMonth, 1 - startOffset);

    const rows: CalendarCell[][] = [];
    for (let w = 0; w < 6; w += 1) {
      const row: CalendarCell[] = [];
      for (let d = 0; d < 7; d += 1) {
        const cellDate = new Date(
          gridStart.getFullYear(),
          gridStart.getMonth(),
          gridStart.getDate() + w * 7 + d
        );
        row.push({
          isoDate: toIsoDate(cellDate),
          dayNumber: cellDate.getDate(),
          dayOfWeek: cellDate.getDay() as WeekdayIndex,
          inCurrentMonth:
            cellDate.getMonth() === displayMonth &&
            cellDate.getFullYear() === displayYear,
        });
      }
      rows.push(row);
    }
    return rows;
  }, [displayYear, displayMonth]);

  if (!visible) return null;

  const mm = String(displayMonth + 1).padStart(2, '0');
  const yy = String(displayYear).slice(-2);
  const headerMonthLabel = `${mm}/${yy}`;

  const goPrevMonth = () => {
    if (displayMonth === 0) {
      setDisplayYear((y) => y - 1);
      setDisplayMonth(11);
    } else {
      setDisplayMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (displayMonth === 11) {
      setDisplayYear((y) => y + 1);
      setDisplayMonth(0);
    } else {
      setDisplayMonth((m) => m + 1);
    }
  };

  const handlePick = (iso: string) => {
    onSelectDate?.(iso);
    onClose();
  };

  const handleOpenYearStep = () => {
    setYearPageStart(Math.floor(displayYear / 12) * 12);
    setStep('YEAR');
  };

  const handlePickYear = (year: number) => {
    setDisplayYear(year);
    if (mode === 'year') {
      onSelectYear?.(year);
      onClose();
      return;
    }
    setStep('MONTH');
  };

  const handlePickMonth = (monthIdx: number) => {
    setDisplayMonth(monthIdx);
    if (mode === 'month') {
      onSelectMonthYear?.(displayYear, monthIdx);
      onClose();
      return;
    }
    setStep('DAY');
  };

  const yearsGrid = Array.from({ length: 12 }, (_, idx) => yearPageStart + idx);
  const yearRangeLabel = `${String(yearPageStart).slice(-2)}–${String(yearPageStart + 11).slice(-2)}`;
  const displayYearTwoDigit = String(displayYear).slice(-2);

  const yesterdayAllowed =
    allowedWeekday === undefined || getWeekdayFromIso(yesterdayIso) === allowedWeekday;
  const todayAllowed =
    allowedWeekday === undefined || getWeekdayFromIso(todayIso) === allowedWeekday;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <TouchableOpacity
          style={styles.backdropTouch}
          activeOpacity={1}
          onPress={onClose}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>
              {step === 'YEAR'
                ? t.collectionModal.selectYearHint
                : step === 'MONTH'
                  ? t.collectionModal.selectMonthHint
                  : title || t.collectionModal.dateLabel}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          {step === 'DAY' && (yesterdayAllowed || todayAllowed) && (
            <View style={styles.quickRow}>
              <TouchableOpacity
                disabled={!yesterdayAllowed}
                style={[
                  styles.quickBtn,
                  validSelectedIso === yesterdayIso && styles.quickBtnActive,
                  !yesterdayAllowed && styles.quickBtnDisabled,
                ]}
                onPress={() => handlePick(yesterdayIso)}
              >
                <Text
                  style={[
                    styles.quickBtnText,
                    validSelectedIso === yesterdayIso && styles.quickBtnTextActive,
                    !yesterdayAllowed && styles.dayTextDisabled,
                  ]}
                >
                  {t.collectionModal.yesterdayBtn}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={!todayAllowed}
                style={[
                  styles.quickBtn,
                  validSelectedIso === todayIso && styles.quickBtnActive,
                  !todayAllowed && styles.quickBtnDisabled,
                ]}
                onPress={() => handlePick(todayIso)}
              >
                <Text
                  style={[
                    styles.quickBtnText,
                    validSelectedIso === todayIso && styles.quickBtnTextActive,
                    !todayAllowed && styles.dayTextDisabled,
                  ]}
                >
                  {t.collectionModal.todayBtn}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {step === 'YEAR' ? (
            <>
              <View style={styles.monthBar}>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setYearPageStart((y) => y - 12)}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.monthTitle}>{yearRangeLabel}</Text>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setYearPageStart((y) => y + 12)}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-forward" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
              </View>

              <View style={styles.pickerGrid}>
                {yearsGrid.map((yr) => {
                  const isCurrent = yr === displayYear;
                  return (
                    <TouchableOpacity
                      key={yr}
                      style={[
                        styles.pickerTile,
                        isCurrent && styles.pickerTileSelected,
                      ]}
                      onPress={() => handlePickYear(yr)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.pickerTileText,
                          isCurrent && styles.pickerTileTextSelected,
                        ]}
                      >
                        {String(yr).slice(-2)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : step === 'MONTH' ? (
            <>
              <View style={styles.monthBar}>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setDisplayYear((y) => y - 1)}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.monthHeaderPill}
                  onPress={handleOpenYearStep}
                  activeOpacity={0.75}
                >
                  <Text style={styles.monthTitle}>{displayYearTwoDigit}</Text>
                  <Ionicons name="chevron-down" size={16} color={COLORS.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setDisplayYear((y) => y + 1)}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-forward" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
              </View>

              <View style={styles.pickerGrid}>
                {Array.from({ length: 12 }, (_, mIdx) => {
                  const isSelectedMonth =
                    displayYear === selectedTargetYear &&
                    mIdx === selectedTargetMonth;
                  return (
                    <TouchableOpacity
                      key={mIdx}
                      style={[
                        styles.pickerTile,
                        isSelectedMonth && styles.pickerTileSelected,
                      ]}
                      onPress={() => handlePickMonth(mIdx)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.pickerTileText,
                          isSelectedMonth && styles.pickerTileTextSelected,
                        ]}
                      >
                        {String(mIdx + 1).padStart(2, '0')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : (
            <>
              <View style={styles.monthBar}>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={goPrevMonth}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.monthHeaderPill}
                  onPress={handleOpenYearStep}
                  activeOpacity={0.75}
                >
                  <Text style={styles.monthTitle}>{headerMonthLabel}</Text>
                  <Ionicons name="chevron-down" size={16} color={COLORS.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={goNextMonth}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-forward" size={20} color={COLORS.textPrimary} />
                </TouchableOpacity>
              </View>

              <View style={styles.weekdayRow}>
                {WEEKDAY_INDICES.map((dayIdx) => {
                  const isAllowedCol = allowedWeekday === dayIdx;
                  return (
                    <View key={dayIdx} style={styles.weekdayCell}>
                      <Text
                        style={[
                          styles.weekdayLabel,
                          isAllowedCol && styles.weekdayLabelAllowed,
                        ]}
                        numberOfLines={1}
                      >
                        {getWeekdayName(dayIdx, settings.language, true)}
                      </Text>
                    </View>
                  );
                })}
              </View>

              <View style={styles.grid}>
                {weeks.map((week, rowIdx) => (
                  <View key={rowIdx} style={styles.weekRow}>
                    {week.map((cell) => {
                      const isAllowed =
                        allowedWeekday === undefined || cell.dayOfWeek === allowedWeekday;
                      const isSelected = cell.isoDate === validSelectedIso && isAllowed;
                      const isToday = cell.isoDate === todayIso;
                      return (
                        <TouchableOpacity
                          key={cell.isoDate}
                          disabled={!isAllowed}
                          style={[
                            styles.dayCell,
                            isToday && !isSelected && styles.dayCellToday,
                            isSelected && styles.dayCellSelected,
                            !isAllowed && styles.dayCellDisabled,
                          ]}
                          onPress={() => handlePick(cell.isoDate)}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={[
                              styles.dayText,
                              !cell.inCurrentMonth && styles.dayTextMuted,
                              isToday && !isSelected && styles.dayTextToday,
                              isSelected && styles.dayTextSelected,
                              !isAllowed && styles.dayTextDisabled,
                            ]}
                          >
                            {cell.dayNumber}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  backdropTouch: {
    flex: 1,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingBottom: 24,
    paddingTop: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textSecondary,
    flexShrink: 0,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  quickBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
  },
  quickBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  quickBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  quickBtnTextActive: {
    color: COLORS.primary,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  monthHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 8,
  },
  pickerTile: {
    width: '23%',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerTileSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  pickerTileText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  pickerTileTextSelected: {
    color: COLORS.white,
    fontWeight: '800',
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekdayLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  grid: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 4,
  },
  dayCell: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCellToday: {
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentLight,
  },
  dayCellSelected: {
    backgroundColor: COLORS.primary,
  },
  dayText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  dayTextMuted: {
    color: COLORS.textMuted,
    fontWeight: '500',
  },
  dayTextToday: {
    color: COLORS.accent,
    fontWeight: '800',
  },
  dayTextSelected: {
    color: COLORS.white,
    fontWeight: '800',
  },
  dayCellDisabled: {
    opacity: 0.25,
  },
  dayTextDisabled: {
    color: COLORS.textMuted,
  },
  quickBtnDisabled: {
    opacity: 0.35,
  },
  weekdayLabelAllowed: {
    color: COLORS.primary,
    fontWeight: '800',
  },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginBottom: 12,
  },
  lockedBannerText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
});
