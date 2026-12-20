import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppText as Text } from '../components/ScaledText';
import { BorrowerFormModal } from '../components/BorrowerFormModal';
import { DayActivitySections } from '../components/DayActivitySections';
import { NewLoanModal } from '../components/NewLoanModal';
import { PdfExportModal } from '../components/PdfExportModal';
import { PeriodMetricsCard } from '../components/PeriodMetricsCard';
import { UserAvatar } from '../components/UserProfileCard';
import { useApp } from '../context/AppContext';
import { TourTarget, useTour } from '../context/TourContext';
import { tFormat } from '../i18n';
import { COLORS } from '../theme/colors';
import {
  formatCurrency,
  formatDisplayUserName,
  getWeekdayName,
  isoToDmy,
  toIsoDate,
} from '../utils/format';
import {
  computeCurrentWeekSummary,
  computeTodaySummaryCard,
} from '../utils/analyticsMath';
import { WeekdayIndex } from '../types/domain';

export function DashboardScreen() {
  const {
    settings,
    authSession,
    t,
    metrics,
    borrowers,
    loans,
    transactions,
    pendingOpenPdfExport,
    clearPendingOpenPdfExport,
    updateAppSettings,
  } = useApp();
  const {
    startTour,
    registerScrollView,
    setTabScrollY,
    notifyTargetPressed,
    notifyModalClosed,
  } = useTour();
  const navigation = useNavigation<any>();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const [showNewLoan, setShowNewLoan] = useState(false);
  const [showAddBorrower, setShowAddBorrower] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [summaryMode, setSummaryMode] = useState<'TODAY' | 'WEEK'>('TODAY');
  const tourTriggeredRef = useRef(false);

  useEffect(() => {
    return registerScrollView('DashboardTab', scrollRef);
  }, [registerScrollView]);

  useEffect(() => {
    if (!settings.hasSeenTour && !tourTriggeredRef.current) {
      tourTriggeredRef.current = true;
      const timer = setTimeout(() => {
        void updateAppSettings({ hasSeenTour: true });
        startTour();
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [settings.hasSeenTour, startTour, updateAppSettings]);

  useEffect(() => {
    if (pendingOpenPdfExport) {
      setShowPdfModal(true);
      clearPendingOpenPdfExport();
    }
  }, [pendingOpenPdfExport, clearPendingOpenPdfExport]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TourTarget id="home_pdf_btn" style={{ marginRight: 14 }}>
          <TouchableOpacity
            style={styles.headerPdfBtn}
            onPress={() => {
              notifyTargetPressed('home_pdf_btn');
              setShowPdfModal(true);
            }}
            activeOpacity={0.75}
          >
            <Ionicons name="document-text-outline" size={16} color={COLORS.primary} />
            <Text style={styles.headerPdfText}>PDF</Text>
          </TouchableOpacity>
        </TourTarget>
      ),
    });
  }, [navigation, notifyTargetPressed]);

  const todayDow = new Date().getDay() as WeekdayIndex;
  const todayIso = toIsoDate();
  const userEmail = (authSession?.email || settings.backupEmail || '').trim();
  const displayUserName = formatDisplayUserName(authSession?.name, userEmail);
  const todaySummary = useMemo(
    () =>
      computeTodaySummaryCard(loans, transactions, todayIso, settings.language),
    [loans, transactions, todayIso, settings.language]
  );
  const currentWeekSummary = useMemo(
    () =>
      computeCurrentWeekSummary(loans, transactions, todayIso, settings.language),
    [loans, transactions, todayIso, settings.language]
  );
  const activeSummary = summaryMode === 'TODAY' ? todaySummary : currentWeekSummary;

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      contentContainerStyle={styles.content}
      onScroll={(e) => setTabScrollY('DashboardTab', e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
    >
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <TouchableOpacity
            style={styles.heroUserWrap}
            onPress={() => navigation.navigate('SettingsTab')}
            activeOpacity={0.8}
          >
            <UserAvatar
              name={authSession?.name}
              email={userEmail}
              picture={authSession?.picture}
              size={28}
              lightOnDark
            />
            <Text style={styles.heroUserGreeting} numberOfLines={1}>
              {tFormat(t.dashboard.welcomeUser, { name: displayUserName })}
            </Text>
          </TouchableOpacity>
          <Text style={styles.heroDayLabel}>
            {isoToDmy(todayIso, '/')} · {getWeekdayName(todayDow, settings.language, true)}
          </Text>
        </View>
        <View style={styles.heroRow}>
          <View style={styles.heroCol}>
            <Text style={styles.heroSubLabel}>{t.dashboard.collectedToday}</Text>
            <Text style={styles.heroBig} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {formatCurrency(metrics.collectedToday, settings.currencySymbol)}
            </Text>
          </View>
          <View style={styles.heroColRight}>
            <Text style={styles.heroSubLabel}>{t.dashboard.expectedToday}</Text>
            <Text style={styles.heroSecondary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {formatCurrency(metrics.expectedTodayRoute, settings.currencySymbol)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsGrid}>
        <TourTarget id="home_collect_btn">
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: COLORS.primary }]}
            onPress={() => {
              navigation.navigate('CollectionsTab');
              notifyTargetPressed('home_collect_btn');
            }}
          >
            <Ionicons name="checkmark-done-circle" size={19} color={COLORS.white} />
            <Text style={styles.actionBtnText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t.dashboard.openTodayCollection}
            </Text>
          </TouchableOpacity>
        </TourTarget>

        <View style={styles.gridRow}>
          <TourTarget id="home_new_loan_btn" style={{ flex: 1 }}>
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: COLORS.primary }]}
              onPress={() => {
                notifyTargetPressed('home_new_loan_btn');
                if (borrowers.length === 0) {
                  setShowAddBorrower(true);
                } else {
                  setShowNewLoan(true);
                }
              }}
            >
              <Ionicons name="add-circle" size={19} color={COLORS.white} />
              <Text style={styles.actionBtnText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
                {t.dashboard.addNewLoan}
              </Text>
            </TouchableOpacity>
          </TourTarget>

          <TouchableOpacity
            style={[
              styles.actionBtn,
              {
                backgroundColor: COLORS.surface,
                borderWidth: 1,
                borderColor: COLORS.border,
              },
            ]}
            onPress={() => setShowAddBorrower(true)}
          >
            <Ionicons name="person-add" size={19} color={COLORS.textPrimary} />
            <Text
              style={[styles.actionBtnText, { color: COLORS.textPrimary }]}
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {t.dashboard.addBorrower}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <TourTarget id="home_summary_toggle" style={styles.summaryToggleRow}>
        <TouchableOpacity
          style={[
            styles.summaryToggleBtn,
            summaryMode === 'TODAY' && styles.summaryToggleBtnActive,
          ]}
          onPress={() => setSummaryMode('TODAY')}
        >
          <Text
            style={[
              styles.summaryToggleText,
              summaryMode === 'TODAY' && styles.summaryToggleTextActive,
            ]}
          >
            {t.dashboard.todaySummaryTitle}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.summaryToggleBtn,
            summaryMode === 'WEEK' && styles.summaryToggleBtnActive,
          ]}
          onPress={() => setSummaryMode('WEEK')}
        >
          <Text
            style={[
              styles.summaryToggleText,
              summaryMode === 'WEEK' && styles.summaryToggleTextActive,
            ]}
          >
            {t.dashboard.thisWeekSummaryTitle}
          </Text>
        </TouchableOpacity>
      </TourTarget>

      <PeriodMetricsCard
        title={
          summaryMode === 'TODAY'
            ? t.dashboard.todaySummaryTitle
            : t.dashboard.thisWeekSummaryTitle
        }
        badgeText={activeSummary.window.label}
        labels={{
          principal: t.dashboard.periodAdappu,
          profit: t.dashboard.periodProfit,
          receivable: t.dashboard.periodReceivable,
          cashGiven: t.dashboard.periodUpfrontCut,
          collected: t.dashboard.periodVasool,
        }}
        values={{
          principal: activeSummary.principal,
          profit: activeSummary.profit,
          receivable: activeSummary.totalReceivable,
          cashGiven: activeSummary.cashGiven,
          collected: activeSummary.collection,
        }}
      />

      <View style={styles.countStrip}>
        <View style={styles.countItem}>
          <Text style={styles.countNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {metrics.activeDailyLoanCount}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.activeLoansCount}</Text>
          {metrics.activeMonthlyLoanCount > 0 && (
            <Text style={styles.countSubLbl}>
              +{metrics.activeMonthlyLoanCount} {t.dashboard.monthlyLoansCount}
            </Text>
          )}
        </View>
        <View style={styles.countDivider} />
        <View style={styles.countItem}>
          <Text style={styles.countNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {metrics.borrowerCount}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.borrowersCount}</Text>
        </View>
        <View style={styles.countDivider} />
        <View style={styles.countItem}>
          <Text style={[styles.countNum, { color: COLORS.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {formatCurrency(metrics.totalOutstandingActive, settings.currencySymbol)}
          </Text>
          <Text style={styles.countLbl}>{t.dashboard.yetToReceive}</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>{t.dashboard.recentActivity}</Text>
      <DayActivitySections
        dateIso={todayIso}
        loans={loans}
        transactions={transactions}
        borrowers={borrowers}
        collectedTitle={t.dashboard.collectedTodayList}
        givenTitle={t.dashboard.givenTodayList}
        emptyCollectedText={t.dashboard.noCollectedToday}
        emptyGivenText={t.dashboard.noGivenToday}
        onSelectLoan={(loanId) => navigation.navigate('LoanDetail', { loanId })}
      />

      <NewLoanModal
        visible={showNewLoan}
        onClose={() => {
          setShowNewLoan(false);
          notifyModalClosed();
        }}
      />
      <BorrowerFormModal
        visible={showAddBorrower}
        onSaved={(saved) =>
          navigation.navigate('BorrowerDetail', { borrowerId: saved.id })
        }
        onClose={() => {
          setShowAddBorrower(false);
          notifyModalClosed();
        }}
      />
      <PdfExportModal
        visible={showPdfModal}
        onClose={() => {
          setShowPdfModal(false);
          notifyModalClosed();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  headerPdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  headerPdfText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.primary,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  heroCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.brand,
  },
  heroGreeting: {
    color: '#E0F4FE',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 10,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  heroUserWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroUserGreeting: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  heroDayLabel: {
    color: '#BAE6FD',
    fontSize: 12,
    fontWeight: '600',
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  heroCol: {
    flex: 1,
  },
  heroColRight: {
    alignItems: 'flex-end',
    flexShrink: 1,
    paddingLeft: 8,
  },
  heroSubLabel: {
    color: '#BAE6FD',
    fontSize: 12,
  },
  heroBig: {
    color: COLORS.white,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 2,
  },
  heroSecondary: {
    color: COLORS.white,
    fontSize: 19,
    fontWeight: '700',
    marginTop: 2,
  },
  actionsGrid: {
    gap: 10,
    marginBottom: 16,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 50,
  },
  actionBtnText: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
    marginTop: 4,
  },
  countStrip: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
    alignItems: 'center',
  },
  countItem: {
    flex: 1,
    alignItems: 'center',
  },
  countNum: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  countLbl: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  countSubLbl: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.primary,
    marginTop: 2,
    textAlign: 'center',
  },
  summaryToggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 3,
    gap: 4,
    marginBottom: 10,
  },
  summaryToggleBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  summaryToggleBtnActive: {
    backgroundColor: COLORS.primary,
  },
  summaryToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  summaryToggleTextActive: {
    color: COLORS.white,
  },
  countDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
});
