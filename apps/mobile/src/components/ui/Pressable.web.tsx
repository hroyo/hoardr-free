import { forwardRef, type ComponentRef } from "react";
import { Pressable as RNPressable, type PressableProps, type PressableStateCallbackType, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { easingTokens, motionTokens } from "@hoardr/brand";

const AnimatedPressable = Animated.createAnimatedComponent(RNPressable);

// RN-web renders divs — without an explicit cursor every tappable shows the
// text cursor. `cursor` is valid react-native-web style, absent from RN types.
const webCursor = { cursor: "pointer" } as ViewStyle;

export type PressableWithScaleProps = PressableProps & {
  /** Press depth — a motionTokens.pressedScale* role token. Default: control. */
  pressScale?: number;
};

/** Web variant — same animated press dip, plus pointer cursor on interactive
 * elements. Keep in sync with Pressable.tsx — platform divergence is file-level. */
export const Pressable = forwardRef<ComponentRef<typeof RNPressable>, PressableWithScaleProps>(function Pressable({ style, pressScale = motionTokens.pressedScaleControl, onPressIn, onPressOut, ...rest }, ref) {
  const reducedMotion = useReducedMotion();
  const press = useSharedValue(0);
  const dip = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + (pressScale - 1) * press.value }]
  }));
  const styleProp =
    typeof style === "function"
      ? (state: PressableStateCallbackType) => [dip, webCursor, style(state)]
      : [dip, webCursor, style];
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
