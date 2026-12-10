import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, motionTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "../ui/Controls";

export type SignInFormProps = {
  email: string;
  password: string;
  busy: boolean;
  error?: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onCheckEmail: (email: string) => Promise<boolean | undefined>;
  onSubmit: (mode: "sign-in" | "sign-up") => void;
};

export function SignInForm({
  email,
  password,
  busy,
  error,
  onEmailChange,
  onPasswordChange,
  onCheckEmail,
  onSubmit
}: SignInFormProps) {
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const [step, setStep] = useState<"email" | "password">("email");
  const [mode, setMode] = useState<"sign-in" | "sign-up">();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string>();

  const emailInvalid = !email.includes("@");
  const passwordInvalid = password.length < 8;
  const signingUp = mode === "sign-up";

  const checkEmail = async () => {
    setChecking(true);
    setCheckError(undefined);
    try {
      const exists = await onCheckEmail(email.trim().toLowerCase());
      if (exists === undefined) {
        setCheckError("could not reach the machine — try again");
        return;
      }
      setMode(exists ? "sign-in" : "sign-up");
      setStep("password");
    } catch {
      setCheckError("could not reach the machine — try again");
    } finally {
      setChecking(false);
    }
  };

  const backToEmail = () => {
    setStep("email");
    setMode(undefined);
    setCheckError(undefined);
  };

  const title = step === "email" ? "what's your email" : signingUp ? "join the pile" : "welcome back";
  const shownError = error ?? checkError;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}
      >
        <View style={styles.stack}>
          <View>
            <Text style={[styles.title, { color: colorTokens.ink }]}>
              {title}
            </Text>
          </View>

          {step === "email" ? (
            <>
              <FormField
                label="email"
                value={email}
                onChangeText={onEmailChange}
                placeholder="you@example.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (!emailInvalid && !checking) void checkEmail();
                }}
              />

              {shownError ? <ErrorText>{shownError}</ErrorText> : null}

              <ActionButton
                label="continue"
                onPress={() => void checkEmail()}
                disabled={emailInvalid}
                busy={checking}
                tone="brand"
                shape="pill"
                accessibilityHint="Checks whether this email already has a Hoardr account"
              />
            </>
          ) : (
            <>
              <Pressable onPress={backToEmail} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.backLink}>
                <Text style={[styles.emailLine, { color: colorTokens.inkMuted }]}>
                  {email.trim().toLowerCase()} <Text style={{ color: colorTokens.ink, textDecorationLine: "underline" }}>change</Text>
                </Text>
              </Pressable>

              <FormField
                label="password"
                value={password}
                onChangeText={onPasswordChange}
                placeholder={signingUp ? "8+ characters" : "your password"}
                helper={signingUp ? "this creates your account" : undefined}
                secureTextEntry
                autoFocus
                textContentType={signingUp ? "newPassword" : "password"}
                autoComplete={signingUp ? "new-password" : "current-password"}
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (!passwordInvalid && !busy && mode) onSubmit(mode);
                }}
              />

              {shownError ? <ErrorText>{shownError}</ErrorText> : null}

              <ActionButton
                label={signingUp ? "create account" : "sign in"}
                onPress={() => {
                  if (mode) onSubmit(mode);
                }}
                disabled={passwordInvalid}
                busy={busy}
                tone="brand"
                shape="pill"
                accessibilityHint={signingUp ? "Creates your Hoardr account" : "Signs in to Hoardr"}
              />
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24 },
  stack: { width: "100%", maxWidth: 420, alignSelf: "center", gap: rhythmTokens.sectionGap },
  title: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.title.size,
    lineHeight: typeScaleTokens.title.lineHeight,
    fontWeight: "800",
    letterSpacing: -0.6
  },
  backLink: { alignSelf: "flex-start" },
  emailLine: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    letterSpacing: 0.4
  }
});
