import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  SectionList,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { BorrowerFormModal } from '../components/BorrowerFormModal';
import { WeekdayPickerModal } from '../components/WeekdayPickerModal';
import { useApp } from '../context/AppContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Borrower, WeekdayIndex } from '../types/domain';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  getWeekdayName,
  parsePhoneNumbers,
  WEEKDAY_INDICES,
} from '../utils/format';
import { getLoanOutstandingAmount } from '../utils/loanMath';

interface DaySection {
  day: WeekdayIndex;
  title: string;
  totalPending: number;
  data: Borrower[];
}

export function BorrowersScreen() {
  const { settings, t, borrowers, loans } = useApp();
  const navigation = useNavigation<any>();
  const todayDow = new Date().getDay() as WeekdayIndex;
  const [search, setSearch] = useState('');
  const [selectedDay, setSelectedDay] = useState<WeekdayIndex | 'ALL'>('ALL');
  const [dayPickerVisible, setDayPickerVisible] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingBorrower, setEditingBorrower] = useState<Borrower | null>(null);
  const [copiedPhoneKey, setCopiedPhoneKey] = useState<string | null>(null);

  const handleCopyPhone = async (borrowerId: string, phoneNumber: string) => {
    await Clipboard.setStringAsync(phoneNumber);
    const key = `${borrowerId}:${phoneNumber}`;
    setCopiedPhoneKey(key);
    setTimeout(() => {
      setCopiedPhoneKey((prev) => (prev === key ? null : prev));
    }, 1500);
    Alert.alert(
      t.common.copied,
      tFormat(t.borrowers.copiedToast, { phone: phoneNumber })
    );
  };

  const summaryByBorrower = useMemo(() => {
    const map = new Map<string, { activeCount: number; pending: number }>();
    for (const loan of loans) {
      if (loan.status !== 'ACTIVE') continue;
      const cur = map.get(loan.borrowerId) || { activeCount: 0, pending: 0 };
      cur.activeCount += 1;
      cur.pending += getLoanOutstandingAmount(loan);
      map.set(loan.borrowerId, cur);
    }
    return map;
  }, [loans]);

  const sections: DaySection[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = borrowers.filter((b) => {
      if (selectedDay !== 'ALL' && b.collectionDay !== selectedDay) return false;
      if (!q) return true;
      return `${b.name} ${b.secondName} ${b.phone} ${b.notes}`
        .toLowerCase()
        .includes(q);
    });

    const targetDays = selectedDay === 'ALL' ? WEEKDAY_INDICES : [selectedDay];
    return targetDays
      .map((dayIdx) => {
        const dayBorrowers = filtered.filter((b) => b.collectionDay === dayIdx);
        const totalPending = dayBorrowers.reduce(
          (sum, b) => sum + (summaryByBorrower.get(b.id)?.pending || 0),
          0
        );
        return {
          day: dayIdx,
          title: getWeekdayName(dayIdx, settings.language),
          totalPending,
          data: dayBorrowers,
        };
      })
      .filter((sec) => sec.data.length > 0);
  }, [borrowers, search, selectedDay, summaryByBorrower, settings.language]);

  return (
    <View style={styles.container}>
      <View style={styles.searchBar}>
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t.borrowers.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
        />
        <TouchableOpacity
          style={styles.dayFilterBtn}
          onPress={() => setDayPickerVisible(true)}
        >
          <Ionicons name="calendar-outline" size={16} color={COLORS.primary} />
          <Text style={styles.dayFilterText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
            {selectedDay === 'ALL'
              ? t.borrowers.allDaysFilter
              : getWeekdayName(selectedDay, settings.language, true)}
          </Text>
          <Ionicons name="chevron-down" size={14} color={COLORS.textSecondary} />
        </TouchableOpacity>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(b) => b.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{t.borrowers.emptyList}</Text>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleWrap}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              {section.day === todayDow && (
                <View style={styles.todayPill}>
                  <Text style={styles.todayPillText}>{t.common.today}</Text>
                </View>
              )}
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>
                  {tFormat(t.borrowers.borrowersCount, {
                    count: section.data.length,
                  })}
                </Text>
              </View>
            </View>
            {section.totalPending > 0 && (
              <Text style={styles.sectionPending}>
                {tFormat(t.borrowers.sectionPending, {
                  amount: formatCurrency(
                    section.totalPending,
                    settings.currencySymbol
                  ),
                })}
              </Text>
            )}
          </View>
        )}
        renderItem={({ item }) => {
          const stats = summaryByBorrower.get(item.id) || {
            activeCount: 0,
            pending: 0,
          };
          const phones = parsePhoneNumbers(item.phone);
          return (
            <TouchableOpacity
              style={styles.card}
              onPress={() =>
                navigation.navigate('BorrowerDetail', { borrowerId: item.id })
              }
            >
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{formatBorrowerDisplayName(item)}</Text>
                  <Text style={styles.meta}>
                    {getWeekdayName(item.collectionDay, settings.language, true)}
                    {item.notes ? ` · ${item.notes}` : ''}
                  </Text>
                </View>

                <View style={styles.cardRightCol}>
                  <View style={{ alignItems: 'flex-end' }}>
                    {stats.activeCount > 0 ? (
                      <>
                        <Text style={styles.pendingAmount}>
                          {formatCurrency(stats.pending, settings.currencySymbol)}
                        </Text>
                        <Text style={styles.activeTag}>
                          {tFormat(t.borrowers.activeLoansLabel, {
                            count: stats.activeCount,
                          })}
                        </Text>
                      </>
                    ) : (
                      <Text style={styles.noActive}>{t.borrowers.noActiveLoans}</Text>
                    )}
                  </View>
                  <TouchableOpacity
                    style={styles.cardEditBtn}
                    onPress={() => setEditingBorrower(item)}
                    hitSlop={8}
                  >
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color={COLORS.textSecondary}
                    />
                  </TouchableOpacity>
                </View>
              </View>

              {phones.length > 0 && (
                <View style={styles.phonesRow}>
                  {phones.map((num) => {
                    const isCopied = copiedPhoneKey === `${item.id}:${num}`;
                    return (
                      <TouchableOpacity
                        key={num}
                        style={[
                          styles.phoneChip,
                          isCopied && styles.phoneChipCopied,
                        ]}
                        onPress={() => handleCopyPhone(item.id, num)}
                      >
                        <Ionicons
                          name="call-outline"
                          size={12}
                          color={isCopied ? COLORS.success : COLORS.primary}
                        />
                        <Text
                          style={[
                            styles.phoneChipText,
                            isCopied && styles.phoneChipTextCopied,
                          ]}
                        >
                          {num}
                        </Text>
                        <Ionicons
                          name={isCopied ? 'checkmark' : 'copy-outline'}
                          size={13}
                          color={isCopied ? COLORS.success : COLORS.textSecondary}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </TouchableOpacity>
          );
        }}
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => setShowAddModal(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="add" size={28} color={COLORS.white} />
      </TouchableOpacity>

      <BorrowerFormModal
        visible={showAddModal || editingBorrower !== null}
        editingBorrower={editingBorrower}
        onSaved={(saved) => {
          if (!editingBorrower) {
            navigation.navigate('BorrowerDetail', { borrowerId: saved.id });
          }
        }}
        onClose={() => {
          setShowAddModal(false);
          setEditingBorrower(null);
        }}
      />

      <WeekdayPickerModal
        visible={dayPickerVisible}
        allowAll
        selectedDay={selectedDay}
        todayIndex={todayDow}
        title={t.borrowers.selectDayTitle}
        onSelect={setSelectedDay}
        onClose={() => setDayPickerVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  dayFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  dayFilterText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    maxWidth: 96,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  todayPill: {
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  todayPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  countPill: {
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  sectionPending: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  listContent: {
    padding: 14,
    paddingBottom: 90,
  },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    marginTop: 18,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  meta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 3,
  },
  pendingAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
  },
  activeTag: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accent,
    marginTop: 2,
  },
  noActive: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  cardRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardEditBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
  },
  phonesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  phoneChipCopied: {
    backgroundColor: COLORS.successLight,
    borderColor: COLORS.success,
  },
  phoneChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  phoneChipTextCopied: {
    color: COLORS.success,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 22,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 5,
  },
});
