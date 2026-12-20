import {
  ackOutboxMutations,
  applyIncomingSyncChanges,
  exportFullBackupPayload,
  getOutboxCount,
  getSettings,
  listOutboxMutations,
  recordOutboxErrors,
  updateSettings,
} from '../db/repository';
import { AppSettings, SyncRemoteChange } from '../types/domain';
import { getAutoDeviceName } from '../utils/deviceInfo';
import { filterExternalSyncChanges } from '../utils/syncMath';
import {
  isInternetOnlineAsync,
  isValidBackupEmail,
  resetServerSyncEpoch,
} from './backupService';
import {
  clearStoredAuthSession,
  getStoredAuthSession,
} from './googleAuthService';
import { sendDataSyncedNotification } from './pdfNotificationService';

export type SyncRunReason =
  | 'synced'
  | 'up_to_date'
  | 'offline'
  | 'unconfigured'
  | 'error';

export interface SyncRunResult {
  ok: boolean;
  reason: SyncRunReason;
  pushedCount: number;
  pulledCount: number;
  appliedCount: number;
  conflictCount: number;
  sourceDeviceNames: string[];
  pendingCount: number;
  syncEpoch: number;
  latestSeq: number;
  error?: string;
}

let syncInFlight: Promise<SyncRunResult> | null = null;
let queuedForceSync = false;

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 20000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function executeDeltaSync(trigger: string): Promise<SyncRunResult> {
  let settings = await getSettings();
  const base = normalizeServerUrl(settings.backupServerUrl);
  const session = await getStoredAuthSession();

  if (!base || !session?.token || !isValidBackupEmail(session.email)) {
    const pendingCount = await getOutboxCount();
    return {
      ok: false,
      reason: 'unconfigured',
      pushedCount: 0,
      pulledCount: 0,
      appliedCount: 0,
      conflictCount: 0,
      sourceDeviceNames: [],
      pendingCount,
      syncEpoch: settings.syncEpoch || 1,
      latestSeq: settings.lastSyncedSeq || 0,
    };
  }

  const online = await isInternetOnlineAsync();
  if (!online) {
    const pendingCount = await getOutboxCount();
    return {
      ok: false,
      reason: 'offline',
      pushedCount: 0,
      pulledCount: 0,
      appliedCount: 0,
      conflictCount: 0,
      sourceDeviceNames: [],
      pendingCount,
      syncEpoch: settings.syncEpoch || 1,
      latestSeq: settings.lastSyncedSeq || 0,
    };
  }

  const deviceName = settings.deviceName?.trim() || getAutoDeviceName();
  if (!settings.deviceName?.trim()) {
    settings = await updateSettings({ deviceName });
  }

  let currentEpoch = Math.max(1, Number(settings.syncEpoch ?? 1));
  let currentSeq = Math.max(0, Number(settings.lastSyncedSeq ?? 0));
  let pushedCount = 0;
  let pulledCount = 0;
  let appliedCount = 0;
  let conflictCount = 0;
  const externalDeviceNameSet = new Set<string>();
  let externalChangeCount = 0;
  let resetHandled = false;

  // Paginate until both local outbox is drained and server hasMore === false.
  for (let page = 0; page < 50; page++) {
    const outboxBatch = await listOutboxMutations(100);
    const mutations = outboxBatch.map((item) => ({
      mutationId: item.mutationId,
      entityType: item.entityType,
      entityId: item.entityId,
      action: item.action,
      payload: safeParseJsonObject(item.payloadJson),
      createdAt: item.createdAt,
    }));

    const sentIds = mutations.map((m) => m.mutationId);
    let res: Response;
    try {
      res = await fetchWithTimeout(
        `${base}/api/sync`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            appType: 'daily',
            deviceId: settings.deviceId || '',
            deviceName,
            syncEpoch: currentEpoch,
            sinceSeq: currentSeq,
            mutations,
          }),
        },
        25000
      );
    } catch (err) {
      if (sentIds.length > 0) {
        await recordOutboxErrors(
          sentIds,
          err instanceof Error ? err.message : 'Network error'
        );
      }
      throw err;
    }

    if (res.status === 401 || res.status === 403) {
      await clearStoredAuthSession();
    }

    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || `Sync failed (${res.status})`;
      if (sentIds.length > 0) {
        await recordOutboxErrors(sentIds, msg);
      }
      throw new Error(msg);
    }

    const ackedIds: string[] = Array.isArray(json.ackedMutationIds)
      ? json.ackedMutationIds
      : [];
    if (ackedIds.length > 0) {
      await ackOutboxMutations(ackedIds);
      pushedCount += ackedIds.length;
    }

    const resetRequired = Boolean(json.resetRequired);
    const nextEpoch = Math.max(1, Number(json.syncEpoch ?? currentEpoch));
    const nextSeq = Math.max(0, Number(json.latestSeq ?? currentSeq));
    const remoteChanges: SyncRemoteChange[] = Array.isArray(json.changes)
      ? json.changes
      : [];

    pulledCount += remoteChanges.length;
    const { externalChanges, sourceDeviceNames } = filterExternalSyncChanges(
      remoteChanges,
      settings.deviceId || ''
    );
    externalChangeCount += externalChanges.length;
    for (const dName of sourceDeviceNames) {
      externalDeviceNameSet.add(dName);
    }

    const replaceSnapshotBeforeApply = resetRequired && !resetHandled;
    if (replaceSnapshotBeforeApply) {
      resetHandled = true;
    }

    // Apply all remote changes (on resetRequired, wipes local cache first and applies all epoch records).
    // Note: if only our own echoed mutations came back and no reset occurred, only advance cursor.
    if (replaceSnapshotBeforeApply || externalChanges.length > 0) {
      const mergeResult = await applyIncomingSyncChanges({
        changes: replaceSnapshotBeforeApply ? remoteChanges : externalChanges,
        nextSeq,
        syncEpoch: nextEpoch,
        replaceSnapshotBeforeApply,
        currencySymbol: settings.currencySymbol || '₹',
      });
      appliedCount += mergeResult.appliedCount;
      conflictCount += mergeResult.conflictCount;
    } else if (nextSeq !== currentSeq || nextEpoch !== currentEpoch) {
      await updateSettings({
        syncEpoch: nextEpoch,
        lastSyncedSeq: nextSeq,
        lastBackupAt: new Date().toISOString(),
      });
    }

    currentEpoch = nextEpoch;
    currentSeq = nextSeq;

    // Upgrade migration: server has 0 sync records yet, outbox was empty, and local SQLite already has records.
    if (
      page === 0 &&
      !resetRequired &&
      currentSeq === 0 &&
      mutations.length === 0 &&
      remoteChanges.length === 0
    ) {
      const snapshot = await exportFullBackupPayload();
      const hasLocalData =
        snapshot.data.borrowers.length > 0 ||
        snapshot.data.loans.length > 0 ||
        snapshot.data.transactions.length > 0;
      if (hasLocalData) {
        const seeded = await resetServerSyncEpoch(settings, snapshot.data);
        currentEpoch = seeded.syncEpoch;
        currentSeq = seeded.latestSeq;
        pushedCount +=
          snapshot.data.borrowers.length +
          snapshot.data.loans.length +
          snapshot.data.transactions.length;
        break;
      }
    }

    const remainingOutbox = await getOutboxCount();
    const hasMore = Boolean(json.hasMore);
    if (remainingOutbox === 0 && !hasMore && !resetRequired) {
      break;
    }
    if (resetRequired && !hasMore) {
      break;
    }
  }

  const finalPending = await getOutboxCount();
  const sourceDeviceNames = Array.from(externalDeviceNameSet);

  // Fire local push notification when another device sent changes (skip during first-time login restore/sync).
  if (
    externalChangeCount > 0 &&
    trigger !== 'login' &&
    trigger !== 'restore'
  ) {
    await sendDataSyncedNotification({
      deviceNames: sourceDeviceNames,
      changeCount: externalChangeCount,
      language: settings.language,
    });
  }

  const didWork = pushedCount > 0 || externalChangeCount > 0 || resetHandled;
  return {
    ok: true,
    reason: didWork ? 'synced' : 'up_to_date',
    pushedCount,
    pulledCount,
    appliedCount,
    conflictCount,
    sourceDeviceNames,
    pendingCount: finalPending,
    syncEpoch: currentEpoch,
    latestSeq: currentSeq,
  };
}

export async function runDeltaSync(trigger = 'manual'): Promise<SyncRunResult> {
  if (syncInFlight) {
    queuedForceSync = true;
    return syncInFlight;
  }

  const runLoop = async (): Promise<SyncRunResult> => {
    let lastResult: SyncRunResult | null = null;
    do {
      queuedForceSync = false;
      try {
        lastResult = await executeDeltaSync(trigger);
      } catch (err) {
        const settings = await getSettings();
        const pendingCount = await getOutboxCount();
        lastResult = {
          ok: false,
          reason: 'error',
          pushedCount: 0,
          pulledCount: 0,
          appliedCount: 0,
          conflictCount: 0,
          sourceDeviceNames: [],
          pendingCount,
          syncEpoch: settings.syncEpoch || 1,
          latestSeq: settings.lastSyncedSeq || 0,
          error: err instanceof Error ? err.message : 'Sync failed',
        };
        break;
      }
    } while (queuedForceSync);

    return lastResult!;
  };

  syncInFlight = runLoop().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
