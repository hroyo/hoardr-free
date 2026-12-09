import { useEffect, useRef, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { easingTokens, fontFamilyTokens, radiusTokens, typeScaleTokens, type ColorTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export type ActionTone = "free" | "scan" | "keeper" | "danger" | "brand" | "value" | "muted";

function toneColors(tokens: ColorTokens): Record<Exclude<ActionTone, "muted">, string> {
  return {
    free: tokens.freeGreen,
    scan: tokens.scanCyan,
    keeper: tokens.keeperPink,
    danger: tokens.dangerRed,
    brand: tokens.brandBlue,
    value: tokens.brandOrange
  };
}

function filledTextColor(tokens: ColorTokens, tone: ActionTone): string {
  return tone === "brand" ? tokens.onBrandBlue : tokens.inkInverse;
}

export function ActionButton({
  label,
  onPress,
  tone = "free",
  variant = "filled",
  disabled = false,
  busy = false,
  fullWidth = true,
  shape = "control",
  accessibilityHint
}: {
  label: string;
  onPress: () => void;
  tone?: ActionTone;
  variant?: "filled" | "outline" | "plain";
  disabled?: boolean;
  busy?: boolean;
  fullWidth?: boolean;
  shape?: "control" | "pill";
  accessibilityHint?: string;
}) {
  const colorTokens = useColorTokens();
  const inactive = disabled || busy;
  const accent = tone === "muted" ? colorTokens.inkMuted : toneColors(colorTokens)[tone];
  const reducedMotion = useReducedMotion();
  const activationScale = useSharedValue(1);
  const wasDisabled = useRef(disabled);

  useEffect(() => {
    if (wasDisabled.current && !disabled && !reducedMotion) {
      activationScale.value = withSequence(
        withTiming(1.035, { duration: 80, easing: Easing.bezier(easingTokens.enter[0], easingTokens.enter[1], easingTokens.enter[2], easingTokens.enter[3]) }),
        withTiming(1, { duration: 140, easing: Easing.bezier(easingTokens.standard[0], easingTokens.standard[1], easingTokens.standard[2], easingTokens.standard[3]) })
      );
    }
    wasDisabled.current = disabled;
  }, [disabled, reducedMotion, activationScale]);

  const activationStyle = useAnimatedStyle(() => ({
    transform: [{ scale: activationScale.value }]
  }));

  return (
    <Animated.View style={[{ alignSelf: fullWidth ? "stretch" : "flex-start" }, activationStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: inactive, busy }}
        disabled={inactive}
        onPress={onPress}
        style={({ pressed }) => ({
          minHeight: 48,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: shape === "pill" ? radiusTokens.chip : radiusTokens.control,
          paddingHorizontal: 18,
          paddingVertical: 13,
          // §9: disabled goes neutral — but busy is work in progress, not a
          // non-actionable state, so it keeps the accent fill and shows the
          // paired-foreground spinner on it.
          backgroundColor: variant === "filled" ? (disabled ? colorTokens.surfaceRaised : accent) : "transparent",
          borderWidth: variant === "outline" ? 1 : 0,
          borderColor: disabled && variant !== "filled" ? colorTokens.borderSubtle : accent,
          opacity: pressed && !inactive ? 0.78 : 1
        })}
      >
        {busy ? (
          <ActivityIndicator color={disabled ? colorTokens.inkMuted : variant === "filled" && tone !== "muted" ? filledTextColor(colorTokens, tone) : accent} />
        ) : (
          <Text
            style={{
              color: disabled
                ? colorTokens.inkMuted
                : variant === "filled" && tone !== "muted"
                  ? filledTextColor(colorTokens, tone)
                  : accent,
              fontFamily: fontFamilyTokens.brandSans,
              fontSize: typeScaleTokens.label.size,
              lineHeight: typeScaleTokens.label.lineHeight,
              fontWeight: "800"
            }}
          >
            {label}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function FormField({
  label,
  helper,
  children,
  ...inputProps
}: TextInputProps & {
  label?: string;
  helper?: string;
  children?: ReactNode;
}) {
  const colorTokens = useColorTokens();
  return (
    <View style={{ gap: 7 }}>
      {label ? (
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, letterSpacing: 0.4 }}>
          {label.toLowerCase()}
        </Text>
      ) : null}
      {children ?? (
        <TextInput
          placeholderTextColor={colorTokens.inkPlaceholder}
          {...inputProps}
          style={[
            {
              color: colorTokens.ink,
              backgroundColor: colorTokens.surface,
              borderColor: colorTokens.borderSubtle,
              borderWidth: 1,
              borderRadius: radiusTokens.control,
              paddingHorizontal: 14,
              paddingVertical: 13,
              fontFamily: fontFamilyTokens.brandSans,
              fontSize: typeScaleTokens.body.size,
              minHeight: 48
            },
            inputProps.style as StyleProp<ViewStyle>
          ]}
        />
      )}
      {helper ? (
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

export function ScreenIntro({ title, body }: { title: string; body?: string }) {
  const colorTokens = useColorTokens();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700" }}>
        {title}
      </Text>
      {body ? (
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
          {body}
        </Text>
      ) : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const colorTokens = useColorTokens();
  return (
    <Text accessibilityLiveRegion="polite" style={{ color: colorTokens.dangerRed, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
      {children}
    </Text>
  );
}
