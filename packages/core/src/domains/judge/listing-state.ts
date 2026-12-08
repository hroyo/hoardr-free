import type { Listing } from "@hoardr/contracts";
import type { TypedJudgeAnswers } from "./service.js";

/**
 * The deterministic write-pass (plan 14): every fact code can honestly extract
 * at $0, written before the model runs. Rules — verifiable by looking, raw
 * structure not interpretation, no gates, model can't override, untrusted
 * text stays marked. The output artifact is `listingState`: a namespaced,
 * typed document the chat renderer serializes into the prompt and a Jev-style
 * renderer consumes as `state` verbatim — one write-pass, two renderers.
 *
 * Namespaces follow what questions interrogate, not where data came from.
 * Receipt-only facts (capture keys, positions, hashes) never enter the state.
 */

const SHORTENER_DOMAINS = new Set([
  "a.co", "amzn.to", "bit.ly", "t.co", "tinyurl.com", "goo.gl", "ow.ly", "is.gd", "rb.gy", "cutt.ly", "shorturl.at", "rebrand.ly"
]);

const URL_PATTERN = /(https?:\/\/[^\s<>"')\]]+|mailto:[^\s<>"')\]]+|tel:[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/gi;

export type ListingLinkItem = {
  url: string;
  scheme: "https" | "http" | "mailto" | "tel";
  domain: string;
  position: "title" | "description";
  isShortener: boolean;
  isCraigslist: boolean;
};

export type ListingTextFacts = {
  links: {
    count: number;
    domains: string[];
    has_shortener: boolean;
    has_cl_self_link: boolean;
    has_mailto: boolean;
    has_tel: boolean;
  };
  /** Receipt-side detail: the model needs what the links are, not the URLs. */
  linkItems: ListingLinkItem[];
  /** First non-zero stated dollar amount ("$250", "250 dollars"), verbatim — a fact about the text, not a payment judgment. Null when no amount appears. */
  payment_ask_cents: number | null;
};

const MONEY_ASK_PATTERN = /\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|\b(\d+(?:,\d{3})*)\s*(?:dollars?|usd)\b/gi;

function extractPaymentAskCents(title: string, description: string): number | null {
  for (const match of `${title}\n${description}`.matchAll(MONEY_ASK_PATTERN)) {
    const group = match[1] ?? match[2];
    if (!group) continue;
    const raw = group.replace(/,/g, "");
    const cents = Math.round(Number(raw) * 100);
    if (cents > 0 && cents <= 100_000_000) return cents;
  }
  return null;
}

export function extractTextFacts(title: string, description: string): ListingTextFacts {
  const linkItems: ListingLinkItem[] = [];
  const scan = (text: string, position: ListingLinkItem["position"]) => {
    for (const match of text.matchAll(URL_PATTERN)) {
      const url = match[0];
      const scheme = url.startsWith("mailto:") ? "mailto" : url.startsWith("tel:") ? "tel" : url.toLowerCase().startsWith("https") ? "https" : "http";
      let domain = url.replace(/^(https?:\/\/|mailto:|tel:)/i, "").split(/[\/?#@:]/)[0]!.toLowerCase().replace(/^www\./, "");
      if (scheme === "mailto" || scheme === "tel") domain = "(contact)";
      linkItems.push({ url: url.slice(0, 300), scheme, domain, position, isShortener: SHORTENER_DOMAINS.has(domain), isCraigslist: domain.endsWith("craigslist.org") });
    }
  };
  scan(title, "title");
  scan(description, "description");

  return {
    links: {
      count: linkItems.length,
      domains: [...new Set(linkItems.filter((item) => item.scheme === "https" || item.scheme === "http").map((item) => item.domain))],
      has_shortener: linkItems.some((item) => item.isShortener),
      has_cl_self_link: linkItems.some((item) => item.isCraigslist),
      has_mailto: linkItems.some((item) => item.scheme === "mailto"),
      has_tel: linkItems.some((item) => item.scheme === "tel")
    },
    linkItems,
    payment_ask_cents: extractPaymentAskCents(title, description)
  };
}

/**
 * `listingState` — the product's data model (plan 15): one document produced by
 * external parsers and the future giver producer, consumed source-agnostically
 * by the question battery. `listing.*` free-text fields are UNTRUSTED content
 * inside an otherwise system-controlled document.
 */
export type ListingState = {
  listing: { title: string; description: string; declared_category?: string };
  post: { source: string; posted_at?: string; age_hours?: number; neighborhood?: string };
  /**
   * photo_count = photos declared on the source post (page imgList when known,
   * else best stored estimate) — deliberately distinct from `photos` /
   * `imageKeys`, which are the copies *we* hold. Declared > stored is itself a
   * fact (partial capture), and the prompt renders the two under different
   * labels so the model reconciles rather than sees a contradiction.
   */
  media: { photo_count: number; photos?: string[] };
  links: ListingTextFacts["links"];
  contact: { reply_channel?: boolean; map_pin: "exact" | "approx" | "none" };
  dedupe: { clustered: boolean; cluster_size: number | null; prior_verdict: string | null };
};

export function buildListingState(listing: Listing, answers: TypedJudgeAnswers): ListingState {
  const source = answers.sourceKind ?? "first_party";
  // The page-declared count wins when the parser recorded one — stored arrays
  // are capped (externalImageUrls at 8) or count processed copies (imageKeys),
  // not photos on the post. The heuristic covers first-party and pre-P0 rows.
  const declaredPhotoCount = listing.attributesJson.sourcePhotoCount;
  const photoCount = typeof declaredPhotoCount === "number"
    ? declaredPhotoCount
    : Math.max(
      listing.imageKeys.length,
      Array.isArray(listing.attributesJson.photos) ? listing.attributesJson.photos.length : 0,
      Array.isArray(listing.attributesJson.externalImageUrls) ? listing.attributesJson.externalImageUrls.length : 0
    );
  const mapPin = listing.latitude !== undefined && listing.longitude !== undefined ? "exact" : listing.neighborhood ? "approx" : "none";
  return {
    listing: {
      title: listing.title,
      description: listing.description,
      ...(listing.category ? { declared_category: listing.category } : {})
    },
    post: {
      source,
      ...(answers.sourcePostedAt ? { posted_at: answers.sourcePostedAt } : {}),
      ...(answers.postAgeHours !== undefined ? { age_hours: answers.postAgeHours } : {}),
      ...(listing.neighborhood ? { neighborhood: listing.neighborhood } : {})
    },
    media: {
      photo_count: photoCount,
      ...(listing.imageKeys.length > 0 ? { photos: listing.imageKeys } : {})
    },
    links: {
      count: answers.linksCount ?? 0,
      domains: answers.linkDomains ?? [],
      has_shortener: answers.hasShortener === true,
      has_cl_self_link: answers.hasClSelfLink === true,
      has_mailto: answers.hasMailto === true,
      has_tel: answers.hasTel === true
    },
    contact: {
      // Platform-guaranteed on CL and first-party; unknown elsewhere. Demoted
      // as a signal on CL ACTIVE (constant), kept in the contract for sources
      // where it can vary.
      ...(source === "craigslist" || source === "first_party" ? { reply_channel: true } : {}),
      map_pin: mapPin
    },
    dedupe: {
      // clustered = dedupe matched this post into an existing cluster (the
      // attributesJson.dedupe record exists). clusterId alone proves nothing —
      // singleton listings get fresh cluster ids at ingest. cluster_size needs
      // a count query (P1); prior_verdict is verdict carry-over (P1).
      clustered: answers.clustered === true,
      cluster_size: null,
      prior_verdict: null
    }
  };
}

/** Model-bound view: the state minus verbatim untrusted text fields. */
export function listingStateForPrompt(state: ListingState): Record<string, unknown> {
  const { listing: _untrusted, ...rest } = state;
  return { ...rest, listing: { declared_category: state.listing.declared_category ?? null } };
}
