import { getStoredValue } from "./session-storage";

const sessionKey = "hoardr.sessionToken";

/** Web keeps its interim bearer-header model (localStorage token) until the
 *  cookie-migration decision is executed — deliberate per plan 11. */
export async function authCredentialHeaders(): Promise<Record<string, string>> {
  const token = getStoredValue(sessionKey);
  return token ? { "x-hoardr-session-token": token } : {};
}
