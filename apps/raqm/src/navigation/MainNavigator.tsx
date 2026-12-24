import React, { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing, interpolateColor, useReducedMotion, FadeIn, FadeOut, Keyframe, type SharedValue } from 'react-native-reanimated';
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
import { crossfadeTheme } from '../components/ThemeCrossfade';
import { PressableScale } from '../components/PressableScale';
import { useSelectionStore } from '../store/selectionStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme';
import type { LaunchDeepLink } from '../../modules/sms-reader/src/SmsReader.types';

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<MainStackParamList>();
const TAB_WIDTH = 80;
const GLIDE = Easing.bezier(0.3, 0, 0, 1);
const TAB_ICONS = [HomeIcon, AnalyticsIcon, PeopleIcon];
const toggleIn = new Keyframe({
  0: { opacity: 0, transform: [{ rotate: '-60deg' }, { scale: 0.7 }] },
  100: { opacity: 1, transform: [{ rotate: '0deg' }, { scale: 1 }], easing: Easing.bezier(0.16, 1, 0.3, 1) },
}).duration(280);

interface TabItemProps {
  index: number;
  label: string;
  selected: boolean;
  pos: SharedValue<number>;
  darkP: SharedValue<number>;
  onPress: () => void;
}

function TabItem({ index, label, selected, pos, darkP, onPress }: TabItemProps) {
  const Icon = TAB_ICONS[index];
  // Light ink layer fades in only for unselected tabs on the dark bar.
  const lightInk = useAnimatedStyle(() => ({ opacity: darkP.value * Math.min(1, Math.abs(pos.value - index)) }));
  const darkInk = useAnimatedStyle(() => ({ opacity: 1 - darkP.value * Math.min(1, Math.abs(pos.value - index)) }));
  return (
    <PressableScale scaleTo={0.92} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress} className="w-[80px] h-[52px] items-center justify-center">
      <Animated.View style={darkInk} className="items-center">
        <Icon color={Colors.brandInk} size={21} />
        <Text className="font-inter-semibold text-[12px] text-brand-ink">{label}</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={lightInk} className="absolute inset-0 items-center justify-center">
        <Icon color={Colors.brandSurface} size={21} />
        <Text className="font-inter-semibold text-[12px] text-brand-surface">{label}</Text>
      </Animated.View>
    </PressableScale>
  );
}

function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const selecting = useSelectionStore((s) => s.selecting);
  const reduced = useReducedMotion();
  // Only Home has a dark design so far.
  const scheme = useColorScheme();
  const dark = scheme === 'dark' && state.index === 0;
  const pos = useSharedValue(state.index);
  const darkP = useSharedValue(dark ? 1 : 0);
  useEffect(() => {
    pos.value = withTiming(state.index, { duration: reduced ? 0 : 300, easing: GLIDE });
  }, [state.index, pos, reduced]);
  useEffect(() => {
    darkP.value = withTiming(dark ? 1 : 0, { duration: reduced ? 0 : 300, easing: GLIDE });
  }, [dark, darkP, reduced]);
  const barStyle = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(darkP.value, [0, 1], [Colors.brandSurface, Colors.homeTabBarDark]) }));
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pos.value * TAB_WIDTH }],
    backgroundColor: interpolateColor(darkP.value, [0, 1], [Colors.homeTabActive, Colors.homeTabActiveDark]),
  }));
  const fabStyle = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(darkP.value, [0, 1], [Colors.homeFab, Colors.homeFabDark]) }));
  if (selecting && state.index === 0) return null;

  return (
    <View pointerEvents="box-none" className="absolute left-[16px] right-[16px] flex-row items-center justify-between" style={{ bottom: insets.bottom + 12 }}>
      <Animated.View className="flex-row rounded-[40px] p-[4px]" style={[{ elevation: 3 }, barStyle]}>
        <Animated.View className="absolute left-[4px] top-[4px] w-[80px] h-[52px] rounded-[32px]" style={pillStyle} />
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          return (
            <TabItem
              key={route.key}
              index={index}
              label={route.name}
              selected={selected}
              pos={pos}
              darkP={darkP}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!selected && !event.defaultPrevented) navigation.navigate(route.name);
              }}
            />
          );
        })}
      </Animated.View>
      {state.index === 0 && (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} className="absolute right-[6px] bottom-[72px]">
          <PressableScale scaleTo={0.9} accessibilityRole="button" accessibilityLabel={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onPress={() => crossfadeTheme(scheme === 'dark' ? 'light' : 'dark')} className="size-12 rounded-full items-center justify-center" style={{ backgroundColor: dark ? Colors.homeTabActiveDark : Colors.brandSurface, elevation: 4 }}>
            <Animated.View key={scheme ?? 'light'} entering={reduced ? undefined : toggleIn}>
              {scheme === 'dark' ? <SunIcon color={Colors.brandInk} size={22} /> : <MoonIcon color={Colors.brandInk} size={22} />}
            </Animated.View>
          </PressableScale>
        </Animated.View>
      )}
      <PressableScale scaleTo={0.92} containerStyle={[{ width: 60, height: 60, borderRadius: 30, elevation: 5 }, fabStyle]} accessibilityRole="button" accessibilityLabel="Add transaction" onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('AddTransaction')} className="flex-1 items-center justify-center">
        <Text className="text-brand-ink text-[36px] leading-[42px]">+</Text>
      </PressableScale>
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
