import { NativeTabs } from "expo-router/native-tabs";
import { colorTokens } from "@hoardr/brand";

export default function AuthedTabsLayout() {
  return (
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
  );
}
