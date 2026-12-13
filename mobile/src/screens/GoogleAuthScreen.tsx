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
import { hashPin } from '../db/repository';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { tFormat } from '../i18n';
import {
  checkLatestCloudBackupSummary,
  CloudSnapshotSummary,
  restoreLatestFromMongo,
} from '../services/backupService';
import { COLORS } from '../theme/colors';
import { formatTimestampDate } from '../utils/format';

type OnboardingStage = 'GOOGLE_SIGN_IN' | 'RESTORE_OFFER' | 'LOCK_SETUP';

export function GoogleAuthScreen() {
  const {
    settings,
    t,
    borrowers,
    loans,
    signInWithGoogle,
    updateAppSettings,
    refreshAll,
    completeStartupAuth,
  } = useApp();

  const [stage, setStage] = useState<OnboardingStage>('GOOGLE_SIGN_IN');
  const [serverUrl, setServerUrl] = useState(settings.backupServerUrl);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [busy, setBusy] = useState(false);

  const [foundSnapshot, setFoundSnapshot] = useState<CloudSnapshotSummary | null>(null);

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
    if (keyboardHeight > 0 && (showServerConfig || stage === 'LOCK_SETUP')) {
      scrollToBottomSoon();
    }
  }, [keyboardHeight, showServerConfig, stage]);

  useEffect(() => {
    setServerUrl(settings.backupServerUrl);
  }, [settings.backupServerUrl]);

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

  const proceedToLockOrApp = () => {
    if (!settings.pinEnabled && !settings.biometricEnabled) {
      setStage('LOCK_SETUP');
    } else {
      completeStartupAuth();
    }
  };

  const handleGoogleLogin = async () => {
    const cleanUrl = serverUrl.trim();
    if (!cleanUrl) {
      Alert.alert(t.common.error, t.settings.serverUrlLabel);
      return;
    }

    try {
      setBusy(true);
      await updateAppSettings({ backupServerUrl: cleanUrl });
      const outcome = await signInWithGoogle(cleanUrl);
      if (outcome.cancelled) {
        return;
      }

      // Only offer one-tap cloud restore if this phone currently has zero local data
      const isEmptyLocal = borrowers.length === 0 && loans.length === 0;
      if (isEmptyLocal) {
        try {
          const latest = await checkLatestCloudBackupSummary({
            ...settings,
            backupServerUrl: cleanUrl,
            backupEmail: outcome.session.email,
          });
          if (latest) {
            setFoundSnapshot(latest);
            setStage('RESTORE_OFFER');
            return;
          }
        } catch {
          // Ignore cloud check failure; continue seamlessly
        }
      }

      proceedToLockOrApp();
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFoundBackup = async () => {
    if (!foundSnapshot) {
      proceedToLockOrApp();
      return;
    }
    try {
      setBusy(true);
      const restored = await restoreLatestFromMongo(
        { ...settings, backupServerUrl: serverUrl.trim() },
        foundSnapshot._id
      );
      await refreshAll();
      Alert.alert(
        t.common.success,
        tFormat(t.settings.restoreSuccess, {
          borrowers: restored.borrowers,
          loans: restored.loans,
        })
      );
      proceedToLockOrApp();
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
      });
      completeStartupAuth();
    } catch (err) {
      Alert.alert(t.common.error, (err as Error).message);
    } finally {
      setBusy(false);
    }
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
              onPress={() => updateAppSettings({ language: 'en' })}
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
              onPress={() => updateAppSettings({ language: 'ta' })}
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
                  stage === 'LOCK_SETUP'
                    ? 'shield-checkmark-outline'
                    : stage === 'RESTORE_OFFER'
                      ? 'cloud-download-outline'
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
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={20} color={COLORS.white} />
                      <Text style={styles.googlePrimaryText}>
                        {t.auth.continueWithGoogle}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.serverToggleBtn}
                  onPress={() => setShowServerConfig((v) => !v)}
                >
                  <Ionicons
                    name="server-outline"
                    size={16}
                    color={COLORS.textSecondary}
                  />
                  <Text style={styles.serverToggleText}>
                    {t.auth.serverOptionsToggle}
                  </Text>
                  <Ionicons
                    name={showServerConfig ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={COLORS.textSecondary}
                  />
                </TouchableOpacity>

                {showServerConfig && (
                  <View style={styles.serverBox}>
                    <Text style={styles.inputLabel}>{t.settings.serverUrlLabel}</Text>
                    <TextInput
                      style={styles.input}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      returnKeyType="done"
                      value={serverUrl}
                      onChangeText={setServerUrl}
                      onFocus={scrollToBottomSoon}
                      placeholder={t.settings.serverUrlPlaceholder}
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                )}

                <TouchableOpacity
                  style={styles.skipLink}
                  onPress={completeStartupAuth}
                  disabled={busy}
                >
                  <Text style={styles.skipLinkText}>{t.auth.continueOffline}</Text>
                </TouchableOpacity>
              </>
            )}

            {stage === 'RESTORE_OFFER' && foundSnapshot && (
              <>
                <Text style={styles.title}>{t.auth.restoreFoundTitle}</Text>
                <Text style={styles.subtitle}>
                  {tFormat(t.auth.restoreFoundBody, {
                    date: formatTimestampDate(
                      foundSnapshot.createdAt || foundSnapshot.clientTimestamp
                    ),
                    borrowers: foundSnapshot.stats?.borrowerCount ?? 0,
                    loans: foundSnapshot.stats?.totalLoanCount ?? 0,
                  })}
                </Text>

                <TouchableOpacity
                  style={styles.googlePrimaryBtn}
                  onPress={handleRestoreFoundBackup}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <Text style={styles.googlePrimaryText}>
                      {t.auth.restoreNowBtn}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.skipLink}
                  onPress={proceedToLockOrApp}
                  disabled={busy}
                >
                  <Text style={styles.skipLinkText}>{t.auth.startFreshBtn}</Text>
                </TouchableOpacity>
              </>
            )}

            {stage === 'LOCK_SETUP' && (
              <>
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
                      {t.auth.saveLockContinueBtn}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.skipLink}
                  onPress={completeStartupAuth}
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
    marginBottom: 16,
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
  serverToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 16,
    paddingVertical: 6,
  },
  serverToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  serverBox: {
    width: '100%',
    marginTop: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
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
    marginTop: 16,
    paddingVertical: 8,
  },
  skipLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
});
