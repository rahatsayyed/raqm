import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { MainStackParamList } from '../navigation/types';
import { useAppStore } from '../store/appStore';
import { Colors } from '../theme';
import { SearchIcon, NotificationIcon, PersonIcon } from './TabIcon';

interface TopHeaderProps {
  onSearchPress?: () => void;
  onNotificationPress?: () => void;
  light?: boolean;
  notificationCount?: number;
}

/** Shared top bar for all 4 main tabs: avatar (→ More) + username, search/notification icons. */
export function TopHeader({ onSearchPress, onNotificationPress, light = false, notificationCount = 0 }: TopHeaderProps) {
  const { userName } = useAppStore();
  const navigation = useNavigation();

  return (
    <View className="flex-row items-center justify-between px-container-margin pt-sm pb-md">
      <TouchableOpacity
        className="flex-row items-center gap-sm flex-1"
        activeOpacity={0.7}
        onPress={() => navigation.getParent<NavigationProp<MainStackParamList>>()?.navigate('More')}
      >
        <View className={light ? 'size-12 rounded-full bg-brand-green-soft items-center justify-center' : 'size-12 rounded-full bg-primary-container/20 border border-primary/20 items-center justify-center'}>
          <PersonIcon color={light ? Colors.brandGreen : Colors.primary} size={20} />
        </View>
        <Text className={light ? 'font-inter-light text-body-lg text-brand-ink' : 'font-inter-light text-body-lg text-on-surface'} numberOfLines={1}>
          Hi,
        </Text>
        <Text className={light ? 'font-inter-medium text-headline-sm text-brand-ink' : 'font-inter-medium text-headline-sm text-on-surface'} numberOfLines={1}>
           {userName || 'User'}
        </Text>
      </TouchableOpacity>
      <View className="flex-row items-center gap-md">
        {onSearchPress && (
          <TouchableOpacity hitSlop={8} onPress={onSearchPress}>
            <SearchIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={22} />
          </TouchableOpacity>
        )}
        {onNotificationPress && (
          <TouchableOpacity hitSlop={8} onPress={onNotificationPress}>
            <NotificationIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={22} />
            {notificationCount > 0 && (
              <View className="absolute -top-[6px] -right-[6px] min-w-[16px] h-[16px] px-[3px] rounded-full bg-brand-error items-center justify-center">
                <Text className="font-inter-semibold text-[10px] leading-[12px] text-white">{notificationCount > 9 ? '9+' : notificationCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}
