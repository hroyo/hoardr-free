import * as SecureStore from "expo-secure-store";

/** Onboarding funnel state (plan 11 §5). The flag and pending want are
 * device-scoped protected user work. Native authority is SecureStore; the
 * synchronous mirror exists only because route guards cannot await. */
const onboardedKey = "hoardr.onboarded";
const pendingWantKey = "hoardr.pendingWant";
const memory = new Map<string, string>();

export type PendingWant = { what: string; where: string };

export function hasOnboarded(): boolean {
  return memory.get(onboardedKey) === "1";
}

export function markOnboarded(): void {
  memory.set(onboardedKey, "1");
  void SecureStore.setItemAsync(onboardedKey, "1").catch(() => undefined);
}

export function stashPendingWant(input: PendingWant): void {
  const encoded = JSON.stringify(input);
  memory.set(pendingWantKey, encoded);
  void SecureStore.setItemAsync(pendingWantKey, encoded).catch(() => undefined);
}

export function readPendingWant(): PendingWant | undefined {
  const raw = memory.get(pendingWantKey);
  if (!raw) return undefined;
  try { return JSON.parse(raw) as PendingWant; } catch { return undefined; }
}

export function clearPendingWant(): void {
  memory.delete(pendingWantKey);
  void SecureStore.deleteItemAsync(pendingWantKey).catch(() => undefined);
}

/** Hydrate both protected onboarding keys before route guards evaluate. A
 * storage failure fails open toward the funnel, which is recoverable and
 * never traps a user outside the product. */
export async function hydrateOnboardingState(): Promise<void> {
  try {
    const [onboarded, pendingWant] = await Promise.all([
      SecureStore.getItemAsync(onboardedKey),
      SecureStore.getItemAsync(pendingWantKey)
    ]);
    if (onboarded === "1") memory.set(onboardedKey, "1");
    if (pendingWant) memory.set(pendingWantKey, pendingWant);
  } catch {
    // fail open toward the funnel
  }
}
