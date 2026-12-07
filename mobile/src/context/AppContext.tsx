import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import {
  computeDashboardMetrics,
  getSettings,
  listBorrowers,
  listLoans,
  listTransactions,
  updateSettings as persistSettings,
} from '../db/repository';
import { getTranslations, TranslationKeys } from '../i18n';
import {
  claimLegacyDeviceBackups,
  hasPendingBackupChanges,
  isValidBackupEmail,
  runAutoBackupIfNeeded,
  subscribeToReconnect,
} from '../services/backupService';
import {
  clearStoredAuthSession,
  getStoredAuthSession,
  GoogleAuthSession,
  GoogleSignInOutcome,
  signInWithGoogleAndVerifyServer,
} from '../services/googleAuthService';
import {
  AUTO_BACKUP_INTERVAL_MS,
  registerBackgroundBackupTask,
} from '../services/backgroundBackupTask';
import {
  AppSettings,
  Borrower,
  DashboardMetrics,
  Loan,
  LoanTransaction,
} from '../types/domain';
import { toIsoDate } from '../utils/format';

export type AutoSyncStatus = 'idle' | 'syncing' | 'pending' | 'synced' | 'error';

interface AppContextValue {
  ready: boolean;
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
  authSession: GoogleAuthSession | null;
  startupAuthComplete: boolean;
  completeStartupAuth: () => void;
  signInWithGoogle: (serverUrlOverride?: string) => Promise<GoogleSignInOutcome>;
  signOutGoogle: () => Promise<void>;
  settings: AppSettings;
  autoSyncStatus: AutoSyncStatus;
  t: TranslationKeys;
  borrowers: Borrower[];
  loans: Loan[];
  transactions: LoanTransaction[];
  metrics: DashboardMetrics;
  refreshAll: () => Promise<void>;
  updateAppSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'ta',
  currencySymbol: '₹',
  mainCollectionDay: 0,
  defaultUpfrontCutPercent: 5,
  defaultWeeklyRatePercent: 12.5,
  defaultTargetWeeks: 10,
  dayDefaults: {},
  pinEnabled: false,
  pinHash: null,
  biometricEnabled: false,
  backupServerUrl: 'http://192.168.1.10:4000',
  backupEmail: '',
  syncSecret: '',
  deviceId: 'default-financier',
  lastBackupAt: null,
  lastLocalChangeAt: null,
};

const EMPTY_METRICS: DashboardMetrics = {
  activeLoanCount: 0,
  borrowerCount: 0,
  totalRequestedActive: 0,
  totalUpfrontCutActive: 0,
  totalDisbursedActive: 0,
  totalNetCashHandedActive: 0,
  totalPayableActive: 0,
  totalCollectedActive: 0,
  totalOutstandingActive: 0,
  projectedProfitActive: 0,
  collectedToday: 0,
  expectedTodayRoute: 0,
  allTimeDisbursed: 0,
  allTimeCollected: 0,
};

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [transactions, setTransactions] = useState<LoanTransaction[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [autoSyncStatus, setAutoSyncStatus] = useState<AutoSyncStatus>('idle');
  const [authSession, setAuthSession] = useState<GoogleAuthSession | null>(null);
  const [startupAuthComplete, setStartupAuthComplete] = useState(false);
  const lastAutoAttemptAtRef = useRef<number>(0);
  const backgroundedAtRef = useRef<number>(0);
  const authPromptActiveRef = useRef<boolean>(false);

  const deriveSyncStatus = useCallback(
    (cfg: AppSettings, session: GoogleAuthSession | null): AutoSyncStatus => {
      if (!cfg.backupServerUrl.trim() || !session?.token || !isValidBackupEmail(session.email)) {
        return 'idle';
      }
      return hasPendingBackupChanges(cfg) ? 'pending' : 'synced';
    },
    []
  );

  const loadData = useCallback(
    async (isInitial = false) => {
      const [
        loadedSettings,
        loadedBorrowers,
        loadedLoans,
        loadedTxs,
        loadedSession,
      ] = await Promise.all([
        getSettings(),
        listBorrowers(),
        listLoans(),
        listTransactions(),
        getStoredAuthSession(),
      ]);

      const computed = await computeDashboardMetrics(
        loadedBorrowers,
        loadedLoans,
        loadedTxs,
        toIsoDate()
      );

      setSettings(loadedSettings);
      setBorrowers(loadedBorrowers);
      setLoans(loadedLoans);
      setTransactions(loadedTxs);
      setMetrics(computed);
      setAuthSession(loadedSession);
      setAutoSyncStatus(deriveSyncStatus(loadedSettings, loadedSession));

      if (isInitial) {
        const shouldLock =
          (loadedSettings.pinEnabled && Boolean(loadedSettings.pinHash)) ||
          loadedSettings.biometricEnabled;
        setIsLocked(shouldLock);
        setStartupAuthComplete(Boolean(loadedSession));
        setReady(true);
      }
    },
    [deriveSyncStatus]
  );

  const attemptPeriodicAutoSync = useCallback(
    async (onReconnect = false) => {
      try {
        const [latest, session] = await Promise.all([
          getSettings(),
          getStoredAuthSession(),
        ]);
        if (!latest.backupServerUrl.trim() || !session?.token || !isValidBackupEmail(session.email)) {
          setAutoSyncStatus('idle');
          return;
        }
        if (!hasPendingBackupChanges(latest)) {
          setAutoSyncStatus('synced');
          return;
        }

        const now = Date.now();
        const lastBackupMs = latest.lastBackupAt ? Date.parse(latest.lastBackupAt) : 0;
        const sinceLastBackup = lastBackupMs ? now - lastBackupMs : Infinity;
        const sinceLastAttempt = lastAutoAttemptAtRef.current
          ? now - lastAutoAttemptAtRef.current
          : Infinity;

        // Enforce 15-minute backup interval; allow offline->online reconnect catch-up once 15m elapsed since last backup
        if (sinceLastBackup < AUTO_BACKUP_INTERVAL_MS) {
          setAutoSyncStatus('pending');
          return;
        }
        if (!onReconnect && sinceLastAttempt < AUTO_BACKUP_INTERVAL_MS) {
          setAutoSyncStatus('pending');
          return;
        }

        lastAutoAttemptAtRef.current = now;
        setAutoSyncStatus('syncing');
        const result = await runAutoBackupIfNeeded('Auto-backup (15m)');
        if (result.performed) {
          const fresh = await getSettings();
          setSettings(fresh);
          setAutoSyncStatus('synced');
        } else if (result.reason === 'error') {
          setAutoSyncStatus('error');
        } else if (result.reason === 'offline') {
          setAutoSyncStatus('pending');
        } else {
          setAutoSyncStatus(deriveSyncStatus(latest, session));
        }
      } catch {
        setAutoSyncStatus('error');
      }
    },
    [deriveSyncStatus]
  );

  useEffect(() => {
    loadData(true).catch((err) => {
      console.error('Failed to initialize Financier DB:', err);
      setReady(true);
    });
  }, [loadData]);

  useEffect(() => {
    if (!ready) return;
    registerBackgroundBackupTask();
    attemptPeriodicAutoSync(false);

    const intervalId = setInterval(() => {
      attemptPeriodicAutoSync(false);
    }, AUTO_BACKUP_INTERVAL_MS);

    const unsubscribeNetInfo = subscribeToReconnect(() => {
      attemptPeriodicAutoSync(true);
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        if (!authPromptActiveRef.current) {
          backgroundedAtRef.current = Date.now();
        }
        attemptPeriodicAutoSync(false);
      } else if (nextState === 'active') {
        const bgAt = backgroundedAtRef.current;
        backgroundedAtRef.current = 0;
        if (bgAt > 0 && Date.now() - bgAt >= 2000 && !authPromptActiveRef.current) {
          getSettings()
            .then((latest) => {
              const hasLock =
                (latest.pinEnabled && Boolean(latest.pinHash)) ||
                latest.biometricEnabled;
              if (hasLock) {
                setIsLocked(true);
              }
            })
            .catch(() => {});
        }
        attemptPeriodicAutoSync(false);
      }
    });

    return () => {
      clearInterval(intervalId);
      unsubscribeNetInfo();
      appStateSub.remove();
    };
  }, [ready, attemptPeriodicAutoSync]);

  const refreshAll = useCallback(async () => {
    await loadData(false);
  }, [loadData]);

  const updateAppSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await persistSettings(patch);
      setSettings(updated);
      setAutoSyncStatus(deriveSyncStatus(updated, authSession));
    },
    [authSession, deriveSyncStatus]
  );

  const completeStartupAuth = useCallback(() => {
    setStartupAuthComplete(true);
  }, []);

  const signInWithGoogle = useCallback(
    async (serverUrlOverride?: string): Promise<GoogleSignInOutcome> => {
      authPromptActiveRef.current = true;
      try {
        const currentSettings = await getSettings();
        const targetUrl = (serverUrlOverride ?? currentSettings.backupServerUrl).trim();
        const outcome = await signInWithGoogleAndVerifyServer(targetUrl);
        if (!outcome.cancelled) {
          if (currentSettings.deviceId) {
            try {
              await claimLegacyDeviceBackups(
                { ...currentSettings, backupServerUrl: targetUrl },
                currentSettings.deviceId
              );
            } catch {
              // Claim will also execute automatically on next upload
            }
          }
          await loadData(false);
        }
        return outcome;
      } finally {
        authPromptActiveRef.current = false;
      }
    },
    [loadData]
  );

  const signOutGoogle = useCallback(async () => {
    await clearStoredAuthSession();
    setAuthSession(null);
    setAutoSyncStatus('idle');
    setStartupAuthComplete(false);
  }, []);

  const unlockApp = useCallback(() => setIsLocked(false), []);
  const lockApp = useCallback(() => setIsLocked(true), []);

  const t = useMemo(() => getTranslations(settings.language), [settings.language]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      isLocked,
      unlockApp,
      lockApp,
      authSession,
      startupAuthComplete,
      completeStartupAuth,
      signInWithGoogle,
      signOutGoogle,
      settings,
      autoSyncStatus,
      t,
      borrowers,
      loans,
      transactions,
      metrics,
      refreshAll,
      updateAppSettings,
    }),
    [
      ready,
      isLocked,
      unlockApp,
      lockApp,
      authSession,
      startupAuthComplete,
      completeStartupAuth,
      signInWithGoogle,
      signOutGoogle,
      settings,
      autoSyncStatus,
      t,
      borrowers,
      loans,
      transactions,
      metrics,
      refreshAll,
      updateAppSettings,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
