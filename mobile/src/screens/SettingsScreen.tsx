import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { useApp } from '../context/AppContext';
import { exportFullBackupPayload, hashPin } from '../db/repository';
import { tFormat } from '../i18n';
import {
  CloudSnapshotSummary,
  listCloudBackups,
  restoreLatestFromMongo,
  testBackupServerConnection,
  uploadBackupToMongo,
} from '../services/backupService';
import { WeekdayPickerModal } from '../components/WeekdayPickerModal';
import { COLORS } from '../theme/colors';
import { AppLanguage, WeekdayIndex } from '../types/domain';
import {
  formatCurrency,
  formatTimestampDate,
  getWeekdayName,
} from '../utils/format';

export function SettingsScreen() {
  const { settings, t, updateAppSettings, refreshAll } = useApp();

  const [currencySymbol, setCurrencySymbol] = useState(settings.currencySymbol);
  const [mainDay, setMainDay] = useState<WeekdayIndex>(settings.mainCollectionDay);
  const [dayPickerVisible, setDayPickerVisible] = useState(false);
  const [cutPct, setCutPct] = useState(String(settings.defaultUpfrontCutPercent));
  const [weeklyPct, setWeeklyPct] = useState(String(settings.defaultWeeklyRatePercent));
  const [weeksText, setWeeksText] = useState(String(settings.defaultTargetWeeks));

  const [newPin, setNewPin] = useState('');
  const [serverUrl, setServerUrl] = useState(settings.backupServerUrl);
  const [deviceId, setDeviceId] = useState(settings.deviceId);
  const [syncSecret, setSyncSecret] = useState(settings.syncSecret);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [backupModalVisible, setBackupModalVisible] = useState(false);
  const [backupModalView, setBackupModalView] = useState<'MAIN' | 'HISTORY'>('MAIN');
  const [snapshots, setSnapshots] = useState<CloudSnapshotSummary[]>([]);

  useEffect(() => {
    setCurrencySymbol(settings.currencySymbol);
    setMainDay(settings.mainCollectionDay);
    setCutPct(String(settings.defaultUpfrontCutPercent));
    setWeeklyPct(String(settings.defaultWeeklyRatePercent));
    setWeeksText(String(settings.defaultTargetWeeks));
    setServerUrl(settings.backupServerUrl);
    setDeviceId(settings.deviceId);
    setSyncSecret(settings.syncSecret);
  }, [settings]);

  const handleLanguageSwitch = async (language: AppLanguage) => {
    await updateAppSettings({ language });
  };

  const handleSaveDefaults = async () => {
    await updateAppSettings({
      currencySymbol: currencySymbol.trim() || '₹',
      mainCollectionDay: mainDay,
      defaultUpfrontCutPercent: Math.max(0, Number(cutPct) || 5),
      defaultWeeklyRatePercent: Math.max(0.1, Number(weeklyPct) || 12.5),
      defaultTargetWeeks: Math.max(1, Math.round(Number(weeksText) || 10)),
    });
    Alert.alert(t.common.success, t.settings.defaultsSaved);
  };

  const handleTogglePin = async (enabled: boolean) => {
    if (!enabled) {
      await updateAppSettings({
        pinEnabled: false,
        biometricEnabled: false,
      });
      Alert.alert(t.common.success, t.settings.pinDisabled);
      return;
    }
    if (settings.pinHash) {
      await updateAppSettings({ pinEnabled: true });
    } else {
      Alert.alert(t.settings.securitySection, t.settings.setPinPlaceholder);
    }
  };

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(newPin.trim())) {
      Alert.alert(t.common.error, t.settings.pinInvalid);
      return;
    }
    const hashed = await hashPin(newPin.trim());
    await updateAppSettings({ pinHash: hashed, pinEnabled: true });
    setNewPin('');
    Alert.alert(t.common.success, t.settings.pinSaved);
  };

  const handleToggleBiometric = async (enabled: boolean) => {
    if (!enabled) {
      await updateAppSettings({ biometricEnabled: false });
      return;
    }
    if (!settings.pinEnabled || !settings.pinHash) {
      Alert.alert(t.common.error, t.settings.biometricRequirePin);
      return;
    }
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!hasHardware || !enrolled) {
      Alert.alert(t.common.error, t.settings.biometricUnavailable);
      return;
    }
    const auth = await LocalAuthentication.authenticateAsync({
      promptMessage: t.lock.biometricPrompt,
      fallbackLabel: t.lock.biometricFallback,
    });
    if (auth.success) {
      await updateAppSettings({ biometricEnabled: true });
    }
  };

  const saveSyncConfig = async () => {
    await updateAppSettings({
      backupServerUrl: serverUrl.trim(),
      deviceId: deviceId.trim() || 'default-financier',
      syncSecret: syncSecret.trim(),
    });
  };

  const handleTestConnection = async () => {
    try {
      setBusyAction('test');
      await saveSyncConfig();
      const res = await testBackupServerConnection(serverUrl);
      Alert.alert(
        t.common.success,
        tFormat(t.settings.connectionOk, { db: res.database })
      );
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackupNow = async () => {
    try {
      setBusyAction('backup');
      await saveSyncConfig();
      const effectiveSettings = {
        ...settings,
        backupServerUrl: serverUrl.trim(),
        deviceId: deviceId.trim() || 'default-financier',
        syncSecret: syncSecret.trim(),
      };
      const result = await uploadBackupToMongo(effectiveSettings);
      await refreshAll();
      Alert.alert(
        t.common.success,
        tFormat(t.settings.backupSuccess, {
          borrowers: result.borrowerCount,
          loans: result.loanCount,
        })
      );
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const performRestore = async (snapshotId?: string, dateLabel?: string, stats?: CloudSnapshotSummary['stats']) => {
    const confirmBody = tFormat(t.settings.restoreConfirmBody, {
      date: dateLabel || 'latest',
      borrowers: stats?.borrowerCount ?? '—',
      loans: stats?.totalLoanCount ?? '—',
    });

    Alert.alert(t.settings.restoreConfirmTitle, confirmBody, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.confirm,
        style: 'destructive',
        onPress: async () => {
          try {
            setBusyAction('restore');
            await saveSyncConfig();
            const effectiveSettings = {
              ...settings,
              backupServerUrl: serverUrl.trim(),
              deviceId: deviceId.trim() || 'default-financier',
              syncSecret: syncSecret.trim(),
            };
            const restored = await restoreLatestFromMongo(effectiveSettings, snapshotId);
            await refreshAll();
            setBackupModalView('MAIN');
            setBackupModalVisible(false);
            Alert.alert(
              t.common.success,
              tFormat(t.settings.restoreSuccess, {
                borrowers: restored.borrowers,
                loans: restored.loans,
              })
            );
          } catch (err) {
            Alert.alert(t.common.error, (err as Error).message);
          } finally {
            setBusyAction(null);
          }
        },
      },
    ]);
  };

  const handleViewHistory = async () => {
    try {
      setBusyAction('history');
      await saveSyncConfig();
      const list = await listCloudBackups({
        ...settings,
        backupServerUrl: serverUrl.trim(),
        deviceId: deviceId.trim() || 'default-financier',
        syncSecret: syncSecret.trim(),
      });
      setSnapshots(list);
      setBackupModalView('HISTORY');
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportJson = async () => {
    const payload = await exportFullBackupPayload('Manual share export');
    await Share.share({
      message: JSON.stringify(payload, null, 2),
    });
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Language Switcher */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.settings.languageSection}</Text>
         <View style={styles.langRow}>
          <TouchableOpacity
            style={[
              styles.langBtn,
              settings.language === 'en' && styles.langBtnActive,
            ]}
            onPress={() => handleLanguageSwitch('en')}
          >
            <Text
              style={[
                styles.langText,
                settings.language === 'en' && styles.langTextActive,
              ]}
            >
              {t.settings.englishLabel}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.langBtn,
              settings.language === 'ta' && styles.langBtnActive,
            ]}
            onPress={() => handleLanguageSwitch('ta')}
          >
            <Text
              style={[
                styles.langText,
                settings.language === 'ta' && styles.langTextActive,
              ]}
            >
              {t.settings.tamilLabel}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Loan Calculation Defaults */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.settings.defaultsSection}</Text>

        <Text style={styles.label}>{t.settings.mainDayLabel}</Text>
        <TouchableOpacity
          style={styles.daySelectorBtn}
          onPress={() => setDayPickerVisible(true)}
        >
          <Text style={styles.daySelectorText}>
            {getWeekdayName(mainDay, settings.language)}
          </Text>
          <Ionicons
            name="chevron-down"
            size={18}
            color={COLORS.textSecondary}
          />
        </TouchableOpacity>

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={styles.label}>{t.settings.upfrontCutLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={cutPct}
              onChangeText={setCutPct}
            />
          </View>
        </View>

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={styles.label}>{t.settings.weeklyRateLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={weeklyPct}
              onChangeText={setWeeklyPct}
            />
          </View>
          <View style={styles.col}>
            <Text style={styles.label}>{t.settings.targetWeeksLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={weeksText}
              onChangeText={setWeeksText}
            />
          </View>
        </View>

        <TouchableOpacity style={styles.primaryBtn} onPress={handleSaveDefaults}>
          <Text style={styles.primaryBtnText}>{t.settings.saveDefaultsBtn}</Text>
        </TouchableOpacity>
      </View>

      {/* Security: Biometric + 4-digit PIN */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.settings.securitySection}</Text>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t.settings.pinToggleLabel}</Text>
          <Switch
            value={settings.pinEnabled}
            onValueChange={handleTogglePin}
            trackColor={{ true: COLORS.primary }}
          />
        </View>

        <View style={styles.pinRow}>
          <TextInput
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
            value={newPin}
            onChangeText={setNewPin}
            placeholder={t.settings.setPinPlaceholder}
            placeholderTextColor={COLORS.textMuted}
          />
          <TouchableOpacity style={styles.inlineBtn} onPress={handleSavePin}>
            <Text style={styles.inlineBtnText}>{t.settings.savePinBtn}</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.switchRow, { marginTop: 14 }]}>
          <Text style={styles.switchLabel}>{t.settings.biometricToggleLabel}</Text>
          <Switch
            value={settings.biometricEnabled}
            onValueChange={handleToggleBiometric}
            trackColor={{ true: COLORS.primary }}
          />
        </View>
      </View>

      {/* MongoDB Cloud Backup */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t.settings.backupSection}</Text>

        <Text style={styles.metaText}>
          {t.settings.lastBackupLabel}{' '}
          {settings.lastBackupAt
            ? formatTimestampDate(settings.lastBackupAt)
            : t.settings.neverBackedUp}
        </Text>

        <TouchableOpacity
          style={styles.backupLaunchBtn}
          onPress={() => {
            setBackupModalView('MAIN');
            setBackupModalVisible(true);
          }}
        >
          <View style={styles.backupLaunchLeft}>
            <Ionicons name="cloud-outline" size={18} color={COLORS.primary} />
            <Text style={styles.backupLaunchText}>
              {t.settings.openBackupModalBtn}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.textSecondary} />
        </TouchableOpacity>
      </View>

      <Modal
        visible={backupModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setBackupModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.backdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderLeft}>
                {backupModalView === 'HISTORY' && (
                  <TouchableOpacity
                    onPress={() => setBackupModalView('MAIN')}
                    style={{ marginRight: 8 }}
                    hitSlop={8}
                  >
                    <Ionicons
                      name="chevron-back"
                      size={22}
                      color={COLORS.primary}
                    />
                  </TouchableOpacity>
                )}
                <Text style={styles.sheetTitle}>
                  {backupModalView === 'HISTORY'
                    ? t.settings.historyModalTitle
                    : t.settings.backupSection}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setBackupModalVisible(false)}>
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            {backupModalView === 'HISTORY' ? (
              <ScrollView showsVerticalScrollIndicator={false}>
                {snapshots.length === 0 ? (
                  <Text style={styles.helper}>{t.common.noData}</Text>
                ) : (
                  snapshots.map((snap) => (
                    <View key={snap._id} style={styles.snapRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.snapDate}>
                          {formatTimestampDate(snap.createdAt || snap.clientTimestamp)}
                        </Text>
                        <Text style={styles.snapMeta}>
                          {snap.stats.borrowerCount} · {snap.stats.activeLoanCount}{' '}
                          active ·{' '}
                          {formatCurrency(
                            snap.stats.totalOutstanding,
                            settings.currencySymbol
                          )}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.inlineBtn}
                        onPress={() =>
                          performRestore(
                            snap._id,
                            formatTimestampDate(
                              snap.createdAt || snap.clientTimestamp
                            ),
                            snap.stats
                          )
                        }
                      >
                        <Text style={styles.inlineBtnText}>
                          {t.settings.restoreThisBtn}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </ScrollView>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={styles.metaText}>
                  {t.settings.lastBackupLabel}{' '}
                  {settings.lastBackupAt
                    ? formatTimestampDate(settings.lastBackupAt)
                    : t.settings.neverBackedUp}
                </Text>

                <Text style={styles.label}>{t.settings.serverUrlLabel}</Text>
                <TextInput
                  style={styles.input}
                  autoCapitalize="none"
                  value={serverUrl}
                  onChangeText={setServerUrl}
                  placeholder={t.settings.serverUrlPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />
                <Text style={styles.helper}>{t.settings.serverUrlHint}</Text>

                <Text style={styles.label}>{t.settings.deviceIdLabel}</Text>
                <TextInput
                  style={styles.input}
                  autoCapitalize="none"
                  value={deviceId}
                  onChangeText={setDeviceId}
                />

                <Text style={styles.label}>{t.settings.syncSecretLabel}</Text>
                <TextInput
                  style={styles.input}
                  autoCapitalize="none"
                  secureTextEntry
                  value={syncSecret}
                  onChangeText={setSyncSecret}
                  placeholder={t.settings.syncSecretPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />

                {busyAction && (
                  <ActivityIndicator
                    color={COLORS.primary}
                    style={{ marginVertical: 10 }}
                  />
                )}

                <View style={styles.btnGrid}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={handleTestConnection}
                    disabled={busyAction !== null}
                  >
                    <Text style={styles.secondaryBtnText}>
                      {t.settings.testConnectionBtn}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryBtnHalf}
                    onPress={handleBackupNow}
                    disabled={busyAction !== null}
                  >
                    <Ionicons
                      name="cloud-upload-outline"
                      size={16}
                      color={COLORS.white}
                    />
                    <Text style={styles.primaryBtnText}>
                      {t.settings.backupNowBtn}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.btnGrid, { marginTop: 8 }]}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => performRestore()}
                    disabled={busyAction !== null}
                  >
                    <Text style={styles.secondaryBtnText}>
                      {t.settings.restoreLatestBtn}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={handleViewHistory}
                    disabled={busyAction !== null}
                  >
                    <Text style={styles.secondaryBtnText}>
                      {t.settings.viewHistoryBtn}
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[styles.secondaryBtn, { marginTop: 10, marginBottom: 8 }]}
                  onPress={handleExportJson}
                >
                  <Text style={styles.secondaryBtnText}>
                    {t.settings.exportJsonBtn}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <WeekdayPickerModal
        visible={dayPickerVisible}
        selectedDay={mainDay}
        title={t.borrowers.selectDayTitle}
        onSelect={setMainDay}
        onClose={() => setDayPickerVisible(false)}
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
    padding: 14,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  helper: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 10,
  },
  metaText: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '600',
    marginBottom: 10,
  },
  langRow: {
    flexDirection: 'row',
    gap: 10,
  },
  langBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
  },
  langBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  langText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  langTextActive: {
    color: COLORS.primary,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  col: {
    flex: 1,
  },
  chipsScroll: {
    marginBottom: 12,
  },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  chipTextActive: {
    color: COLORS.white,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnHalf: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
    flex: 1,
    paddingRight: 8,
  },
  pinRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  inlineBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  inlineBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 13,
  },
  btnGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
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
    maxHeight: '88%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backupLaunchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 4,
  },
  backupLaunchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backupLaunchText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primary,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
  },
  snapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  snapDate: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  snapMeta: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  daySelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: COLORS.bg,
    marginBottom: 12,
  },
  daySelectorText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
});
