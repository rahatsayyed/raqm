import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

const ROW_HEIGHT = 68;

export interface ReorderItem {
  id: string;
  title: string;
  subtitle: string;
}

interface Props {
  items: ReorderItem[];
  onReorder: (ids: string[]) => void;
  onPressItem?: (id: string) => void;
}

function move(ids: string[], from: number, to: number): string[] {
  'worklet';
  const next = ids.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

interface RowProps {
  item: ReorderItem;
  order: SharedValue<string[]>;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  onReorder: (ids: string[]) => void;
  onPressItem?: (id: string) => void;
}

function Row({ item, order, scrollRef, onReorder, onPressItem }: RowProps) {
  const { id } = item;
  const dragging = useSharedValue(false);
  const startTop = useSharedValue(0);
  const dragTop = useSharedValue(0);

  const pan = Gesture.Pan()
    .blocksExternalGesture(scrollRef as unknown as React.RefObject<React.ComponentType | undefined>)
    .onStart(() => {
      startTop.value = order.value.indexOf(id) * ROW_HEIGHT;
      dragTop.value = startTop.value;
      dragging.value = true;
    })
    .onUpdate((e) => {
      dragTop.value = startTop.value + e.translationY;
      const from = order.value.indexOf(id);
      const to = Math.max(0, Math.min(order.value.length - 1, Math.round(dragTop.value / ROW_HEIGHT)));
      if (to !== from) order.value = move(order.value, from, to);
    })
    .onFinalize(() => {
      if (!dragging.value) return;
      dragging.value = false;
      runOnJS(onReorder)(order.value);
    });

  const style = useAnimatedStyle(() => ({
    top: dragging.value ? dragTop.value : withTiming(order.value.indexOf(id) * ROW_HEIGHT),
    zIndex: dragging.value ? 1 : 0,
  }));

  // TalkBack users can't drag, so the handle also exposes move actions.
  const step = (delta: number) => {
    const from = order.value.indexOf(id);
    const to = from + delta;
    if (to < 0 || to >= order.value.length) return;
    order.value = move(order.value, from, to);
    onReorder(order.value);
  };

  return (
    <Animated.View style={[{ position: 'absolute', left: 0, right: 0, height: ROW_HEIGHT }, style]}>
      <View className="flex-row items-center bg-surface-container-lowest rounded-xl border border-outline-variant pl-lg h-[60px]">
        <TouchableOpacity className="flex-1 h-full justify-center" disabled={!onPressItem} onPress={() => onPressItem?.(id)}>
          <Text className="font-inter-medium text-body-standard text-on-surface" numberOfLines={1}>{item.title}</Text>
          <Text className="font-inter text-annotation text-on-surface-variant" numberOfLines={1}>{item.subtitle}</Text>
        </TouchableOpacity>
        <GestureDetector gesture={pan}>
          <View
            className="h-full px-lg items-center justify-center"
            accessible
            accessibilityLabel={`Reorder ${item.title}`}
            accessibilityActions={[{ name: 'up', label: 'Move up' }, { name: 'down', label: 'Move down' }]}
            onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'up' ? -1 : 1)}
          >
            <Text className="font-inter text-title-lg text-on-surface-variant">≡</Text>
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
}

export function ReorderList({ items, onReorder, onPressItem }: Props) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const order = useSharedValue(items.map((i) => i.id));
  const idsKey = items.map((i) => i.id).join('\n');

  useEffect(() => {
    order.value = idsKey.split('\n');
  }, [idsKey, order]);

  return (
    <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}>
      <View style={{ height: items.length * ROW_HEIGHT }}>
        {items.map((item) => (
          <Row key={item.id} item={item} order={order} scrollRef={scrollRef} onReorder={onReorder} onPressItem={onPressItem} />
        ))}
      </View>
    </ScrollView>
  );
}
