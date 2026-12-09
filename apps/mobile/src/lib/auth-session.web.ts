import { useSyncExternalStore } from "react";
import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";
import { resetPreloadForSignOut } from "./preload";
import { resetPostOnboardingState } from "./onboarding";

export type AuthSessionUser = {
  id: string;
  email: string;
  name?: string;
  /** E.164 — present when the account was created via phone OTP. */
  phoneNumber?: string;
};

export type AuthSessionState = {
  status: "pending" | "signed-in" | "signed-out";
  user?: AuthSessionUser;
};

/** Web auth authority. The web lane deliberately remains on its interim
 *  localStorage bearer-token model until the separate cookie migration; that
 *  model is centralized here so no screen hand-rolls it. Native never imports
 *  this file — its authority is the official expo client. */

const sessionKey = "hoardr.sessionToken";
const userKey = "hoardr.user";
const signedOutState: AuthSessionState = { status: "signed-out" };
const listeners = new Set<() => void>();

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/+$/, "");
}

function readUser(): AuthSessionUser | undefined {
  const raw = getStoredValue(userKey);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as AuthSessionUser;
    return parsed.id ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function readSnapshot(): AuthSessionState {
  if (typeof window === "undefined") return signedOutState;
  const token = getStoredValue(sessionKey);
  if (!token) return signedOutState;
  const user = readUser();
  return { status: "signed-in", ...(user ? { user } : {}) };
}

let snapshot = readSnapshot();

function notify(): void {
  snapshot = readSnapshot();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", notify);
}

export function useAuthSession(): AuthSessionState {
  return useSyncExternalStore(subscribe, () => snapshot, () => signedOutState);
}

function extractToken(data: Record<string, unknown>): string | undefined {
  if (typeof data.token === "string") return data.token;
  const session = data.session as Record<string, unknown> | undefined;
  if (session && typeof session.token === "string") return session.token;
  if (typeof data.sessionToken === "string") return data.sessionToken;
  return undefined;
}

function extractUser(data: Record<string, unknown>): AuthSessionUser | undefined {
  const user = data.user as AuthSessionUser | undefined;
  return user?.id ? user : undefined;
}

async function authRequest(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body)
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) as Record<string, unknown> : {};
  if (!response.ok) {
    throw new Error(typeof data.message === "string" ? data.message : `Request failed with status ${response.status}.`);
  }
  return data;
}

function storeSession(token: string, user?: AuthSessionUser): void {
  setStoredValue(sessionKey, token);
  if (user) setStoredValue(userKey, JSON.stringify(user));
  notify();
}

export async function signInEmail(input: { email: string; password: string }): Promise<void> {
  const data = await authRequest("/v1/identity/auth/sign-in/email", input);
  const token = extractToken(data);
  if (!token) throw new Error("The API did not return a session token.");
  storeSession(token, extractUser(data));
}

export async function signUpEmail(input: { email: string; password: string; name?: string }): Promise<void> {
  const first = await authRequest("/v1/identity/auth/sign-up/email", { ...input, name: input.name?.trim() || "new hoarder" });
  let token = extractToken(first);
  let user = extractUser(first);
  if (!token) {
    const signIn = await authRequest("/v1/identity/auth/sign-in/email", { email: input.email, password: input.password });
    token = extractToken(signIn);
    user = extractUser(signIn) ?? user;
  }
  if (!token) throw new Error("The API did not return a session token.");
  storeSession(token, user);
}

export async function signInGoogle(): Promise<void> {
  const callbackURL = `${window.location.origin}/sign-in`;
  const data = await authRequest("/v1/identity/auth/sign-in/social", { provider: "google", callbackURL });
  if (typeof data.url !== "string" || !data.url) throw new Error("The API did not return a Google authorization URL.");
  window.location.assign(data.url);
}

export async function signInApple(): Promise<void> {
  // Apple web sign-in needs a Services ID + verified return URL; native is the
  // shipped path for now, so this stays a stub rather than a dead redirect.
  throw new Error("Apple sign-in is not available on the web yet.");
}

export async function sendPhoneOtp(input: { phoneNumber: string }): Promise<void> {
  await authRequest("/v1/identity/auth/phone-number/send-otp", { phoneNumber: input.phoneNumber });
}

export async function verifyPhoneOtp(input: { phoneNumber: string; code: string }): Promise<void> {
  const data = await authRequest("/v1/identity/auth/phone-number/verify", { phoneNumber: input.phoneNumber, code: input.code });
  const token = extractToken(data);
  if (!token) throw new Error("The API did not return a session token.");
  storeSession(token, extractUser(data));
}

/** Bind a phone number to the signed-in account — see the native variant:
 * the plugin-owned field only updates through the OTP verify path. */
export async function updatePhoneNumber(input: { phoneNumber: string; code: string }): Promise<void> {
  await authRequest("/v1/identity/auth/phone-number/verify", { phoneNumber: input.phoneNumber, code: input.code, updatePhoneNumber: true });
  const user = readUser();
  if (user) {
    setStoredValue(userKey, JSON.stringify({ ...user, phoneNumber: input.phoneNumber }));
    notify();
  }
}

export async function updateCurrentUserName(input: { name: string }): Promise<void> {
  await authRequest("/v1/identity/auth/update-user", { name: input.name });
  const user = readUser();
  if (user) {
    setStoredValue(userKey, JSON.stringify({ ...user, name: input.name }));
    notify();
  }
}

export async function signOut(): Promise<void> {
  try {
    await fetch(`${apiBaseUrl()}/v1/identity/auth/sign-out`, { method: "POST", credentials: "include" });
  } catch {
    // Local sign-out must succeed even when the network or server session is already gone.
  }
  removeStoredValue(sessionKey);
  removeStoredValue(userKey);
  notify();
  resetPostOnboardingState();
  resetPreloadForSignOut();
}

function consumeSocialCallbackToken(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (!token) return false;
  setStoredValue(sessionKey, token);
  window.history.replaceState({}, "", window.location.pathname);
  return true;
}

async function adoptCookieSession(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const response = await fetch(`${apiBaseUrl()}/v1/identity/auth/get-session`, { credentials: "include" });
  if (!response.ok) return false;
  const data = (await response.json()) as { session?: { token?: string }; user?: AuthSessionUser } | null;
  const token = data?.session?.token;
  if (!token) return false;
  storeSession(token, data.user ?? undefined);
  return true;
}

export async function adoptReturningSession(): Promise<boolean> {
  if (consumeSocialCallbackToken()) {
    notify();
    return true;
  }
  return adoptCookieSession();
}

export function getWebSessionToken(): string | undefined {
  return getStoredValue(sessionKey);
}
