import { forwardRef, type ComponentRef } from "react";
import { StyleSheet, TextInput as RNTextInput, type StyleProp, type TextInputProps, type TextStyle } from "react-native";
import { useValue } from "@legendapp/state/react";
import { fontScale$ } from "@/lib/font-scale.store";
import { FONT_SCALE_MAX_MULTIPLIER, FONT_SCALE_MULTIPLIERS } from "@/lib/font-scale.shared";

/** Text-input sibling of ScaledText — same Settings → Text size contract:
 * typed text grows with the in-app size, not just the OS slider.
 *
 * - System mode: allowFontScaling stays on, capped at 1.35×.
 * - Custom mode: scales fontSize in the style prop and disables OS scaling
 *   so the two never compound.
 *
 * Placeholder text follows fontSize automatically — no separate handling.
 *
 * Usage — swap the import in any file:
 *   import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput"; */

function scaleStyleFontSize(style: StyleProp<TextStyle>, multiplier: number): StyleProp<TextStyle> {
  if (!style) return style;
  if (Array.isArray(style)) {
    return style.map((entry) => scaleStyleFontSize(entry as StyleProp<TextStyle>, multiplier));
  }
  const flattened = typeof style === "number" ? StyleSheet.flatten(style) : style;
  if (!flattened || flattened.fontSize == null) return style;
  return { ...flattened, fontSize: Math.round(flattened.fontSize * multiplier) };
}

export const ScaledTextInput = forwardRef<ComponentRef<typeof RNTextInput>, TextInputProps>(function ScaledTextInput(props, ref) {
  const mode = useValue(fontScale$.mode);
  const size = useValue(fontScale$.size);

  if (mode === "system") {
    return (
      <RNTextInput
        {...props}
        ref={ref}
        maxFontSizeMultiplier={props.maxFontSizeMultiplier ?? FONT_SCALE_MAX_MULTIPLIER}
      />
    );
  }

  const multiplier = Math.min(FONT_SCALE_MULTIPLIERS[size] ?? 1, FONT_SCALE_MAX_MULTIPLIER);
  return (
    <RNTextInput
      {...props}
      ref={ref}
      allowFontScaling={false}
      maxFontSizeMultiplier={FONT_SCALE_MAX_MULTIPLIER}
      style={scaleStyleFontSize(props.style, multiplier)}
    />
  );
});
