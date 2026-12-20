import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { RecoveryModalMode, SafetyRecoveryModal } from '../components/SafetyRecoveryModal';
import { UserProfileCard } from '../components/UserProfileCard';
import { useApp } from '../context/AppContext';
import { TourTarget, useTour } from '../context/TourContext';
import { deleteDcCategory, hashPin, upsertDcCategory } from '../db/repository';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { tFormat } from '../i18n';
import {
  CloudSnapshotSummary,
  listCloudBackups,
  restoreLatestFromMongo,
  testBackupServerConnection,
  uploadBackupToMongo,
} from '../services/backupService';
import {
  sendTestPdfBackupNotification,
  syncPdfBackupNotifications,
} from '../services/pdfNotificationService';
import { COLORS } from '../theme/colors';
import {
  AppLanguage,
  DcCategory,
  DcInterestMode,
  WeekdayIndex,
} from '../types/domain';
import {
  formatCurrency,
  formatDisplayUserName,
  formatTimestampDate,
} from '../utils/format';
import { calculateDcLoanFromCategory } from '../utils/loanMath';

interface OptionRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
}

function SettingsOptionRow({ icon, label, onPress, danger = false }: OptionRowProps) {
  return (
    <TouchableOpacity
      style={styles.optionRow}
      activeOpacity={0.78}
      onPress={onPress}
    >
      <View
        style={[
          styles.optionIconBadge,
          danger && styles.optionIconBadgeDanger,
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={danger ? COLORS.danger : COLORS.primary}
        />
      </View>
      <Text
        style={[styles.optionLabel, danger && styles.optionLabelDanger]}
        numberOfLines={2}
      >
        {label}
      </Text>
      <Ionicons
        name="chevron-forward"
        size={18}
        color={danger ? COLORS.danger : COLORS.textMuted}
      />
    </TouchableOpacity>
  );
}

export function SettingsScreen() {
  const {
    settings,
    authSession,
    t,
    categories,
    updateAppSettings,
    refreshAll,
    signInWithGoogle,
    signOutGoogle,
  } = useApp();
  const {
    startTour,
    registerScrollView,
    setTabScrollY,
    notifyTargetPressed,
    notifyModalClosed,
  } = useTour();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  useEffect(() => {
    return registerScrollView('SettingsTab', scrollRef);
  }, [registerScrollView]);

  const [languageModalVisible, setLanguageModalVisible] = useState(false);
  const [pdfReminderModalVisible, setPdfReminderModalVisible] = useState(false);
  const [securityModalVisible, setSecurityModalVisible] = useState(false);

  const [categoriesModalVisible, setCategoriesModalVisible] = useState(false);
  const [categoriesModalView, setCategoriesModalView] = useState<'LIST' | 'EDIT'>('LIST');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catTargetDays, setCatTargetDays] = useState('100');
  const [catInterestMode, setCatInterestMode] = useState<DcInterestMode>('UPFRONT_DEDUCT');
  const [catInterestPct, setCatInterestPct] = useState('12');
  const [catSetAsDefault, setCatSetAsDefault] = useState(false);

  const [scheduleModalVisible, setScheduleModalVisible] = useState(false);
  const [draftExcludedDays, setDraftExcludedDays] = useState<WeekdayIndex[]>(
    settings.defaultExcludedDays
  );

  const [newPin, setNewPin] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [backupModalVisible, setBackupModalVisible] = useState(false);
  const [backupModalView, setBackupModalView] = useState<'MAIN' | 'HISTORY'>('MAIN');
  const [snapshots, setSnapshots] = useState<CloudSnapshotSummary[]>([]);
  const [recoveryModalVisible, setRecoveryModalVisible] = useState(false);
  const [recoveryModalMode, setRecoveryModalMode] = useState<RecoveryModalMode>('TRASH');

  useEffect(() => {
    setDraftExcludedDays(settings.defaultExcludedDays);
  }, [settings]);

  const openCategoriesModal = () => {
    setCategoriesModalView('LIST');
    setCategoriesModalVisible(true);
  };

  const openCategoryForm = (cat?: DcCategory) => {
    if (cat) {
      setEditingCatId(cat.id);
      setCatName(cat.name);
      setCatTargetDays(String(cat.targetDays));
      setCatInterestMode(cat.interestMode);
      setCatInterestPct(String(cat.interestPercent));
      setCatSetAsDefault(cat.id === settings.defaultCategoryId);
    } else {
      setEditingCatId(null);
      setCatName('');
      setCatTargetDays('50');
      setCatInterestMode('ADD_ON');
      setCatInterestPct('15');
      setCatSetAsDefault(false);
    }
    setCategoriesModalView('EDIT');
  };

  const handleLanguageSwitch = async (language: AppLanguage) => {
    await updateAppSettings({ language });
  };

  const handleSaveCategory = async () => {
    const trimmedName = catName.trim();
    const parsedDays = Math.round(Number(catTargetDays));
    const parsedPct = Number(catInterestPct);
    if (
      !trimmedName ||
      !Number.isFinite(parsedDays) ||
      parsedDays < 1 ||
      !Number.isFinite(parsedPct) ||
      parsedPct < 0
    ) {
      Alert.alert(t.common.error, t.newLoanModal.invalidFields);
      return;
    }

    const saved = await upsertDcCategory({
      id: editingCatId || undefined,
      name: trimmedName,
      targetDays: parsedDays,
      interestMode: catInterestMode,
      interestPercent: parsedPct,
    });
    if (catSetAsDefault) {
      await updateAppSettings({ defaultCategoryId: saved.id });
    }
    await refreshAll();
    setCategoriesModalView('LIST');
    Alert.alert(t.common.success, t.settings.categorySaved);
  };

  const handleDeleteCategory = (cat: DcCategory) => {
    Alert.alert(
      t.settings.categoryDeleteConfirmTitle,
      tFormat(t.settings.categoryDeleteConfirmBody, { name: cat.name }),
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.delete,
          style: 'destructive',
          onPress: async () => {
            await deleteDcCategory(cat.id);
            if (settings.defaultCategoryId === cat.id) {
              await updateAppSettings({ defaultCategoryId: 'dc_100' });
            }
            await refreshAll();
          },
        },
      ]
    );
  };

  const openScheduleModal = () => {
    setDraftExcludedDays(settings.defaultExcludedDays.length > 0 ? [0] : []);
    setScheduleModalVisible(true);
  };

  const handleSaveSchedule = async () => {
    await updateAppSettings({ defaultExcludedDays: draftExcludedDays });
    setScheduleModalVisible(false);
    notifyModalClosed();
    Alert.alert(t.common.success, t.settings.scheduleSaved);
  };

  const previewCategoryCalc = calculateDcLoanFromCategory({
    requestedAmount: 10000,
    targetDays: Math.max(1, Math.round(Number(catTargetDays) || 100)),
    interestMode: catInterestMode,
    interestPercent: Math.max(0, Number(catInterestPct) || 0),
  });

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

  const handleTogglePdfReminder = async (enabled: boolean) => {
    await updateAppSettings({ pdfReminderEnabled: enabled });
    if (enabled) {
      const ok = await syncPdfBackupNotifications(
        { ...settings, pdfReminderEnabled: true },
        true
      );
      if (!ok) {
        Alert.alert(t.common.error, t.settings.pdfReminderPermissionDenied);
      }
    }
  };

  const handleTestPdfReminder = async () => {
    try {
      const ok = await sendTestPdfBackupNotification(settings);
      if (!ok) {
        Alert.alert(t.common.error, t.settings.pdfReminderPermissionDenied);
        return;
      }
      Alert.alert(t.common.success, t.settings.pdfReminderTestSent);
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    }
  };

  const internalServerUrl = (
    settings.backupServerUrl || 'https://vasool-book.onrender.com'
  ).trim();

  const getEffectiveSyncSettings = () => ({
    ...settings,
    backupServerUrl: internalServerUrl,
    backupEmail: authSession?.email || settings.backupEmail,
  });

  const handleGoogleSignIn = async () => {
    try {
      setBusyAction('googleAuth');
      const outcome = await signInWithGoogle(internalServerUrl);
      if (!outcome.cancelled) {
        await refreshAll();
      }
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const performSignOut = async (skipBackup = false) => {
    try {
      setBusyAction('signOut');
      const outcome = await signOutGoogle({ skipBackup });
      if (!outcome.signedOut) {
        Alert.alert(
          t.settings.signOutBackupFailedTitle,
          tFormat(t.settings.signOutBackupFailedBody, {
            error: outcome.backupError || 'Unknown error',
          }),
          [
            { text: t.common.cancel, style: 'cancel' },
            {
              text: t.settings.signOutAnywayBtn,
              style: 'destructive',
              onPress: () => {
                void performSignOut(true);
              },
            },
          ]
        );
        return;
      }
      setBackupModalVisible(false);
      Alert.alert(
        t.common.success,
        outcome.backedUp
          ? tFormat(t.settings.signOutBackedUpSuccess, {
              borrowers: outcome.borrowerCount ?? 0,
              loans: outcome.loanCount ?? 0,
            })
          : t.settings.googleSignedOutMsg
      );
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const confirmGoogleSignOut = () => {
    Alert.alert(
      t.settings.signOutConfirmTitle,
      t.settings.signOutConfirmBody,
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.settings.googleSignOutBtn,
          style: 'destructive',
          onPress: () => {
            void performSignOut(false);
          },
        },
      ]
    );
  };

  const handleTestConnection = async () => {
    try {
      setBusyAction('test');
      const res = await testBackupServerConnection(internalServerUrl);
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
    if (!authSession) {
      Alert.alert(t.common.error, t.settings.invalidEmailError);
      return;
    }
    try {
      setBusyAction('backup');
      const result = await uploadBackupToMongo(getEffectiveSyncSettings());
      await refreshAll();
      Alert.alert(
        t.common.success,
        tFormat(t.settings.backupSuccess, {
          borrowers: result.borrowerCount,
          loans: result.loanCount,
        })
      );
    } catch (err) {
      await refreshAll().catch(() => {});
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const performRestore = async (snapshotId?: string, dateLabel?: string, stats?: CloudSnapshotSummary['stats']) => {
    if (!authSession) {
      Alert.alert(t.common.error, t.settings.invalidEmailError);
      return;
    }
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
            const restored = await restoreLatestFromMongo(
              getEffectiveSyncSettings(),
              snapshotId
            );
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
            await refreshAll().catch(() => {});
            Alert.alert(t.common.error, (err as Error).message);
          } finally {
            setBusyAction(null);
          }
        },
      },
    ]);
  };

  const handleViewHistory = async () => {
    if (!authSession) {
      Alert.alert(t.common.error, t.settings.invalidEmailError);
      return;
    }
    try {
      setBusyAction('history');
      const list = await listCloudBackups(getEffectiveSyncSettings());
      setSnapshots(list);
      setBackupModalView('HISTORY');
    } catch (err) {
      await refreshAll().catch(() => {});
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      onScroll={(e) => setTabScrollY('SettingsTab', e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
    >
      {/* Top Profile Card */}
      <UserProfileCard
        session={authSession}
        onPress={() => {
          setBackupModalView('MAIN');
          setBackupModalVisible(true);
        }}
      />

      {/* Section 1: Preferences */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{t.settings.preferencesSection}</Text>
        <TourTarget id="settings_language">
          <SettingsOptionRow
            icon="language-outline"
            label={t.settings.languageRow}
            onPress={() => {
              notifyTargetPressed('settings_language');
              setLanguageModalVisible(true);
            }}
          />
        </TourTarget>
        <TourTarget id="settings_pdf_reminder">
          <SettingsOptionRow
            icon="notifications-outline"
            label={t.settings.pdfReminderToggleLabel}
            onPress={() => {
              notifyTargetPressed('settings_pdf_reminder');
              setPdfReminderModalVisible(true);
            }}
          />
        </TourTarget>
      </View>

      {/* Section 2: Daily Collection Setup */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{t.settings.collectionRulesSection}</Text>
        <TourTarget id="settings_categories">
          <SettingsOptionRow
            icon="layers-outline"
            label={t.settings.categoriesRow}
            onPress={() => {
              notifyTargetPressed('settings_categories');
              openCategoriesModal();
            }}
          />
        </TourTarget>
        <TourTarget id="settings_schedule">
          <SettingsOptionRow
            icon="calendar-outline"
            label={t.settings.defaultScheduleBtn}
            onPress={() => {
              notifyTargetPressed('settings_schedule');
              openScheduleModal();
            }}
          />
        </TourTarget>
      </View>

      {/* Section 3: Security */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{t.settings.securityHeaderSection}</Text>
        <TourTarget id="settings_security">
          <SettingsOptionRow
            icon="lock-closed-outline"
            label={t.settings.securitySection}
            onPress={() => {
              notifyTargetPressed('settings_security');
              setSecurityModalVisible(true);
            }}
          />
        </TourTarget>
      </View>

      {/* Section 4: Cloud & Data Safety */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{t.settings.cloudDataSection}</Text>
        <TourTarget id="settings_cloud_backup">
          <SettingsOptionRow
            icon="cloud-outline"
            label={t.settings.cloudBackupRow}
            onPress={() => {
              notifyTargetPressed('settings_cloud_backup');
              setBackupModalView('MAIN');
              setBackupModalVisible(true);
            }}
          />
        </TourTarget>
        <TourTarget id="settings_recovery_group">
          <SettingsOptionRow
            icon="trash-outline"
            label={t.settings.trashTitle}
            onPress={() => {
              notifyTargetPressed('settings_recovery_group');
              setRecoveryModalMode('TRASH');
              setRecoveryModalVisible(true);
            }}
          />
          <SettingsOptionRow
            icon="document-text-outline"
            label={t.settings.auditLogBtn}
            onPress={() => {
              notifyTargetPressed('settings_recovery_group');
              setRecoveryModalMode('AUDIT');
              setRecoveryModalVisible(true);
            }}
          />
          <SettingsOptionRow
            icon="shield-checkmark-outline"
            label={t.settings.safetyBackupsBtn}
            onPress={() => {
              notifyTargetPressed('settings_recovery_group');
              setRecoveryModalMode('SAFETY');
              setRecoveryModalVisible(true);
            }}
          />
        </TourTarget>
      </View>

      {/* Section 5: Support & Account */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{t.settings.supportSection}</Text>
        <SettingsOptionRow
          icon="compass-outline"
          label={t.settings.tourBtn}
          onPress={startTour}
        />
        <SettingsOptionRow
          icon="log-out-outline"
          label={t.settings.googleSignOutBtn}
          onPress={confirmGoogleSignOut}
          danger
        />
      </View>

      <SafetyRecoveryModal
        visible={recoveryModalVisible}
        initialMode={recoveryModalMode}
        onClose={() => {
          setRecoveryModalVisible(false);
          notifyModalClosed();
        }}
      />

      {/* App Language Modal */}
      <Modal
        visible={languageModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setLanguageModalVisible(false);
          notifyModalClosed();
        }}
      >
        <View style={styles.backdrop}>
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(20, insets.bottom + 12) },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t.settings.languageRow}</Text>
              <TouchableOpacity
                onPress={() => {
                  setLanguageModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <View style={{ gap: 10 }}>
              <TouchableOpacity
                style={[
                  styles.langOptionCard,
                  settings.language === 'en' && styles.langOptionCardActive,
                ]}
                onPress={() => handleLanguageSwitch('en')}
              >
                <Text
                  style={[
                    styles.langOptionText,
                    settings.language === 'en' && styles.langTextActive,
                  ]}
                >
                  {t.settings.englishLabel}
                </Text>
                {settings.language === 'en' && (
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.langOptionCard,
                  settings.language === 'ta' && styles.langOptionCardActive,
                ]}
                onPress={() => handleLanguageSwitch('ta')}
              >
                <Text
                  style={[
                    styles.langOptionText,
                    settings.language === 'ta' && styles.langTextActive,
                  ]}
                >
                  {t.settings.tamilLabel}
                </Text>
                {settings.language === 'ta' && (
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Weekly PDF Reminder Modal */}
      <Modal
        visible={pdfReminderModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setPdfReminderModalVisible(false);
          notifyModalClosed();
        }}
      >
        <View style={styles.backdrop}>
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(20, insets.bottom + 12) },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t.settings.pdfReminderToggleLabel}</Text>
              <TouchableOpacity
                onPress={() => {
                  setPdfReminderModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>{t.settings.pdfReminderToggleLabel}</Text>
              <Switch
                value={settings.pdfReminderEnabled}
                onValueChange={handleTogglePdfReminder}
                trackColor={{ true: COLORS.primary }}
              />
            </View>

            <Text style={styles.metaText}>
              {t.settings.pdfReminderLastLabel}{' '}
              {settings.lastAllTimePdfAt
                ? formatTimestampDate(settings.lastAllTimePdfAt)
                : t.settings.neverBackedUp}
            </Text>

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleTestPdfReminder}
            >
              <Text style={styles.primaryBtnText}>{t.settings.pdfReminderTestBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Security (Fingerprint & PIN) Modal */}
      <Modal
        visible={securityModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setSecurityModalVisible(false);
          notifyModalClosed();
        }}
      >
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
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t.settings.securitySection}</Text>
              <TouchableOpacity
                onPress={() => {
                  setSecurityModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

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

            <View style={[styles.switchRow, { marginTop: 14, marginBottom: 4 }]}>
              <Text style={styles.switchLabel}>{t.settings.biometricToggleLabel}</Text>
              <Switch
                value={settings.biometricEnabled}
                onValueChange={handleToggleBiometric}
                trackColor={{ true: COLORS.primary }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={backupModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setBackupModalVisible(false);
          notifyModalClosed();
        }}
      >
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
              <TouchableOpacity
                onPress={() => {
                  setBackupModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            {backupModalView === 'HISTORY' ? (
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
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
                          {snap.userName ? `${snap.userName} · ` : ''}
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
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.metaText}>
                  {t.settings.lastBackupLabel}{' '}
                  {settings.lastBackupAt
                    ? formatTimestampDate(settings.lastBackupAt)
                    : t.settings.neverBackedUp}
                </Text>

                <Text style={styles.label}>{t.settings.backupEmailLabel}</Text>
                {authSession ? (
                  <View style={styles.googleAccountBox}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.googleAccountLabel}>
                        {t.settings.googleSignedInAs}
                      </Text>
                      <Text style={styles.googleAccountName} numberOfLines={1}>
                        {formatDisplayUserName(authSession.name, authSession.email)}
                      </Text>
                      <Text style={styles.googleAccountEmailSub} numberOfLines={1}>
                        {authSession.email}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.signOutBtn}
                      onPress={confirmGoogleSignOut}
                      disabled={busyAction !== null}
                    >
                      <Text style={styles.signOutBtnText}>
                        {t.settings.googleSignOutBtn}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.primaryBtnHalf, { marginBottom: 8 }]}
                    onPress={handleGoogleSignIn}
                    disabled={busyAction !== null}
                  >
                    <Ionicons name="logo-google" size={16} color={COLORS.white} />
                    <Text style={styles.primaryBtnText}>
                      {t.settings.googleSignInBtn}
                    </Text>
                  </TouchableOpacity>
                )}

                {busyAction && (
                  <ActivityIndicator
                    color={COLORS.primary}
                    style={{ marginVertical: 10 }}
                  />
                )}

                <View style={[styles.btnGrid, { marginTop: 10 }]}>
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

                <TouchableOpacity
                  style={[styles.fullSecondaryBtn, { marginTop: 10, marginBottom: 8 }]}
                  onPress={handleViewHistory}
                  disabled={busyAction !== null}
                >
                  <Ionicons name="time-outline" size={16} color={COLORS.textPrimary} />
                  <Text style={styles.secondaryBtnText}>
                    {t.settings.viewHistoryBtn}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        visible={categoriesModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setCategoriesModalVisible(false);
          notifyModalClosed();
        }}
      >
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
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderLeft}>
                {categoriesModalView === 'EDIT' && (
                  <TouchableOpacity
                    onPress={() => setCategoriesModalView('LIST')}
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
                  {categoriesModalView === 'EDIT'
                    ? editingCatId
                      ? t.settings.editCategoryTitle
                      : t.settings.newCategoryTitle
                    : t.settings.categoriesModalTitle}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setCategoriesModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            {categoriesModalView === 'LIST' ? (
              <>
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginBottom: 12, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                  onPress={() => openCategoryForm()}
                >
                  <Ionicons name="add-circle-outline" size={16} color={COLORS.white} />
                  <Text style={styles.primaryBtnText}>
                    {t.settings.addCategoryBtn}
                  </Text>
                </TouchableOpacity>

                <ScrollView showsVerticalScrollIndicator={false}>
                  {categories.map((cat) => {
                    const isDefaultSelected = cat.id === settings.defaultCategoryId;
                    const sample = calculateDcLoanFromCategory({
                      requestedAmount: 10000,
                      targetDays: cat.targetDays,
                      interestMode: cat.interestMode,
                      interestPercent: cat.interestPercent,
                    });
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        style={[
                          styles.allDayCard,
                          isDefaultSelected && styles.allDayCardActive,
                        ]}
                        onPress={() => openCategoryForm(cat)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.allDayHeaderRow}>
                          <Text style={styles.allDayTitle}>{cat.name}</Text>
                          <View style={styles.allDayTags}>
                            {isDefaultSelected && (
                              <View style={styles.defaultTagPill}>
                                <Text style={styles.defaultTagText}>
                                  {t.settings.categoryDefaultBadge}
                                </Text>
                              </View>
                            )}
                            <View style={styles.customTagPill}>
                              <Text style={styles.customTagText}>
                                {cat.interestMode === 'UPFRONT_DEDUCT'
                                  ? tFormat(t.newLoanModal.modeUpfrontTag, {
                                      pct: cat.interestPercent,
                                    })
                                  : tFormat(t.newLoanModal.modeAddonTag, {
                                      pct: cat.interestPercent,
                                    })}
                              </Text>
                            </View>
                            {!cat.isDefault && (
                              <TouchableOpacity
                                onPress={() => handleDeleteCategory(cat)}
                                hitSlop={8}
                              >
                                <Ionicons
                                  name="trash-outline"
                                  size={16}
                                  color={COLORS.danger}
                                />
                              </TouchableOpacity>
                            )}
                            <Ionicons
                              name="create-outline"
                              size={15}
                              color={COLORS.textMuted}
                            />
                          </View>
                        </View>

                        <Text style={styles.helper}>
                          {tFormat(t.settings.categoryPreview, {
                            given: formatCurrency(sample.disbursedAmount, settings.currencySymbol),
                            total: formatCurrency(sample.totalPayable, settings.currencySymbol),
                            daily: formatCurrency(sample.dailyInstallment, settings.currencySymbol),
                          })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            ) : (
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.label}>{t.settings.categoryNameLabel}</Text>
                <TextInput
                  style={styles.input}
                  value={catName}
                  onChangeText={setCatName}
                  placeholder={t.settings.categoryNamePlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />

                <View style={styles.twoCol}>
                  <View style={styles.col}>
                    <Text style={styles.label}>{t.settings.categoryDaysLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={catTargetDays}
                      onChangeText={setCatTargetDays}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.label}>{t.settings.categoryInterestPercentLabel}</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={catInterestPct}
                      onChangeText={setCatInterestPct}
                    />
                  </View>
                </View>

                <Text style={styles.label}>{t.settings.categoryModeLabel}</Text>
                <View style={{ gap: 8, marginBottom: 12 }}>
                  <TouchableOpacity
                    style={[
                      styles.modeOptionBtn,
                      catInterestMode === 'UPFRONT_DEDUCT' && styles.modeOptionBtnActive,
                    ]}
                    onPress={() => setCatInterestMode('UPFRONT_DEDUCT')}
                  >
                    <Ionicons
                      name={
                        catInterestMode === 'UPFRONT_DEDUCT'
                          ? 'radio-button-on'
                          : 'radio-button-off'
                      }
                      size={18}
                      color={
                        catInterestMode === 'UPFRONT_DEDUCT'
                          ? COLORS.primary
                          : COLORS.textSecondary
                      }
                    />
                    <Text style={styles.modeOptionText}>
                      {t.settings.categoryModeUpfront}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.modeOptionBtn,
                      catInterestMode === 'ADD_ON' && styles.modeOptionBtnActive,
                    ]}
                    onPress={() => setCatInterestMode('ADD_ON')}
                  >
                    <Ionicons
                      name={
                        catInterestMode === 'ADD_ON'
                          ? 'radio-button-on'
                          : 'radio-button-off'
                      }
                      size={18}
                      color={
                        catInterestMode === 'ADD_ON'
                          ? COLORS.primary
                          : COLORS.textSecondary
                      }
                    />
                    <Text style={styles.modeOptionText}>
                      {t.settings.categoryModeAddOn}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.previewBox}>
                  <Text style={styles.previewBoxText}>
                    {tFormat(t.settings.categoryPreview, {
                      given: formatCurrency(previewCategoryCalc.disbursedAmount, settings.currencySymbol),
                      total: formatCurrency(previewCategoryCalc.totalPayable, settings.currencySymbol),
                      daily: formatCurrency(previewCategoryCalc.dailyInstallment, settings.currencySymbol),
                    })}
                  </Text>
                </View>

                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>{t.settings.categoryDefaultBadge}</Text>
                  <Switch
                    value={catSetAsDefault}
                    onValueChange={setCatSetAsDefault}
                    trackColor={{ true: COLORS.primary }}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 12 }]}
                  onPress={handleSaveCategory}
                >
                  <Text style={styles.primaryBtnText}>{t.common.save}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={scheduleModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setScheduleModalVisible(false);
          notifyModalClosed();
        }}
      >
        <View style={styles.backdrop}>
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(20, insets.bottom + 12) },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t.settings.defaultScheduleModalTitle}</Text>
              <TouchableOpacity
                onPress={() => {
                  setScheduleModalVisible(false);
                  notifyModalClosed();
                }}
              >
                <Text style={styles.closeText}>{t.common.close}</Text>
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8, marginBottom: 12 }}>
              <TouchableOpacity
                style={[
                  styles.modeOptionBtn,
                  draftExcludedDays.length === 0 && styles.modeOptionBtnActive,
                ]}
                onPress={() => setDraftExcludedDays([])}
              >
                <Ionicons
                  name={draftExcludedDays.length === 0 ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={draftExcludedDays.length === 0 ? COLORS.primary : COLORS.textSecondary}
                />
                <Text style={styles.modeOptionText}>{t.borrowers.scheduleAllDays}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modeOptionBtn,
                  draftExcludedDays.length === 1 && draftExcludedDays[0] === 0 && styles.modeOptionBtnActive,
                ]}
                onPress={() => setDraftExcludedDays([0])}
              >
                <Ionicons
                  name={
                    draftExcludedDays.length === 1 && draftExcludedDays[0] === 0
                      ? 'radio-button-on'
                      : 'radio-button-off'
                  }
                  size={18}
                  color={
                    draftExcludedDays.length === 1 && draftExcludedDays[0] === 0
                      ? COLORS.primary
                      : COLORS.textSecondary
                  }
                />
                <Text style={styles.modeOptionText}>{t.borrowers.scheduleExcludeSun}</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, { marginTop: 4 }]}
              onPress={handleSaveSchedule}
            >
              <Text style={styles.primaryBtnText}>{t.common.save}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={busyAction === 'signOut'}
        transparent
        animationType="fade"
      >
        <View style={styles.signOutBusyBackdrop}>
          <View style={styles.signOutBusyCard}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.signOutBusyText}>
              {t.settings.signingOutBackupProgress}
            </Text>
          </View>
        </View>
      </Modal>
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
  sectionBlock: {
    marginBottom: 14,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginBottom: 8,
    marginLeft: 4,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  optionIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionIconBadgeDanger: {
    backgroundColor: COLORS.dangerLight,
  },
  optionLabel: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  optionLabelDanger: {
    color: COLORS.danger,
  },
  langOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
  },
  langOptionCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  langOptionText: {
    fontSize: 15,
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
  fullSecondaryBtn: {
    flexDirection: 'row',
    gap: 6,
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
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginRight: 8,
  },
  backupLaunchText: {
    flex: 1,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primary,
  },
  pdfMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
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
  googleAccountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginBottom: 6,
  },
  googleAccountLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.primary,
  },
  googleAccountName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  googleAccountEmail: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  googleAccountEmailSub: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  accountSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  accountSummaryText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  signOutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  signOutBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  editDayChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingBottom: 10,
  },
  editDayChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  editDayChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  editDayChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  editDayChipTextActive: {
    color: COLORS.white,
  },
  editingDayFullName: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 10,
  },
  allDayCard: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: COLORS.bg,
  },
  allDayCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  allDayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  allDayTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  allDayTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  defaultTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  defaultTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.white,
  },
  customTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: COLORS.accentLight,
  },
  customTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.accent,
  },
  allDayMetricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  allDayMetric: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  allDayMetricLabel: {
    fontSize: 10.5,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  allDayMetricValue: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  backupLaunchSubText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  modeOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  modeOptionBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  modeOptionText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  previewBox: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  previewBoxText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  signOutBusyBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  signOutBusyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingHorizontal: 24,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    minWidth: 230,
  },
  signOutBusyText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
});
