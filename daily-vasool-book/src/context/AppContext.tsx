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
  getSettings,
  listBorrowers,
  listDcCategories,
  listLoans,
  listTransactions,
  saveBorrowerRouteOrders,
  updateSettings as persistSettings,
} from '../db/repository';
import { getTranslations, TranslationKeys } from '../i18n';
import {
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
  verifyDailySessionAccessOnline,
} from '../services/googleAuthService';
import {
  AUTO_BACKUP_INTERVAL_MS,
  registerBackgroundBackupTask,
} from '../services/backgroundBackupTask';
import {
  isPdfBackupNotificationResponse,
  syncPdfBackupNotifications,
} from '../services/pdfNotificationService';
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
  const [authSession, setAuthSession] = useState<GoogleAuthSession | null>(null);
  const [startupAuthComplete, setStartupAuthComplete] = useState(false);
  const [pendingOpenPdfExport, setPendingOpenPdfExport] = useState(false);
  const handledNotifIdRef = useRef<string | null>(null);
  const lastAutoAttemptAtRef = useRef<number>(0);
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
        loadedCategories,
        loadedBorrowers,
        loadedLoans,
        loadedTxs,
        loadedSession,
      ] = await Promise.all([
        getSettings(),
        listDcCategories(),
        listBorrowers(),
        listLoans(),
        listTransactions(),
        getStoredAuthSession(),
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
      setAutoSyncStatus(deriveSyncStatus(loadedSettings, loadedSession));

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
        if (onReconnect) {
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
      if (nextState === 'background' || nextState === 'active') {
        attemptPeriodicAutoSync(false);
      }
    });

    return () => {
      clearInterval(intervalId);
      unsubscribeNetInfo();
      appStateSub.remove();
    };
  }, [ready, attemptPeriodicAutoSync]);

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
      setAutoSyncStatus(deriveSyncStatus(updated, authSession));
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

  const signOutGoogle = useCallback(async () => {
    await clearStoredAuthSession();
    setAuthSession(null);
    setAutoSyncStatus('idle');
    setStartupAuthComplete(false);
  }, []);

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
