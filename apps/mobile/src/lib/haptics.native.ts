import * as Haptics from "expo-haptics";

/** Semantic haptics layer — callers name the MOMENT, never the feedback
 * style (thonk convention: semantic groups over a central map, not raw
 * Haptics.* calls scattered through components).
 *
 * Haptics fire on meaningful moments only — a rung snapping, an outcome
 * landing, a failure. Never on plain navigation taps: feedback on every
 * press is noise per Apple HIG, and our ui/Pressable already carries the
 * visual half.
 *
 * The web variant is a same-signature no-op, so call sites never guard on
 * platform — the variant resolution handles it. */

export const uiHaptics = {
  /** A selection moved — strictness rung snapped, segmented choice made. */
  selection: (): void => {
    void Haptics.selectionAsync();
  },
  /** A step or choice confirmed inside a flow — light tick. */
  confirm: (): void => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
};

export const actionHaptics = {
  /** A real outcome landed — claim won, listing posted. */
  success: (): void => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
};

export const errorHaptics = {
  /** The action failed — server rejected, claim lost. */
  failed: (): void => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }
};
