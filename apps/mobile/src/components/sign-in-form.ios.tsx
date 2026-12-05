import { Host } from "@expo/ui";
import { Button, Form, Section, SecureField, Text, TextField, useNativeState } from "@expo/ui/swift-ui";
import {
  autocorrectionDisabled,
  background,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  keyboardType,
  scrollContentBackground,
  submitLabel,
  textContentType,
  textInputAutocapitalization,
  tint
} from "@expo/ui/swift-ui/modifiers";
import { colorTokens } from "@hoardr/brand";
import type { SignInFormProps } from "./sign-in-form";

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
  const emailState = useNativeState(email);
  const passwordState = useNativeState(password);
  const nameState = useNativeState(name);
  const invalid = busy || !email.includes("@") || password.length < 8;

  return (
    <Host style={{ flex: 1 }} useViewportSizeMeasurement colorScheme="dark" seedColor={colorTokens.freeGreen}>
      <Form modifiers={[scrollContentBackground("hidden"), background(colorTokens.background)]}>
        <Section title="Account">
          {mode === "sign-up" ? (
            <TextField
              text={nameState}
              placeholder="Name"
              onTextChange={onNameChange}
              modifiers={[textContentType("name"), textInputAutocapitalization("words"), submitLabel("next")]}
            />
          ) : null}
          <TextField
            text={emailState}
            placeholder="Email"
            onTextChange={onEmailChange}
            modifiers={[
              keyboardType("email-address"),
              textContentType("emailAddress"),
              textInputAutocapitalization("never"),
              autocorrectionDisabled(),
              submitLabel("next")
            ]}
          />
          <SecureField
            text={passwordState}
            placeholder="Password"
            onTextChange={onPasswordChange}
            modifiers={[textContentType(mode === "sign-up" ? "newPassword" : "password"), submitLabel("go")]}
          />
        </Section>
        {error ? (
          <Section>
            <Text modifiers={[foregroundStyle(colorTokens.dangerRed), font({ textStyle: "footnote" })]}>{error}</Text>
          </Section>
        ) : null}
        <Section>
          <Button
            label={busy ? "Working…" : mode === "sign-in" ? "Sign in" : "Create account"}
            onPress={onSubmit}
            modifiers={[buttonStyle("borderedProminent"), controlSize("large"), tint(colorTokens.freeGreen), disabled(invalid)]}
          />
          <Button label="Continue with Google" onPress={onGoogle} modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan), disabled(busy)]} />
          <Button
            label={mode === "sign-in" ? "Need an account? Sign up" : "Already have an account? Sign in"}
            onPress={() => onModeChange(mode === "sign-in" ? "sign-up" : "sign-in")}
            modifiers={[buttonStyle("plain"), tint(colorTokens.scanCyan)]}
          />
        </Section>
        <Section title="Proof first">
          <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" }), font({ textStyle: "footnote" })]}>
            Hoardr filters the pile before it asks for your attention. Your account keeps wants, claims, and pickup receipts in one lane-local session.
          </Text>
        </Section>
      </Form>
    </Host>
  );
}
