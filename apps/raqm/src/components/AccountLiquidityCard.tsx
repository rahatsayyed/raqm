import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Colors } from "../theme";
import { ArrowUpRightIcon, RefreshIcon } from "./TabIcon";
import { formatAmount } from "../utils/format";
import { MaskedValue } from "./MaskedValue";
import { RefreshAccountSheet } from "./RefreshAccountSheet";
import { cn } from "../utils/cn";

interface Props {
  bankName: string;
  /** Account alias to show instead of bankName, if one is set. */
  displayName?: string;
  last4: string | null;
  balance: number;
  currency?: string;
  updatedAt: number;
  monthSpend?: number;
  onPress?: () => void;
  onManualUpdate?: (balance: number) => Promise<unknown> | void;
  /** Smaller footprint for the ScanComplete onboarding strip (230x108 vs. the default 290x140). */
  compact?: boolean;
  light?: boolean;
}

function timeAgo(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return "Updated just now";
  if (mins < 60) return `Updated ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Updated ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Updated ${days}d ago`;
}

/** Per-account balance card for the Briefing "Total Liquidity" strip — split bank-identity/balance panels. */
export function AccountLiquidityCard({
  bankName,
  displayName,
  last4,
  balance,
  currency = "₹",
  updatedAt,
  monthSpend,
  onPress,
  onManualUpdate,
  compact = false,
  light = false,
}: Props) {
  const [sheetVisible, setSheetVisible] = useState(false);
  const label = displayName || bankName;

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={onPress}
        className={cn(
          'flex-row rounded-inner border relative overflow-hidden',
          light ? 'border-brand-line' : 'border-outline-variant',
          compact ? 'w-[240px] min-h-[112px]' : 'w-[290px] min-h-[140px]',
        )}
      >
        <View
          className={cn(
            'w-[35%] justify-between border-r',
            light ? 'bg-brand-sunken border-brand-line' : 'bg-surface-container-low border-outline-variant',
            compact ? 'p-[10px]' : 'p-3',
          )}
        >
          <View
            className={cn(
              'rounded-sm items-center justify-center',
              light ? 'bg-brand-green-soft' : 'bg-surface-bright',
              compact ? 'w-[28px] h-[28px]' : 'w-[40px] h-[40px]',
            )}
          >
            <Text className={cn('font-inter-bold', light ? 'text-brand-green' : 'text-primary', compact ? 'text-[12px]' : 'text-body-sm')}>
              {label.charAt(0).toUpperCase()}
            </Text>
          </View>
          <View>
            <Text
              className={cn('font-inter-semibold', light ? 'text-brand-ink' : 'text-on-surface', compact ? 'text-[10px]' : 'text-annotation')}
              numberOfLines={1}
            >
              {label}
            </Text>
            {last4 && (
              <Text className={cn("font-mono text-[9px] mt-[2px]", light ? "text-brand-muted" : "text-on-surface-variant")}>{`xx${last4}`}</Text>
            )}
          </View>
        </View>
        <View
          className={cn(
            'w-[65%] justify-between',
            light ? 'bg-brand-surface' : 'bg-surface-container-lowest',
            compact ? 'p-[10px]' : 'p-3',
          )}
        >
          <View className="flex flex-row gap-1 items-end justify-end">
            {monthSpend != null && (
              <Text className={cn("font-mono text-sm mt-[2px]", light ? "text-brand-muted" : "text-on-surface-variant")}>{formatAmount(monthSpend, currency)}</Text>
            )}
            <ArrowUpRightIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={18} />
          </View>

          <View>
            <View>
              <Text className={cn("font-inter-semibold text-[9px] leading-[14px] tracking-[0.05em] mb-[2px]", light ? "text-brand-muted" : "text-on-surface-variant")}>
                Available Balance
              </Text>
              <MaskedValue
                kind="bank_balance"
                value={balance}
                currency={currency}
                className={cn(
                  'font-mono-medium',
                  light ? 'text-brand-ink' : 'text-on-surface',
                  compact ? 'text-[15px] leading-[18px]' : 'text-[22px] leading-[26px]',
                )}
                numberOfLines={1}
              />
            </View>
            <View className="flex-row items-center justify-between">
              <Text
                className={cn("font-inter text-[9px] flex-1 mr-sm", light ? "text-brand-muted" : "text-on-surface-variant")}
                numberOfLines={1}
              >
                {timeAgo(updatedAt)}
              </Text>
              {onManualUpdate && (
                <TouchableOpacity
                  hitSlop={8}
                  onPress={() => setSheetVisible(true)}
                  className="w-fit items-center justify-center"
                >
                  <RefreshIcon color={light ? Colors.brandMuted : Colors.onSurfaceVariant} size={16} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </TouchableOpacity>

      <RefreshAccountSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        bankName={bankName}
        displayName={displayName}
        last4={last4}
        onManualUpdate={async (newBalance) => onManualUpdate?.(newBalance)}
      />
    </>
  );
}
