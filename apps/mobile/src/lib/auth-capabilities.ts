export type AuthCapabilities = {
  methods: {
    email: boolean;
    google: boolean;
    phoneNumber: boolean;
  };
};

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/+$/, "");
}

export async function fetchAuthCapabilities(): Promise<AuthCapabilities | undefined> {
  try {
    const response = await fetch(`${apiBaseUrl()}/v1/identity/public/auth-capabilities`, {
      headers: { accept: "application/json" },
      cache: "no-store"
    });
    if (!response.ok) return undefined;
    return await response.json() as AuthCapabilities;
  } catch {
    return undefined;
  }
}
