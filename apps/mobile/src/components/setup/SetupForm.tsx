import { useEffect, useState } from "react";
import { Keyboard, StyleSheet, View, useWindowDimensions } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, sizeTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { formatLocalPhoneNumber, sanitizeCountryCode } from "@/lib/phone-number";
import { ActionButton, ErrorText, FormField } from "../ui/Controls";
import { NativeBackButton } from "../ui/NativeBackButton";
import { NativeLocateButton } from "../ui/NativeLocateButton";
import { NativeRemoveButton } from "../ui/NativeRemoveButton";
import { NativePlusButton } from "../ui/NativePlusButton";
import { SetupHeader, type SetupFormProps } from "./SetupFormShared";

export type { SetupField, SetupFormProps, SetupStep } from "./SetupFormShared";
export { SetupBackdrop } from "./SetupFormShared";
export function SetupForm({
  step,
  stepIndex,
  stepCount,
  input,
  busy,
  locating,
  locationBlocked,
  canContinue,
  areas,
  error,
  phone,
  onInputChange,
  onSubmit,
  onBack,
  onUseArea,
  onSearchPlace,
  onRemoveArea,
  onOpenSettings,
  onPhoneCountryCodeChange,
  onPhoneNationalChange,
  onPhoneCodeChange,
  onPhoneResend,
  onPhoneEdit,
  onSkip
}: SetupFormProps) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const colorTokens = useColorTokens();
  const lastStep = stepIndex === stepCount - 1;
  const [manualEntry, setManualEntry] = useState(false);
  // With the keyboard up, the avoiding view already lands us above it — the
  // bottom inset would be double-counted, so swap it for a tight margin.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  // Bottom edge of the header block — reply surfaces anchor just below the
  // title instead of centering over the keyboard-shrunk container, so the
  // field never covers the question and never rides the keyboard. Seeded with
  // an estimate so the first frame doesn't flash at the top.
  const [headerBottom, setHeaderBottom] = useState(insets.top + 18 + 44 + screenHeight * 0.16 + 60);
  useEffect(() => {
    // Will* events (iOS) move the padding in sync with the keyboard
    // animation; Did* cover platforms where Will* never fires.
    const subs = [
      Keyboard.addListener("keyboardWillShow", () => setKeyboardOpen(true)),
      Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true)),
      Keyboard.addListener("keyboardWillHide", () => setKeyboardOpen(false)),
      Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false))
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const isAreaStep = step.field === "where";
  // The typed fallback is a whole second surface — same idiom as sign-in's
  // chooser ↔ email swap. A blocked permission does NOT force it: the user
  // tapped "use my location", so they stay there with the error + "open
  // settings" — manual entry is only the explicit "type a place instead" path.
  const manualSurface = isAreaStep && manualEntry;
  const isPhoneStep = step.field === "phone";
  const displayStep = manualSurface
    ? { ...step, prompt: "where exactly?" }
    : isPhoneStep && phone.codeSent
      ? { ...step, prompt: "what's the code?" }
      : step;
  const phoneInputColors = {
    color: colorTokens.ink,
    backgroundColor: colorTokens.surface,
    borderColor: colorTokens.borderSubtle
  } as const;

  const areaRows = areas.length > 0 ? (
    <View style={styles.areaRows}>
      {areas.map((area, index) => {
        const key = `${area.latitude},${area.longitude}`;
        return (
          <View
            key={key}
            style={[styles.areaRow, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle }]}
          >
            <View style={styles.areaRowInner}>
              <Text
                style={[styles.areaLabel, { color: colorTokens.ink }]}
              >
                near {area.label ?? "your area"}
              </Text>
              <NativeRemoveButton onPress={() => onRemoveArea(index)} accessibilityLabel={`remove ${area.label ?? "area"}`} />
            </View>
          </View>
        );
      })}
    </View>
  ) : null;

  return (
    <Pressable onPress={Keyboard.dismiss} accessible={false} style={styles.flex}>
      <View
        style={[styles.container, { paddingTop: insets.top + 18, paddingBottom: keyboardOpen ? 12 : insets.bottom + 20 }]}
      >
        {manualSurface || stepIndex > 0 ? (
          <View style={styles.backWrap}>
            <NativeBackButton onPress={manualSurface ? () => setManualEntry(false) : isPhoneStep && phone.codeSent ? onPhoneEdit : onBack} />
          </View>
        ) : null}
        {/* Title sits at the middle of the upper half, under the hanging
            mascot — ~16% of screen height below the top chrome. */}
        <View
          style={[styles.titleWrap, { marginTop: screenHeight * 0.16 }]}
          onLayout={(event) => setHeaderBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)}
        >
          <SetupHeader step={displayStep} stepIndex={stepIndex} stepCount={stepCount} />
        </View>

        {/* Every surface's content lives in the screen-centered overlay —
            the in-flow region is just a spacer. */}
        <View style={styles.flex} />
        <ActionButton
          label={lastStep ? "start hoarding" : "continue"}
          onPress={onSubmit}
          disabled={!canContinue}
          busy={busy}
          tone="brand"
        />
        <View
          pointerEvents="box-none"
          style={styles.overlay}
        >
          {isAreaStep && !manualSurface ? (
            // The chip straddles the screen's vertical midpoint; cards and
            // the add control flow in the lower half. box-none lets their
            // taps pass through.
            <>
              <View style={styles.locateAnchor}>
                <View style={styles.locateOffset}>
                  <NativeLocateButton
                    onPress={locationBlocked ? onOpenSettings : onUseArea}
                    busy={locating}
                    blocked={locationBlocked}
                    accessibilityLabel={locationBlocked ? "open settings" : "use my location"}
                  />
                </View>
              </View>
              <View style={styles.lowerHalf}>
                {areaRows}
                {areas.length > 0 ? (
                  <View style={styles.centerSelf}>
                    <NativePlusButton onPress={() => setManualEntry(true)} accessibilityLabel="add another place" />
                  </View>
                ) : (
                  <Pressable
                    onPress={() => setManualEntry(true)}
                    accessibilityRole="button"
                    pressScale={motionTokens.pressedScaleLink} style={styles.textLink}
                  >
                    <Text style={[styles.scanLink, { color: colorTokens.scanCyan }]}>
                      type a place instead
                    </Text>
                  </Pressable>
                )}
                {error ? <ErrorText>{error}</ErrorText> : null}
              </View>
            </>
          ) : isPhoneStep ? (
            // Anchored just below the title — the number splits into a
            // country code box + national digits, like the sign-in phone form.
            <View style={[styles.surface, { paddingTop: headerBottom + 20 }]}>
              {phone.codeSent ? (
                <>
                  <TextInput
                    value={phone.code}
                    onChangeText={(value) => onPhoneCodeChange(value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="123456"
                    placeholderTextColor={colorTokens.inkPlaceholder}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="sms-otp"
                    autoFocus
                    accessibilityLabel="Verification code"
                    style={[styles.phoneInput, phoneInputColors, { textAlign: "center", letterSpacing: 4 }]}
                  />
                  <Text style={[styles.caption, { color: colorTokens.inkMuted }]}>
                    sent to {phone.countryCode} {formatLocalPhoneNumber(phone.national)}
                  </Text>
                  <View style={styles.linkRow}>
                    <Pressable onPress={onPhoneResend} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.link}>
                      <Text style={[styles.monoLink, { color: colorTokens.scanCyan }]}>send again</Text>
                    </Pressable>
                    <Pressable onPress={onPhoneEdit} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.link}>
                      <Text style={[styles.monoLink, { color: colorTokens.scanCyan }]}>change number</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.phoneRow}>
                    <TextInput
                      value={phone.countryCode}
                      onChangeText={(value) => onPhoneCountryCodeChange(sanitizeCountryCode(value))}
                      placeholder="+1"
                      placeholderTextColor={colorTokens.inkPlaceholder}
                      keyboardType="phone-pad"
                      accessibilityLabel="Country code"
                      style={[styles.phoneInput, phoneInputColors, { width: 84, textAlign: "center" }]}
                    />
                    <TextInput
                      value={formatLocalPhoneNumber(phone.national)}
                      onChangeText={(value) => onPhoneNationalChange(value.replace(/\D/g, "").slice(0, 15))}
                      placeholder="222 123 4567"
                      placeholderTextColor={colorTokens.inkPlaceholder}
                      keyboardType="phone-pad"
                      textContentType="telephoneNumber"
                      autoComplete="tel"
                      autoFocus
                      accessibilityLabel="Phone number"
                      style={[styles.phoneInput, phoneInputColors, { flex: 1 }]}
                    />
                  </View>
                  <Text style={[styles.caption, { color: colorTokens.inkMuted }]}>
                    {phone.verified ? "already on your account" : "lets the giver reach you for the pickup — never shown to anyone"}
                  </Text>
                  <Pressable onPress={onSkip} accessibilityRole="button" pressScale={motionTokens.pressedScaleLink} style={styles.skipLink}>
                    <Text style={[styles.monoLink, { color: colorTokens.scanCyan }]}>
                      skip for now
                    </Text>
                  </Pressable>
                </>
              )}
              {error ? <ErrorText>{error}</ErrorText> : null}
            </View>
          ) : (
            // Anchored just below the title — never centered on the
            // keyboard-shrunk container, so the field can't cover the
            // question or ride the keyboard.
            <View style={[styles.surface, { paddingTop: headerBottom + 20 }]}>
              {manualSurface ? (
                <View style={styles.manualStack}>
                  <FormField
                    value={input}
                    onChangeText={onInputChange}
                    placeholder="city or region — e.g. tokyo, japan"
                    autoFocus
                    autoCapitalize="words"
                    textContentType="addressCity"
                    returnKeyType="search"
                    onSubmitEditing={onSearchPlace}
                  />
                  <ActionButton
                    label="find that place"
                    onPress={onSearchPlace}
                    disabled={busy || input.trim().length < 2}
                    busy={locating}
                    tone="muted"
                    variant="outline"
                  />
                </View>
              ) : (
                <FormField
                  value={input}
                  onChangeText={onInputChange}
                  placeholder={step.placeholder}
                  autoFocus
                  autoCapitalize={step.field === "name" ? "words" : "none"}
                  textContentType={step.field === "name" ? "name" : "none"}
                  returnKeyType={lastStep ? "send" : "next"}
                  onSubmitEditing={onSubmit}
                />
              )}
              {error ? <ErrorText>{error}</ErrorText> : null}
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 24 },
  backWrap: { marginLeft: -8 },
  titleWrap: { gap: rhythmTokens.itemGap },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  locateAnchor: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  locateOffset: { marginBottom: -(sizeTokens.touchTarget / 2) },
  lowerHalf: { flex: 1, gap: rhythmTokens.rowGap, paddingTop: sizeTokens.touchTarget / 2 + 10, paddingHorizontal: 24 },
  centerSelf: { alignSelf: "center" },
  surface: { flex: 1, gap: rhythmTokens.itemGap, paddingHorizontal: 24 },
  areaRows: { gap: rhythmTokens.markerGap },
  areaRow: {
    borderRadius: radiusTokens.control,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  areaRowInner: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.markerGap },
  areaLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    fontWeight: "700",
    flex: 1,
    textAlign: "center"
  },
  phoneInput: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    minHeight: 48
  },
  phoneRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap },
  caption: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    textAlign: "center"
  },
  linkRow: { flexDirection: "row", justifyContent: "center", gap: 22 },
  link: { paddingVertical: 8 },
  monoLink: { fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size },
  textLink: { paddingVertical: 8, alignItems: "center" },
  scanLink: { fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size },
  skipLink: { alignSelf: "center", paddingVertical: 8 },
  manualStack: { gap: rhythmTokens.rowGap }
});
