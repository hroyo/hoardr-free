import { useEffect, useMemo, useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming
} from "react-native-reanimated";
import { SymbolView } from "expo-symbols";
import { fontFamilyTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

const GIVEAWAY_ITEM_EMOJIS = [
  "🖼️", "🎹", "🐈", "🐕", "🐇", "🛋️", "🪑", "📚", "🪴", "👕", "🧸", "🚲", "📺", "🖥️", "👟", "🧺", "📦", "🎸",
  "🛴", "🛏️", "🪞", "💡", "🎒", "🧳", "👗", "🧥", "🎲", "🧩", "🏀", "⛺", "🛼", "🥾", "🐹", "🦜"
];

type BubbleSpec = {
  size: number;
  endXRatio: number;
  phase0: number;
  wobbleAmp: number;
  wobbleFreq: number;
  wobblePhase: number;
  duration: number;
  depth: "near" | "mid" | "far";
};

const BUBBLE_SPECS: BubbleSpec[] = [
  { size: 96, depth: "near", endXRatio: 0.16, phase0: 0.12, wobbleAmp: 14, wobbleFreq: 1.6, wobblePhase: 0.4, duration: 9200 },
  { size: 84, depth: "near", endXRatio: 0.84, phase0: 0.38, wobbleAmp: 16, wobbleFreq: 1.3, wobblePhase: 2.1, duration: 8400 },
  { size: 72, depth: "near", endXRatio: 0.34, phase0: 0.66, wobbleAmp: 10, wobbleFreq: 1.9, wobblePhase: 4.0, duration: 8800 },
  { size: 62, depth: "near", endXRatio: 0.66, phase0: 0.9, wobbleAmp: 12, wobbleFreq: 1.5, wobblePhase: 1.2, duration: 9600 },
  { size: 52, depth: "mid", endXRatio: 0.06, phase0: 0.25, wobbleAmp: 9, wobbleFreq: 2.1, wobblePhase: 0.9, duration: 7800 },
  { size: 46, depth: "mid", endXRatio: 0.5, phase0: 0.5, wobbleAmp: 8, wobbleFreq: 1.7, wobblePhase: 3.3, duration: 7400 },
  { size: 42, depth: "mid", endXRatio: 0.93, phase0: 0.78, wobbleAmp: 7, wobbleFreq: 2.4, wobblePhase: 5.1, duration: 8000 },
  { size: 38, depth: "mid", endXRatio: 0.28, phase0: 0.05, wobbleAmp: 8, wobbleFreq: 2.0, wobblePhase: 2.7, duration: 7200 },
  { size: 28, depth: "far", endXRatio: 0.02, phase0: 0.3, wobbleAmp: 5, wobbleFreq: 2.8, wobblePhase: 1.5, duration: 6600 },
  { size: 24, depth: "far", endXRatio: 0.44, phase0: 0.55, wobbleAmp: 6, wobbleFreq: 2.2, wobblePhase: 3.8, duration: 6800 },
  { size: 20, depth: "far", endXRatio: 0.6, phase0: 0.82, wobbleAmp: 5, wobbleFreq: 3.0, wobblePhase: 0.2, duration: 6400 },
  { size: 18, depth: "far", endXRatio: 0.97, phase0: 0.14, wobbleAmp: 4, wobbleFreq: 2.6, wobblePhase: 4.6, duration: 7000 },
  { size: 16, depth: "far", endXRatio: 0.13, phase0: 0.48, wobbleAmp: 5, wobbleFreq: 3.2, wobblePhase: 2.4, duration: 6200 },
  { size: 14, depth: "far", endXRatio: 0.73, phase0: 0.72, wobbleAmp: 4, wobbleFreq: 2.9, wobblePhase: 5.8, duration: 6600 }
];

const DEPTH_OPACITY = { near: 1, mid: 0.78, far: 0.5 } as const;

function RisingBubble({
  spec,
  emoji,
  width,
  emitterX,
  emitterY,
  rise
}: {
  spec: BubbleSpec;
  emoji: string;
  width: number;
  emitterX: number;
  emitterY: number;
  rise: number;
}) {
  const colorTokens = useColorTokens();
  const reduced = useReducedMotion();
  const progress = useSharedValue(spec.phase0);

  useEffect(() => {
    if (reduced) return;
    progress.set(withRepeat(withTiming(spec.phase0 + 1, { duration: spec.duration, easing: Easing.linear }), -1, false));
  }, [progress, reduced, spec]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get() % 1;
    const drift = (spec.endXRatio * width - emitterX) * p;
    const wobble = Math.sin(p * Math.PI * 2 * spec.wobbleFreq + spec.wobblePhase) * spec.wobbleAmp;
    return {
      opacity: DEPTH_OPACITY[spec.depth] * interpolate(p, [0, 0.12, 0.8, 0.96], [0, 1, 1, 0], "clamp"),
      transform: [
        { translateX: drift + wobble },
        { translateY: -rise * p },
        { scale: interpolate(p, [0, 0.15], [0.45, 1], "clamp") }
      ]
    };
  });

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: emitterX - spec.size / 2,
          top: emitterY - spec.size / 2,
          width: spec.size,
          height: spec.size
        },
        animatedStyle
      ]}
    >
      <View
        style={{
          flex: 1,
          borderRadius: spec.size / 2,
          backgroundColor: colorTokens.surfaceRaised,
          borderWidth: 1,
          borderColor: colorTokens.borderSubtle,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden"
        }}
      >
        <View
          style={{
            position: "absolute",
            top: spec.size * 0.08,
            left: spec.size * 0.14,
            width: spec.size * 0.5,
            height: spec.size * 0.24,
            borderRadius: spec.size * 0.12,
            backgroundColor: colorTokens.ink,
            opacity: 0.1,
            transform: [{ rotate: "-24deg" }]
          }}
        />
        <Text style={{ fontSize: spec.size * 0.5, lineHeight: spec.size * 0.62 }}>{emoji}</Text>
      </View>
    </Animated.View>
  );
}

function EmitterOrb({ x, y }: { x: number; y: number }) {
  const colorTokens = useColorTokens();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  const size = 58;

  useEffect(() => {
    if (reduced) return;
    pulse.set(withRepeat(withTiming(1.07, { duration: 1500, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [pulse, reduced]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colorTokens.surfaceRaised,
          borderWidth: 1,
          borderColor: colorTokens.borderSubtle,
          alignItems: "center",
          justifyContent: "center"
        },
        style
      ]}
    >
      <View
        style={{
          position: "absolute",
          width: size + 30,
          height: size + 30,
          borderRadius: (size + 30) / 2,
          backgroundColor: colorTokens.scanCyan,
          opacity: 0.07
        }}
      />
      <SymbolView
        name={{ ios: "viewfinder" }}
        size={22}
        tintColor={colorTokens.scanCyan}
        fallback={<Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: 18 }}>◉</Text>}
      />
    </Animated.View>
  );
}

export function AuthBubbleField() {
  const [area, setArea] = useState<{ width: number; height: number }>();
  const emojis = useMemo(() => {
    const pool = [...GIVEAWAY_ITEM_EMOJIS];
    return BUBBLE_SPECS.map(() => {
      const [emoji] = pool.splice(Math.floor(Math.random() * pool.length), 1);
      return emoji ?? "📦";
    });
  }, []);

  const emitterX = (area?.width ?? 0) / 2;
  const emitterY = (area?.height ?? 0) * 0.94;
  const rise = (area?.height ?? 0) * 1.04;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flex: 1, overflow: "hidden" }}
      onLayout={(event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setArea((previous) => (previous?.width === width && previous.height === height ? previous : { width, height }));
      }}
    >
      {area && area.height > 0 ? (
        <>
          {BUBBLE_SPECS.map((spec, index) => (
            <RisingBubble
              key={index}
              spec={spec}
              emoji={emojis[index] ?? "📦"}
              width={area.width}
              emitterX={emitterX}
              emitterY={emitterY}
              rise={rise}
            />
          ))}
          <EmitterOrb x={emitterX} y={emitterY} />
        </>
      ) : null}
    </View>
  );
}
