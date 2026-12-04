import { setStoredValue } from "./session-storage";

const sessionKey = "hoardr.sessionToken";

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/+$/, "");
}

/** Starts the Google social sign-in redirect flow (web only). */
export async function startGoogleSignIn(): Promise<void> {
  const callbackURL = `${window.location.origin}/sign-in`;
  const response = await fetch(`${apiBaseUrl()}/v1/identity/auth/sign-in/social`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ provider: "google", callbackURL })
  });
  if (!response.ok) throw new Error(`Google sign-in could not start (HTTP ${response.status}).`);
  const data = (await response.json()) as { url?: string };
  if (!data.url) throw new Error("The API did not return a Google authorization URL.");
  window.location.assign(data.url);
}

/** If the URL carries a bearer token from the social-callback redirect, persist it. */
export function consumeSocialCallbackToken(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (!token) return false;
  setStoredValue(sessionKey, token);
  window.history.replaceState({}, "", window.location.pathname);
  return true;
}

/** If the browser already holds API session cookies (post-social-callback), adopt the session token. */
export async function adoptCookieSession(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const response = await fetch(`${apiBaseUrl()}/v1/identity/auth/get-session`, { credentials: "include" });
  if (!response.ok) return false;
  const data = (await response.json()) as { session?: { token?: string } } | null;
  const token = data?.session?.token;
  if (!token) return false;
  setStoredValue(sessionKey, token);
  return true;
}
