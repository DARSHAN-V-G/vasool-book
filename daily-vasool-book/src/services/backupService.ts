import {
  exportFullBackupPayload,
  getSettings,
  restoreFromBackupPayload,
  updateSettings,
} from '../db/repository';
import { getAutoDeviceName } from '../utils/deviceInfo';

type NetInfoLib = typeof import('@react-native-community/netinfo').default;

function getNetInfo(): NetInfoLib | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-community/netinfo');
    return (mod?.default || mod) as NetInfoLib;
  } catch (err) {
    console.warn('NetInfo native module unavailable:', err);
    return null;
  }
}

export async function isInternetOnlineAsync(): Promise<boolean> {
  const NetInfo = getNetInfo();
  if (!NetInfo) {
    return true;
  }
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected) && state.isInternetReachable !== false;
  } catch {
    return true;
  }
}

export function subscribeToReconnect(onReconnect: () => void): () => void {
  const NetInfo = getNetInfo();
  if (!NetInfo) {
    return () => {};
  }
  try {
    let wasOnline: boolean | null = null;
    return NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected) && state.isInternetReachable !== false;
      if (online && wasOnline === false) {
        onReconnect();
      }
      wasOnline = online;
    });
  } catch {
    return () => {};
  }
}
import { AppSettings, BackupPayload } from '../types/domain';
import {
  clearStoredAuthSession,
  getStoredAuthSession,
} from './googleAuthService';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CloudSnapshotSummary {
  _id: string;
  email?: string;
  userName?: string;
  clientTimestamp: string;
  createdAt: string;
  note?: string;
  stats: {
    borrowerCount: number;
    activeLoanCount: number;
    totalLoanCount: number;
    transactionCount: number;
    totalOutstanding: number;
  };
}

export type AutoBackupRunReason =
  | 'synced'
  | 'up_to_date'
  | 'offline'
  | 'unconfigured'
  | 'in_flight'
  | 'error';

export interface AutoBackupRunResult {
  performed: boolean;
  reason: AutoBackupRunReason;
  savedAt?: string;
  error?: string;
}

let autoBackupInFlight: Promise<AutoBackupRunResult> | null = null;

export function normalizeBackupEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidBackupEmail(email: string): boolean {
  return EMAIL_REGEX.test(normalizeBackupEmail(email));
}

export function hasPendingBackupChanges(settings: AppSettings): boolean {
  if (!settings.lastBackupAt) {
    return true;
  }
  if (!settings.lastLocalChangeAt) {
    return false;
  }
  return settings.lastLocalChangeAt > settings.lastBackupAt;
}

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function buildHeaders(authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function requireAuthenticatedSyncConfig(settings: AppSettings): Promise<{
  base: string;
  email: string;
  userName: string;
  token: string;
}> {
  const base = normalizeServerUrl(settings.backupServerUrl);
  if (!base) {
    throw new Error('Backup server URL is required.');
  }
  const session = await getStoredAuthSession();
  if (!session?.token || !isValidBackupEmail(session.email)) {
    throw new Error('Please sign in with Google before backing up or restoring.');
  }
  return {
    base,
    email: session.email,
    userName: (session.name || '').trim(),
    token: session.token,
  };
}

async function handleAuthFailureStatus(res: Response): Promise<void> {
  if (res.status === 401 || res.status === 403) {
    await clearStoredAuthSession();
  }
}

export async function testBackupServerConnection(
  serverUrl: string
): Promise<{ ok: boolean; database: string }> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchWithTimeout(`${base}/api/health`);
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Server returned ${res.status}`);
  }
  return { ok: true, database: json.database || 'connected' };
}

export async function uploadBackupToMongo(
  settings: AppSettings,
  note = '',
  options?: { timeoutMs?: number }
): Promise<{
  borrowerCount: number;
  loanCount: number;
  savedAt: string;
}> {
  const { base, email, userName, token } = await requireAuthenticatedSyncConfig(settings);
  const payload = await exportFullBackupPayload(note);
  payload.email = email;
  payload.appType = 'daily';
  if (userName) {
    payload.userName = userName;
  }

  const res = await fetchWithTimeout(
    `${base}/api/backup`,
    {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify(payload),
    },
    options?.timeoutMs ?? 25000
  );

  await handleAuthFailureStatus(res);
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json.error || `Backup failed (${res.status})`);
  }

  const savedAt = new Date().toISOString();
  await updateSettings({ backupEmail: email, lastBackupAt: savedAt });

  return {
    borrowerCount: payload.data.borrowers.length,
    loanCount: payload.data.loans.length,
    savedAt,
  };
}

export async function listCloudBackups(
  settings: AppSettings
): Promise<CloudSnapshotSummary[]> {
  const { base, token } = await requireAuthenticatedSyncConfig(settings);
  const params = new URLSearchParams({ limit: '20', appType: 'daily' });

  const res = await fetchWithTimeout(
    `${base}/api/backup/history?${params.toString()}`,
    { headers: buildHeaders(token) }
  );
  await handleAuthFailureStatus(res);
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json.error || `Failed to load backups (${res.status})`);
  }
  return json.history || [];
}

export async function checkLatestCloudBackupSummary(
  settings: AppSettings
): Promise<CloudSnapshotSummary | null> {
  const history = await listCloudBackups(settings);
  return history.length > 0 ? history[0] : null;
}

export async function resetServerSyncEpoch(
  settingsInput?: AppSettings,
  dataOverride?: BackupPayload['data']
): Promise<{ syncEpoch: number; latestSeq: number }> {
  const settings = settingsInput || (await getSettings());
  const { base, token } = await requireAuthenticatedSyncConfig(settings);
  const deviceName = settings.deviceName?.trim() || getAutoDeviceName();
  const snapshotData = dataOverride || (await exportFullBackupPayload()).data;

  const res = await fetchWithTimeout(
    `${base}/api/sync/reset-epoch`,
    {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        appType: 'daily',
        deviceId: settings.deviceId || '',
        deviceName,
        data: {
          categories: snapshotData.categories || [],
          borrowers: snapshotData.borrowers || [],
          loans: snapshotData.loans || [],
          transactions: snapshotData.transactions || [],
        },
      }),
    },
    30000
  );

  await handleAuthFailureStatus(res);
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Reset sync epoch failed (${res.status})`);
  }

  const nextEpoch = Math.max(1, Number(json.syncEpoch ?? 1));
  const nextSeq = Math.max(0, Number(json.latestSeq ?? 0));
  await updateSettings({
    deviceName,
    syncEpoch: nextEpoch,
    lastSyncedSeq: nextSeq,
    lastBackupAt: new Date().toISOString(),
  });

  return { syncEpoch: nextEpoch, latestSeq: nextSeq };
}

export async function restoreLatestFromMongo(
  settings: AppSettings,
  snapshotId?: string
): Promise<{
  borrowers: number;
  loans: number;
  transactions: number;
  clientTimestamp: string;
}> {
  const { base, email, token } = await requireAuthenticatedSyncConfig(settings);
  const endpoint = snapshotId
    ? `${base}/api/backup/${encodeURIComponent(snapshotId)}?appType=daily`
    : `${base}/api/backup/latest?appType=daily`;

  const res = await fetchWithTimeout(endpoint, {
    headers: buildHeaders(token),
  });
  await handleAuthFailureStatus(res);
  const json = await res.json();
  if (!res.ok || !json.snapshot) {
    throw new Error(json.error || `Restore failed (${res.status})`);
  }

  const snapshot = json.snapshot as BackupPayload & { createdAt?: string };
  const counts = await restoreFromBackupPayload(snapshot);
  await resetServerSyncEpoch({ ...settings, backupEmail: email }, snapshot.data);
  return {
    ...counts,
    clientTimestamp: snapshot.clientTimestamp || snapshot.createdAt || '',
  };
}

/**
 * Performs an automatic cloud backup only when:
 * - server URL and verified Google session are configured
 * - local data has unsynced changes (and never overwrites cloud from an empty brand-new phone)
 * - internet connectivity is active
 */
export async function runAutoBackupIfNeeded(
  note = 'Auto-backup (15m)'
): Promise<AutoBackupRunResult> {
  if (autoBackupInFlight) {
    return autoBackupInFlight;
  }

  const task = (async (): Promise<AutoBackupRunResult> => {
    try {
      const settings = await getSettings();
      const base = normalizeServerUrl(settings.backupServerUrl);
      const session = await getStoredAuthSession();
      if (!base || !session?.token || !isValidBackupEmail(session.email)) {
        return { performed: false, reason: 'unconfigured' };
      }

      if (!hasPendingBackupChanges(settings)) {
        return { performed: false, reason: 'up_to_date' };
      }

      // Guard: if this phone has never backed up and local DB is empty, do not overwrite cloud data
      if (!settings.lastBackupAt) {
        const snapshot = await exportFullBackupPayload();
        const isEmptyLocal =
          snapshot.data.borrowers.length === 0 &&
          snapshot.data.loans.length === 0 &&
          snapshot.data.transactions.length === 0;
        if (isEmptyLocal) {
          return { performed: false, reason: 'up_to_date' };
        }
      }

      const online = await isInternetOnlineAsync();
      if (!online) {
        return { performed: false, reason: 'offline' };
      }

      const result = await uploadBackupToMongo(settings, note, { timeoutMs: 25000 });
      return {
        performed: true,
        reason: 'synced',
        savedAt: result.savedAt,
      };
    } catch (err) {
      return {
        performed: false,
        reason: 'error',
        error: err instanceof Error ? err.message : 'Auto-backup failed',
      };
    } finally {
      autoBackupInFlight = null;
    }
  })();

  autoBackupInFlight = task;
  return task;
}
