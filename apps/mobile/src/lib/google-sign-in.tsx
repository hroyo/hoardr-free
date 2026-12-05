/** Native stub: Google social sign-in ships with the native auth pass. */
export async function startGoogleSignIn(): Promise<void> {
  throw new Error("Google sign-in is web-only for now — use email on this device.");
}
export function consumeSocialCallbackToken(): boolean {
  return false;
}
export async function adoptCookieSession(): Promise<boolean> {
  return false;
}
