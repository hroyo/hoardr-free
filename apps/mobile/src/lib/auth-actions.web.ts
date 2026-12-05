import { signInWithEmail, endSession, getSessionToken } from "./api";
import { adoptCookieSession, consumeSocialCallbackToken, startGoogleSignIn } from "./google-sign-in";
import { resetPreloadForSignOut } from "./preload";

export async function signInEmail(input: { email: string; password: string }): Promise<void> {
  await signInWithEmail({ ...input, mode: "sign-in" });
}

export async function signUpEmail(input: { email: string; password: string; name: string }): Promise<void> {
  await signInWithEmail({ ...input, mode: "sign-up" });
}

export async function signInGoogle(): Promise<void> {
  await startGoogleSignIn();
}

export async function signOut(): Promise<void> {
  await endSession();
  resetPreloadForSignOut();
}

/** Web adoption: a social-callback token in the URL, or a cookie session left
 *  over from the browser-mediated OAuth dance. */
export async function adoptReturningSession(): Promise<boolean> {
  if (consumeSocialCallbackToken()) return true;
  return adoptCookieSession();
}

/** Web session storage is synchronous localStorage — already hydrated. */
export async function hydrateLegacySession(): Promise<boolean> {
  return Boolean(getSessionToken());
}

export function hasLegacySessionHint(): boolean {
  return Boolean(getSessionToken());
}
