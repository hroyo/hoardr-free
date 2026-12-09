import { Redirect, Stack } from "expo-router";
import { fontFamilyTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { useAuthSession } from "@/lib/auth-session";
import { hasOnboarded, postOnboardingUserId$ } from "@/lib/onboarding";
import { preloadGate } from "@/lib/preload";
import { hydrateOfflineCache } from "@/lib/app-cache";
import { replayExchangeOutbox } from "@/lib/exchange-outbox";
import { useValue } from "@legendapp/state/react";
import { useEffect, useState } from "react";

/** Authed group boundary. Every product surface lives beneath this layout;
 * auth resolution renders nothing, and the declarative guard redirects a
 * guest to the funnel entry appropriate for their onboarding state. */
export default function AuthedLayout() {
  const colorTokens = useColorTokens();
  const { status, user } = useAuthSession();
  const postOnboardingUserId = useValue(postOnboardingUserId$);
  const signedIn = status === "signed-in";
  const [hydratedUserId, setHydratedUserId] = useState<string>();

  useEffect(() => {
    if (!signedIn || !user?.id) return;
    let cancelled = false;
    void hydrateOfflineCache(user.id).then(() => {
      if (cancelled) return;
      setHydratedUserId(user.id);
      void preloadGate();
      void replayExchangeOutbox(user.id);
    });
    return () => { cancelled = true; };
  }, [signedIn, user?.id]);

  if (status === "pending") return null;
  if (!signedIn) return <Redirect href={hasOnboarded() ? "/sign-in" : "/onboarding"} />;
  if (user?.id && hydratedUserId !== user.id) return null;
  const setupComplete = Boolean(user?.id && postOnboardingUserId === user.id);

  return (
    <Stack
      screenOptions={{
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colorTokens.background },
        headerTintColor: colorTokens.brandOrange,
        headerTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700" },
        contentStyle: { backgroundColor: colorTokens.background }
      }}
    >
      <Stack.Protected guard={!setupComplete} redirectTo="/projects">
        <Stack.Screen name="post-onboarding" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={setupComplete} redirectTo="/post-onboarding">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="chat" options={{ title: "Scout", headerLargeTitleEnabled: false }} />
        <Stack.Screen name="agent-keys" options={{ title: "Agent keys", headerLargeTitleEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}
