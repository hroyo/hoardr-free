import { useEffect, useState } from "react";
import { DarkTheme, ThemeProvider } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { colorTokens } from "@hoardr/brand";
import { hydrateLegacySession } from "@/lib/auth-actions";
import { preloadGate } from "@/lib/preload";
import { hydrateOnboardedFlag } from "@/lib/onboarding-persist";
import { hydrateOfflineCache } from "@/lib/app-cache";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const hoardrNavigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colorTokens.freeGreen,
    background: colorTokens.background,
    card: colorTokens.background,
    text: colorTokens.ink,
    border: colorTokens.borderSubtle,
    notification: colorTokens.keeperPink
  }
};

export default function RootLayout() {
  // Auth hydration runs in parallel with font loading behind the splash — the
  // SecureStore cookie cache resolves in milliseconds, so it is never the
  // bounding layer, but it must land before first render or screens flash
  // signed-out. This is the bootstrap half of the preload pipeline (plan 11
  // §4b); the data half mounts inside the authed shell with the guards.
  const [authHydrated, setAuthHydrated] = useState(false);
  const [preloadReady, setPreloadReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Onest: require("../../assets/fonts/Onest-Variable.ttf"),
    "Geist Mono": require("../../assets/fonts/GeistMono-Variable.ttf"),
    VT323: require("../../assets/fonts/VT323-Regular.ttf")
  });

  useEffect(() => {
    void hydrateOnboardedFlag();
    void hydrateLegacySession()
      .then((signedIn) => {
        // Data preload fires in parallel with the remaining font window — the
        // slowest layer bounds the reveal, so warm data costs nothing on a
        // decent connection. It must chain after hydration: the session hint
        // it keys on only exists once the SecureStore mirror lands. Signed-out
        // boots skip it entirely and the gate opens immediately.
        if (signedIn) {
          // Layer-0 (§4c-O4): sqlite hydration is fast/local and completes
          // well inside the font window — the first frame renders last-known
          // data even before the network answers, and preload becomes
          // revalidation rather than the only source.
          void hydrateOfflineCache()
            .then(() => preloadGate())
            .finally(() => setPreloadReady(true));
        } else {
          setPreloadReady(true);
        }
      })
      .finally(() => setAuthHydrated(true));
  }, []);

  const fontsReady = fontsLoaded || Boolean(fontError);
  const appReady = fontsReady && authHydrated && preloadReady;
  useEffect(() => {
    if (appReady) {
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [appReady]);

  if (!appReady) return null;

  return (
    <ThemeProvider value={hoardrNavigationTheme}>
      <NativeTabs
        tintColor={colorTokens.freeGreen}
        iconColor={{ default: colorTokens.inkMuted, selected: colorTokens.freeGreen }}
        labelStyle={{ default: { color: colorTokens.inkMuted }, selected: { color: colorTokens.freeGreen } }}
        backgroundColor={colorTokens.background}
        blurEffect="systemChromeMaterialDark"
        minimizeBehavior="onScrollDown"
      >
        <NativeTabs.Trigger name="(index)">
          <NativeTabs.Trigger.Label>Finds</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md={{ default: "home", selected: "home" }} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(wants)">
          <NativeTabs.Trigger.Label>Wants</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="target" md="track_changes" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(pickups)">
          <NativeTabs.Trigger.Label>Pickups</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: "shippingbox", selected: "shippingbox.fill" }} md="inventory_2" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(notifications)">
          <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: "bell", selected: "bell.fill" }} md="notifications" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ThemeProvider>
  );
}
