import { Stack } from "expo-router";
import { fontFamilyTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { useAuthSession } from "@/lib/auth-session";
import { ShareListingHeaderButton } from "@/components/layout/ShareListingButton";

/** Guest navigator. The funnel screens are wrapped in declarative guards;
 * the public listing route deliberately remains unguarded for agent/shared
 * links. While auth resolves this layout renders nothing. */
export default function GuestLayout() {
  const colorTokens = useColorTokens();
  const { status } = useAuthSession();
  if (status === "pending") return null;
  const signedOut = status === "signed-out";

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
      <Stack.Protected guard={signedOut} redirectTo="/">
        <Stack.Screen
          name="onboarding"
          options={{ headerShown: false, presentation: "fullScreenModal", gestureEnabled: false }}
        />
        <Stack.Screen
          name="sign-in"
          options={{
            headerShown: false,
            presentation: "formSheet",
            sheetGrabberVisible: true,
            sheetAllowedDetents: [0.72, 1],
            headerLargeTitleEnabled: false
          }}
        />
      </Stack.Protected>
      <Stack.Screen name="listing/[id]" options={{ title: "Find", headerLargeTitleEnabled: false, headerRight: () => <ShareListingHeaderButton /> }} />
    </Stack>
  );
}
