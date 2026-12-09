import { NativeTabs } from "expo-router/native-tabs";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";

export default function AuthedTabsLayout() {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  return (
    <NativeTabs
      tintColor={colorTokens.brandOrange}
      iconColor={{ default: colorTokens.inkMuted, selected: colorTokens.brandOrange }}
      labelStyle={{ default: { color: colorTokens.inkMuted }, selected: { color: colorTokens.brandOrange } }}
      backgroundColor={colorTokens.background}
      blurEffect={scheme === "dark" ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
      minimizeBehavior="onScrollDown"
    >
      <NativeTabs.Trigger name="(index)">
        <NativeTabs.Trigger.Label>Finds</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md={{ default: "home", selected: "home" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(projects)">
        <NativeTabs.Trigger.Label>Projects</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "folder", selected: "folder.fill" }} md={{ default: "folder", selected: "folder" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(inbox)">
        <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "tray", selected: "tray.fill" }} md={{ default: "inbox", selected: "inbox" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(settings)">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "gearshape", selected: "gearshape.fill" }} md={{ default: "settings", selected: "settings" }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
