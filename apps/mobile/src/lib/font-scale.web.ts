import { FONT_SCALE_DEFAULT, parseFontScalePref, type FontScalePref } from "./font-scale.shared";

// Web mirror: localStorage is already durable device storage — and the only
// text-size path that exists on web, since Dynamic Type is an OS concept.
const key = "hoardr:font-scale";

export function readFontScale(): FontScalePref {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return FONT_SCALE_DEFAULT;
    return parseFontScalePref(JSON.parse(raw));
  } catch {
    return FONT_SCALE_DEFAULT;
  }
}

export function writeFontScale(pref: FontScalePref): void {
  try {
    localStorage.setItem(key, JSON.stringify(pref));
  } catch {
    /* best effort */
  }
}
