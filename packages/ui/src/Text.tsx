import { typeScaleTokens } from "@hoardr/brand";
import type { TextProps, TypeFamily } from "./props";
import { useColorTokens } from "./color-scheme";
import { textColors } from "./tone";

const familyMap: Record<TypeFamily, string> = {
  sans: "var(--font-hoardr-sans), Onest, system-ui, sans-serif",
  mono: '"Geist Mono", ui-monospace, monospace',
  pixel: '"VT323", monospace'
};

export function Text({ level = "body", tone = "ink", family = "sans", children }: TextProps) {
  const colors = useColorTokens();
  const step = typeScaleTokens[level];
  return (
    <span
      style={{
        color: textColors(colors)[tone],
        fontFamily: familyMap[family],
        fontSize: step.size,
        lineHeight: `${step.lineHeight}px`,
        fontWeight: step.weight,
        letterSpacing: step.tracking,
        ...(family === "mono" ? { fontVariantNumeric: "tabular-nums" } : {})
      }}
    >
      {children}
    </span>
  );
}
