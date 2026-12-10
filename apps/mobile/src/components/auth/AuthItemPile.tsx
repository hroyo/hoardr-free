import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { PilePhoto } from "@/components/ui/AuthPilePhoto";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDecay,
  withSequence,
  withSpring,
  withTiming
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { fontFamilyTokens, radiusTokens, shadowInkToken, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import type { PilePhotoSample } from "@/lib/api";
import { getPilePhotoItems, subscribePilePhotos } from "@/lib/pile-photos";
import { recordPileGem, recordPileTap } from "@/lib/taste-signals";

// Emoji fallbacks carry a canonical catalog category too — the same
// vocabulary the judge's catalog projection emits — so even an offline pile
// feeds the anonymous taste log in the taxonomy matching will bind to.
const GIVEAWAY_ITEMS: { emoji: string; category?: string }[] = [
  { emoji: "🖼️", category: "home_goods" }, { emoji: "🎹" },
  { emoji: "🐈" }, { emoji: "🐕" },
  { emoji: "🐇" }, { emoji: "🛋️", category: "furniture.seating" },
  { emoji: "🪑", category: "furniture.seating" }, { emoji: "📚", category: "home_goods" },
  { emoji: "🪴", category: "outdoor" }, { emoji: "👕", category: "home_goods" },
  { emoji: "🧸", category: "baby_kids" }, { emoji: "🚲", category: "outdoor" },
  { emoji: "📺", category: "electronics" }, { emoji: "🖥️", category: "electronics" },
  { emoji: "👟", category: "home_goods" }, { emoji: "🧺", category: "home_goods" },
  { emoji: "📦", category: "materials" }, { emoji: "🎸" },
  { emoji: "🛴", category: "outdoor" }, { emoji: "🛏️", category: "furniture.sleeping" },
  { emoji: "🪞", category: "home_goods" }, { emoji: "💡", category: "home_goods" },
  { emoji: "🎒", category: "outdoor" }, { emoji: "🧳", category: "outdoor" },
  { emoji: "👗", category: "home_goods" }, { emoji: "🧥", category: "home_goods" },
  { emoji: "🎲", category: "baby_kids" }, { emoji: "🧩", category: "baby_kids" },
  { emoji: "🏀", category: "outdoor" }, { emoji: "⛺", category: "outdoor" },
  { emoji: "🛼", category: "outdoor" }, { emoji: "🥾", category: "outdoor" },
  { emoji: "🐹" }, { emoji: "🦜" }
];

const GEM_EMOJI = "💎";
const GEM_CHANCE = 0.12;

type PileContent =
  | { kind: "emoji"; emoji: string; category?: string }
  | { kind: "photo"; uri: string; listingId?: string; category?: string }
  | { kind: "gem" };

function pickEmoji(): PileContent {
  const item = GIVEAWAY_ITEMS[Math.floor(Math.random() * GIVEAWAY_ITEMS.length)]!;
  return { kind: "emoji", emoji: item.emoji, ...(item.category ? { category: item.category } : {}) };
}

/** Shared shuffled deck: slots draw without repeating a photo until the whole
 * sample has been dealt, then it reshuffles. */
function makePileDeck() {
  let items: PilePhotoSample[] = [];
  let order: number[] = [];
  return function draw(): PileContent {
    if (Math.random() < GEM_CHANCE) return { kind: "gem" };
    const current = getPilePhotoItems();
    if (current !== items) {
      items = current;
      order = [];
    }
    if (items.length === 0) return pickEmoji();
    if (order.length === 0) {
      order = items.map((_, index) => index);
      for (let i = order.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const swap = order[i]!;
        order[i] = order[j]!;
        order[j] = swap;
      }
    }
    const photo = items[order.pop()!]!;
    const category = photo.canonicalCategory ?? photo.category;
    return {
      kind: "photo",
      uri: photo.url,
      ...(photo.listingId ? { listingId: photo.listingId } : {}),
      ...(category ? { category } : {})
    };
  };
}

type PileSlot = {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: "back" | "mid" | "front";
  rot: number;
  /** Always spawns holding a gem half-hidden behind the front row — the pile's
   * implicit "there's treasure under here" cue, no words needed. */
  buriedGem?: boolean;
};

// Marketing-machine shape grammar: landscape / portrait / square variants —
// a jumbled feed of real listings, not a shelf. Portraits weighted forward
// because most listing photos are shot vertical.
const PILE_SLOTS: PileSlot[] = [
  { x: 0.14, y: 0.16, w: 30, h: 40, depth: "back", rot: -6 },
  { x: 0.33, y: 0.1, w: 34, h: 26, depth: "back", rot: 8 },
  { x: 0.5, y: 0.14, w: 26, h: 26, depth: "back", rot: -4 },
  { x: 0.68, y: 0.09, w: 30, h: 40, depth: "back", rot: 7 },
  { x: 0.86, y: 0.15, w: 38, h: 28, depth: "back", rot: -8 },
  { x: 0.22, y: 0.32, w: 34, h: 44, depth: "back", rot: 5 },
  { x: 0.42, y: 0.3, w: 44, h: 34, depth: "back", rot: -7 },
  { x: 0.6, y: 0.33, w: 36, h: 36, depth: "back", rot: 4 },
  { x: 0.79, y: 0.31, w: 34, h: 44, depth: "back", rot: -5 },
  { x: 0.09, y: 0.5, w: 52, h: 68, depth: "mid", rot: -9 },
  { x: 0.28, y: 0.52, w: 64, h: 50, depth: "mid", rot: 6 },
  { x: 0.5, y: 0.48, w: 56, h: 56, depth: "mid", rot: -4 },
  { x: 0.7, y: 0.51, w: 56, h: 72, depth: "mid", rot: 8 },
  { x: 0.9, y: 0.49, w: 64, h: 50, depth: "mid", rot: -6 },
  { x: 0.17, y: 0.72, w: 74, h: 96, depth: "front", rot: 5 },
  { x: 0.44, y: 0.77, w: 102, h: 78, depth: "front", rot: -4 },
  { x: 0.72, y: 0.73, w: 80, h: 104, depth: "front", rot: 7 },
  { x: 0.93, y: 0.78, w: 70, h: 54, depth: "front", rot: -8 },
  { x: 0.6, y: 0.62, w: 44, h: 44, depth: "back", rot: -3, buriedGem: true }
];

// Slot 15 (big landscape, dead-center front) is the self-demo card: it tosses
// itself out on a timer until the user touches anything, teaching the gesture
// by example instead of a label.
const DEMO_SLOT_INDEX = 15;
const DEMO_MAX_TOSSES = 3;

const DEPTH_OPACITY = { back: 0.5, mid: 0.8, front: 1 } as const;
const DEPTH_Z = { back: 1, mid: 2, front: 3 } as const;
const tossEase = Easing.bezier(0.23, 1, 0.32, 1);

function PileItem({
  slotIndex,
  slot,
  fieldWidth,
  fieldHeight,
  draw,
  onSlotListingChange,
  getShownListingIds,
  initialItem,
  isDemo,
  onInteract,
  isInteracted
}: {
  slotIndex: number;
  slot: PileSlot;
  fieldWidth: number;
  fieldHeight: number;
  draw: () => PileContent;
  onSlotListingChange: (slotIndex: number, listingId?: string) => void;
  getShownListingIds: () => string[];
  initialItem?: PileContent;
  isDemo: boolean;
  onInteract: () => void;
  isInteracted: () => boolean;
}) {
  const colorTokens = useColorTokens();
  const reduced = useReducedMotion();
  const [item, setItem] = useState<PileContent>(() => initialItem ?? draw());
  const [showKeeper, setShowKeeper] = useState(false);
  const itemRef = useRef(item);
  itemRef.current = item;
  const busy = useSharedValue(false);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotate = useSharedValue(slot.rot);
  const scale = useSharedValue(1);
  const opacity = useSharedValue<number>(DEPTH_OPACITY[slot.depth]);

  const duration = reduced ? 160 : slot.depth === "front" ? 620 : 560;
  const respawnMs = duration + 80;

  const respawn = useCallback(() => {
    setItem(draw());
    translateX.set(0);
    rotate.set(slot.rot);
    translateY.set(slot.h * 0.5);
    scale.set(0.6);
    opacity.set(0);
    translateY.set(withTiming(0, { duration: 340, easing: tossEase }));
    scale.set(withTiming(1, { duration: 340, easing: tossEase }));
    opacity.set(withTiming(DEPTH_OPACITY[slot.depth], { duration: 220 }));
    busy.set(false);
  }, [busy, draw, opacity, rotate, scale, slot.depth, slot.h, slot.rot, translateX, translateY]);

  // The toss arc — shared by tap, self-demo, and the fling's fallback.
  const arcToss = useCallback((direction: number) => {
    translateX.set(withTiming(direction * fieldWidth * 0.8, { duration, easing: Easing.linear }));
    translateY.set(withSequence(
      withTiming(-fieldHeight * 0.28, { duration: Math.round(duration * 0.4), easing: tossEase }),
      withTiming(fieldHeight * 0.12, { duration: duration - Math.round(duration * 0.4), easing: Easing.bezier(0.55, 0, 0.85, 0.36) })
    ));
    rotate.set(withTiming(direction * 420 + slot.rot, { duration, easing: Easing.linear }));
    opacity.set(withSequence(
      withTiming(DEPTH_OPACITY[slot.depth], { duration: Math.round(duration * 0.5) }),
      withTiming(0, { duration: duration - Math.round(duration * 0.5) })
    ));
    setTimeout(respawn, respawnMs);
  }, [duration, fieldHeight, fieldWidth, opacity, respawn, respawnMs, rotate, slot.depth, slot.rot, translateX, translateY]);

  // JS-side landing for a drag fling: record the signal, respawn on schedule.
  const finishFling = useCallback(() => {
    const current = itemRef.current;
    if (current.kind === "gem") {
      recordPileGem();
    } else {
      recordPileTap(current.category, current.kind === "photo"
        ? { ...(current.listingId ? { listingId: current.listingId } : {}), shownListingIds: getShownListingIds() }
        : undefined);
    }
    setTimeout(respawn, respawnMs);
  }, [getShownListingIds, respawn, respawnMs]);

  const handlePress = useCallback(() => {
    if (busy.get()) return;
    busy.set(true);
    onInteract();
    if (item.kind === "gem") {
      recordPileGem();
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
    recordPileTap(item.category, item.kind === "photo"
      ? { ...(item.listingId ? { listingId: item.listingId } : {}), shownListingIds: getShownListingIds() }
      : undefined);
    const direction = slot.x < 0.45 ? -1 : slot.x > 0.55 ? 1 : Math.random() < 0.5 ? -1 : 1;
    arcToss(direction);
  }, [arcToss, busy, getShownListingIds, item, onInteract, scale, slot.depth, slot.x]);

  useEffect(() => {
    onSlotListingChange(slotIndex, item.kind === "photo" ? item.listingId : undefined);
    return () => onSlotListingChange(slotIndex, undefined);
  }, [item, onSlotListingChange, slotIndex]);

  // When photo items arrive after mount, emoji placeholders upgrade to real
  // listing photos — staggered so the pile fills in rather than snapping.
  const photoItems = useSyncExternalStore(subscribePilePhotos, getPilePhotoItems);
  useEffect(() => {
    if (item.kind !== "emoji" || photoItems.length === 0) return;
    const timeout = setTimeout(() => {
      setItem((current) => (current.kind === "emoji" ? draw() : current));
    }, Math.random() * 700);
    return () => clearTimeout(timeout);
  }, [draw, item.kind, photoItems.length]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (busy.get() || reduced) return;
      rotate.set(withSequence(
        withTiming(slot.rot - 5, { duration: 90, easing: Easing.inOut(Easing.sin) }),
        withTiming(slot.rot + 5, { duration: 140, easing: Easing.inOut(Easing.sin) }),
        withTiming(slot.rot, { duration: 110, easing: Easing.inOut(Easing.sin) })
      ));
    }, 3400 + Math.random() * 2200);
    return () => clearInterval(interval);
  }, [busy, reduced, rotate, slot.rot]);

  // Self-demo: this card tosses itself out on a timer (up to DEMO_MAX_TOSSES)
  // until the user interacts with anything — teaching by example, no words.
  useEffect(() => {
    if (!isDemo || reduced) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let tosses = 0;
    const tick = () => {
      if (cancelled || isInteracted() || tosses >= DEMO_MAX_TOSSES) return;
      if (!busy.get()) {
        busy.set(true);
        tosses += 1;
        arcToss(slot.x < 0.5 ? -1 : 1);
      }
      timer = setTimeout(tick, 3400 + Math.random() * 800);
    };
    timer = setTimeout(tick, 1500 + Math.random() * 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [arcToss, busy, isDemo, isInteracted, reduced, slot.x]);

  // Drag-to-throw: grab a card, fling it — the physical affordance IS the
  // instruction. Below threshold it springs home.
  const pan = useMemo(() => Gesture.Pan()
    .minDistance(6)
    .onStart(() => {
      "worklet";
      busy.set(true);
      runOnJS(onInteract)();
    })
    .onUpdate((event) => {
      "worklet";
      translateX.set(event.translationX);
      translateY.set(event.translationY);
      rotate.set(slot.rot + event.translationX * 0.12);
    })
    .onEnd((event) => {
      "worklet";
      const flung = Math.hypot(event.velocityX, event.velocityY) > 400 || Math.hypot(event.translationX, event.translationY) > 90;
      if (flung) {
        const dir = event.velocityX === 0 ? (event.translationX < 0 ? -1 : 1) : Math.sign(event.velocityX);
        rotate.set(withTiming(dir * 420 + slot.rot, { duration }));
        opacity.set(withTiming(0, { duration: duration * 0.9 }));
        translateX.set(withDecay({ velocity: event.velocityX, clamp: [-fieldWidth * 1.6, fieldWidth * 1.6] }));
        translateY.set(withDecay({ velocity: event.velocityY, clamp: [-fieldHeight * 1.3, fieldHeight * 1.3] }));
        runOnJS(finishFling)();
      } else {
        busy.set(false);
        translateX.set(withSpring(0, { damping: 16, stiffness: 220 }));
        translateY.set(withSpring(0, { damping: 16, stiffness: 220 }));
        rotate.set(withSpring(slot.rot, { damping: 16, stiffness: 220 }));
      }
    }), [busy, duration, fieldHeight, fieldWidth, finishFling, onInteract, opacity, rotate, slot.rot, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  const left = fieldWidth * slot.x - slot.w / 2;
  const top = fieldHeight * slot.y - slot.h / 2;

  return (
    <Animated.View
      style={[
        { position: "absolute", left, top, width: slot.w, height: slot.h, zIndex: DEPTH_Z[slot.depth] },
        animatedStyle
      ]}
    >
      <GestureDetector gesture={pan}>
        <Pressable
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={item.kind === "photo" ? "dig out item photo" : item.kind === "gem" ? "dig out gem" : `dig out ${item.emoji}`}
          style={styles.flex}
        >
          <View
            style={[styles.pileCard, { backgroundColor: colorTokens.surfaceRaised }]}
          >
            {item.kind === "photo" ? (
              <PilePhoto uri={item.uri} />
            ) : (
              <Text style={{ fontSize: Math.min(slot.w, slot.h) * 0.5, lineHeight: Math.min(slot.w, slot.h) * 0.62 }}>{item.kind === "gem" ? GEM_EMOJI : item.emoji}</Text>
            )}
          </View>
          {showKeeper ? (
            <View
              style={[styles.keeperBadge, {
                top: -slot.h * 0.34,
                backgroundColor: colorTokens.surfaceRaised,
                borderColor: colorTokens.scanCyan
              }]}
            >
              <Text style={[styles.keeperText, { color: colorTokens.scanCyan }]}>
                keeper
              </Text>
            </View>
          ) : null}
        </Pressable>
      </GestureDetector>
    </Animated.View>
  );
}

export function AuthItemPile() {
  const [area, setArea] = useState<{ width: number; height: number }>();
  const [draw] = useState<() => PileContent>(() => makePileDeck());
  const visibleListingsRef = useRef<Map<number, string>>(new Map());
  const onSlotListingChange = useCallback((slotIndex: number, listingId?: string) => {
    if (listingId) visibleListingsRef.current.set(slotIndex, listingId);
    else visibleListingsRef.current.delete(slotIndex);
  }, []);
  const getShownListingIds = useCallback(() => [...visibleListingsRef.current.values()], []);
  // First real touch (tap or drag) ends the self-demo permanently.
  const interactedRef = useRef(false);
  const onInteract = useCallback(() => {
    interactedRef.current = true;
  }, []);
  const isInteracted = useCallback(() => interactedRef.current, []);
  const ready = area !== undefined && area.height > 0;

  return (
    <View
      accessibilityElementsHidden={false}
      style={styles.pileField}
      onLayout={(event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setArea((previous) => (previous?.width === width && previous.height === height ? previous : { width, height }));
      }}
    >
      {ready
        ? PILE_SLOTS.map((slot, index) => (
          <PileItem
            key={index}
            slotIndex={index}
            slot={slot}
            fieldWidth={area.width}
            fieldHeight={area.height}
            draw={draw}
            onSlotListingChange={onSlotListingChange}
            getShownListingIds={getShownListingIds}
            {...(slot.buriedGem ? { initialItem: { kind: "gem" as const } } : {})}
            isDemo={index === DEMO_SLOT_INDEX}
            onInteract={onInteract}
            isInteracted={isInteracted}
          />
        ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pileField: { flex: 1, overflow: "hidden" },
  pileCard: {
    flex: 1,
    borderRadius: radiusTokens.sharp,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: shadowInkToken,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 4
  },
  keeperBadge: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radiusTokens.chip,
    borderWidth: 1
  },
  keeperText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  }
});
