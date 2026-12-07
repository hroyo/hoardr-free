import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { adoptReturningSession, sendPhoneOtp, signInEmail, signInGoogle, signUpEmail, verifyPhoneOtp, updateCurrentUserName } from "@/lib/auth-session";
import { createWant } from "@/lib/api";
import { clearPendingWant, readPendingWant, resetOnboardingState } from "@/lib/onboarding";
import { SignInForm } from "@/components/sign-in-form";
import { AuthChooser } from "@/components/auth-chooser";
import { PhoneAuthForm } from "@/components/phone-auth-form";
import { fetchAuthCapabilities, type AuthCapabilities } from "@/lib/auth-capabilities";
import { isValidE164PhoneNumber, normalizePhoneNumberInput } from "@/lib/phone-number";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function SignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string | string[]; mode?: string | string[] }>();
  const prefillEmail = first(params.email) ?? "";
  const prefillMode = first(params.mode) === "sign-up" ? "sign-up" : "sign-in";
  const [mode, setMode] = useState<"sign-in" | "sign-up">(prefillMode);
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState("");
  const [name, setName] = useState(() => readPendingWant()?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [surface, setSurface] = useState<"chooser" | "email" | "phone">("chooser");
  const [capabilities, setCapabilities] = useState<AuthCapabilities>();
  const [phoneNumber, setPhoneNumber] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [phoneCodeSent, setPhoneCodeSent] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    let cancelled = false;
    void fetchAuthCapabilities().then((next) => {
      if (!cancelled) setCapabilities(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void adoptReturningSession().then((adopted) => {
      if (!adopted) return;
      if (router.canDismiss()) {
        router.dismiss();
      } else {
        router.replace("/");
      }
    });
  }, [router]);

  const finishAuthenticatedEntry = async () => {
    // The funnel's artifact converts here: a want is account-owned state,
    // so it can only exist now that the session does. The raccoon's first
    // hunt begins the moment the account does — and the user lands on the
    // wants tab to see it.
    const pending = readPendingWant();
    if (pending) {
      const query = pending.where ? `${pending.what} near ${pending.where}` : pending.what;
      try {
        await createWant({ query });
      } catch {
        // A failed conversion must not strand the user after a successful
        // sign-in — the want can be redeclared from the wants tab.
      }
      clearPendingWant();
      router.replace("/wants");
      return;
    }
    if (router.canDismiss()) {
      router.dismiss();
    } else {
      router.replace("/");
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (mode === "sign-up") {
        await signUpEmail({ email: email.trim(), password, name: name.trim() });
      } else {
        await signInEmail({ email: email.trim(), password });
      }
      await finishAuthenticatedEntry();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const sendPhoneCode = async () => {
    const normalized = normalizePhoneNumberInput(phoneNumber);
    setBusy(true);
    setError(undefined);
    try {
      if (!isValidE164PhoneNumber(normalized)) throw new Error("Enter a mobile number with its country code.");
      await sendPhoneOtp({ phoneNumber: normalized });
      setPhoneNumber(normalized);
      setOtpCode("");
      setPhoneCodeSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the verification code.");
    } finally {
      setBusy(false);
    }
  };

  const verifyPhoneCode = async () => {
    const normalized = normalizePhoneNumberInput(phoneNumber);
    setBusy(true);
    setError(undefined);
    try {
      if (!isValidE164PhoneNumber(normalized)) throw new Error("Enter a mobile number with its country code.");
      if (!/^\d{4,10}$/.test(otpCode.trim())) throw new Error("Enter the verification code from the text message.");
      await verifyPhoneOtp({ phoneNumber: normalized, code: otpCode.trim() });
      if (name.trim()) {
        try {
          await updateCurrentUserName({ name: name.trim() });
        } catch {
          // Phone verification already succeeded; a cosmetic name-write failure
          // must not strand the user at the auth boundary.
        }
      }
      await finishAuthenticatedEntry();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify the phone number.");
    } finally {
      setBusy(false);
    }
  };

  const google = () => {
    setError(undefined);
    signInGoogle().catch((cause) => setError(cause instanceof Error ? cause.message : "Google sign-in failed."));
  };

  const resetOnboarding = () => {
    resetOnboardingState();
    router.replace("/onboarding");
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      {surface === "email" ? (
        <>
          <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 4, paddingBottom: 2 }}>
            <Pressable onPress={() => setSurface("chooser")} accessibilityRole="button" style={({ pressed }) => ({ alignSelf: "flex-start", padding: 8, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>← back</Text>
            </Pressable>
          </View>
          <SignInForm
            mode={mode}
            email={email}
            password={password}
            name={name}
            busy={busy}
            {...(error !== undefined ? { error } : {})}
            onModeChange={(next) => {
              setError(undefined);
              setMode(next);
            }}
            onEmailChange={setEmail}
            onPasswordChange={setPassword}
            onNameChange={setName}
            onSubmit={() => void submit()}
            onGoogle={google}
          />
        </>
      ) : surface === "phone" ? (
        <>
          <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 4, paddingBottom: 2 }}>
            <Pressable onPress={() => setSurface("chooser")} accessibilityRole="button" style={({ pressed }) => ({ alignSelf: "flex-start", padding: 8, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>← back</Text>
            </Pressable>
          </View>
          <PhoneAuthForm
            phoneNumber={phoneNumber}
            code={otpCode}
            codeSent={phoneCodeSent}
            busy={busy}
            {...(error !== undefined ? { error } : {})}
            onPhoneNumberChange={(value) => {
              setError(undefined);
              setPhoneNumber(value);
            }}
            onCodeChange={(value) => {
              setError(undefined);
              setOtpCode(value);
            }}
            onSendCode={() => void sendPhoneCode()}
            onVerify={() => void verifyPhoneCode()}
            onEditPhoneNumber={() => {
              setError(undefined);
              setPhoneCodeSent(false);
              setOtpCode("");
            }}
          />
        </>
      ) : (
        <AuthChooser
          mode={mode}
          busy={busy}
          {...(error !== undefined ? { error } : {})}
          onEmail={() => setSurface("email")}
          onGoogle={google}
          onPhone={() => setSurface("phone")}
          phoneEnabled={capabilities?.methods.phoneNumber === true}
          onModeChange={(next) => {
            setError(undefined);
            setMode(next);
          }}
        />
      )}
      {process.env.NODE_ENV !== "production" ? (
        <Pressable
          onPress={resetOnboarding}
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
            opacity: pressed ? 0.65 : 0.5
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
