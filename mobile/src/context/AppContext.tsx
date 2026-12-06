import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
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
  AppSettings,
  Borrower,
  DashboardMetrics,
  Loan,
  LoanTransaction,
} from '../types/domain';
import { toIsoDate } from '../utils/format';

interface AppContextValue {
  ready: boolean;
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
  settings: AppSettings;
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
  pinEnabled: false,
  pinHash: null,
  biometricEnabled: false,
  backupServerUrl: 'http://192.168.1.10:4000',
  syncSecret: '',
  deviceId: 'default-financier',
  lastBackupAt: null,
};

const EMPTY_METRICS: DashboardMetrics = {
  activeLoanCount: 0,
  borrowerCount: 0,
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

  const loadData = useCallback(async (isInitial = false) => {
    const [loadedSettings, loadedBorrowers, loadedLoans, loadedTxs] =
      await Promise.all([
        getSettings(),
        listBorrowers(),
        listLoans(),
        listTransactions(),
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

    if (isInitial) {
      const shouldLock =
        (loadedSettings.pinEnabled && Boolean(loadedSettings.pinHash)) ||
        loadedSettings.biometricEnabled;
      setIsLocked(shouldLock);
      setReady(true);
    }
  }, []);

  useEffect(() => {
    loadData(true).catch((err) => {
      console.error('Failed to initialize Financier DB:', err);
      setReady(true);
    });
  }, [loadData]);

  const refreshAll = useCallback(async () => {
    await loadData(false);
  }, [loadData]);

  const updateAppSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await persistSettings(patch);
      setSettings(updated);
    },
    []
  );

  const unlockApp = useCallback(() => setIsLocked(false), []);
  const lockApp = useCallback(() => setIsLocked(true), []);

  const t = useMemo(() => getTranslations(settings.language), [settings.language]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      isLocked,
      unlockApp,
      lockApp,
      settings,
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
      settings,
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
