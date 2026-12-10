import { Image, Linking, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { AuthItemPile } from "@/components/auth/AuthItemPile";
import type { ReactNode } from "react";

export type AuthChooserProps = {
  busy: boolean;
  error?: string;
  onEmail: () => void;
  onGoogle: () => void;
  onPhone: () => void;
  onApple: () => void;
  phoneEnabled: boolean;
  appleEnabled: boolean;
};

function webBaseUrl(): string | undefined {
  const match = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").match(/^(https?:\/\/)api\.(.+?)\/?$/);
  return match ? `${match[1]}${match[2]}` : undefined;
}

function openLegalPage(path: string) {
  const base = webBaseUrl();
  if (base) void Linking.openURL(`${base}${path}`);
}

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
  icon?: ReactNode;
}) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      pressScale={motionTokens.pressedScaleCard}
      style={[
        styles.authButton,
        {
          backgroundColor: primary ? colorTokens.ink : colorTokens.surfaceRaised,
          borderWidth: primary ? 0 : 1,
          borderColor: colorTokens.borderSubtle,
          opacity: disabled ? motionTokens.disabledOpacity : 1
        }
      ]}
    >
      <View style={styles.authButtonInner}>
        {icon}
        <Text style={[styles.authButtonLabel, { color: primary ? colorTokens.background : colorTokens.ink }]}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function AuthChooser({ busy, error, onEmail, onGoogle, onPhone, onApple, phoneEnabled, appleEnabled }: AuthChooserProps) {
  const insets = useSafeAreaInsets();
  const colorTokens = useColorTokens();
  return (
    <View style={[styles.root, { backgroundColor: colorTokens.background, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }]}>
      <View style={styles.flex}>
        <AuthItemPile />
      </View>

      <View style={styles.buttonStack}>
        {error ? (
          <Text style={[styles.error, { color: colorTokens.dangerRed }]}>
            {error}
          </Text>
        ) : null}
        <AuthButton
          label={busy ? "Working…" : "Continue with Google"}
          onPress={onGoogle}
          disabled={busy}
          primary
          icon={<Image source={require("@/assets/images/google-icon.png")} style={styles.googleIcon} resizeMode="contain" />}
        />
        {appleEnabled ? (
          <AuthButton
            label="Continue with Apple"
            onPress={onApple}
            disabled={busy}
            primary
            icon={<SymbolView name={{ ios: "applelogo" }} size={18} tintColor={colorTokens.background} fallback={<View style={styles.appleIconFallback} />} />}
          />
        ) : null}
        {phoneEnabled ? (
          <AuthButton label="Continue with phone number" onPress={onPhone} disabled={busy} />
        ) : null}
        <Pressable
          onPress={onEmail}
          disabled={busy}
          accessibilityRole="button"
          pressScale={motionTokens.pressedScaleLink} style={styles.emailLink}
        >
          <Text style={[styles.emailLinkText, { color: colorTokens.scanCyan }]}>
            use email instead
          </Text>
        </Pressable>
        <Text style={[styles.legal, { color: colorTokens.inkMuted }]}>
          By continuing, you agree to our{" "}
          <Text style={{ color: colorTokens.ink, textDecorationLine: "underline" }} onPress={() => openLegalPage("/terms")}>
            Terms of Service
          </Text>
          {" "}and acknowledge our{" "}
          <Text style={{ color: colorTokens.ink, textDecorationLine: "underline" }} onPress={() => openLegalPage("/privacy")}>
            Privacy Policy
          </Text>
          .
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  authButton: {
    minHeight: 54,
    borderRadius: radiusTokens.control,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22
  },
  authButtonInner: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap },
  authButtonLabel: { fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" },
  root: { flex: 1, paddingHorizontal: 24 },
  flex: { flex: 1 },
  buttonStack: { gap: rhythmTokens.cardGap },
  error: { fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, textAlign: "center" },
  emailLink: { paddingVertical: 8, alignItems: "center" },
  emailLinkText: { fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size },
  googleIcon: { width: 20, height: 20 },
  appleIconFallback: { width: 18, height: 18 },
  legal: {
    marginTop: 4,
    textAlign: "center",
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.size * 1.5
  }
});
