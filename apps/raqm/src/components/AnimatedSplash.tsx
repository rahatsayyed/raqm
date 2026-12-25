import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Mask, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type FrameInfo,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Colors } from '../theme';
import { bandD, irisD, LOOP_START, makePlan, splashEnd, stateAt, type SplashPlan } from './splash/splashMath';

// The exit never starts before the bands have swapped into the ring.
export const SPLASH_MIN_MS = LOOP_START;

const REDUCED_MIN_MS = 900;
const REDUCED_FADE_MS = 150;
const MARK_W = 545;
const MARK_H = 699;
const MARK_MID_X = 238 + MARK_W / 2;
const MARK_MID_Y = 160 + MARK_H / 2;
// Android 12+ draws the splash icon in a 288dp box; older versions use 200dp.
const GLYPH_HEIGHT = Platform.OS === 'android' && Number(Platform.Version) < 31 ? 109 : 157;
const UNIT = GLYPH_HEIGHT / MARK_H;
// Hole gradient is solid up to this fraction of its radius, then feathers to clear.
const SOLID_STOP = 0.6;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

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
  const win = useWindowDimensions();
  const [size, setSize] = useState({ w: win.width, h: win.height });
  const mountedAt = useRef(Date.now());
  const shownRef = useRef(false);

  const clock = useSharedValue(0);
  const startAt = useSharedValue(-1);
  const plan = useSharedValue<SplashPlan | null>(null);
  const readyReq = useSharedValue(false);
  const finished = useSharedValue(false);
  const fade = useSharedValue(0);

  const slideUnits = (size.w / 2 + GLYPH_HEIGHT * (MARK_W / MARK_H) * 1.5) / UNIT;
  const maxR = Math.hypot(size.w, size.h) / 2 / SOLID_STOP + 1;
  const viewBox = `${MARK_MID_X - size.w / 2 / UNIT} ${MARK_MID_Y - size.h / 2 / UNIT} ${size.w / UNIT} ${size.h / UNIT}`;

  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const notifyDone = useCallback(() => onDoneRef.current(), []);

  // The callback must stay referentially stable: a new one re-registers and restarts the clock.
  const tick = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      if (finished.get()) return;
      if (startAt.get() < 0) startAt.set(frame.timestamp);
      const t = frame.timestamp - startAt.get();
      let p = plan.get();
      if (p === null && readyReq.get()) {
        p = makePlan(Math.max(t, SPLASH_MIN_MS));
        plan.set(p);
      }
      clock.set(t);
      if (p !== null && t >= splashEnd(p)) {
        finished.set(true);
        scheduleOnRN(notifyDone);
      }
    },
    [finished, startAt, plan, readyReq, clock, notifyDone],
  );
  useFrameCallback(tick, !reduced);

  useEffect(() => {
    if (!ready) return;
    if (!reduced) {
      readyReq.set(true);
      return;
    }
    const wait = Math.max(0, REDUCED_MIN_MS - (Date.now() - mountedAt.current));
    const timer = setTimeout(() => {
      fade.set(
        withTiming(1, { duration: REDUCED_FADE_MS, easing: Easing.out(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(onDone);
        }),
      );
    }, wait);
    return () => clearTimeout(timer);
  }, [ready, reduced, readyReq, fade, onDone]);

  const state = useDerivedValue(() => stateAt(clock.get(), plan.get()));

  const outerR = useAnimatedProps(() => ({ d: bandD(state.get(), true, true, slideUnits) }));
  const outerL = useAnimatedProps(() => ({ d: bandD(state.get(), true, false, slideUnits) }));
  const innerR = useAnimatedProps(() => ({ d: bandD(state.get(), false, true, slideUnits) }));
  const innerL = useAnimatedProps(() => ({ d: bandD(state.get(), false, false, slideUnits) }));
  const iris = useAnimatedProps(() => ({ d: irisD(state.get()) }));
  // Radius must stay above 0: Android's RadialGradient throws on a zero radius.
  const holeProps = useAnimatedProps(() => ({ r: 1 + state.get().e * maxR }));
  const bandsStyle = useAnimatedStyle(() => ({ opacity: 1 - state.get().e }));
  // Opaque until the slide starts so the app never flashes through before the Svg has painted.
  const containerStyle = useAnimatedStyle(() => ({
    opacity: 1 - fade.get(),
    backgroundColor: state.get().e > 0 ? 'transparent' : Colors.brandGreen,
  }));

  const onLayout = (ev: LayoutChangeEvent) => {
    const { width, height } = ev.nativeEvent.layout;
    if (width > 0 && height > 0 && (width !== size.w || height !== size.h)) setSize({ w: width, h: height });
    if (shownRef.current) return;
    shownRef.current = true;
    onShown();
  };

  return (
    <Animated.View
      pointerEvents="auto"
      onLayout={onLayout}
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, containerStyle]}
    >
      <Svg width={size.w} height={size.h} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Defs>
          <RadialGradient id="holeFade" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#000" stopOpacity="1" />
            <Stop offset={SOLID_STOP} stopColor="#000" stopOpacity="1" />
            <Stop offset="1" stopColor="#000" stopOpacity="0" />
          </RadialGradient>
          <Mask id="holeMask" x="0" y="0" width={size.w} height={size.h}>
            <Rect x="0" y="0" width={size.w} height={size.h} fill="#fff" />
            {reduced ? null : <AnimatedCircle cx={size.w / 2} cy={size.h / 2} r={1} fill="url(#holeFade)" animatedProps={holeProps} />}
          </Mask>
        </Defs>
        <Rect x="0" y="0" width={size.w} height={size.h} fill={Colors.brandGreen} mask="url(#holeMask)" />
      </Svg>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: size.w, height: size.h }, bandsStyle]}>
        <Svg width={size.w} height={size.h} viewBox={viewBox}>
          <AnimatedPath animatedProps={outerR} fill={Colors.brandAmber} />
          <AnimatedPath animatedProps={outerL} fill={Colors.brandAmber} />
          <AnimatedPath animatedProps={innerR} fill={Colors.brandAmber} />
          <AnimatedPath animatedProps={innerL} fill={Colors.brandAmber} />
          <AnimatedPath animatedProps={iris} fill={Colors.brandAmber} fillRule="evenodd" />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}
