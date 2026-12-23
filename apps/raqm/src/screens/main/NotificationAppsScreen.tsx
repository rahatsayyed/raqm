import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, TextInput, ActivityIndicator, Switch, Alert } from 'react-native';
import { MainStackScreenProps } from '../../navigation/types';
import { Colors } from '../../theme';
import { BackIcon, SearchIcon } from '../../components/TabIcon';
import { SmsReader, type InstalledApp } from '../../native/SmsReader';
import {
  getMonitoredNotificationPackages,
  setMonitoredNotificationPackages,
  getNotificationSourceEnabled,
  setNotificationSourceEnabled,
  getTaughtNotificationPackages,
  deleteNotificationRules,
} from '../../db/database';
import { SUPPORTED_PACKAGES, PARSED_PACKAGES } from '../../services/notificationApps';

function supportLabel(packageName: string): string {
  if (PARSED_PACKAGES.has(packageName)) return 'Built-in support';
  return SUPPORTED_PACKAGES.has(packageName) ? 'You confirm each payment' : packageName;
}

function keyExtractor(app: InstalledApp): string {
  return app.packageName;
}

function renderSeparator() {
  return <View className="h-[1px] bg-outline-variant" />;
}

const AppRow = React.memo(function AppRow({
  packageName,
  appName,
  checked,
  taught,
  onToggle,
  onForget,
}: {
  packageName: string;
  appName: string;
  checked: boolean;
  taught: boolean;
  onToggle: (packageName: string) => void;
  onForget: (packageName: string) => void;
}) {
  return (
    <TouchableOpacity
      className="flex-row items-center justify-between py-md"
      activeOpacity={0.6}
      onPress={() => onToggle(packageName)}
    >
      <View className="flex-1 pr-sm">
        <Text className="font-inter text-body-standard text-on-surface" numberOfLines={1}>{appName}</Text>
        <Text className="font-inter text-annotation text-on-surface-variant mt-[2px]" numberOfLines={1}>
          {supportLabel(packageName)}
        </Text>
      </View>
      {taught && (
        <TouchableOpacity className="pr-md" onPress={() => onForget(packageName)} hitSlop={8}>
          <Text className="font-inter-semibold text-annotation text-primary">FORGET</Text>
        </TouchableOpacity>
      )}
      <View
        className={`w-6 h-6 rounded-sm items-center justify-center border ${
          checked ? 'bg-primary border-primary' : 'border-outline-variant'
        }`}
      >
        {checked ? <Text className="text-on-primary text-[13px] font-inter-bold">✓</Text> : null}
      </View>
    </TouchableOpacity>
  );
});

export function NotificationAppsScreen({ navigation }: MainStackScreenProps<'NotificationApps'>) {
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [enabled, setEnabled] = useState(false);

  const [taught, setTaught] = useState<Set<string>>(new Set());

  useEffect(() => {
    getNotificationSourceEnabled().then(setEnabled);
    getTaughtNotificationPackages().then((p) => setTaught(new Set(p)));
  }, []);

  const handleForget = useCallback((packageName: string) => {
    Alert.alert('Forget learned messages?', 'Alerts from this app will ask for confirmation again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forget',
        onPress: async () => {
          await deleteNotificationRules(packageName);
          setTaught((prev) => new Set([...prev].filter((p) => p !== packageName)));
        },
      },
    ]);
  }, []);

  // Turning ON needs Android's notification-listener access (Raqm may already have it — the
  // same service cancels raw bank-SMS notifications today). Turning OFF clears the native
  // monitored set immediately, so the listener stops forwarding even before the app is next
  // opened; the app_settings-backed selection below stays saved for when it's turned back on.
  const handleToggleEnabled = useCallback(async (value: boolean) => {
    try {
      await setNotificationSourceEnabled(value);
      setEnabled(value);
    } catch {
      Alert.alert("Couldn't save setting", 'Please try again.');
      return;
    }

    if (!value) {
      await SmsReader.setMonitoredNotificationPackages([]);
      return;
    }

    if (!SmsReader.isNotificationListenerEnabled()) {
      Alert.alert(
        'Notification access needed',
        'Raqm needs notification access to read transaction alerts from your bank and UPI apps. Find Raqm in the list and turn it on.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => SmsReader.openNotificationListenerSettings() },
        ],
      );
      return;
    }

    // Access already granted — re-push whatever is currently checked so capture resumes
    // right away.
    const saved = await getMonitoredNotificationPackages();
    if (saved.length > 0) await SmsReader.setMonitoredNotificationPackages(saved);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [installed, saved] = await Promise.all([
        SmsReader.getInstalledApps(),
        getMonitoredNotificationPackages(),
      ]);
      if (cancelled) return;

      // First visit (nothing saved yet): pre-check every built-in app that is installed,
      // per the spec. After that, respect exactly what the user last chose — including
      // an empty selection.
      const initial =
        saved.length > 0
          ? new Set(saved)
          : new Set(installed.map((a) => a.packageName).filter((p) => SUPPORTED_PACKAGES.has(p)));

      setApps(installed);
      setSelected(initial);
      if (saved.length === 0 && initial.size > 0) {
        await setMonitoredNotificationPackages(Array.from(initial));
        await SmsReader.setMonitoredNotificationPackages(Array.from(initial));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggle = useCallback((packageName: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(packageName)) next.delete(packageName);
      else next.add(packageName);
      const list = Array.from(next);
      // Persist immediately (both stores) — there is no Save button, and the native
      // SharedPreferences copy is what the listener service actually reads.
      setMonitoredNotificationPackages(list).catch(() => {});
      SmsReader.setMonitoredNotificationPackages(list).catch(() => {});
      return next;
    });
  }, []);

  // Selected apps float to the top so the user can see their choices without scrolling
  // a 300-app list; within each group the native side already sorted by display name.
  const filtered = useMemo(() => {
    const source = apps ?? [];
    const q = query.trim().toLowerCase();
    const matching = q
      ? source.filter(
          (a) => a.appName.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q),
        )
      : source;
    return [...matching].sort((a, b) => {
      const aSel = selected.has(a.packageName) ? 0 : 1;
      const bSel = selected.has(b.packageName) ? 0 : 1;
      return aSel - bSel;
    });
  }, [apps, query, selected]);

  const renderItem = useCallback(
    ({ item }: { item: InstalledApp }) => (
      <AppRow
        packageName={item.packageName}
        appName={item.appName}
        checked={selected.has(item.packageName)}
        taught={taught.has(item.packageName)}
        onToggle={handleToggle}
        onForget={handleForget}
      />
    ),
    [selected, taught, handleToggle, handleForget],
  );

  return (
    <View className="flex-1 bg-background p-container-margin">
      <View className="flex-row items-center justify-between mt-sm">
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
          <BackIcon color={Colors.onSurface} size={22} />
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface flex-1 text-center mx-sm" numberOfLines={1}>
          Read Bank Notification
        </Text>
        <View className="w-[22px]" />
      </View>

      <Text className="font-inter text-annotation text-on-surface-variant mt-xs">
        Raqm reads transaction notifications only from the apps you check below. Supported apps
        are pre-selected. For anything else, amounts wait for your confirmation before they are
        added. Everything stays on this phone.
      </Text>

      <View className="flex-row items-center justify-between py-md mt-sm border-b border-border-subtle">
        <Text className="font-inter text-body-standard text-on-surface">Read bank notifications</Text>
        <Switch
          value={enabled}
          onValueChange={handleToggleEnabled}
          trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
        />
      </View>

      <View className="relative mt-md mb-sm">
        <View className="absolute left-sm top-0 bottom-0 justify-center z-[1]">
          <SearchIcon color={Colors.inkLabel} size={18} />
        </View>
        <TextInput
          className="bg-surface-container-lowest border border-border-subtle rounded-lg py-[10px] pl-[40px] pr-md font-inter text-body-standard text-on-surface"
          placeholder="Search apps…"
          placeholderTextColor={Colors.inkLabel}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {apps === null ? (
        <View className="pt-[60px] items-center">
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={keyExtractor}
          contentContainerClassName="pb-[32px]"
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={renderSeparator}
          ListEmptyComponent={
            <View className="pt-[60px] items-center">
              <Text className="font-inter text-body-md text-on-surface-variant text-center">
                {query.trim() ? `Nothing matches "${query.trim()}".` : 'No installed apps found.'}
              </Text>
            </View>
          }
          renderItem={renderItem}
        />
      )}
    </View>
  );
}
