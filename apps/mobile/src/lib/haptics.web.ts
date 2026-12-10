/** Web haptics: same signatures as the native semantic layer, all no-ops.
 * Call sites never platform-guard — variant resolution does it. */

export const uiHaptics = {
  selection: (): void => {},
  confirm: (): void => {}
};

export const actionHaptics = {
  success: (): void => {}
};

export const errorHaptics = {
  failed: (): void => {}
};
