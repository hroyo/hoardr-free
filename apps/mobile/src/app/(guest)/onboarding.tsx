import { useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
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

function HandPeek() {
  const { width } = useWindowDimensions();
  const pawWidth = Math.min(105, width * 0.27);
  return (
    <View pointerEvents="none" style={{ position: "absolute", bottom: -22, left: 0, right: 0, alignItems: "center" }}>
      <Image
        source={raccoonPawImage}
        style={{ width: pawWidth, height: pawWidth * (421 / 320) }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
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
      </Animated.View>
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [lineReady, setLineReady] = useState(false);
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

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 330, overflow: "hidden", alignItems: "center", justifyContent: "flex-end" }}>
        <Mascot pose={step.pose} />
      </View>
      {step.pose === "hidden" ? <HandPeek /> : null}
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
                <Pressable onPress={advance} style={({ pressed }) => ({ paddingVertical: 14, alignItems: "center", opacity: pressed ? 0.7 : 1 })}>
                  <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                    tap to continue →
                  </Text>
                </Pressable>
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
    </View>
  );
}
