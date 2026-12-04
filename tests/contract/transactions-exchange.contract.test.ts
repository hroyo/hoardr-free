import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createDbClient, type HoardrDbClient } from "../../packages/db/src/client";
import { getApiServices, resetApiServicesForTests } from "../../apps/api/src/realtime/composition";
import { createApp } from "../../apps/api/src/app";
import { controlledInheritedEnv, loadLaneEnv } from "../../scripts/lane/env.js";

const root = process.cwd();
const { values: laneEnv } = loadLaneEnv(root, "dev");
const env = { ...controlledInheritedEnv(), ...laneEnv };
const statePath = join(root, ".neon-transactions-contract-state.json");

let createdBranch = false;
let client: HoardrDbClient | undefined;

beforeAll(async () => {
  if (!env.NEON_PROJECT_ID || env.NEON_PROJECT_ID.includes("replace-")) {
    throw new Error("NEON_PROJECT_ID is required for the transactions contract test; run with dev lane env or CI secrets.");
  }
  execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "create", "--output", statePath], {
    cwd: root,
    env: { ...env, GITHUB_RUN_ID: `local-transactions-${process.pid}` } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  createdBranch = true;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  execFileSync("pnpm", ["--dir", "packages/db", "exec", "drizzle-kit", "push", "--force"], {
    cwd: root,
    env: { ...env, DATABASE_URL_DIRECT: state.databaseUrl, DATABASE_URL: state.databaseUrl } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  client = createDbClient(state.databaseUrl);
  process.env.DATABASE_URL = state.databaseUrl;
  process.env.API_BASE_URL = "http://localhost:8787";
  process.env.BETTER_AUTH_SECRET = "contract-test-secret-with-at-least-32-characters";
  process.env.WEBHOOK_SIGNING_SECRET = "contract-webhook-secret";
  process.env.INTERNAL_WORKER_TOKEN = "contract-internal-token";
  resetApiServicesForTests();
}, 90_000);

afterAll(async () => {
  if (client) await client.sql.end({ timeout: 5 });
  resetApiServicesForTests();
  if (createdBranch && existsSync(statePath)) {
    try {
      execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "delete", "--output", statePath], {
        cwd: root,
        env: env as NodeJS.ProcessEnv,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } finally {
      rmSync(statePath, { force: true });
    }
  }
}, 60_000);

async function json(response: Response): Promise<Record<string, unknown>> {
  return response.json() as Promise<Record<string, unknown>>;
}

describe("transactions exchange completion contract", () => {
  it("hides pickup details until acceptance, reports no-show with inventory release, and sweeps expired leases idempotently", async () => {
    expect(client).toBeDefined();
    const sql = client!.sql;
    const services = getApiServices();
    const app = createApp();
    const suffix = Date.now();

    async function signUp(label: string): Promise<{ userId: string; token: string }> {
      const email = `transactions-${label}-${suffix}@example.com`;
      await services.betterAuth.api.signUpEmail({
        body: { email, password: "contract-password-123", name: `Transactions ${label}` }
      });
      const rows = await sql<Array<{ token: string; user_id: string }>>`
        select s.token, s.user_id from sessions s inner join users u on u.id = s.user_id where u.email = ${email} order by s.created_at desc limit 1
      `;
      expect(rows[0]).toBeTruthy();
      return { userId: rows[0]!.user_id, token: rows[0]!.token };
    }

    async function postCommand(path: string, token: string, key: string, body: unknown, internal = false): Promise<Response> {
      return app.fetch(new Request(`http://test${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
          ...(internal ? { "x-hoardr-internal-token": "contract-internal-token" } : { "x-hoardr-session-token": token })
        },
        body: JSON.stringify(body)
      }));
    }

    const giver = await signUp("giver");
    const claimant = await signUp("claimant");
    const outsider = await signUp("outsider");

    const createListingResponse = await postCommand("/v1/supply/commands/create-first-party-listing", giver.token, `tx-contract-listing-${suffix}`, {
      title: "Transactions contract shelf",
      description: "Shelf used for exchange completion contract coverage",
      category: "furniture",
      neighborhood: "Mission",
      quantity: 2
    });
    expect(createListingResponse.status).toBe(200);
    const createdListing = (await json(createListingResponse)).listing as { id: string };

    const claimResponse = await postCommand("/v1/transactions/commands/claim-listing", claimant.token, `tx-contract-claim-${suffix}`, {
      listingId: createdListing.id,
      quantity: 1
    });
    expect(claimResponse.status).toBe(200);
    const claimBody = await json(claimResponse);
    const claim = claimBody.claim as { id: string; leaseExpiresAt?: string };
    expect(claim.leaseExpiresAt).toBeTruthy();
    const partialInventory = await sql<Array<{ quantity_remaining: number; status: string }>>`
      select quantity_remaining, status from listings where id = ${createdListing.id}
    `;
    expect(partialInventory[0]).toEqual({ quantity_remaining: 1, status: "ACTIVE" });

    const detailsBeforeAccept = "Contract secret cross-streets: 18th and Valencia";
    const proposalResponse = await postCommand("/v1/transactions/commands/post-exchange-turn", giver.token, `tx-contract-proposal-${suffix}`, {
      claimId: claim.id,
      payload: {
        type: "proposal",
        priceCents: 0,
        quantity: 1,
        pickupWindow: { startsAt: new Date(Date.now() + 3_600_000).toISOString(), endsAt: new Date(Date.now() + 7_200_000).toISOString() },
        pickupDetails: detailsBeforeAccept
      }
    });
    expect(proposalResponse.status).toBe(200);
    expect(JSON.stringify(await json(proposalResponse))).not.toContain("18th and Valencia");

    const hiddenExchangeResponse = await app.fetch(new Request(`http://test/v1/transactions/claims/${claim.id}/exchange`, {
      headers: { "x-hoardr-session-token": claimant.token }
    }));
    expect(hiddenExchangeResponse.status).toBe(200);
    const hiddenExchangeBody = await json(hiddenExchangeResponse);
    expect(JSON.stringify(hiddenExchangeBody)).not.toContain("18th and Valencia");
    expect((hiddenExchangeBody.exchange as { pickupDetailsRevealed: boolean }).pickupDetailsRevealed).toBe(false);
    expect((hiddenExchangeBody.exchange as { leaseExpiresAt?: string }).leaseExpiresAt).toBeTruthy();

    const outsiderExchangeResponse = await app.fetch(new Request(`http://test/v1/transactions/claims/${claim.id}/exchange`, {
      headers: { "x-hoardr-session-token": outsider.token }
    }));
    expect(outsiderExchangeResponse.status).toBe(403);

    const updatedDetails = "Updated contract secret: blue door at 19th";
    const updateDetailsResponse = await postCommand("/v1/transactions/commands/update-pickup-details", giver.token, `tx-contract-details-${suffix}`, {
      claimId: claim.id,
      pickupDetails: updatedDetails
    });
    expect(updateDetailsResponse.status).toBe(200);
    expect(JSON.stringify(await json(updateDetailsResponse))).not.toContain("blue door at 19th");

    const claimantDetailsAttempt = await postCommand("/v1/transactions/commands/update-pickup-details", claimant.token, `tx-contract-details-denied-${suffix}`, {
      claimId: claim.id,
      pickupDetails: "claimant-controlled location"
    });
    expect(claimantDetailsAttempt.status).toBe(403);

    const acceptResponse = await postCommand("/v1/transactions/commands/post-exchange-turn", claimant.token, `tx-contract-accept-${suffix}`, {
      claimId: claim.id,
      payload: { type: "accept", acceptedPriceCents: 0, quantity: 1 }
    });
    expect(acceptResponse.status).toBe(200);

    const revealedExchangeResponse = await app.fetch(new Request(`http://test/v1/transactions/claims/${claim.id}/exchange`, {
      headers: { "x-hoardr-session-token": claimant.token }
    }));
    expect(revealedExchangeResponse.status).toBe(200);
    const revealedExchangeBody = await json(revealedExchangeResponse);
    const revealedExchange = revealedExchangeBody.exchange as {
      pickupDetails?: string;
      pickupDetailsRevealed: boolean;
      currentProposal: { status: string } | null;
      participants: { claimantUserId: string; giverUserId?: string; requesterRole: string };
    };
    expect(revealedExchange.pickupDetailsRevealed).toBe(true);
    expect(revealedExchange.pickupDetails).toBe(updatedDetails);
    expect(revealedExchange.currentProposal?.status).toBe("accepted");
    expect(revealedExchange.participants).toEqual({ claimantUserId: claimant.userId, giverUserId: giver.userId, requesterRole: "claimant" });

    const reportResponse = await postCommand("/v1/transactions/commands/post-exchange-turn", giver.token, `tx-contract-report-${suffix}`, {
      claimId: claim.id,
      payload: { type: "report", reason: "no_show", text: "No one arrived during the agreed window" }
    });
    expect(reportResponse.status).toBe(200);
    const reportBody = await json(reportResponse);
    expect((reportBody.exchange as { claim: { status: string }; thread: { status: string } }).claim.status).toBe("DISPUTED");
    expect((reportBody.exchange as { thread: { status: string } }).thread.status).toBe("CLOSED");
    const restoredInventory = await sql<Array<{ quantity_remaining: number; status: string }>>`
      select quantity_remaining, status from listings where id = ${createdListing.id}
    `;
    expect(restoredInventory[0]).toEqual({ quantity_remaining: 2, status: "ACTIVE" });
    const reportNotifications = await sql<Array<{ count: number }>>`
      select count(*)::int as count from notifications where user_id = ${claimant.userId} and type = 'transactions.exchange_reported'
    `;
    expect(reportNotifications[0]?.count).toBe(1);

    const secondListingResponse = await postCommand("/v1/supply/commands/create-first-party-listing", giver.token, `tx-contract-listing-two-${suffix}`, {
      title: "Transactions contract lamp",
      description: "Single-unit lamp for lease sweep coverage",
      category: "home",
      quantity: 1
    });
    expect(secondListingResponse.status).toBe(200);
    const secondListing = (await json(secondListingResponse)).listing as { id: string };
    const secondClaimResponse = await postCommand("/v1/transactions/commands/claim-listing", claimant.token, `tx-contract-claim-two-${suffix}`, {
      listingId: secondListing.id,
      quantity: 1
    });
    expect(secondClaimResponse.status).toBe(200);
    const secondClaim = (await json(secondClaimResponse)).claim as { id: string };
    const reservedInventory = await sql<Array<{ quantity_remaining: number; status: string }>>`
      select quantity_remaining, status from listings where id = ${secondListing.id}
    `;
    expect(reservedInventory[0]).toEqual({ quantity_remaining: 0, status: "CLAIMED" });

    await sql`update claims set lease_expires_at = now() - interval '1 minute' where id = ${secondClaim.id}`;
    const sweepResponse = await app.fetch(new Request("http://test/v1/transactions/commands/sweep-expired-claims?limit=20", {
      method: "GET",
      headers: { "x-hoardr-internal-token": "contract-internal-token" }
    }));
    expect(sweepResponse.status).toBe(200);
    const sweepBody = await json(sweepResponse);
    expect(sweepBody).toMatchObject({ scannedCount: 1, releasedCount: 1 });
    const sweptRows = await sql<Array<{ claim_status: string; quantity_remaining: number; listing_status: string }>>`
      select c.status as claim_status, l.quantity_remaining, l.status as listing_status
      from claims c join listings l on l.id = c.listing_id
      where c.id = ${secondClaim.id}
    `;
    expect(sweptRows[0]).toEqual({ claim_status: "RELEASED", quantity_remaining: 1, listing_status: "ACTIVE" });
    const leaseNotificationsAfterFirstSweep = await sql<Array<{ count: number }>>`
      select count(*)::int as count from notifications
      where type = 'transactions.lease_expired' and data_json->>'claimId' = ${secondClaim.id}
    `;
    expect(leaseNotificationsAfterFirstSweep[0]?.count).toBe(2);

    const secondSweepResponse = await app.fetch(new Request("http://test/v1/transactions/commands/sweep-expired-claims?limit=20", {
      method: "GET",
      headers: { "x-hoardr-internal-token": "contract-internal-token" }
    }));
    expect(secondSweepResponse.status).toBe(200);
    const secondSweepBody = await json(secondSweepResponse);
    expect(secondSweepBody.releasedCount).toBe(0);
    const leaseNotificationsAfterSecondSweep = await sql<Array<{ count: number }>>`
      select count(*)::int as count from notifications
      where type = 'transactions.lease_expired' and data_json->>'claimId' = ${secondClaim.id}
    `;
    expect(leaseNotificationsAfterSecondSweep[0]?.count).toBe(2);
  }, 90_000);
});
