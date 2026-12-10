import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, motionTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { adoptReturningSession, sendPhoneOtp, signInApple, signInEmail, signInGoogle, signUpEmail, verifyPhoneOtp } from "@/lib/auth-session";
import { resetOnboardingState } from "@/lib/onboarding";
import { SignInForm } from "@/components/auth/EmailAuthForm";
import { AuthChooser } from "@/components/auth/AuthChooser";
import { PhoneAuthForm } from "@/components/auth/PhoneAuthForm";
import { NativeBackButton } from "@/components/ui/NativeBackButton";
import { fetchAuthCapabilities, fetchEmailAccountExists, type AuthCapabilities } from "@/lib/auth-capabilities";
import { isValidE164PhoneNumber, normalizePhoneNumberInput } from "@/lib/phone-number";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function SignInPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string | string[]; mode?: string | string[] }>();
  const prefillEmail = first(params.email) ?? "";
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [surface, setSurface] = useState<"chooser" | "email" | "phone">("chooser");
  const [capabilities, setCapabilities] = useState<AuthCapabilities>();
  const [phoneCountryCode, setPhoneCountryCode] = useState("+1");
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
      if (adopted) router.replace("/post-onboarding");
    });
  }, [router]);

  const finishAuthenticatedEntry = async () => {
    router.replace("/post-onboarding");
  };

  const submit = async (mode: "sign-in" | "sign-up") => {
    setBusy(true);
    setError(undefined);
    try {
      if (mode === "sign-up") {
        await signUpEmail({ email: email.trim(), password });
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
    const normalized = normalizePhoneNumberInput(`${phoneCountryCode}${phoneNumber}`);
    setBusy(true);
    setError(undefined);
    try {
      if (!isValidE164PhoneNumber(normalized)) throw new Error("Enter a mobile number with its country code.");
      await sendPhoneOtp({ phoneNumber: normalized });
      setOtpCode("");
      setPhoneCodeSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the verification code.");
    } finally {
      setBusy(false);
    }
  };

  const verifyPhoneCode = async () => {
    const normalized = normalizePhoneNumberInput(`${phoneCountryCode}${phoneNumber}`);
    setBusy(true);
    setError(undefined);
    try {
      if (!isValidE164PhoneNumber(normalized)) throw new Error("Enter a mobile number with its country code.");
      if (!/^\d{4,10}$/.test(otpCode.trim())) throw new Error("Enter the verification code from the text message.");
      await verifyPhoneOtp({ phoneNumber: normalized, code: otpCode.trim() });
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

  const apple = () => {
    setError(undefined);
    signInApple().catch((cause) => setError(cause instanceof Error ? cause.message : "Apple sign-in failed."));
  };

  const resetOnboarding = () => {
    resetOnboardingState();
    router.replace("/onboarding");
  };

  return (
    <View style={styles.flex}>
      {surface === "email" ? (
        <>
          <View style={[styles.backRow, { paddingTop: insets.top + 4 }]}>
            <NativeBackButton onPress={() => setSurface("chooser")} />
          </View>
          <SignInForm
            email={email}
            password={password}
            busy={busy}
            {...(error !== undefined ? { error } : {})}
            onEmailChange={(value) => {
              setError(undefined);
              setEmail(value);
            }}
            onPasswordChange={(value) => {
              setError(undefined);
              setPassword(value);
            }}
            onCheckEmail={fetchEmailAccountExists}
            onSubmit={(nextMode) => void submit(nextMode)}
          />
        </>
      ) : surface === "phone" ? (
        <PhoneAuthForm
          phoneNumber={phoneNumber}
          countryCode={phoneCountryCode}
          code={otpCode}
          codeSent={phoneCodeSent}
          busy={busy}
          {...(error !== undefined ? { error } : {})}
          onBack={() => setSurface("chooser")}
          onCountryCodeChange={(value) => {
            setError(undefined);
            setPhoneCountryCode(value);
          }}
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
      ) : (
        <AuthChooser
          busy={busy}
          {...(error !== undefined ? { error } : {})}
          onEmail={() => setSurface("email")}
          onGoogle={google}
          onPhone={() => setSurface("phone")}
          onApple={apple}
          phoneEnabled={capabilities?.methods.phoneNumber === true}
          appleEnabled={process.env.EXPO_OS !== "web" && capabilities?.methods.apple === true}
        />
      )}
      <Pressable
        onPress={resetOnboarding}
        accessibilityRole="button"
        accessibilityLabel="Reset onboarding"
        pressScale={motionTokens.pressedScaleChrome}
        style={[
          styles.chromePill,
          {
            top: insets.top + 8,
            backgroundColor: colorTokens.surfaceRaised,
            opacity: 0.9
          }
        ]}
      >
        <Text style={[styles.chromePillText, { color: colorTokens.inkMuted }]}>
          reset onboarding
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backRow: { paddingHorizontal: 16, paddingBottom: 2 },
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
