import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import { phoneNumberClient } from "better-auth/client/plugins";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/$/, "");
}

function nativeScheme(): string {
  const scheme = Constants.expoConfig?.scheme;
  if (typeof scheme !== "string" || scheme.length === 0) {
    throw new Error("The native URL scheme is missing from the Expo config.");
  }
  return scheme;
}

export const authClient = createAuthClient({
  baseURL: `${apiBaseUrl()}/v1/identity/auth`,
  plugins: [
    phoneNumberClient(),
    expoClient({
      scheme: nativeScheme(),
      storagePrefix: "hoardr",
      storage: SecureStore
    })
  ]
});
