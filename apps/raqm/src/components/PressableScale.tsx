import React from 'react';
import { Pressable, type PressableProps } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

const PRESS_IN = { duration: 110, easing: Easing.out(Easing.quad) };
const RELEASE = { duration: 240, easing: Easing.bezier(0.16, 1, 0.3, 1) };

type Props = PressableProps & {
  scaleTo?: number;
  containerStyle?: React.ComponentProps<typeof Animated.View>['style'];
  children?: React.ReactNode;
};

export function PressableScale({ scaleTo = 0.96, containerStyle, onPressIn, onPressOut, children, ...rest }: Props) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={[containerStyle, animatedStyle]}>
      <Pressable
        {...rest}
        onPressIn={(e) => {
          if (!reduced) scale.value = withTiming(scaleTo, PRESS_IN);
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          scale.value = withTiming(1, RELEASE);
          onPressOut?.(e);
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}
