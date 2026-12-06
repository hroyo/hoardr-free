import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { KeeperCard, Text } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "./controls";

export type PhoneAuthFormProps = {
  phoneNumber: string;
  code: string;
  codeSent: boolean;
  busy: boolean;
  error?: string;
  onPhoneNumberChange: (value: string) => void;
  onCodeChange: (value: string) => void;
  onSendCode: () => void;
  onVerify: () => void;
  onEditPhoneNumber: () => void;
};

export function PhoneAuthForm({
  phoneNumber,
  code,
  codeSent,
  busy,
  error,
  onPhoneNumberChange,
  onCodeChange,
  onSendCode,
  onVerify,
  onEditPhoneNumber
}: PhoneAuthFormProps) {
  const canSend = !busy && phoneNumber.trim().length >= 10;
  const canVerify = !busy && /^\d{4,10}$/.test(code.trim());

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 8, maxWidth: 520, width: "100%", alignSelf: "center", flexGrow: 1, justifyContent: "center" }}>
        <KeeperCard tone="surface" padding={5}>
          <View style={{ gap: 14 }}>
            <View style={{ gap: 4 }}>
              <Text level="headline">phone, optionally.</Text>
              <Text level="caption" tone="muted">
                useful when a pickup needs coordination. email and google still work.
              </Text>
            </View>

            <FormField
              label="Phone number"
              value={phoneNumber}
              onChangeText={onPhoneNumberChange}
              placeholder="+1 415 555 2671"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              editable={!busy && !codeSent}
              helper="use your normal mobile number. international numbers need the country code."
            />

            {codeSent ? (
              <FormField
                label="Verification code"
                value={code}
                onChangeText={(value) => onCodeChange(value.replace(/\D/g, "").slice(0, 10))}
                placeholder="123456"
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                editable={!busy}
                helper={`code sent to ${phoneNumber}. it expires shortly.`}
              />
            ) : null}

            {error ? <ErrorText>{error}</ErrorText> : null}

            {codeSent ? (
              <>
                <ActionButton label="Verify and continue" onPress={onVerify} disabled={!canVerify} busy={busy} tone="free" />
                <ActionButton label="Send a new code" onPress={onSendCode} disabled={!canSend} tone="scan" variant="outline" />
                <ActionButton label="Change phone number" onPress={onEditPhoneNumber} disabled={busy} tone="scan" variant="plain" />
              </>
            ) : (
              <ActionButton label="Text me a code" onPress={onSendCode} disabled={!canSend} busy={busy} tone="free" />
            )}

            <Text level="caption" tone="muted">
              phone sign-in is passwordless and optional. verification creates or opens the account attached to that number.
            </Text>
          </View>
        </KeeperCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
