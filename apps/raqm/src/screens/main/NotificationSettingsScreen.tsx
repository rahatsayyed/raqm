import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Switch } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Colors } from '../../theme';
import { MainStackScreenProps } from '../../navigation/types';
import { getSetting, setSetting } from '../../db/database';
import { scheduleSummaries } from '../../notifications/notifications';
import { SUB_NUDGES_SETTING } from '../../services/subscriptionNudges';
import { LOW_BALANCE_ALERTS_SETTING } from '../../services/alerts';
import { CARD_DUE_SETTING, syncCardDueReminders } from '../../services/cardDueReminders';

export function NotificationSettingsScreen({ navigation }: MainStackScreenProps<'NotificationSettings'>) {
  const [notifDaily, setNotifDaily] = useState(true);
  const [notifWeekly, setNotifWeekly] = useState(true);
  const [notifMonthly, setNotifMonthly] = useState(true);
  const [notifSubNudges, setNotifSubNudges] = useState(true);
  const [notifLowBalance, setNotifLowBalance] = useState(true);
  const [notifCardDue, setNotifCardDue] = useState(true);

  const reload = useCallback(async () => {
    const [daily, weekly, monthly, subNudges, lowBalance, cardDue] = await Promise.all([
      getSetting('notif_daily'),
      getSetting('notif_weekly'),
      getSetting('notif_monthly'),
      getSetting(SUB_NUDGES_SETTING),
      getSetting(LOW_BALANCE_ALERTS_SETTING),
      getSetting(CARD_DUE_SETTING),
    ]);
    setNotifCardDue(cardDue !== '0');
    setNotifLowBalance(lowBalance !== '0');
    setNotifDaily(daily !== '0');
    setNotifWeekly(weekly !== '0');
    setNotifMonthly(monthly !== '0');
    setNotifSubNudges(subNudges !== '0');
  }, []);

  // This screen stays mounted beneath pushed screens, so re-read on focus rather than mount
  // only — same class of stale-read bug fixed for the old combined SettingsScreen.
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  async function onToggleNotif(key: 'notif_daily' | 'notif_weekly' | 'notif_monthly', value: boolean, setter: (v: boolean) => void) {
    setter(value);
    await setSetting(key, value ? '1' : '0');
    await scheduleSummaries();
  }

  return (
    <View className="flex-1 bg-background">
      <ScrollView contentContainerClassName="p-container-margin pt-sm pb-[40px]" showsVerticalScrollIndicator={false}>
        <TouchableOpacity onPress={() => navigation.goBack()} className="mb-md">
          <Text className="font-inter text-body-md text-primary">← Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface mb-lg">Notifications</Text>

        <View className="bg-surface-container-lowest rounded-xl border border-outline-variant p-md">
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Daily summary</Text>
            <Switch
              value={notifDaily}
              onValueChange={(v) => onToggleNotif('notif_daily', v, setNotifDaily)}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
          <View className="h-[1px] bg-outline-variant" />
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Weekly summary</Text>
            <Switch
              value={notifWeekly}
              onValueChange={(v) => onToggleNotif('notif_weekly', v, setNotifWeekly)}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
          <View className="h-[1px] bg-outline-variant" />
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Monthly summary</Text>
            <Switch
              value={notifMonthly}
              onValueChange={(v) => onToggleNotif('notif_monthly', v, setNotifMonthly)}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
          <View className="h-[1px] bg-outline-variant" />
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Subscription renewal nudges</Text>
            <Switch
              value={notifSubNudges}
              onValueChange={(v) => {
                setNotifSubNudges(v);
                setSetting(SUB_NUDGES_SETTING, v ? '1' : '0');
              }}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
          <View className="h-[1px] bg-outline-variant" />
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Low balance alerts</Text>
            <Switch
              value={notifLowBalance}
              onValueChange={(v) => {
                setNotifLowBalance(v);
                setSetting(LOW_BALANCE_ALERTS_SETTING, v ? '1' : '0');
              }}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
          <View className="h-[1px] bg-outline-variant" />
          <View className="flex-row justify-between items-center py-[10px]">
            <Text className="font-inter text-body-standard text-on-surface">Card bill reminders (3 days before)</Text>
            <Switch
              value={notifCardDue}
              onValueChange={async (v) => {
                setNotifCardDue(v);
                await setSetting(CARD_DUE_SETTING, v ? '1' : '0');
                await syncCardDueReminders();
              }}
              trackColor={{ true: Colors.primary, false: Colors.surfaceVariant }}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
