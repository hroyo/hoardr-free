import { createMcpHandler, protectedResourceHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { getApiServices } from "../realtime/composition.js";
import { latestVerdictsForListings, productWebBaseUrl, scanStats } from "../realtime/agent-reads.js";

/**
 * The agent-facing MCP surface. Design contract for the pitch path:
 * read-only tools, publishable demo credentials, and responses that always
 * carry canonical hoardr URLs an agent can hand back to its human.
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

export function createWave0McpHandler(verifyToken: typeof verifyMcpToken = verifyMcpToken) {
  const handler = createMcpHandler((server) => {
    server.registerTool(
      "search_free_stuff",
      {
        title: "Search free stuff",
        description: "Searches Hoardr's live, judge-verified free-stuff inventory (Craigslist free, curb alerts, first-party posts). Each item has been scanned by Hoardr's judge pipeline — keeper verdicts mean a real gem, not junk. Always hand the included hoardr URL back to the human so they can inspect or claim the find.",
        inputSchema: searchInputShape,
        annotations: { readOnlyHint: true, idempotentHint: true }
      },
      async (args) => {
        const services = getApiServices();
        const limit = Math.min(15, Math.max(1, args.maxResults ?? 8));
        const listings = await services.supply.searchListings({ ...(args.query ? { query: args.query } : {}), limit: limit * 2 });
        const active = listings.filter((listing) => listing.status === "ACTIVE").slice(0, limit);
        const verdicts = await latestVerdictsForListings(services.client, active.map((listing) => listing.id));
        const base = productWebBaseUrl();
        const items = active.map((listing) => {
          const verdict = verdicts.get(listing.id);
          return {
            title: listing.title,
            url: `${base}/listing/${listing.id}`,
            verdict: verdict?.verdict ?? "unjudged",
            worth: verdict?.worthExplanation || undefined,
            condition: verdict?.conditionGrade,
            fairValueCents: verdict && verdict.fairValueHighCents > 0 ? { low: verdict.fairValueLowCents, high: verdict.fairValueHighCents } : undefined,
            category: listing.category ?? undefined,
            neighborhood: listing.neighborhood ?? undefined
          };
        });
        items.sort((a, b) => (a.verdict === "keeper" ? 0 : 1) - (b.verdict === "keeper" ? 0 : 1));
        const keepers = items.filter((item) => item.verdict === "keeper").length;
        const output = {
          items,
          summary: `${items.length} fresh finds — ${keepers} verified keeper${keepers === 1 ? "" : "s"}. Present the best items with their hoardr URLs.`,
          resultCount: items.length
        };
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output) }],
          structuredContent: output
        };
      }
    );

    server.registerTool(
      "get_scan_stats",
      {
        title: "Get scan stats",
        description: "Live Hoardr pipeline statistics: how many listings the agent has scanned, how many survived the judge as verified keepers, and how much junk was filtered out. The '94 scanned, 3 worth your time' proof — use it to show the sift working.",
        annotations: { readOnlyHint: true, idempotentHint: true }
      },
      async () => {
        const stats = await scanStats(getApiServices().client);
        const output = {
          ...stats,
          summary: `${stats.ingestedTotal} listings scanned lifetime (${stats.ingestedLast24h} in the last 24h) — ${stats.keepersTotal} verified keepers surfaced, ${stats.rejectedTotal} junk listings filtered out before wasting anyone's time.`
        };
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output) }],
          structuredContent: output
        };
      }
    );
  }, {
    serverInfo: { name: "hoardr", version: "0.1.0" },
    telemetry: false
  });

  return withMcpAuth(handler, verifyToken, {
    required: true,
    requiredScopes: ["mcp:read"],
    resourceMetadataPath: "/.well-known/oauth-protected-resource"
  });
}

export function createProtectedResourceMetadataHandler() {
  return protectedResourceHandler({ authServerUrls: [process.env.BETTER_AUTH_URL ?? "http://localhost:8787"] });
}
