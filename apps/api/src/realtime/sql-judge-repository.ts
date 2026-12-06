import { createHash } from "node:crypto";
import type { JudgeVerdict, PolicyVersion } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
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
  fair_value_low_cents: number;
  fair_value_high_cents: number;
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
    fairValueLowCents: row.fair_value_low_cents,
    fairValueHighCents: row.fair_value_high_cents,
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

function policyId(input: { domain: string; version: number; configJson: Record<string, unknown> }): string {
  const digest = createHash("sha256").update(JSON.stringify([input.domain, input.version, input.configJson])).digest("hex").slice(0, 16);
  return `pol_${digest}`;
}

export class SqlJudgeRepository implements JudgeRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async ensurePolicyVersion(input: { domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion> {
    const id = policyId(input);
    const rows = await this.sql<PolicyRow[]>`
      insert into policy_versions (id, domain, version, status, config_json, metrics_json, promoted_at)
      values (${id}, ${input.domain}, ${input.version}, ${input.status}, ${JSON.stringify(input.configJson)}::jsonb, '{}'::jsonb,
        ${input.status === "PROMOTED" ? new Date().toISOString() : null})
      on conflict (domain, version) do update
      set status = excluded.status,
          config_json = excluded.config_json,
          promoted_at = coalesce(policy_versions.promoted_at, excluded.promoted_at)
      returning id, domain, version, status, config_json, metrics_json, created_at, promoted_at
    `;
    return asPolicy(rows[0]!);
  }

  async findVerdict(listingId: string, policyVersionId: string): Promise<JudgeVerdictRecord | undefined> {
    const rows = await this.sql<VerdictRow[]>`
      select id, listing_id, policy_version_id, verdict, confidence, fair_value_low_cents, fair_value_high_cents,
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
          id, listing_id, policy_version_id, verdict, confidence, fair_value_low_cents, fair_value_high_cents,
          condition_grade, scam_risk, structured_attributes_json, worth_explanation, model_cost_micros, created_at
        ) values (
          ${input.verdict.id}, ${input.verdict.listingId}, ${input.verdict.policyVersionId}, ${input.verdict.verdict}, ${input.verdict.confidence},
          ${input.verdict.fairValueLowCents}, ${input.verdict.fairValueHighCents}, ${input.verdict.conditionGrade}, ${input.verdict.scamRisk},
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
      select v.id, v.listing_id, v.policy_version_id, v.verdict, v.confidence, v.fair_value_low_cents, v.fair_value_high_cents,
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
}
