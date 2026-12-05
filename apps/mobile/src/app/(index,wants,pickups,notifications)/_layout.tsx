import { Redirect, Stack, usePathname } from "expo-router";
import { colorTokens, fontFamilyTokens } from "@hoardr/brand";
import { getSessionToken } from "@/lib/api";
import { hasOnboarded } from "@/lib/onboarding";

export const unstable_settings = {
  anchor: "index",
  wants: {
    anchor: "wants"
  },
  pickups: {
    anchor: "pickups"
  },
  notifications: {
    anchor: "notifications"
  }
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

/** Routes a guest may reach without a session: the public feed (the demo
 *  surface until the onboarding funnel lands), public listing detail behind
 *  agent-handed URLs, and the sign-in sheet itself. Everything else — wants,
 *  pickups, inbox, post, exchange — requires auth, enforced here once rather
 *  than per-screen. The mirror in session storage is hydrated behind the
 *  splash before first render and written on every auth transition, so this
 *  synchronous read is truthful at navigation time. */
function isPublicPath(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/listing") || pathname.startsWith("/sign-in");
}

export default function SharedTabStackLayout({ segment }: { segment: string }) {
  const tab = tabScreens[segmentName(segment)];
  const pathname = usePathname();

  if (!getSessionToken()) {
    // Funnel-first: a never-onboarded guest meets the raccoon before any
    // product surface, including the feed. The funnel itself and the sign-in
    // sheet are the only reachable destinations until it completes.
    if (!hasOnboarded() && !pathname.startsWith("/onboarding") && !pathname.startsWith("/sign-in")) {
      return <Redirect href="/onboarding" />;
    }
    if (!isPublicPath(pathname)) {
      return <Redirect href="/sign-in" />;
    }
  }

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colorTokens.background },
        headerTintColor: colorTokens.freeGreen,
        headerTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700" },
        headerLargeTitleStyle: { color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" },
        contentStyle: { backgroundColor: colorTokens.background }
      }}
    >
      <Stack.Screen
        name={tab.name}
        options={{
          title: tab.title,
          headerLargeTitleEnabled: true
        }}
      />
      <Stack.Screen
        name="listing/[id]"
        options={{
          title: "Find",
          headerLargeTitleEnabled: false
        }}
      />
      <Stack.Screen
        name="exchange/[claimId]"
        options={{
          title: "Pickup",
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
      <Stack.Screen
        name="onboarding"
        options={{
          headerShown: false,
          presentation: "fullScreenModal",
          gestureEnabled: false
        }}
      />
      <Stack.Screen
        name="sign-in"
        options={{
          title: "Account",
          presentation: "formSheet",
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.72, 1],
          headerLargeTitleEnabled: false
        }}
      />
    </Stack>
  );
}
