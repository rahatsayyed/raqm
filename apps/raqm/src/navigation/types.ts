import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { ParsedTransaction } from '@rahatsayyed/bank-sms-parser';

export type OnboardingStackParamList = {
  Welcome: undefined;
  Permissions: undefined;
  DateRange: undefined;
  ScanningProgress: undefined;
  // Onboarding-v3: account selection is now folded into ScanComplete (item 6 of the
  // fix list) — this route is kept registered for type/back-compat only, nothing
  // navigates here anymore.
  AccountSelection: undefined;
  ScanComplete: undefined;
  ManualAccountSetup: undefined;
  // accountCount/totalBalance/currency: legacy params from ManualAccountSetupScreen's
  // direct exit. userName: new NameEntry -> SetupComplete handoff. All optional so
  // either caller can navigate here without the other's fields.
  SetupComplete: { accountCount?: number; totalBalance?: number; currency?: string; userName?: string } | undefined;
  BudgetSetup: { categorySpend?: Record<string, number> } | undefined;
  SignUp: undefined;
  NameEntry: undefined;
  // iOS-only: no SMS access, so this replaces the Android scan flow entirely.
  ImportStatement: undefined;
  OTPVerification: { email: string };
  // Reuses the main stack's GPayPdfImportScreen — see Task 17: OnboardingNavigator
  // and MainNavigator are mutually-exclusive siblings under AppNavigator (swapped by
  // isOnboardingComplete), never mounted together, so GPayPdfImport must be its own
  // route here rather than reached via navigation.getParent().
  GPayPdfImport: undefined;
};

export type MainTabParamList = {
  Home: undefined;
  Analytics: undefined;
  Split: undefined;
};

// Push screens that sit on top of the tab navigator
export type MainStackParamList = {
  Tabs: NavigatorScreenParams<MainTabParamList> | undefined;
  // initialQuery/focusSearch: set by "View Merchant" (TransactionDetail) and the
  // TopHeader search icon respectively, to pre-filter/open the ledger search.
  // TransactionsScreen consumes them once then clears via setParams.
  Transactions: { initialQuery?: string; focusSearch?: boolean } | undefined;
  More: undefined;
  TransactionDetail: { transactionId: number };
  // shared*: content another app shared to Raqm, used only to pre-fill the form
  AddTransaction: { pickedCategoryId?: number; pickedSubcategoryId?: number; sharedText?: string; sharedImage?: string; shareId?: number } | undefined;
  // Reached from shortcut/tile/widgets (deepLinks.ts); only optional startVoice is set on entry.
  QuickAddCash: { pickedCategoryId?: number; pickedSubcategoryId?: number; startVoice?: boolean } | undefined;
  EditTransaction: {
    transactionId: number;
    pickedCategoryId?: number;
    pickedSubcategoryId?: number;
  };
  CategoryPicker: { pickKey?: string; returnTo: 'AddTransaction' | 'AxioImport' | 'EditTransaction' | 'QuickAddCash'; transactionId?: number; direction?: 'expense' | 'income' };
  AccountDetail: { bankName: string; last4?: string };
  GroceryListDetail: { listId: number; listName: string };
  Budgets: undefined;
  NamedBudget: { budgetId?: number } | undefined;
  NotificationSettings: undefined;
  NotificationApps: undefined;
  HideBalances: undefined;
  BackupRestore: undefined;
  CategoryDetail: { categoryId: number; categoryName: string; period?: string };
  DeletedTransactions: undefined;
  Import: undefined;
  StatementImport: undefined;
  ExchangeRates: undefined;
  AxioImport: { pickedKey?: string; pickedCategoryId?: number; pickedSubcategoryId?: number } | undefined;
  GPayPdfImport: undefined;
  Grocery: undefined;
  DuesReminders: undefined;
  Transfer: undefined;
  Goals: undefined;
  Insights: undefined;
  NetWorth: undefined;
  // txId: record an existing transaction as money lent, borrowed or repaid
  Loans: { txId?: number } | undefined;
  // name/amount/dueDate prefill a new bill from a detected recurring charge
  Bill: { reminderId?: number; name?: string; amount?: number; dueDate?: number } | undefined;
  // returnTo: set when SplitCreateScreen's "+ Create new circle" button opens
  // this screen — gates the per-row "Use this circle" affordance that
  // popTo's back into SplitCreate with pickedCircleId.
  SplitCircles: { returnTo?: 'SplitCreate' } | undefined;
  // pickedCircleId: round-trip param from SplitCircles's "Use this circle"
  // action. SplitCreateScreen consumes it once then clears via setParams.
  SplitCreate: { sourceTxId?: number; prefillTitle?: string; prefillAmount?: number; pickedCircleId?: number } | undefined;
  SplitReview: {
    title: string;
    totalAmount: number;
    sourceTxId: number | null;
    description: string | null;
    participants: { name: string; phoneNumber: string | null; shareAmount: number; isSelf: boolean }[];
  };
  SplitDetail: { splitId: number };
  Rules: { section?: 'category' | 'merchant' | 'amount' | 'word_match' | 'privacy' | 'custom' } | undefined;
  SmartRule: { ruleId?: number } | undefined;
  ManageAccounts: undefined;
  ManageCategories: undefined;
  ManageTags: undefined;
  SmsInbox: undefined;
  NeedsAttention: undefined;
  ConfirmPayment: { suggestionId: number } | { failedSmsId: number };
  SmsThread: { key: string };
  CategoryOverview: undefined;
  SpendDetail:
    | { filterType: 'category'; categoryId: number; categoryName: string }
    | { filterType: 'account'; bankName: string; last4?: string }
    | { filterType: 'merchant'; merchant: string };
};

export type OnboardingScreenProps<T extends keyof OnboardingStackParamList> =
  NativeStackScreenProps<OnboardingStackParamList, T>;

export type MainTabScreenProps<T extends keyof MainTabParamList> =
  BottomTabScreenProps<MainTabParamList, T>;

export type MainStackScreenProps<T extends keyof MainStackParamList> =
  NativeStackScreenProps<MainStackParamList, T>;
