import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { formatLocalPhoneNumber, isValidE164PhoneNumber, normalizePhoneNumberInput, sanitizeCountryCode } from "@/lib/phone-number";
import { ActionButton, ErrorText } from "../ui/Controls";
import { NativeBackButton } from "../ui/NativeBackButton";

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
  const inputColors = {
    borderColor: colorTokens.borderSubtle,
    backgroundColor: colorTokens.surfaceRaised,
    color: colorTokens.ink
  } as const;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <View style={[styles.backRow, { paddingTop: insets.top + 8 }]}>
        <NativeBackButton onPress={onBack} />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
      >
        <View style={styles.formStack}>
          <View style={[styles.iconTile, { backgroundColor: colorTokens.surfaceRaised }]}>
            <SymbolView
              name={{ ios: "phone.fill" }}
              size={27}
              tintColor={colorTokens.scanCyan}
              fallback={<Text style={{ color: colorTokens.scanCyan, fontSize: 27 /* tokens:allow — icon fallback glyph, not type-scale text */ }}>☎</Text>}
            />
          </View>

          <View style={styles.titleStack}>
            <Text style={[styles.title, { color: colorTokens.ink }]}>
              {codeSent ? "what's the code" : "what's your phone number"}
            </Text>
            <Text style={[styles.subtitle, { color: colorTokens.inkMuted }]}>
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
              style={[styles.input, inputColors, { width: 220, textAlign: "center", fontSize: 24 /* tokens:allow — OTP digit input furniture, not type-scale text */ }]}
            />
          ) : (
            <View style={styles.phoneRow}>
              <TextInput
                value={countryCode}
                onChangeText={(value) => onCountryCodeChange(sanitizeCountryCode(value))}
                placeholder="+1"
                placeholderTextColor={colorTokens.inkPlaceholder}
                keyboardType="phone-pad"
                editable={!busy}
                accessibilityLabel="Country code"
                style={[styles.input, inputColors, { width: 92, textAlign: "center", paddingHorizontal: 10 }]}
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
                style={[styles.input, inputColors, { flex: 1 }]}
              />
            </View>
          )}

          {error ? <ErrorText>{error}</ErrorText> : null}

          {codeSent ? (
            <View style={styles.verifyStack}>
              <ActionButton label="verify" onPress={onVerify} disabled={!canVerify} busy={busy} tone="brand" shape="pill" />
              <View style={styles.linkRow}>
                <Pressable onPress={onSendCode} disabled={!canSend || busy} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.link}>
                  <Text style={[styles.linkText, { color: colorTokens.inkMuted }]}>send again</Text>
                </Pressable>
                <Pressable onPress={onEditPhoneNumber} disabled={busy} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.link}>
                  <Text style={[styles.linkText, { color: colorTokens.inkMuted }]}>change number</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.sendWrap}>
              <ActionButton label="send code" onPress={onSendCode} disabled={!canSend} busy={busy} tone="brand" shape="pill" />
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backRow: { paddingHorizontal: 18 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 28 },
  formStack: {
    flex: 1,
    width: "100%",
    maxWidth: 380,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: rhythmTokens.sectionGap,
    paddingTop: 72
  },
  iconTile: {
    width: 66,
    height: 66,
    borderRadius: radiusTokens.card,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-6deg" }]
  },
  titleStack: { alignItems: "center", gap: rhythmTokens.markerGap },
  title: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: 24, /* tokens:allow — OTP digit input furniture, not type-scale text */
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: -0.4,
    textAlign: "center"
  },
  subtitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight,
    textAlign: "center"
  },
  input: {
    minHeight: 56,
    borderRadius: radiusTokens.chip,
    borderCurve: "continuous",
    borderWidth: 1,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: 20, /* tokens:allow — phone digit input furniture, not type-scale text */
    fontWeight: "700",
    paddingHorizontal: 20
  },
  phoneRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap, width: "100%", maxWidth: 340 },
  verifyStack: { width: "100%", gap: rhythmTokens.itemGap, marginTop: "auto" },
  linkRow: { flexDirection: "row", justifyContent: "center", gap: 22 },
  link: { paddingVertical: 8 },
  linkText: { fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" },
  sendWrap: { width: "100%", marginTop: "auto" }
});
