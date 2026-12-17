import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { AppSettings } from '../types/domain';
import {
  computeNextPdfReminderDates,
  computePdfReminderContent,
} from '../utils/pdfReminderMath';

export const PDF_NOTIFICATION_CHANNEL_ID = 'daily-vasool-pdf-backup-reminder';
export const PDF_NOTIFICATION_KIND = 'ALL_TIME_PDF_REMINDER';

let handlerConfigured = false;

export function configurePdfNotificationHandler(): void {
  if (handlerConfigured) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  } catch {
    // Native notifications module unavailable in current runtime
  }
}

async function ensureAndroidChannel(language: AppSettings['language']): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(PDF_NOTIFICATION_CHANNEL_ID, {
    name:
      language === 'ta'
        ? 'PDF காப்பு நினைவூட்டல்கள்'
        : 'PDF Backup Reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: 'default',
  });
}

export async function ensurePdfNotificationPermission(
  promptIfNeeded: boolean
): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!promptIfNeeded || !current.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync();
  return Boolean(requested.granted);
}

async function cancelExistingPdfReminders(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const item of scheduled) {
    if (item.content?.data?.kind === PDF_NOTIFICATION_KIND) {
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  }
}

export async function syncPdfBackupNotifications(
  settings: AppSettings,
  promptIfNeeded = false
): Promise<boolean> {
  try {
    configurePdfNotificationHandler();
    await cancelExistingPdfReminders();

    if (!settings.pdfReminderEnabled) {
      return true;
    }

    await ensureAndroidChannel(settings.language);
    const granted = await ensurePdfNotificationPermission(promptIfNeeded);
    if (!granted) {
      return false;
    }

    const triggerDates = computeNextPdfReminderDates(settings.lastAllTimePdfAt);
    for (const date of triggerDates) {
      const { title, body } = computePdfReminderContent(
        settings.language,
        settings.lastAllTimePdfAt,
        date
      );
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: 'default',
          data: {
            kind: PDF_NOTIFICATION_KIND,
            openPdfExport: true,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date,
          channelId: PDF_NOTIFICATION_CHANNEL_ID,
        },
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function sendTestPdfBackupNotification(
  settings: AppSettings
): Promise<boolean> {
  configurePdfNotificationHandler();
  await ensureAndroidChannel(settings.language);
  const granted = await ensurePdfNotificationPermission(true);
  if (!granted) {
    return false;
  }

  const { title, body } = computePdfReminderContent(
    settings.language,
    settings.lastAllTimePdfAt,
    new Date()
  );

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      sound: 'default',
      data: {
        kind: PDF_NOTIFICATION_KIND,
        openPdfExport: true,
      },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 2,
      repeats: false,
      channelId: PDF_NOTIFICATION_CHANNEL_ID,
    },
  });
  return true;
}

export function isPdfBackupNotificationResponse(
  response: Notifications.NotificationResponse | null | undefined
): boolean {
  return response?.notification?.request?.content?.data?.kind === PDF_NOTIFICATION_KIND;
}
