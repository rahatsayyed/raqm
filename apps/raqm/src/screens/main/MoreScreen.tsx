import React, { useMemo, useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, Linking, FlatList, Modal, Share, Switch } from 'react-native';
import { File } from 'expo-file-system';
import { useFocusEffect } from '@react-navigation/native';
import { Colors } from '../../theme';
import { useAppStore } from '../../store/appStore';
import { useTxStore } from '../../store/txStore';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainStackParamList } from '../../navigation/types';
import { rescanTransactionsRange, runPostImportDetection } from '../../services/rescan';
import { buildMonthlySummary, exportCsv, exportPdf } from '../../services/export';
import { shareDiagnosticLogs } from '../../services/diagnosticLogs';
import { RescanModal } from '../../components/RescanModal';
import { EditFieldSheet } from '../../components/EditFieldSheet';
import { parseImportCsv } from '../../services/csvImport';
import {
  syncDiscoveredAccounts, getCategoryRules, getTransactionGroups,
  getSetting, setSetting, insertCsvRows,
} from '../../db/database';
import { SmsReader } from '../../native/SmsReader';
import { getCycleConfig, setCycleMode, setCycleDays } from '../../services/cycle';
import { rescheduleSummaries } from '../../notifications/notifications';
import { LAST_WORKING_DAY, type CycleMode } from '../../utils/period';
import {
  BankIcon, BanknoteIcon, RefreshIcon, ExportIcon, TrashIcon,
  GearIcon, InfoIcon, ChevronRightIcon,
  RuleIcon, HelpIcon, LockIcon,
  PaletteIcon, SupportAgentIcon, ImportIcon, CalendarMonthIcon, FlagIcon,
  LayersIcon, PinIcon, WalletIcon, MergeIcon, TrendingUpIcon,
  CircleHelpIcon, PhoneIcon, GroupWorkIcon, BackIcon, NotificationIcon,
  PencilIcon, MailIcon, DiagnosticLogIcon, PeopleIcon,
} from '../../components/TabIcon';
import { FEEDBACK_EMAIL } from '../../constants/support';
import { canUseDeviceAuth, isAppLockEnabled, setAppLockEnabled } from '../../services/auth/appLock';

const MONTH_START_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

type RowDef = {
  key: string;
  label: string;
  Icon: React.ComponentType<{ color: string; size?: number }>;
  meta?: string;
  onPress?: () => void;
  /** Menu item exists in the target IA but has no real feature behind it yet — render inert. */
  comingSoon?: boolean;
  /** Toggle rows render a Switch instead of the navigate chevron and have no onPress. */
  toggle?: { value: boolean; onValueChange: (value: boolean) => void };
};

type SectionDef = { title: string; rows: RowDef[] };

function Row({ row, isLast }: { row: RowDef; isLast: boolean }) {
  return (
    <TouchableOpacity
      className={`flex-row items-center justify-between py-md ${!isLast ? 'border-b border-border-subtle' : ''} ${row.comingSoon ? 'opacity-40' : ''}`}
      onPress={row.comingSoon || row.toggle ? undefined : row.onPress}
      activeOpacity={row.comingSoon || row.toggle ? 1 : 0.6}
    >
      <View className="flex-row items-center gap-sm">
        <row.Icon color={Colors.inkLabel} size={16} />
        <Text className="font-inter text-body-standard text-on-surface">{row.label}</Text>
      </View>
      <View className="flex-row items-center gap-xs">
        {row.toggle ? (
          <Switch
            value={row.toggle.value}
            onValueChange={row.toggle.onValueChange}
            trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
          />
        ) : row.comingSoon ? (
          <Text className="font-inter text-annotation text-ink-label">Soon</Text>
        ) : (
          <>
            {row.meta && <Text className="font-inter text-annotation text-ink-label">{row.meta}</Text>}
            <ChevronRightIcon color={Colors.inkLabel} size={18} />
          </>
        )}
      </View>
    </TouchableOpacity>
  );
}

export function MoreScreen() {
  const { userName, userPhone, userEmail, setUserName, setUserPhone, setUserEmail } = useAppStore();
  const transactions = useTxStore((s) => s.txs);
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParamList>>();

  const [rescanStatus, setRescanStatus] = useState<'idle' | 'scanning' | 'done'>('idle');
  const [rescanCount, setRescanCount] = useState(0);
  const [rescanModalVisible, setRescanModalVisible] = useState(false);
  const [ruleCount, setRuleCount] = useState<number | null>(null);
  const [groupCount, setGroupCount] = useState<number | null>(null);
  const [monthStartDay, setMonthStartDay] = useState(1);
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [cycleMode, setCycleModeState] = useState<CycleMode>('calendar');
  const [cycleDays, setCycleDaysState] = useState(30);
  const [showCycleTypePicker, setShowCycleTypePicker] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [editField, setEditField] = useState<'name' | 'phone' | 'email' | 'upiId' | 'cycleDays' | null>(null);
  const [upiId, setUpiId] = useState('');
  const [appLock, setAppLock] = useState(false);

  // These screens stay mounted beneath pushed screens, so counts can go stale
  // without a focus-triggered reload (e.g. deleting a rule, then coming back).
  useFocusEffect(
    useCallback(() => {
      getCategoryRules().then((rules) => setRuleCount(rules.length));
      getTransactionGroups().then((groups) => setGroupCount(groups.length));
      getSetting('month_start_day').then((day) => setMonthStartDay(day ? Number(day) : 1));
      getCycleConfig().then((cfg) => { setCycleModeState(cfg.mode); setCycleDaysState(cfg.days); });
      getSetting('upi_id').then((id) => setUpiId(id ?? ''));
      isAppLockEnabled().then(setAppLock);
    }, []),
  );

  // Turning ON requires a usable device credential — otherwise the lock screen
  // would have no way to be unlocked. Turning OFF is immediate and needs no
  // confirmation: the user already passed the lock to reach More.
  const handleToggleAppLock = async (value: boolean) => {
    if (value) {
      const usable = await canUseDeviceAuth();
      if (!usable) {
        Alert.alert(
          'No screen lock found',
          "Set up a fingerprint, PIN, pattern or password in your phone's settings first, then turn on App Lock.",
        );
        return;
      }
    }
    try {
      await setAppLockEnabled(value);
      setAppLock(value);
    } catch {
      // Persist failed — leave `appLock` (and thus the switch) showing its
      // prior value rather than optimistically showing a state that was
      // never actually saved. This is a security-relevant setting: a user
      // believing lock is ON when it silently isn't is worse than a toggle
      // that visibly failed to move.
      Alert.alert("Couldn't save setting", 'Please try again.');
    }
  };


  const handleSelectCycleMode = async (mode: CycleMode) => {
    setCycleModeState(mode);
    setShowCycleTypePicker(false);
    await setCycleMode(mode);
  };

  const handleSelectMonthStartDay = async (day: number) => {
    setMonthStartDay(day);
    setShowDayPicker(false);
    await setSetting('month_start_day', String(day));
    // Mirror into native prefs so the Budget/Category widgets honour the same period
    // boundary (they cannot read app_settings without a second SQLite connection).
    // Fire-and-forget: a mirror failure must never fail the user's settings change.
    SmsReader.setMonthStartDay(day).catch(() => {});
    rescheduleSummaries().catch(() => {});
  };

  const initials = useMemo(() => {
    const parts = userName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'R';
    return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  }, [userName]);

  const handleScan = async (from: number, to: number) => {
    setRescanModalVisible(false);
    setRescanStatus('scanning');
    setRescanCount(0);
    try {
      const { found } = await rescanTransactionsRange(from, to, count => setRescanCount(count));
      await syncDiscoveredAccounts();
      setRescanStatus('done');
      Alert.alert(
        'Scan complete',
        found === 0 ? 'No missing transactions found.' : `${found} missing transaction${found === 1 ? '' : 's'} added.`,
      );
    } catch (e) {
      setRescanStatus('idle');
      Alert.alert('Scan failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

  const handleImportCsv = async () => {
    if (csvImporting) return;
    try {
      const pick = await File.pickFileAsync({
        mimeTypes: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain'],
      });
      if (pick.canceled || !pick.result) return;

      const text = await pick.result.text();
      const { rows, skipped } = parseImportCsv(text);
      if (rows.length === 0) {
        Alert.alert('Nothing to import', 'No rows with a recognizable date and amount were found in that file.');
        return;
      }

      Alert.alert(
        'Import CSV',
        `Found ${rows.length} transaction${rows.length === 1 ? '' : 's'}` +
          (skipped > 0 ? ` (${skipped} row${skipped === 1 ? '' : 's'} skipped — missing date/amount).` : '.'),
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Import',
            onPress: async () => {
              setCsvImporting(true);
              try {
                const { inserted, duplicates } = await insertCsvRows(rows);
                await useTxStore.getState().refresh();
                if (inserted > 0) void runPostImportDetection();
                Alert.alert(
                  'Import complete',
                  `${inserted} transaction${inserted === 1 ? '' : 's'} added` +
                    (duplicates > 0 ? `, ${duplicates} already present (skipped).` : '.'),
                );
              } catch (e) {
                Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
              } finally {
                setCsvImporting(false);
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

  const handleExportData = async () => {
    try {
      const summary = await buildMonthlySummary(new Date());
      Alert.alert(
        'Export transactions',
        `This month: income ₹${summary.income.toFixed(0)} · spent ₹${summary.expense.toFixed(0)} · savings ${summary.savingsRate.toFixed(0)}%`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Export CSV',
            onPress: async () => {
              try {
                await exportCsv();
              } catch (e) {
                Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
              }
            },
          },
          {
            text: 'Export PDF (this month)',
            onPress: async () => {
              try {
                await exportPdf(new Date());
              } catch (e) {
                Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

  // Android's native alert dialog supports at most 3 buttons — a 4th (Cancel + 3 ranges)
  // gets silently dropped and can misroute the remaining callbacks. Cancel is dropped here
  // since tapping outside the dialog (or the back button) already dismisses it on Android.
  const handleShareDiagnosticLogs = () => {
    Alert.alert('Export diagnostic logs', 'Choose a time range', [
      { text: '1 hour', onPress: () => runShareDiagnosticLogs(1) },
      { text: '1 day', onPress: () => runShareDiagnosticLogs(24) },
      { text: '7 days', onPress: () => runShareDiagnosticLogs(168) },
    ]);
  };

  const runShareDiagnosticLogs = async (hours: number) => {
    try {
      await shareDiagnosticLogs(hours);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

  const handleAppearance = () => {
    Alert.alert('Appearance', 'Raqm is dark-only for now — a light theme is planned.');
  };

  const handleAbout = () => {
    const version = require('../../../app.json').expo.version as string;
    Alert.alert('About Raqm', `Raqm v${version}\nA private, on-device finance tracker.`);
  };

  const handleInviteFriends = () => {
    Share.share({
      message: 'I track my spending privately, on-device, with Raqm — no cloud, no ads. Worth a look.',
    }).catch(() => {});
  };


  const rescanLabel =
    rescanStatus === 'scanning' ? `Re-scanning… ${rescanCount} found` : 'Re-scan SMS';

  // Section layout follows MORE.md's target IA. Rows with real functionality are wired;
  // items with no screen/feature behind them yet render as inert "Soon" placeholders
  // instead of being built out or silently dropped (DESIGN.md: silence is a feature,
  // but so is an honest, visible roadmap item).
  // Exactly the 8 MONEY / 3 PRIVACY & SECURITY / 6 DATA / 4 APP / 6 SUPPORT / 2 ACCOUNT
  // rows from MORE.md, in its order. Grocery lists and Recurring payments (real
  // features, not in MORE.md) were dropped from here per explicit decision — Recurring
  // stays reachable via the Analytics tab; Grocery's menu entry can come back as its
  // own scoped task.
  const sections: SectionDef[] = [
    {
      title: 'MONEY',
      rows: [
        { key: 'manage-accounts', label: 'Accounts', Icon: BankIcon, onPress: () => navigation.navigate('ManageAccounts') },
        { key: 'cycle-type', label: 'Budget Cycle', Icon: CalendarMonthIcon, meta: cycleMode === 'fixed' ? `Every ${cycleDays} days` : 'Calendar month', onPress: () => setShowCycleTypePicker(true) },
        ...(cycleMode === 'fixed'
          ? [{ key: 'cycle-days', label: 'Cycle Length', Icon: CalendarMonthIcon, meta: `${cycleDays} days`, onPress: () => setEditField('cycleDays') }]
          : [{ key: 'month-start', label: 'Month Start Date', Icon: CalendarMonthIcon, meta: monthStartDay === LAST_WORKING_DAY ? 'Last working day' : ordinal(monthStartDay), onPress: () => setShowDayPicker(true) }]),
        { key: 'budgets', label: 'Budgets', Icon: BanknoteIcon, onPress: () => navigation.navigate('Budgets') },
        { key: 'categories', label: 'Categories', Icon: LayersIcon, comingSoon: true },
        { key: 'tags', label: 'Tags', Icon: PinIcon, comingSoon: true },
        {
          key: 'rules',
          label: 'Rules',
          Icon: RuleIcon,
          meta: ruleCount == null && groupCount == null ? undefined : `${(ruleCount ?? 0) + (groupCount ?? 0)}`,
          onPress: () => navigation.navigate('Rules'),
        },
        { key: 'dues-reminders', label: 'Bills & Reminders', Icon: FlagIcon, onPress: () => navigation.navigate('DuesReminders') },
        { key: 'weekly-summary', label: 'Weekly Summary', Icon: TrendingUpIcon, comingSoon: true },
      ],
    },
    {
      title: 'PRIVACY & SECURITY',
      rows: [
        { key: 'permissions', label: 'Permissions', Icon: GearIcon, onPress: () => Linking.openSettings() },
        { key: 'app-lock', label: 'App Lock', Icon: LockIcon, toggle: { value: appLock, onValueChange: handleToggleAppLock } },
        { key: 'hide-balances', label: 'Hide Balances', Icon: WalletIcon, onPress: () => navigation.navigate('HideBalances') },
        {
          key: 'notification-apps',
          label: 'Read Bank Notification',
          Icon: NotificationIcon,
          onPress: () => navigation.navigate('NotificationApps'),
        },
      ],
    },
    {
      title: 'DATA',
      rows: [
        { key: 'rescan', label: rescanLabel, Icon: RefreshIcon, onPress: rescanStatus === 'scanning' ? undefined : () => setRescanModalVisible(true) },
        { key: 'import-csv', label: 'Import', Icon: ImportIcon, onPress: () => navigation.navigate('Import') },
        { key: 'export', label: 'Export', Icon: ExportIcon, onPress: handleExportData },
        { key: 'deleted', label: 'Deleted Transactions', Icon: TrashIcon, onPress: () => navigation.navigate('DeletedTransactions') },
        { key: 'backup-restore', label: 'Backup & Restore', Icon: MergeIcon, onPress: () => navigation.navigate('BackupRestore') },
        { key: 'report-undetected-sms', label: 'Report Undetected SMS & Apps', Icon: FlagIcon, onPress: () => navigation.navigate('SmsInbox') },
      ],
    },
    {
      title: 'APP',
      rows: [
        { key: 'appearance', label: 'Theme', Icon: PaletteIcon, onPress: handleAppearance },
        { key: 'notifications', label: 'Notifications', Icon: NotificationIcon, onPress: () => navigation.navigate('NotificationSettings') },
        { key: 'invite-friends', label: 'Invite Friends', Icon: GroupWorkIcon, onPress: handleInviteFriends },
        { key: 'about', label: 'About', Icon: InfoIcon, onPress: handleAbout },
      ],
    },
    {
      title: 'SUPPORT',
      rows: [
        { key: 'diagnosticLogs', label: 'Share diagnostic logs', Icon: DiagnosticLogIcon, onPress: handleShareDiagnosticLogs },
        { key: 'help-center', label: 'Help Center', Icon: CircleHelpIcon, comingSoon: true },
        { key: 'feedback', label: 'Feedback', Icon: SupportAgentIcon, onPress: () => Linking.openURL(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Raqm Feedback')}`) },
        { key: 'feature-request', label: 'Feature Request', Icon: HelpIcon, onPress: () => Linking.openURL(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Raqm Feature Request')}`) },
        { key: 'privacy-policy', label: 'Privacy Policy', Icon: LockIcon, comingSoon: true },
        { key: 'terms', label: 'Terms', Icon: InfoIcon, comingSoon: true },
        {
          key: 'contact-support',
          label: 'Contact Support',
          Icon: PhoneIcon,
          onPress: () => Linking.openURL(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Raqm Support')}`),
        },
      ],
    },
    {
      title: 'ACCOUNT',
      rows: [
        { key: 'sign-out', label: 'Sign Out', Icon: BackIcon, comingSoon: true },
        { key: 'delete-account', label: 'Delete Account', Icon: TrashIcon, comingSoon: true },
      ],
    },
  ];

  const version = require('../../../app.json').expo.version as string;

  return (
    <View className="flex-1 bg-background">
      <TouchableOpacity onPress={() => navigation.goBack()} className="px-container-margin pt-sm">
        <Text className="font-inter text-body-md text-primary">← Back</Text>
      </TouchableOpacity>

      {/* Header: avatar/name (editable) + phone + email, editorial (unboxed) style */}
      <View className="px-container-margin pt-sm pb-md border-b border-border-subtle">
        <View className="flex-row justify-between items-center">
          <View className="flex-row items-center gap-sm flex-1">
            <View className="w-8 h-8 rounded-full bg-primary-container/20 border border-primary/20 items-center justify-center">
              <Text className="font-inter-semibold text-[10px] text-primary">{initials}</Text>
            </View>
            <View className="flex-1">
              <Text className="font-inter-light text-[15px] leading-none text-on-surface" numberOfLines={1}>{userName || 'User'}</Text>
              <Text className="font-inter text-[10px] text-ink-label opacity-60 mt-[2px]">{transactions.length} transactions on record</Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => setEditField('name')} hitSlop={8} className="px-xs">
            <PencilIcon color={Colors.inkLabel} size={16} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Budgets')} hitSlop={8}>
            <GearIcon color={Colors.inkLabel} size={20} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity className="flex-row items-center gap-sm mt-sm" activeOpacity={0.6} onPress={() => setEditField('phone')}>
          <PhoneIcon color={Colors.inkLabel} size={14} />
          <Text className="font-inter text-annotation text-ink-label">{userPhone || 'Add phone number'}</Text>
        </TouchableOpacity>
        <TouchableOpacity className="flex-row items-center gap-sm mt-xs" activeOpacity={0.6} onPress={() => setEditField('email')}>
          <MailIcon color={Colors.inkLabel} size={14} />
          <Text className="font-inter text-annotation text-ink-label">{userEmail || 'Add Email'}</Text>
        </TouchableOpacity>
        <TouchableOpacity className="flex-row items-center gap-sm mt-xs" activeOpacity={0.6} onPress={() => setEditField('upiId')}>
          <Text className="font-inter text-annotation text-ink-label">{upiId || 'Add your UPI ID (for Split with Friends)'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerClassName="px-container-margin pt-lg pb-[40px]" showsVerticalScrollIndicator={false}>
        {/* Sections — unboxed/editorial: uppercase header, divide-y rows, no card container */}
        {sections.map((section) => (
          <View key={section.title} className="mb-xl">
            <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest opacity-60 mb-xs px-[2px]">{section.title}</Text>
            <View>
              {section.rows.map((row, i) => (
                <Row key={row.key} row={row} isLast={i === section.rows.length - 1} />
              ))}
            </View>
          </View>
        ))}

        {/* Footer */}
        <Text className="font-inter text-[12px] leading-[18px] text-ink-label opacity-60 text-center mt-md">Version {version}{'\n'}Made with care by Rahat Sayyed.</Text>
      </ScrollView>

      <RescanModal
        visible={rescanModalVisible}
        onClose={() => setRescanModalVisible(false)}
        onScan={handleScan}
      />

      <EditFieldSheet
        visible={editField === 'name'}
        onClose={() => setEditField(null)}
        title="Edit name"
        placeholder="Your name"
        initialValue={userName}
        onConfirm={(value) => {
          if (value) setUserName(value);
          setEditField(null);
        }}
      />
      <EditFieldSheet
        visible={editField === 'phone'}
        onClose={() => setEditField(null)}
        title="Edit phone number"
        placeholder="9876543210"
        keyboardType="phone-pad"
        initialValue={userPhone}
        onConfirm={(value) => {
          setUserPhone(value);
          setEditField(null);
        }}
      />
      <EditFieldSheet
        visible={editField === 'email'}
        onClose={() => setEditField(null)}
        title="Edit email"
        placeholder="you@example.com"
        keyboardType="email-address"
        initialValue={userEmail}
        onConfirm={(value) => {
          setUserEmail(value);
          setEditField(null);
        }}
      />
      <EditFieldSheet
        visible={editField === 'upiId'}
        onClose={() => setEditField(null)}
        title="Your UPI ID"
        placeholder="name@bank"
        initialValue={upiId}
        onConfirm={async (value) => {
          setUpiId(value);
          await setSetting('upi_id', value);
          setEditField(null);
        }}
      />

      <EditFieldSheet
        visible={editField === 'cycleDays'}
        onClose={() => setEditField(null)}
        title="Cycle length (days)"
        placeholder="30"
        keyboardType="numeric"
        initialValue={String(cycleDays)}
        onConfirm={async (value) => {
          const days = Math.max(1, Math.trunc(Number(value)) || 30);
          setCycleDaysState(days);
          await setCycleDays(days);
          setEditField(null);
        }}
      />

      <Modal visible={showCycleTypePicker} transparent animationType="fade" onRequestClose={() => setShowCycleTypePicker(false)}>
        <TouchableOpacity className="flex-1 bg-black/60 justify-center p-lg" activeOpacity={1} onPress={() => setShowCycleTypePicker(false)}>
          <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-lg">
            <Text className="font-inter-bold text-[16px] leading-[26px] text-on-surface mb-md">Budget cycle</Text>
            <Text className="font-inter text-supporting-text text-on-surface-variant mb-md">
              One cycle applies to every category budget, Dashboard, Analytics and exports.
            </Text>
            {(['calendar', 'fixed'] as const).map((mode) => (
              <TouchableOpacity
                key={mode}
                className={`py-md px-sm rounded-md mb-xs ${cycleMode === mode ? 'bg-primary' : 'bg-surface-container'}`}
                onPress={() => handleSelectCycleMode(mode)}
              >
                <Text className={`font-inter-medium text-body-standard ${cycleMode === mode ? 'text-on-primary' : 'text-on-surface'}`}>
                  {mode === 'calendar' ? 'Calendar month' : 'Fixed N-day cycle'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showDayPicker} transparent animationType="fade" onRequestClose={() => setShowDayPicker(false)}>
        <TouchableOpacity className="flex-1 bg-black/60 justify-center p-lg" activeOpacity={1} onPress={() => setShowDayPicker(false)}>
          <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-lg">
            <Text className="font-inter-bold text-[16px] leading-[26px] text-on-surface mb-md">Start of month</Text>
            <FlatList
              data={MONTH_START_DAYS}
              keyExtractor={(d) => String(d)}
              numColumns={7}
              renderItem={({ item }) => (
                <TouchableOpacity
                  className={`flex-1 aspect-square m-[2px] rounded-sm items-center justify-center ${item === monthStartDay ? 'bg-primary' : 'bg-surface-container'}`}
                  onPress={() => handleSelectMonthStartDay(item)}
                >
                  <Text className={`font-mono text-label-sm tracking-[0px] ${item === monthStartDay ? 'text-on-primary font-inter-medium' : 'text-on-surface-variant'}`}>{item}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity
              className={`py-md px-sm rounded-md mt-sm ${monthStartDay === LAST_WORKING_DAY ? 'bg-primary' : 'bg-surface-container'}`}
              onPress={() => handleSelectMonthStartDay(LAST_WORKING_DAY)}
            >
              <Text className={`font-inter-medium text-body-standard ${monthStartDay === LAST_WORKING_DAY ? 'text-on-primary' : 'text-on-surface'}`}>Last working day</Text>
              <Text className={`font-inter text-supporting-text ${monthStartDay === LAST_WORKING_DAY ? 'text-on-primary' : 'text-on-surface-variant'}`}>Starts on the previous month's last Mon–Fri</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
