import { Storage } from "expo-sqlite/kv-store";
import { FONT_SCALE_DEFAULT, parseFontScalePref, type FontScalePref } from "./font-scale.shared";

// Native device-local store: expo-sqlite kv-store — same primitive as
// taste-signals/strictness-store. Sync reads mean the observable hydrates
// with zero flash of unscaled text.
const key = "hoardr:font-scale";

export function readFontScale(): FontScalePref {
  try {
    const raw = Storage.getItemSync(key);
    if (!raw) return FONT_SCALE_DEFAULT;
    return parseFontScalePref(JSON.parse(raw));
  } catch {
    return FONT_SCALE_DEFAULT;
  }
}

export function writeFontScale(pref: FontScalePref): void {
  try {
    Storage.setItemSync(key, JSON.stringify(pref));
  } catch {
    /* best effort — a dropped pref must never break a settings tap */
  }
}
