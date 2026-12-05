import { authClient } from "./auth-client";
import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";
import { resetPreloadForSignOut, startAppPreload } from "./preload";

const sessionKey = "hoardr.sessionToken";
const userKey = "hoardr.user";

/** Mirrors the official client's session into the legacy synchronous storage
 *  keys so older screens keep rendering correctly while they migrate to
 *  useSession(). The cookie in SecureStore is the real authority; this is a
 *  render cache only, hydrated at bootstrap and on every auth transition. */
async function mirrorSessionToLegacyStorage(): Promise<boolean> {
  try {
    const session = await authClient.getSession();
    const token = session.data?.session?.token;
    const user = session.data?.user;
    if (token && user) {
      setStoredValue(sessionKey, token);
      setStoredValue(userKey, JSON.stringify({ id: user.id, email: user.email, ...(user.name ? { name: user.name } : {}) }));
      return true;
    }
  } catch {
    // fall through to clearing
  }
  removeStoredValue(sessionKey);
  removeStoredValue(userKey);
  return false;
}

export async function hydrateLegacySession(): Promise<boolean> {
  return mirrorSessionToLegacyStorage();
}

export async function signInEmail(input: { email: string; password: string }): Promise<void> {
  const result = await authClient.signIn.email({ email: input.email, password: input.password });
  if (result.error) throw new Error(result.error.message ?? "Sign in failed.");
  await mirrorSessionToLegacyStorage();
  void startAppPreload();
}

export async function signUpEmail(input: { email: string; password: string; name: string }): Promise<void> {
  const result = await authClient.signUp.email({ email: input.email, password: input.password, name: input.name });
  if (result.error) throw new Error(result.error.message ?? "Could not create account.");
  await mirrorSessionToLegacyStorage();
  void startAppPreload();
}

export async function signInGoogle(): Promise<void> {
  const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
  if (result.error) throw new Error(result.error.message ?? "Google sign-in failed.");
  await mirrorSessionToLegacyStorage();
  void startAppPreload();
}

export async function signOut(): Promise<void> {
  try {
    await authClient.signOut();
  } finally {
    removeStoredValue(sessionKey);
    removeStoredValue(userKey);
    resetPreloadForSignOut();
  }
}

/** The expo client plugin owns the browser round-trip and deep-link return;
 *  adoption is just confirming a session exists. */
export async function adoptReturningSession(): Promise<boolean> {
  return mirrorSessionToLegacyStorage();
}

export function hasLegacySessionHint(): boolean {
  return Boolean(getStoredValue(sessionKey));
}
