import { authClient } from "./auth-client";
import { resetPreloadForSignOut } from "./preload";
import { resetPostOnboardingState } from "./onboarding";

export type AuthSessionUser = {
  id: string;
  email: string;
  name?: string;
};

export type AuthSessionState = {
  status: "pending" | "signed-in" | "signed-out";
  user?: AuthSessionUser;
};

/** Native auth authority (plan 11 §4.A3/A4): the official Better Auth Expo
 *  client. Its SecureStore-cached session is the only native session source;
 *  screens and guards subscribe here instead of reading mirrored tokens. */
export function useAuthSession(): AuthSessionState {
  const session = authClient.useSession();
  const user = session.data?.user;
  return {
    status: session.isPending ? "pending" : user ? "signed-in" : "signed-out",
    ...(user?.id ? { user: { id: user.id, email: user.email, ...(user.name ? { name: user.name } : {}) } } : {})
  };
}

function throwIfAuthError(result: { error?: { message?: string } | null }, fallback: string): void {
  if (result.error) throw new Error(result.error.message ?? fallback);
}

export async function signInEmail(input: { email: string; password: string }): Promise<void> {
  const result = await authClient.signIn.email({ email: input.email, password: input.password });
  throwIfAuthError(result, "Sign in failed.");
}

export async function signUpEmail(input: { email: string; password: string; name?: string }): Promise<void> {
  const result = await authClient.signUp.email({ email: input.email, password: input.password, name: input.name?.trim() || "new hoarder" });
  throwIfAuthError(result, "Could not create account.");
}

export async function signInGoogle(): Promise<void> {
  const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
  throwIfAuthError(result, "Google sign-in failed.");
}

export async function sendPhoneOtp(input: { phoneNumber: string }): Promise<void> {
  const result = await authClient.phoneNumber.sendOtp({ phoneNumber: input.phoneNumber });
  throwIfAuthError(result, "Could not send the verification code.");
}

export async function verifyPhoneOtp(input: { phoneNumber: string; code: string }): Promise<void> {
  const result = await authClient.phoneNumber.verify({ phoneNumber: input.phoneNumber, code: input.code });
  throwIfAuthError(result, "Could not verify the phone number.");
}

export async function updateCurrentUserName(input: { name: string }): Promise<void> {
  const result = await authClient.updateUser({ name: input.name });
  throwIfAuthError(result, "Could not save the account name.");
}

export async function signOut(): Promise<void> {
  try {
    await authClient.signOut();
  } finally {
    resetPostOnboardingState();
    resetPreloadForSignOut();
  }
}

/** The Expo plugin owns the browser round-trip and deep-link return. Explicit
 *  adoption is only a session confirmation for callers that landed after a
 *  browser-mediated flow. */
export async function adoptReturningSession(): Promise<boolean> {
  const session = await authClient.getSession();
  return Boolean(session.data?.user?.id);
}
