import { z } from "zod";

// Hoardr-scoped OpenUI component library — the vocabulary a model can
// compose with. Every spec maps 1:1 to a packages/ui primitive, so
// generated UI is on-token by construction (DS-15).
//
// Consumption:
// - apps/web (plan 07 /assistant): wrap each entry in defineComponent
//   from @openuidev/react-lang, component = the matching .tsx primitive,
//   then createLibrary + CLI spec generation.
// - apps/mobile assistant: same pattern — @openuidev/react-lang ships a
//   dedicated "react-native" export condition (dist/index.native.*) and
//   the official Expo example uses <Renderer /> in-app. Map
//   `componentName` to the .native.tsx primitives.
//
// Runtime contract (verified off-DOM in test/genui-render.test.ts):
// the renderer calls component({props, renderNode, statementId}) — it
// does NOT spread props. `props` is the Zod-evaluated object; children
// arrive inside props as ElementNodes and materialize via renderNode().
// Lang args are POSITIONAL with children first: `Stack([kids], "row")`.
// Copy the adapt() wrapper from the test as the app-side adapter.
//
// Rules (from the locked openui-forge skill): .describe() on every prop,
// flat schemas, keep the library small — every entry costs prompt tokens.

const accentTone = z
  .enum(["keeper", "free", "scan", "danger", "brand"])
  .describe("Accent role: keeper=found item pink, free=free-stuff green, scan=scanning cyan, danger=warning red, brand=brand blue");

const surfaceTone = z
  .enum(["surface", "raised"])
  .describe("Surface elevation: surface=default card fill, raised=one tonal step up");

const inkTone = z
  .enum(["ink", "muted", "placeholder"])
  .describe("Text emphasis: ink=primary, muted=secondary, placeholder=ghost");

const spacingKey = z
  .union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(8),
    z.literal(10),
    z.literal(14),
    z.literal(18)
  ])
  .describe("Spacing step on the 4px grid: 1=4px, 2=8px, 3=12px, 4=16px, 5=20px, 6=24px, 8=32px, 10=40px, 14=56px, 18=72px");

const typeLevel = z
  .enum(["display", "title", "headline", "body", "label", "caption"])
  .describe("Type scale level: display=hero, title=page, headline=card title, body=reading, label=UI label, caption=metadata");

const typeFamily = z
  .enum(["sans", "mono", "pixel"])
  .describe("Typeface role: sans=Onest body, mono=Geist Mono for facts/numbers, pixel=VT323 for marketing theater only");

// Lang args are POSITIONAL and the children array is always the first
// arg (`Stack([children], "row")`), so containers declare it first.
const childrenProp = z
  .array(z.any())
  .optional()
  .describe("Nested components — references to other statements");

export const genuiComponents = [
  {
    name: "Stack",
    componentName: "Stack",
    description: "Flex layout container. Nest all other components inside it.",
    props: z.object({
      children: childrenProp,
      direction: z.enum(["column", "row"]).optional().describe("Layout direction, default column"),
      gap: spacingKey.optional().describe("Gap between children, default 3"),
      padding: spacingKey.optional().describe("Inner padding"),
      align: z.enum(["start", "center", "end", "stretch"]).optional().describe("Cross-axis alignment, default stretch")
    })
  },
  {
    name: "Text",
    componentName: "Text",
    description: "Text block in the brand type scale. Use mono for numbers and facts.",
    props: z.object({
      content: z.string().describe("Text content to display"),
      level: typeLevel.optional().describe("Scale level, default body"),
      tone: z.union([inkTone, accentTone]).optional().describe("Color emphasis, default ink"),
      family: typeFamily.optional().describe("Typeface, default sans")
    })
  },
  {
    name: "Metric",
    componentName: "Metric",
    description: "Fact pair: small muted uppercase label over a large monospace value. The scan-count pattern (94 scanned).",
    props: z.object({
      label: z.string().describe("Short uppercase fact label, e.g. 'scanned'"),
      value: z.union([z.string(), z.number()]).describe("The number or value, rendered monospace"),
      accent: accentTone.optional().describe("Accent color for the value")
    })
  },
  {
    name: "Chip",
    componentName: "Chip",
    description: "Small pill label for tags, tiers, and freshness badges.",
    props: z.object({
      label: z.string().describe("Short pill text, e.g. 'Verified 6 min ago'"),
      tone: z.union([accentTone, z.literal("muted")]).optional().describe("Accent or muted, default muted")
    })
  },
  {
    name: "ReceiptRow",
    componentName: "ReceiptRow",
    description: "One line of a receipt: muted mono label left, value right. Stack several for an audit trail.",
    props: z.object({
      label: z.string().describe("Fact name, e.g. 'judged_at'"),
      value: z.string().describe("Fact value"),
      accent: accentTone.optional().describe("Accent color for the value"),
      divider: z.boolean().optional().describe("Show bottom divider line")
    })
  },
  {
    name: "Card",
    componentName: "KeeperCard",
    description: "Solid surface container for grouped content. Dark card on black canvas.",
    props: z.object({
      children: childrenProp,
      tone: surfaceTone.optional().describe("Elevation, default surface"),
      accent: accentTone.optional().describe("Left accent strip color"),
      padding: spacingKey.optional().describe("Inner padding, default 4")
    })
  },
  {
    name: "KeeperListing",
    componentName: "KeeperListing",
    description: "A judged free-stuff listing card: visual, title, distance, value, worth explanation, freshness, action. The worth line is the product promise — always include it.",
    props: z.object({
      title: z.string().describe("Listing title or category"),
      distance: z.string().describe("Distance/neighborhood cue, e.g. '1.2 mi · Mission'"),
      worth: z.string().describe("One-sentence why-it's-worth-it explanation — required"),
      freshnessLabel: z.string().describe("Verification age, e.g. 'Verified 6 min ago'"),
      actionLabel: z.string().describe("Primary action text, e.g. 'Claim' or 'Review approval'"),
      valueLabel: z.string().optional().describe("Estimated value or price badge, e.g. '~$120' or 'free'"),
      imageUrl: z.string().optional().describe("Listing photo URL; omit to render the deterministic placeholder"),
      accent: accentTone.optional().describe("Verdict accent for card strip and action")
    })
  },
  {
    name: "Action",
    componentName: "Button",
    description: "Filled action button. Deep-links back into the app — generated UI never mutates; route names a destination the app resolves.",
    props: z.object({
      label: z.string().describe("Button text"),
      tone: accentTone.optional().describe("Fill accent, default brand"),
      route: z.string().optional().describe("In-app deep-link route the app resolves, e.g. '/keeper/abc123/claim'")
    })
  },
  {
    name: "Sheet",
    componentName: "Sheet",
    description: "Bottom-anchored surface with handle — receipts and approval drawers.",
    props: z.object({
      children: childrenProp,
      tone: surfaceTone.optional().describe("Elevation, default surface"),
      handle: z.boolean().optional().describe("Show grab handle, default true"),
      padding: spacingKey.optional().describe("Inner padding, default 4")
    })
  }
] as const;

export type GenuiComponent = (typeof genuiComponents)[number];
export type GenuiComponentName = GenuiComponent["componentName"];
