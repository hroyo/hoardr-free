import { useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, fontFamilyTokens, typeScaleTokens } from "@hoardr/brand";
import { markOnboarded, stashPendingWant } from "@/lib/onboarding";

/** The raccoon onboarding funnel (plan 11 §5). Declared once as data — lines
 *  are tap-to-advance dialogue, asks collect answers that interpolate into
 *  later lines. The funnel is the pitch: playful first-person raccoon in the
 *  dry thrifting register. It never replays on this device once finished. */

type Step =
  | { kind: "line"; text: string }
  | { kind: "ask"; id: "what" | "where"; prompt: string; placeholder: string }
  | { kind: "finale"; text: string };

const STEPS: Step[] = [
  { kind: "line", text: "hey. psst. down here." },
  { kind: "line", text: "i'm the raccoon. every night i dig through the internet's curbside junk so you don't have to. ninety-four scanned, three worth your time — that's the whole trick." },
  { kind: "ask", id: "what", prompt: "so — what are you hunting for?", placeholder: "a dresser, a crib, camping gear…" },
  { kind: "line", text: "{{what}}. got it. i'll know it when i smell it." },
  { kind: "ask", id: "where", prompt: "and where should i dig? a neighborhood or city is plenty — i don't need your exact porch.", placeholder: "oakland, the mission, near the lake…" },
  { kind: "line", text: "{{where}}. perfect. prime digging territory." },
  { kind: "finale", text: "one last thing. when i find your {{what}}, i need somewhere to send the proof. no account, no loot — those are the rules of the curb." }
];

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

export default function OnboardingScreen() {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [lineReady, setLineReady] = useState(false);
  const [answers, setAnswers] = useState<{ what?: string; where?: string }>({});
  const [input, setInput] = useState("");

  const step = STEPS[stepIndex];
  const interpolate = (text: string) =>
    text.replace("{{what}}", answers.what?.trim() || "treasure").replace("{{where}}", answers.where?.trim() || "the neighborhood");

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
      stashPendingWant({ what: answers.what.trim(), where: answers.where?.trim() ?? "" });
    }
    router.replace({ pathname: "/sign-in", params: { mode: "sign-up" } });
  };

  if (!step) return null;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colorTokens.background }}
      behavior="padding"
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", padding: 24, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: "center", marginBottom: 8 }}>
          <Image
            source={require("../../../assets/images/raccoon-pawsup-520.webp")}
            style={{ width: 180, height: 180 }}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
        </View>
        <View style={{ minHeight: 110, marginBottom: 20 }}>
          {step.kind === "ask" ? (
            <TypewriterLine text={step.prompt} onDone={() => setLineReady(true)} />
          ) : (
            <TypewriterLine text={interpolate(step.text)} onDone={() => setLineReady(true)} />
          )}
        </View>

        {step.kind === "ask" && lineReady ? (
          <View style={{ gap: 12 }}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={step.placeholder}
              placeholderTextColor={colorTokens.inkMuted}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={submitAnswer}
              style={{
                backgroundColor: colorTokens.surfaceRaised,
                borderWidth: 1,
                borderColor: colorTokens.borderSubtle,
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 14,
                color: colorTokens.ink,
                fontFamily: fontFamilyTokens.brandSans,
                fontSize: 17
              }}
            />
            <Pressable
              onPress={submitAnswer}
              disabled={!input.trim()}
              style={({ pressed }) => ({
                backgroundColor: input.trim() ? colorTokens.freeGreen : colorTokens.surfaceRaised,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: "center",
                opacity: pressed ? 0.85 : 1
              })}
            >
              <Text style={{ color: input.trim() ? "#06270F" : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800", fontSize: 16 }}>
                that's the one
              </Text>
            </Pressable>
          </View>
        ) : null}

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
              borderRadius: 14,
              paddingVertical: 15,
              alignItems: "center",
              opacity: pressed ? 0.85 : 1
            })}
          >
            <Text style={{ color: "#06270F", fontFamily: fontFamilyTokens.brandSans, fontWeight: "800", fontSize: 16 }}>
              set up my drop point
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
