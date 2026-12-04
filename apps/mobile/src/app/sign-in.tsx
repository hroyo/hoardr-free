import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { signInWithEmail } from "../lib/api";
import { adoptCookieSession, consumeSocialCallbackToken, startGoogleSignIn } from "../lib/google-sign-in";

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
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (consumeSocialCallbackToken()) {
      router.replace("/");
      return;
    }
    adoptCookieSession().then((adopted) => {
      if (adopted) router.replace("/");
    });
  }, [router]);

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await signInWithEmail({ email: email.trim(), password, name: name.trim(), mode });
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = {
    color: colorTokens.ink,
    backgroundColor: colorTokens.surface,
    borderColor: colorTokens.borderSubtle,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    paddingVertical: 13
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background, justifyContent: "center", padding: 20 }}>
      <View style={{ width: "100%", maxWidth: 460, alignSelf: "center", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 24, gap: 14 }}>
        <Text style={{ color: colorTokens.freeGreen, fontSize: 34, fontWeight: "800" }}>hoardr</Text>
        <Text style={{ color: colorTokens.ink, fontSize: 24, fontWeight: "700" }}>{mode === "sign-in" ? "Sign in" : "Create account"}</Text>
        {mode === "sign-up" ? (
          <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={colorTokens.inkPlaceholder} autoCapitalize="words" style={inputStyle} />
        ) : null}
        <TextInput value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={colorTokens.inkPlaceholder} autoCapitalize="none" keyboardType="email-address" style={inputStyle} />
        <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={colorTokens.inkPlaceholder} secureTextEntry style={inputStyle} />
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        <Pressable disabled={busy || !email.includes("@") || password.length < 8} onPress={() => void submit()} style={{ backgroundColor: colorTokens.freeGreen, opacity: busy || !email.includes("@") || password.length < 8 ? 0.45 : 1, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
          {busy ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>{mode === "sign-in" ? "Sign in" : "Create account"}</Text>}
        </Pressable>
        <Pressable
          onPress={() => {
            setError(undefined);
            startGoogleSignIn().catch((cause) => setError(cause instanceof Error ? cause.message : "Google sign-in failed."));
          }}
          style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderStrong, borderWidth: 1, borderRadius: radiusTokens.control, paddingVertical: 13, alignItems: "center" }}
        >
          <Text style={{ color: colorTokens.ink, fontWeight: "700", fontSize: 15 }}>Continue with Google</Text>
        </Pressable>
        <Pressable onPress={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}>
          <Text style={{ color: colorTokens.scanCyan, textAlign: "center" }}>
            {mode === "sign-in" ? "Need an account? Sign up" : "Already have an account? Sign in"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
