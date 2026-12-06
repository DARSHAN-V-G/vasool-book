import { exportFullBackupPayload, restoreFromBackupPayload, updateSettings } from '../db/repository';
import { AppSettings, BackupPayload } from '../types/domain';

export interface CloudSnapshotSummary {
  _id: string;
  deviceId: string;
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

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function buildHeaders(syncSecret?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (syncSecret && syncSecret.trim()) {
    headers['x-sync-key'] = syncSecret.trim();
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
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
  note = ''
): Promise<{
  borrowerCount: number;
  loanCount: number;
  savedAt: string;
}> {
  const base = normalizeServerUrl(settings.backupServerUrl);
  const payload = await exportFullBackupPayload(note);

  const res = await fetchWithTimeout(`${base}/api/backup`, {
    method: 'POST',
    headers: buildHeaders(settings.syncSecret),
    body: JSON.stringify(payload),
  });

  const json = await res.json();
  if (!res.ok) {
    throw new Error(json.error || `Backup failed (${res.status})`);
  }

  const savedAt = new Date().toISOString();
  await updateSettings({ lastBackupAt: savedAt });

  return {
    borrowerCount: payload.data.borrowers.length,
    loanCount: payload.data.loans.length,
    savedAt,
  };
}

export async function listCloudBackups(
  settings: AppSettings
): Promise<CloudSnapshotSummary[]> {
  const base = normalizeServerUrl(settings.backupServerUrl);
  const deviceId = encodeURIComponent(settings.deviceId);
  const res = await fetchWithTimeout(
    `${base}/api/backup/history?deviceId=${deviceId}&limit=20`,
    { headers: buildHeaders(settings.syncSecret) }
  );
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json.error || `Failed to load backups (${res.status})`);
  }
  return json.history || [];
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
  const base = normalizeServerUrl(settings.backupServerUrl);
  const endpoint = snapshotId
    ? `${base}/api/backup/${encodeURIComponent(snapshotId)}`
    : `${base}/api/backup/latest?deviceId=${encodeURIComponent(settings.deviceId)}`;

  const res = await fetchWithTimeout(endpoint, {
    headers: buildHeaders(settings.syncSecret),
  });
  const json = await res.json();
  if (!res.ok || !json.snapshot) {
    throw new Error(json.error || `Restore failed (${res.status})`);
  }

  const snapshot = json.snapshot as BackupPayload & { createdAt?: string };
  const counts = await restoreFromBackupPayload(snapshot);
  return {
    ...counts,
    clientTimestamp: snapshot.clientTimestamp || snapshot.createdAt || '',
  };
}
