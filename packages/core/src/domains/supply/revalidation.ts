import type { Listing } from "@hoardr/contracts";

export type SourceRevalidationResult =
  | { outcome: "live"; checkedAt: string; httpStatus?: number }
  | { outcome: "gone"; checkedAt: string; httpStatus?: number; reason: string }
  | { outcome: "unknown"; checkedAt: string; reason: string };

export type ListingRevalidator = (listing: Listing) => Promise<SourceRevalidationResult>;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const gonePatterns = [
  /this posting has been deleted/i,
  /this posting has expired/i,
  /posting has been flagged for removal/i,
  /posting has been removed/i,
  /no longer available/i,
  /posting expired/i
];

/** Tombstone check over fetched source HTML — reused by the ingest poll so a
 *  post already deleted/flagged at scrape time is never ingested or refreshed. */
export function detectSourceGoneReason(html: string): string | undefined {
  const matched = gonePatterns.find((pattern) => pattern.test(html));
  return matched ? `source page matched ${matched}` : undefined;
}

function sourceUrlFor(listing: Listing): string | undefined {
  const sourceUrl = listing.attributesJson.sourceUrl;
  if (typeof sourceUrl === "string" && sourceUrl.startsWith("https://")) return sourceUrl;
  const url = listing.attributesJson.url;
  return typeof url === "string" && url.startsWith("https://") ? url : undefined;
}

async function fetchLimitedRedirects(fetchImpl: FetchLike, url: string, maxRedirects: number, timeoutMs: number): Promise<Response> {
  let current = url;
  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "HoardrSupplyRevalidator/1.0", accept: "text/html,application/xhtml+xml" }
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get("location");
      if (!location || redirectCount === maxRedirects) return response;
      const next = new URL(location, current);
      if (next.protocol !== "https:") return response;
      current = next.toString();
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error("redirect limit exceeded");
}

export function createHttpListingRevalidator(input: { fetchImpl?: FetchLike; timeoutMs?: number; maxRedirects?: number } = {}): ListingRevalidator {
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? 5_000;
  const maxRedirects = input.maxRedirects ?? 2;
  return async (listing) => {
    const checkedAt = new Date().toISOString();
    const url = sourceUrlFor(listing);
    if (!url) return { outcome: "unknown", checkedAt, reason: "listing has no revalidatable source URL" };
    try {
      const response = await fetchLimitedRedirects(fetchImpl, url, maxRedirects, timeoutMs);
      if (response.status === 404 || response.status === 410) {
        return { outcome: "gone", checkedAt, httpStatus: response.status, reason: `source returned ${response.status}` };
      }
      if (!response.ok) return { outcome: "unknown", checkedAt, reason: `source returned ${response.status}` };
      const body = (await response.text()).slice(0, 300_000);
      const goneReason = detectSourceGoneReason(body);
      if (goneReason) return { outcome: "gone", checkedAt, httpStatus: response.status, reason: goneReason };
      return { outcome: "live", checkedAt, httpStatus: response.status };
    } catch (error) {
      return { outcome: "unknown", checkedAt, reason: error instanceof Error ? error.message : String(error) };
    }
  };
}
