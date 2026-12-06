import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { PinLockScreen } from './src/components/PinLockScreen';
import { AppText as Text } from './src/components/ScaledText';
import { AppProvider, useApp } from './src/context/AppContext';
import { AnalyticsScreen } from './src/screens/AnalyticsScreen';
import { BorrowerDetailScreen } from './src/screens/BorrowerDetailScreen';
import { BorrowersScreen } from './src/screens/BorrowersScreen';
import { CollectionSheetScreen } from './src/screens/CollectionSheetScreen';
import { CollectionsScreen } from './src/screens/CollectionsScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { LoanDetailScreen } from './src/screens/LoanDetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { COLORS } from './src/theme/colors';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function MainTabs() {
  const { t } = useApp();
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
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
          paddingBottom: Math.max(8, insets.bottom),
          minHeight: 58 + Math.max(8, insets.bottom),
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
  const { ready, isLocked, t } = useApp();

  if (!ready) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>{t.common.loading}</Text>
      </SafeAreaView>
    );
  }

  if (isLocked) {
    return <PinLockScreen />;
  }

  return (
    <NavigationContainer>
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
        <Stack.Screen
          name="CollectionSheet"
          component={CollectionSheetScreen}
          options={{ title: t.collections.sheetViewBtn }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <AppShell />
      </AppProvider>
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
});
