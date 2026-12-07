import { observable } from "@legendapp/state";

/** Web onboarding state: localStorage is already durable device storage. */
const onboardedKey = "hoardr.onboarded";
const postOnboardingKey = "hoardr.postOnboardingComplete";

type PostOnboardingRecord = { userId: string };

export const postOnboardingUserId$ = observable<string>();

function get(key: string): string | undefined {
  try { return localStorage.getItem(key) ?? undefined; } catch { return undefined; }
}
function set(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* protected work survives best-effort */ }
}

export function hasOnboarded(): boolean { return get(onboardedKey) === "1"; }
export function markOnboarded(): void { set(onboardedKey, "1"); }
export function hasCompletedPostOnboarding(userId: string): boolean {
  return postOnboardingUserId$.get() === userId;
}
export function markPostOnboardingComplete(userId: string): void {
  set(postOnboardingKey, JSON.stringify({ userId } satisfies PostOnboardingRecord));
  postOnboardingUserId$.set(userId);
}
export function resetPostOnboardingState(): void {
  postOnboardingUserId$.set(undefined);
  try { localStorage.removeItem(postOnboardingKey); } catch { /* best effort */ }
}
export function resetOnboardingState(): void {
  postOnboardingUserId$.set(undefined);
  try {
    localStorage.removeItem(onboardedKey);
    localStorage.removeItem(postOnboardingKey);
  } catch { /* best effort */ }
}
export async function hydrateOnboardingState(): Promise<void> {
  const raw = get(postOnboardingKey);
  if (!raw) return;
  try {
    const record = JSON.parse(raw) as PostOnboardingRecord;
    if (record.userId) postOnboardingUserId$.set(record.userId);
  } catch {
    // fail open toward setup
  }
}
