import type { JudgeVerdict, PolicyVersion } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import { generationCostMicros } from "@hoardr/core/models";
import type { JudgeReceiptRecord, JudgeRepository, JudgeVerdictRecord } from "@hoardr/core/domains/judge/service";

type PolicyRow = {
  id: string;
  domain: string;
  version: number;
  status: PolicyVersion["status"];
  config_json: Record<string, unknown> | string;
  metrics_json: Record<string, unknown> | string;
  created_at: Date;
  promoted_at: Date | null;
};

type VerdictRow = {
  id: string;
  listing_id: string;
  policy_version_id: string;
  verdict: JudgeVerdict["verdict"];
  confidence: number;
  condition_grade: JudgeVerdict["conditionGrade"];
  scam_risk: number;
  structured_attributes_json: Record<string, unknown> | string;
  worth_explanation: string;
  model_cost_micros: number;
  created_at: Date;
};

type ReceiptRow = {
  id: string;
  verdict_id: string;
  typed_answers_json: Record<string, unknown> | string;
  deterministic_checks_json: Array<{ key: string; passed: boolean; detail: string }> | string;
  veto_reasons: string[] | string;
  evidence_refs: string[] | string;
  created_at: Date;
};

export type ListingFlagRow = {
  id: string;
  listing_id: string;
  flagger_id: string;
  reason: string;
  note: string | null;
  snapshot_json: Record<string, unknown> | string;
  status: string;
  resolution_json: Record<string, unknown> | string | null;
  created_at: Date;
  resolved_at: Date | null;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function jsonArray<T>(value: T[] | string): T[] {
  return typeof value === "string" ? JSON.parse(value) as T[] : value;
}

function asPolicy(row: PolicyRow): PolicyVersion {
  return {
    id: row.id,
    domain: row.domain,
    status: row.status,
    configJson: jsonObject(row.config_json),
    createdAt: iso(row.created_at),
    ...(row.promoted_at ? { promotedAt: iso(row.promoted_at) } : {})
  } as PolicyVersion;
}

function asVerdict(row: VerdictRow): JudgeVerdictRecord {
  return {
    id: row.id,
    listingId: row.listing_id as JudgeVerdict["listingId"],
    policyVersionId: row.policy_version_id as JudgeVerdict["policyVersionId"],
    verdict: row.verdict,
    confidence: row.confidence,
    conditionGrade: row.condition_grade,
    scamRisk: row.scam_risk,
    structuredAttributesJson: jsonObject(row.structured_attributes_json),
    modelCostMicros: row.model_cost_micros,
    worthExplanation: row.worth_explanation,
    createdAt: iso(row.created_at)
  };
}

function asReceipt(row: ReceiptRow, verdict: JudgeVerdictRecord): JudgeReceiptRecord {
  return {
    id: row.id,
    verdictId: row.verdict_id,
    listingId: verdict.listingId,
    verdict,
    deterministicChecks: jsonArray(row.deterministic_checks_json),
    modelCalls: [],
    typedAnswersJson: jsonObject(row.typed_answers_json),
    vetoReasons: jsonArray<string>(row.veto_reasons),
    evidenceRefs: jsonArray<string>(row.evidence_refs),
    createdAt: iso(row.created_at)
  };
}


export class SqlJudgeRepository implements JudgeRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async insertPolicyVersionIfAbsent(input: { id: string; domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion | undefined> {
    const inserted = await this.sql<PolicyRow[]>`
      insert into policy_versions (id, domain, version, status, config_json, metrics_json, promoted_at)
      values (${input.id}, ${input.domain}, ${input.version}, ${input.status}, ${JSON.stringify(input.configJson)}::jsonb, '{}'::jsonb, null)
      on conflict do nothing
      returning id, domain, version, status, config_json, metrics_json, created_at, promoted_at
    `;
    if (inserted[0]) return asPolicy(inserted[0]);
    const existing = await this.sql<PolicyRow[]>`
      select id, domain, version, status, config_json, metrics_json, created_at, promoted_at
      from policy_versions
      where id = ${input.id}
      limit 1
    `;
    return existing[0] ? asPolicy(existing[0]) : undefined;
  }

  async findVerdict(listingId: string, policyVersionId: string): Promise<JudgeVerdictRecord | undefined> {
    const rows = await this.sql<VerdictRow[]>`
      select id, listing_id, policy_version_id, verdict, confidence,
        condition_grade, scam_risk, structured_attributes_json, worth_explanation, model_cost_micros, created_at
      from verdicts
      where listing_id = ${listingId} and policy_version_id = ${policyVersionId}
      limit 1
    `;
    return rows[0] ? asVerdict(rows[0]) : undefined;
  }

  async insertVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void> {
    await this.insertVerdictPair(input);
  }

  async replaceVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void> {
    await this.sql.begin(async (sql) => {
      await sql`
        delete from verdicts
        where listing_id = ${input.verdict.listingId} and policy_version_id = ${input.verdict.policyVersionId}
      `;
      await this.insertVerdictPair(input, sql as never as HoardrDbClient["sql"]);
    });
  }

  private async insertVerdictPair(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }, sqlClient?: HoardrDbClient["sql"]): Promise<void> {
    const run = async (sql: HoardrDbClient["sql"]) => {
      await sql`
        insert into verdicts (
          id, listing_id, policy_version_id, verdict, confidence,
          condition_grade, scam_risk, structured_attributes_json, worth_explanation, model_cost_micros, created_at
        ) values (
          ${input.verdict.id}, ${input.verdict.listingId}, ${input.verdict.policyVersionId}, ${input.verdict.verdict}, ${input.verdict.confidence},
          ${input.verdict.conditionGrade}, ${input.verdict.scamRisk},
          ${JSON.stringify(input.verdict.structuredAttributesJson)}::jsonb, ${input.verdict.worthExplanation}, ${input.verdict.modelCostMicros}, ${input.verdict.createdAt}
        )
        on conflict (listing_id, policy_version_id) do nothing
      `;
      await sql`
        insert into judge_receipts (id, verdict_id, typed_answers_json, deterministic_checks_json, veto_reasons, evidence_refs, created_at)
        values (${input.receipt.id}, ${input.receipt.verdictId}, ${JSON.stringify(input.receipt.typedAnswersJson)}::jsonb,
          ${JSON.stringify(input.receipt.deterministicChecks)}::jsonb, ${JSON.stringify(input.receipt.vetoReasons)}::jsonb,
          ${JSON.stringify(input.receipt.evidenceRefs)}::jsonb, ${input.receipt.createdAt})
        on conflict (verdict_id) do nothing
      `;
    };
    if (sqlClient) {
      await run(sqlClient);
      return;
    }
    await this.sql.begin(async (sql) => run(sql as never as HoardrDbClient["sql"]));
  }

  async latestVerdictForListing(listingId: string): Promise<(JudgeVerdictRecord & { receipt?: JudgeReceiptRecord }) | undefined> {
    const rows = await this.sql<Array<VerdictRow & {
      receipt_id: string | null;
      typed_answers_json: Record<string, unknown> | string | null;
      deterministic_checks_json: Array<{ key: string; passed: boolean; detail: string }> | string | null;
      veto_reasons: string[] | string | null;
      evidence_refs: string[] | string | null;
      receipt_created_at: Date | null;
    }>>`
      select v.id, v.listing_id, v.policy_version_id, v.verdict, v.confidence,
        v.condition_grade, v.scam_risk, v.structured_attributes_json, v.worth_explanation, v.model_cost_micros, v.created_at,
        r.id as receipt_id, r.typed_answers_json, r.deterministic_checks_json, r.veto_reasons, r.evidence_refs, r.created_at as receipt_created_at
      from verdicts v
      left join judge_receipts r on r.verdict_id = v.id
      where v.listing_id = ${listingId}
      order by v.created_at desc
      limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    const verdict = asVerdict(row);
    if (!row.receipt_id) return verdict;
    const receipt = asReceipt({
      id: row.receipt_id,
      verdict_id: row.id,
      typed_answers_json: row.typed_answers_json ?? {},
      deterministic_checks_json: row.deterministic_checks_json ?? [],
      veto_reasons: row.veto_reasons ?? [],
      evidence_refs: row.evidence_refs ?? [],
      created_at: row.receipt_created_at ?? new Date()
    }, verdict);
    return { ...verdict, receipt };
  }

  /* Plan 22 — listing_flags audit queue. Audit rows, not domain entities:
   * the routes call these directly (same precedent as latestVerdictForListing
   * at the detail endpoint), no domain-command envelope. Dedupe is the
   * findOpen → update-note path, not a unique index. */
  async insertListingFlag(flag: { id: string; listingId: string; flaggerId: string; reason: string; note?: string | undefined; snapshotJson: unknown }): Promise<void> {
    await this.sql`
      insert into listing_flags (id, listing_id, flagger_id, reason, note, snapshot_json, status, created_at)
      values (${flag.id}, ${flag.listingId}, ${flag.flaggerId}, ${flag.reason}, ${flag.note ?? null}, ${JSON.stringify(flag.snapshotJson)}::jsonb, 'open', now())
    `;
  }

  async findOpenListingFlag(flaggerId: string, listingId: string): Promise<ListingFlagRow | undefined> {
    const rows = await this.sql<ListingFlagRow[]>`
      select id, listing_id, flagger_id, reason, note, snapshot_json, status, resolution_json, created_at, resolved_at
      from listing_flags
      where flagger_id = ${flaggerId} and listing_id = ${listingId} and status = 'open'
      order by created_at desc limit 1
    `;
    return rows[0];
  }

  async updateListingFlagNote(id: string, input: { note?: string | undefined; reason: string }): Promise<void> {
    await this.sql`update listing_flags set note = ${input.note ?? null}, reason = ${input.reason} where id = ${id} and status = 'open'`;
  }

  async getListingFlag(id: string): Promise<ListingFlagRow | undefined> {
    const rows = await this.sql<ListingFlagRow[]>`
      select id, listing_id, flagger_id, reason, note, snapshot_json, status, resolution_json, created_at, resolved_at
      from listing_flags where id = ${id} limit 1
    `;
    return rows[0];
  }

  async listListingFlags(input: { status?: string | undefined; limit?: number } = {}): Promise<Array<ListingFlagRow & { listing_title: string | null }>> {
    const limit = Math.min(500, Math.max(1, input.limit ?? 100));
    if (input.status) {
      return this.sql<Array<ListingFlagRow & { listing_title: string | null }>>`
        select f.id, f.listing_id, f.flagger_id, f.reason, f.note, f.snapshot_json, f.status, f.resolution_json, f.created_at, f.resolved_at,
          l.title as listing_title
        from listing_flags f left join listings l on l.id = f.listing_id
        where f.status = ${input.status}
        order by f.created_at desc limit ${limit}
      `;
    }
    return this.sql<Array<ListingFlagRow & { listing_title: string | null }>>`
      select f.id, f.listing_id, f.flagger_id, f.reason, f.note, f.snapshot_json, f.status, f.resolution_json, f.created_at, f.resolved_at,
        l.title as listing_title
      from listing_flags f left join listings l on l.id = f.listing_id
      order by f.created_at desc limit ${limit}
    `;
  }

  async resolveListingFlag(id: string, input: { status: "resolved" | "dismissed"; resolutionJson: unknown; resolvedAt: string }): Promise<void> {
    await this.sql`
      update listing_flags
      set status = ${input.status}, resolution_json = ${JSON.stringify(input.resolutionJson)}::jsonb, resolved_at = ${input.resolvedAt}
      where id = ${id} and status = 'open'
    `;
  }

  async listPolicies(domain = "judge"): Promise<PolicyVersion[]> {
    const rows = await this.sql<PolicyRow[]>`
      select id, domain, version, status, config_json, metrics_json, created_at, promoted_at
      from policy_versions
      where domain = ${domain}
      order by version desc, created_at desc
    `;
    return rows.map(asPolicy);
  }

  async modelCostMicrosSince(isoStart: string): Promise<number> {
    const rows = await this.sql<Array<{ total: number | string | null }>>`
      select coalesce(sum(model_cost_micros), 0) as total
      from verdicts
      where created_at >= ${isoStart}
    `;
    return Number(rows[0]?.total ?? 0);
  }

  /** Rewrite estimate-seeded model_cost_micros with the gateway's metered
   * cost. Receipts carry typed_answers_json.generationIds (the AI Gateway
   * generation ids for every model call behind the verdict); each is looked
   * up via getGenerationInfo once usage ingests. Reconciled rows get
   * costReconciled stamped so the pass is idempotent; generations that still
   * 404 stay pending for the next sweep. */
  async reconcileModelCosts(input: { lookbackHours?: number; maxRows?: number } = {}): Promise<{ attempted: number; reconciled: number; pending: number }> {
    const lookbackHours = input.lookbackHours ?? 36;
    const maxRows = input.maxRows ?? 100;
    const cutoff = new Date(Date.now() - lookbackHours * 3_600_000).toISOString();
    const rows = await this.sql<Array<{ verdict_id: string; receipt_id: string; generation_ids: string[] }>>`
      select r.verdict_id, r.id as receipt_id, r.typed_answers_json -> 'generationIds' as generation_ids
      from judge_receipts r
      where r.created_at >= ${cutoff}
        and jsonb_typeof(r.typed_answers_json -> 'generationIds') = 'array'
        and jsonb_array_length(r.typed_answers_json -> 'generationIds') > 0
        and coalesce(r.typed_answers_json ->> 'costReconciled', 'false') != 'true'
      order by r.created_at desc
      limit ${maxRows}
    `;
    let reconciled = 0;
    let pending = 0;
    for (const row of rows) {
      const ids = Array.isArray(row.generation_ids) ? row.generation_ids.filter((id): id is string => typeof id === "string") : [];
      const realMicros = ids.length > 0 ? await generationCostMicros(ids).catch(() => undefined) : undefined;
      if (realMicros === undefined) {
        pending += 1;
        continue;
      }
      await this.sql`update verdicts set model_cost_micros = ${realMicros} where id = ${row.verdict_id}`;
      await this.sql`
        update judge_receipts
        set typed_answers_json = jsonb_set(typed_answers_json, '{costReconciled}', 'true'::jsonb)
        where id = ${row.receipt_id}
      `;
      reconciled += 1;
    }
    return { attempted: rows.length, reconciled, pending };
  }
}
