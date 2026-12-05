import { useEffect, useState } from "react";
import { DarkTheme, Slot, ThemeProvider } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { colorTokens } from "@hoardr/brand";
import { hydrateOnboardingState } from "@/lib/onboarding";
import { useAuthSession } from "@/lib/auth-session";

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
  const { status: authStatus } = useAuthSession();
  const [bootstrapHydrated, setBootstrapHydrated] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Onest: require("../../assets/fonts/Onest-Variable.ttf"),
    "Geist Mono": require("../../assets/fonts/GeistMono-Variable.ttf"),
    VT323: require("../../assets/fonts/VT323-Regular.ttf")
  });

  useEffect(() => {
    void hydrateOnboardingState()
      .catch(() => undefined)
      .finally(() => setBootstrapHydrated(true));
  }, []);

  const appReady = (fontsLoaded || Boolean(fontError)) && bootstrapHydrated && authStatus !== "pending";
  useEffect(() => {
    if (appReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [appReady]);

  if (!appReady) return null;
  return (
    <ThemeProvider value={hoardrNavigationTheme}>
      <Slot />
    </ThemeProvider>
  );
}
