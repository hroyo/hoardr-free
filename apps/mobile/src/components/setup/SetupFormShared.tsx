import { useEffect, useState } from "react";
import { StyleSheet, View, type ImageSourcePropType } from "react-native";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { fontFamilyTokens, motionTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import type { DeviceArea } from "@/lib/device-location-shared";

export type SetupField = "what" | "where" | "name" | "phone";

export type SetupStep = {
  field: SetupField;
  prompt: string;
  placeholder: string;
};

export type SetupFormProps = {
  step: SetupStep;
  stepIndex: number;
  stepCount: number;
  input: string;
  busy: boolean;
  locating: boolean;
  locationBlocked: boolean;
  canContinue: boolean;
  /** Confirmed areas — the where step collects several (second home, a
   * friend's city); each renders as a removable "near X" row. */
  areas: DeviceArea[];
  error?: string;
  /** Phone-step state — country code + national digits, plus the OTP phase
   * when a fresh number has to be bound to the account. `verified` means the
   * entered number already matches the account's stored one, so continue
   * skips the code round-trip. */
  phone: {
    countryCode: string;
    national: string;
    code: string;
    codeSent: boolean;
    verified: boolean;
  };
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  onUseArea: () => void;
  onSearchPlace: () => void;
  onRemoveArea: (index: number) => void;
  onOpenSettings: () => void;
  onPhoneCountryCodeChange: (value: string) => void;
  onPhoneNationalChange: (value: string) => void;
  onPhoneCodeChange: (value: string) => void;
  onPhoneResend: () => void;
  onPhoneEdit: () => void;
  onSkip: () => void;
};

/** Hoardr reacts per question — reaching for the want, sniffing out the
 * neighborhood, waving for the name ask. Same asset set as the guest
 * onboarding theater. */
type Pose = {
  source: ImageSourcePropType;
  aspect: number;
  width: number;
  /** "bottom" grounds the mascot at the screen edge, "top" hangs it from
   * the top edge (sink = px past the edge in that direction); "inline"
   * parks it flush on the step's primary action (overlap = px the action
   * tucks up into the frame's transparent tail). */
  placement: "bottom" | "top" | "inline";
  sink?: number;
  rotateDeg?: number;
  overlap?: number;
};

const POSES: Record<SetupField, Pose> = {
  what: { source: require("@/assets/images/raccoon-pawsup-520.webp"), aspect: 888 / 520, width: 210, placement: "bottom", sink: 60 },
  where: { source: require("@/assets/images/raccoon-upside-down-face-520.webp"), aspect: 258 / 520, width: 380, placement: "top", sink: 40 },
  name: { source: require("@/assets/images/raccoon-upside-down-face-520.webp"), aspect: 258 / 520, width: 380, placement: "top", sink: 40 },
  phone: { source: require("@/assets/images/raccoon-upside-down-face-520.webp"), aspect: 258 / 520, width: 380, placement: "top", sink: 40 }
};

/** The raccoon speaks each question — same cadence as the onboarding
 * typewriter lines. */
function TypedLine({ text }: { text: string }) {
  const colorTokens = useColorTokens();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(text.length);

  useEffect(() => {
    if (reduced) {
      setShown(text.length);
      return;
    }
    let current = 0;
    setShown(0);
    const interval = setInterval(() => {
      current += 2;
      if (current >= text.length) {
        setShown(text.length);
        clearInterval(interval);
        return;
      }
      setShown(current);
    }, 24);
    return () => clearInterval(interval);
  }, [text, reduced]);

  const textStyle = [styles.typedLine, { color: colorTokens.ink }];

  return (
    <View>
      <Text accessible={false} style={[textStyle, { opacity: 0 }]}>{text}</Text>
      <Text style={[textStyle, styles.typedLineOverlay]}>
        {text.slice(0, shown)}
        {!reduced && shown < text.length ? <Text style={{ color: colorTokens.scanCyan }}>▍</Text> : null}
      </Text>
    </View>
  );
}

/** The mascot lives behind the content, grounded on the bottom edge like
 * the guest onboarding theater — never an inline header image. Rendered by
 * the screen outside the keyboard-avoiding container so it stays pinned to
 * the real screen bottom instead of riding the keyboard up. */
export function SetupBackdrop({ field }: { field: SetupField }) {
  const pose = POSES[field];
  if (pose.placement === "inline") return null;
  const top = pose.placement === "top";
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.backdrop, top ? styles.backdropTop : styles.backdropBottom]}
    >
      <Animated.Image
        source={pose.source}
        // Sinking past the screen edge crops the frame's transparent tail —
        // the raccoon reads as peeking in from off-screen, not floating.
        style={[
          { width: pose.width, height: pose.width * pose.aspect },
          { transform: [{ translateY: top ? -(pose.sink ?? 0) : (pose.sink ?? 0) }, { rotate: `${pose.rotateDeg ?? 0}deg` }] }
        ]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/** Inline mascot — rendered inside the reply controls, flush on top of the
 * primary action with zero spacing; `overlap` tucks the action up into the
 * frame's transparent tail so the visible art touches it. The action draws
 * in front of the image, and the image never intercepts touches. */
export function SetupMascot({ field }: { field: SetupField }) {
  const reduced = useReducedMotion();
  const pose = POSES[field];
  if (pose.placement !== "inline") return null;
  return (
    <Animated.Image
      key={field}
      pointerEvents="none"
      entering={reduced ? undefined : FadeIn.duration(motionTokens.baseMs)}
      source={pose.source}
      style={[
        styles.mascotInline,
        { width: pose.width, height: pose.width * pose.aspect, marginBottom: -(pose.overlap ?? 0), transform: [{ rotate: `${pose.rotateDeg ?? 0}deg` }] }
      ]}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

/** The exchange so far: the machine counter, your prior answers replayed as
 * quiet mono lines, then the raccoon's current question typed out. */
export function SetupHeader({
  step
}: {
  step: SetupStep;
  stepIndex: number;
  stepCount: number;
}) {
  return (
    <View style={styles.headerStack}>
      <TypedLine text={step.prompt} />
    </View>
  );
}

const styles = StyleSheet.create({
  typedLine: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.title.size,
    lineHeight: typeScaleTokens.title.lineHeight,
    fontWeight: "800",
    textAlign: "center"
  },
  typedLineOverlay: { position: "absolute", top: 0, left: 0, right: 0 },
  backdrop: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  backdropTop: { top: 0 },
  backdropBottom: { bottom: 0 },
  mascotInline: { alignSelf: "center" },
  headerStack: { alignItems: "center", gap: rhythmTokens.cardGap }
});

export { };
