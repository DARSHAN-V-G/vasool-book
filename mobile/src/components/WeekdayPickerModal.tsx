import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { COLORS } from '../theme/colors';
import { WeekdayIndex } from '../types/domain';
import { getWeekdayName, WEEKDAY_INDICES } from '../utils/format';

type Props =
  | {
      visible: boolean;
      allowAll: true;
      selectedDay: WeekdayIndex | 'ALL';
      title?: string;
      todayIndex?: WeekdayIndex;
      onSelect: (day: WeekdayIndex | 'ALL') => void;
      onClose: () => void;
    }
  | {
      visible: boolean;
      allowAll?: false;
      selectedDay: WeekdayIndex;
      title?: string;
      todayIndex?: WeekdayIndex;
      onSelect: (day: WeekdayIndex) => void;
      onClose: () => void;
    };

export function WeekdayPickerModal({
  visible,
  allowAll,
  selectedDay,
  title,
  todayIndex,
  onSelect,
  onClose,
}: Props) {
  const { settings, t } = useApp();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}
          onPress={() => {}}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>
              {title || t.borrowers.selectDayTitle}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {allowAll && (
              <TouchableOpacity
                style={[styles.row, selectedDay === 'ALL' && styles.rowActive]}
                onPress={() => {
                  onSelect('ALL');
                  onClose();
                }}
              >
                <Text
                  style={[
                    styles.dayText,
                    selectedDay === 'ALL' && styles.dayTextActive,
                  ]}
                >
                  {t.common.all}
                </Text>
                {selectedDay === 'ALL' && (
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={COLORS.primary}
                  />
                )}
              </TouchableOpacity>
            )}

            {WEEKDAY_INDICES.map((dayIdx) => {
              const active = dayIdx === selectedDay;
              const isToday = todayIndex === dayIdx;
              return (
                <TouchableOpacity
                  key={dayIdx}
                  style={[styles.row, active && styles.rowActive]}
                  onPress={() => {
                    onSelect(dayIdx);
                    onClose();
                  }}
                >
                  <Text style={[styles.dayText, active && styles.dayTextActive]}>
                    {getWeekdayName(dayIdx, settings.language)}
                    {isToday ? ` (${t.common.today})` : ''}
                  </Text>
                  {active && (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color={COLORS.primary}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '78%',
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
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  closeBtn: {
    flexShrink: 0,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  dayText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  dayTextActive: {
    color: COLORS.primary,
    fontWeight: '700',
  },
});
