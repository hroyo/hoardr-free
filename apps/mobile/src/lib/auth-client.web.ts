import { createAuthClient } from "better-auth/react";
import { phoneNumberClient } from "better-auth/client/plugins";

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/$/, "");
}

export const authClient = createAuthClient({
  baseURL: `${apiBaseUrl()}/v1/identity/auth`,
  plugins: [phoneNumberClient()]
});
