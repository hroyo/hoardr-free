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

const BOILERPLATE_PATTERNS = [
  /text\s+show\s+contact\s+info/gi,
  /show\s+contact\s+info/gi,
  /qr\s+code\s+link\s+to\s+this\s+post/gi
];

const EFFORT_PATTERN = /\b(heavy|stairs?|truck|help (?:carry|load|lift)|two people|lifting|dolly)\b/gi;
const DEADLINE_PATTERN = /\b(must go|gone by|pick ?up by|by (?:this )?(?:weekend|tonight|friday|saturday|sunday)|asap|today only|first come[,.]?\s*first served?)\b[^,.;]{0,40}/i;
const QUANTITY_PATTERN = /\b((?:set|pair|lot|box|bag|bundle|pack) of \d+|(?:set|pair|lot|box|bag|bundle|pack) of (?:a |the )?\w+|\d+\s*(?:pack|pc|piece|count|ct)\b)\b[^,.;]{0,24}/i;
const CURB_ALERT_PATTERN = /curb\s*alert/i;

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
  claims: {
    ask_price_present: boolean;
    description_length: number;
    /** Strict: boilerplate phrase present AND almost nothing else — the corpse class. */
    boilerplate_only: boolean;
    quantity_hint?: string;
    effort_hints: string[];
    must_go_by?: string;
  };
  curb_alert: boolean;
};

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

  const combined = `${title}\n${description}`;
  let residual = description;
  let hadBoilerplate = false;
  for (const pattern of BOILERPLATE_PATTERNS) {
    if (pattern.test(residual)) hadBoilerplate = true;
    residual = residual.replace(pattern, " ");
  }
  const trimmedDescription = description.trim();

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
    claims: {
      ask_price_present: /\$\s*\d+/.test(combined),
      description_length: trimmedDescription.length,
      boilerplate_only: hadBoilerplate && residual.replace(/[\s\W]+/g, " ").trim().length < 15,
      ...(QUANTITY_PATTERN.test(combined) ? { quantity_hint: combined.match(QUANTITY_PATTERN)![0].trim().slice(0, 60) } : {}),
      effort_hints: [...new Set([...combined.matchAll(EFFORT_PATTERN)].map((match) => match[1]!.toLowerCase()))],
      ...(DEADLINE_PATTERN.test(combined) ? { must_go_by: combined.match(DEADLINE_PATTERN)![0].trim().slice(0, 80) } : {})
    },
    curb_alert: CURB_ALERT_PATTERN.test(combined)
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
  contact: { reply_channel?: boolean; map_pin: "exact" | "approx" | "none"; curb_alert: boolean };
  claims: ListingTextFacts["claims"];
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
      map_pin: mapPin,
      curb_alert: answers.curbAlert === true
    },
    claims: {
      ask_price_present: answers.askPricePresent === true,
      description_length: answers.descriptionLength ?? listing.description.trim().length,
      boilerplate_only: answers.boilerplateOnly === true,
      ...(answers.quantityHint ? { quantity_hint: answers.quantityHint } : {}),
      effort_hints: answers.effortHints ?? [],
      ...(answers.mustGoBy ? { must_go_by: answers.mustGoBy } : {})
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
