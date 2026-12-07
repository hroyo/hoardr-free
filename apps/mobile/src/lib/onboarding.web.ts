/** Web onboarding state: localStorage is already durable device storage. */
const onboardedKey = "hoardr.onboarded";
const pendingWantKey = "hoardr.pendingWant";

export type PendingWant = { what: string; where: string; name?: string };

function get(key: string): string | undefined {
  try { return localStorage.getItem(key) ?? undefined; } catch { return undefined; }
}
function set(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* protected work survives best-effort */ }
}

export function hasOnboarded(): boolean { return get(onboardedKey) === "1"; }
export function markOnboarded(): void { set(onboardedKey, "1"); }
export function stashPendingWant(input: PendingWant): void { set(pendingWantKey, JSON.stringify(input)); }
export function readPendingWant(): PendingWant | undefined {
  const raw = get(pendingWantKey);
  if (!raw) return undefined;
  try { return JSON.parse(raw) as PendingWant; } catch { return undefined; }
}
export function clearPendingWant(): void {
  try { localStorage.removeItem(pendingWantKey); } catch { /* best effort */ }
}
export function resetOnboardingState(): void {
  try {
    localStorage.removeItem(onboardedKey);
    localStorage.removeItem(pendingWantKey);
  } catch { /* best effort */ }
}
export async function hydrateOnboardingState(): Promise<void> {}
