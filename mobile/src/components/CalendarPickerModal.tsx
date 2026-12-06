import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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

interface CalendarPickerModalProps {
  visible: boolean;
  selectedIsoDate: string;
  title?: string;
  allowedWeekday?: WeekdayIndex;
  onSelectDate: (isoDate: string) => void;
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
  title,
  allowedWeekday,
  onSelectDate,
  onClose,
}) => {
  const { settings, t } = useApp();

  const validSelectedIso = useMemo(
    () => (isValidIsoDate(selectedIsoDate) ? selectedIsoDate : toIsoDate()),
    [selectedIsoDate]
  );

  const [displayYear, setDisplayYear] = useState<number>(() =>
    parseIsoDate(validSelectedIso).getFullYear()
  );
  const [displayMonth, setDisplayMonth] = useState<number>(() =>
    parseIsoDate(validSelectedIso).getMonth()
  );

  useEffect(() => {
    if (visible) {
      const target = parseIsoDate(validSelectedIso);
      setDisplayYear(target.getFullYear());
      setDisplayMonth(target.getMonth());
    }
  }, [visible, validSelectedIso]);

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
    onSelectDate(iso);
    onClose();
  };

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
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>{title || t.collectionModal.dateLabel}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          {allowedWeekday !== undefined && (
            <View style={styles.lockedBanner}>
              <Ionicons name="lock-closed" size={14} color={COLORS.primary} />
              <Text style={styles.lockedBannerText}>
                {tFormat(t.collectionModal.dayLockedHint, {
                  day: getWeekdayName(allowedWeekday, settings.language),
                })}
              </Text>
            </View>
          )}

          {(yesterdayAllowed || todayAllowed) && (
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

          <View style={styles.monthBar}>
            <TouchableOpacity
              style={styles.navBtn}
              onPress={goPrevMonth}
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.monthTitle}>{headerMonthLabel}</Text>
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
