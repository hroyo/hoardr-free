import type { spacingTokens } from "@hoardr/brand";
import type { ReactNode } from "react";

// Props expose token names, never raw values — callers cannot express
// off-token color/spacing without leaving the prop vocabulary.
export type SpacingKey = keyof typeof spacingTokens;
export type SurfaceTone = "surface" | "raised";
export type AccentTone = "keeper" | "free" | "scan" | "danger" | "brand";
export type ChipTone = AccentTone | "muted";

export interface StackProps {
  direction?: "column" | "row";
  gap?: SpacingKey;
  padding?: SpacingKey;
  align?: "start" | "center" | "end" | "stretch";
  children?: ReactNode;
}

export interface ChipProps {
  label: string;
  tone?: ChipTone;
}

export interface MetricProps {
  label: string;
  value: string | number;
  accent?: AccentTone;
}

export interface ReceiptRowProps {
  label: string;
  value: string;
  accent?: AccentTone;
  divider?: boolean;
}

export interface KeeperCardProps {
  tone?: SurfaceTone;
  accent?: AccentTone;
  padding?: SpacingKey;
  children?: ReactNode;
}
