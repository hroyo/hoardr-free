import { useEffect, useMemo, useState } from "react";
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import { hydrateOnboardingState } from "@/lib/onboarding";
import { useAuthSession } from "@/lib/auth-session";
import { preloadPilePhotos } from "@/lib/pile-photos";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Dev-only screen capture for @expo/agent-cli runtime driving: an eval
// calling `__captureScreen()` gets a base64 PNG back over the debugger
// channel. The lazy import keeps builds without the native module safe —
// it only loads when the hook is invoked, and fails loudly then.
if (__DEV__) {
  (globalThis as { __captureScreen?: () => Promise<string> }).__captureScreen = async () => {
    const { captureScreen } = await import("react-native-view-shot");
    return captureScreen({ format: "png", result: "base64" });
  };
}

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
    <GestureHandlerRootView style={styles.flex}>
      <ThemeProvider value={hoardrNavigationTheme}>
        <Slot />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }
});
