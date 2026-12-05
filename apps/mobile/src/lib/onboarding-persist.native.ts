import * as SecureStore from "expo-secure-store";
import { setStoredValue } from "./session-storage";

/** The in-memory mirror loses the never-replay flag on every cold start, so
 *  on native the authoritative copy lives in SecureStore and is hydrated into
 *  the mirror behind the splash — same bootstrap pattern as the session. */

const onboardedKey = "hoardr.onboarded";

export async function persistOnboardedFlag(): Promise<void> {
  try {
    await SecureStore.setItemAsync(onboardedKey, "1");
  } catch {
    // The mirror write already happened; worst case the funnel replays once
    // on this device, which fails safe toward showing content, never trapping.
  }
}

export async function hydrateOnboardedFlag(): Promise<void> {
  try {
    const value = await SecureStore.getItemAsync(onboardedKey);
    if (value === "1") setStoredValue(onboardedKey, "1");
  } catch {
    // fail open toward the funnel — a replayed funnel is recoverable, a
    // trapped user is not
  }
}
