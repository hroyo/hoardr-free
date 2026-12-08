import { Image, Pressable, Text, View, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";

export type AuthChooserProps = {
  mode: "sign-in" | "sign-up";
  busy: boolean;
  error?: string;
  onEmail: () => void;
  onGoogle: () => void;
  onPhone: () => void;
  phoneEnabled: boolean;
  onModeChange: (mode: "sign-in" | "sign-up") => void;
};

function AuthButton({
  label,
  onPress,
  disabled,
  primary,
  icon
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  icon?: ImageSourcePropType;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({
        minHeight: 54,
        borderRadius: radiusTokens.chip,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 22,
        backgroundColor: primary ? colorTokens.ink : colorTokens.surfaceRaised,
        borderWidth: primary ? 0 : 1,
        borderColor: colorTokens.borderSubtle,
        opacity: disabled ? 0.55 : pressed ? 0.82 : 1
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {icon ? <Image source={icon} style={{ width: 20, height: 20 }} resizeMode="contain" /> : null}
        <Text style={{ color: primary ? colorTokens.background : colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" }}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function AuthChooser({ mode, busy, error, onEmail, onGoogle, onPhone, phoneEnabled, onModeChange }: AuthChooserProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background, paddingHorizontal: 24, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 18 }}>
        <Image
          source={require("../../assets/images/raccoon-pawsup-520.webp")}
          style={{ width: 178, height: 286, marginBottom: -10 }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <View style={{ alignItems: "center", gap: 10 }}>
          <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.display.size, lineHeight: typeScaleTokens.display.lineHeight, fontWeight: "900", letterSpacing: -1.2, textAlign: "center" }}>
            free stuff,{"\n"}filtered first.
          </Text>
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight, textAlign: "center", maxWidth: 300 }}>
            one account for the things you want, the proof you receive, and the pickups you promise.
          </Text>
        </View>
      </View>

      <View style={{ gap: 12 }}>
        {error ? (
          <Text style={{ color: colorTokens.dangerRed, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, textAlign: "center" }}>
            {error}
          </Text>
        ) : null}
        <AuthButton label={busy ? "Working…" : "Continue with Google"} onPress={onGoogle} disabled={busy} primary icon={require("../../assets/images/google-icon.png")} />
        {phoneEnabled ? <AuthButton label="Continue with phone" onPress={onPhone} disabled={busy} /> : null}
        <AuthButton label={mode === "sign-up" ? "Continue with email" : "Sign in with email"} onPress={onEmail} disabled={busy} />
        <Pressable
          onPress={() => onModeChange(mode === "sign-in" ? "sign-up" : "sign-in")}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({ paddingVertical: 8, alignItems: "center", opacity: pressed || busy ? 0.55 : 1 })}
        >
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            {mode === "sign-in" ? "new here? create an account" : "already have a drop point? sign in"}
          </Text>
        </Pressable>
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight, textAlign: "center" }}>
          your session stays inside this hoardr lane. no exact porch required.
        </Text>
      </View>
    </View>
  );
}
