import type { CatalogProjection, Claim, ExchangeTurn, ExchangeTurnPayload, Listing, Match, Want } from "@hoardr/contracts";
import { originHeaders } from "./origin-headers";
import { authCredentialHeaders } from "./auth-credentials";

export type NotificationView = {
  id: string;
  type: string;
  title: string;
  body: string;
  dataJson: Record<string, unknown>;
  status: "unread" | "read";
  createdAt: string;
};

export async function fetchNotifications(): Promise<NotificationView[]> {
  const data = await request<{ notifications: NotificationView[] }>("/v1/identity/notifications",);
  return data.notifications;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await request(`/v1/identity/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: "POST",
    idempotencyKey: `web-notif-read-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: {}
  });
}

export type ListingPhotoView = {
  id: string;
  position: number;
  width: number;
  height: number;
  aspectRatio: number;
  thumbhash?: string;
  dominantHex?: string;
  variants: Record<string, { key: string; width: number; height: number; bytes: number; contentType: string; url: string }>;
};

export type ListingWithPhotos = Listing & {
  photos?: ListingPhotoView[];
  /** Faceted-browse extras (GET /listings browse path hydrates these per row):
   * latest verdict grade + the judge-projected facet bag — the strictness
   * dial's filter surface. Absent on search-path rows. */
  conditionGrade?: "new" | "like_new" | "good" | "fair" | "poor" | "unknown";
  catalogProjection?: CatalogProjection;
  /** Jev-verified companion-object requirements {tag: probability} — feeds
   * the "no fireplace" lacks chip on the pass strip (plan 21 §5 item 6). */
  requires?: Record<string, number>;
  /** for_you ranker output — why this row sits where it does (Slice 3). */
  feedRank?: { score: number; reasons: string[]; wildcard: boolean; wildcardControl: boolean };
  /** Tier-1.5 Curator profile — present only on swept keepers (never on curb
   * alerts or pre-sweep inventory). Card rendering treats every field as
   * optional progressive enhancement over the raw listing. */
  desire?: {
    pickerHook?: string;
    heroPhotoIndex?: number;
    brand?: string | null;
    brandModel?: string | null;
    craftTier?: string;
    dealShock?: number;
    scrollStopper?: number;
    whyNotable?: string | null;
  };
};

export function photoUrl(photo: ListingPhotoView | undefined, preferred: "thumb" | "card" | "full" = "card"): string | undefined {
  if (!photo) return undefined;
  return photo.variants[preferred]?.url ?? photo.variants.card?.url ?? photo.variants.full?.url ?? photo.variants.thumb?.url;
}

export type SessionUser = {
  id: string;
  email: string;
  name?: string;
};

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/$/, "");
}

async function request<T>(path: string, options: {
  method?: "GET" | "POST";
  body?: unknown;
  idempotencyKey?: string;
} = {}): Promise<T> {
  const credentialHeaders = await authCredentialHeaders();
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...originHeaders(apiBaseUrl()),
      ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      ...credentialHeaders,
      ...(options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {})
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) as Record<string, unknown> : {};
  if (!response.ok) {
    throw new Error(typeof data.message === "string" ? data.message : `Request failed with status ${response.status}.`);
  }
  return data as T;
}



export async function postAuthed<T>(path: string, body: unknown, idempotencyKey: string): Promise<T> {
  return request<T>(path, { method: "POST", body, idempotencyKey });
}

export async function fetchListings(query?: string): Promise<ListingWithPhotos[]> {
  const suffix = query ? `?query=${encodeURIComponent(query)}` : "";
  const data = await request<{ listings: ListingWithPhotos[] }>(`/v1/supply/listings${suffix}`,);
  return data.listings;
}

export type PublicListingView = {
  id: string;
  title: string;
  description: string;
  category?: string;
  neighborhood?: string;
  status: string;
  pricingMode: string;
  quantityTotal: number;
  quantityRemaining: number;
  photos?: ListingPhotoView[];
  verdict?: {
    verdict: string;
    worthExplanation: string;
    conditionGrade: string;
  };
  external?: {
    sourceKind: string;
    sourceName: string;
    sourceUrl?: string;
    verification: string;
  };
};

/** Anonymous read shape behind agent-handed URLs — no token required. */
export async function fetchPublicListing(id: string): Promise<PublicListingView> {
  const data = await request<{ listing: PublicListingView }>(`/v1/supply/public/listings/${encodeURIComponent(id)}`);
  return data.listing;
}

export type PilePhotoSample = { url: string; listingId?: string; category?: string; canonicalCategory?: string; subcategory?: string };

/** Anonymous thumbnail sample for the guest sign-in pile — decorative only. */
export async function fetchPilePhotoSample(limit = 24): Promise<PilePhotoSample[]> {
  const data = await request<{ items?: unknown; urls?: unknown }>(`/v1/supply/public/photo-sample?limit=${limit}`);
  if (Array.isArray(data.items)) {
    return data.items
      .map((item): PilePhotoSample | undefined => {
        if (typeof item !== "object" || item === null) return undefined;
        const record = item as Record<string, unknown>;
        if (typeof record.url !== "string") return undefined;
        return {
          url: record.url,
          ...(typeof record.listingId === "string" ? { listingId: record.listingId } : {}),
          ...(typeof record.canonicalCategory === "string" ? { canonicalCategory: record.canonicalCategory } : {}),
          ...(typeof record.subcategory === "string" ? { subcategory: record.subcategory } : {}),
          ...(typeof record.category === "string" ? { category: record.category } : {})
        };
      })
      .filter((item): item is PilePhotoSample => Boolean(item));
  }
  return Array.isArray(data.urls)
    ? data.urls.filter((url): url is string => typeof url === "string").map((url) => ({ url }))
    : [];
}

/** Judge-projected catalog facets joined onto the detail response (JEV §6)
 * — `infoGaps` drives the dig-deeper affordance. */
export type ListingAttrs = {
  infoGaps?: string[];
  functionalStatus?: string;
  mechanicalOrPowered?: boolean;
  wearUndisclosed?: boolean;
  photoQuality?: string;
  itemOutdoors?: boolean;
  curbAlert?: boolean;
};

/** ?debug=1 verification payload — everything the pipeline wrote about the
 * listing: latest verdict + battery receipt (typedAnswersJson incl. jevRaw,
 * deterministic checks, vetoes), the Curator's desire_profile, verified
 * requires tags, and the raw ingest attributesJson. */
export type ListingDebugView = {
  verdict?: {
    verdict: string;
    confidence: number;
    conditionGrade: string;
    scamRisk?: number | null;
    policyVersionId: string;
    worthExplanation?: string | null;
    modelCostMicros?: number | null;
    createdAt?: string;
    structuredAttributesJson?: Record<string, unknown>;
    receipt?: {
      typedAnswersJson?: Record<string, unknown>;
      deterministicChecks?: Array<{ key: string; passed: boolean; detail?: string }>;
      vetoReasons?: string[];
      evidenceRefs?: string[];
    };
  };
  desire?: Record<string, unknown>;
  requires?: Record<string, number>;
  attributesJson?: Record<string, unknown>;
};

export async function fetchListing(id: string, options?: { debug?: boolean }): Promise<ListingWithPhotos & { version?: number; attrs?: ListingAttrs; debug?: ListingDebugView }> {
  const suffix = options?.debug ? "?debug=1" : "";
  const data = await request<{ listing: ListingWithPhotos & { version?: number }; attrs?: ListingAttrs; debug?: ListingDebugView }>(`/v1/supply/listings/${encodeURIComponent(id)}${suffix}`,);
  return { ...data.listing, attrs: data.attrs, debug: data.debug };
}

export type ListingFlagReason = "wrong_category" | "missing_canonical" | "needs_audit" | "other";

export interface ListingFlagView {
  id: string;
  listing_id: string;
  flagger_id: string;
  reason: ListingFlagReason;
  note: string | null;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
}

/** Plan 22 — flag a listing's classification for the audit queue.
 * trustTier≥4 server gate; a repeat flag on the same listing dedupes into a
 * note update (deduped: true) rather than a second row. */
export async function flagListing(id: string, input: { reason: ListingFlagReason; note?: string }): Promise<{ flag: ListingFlagView; deduped?: boolean }> {
  return request<{ flag: ListingFlagView; deduped?: boolean }>(`/v1/supply/listings/${encodeURIComponent(id)}/flag`, {
    method: "POST",
    idempotencyKey: `flag-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
}

export type DigDeeperResult = {
  unknownsToAskGiver: string[];
  notes: string;
  infoGaps: string[];
};

/** Pull-escalation (JEV §6): user-triggered reasoner pass whose product is
 * the questions to send the giver — never a re-measurement. */
export async function digDeeperListing(id: string): Promise<DigDeeperResult> {
  return request<DigDeeperResult>(`/v1/supply/listings/${encodeURIComponent(id)}/dig-deeper`, {
    method: "POST",
    idempotencyKey: `dig-deeper-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: {}
  });
}

export async function createListing(input: {
  title: string;
  description: string;
  category?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
  photoIds?: string[];
  draftId?: string;
  attributesJson?: Record<string, unknown>;
}): Promise<Listing> {
  const data = await request<{ listing: Listing }>("/v1/supply/commands/create-first-party-listing", {
    method: "POST",
    idempotencyKey: `web-create-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
  return data.listing;
}


export async function uploadListingPhoto(input: { base64: string; contentType: string; position: number }): Promise<ListingPhotoView> {
  const data = await request<{ photo: ListingPhotoView }>("/v1/supply/commands/upload-photo", {
    method: "POST",
    idempotencyKey: `web-photo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { dataBase64: input.base64, contentType: input.contentType, position: input.position }
  });
  return data.photo;
}


export type MatchWithContext = {
  match: Match;
  want: Want;
  listing: Listing;
};

export async function fetchWants(): Promise<Want[]> {
  const data = await request<{ wants: Want[] }>("/v1/demand/wants",);
  return data.wants;
}

export async function fetchMatches(): Promise<MatchWithContext[]> {
  const data = await request<{ matches: MatchWithContext[] }>("/v1/demand/matches",);
  return data.matches;
}

export async function createWant(input: {
  query: string;
  category?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}): Promise<{ want: Want; matches: MatchWithContext[] }> {
  return request<{ want: Want; matches: MatchWithContext[] }>("/v1/demand/commands/declare-want", {
    method: "POST",
    idempotencyKey: `web-want-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: {
      query: input.query,
      ...(input.category ? { category: input.category } : {}),
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      ...(input.radiusKm !== undefined ? { radiusKm: input.radiusKm } : {})
    }
  });
}


export type MatchPassReason = "not_my_style" | "too_far_or_heavy" | "bad_condition" | "already_have" | "other";

export async function passMatch(matchId: string, reason?: MatchPassReason): Promise<void> {
  await request("/v1/demand/commands/pass-match", {
    method: "POST",
    idempotencyKey: `web-pass-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { matchId, ...(reason ? { reason } : {}) }
  });
}

export async function flushTasteSignals(events: Array<{
  listingId?: string;
  shownListingIds?: string[];
  category?: string;
  gem?: boolean;
  ts: number;
}>): Promise<{ accepted: number; skipped: number }> {
  const result = await request<{ flush: { accepted: number; skipped: number } }>("/v1/demand/commands/flush-taste-signals", {
    method: "POST",
    idempotencyKey: `flush-taste-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { events }
  });
  return result.flush;
}

export async function updateWantStatus(wantId: string, status: "ACTIVE" | "PAUSED" | "FILLED" | "WITHDRAWN"): Promise<void> {
  await request("/v1/demand/commands/update-want-status", {
    method: "POST",
    idempotencyKey: `web-want-status-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { wantId, status }
  });
}


export type ContactThreadView = {
  id: string;
  claimId: string;
  listingId: string;
  claimantUserId: string;
  ownerUserId?: string;
  status: "OPEN" | "HANDOFF_CONFIRMED" | "CLOSED";
  createdAt: string;
  updatedAt: string;
};

export type ParticipantClaimView = {
  claim: Claim;
  listing: Listing;
  threadId?: string;
  role: "claimant" | "giver";
};

// The frozen Wave 1 contracts union does not include the transactions-owned
// additive turn types (pickup_details, report) nor the optional pickupDetails
// carried by proposal/counter/accept payloads. The API validates with the
// extended union in @hoardr/core; the client mirrors it here structurally.
export type ExchangeReportReason = "no_show" | "item_gone" | "item_not_as_described" | "other";

export type ClientExchangeTurnPayload =
  | ExchangeTurnPayload
  | { type: "pickup_details"; pickupDetails?: string }
  | { type: "report"; reason: ExchangeReportReason; text?: string };

export type ClientExchangeTurn = Omit<ExchangeTurn, "payload"> & { payload: ClientExchangeTurnPayload };

export type ExchangeProposalView = {
  turnId: string;
  actorId: string;
  type: "proposal" | "counter";
  priceCents: number;
  quantity: number;
  status: "open" | "accepted";
  pickupWindow?: { startsAt: string; endsAt: string };
  note?: string;
  acceptedTurnId?: string;
  acceptedByActorId?: string;
  acceptedAt?: string;
};

export type ExchangeView = {
  claim: Claim;
  listing: Listing;
  thread: ContactThreadView;
  turns: ClientExchangeTurn[];
  role: "claimant" | "giver";
  participants?: {
    claimantUserId: string;
    giverUserId?: string;
    requesterRole: "claimant" | "giver";
  };
  currentProposal?: ExchangeProposalView | null;
  pickupDetails?: string;
  pickupDetailsRevealed?: boolean;
  leaseExpiresAt?: string;
  handoffComplete: boolean;
  waitingForOtherHandoffConfirmation: boolean;
};

export async function fetchClaims(): Promise<ParticipantClaimView[]> {
  const data = await request<{ claims: ParticipantClaimView[] }>("/v1/transactions/claims",);
  return data.claims;
}


export async function cancelClaim(claimId: string): Promise<void> {
  await request("/v1/transactions/commands/cancel-claim", {
    method: "POST",
    idempotencyKey: `web-cancel-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId }
  });
}

export async function fetchExchange(claimId: string): Promise<ExchangeView> {
  const data = await request<{ exchange: ExchangeView }>(`/v1/transactions/claims/${encodeURIComponent(claimId)}/exchange`,);
  return data.exchange;
}

export async function postExchangeTurn(claimId: string, payload: ClientExchangeTurnPayload, stableIdempotencyKey?: string): Promise<{ exchange: ExchangeView; turn: ClientExchangeTurn }> {
  return request<{ exchange: ExchangeView; turn: ClientExchangeTurn }>("/v1/transactions/commands/post-exchange-turn", {
    method: "POST",
    idempotencyKey: stableIdempotencyKey ?? `web-exchange-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId, payload }
  });
}

export async function updatePickupDetails(claimId: string, pickupDetails: string): Promise<{ exchange: ExchangeView; turn: ClientExchangeTurn }> {
  return request<{ exchange: ExchangeView; turn: ClientExchangeTurn }>("/v1/transactions/commands/update-pickup-details", {
    method: "POST",
    idempotencyKey: `web-pickup-details-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId, pickupDetails }
  });
}

export async function claimListing(listingId: string, expectedListingVersion?: number): Promise<{ claim: Claim; leaseExpiresAt: string }> {
  return request<{ claim: Claim; leaseExpiresAt: string }>("/v1/transactions/commands/claim-listing", {
    method: "POST",
    idempotencyKey: `web-claim-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: {
      listingId,
      quantity: 1,
      ...(expectedListingVersion !== undefined ? { expectedListingVersion } : {})
    }
  });
}

// ---- Plan 19: browse facets, projects, taste profile, agent threads ----

export type BrowseFilters = {
  lens?: "for_you" | "fresh";
  /** Slice 4 — shelves composes the sectioned front page server-side:
   * named shelves + a deduped chronicle, instead of one flat list. */
  layout?: "shelves";
  categoryGroup?: string;
  material?: string;
  maxSizeClass?: string;
  latitude?: number;
  longitude?: number;
  maxDistanceKm?: number;
  desireLens?: "deals" | "brands" | "fixers" | "weird";
};

export type FeedShelf = { id: string; title: string; items: ListingWithPhotos[] };

export async function browseListings(filters: BrowseFilters = {}, limit = 40): Promise<{ listings: ListingWithPhotos[]; rankerVersion?: string; shelves?: FeedShelf[] }> {
  const params = new URLSearchParams();
  if (filters.lens) params.set("lens", filters.lens);
  if (filters.layout) params.set("layout", filters.layout);
  if (filters.categoryGroup) params.set("categoryGroup", filters.categoryGroup);
  if (filters.material) params.set("material", filters.material);
  if (filters.maxSizeClass) params.set("maxSizeClass", filters.maxSizeClass);
  if (filters.latitude !== undefined && filters.longitude !== undefined) {
    params.set("latitude", String(filters.latitude));
    params.set("longitude", String(filters.longitude));
  }
  if (filters.maxDistanceKm !== undefined) params.set("maxDistanceKm", String(filters.maxDistanceKm));
  if (filters.desireLens) params.set("desireLens", filters.desireLens);
  params.set("limit", String(limit));
  const data = await request<{ listings: ListingWithPhotos[]; rankerVersion?: string; shelves?: FeedShelf[] }>(`/v1/supply/listings?${params.toString()}`);
  return { listings: data.listings, rankerVersion: data.rankerVersion, shelves: data.shelves };
}

export type WantBundleView = {
  id: string;
  userId: string;
  title: string;
  goalPrompt: string;
  status: "ACTIVE" | "PAUSED" | "COMPLETED" | "ARCHIVED";
  areaLabel?: string;
  latitude?: number;
  longitude?: number;
  radiusKm: number;
  strictnessTier: "chill" | "picky" | "full_raccoon";
  constraintsJson: { exclusions?: string[] };
  threadId?: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectSummaryView = {
  project: WantBundleView;
  totalItems: number;
  filledItems: number;
  watchingItems: number;
  activeMatchCount: number;
  previewPhotos: string[];
};

export async function fetchProjects(): Promise<ProjectSummaryView[]> {
  const data = await request<{ projects: ProjectSummaryView[] }>("/v1/demand/projects");
  return data.projects;
}

export type ProjectDetailView = {
  project: WantBundleView;
  wants: Want[];
  matches: MatchWithContext[];
};

export async function fetchProject(projectId: string): Promise<ProjectDetailView> {
  return request<ProjectDetailView>(`/v1/demand/projects/${encodeURIComponent(projectId)}`);
}

export async function createProject(input: {
  title: string;
  goalPrompt?: string;
  items: Array<{ query: string; category?: string }>;
  areaLabel?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  strictnessTier?: "chill" | "picky" | "full_raccoon";
}): Promise<{ project: WantBundleView; wants: Want[] }> {
  return request<{ project: WantBundleView; wants: Want[] }>("/v1/demand/projects", {
    method: "POST",
    idempotencyKey: `project-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
}

async function patchRequest(path: string, body: unknown, keyPrefix: string): Promise<void> {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!baseUrl) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "idempotency-key": `${keyPrefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...(await authCredentialHeaders())
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const text = await response.text();
    const data = text ? JSON.parse(text) as Record<string, unknown> : {};
    throw new Error(typeof data.message === "string" ? data.message : `Request failed with status ${response.status}.`);
  }
}

export async function updateProject(projectId: string, input: {
  title?: string;
  status?: "ACTIVE" | "PAUSED" | "COMPLETED" | "ARCHIVED";
  propagateToWants?: boolean;
}): Promise<void> {
  await patchRequest(`/v1/demand/projects/${encodeURIComponent(projectId)}`, input, "project-update");
}

export type TasteProfileView = {
  strictnessTier: "chill" | "picky" | "full_raccoon";
  physics: {
    vehicle?: "walk" | "bike" | "compact_car" | "suv" | "truck";
    carryCrew?: "solo" | "partner" | "helpers";
    stairsTolerance?: "none" | "few_flights" | "any";
    minCleanability?: string;
    maxRenovationEffort?: string;
    allowInsideHomeEntry?: boolean;
  };
  homeArea: { areaLabel?: string; latitude?: number; longitude?: number; radiusKm?: number };
  constitutionRules: Array<{ key: string; value: string; provenance?: string }>;
  topTags: Array<{ tag: string; pos: number; neg: number }>;
  hasProfile: boolean;
};

export async function fetchTasteProfile(): Promise<TasteProfileView> {
  return request<TasteProfileView>("/v1/demand/taste-profile");
}

export async function updateTasteProfile(input: {
  strictnessTier?: "chill" | "picky" | "full_raccoon";
  physics?: TasteProfileView["physics"];
  homeArea?: TasteProfileView["homeArea"];
}): Promise<void> {
  await patchRequest("/v1/demand/taste-profile", input, "taste");
}

export type AgentThreadView = {
  id: string;
  userId: string;
  kind?: "general" | "project" | "give";
  bundleId?: string;
};

export async function fetchLatestThread(kind?: "general" | "project" | "give", bundleId?: string): Promise<AgentThreadView | undefined> {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (bundleId) params.set("bundleId", bundleId);
  try {
    const data = await request<{ thread: AgentThreadView }>(`/v1/agent/chat/threads/latest?${params.toString()}`);
    return data.thread;
  } catch {
    return undefined;
  }
}

export type AgentThreadMessageView = {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
};

export async function fetchThreadMessages(threadId: string, limit = 100): Promise<AgentThreadMessageView[]> {
  const data = await request<{ messages: AgentThreadMessageView[] }>(`/v1/agent/chat/threads/${encodeURIComponent(threadId)}/messages?limit=${limit}`);
  return data.messages;
}

export type ListingDraftView = {
  title: string;
  description: string;
  canonicalCategory: string;
  subcategory?: string;
  conditionGrade: "new" | "like_new" | "good" | "fair" | "poor" | "unknown";
  sizeClass: "hand_carry" | "car_fit" | "truck_required" | "unknown";
  carryCrew: "one_person" | "two_person" | "crew_or_movers" | "unknown";
  material?: string;
  neighborhood?: string;
  pickupWindowHint?: string;
  caveats: string[];
};

export async function draftListingFromPhotos(input: {
  photoIds: string[];
  note?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
  previousDraft?: ListingDraftView;
  refinementMessage?: string;
}): Promise<{ draftId: string; draft: ListingDraftView; photoIds: string[]; extraction: { itemType: string; confidence: number; notes: string; modelCostMicros: number } }> {
  return request("/v1/supply/commands/draft-listing-from-photos", {
    method: "POST",
    idempotencyKey: `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
}

// ---- Plan 21 Slice 2: feed browse interactions ---------------------------
// Vocabulary mirrors packages/core/src/domains/demand/taste-ledger.ts. The
// response's `appliedFolds` is the server's own receipt — render its `label`
// verbatim, never compose lesson copy client-side (the type contract exists
// so the "learned" UI can't drift from what actually folded).

export type FeedInteractionKind = "open" | "steer_more" | "save" | "unsave" | "pass" | "claim";
export type FeedPassReason = MatchPassReason | "lacks_context";

export type AppliedFold = {
  kind: "tag" | "fact";
  key: string;
  delta?: { pos?: number; neg?: number; sat?: number };
  value?: unknown;
  label: string;
};

/** One browse gesture → milestone write + taste fold. `steer_more` folds every
 * tap (no milestone dedupe), so callers must send a unique idempotency key —
 * which the default here does. */
export async function sendFeedInteraction(input: {
  kind: FeedInteractionKind;
  listingId: string;
  reason?: FeedPassReason;
  contextTag?: string;
  wildcard?: boolean;
  /** Outbox replays pass the key minted at user-action time so server receipt
   * dedupe makes the retry exactly-once (steer_more folds every tap). */
  idempotencyKey?: string;
}): Promise<AppliedFold[]> {
  const { idempotencyKey, ...body } = input;
  const result = await request<{ interact: { appliedFolds: AppliedFold[] } }>("/v1/feed/commands/interact", {
    method: "POST",
    idempotencyKey: idempotencyKey ?? `feed-react-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body
  });
  return result.interact.appliedFolds;
}

/** Opportunity denominator — a card that reached the viewport. Batched by the
 * caller (viewability events buffer, then flush); `seen` never folds, it only
 * marks the chance the user had (exposure → honest tap rates, plan 21 §3). */
export async function sendFeedSeen(events: { listingId: string; seenMs?: number; servedPosition?: number; lens?: string; ranker?: string; wildcard?: boolean }[]): Promise<void> {
  if (events.length === 0) return;
  await request<{ seen: unknown }>("/v1/feed/commands/seen", {
    method: "POST",
    body: { events }
  });
}

/** The strip's undo — reverses the listing's most recent un-undone write and
 * returns the reversal receipt (empty when nothing had applied). */
export async function undoFeedInteraction(listingId: string): Promise<AppliedFold[]> {
  const result = await request<{ undo: { appliedFolds: AppliedFold[] } }>("/v1/feed/commands/undo", {
    method: "POST",
    idempotencyKey: `feed-undo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { listingId }
  });
  return result.undo.appliedFolds;
}
