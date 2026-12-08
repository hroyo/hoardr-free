import { useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard, useColorTokens } from "@hoardr/ui";
import { createWant, flushTasteSignals } from "@/lib/api";
import { updateCurrentUserName, useAuthSession } from "@/lib/auth-session";
import { DeviceLocationError, openDeviceLocationSettings, readApproximateArea, type DeviceArea } from "@/lib/device-location";
import { markPostOnboardingComplete } from "@/lib/onboarding";
import { clearTasteSignals, readTasteEvents, readTasteSummary } from "@/lib/taste-signals";
import { ActionButton, ErrorText, FormField } from "@/components/controls";

const raccoonImage = require("../../../assets/images/raccoon-pawsup-520.webp");

type AnswerField = "what" | "where" | "name";
type SetupStep = {
  field: AnswerField;
  prompt: string;
  placeholder: string;
  helper: string;
};

const SETUP_STEPS: SetupStep[] = [
  {
    field: "what",
    prompt: "what brings you here?",
    placeholder: "moving, a crib, camping gear…",
    helper: "Name the thing you want your agent to watch for first. Specific beats broad."
  },
  {
    field: "where",
    prompt: "where do you live?",
    placeholder: "san francisco, oakland, near the lake…",
    helper: "A neighborhood or city is enough. Never use an exact address."
  },
  {
    field: "name",
    prompt: "and what should we call you?",
    placeholder: "your name",
    helper: "This becomes the name on your Hoardr account."
  }
];

export default function PostOnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const { user } = useAuthSession();
  const [stepIndex, setStepIndex] = useState(0);
  const [input, setInput] = useState("");
  const [answers, setAnswers] = useState<Partial<Record<AnswerField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [detectedArea, setDetectedArea] = useState<DeviceArea | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationBlocked, setLocationBlocked] = useState(false);
  // Anonymous pile taps captured pre-auth, surfaced once as opt-in want seeds.
  const [taste] = useState(() => readTasteSummary());

  const step = SETUP_STEPS[stepIndex];
  if (!step || !user?.id) return null;

  const lastStep = stepIndex === SETUP_STEPS.length - 1;
  const canContinue = input.trim().length >= 2 && !busy;

  const complete = async (nextAnswers: Partial<Record<AnswerField, string>>) => {
    setBusy(true);
    setError(undefined);
    try {
      const name = nextAnswers.name?.trim();
      if (name) {
        try {
          await updateCurrentUserName({ name });
        } catch {
          // The account is already authenticated; a cosmetic profile write must
          // not prevent the first want from being created.
        }
      }

      const what = nextAnswers.what?.trim() ?? "";
      const where = nextAnswers.where?.trim() ?? "";
      await createWant({
        query: where ? `${what} near ${where}` : what,
        ...(detectedArea ? { latitude: detectedArea.latitude, longitude: detectedArea.longitude, radiusKm: 25 } : {})
      });
      // Best-effort ledger seed: the anonymous pile log flushes once at
      // conversion, then clears — a flush failure must never block onboarding.
      const events = readTasteEvents();
      if (events.length > 0) await flushTasteSignals(events).catch(() => undefined);
      clearTasteSignals();
      markPostOnboardingComplete(user.id);
      router.replace("/wants");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your first want.");
    } finally {
      setBusy(false);
    }
  };

  const updateInput = (value: string) => {
    setInput(value);
    if (step.field === "where") setDetectedArea(null);
  };

  const useMyArea = async () => {
    setLocating(true);
    setError(undefined);
    setLocationBlocked(false);
    try {
      const area = await readApproximateArea();
      setDetectedArea(area);
      if (area.label) setInput(area.label);
    } catch (cause) {
      if (cause instanceof DeviceLocationError) {
        setLocationBlocked(cause.code === "blocked");
        setError(cause.message);
      } else {
        setError(cause instanceof Error ? cause.message : "Couldn't read your area.");
      }
    } finally {
      setLocating(false);
    }
  };

  const submit = () => {
    const value = input.trim();
    if (!value || busy) return;
    const nextAnswers = { ...answers, [step.field]: value };
    setAnswers(nextAnswers);
    setInput("");
    if (!lastStep) {
      setStepIndex((current) => current + 1);
      return;
    }
    void complete(nextAnswers);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingTop: insets.top + 18,
            paddingBottom: insets.bottom + 20,
            justifyContent: "center"
          }}
        >
          <View style={{ maxWidth: 560, width: "100%", alignSelf: "center", gap: 18 }}>
            <View style={{ alignItems: "center", gap: 12 }}>
              <Image
                source={raccoonImage}
                style={{ width: 132, height: 132 * (888 / 520) }}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <Text
                style={{
                  color: colorTokens.ink,
                  fontFamily: fontFamilyTokens.brandSans,
                  fontSize: typeScaleTokens.headline.size,
                  lineHeight: typeScaleTokens.headline.lineHeight,
                  fontWeight: "800",
                  textAlign: "center"
                }}
              >
                {step.prompt}
              </Text>
              <Text
                style={{
                  color: colorTokens.scanCyanText,
                  fontFamily: fontFamilyTokens.functionalMono,
                  fontSize: typeScaleTokens.caption.size,
                  letterSpacing: 1,
                  textTransform: "uppercase"
                }}
              >
                setup {stepIndex + 1} / {SETUP_STEPS.length}
              </Text>
            </View>

            <KeeperCard tone="surface" accent="free" padding={5}>
              <View style={{ gap: 14 }}>
                <Text
                  style={{
                    color: colorTokens.inkMuted,
                    fontFamily: fontFamilyTokens.brandSans,
                    fontSize: typeScaleTokens.body.size,
                    lineHeight: typeScaleTokens.body.lineHeight
                  }}
                >
                  {step.helper}
                </Text>
                <FormField
                  value={input}
                  onChangeText={updateInput}
                  placeholder={step.placeholder}
                  autoFocus
                  autoCapitalize={step.field === "name" ? "words" : "none"}
                  textContentType={step.field === "name" ? "name" : "none"}
                  returnKeyType={lastStep ? "send" : "next"}
                  onSubmitEditing={submit}
                />
                {step.field === "what" && taste.categories.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    <Text
                      style={{
                        color: colorTokens.inkMuted,
                        fontFamily: fontFamilyTokens.functionalMono,
                        fontSize: typeScaleTokens.caption.size,
                        letterSpacing: 0.4
                      }}
                    >
                      from your pile{taste.gemCount > 0 ? ` · ${taste.gemCount} keeper${taste.gemCount === 1 ? "" : "s"} found` : ""}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {taste.categories.slice(0, 4).map(({ category }) => (
                        <Pressable
                          key={category}
                          onPress={() => setInput(category)}
                          accessibilityRole="button"
                          accessibilityLabel={`watch for ${category}`}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderRadius: radiusTokens.chip,
                            borderWidth: 1,
                            borderColor: colorTokens.scanCyan,
                            backgroundColor: colorTokens.surfaceRaised
                          }}
                        >
                          <Text
                            style={{
                              color: colorTokens.scanCyanText,
                              fontFamily: fontFamilyTokens.functionalMono,
                              fontSize: typeScaleTokens.caption.size
                            }}
                          >
                            {category}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                {step.field === "where" ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <ActionButton
                      label="use my area"
                      onPress={() => void useMyArea()}
                      disabled={busy}
                      busy={locating}
                      tone="scan"
                      variant="outline"
                      fullWidth={false}
                      accessibilityHint="Shares your approximate area for radius matching — never your exact address"
                    />
                    {locationBlocked ? (
                      <ActionButton
                        label="open settings"
                        onPress={() => void openDeviceLocationSettings()}
                        disabled={busy}
                        tone="muted"
                        variant="plain"
                        fullWidth={false}
                      />
                    ) : null}
                  </View>
                ) : null}
                {error ? <ErrorText>{error}</ErrorText> : null}
                <ActionButton
                  label={lastStep ? "start watching" : "continue"}
                  onPress={submit}
                  disabled={!canContinue}
                  busy={busy}
                  tone="free"
                />
                {stepIndex > 0 ? (
                  <ActionButton
                    label="back"
                    onPress={() => {
                      setError(undefined);
                      setStepIndex((current) => Math.max(0, current - 1));
                      setInput(answers[SETUP_STEPS[stepIndex - 1].field] ?? "");
                    }}
                    disabled={busy}
                    tone="scan"
                    variant="plain"
                  />
                ) : null}
              </View>
            </KeeperCard>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
