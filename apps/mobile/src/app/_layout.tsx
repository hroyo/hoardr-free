import { useEffect, useMemo, useState } from "react";
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import { hydrateOnboardingState } from "@/lib/onboarding";
import { useAuthSession } from "@/lib/auth-session";
import { preloadPilePhotos } from "@/lib/pile-photos";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const { status: authStatus } = useAuthSession();
  const [bootstrapHydrated, setBootstrapHydrated] = useState(false);
  const [pilePreloaded, setPilePreloaded] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Onest: require("@hoardr/brand/assets/fonts/Onest-Variable.ttf"),
    "Geist Mono": require("@hoardr/brand/assets/fonts/GeistMono-Variable.ttf"),
    VT323: require("@hoardr/brand/assets/fonts/VT323-Regular.ttf")
  });

  const hoardrNavigationTheme = useMemo(() => {
    const platformTheme = scheme === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...platformTheme,
      colors: {
        ...platformTheme.colors,
        primary: colorTokens.brandOrange,
        background: colorTokens.background,
        card: colorTokens.background,
        text: colorTokens.ink,
        border: colorTokens.borderSubtle,
        notification: colorTokens.keeperPink
      }
    };
  }, [scheme, colorTokens]);

  useEffect(() => {
    void hydrateOnboardingState()
      .catch(() => undefined)
      .finally(() => setBootstrapHydrated(true));
  }, []);

  useEffect(() => {
    // Capped internally (~1.2s) — decorative photos can never hold the splash.
    void preloadPilePhotos().finally(() => setPilePreloaded(true));
  }, []);

  const appReady = (fontsLoaded || Boolean(fontError)) && bootstrapHydrated && authStatus !== "pending" && pilePreloaded;
  useEffect(() => {
    if (appReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [appReady]);

  if (!appReady) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={hoardrNavigationTheme}>
        <Slot />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
