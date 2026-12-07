import * as SecureStore from "expo-secure-store";

function persistWithRollback(key: string, value: string, rollback: () => void): void {
  void SecureStore.setItemAsync(key, value)
    .catch(() => SecureStore.setItemAsync(key, value))
    .catch(rollback);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), timeoutMs))]);
}

/** Onboarding funnel state (plan 11 §5). The flag and pending want are
 * device-scoped protected user work. Native authority is SecureStore; the
 * synchronous mirror exists only because route guards cannot await. */
const onboardedKey = "hoardr.onboarded";
const pendingWantKey = "hoardr.pendingWant";
const memory = new Map<string, string>();

export type PendingWant = { what: string; where: string; name?: string };

export function hasOnboarded(): boolean {
  return memory.get(onboardedKey) === "1";
}

export function markOnboarded(): void {
  memory.set(onboardedKey, "1");
  persistWithRollback(onboardedKey, "1", () => memory.delete(onboardedKey));
}

export function stashPendingWant(input: PendingWant): void {
  const encoded = JSON.stringify(input);
  memory.set(pendingWantKey, encoded);
  persistWithRollback(pendingWantKey, encoded, () => memory.delete(pendingWantKey));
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

export function resetOnboardingState(): void {
  memory.delete(onboardedKey);
  memory.delete(pendingWantKey);
  void SecureStore.deleteItemAsync(onboardedKey).catch(() => undefined);
  void SecureStore.deleteItemAsync(pendingWantKey).catch(() => undefined);
}

/** Hydrate both protected onboarding keys before route guards evaluate. A
 * storage failure fails open toward the funnel, which is recoverable and
 * never traps a user outside the product. */
export async function hydrateOnboardingState(): Promise<void> {
  try {
    const hydrated = await withTimeout(Promise.all([
      SecureStore.getItemAsync(onboardedKey),
      SecureStore.getItemAsync(pendingWantKey)
    ]), 5000);
    if (!hydrated) return;
    const [onboarded, pendingWant] = hydrated;
    if (onboarded === "1") memory.set(onboardedKey, "1");
    if (pendingWant) memory.set(pendingWantKey, pendingWant);
  } catch {
    // fail open toward the funnel
  }
}
