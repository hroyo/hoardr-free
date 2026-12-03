import { describe, expect, it } from "vitest";
import type { IngestListingInput, Listing } from "@hoardr/contracts";
import { ingestCraigslistSfFree, parseCraigslistDetailHtml, parseCraigslistSearchHtml } from "../../apps/actors/src/craigslist";
import { SupplyService, type ExternalListingCandidate, type SupplyRepository } from "../../packages/core/src/domains/supply/service";

const searchFixture = `
<html><body><ol>
<li class="cl-static-search-result" title="Oak end table painted not broken">
  <a href="https://www.craigslist.org/view/d/capitola-oak-end-table-painted-not/token123">
    <div class="title">Oak end table painted not broken</div>
    <div class="details"><div class="price">$0</div><div class="location">Capitola &amp; Soquel</div></div>
  </a>
</li>
<li class="cl-static-search-result" title="Floor lamp">
  <a href="https://www.craigslist.org/view/d/petaluma-floor-lamp/token456">
    <div class="title">Floor lamp</div>
    <div class="details"><div class="price">$0</div><div class="location">petaluma</div></div>
  </a>
</li>
</ol></body></html>`;

const detailFixture = `
<html><body>
<section id="postingbody">
  <div class="print-information print-qrcode-container"><p>QR Code Link to This Post</p><div class="print-qrcode"></div></div>
  Solid oak end table.<br>Good condition, pickup only.
</section>
<div id="map" class="viewposting" data-latitude="36.9741" data-longitude="-121.9533"></div>
<div class="mapaddress">Capitola Ave</div>
<script> var imgList = [{"url":"https://images.craigslist.org/example_600x450.jpg"}]; </script>
<p class="postinginfo">post id: 8010526368</p>
<p class="postinginfo reveal">posted: <time class="date timeago" datetime="2026-12-03T14:28:26-0800">2026-12-03 14:28</time></p>
</body></html>`;

describe("Craigslist parsing", () => {
  it("parses static search results from the no-JS HTML", () => {
    const results = parseCraigslistSearchHtml(searchFixture);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      externalKey: "token123",
      title: "Oak end table painted not broken",
      location: "Capitola & Soquel",
      priceText: "$0"
    });
  });

  it("parses detail facts used for exact-ID dedupe and listing metadata", () => {
    const detail = parseCraigslistDetailHtml(detailFixture);
    expect(detail).toMatchObject({
      postId: "8010526368",
      postedAt: "2026-12-03T22:28:26.000Z",
      imageUrls: ["https://images.craigslist.org/example_600x450.jpg"],
      latitude: 36.9741,
      longitude: -121.9533,
      mapAddress: "Capitola Ave"
    });
    expect(detail.description).toContain("Solid oak end table.");
    expect(detail.description).not.toContain("QR Code Link");
  });
});

function candidate(externalKey: string): ExternalListingCandidate {
  return {
    idempotencyKey: `test-${externalKey}` as IngestListingInput["idempotencyKey"],
    sourceId: "src_craigslist_sfbay_free",
    externalKey,
    url: "https://www.craigslist.org/view/d/example/token",
    title: "Oak table",
    description: "Solid oak",
    category: "furniture",
    pricingMode: "free",
    askPriceCents: 0,
    quantity: 1,
    neighborhood: "Capitola",
    imageKeys: [],
    attributesJson: {
      rawCaptureObjectKey: "raw/test-object.html",
      rawCapturePayloadHash: "abc123"
    },
    observedAt: "2026-12-03T22:28:26.000Z"
  };
}

class FakeSupplyRepository implements SupplyRepository {
  inserted: Listing[] = [];
  updated: string[] = [];
  rawCaptures: string[] = [];
  private readonly rows = new Map<string, Listing & { version: number }>();

  async ensureFirstPartySource(): Promise<string> { return "src_first_party"; }
  async ensureSource(input: { id: string }): Promise<string> { return input.id; }
  async insertRawCapture(input: { id: string }): Promise<void> { this.rawCaptures.push(input.id); }
  async insertListingWithCluster(input: { listing: Listing }): Promise<void> {
    this.inserted.push(input.listing);
    this.rows.set(`${input.listing.sourceId}:${input.listing.attributesJson.externalKey as string}`, { ...input.listing, version: 1 });
  }
  async findListing(id: string): Promise<(Listing & { version: number }) | undefined> {
    return [...this.rows.values()].find((listing) => listing.id === id);
  }
  async findListingBySourceExternalKey(sourceId: string, externalKey: string): Promise<(Listing & { version: number }) | undefined> {
    return this.rows.get(`${sourceId}:${externalKey}`);
  }
  async updateExternalListing(input: { listingId: string; title: string; attributesJson: Record<string, unknown> }): Promise<(Listing & { version: number }) | undefined> {
    this.updated.push(input.listingId);
    const existing = [...this.rows.values()].find((listing) => listing.id === input.listingId);
    return existing ? { ...existing, title: input.title, attributesJson: input.attributesJson, version: existing.version + 1 } : undefined;
  }
  async searchListings(): Promise<Listing[]> { return [...this.rows.values()]; }
  async claimListingAtomic(): Promise<never> { throw new Error("not used"); }
}

describe("external supply ingestion service", () => {
  it("inserts once and then exact-ID dedupes into an update", async () => {
    const repository = new FakeSupplyRepository();
    const service = new SupplyService(repository);
    const input = {
      source: { id: "src_craigslist_sfbay_free", kind: "craigslist" as const, externalKey: "sfbay-free", url: "https://sfbay.craigslist.org/search/zip" },
      listings: [candidate("8010526368")]
    };

    const first = await service.ingestExternalListings(input);
    expect(first.insertedCount).toBe(1);
    expect(first.newListings[0]?.status).toBe("ACTIVE");
    expect(first.newListings[0]?.attributesJson).toMatchObject({
      sourceKind: "craigslist",
      verification: "unverified_external",
      externalKey: "8010526368"
    });

    const second = await service.ingestExternalListings(input);
    expect(second.insertedCount).toBe(0);
    expect(second.updatedCount).toBe(1);
    expect(repository.inserted).toHaveLength(1);
    expect(repository.updated).toHaveLength(1);
    expect(new Set(repository.rawCaptures).size).toBe(1);
  });
});

describe("Craigslist ingestion orchestration", () => {
  it("archives raw HTML and posts normalized candidates through the API", async () => {
    const objects = new Map<string, string>();
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url.includes("/commands/ingest-external-listings")) {
        return new Response(JSON.stringify({ ingestion: { insertedCount: 1, updatedCount: 0 } }), { status: 200 });
      }
      return new Response(url.includes("/view/") ? detailFixture : searchFixture, { status: 200 });
    };

    const result = await ingestCraigslistSfFree({
      apiBaseUrl: "https://api.example.test",
      authToken: "token",
      fetchImpl,
      maxListings: 1,
      now: new Date("2026-12-04T00:00:00.000Z"),
      storage: {
        async putText(input) {
          objects.set(input.key, input.body);
          return { key: input.key };
        }
      }
    });

    expect(result.searchedCount).toBe(1);
    expect(result.insertedCount).toBe(1);
    expect(result.objectKeys).toHaveLength(2);
    expect([...objects.keys()].some((key) => key.includes("search"))).toBe(true);
    expect([...objects.keys()].some((key) => key.includes("detail-token123"))).toBe(true);

    const apiCall = calls.find((call) => call.url.includes("/commands/ingest-external-listings"));
    expect(apiCall?.init?.headers).toMatchObject({ "x-hoardr-internal-token": "token" });
    const body = JSON.parse(String(apiCall?.init?.body)) as { source: { kind: string }; listings: Array<Record<string, unknown>> };
    expect(body.source.kind).toBe("craigslist");
    expect(body.listings[0]).toMatchObject({
      externalKey: "8010526368",
      category: "furniture",
      pricingMode: "free"
    });
  });
});
