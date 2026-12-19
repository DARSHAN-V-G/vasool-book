import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from '../components/ScaledText';
import { useApp } from '../context/AppContext';
import { getSettings, hashPin } from '../db/repository';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { tFormat } from '../i18n';
import {
  checkLatestCloudBackupSummary,
  restoreLatestFromMongo,
} from '../services/backupService';
import { DailyAccessBlockedError } from '../services/googleAuthService';
import { COLORS } from '../theme/colors';
import { AppLanguage, WeekdayIndex } from '../types/domain';
import { formatCurrency, getWeekdayName, WEEKDAY_INDICES } from '../utils/format';
import { calculateDcLoanFromCategory } from '../utils/loanMath';

type OnboardingStage = 'GOOGLE_SIGN_IN' | 'DEFAULTS_SETUP' | 'LOCK_SETUP';
type SchedulePreset = 'ALL_7' | 'NO_SUN' | 'CUSTOM';

export function GoogleAuthScreen() {
  const {
    settings,
    categories,
    t,
    signInWithGoogle,
    updateAppSettings,
    refreshAll,
    completeStartupAuth,
  } = useApp();

  const [stage, setStage] = useState<OnboardingStage>('GOOGLE_SIGN_IN');
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');

  // First-login defaults wizard state
  const [draftLang, setDraftLang] = useState<AppLanguage>(settings.language);
  const [schedulePreset, setSchedulePreset] = useState<SchedulePreset>(() => {
    if (settings.defaultExcludedDays.length === 1 && settings.defaultExcludedDays[0] === 0) {
      return 'NO_SUN';
    }
    return settings.defaultExcludedDays.length > 0 ? 'CUSTOM' : 'ALL_7';
  });
  const [customExcludedDays, setCustomExcludedDays] = useState<WeekdayIndex[]>(
    settings.defaultExcludedDays.length > 0 ? settings.defaultExcludedDays : [0]
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    settings.defaultCategoryId || 'dc_100'
  );

  // Lock setup state
  const [pinInput, setPinInput] = useState('');
  const [enableBiometric, setEnableBiometric] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);

  const keyboardHeight = useAndroidKeyboardHeight();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const scrollToBottomSoon = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  useEffect(() => {
    if (keyboardHeight > 0 && stage === 'LOCK_SETUP') {
      scrollToBottomSoon();
    }
  }, [keyboardHeight, stage]);

  useEffect(() => {
    let active = true;
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ])
      .then(([hasHw, enrolled]) => {
        if (active) {
          setBiometricSupported(Boolean(hasHw && enrolled));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleLanguageChange = (lang: AppLanguage) => {
    setDraftLang(lang);
    void updateAppSettings({ language: lang });
  };

  const toggleCustomDay = (dow: WeekdayIndex) => {
    setCustomExcludedDays((prev) => {
      if (prev.includes(dow)) {
        return prev.filter((d) => d !== dow);
      }
      if (prev.length >= 6) return prev;
      return [...prev, dow].sort((a, b) => a - b);
    });
  };

  const proceedAfterSignIn = async (restoredFromBackup: boolean) => {
    const latestSettings = await getSettings();
    if (!restoredFromBackup && !latestSettings.hasCompletedSetup) {
      setDraftLang(latestSettings.language);
      setSelectedCategoryId(latestSettings.defaultCategoryId || 'dc_100');
      setStage('DEFAULTS_SETUP');
      return;
    }

    if (!latestSettings.hasCompletedSetup) {
      await updateAppSettings({ hasCompletedSetup: true });
    }

    if (!latestSettings.pinEnabled && !latestSettings.biometricEnabled) {
      setStage('LOCK_SETUP');
    } else {
      completeStartupAuth();
    }
  };

  const handleGoogleLogin = async () => {
    const internalUrl = (settings.backupServerUrl || 'https://vasool-book.onrender.com').trim();
    try {
      setBusy(true);
      setStatusLabel(t.auth.signingIn);
      const outcome = await signInWithGoogle(internalUrl);
      if (outcome.cancelled) {
        return;
      }

      // Automatically fetch & restore Daily Vasool Book cloud backup if one exists
      let restoredFromBackup = false;
      setStatusLabel(t.auth.restoringBackupStatus);
      try {
        const latest = await checkLatestCloudBackupSummary({
          ...settings,
          backupServerUrl: internalUrl,
          backupEmail: outcome.session.email,
        });
        if (latest) {
          const restored = await restoreLatestFromMongo(
            { ...settings, backupServerUrl: internalUrl },
            latest._id
          );
          await updateAppSettings({ hasCompletedSetup: true });
          await refreshAll();
          restoredFromBackup = true;
          Alert.alert(
            t.common.success,
            tFormat(t.auth.autoRestoredSuccess, {
              borrowers: restored.borrowers,
              loans: restored.loans,
            })
          );
        }
      } catch (restoreErr) {
        Alert.alert(t.common.error, (restoreErr as Error).message);
      }

      await proceedAfterSignIn(restoredFromBackup);
    } catch (err) {
      if (err instanceof DailyAccessBlockedError) {
        Alert.alert(t.auth.accessDeniedTitle, t.auth.accessDeniedBody);
      } else {
        Alert.alert(t.common.error, (err as Error).message);
      }
    } finally {
      setBusy(false);
      setStatusLabel('');
    }
  };

  const handleSaveDefaultsAndContinue = async () => {
    const resolvedExcluded: WeekdayIndex[] =
      schedulePreset === 'ALL_7'
        ? []
        : schedulePreset === 'NO_SUN'
          ? [0]
          : customExcludedDays;

    try {
      setBusy(true);
      await updateAppSettings({
        language: draftLang,
        defaultExcludedDays: resolvedExcluded,
        defaultCategoryId: selectedCategoryId || 'dc_100',
      });
      if (!settings.pinEnabled && !settings.biometricEnabled) {
        setStage('LOCK_SETUP');
      } else {
        await updateAppSettings({ hasCompletedSetup: true });
        completeStartupAuth();
      }
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSavePinAndLock = async () => {
    if (!/^\d{4}$/.test(pinInput.trim())) {
      Alert.alert(t.common.error, t.settings.pinInvalid);
      return;
    }
    try {
      setBusy(true);
      const hashed = await hashPin(pinInput.trim());
      await updateAppSettings({
        pinHash: hashed,
        pinEnabled: true,
        biometricEnabled: biometricSupported ? enableBiometric : false,
        hasCompletedSetup: true,
      });
      completeStartupAuth();
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSkipLock = async () => {
    await updateAppSettings({ hasCompletedSetup: true });
    completeStartupAuth();
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={[
          { flex: 1 },
          keyboardHeight > 0 && { paddingBottom: keyboardHeight },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          horizontal={false}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.langSwitchRow}>
            <TouchableOpacity
              style={[
                styles.langChip,
                settings.language === 'en' && styles.langChipActive,
              ]}
              onPress={() => handleLanguageChange('en')}
            >
              <Text
                style={[
                  styles.langChipText,
                  settings.language === 'en' && styles.langChipTextActive,
                ]}
              >
                EN
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.langChip,
                settings.language === 'ta' && styles.langChipActive,
              ]}
              onPress={() => handleLanguageChange('ta')}
            >
              <Text
                style={[
                  styles.langChipText,
                  settings.language === 'ta' && styles.langChipTextActive,
                ]}
              >
                தமிழ்
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <View style={styles.iconBadge}>
              <Ionicons
                name={
                  stage === 'DEFAULTS_SETUP'
                    ? 'options-outline'
                    : stage === 'LOCK_SETUP'
                      ? 'shield-checkmark-outline'
                      : 'logo-google'
                }
                size={34}
                color={COLORS.primary}
              />
            </View>

            {stage === 'GOOGLE_SIGN_IN' && (
              <>
                <Text style={styles.title}>{t.auth.welcomeTitle}</Text>
                <Text style={styles.subtitle}>{t.auth.welcomeSubtitle}</Text>

                {Boolean(settings.backupEmail) && (
                  <View style={styles.infoBanner}>
                    <Ionicons
                      name="information-circle-outline"
                      size={18}
                      color={COLORS.primary}
                    />
                    <Text style={styles.infoBannerText}>
                      {tFormat(t.auth.previousEmailHint, {
                        email: settings.backupEmail,
                      })}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={styles.googlePrimaryBtn}
                  onPress={handleGoogleLogin}
                  disabled={busy}
                >
                  {busy ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingHorizontal: 10,
                      }}
                    >
                      <ActivityIndicator color={COLORS.white} />
                      {Boolean(statusLabel) && (
                        <Text
                          style={[styles.googlePrimaryText, { flexShrink: 1 }]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                        >
                          {statusLabel}
                        </Text>
                      )}
                    </View>
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={20} color={COLORS.white} />
                      <Text style={styles.googlePrimaryText}>
                        {t.auth.continueWithGoogle}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            {stage === 'DEFAULTS_SETUP' && (
              <>
                <View style={styles.stepPill}>
                  <Text style={styles.stepPillText}>
                    {tFormat(t.auth.setupStepBadge, { step: 1, total: 2 })}
                  </Text>
                </View>
                <Text style={styles.title}>{t.auth.setupDefaultsTitle}</Text>
                <Text style={styles.subtitle}>{t.auth.setupDefaultsSubtitle}</Text>

                <Text style={styles.inputLabel}>{t.auth.setupScheduleTitle}</Text>
                <View style={{ gap: 8, marginBottom: 12 }}>
                  {(
                    [
                      { key: 'ALL_7', label: t.borrowers.scheduleAllDays },
                      { key: 'NO_SUN', label: t.borrowers.scheduleExcludeSun },
                      { key: 'CUSTOM', label: t.borrowers.scheduleCustomOff },
                    ] as { key: SchedulePreset; label: string }[]
                  ).map((opt) => {
                    const active = schedulePreset === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.optionCard, active && styles.optionCardActive]}
                        onPress={() => setSchedulePreset(opt.key)}
                      >
                        <Ionicons
                          name={active ? 'radio-button-on' : 'radio-button-off'}
                          size={18}
                          color={active ? COLORS.primary : COLORS.textMuted}
                        />
                        <Text
                          style={[
                            styles.optionCardText,
                            active && styles.optionCardTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {schedulePreset === 'CUSTOM' && (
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

                <Text style={styles.inputLabel}>{t.auth.setupCategoryTitle}</Text>
                <View style={{ gap: 8, marginBottom: 16 }}>
                  {categories.map((cat) => {
                    const active = selectedCategoryId === cat.id;
                    const sample = calculateDcLoanFromCategory({
                      requestedAmount: 10000,
                      targetDays: cat.targetDays,
                      interestMode: cat.interestMode,
                      interestPercent: cat.interestPercent,
                    });
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        style={[styles.schemeCard, active && styles.optionCardActive]}
                        onPress={() => setSelectedCategoryId(cat.id)}
                      >
                        <View style={styles.schemeTopRow}>
                          <Text
                            style={[
                              styles.optionCardText,
                              active && styles.optionCardTextActive,
                            ]}
                          >
                            {cat.name}
                          </Text>
                          <Ionicons
                            name={active ? 'checkmark-circle' : 'ellipse-outline'}
                            size={18}
                            color={active ? COLORS.primary : COLORS.textMuted}
                          />
                        </View>
                        <Text style={styles.schemeSubText}>
                          {tFormat(t.settings.categoryPreview, {
                            given: formatCurrency(sample.disbursedAmount, settings.currencySymbol),
                            total: formatCurrency(sample.totalPayable, settings.currencySymbol),
                            daily: formatCurrency(sample.dailyInstallment, settings.currencySymbol),
                          })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TouchableOpacity
                  style={styles.googlePrimaryBtn}
                  onPress={handleSaveDefaultsAndContinue}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <Text style={styles.googlePrimaryText}>
                      {t.auth.saveDefaultsContinueBtn}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            )}

            {stage === 'LOCK_SETUP' && (
              <>
                <View style={styles.stepPill}>
                  <Text style={styles.stepPillText}>
                    {tFormat(t.auth.setupStepBadge, { step: 2, total: 2 })}
                  </Text>
                </View>
                <Text style={styles.title}>{t.auth.setupLockTitle}</Text>
                <Text style={styles.subtitle}>{t.auth.setupLockSubtitle}</Text>

                <Text style={styles.inputLabel}>{t.settings.pinToggleLabel}</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="number-pad"
                  maxLength={4}
                  secureTextEntry
                  value={pinInput}
                  onChangeText={setPinInput}
                  onFocus={scrollToBottomSoon}
                  placeholder={t.settings.setPinPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                />

                {biometricSupported && (
                  <View style={styles.switchRow}>
                    <Text style={styles.switchLabel}>
                      {t.auth.enableBiometricLabel}
                    </Text>
                    <Switch
                      value={enableBiometric}
                      onValueChange={setEnableBiometric}
                      trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
                      thumbColor={enableBiometric ? COLORS.primary : COLORS.surface}
                    />
                  </View>
                )}

                <TouchableOpacity
                  style={styles.googlePrimaryBtn}
                  onPress={handleSavePinAndLock}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <Text style={styles.googlePrimaryText}>
                      {t.auth.saveLockBtn}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.skipLink}
                  onPress={handleSkipLock}
                  disabled={busy}
                >
                  <Text style={styles.skipLinkText}>{t.auth.skipLockBtn}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    overflow: 'hidden',
  },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    justifyContent: 'center',
    padding: 20,
  },
  langSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginBottom: 16,
  },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  langChipActive: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  langChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  langChipTextActive: {
    color: COLORS.primary,
  },
  card: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  iconBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.primaryLight,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  stepPill: {
    alignSelf: 'center',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 8,
  },
  stepPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 18,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 16,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '600',
  },
  googlePrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 4,
  },
  googlePrimaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.white,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  optionCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  optionCardText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  optionCardTextActive: {
    color: COLORS.primary,
  },
  schemeCard: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  schemeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  schemeSubText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  customDaysBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    marginBottom: 14,
  },
  customDaysHint: {
    fontSize: 12,
    color: COLORS.textMuted,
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
    borderRadius: 14,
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
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  weekdayChipTextSkipped: {
    color: COLORS.warning,
  },
  inputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.bg,
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingVertical: 4,
  },
  switchLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
    paddingRight: 8,
  },
  skipLink: {
    alignItems: 'center',
    marginTop: 14,
    paddingVertical: 8,
  },
  skipLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
});
