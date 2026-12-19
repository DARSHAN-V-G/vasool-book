import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from './ScaledText';
import { useApp } from '../context/AppContext';
import { upsertBorrower } from '../db/repository';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { COLORS } from '../theme/colors';
import { Borrower, WeekdayIndex } from '../types/domain';
import {
  formatCollectionSchedule,
  getWeekdayName,
  parsePhoneNumbers,
  serializePhoneNumbers,
  WEEKDAY_INDICES,
} from '../utils/format';

type ScheduleChoice = 'DEFAULT' | 'ALL_7' | 'NO_SUN' | 'CUSTOM';

interface Props {
  visible: boolean;
  editingBorrower?: Borrower | null;
  onClose: () => void;
  onSaved?: (borrower: Borrower) => void;
}

function classifyScheduleChoice(
  excludedDays: WeekdayIndex[] | null | undefined
): ScheduleChoice {
  if (excludedDays === null || excludedDays === undefined) return 'DEFAULT';
  if (excludedDays.length === 0) return 'ALL_7';
  if (excludedDays.length === 1 && excludedDays[0] === 0) return 'NO_SUN';
  return 'CUSTOM';
}

export function BorrowerFormModal({
  visible,
  editingBorrower,
  onClose,
  onSaved,
}: Props) {
  const { settings, t, refreshAll } = useApp();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();

  const [name, setName] = useState('');
  const [secondName, setSecondName] = useState('');
  const [phoneNumbers, setPhoneNumbers] = useState<string[]>(['']);
  const [area, setArea] = useState('');
  const [scheduleChoice, setScheduleChoice] = useState<ScheduleChoice>('DEFAULT');
  const [customExcludedDays, setCustomExcludedDays] = useState<WeekdayIndex[]>([0]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      if (editingBorrower) {
        setName(editingBorrower.name);
        setSecondName(editingBorrower.secondName || '');
        const parsedPhones = parsePhoneNumbers(editingBorrower.phone);
        setPhoneNumbers(parsedPhones.length > 0 ? parsedPhones : ['']);
        setArea(editingBorrower.area || '');
        setScheduleChoice(classifyScheduleChoice(editingBorrower.excludedDays));
        setCustomExcludedDays(
          editingBorrower.excludedDays && editingBorrower.excludedDays.length > 0
            ? editingBorrower.excludedDays
            : [0]
        );
        setNotes(editingBorrower.notes);
      } else {
        setName('');
        setSecondName('');
        setPhoneNumbers(['']);
        setArea('');
        setScheduleChoice('DEFAULT');
        setCustomExcludedDays(
          settings.defaultExcludedDays.length > 0
            ? settings.defaultExcludedDays
            : [0]
        );
        setNotes('');
      }
    }
  }, [visible, editingBorrower, settings.defaultExcludedDays]);

  const toggleCustomDay = (day: WeekdayIndex) => {
    setCustomExcludedDays((prev) => {
      if (prev.includes(day)) {
        return prev.filter((d) => d !== day);
      }
      if (prev.length >= 6) {
        return prev; // At least 1 collection day must remain active
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const resolveExcludedDaysPayload = (): WeekdayIndex[] | null => {
    if (scheduleChoice === 'DEFAULT') return null;
    if (scheduleChoice === 'ALL_7') return [];
    if (scheduleChoice === 'NO_SUN') return [0];
    return customExcludedDays;
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert(t.common.error, t.borrowers.nameRequired);
      return;
    }
    try {
      setSaving(true);
      const saved = await upsertBorrower({
        id: editingBorrower?.id,
        name,
        secondName,
        phone: serializePhoneNumbers(phoneNumbers),
        area,
        excludedDays: resolveExcludedDaysPayload(),
        notes,
      });
      await refreshAll();
      onClose();
      onSaved?.(saved);
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const defaultDesc = formatCollectionSchedule(
    settings.defaultExcludedDays,
    settings.defaultExcludedDays,
    settings.language
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          keyboardHeight > 0 && { paddingBottom: keyboardHeight },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.sheet,
            { paddingBottom: keyboardHeight > 0 ? 16 : Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>
              {editingBorrower ? t.borrowers.editTitle : t.borrowers.addTitle}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>{t.borrowers.nameLabel}</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder={t.borrowers.namePlaceholder}
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.label}>{t.borrowers.secondNameLabel}</Text>
            <TextInput
              style={styles.input}
              value={secondName}
              onChangeText={setSecondName}
              placeholder={t.borrowers.secondNamePlaceholder}
              placeholderTextColor={COLORS.textMuted}
            />

            <View style={styles.phoneHeaderRow}>
              <Text style={styles.label}>{t.borrowers.phoneLabel}</Text>
              <TouchableOpacity
                style={styles.addPhoneBtn}
                onPress={() => setPhoneNumbers((prev) => [...prev, ''])}
              >
                <Text style={styles.addPhoneBtnText}>{t.borrowers.addPhoneBtn}</Text>
              </TouchableOpacity>
            </View>
            {phoneNumbers.map((num, idx) => (
              <View key={idx} style={styles.phoneInputRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  value={num}
                  onChangeText={(val) =>
                    setPhoneNumbers((prev) =>
                      prev.map((item, i) => (i === idx ? val : item))
                    )
                  }
                  keyboardType="phone-pad"
                  placeholder={t.borrowers.phonePlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />
                {(phoneNumbers.length > 1 || num.trim().length > 0) && (
                  <TouchableOpacity
                    style={styles.removePhoneBtn}
                    onPress={() =>
                      setPhoneNumbers((prev) =>
                        prev.length > 1
                          ? prev.filter((_, i) => i !== idx)
                          : ['']
                      )
                    }
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={COLORS.danger}
                    />
                  </TouchableOpacity>
                )}
              </View>
            ))}
            <View style={{ height: 10 }} />

            <Text style={styles.label}>{t.borrowers.addressLabel}</Text>
            <TextInput
              style={[styles.input, { minHeight: 54, textAlignVertical: 'top' }]}
              multiline
              value={area}
              onChangeText={setArea}
              placeholder={t.borrowers.addressPlaceholder}
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.label}>{t.borrowers.scheduleLabel}</Text>
            <View style={styles.scheduleOptions}>
              {(
                [
                  {
                    key: 'DEFAULT',
                    label: t.borrowers.scheduleFollowDefault.replace('{desc}', defaultDesc),
                  },
                  { key: 'ALL_7', label: t.borrowers.scheduleAllDays },
                  { key: 'NO_SUN', label: t.borrowers.scheduleExcludeSun },
                  { key: 'CUSTOM', label: t.borrowers.scheduleCustomOff },
                ] as { key: ScheduleChoice; label: string }[]
              ).map((opt) => {
                const active = scheduleChoice === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.scheduleChip, active && styles.scheduleChipActive]}
                    onPress={() => setScheduleChoice(opt.key)}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={16}
                      color={active ? COLORS.primary : COLORS.textMuted}
                    />
                    <Text
                      style={[
                        styles.scheduleChipText,
                        active && styles.scheduleChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {scheduleChoice === 'CUSTOM' && (
              <View style={styles.customDaysBox}>
                <Text style={styles.customDaysHint}>
                  {t.borrowers.selectScheduleHint}
                </Text>
                <View style={styles.weekdayGrid}>
                  {WEEKDAY_INDICES.map((dow) => {
                    const skipped = customExcludedDays.includes(dow);
                    return (
                      <TouchableOpacity
                        key={dow}
                        style={[
                          styles.weekdayChip,
                          skipped && styles.weekdayChipSkipped,
                        ]}
                        onPress={() => toggleCustomDay(dow)}
                      >
                        <Text
                          style={[
                            styles.weekdayChipText,
                            skipped && styles.weekdayChipTextSkipped,
                          ]}
                        >
                          {getWeekdayName(dow, settings.language, true)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <Text style={styles.label}>{t.borrowers.notesLabel}</Text>
            <TextInput
              style={[styles.input, { minHeight: 68, textAlignVertical: 'top' }]}
              multiline
              value={notes}
              onChangeText={setNotes}
              placeholder={t.borrowers.notesPlaceholder}
              placeholderTextColor={COLORS.textMuted}
            />

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={saving}
            >
              <Text style={styles.saveBtnText}>{t.common.save}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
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
    padding: 20,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
    flexShrink: 0,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 12,
  },
  phoneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  addPhoneBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: COLORS.primaryLight,
  },
  addPhoneBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  removePhoneBtn: {
    padding: 9,
    borderRadius: 10,
    backgroundColor: COLORS.dangerLight,
  },
  scheduleOptions: {
    gap: 6,
    marginBottom: 12,
  },
  scheduleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  scheduleChipActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  scheduleChipText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  scheduleChipTextActive: {
    fontWeight: '700',
    color: COLORS.primary,
  },
  customDaysBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  customDaysHint: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  weekdayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weekdayChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  weekdayChipSkipped: {
    backgroundColor: COLORS.warningLight,
    borderColor: COLORS.warning,
  },
  weekdayChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  weekdayChipTextSkipped: {
    color: COLORS.warning,
    fontWeight: '700',
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 18,
  },
  saveBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
});
