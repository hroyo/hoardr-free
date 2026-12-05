import { authClient } from "./auth-client";

/** Authenticated request credentials for native: the Better Auth session
 *  cookie held in SecureStore. The API middleware verifies the HMAC signature
 *  and extracts the raw session token itself — no bearer plumbing needed. */
export async function authCredentialHeaders(): Promise<Record<string, string>> {
  try {
    const cookies = await authClient.getCookie();
    return cookies ? { cookie: cookies } : {};
  } catch {
    return {};
  }
}

export function hasAuthSessionHint(): boolean {
  return true;
}
