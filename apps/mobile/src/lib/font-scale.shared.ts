/** In-app text-size preference — seniors who need large text often can't
 * reach iOS Dynamic Type (it lives deep in system Settings and is invisible
 * inside the app), and Dynamic Type does not exist on web at all. This is
 * the device-local setting behind Settings → Text size.
 *
 * Modes:
 * - "system": follow the OS Dynamic Type slider, capped at accessibility1
 *   (XXXXL) to protect dense layouts.
 * - "custom": a fixed multiplier applied by ScaledText, overriding the OS
 *   slider so the two never compound.
 *
 * Device-local on purpose: accessibility state, not account data — a senior
 * using a shared account keeps their own text size per device. */

export type FontScaleSize =
  | "xSmall"
  | "small"
  | "medium"
  | "large"
  | "xLarge"
  | "xxLarge"
  | "xxxLarge"
  | "accessibility1";

export type FontScaleMode = "system" | "custom";

export type FontScalePref = {
  mode: FontScaleMode;
  size: FontScaleSize;
};

/** Ordered ladder — Settings rows and the multiplier map both key off this.
 * Mirrors Apple's DynamicTypeSize minus accessibility2–5 (excluded to
 * protect dense feed/card layouts). */
export const FONT_SCALE_SIZES = [
  "xSmall",
  "small",
  "medium",
  "large",
  "xLarge",
  "xxLarge",
  "xxxLarge",
  "accessibility1"
] as const satisfies readonly FontScaleSize[];

export const FONT_SCALE_LABELS: Record<FontScaleSize, string> = {
  xSmall: "XS",
  small: "S",
  medium: "M",
  large: "L",
  xLarge: "XL",
  xxLarge: "XXL",
  xxxLarge: "XXXL",
  accessibility1: "XXXXL"
};

/** Apple's relative point-size scaling at each Dynamic Type level. */
export const FONT_SCALE_MULTIPLIERS: Record<FontScaleSize, number> = {
  xSmall: 0.82,
  small: 0.88,
  medium: 0.95,
  large: 1.0,
  xLarge: 1.07,
  xxLarge: 1.14,
  xxxLarge: 1.21,
  accessibility1: 1.35
};

/** Hard ceiling for both modes — matches accessibility1/XXXXL. */
export const FONT_SCALE_MAX_MULTIPLIER = 1.35;

export const FONT_SCALE_DEFAULT: FontScalePref = { mode: "system", size: "large" };

export function parseFontScalePref(raw: unknown): FontScalePref {
  if (typeof raw !== "object" || raw === null) return FONT_SCALE_DEFAULT;
  const pref = raw as Partial<FontScalePref>;
  const mode = pref.mode === "custom" ? "custom" : "system";
  const size = (FONT_SCALE_SIZES as readonly string[]).includes(pref.size ?? "")
    ? (pref.size as FontScaleSize)
    : FONT_SCALE_DEFAULT.size;
  return { mode, size };
}
