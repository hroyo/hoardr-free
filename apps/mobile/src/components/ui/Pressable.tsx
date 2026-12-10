import { forwardRef, type ComponentRef } from "react";
import { Pressable as RNPressable, type PressableProps, type PressableStateCallbackType } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { easingTokens, motionTokens } from "@hoardr/brand";

const AnimatedPressable = Animated.createAnimatedComponent(RNPressable);

export type PressableWithScaleProps = PressableProps & {
  /** Press depth — a motionTokens.pressedScale* role token. Default: control. */
  pressScale?: number;
};

/** Drop-in Pressable that never leaves a tap without feedback: the press dips
 * the element by a subtle animated scale — quick ease-in on touch-down, gentle
 * spring on release (instant when reduced-motion is on).
 *
 * - Every caller gets the animated dip for free; pass `pressScale` when the
 *   role isn't a control (card/link/chrome).
 * - Function-style callers (style={({pressed}) => ...}) keep full control —
 *   their own styles merge after the dip transform and can override it.
 * - Callers' onPressIn/onPressOut are chained after the dip is triggered.
 * - android_ripple, disabled, refs and every other prop pass straight through.
 *
 * Usage — swap the import:
 *   import { Pressable } from "@/components/ui/Pressable";
 *
 * Convention: every tappable goes through this component. Raw RNPressable is
 * design-system-layer only (this file is the one intentional exception). */
export const Pressable = forwardRef<ComponentRef<typeof RNPressable>, PressableWithScaleProps>(function Pressable({ style, pressScale = motionTokens.pressedScaleControl, onPressIn, onPressOut, ...rest }, ref) {
  const reducedMotion = useReducedMotion();
  const press = useSharedValue(0);
  const dip = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + (pressScale - 1) * press.value }]
  }));
  const styleProp =
    typeof style === "function"
      ? (state: PressableStateCallbackType) => [dip, style(state)]
      : [dip, style];
  return (
    <AnimatedPressable
      {...rest}
      ref={ref}
      onPressIn={(event) => {
        press.value = reducedMotion ? 1 : withTiming(1, { duration: 90, easing: Easing.bezier(easingTokens.enter[0], easingTokens.enter[1], easingTokens.enter[2], easingTokens.enter[3]) });
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        press.value = reducedMotion ? 0 : withSpring(0, easingTokens.springGentle);
        onPressOut?.(event);
      }}
      style={styleProp}
    />
  );
});
