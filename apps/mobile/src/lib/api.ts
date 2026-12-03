import type { Claim, ExchangeTurn, ExchangeTurnPayload, Listing, Match, Want } from "@hoardr/contracts";
import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";

const sessionKey = "hoardr.sessionToken";
const userKey = "hoardr.user";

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

export async function fetchListings(token: string, query?: string): Promise<Listing[]> {
  const suffix = query ? `?query=${encodeURIComponent(query)}` : "";
  const data = await request<{ listings: Listing[] }>(`/v1/supply/listings${suffix}`, { token });
  return data.listings;
}

export async function fetchListing(token: string, id: string): Promise<Listing & { version?: number }> {
  const data = await request<{ listing: Listing & { version?: number } }>(`/v1/supply/listings/${encodeURIComponent(id)}`, { token });
  return data.listing;
}

export async function createListing(token: string, input: {
  title: string;
  description: string;
  category?: string;
  neighborhood?: string;
}): Promise<Listing> {
  const data = await request<{ listing: Listing }>("/v1/supply/commands/create-first-party-listing", {
    method: "POST",
    token,
    idempotencyKey: `web-create-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
  });
  return data.listing;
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

export async function createWant(token: string, input: { query: string; category?: string }): Promise<{ want: Want; matches: MatchWithContext[] }> {
  return request<{ want: Want; matches: MatchWithContext[] }>("/v1/demand/commands/declare-want", {
    method: "POST",
    token,
    idempotencyKey: `web-want-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: input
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

export type ExchangeView = {
  claim: Claim;
  listing: Listing;
  thread: ContactThreadView;
  turns: ExchangeTurn[];
  role: "claimant" | "giver";
  handoffComplete: boolean;
  waitingForOtherHandoffConfirmation: boolean;
};

export async function fetchClaims(token: string): Promise<ParticipantClaimView[]> {
  const data = await request<{ claims: ParticipantClaimView[] }>("/v1/transactions/claims", { token });
  return data.claims;
}

export async function fetchExchange(token: string, claimId: string): Promise<ExchangeView> {
  const data = await request<{ exchange: ExchangeView }>(`/v1/transactions/claims/${encodeURIComponent(claimId)}/exchange`, { token });
  return data.exchange;
}

export async function postExchangeTurn(token: string, claimId: string, payload: ExchangeTurnPayload): Promise<{ exchange: ExchangeView; turn: ExchangeTurn }> {
  return request<{ exchange: ExchangeView; turn: ExchangeTurn }>("/v1/transactions/commands/post-exchange-turn", {
    method: "POST",
    token,
    idempotencyKey: `web-exchange-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    body: { claimId, payload }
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
