/**
 * Lane public config for the chat transport seam. This intentionally mirrors
 * lib/api.ts instead of editing that shared module before WS3b wiring settles.
 */
export function agentChatApiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/$/, "");
}
