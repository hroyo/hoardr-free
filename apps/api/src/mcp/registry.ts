import { createHash } from "node:crypto";
import { createMcpHandler, protectedResourceHandler, withMcpAuth } from "mcp-handler";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { z } from "zod";
import { PrincipalSchema, type Want } from "@hoardr/contracts";
import { browseLocalInventory, sqlExecutorFromRepository } from "@hoardr/core";
import { getApiServices } from "../realtime/composition.js";
import { catalogCardFields, catalogProjectionsForListings, latestVerdictsForListings, productWebBaseUrl, scanStats } from "../realtime/agent-reads.js";
import { projectMatchesForAgent, projectWantForAgent } from "./projections.js";
import { MCP_TOOL_REQUIRED_SCOPES } from "./scopes.js";

export { MCP_TOOL_REQUIRED_SCOPES } from "./scopes.js";

/**
 * The agent-facing MCP surface. Responses always carry canonical hoardr URLs
 * an agent can hand back to its human. This surface deliberately exposes search,
 * demand inspection, and the want lifecycle only: claims, exchange, and payment
 * capabilities are architecturally absent here.
 */


async function verifyMcpToken(req: Request, bearerToken?: string) {
  const apiKey = req.headers.get("x-hoardr-api-key") ?? undefined;
  if (!bearerToken && !apiKey) return undefined;
  try {
    const resolution = await getApiServices().authPort.resolveSender({
      ...(bearerToken ? { authorizationHeader: `Bearer ${bearerToken}` } : {}),
      ...(apiKey ? { apiKey } : {})
    });
    if (!resolution) return undefined;
    return {
      token: bearerToken ?? apiKey ?? "",
      clientId: resolution.principal.actorId,
      scopes: [...resolution.principal.scopes],
      extra: { principal: resolution.principal }
    };
  } catch {
    return undefined;
  }
}

const searchInputShape = {
  query: z.string().max(200).optional().describe("What to look for, e.g. 'mid-century dresser' or 'moving boxes'. Omit for a broad scan of current gems."),
  maxResults: z.number().int().min(1).max(15).optional().describe("How many finds to return (default 8, max 15).")
};

const declareWantInputShape = {
  query: z.string().min(1).max(160).describe("The item or need Hoardr should watch for, in plain language, e.g. 'wooden bookshelf' or 'moving boxes'."),
  category: z.string().min(1).max(80).optional().describe("Optional category constraint such as furniture, baby-gear, tools, or moving-supplies."),
  maxValueCents: z.number().int().nonnegative().max(10_000_000).optional().describe("Optional maximum price/value cap in cents for this want. Hoardr inventory is normally free; omit unless the human set a cap."),
  latitude: z.number().min(-90).max(90).optional().describe("Optional pickup-area latitude. Must be paired with longitude; no geocoding is performed."),
  longitude: z.number().min(-180).max(180).optional().describe("Optional pickup-area longitude. Must be paired with latitude; no geocoding is performed."),
  radiusMeters: z.number().int().positive().max(500_000).optional().describe("Optional pickup radius in meters, meaningful only with latitude and longitude. Omit geo entirely to match everywhere.")
};

const updateWantInputShape = {
  wantId: z.string().min(1).describe("The Hoardr want id returned by declare_want or list_wants."),
  status: z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]).describe("New lifecycle state. Use ACTIVE to resume, PAUSED to suspend, FILLED when the need is met, or WITHDRAWN to abandon it.")
};

const wantIdInputShape = {
  wantId: z.string().min(1).describe("The Hoardr want id to withdraw.")
};

const checkMatchesInputShape = {
  maxResults: z.number().int().min(1).max(30).optional().describe("Optional cap on matches returned (default 10, max 30). Results are sorted by Hoardr's worth score.")
};

const browseInventoryInputShape = {
  sinceHours: z.number().int().min(1).max(720).optional().describe("How far back to look, in hours (default 72 = last 3 days, max 720)."),
  canonicalCategory: z.string().min(1).max(80).optional().describe("Catalog spine category, e.g. furniture, baby_kids, tools_diy, home_goods."),
  material: z.string().min(1).max(40).optional().describe("Material facet, e.g. solid_wood, metal, fabric."),
  maxSizeClass: z.enum(["hand_carry", "car_fit", "truck_required"]).optional().describe("Largest transport size the human can move; items tagged a bigger class are excluded."),
  latitude: z.number().min(-90).max(90).optional().describe("Optional pickup-area latitude. Must be paired with longitude; no geocoding is performed."),
  longitude: z.number().min(-180).max(180).optional().describe("Optional pickup-area longitude. Must be paired with latitude; no geocoding is performed."),
  maxDistanceKm: z.number().positive().max(500).optional().describe("Optional pickup radius in kilometers, meaningful only with latitude and longitude."),
  maxResults: z.number().int().min(1).max(60).optional().describe("How many fresh keepers to return (default 30, max 60).")
};

const updateTasteProfileInputShape = {
  physics: z.record(z.string(), z.unknown()).optional().describe("Physics floors to set or clear (set a key to null to delete it): vehicle (walk/bike/compact_car/suv/truck), carryCrew (solo/partner/helpers), stairsTolerance (none/few_flights/any), minCleanability, maxRenovationEffort (zero_work/light_prep/cosmetic_refresh/functional_repair/any), allowInsideHomeEntry."),
  constitution: z.record(z.string(), z.unknown()).optional().describe("Taste Constitution entries to set or clear — exclusions (e.g. 'no IKEA flatpack'), anchors (e.g. 'owns walnut credenza'), style statements."),
  note: z.string().max(500).optional().describe("The human's stated reason for this correction, recorded for provenance.")
};

const recordMatchFeedbackInputShape = {
  matchId: z.string().min(1).describe("The Hoardr match id, from check_matches."),
  outcome: z.enum(["passed", "claimed", "dropped_stale"]).describe("The human's decision on this match."),
  reason: z.enum(["not_my_style", "too_far_or_heavy", "bad_condition", "already_have", "other"]).optional().describe("Why — reasons route into the taste ledger: style reasons touch style tags, physics reasons tighten physics dials, already_have records saturation.")
};

type McpToolContext = {
  http?: {
    authInfo?: {
      extra?: Record<string, unknown> | undefined;
    } | undefined;
  } | undefined;
};

type ScopeChallengeContext = {
  authInfo?: {
    scopes: string[];
  } | undefined;
};

function hasWildcardScope(scopes: ReadonlySet<string>): boolean {
  return scopes.has("*") || scopes.has("system:*");
}

/** SDK-compatible per-tool scope challenge, aligned with ServiceAuthPort's wildcard semantics. */
function requireMcpScopes(requiredScopes: readonly string[]) {
  const scopes = [...requiredScopes];
  return ({ authInfo }: ScopeChallengeContext) => {
    if (!authInfo) return undefined;
    const active = new Set(authInfo.scopes);
    if (hasWildcardScope(active) || scopes.every((scope) => active.has(scope))) return undefined;
    return { scopes: scopes as unknown as readonly [string, ...string[]], errorDescription: "Insufficient scope" };
  };
}

/** Every MCP caller must carry at least one surface scope; individual tools then enforce their exact scope. */
function withMcpSurfaceScope(verifyToken: typeof verifyMcpToken): typeof verifyMcpToken {
  return async (req, bearerToken) => {
    const authInfo = await verifyToken(req, bearerToken);
    if (!authInfo) return undefined;
    const active = new Set(authInfo.scopes);
    if (!hasWildcardScope(active) && !active.has("mcp:read") && !active.has("mcp:write")) {
      throw new OAuthError(OAuthErrorCode.InsufficientScope, "Insufficient scope");
    }
    return authInfo;
  };
}

function demandUserId(ctx: McpToolContext): string {
  const parsed = PrincipalSchema.safeParse(ctx.http?.authInfo?.extra?.principal);
  if (!parsed.success) throw new Error("MCP demand tools require an authenticated Hoardr principal.");
  const principal = parsed.data;
  const userId = principal.actorType === "human" ? principal.actorId : principal.onBehalfOfUserId;
  if (!userId) throw new Error("MCP demand tools require a human principal or an agent actively delegated by a human.");
  return userId;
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

function toolResult(output: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output) }],
    structuredContent: output
  };
}

export function createWave0McpHandler(verifyToken: typeof verifyMcpToken = verifyMcpToken) {
  const handler = createMcpHandler((server) => {
    server.registerTool(
      "search_free_stuff",
      {
        title: "Search free stuff",
        description: "Searches Hoardr's live, judge-verified free-stuff inventory (Craigslist free, curb alerts, first-party posts). Each item has been scanned by Hoardr's judge pipeline — keeper verdicts mean a real gem, not junk. Always hand the included hoardr URL back to the human so they can inspect or claim the find.",
        inputSchema: searchInputShape,
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.search_free_stuff)
      },
      async (args) => {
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
        const output = {
          items,
          summary: `${items.length} fresh finds — ${keepers} verified keeper${keepers === 1 ? "" : "s"}. Present the best items with their hoardr URLs.`,
          presentationInstructions: "Present keeper verdicts first. For each top item, include the title, concise worth note, fair value when present, and the canonical hoardr URL; do not say it is claimed or reserved.",
          resultCount: items.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "get_scan_stats",
      {
        title: "Get scan stats",
        description: "Live Hoardr pipeline statistics: how many listings the agent has scanned, how many survived the judge as verified keepers, and how much junk was filtered out. The '94 scanned, 3 worth your time' proof — use it to show the sift working.",
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.get_scan_stats)
      },
      async () => {
        const stats = await scanStats(getApiServices().client);
        const output = {
          ...stats,
          summary: `${stats.ingestedTotal} listings scanned lifetime (${stats.ingestedLast24h} in the last 24h) — ${stats.keepersTotal} verified keepers surfaced, ${stats.rejectedTotal} junk listings filtered out before wasting anyone's time.`,
          presentationInstructions: "Use this as a concise proof of filtering, e.g. scanned versus worth-your-time. Do not turn pipeline statistics into inventory claims."
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "declare_want",
      {
        title: "Declare a want",
        description: "Declares a persistent Hoardr want for the authenticated human (or the human who delegated to this agent). Hoardr then watches incoming free-stuff inventory against it. This does not claim items and cannot pay for anything. Tell the human the want is active and use check_matches for results.",
        inputSchema: declareWantInputShape,
        annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.declare_want)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = {
          query: args.query,
          ...(args.category ? { category: args.category } : {}),
          ...(args.maxValueCents !== undefined ? { maxPriceCents: args.maxValueCents } : {}),
          ...geoInput(args)
        };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.declareWant",
          idempotencyKey: deterministicIdempotencyKey("mcp-declare-want", userId, input),
          commandInput: input,
          eventType: "demand.want_declared",
          eventPayload: (response) => ({
            wantId: (response.want as { id: string }).id,
            userId,
            matchCount: (response.matches as unknown[]).length,
            occurredAt: new Date().toISOString()
          }),
          execute: async (tx) => {
            const want = await tx.demand.declareWant(userId, input);
            const matches = await tx.demand.matchWantAgainstActiveListings(want);
            for (const match of matches.slice(0, 10)) {
              await tx.demand.markMatchAlerted(match.id);
              await tx.ledger.notify({
                userId,
                type: "demand.match_alerted",
                title: "New match found",
                body: match.worthExplanation,
                dataJson: { matchId: match.id, listingId: match.listingId, wantId: want.id }
              });
            }
            const publicWant = { ...(want as unknown as Record<string, unknown>) };
            delete publicWant.embedding;
            return { want: publicWant, matches: matches as unknown as Record<string, unknown>[] };
          }
        });
        const want = result.response.want as unknown as Want;
        const output = {
          want: {
            ...projectWantForAgent(want),
            ...(args.maxValueCents !== undefined ? { maxValueCents: args.maxValueCents } : {})
          },
          summary: `Want “${want.query}” is ${want.status.toLowerCase()}. Hoardr will evaluate new inventory against it; use check_matches before telling the human anything is available.`,
          presentationInstructions: "Confirm the want in one short sentence, including its location radius if one was set. Do not imply that any item has been found or claimed yet.",
          resultCount: 1
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "list_wants",
      {
        title: "List wants",
        description: "Lists the authenticated human's Hoardr wants with lifecycle status, constraints, and pickup geography. Use this before updating or withdrawing a want so you operate on the correct want id.",
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.list_wants)
      },
      async (ctx) => {
        const userId = demandUserId(ctx);
        const wants = (await getApiServices().demand.listWantsForUser(userId)).map(projectWantForAgent);
        const active = wants.filter((want) => want.status === "ACTIVE").length;
        const output = {
          wants,
          activeCount: active,
          summary: `${wants.length} want${wants.length === 1 ? "" : "s"} on file — ${active} active. Present concise status rows with want ids only when the human needs them.`,
          presentationInstructions: "Summarize active wants first and clearly label paused, filled, or withdrawn wants. Do not present internal embeddings or implementation details.",
          resultCount: wants.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "update_want",
      {
        title: "Update want status",
        description: "Changes a want lifecycle state through Hoardr's demand service: ACTIVE resumes it, PAUSED suspends it, FILLED marks the need met, and WITHDRAWN abandons it. This does not claim any matched item.",
        inputSchema: updateWantInputShape,
        annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.update_want)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = { wantId: args.wantId, status: args.status };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.updateWantStatus",
          idempotencyKey: deterministicIdempotencyKey("mcp-update-want-status", userId, input),
          commandInput: input,
          eventType: "demand.want_status_updated",
          eventPayload: () => ({ wantId: input.wantId, status: input.status, occurredAt: new Date().toISOString() }),
          execute: async (tx) => ({ want: (await tx.demand.updateWantStatus(userId, input.wantId, input.status)) as unknown as Record<string, unknown> })
        });
        const want = result.response.want as unknown as Want;
        const output = {
          want: projectWantForAgent(want),
          summary: `Want “${want.query}” is now ${want.status}.`,
          presentationInstructions: "Confirm the lifecycle change plainly. If the want was paused or withdrawn, tell the human Hoardr will stop treating it as active; do not discuss claims or payments.",
          resultCount: 1
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "withdraw_want",
      {
        title: "Withdraw want",
        description: "Withdraws a want so Hoardr stops matching it. Use only when the human explicitly wants to abandon the need; prefer PAUSED via update_want for a temporary stop.",
        inputSchema: wantIdInputShape,
        annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.withdraw_want)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = { wantId: args.wantId, status: "WITHDRAWN" as const };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.updateWantStatus",
          idempotencyKey: deterministicIdempotencyKey("mcp-update-want-status", userId, input),
          commandInput: input,
          eventType: "demand.want_status_updated",
          eventPayload: () => ({ wantId: input.wantId, status: input.status, occurredAt: new Date().toISOString() }),
          execute: async (tx) => ({ want: (await tx.demand.updateWantStatus(userId, input.wantId, input.status)) as unknown as Record<string, unknown> })
        });
        const want = result.response.want as unknown as Want;
        const output = {
          want: projectWantForAgent(want),
          summary: `Want “${want.query}” was withdrawn.`,
          presentationInstructions: "Tell the human the want is withdrawn and no longer active. Do not frame this as deleting history or claiming any item.",
          resultCount: 1
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "check_matches",
      {
        title: "Check want matches",
        description: "Reads the authenticated human's current Hoardr matches, sorted by worth. Each result includes the judge verdict when available, worth explanation, fair value estimate, and canonical public hoardr listing URL. Always present top items with their hoardr URLs; never claim that an item has been claimed or reserved.",
        inputSchema: checkMatchesInputShape,
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.check_matches)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const cap = Math.min(30, Math.max(1, args.maxResults ?? 10));
        const services = getApiServices();
        const contexts = await services.demand.listMatchesForUser(userId, Math.max(30, cap));
        const verdicts = await latestVerdictsForListings(services.client, contexts.map((context) => context.listing.id));
        const matches = projectMatchesForAgent(contexts, verdicts, productWebBaseUrl(), cap);
        const keepers = matches.filter((match) => match.verdict === "keeper").length;
        const output = {
          matches,
          summary: `${matches.length} match${matches.length === 1 ? "" : "es"} returned — ${keepers} verified keeper${keepers === 1 ? "" : "s"}. Present top items with their hoardr URLs and worth explanations.`,
          presentationInstructions: "Present the highest-worth matches first. Include each item's title, concise worth explanation, fair value when present, and canonical hoardr URL. Explicitly say matches are opportunities, not claims or reservations.",
          resultCount: matches.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "browse_local_inventory",
      {
        title: "Browse local inventory",
        description: "Browses Hoardr's freshest verified-keeper inventory — the 'what's good today' surface. Newest first, filterable by catalog facets (category, era/style, material, transport size) and pickup distance. Always hand canonical hoardr URLs back to the human; never say an item is claimed or reserved.",
        inputSchema: browseInventoryInputShape,
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.browse_local_inventory)
      },
      async (args) => {
        if ((args.latitude === undefined) !== (args.longitude === undefined)) {
          throw new Error("latitude and longitude must be provided together.");
        }
        if (args.maxDistanceKm !== undefined && args.latitude === undefined) {
          throw new Error("maxDistanceKm requires latitude and longitude.");
        }
        const services = getApiServices();
        const sql = sqlExecutorFromRepository(services.client);
        if (!sql) throw new Error("Inventory browse requires the SQL-backed repository.");
        const limit = Math.min(60, Math.max(1, args.maxResults ?? 30));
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
        const output = {
          items,
          summary: `${items.length} fresh verified keeper${items.length === 1 ? "" : "s"} in the last ${windowHours}h. Present the best items with their hoardr URLs.`,
          presentationInstructions: "All items are judge-verified keepers, newest first. For each presented item include title, concise worth note, transport size when relevant, and the canonical hoardr URL; do not say anything is claimed or reserved.",
          resultCount: items.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "get_taste_profile",
      {
        title: "Get taste profile",
        description: "Reads the human's taste profile: physical constraints (vehicle, carry crew, stairs), the top countable taste-ledger tags, and the taste constitution. Read at the start of a curation turn so recommendations respect declared physics and learned taste.",
        inputSchema: {},
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.get_taste_profile)
      },
      async (ctx) => {
        const userId = demandUserId(ctx);
        const doc = await getApiServices().demand.getTasteProfile(userId);
        const output = doc === undefined
          ? {
            profile: null,
            summary: "No taste profile yet — physics, taste ledger, and constitution are empty. Learn from corrections via update_taste_profile.",
            presentationInstructions: "Do not invent preferences. When the human states a physical constraint or taste correction, persist it via update_taste_profile.",
            resultCount: 0
          }
          : (() => {
            const topTags = Object.entries(doc.tagWeightsJson)
              .map(([tag, weight]) => ({ tag, pos: weight.pos, neg: weight.neg, sat: weight.sat ?? 0, net: weight.pos - weight.neg }))
              .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
              .slice(0, 15);
            return {
              profile: { physics: doc.physicsJson, topTags, constitution: doc.constitutionJson, signalCount: doc.signalsJson.length },
              summary: `Taste profile: ${Object.keys(doc.physicsJson).length} physics entries, ${topTags.length} top ledger tags, ${Object.keys(doc.constitutionJson).length} constitution entries, ${doc.signalsJson.length} signals on file.`,
              presentationInstructions: "Use the physics floors and top tags to ground curation — never surface items the declared physics rule out. The ledger is evidence, not gospel; explicit human statements always win.",
              resultCount: topTags.length
            };
          })();
        return toolResult(output);
      }
    );

    server.registerTool(
      "update_taste_profile",
      {
        title: "Update taste profile",
        description: "Persists an explicit taste or physics correction the human stated ('I only have a Honda Fit', 'no IKEA flatpack', 'I own a walnut credenza') with provenance. Use instead of remembering it in chat — corrections must be auditable, not buried.",
        inputSchema: updateTasteProfileInputShape,
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.update_taste_profile)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = {
          ...(args.physics !== undefined ? { physics: args.physics } : {}),
          ...(args.constitution !== undefined ? { constitution: args.constitution } : {}),
          ...(args.note !== undefined ? { note: args.note } : {})
        };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.updateTasteProfile",
          idempotencyKey: deterministicIdempotencyKey("mcp-taste-profile", userId, input),
          commandInput: input,
          eventType: "demand.taste_profile_updated",
          eventPayload: () => ({ userId, note: args.note ?? null, occurredAt: new Date().toISOString() }),
          execute: async (tx) => ({ profile: await tx.demand.updateTasteProfile(userId, input) })
        });
        const profile = result.response.profile as { physicsJson: Record<string, unknown>; tagWeightsJson: Record<string, unknown>; constitutionJson: Record<string, unknown> };
        return toolResult({
          updated: true,
          physicsKeys: Object.keys(profile.physicsJson),
          constitutionKeys: Object.keys(profile.constitutionJson),
          tagCount: Object.keys(profile.tagWeightsJson).length,
          summary: "Taste profile updated — the correction is now part of the auditable ledger and will shape scoring and curation.",
          presentationInstructions: "Confirm the correction in one short sentence. Do not promise retroactive rescoring of existing matches.",
          resultCount: 1
        });
      }
    );

    server.registerTool(
      "record_match_feedback",
      {
        title: "Record match feedback",
        description: "Records the human's decision on a match (passed / claimed / dropped_stale) with an optional reason. Reasons teach the taste ledger where the miss was: style, physics, condition, or saturation.",
        inputSchema: recordMatchFeedbackInputShape,
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.record_match_feedback)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = {
          matchId: args.matchId,
          outcome: args.outcome,
          ...(args.reason !== undefined ? { reason: args.reason } : {})
        };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.recordMatchOutcome",
          idempotencyKey: deterministicIdempotencyKey("mcp-match-feedback", userId, input),
          commandInput: input,
          eventType: "demand.match_feedback_recorded",
          eventPayload: () => ({ userId, matchId: args.matchId, outcome: args.outcome, reason: args.reason ?? null, occurredAt: new Date().toISOString() }),
          execute: async (tx) => ({ match: await tx.demand.recordMatchOutcome(userId, args.matchId, args.outcome, args.reason) })
        });
        const match = result.response.match as { match: { status: string } };
        return toolResult({
          recorded: true,
          matchStatus: match.match.status,
          summary: `Feedback recorded — the ${args.outcome}${args.reason ? ` (${args.reason})` : ""} folded into the taste ledger.`,
          presentationInstructions: "Acknowledge briefly; do not re-present the dismissed item. A claimed match may still fall through — never say it is secured.",
          resultCount: 1
        });
      }
    );

    server.registerTool(
      "create_project",
      {
        title: "Create a project",
        description: "Creates a project — a life-chapter hunt (moving, new baby, workshop) bundling a checklist of standing wants under one shared brief: area, radius, strictness, exclusions. Use when the human describes a multi-item chapter, after confirming the checklist with them. This does not claim items.",
        inputSchema: {
          title: z.string().min(1).max(120).describe("Short project name, e.g. 'SF Studio Move'."),
          goalPrompt: z.string().max(1_000).optional().describe("The human's original brief."),
          items: z.array(z.object({
            query: z.string().min(1).max(160),
            category: z.string().min(1).max(80).optional()
          })).min(1).max(24),
          areaLabel: z.string().min(1).max(160).optional(),
          latitude: z.number().min(-90).max(90).optional().describe("Must pair with longitude; never geocode."),
          longitude: z.number().min(-180).max(180).optional().describe("Must pair with latitude; never geocode."),
          radiusKm: z.number().positive().max(500).optional(),
          strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).optional(),
          exclusions: z.array(z.string().max(80)).max(12).optional()
        },
        annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.create_project)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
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
          callerScope: userId,
          commandName: "demand.createProject",
          idempotencyKey: deterministicIdempotencyKey("mcp-create-project", userId, { title: args.title, items: args.items }),
          commandInput: input,
          eventType: "demand.project_created",
          eventPayload: (response) => ({
            projectId: (response.project as { id: string }).id,
            userId,
            itemCount: (response.wants as unknown[]).length,
            occurredAt: new Date().toISOString()
          }),
          execute: async (tx) => {
            const created = await tx.demand.createProject(userId, input);
            for (const want of created.wants) {
              const matches = await tx.demand.matchWantAgainstActiveListings(want);
              for (const match of matches.slice(0, 5)) {
                await tx.demand.markMatchAlerted(match.id);
                await tx.ledger.notify({
                  userId,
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
        const output = {
          project: { id: project.id, title: project.title, itemCount: wants.length },
          items: wants.map((want) => ({ id: want.id, query: want.query, status: want.status })),
          summary: `Project “${project.title}” created with ${wants.length} checklist item${wants.length === 1 ? "" : "s"} — each is now a standing want sharing the project brief. Use check_matches before telling the human anything is available.`,
          presentationInstructions: "Confirm the project and read back the checklist compactly. Never imply items are already found or claimed.",
          resultCount: wants.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "list_projects",
      {
        title: "List projects",
        description: "Lists the authenticated human's projects with per-item checklist status. Use before updating a project or when the human asks how a life-chapter hunt is going.",
        annotations: { readOnlyHint: true, idempotentHint: true },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.list_projects)
      },
      async (ctx) => {
        const userId = demandUserId(ctx);
        const projects = await getApiServices().demand.listProjectsForUser(userId);
        const summaries = [];
        for (const project of projects) {
          const wants = await getApiServices().demand.listProjectWants(userId, project.id) ?? [];
          summaries.push({
            id: project.id,
            title: project.title,
            status: project.status,
            totalItems: wants.length,
            filledItems: wants.filter((want) => want.status === "FILLED").length,
            items: wants.map((want) => ({ id: want.id, query: want.query, status: want.status }))
          });
        }
        const output = {
          projects: summaries,
          summary: summaries.length === 0
            ? "No projects yet. When the human describes a life chapter (moving, new baby, workshop), propose building one with create_project."
            : `${summaries.length} project${summaries.length === 1 ? "" : "s"}: ${summaries.map((entry) => `“${entry.title}” ${entry.filledItems}/${entry.totalItems}`).join(", ")}.`,
          presentationInstructions: "Summarize progress compactly per project. Offer to add items, cross things off, or pause — never edit the checklist silently.",
          resultCount: summaries.length
        };
        return toolResult(output);
      }
    );

    server.registerTool(
      "update_project",
      {
        title: "Update a project",
        description: "Pauses, resumes, completes, archives, or retitles a project. Pause/resume propagates to every checklist want as one unit. This does not claim any matched item.",
        inputSchema: {
          projectId: z.string().min(1).describe("The project id from create_project or list_projects."),
          status: z.enum(["ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"]).optional(),
          title: z.string().min(1).max(120).optional(),
          exclusions: z.array(z.string().max(80)).max(12).optional()
        },
        annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false },
        scopeChallenge: requireMcpScopes(MCP_TOOL_REQUIRED_SCOPES.update_project)
      },
      async (args, ctx) => {
        const userId = demandUserId(ctx);
        const input = {
          ...(args.status ? { status: args.status } : {}),
          ...(args.title ? { title: args.title } : {}),
          ...(args.exclusions ? { constraintsJson: { exclusions: args.exclusions } } : {}),
          propagateToWants: true
        };
        const result = await getApiServices().runDomainCommand({
          callerScope: userId,
          commandName: "demand.updateProject",
          idempotencyKey: deterministicIdempotencyKey("mcp-update-project", userId, { projectId: args.projectId, ...input }),
          commandInput: { projectId: args.projectId, ...input },
          eventType: "demand.project_updated",
          eventPayload: () => ({ projectId: args.projectId, occurredAt: new Date().toISOString() }),
          execute: async (tx) => ({ project: await tx.demand.updateProject(userId, args.projectId, input) as unknown as Record<string, unknown> | undefined })
        });
        const project = result.response.project as { title?: string; status?: string } | undefined;
        const output = project
          ? {
              project,
              summary: `Project “${project.title ?? args.projectId}” updated${args.status ? ` — now ${args.status.toLowerCase()}, propagated to every checklist item` : ""}.`,
              presentationInstructions: "Confirm the change in one sentence, including the propagation to checklist items when status changed.",
              resultCount: 1
            }
          : {
              error: "Project not found.",
              summary: "No project with that id belongs to this human.",
              presentationInstructions: "Say the project was not found and offer list_projects.",
              resultCount: 0
            };
        return toolResult(output);
      }
    );
  }, {
    serverInfo: { name: "hoardr", version: "0.1.0" },
    telemetry: false
  });

  return withMcpAuth(handler, withMcpSurfaceScope(verifyToken), {
    required: true,
    resourceMetadataPath: "/.well-known/oauth-protected-resource"
  });
}

export function createProtectedResourceMetadataHandler() {
  return protectedResourceHandler({ authServerUrls: [process.env.BETTER_AUTH_URL ?? "http://localhost:8787"] });
}
