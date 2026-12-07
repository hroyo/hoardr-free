import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "./controls";

export type SignInFormProps = {
  mode: "sign-in" | "sign-up";
  email: string;
  password: string;
  busy: boolean;
  error?: string;
  onModeChange: (mode: "sign-in" | "sign-up") => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
  onGoogle: () => void;
};

export function SignInForm({
  mode,
  email,
  password,
  busy,
  error,
  onModeChange,
  onEmailChange,
  onPasswordChange,
  onSubmit,
  onGoogle
}: SignInFormProps) {
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const invalid = busy || !email.includes("@") || password.length < 8;
  const signingUp = mode === "sign-up";

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, paddingBottom: insets.bottom + 24 }}
      >
        <View style={{ width: "100%", maxWidth: 420, alignSelf: "center", gap: 28 }}>
          <View style={{ gap: 8 }}>
            <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.6 }}>
              {signingUp ? "your drop point." : "back to the pile."}
            </Text>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
              {signingUp ? "one account for wants, claims, and pickup receipts." : "your wants, claims, and pickup receipts stay tied to this account."}
            </Text>
          </View>

          <View style={{ gap: 16 }}>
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
              returnKeyType="next"
            />
            <FormField
              label="password"
              value={password}
              onChangeText={onPasswordChange}
              placeholder={signingUp ? "8+ characters" : "your password"}
              secureTextEntry
              textContentType={signingUp ? "newPassword" : "password"}
              autoComplete={signingUp ? "new-password" : "current-password"}
              returnKeyType="go"
              onSubmitEditing={onSubmit}
            />
          </View>

          {error ? <ErrorText>{error}</ErrorText> : null}

          <View style={{ gap: 14 }}>
            <ActionButton
              label={signingUp ? "create account" : "sign in"}
              onPress={onSubmit}
              disabled={invalid}
              busy={busy}
              tone="brand"
              accessibilityHint={signingUp ? "Creates your Hoardr account" : "Signs in to Hoardr"}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, height: 1, backgroundColor: colorTokens.borderSubtle }} />
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                or
              </Text>
              <View style={{ flex: 1, height: 1, backgroundColor: colorTokens.borderSubtle }} />
            </View>
            <Pressable
              onPress={onGoogle}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => ({
                minHeight: 52,
                borderRadius: radiusTokens.control,
                borderWidth: 1,
                borderColor: colorTokens.borderSubtle,
                backgroundColor: colorTokens.surfaceRaised,
                alignItems: "center",
                justifyContent: "center",
                opacity: busy ? 0.45 : pressed ? 0.78 : 1
              })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Image source={require("../../assets/images/google-icon.png")} style={{ width: 19, height: 19 }} resizeMode="contain" />
                <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>
                  continue with google
                </Text>
              </View>
            </Pressable>
          </View>

          <Pressable
            onPress={() => onModeChange(signingUp ? "sign-in" : "sign-up")}
            accessibilityRole="button"
            style={({ pressed }) => ({ alignSelf: "center", paddingVertical: 8, opacity: pressed ? 0.62 : 1 })}
          >
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size }}>
              {signingUp ? "already have one? " : "need an account? "}
              <Text style={{ color: colorTokens.ink, fontWeight: "800", textDecorationLine: "underline" }}>
                {signingUp ? "sign in" : "sign up"}
              </Text>
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
