import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { colorTokens, fontFamilyTokens, typeScaleTokens } from "@hoardr/brand";
import { adoptReturningSession, signInEmail, signInGoogle, signUpEmail } from "@/lib/auth-session";
import { createWant } from "@/lib/api";
import { clearPendingWant, readPendingWant } from "@/lib/onboarding";
import { SignInForm } from "@/components/sign-in-form";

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

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (mode === "sign-up") {
        await signUpEmail({ email: email.trim(), password, name: name.trim() });
      } else {
        await signInEmail({ email: email.trim(), password });
      }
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const google = () => {
    setError(undefined);
    signInGoogle().catch((cause) => setError(cause instanceof Error ? cause.message : "Google sign-in failed."));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 }}>
        <Image source={require("../../../assets/images/raccoon-pawsup-520.webp")} style={{ width: 52, height: 52 }} resizeMode="contain" accessibilityIgnoresInvertColors />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 30, lineHeight: 32, fontWeight: "900", letterSpacing: -1 }}>
            hoardr
          </Text>
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            free stuff · filtered first
          </Text>
        </View>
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
    </View>
  );
}
