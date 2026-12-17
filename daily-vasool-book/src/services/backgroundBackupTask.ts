import { runAutoBackupIfNeeded } from './backupService';

export const BACKGROUND_BACKUP_TASK = 'DAILY_VASOOL_BACKGROUND_BACKUP';
export const AUTO_BACKUP_INTERVAL_MINUTES = 15;
export const AUTO_BACKUP_INTERVAL_MS = AUTO_BACKUP_INTERVAL_MINUTES * 60 * 1000;

type TaskManagerModule = typeof import('expo-task-manager');
type BackgroundTaskModule = typeof import('expo-background-task');

function getTaskManager(): TaskManagerModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-task-manager') as TaskManagerModule;
  } catch (err) {
    console.warn('expo-task-manager unavailable:', err);
    return null;
  }
}

function getBackgroundTask(): BackgroundTaskModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-background-task') as BackgroundTaskModule;
  } catch (err) {
    console.warn('expo-background-task unavailable:', err);
    return null;
  }
}

try {
  const TaskManager = getTaskManager();
  if (TaskManager && !TaskManager.isTaskDefined(BACKGROUND_BACKUP_TASK)) {
    TaskManager.defineTask(BACKGROUND_BACKUP_TASK, async () => {
      const BackgroundTask = getBackgroundTask();
      const result = await runAutoBackupIfNeeded('Auto-backup (background 15m)');
      if (!BackgroundTask) return;
      if (result.reason === 'error') {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
      return BackgroundTask.BackgroundTaskResult.Success;
    });
  }
} catch (err) {
  console.warn('Failed to define background backup task:', err);
}

export async function registerBackgroundBackupTask(): Promise<void> {
  try {
    const TaskManager = getTaskManager();
    const BackgroundTask = getBackgroundTask();
    if (!TaskManager || !BackgroundTask) {
      return;
    }
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
      return;
    }
    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_BACKUP_TASK
    );
    if (!alreadyRegistered) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_BACKUP_TASK, {
        minimumInterval: AUTO_BACKUP_INTERVAL_MINUTES,
      });
    }
  } catch (err) {
    console.warn('Background backup registration skipped:', err);
  }
}
