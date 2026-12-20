import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Notifications from 'expo-notifications';
import { Alert, AppState } from 'react-native';
import {
  computeDashboardMetrics,
  getOutboxCount,
  getSettings,
  listBorrowers,
  listDcCategories,
  listLoans,
  listTransactions,
  saveBorrowerRouteOrders,
  subscribeOutboxChanges,
  updateSettings as persistSettings,
} from '../db/repository';
import { getTranslations, TranslationKeys } from '../i18n';
import {
  isInternetOnlineAsync,
  isValidBackupEmail,
  subscribeToReconnect,
  uploadBackupToMongo,
} from '../services/backupService';
import {
  clearStoredAuthSession,
  getStoredAuthSession,
  GoogleAuthSession,
  GoogleSignInOutcome,
  signInWithGoogleAndVerifyServer,
  verifyDailySessionAccessOnline,
} from '../services/googleAuthService';
import {
  registerBackgroundBackupTask,
} from '../services/backgroundBackupTask';
import {
  isPdfBackupNotificationResponse,
  syncPdfBackupNotifications,
} from '../services/pdfNotificationService';
import { runDeltaSync } from '../services/syncService';
import {
  AppSettings,
  Borrower,
  DashboardMetrics,
  DcCategory,
  Loan,
  LoanTransaction,
  WeekdayIndex,
} from '../types/domain';
import { toIsoDate } from '../utils/format';
import { DEFAULT_DC_CATEGORIES } from '../utils/loanMath';

const ACTIVE_SYNC_POLL_MS = 20000;
const OUTBOX_DEBOUNCE_MS = 1500;

export type AutoSyncStatus = 'idle' | 'syncing' | 'pending' | 'synced' | 'error';

export interface SignOutOutcome {
  signedOut: boolean;
  backedUp: boolean;
  borrowerCount?: number;
  loanCount?: number;
  backupError?: string;
}

interface AppContextValue {
  ready: boolean;
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
  authSession: GoogleAuthSession | null;
  startupAuthComplete: boolean;
  completeStartupAuth: () => void;
  signInWithGoogle: (serverUrlOverride?: string) => Promise<GoogleSignInOutcome>;
  signOutGoogle: (options?: { skipBackup?: boolean }) => Promise<SignOutOutcome>;
  settings: AppSettings;
  autoSyncStatus: AutoSyncStatus;
  pendingSyncCount: number;
  t: TranslationKeys;
  categories: DcCategory[];
  borrowers: Borrower[];
  loans: Loan[];
  transactions: LoanTransaction[];
  metrics: DashboardMetrics;
  refreshAll: () => Promise<void>;
  updateAppSettings: (patch: Partial<AppSettings>) => Promise<void>;
  saveRouteOrders: (orderedBorrowerIds: string[]) => Promise<void>;
  pendingOpenPdfExport: boolean;
  clearPendingOpenPdfExport: () => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'ta',
  currencySymbol: '₹',
  defaultCategoryId: 'dc_100',
  defaultExcludedDays: [],
  pinEnabled: false,
  pinHash: null,
  biometricEnabled: false,
  backupServerUrl: 'https://vasool-book.onrender.com',
  backupEmail: '',
  syncSecret: '',
  deviceId: '',
  deviceName: '',
  lastSyncedSeq: 0,
  syncEpoch: 1,
  lastBackupAt: null,
  lastLocalChangeAt: null,
  pdfReminderEnabled: true,
  lastAllTimePdfAt: null,
  collectionsSortMode: 'GIVEN_DATE',
  hasCompletedSetup: false,
  hasSeenTour: false,
};

const EMPTY_METRICS: DashboardMetrics = {
  activeLoanCount: 0,
  activeDailyLoanCount: 0,
  activeMonthlyLoanCount: 0,
  borrowerCount: 0,
  totalRequestedActive: 0,
  totalUpfrontCutActive: 0,
  totalDisbursedActive: 0,
  totalPayableActive: 0,
  totalCollectedActive: 0,
  totalOutstandingActive: 0,
  monthlyPrincipalActive: 0,
  monthlyPendingInterestTotal: 0,
  expectedTotalProfit: 0,
  collectedToday: 0,
  expectedTodayRoute: 0,
};

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [categories, setCategories] = useState<DcCategory[]>(DEFAULT_DC_CATEGORIES);
  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [transactions, setTransactions] = useState<LoanTransaction[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [autoSyncStatus, setAutoSyncStatus] = useState<AutoSyncStatus>('idle');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [authSession, setAuthSession] = useState<GoogleAuthSession | null>(null);
  const [startupAuthComplete, setStartupAuthComplete] = useState(false);
  const [pendingOpenPdfExport, setPendingOpenPdfExport] = useState(false);
  const handledNotifIdRef = useRef<string | null>(null);
  const outboxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authPromptActiveRef = useRef<boolean>(false);

  const deriveSyncStatus = useCallback(
    (
      cfg: AppSettings,
      session: GoogleAuthSession | null,
      outboxCount = 0
    ): AutoSyncStatus => {
      if (!cfg.backupServerUrl.trim() || !session?.token || !isValidBackupEmail(session.email)) {
        return 'idle';
      }
      return outboxCount > 0 ? 'pending' : 'synced';
    },
    []
  );

  const loadData = useCallback(
    async (isInitial = false) => {
      const [
        loadedSettings,
        loadedCategories,
        loadedBorrowers,
        loadedLoans,
        loadedTxs,
        loadedSession,
        loadedOutboxCount,
      ] = await Promise.all([
        getSettings(),
        listDcCategories(),
        listBorrowers(),
        listLoans(),
        listTransactions(),
        getStoredAuthSession(),
        getOutboxCount(),
      ]);

      const computed = await computeDashboardMetrics(
        loadedBorrowers,
        loadedLoans,
        loadedTxs,
        toIsoDate(),
        loadedSettings
      );

      const hasValidSession = Boolean(loadedSession?.token && loadedSession?.email);
      setSettings(loadedSettings);
      setCategories(loadedCategories.length > 0 ? loadedCategories : DEFAULT_DC_CATEGORIES);
      setBorrowers(loadedBorrowers);
      setLoans(loadedLoans);
      setTransactions(loadedTxs);
      setMetrics(computed);
      setAuthSession(loadedSession);
      setPendingSyncCount(loadedOutboxCount);
      setAutoSyncStatus(deriveSyncStatus(loadedSettings, loadedSession, loadedOutboxCount));

      if (hasValidSession && loadedSettings.backupServerUrl.trim()) {
        void verifyDailySessionAccessOnline(loadedSettings.backupServerUrl).then(
          (res) => {
            if (res.status === 'REVOKED') {
              const langT = getTranslations(loadedSettings.language);
              setAuthSession(null);
              setAutoSyncStatus('idle');
              setStartupAuthComplete(false);
              setIsLocked(false);
              Alert.alert(langT.auth.accessDeniedTitle, langT.auth.accessRevokedBody);
            } else if (res.status === 'ALLOWED' && res.session) {
              setAuthSession(res.session);
            }
          }
        );
      }

      if (isInitial) {
        const shouldLock =
          hasValidSession &&
          ((loadedSettings.pinEnabled && Boolean(loadedSettings.pinHash)) ||
            loadedSettings.biometricEnabled);
        setIsLocked(shouldLock);
        setStartupAuthComplete(hasValidSession);
        setReady(true);
      }
    },
    [deriveSyncStatus]
  );

  const performDeltaSync = useCallback(
    async (trigger: string) => {
      if (authPromptActiveRef.current) return;
      try {
        const [latest, session] = await Promise.all([
          getSettings(),
          getStoredAuthSession(),
        ]);
        if (!latest.backupServerUrl.trim() || !session?.token || !isValidBackupEmail(session.email)) {
          setAutoSyncStatus('idle');
          return;
        }
        if (trigger === 'reconnect') {
          const check = await verifyDailySessionAccessOnline(latest.backupServerUrl);
          if (check.status === 'REVOKED') {
            const langT = getTranslations(latest.language);
            setAuthSession(null);
            setAutoSyncStatus('idle');
            setStartupAuthComplete(false);
            setIsLocked(false);
            Alert.alert(langT.auth.accessDeniedTitle, langT.auth.accessRevokedBody);
            return;
          }
        }

        const pendingBefore = await getOutboxCount();
        setPendingSyncCount(pendingBefore);
        if (pendingBefore > 0 || trigger === 'outbox' || trigger === 'reconnect') {
          setAutoSyncStatus('syncing');
        }

        const result = await runDeltaSync(trigger);
        setPendingSyncCount(result.pendingCount);

        if (result.ok) {
          if (result.appliedCount > 0) {
            await loadData(false);
          } else {
            const fresh = await getSettings();
            setSettings(fresh);
            setAutoSyncStatus(result.pendingCount > 0 ? 'pending' : 'synced');
          }
        } else if (result.reason === 'offline') {
          setAutoSyncStatus('pending');
        } else if (result.reason === 'unconfigured') {
          setAutoSyncStatus('idle');
        } else {
          setAutoSyncStatus('error');
        }
      } catch {
        setAutoSyncStatus('error');
      }
    },
    [loadData]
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
    void performDeltaSync('startup');

    const unsubscribeOutbox = subscribeOutboxChanges(() => {
      void getOutboxCount().then((cnt) => {
        setPendingSyncCount(cnt);
        if (cnt > 0) {
          setAutoSyncStatus('pending');
        }
      });
      if (outboxTimerRef.current) {
        clearTimeout(outboxTimerRef.current);
      }
      outboxTimerRef.current = setTimeout(() => {
        outboxTimerRef.current = null;
        void performDeltaSync('outbox');
      }, OUTBOX_DEBOUNCE_MS);
    });

    const intervalId = setInterval(() => {
      if (AppState.currentState === 'active') {
        void performDeltaSync('poll');
      }
    }, ACTIVE_SYNC_POLL_MS);

    const unsubscribeNetInfo = subscribeToReconnect(() => {
      void performDeltaSync('reconnect');
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'active') {
        void performDeltaSync('app_state');
      }
    });

    return () => {
      if (outboxTimerRef.current) {
        clearTimeout(outboxTimerRef.current);
        outboxTimerRef.current = null;
      }
      unsubscribeOutbox();
      clearInterval(intervalId);
      unsubscribeNetInfo();
      appStateSub.remove();
    };
  }, [ready, performDeltaSync]);

  const lastNotificationResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (
      lastNotificationResponse &&
      isPdfBackupNotificationResponse(lastNotificationResponse)
    ) {
      const id = lastNotificationResponse.notification.request.identifier;
      if (handledNotifIdRef.current !== id) {
        handledNotifIdRef.current = id;
        setPendingOpenPdfExport(true);
      }
    }
  }, [lastNotificationResponse]);

  useEffect(() => {
    if (!ready || !startupAuthComplete) return;
    syncPdfBackupNotifications(settings, true).catch(() => {});
  }, [
    ready,
    startupAuthComplete,
    settings.pdfReminderEnabled,
    settings.lastAllTimePdfAt,
    settings.language,
  ]);

  const refreshAll = useCallback(async () => {
    await loadData(false);
  }, [loadData]);

  const updateAppSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await persistSettings(patch);
      setSettings(updated);
      const cnt = await getOutboxCount();
      setPendingSyncCount(cnt);
      setAutoSyncStatus(deriveSyncStatus(updated, authSession, cnt));
    },
    [authSession, deriveSyncStatus]
  );

  const saveRouteOrders = useCallback(
    async (orderedBorrowerIds: string[]) => {
      await saveBorrowerRouteOrders(orderedBorrowerIds);
      await loadData(false);
    },
    [loadData]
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
          await loadData(false);
        }
        return outcome;
      } finally {
        authPromptActiveRef.current = false;
      }
    },
    [loadData]
  );

  const signOutGoogle = useCallback(
    async (options?: { skipBackup?: boolean }): Promise<SignOutOutcome> => {
      let backedUp = false;
      let borrowerCount: number | undefined;
      let loanCount: number | undefined;

      if (!options?.skipBackup) {
        const [latest, session] = await Promise.all([
          getSettings(),
          getStoredAuthSession(),
        ]);
        if (session?.token && isValidBackupEmail(session.email)) {
          try {
            const online = await isInternetOnlineAsync();
            if (!online) {
              return {
                signedOut: false,
                backedUp: false,
                backupError: 'No internet connection.',
              };
            }
            const syncSettings: AppSettings = {
              ...latest,
              backupServerUrl:
                (latest.backupServerUrl || '').trim() ||
                'https://vasool-book.onrender.com',
              backupEmail: session.email,
            };
            setAutoSyncStatus('syncing');
            await runDeltaSync('signout').catch(() => null);
            const res = await uploadBackupToMongo(
              syncSettings,
              'Backup before sign out',
              { timeoutMs: 20000 }
            );
            backedUp = true;
            borrowerCount = res.borrowerCount;
            loanCount = res.loanCount;
            const refreshed = await getSettings();
            setSettings(refreshed);
          } catch (err) {
            setAutoSyncStatus('error');
            return {
              signedOut: false,
              backedUp: false,
              backupError: (err as Error).message || 'Backup failed.',
            };
          }
        }
      }

      await clearStoredAuthSession();
      setAuthSession(null);
      setAutoSyncStatus('idle');
      setStartupAuthComplete(false);
      return {
        signedOut: true,
        backedUp,
        borrowerCount,
        loanCount,
      };
    },
    []
  );

  const unlockApp = useCallback(() => setIsLocked(false), []);
  const lockApp = useCallback(() => setIsLocked(true), []);
  const clearPendingOpenPdfExport = useCallback(
    () => setPendingOpenPdfExport(false),
    []
  );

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
      pendingSyncCount,
      t,
      categories,
      borrowers,
      loans,
      transactions,
      metrics,
      refreshAll,
      updateAppSettings,
      saveRouteOrders,
      pendingOpenPdfExport,
      clearPendingOpenPdfExport,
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
      pendingSyncCount,
      t,
      categories,
      borrowers,
      loans,
      transactions,
      metrics,
      refreshAll,
      updateAppSettings,
      saveRouteOrders,
      pendingOpenPdfExport,
      clearPendingOpenPdfExport,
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
