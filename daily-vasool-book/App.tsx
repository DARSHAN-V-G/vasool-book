import './src/services/backgroundBackupTask';
import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  createNavigationContainerRef,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';
import { PinLockScreen } from './src/components/PinLockScreen';
import { AppText as Text } from './src/components/ScaledText';
import { TourOverlay } from './src/components/TourOverlay';
import { AppProvider, useApp } from './src/context/AppContext';
import { TourProvider } from './src/context/TourContext';
import { AnalyticsScreen } from './src/screens/AnalyticsScreen';
import { BorrowerDetailScreen } from './src/screens/BorrowerDetailScreen';
import { BorrowersScreen } from './src/screens/BorrowersScreen';
import { CollectionsScreen } from './src/screens/CollectionsScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { GoogleAuthScreen } from './src/screens/GoogleAuthScreen';
import { LoanDetailScreen } from './src/screens/LoanDetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { COLORS } from './src/theme/colors';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const rootNavigationRef = createNavigationContainerRef<any>();

function MainTabs() {
  const { t } = useApp();

  return (
    <Tab.Navigator
      safeAreaInsets={{ bottom: 0 }}
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: COLORS.surface },
        headerTitleStyle: { color: COLORS.textPrimary, fontWeight: '700' },
        headerTitle: ({ children }) => (
          <Text
            style={{ color: COLORS.textPrimary, fontWeight: '700', fontSize: 17 }}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
          >
            {children}
          </Text>
        ),
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarAllowFontScaling: false,
        tabBarLabelStyle: {
          fontSize: 10.5,
          fontWeight: '600',
        },
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          paddingTop: 6,
          paddingBottom: 6,
          height: 58,
        },
        tabBarIcon: ({ color, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'DashboardTab') iconName = 'home-outline';
          else if (route.name === 'CollectionsTab') iconName = 'cash-outline';
          else if (route.name === 'BorrowersTab') iconName = 'people-outline';
          else if (route.name === 'AnalyticsTab') iconName = 'bar-chart-outline';
          else if (route.name === 'SettingsTab') iconName = 'settings-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="DashboardTab"
        component={DashboardScreen}
        options={{ title: t.appName, tabBarLabel: t.tabs.dashboard }}
      />
      <Tab.Screen
        name="CollectionsTab"
        component={CollectionsScreen}
        options={{ title: t.collections.title, tabBarLabel: t.tabs.collections }}
      />
      <Tab.Screen
        name="BorrowersTab"
        component={BorrowersScreen}
        options={{ title: t.borrowers.title, tabBarLabel: t.tabs.borrowers }}
      />
      <Tab.Screen
        name="AnalyticsTab"
        component={AnalyticsScreen}
        options={{ title: t.analytics.title, tabBarLabel: t.tabs.analytics }}
      />
      <Tab.Screen
        name="SettingsTab"
        component={SettingsScreen}
        options={{ title: t.settings.title, tabBarLabel: t.tabs.settings }}
      />
    </Tab.Navigator>
  );
}

function AppShell() {
  const { ready, isLocked, startupAuthComplete, t } = useApp();

  if (!ready) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>{t.common.loading}</Text>
      </SafeAreaView>
    );
  }

  if (!startupAuthComplete) {
    return <GoogleAuthScreen />;
  }

  if (isLocked) {
    return <PinLockScreen />;
  }

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: COLORS.surface }}
    >
      <TourProvider navigationRef={rootNavigationRef}>
        <NavigationContainer ref={rootNavigationRef}>
          <Stack.Navigator
            screenOptions={{
              headerStyle: { backgroundColor: COLORS.surface },
              headerTintColor: COLORS.primary,
              headerTitleStyle: { color: COLORS.textPrimary, fontWeight: '700' },
              headerTitle: ({ children }) => (
                <Text
                  style={{ color: COLORS.textPrimary, fontWeight: '700', fontSize: 17 }}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {children}
                </Text>
              ),
            }}
          >
            <Stack.Screen
              name="Tabs"
              component={MainTabs}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="BorrowerDetail"
              component={BorrowerDetailScreen}
              options={{ title: t.borrowerDetail.title }}
            />
            <Stack.Screen
              name="LoanDetail"
              component={LoanDetailScreen}
              options={{ title: t.loanDetail.title }}
            />
          </Stack.Navigator>
        </NavigationContainer>
        <TourOverlay />
      </TourProvider>
    </SafeAreaView>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <SafeAreaView style={styles.errorScreen}>
          <Text style={styles.errorTitle}>Unable to start Daily Vasool Book</Text>
          <Text style={styles.errorBody}>{this.state.error.message}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => this.setState({ error: null })}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <AppProvider>
          <StatusBar style="dark" />
          <AppShell />
        </AppProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  errorScreen: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  errorBody: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 14,
  },
});
