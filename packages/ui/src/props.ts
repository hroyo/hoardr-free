import type { spacingTokens, typeScaleTokens } from "@hoardr/brand";
import type { ReactNode } from "react";

// Props expose token names, never raw values — callers cannot express
// off-token color/spacing without leaving the prop vocabulary.
export type SpacingKey = keyof typeof spacingTokens;
export type SurfaceTone = "surface" | "raised";
export type AccentTone = "keeper" | "free" | "scan" | "danger" | "brand";
export type ChipTone = AccentTone | "muted";
export type InkTone = "ink" | "muted" | "placeholder";
export type TextTone = InkTone | AccentTone;
export type TypeLevel = Exclude<keyof typeof typeScaleTokens, "pixelMinimumSize">;
export type TypeFamily = "sans" | "mono" | "pixel";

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

export interface TextProps {
  level?: TypeLevel;
  tone?: TextTone;
  family?: TypeFamily;
  children?: ReactNode;
}

export interface ButtonProps {
  label: string;
  tone?: AccentTone;
  onAction?: () => void;
}

export interface SheetProps {
  tone?: SurfaceTone;
  handle?: boolean;
  padding?: SpacingKey;
  children?: ReactNode;
}

export interface KeeperListingProps {
  title: string;
  distance: string;
  worth: string;
  freshnessLabel: string;
  actionLabel: string;
  valueLabel?: string;
  image?: ReactNode;
  tone?: SurfaceTone;
  accent?: AccentTone;
  onAction?: () => void;
}
