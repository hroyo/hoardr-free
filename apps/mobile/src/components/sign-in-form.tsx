import { ScrollView, View } from "react-native";
import { KeeperCard, Text } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "./controls";

export type SignInFormProps = {
  mode: "sign-in" | "sign-up";
  email: string;
  password: string;
  name: string;
  busy: boolean;
  error?: string;
  onModeChange: (mode: "sign-in" | "sign-up") => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onSubmit: () => void;
  onGoogle: () => void;
};

export function SignInForm({
  mode,
  email,
  password,
  name,
  busy,
  error,
  onModeChange,
  onEmailChange,
  onPasswordChange,
  onNameChange,
  onSubmit,
  onGoogle
}: SignInFormProps) {
  const invalid = busy || !email.includes("@") || password.length < 8;
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8, maxWidth: 520, width: "100%", alignSelf: "center" }}>
      <KeeperCard tone="surface" padding={5}>
        <View style={{ gap: 14 }}>
          <View style={{ gap: 4 }}>
            <Text level="headline">{mode === "sign-in" ? "Sign in" : "Create account"}</Text>
            <Text level="caption" tone="muted">
              {mode === "sign-in" ? "Your finds, wants, and pickups stay in sync." : "One account for posting, claiming, and agent alerts."}
            </Text>
          </View>
          {mode === "sign-up" ? (
            <FormField label="Name" value={name} onChangeText={onNameChange} placeholder="Name" autoCapitalize="words" textContentType="name" />
          ) : null}
          <FormField label="Email" value={email} onChangeText={onEmailChange} placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" />
          <FormField
            label="Password"
            value={password}
            onChangeText={onPasswordChange}
            placeholder="8+ characters"
            secureTextEntry
            textContentType={mode === "sign-up" ? "newPassword" : "password"}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <ActionButton label={mode === "sign-in" ? "Sign in" : "Create account"} onPress={onSubmit} disabled={invalid} busy={busy} tone="free" />
          <ActionButton label="Continue with Google" onPress={onGoogle} tone="scan" variant="outline" />
          <ActionButton
            label={mode === "sign-in" ? "Need an account? Sign up" : "Already have an account? Sign in"}
            onPress={() => onModeChange(mode === "sign-in" ? "sign-up" : "sign-in")}
            tone="scan"
            variant="plain"
          />
        </View>
      </KeeperCard>
    </ScrollView>
  );
}
