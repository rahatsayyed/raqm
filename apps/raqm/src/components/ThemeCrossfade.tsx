import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Canvas, Image, makeImageFromView, type SkImage } from '@shopify/react-native-skia';
import { saveThemeOverride } from '../services/themeOverride';

type Scheme = 'light' | 'dark';
type Runner = (scheme: Scheme) => void;

const FADE_MS = 360;
const EASE = Easing.bezier(0.4, 0, 0.2, 1);
let activeRunner: Runner | null = null;

const nextFrames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(n);
  });

export function crossfadeTheme(scheme: Scheme): void {
  if (activeRunner) activeRunner(scheme);
  else void saveThemeOverride(scheme).catch(() => {});
}

export function ThemeCrossfadeHost({ targetRef }: { targetRef: React.RefObject<View | null> }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [snapshot, setSnapshot] = useState<SkImage | null>(null);
  const opacity = useSharedValue(0);
  const capturing = useRef(false);
  const token = useRef(0);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const clear = useCallback((t: number) => {
    if (t === token.current) setSnapshot(null);
  }, []);

  const run = useCallback(
    async (scheme: Scheme) => {
      if (capturing.current) return;
      const t = ++token.current;
      cancelAnimation(opacity);
      opacity.value = 0;
      setSnapshot(null);
      if (reducedRef.current) {
        await saveThemeOverride(scheme).catch(() => {});
        return;
      }
      capturing.current = true;
      let img: SkImage | null = null;
      try {
        await nextFrames(1);
        img = await makeImageFromView(targetRef);
      } catch {
        img = null;
      } finally {
        capturing.current = false;
      }
      if (t !== token.current) {
        img?.dispose();
        return;
      }
      if (!img) {
        await saveThemeOverride(scheme).catch(() => {});
        return;
      }
      opacity.value = 1;
      setSnapshot(img);
      // Let the snapshot paint before the theme flips underneath it.
      await nextFrames(2);
      if (t !== token.current) return;
      const saved = saveThemeOverride(scheme).catch(() => {});
      await nextFrames(2);
      if (t !== token.current) return;
      opacity.value = withTiming(0, { duration: FADE_MS, easing: EASE }, (done) => {
        if (done) scheduleOnRN(clear, t);
      });
      await saved;
    },
    [clear, opacity, targetRef],
  );

  useEffect(() => {
    const runner: Runner = (s) => void run(s);
    activeRunner = runner;
    return () => {
      if (activeRunner === runner) activeRunner = null;
    };
  }, [run]);

  useEffect(() => () => snapshot?.dispose(), [snapshot]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (!snapshot) return null;
  return (
    <Animated.View pointerEvents="none" className="absolute inset-0" style={fadeStyle}>
      <Canvas style={{ width, height }}>
        <Image image={snapshot} x={0} y={0} width={width} height={height} fit="fill" />
      </Canvas>
    </Animated.View>
  );
}
