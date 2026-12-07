import { useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { markOnboarded, resetOnboardingState, stashPendingWant } from "@/lib/onboarding";

type Pose = "searchNear" | "searchSide" | "searchFar" | "hidden" | "triumphant" | "proof" | "cover" | "full";
type Step =
  | { kind: "line"; text: string; pose: Pose; burst?: number; revealPose?: Pose }
  | { kind: "ask"; id: "what" | "where" | "name"; prompt: string; placeholder: string; pose: Pose }
  | { kind: "finale"; text: string; pose: Pose };

const STEPS: Step[] = [
  { kind: "line", pose: "searchNear", text: "down here", burst: 1 },
  { kind: "line", pose: "searchSide", text: "junk.", burst: 2 },
  { kind: "line", pose: "searchFar", text: "looks fake.", burst: 3 },
  { kind: "line", pose: "hidden", text: "AH-HA!", revealPose: "triumphant" },
  { kind: "line", pose: "proof", text: "you wouldn't believe what some people give away for free." },
  { kind: "line", pose: "cover", text: "hi. i'm hoardr. i find free stuff humans no longer want and give it to humans who do." },
  { kind: "ask", id: "what", pose: "full", prompt: "what brings you here?", placeholder: "moving, a crib, camping gear…" },
  { kind: "ask", id: "where", pose: "full", prompt: "where do you live?", placeholder: "san francisco, oakland, near the lake…" },
  { kind: "ask", id: "name", pose: "full", prompt: "and what should we call you?", placeholder: "your name" },
  { kind: "finale", pose: "full", text: "perfect, {{name}}. when i find something for your {{what}}, i need somewhere to send the proof. no account, no loot — those are the rules of the curb." }
];

const raccoonWidth = 220;
const raccoonHeight = raccoonWidth * (888 / 520);
const pawWidth = 176;
const pawHeight = pawWidth * (421 / 320);
const upsideDownWidth = 320;
const upsideDownHeight = upsideDownWidth * (888 / 520);
const upsideDownVisibleHeight = 390;
const bottomFaceAspectRatio = 258 / 520;
const sideFeetWidth = 280;
const sideFeetHeight = sideFeetWidth * (888 / 520);

type PoseFrame = { y: number; scale: number; rotate: number };
type PawPoseFrame = PoseFrame & { xRatio: number };

const HIDDEN_RACCOON_FRAME: PoseFrame = { y: 420, scale: 0.62, rotate: -10 };
const RACCOON_POSES: Record<Pose, PoseFrame> = {
  searchNear: HIDDEN_RACCOON_FRAME,
  searchSide: HIDDEN_RACCOON_FRAME,
  searchFar: HIDDEN_RACCOON_FRAME,
  hidden: HIDDEN_RACCOON_FRAME,
  triumphant: HIDDEN_RACCOON_FRAME,
  proof: HIDDEN_RACCOON_FRAME,
  cover: { y: 0, scale: 1, rotate: 0 },
  full: { y: 52, scale: 0.86, rotate: 0 }
};

const PAW_POSES: Record<Pose, PawPoseFrame> = {
  searchNear: { y: 68, scale: 0.95, rotate: -14, xRatio: -0.02 },
  searchSide: { y: -230, scale: 0.36, rotate: -45, xRatio: 1.2 },
  searchFar: { y: -160, scale: 0.22, rotate: 85, xRatio: 1.2 },
  hidden: { y: 270, scale: 0.62, rotate: -14, xRatio: 0 },
  triumphant: { y: 10, scale: 1.08, rotate: -7, xRatio: 0 },
  proof: { y: 270, scale: 0.72, rotate: 5, xRatio: 0 },
  cover: { y: 270, scale: 0.72, rotate: 5, xRatio: 0 },
  full: { y: 270, scale: 0.72, rotate: 5, xRatio: 0 }
};

const raccoonImage = require("../../../assets/images/raccoon-pawsup-520.webp");
const pawImage = require("../../../assets/images/raccoon-paw-raised-320.webp");
const upsideDownFaceImage = require("../../../assets/images/raccoon-upside-down-face-520.webp");

type FlyingCardSpec = {
  width: number;
  height: number;
  startX: number;
  startOffset: number;
  endX: number;
  endY: number;
  rotate: number;
  delay: number;
  endScale: number;
  depth: "near" | "far";
  tiltX: number;
  tiltY: number;
  skewX: number;
  skewY: number;
  tone: "light" | "mid" | "dark";
  emoji?: string;
};

const FIRST_CARD_BURST: FlyingCardSpec[] = [
  { width: 46, height: 60, startX: -18, startOffset: 42, endX: -122, endY: -255, rotate: -74, delay: 0, endScale: 1.32, depth: "near", tiltX: 24, tiltY: -28, skewX: -8, skewY: 4, tone: "light" },
  { width: 54, height: 42, startX: 16, startOffset: 52, endX: 112, endY: -218, rotate: 66, delay: 30, endScale: 0.48, depth: "far", tiltX: -18, tiltY: 22, skewX: 7, skewY: -5, tone: "mid" },
  { width: 40, height: 54, startX: 2, startOffset: 30, endX: -48, endY: -314, rotate: -102, delay: 58, endScale: 1.18, depth: "near", tiltX: -28, tiltY: -20, skewX: 10, skewY: 3, tone: "dark" },
  { width: 56, height: 44, startX: 26, startOffset: 46, endX: 64, endY: -282, rotate: 92, delay: 84, endScale: 0.56, depth: "far", tiltX: 16, tiltY: 30, skewX: -6, skewY: -7, tone: "light" },
  { width: 54, height: 60, startX: -10, startOffset: 34, endX: -164, endY: -274, rotate: -126, delay: 8, endScale: 1.36, depth: "near", tiltX: 22, tiltY: -26, skewX: -8, skewY: 5, tone: "mid", emoji: "🗑️" },
  { width: 48, height: 52, startX: 20, startOffset: 44, endX: 138, endY: -306, rotate: 184, delay: 42, endScale: 1.18, depth: "near", tiltX: -24, tiltY: 24, skewX: 7, skewY: -5, tone: "light", emoji: "🍌" },
  { width: 44, height: 50, startX: 4, startOffset: 26, endX: -72, endY: -344, rotate: -216, delay: 72, endScale: 1.28, depth: "near", tiltX: -30, tiltY: -18, skewX: 10, skewY: 4, tone: "dark", emoji: "🧦" },
  { width: 46, height: 54, startX: 30, startOffset: 48, endX: 66, endY: -238, rotate: 268, delay: 96, endScale: 0.92, depth: "far", tiltX: 18, tiltY: 28, skewX: -6, skewY: -6, tone: "mid", emoji: "🥫" }
];

const SECOND_CARD_BURST: FlyingCardSpec[] = [
  { width: 48, height: 62, startX: -20, startOffset: 38, endX: -154, endY: -296, rotate: -108, delay: 0, endScale: 0.52, depth: "far", tiltX: -20, tiltY: 26, skewX: 8, skewY: -4, tone: "mid" },
  { width: 58, height: 44, startX: 18, startOffset: 54, endX: 148, endY: -258, rotate: 88, delay: 18, endScale: 1.42, depth: "near", tiltX: 28, tiltY: -30, skewX: -10, skewY: 6, tone: "light" },
  { width: 42, height: 56, startX: 0, startOffset: 28, endX: -82, endY: -352, rotate: -132, delay: 38, endScale: 1.24, depth: "near", tiltX: -30, tiltY: -24, skewX: 12, skewY: -3, tone: "light" },
  { width: 54, height: 46, startX: 28, startOffset: 44, endX: 86, endY: -334, rotate: 116, delay: 58, endScale: 0.44, depth: "far", tiltX: 18, tiltY: 34, skewX: -7, skewY: 8, tone: "dark" },
  { width: 38, height: 50, startX: -8, startOffset: 50, endX: 22, endY: -390, rotate: 148, delay: 76, endScale: 1.54, depth: "near", tiltX: 34, tiltY: 18, skewX: -12, skewY: -6, tone: "mid" },
  { width: 52, height: 42, startX: 12, startOffset: 34, endX: -126, endY: -226, rotate: -76, delay: 92, endScale: 0.38, depth: "far", tiltX: -16, tiltY: -30, skewX: 6, skewY: 5, tone: "dark" },
  { width: 44, height: 58, startX: -24, startOffset: 48, endX: 108, endY: -284, rotate: 128, delay: 104, endScale: 1.34, depth: "near", tiltX: -26, tiltY: 24, skewX: 9, skewY: -8, tone: "light" },
  { width: 60, height: 42, startX: 20, startOffset: 36, endX: -96, endY: -244, rotate: -118, delay: 116, endScale: 0.5, depth: "far", tiltX: 22, tiltY: -18, skewX: -8, skewY: 4, tone: "mid" }
];

const THIRD_CARD_BURST: FlyingCardSpec[] = [
  { width: 50, height: 64, startX: -22, startOffset: 34, endX: -180, endY: -330, rotate: -138, delay: 0, endScale: 0.48, depth: "far", tiltX: -22, tiltY: 30, skewX: 9, skewY: -5, tone: "mid" },
  { width: 60, height: 46, startX: 18, startOffset: 50, endX: 164, endY: -290, rotate: 104, delay: 12, endScale: 1.48, depth: "near", tiltX: 30, tiltY: -32, skewX: -11, skewY: 6, tone: "light" },
  { width: 42, height: 58, startX: 0, startOffset: 24, endX: -92, endY: -390, rotate: -152, delay: 28, endScale: 1.3, depth: "near", tiltX: -32, tiltY: -24, skewX: 13, skewY: -3, tone: "light" },
  { width: 56, height: 46, startX: 30, startOffset: 42, endX: 96, endY: -370, rotate: 136, delay: 44, endScale: 0.42, depth: "far", tiltX: 18, tiltY: 36, skewX: -7, skewY: 8, tone: "dark" },
  { width: 38, height: 52, startX: -10, startOffset: 52, endX: 34, endY: -430, rotate: 168, delay: 56, endScale: 1.62, depth: "near", tiltX: 36, tiltY: 18, skewX: -13, skewY: -6, tone: "mid" },
  { width: 52, height: 42, startX: 14, startOffset: 32, endX: -142, endY: -250, rotate: -92, delay: 70, endScale: 0.36, depth: "far", tiltX: -17, tiltY: -32, skewX: 7, skewY: 5, tone: "dark" },
  { width: 44, height: 58, startX: -26, startOffset: 48, endX: 118, endY: -315, rotate: 142, delay: 82, endScale: 1.38, depth: "near", tiltX: -27, tiltY: 25, skewX: 10, skewY: -8, tone: "light" },
  { width: 62, height: 42, startX: 22, startOffset: 36, endX: -110, endY: -270, rotate: -128, delay: 94, endScale: 0.48, depth: "far", tiltX: 24, tiltY: -18, skewX: -8, skewY: 4, tone: "mid" },
  { width: 72, height: 52, startX: -4, startOffset: 20, endX: 44, endY: -190, rotate: 210, delay: 116, endScale: 2.15, depth: "near", tiltX: 42, tiltY: -36, skewX: -14, skewY: 8, tone: "light" },
  { width: 48, height: 64, startX: 8, startOffset: 28, endX: -32, endY: -410, rotate: -176, delay: 132, endScale: 1.5, depth: "near", tiltX: -36, tiltY: 28, skewX: 12, skewY: -7, tone: "light" },
  { width: 60, height: 66, startX: -18, startOffset: 18, endX: -206, endY: -342, rotate: -182, delay: 4, endScale: 1.52, depth: "near", tiltX: 28, tiltY: -30, skewX: -12, skewY: 6, tone: "mid", emoji: "🗑️" },
  { width: 52, height: 58, startX: 12, startOffset: 30, endX: 148, endY: -310, rotate: 226, delay: 26, endScale: 1.3, depth: "near", tiltX: -30, tiltY: 24, skewX: 12, skewY: -5, tone: "light", emoji: "🍌" },
  { width: 50, height: 56, startX: -4, startOffset: 24, endX: -112, endY: -392, rotate: -276, delay: 48, endScale: 1.24, depth: "near", tiltX: -34, tiltY: -22, skewX: 14, skewY: 4, tone: "dark", emoji: "🧻" },
  { width: 54, height: 58, startX: 22, startOffset: 36, endX: 82, endY: -372, rotate: 286, delay: 72, endScale: 1.1, depth: "far", tiltX: 22, tiltY: 32, skewX: -9, skewY: -6, tone: "mid", emoji: "📦" },
  { width: 46, height: 52, startX: 6, startOffset: 40, endX: -154, endY: -282, rotate: 318, delay: 98, endScale: 1.44, depth: "near", tiltX: 36, tiltY: -24, skewX: -14, skewY: -6, tone: "light", emoji: "🥤" },
  { width: 44, height: 50, startX: -14, startOffset: 44, endX: 58, endY: -432, rotate: -344, delay: 122, endScale: 1.36, depth: "near", tiltX: -38, tiltY: 26, skewX: 14, skewY: -7, tone: "mid", emoji: "🧸" }
];

type CardBurstOrigin = {
  xRatio: number;
  yRatio: number;
  horizontalDirection?: -1 | 1;
  vertical: "up" | "down";
};

const CARD_BURST_ORIGINS: Record<number, CardBurstOrigin> = {
  1: { xRatio: 0.5, yRatio: 0.96, vertical: "up" },
  2: { xRatio: 0.9, yRatio: 0.6, horizontalDirection: -1, vertical: "up" },
  3: { xRatio: 0.6, yRatio: 0.12, vertical: "down" }
};

const TYPING_DELAY_BY_POSE: Partial<Record<Pose, number>> = {
  searchSide: 620,
  searchFar: 620,
  proof: 650,
  cover: 720,
  full: 560
};

const tossEase = Easing.bezier(0.23, 1, 0.32, 1);

function TypewriterLine({ text, delay = 0, onDone }: { text: string; delay?: number; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const [started, setStarted] = useState(false);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let current = 0;
    let interval: ReturnType<typeof setInterval> | undefined;
    setShown(0);
    setStarted(false);
    doneRef.current = false;
    const timeout = setTimeout(() => {
      setStarted(true);
      interval = setInterval(() => {
        current += 2;
        if (current >= text.length) {
          setShown(text.length);
          if (interval !== undefined) clearInterval(interval);
          if (!doneRef.current) {
            doneRef.current = true;
            onDoneRef.current();
          }
          return;
        }
        setShown(current);
      }, 24);
    }, delay);
    return () => {
      clearTimeout(timeout);
      if (interval !== undefined) clearInterval(interval);
    };
  }, [text, delay]);

  return (
    <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 22, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4, textShadowColor: colorTokens.background, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 5 }}>
      {text.slice(0, shown)}
      {started && shown < text.length ? <Text style={{ color: colorTokens.scanCyan }}>▍</Text> : null}
    </Text>
  );
}

function FlyingCard({ spec, origin }: { spec: FlyingCardSpec; origin: CardBurstOrigin }) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotate = useSharedValue(spec.rotate * 0.14);
  const tiltX = useSharedValue(spec.tiltX * 0.18);
  const tiltY = useSharedValue(spec.tiltY * 0.18);
  const scale = useSharedValue(spec.depth === "far" ? 0.56 : 0.82);

  useEffect(() => {
    const depthMotion = spec.depth === "far" ? 0.68 : 1.12;
    const duration = reduced ? 300 : spec.emoji ? 680 : spec.depth === "far" ? 560 : 420;
    const specDirection = spec.endX === 0 ? (spec.startX < 0 ? -1 : 1) : Math.sign(spec.endX);
    const direction = origin.horizontalDirection ?? specDirection;
    const targetX = reduced
      ? direction * screenWidth * 0.12
      : spec.emoji
        ? direction * Math.abs(spec.endX) * depthMotion
        : direction * screenWidth * (0.68 + Math.min(0.28, Math.abs(spec.endX) / 500)) * depthMotion;
    const upwardY = spec.endY * 0.55 * depthMotion;
    const targetY = reduced
      ? (origin.vertical === "down" ? 36 : -36)
      : origin.vertical === "down" ? -upwardY : upwardY;
    const dropY = reduced
      ? (origin.vertical === "down" ? 72 : -12)
      : screenHeight * (origin.vertical === "down" ? (spec.depth === "far" ? 0.86 : 0.96) : (spec.depth === "far" ? 0.74 : 0.86));
    const riseDuration = Math.round(duration * 0.38);
    const targetRotate = reduced ? spec.rotate * 0.08 : spec.rotate * (spec.depth === "far" ? 2.2 : 3.4);
    const targetScale = reduced ? Math.min(0.9, spec.endScale) : spec.endScale * (spec.depth === "far" ? 0.62 : 1.12);

    opacity.set(withDelay(spec.delay, withTiming(1, { duration: 1 })));
    translateX.set(withDelay(spec.delay, withTiming(targetX, { duration, easing: Easing.linear })));
    translateY.set(withDelay(spec.delay, withSequence(
      withTiming(targetY, { duration: riseDuration, easing: tossEase }),
      withTiming(dropY, { duration: duration - riseDuration, easing: Easing.bezier(0.55, 0, 0.85, 0.36) })
    )));
    rotate.set(withDelay(spec.delay, withTiming(targetRotate, { duration, easing: Easing.linear })));
    tiltX.set(withDelay(spec.delay, withTiming(reduced ? spec.tiltX * 0.1 : spec.tiltX, { duration, easing: Easing.linear })));
    tiltY.set(withDelay(spec.delay, withTiming(reduced ? spec.tiltY * 0.1 : spec.tiltY, { duration, easing: Easing.linear })));
    scale.set(withDelay(spec.delay, withTiming(targetScale, { duration, easing: tossEase })));
  }, [opacity, origin, reduced, rotate, scale, screenWidth, spec, tiltX, tiltY, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get() * (spec.depth === "near" ? 1 : 0.38),
    transform: [
      { perspective: 520 },
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotateX: `${tiltX.get()}deg` },
      { rotateY: `${tiltY.get()}deg` },
      { rotate: `${rotate.get()}deg` },
      { skewX: `${reduced ? spec.skewX * 0.25 : spec.skewX}deg` },
      { skewY: `${reduced ? spec.skewY * 0.25 : spec.skewY}deg` },
      { scale: scale.get() }
    ]
  }));
  const emojiStyle = useAnimatedStyle(() => ({
    opacity: opacity.get() * (spec.depth === "near" ? 1 : 0.55),
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  const startLeft = screenWidth * origin.xRatio + spec.startX - spec.width / 2;
  const startTop = screenHeight * origin.yRatio + spec.startOffset - 44 - spec.height / 2;

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: startLeft,
          top: startTop,
          width: spec.width,
          height: spec.height,
          zIndex: spec.depth === "near" ? 30 : 8,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: spec.emoji ? "transparent" : spec.tone === "light" ? colorTokens.ink : spec.tone === "mid" ? colorTokens.raccoonGray : colorTokens.surfaceInputEnd
        },
        spec.emoji ? emojiStyle : animatedStyle
      ]}
    >
      {spec.emoji ? <Text style={{ fontSize: spec.width, lineHeight: spec.height, textAlign: "center" }}>{spec.emoji}</Text> : null}
    </Animated.View>
  );
}

function FlyingCards({ burst, depth }: { burst: number; depth: FlyingCardSpec["depth"] }) {
  const specs = (burst === 1 ? FIRST_CARD_BURST : burst === 2 ? SECOND_CARD_BURST : THIRD_CARD_BURST).filter((spec) => spec.depth === depth);
  const origin = CARD_BURST_ORIGINS[burst] ?? CARD_BURST_ORIGINS[3];
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}>
      {specs.map((spec, index) => <FlyingCard key={`${burst}-${depth}-${index}`} spec={spec} origin={origin} />)}
    </View>
  );
}

function HeldDiamond({ pose }: { pose: Pose }) {
  const visible = pose === "triumphant";
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.18);
  const translateX = useSharedValue(8);
  const translateY = useSharedValue(10);
  const rotate = useSharedValue(26);

  useEffect(() => {
    if (visible) {
      const delay = reduced ? 0 : 230;
      opacity.set(withDelay(delay, withTiming(1, { duration: 70, easing: tossEase })));
      scale.set(withDelay(delay, withSequence(
        withTiming(reduced ? 1 : 1.22, { duration: reduced ? 80 : 150, easing: tossEase }),
        withSpring(1, { duration: reduced ? 80 : 240, dampingRatio: 0.58 })
      )));
      translateX.set(withDelay(delay, withTiming(0, { duration: 130, easing: tossEase })));
      translateY.set(withDelay(delay, withTiming(0, { duration: 130, easing: tossEase })));
      rotate.set(withDelay(delay, withTiming(-12, { duration: 150, easing: tossEase })));
      return;
    }

    opacity.set(withTiming(0, { duration: 70, easing: tossEase }));
    scale.set(withTiming(0.18, { duration: 120, easing: tossEase }));
    translateX.set(withTiming(8, { duration: 120, easing: tossEase }));
    translateY.set(withTiming(10, { duration: 120, easing: tossEase }));
    rotate.set(withTiming(26, { duration: 120, easing: tossEase }));
  }, [visible, reduced, opacity, scale, translateX, translateY, rotate]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: "absolute", left: 30, top: 24, width: 64, height: 64, alignItems: "center", justifyContent: "center", zIndex: 4 }, animatedStyle]}
    >
      <Text style={{ fontSize: 44, lineHeight: 48 }}>💎</Text>
    </Animated.View>
  );
}

function FullRaccoon({ pose }: { pose: Pose }) {
  const { height: screenHeight } = useWindowDimensions();
  const frame = RACCOON_POSES[pose];
  const coverScale = (screenHeight * 1.08 * 0.7) / raccoonHeight;
  const targetScale = pose === "cover" ? coverScale : frame.scale;
  const bottomCrop = 30;
  const coverLowerOffset = screenHeight * 0.16;
  const target = {
    ...frame,
    scale: targetScale,
    y: pose === "cover" ? bottomCrop + coverLowerOffset - (raccoonHeight * (targetScale - 1)) / 2 : frame.y
  };
  const reduced = useReducedMotion();
  const translateY = useSharedValue(target.y);
  const scale = useSharedValue(target.scale);
  const rotate = useSharedValue(target.rotate);

  useEffect(() => {
    const easing = Easing.bezier(0.23, 1, 0.32, 1);
    const duration = reduced ? 90 : pose === "cover" ? 420 : pose === "full" ? 320 : 180;
    translateY.set(withTiming(target.y, { duration, easing }));
    scale.set(withTiming(target.scale, { duration, easing }));
    rotate.set(withTiming(target.rotate, { duration, easing }));
  }, [pose, target, reduced, translateY, scale, rotate]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  return (
    <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center" }}>
      <Animated.View style={animatedStyle}>
        <Image source={raccoonImage} style={{ width: raccoonWidth, height: raccoonHeight }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}

function RevealPaw({ pose }: { pose: Pose }) {
  const { width: screenWidth } = useWindowDimensions();
  const target = PAW_POSES[pose];
  const targetX = target.xRatio * screenWidth;
  const reduced = useReducedMotion();
  const translateX = useSharedValue(targetX);
  const translateY = useSharedValue(target.y);
  const scale = useSharedValue(target.scale);
  const rotate = useSharedValue(target.rotate);

  useEffect(() => {
    const easing = Easing.bezier(0.23, 1, 0.32, 1);

    if (pose === "triumphant") {
      const delay = reduced ? 0 : 170;
      translateX.set(withDelay(delay, withTiming(targetX, { duration: reduced ? 100 : 190, easing })));
      translateY.set(withDelay(delay, withSequence(
        withTiming(reduced ? target.y : target.y - 24, { duration: reduced ? 100 : 190, easing }),
        withSpring(target.y, { duration: reduced ? 100 : 260, dampingRatio: 0.58 })
      )));
      scale.set(withDelay(delay, withSequence(
        withTiming(reduced ? target.scale : target.scale * 1.16, { duration: reduced ? 100 : 190, easing }),
        withSpring(target.scale, { duration: reduced ? 100 : 280, dampingRatio: 0.62 })
      )));
      rotate.set(withDelay(delay, withSequence(
        withTiming(reduced ? target.rotate : target.rotate + 8, { duration: reduced ? 100 : 190, easing }),
        withSpring(target.rotate, { duration: reduced ? 100 : 260, dampingRatio: 0.62 })
      )));
      return;
    }

    const duration = reduced ? 90 : pose === "cover" || pose === "full" ? 150 : 220;
    translateX.set(withTiming(targetX, { duration, easing }));
    translateY.set(withTiming(target.y, { duration, easing }));
    scale.set(withTiming(target.scale, { duration, easing }));
    rotate.set(withTiming(target.rotate, { duration, easing }));
  }, [pose, target, targetX, reduced, translateX, translateY, scale, rotate]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));

  return (
    <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center" }}>
      <Animated.View style={animatedStyle}>
        <Image source={pawImage} style={{ width: pawWidth, height: pawHeight }} resizeMode="contain" accessibilityIgnoresInvertColors />
        <HeldDiamond pose={pose} />
      </Animated.View>
    </View>
  );
}

function SearchSideFeet({ pose }: { pose: Pose }) {
  const visible = pose === "searchSide";
  const { height: screenHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  const translateX = useSharedValue(250);
  const translateY = useSharedValue(24);

  useEffect(() => {
    const duration = reduced ? 90 : visible ? 260 : 150;
    const easing = Easing.bezier(0.23, 1, 0.32, 1);
    translateX.set(visible
      ? withSpring(0, { duration: reduced ? 100 : 320, dampingRatio: 0.68 })
      : withTiming(250, { duration, easing }));
    translateY.set(withTiming(visible ? 0 : 24, { duration, easing }));
  }, [visible, reduced, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: "90deg" }
    ]
  }));

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: screenHeight * 0.6 - 336, right: -240, width: sideFeetWidth, height: sideFeetHeight }}
    >
      <Animated.View style={animatedStyle}>
        <Image source={raccoonImage} style={{ width: sideFeetWidth, height: sideFeetHeight }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}

function SearchFeet({ pose }: { pose: Pose }) {
  const visible = pose === "searchFar";
  const { width: screenWidth } = useWindowDimensions();
  const targetX = screenWidth * 0.1;
  const reduced = useReducedMotion();
  const translateX = useSharedValue(targetX);
  const translateY = useSharedValue(-upsideDownVisibleHeight);
  const rotate = useSharedValue(0);

  useEffect(() => {
    const duration = reduced ? 90 : visible ? 260 : 150;
    const easing = Easing.bezier(0.23, 1, 0.32, 1);
    translateX.set(withTiming(targetX, { duration, easing }));
    translateY.set(visible
      ? withSpring(0, { duration: reduced ? 100 : 320, dampingRatio: 0.68 })
      : withTiming(-upsideDownVisibleHeight, { duration, easing }));
    rotate.set(withTiming(0, { duration, easing }));
  }, [visible, targetX, reduced, translateX, translateY, rotate]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` }
    ]
  }));

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, right: 0, height: upsideDownVisibleHeight, overflow: "hidden" }}
    >
      <Animated.View style={[{ position: "absolute", top: upsideDownVisibleHeight - upsideDownHeight, left: "50%", marginLeft: -upsideDownWidth / 2 }, animatedStyle]}>
        <Image source={raccoonImage} style={{ width: upsideDownWidth, height: upsideDownHeight }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}

function BottomUpsideDownFace({ pose }: { pose: Pose }) {
  const visible = pose === "proof";
  const { width: screenWidth } = useWindowDimensions();
  const width = screenWidth * 2.16;
  const height = width * bottomFaceAspectRatio;
  const reduced = useReducedMotion();
  const translateY = useSharedValue(height);

  useEffect(() => {
    const duration = reduced ? 90 : visible ? 300 : 170;
    const easing = Easing.bezier(0.23, 1, 0.32, 1);
    translateY.set(visible
      ? withSpring(18, { duration: reduced ? 100 : 360, dampingRatio: 0.68 })
      : withTiming(height, { duration, easing }));
  }, [visible, height, reduced, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }, { rotate: "180deg" }]
  }));

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", bottom: -24, left: 0, right: 0, alignItems: "center" }}
    >
      <Animated.View style={animatedStyle}>
        <Image source={upsideDownFaceImage} style={{ width, height }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}

function Mascot({ pose }: { pose: Pose }) {
  return (
    <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} pointerEvents="none">
      <FullRaccoon pose={pose} />
      <RevealPaw pose={pose} />
      <SearchSideFeet pose={pose} />
      <SearchFeet pose={pose} />
      <BottomUpsideDownFace pose={pose} />
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [lineReady, setLineReady] = useState(false);
  const [tapPromptVisible, setTapPromptVisible] = useState(false);
  const [revealTriggered, setRevealTriggered] = useState(false);
  const [activeBurst, setActiveBurst] = useState<number>();
  const [answers, setAnswers] = useState<{ what?: string; where?: string; name?: string }>({});
  const [input, setInput] = useState("");
  const advanceTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const burstTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const step = STEPS[stepIndex];
  const interpolate = (text: string) =>
    text
      .replace("{{what}}", answers.what?.trim() || "treasure")
      .replace("{{where}}", answers.where?.trim() || "the neighborhood")
      .replace("{{name}}", answers.name?.trim() || "friend");

  useEffect(() => () => {
    if (advanceTimeoutRef.current !== undefined) clearTimeout(advanceTimeoutRef.current);
    if (burstTimeoutRef.current !== undefined) clearTimeout(burstTimeoutRef.current);
  }, []);

  useEffect(() => {
    if (!revealTriggered) return;
    const timeout = setTimeout(() => setLineReady(true), reducedMotion ? 140 : 700);
    return () => clearTimeout(timeout);
  }, [revealTriggered, stepIndex, reducedMotion]);

  useEffect(() => {
    setTapPromptVisible(false);
    if (!lineReady) return;
    const timeout = setTimeout(() => setTapPromptVisible(true), 2000);
    return () => clearTimeout(timeout);
  }, [lineReady, stepIndex]);

  const mascotPose: Pose = step?.kind === "line" && step.revealPose
    ? revealTriggered ? step.revealPose : step.pose
    : step?.pose ?? "hidden";
  const typingDelay = stepIndex === 0 ? 0 : Math.round((TYPING_DELAY_BY_POSE[step.pose] ?? 0) * (reducedMotion ? 0.45 : 1));

  const handleLineDone = () => {
    if (step?.kind === "line" && step.revealPose) {
      setRevealTriggered(true);
      return;
    }
    setLineReady(true);
  };

  const advance = () => {
    setLineReady(false);
    setRevealTriggered(false);
    setInput("");
    setStepIndex((current) => current + 1);
  };

  const handleLineAdvance = () => {
    if (activeBurst !== undefined) return;
    if (step.kind === "line" && step.burst) {
      setActiveBurst(step.burst);
      burstTimeoutRef.current = setTimeout(() => {
        burstTimeoutRef.current = undefined;
        setActiveBurst(undefined);
      }, reducedMotion ? 650 : 920);
      advanceTimeoutRef.current = setTimeout(() => {
        advanceTimeoutRef.current = undefined;
        advance();
      }, reducedMotion ? 420 : 620);
      return;
    }
    advance();
  };

  const submitAnswer = () => {
    if (!input.trim() || step?.kind !== "ask") return;
    setAnswers((current) => ({ ...current, [step.id]: input.trim() }));
    advance();
  };

  const finish = () => {
    markOnboarded();
    if (answers.what?.trim()) {
      stashPendingWant({ what: answers.what.trim(), where: answers.where?.trim() ?? "", ...(answers.name?.trim() ? { name: answers.name.trim() } : {}) });
    }
    router.replace({ pathname: "/sign-in", params: { mode: "sign-up" } });
  };

  const resetFlow = () => {
    if (advanceTimeoutRef.current !== undefined) {
      clearTimeout(advanceTimeoutRef.current);
      advanceTimeoutRef.current = undefined;
    }
    if (burstTimeoutRef.current !== undefined) {
      clearTimeout(burstTimeoutRef.current);
      burstTimeoutRef.current = undefined;
    }
    resetOnboardingState();
    setStepIndex(0);
    setLineReady(false);
    setTapPromptVisible(false);
    setRevealTriggered(false);
    setActiveBurst(undefined);
    setAnswers({});
    setInput("");
  };

  if (!step) return null;
  const canSubmit = Boolean(input.trim());
  const tapPrompt = "tap";
  const tapPromptBottom = mascotPose === "searchNear"
    ? insets.bottom + Math.max(132, screenHeight * 0.16)
    : insets.bottom + 12;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, overflow: "hidden", alignItems: "center", justifyContent: "flex-end" }}>
        {activeBurst !== undefined ? <FlyingCards key={`burst-${activeBurst}-far`} burst={activeBurst} depth="far" /> : null}
        <Mascot pose={mascotPose} />
      </View>
      {activeBurst !== undefined ? <FlyingCards key={`burst-${activeBurst}-near`} burst={activeBurst} depth="near" /> : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 12 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flex: 1, justifyContent: "center", paddingBottom: 24 }}>
            <View style={{ minHeight: 132, justifyContent: "flex-start", marginBottom: 18 }}>
              <TypewriterLine key={stepIndex} text={step.kind === "ask" ? step.prompt : interpolate(step.text)} delay={typingDelay} onDone={handleLineDone} />
            </View>
            <View style={{ minHeight: 58, justifyContent: "flex-start" }}>
              {step.kind === "finale" && lineReady ? (
                <Pressable
                  onPress={finish}
                  style={({ pressed }) => ({
                    backgroundColor: colorTokens.freeGreen,
                    borderRadius: radiusTokens.cardCompact,
                    paddingVertical: 15,
                    alignItems: "center",
                    opacity: pressed ? 0.85 : 1
                  })}
                >
                  <Text style={{ color: colorTokens.background, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800", fontSize: 16 }}>
                    set up my drop point
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {step.kind === "ask" && lineReady ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={step.placeholder}
                placeholderTextColor={colorTokens.inkMuted}
                autoFocus
                returnKeyType="send"
                onSubmitEditing={submitAnswer}
                style={{
                  flex: 1,
                  backgroundColor: colorTokens.surfaceRaised,
                  borderWidth: 1,
                  borderColor: colorTokens.borderSubtle,
                  borderRadius: radiusTokens.chip,
                  paddingHorizontal: 16,
                  paddingVertical: 13,
                  color: colorTokens.ink,
                  fontFamily: fontFamilyTokens.brandSans,
                  fontSize: 17
                }}
              />
              <Pressable
                onPress={submitAnswer}
                disabled={!canSubmit}
                accessibilityRole="button"
                accessibilityLabel="Send answer"
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  borderRadius: radiusTokens.chip,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: canSubmit ? colorTokens.freeGreen : colorTokens.surfaceRaised,
                  opacity: pressed ? 0.75 : 1
                })}
              >
                <Text style={{ color: canSubmit ? colorTokens.background : colorTokens.inkMuted, fontSize: 22, fontWeight: "900", marginTop: -2 }}>↑</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      {step.kind === "line" && lineReady ? (
        <Pressable
          onPress={handleLineAdvance}
          accessibilityRole="button"
          accessibilityLabel={tapPrompt}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
        />
      ) : null}
      {step.kind === "line" && lineReady && tapPromptVisible ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: tapPromptBottom, alignItems: "center" }}>
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            {tapPrompt}
          </Text>
        </View>
      ) : null}
      {process.env.NODE_ENV !== "production" ? (
        <Pressable
          onPress={resetFlow}
          accessibilityRole="button"
          accessibilityLabel="Reset onboarding"
          style={({ pressed }) => ({
            position: "absolute",
            top: insets.top + 8,
            right: 14,
            zIndex: 100,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: radiusTokens.chip,
            backgroundColor: colorTokens.surfaceRaised,
            opacity: pressed ? 0.65 : 0.42
          })}
        >
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            reset
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
