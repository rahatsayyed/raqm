import React, { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { View, Pressable, Text, useColorScheme } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { NavigationProp } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { MainTabParamList, MainStackParamList } from './types';
import { DashboardScreen } from '../screens/main/DashboardScreen';
import { TransactionsScreen } from '../screens/main/TransactionsScreen';
import { AnalyticsScreen } from '../screens/main/AnalyticsScreen';
import { SplitScreen } from '../screens/main/SplitScreen';
import { GroceryScreen } from '../screens/main/GroceryScreen';
import { MoreScreen } from '../screens/main/MoreScreen';
import { TransactionDetailScreen } from '../screens/main/TransactionDetailScreen';
import { AddTransactionScreen } from '../screens/main/AddTransactionScreen';
import { QuickAddCashScreen } from '../screens/main/QuickAddCashScreen';
import { EditTransactionScreen } from '../screens/main/EditTransactionScreen';
import { CategoryPickerScreen } from '../screens/main/CategoryPickerScreen';
import { AccountDetailScreen } from '../screens/main/AccountDetailScreen';
import { GroceryListDetailScreen } from '../screens/main/GroceryListDetailScreen';
import { BudgetsScreen } from '../screens/main/BudgetsScreen';
import { NotificationSettingsScreen } from '../screens/main/NotificationSettingsScreen';
import { NotificationAppsScreen } from '../screens/main/NotificationAppsScreen';
import { HideBalancesScreen } from '../screens/main/HideBalancesScreen';
import { BackupRestoreScreen } from '../screens/main/BackupRestoreScreen';
import { CategoryDetailScreen } from '../screens/main/CategoryDetailScreen';
import { DeletedTransactionsScreen } from '../screens/main/DeletedTransactionsScreen';
import { ImportScreen } from '../screens/main/ImportScreen';
import { StatementImportScreen } from '../screens/main/StatementImportScreen';
import { ExchangeRatesScreen } from '../screens/main/ExchangeRatesScreen';
import { AxioImportScreen } from '../screens/main/AxioImportScreen';
import { GPayPdfImportScreen } from '../screens/main/GPayPdfImportScreen';
import { DuesRemindersScreen } from '../screens/main/DuesRemindersScreen';
import { BillScreen } from '../screens/main/BillScreen';
import { NamedBudgetScreen } from '../screens/main/NamedBudgetScreen';
import { SmartRuleScreen } from '../screens/main/SmartRuleScreen';
import { TransferScreen } from '../screens/main/TransferScreen';
import { LoansScreen } from '../screens/main/LoansScreen';
import { GoalsScreen } from '../screens/main/GoalsScreen';
import { InsightsScreen } from '../screens/main/InsightsScreen';
import { NetWorthScreen } from '../screens/main/NetWorthScreen';
import { RulesScreen } from '../screens/main/RulesScreen';
import { ManageAccountsScreen } from '../screens/main/ManageAccountsScreen';
import { ManageCategoriesScreen } from '../screens/main/ManageCategoriesScreen';
import { ManageTagsScreen } from '../screens/main/ManageTagsScreen';
import { SmsInboxScreen } from '../screens/main/SmsInboxScreen';
import { NeedsAttentionScreen } from '../screens/main/NeedsAttentionScreen';
import { ConfirmPaymentScreen } from '../screens/main/ConfirmPaymentScreen';
import { SmsThreadScreen } from '../screens/main/SmsThreadScreen';
import { CategoryOverviewScreen } from '../screens/main/CategoryOverviewScreen';
import { SpendDetailScreen } from '../screens/main/SpendDetailScreen';
import { SplitCirclesScreen } from '../screens/main/SplitCirclesScreen';
import { SplitCreateScreen } from '../screens/main/SplitCreateScreen';
import { SplitReviewScreen } from '../screens/main/SplitReviewScreen';
import { SplitDetailScreen } from '../screens/main/SplitDetailScreen';
import { HomeIcon, AnalyticsIcon, PeopleIcon, SunIcon, MoonIcon } from '../components/TabIcon';
import { saveThemeOverride } from '../services/themeOverride';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme';
import type { LaunchDeepLink } from '../../modules/sms-reader/src/SmsReader.types';

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<MainStackParamList>();
const TAB_WIDTH = 80;

function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const icons = [HomeIcon, AnalyticsIcon, PeopleIcon];
  // Only Home has a dark design so far.
  const scheme = useColorScheme();
  const dark = scheme === 'dark' && state.index === 0;
  const pillX = useSharedValue(state.index * TAB_WIDTH);
  useEffect(() => {
    pillX.value = withTiming(state.index * TAB_WIDTH, { duration: 260, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [state.index, pillX]);
  const pillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: pillX.value }] }));
  const ink = dark ? Colors.brandSurface : Colors.brandInk;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', backgroundColor: dark ? Colors.homeTabBarDark : Colors.brandSurface, borderRadius: 40, padding: 4, elevation: 3 }}>
        <Animated.View style={[{ position: 'absolute', left: 4, top: 4, width: TAB_WIDTH, height: 52, borderRadius: 32, backgroundColor: dark ? Colors.homeTabActiveDark : Colors.homeTabActive }, pillStyle]} />
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          const Icon = icons[index];
          const color = selected ? Colors.brandInk : ink;
          return (
            <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={route.name} onPress={() => { const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true }); if (!selected && !event.defaultPrevented) navigation.navigate(route.name); }} style={{ width: TAB_WIDTH, height: 52, alignItems: 'center', justifyContent: 'center' }}>
              <Icon color={color} size={21} />
              <Text style={{ color, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{route.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {state.index === 0 && (
        <Pressable accessibilityRole="button" accessibilityLabel={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onPress={() => void saveThemeOverride(scheme === 'dark' ? 'light' : 'dark')} style={{ position: 'absolute', right: 6, bottom: 72, width: 48, height: 48, borderRadius: 24, backgroundColor: dark ? Colors.homeTabActiveDark : Colors.brandSurface, alignItems: 'center', justifyContent: 'center', elevation: 4 }}>
          {scheme === 'dark' ? <SunIcon color={Colors.brandInk} size={22} /> : <MoonIcon color={Colors.brandInk} size={22} />}
        </Pressable>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel="Add transaction" onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('AddTransaction')} style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: dark ? Colors.homeFabDark : Colors.homeFab, alignItems: 'center', justifyContent: 'center', elevation: 5 }}>
        <Text style={{ color: Colors.brandInk, fontSize: 36, lineHeight: 42 }}>+</Text>
      </Pressable>
    </View>
  );
}

function TabNavigator() {
  return (
    <Tab.Navigator tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift' }}>
      <Tab.Screen name="Home" component={DashboardScreen} />
      <Tab.Screen name="Analytics" component={AnalyticsScreen} />
      <Tab.Screen name="Split" component={SplitScreen} />
    </Tab.Navigator>
  );
}

// Cold start from the widget/shortcut used to always mount on "Tabs" (Home) first, then
// navigate() to QuickAddCash once deepLinks.ts drained the launch extra — visible as a flash
// of Home before the sheet slid up. Passing the already-drained link straight into
// initialRouteName/initialParams here means QuickAddCash (or TransactionDetail) is the first
// thing ever rendered, no flash, no extra navigate() call for this case.
function initialRouteFor(link: LaunchDeepLink | null): keyof MainStackParamList {
  if (link?.openQuickAdd) return 'QuickAddCash';
  if (typeof link?.openTransaction === 'number') return 'TransactionDetail';
  return 'Tabs';
}

export function MainNavigator({ launchDeepLink = null }: { launchDeepLink?: LaunchDeepLink | null }) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={initialRouteFor(launchDeepLink)}>
      <Stack.Screen name="Tabs" component={TabNavigator} />
      <Stack.Screen name="Transactions" component={TransactionsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="More" component={MoreScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen
        name="TransactionDetail"
        component={TransactionDetailScreen}
        options={{ animation: 'slide_from_right' }}
        initialParams={
          typeof launchDeepLink?.openTransaction === 'number'
            ? { transactionId: launchDeepLink.openTransaction }
            : undefined
        }
      />
      <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen
        name="QuickAddCash"
        component={QuickAddCashScreen}
        options={{ animation: 'slide_from_bottom' }}
        initialParams={launchDeepLink?.startVoice ? { startVoice: true } : undefined}
      />
      <Stack.Screen name="EditTransaction" component={EditTransactionScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="CategoryPicker" component={CategoryPickerScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="AccountDetail" component={AccountDetailScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Grocery" component={GroceryScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SplitCircles" component={SplitCirclesScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SplitCreate" component={SplitCreateScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="SplitReview" component={SplitReviewScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SplitDetail" component={SplitDetailScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="GroceryListDetail" component={GroceryListDetailScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Budgets" component={BudgetsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="NotificationApps" component={NotificationAppsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="HideBalances" component={HideBalancesScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="BackupRestore" component={BackupRestoreScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="CategoryDetail" component={CategoryDetailScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="DeletedTransactions" component={DeletedTransactionsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Import" component={ImportScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="StatementImport" component={StatementImportScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="ExchangeRates" component={ExchangeRatesScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="AxioImport" component={AxioImportScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="GPayPdfImport" component={GPayPdfImportScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="DuesReminders" component={DuesRemindersScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Bill" component={BillScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Goals" component={GoalsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="NetWorth" component={NetWorthScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Insights" component={InsightsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Loans" component={LoansScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Transfer" component={TransferScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SmartRule" component={SmartRuleScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="NamedBudget" component={NamedBudgetScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Rules" component={RulesScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="CategoryOverview" component={CategoryOverviewScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SpendDetail" component={SpendDetailScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="ManageAccounts" component={ManageAccountsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="ManageCategories" component={ManageCategoriesScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="ManageTags" component={ManageTagsScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SmsInbox" component={SmsInboxScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="NeedsAttention" component={NeedsAttentionScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="ConfirmPayment" component={ConfirmPaymentScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="SmsThread" component={SmsThreadScreen} options={{ animation: 'slide_from_right' }} />
    </Stack.Navigator>
  );
}
