import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText as Text } from './ScaledText';
import { useApp } from '../context/AppContext';
import { hashPin } from '../db/repository';
import { COLORS } from '../theme/colors';
import { formatDisplayUserName } from '../utils/format';
import { UserAvatar } from './UserProfileCard';

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export function PinLockScreen() {
  const { settings, authSession, t, unlockApp } = useApp();
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  const tryBiometric = useCallback(async () => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !enrolled) {
        setBiometricAvailable(false);
        return;
      }
      setBiometricAvailable(true);
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: t.lock.biometricPrompt,
        fallbackLabel: t.lock.biometricFallback,
        disableDeviceFallback: false,
      });
      if (result.success) {
        unlockApp();
      }
    } catch {
      // User cancelled or biometric unavailable; fallback to PIN keypad cleanly
    }
  }, [t.lock.biometricFallback, t.lock.biometricPrompt, unlockApp]);

  useEffect(() => {
    if (settings.biometricEnabled) {
      tryBiometric();
    }
  }, [settings.biometricEnabled, tryBiometric]);

  const handleDigit = async (digit: string) => {
    if (digit === 'del') {
      setPin((prev) => prev.slice(0, -1));
      setErrorMsg('');
      return;
    }
    if (!digit || pin.length >= 4) return;
    const nextPin = pin + digit;
    setPin(nextPin);
    setErrorMsg('');

    if (nextPin.length === 4) {
      if (!settings.pinHash) {
        unlockApp();
        return;
      }
      const hashed = await hashPin(nextPin);
      if (hashed === settings.pinHash) {
        setPin('');
        unlockApp();
      } else {
        setErrorMsg(t.lock.wrongPin);
        setTimeout(() => setPin(''), 250);
      }
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {authSession ? (
          <View style={{ marginBottom: 10 }}>
            <UserAvatar
              name={authSession.name}
              email={authSession.email}
              picture={authSession.picture}
              size={60}
            />
          </View>
        ) : (
          <View style={styles.iconCircle}>
            <Ionicons name="lock-closed" size={32} color={COLORS.primary} />
          </View>
        )}
        <Text style={styles.title}>{t.lock.title}</Text>
        {authSession && (
          <Text
            style={{
              fontSize: 13.5,
              fontWeight: '700',
              color: COLORS.primary,
              marginBottom: 4,
            }}
          >
            {formatDisplayUserName(authSession.name, authSession.email)}
          </Text>
        )}
        <Text style={styles.subtitle}>
          {settings.biometricEnabled ? t.lock.subtitleBio : t.lock.subtitlePin}
        </Text>

        {settings.pinEnabled && (
          <View style={styles.dotsRow}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[styles.dot, idx < pin.length && styles.dotFilled]}
              />
            ))}
          </View>
        )}

        {!!errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
      </View>

      {settings.pinEnabled && (
        <View style={styles.keypad}>
          {KEYPAD.map((key, idx) => {
            if (!key) {
              return <View key={`empty-${idx}`} style={styles.keyEmpty} />;
            }
            return (
              <TouchableOpacity
                key={key}
                style={styles.keyButton}
                onPress={() => handleDigit(key)}
                activeOpacity={0.7}
              >
                {key === 'del' ? (
                  <Ionicons
                    name="backspace-outline"
                    size={26}
                    color={COLORS.textPrimary}
                  />
                ) : (
                  <Text style={styles.keyText}>{key}</Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {(settings.biometricEnabled || biometricAvailable) && (
        <TouchableOpacity style={styles.bioButton} onPress={tryBiometric}>
          <Ionicons name="finger-print" size={22} color={COLORS.white} />
          <Text style={styles.bioButtonText}>{t.lock.unlockBiometric}</Text>
        </TouchableOpacity>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'space-between',
    paddingVertical: 36,
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    marginTop: 24,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 21,
    fontWeight: '700',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginTop: 8,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 28,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.primary,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    backgroundColor: COLORS.primary,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 14,
    textAlign: 'center',
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    maxWidth: 300,
    alignSelf: 'center',
    gap: 16,
  },
  keyButton: {
    width: 78,
    height: 64,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyEmpty: {
    width: 78,
    height: 64,
  },
  keyText: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  bioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
  },
  bioButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
});
