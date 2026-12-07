import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { Image } from "expo-image";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming
} from "react-native-reanimated";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { getPilePhotoUrls, subscribePilePhotos } from "@/lib/pile-photos";

const GIVEAWAY_ITEM_EMOJIS = [
  "🖼️", "🎹", "🐈", "🐕", "🐇", "🛋️", "🪑", "📚", "🪴", "👕", "🧸", "🚲", "📺", "🖥️", "👟", "🧺", "📦", "🎸",
  "🛴", "🛏️", "🪞", "💡", "🎒", "🧳", "👗", "🧥", "🎲", "🧩", "🏀", "⛺", "🛼", "🥾", "🐹", "🦜"
];

const GEM_EMOJI = "💎";
const GEM_CHANCE = 0.12;

type PileContent = { kind: "emoji"; emoji: string } | { kind: "photo"; uri: string } | { kind: "gem" };

function drawPileContent(photos: string[]): PileContent {
  if (Math.random() < GEM_CHANCE) return { kind: "gem" };
  if (photos.length > 0) return { kind: "photo", uri: photos[Math.floor(Math.random() * photos.length)]! };
  return { kind: "emoji", emoji: GIVEAWAY_ITEM_EMOJIS[Math.floor(Math.random() * GIVEAWAY_ITEM_EMOJIS.length)] ?? "📦" };
}

type PileSlot = {
  x: number;
  y: number;
  size: number;
  depth: "back" | "mid" | "front";
};

const PILE_SLOTS: PileSlot[] = [
  { x: 0.1, y: 0.58, size: 34, depth: "back" },
  { x: 0.23, y: 0.54, size: 40, depth: "back" },
  { x: 0.36, y: 0.58, size: 34, depth: "back" },
  { x: 0.5, y: 0.53, size: 42, depth: "back" },
  { x: 0.63, y: 0.57, size: 36, depth: "back" },
  { x: 0.76, y: 0.55, size: 40, depth: "back" },
  { x: 0.89, y: 0.59, size: 32, depth: "back" },
  { x: 0.11, y: 0.73, size: 56, depth: "mid" },
  { x: 0.3, y: 0.68, size: 64, depth: "mid" },
  { x: 0.5, y: 0.74, size: 58, depth: "mid" },
  { x: 0.68, y: 0.69, size: 62, depth: "mid" },
  { x: 0.87, y: 0.75, size: 54, depth: "mid" },
  { x: 0.22, y: 0.9, size: 88, depth: "front" },
  { x: 0.48, y: 0.95, size: 100, depth: "front" },
  { x: 0.74, y: 0.91, size: 86, depth: "front" }
];

const DEPTH_OPACITY = { back: 0.5, mid: 0.8, front: 1 } as const;
const DEPTH_Z = { back: 1, mid: 2, front: 3 } as const;
const tossEase = Easing.bezier(0.23, 1, 0.32, 1);

function PileItem({ slot, fieldWidth, fieldHeight }: { slot: PileSlot; fieldWidth: number; fieldHeight: number }) {
  const colorTokens = useColorTokens();
  const reduced = useReducedMotion();
  const photoUrls = useSyncExternalStore(subscribePilePhotos, getPilePhotoUrls);
  const [item, setItem] = useState<PileContent>(() => drawPileContent(photoUrls));
  const [showKeeper, setShowKeeper] = useState(false);
  const busyRef = useRef(false);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotate = useSharedValue(0);
  const scale = useSharedValue(1);
  const opacity = useSharedValue<number>(DEPTH_OPACITY[slot.depth]);

  const duration = reduced ? 160 : slot.depth === "front" ? 620 : 560;
  const respawnMs = duration + 80;

  const respawn = useCallback(() => {
    setItem(drawPileContent(photoUrls));
    translateX.set(0);
    rotate.set(0);
    translateY.set(slot.size * 0.5);
    scale.set(0.6);
    opacity.set(0);
    translateY.set(withTiming(0, { duration: 340, easing: tossEase }));
    scale.set(withTiming(1, { duration: 340, easing: tossEase }));
    opacity.set(withTiming(DEPTH_OPACITY[slot.depth], { duration: 220 }));
    busyRef.current = false;
  }, [opacity, photoUrls, rotate, scale, slot.depth, slot.size, translateX, translateY]);

  const handlePress = useCallback(() => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (item.kind === "gem") {
      setShowKeeper(true);
      scale.set(withSequence(
        withTiming(1.35, { duration: 160, easing: tossEase }),
        withTiming(1, { duration: 420, easing: tossEase })
      ));
      setTimeout(() => {
        setShowKeeper(false);
        respawn();
      }, 900);
      return;
    }
    const direction = slot.x < 0.45 ? -1 : slot.x > 0.55 ? 1 : Math.random() < 0.5 ? -1 : 1;
    translateX.set(withTiming(direction * fieldWidth * 0.8, { duration, easing: Easing.linear }));
    translateY.set(withSequence(
      withTiming(-fieldHeight * 0.28, { duration: Math.round(duration * 0.4), easing: tossEase }),
      withTiming(fieldHeight * 0.12, { duration: duration - Math.round(duration * 0.4), easing: Easing.bezier(0.55, 0, 0.85, 0.36) })
    ));
    rotate.set(withTiming(direction * 420, { duration, easing: Easing.linear }));
    opacity.set(withSequence(
      withTiming(DEPTH_OPACITY[slot.depth], { duration: Math.round(duration * 0.5) }),
      withTiming(0, { duration: duration - Math.round(duration * 0.5) })
    ));
    setTimeout(respawn, respawnMs);
  }, [duration, item, fieldHeight, fieldWidth, opacity, respawn, respawnMs, rotate, scale, slot.depth, slot.x, translateX, translateY]);

  // When photo URLs arrive after mount, emoji placeholders upgrade to real
  // listing photos — staggered so the pile fills in rather than snapping.
  useEffect(() => {
    if (item.kind !== "emoji" || photoUrls.length === 0) return;
    const timeout = setTimeout(() => {
      setItem((current) => (current.kind === "emoji" ? drawPileContent(photoUrls) : current));
    }, Math.random() * 700);
    return () => clearTimeout(timeout);
  }, [item.kind, photoUrls]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (busyRef.current || reduced) return;
      rotate.set(withSequence(
        withTiming(-5, { duration: 90, easing: Easing.inOut(Easing.sin) }),
        withTiming(5, { duration: 140, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 110, easing: Easing.inOut(Easing.sin) })
      ));
    }, 3400 + Math.random() * 2200);
    return () => clearInterval(interval);
  }, [reduced, rotate]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  const left = fieldWidth * slot.x - slot.size / 2;
  const top = fieldHeight * slot.y - slot.size / 2;

  return (
    <Animated.View
      style={[
        { position: "absolute", left, top, width: slot.size, height: slot.size, zIndex: DEPTH_Z[slot.depth] },
        animatedStyle
      ]}
    >
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={item.kind === "photo" ? "dig out item photo" : item.kind === "gem" ? "dig out gem" : `dig out ${item.emoji}`}
        style={{ flex: 1 }}
      >
        <View
          style={{
            flex: 1,
            borderRadius: slot.size / 2,
            backgroundColor: colorTokens.surfaceRaised,
            borderWidth: 1,
            borderColor: colorTokens.borderSubtle,
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden"
          }}
        >
          {item.kind === "photo" ? (
            <Image source={item.uri} style={{ width: "100%", height: "100%" }} contentFit="cover" recyclingKey={item.uri} />
          ) : (
            <Text style={{ fontSize: slot.size * 0.5, lineHeight: slot.size * 0.62 }}>{item.kind === "gem" ? GEM_EMOJI : item.emoji}</Text>
          )}
          <View
            style={{
              position: "absolute",
              top: slot.size * 0.08,
              left: slot.size * 0.14,
              width: slot.size * 0.5,
              height: slot.size * 0.24,
              borderRadius: slot.size * 0.12,
              backgroundColor: colorTokens.ink,
              opacity: 0.1,
              transform: [{ rotate: "-24deg" }]
            }}
          />
        </View>
        {showKeeper ? (
          <View
            style={{
              position: "absolute",
              top: -slot.size * 0.34,
              alignSelf: "center",
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: radiusTokens.chip,
              backgroundColor: colorTokens.surfaceRaised,
              borderWidth: 1,
              borderColor: colorTokens.scanCyan
            }}
          >
            <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
              keeper
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

export function AuthItemPile() {
  const colorTokens = useColorTokens();
  const [area, setArea] = useState<{ width: number; height: number }>();
  const ready = area !== undefined && area.height > 0;

  return (
    <View
      accessibilityElementsHidden={false}
      style={{ flex: 1, overflow: "hidden" }}
      onLayout={(event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setArea((previous) => (previous?.width === width && previous.height === height ? previous : { width, height }));
      }}
    >
      <Text
        pointerEvents="none"
        style={{
          position: "absolute",
          top: "18%",
          alignSelf: "center",
          color: colorTokens.inkMuted,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.caption.size,
          letterSpacing: 0.4
        }}
      >
        dig in
      </Text>
      {ready
        ? PILE_SLOTS.map((slot, index) => (
          <PileItem key={index} slot={slot} fieldWidth={area.width} fieldHeight={area.height} />
        ))
        : null}
    </View>
  );
}
