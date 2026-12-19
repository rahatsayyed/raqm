import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Colors } from "../../theme";
import {
  iconForCategoryName,
  FALLBACK_CATEGORY_ICON,
} from "../../constants/categories";

interface TransactionRowProps {
  light?: boolean;
  merchant: string;
  categoryName: string | null;
  dateLabel: string;
  timeLabel: string;
  amountLabel: string;
  isDebit: boolean;
  onPress: () => void;
  /** True when countsTowardTotals(tx) is false (settled link or self-transfer) — dimmed
   * to show it doesn't count toward spend/income totals. */
  excluded?: boolean;
}

/** Single recent-activity row: category icon tile, merchant/category/date, colored amount. */
export const TransactionRow = React.memo(function TransactionRow({
  light = false,
  merchant,
  categoryName,
  dateLabel,
  timeLabel,
  amountLabel,
  isDebit,
  onPress,
  excluded,
}: TransactionRowProps) {
  const Icon = iconForCategoryName(categoryName) ?? FALLBACK_CATEGORY_ICON;

  return (
    <TouchableOpacity
      className={`flex-row items-center gap-[16px] py-[16px] border-b ${light ? "border-brand-line" : "border-border-subtle"} ${excluded ? "opacity-40" : ""}`}
      activeOpacity={0.7}
      onPress={onPress}
    >
      <View
        className={`w-[40px] h-[40px] rounded-sm items-center justify-center ${isDebit ? "bg-surface-variant/50" : "bg-primary/10"}`}
      >
        <Icon
          color={isDebit ? Colors.onSurfaceVariant : Colors.primary}
          size={20}
        />
      </View>
      <View className="flex-1">
        <Text
          className={`font-inter text-body-standard ${light ? "text-brand-ink" : "text-on-surface"}`}
          numberOfLines={1}
        >
          {merchant}
        </Text>
        <Text className={`font-inter text-annotation mt-[2px] ${light ? "text-brand-subtle" : "text-ink-label"}`}>
          {categoryName ? `${categoryName}` : "uncategorized"}
        </Text>
      </View>
      <View className="items-end">
        <Text
          className={`font-mono text-numeric-sm ${isDebit ? (light ? "text-brand-ink" : "text-on-surface") : (light ? "text-brand-green" : "text-primary")}`}
        >
          {amountLabel}
        </Text>
        <Text className={`font-inter text-annotation mt-[2px] ${light ? "text-brand-subtle" : "text-ink-label"}`}>{timeLabel}</Text>
      </View>
    </TouchableOpacity>
  );
});
