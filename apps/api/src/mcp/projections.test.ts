import { describe, expect, it } from "vitest";
import type { Listing, Match, Want } from "@hoardr/contracts";
import type { MatchWithContext } from "@hoardr/core";
import type { AgentVerdictSummary } from "../realtime/agent-reads.js";
import { MCP_TOOL_REQUIRED_SCOPES } from "./scopes.js";
import { projectMatchesForAgent, projectWantForAgent } from "./projections.js";

function want(overrides: Record<string, unknown> = {}): Want {
  return {
    id: "wnt_test",
    userId: "usr_test",
    query: "bookshelf",
    status: "ACTIVE",
    strictnessTier: "picky",
    maxPriceCents: 0,
    mandateJson: {
      pickupWindows: [],
      autoCommitMaxPriceCents: 0,
      escalationChannel: "push",
      exclusions: []
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  } as unknown as Want;
}

function listing(overrides: Record<string, unknown> = {}): Listing {
  return {
    id: "lst_test",
    clusterId: "clu_test",
    sourceId: "src_craigslist",
    title: "Solid wood bookshelf",
    description: "Free on curb",
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: "ACTIVE",
    imageKeys: [],
    attributesJson: {},
    lastSeenAt: "2026-01-01T00:00:00.000Z",
    freshUntil: "2026-01-02T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  } as unknown as Listing;
}

function match(overrides: Record<string, unknown> = {}): Match {
  return {
    id: "mtc_test",
    wantId: "wnt_test",
    listingId: "lst_test",
    status: "ALERTED",
    score: 0.5,
    worthExplanation: "Strong fit and free.",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  } as unknown as Match;
}

describe("MCP agent projections", () => {
  it("projects wants without embedding internals and converts geo units for agents", () => {
    const projected = projectWantForAgent(want({
      latitude: 37.7749,
      longitude: -122.4194,
      radiusKm: 12.5,
      minValueCents: 5000,
      embedding: [0.1, 0.2]
    }));

    expect(projected).toMatchObject({
      id: "wnt_test",
      status: "ACTIVE",
      latitude: 37.7749,
      longitude: -122.4194,
      radiusMeters: 12_500,
      minValueCents: 5000
    });
    expect(projected).not.toHaveProperty("embedding");
    expect(projectWantForAgent(want({ radiusKm: 25 }))).not.toHaveProperty("radiusMeters");
  });

  it("sorts matches by worth, applies the cap, and emits canonical listing URLs plus fair value", () => {
    const low = {
      match: match({ id: "mtc_low", score: 0.2, createdAt: "2026-01-01T00:00:00.000Z" }),
      want: want(),
      listing: listing({ id: "lst_low", title: "Low value shelf" })
    } satisfies MatchWithContext;
    const high = {
      match: match({ id: "mtc_high", listingId: "lst_high", score: 0.9, createdAt: "2026-01-01T01:00:00.000Z" }),
      want: want(),
      listing: listing({ id: "lst_high", title: "Great shelf", neighborhood: "Mission" })
    } satisfies MatchWithContext;
    const verdicts = new Map<string, AgentVerdictSummary>([
      ["lst_high", {
        listingId: "lst_high",
        verdict: "keeper",
        worthExplanation: "Real solid wood, not laminate.",
        fairValueLowCents: 8000,
        fairValueHighCents: 12000,
        conditionGrade: "good"
      }]
    ]);

    const projected = projectMatchesForAgent([low, high], verdicts, "https://dev.hoardr.free/", 1);

    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({
      matchId: "mtc_high",
      title: "Great shelf",
      url: "https://dev.hoardr.free/listing/lst_high",
      verdict: "keeper",
      fairValueCents: { low: 8000, high: 12000 },
      neighborhood: "Mission"
    });
  });

  it("keeps the MCP surface scoped to read/write demand operations and free of claim, exchange, or payment tools", () => {
    expect(MCP_TOOL_REQUIRED_SCOPES).toEqual({
      search_free_stuff: ["mcp:read"],
      get_scan_stats: ["mcp:read"],
      declare_want: ["mcp:write"],
      list_wants: ["mcp:read"],
      update_want: ["mcp:write"],
      withdraw_want: ["mcp:write"],
      check_matches: ["mcp:read"],
      browse_local_inventory: ["mcp:read"],
      get_taste_profile: ["mcp:read"],
      update_taste_profile: ["mcp:write"],
      record_match_feedback: ["mcp:write"]
    });
    expect(Object.keys(MCP_TOOL_REQUIRED_SCOPES).join(" ")).not.toMatch(/claim|exchange|payment|pay/i);
  });
});
