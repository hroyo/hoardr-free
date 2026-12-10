import { observable } from "@legendapp/state";
import { FONT_SCALE_DEFAULT, type FontScaleMode, type FontScalePref, type FontScaleSize } from "./font-scale.shared";
import { readFontScale, writeFontScale } from "./font-scale";

/** Device-local text-size preference as a Legend atom — ScaledText and the
 * Settings rows both read it; writes persist through the platform store.
 * Hydration is synchronous (kv-store/localStorage are sync APIs), so there
 * is no flash of unscaled text on launch. */
export const fontScale$ = observable<FontScalePref>(readFontScale() ?? FONT_SCALE_DEFAULT);

/** "Match my device" — hand text sizing back to the OS Dynamic Type slider. */
export function setFontScaleMode(mode: FontScaleMode): void {
  const next = { ...fontScale$.peek(), mode };
  fontScale$.assign(next);
  writeFontScale(next);
}

/** Picking a size always implies custom mode — the OS slider is overridden
 * so the two never compound on top of each other. */
export function setFontScaleSize(size: FontScaleSize): void {
  const next: FontScalePref = { mode: "custom", size };
  fontScale$.assign(next);
  writeFontScale(next);
}
