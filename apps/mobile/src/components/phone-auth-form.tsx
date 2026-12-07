import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { isValidE164PhoneNumber, normalizePhoneNumberInput } from "@/lib/phone-number";
import { ActionButton, ErrorText } from "./controls";

export type PhoneAuthFormProps = {
  phoneNumber: string;
  countryCode: string;
  code: string;
  codeSent: boolean;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onCountryCodeChange: (value: string) => void;
  onPhoneNumberChange: (value: string) => void;
  onCodeChange: (value: string) => void;
  onSendCode: () => void;
  onVerify: () => void;
  onEditPhoneNumber: () => void;
};

function formatLocalPhoneNumber(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 15);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

function sanitizeCountryCode(value: string): string {
  return `+${value.replace(/\D/g, "").slice(0, 4)}`;
}

export function PhoneAuthForm({
  phoneNumber,
  countryCode,
  code,
  codeSent,
  busy,
  error,
  onBack,
  onCountryCodeChange,
  onPhoneNumberChange,
  onCodeChange,
  onSendCode,
  onVerify,
  onEditPhoneNumber
}: PhoneAuthFormProps) {
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  const fullPhoneNumber = normalizePhoneNumberInput(`${countryCode}${phoneNumber}`);
  const canSend = !busy && isValidE164PhoneNumber(fullPhoneNumber);
  const canVerify = !busy && /^\d{4,10}$/.test(code.trim());
  const displayPhoneNumber = formatLocalPhoneNumber(phoneNumber);
  const inputStyle = {
    minHeight: 56,
    borderRadius: radiusTokens.chip,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colorTokens.borderSubtle,
    backgroundColor: colorTokens.surfaceRaised,
    color: colorTokens.ink,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: 20,
    fontWeight: "600",
    paddingHorizontal: 20
  } as const;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colorTokens.background }} behavior="padding">
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 18 }}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={10}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colorTokens.surfaceRaised,
            opacity: pressed ? 0.7 : 1
          })}
        >
          <Text style={{ color: colorTokens.ink, fontSize: 30, lineHeight: 32, marginLeft: -2 }}>‹</Text>
        </Pressable>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 28, paddingBottom: insets.bottom + 28 }}
      >
        <View style={{ flex: 1, width: "100%", maxWidth: 380, alignSelf: "center", alignItems: "center", justifyContent: "flex-start", gap: 26, paddingTop: 72 }}>
          <View
            style={{
              width: 66,
              height: 66,
              borderRadius: 20,
              borderCurve: "continuous",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: colorTokens.surfaceRaised,
              transform: [{ rotate: "-6deg" }]
            }}
          >
            <SymbolView
              name={{ ios: "phone.fill" }}
              size={27}
              tintColor={colorTokens.scanCyan}
              fallback={<Text style={{ color: colorTokens.scanCyan, fontSize: 27 }}>☎</Text>}
            />
          </View>

          <View style={{ alignItems: "center", gap: 8 }}>
            <Text
              style={{
                color: colorTokens.ink,
                fontFamily: fontFamilyTokens.brandSans,
                fontSize: 24,
                lineHeight: 30,
                fontWeight: "800",
                letterSpacing: -0.4,
                textAlign: "center"
              }}
            >
              {codeSent ? "what's the code" : "what's your phone number"}
            </Text>
            <Text
              style={{
                color: colorTokens.inkMuted,
                fontFamily: fontFamilyTokens.brandSans,
                fontSize: typeScaleTokens.body.size,
                lineHeight: typeScaleTokens.body.lineHeight,
                textAlign: "center"
              }}
            >
              {codeSent ? `sent to ${countryCode} ${displayPhoneNumber}` : "we'll text you a code to verify it"}
            </Text>
          </View>

          {codeSent ? (
            <TextInput
              value={code}
              onChangeText={(value) => onCodeChange(value.replace(/\D/g, "").slice(0, 10))}
              placeholder="123456"
              placeholderTextColor={colorTokens.inkPlaceholder}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              autoFocus
              editable={!busy}
              accessibilityLabel="Verification code"
              style={{ ...inputStyle, width: 220, textAlign: "center", fontSize: 24 }}
            />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, width: "100%", maxWidth: 340 }}>
              <TextInput
                value={countryCode}
                onChangeText={(value) => onCountryCodeChange(sanitizeCountryCode(value))}
                placeholder="+1"
                placeholderTextColor={colorTokens.inkPlaceholder}
                keyboardType="phone-pad"
                editable={!busy}
                accessibilityLabel="Country code"
                style={{ ...inputStyle, width: 92, textAlign: "center", paddingHorizontal: 10 }}
              />
              <TextInput
                value={displayPhoneNumber}
                onChangeText={(value) => onPhoneNumberChange(value.replace(/\D/g, "").slice(0, 15))}
                placeholder="222 123 4567"
                placeholderTextColor={colorTokens.inkPlaceholder}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                autoFocus
                editable={!busy}
                accessibilityLabel="Phone number"
                style={{ ...inputStyle, flex: 1 }}
              />
            </View>
          )}

          {error ? <ErrorText>{error}</ErrorText> : null}

          {codeSent ? (
            <View style={{ width: "100%", gap: 14, marginTop: "auto" }}>
              <ActionButton label="verify" onPress={onVerify} disabled={!canVerify} busy={busy} tone="brand" />
              <View style={{ flexDirection: "row", justifyContent: "center", gap: 22 }}>
                <Pressable onPress={onSendCode} disabled={!canSend || busy} accessibilityRole="button" style={({ pressed }) => ({ paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" }}>send again</Text>
                </Pressable>
                <Pressable onPress={onEditPhoneNumber} disabled={busy} accessibilityRole="button" style={({ pressed }) => ({ paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" }}>change number</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ width: "100%", marginTop: "auto" }}>
              <ActionButton label="send code" onPress={onSendCode} disabled={!canSend} busy={busy} tone="brand" />
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
