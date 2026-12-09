import { createHash } from "node:crypto";
import { getWritable } from "workflow";
import { z } from "zod";
import type { Want } from "@hoardr/contracts";
import type { MatchWithContext } from "@hoardr/core";
import { browseLocalInventory, sqlExecutorFromRepository } from "@hoardr/core";
import { catalogCardFields, catalogProjectionsForListings, latestVerdictsForListings, productWebBaseUrl, scanStats } from "../realtime/agent-reads.js";
import { projectMatchesForAgent, projectWantForAgent } from "../mcp/projections.js";
import { getApiServices } from "../realtime/composition.js";
import type { AgentChatControlChunk, AgentChatMatchCard } from "./contract.js";

type ToolContext = {
  userId: string;
  /** Durable-stream turn/attempt identifier used for control chunks. */
  turnId: string;
  /** Stable client message id used in domain idempotency keys across retries. */
  clientMessageId: string;
};

type ToolExecutionOptions = {
  context?: unknown;
};

const searchInputSchema = z.object({
  query: z.string().max(200).optional().describe("What to look for, e.g. 'mid-century dresser' or 'moving boxes'. Omit for a broad scan of current gems."),
  maxResults: z.number().int().min(1).max(15).optional().describe("How many finds to return (default 8, max 15).")
});

const declareWantInputSchema = z.object({
  query: z.string().min(1).max(160).describe("The item or need Hoardr should watch for, in plain language."),
  category: z.string().min(1).max(80).optional().describe("Optional category constraint such as furniture, baby-gear, tools, or moving-supplies."),
  maxValueCents: z.number().int().nonnegative().max(10_000_000).optional().describe("Optional maximum value cap in cents. Hoardr inventory is normally free; omit unless the human set a cap."),
  latitude: z.number().min(-90).max(90).optional().describe("Optional pickup-area latitude. Must be paired with longitude; never geocode."),
  longitude: z.number().min(-180).max(180).optional().describe("Optional pickup-area longitude. Must be paired with latitude; never geocode."),
  radiusMeters: z.number().int().positive().max(500_000).optional().describe("Optional pickup radius in meters, meaningful only with latitude and longitude.")
});

const updateWantInputSchema = z.object({
  wantId: z.string().min(1).describe("The Hoardr want id returned by declare_want or list_wants."),
  status: z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]).describe("New lifecycle state.")
});

const wantIdInputSchema = z.object({
  wantId: z.string().min(1).describe("The Hoardr want id to withdraw.")
});

const checkMatchesInputSchema = z.object({
  maxResults: z.number().int().min(1).max(30).optional().describe("Optional cap on matches returned (default 10, max 30).")
});

const updateTasteProfileInputSchema = z.object({
  physics: z.record(z.string(), z.unknown()).optional().describe("Physics floors to set or clear (set a key to null to delete it): vehicle (walk/bike/compact_car/suv/truck), carryCrew (solo/partner/helpers), stairsTolerance (none/few_flights/any), minCleanability, maxRenovationEffort (zero_work/light_prep/cosmetic_refresh/functional_repair/any), allowInsideHomeEntry."),
  constitution: z.record(z.string(), z.unknown()).optional().describe("Taste Constitution entries to set or clear — exclusions (e.g. 'no IKEA flatpack'), anchors (e.g. 'owns walnut credenza'), style statements."),
  note: z.string().max(500).optional().describe("The human's stated reason for this correction, recorded for provenance.")
});

const createProjectInputSchema = z.object({
  title: z.string().min(1).max(120).describe("Short project name, e.g. 'SF Studio Move' or 'Baby Prep'."),
  goalPrompt: z.string().max(1_000).optional().describe("The human's original brief, verbatim where possible."),
  items: z.array(z.object({
    query: z.string().min(1).max(160).describe("One checklist item in plain language, e.g. 'compact desk under 120 cm'."),
    category: z.string().min(1).max(80).optional()
  })).min(1).max(24).describe("The proposed checklist — each item becomes a standing want under this project."),
  areaLabel: z.string().min(1).max(160).optional().describe("Human-readable pickup area, e.g. 'Mission, SF'."),
  latitude: z.number().min(-90).max(90).optional().describe("Pickup-area latitude. Must be paired with longitude; never geocode."),
  longitude: z.number().min(-180).max(180).optional().describe("Pickup-area longitude. Must be paired with latitude; never geocode."),
  radiusKm: z.number().positive().max(500).optional().describe("Pickup radius in kilometers (default 15)."),
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).optional().describe("Project strictness — inherits the human's tier when omitted."),
  exclusions: z.array(z.string().max(80)).max(12).optional().describe("Project-wide exclusions, e.g. 'no IKEA flatpack'.")
});

const updateProjectInputSchema = z.object({
  projectId: z.string().min(1).describe("The project id from create_project or list_projects."),
  status: z.enum(["ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"]).optional().describe("Pause/resume propagates to every checklist want as one unit."),
  title: z.string().min(1).max(120).optional(),
  exclusions: z.array(z.string().max(80)).max(12).optional().describe("Replaces the project-wide exclusion list.")
});

const recordMatchFeedbackInputSchema = z.object({
  matchId: z.string().min(1).describe("The Hoardr match id, from check_matches."),
  outcome: z.enum(["passed", "claimed", "dropped_stale"]).describe("The human's decision on this match."),
  reason: z.enum(["not_my_style", "too_far_or_heavy", "bad_condition", "already_have", "other"]).optional().describe("Why — reasons route into the taste ledger: style reasons touch style tags, physics reasons tighten physics dials, already_have records saturation.")
});

const browseInventoryInputSchema = z.object({
  sinceHours: z.number().int().min(1).max(720).optional().describe("How far back to look, in hours (default 72 = last 3 days, max 720)."),
  canonicalCategory: z.string().min(1).max(80).optional().describe("Catalog spine category, e.g. furniture, baby_kids, tools_diy, home_goods."),
  material: z.string().min(1).max(40).optional().describe("Material facet, e.g. solid_wood, metal, fabric."),
  maxSizeClass: z.enum(["hand_carry", "car_fit", "truck_required"]).optional().describe("Largest transport size the human can move; items tagged a bigger class are excluded."),
  latitude: z.number().min(-90).max(90).optional().describe("Optional pickup-area latitude. Must be paired with longitude; never geocode."),
  longitude: z.number().min(-180).max(180).optional().describe("Optional pickup-area longitude. Must be paired with latitude."),
  maxDistanceKm: z.number().positive().max(500).optional().describe("Optional pickup radius in kilometers, meaningful only with latitude and longitude."),
  maxResults: z.number().int().min(1).max(60).optional().describe("How many fresh keepers to return (default 30, max 60).")
});

function requireContext(options: ToolExecutionOptions | undefined): ToolContext {
  const context = options?.context as Partial<ToolContext> | undefined;
  if (!context
    || typeof context.userId !== "string"
    || typeof context.turnId !== "string"
    || typeof context.clientMessageId !== "string"
    || context.userId.length === 0
    || context.turnId.length === 0
    || context.clientMessageId.length === 0) {
    throw new Error("Agent chat tool context is missing.");
  }
  return { userId: context.userId, turnId: context.turnId, clientMessageId: context.clientMessageId };
}

async function writeToolChunk(data: AgentChatControlChunk["data"]): Promise<void> {
  const writer = getWritable<AgentChatControlChunk>().getWriter();
  try {
    await writer.write({
      type: "data-agent-chat-event",
      id: `tool-${data.turnId}-${data.kind}-${Math.random().toString(36).slice(2)}`,
      data
    });
  } finally {
    writer.releaseLock();
  }
}

async function emitStatus(turnId: string, label: string): Promise<void> {
  await writeToolChunk({ kind: "status", turnId, label });
}

function geoInput(args: {
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusMeters?: number | undefined;
}) {
  if ((args.latitude === undefined) !== (args.longitude === undefined)) {
    throw new Error("latitude and longitude must be provided together.");
  }
  if (args.radiusMeters !== undefined && args.latitude === undefined) {
    throw new Error("radiusMeters requires latitude and longitude.");
  }
  return {
    ...(args.latitude !== undefined ? { latitude: args.latitude } : {}),
    ...(args.longitude !== undefined ? { longitude: args.longitude } : {}),
    ...(args.radiusMeters !== undefined ? { radiusKm: args.radiusMeters / 1000 } : {})
  };
}

function deterministicIdempotencyKey(prefix: string, userId: string, input: unknown): string {
  const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 24);
  return `${prefix}-${userId}-${digest}`;
}

function turnScopedIdempotencyKey(prefix: string, context: ToolContext, input: unknown): string {
  return deterministicIdempotencyKey(prefix, context.userId, { clientMessageId: context.clientMessageId, input });
}

function publicWant<T extends Record<string, unknown>>(want: T): T {
  const copy = { ...want } as Record<string, unknown>;
  delete copy.embedding;
  return copy as T;
}

function freshnessLabel(listing: { lastSeenAt: string; freshUntil: string }, now = Date.now()): string | undefined {
  const lastSeen = Date.parse(listing.lastSeenAt);
  const freshUntil = Date.parse(listing.freshUntil);
  if (!Number.isFinite(lastSeen) || !Number.isFinite(freshUntil)) return undefined;
  if (freshUntil < now) return "stale freshness window";
  const minutes = Math.max(0, Math.round((now - lastSeen) / 60_000));
  if (minutes < 1) return "verified just now";
  if (minutes < 60) return `verified ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `verified ${hours} h ago`;
}

function matchCard(context: MatchWithContext): AgentChatMatchCard {
  const card: AgentChatMatchCard = {
    match: context.match,
    want: publicWant(context.want as unknown as Record<string, unknown>) as Want,
    listing: context.listing
  };
  const freshness = freshnessLabel(context.listing);
  return freshness ? { ...card, freshnessLabel: freshness } : card;
}

export async function searchFreeStuffStep(args: z.infer<typeof searchInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Searching verified free-stuff inventory");
  const services = getApiServices();
  const limit = Math.min(15, Math.max(1, args.maxResults ?? 8));
  const listings = await services.supply.searchListings({ ...(args.query ? { query: args.query } : {}), limit: limit * 2 });
  const active = listings.filter((listing) => listing.status === "ACTIVE").slice(0, limit);
  const verdicts = await latestVerdictsForListings(services.client, active.map((listing) => listing.id));
  const projections = await catalogProjectionsForListings(services.client, active.map((listing) => listing.id));
  const base = productWebBaseUrl();
  const items = active.map((listing) => {
    const verdict = verdicts.get(listing.id);
    return {
      title: listing.title,
      url: `${base}/listing/${listing.id}`,
      verdict: verdict?.verdict ?? "unjudged",
      worth: verdict?.worthExplanation || undefined,
      condition: verdict?.conditionGrade,
      category: listing.category ?? undefined,
      neighborhood: listing.neighborhood ?? undefined,
      ...catalogCardFields(projections.get(listing.id))
    };
  });
  items.sort((a, b) => (a.verdict === "keeper" ? 0 : 1) - (b.verdict === "keeper" ? 0 : 1));
  const keepers = items.filter((item) => item.verdict === "keeper").length;
  return {
    items,
    summary: `${items.length} fresh finds — ${keepers} verified keeper${keepers === 1 ? "" : "s"}. Present the best items with their hoardr URLs.`,
    presentationInstructions: "Present keeper verdicts first. For each top item, include the title, concise worth note, fair value when present, and the canonical hoardr URL; do not say it is claimed or reserved.",
    resultCount: items.length
  };
}

export async function getScanStatsStep(_args: Record<string, never>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Reading the scan receipt");
  const stats = await scanStats(getApiServices().client);
  return {
    ...stats,
    summary: `${stats.ingestedTotal} listings scanned lifetime (${stats.ingestedLast24h} in the last 24h) — ${stats.keepersTotal} verified keepers surfaced, ${stats.rejectedTotal} junk listings filtered out before wasting anyone's time.`,
    presentationInstructions: "Use this as concise proof of filtering, e.g. scanned versus worth-your-time. Do not turn pipeline statistics into inventory claims."
  };
}

export async function declareWantStep(args: z.infer<typeof declareWantInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Declaring your want");
  const input = {
    query: args.query,
    ...(args.category ? { category: args.category } : {}),
    ...(args.maxValueCents !== undefined ? { maxPriceCents: args.maxValueCents } : {}),
    ...geoInput(args)
  };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.declareWant",
    idempotencyKey: deterministicIdempotencyKey("agent-chat-declare-want", context.userId, input),
    commandInput: input,
    eventType: "demand.want_declared",
    eventPayload: (response) => ({
      wantId: (response.want as { id: string }).id,
      userId: context.userId,
      matchCount: (response.matches as unknown[]).length,
      occurredAt: new Date().toISOString()
    }),
    execute: async (tx) => {
      const want = await tx.demand.declareWant(context.userId, input);
      const matches = await tx.demand.matchWantAgainstActiveListings(want);
      for (const match of matches.slice(0, 10)) {
        await tx.demand.markMatchAlerted(match.id);
        await tx.ledger.notify({
          userId: context.userId,
          type: "demand.match_alerted",
          title: "New match found",
          body: match.worthExplanation,
          dataJson: { matchId: match.id, listingId: match.listingId, wantId: want.id }
        });
      }
      return { want: publicWant(want as unknown as Record<string, unknown>), matches: matches as unknown as Record<string, unknown>[] };
    }
  });
  const want = result.response.want as unknown as Want;
  return {
    want: {
      ...projectWantForAgent(want),
      ...(args.maxValueCents !== undefined ? { maxValueCents: args.maxValueCents } : {})
    },
    summary: `Want “${want.query}” is ${want.status.toLowerCase()}. Hoardr will evaluate new inventory against it; use check_matches before telling the human anything is available.`,
    presentationInstructions: "Confirm the want in one short sentence, including its location radius if one was set. Do not imply that any item has been found or claimed yet.",
    resultCount: 1
  };
}

export async function createProjectStep(args: z.infer<typeof createProjectInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Building your project");
  const input = {
    title: args.title,
    goalPrompt: args.goalPrompt ?? "",
    strictnessTier: args.strictnessTier ?? "picky" as const,
    items: args.items,
    ...(args.areaLabel ? { areaLabel: args.areaLabel } : {}),
    ...(args.latitude !== undefined ? { latitude: args.latitude } : {}),
    ...(args.longitude !== undefined ? { longitude: args.longitude } : {}),
    ...(args.radiusKm !== undefined ? { radiusKm: args.radiusKm } : {}),
    ...(args.exclusions ? { constraintsJson: { exclusions: args.exclusions } } : {})
  };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.createProject",
    idempotencyKey: deterministicIdempotencyKey("agent-chat-create-project", context.userId, { title: args.title, items: args.items }),
    commandInput: input,
    eventType: "demand.project_created",
    eventPayload: (response) => ({
      projectId: (response.project as { id: string }).id,
      userId: context.userId,
      itemCount: (response.wants as unknown[]).length,
      occurredAt: new Date().toISOString()
    }),
    execute: async (tx) => {
      const created = await tx.demand.createProject(context.userId, input);
      for (const want of created.wants) {
        const matches = await tx.demand.matchWantAgainstActiveListings(want);
        for (const match of matches.slice(0, 5)) {
          await tx.demand.markMatchAlerted(match.id);
          await tx.ledger.notify({
            userId: context.userId,
            type: "demand.match_alerted",
            title: "New match found",
            body: match.worthExplanation,
            dataJson: { matchId: match.id, listingId: match.listingId, wantId: want.id }
          });
        }
      }
      return { project: created.project as unknown as Record<string, unknown>, wants: created.wants as unknown as Record<string, unknown>[] };
    }
  });
  const project = result.response.project as { id: string; title: string };
  const wants = result.response.wants as Array<{ id: string; query: string; status: string }>;
  return {
    project: { id: project.id, title: project.title, itemCount: wants.length },
    items: wants.map((want) => ({ id: want.id, query: want.query, status: want.status })),
    summary: `Project “${project.title}” created with ${wants.length} checklist item${wants.length === 1 ? "" : "s"} — each is now a standing want sharing the project brief. Use check_matches before telling the human anything is available.`,
    presentationInstructions: "Confirm the project and read back the checklist compactly. Point the human at the Projects tab for the workspace. Never imply items are already found or claimed.",
    resultCount: wants.length
  };
}

export async function listProjectsStep(_args: Record<string, never>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  const projects = await getApiServices().demand.listProjectsForUser(context.userId);
  const summaries = [];
  for (const project of projects) {
    const wants = await getApiServices().demand.listProjectWants(context.userId, project.id) ?? [];
    summaries.push({
      id: project.id,
      title: project.title,
      status: project.status,
      totalItems: wants.length,
      filledItems: wants.filter((want) => want.status === "FILLED").length,
      items: wants.map((want) => ({ id: want.id, query: want.query, status: want.status }))
    });
  }
  return {
    projects: summaries,
    summary: summaries.length === 0
      ? "No projects yet. When the human describes a life chapter (moving, new baby, workshop), propose building one with create_project."
      : `${summaries.length} project${summaries.length === 1 ? "" : "s"}: ${summaries.map((entry) => `“${entry.title}” ${entry.filledItems}/${entry.totalItems}`).join(", ")}.`,
    presentationInstructions: "Summarize progress compactly per project. Offer to add items, cross things off, or pause — never edit the checklist silently.",
    resultCount: summaries.length
  };
}

export async function updateProjectStep(args: z.infer<typeof updateProjectInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Updating your project");
  const input = {
    ...(args.status ? { status: args.status } : {}),
    ...(args.title ? { title: args.title } : {}),
    ...(args.exclusions ? { constraintsJson: { exclusions: args.exclusions } } : {}),
    propagateToWants: true
  };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.updateProject",
    idempotencyKey: deterministicIdempotencyKey("agent-chat-update-project", context.userId, { projectId: args.projectId, ...input }),
    commandInput: { projectId: args.projectId, ...input },
    eventType: "demand.project_updated",
    eventPayload: () => ({ projectId: args.projectId, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ project: await tx.demand.updateProject(context.userId, args.projectId, input) as unknown as Record<string, unknown> | undefined })
  });
  const project = result.response.project as { title?: string; status?: string } | undefined;
  if (!project) {
    return {
      error: "Project not found.",
      summary: "No project with that id belongs to this human.",
      presentationInstructions: "Say the project was not found and offer list_projects.",
      resultCount: 0
    };
  }
  return {
    project,
    summary: `Project “${project.title ?? args.projectId}” updated${args.status ? ` — now ${args.status.toLowerCase()}, propagated to every checklist item` : ""}.`,
    presentationInstructions: "Confirm the change in one sentence, including the propagation to checklist items when status changed.",
    resultCount: 1
  };
}

export async function listWantsStep(_args: Record<string, never>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Reviewing your wants");
  const wants = (await getApiServices().demand.listWantsForUser(context.userId)).map(projectWantForAgent);
  const active = wants.filter((want) => want.status === "ACTIVE").length;
  return {
    wants,
    activeCount: active,
    summary: `${wants.length} want${wants.length === 1 ? "" : "s"} on file — ${active} active. Present concise status rows with want ids only when the human needs them.`,
    presentationInstructions: "Summarize active wants first and clearly label paused, filled, or withdrawn wants. Do not present internal embeddings or implementation details.",
    resultCount: wants.length
  };
}

export async function updateWantStep(args: z.infer<typeof updateWantInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Updating your want");
  const input = { wantId: args.wantId, status: args.status };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.updateWantStatus",
    idempotencyKey: turnScopedIdempotencyKey("agent-chat-update-want-status", context, input),
    commandInput: input,
    eventType: "demand.want_status_updated",
    eventPayload: () => ({ wantId: input.wantId, status: input.status, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ want: (await tx.demand.updateWantStatus(context.userId, input.wantId, input.status)) as unknown as Record<string, unknown> })
  });
  const want = result.response.want as unknown as Want;
  return {
    want: projectWantForAgent(want),
    summary: `Want “${want.query}” is now ${want.status}.`,
    presentationInstructions: "Confirm the lifecycle change plainly. If the want was paused or withdrawn, tell the human Hoardr will stop treating it as active; do not discuss claims or payments.",
    resultCount: 1
  };
}

export async function withdrawWantStep(args: z.infer<typeof wantIdInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Withdrawing your want");
  const input = { wantId: args.wantId, status: "WITHDRAWN" as const };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.updateWantStatus",
    idempotencyKey: turnScopedIdempotencyKey("agent-chat-update-want-status", context, input),
    commandInput: input,
    eventType: "demand.want_status_updated",
    eventPayload: () => ({ wantId: input.wantId, status: input.status, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ want: (await tx.demand.updateWantStatus(context.userId, input.wantId, input.status)) as unknown as Record<string, unknown> })
  });
  const want = result.response.want as unknown as Want;
  return {
    want: projectWantForAgent(want),
    summary: `Want “${want.query}” was withdrawn.`,
    presentationInstructions: "Tell the human the want is withdrawn and no longer active. Do not frame this as deleting history or claiming any item.",
    resultCount: 1
  };
}

export async function checkMatchesStep(args: z.infer<typeof checkMatchesInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Checking what changed");
  const cap = Math.min(30, Math.max(1, args.maxResults ?? 10));
  const services = getApiServices();
  const contexts = await services.demand.listMatchesForUser(context.userId, Math.max(30, cap));
  const verdicts = await latestVerdictsForListings(services.client, contexts.map((entry) => entry.listing.id));
  const matches = projectMatchesForAgent(contexts, verdicts, productWebBaseUrl(), cap);
  const keeperCards = contexts
    .filter((entry) => verdicts.get(entry.listing.id)?.verdict === "keeper")
    .sort((left, right) => right.match.score - left.match.score)
    .slice(0, 3)
    .map(matchCard);
  for (const card of keeperCards) {
    await writeToolChunk({ kind: "match", turnId: context.turnId, match: card });
  }
  const keepers = matches.filter((match) => match.verdict === "keeper").length;
  return {
    matches,
    summary: `${matches.length} match${matches.length === 1 ? "" : "es"} returned — ${keepers} verified keeper${keepers === 1 ? "" : "s"}. Present top items with their hoardr URLs and worth explanations.`,
    presentationInstructions: "Present the highest-worth matches first. Include each item's title, concise worth explanation, fair value when present, and canonical hoardr URL. Explicitly say matches are opportunities, not claims or reservations.",
    resultCount: matches.length
  };
}

export async function getTasteProfileStep(_args: Record<string, never>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Reading taste profile");
  const doc = await getApiServices().demand.getTasteProfile(context.userId);
  if (!doc) {
    return {
      profile: null,
      summary: "No taste profile yet — physics, taste ledger, and constitution are empty. Learn from corrections via update_taste_profile.",
      presentationInstructions: "Do not invent preferences. When the human states a physical constraint or taste correction, persist it via update_taste_profile.",
      resultCount: 0
    };
  }
  const topTags = Object.entries(doc.tagWeightsJson)
    .map(([tag, weight]) => ({ tag, pos: weight.pos, neg: weight.neg, sat: weight.sat ?? 0, net: weight.pos - weight.neg }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    .slice(0, 15);
  return {
    profile: { physics: doc.physicsJson, topTags, constitution: doc.constitutionJson, signalCount: doc.signalsJson.length },
    summary: `Taste profile: ${Object.keys(doc.physicsJson).length} physics entr${Object.keys(doc.physicsJson).length === 1 ? "y" : "ies"}, ${topTags.length} top ledger tags, ${Object.keys(doc.constitutionJson).length} constitution entr${Object.keys(doc.constitutionJson).length === 1 ? "y" : "ies"}, ${doc.signalsJson.length} signals on file.`,
    presentationInstructions: "Use the physics floors and top tags to ground curation — never surface items the declared physics rule out. The ledger is evidence, not gospel; explicit human statements always win.",
    resultCount: topTags.length
  };
}

export async function updateTasteProfileStep(args: z.infer<typeof updateTasteProfileInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Updating taste profile");
  const input = {
    ...(args.physics !== undefined ? { physics: args.physics } : {}),
    ...(args.constitution !== undefined ? { constitution: args.constitution } : {}),
    ...(args.note !== undefined ? { note: args.note } : {})
  };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.updateTasteProfile",
    idempotencyKey: deterministicIdempotencyKey("agent-chat-taste-profile", context.userId, input),
    commandInput: input,
    eventType: "demand.taste_profile_updated",
    eventPayload: () => ({ userId: context.userId, note: args.note ?? null, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ profile: await tx.demand.updateTasteProfile(context.userId, input) })
  });
  const profile = result.response.profile as { physicsJson: Record<string, unknown>; tagWeightsJson: Record<string, unknown>; constitutionJson: Record<string, unknown> };
  return {
    updated: true,
    physicsKeys: Object.keys(profile.physicsJson),
    constitutionKeys: Object.keys(profile.constitutionJson),
    tagCount: Object.keys(profile.tagWeightsJson).length,
    summary: "Taste profile updated — the correction is now part of the auditable ledger and will shape scoring and curation.",
    presentationInstructions: "Confirm the correction in one short sentence. Do not promise retroactive rescoring of existing matches.",
    resultCount: 1
  };
}

export async function recordMatchFeedbackStep(args: z.infer<typeof recordMatchFeedbackInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Recording feedback");
  const input = {
    matchId: args.matchId,
    outcome: args.outcome,
    ...(args.reason !== undefined ? { reason: args.reason } : {})
  };
  const result = await getApiServices().runDomainCommand({
    callerScope: context.userId,
    commandName: "demand.recordMatchOutcome",
    idempotencyKey: deterministicIdempotencyKey("agent-chat-match-feedback", context.userId, input),
    commandInput: input,
    eventType: "demand.match_feedback_recorded",
    eventPayload: () => ({ userId: context.userId, matchId: args.matchId, outcome: args.outcome, reason: args.reason ?? null, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ match: await tx.demand.recordMatchOutcome(context.userId, args.matchId, args.outcome, args.reason) })
  });
  const match = result.response.match as { match: { status: string } };
  return {
    recorded: true,
    matchStatus: match.match.status,
    summary: `Feedback recorded — the ${args.outcome}${args.reason ? ` (${args.reason})` : ""} folded into the taste ledger.`,
    presentationInstructions: "Acknowledge briefly; do not re-present the dismissed item. A claimed match may still fall through — never say it is secured.",
    resultCount: 1
  };
}

export async function browseLocalInventoryStep(args: z.infer<typeof browseInventoryInputSchema>, options?: ToolExecutionOptions) {
  "use step";

  const context = requireContext(options);
  await emitStatus(context.turnId, "Browsing local inventory");
  if ((args.latitude === undefined) !== (args.longitude === undefined)) {
    throw new Error("latitude and longitude must be provided together.");
  }
  if (args.maxDistanceKm !== undefined && args.latitude === undefined) {
    throw new Error("maxDistanceKm requires latitude and longitude.");
  }
  const services = getApiServices();
  const limit = Math.min(60, Math.max(1, args.maxResults ?? 30));
  const sql = sqlExecutorFromRepository(services.client);
  if (!sql) throw new Error("Inventory browse requires the SQL-backed repository.");
  const rows = await browseLocalInventory(sql, {
    ...(args.sinceHours !== undefined ? { sinceHours: args.sinceHours } : {}),
    ...(args.canonicalCategory ? { canonicalCategory: args.canonicalCategory } : {}),
    ...(args.material ? { material: args.material } : {}),
    ...(args.maxSizeClass ? { maxSizeClass: args.maxSizeClass } : {}),
    ...(args.latitude !== undefined ? { latitude: args.latitude } : {}),
    ...(args.longitude !== undefined ? { longitude: args.longitude } : {}),
    ...(args.maxDistanceKm !== undefined ? { maxDistanceKm: args.maxDistanceKm } : {})
  }, limit);
  const base = productWebBaseUrl();
  const items = rows.map((row) => ({
    title: row.title,
    url: `${base}/listing/${row.listingId}`,
    verdict: "keeper",
    worth: row.worthExplanation || undefined,
    condition: row.conditionGrade,
    category: row.category ?? undefined,
    neighborhood: row.neighborhood ?? undefined,
    distanceKm: row.distanceMeters !== null ? Math.round(row.distanceMeters / 100) / 10 : undefined,
    ...catalogCardFields(row.catalogProjection)
  }));
  const windowHours = args.sinceHours ?? 72;
  return {
    items,
    summary: `${items.length} fresh verified keeper${items.length === 1 ? "" : "s"} in the last ${windowHours}h. Present the best items with their hoardr URLs.`,
    presentationInstructions: "All items are judge-verified keepers, newest first. For each presented item include title, concise worth note, transport size when relevant, and the canonical hoardr URL; do not say anything is claimed or reserved.",
    resultCount: items.length
  };
}

/**
 * Step-backed tool surface. Names intentionally mirror the MCP tools; the
 * implementations call the same domain services and outbox/idempotency command
 * path rather than mutating demand tables directly.
 */
export const agentChatTools = {
  search_free_stuff: {
    description: "Searches Hoardr's live, judge-verified free-stuff inventory. Always hand canonical hoardr URLs back to the human; never say an item is claimed or reserved.",
    inputSchema: searchInputSchema,
    execute: searchFreeStuffStep
  },
  get_scan_stats: {
    description: "Reads live Hoardr scan statistics: scanned volume, verified keepers, and filtered junk. Use as the concise sift receipt.",
    inputSchema: z.object({}),
    execute: getScanStatsStep
  },
  declare_want: {
    description: "Declares a persistent Hoardr want through the demand domain service. Use only after eliciting the real item, constraints, and pickup geography available in the conversation; never geocode.",
    inputSchema: declareWantInputSchema,
    execute: declareWantStep
  },
  list_wants: {
    description: "Lists the authenticated human's wants with lifecycle status and constraints. Use before updating or withdrawing a want.",
    inputSchema: z.object({}),
    execute: listWantsStep
  },
  update_want: {
    description: "Changes a want lifecycle state through the demand domain service. This never claims inventory.",
    inputSchema: updateWantInputSchema,
    execute: updateWantStep
  },
  withdraw_want: {
    description: "Withdraws a want when the human explicitly abandons the need; prefer PAUSED through update_want for a temporary stop.",
    inputSchema: wantIdInputSchema,
    execute: withdrawWantStep
  },
  check_matches: {
    description: "Reads the authenticated human's current matches sorted by worth, including judge verdicts and freshness. Use this when opening a returning-user check-in.",
    inputSchema: checkMatchesInputSchema,
    execute: checkMatchesStep
  },
  browse_local_inventory: {
    description: "Browses Hoardr's freshest verified-keeper inventory — the 'what's good today' surface. Newest first, filterable by catalog facets (category, era/style, material, transport size) and pickup distance. Always hand canonical hoardr URLs back to the human.",
    inputSchema: browseInventoryInputSchema,
    execute: browseLocalInventoryStep
  },
  get_taste_profile: {
    description: "Reads the human's taste profile: physical constraints (vehicle, carry crew, stairs), the top countable taste-ledger tags, and the taste constitution. Read at the start of a curation turn so recommendations respect declared physics and learned taste.",
    inputSchema: z.object({}),
    execute: getTasteProfileStep
  },
  update_taste_profile: {
    description: "Persists an explicit taste or physics correction the human stated ('I only have a Honda Fit', 'no IKEA flatpack', 'I own a walnut credenza') with provenance. Use instead of remembering it in chat — corrections must be auditable, not buried.",
    inputSchema: updateTasteProfileInputSchema,
    execute: updateTasteProfileStep
  },
  record_match_feedback: {
    description: "Records the human's decision on a match (passed / claimed / dropped_stale) with an optional reason. Reasons teach the taste ledger where the miss was: style, physics, condition, or saturation.",
    inputSchema: recordMatchFeedbackInputSchema,
    execute: recordMatchFeedbackStep
  },
  create_project: {
    description: "Creates a project — a life-chapter hunt (moving, new baby, workshop) bundling a checklist of standing wants under one shared brief: area, radius, strictness, exclusions. Use when the human describes a multi-item chapter, after confirming the checklist with them.",
    inputSchema: createProjectInputSchema,
    execute: createProjectStep
  },
  list_projects: {
    description: "Lists the human's projects with per-item checklist status. Use before updating a project or when the human asks how a life-chapter hunt is going.",
    inputSchema: z.object({}),
    execute: listProjectsStep
  },
  update_project: {
    description: "Pauses, resumes, completes, archives, or retitles a project. Pause/resume propagates to every checklist want as one unit.",
    inputSchema: updateProjectInputSchema,
    execute: updateProjectStep
  }
};

export const agentChatToolNames = Object.keys(agentChatTools);
