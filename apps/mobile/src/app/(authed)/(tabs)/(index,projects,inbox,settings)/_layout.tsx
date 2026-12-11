import { Stack } from "expo-router";
import { fontFamilyTokens } from "@hoardr/brand";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import { ShareListingHeaderButton } from "@/components/layout/ShareListingButton";

export const unstable_settings = {
  anchor: "index",
  projects: { anchor: "projects" },
  inbox: { anchor: "inbox" },
  settings: { anchor: "settings" }
};

const tabScreens = {
  index: { name: "index", title: "hoardr" },
  projects: { name: "projects", title: "Projects" },
  inbox: { name: "inbox", title: "Inbox" },
  settings: { name: "settings", title: "Settings" }
} as const;

type TabSegment = keyof typeof tabScreens;

function segmentName(segment: string): TabSegment {
  const match = segment.match(/^\((index|projects|inbox|settings)\)/);
  return (match?.[1] ?? "index") as TabSegment;
}

/** Per-tab native stack. Auth enforcement lives only in the (authed) group
 * boundary; this layout owns tab chrome and shared modal/detail screens. */
export default function SharedTabStackLayout({ segment }: { segment: string }) {
  const colorTokens = useColorTokens();
  const scheme = useColorSchemeName();
  const tab = tabScreens[segmentName(segment)];
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colorTokens.background },
        headerTintColor: colorTokens.brandOrange,
        headerTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700" },
        headerLargeTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" },
        contentStyle: { backgroundColor: colorTokens.background }
      }}
    >
      {/* Finds gets X-style compact chrome (avatar + search, no wordmark);
          the other tabs keep their large titles. headerTransparent is required
          on index: UIKit only scroll-tracks a ScrollView that underlays the
          nav bar, so with the opaque shared headerStyle the search bar can
          never roll up. */}
      <Stack.Screen
        name={tab.name}
        options={tab.name === "index"
          ? {
              title: "",
              headerLargeTitleEnabled: false,
              headerTransparent: true,
              // The thonk recipe: headerTransparent alone is not enough — the
              // shared screenOptions above set an opaque headerStyle background,
              // which expo-router passes straight into the nav bar appearance.
              // An opaque-appearance bar never lets the feed underlap it, so
              // UIKit has no scroll tracking and the search bar can't roll.
              // Blank the color AND give the bar a blur material instead.
              headerStyle: { backgroundColor: "transparent" },
              headerBlurEffect: scheme === "dark" ? "systemChromeMaterialDark" : "systemChromeMaterialLight"
            }
          : { title: tab.title, headerLargeTitleEnabled: true }}
      />
      <Stack.Screen name="listing/[id]" options={{ title: "Find", headerLargeTitleEnabled: false, headerRight: () => <ShareListingHeaderButton /> }} />
      <Stack.Screen name="project/[id]" options={{ title: "Project", headerLargeTitleEnabled: false }} />
      <Stack.Screen
        name="project/new"
        options={{
          title: "New project",
          presentation: "formSheet",
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1],
          headerLargeTitleEnabled: false
        }}
      />
      <Stack.Screen name="hoardr" options={{ title: "Hoardr", headerLargeTitleEnabled: false }} />
      <Stack.Screen name="exchange/[claimId]" options={{ title: "Pickup", headerLargeTitleEnabled: false }} />
      <Stack.Screen
        name="give"
        options={{
          title: "Give",
          presentation: "formSheet",
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1],
          headerLargeTitleEnabled: false
        }}
      />
      <Stack.Screen
        name="post"
        options={{
          title: "Post a find",
          presentation: "formSheet",
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.82, 1],
          headerLargeTitleEnabled: false
        }}
      />
    </Stack>
  );
}
