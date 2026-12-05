import { Redirect, Stack } from "expo-router";
import { colorTokens, fontFamilyTokens } from "@hoardr/brand";
import { useAuthSession } from "@/lib/auth-session";
import { hasOnboarded } from "@/lib/onboarding";
import { preloadGate } from "@/lib/preload";
import { useEffect } from "react";

/** Authed group boundary. Every product surface lives beneath this layout;
 * auth resolution renders nothing, and the declarative guard redirects a
 * guest to the funnel entry appropriate for their onboarding state. */
export default function AuthedLayout() {
  const { status } = useAuthSession();
  const signedIn = status === "signed-in";

  useEffect(() => {
    if (signedIn) void preloadGate();
  }, [signedIn]);

  if (status === "pending") return null;
  if (!signedIn) return <Redirect href={hasOnboarded() ? "/sign-in" : "/onboarding"} />;

  return (
    <Stack
      screenOptions={{
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colorTokens.background },
        headerTintColor: colorTokens.freeGreen,
        headerTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700" },
        contentStyle: { backgroundColor: colorTokens.background }
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo={hasOnboarded() ? "/sign-in" : "/onboarding"}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="chat" options={{ title: "Scout", headerLargeTitleEnabled: false }} />
        <Stack.Screen name="agent-keys" options={{ title: "Agent keys", headerLargeTitleEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}
