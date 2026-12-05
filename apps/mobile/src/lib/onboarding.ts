import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";

/** Onboarding funnel state (plan 11 §5). Two pieces of device-scoped state:
 *
 *  1. `hoardr.onboarded` — the never-replay flag. Device-scoped, not account-
 *     scoped: a new sign-in on the same device never sees the funnel again
 *     (Thonk model, founder-approved).
 *  2. `hoardr.pendingWant` — the funnel's stashed answers. A want is a row
 *     owned by an account, so it can only be created AFTER sign-in; the
 *     funnel collects intent as a guest and the post-auth path converts it.
 *
 *  The mirror keys live in the same storage layer as the session mirror:
 *  localStorage on web (persistent), memory on native — but the funnel flag
 *  is additionally persisted to real device storage below. */

const onboardedKey = "hoardr.onboarded";
const pendingWantKey = "hoardr.pendingWant";

export type PendingWant = {
  what: string;
  where: string;
};

export function hasOnboarded(): boolean {
  return getStoredValue(onboardedKey) === "1";
}

export function markOnboarded(): void {
  setStoredValue(onboardedKey, "1");
}

export function stashPendingWant(input: PendingWant): void {
  setStoredValue(pendingWantKey, JSON.stringify(input));
}

export function readPendingWant(): PendingWant | undefined {
  const raw = getStoredValue(pendingWantKey);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as PendingWant;
  } catch {
    return undefined;
  }
}

export function clearPendingWant(): void {
  removeStoredValue(pendingWantKey);
}
