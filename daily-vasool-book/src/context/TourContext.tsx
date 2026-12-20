import { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ScrollView, StyleProp, View, ViewStyle } from 'react-native';

export type TourViewRef = React.ComponentRef<typeof View>;
export type TourScrollRef = React.ComponentRef<typeof ScrollView>;

export type TourTabName =
  | 'DashboardTab'
  | 'CollectionsTab'
  | 'BorrowersTab'
  | 'AnalyticsTab'
  | 'SettingsTab';

export type TourTargetId =
  | 'home_pdf_btn'
  | 'home_new_loan_btn'
  | 'home_summary_toggle'
  | 'home_collect_btn'
  | 'collections_filter_bar'
  | 'collections_summary_btn'
  | 'borrowers_add_btn'
  | 'analytics_granularity_bar'
  | 'settings_language'
  | 'settings_pdf_reminder'
  | 'settings_categories'
  | 'settings_schedule'
  | 'settings_security'
  | 'settings_cloud_backup'
  | 'settings_recovery_group';

export type TourActionMode = 'MODAL' | 'TAP_NAV' | 'NEXT_ONLY';

export interface TourStepDef {
  id: string;
  tab: TourTabName;
  targetId: TourTargetId;
  titleKey:
    | 'step1Title'
    | 'step2Title'
    | 'step3Title'
    | 'step4Title'
    | 'step5Title'
    | 'step6Title'
    | 'step7Title'
    | 'step8Title'
    | 'step9Title'
    | 'step10Title'
    | 'step11Title'
    | 'step12Title'
    | 'step13Title'
    | 'step14Title'
    | 'step15Title';
  bodyKey:
    | 'step1Body'
    | 'step2Body'
    | 'step3Body'
    | 'step4Body'
    | 'step5Body'
    | 'step6Body'
    | 'step7Body'
    | 'step8Body'
    | 'step9Body'
    | 'step10Body'
    | 'step11Body'
    | 'step12Body'
    | 'step13Body'
    | 'step14Body'
    | 'step15Body';
  actionMode: TourActionMode;
}

export const INTERACTIVE_TOUR_STEPS: TourStepDef[] = [
  {
    id: 'step_home_pdf',
    tab: 'DashboardTab',
    targetId: 'home_pdf_btn',
    titleKey: 'step1Title',
    bodyKey: 'step1Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_home_new_loan',
    tab: 'DashboardTab',
    targetId: 'home_new_loan_btn',
    titleKey: 'step2Title',
    bodyKey: 'step2Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_home_summary',
    tab: 'DashboardTab',
    targetId: 'home_summary_toggle',
    titleKey: 'step3Title',
    bodyKey: 'step3Body',
    actionMode: 'NEXT_ONLY',
  },
  {
    id: 'step_home_collect',
    tab: 'DashboardTab',
    targetId: 'home_collect_btn',
    titleKey: 'step4Title',
    bodyKey: 'step4Body',
    actionMode: 'TAP_NAV',
  },
  {
    id: 'step_collect_filters',
    tab: 'CollectionsTab',
    targetId: 'collections_filter_bar',
    titleKey: 'step5Title',
    bodyKey: 'step5Body',
    actionMode: 'NEXT_ONLY',
  },
  {
    id: 'step_collect_summary',
    tab: 'CollectionsTab',
    targetId: 'collections_summary_btn',
    titleKey: 'step6Title',
    bodyKey: 'step6Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_borrowers_add',
    tab: 'BorrowersTab',
    targetId: 'borrowers_add_btn',
    titleKey: 'step7Title',
    bodyKey: 'step7Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_analytics_periods',
    tab: 'AnalyticsTab',
    targetId: 'analytics_granularity_bar',
    titleKey: 'step8Title',
    bodyKey: 'step8Body',
    actionMode: 'NEXT_ONLY',
  },
  {
    id: 'step_settings_language',
    tab: 'SettingsTab',
    targetId: 'settings_language',
    titleKey: 'step9Title',
    bodyKey: 'step9Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_pdf_reminder',
    tab: 'SettingsTab',
    targetId: 'settings_pdf_reminder',
    titleKey: 'step10Title',
    bodyKey: 'step10Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_categories',
    tab: 'SettingsTab',
    targetId: 'settings_categories',
    titleKey: 'step11Title',
    bodyKey: 'step11Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_schedule',
    tab: 'SettingsTab',
    targetId: 'settings_schedule',
    titleKey: 'step12Title',
    bodyKey: 'step12Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_security',
    tab: 'SettingsTab',
    targetId: 'settings_security',
    titleKey: 'step13Title',
    bodyKey: 'step13Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_cloud',
    tab: 'SettingsTab',
    targetId: 'settings_cloud_backup',
    titleKey: 'step14Title',
    bodyKey: 'step14Body',
    actionMode: 'MODAL',
  },
  {
    id: 'step_settings_recovery',
    tab: 'SettingsTab',
    targetId: 'settings_recovery_group',
    titleKey: 'step15Title',
    bodyKey: 'step15Body',
    actionMode: 'NEXT_ONLY',
  },
];

interface TourContextValue {
  isTourActive: boolean;
  pausedForModal: boolean;
  stepIndex: number;
  totalSteps: number;
  currentStep: TourStepDef | null;
  layoutNonce: number;
  startTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  endTour: () => void;
  registerTarget: (
    id: TourTargetId,
    ref: React.RefObject<TourViewRef | null>
  ) => () => void;
  getTargetRef: (id: TourTargetId) => React.RefObject<TourViewRef | null> | undefined;
  registerScrollView: (
    tab: TourTabName,
    ref: React.RefObject<TourScrollRef | null>
  ) => () => void;
  getScrollViewRef: (
    tab: TourTabName
  ) => React.RefObject<TourScrollRef | null> | undefined;
  setTabScrollY: (tab: TourTabName, y: number) => void;
  getTabScrollY: (tab: TourTabName) => number;
  notifyTargetPressed: (id: TourTargetId) => void;
  notifyModalOpened: (autoAdvanceOnClose?: boolean) => void;
  notifyModalClosed: () => void;
}

const TourContext = createContext<TourContextValue | null>(null);

export function TourProvider({
  navigationRef,
  children,
}: {
  navigationRef: NavigationContainerRefWithCurrent<any>;
  children: React.ReactNode;
}) {
  const [isTourActive, setIsTourActive] = useState(false);
  const [pausedForModal, setPausedForModal] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [layoutNonce, setLayoutNonce] = useState(0);

  const targetRefs = useRef(
    new Map<TourTargetId, React.RefObject<TourViewRef | null>>()
  );
  const scrollRefs = useRef(
    new Map<TourTabName, React.RefObject<TourScrollRef | null>>()
  );
  const scrollOffsets = useRef(new Map<TourTabName, number>());
  const autoAdvanceOnCloseRef = useRef(false);

  const currentStep = isTourActive
    ? INTERACTIVE_TOUR_STEPS[stepIndex] || null
    : null;

  const navigateToTab = useCallback(
    (tab: TourTabName) => {
      if (!navigationRef.isReady()) return;
      try {
        navigationRef.navigate('Tabs', { screen: tab });
      } catch {
        // Fallback if already inside Tabs navigator
      }
    },
    [navigationRef]
  );

  useEffect(() => {
    if (!isTourActive || !currentStep) return;
    navigateToTab(currentStep.tab);
    const timer = setTimeout(() => {
      setLayoutNonce((n) => n + 1);
    }, 120);
    return () => clearTimeout(timer);
  }, [isTourActive, stepIndex, currentStep, navigateToTab]);

  const startTour = useCallback(() => {
    autoAdvanceOnCloseRef.current = false;
    setPausedForModal(false);
    setStepIndex(0);
    setIsTourActive(true);
    navigateToTab(INTERACTIVE_TOUR_STEPS[0].tab);
  }, [navigateToTab]);

  const endTour = useCallback(() => {
    autoAdvanceOnCloseRef.current = false;
    setPausedForModal(false);
    setIsTourActive(false);
  }, []);

  const nextStep = useCallback(() => {
    autoAdvanceOnCloseRef.current = false;
    setPausedForModal(false);
    setStepIndex((prev) => {
      if (prev + 1 >= INTERACTIVE_TOUR_STEPS.length) {
        setIsTourActive(false);
        return prev;
      }
      return prev + 1;
    });
  }, []);

  const prevStep = useCallback(() => {
    autoAdvanceOnCloseRef.current = false;
    setPausedForModal(false);
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const registerTarget = useCallback(
    (id: TourTargetId, ref: React.RefObject<TourViewRef | null>) => {
      targetRefs.current.set(id, ref);
      setLayoutNonce((n) => n + 1);
      return () => {
        if (targetRefs.current.get(id) === ref) {
          targetRefs.current.delete(id);
        }
      };
    },
    []
  );

  const getTargetRef = useCallback(
    (id: TourTargetId) => targetRefs.current.get(id),
    []
  );

  const registerScrollView = useCallback(
    (tab: TourTabName, ref: React.RefObject<TourScrollRef | null>) => {
      scrollRefs.current.set(tab, ref);
      return () => {
        if (scrollRefs.current.get(tab) === ref) {
          scrollRefs.current.delete(tab);
        }
      };
    },
    []
  );

  const getScrollViewRef = useCallback(
    (tab: TourTabName) => scrollRefs.current.get(tab),
    []
  );

  const setTabScrollY = useCallback((tab: TourTabName, y: number) => {
    scrollOffsets.current.set(tab, y);
  }, []);

  const getTabScrollY = useCallback(
    (tab: TourTabName) => scrollOffsets.current.get(tab) ?? 0,
    []
  );

  const notifyModalOpened = useCallback(
    (autoAdvanceOnClose = false) => {
      if (!isTourActive) return;
      autoAdvanceOnCloseRef.current = autoAdvanceOnClose;
      setPausedForModal(true);
    },
    [isTourActive]
  );

  const notifyModalClosed = useCallback(() => {
    if (!isTourActive) return;
    const shouldAdvance = autoAdvanceOnCloseRef.current;
    autoAdvanceOnCloseRef.current = false;
    setPausedForModal(false);
    if (shouldAdvance) {
      setStepIndex((prev) => {
        if (prev + 1 >= INTERACTIVE_TOUR_STEPS.length) {
          setIsTourActive(false);
          return prev;
        }
        return prev + 1;
      });
    } else {
      setLayoutNonce((n) => n + 1);
    }
  }, [isTourActive]);

  const notifyTargetPressed = useCallback(
    (id: TourTargetId) => {
      if (!isTourActive || !currentStep || currentStep.targetId !== id) {
        return;
      }
      if (currentStep.actionMode === 'TAP_NAV') {
        nextStep();
      } else if (currentStep.actionMode === 'MODAL') {
        notifyModalOpened(true);
      } else if (currentStep.id === 'step_settings_recovery') {
        notifyModalOpened(false);
      }
    },
    [isTourActive, currentStep, nextStep, notifyModalOpened]
  );

  const value = useMemo<TourContextValue>(
    () => ({
      isTourActive,
      pausedForModal,
      stepIndex,
      totalSteps: INTERACTIVE_TOUR_STEPS.length,
      currentStep,
      layoutNonce,
      startTour,
      nextStep,
      prevStep,
      endTour,
      registerTarget,
      getTargetRef,
      registerScrollView,
      getScrollViewRef,
      setTabScrollY,
      getTabScrollY,
      notifyTargetPressed,
      notifyModalOpened,
      notifyModalClosed,
    }),
    [
      isTourActive,
      pausedForModal,
      stepIndex,
      currentStep,
      layoutNonce,
      startTour,
      nextStep,
      prevStep,
      endTour,
      registerTarget,
      getTargetRef,
      registerScrollView,
      getScrollViewRef,
      setTabScrollY,
      getTabScrollY,
      notifyTargetPressed,
      notifyModalOpened,
      notifyModalClosed,
    ]
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useTour must be used inside TourProvider');
  }
  return ctx;
}

export function TourTarget({
  id,
  style,
  children,
}: {
  id: TourTargetId;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const { registerTarget } = useTour();
  const ref = useRef<TourViewRef | null>(null);

  useEffect(() => registerTarget(id, ref), [id, registerTarget]);

  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}
