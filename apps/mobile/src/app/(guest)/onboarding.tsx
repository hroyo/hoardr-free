import { useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { markOnboarded, stashPendingWant } from "@/lib/onboarding";

type Pose = "hidden" | "peek" | "full";
type Step =
  | { kind: "line"; text: string; pose: Pose }
  | { kind: "ask"; id: "what" | "where" | "name"; prompt: string; placeholder: string; pose: Pose }
  | { kind: "finale"; text: string; pose: Pose };

const STEPS: Step[] = [
  { kind: "line", pose: "hidden", text: "hey. psst. down here." },
  { kind: "line", pose: "peek", text: "oh no. act natural." },
  { kind: "line", pose: "full", text: "hi. i'm hoardr. i find free stuff." },
  { kind: "ask", id: "what", pose: "full", prompt: "what brings you here?", placeholder: "moving, a crib, camping gear…" },
  { kind: "ask", id: "where", pose: "full", prompt: "where do you live?", placeholder: "san francisco, oakland, near the lake…" },
  { kind: "ask", id: "name", pose: "full", prompt: "and what should we call you?", placeholder: "your name" },
  { kind: "finale", pose: "full", text: "perfect, {{name}}. when i find something for your {{what}}, i need somewhere to send the proof. no account, no loot — those are the rules of the curb." }
];

const raccoonWidth = 220;
const raccoonHeight = raccoonWidth * (888 / 520);

const POSES: Record<Pose, { opacity: number; y: number; scale: number }> = {
  hidden: { opacity: 0, y: 250, scale: 0.66 },
  peek: { opacity: 1, y: 224, scale: 0.66 },
  full: { opacity: 1, y: 48, scale: 0.82 }
};

const raccoonImage = require("../../../assets/images/raccoon-pawsup-520.webp");
const raccoonPawImage = require("../../../assets/images/raccoon-paw-raised-320.webp");

type FlyingCardSpec = {
  width: number;
  height: number;
  startX: number;
  bottom: number;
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
};

const FIRST_CARD_BURST: FlyingCardSpec[] = [
  { width: 46, height: 60, startX: -18, bottom: 42, endX: -122, endY: -255, rotate: -74, delay: 0, endScale: 1.32, depth: "near", tiltX: 24, tiltY: -28, skewX: -8, skewY: 4, tone: "light" },
  { width: 54, height: 42, startX: 16, bottom: 52, endX: 112, endY: -218, rotate: 66, delay: 30, endScale: 0.48, depth: "far", tiltX: -18, tiltY: 22, skewX: 7, skewY: -5, tone: "mid" },
  { width: 40, height: 54, startX: 2, bottom: 30, endX: -48, endY: -314, rotate: -102, delay: 58, endScale: 1.18, depth: "near", tiltX: -28, tiltY: -20, skewX: 10, skewY: 3, tone: "dark" },
  { width: 56, height: 44, startX: 26, bottom: 46, endX: 64, endY: -282, rotate: 92, delay: 84, endScale: 0.56, depth: "far", tiltX: 16, tiltY: 30, skewX: -6, skewY: -7, tone: "light" }
];

const SECOND_CARD_BURST: FlyingCardSpec[] = [
  { width: 48, height: 62, startX: -20, bottom: 38, endX: -154, endY: -296, rotate: -108, delay: 0, endScale: 0.52, depth: "far", tiltX: -20, tiltY: 26, skewX: 8, skewY: -4, tone: "mid" },
  { width: 58, height: 44, startX: 18, bottom: 54, endX: 148, endY: -258, rotate: 88, delay: 18, endScale: 1.42, depth: "near", tiltX: 28, tiltY: -30, skewX: -10, skewY: 6, tone: "light" },
  { width: 42, height: 56, startX: 0, bottom: 28, endX: -82, endY: -352, rotate: -132, delay: 38, endScale: 1.24, depth: "near", tiltX: -30, tiltY: -24, skewX: 12, skewY: -3, tone: "light" },
  { width: 54, height: 46, startX: 28, bottom: 44, endX: 86, endY: -334, rotate: 116, delay: 58, endScale: 0.44, depth: "far", tiltX: 18, tiltY: 34, skewX: -7, skewY: 8, tone: "dark" },
  { width: 38, height: 50, startX: -8, bottom: 50, endX: 22, endY: -390, rotate: 148, delay: 76, endScale: 1.54, depth: "near", tiltX: 34, tiltY: 18, skewX: -12, skewY: -6, tone: "mid" },
  { width: 52, height: 42, startX: 12, bottom: 34, endX: -126, endY: -226, rotate: -76, delay: 92, endScale: 0.38, depth: "far", tiltX: -16, tiltY: -30, skewX: 6, skewY: 5, tone: "dark" },
  { width: 44, height: 58, startX: -24, bottom: 48, endX: 108, endY: -284, rotate: 128, delay: 104, endScale: 1.34, depth: "near", tiltX: -26, tiltY: 24, skewX: 9, skewY: -8, tone: "light" },
  { width: 60, height: 42, startX: 20, bottom: 36, endX: -96, endY: -244, rotate: -118, delay: 116, endScale: 0.5, depth: "far", tiltX: 22, tiltY: -18, skewX: -8, skewY: 4, tone: "mid" }
];

const tossEase = Easing.bezier(0.23, 1, 0.32, 1);

function TypewriterLine({ text, onDone }: { text: string; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let current = 0;
    setShown(0);
    doneRef.current = false;
    const interval = setInterval(() => {
      current += 2;
      if (current >= text.length) {
        setShown(text.length);
        clearInterval(interval);
        if (!doneRef.current) {
          doneRef.current = true;
          onDoneRef.current();
        }
        return;
      }
      setShown(current);
    }, 24);
    return () => clearInterval(interval);
  }, [text]);

  return (
    <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 22, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4 }}>
      {text.slice(0, shown)}
      {shown < text.length ? <Text style={{ color: colorTokens.scanCyan }}>▍</Text> : null}
    </Text>
  );
}

function HandPeek({ retracted }: { retracted: boolean }) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const translateY = useSharedValue(0);
  const pawWidth = Math.min(105, width * 0.27);

  useEffect(() => {
    translateY.set(withTiming(retracted ? 120 : 0, { duration: reduced ? 100 : 180, easing: tossEase }));
  }, [retracted, reduced, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }]
  }));

  return (
    <View pointerEvents="none" style={{ position: "absolute", bottom: -22, left: 0, right: 0, alignItems: "center" }}>
      <Animated.View style={animatedStyle}>
        <Image
          source={raccoonPawImage}
          style={{ width: pawWidth, height: pawWidth * (421 / 320) }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </Animated.View>
    </View>
  );
}

function FlyingCard({ spec }: { spec: FlyingCardSpec }) {
  const { width: screenWidth } = useWindowDimensions();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotate = useSharedValue(spec.rotate * 0.14);
  const tiltX = useSharedValue(spec.tiltX * 0.18);
  const tiltY = useSharedValue(spec.tiltY * 0.18);
  const scale = useSharedValue(0.74);

  useEffect(() => {
    const duration = reduced ? 260 : 420;
    const direction = spec.endX === 0 ? (spec.startX < 0 ? -1 : 1) : Math.sign(spec.endX);
    const targetX = reduced
      ? direction * screenWidth * 0.12
      : direction * screenWidth * (0.68 + Math.min(0.28, Math.abs(spec.endX) / 500));
    const targetY = reduced ? -36 : spec.endY * 0.55;
    const dropY = reduced ? -12 : 120 + (spec.height % 34);
    const riseDuration = Math.round(duration * 0.38);
    const targetRotate = reduced ? spec.rotate * 0.08 : spec.rotate * 3;
    const targetScale = reduced ? Math.min(0.9, spec.endScale) : spec.endScale;

    opacity.set(withDelay(spec.delay, withSequence(
      withTiming(1, { duration: 35, easing: tossEase }),
      withDelay(duration - 105, withTiming(0, { duration: 70, easing: tossEase }))
    )));
    translateX.set(withDelay(spec.delay, withTiming(targetX, { duration, easing: Easing.linear })));
    translateY.set(withDelay(spec.delay, withSequence(
      withTiming(targetY, { duration: riseDuration, easing: tossEase }),
      withTiming(dropY, { duration: duration - riseDuration, easing: Easing.bezier(0.55, 0, 0.85, 0.36) })
    )));
    rotate.set(withDelay(spec.delay, withTiming(targetRotate, { duration, easing: Easing.linear })));
    tiltX.set(withDelay(spec.delay, withTiming(reduced ? spec.tiltX * 0.1 : spec.tiltX, { duration, easing: Easing.linear })));
    tiltY.set(withDelay(spec.delay, withTiming(reduced ? spec.tiltY * 0.1 : spec.tiltY, { duration, easing: Easing.linear })));
    scale.set(withDelay(spec.delay, withTiming(targetScale, { duration, easing: tossEase })));
  }, [opacity, reduced, rotate, scale, screenWidth, spec, tiltX, tiltY, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get() * (spec.depth === "near" ? 1 : 0.72),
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

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: "50%",
          bottom: spec.bottom,
          width: spec.width,
          height: spec.height,
          marginLeft: spec.startX - spec.width / 2,
          zIndex: spec.depth === "near" ? 30 : 8,
          backgroundColor: spec.tone === "light" ? colorTokens.ink : spec.tone === "mid" ? colorTokens.raccoonGray : colorTokens.surfaceInputEnd
        },
        animatedStyle
      ]}
    />
  );
}

function FlyingCards({ burst }: { burst: number }) {
  const specs = burst === 1 ? FIRST_CARD_BURST : SECOND_CARD_BURST;
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}>
      {specs.map((spec, index) => <FlyingCard key={`${burst}-${index}`} spec={spec} />)}
    </View>
  );
}

function HeldDiamond({ pose }: { pose: Pose }) {
  const visible = pose !== "hidden";
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.72);

  useEffect(() => {
    opacity.set(withTiming(visible ? 1 : 0, { duration: visible ? 120 : 90, easing: tossEase }));
    scale.set(visible
      ? withSpring(1, { duration: reduced ? 160 : 320, dampingRatio: 0.72 })
      : withTiming(0.72, { duration: 90, easing: tossEase }));
  }, [visible, reduced, opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ rotate: "-12deg" }, { scale: scale.get() }]
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: "absolute", left: 4, top: 9, width: 44, height: 44, alignItems: "center", justifyContent: "center", zIndex: 4 }, animatedStyle]}
    >
      <Text style={{ fontSize: 30, lineHeight: 34 }}>💎</Text>
    </Animated.View>
  );
}

function Mascot({ pose }: { pose: Pose }) {
  const target = POSES[pose];
  const opacity = useSharedValue(target.opacity);
  const translateY = useSharedValue(target.y);
  const scale = useSharedValue(target.scale);

  useEffect(() => {
    const easing = Easing.bezier(0.23, 1, 0.32, 1);
    opacity.set(withTiming(target.opacity, { duration: 280, easing }));
    translateY.set(withTiming(target.y, { duration: 280, easing }));
    scale.set(withTiming(target.scale, { duration: 280, easing }));
  }, [target, opacity, translateY, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }, { scale: scale.get() }]
  }));

  return (
    <View style={{ alignItems: "center", justifyContent: "flex-end" }} pointerEvents="none">
      <Animated.View style={animatedStyle}>
        <Image source={raccoonImage} style={{ width: raccoonWidth, height: raccoonHeight }} resizeMode="contain" accessibilityIgnoresInvertColors />
        <HeldDiamond pose={pose} />
      </Animated.View>
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [lineReady, setLineReady] = useState(false);
  const [teaseTapCount, setTeaseTapCount] = useState(0);
  const teaseTapCountRef = useRef(0);
  const [answers, setAnswers] = useState<{ what?: string; where?: string; name?: string }>({});
  const [input, setInput] = useState("");
  const insets = useSafeAreaInsets();

  const step = STEPS[stepIndex];
  const interpolate = (text: string) =>
    text
      .replace("{{what}}", answers.what?.trim() || "treasure")
      .replace("{{where}}", answers.where?.trim() || "the neighborhood")
      .replace("{{name}}", answers.name?.trim() || "friend");

  const advance = () => {
    setLineReady(false);
    setInput("");
    setStepIndex((current) => current + 1);
  };

  const handleLinePress = () => {
    if (stepIndex === 0 && teaseTapCountRef.current < 2) {
      teaseTapCountRef.current += 1;
      setTeaseTapCount(teaseTapCountRef.current);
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

  if (!step) return null;
  const canSubmit = Boolean(input.trim());
  const tapPrompt = stepIndex === 0
    ? teaseTapCount === 0
      ? "tap"
      : teaseTapCount === 1
        ? "again"
        : "once more"
    : "tap to continue →";

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 330, overflow: "hidden", alignItems: "center", justifyContent: "flex-end" }}>
        <Mascot pose={step.pose} />
      </View>
      {step.pose === "hidden" ? <HandPeek retracted={teaseTapCount > 0} /> : null}
      {step.pose === "hidden"
        ? Array.from({ length: teaseTapCount }, (_, index) => <FlyingCards key={index + 1} burst={index + 1} />)
        : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 12 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flex: 1, justifyContent: "center", paddingBottom: 24 }}>
            <View style={{ minHeight: 132, justifyContent: "flex-end", marginBottom: 18 }}>
              <TypewriterLine text={step.kind === "ask" ? step.prompt : interpolate(step.text)} onDone={() => setLineReady(true)} />
            </View>
            <View style={{ minHeight: 58, justifyContent: "flex-start" }}>
              {step.kind === "line" && lineReady ? (
                <View style={{ paddingVertical: 14, alignItems: "center" }}>
                  <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                    {tapPrompt}
                  </Text>
                </View>
              ) : null}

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
          onPress={handleLinePress}
          accessibilityRole="button"
          accessibilityLabel={tapPrompt}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
        />
      ) : null}
    </View>
  );
}
