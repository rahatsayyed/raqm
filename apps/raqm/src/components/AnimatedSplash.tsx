import { useEffect, useRef } from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Mask, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { RAQM_MARK_PATHS } from './RaqmLogo';
import { Colors } from '../theme';

export const SPLASH_MIN_MS = 900;

const EXIT_MS = 700;
const WAVE_HALF_MS = 420;
const WAVE_STAGGER_MS = 140;
const VIEWBOX = '238 160 545 699';
const ASPECT = 545 / 699;
// Android 12+ draws the splash icon in a 288dp box; older versions use 200dp.
const GLYPH_HEIGHT = Platform.OS === 'android' && Number(Platform.Version) < 31 ? 109 : 157;
// Hole gradient is solid up to this fraction of its radius, then feathers to clear.
const SOLID_STOP = 0.6;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Paths in left-to-right order, with the side each band starts on.
const BANDS = [
  { d: RAQM_MARK_PATHS[3], side: -1 },
  { d: RAQM_MARK_PATHS[2], side: -1 },
  { d: RAQM_MARK_PATHS[0], side: 1 },
  { d: RAQM_MARK_PATHS[1], side: 1 },
] as const;

interface BandProps {
  d: string;
  index: number;
  side: -1 | 1;
  exit: SharedValue<number>;
  reduced: boolean;
  height: number;
  screenW: number;
}

function Band({ d, index, side, exit, reduced, height, screenW }: BandProps) {
  const wave = useSharedValue(0);
  const width = height * ASPECT;

  useEffect(() => {
    if (reduced) return;
    const half = { duration: WAVE_HALF_MS, easing: Easing.inOut(Easing.sin) };
    wave.set(withDelay(index * WAVE_STAGGER_MS, withRepeat(withSequence(withTiming(1, half), withTiming(0, half)), -1)));
  }, [index, reduced, wave]);

  const style = useAnimatedStyle(() => ({
    opacity: (1 - 0.6 * wave.get()) * (reduced ? 1 : 1 - exit.get()),
    transform: [{ translateY: -height * 0.05 * wave.get() }, { translateX: reduced ? 0 : -side * (screenW / 2 + width * 1.5) * exit.get() }],
  }));

  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width, height }, style]}>
      <Svg width={width} height={height} viewBox={VIEWBOX} fill="none">
        <Path d={d} fill={Colors.brandAmber} />
      </Svg>
    </Animated.View>
  );
}

interface Props {
  /** True once the app underneath has laid out; the splash then plays its exit. */
  ready: boolean;
  /** Fires once the splash has painted, so the native splash can be hidden. */
  onShown: () => void;
  /** Fires after the exit finishes; the parent should unmount the splash. */
  onDone: () => void;
}

export function AnimatedSplash({ ready, onShown, onDone }: Props) {
  const reduced = useReducedMotion();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const exit = useSharedValue(0);
  const mountedAt = useRef(Date.now());
  const shownRef = useRef(false);
  const height = GLYPH_HEIGHT;
  const width = height * ASPECT;
  const maxR = (Math.hypot(screenW, screenH) / 2 / SOLID_STOP) + 1;

  useEffect(() => {
    if (!ready) return;
    const wait = Math.max(0, SPLASH_MIN_MS - (Date.now() - mountedAt.current));
    const timer = setTimeout(() => {
      exit.set(
        withTiming(1, { duration: reduced ? 150 : EXIT_MS, easing: Easing.bezier(0.4, 0, 0.2, 1) }, (finished) => {
          if (finished) scheduleOnRN(onDone);
        }),
      );
    }, wait);
    return () => clearTimeout(timer);
  }, [ready, reduced, exit, onDone]);

  // Radius must stay above 0: Android's RadialGradient throws on a zero radius.
  const holeProps = useAnimatedProps(() => ({ r: 1 + exit.get() * maxR }));
  // Opaque until the exit starts so the app never flashes through before the Svg has painted.
  const containerStyle = useAnimatedStyle(() => ({
    opacity: reduced ? 1 - exit.get() : 1,
    backgroundColor: exit.get() > 0 ? 'transparent' : Colors.brandGreen,
  }));

  return (
    <Animated.View
      pointerEvents="auto"
      onLayout={() => {
        if (shownRef.current) return;
        shownRef.current = true;
        onShown();
      }}
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }, containerStyle]}
    >
      <Svg width={screenW} height={screenH} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Defs>
          <RadialGradient id="holeFade" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#000" stopOpacity="1" />
            <Stop offset={SOLID_STOP} stopColor="#000" stopOpacity="1" />
            <Stop offset="1" stopColor="#000" stopOpacity="0" />
          </RadialGradient>
          <Mask id="holeMask" x="0" y="0" width={screenW} height={screenH}>
            <Rect x="0" y="0" width={screenW} height={screenH} fill="#fff" />
            {reduced ? null : <AnimatedCircle cx={screenW / 2} cy={screenH / 2} r={1} fill="url(#holeFade)" animatedProps={holeProps} />}
          </Mask>
        </Defs>
        <Rect x="0" y="0" width={screenW} height={screenH} fill={Colors.brandGreen} mask="url(#holeMask)" />
      </Svg>
      <View style={{ width, height }}>
        {BANDS.map((b, i) => (
          <Band key={i} d={b.d} index={i} side={b.side} exit={exit} reduced={reduced} height={height} screenW={screenW} />
        ))}
      </View>
    </Animated.View>
  );
}
