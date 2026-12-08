import { Image, Linking, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { AuthItemPile } from "@/components/auth-item-pile";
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
      style={({ pressed }) => ({
        minHeight: 54,
        borderRadius: radiusTokens.control,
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
        {icon}
        <Text style={{ color: primary ? colorTokens.background : colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, fontWeight: "700" }}>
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
    <View style={{ flex: 1, backgroundColor: colorTokens.background, paddingHorizontal: 24, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }}>
      <View style={{ flex: 1 }}>
        <AuthItemPile />
      </View>

      <View style={{ gap: 12 }}>
        {error ? (
          <Text style={{ color: colorTokens.dangerRed, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, textAlign: "center" }}>
            {error}
          </Text>
        ) : null}
        <AuthButton
          label={busy ? "Working…" : "Continue with Google"}
          onPress={onGoogle}
          disabled={busy}
          primary
          icon={<Image source={require("../../assets/images/google-icon.png")} style={{ width: 20, height: 20 }} resizeMode="contain" />}
        />
        {appleEnabled ? (
          <AuthButton
            label="Continue with Apple"
            onPress={onApple}
            disabled={busy}
            primary
            icon={<SymbolView name={{ ios: "applelogo" }} size={18} tintColor={colorTokens.background} fallback={<View style={{ width: 18, height: 18 }} />} />}
          />
        ) : null}
        {phoneEnabled ? (
          <AuthButton label="Continue with phone number" onPress={onPhone} disabled={busy} />
        ) : null}
        <Pressable
          onPress={onEmail}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({ paddingVertical: 8, alignItems: "center", opacity: pressed || busy ? 0.55 : 1 })}
        >
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            use email instead
          </Text>
        </Pressable>
        <Text
          style={{
            marginTop: 4,
            textAlign: "center",
            color: colorTokens.inkMuted,
            fontFamily: fontFamilyTokens.brandSans,
            fontSize: typeScaleTokens.caption.size,
            lineHeight: typeScaleTokens.caption.size * 1.5
          }}
        >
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
