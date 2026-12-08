import { Stack } from "expo-router";
import { fontFamilyTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export const unstable_settings = {
  anchor: "index",
  wants: { anchor: "wants" },
  pickups: { anchor: "pickups" },
  notifications: { anchor: "notifications" }
};

const tabScreens = {
  index: { name: "index", title: "hoardr" },
  wants: { name: "wants", title: "Wants" },
  pickups: { name: "pickups", title: "Pickups" },
  notifications: { name: "notifications", title: "Inbox" }
} as const;

type TabSegment = keyof typeof tabScreens;

function segmentName(segment: string): TabSegment {
  const match = segment.match(/^\((index|wants|pickups|notifications)\)/);
  return (match?.[1] ?? "index") as TabSegment;
}

/** Per-tab native stack. Auth enforcement lives only in the (authed) group
 * boundary; this layout owns tab chrome and shared modal/detail screens. */
export default function SharedTabStackLayout({ segment }: { segment: string }) {
  const colorTokens = useColorTokens();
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
      <Stack.Screen name={tab.name} options={{ title: tab.title, headerLargeTitleEnabled: true }} />
      <Stack.Screen name="exchange/[claimId]" options={{ title: "Pickup", headerLargeTitleEnabled: false }} />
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
