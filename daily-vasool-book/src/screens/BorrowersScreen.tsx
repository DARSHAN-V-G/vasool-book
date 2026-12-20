import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { BorrowerFormModal } from '../components/BorrowerFormModal';
import { useApp } from '../context/AppContext';
import { TourTarget, useTour } from '../context/TourContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import { Borrower } from '../types/domain';
import {
  formatBorrowerDisplayName,
  formatCurrency,
  parsePhoneNumbers,
} from '../utils/format';
import {
  getEffectiveExcludedDays,
  getLoanOutstandingAmount,
} from '../utils/loanMath';

type ScheduleFilter = 'ALL' | 'ALL_7' | 'NO_SUN';

export function BorrowersScreen() {
  const { settings, t, borrowers, loans } = useApp();
  const { notifyTargetPressed, notifyModalClosed } = useTour();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [search, setSearch] = useState('');
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('ALL');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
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

  const searchMatchedBorrowers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return borrowers
      .filter((b) => {
        if (!q) return true;
        return `${b.name} ${b.secondName} ${b.phone} ${b.area} ${b.notes}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [borrowers, search]);

  const filterCounts = useMemo(() => {
    let all7 = 0;
    let noSun = 0;
    for (const b of searchMatchedBorrowers) {
      const eff = getEffectiveExcludedDays(b, settings);
      if (eff.length === 0) all7 += 1;
      else noSun += 1;
    }
    return {
      ALL: searchMatchedBorrowers.length,
      ALL_7: all7,
      NO_SUN: noSun,
    };
  }, [searchMatchedBorrowers, settings]);

  const filteredBorrowers = useMemo(() => {
    if (scheduleFilter === 'ALL') return searchMatchedBorrowers;
    return searchMatchedBorrowers.filter((b) => {
      const eff = getEffectiveExcludedDays(b, settings);
      if (scheduleFilter === 'ALL_7') return eff.length === 0;
      return eff.length > 0;
    });
  }, [searchMatchedBorrowers, scheduleFilter, settings]);

  const totalPendingFiltered = useMemo(
    () =>
      filteredBorrowers.reduce(
        (sum, b) => sum + (summaryByBorrower.get(b.id)?.pending || 0),
        0
      ),
    [filteredBorrowers, summaryByBorrower]
  );

  const filterOptions: Array<{ key: ScheduleFilter; label: string; count: number }> = [
    { key: 'ALL', label: t.borrowers.allFilter, count: filterCounts.ALL },
    { key: 'ALL_7', label: t.borrowers.scheduleAllDays, count: filterCounts.ALL_7 },
    { key: 'NO_SUN', label: t.borrowers.scheduleExcludeSun, count: filterCounts.NO_SUN },
  ];

  const activeFilterLabel =
    filterOptions.find((opt) => opt.key === scheduleFilter)?.label ||
    t.borrowers.allFilter;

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
      </View>

      <View style={styles.filterStripWrap}>
        <TouchableOpacity
          style={[
            styles.filterDropdownBtn,
            scheduleFilter !== 'ALL' && styles.filterDropdownBtnActive,
          ]}
          onPress={() => setFilterModalVisible(true)}
          activeOpacity={0.75}
        >
          <View style={styles.filterDropdownLeft}>
            <Ionicons
              name="funnel-outline"
              size={14}
              color={scheduleFilter !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
            />
            <Text
              style={[
                styles.filterDropdownText,
                scheduleFilter !== 'ALL' && styles.filterDropdownTextActive,
              ]}
              numberOfLines={1}
            >
              {activeFilterLabel}
            </Text>
          </View>
          <Ionicons
            name="chevron-down"
            size={16}
            color={scheduleFilter !== 'ALL' ? COLORS.primary : COLORS.textSecondary}
          />
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredBorrowers}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          filteredBorrowers.length > 0 ? (
            <View style={styles.sectionHeader}>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>
                  {tFormat(t.borrowers.borrowersCount, {
                    count: filteredBorrowers.length,
                  })}
                </Text>
              </View>
              {totalPendingFiltered > 0 && (
                <Text style={styles.sectionPending}>
                  {t.borrowers.totalPendingLabel}{' '}
                  {formatCurrency(totalPendingFiltered, settings.currencySymbol)}
                </Text>
              )}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{t.borrowers.emptyList}</Text>
          </View>
        }
        renderItem={({ item }) => {
          const stats = summaryByBorrower.get(item.id) || {
            activeCount: 0,
            pending: 0,
          };
          const phones = parsePhoneNumbers(item.phone);
          const metaLine = [item.area, item.notes].filter(Boolean).join(' · ');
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
                  {Boolean(metaLine) && (
                    <Text style={styles.meta}>{metaLine}</Text>
                  )}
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

      <TourTarget id="borrowers_add_btn" style={styles.fabWrap}>
        <TouchableOpacity
          style={styles.fab}
          onPress={() => {
            notifyTargetPressed('borrowers_add_btn');
            setShowAddModal(true);
          }}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={28} color={COLORS.white} />
        </TouchableOpacity>
      </TourTarget>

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
          notifyModalClosed();
        }}
      />

      <Modal
        visible={filterModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalBackdropTouch}
            activeOpacity={1}
            onPress={() => setFilterModalVisible(false)}
          />
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(24, insets.bottom + 12) },
            ]}
          >
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t.borrowers.scheduleLabel}</Text>
              <TouchableOpacity
                onPress={() => setFilterModalVisible(false)}
                hitSlop={8}
              >
                <Text style={styles.modalCloseText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>
            {filterOptions.map((opt) => {
              const selected = scheduleFilter === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.filterOptionRow,
                    selected && styles.filterOptionRowActive,
                  ]}
                  onPress={() => {
                    setScheduleFilter(opt.key);
                    setFilterModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.filterOptionText,
                      selected && styles.filterOptionTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                  <View style={styles.filterOptionRight}>
                    <View
                      style={[
                        styles.filterOptionCountPill,
                        selected && styles.filterOptionCountPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterOptionCountText,
                          selected && styles.filterOptionCountTextActive,
                        ]}
                      >
                        {opt.count}
                      </Text>
                    </View>
                    {selected && (
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={COLORS.primary}
                      />
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>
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
  filterStripWrap: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  filterDropdownBtnActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  filterDropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 6,
  },
  filterDropdownText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  filterDropdownTextActive: {
    color: COLORS.primary,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalBackdropTouch: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 16.5,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modalCloseText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
  },
  filterOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    marginBottom: 8,
  },
  filterOptionRowActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  filterOptionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginRight: 8,
  },
  filterOptionTextActive: {
    color: COLORS.primary,
  },
  filterOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterOptionCountPill: {
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  filterOptionCountPillActive: {
    backgroundColor: COLORS.surface,
  },
  filterOptionCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  filterOptionCountTextActive: {
    color: COLORS.primary,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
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
  fabWrap: {
    position: 'absolute',
    right: 20,
    bottom: 22,
  },
  fab: {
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
