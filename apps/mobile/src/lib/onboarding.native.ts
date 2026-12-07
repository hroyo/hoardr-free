import * as SecureStore from "expo-secure-store";
import { observable } from "@legendapp/state";

function persistWithRollback(key: string, value: string, rollback: () => void): void {
  void SecureStore.setItemAsync(key, value)
    .catch(() => SecureStore.setItemAsync(key, value))
    .catch(rollback);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), timeoutMs))]);
}

/** Onboarding funnel state (plan 11 §5). The first-run flag is device-scoped;
 * post-onboarding completion is bound to the signed-in user id. Native
 * authority is SecureStore; the synchronous mirror exists because route
 * guards cannot await. */
const onboardedKey = "hoardr.onboarded";
const postOnboardingKey = "hoardr.postOnboardingComplete";
const memory = new Map<string, string>();

type PostOnboardingRecord = { userId: string };

export const postOnboardingUserId$ = observable<string>();

export function hasOnboarded(): boolean {
  return memory.get(onboardedKey) === "1";
}

export function markOnboarded(): void {
  memory.set(onboardedKey, "1");
  persistWithRollback(onboardedKey, "1", () => memory.delete(onboardedKey));
}

export function hasCompletedPostOnboarding(userId: string): boolean {
  return postOnboardingUserId$.get() === userId;
}

export function markPostOnboardingComplete(userId: string): void {
  const encoded = JSON.stringify({ userId } satisfies PostOnboardingRecord);
  memory.set(postOnboardingKey, encoded);
  postOnboardingUserId$.set(userId);
  persistWithRollback(postOnboardingKey, encoded, () => {
    memory.delete(postOnboardingKey);
    postOnboardingUserId$.set(undefined);
  });
}

export function resetPostOnboardingState(): void {
  memory.delete(postOnboardingKey);
  postOnboardingUserId$.set(undefined);
  void SecureStore.deleteItemAsync(postOnboardingKey).catch(() => undefined);
}

export function resetOnboardingState(): void {
  memory.delete(onboardedKey);
  memory.delete(postOnboardingKey);
  postOnboardingUserId$.set(undefined);
  void SecureStore.deleteItemAsync(onboardedKey).catch(() => undefined);
  void SecureStore.deleteItemAsync(postOnboardingKey).catch(() => undefined);
}

/** Hydrate both protected onboarding keys before route guards evaluate. A
 * storage failure fails open toward the funnel, which is recoverable and
 * never traps a user outside the product. */
export async function hydrateOnboardingState(): Promise<void> {
  try {
    const hydrated = await withTimeout(Promise.all([
      SecureStore.getItemAsync(onboardedKey),
      SecureStore.getItemAsync(postOnboardingKey)
    ]), 5000);
    if (!hydrated) return;
    const [onboarded, postOnboarding] = hydrated;
    if (onboarded === "1") memory.set(onboardedKey, "1");
    if (postOnboarding) {
      memory.set(postOnboardingKey, postOnboarding);
      try {
        const record = JSON.parse(postOnboarding) as PostOnboardingRecord;
        if (record.userId) postOnboardingUserId$.set(record.userId);
      } catch {
        // fail open toward setup
      }
    }
  } catch {
    // fail open toward the funnel
  }
}
