import { useEffect, useState } from "react";
import { AppState, KeyboardAvoidingView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { uiHaptics } from "@/lib/haptics";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, motionTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { createWant, flushTasteSignals } from "@/lib/api";
import { sendPhoneOtp, updateCurrentUserName, updatePhoneNumber, useAuthSession } from "@/lib/auth-session";
import { DeviceLocationError, findAreaByName, openDeviceLocationSettings, readApproximateArea, type DeviceArea } from "@/lib/device-location";
import { isValidE164PhoneNumber, normalizePhoneNumberInput, splitE164PhoneNumber } from "@/lib/phone-number";
import { markPostOnboardingComplete, resetPostOnboardingState } from "@/lib/onboarding";
import { clearTasteSignals, readTasteEvents, readTasteSummary } from "@/lib/taste-signals";
import { SetupBackdrop, SetupForm, type SetupStep } from "@/components/setup/SetupForm";

const SETUP_STEPS: SetupStep[] = [
  {
    field: "where",
    prompt: "where should i be sniffing?",
    placeholder: "city, country"
  },
  {
    field: "name",
    prompt: "what should i call you?",
    placeholder: "your name"
  },
  {
    field: "phone",
    prompt: "to coordinate pickups",
    placeholder: "222 123 4567"
  }
];

export default function PostOnboardingPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const { user } = useAuthSession();
  const [stepIndex, setStepIndex] = useState(0);
  const [input, setInput] = useState("");
  const [answers, setAnswers] = useState<Partial<Record<SetupStep["field"], string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [areas, setAreas] = useState<DeviceArea[]>([]);
  const [locating, setLocating] = useState(false);
  const [locationBlocked, setLocationBlocked] = useState(false);
  // Phone step: the account's number (phone-OTP sign-ups) prefills the two
  // boxes; a changed/new number binds through the same OTP round-trip.
  const [phoneCountryCode, setPhoneCountryCode] = useState("+1");
  const [phoneNational, setPhoneNational] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneCodeSent, setPhoneCodeSent] = useState(false);
  // Anonymous pile taps captured pre-auth, surfaced once as opt-in want seeds.
  const [taste, setTaste] = useState(() => readTasteSummary());

  const step = SETUP_STEPS[stepIndex];
  if (!step || !user?.id) return null;

  const lastStep = stepIndex === SETUP_STEPS.length - 1;
  const sessionPhone = user.phoneNumber ? normalizePhoneNumberInput(user.phoneNumber) : undefined;
  const enteredPhone = normalizePhoneNumberInput(`${phoneCountryCode}${phoneNational}`);
  // On the area step a resolved area — device fix or a geocoded place —
  // counts as the answer; unresolvable typed text still lands as a name-only
  // want query.
  const areaAnswered = step.field === "where" && areas.length > 0;
  const phoneAnswered = step.field === "phone" && (
    phoneCodeSent ? /^\d{4,10}$/.test(phoneCode.trim()) : isValidE164PhoneNumber(enteredPhone)
  );
  const canContinue = !busy && (input.trim().length >= 2 || areaAnswered || phoneAnswered);

  // Prefill the phone step from the account — phone-OTP sign-ups already
  // carry a verified E.164 number.
  useEffect(() => {
    const split = sessionPhone ? splitE164PhoneNumber(sessionPhone) : undefined;
    if (split) {
      setPhoneCountryCode(split.countryCode);
      setPhoneNational(split.nationalNumber);
    }
  }, [sessionPhone]);
  // The where answer is every confirmed area plus any typed-but-unresolved
  // tail.
  const whereParts = () => [...areas.map((a) => a.label ?? "your area"), ...(input.trim() ? [input.trim()] : [])];

  const addArea = (area: DeviceArea) => {
    setAreas((current) =>
      current.some((existing) => existing.latitude === area.latitude && existing.longitude === area.longitude)
        ? current
        : [...current, area]
    );
  };
  const complete = async (nextAnswers: Partial<Record<SetupStep["field"], string>>) => {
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

      // The "what" question is paused — the first want seeds from the top
      // pile-tap category when one exists, else a generic watch.
      const what = nextAnswers.what?.trim() ?? taste.categories[0]?.category ?? "free stuff";
      // One want per confirmed area (each keeps its geo anchor); any typed
      // tail that never resolved becomes a name-only want.
      const areaLabels = new Set(areas.map((a) => a.label ?? "your area"));
      const tails = (nextAnswers.where ?? "").split(" · ").filter((part) => part.trim() && !areaLabels.has(part));
      const wants = [
        ...areas.map((a) => ({
          query: `${what} near ${a.label ?? "your area"}`,
          latitude: a.latitude,
          longitude: a.longitude,
          radiusKm: 25
        })),
        ...tails.map((tail) => ({ query: `${what} near ${tail}` }))
      ];
      if (wants.length === 0) wants.push({ query: what });
      await Promise.all(wants.map((want) => createWant(want)));
      // Best-effort ledger seed: the anonymous pile log flushes once at
      // conversion, then clears — a flush failure must never block onboarding.
      const events = readTasteEvents();
      if (events.length > 0) await flushTasteSignals(events).catch(() => undefined);
      clearTasteSignals();
      markPostOnboardingComplete(user.id);
      router.replace("/projects");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your first want.");
    } finally {
      setBusy(false);
    }
  };

  const updateInput = (value: string) => {
    setInput(value);
  };

  const useMyArea = async () => {
    setLocating(true);
    setError(undefined);
    setLocationBlocked(false);
    try {
      const area = await readApproximateArea();
      addArea(area);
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

  const searchPlace = async () => {
    const query = input.trim();
    if (!query || locating || busy) return;
    setLocating(true);
    setError(undefined);
    try {
      const area = await findAreaByName(query);
      if (!area) {
        setError(`Couldn't place "${query}" — try "city, country". Continue still uses the name as-is.`);
        return;
      }
      addArea(area);
      setInput("");
    } catch {
      setError("Couldn't check that place right now — continue still uses the name as-is.");
    } finally {
      setLocating(false);
    }
  };

  // Returning from Settings with location newly enabled must not leave the
  // "open settings" state latched — retry the read on foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && locationBlocked) void useMyArea();
    });
    return () => subscription.remove();
  }, [locationBlocked]);

  const advanceWith = (value?: string) => {
    const nextAnswers = value ? { ...answers, [step.field]: value } : answers;
    setAnswers(nextAnswers);
    setInput("");
    setError(undefined);
    if (!lastStep) {
      uiHaptics.confirm();
      setStepIndex((current) => current + 1);
      return;
    }
    void complete(nextAnswers);
  };

  const submit = () => {
    if (busy) return;
    const value = step.field === "where" ? whereParts().join(" · ") : input.trim();
    if (!value) return;
    advanceWith(value);
  };

  const submitPhone = async () => {
    if (busy) return;
    if (phoneCodeSent) {
      const code = phoneCode.trim();
      if (!/^\d{4,10}$/.test(code)) return;
      setBusy(true);
      setError(undefined);
      let advanced = false;
      try {
        await updatePhoneNumber({ phoneNumber: enteredPhone, code });
        setPhoneCodeSent(false);
        advanced = true;
        advanceWith(enteredPhone);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not verify that code — try again.");
      } finally {
        // On the last step advanceWith handed busy ownership to complete() —
        // only clear it when we stayed on the step.
        if (!advanced) setBusy(false);
      }
      return;
    }
    if (!isValidE164PhoneNumber(enteredPhone)) {
      setError("enter a mobile number with its country code.");
      return;
    }
    // The number already verified at sign-in needs no second round-trip.
    if (enteredPhone === sessionPhone) {
      advanceWith(enteredPhone);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await sendPhoneOtp({ phoneNumber: enteredPhone });
      setPhoneCode("");
      setPhoneCodeSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the verification code.");
    } finally {
      setBusy(false);
    }
  };

  const resendPhoneCode = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await sendPhoneOtp({ phoneNumber: enteredPhone });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not resend the code.");
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    setError(undefined);
    setStepIndex((current) => Math.max(0, current - 1));
    setInput(answers[SETUP_STEPS[stepIndex - 1].field] ?? "");
  };

  // Dev replay affordance — same idiom as "reset onboarding" on sign-in.
  const replaySetup = () => {
    resetPostOnboardingState();
    setStepIndex(0);
    setInput("");
    setAnswers({});
    setError(undefined);
    setAreas([]);
    setLocating(false);
    setLocationBlocked(false);
    const split = sessionPhone ? splitE164PhoneNumber(sessionPhone) : undefined;
    setPhoneCountryCode(split?.countryCode ?? "+1");
    setPhoneNational(split?.nationalNumber ?? "");
    setPhoneCode("");
    setPhoneCodeSent(false);
    setTaste(readTasteSummary());
  };

  return (
    <View style={styles.flex}>
      <SetupBackdrop field={step.field} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <SetupForm
          step={step}
          stepIndex={stepIndex}
          stepCount={SETUP_STEPS.length}
          input={input}
          busy={busy}
          locating={locating}
          locationBlocked={locationBlocked}
          canContinue={canContinue}
          areas={areas}
          error={error}
          phone={{
            countryCode: phoneCountryCode,
            national: phoneNational,
            code: phoneCode,
            codeSent: phoneCodeSent,
            verified: isValidE164PhoneNumber(enteredPhone) && enteredPhone === sessionPhone
          }}
          onInputChange={updateInput}
          onSubmit={step.field === "phone" ? () => void submitPhone() : submit}
          onBack={goBack}
          onUseArea={() => void useMyArea()}
          onSearchPlace={() => void searchPlace()}
          onRemoveArea={(index) => setAreas((current) => current.filter((_, i) => i !== index))}
          onOpenSettings={() => void openDeviceLocationSettings()}
          onPhoneCountryCodeChange={setPhoneCountryCode}
          onPhoneNationalChange={setPhoneNational}
          onPhoneCodeChange={setPhoneCode}
          onPhoneResend={() => void resendPhoneCode()}
          onPhoneEdit={() => {
            setPhoneCodeSent(false);
            setPhoneCode("");
            setError(undefined);
          }}
          onSkip={() => advanceWith()}
        />
      </KeyboardAvoidingView>
      <Pressable
        onPress={replaySetup}
        accessibilityRole="button"
        accessibilityLabel="Reset setup"
        pressScale={motionTokens.pressedScaleChrome}
        style={[
          styles.chromePill,
          {
            bottom: insets.bottom + 8,
            backgroundColor: colorTokens.surfaceRaised,
            opacity: 0.9
          }
        ]}
      >
        <Text style={[styles.chromePillText, { color: colorTokens.inkMuted }]}>
          reset setup
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chromePill: {
    position: "absolute",
    right: 14,
    zIndex: 100,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radiusTokens.chip
  },
  chromePillText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  }
});
