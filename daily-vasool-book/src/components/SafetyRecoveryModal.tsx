import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import {
  emptyTrash,
  listAuditLogs,
  listRestoreSafetySnapshots,
  listTrashItems,
  permanentlyDeleteTrashItem,
  restoreFromSafetySnapshot,
  restoreTrashItem,
} from '../db/repository';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  AuditLogEntry,
  RestoreSafetySnapshot,
  TrashItem,
} from '../types/domain';
import { getTrashDaysRemaining } from '../utils/auditLogMath';
import { formatCurrency, formatTimestampDate } from '../utils/format';
import { AppText as Text } from './ScaledText';

export type RecoveryModalMode = 'TRASH' | 'AUDIT' | 'SAFETY';

interface Props {
  visible: boolean;
  initialMode: RecoveryModalMode;
  loanIdFilter?: string;
  onClose: () => void;
}

function formatDateTimeStamp(isoStr: string): string {
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  const datePart = formatTimestampDate(isoStr);
  const hh = dt.getHours();
  const min = String(dt.getMinutes()).padStart(2, '0');
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${datePart} · ${h12}:${min} ${period}`;
}

export function SafetyRecoveryModal({
  visible,
  initialMode,
  loanIdFilter,
  onClose,
}: Props) {
  const { settings, t, refreshAll } = useApp();
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<RecoveryModalMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [safetySnapshots, setSafetySnapshots] = useState<RestoreSafetySnapshot[]>([]);

  const loadTab = useCallback(
    async (targetMode: RecoveryModalMode) => {
      setLoading(true);
      try {
        if (targetMode === 'TRASH') {
          setTrashItems(await listTrashItems());
        } else if (targetMode === 'AUDIT') {
          setAuditLogs(
            await listAuditLogs(
              loanIdFilter ? { loanId: loanIdFilter, limit: 100 } : { limit: 120 }
            )
          );
        } else {
          setSafetySnapshots(await listRestoreSafetySnapshots());
        }
      } catch (err) {
        Alert.alert(t.common.error, (err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [loanIdFilter, t.common.error]
  );

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      loadTab(initialMode);
    }
  }, [visible, initialMode, loadTab]);

  const handleRestoreTrash = async (item: TrashItem) => {
    setBusyId(item.id);
    try {
      await restoreTrashItem(item.id);
      await refreshAll();
      await loadTab('TRASH');
      Alert.alert(t.common.success, t.settings.trashRestoredSuccess);
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteTrashPerm = (item: TrashItem) => {
    Alert.alert(
      t.settings.trashDeletedPermTitle,
      tFormat(t.settings.trashDeletedPermBody, { title: item.title }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            setBusyId(item.id);
            try {
              await permanentlyDeleteTrashItem(item.id);
              await loadTab('TRASH');
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const handleEmptyTrash = () => {
    Alert.alert(
      t.settings.trashEmptyConfirmTitle,
      t.settings.trashEmptyConfirmBody,
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await emptyTrash();
              await loadTab('TRASH');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  const handleRestoreSafety = (snap: RestoreSafetySnapshot) => {
    const dateLabel = formatDateTimeStamp(snap.createdAt);
    Alert.alert(
      t.settings.safetyRestoreConfirmTitle,
      tFormat(t.settings.safetyRestoreConfirmBody, {
        date: dateLabel,
        borrowers: snap.borrowerCount,
        loans: snap.loanCount,
      }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.settings.trashRestoreBtn,
          onPress: async () => {
            setBusyId(snap.id);
            try {
              const res = await restoreFromSafetySnapshot(snap.id);
              await refreshAll();
              await loadTab('SAFETY');
              Alert.alert(
                t.common.success,
                tFormat(t.settings.safetyRestoredSuccess, {
                  borrowers: res.borrowers,
                  loans: res.loans,
                })
              );
            } catch (err) {
              Alert.alert(t.common.error, (err as Error).message);
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const modalTitle =
    mode === 'TRASH'
      ? t.settings.trashTitle
      : mode === 'SAFETY'
        ? t.settings.safetyBackupsTitle
        : loanIdFilter
          ? t.loanDetail.editHistoryTitle
          : t.settings.auditLogTitle;

  const trashTypeLabel = (type: TrashItem['entityType']) => {
    if (type === 'BORROWER') return t.settings.trashTypeBorrower;
    if (type === 'LOAN') return t.settings.trashTypeLoan;
    return t.settings.trashTypeTransaction;
  };

  const auditActionLabel = (action: AuditLogEntry['action']) => {
    if (action === 'EDIT') return t.settings.auditActionEdit;
    if (action === 'DELETE') return t.settings.auditActionDelete;
    if (action === 'SYNC_ALERT') return t.settings.auditActionSyncAlert;
    return t.settings.auditActionRestore;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              {modalTitle}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Text style={styles.closeText}>{t.common.close}</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator
              color={COLORS.primary}
              style={{ marginVertical: 24 }}
            />
          ) : mode === 'TRASH' ? (
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.hint}>{t.settings.trashHint}</Text>
              {trashItems.length > 0 && (
                <TouchableOpacity
                  style={styles.emptyTrashBtn}
                  onPress={handleEmptyTrash}
                >
                  <Ionicons name="trash-outline" size={14} color={COLORS.danger} />
                  <Text style={styles.emptyTrashBtnText}>
                    {t.settings.trashEmptyAllBtn}
                  </Text>
                </TouchableOpacity>
              )}

              {trashItems.length === 0 ? (
                <Text style={styles.emptyText}>{t.settings.trashEmpty}</Text>
              ) : (
                trashItems.map((item) => {
                  const daysLeft = getTrashDaysRemaining(item.expiresAt);
                  const isBusy = busyId === item.id;
                  return (
                    <View key={item.id} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>
                            {trashTypeLabel(item.entityType)}
                          </Text>
                        </View>
                        <Text style={styles.daysLeftText}>
                          {tFormat(t.settings.trashDaysLeft, { days: daysLeft })}
                        </Text>
                      </View>

                      <View style={styles.itemMainRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{item.title}</Text>
                          {Boolean(item.subtitle) && (
                            <Text style={styles.itemSub}>{item.subtitle}</Text>
                          )}
                          <Text style={styles.itemDate}>
                            {formatDateTimeStamp(item.deletedAt)}
                          </Text>
                        </View>
                        <Text style={styles.itemAmount}>
                          {formatCurrency(item.amount, settings.currencySymbol)}
                        </Text>
                      </View>

                      <View style={styles.itemActions}>
                        <TouchableOpacity
                          style={styles.restoreBtn}
                          onPress={() => handleRestoreTrash(item)}
                          disabled={isBusy}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color={COLORS.white} />
                          ) : (
                            <Text style={styles.restoreBtnText}>
                              {t.settings.trashRestoreBtn}
                            </Text>
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.permDeleteBtn}
                          onPress={() => handleDeleteTrashPerm(item)}
                          disabled={isBusy}
                        >
                          <Text style={styles.permDeleteBtnText}>
                            {t.settings.trashDeletePermBtn}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          ) : mode === 'AUDIT' ? (
            <ScrollView showsVerticalScrollIndicator={false}>
              {auditLogs.length === 0 ? (
                <Text style={styles.emptyText}>
                  {loanIdFilter ? t.loanDetail.noEditHistory : t.settings.auditLogEmpty}
                </Text>
              ) : (
                auditLogs.map((entry) => {
                  const badgeStyle =
                    entry.action === 'DELETE' || entry.action === 'SYNC_ALERT'
                      ? styles.badgeDelete
                      : entry.action === 'RESTORE'
                        ? styles.badgeRestore
                        : styles.badgeEdit;
                  const badgeTextStyle =
                    entry.action === 'DELETE' || entry.action === 'SYNC_ALERT'
                      ? styles.badgeDeleteText
                      : entry.action === 'RESTORE'
                        ? styles.badgeRestoreText
                        : styles.badgeEditText;
                  return (
                    <View key={entry.id} style={styles.auditRow}>
                      <View style={styles.itemTopRow}>
                        <View style={badgeStyle}>
                          <Text style={badgeTextStyle}>
                            {auditActionLabel(entry.action)}
                          </Text>
                        </View>
                        <Text style={styles.itemDate}>
                          {formatDateTimeStamp(entry.createdAt)}
                        </Text>
                      </View>
                      {Boolean(entry.borrowerName) && (
                        <Text style={styles.itemTitle}>{entry.borrowerName}</Text>
                      )}
                      {entry.changes.length > 0 ? (
                        <View style={styles.changesList}>
                          {entry.changes.map((c, idx) => (
                            <Text key={`${entry.id}_${idx}`} style={styles.changeLine}>
                              <Text style={styles.changeField}>{c.field}: </Text>
                              {c.oldVal} → {c.newVal}
                            </Text>
                          ))}
                        </View>
                      ) : (
                        Boolean(entry.summary) && (
                          <Text style={styles.itemSub}>{entry.summary}</Text>
                        )
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.hint}>{t.settings.safetyBackupsHint}</Text>
              {safetySnapshots.length === 0 ? (
                <Text style={styles.emptyText}>{t.settings.safetyBackupsEmpty}</Text>
              ) : (
                safetySnapshots.map((snap) => {
                  const isBusy = busyId === snap.id;
                  return (
                    <View key={snap.id} style={styles.safetyRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemTitle}>
                          {formatDateTimeStamp(snap.createdAt)}
                        </Text>
                        <Text style={styles.itemSub}>
                          {snap.borrowerCount} borrowers · {snap.loanCount} loans ·{' '}
                          {snap.transactionCount} entries
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.restoreBtn}
                        onPress={() => handleRestoreSafety(snap)}
                        disabled={isBusy}
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color={COLORS.white} />
                        ) : (
                          <Text style={styles.restoreBtnText}>
                            {t.settings.restoreThisBtn}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '86%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    flex: 1,
    marginRight: 10,
  },
  closeText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  hint: {
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginBottom: 10,
  },
  emptyTrashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: COLORS.dangerLight,
    marginBottom: 10,
  },
  emptyTrashBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.danger,
  },
  emptyText: {
    textAlign: 'center',
    color: COLORS.textMuted,
    fontSize: 13.5,
    paddingVertical: 22,
  },
  itemCard: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  badge: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
  },
  daysLeftText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.warning,
  },
  itemMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  itemSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  itemDate: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 3,
  },
  itemAmount: {
    fontSize: 14.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  itemActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  restoreBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreBtnText: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '700',
  },
  permDeleteBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permDeleteBtnText: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontWeight: '700',
  },
  auditRow: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 11,
    marginBottom: 8,
  },
  badgeEdit: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeEditText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.accent,
  },
  badgeDelete: {
    backgroundColor: COLORS.dangerLight,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeDeleteText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.danger,
  },
  badgeRestore: {
    backgroundColor: COLORS.successLight,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeRestoreText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.success,
  },
  changesList: {
    marginTop: 4,
    gap: 2,
  },
  changeLine: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  changeField: {
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  safetyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
});
