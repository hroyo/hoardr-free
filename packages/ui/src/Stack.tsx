import { spacingTokens } from "@hoardr/brand";
import type { StackProps } from "./props";

const alignMap = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;

export function Stack({ direction = "column", gap = 3, padding, align = "stretch", children }: StackProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: direction,
        gap: spacingTokens[gap],
        alignItems: alignMap[align],
        ...(padding !== undefined ? { padding: spacingTokens[padding] } : {})
      }}
    >
      {children}
    </div>
  );
}
