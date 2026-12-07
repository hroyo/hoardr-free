import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputProps, type StyleProp, type ViewStyle } from "react-native";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";

export type ActionTone = "free" | "scan" | "keeper" | "danger" | "brand" | "value" | "muted";

const toneColors: Record<Exclude<ActionTone, "muted">, string> = {
  free: colorTokens.freeGreen,
  scan: colorTokens.scanCyan,
  keeper: colorTokens.keeperPink,
  danger: colorTokens.dangerRed,
  brand: colorTokens.brandBlue,
  value: colorTokens.brandOrange
};

function filledTextColor(tone: ActionTone): string {
  return tone === "brand" ? "#FFFFFF" : colorTokens.inkInverse;
}

export function ActionButton({
  label,
  onPress,
  tone = "free",
  variant = "filled",
  disabled = false,
  busy = false,
  fullWidth = true,
  accessibilityHint
}: {
  label: string;
  onPress: () => void;
  tone?: ActionTone;
  variant?: "filled" | "outline" | "plain";
  disabled?: boolean;
  busy?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
}) {
  const inactive = disabled || busy;
  const accent = tone === "muted" ? colorTokens.inkMuted : toneColors[tone];
  return (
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
        borderRadius: radiusTokens.control,
        paddingHorizontal: 18,
        paddingVertical: 13,
        alignSelf: fullWidth ? "stretch" : "flex-start",
        backgroundColor: variant === "filled" ? (inactive ? colorTokens.surfaceRaised : accent) : "transparent",
        borderWidth: variant === "outline" ? 1 : 0,
        borderColor: inactive && variant !== "filled" ? colorTokens.borderSubtle : accent,
        opacity: pressed && !inactive ? 0.78 : 1
      })}
    >
      {busy ? (
        <ActivityIndicator color={variant === "filled" && tone !== "muted" ? filledTextColor(tone) : accent} />
      ) : (
        <Text
          style={{
            color: inactive
              ? colorTokens.inkMuted
              : variant === "filled" && tone !== "muted"
                ? filledTextColor(tone)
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
  return (
    <View style={{ gap: 7 }}>
      {label ? (
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, fontWeight: "600" }}>
          {label}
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
              fontSize: 16,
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
  return (
    <Text accessibilityLiveRegion="polite" style={{ color: colorTokens.dangerRed, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
      {children}
    </Text>
  );
}
