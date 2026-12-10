import { forwardRef, type ComponentRef } from "react";
import { StyleSheet, Text as RNText, type StyleProp, type TextProps, type TextStyle } from "react-native";
import { useValue } from "@legendapp/state/react";
import { fontScale$ } from "@/lib/font-scale.store";
import { FONT_SCALE_MAX_MULTIPLIER, FONT_SCALE_MULTIPLIERS } from "@/lib/font-scale.shared";

/** Drop-in replacement for RN <Text> that respects Settings → Text size.
 *
 * - System mode: passes maxFontSizeMultiplier=1.35 so the OS Dynamic Type
 *   slider can scale up to XXXXL but no further (dense layouts protected).
 * - Custom mode: scales any fontSize in the style prop by the in-app
 *   multiplier and sets allowFontScaling={false} so the OS slider does not
 *   compound on top.
 *
 * Usage — swap the import in any file:
 *   import { ScaledText as Text } from "@/components/ui/ScaledText";
 *
 * Convention: all rendered text goes through this component. Never import
 * `Text` from "react-native" for visible copy — plain RNText bypasses the
 * in-app setting. (This file is the one intentional exception.) */

function scaleStyleFontSize(style: StyleProp<TextStyle>, multiplier: number): StyleProp<TextStyle> {
  if (!style) return style;
  if (Array.isArray(style)) {
    return style.map((entry) => scaleStyleFontSize(entry as StyleProp<TextStyle>, multiplier));
  }
  const flattened = typeof style === "number" ? StyleSheet.flatten(style) : style;
  if (!flattened || flattened.fontSize == null) return style;
  return { ...flattened, fontSize: Math.round(flattened.fontSize * multiplier) };
}

export const ScaledText = forwardRef<ComponentRef<typeof RNText>, TextProps>(function ScaledText(props, ref) {
  const mode = useValue(fontScale$.mode);
  const size = useValue(fontScale$.size);

  if (mode === "system") {
    return (
      <RNText
        {...props}
        ref={ref}
        maxFontSizeMultiplier={props.maxFontSizeMultiplier ?? FONT_SCALE_MAX_MULTIPLIER}
      />
    );
  }

  const multiplier = Math.min(FONT_SCALE_MULTIPLIERS[size] ?? 1, FONT_SCALE_MAX_MULTIPLIER);
  return (
    <RNText
      {...props}
      ref={ref}
      allowFontScaling={false}
      maxFontSizeMultiplier={FONT_SCALE_MAX_MULTIPLIER}
      style={scaleStyleFontSize(props.style, multiplier)}
    />
  );
});
