import type { Claim, ExchangeTurn, ExchangeTurnPayload, Listing, Match, Want } from "@hoardr/contracts";
import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";

const sessionKey = "hoardr.sessionToken";
const userKey = "hoardr.user";



export type NotificationView = {
  id: string;
  type: string;
  title: string;
  body: string;
  dataJson: Record<string, unknown>;
  status: "unread" | "read";
  createdAt: string;
};

export async function fetchNotifications(token: string): Promise<NotificationView[]> {
  const data = await request<{ notifications: NotificationView[] }>("/v1/identity/notifications", { token });
  return data.notifications;
}

export async function markNotificationRead(token: string, notificationId: string): Promise<void> {
  await request(`/v1/identity/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: "POST",
    token,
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

export type ListingWithPhotos = Listing & { photos?: ListingPhotoView[] };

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
  token?: string;
  body?: unknown;
  idempotencyKey?: string;
} = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(options.token ? { "x-hoardr-session-token": options.token } : {}),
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

function extractToken(data: Record<string, unknown>): string | undefined {
  if (typeof data.token === "string") return data.token;
  const session = data.session as Record<string, unknown> | undefined;
  if (session && typeof session.token === "string") return session.token;
  if (typeof data.sessionToken === "string") return data.sessionToken;
  return undefined;
}

function extractUser(data: Record<string, unknown>): SessionUser | undefined {
  const user = data.user as SessionUser | undefined;
  return user?.id ? user : undefined;
}

export function getSessionToken(): string | undefined {
  return getStoredValue(sessionKey);
}

export function getSessionUser(): SessionUser | undefined {
  const raw = getStoredValue(userKey);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return undefined;
  }
}

export function clearSession(): void {
  removeStoredValue(sessionKey);
  removeStoredValue(userKey);
}

/** Signs out everywhere: the server-side session/cookies plus local state. */
export async function endSession(): Promise<void> {
  try {
    await fetch(`${apiBaseUrl()}/v1/identity/auth/sign-out`, { method: "POST", credentials: "include" });
  } catch {
    // Local sign-out must succeed even when the network or server session is already gone.
  }
  clearSession();
}

export async function signInWithEmail(input: { email: string; password: string; name?: string; mode: "sign-in" | "sign-up" }): Promise<{ token: string; user?: SessionUser }> {
  const authPath = input.mode === "sign-up" ? "/v1/identity/auth/sign-up/email" : "/v1/identity/auth/sign-in/email";
  const first = await request<Record<string, unknown>>(authPath, {
    method: "POST",
    body: {
      email: input.email,
      password: input.password,
      ...(input.mode === "sign-up" ? { name: input.name ?? input.email.split("@")[0] } : {})
    }
  });
  let token = extractToken(first);
  let user = extractUser(first);
  if (!token && input.mode === "sign-up") {
    const signin = await request<Record<string, unknown>>("/v1/identity/auth/sign-in/email", {
      method: "POST",
      body: { email: input.email, password: input.password }
    });
    token = extractToken(signin);
    user = extractUser(signin) ?? user;
  }
  if (!token) throw new Error("The API did not return a session token.");
  setStoredValue(sessionKey, token);
  if (user) setStoredValue(userKey, JSON.stringify(user));
  return { token, ...(user ? { user } : {}) };
}

export async function fetchListings(token: string, query?: string): Promise<ListingWithPhotos[]> {
  const suffix = query ? `?query=${encodeURIComponent(query)}` : "";
  const data = await request<{ listings: ListingWithPhotos[] }>(`/v1/supply/listings${suffix}`, { token });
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
    fairValueLowCents: number;
    fairValueHighCents: number;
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

export async function fetchListing(token: string, id: string): Promise<ListingWithPhotos & { version?: number }> {
  const data = await request<{ listing: ListingWithPhotos & { version?: number } }>(`/v1/supply/listings/${encodeURIComponent(id)}`, { token });
  return data.listing;
}

export async function createListing(token: string, input: {
  title: string;
  description: string;
  category?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
  photoIds?: string[];
}): Promise<Listing> {
  const data = await request<{ listing: Listing }>("/v1/supply/commands/create-first-party-listing", {
    method: "POST",
    token,
    idempotencyKey: `web-create-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
  return data.listing;
}


export async function uploadListingPhoto(token: string, input: { base64: string; contentType: string; position: number }): Promise<ListingPhotoView> {
  const data = await request<{ photo: ListingPhotoView }>("/v1/supply/commands/upload-photo", {
    method: "POST",
    token,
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

export async function fetchWants(token: string): Promise<Want[]> {
  const data = await request<{ wants: Want[] }>("/v1/demand/wants", { token });
  return data.wants;
}

export async function fetchMatches(token: string): Promise<MatchWithContext[]> {
  const data = await request<{ matches: MatchWithContext[] }>("/v1/demand/matches", { token });
  return data.matches;
}

export async function createWant(token: string, input: {
  query: string;
  category?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}): Promise<{ want: Want; matches: MatchWithContext[] }> {
  return request<{ want: Want; matches: MatchWithContext[] }>("/v1/demand/commands/declare-want", {
    method: "POST",
    token,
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


export async function passMatch(token: string, matchId: string): Promise<void> {
  await request("/v1/demand/commands/pass-match", {
    method: "POST",
    token,
    idempotencyKey: `web-pass-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { matchId }
  });
}

export async function updateWantStatus(token: string, wantId: string, status: "ACTIVE" | "PAUSED" | "FILLED" | "WITHDRAWN"): Promise<void> {
  await request("/v1/demand/commands/update-want-status", {
    method: "POST",
    token,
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

export async function fetchClaims(token: string): Promise<ParticipantClaimView[]> {
  const data = await request<{ claims: ParticipantClaimView[] }>("/v1/transactions/claims", { token });
  return data.claims;
}


export async function cancelClaim(token: string, claimId: string): Promise<void> {
  await request("/v1/transactions/commands/cancel-claim", {
    method: "POST",
    token,
    idempotencyKey: `web-cancel-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId }
  });
}

export async function fetchExchange(token: string, claimId: string): Promise<ExchangeView> {
  const data = await request<{ exchange: ExchangeView }>(`/v1/transactions/claims/${encodeURIComponent(claimId)}/exchange`, { token });
  return data.exchange;
}

export async function postExchangeTurn(token: string, claimId: string, payload: ClientExchangeTurnPayload): Promise<{ exchange: ExchangeView; turn: ClientExchangeTurn }> {
  return request<{ exchange: ExchangeView; turn: ClientExchangeTurn }>("/v1/transactions/commands/post-exchange-turn", {
    method: "POST",
    token,
    idempotencyKey: `web-exchange-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId, payload }
  });
}

export async function updatePickupDetails(token: string, claimId: string, pickupDetails: string): Promise<{ exchange: ExchangeView; turn: ClientExchangeTurn }> {
  return request<{ exchange: ExchangeView; turn: ClientExchangeTurn }>("/v1/transactions/commands/update-pickup-details", {
    method: "POST",
    token,
    idempotencyKey: `web-pickup-details-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId, pickupDetails }
  });
}

export async function claimListing(token: string, listingId: string, expectedListingVersion?: number): Promise<{ claim: Claim; leaseExpiresAt: string }> {
  return request<{ claim: Claim; leaseExpiresAt: string }>("/v1/transactions/commands/claim-listing", {
    method: "POST",
    token,
    idempotencyKey: `web-claim-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: {
      listingId,
      quantity: 1,
      ...(expectedListingVersion !== undefined ? { expectedListingVersion } : {})
    }
  });
}
