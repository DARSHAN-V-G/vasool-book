import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { AutoSyncStatus, useApp } from '../context/AppContext';
import { GoogleAuthSession } from '../services/googleAuthService';
import { COLORS } from '../theme/colors';
import {
  formatDisplayUserName,
  formatTimestampDate,
  getUserInitials,
} from '../utils/format';
import { AppText as Text } from './ScaledText';

interface AvatarProps {
  name?: string | null;
  email?: string | null;
  picture?: string | null;
  size?: number;
  lightOnDark?: boolean;
}

export function UserAvatar({
  name,
  email,
  picture,
  size = 44,
  lightOnDark = false,
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [picture]);

  const displayName = formatDisplayUserName(name, email);
  const initials = getUserInitials(displayName);
  const cleanPic = (picture || '').trim();

  if (cleanPic && !imgFailed) {
    return (
      <Image
        source={{ uri: cleanPic }}
        onError={() => setImgFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.5,
          borderColor: lightOnDark ? 'rgba(255,255,255,0.45)' : COLORS.primary,
          backgroundColor: COLORS.primaryLight,
        }}
      />
    );
  }

  return (
    <View
      style={[
        styles.avatarFallback,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: lightOnDark ? 'rgba(255,255,255,0.22)' : COLORS.primaryLight,
          borderColor: lightOnDark ? 'rgba(255,255,255,0.45)' : COLORS.primary,
        },
      ]}
    >
      <Text
        style={[
          styles.avatarInitials,
          {
            fontSize: Math.max(12, Math.round(size * 0.38)),
            color: lightOnDark ? COLORS.white : COLORS.primary,
          },
        ]}
      >
        {initials}
      </Text>
    </View>
  );
}

function getSyncPillMeta(
  status: AutoSyncStatus,
  t: ReturnType<typeof useApp>['t']
): {
  label: string;
  bg: string;
  textColor: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  if (status === 'synced') {
    return {
      label: t.settings.syncStatusSynced,
      bg: COLORS.successLight,
      textColor: COLORS.success,
      icon: 'cloud-done-outline',
    };
  }
  if (status === 'syncing') {
    return {
      label: t.settings.syncStatusSyncing,
      bg: COLORS.primaryLight,
      textColor: COLORS.primary,
      icon: 'sync-outline',
    };
  }
  if (status === 'pending') {
    return {
      label: t.settings.syncStatusPending,
      bg: COLORS.warningLight,
      textColor: COLORS.warning,
      icon: 'cloud-upload-outline',
    };
  }
  if (status === 'error') {
    return {
      label: t.settings.syncStatusError,
      bg: COLORS.dangerLight,
      textColor: COLORS.danger,
      icon: 'alert-circle-outline',
    };
  }
  return {
    label: t.settings.syncStatusOffline,
    bg: COLORS.surfaceMuted,
    textColor: COLORS.textSecondary,
    icon: 'phone-portrait-outline',
  };
}

interface ProfileCardProps {
  session: GoogleAuthSession | null;
  onPress?: () => void;
  onOpenBackup?: () => void;
  onSignOut?: () => void;
}

export function UserProfileCard({
  session,
  onPress,
  onOpenBackup,
  onSignOut,
}: ProfileCardProps) {
  const { settings, autoSyncStatus, pendingSyncCount, t } = useApp();
  const displayName = formatDisplayUserName(session?.name, session?.email);
  const email = (session?.email || settings.backupEmail || '').trim();
  const syncMeta = getSyncPillMeta(autoSyncStatus, t);
  const syncLabel =
    autoSyncStatus === 'pending' && pendingSyncCount > 0
      ? `${syncMeta.label} (${pendingSyncCount})`
      : syncMeta.label;

  const cardBody = (
    <>
      <View style={styles.topRow}>
        <UserAvatar
          name={session?.name}
          email={email}
          picture={session?.picture}
          size={52}
        />
        <View style={styles.infoCol}>
          <Text style={styles.nameText} numberOfLines={1}>
            {displayName}
          </Text>
          {Boolean(email) && (
            <Text style={styles.emailText} numberOfLines={1}>
              {email}
            </Text>
          )}
          <View style={styles.pillRow}>
            <View style={[styles.syncPill, { backgroundColor: syncMeta.bg }]}>
              <Ionicons name={syncMeta.icon} size={12} color={syncMeta.textColor} />
              <Text style={[styles.syncPillText, { color: syncMeta.textColor }]}>
                {syncLabel}
              </Text>
            </View>
          </View>
        </View>
        {onPress && (
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        )}
      </View>

      {(!onPress || Boolean(onOpenBackup || onSignOut)) && (
        <Text style={styles.lastBackupText}>
          {t.settings.lastBackupLabel}{' '}
          {settings.lastBackupAt
            ? formatTimestampDate(settings.lastBackupAt)
            : t.settings.neverBackedUp}
        </Text>
      )}

      {(onOpenBackup || onSignOut) && (
        <View style={styles.actionsRow}>
          {onOpenBackup && (
            <TouchableOpacity style={styles.backupBtn} onPress={onOpenBackup}>
              <Ionicons name="cloud-outline" size={15} color={COLORS.primary} />
              <Text style={styles.backupBtnText}>
                {t.settings.openBackupModalBtn}
              </Text>
            </TouchableOpacity>
          )}
          {onSignOut && (
            <TouchableOpacity style={styles.signOutBtn} onPress={onSignOut}>
              <Ionicons name="log-out-outline" size={15} color={COLORS.danger} />
              <Text style={styles.signOutBtnText}>
                {t.settings.googleSignOutBtn}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.82}
        onPress={onPress}
      >
        {cardBody}
      </TouchableOpacity>
    );
  }

  return <View style={styles.card}>{cardBody}</View>;
}

const styles = StyleSheet.create({
  avatarFallback: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontWeight: '800',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
  },
  nameText: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  emailText: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  pillRow: {
    flexDirection: 'row',
    marginTop: 6,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
  },
  syncPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  lastBackupText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  backupBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  backupBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
    flexShrink: 1,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.dangerLight,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  signOutBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.danger,
  },
});
