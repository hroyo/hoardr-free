import { radiusTokens } from "@hoardr/brand";
import { View } from "react-native";
import type { KeeperListingProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { KeeperCard } from "./KeeperCard";
import { Stack } from "./Stack";
import { Text } from "./Text";

export function KeeperListing({
  title,
  distance,
  worth,
  freshnessLabel,
  actionLabel,
  valueLabel,
  image,
  tone = "surface",
  accent,
  onAction
}: KeeperListingProps) {
  const colorTokens = useColorTokens();
  return (
    <KeeperCard tone={tone} {...(accent !== undefined ? { accent } : {})} padding={4}>
      <Stack gap={3}>
        {image ?? (
          <View
            style={{
              aspectRatio: 4 / 3,
              backgroundColor: colorTokens.surfaceInputStart,
              borderRadius: radiusTokens.control,
              borderWidth: 1,
              borderColor: colorTokens.borderSubtle,
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            <Text level="caption" tone="muted" family="mono">
              photo pending
            </Text>
          </View>
        )}
        <Text level="headline">{title}</Text>
        <Text level="caption" tone="muted" family="mono">
          {distance}
        </Text>
        {valueLabel ? <Chip label={valueLabel} tone={accent ?? "muted"} /> : null}
        <Text level="body">{worth}</Text>
        <Stack direction="row" gap={2} align="center">
          <Chip label={freshnessLabel} tone="muted" />
        </Stack>
        <Button label={actionLabel} tone={accent ?? "brand"} {...(onAction !== undefined ? { onAction } : {})} />
      </Stack>
    </KeeperCard>
  );
}
