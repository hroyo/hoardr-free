#!/usr/bin/env tsx
import postgres from "postgres";
import {
  appendPolicyLifecycleEntry,
  applyJudgePolicyPatches,
  compareGoldenEvaluations,
  evaluateJudgePolicyGolden,
  formatPolicyComparison,
  isGoldenEvaluationArtifact,
  attachGoldenEvaluationArtifact,
  judgeGoldenCorpusHash,
  judgePolicyVersionId,
  promotionGateFailures,
  readGoldenEvaluationArtifactForCorpus,
  readShadowDivergenceArtifact,
  type GoldenEvaluationArtifact,
  type JudgePolicyVersionRow,
  type PolicyLifecycleAuditEntry
} from "../../packages/evals/src/policy-lifecycle.js";
import { parseJudgePolicyConfigJson } from "../../packages/core/src/domains/judge/service.js";
import { resolveAdminScriptLane } from "./script-lane.js";

type PolicyRow = {
  id: string;
  domain: string;
  version: number;
  status: JudgePolicyVersionRow["status"];
  config_json: Record<string, unknown> | string;
  metrics_json: Record<string, unknown> | string;
  created_at: Date | string;
  promoted_at: Date | string | null;
};

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asPolicy(row: PolicyRow): JudgePolicyVersionRow {
  return {
    id: row.id,
    domain: row.domain,
    version: row.version,
    status: row.status,
    configJson: jsonObject(row.config_json),
    metricsJson: jsonObject(row.metrics_json),
    createdAt: iso(row.created_at),
    ...(row.promoted_at ? { promotedAt: iso(row.promoted_at) } : {})
  };
}

function usage(): never {
  console.error(`Usage:
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] list
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] create [key=value ...]
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] evaluate <policyVersionId>
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] activate-shadow <policyVersionId>
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] reject-shadow <policyVersionId>
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] compare <candidatePolicyVersionId> [incumbentPolicyVersionId]
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] promote <candidatePolicyVersionId>
  pnpm exec tsx scripts/lane/eval-policy.ts [--dev|--prod] rollback <priorPolicyVersionId>

Patchable keys: minKeeperConfidence, maxModelCostMicrosPerDay,
missingPhotoAction, requireTier1ForKeeper, maxPostAgeHours, liveAnimalAction,
paymentRequiredAction, barterAction.
Optional keys may be deleted with an empty patch value (e.g. maxPostAgeHours=).`);
  process.exit(2);
}

const { lane, args, values } = resolveAdminScriptLane();
const [command, ...commandArgs] = args;
if (!command) usage();
const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) {
  throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env. Never run policy lifecycle commands over a pooled or ambient connection.`);
}
const sql = postgres(connectionString, { prepare: false, max: 1 });

async function listPolicyRows(): Promise<JudgePolicyVersionRow[]> {
  const rows = await sql<PolicyRow[]>`
    select id, domain, version, status, config_json, metrics_json, created_at, promoted_at
    from policy_versions
    where domain = 'judge'
    order by version asc, created_at asc
  `;
  return rows.map(asPolicy);
}

async function requirePolicy(id: string): Promise<JudgePolicyVersionRow> {
  const rows = await sql<PolicyRow[]>`
    select id, domain, version, status, config_json, metrics_json, created_at, promoted_at
    from policy_versions
    where domain = 'judge' and id = ${id}
    limit 1
  `;
  if (!rows[0]) throw new Error(`No judge policy row found with id ${id}.`);
  return asPolicy(rows[0]);
}

async function requirePromotedPolicy(): Promise<JudgePolicyVersionRow> {
  const rows = await sql<PolicyRow[]>`
    select id, domain, version, status, config_json, metrics_json, created_at, promoted_at
    from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  if (rows.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy, found ${rows.length}. Resolve policy state manually before lifecycle operations.`);
  return asPolicy(rows[0]!);
}

function requireValidConfig(policy: JudgePolicyVersionRow): void {
  const parsed = parseJudgePolicyConfigJson(policy.configJson);
  if ("error" in parsed) throw new Error(`${policy.id} has invalid config_json: ${parsed.error}`);
}

function requireGolden(policy: JudgePolicyVersionRow): GoldenEvaluationArtifact {
  const corpusHash = judgeGoldenCorpusHash();
  const artifact = readGoldenEvaluationArtifactForCorpus(policy.metricsJson, corpusHash);
  if (!artifact || !isGoldenEvaluationArtifact(artifact)) {
    throw new Error(`${policy.id} has no valid immutable golden evaluation artifact for corpus ${corpusHash}. Run evaluate first; never hand-write metrics_json.`);
  }
  if (artifact.policyVersionId !== policy.id) {
    throw new Error(`${policy.id} carries a golden artifact for ${artifact.policyVersionId}; evidence cannot be copied across policy versions.`);
  }
  return artifact;
}

async function transitionPromoted(input: {
  action: "promote" | "rollback";
  candidate: JudgePolicyVersionRow;
  incumbent: JudgePolicyVersionRow;
  allowedCandidateStatuses: Array<JudgePolicyVersionRow["status"]>;
  comparison?: ReturnType<typeof compareGoldenEvaluations>;
}) {
  const now = new Date().toISOString();
  const shadow = readShadowDivergenceArtifact(input.candidate.metricsJson);
  const audit: PolicyLifecycleAuditEntry = {
    at: now,
    lane,
    action: input.action,
    actor: "eval-policy-cli",
    candidatePolicyVersionId: input.candidate.id,
    previousPromotedPolicyVersionId: input.incumbent.id,
    ...(input.comparison ? { comparison: input.comparison } : {}),
    ...(shadow ? { shadow } : {})
  };
  const candidateMetrics = appendPolicyLifecycleEntry(input.candidate.metricsJson, audit);
  const incumbentMetrics = appendPolicyLifecycleEntry(input.incumbent.metricsJson, audit);

  return await sql.begin(async (tx) => {
    const demoted = await tx`
      update policy_versions
      set status = 'ROLLED_BACK', metrics_json = ${tx.json(incumbentMetrics)}::jsonb
      where id = ${input.incumbent.id} and domain = 'judge' and status = 'PROMOTED'
      returning id
    `;
    if (demoted.length !== 1) throw new Error(`Could not demote incumbent ${input.incumbent.id}; aborting before promotion.`);

    const promoted = await tx`
      update policy_versions
      set status = 'PROMOTED', promoted_at = ${now}, metrics_json = ${tx.json(candidateMetrics)}::jsonb
      where id = ${input.candidate.id} and domain = 'judge' and status = any(${input.allowedCandidateStatuses})
      returning id
    `;
    if (promoted.length !== 1) throw new Error(`Could not promote candidate ${input.candidate.id} from status ${input.candidate.status}; transaction rolled back.`);

    const verification = await tx<Array<{ count: string | number }>>`
      select count(*) as count from policy_versions where domain = 'judge' and status = 'PROMOTED'
    `;
    if (Number(verification[0]?.count ?? 0) !== 1) throw new Error("Promotion transaction observed ambiguous promoted state; rolling back.");
    return { audit, promotedId: input.candidate.id, demotedId: input.incumbent.id };
  });
}

try {
  if (command === "list") {
    const policies = await listPolicyRows();
    console.log(JSON.stringify({
      lane,
      policies: policies.map((policy) => ({
        id: policy.id,
        version: policy.version,
        status: policy.status,
        promotedAt: policy.promotedAt,
        goldenVerdictAgreementRate: readGoldenEvaluationArtifactForCorpus(policy.metricsJson)?.metrics.verdictAgreementRate,
        goldenCompositeAgreementRate: readGoldenEvaluationArtifactForCorpus(policy.metricsJson)?.metrics.agreementRate,
        lifecycleEntries: Array.isArray(policy.metricsJson.lifecycle) ? policy.metricsJson.lifecycle.length : 0
      }))
    }, null, 2));
  } else if (command === "create") {
    const incumbent = await requirePromotedPolicy();
    requireValidConfig(incumbent);
    const policies = await listPolicyRows();
    const version = Math.max(...policies.map((policy) => policy.version), 0) + 1;
    const configJson = applyJudgePolicyPatches(incumbent.configJson, commandArgs);
    const id = judgePolicyVersionId({ domain: "judge", version, configJson });
    await sql`
      insert into policy_versions (id, domain, version, status, config_json, metrics_json, promoted_at)
      values (${id}, 'judge', ${version}, 'DRAFT', ${sql.json(configJson)}::jsonb, ${sql.json({})}::jsonb, null)
    `;
    console.log(JSON.stringify({ lane, action: "create", id, version, status: "DRAFT", copiedFrom: incumbent.id, patches: commandArgs, configJson }, null, 2));
  } else if (command === "evaluate") {
    const [id] = commandArgs;
    if (!id || commandArgs.length !== 1) usage();
    const candidate = await requirePolicy(id);
    const incumbent = candidate.status === "PROMOTED" ? await requirePromotedPolicy() : undefined;
    const incumbentBootstrap = incumbent?.id === candidate.id;
    if (candidate.status !== "DRAFT" && !incumbentBootstrap) throw new Error(`evaluate expects a DRAFT policy; ${id} is ${candidate.status}. The sole exception is bootstrapping or corpus-rebaselining golden evidence onto the current PROMOTED incumbent.`);
    requireValidConfig(candidate);
    const currentCorpusHash = judgeGoldenCorpusHash();
    if (readGoldenEvaluationArtifactForCorpus(candidate.metricsJson, currentCorpusHash)) {
      throw new Error(`${id} already has an immutable golden evaluation artifact for corpus ${currentCorpusHash}.`);
    }
    const artifact = await evaluateJudgePolicyGolden({ ...candidate, incumbentBootstrap });
    const metricsJson = attachGoldenEvaluationArtifact(candidate.metricsJson, artifact);
    const written = await sql`
      update policy_versions
      set metrics_json = ${sql.json(metricsJson)}::jsonb
      where id = ${id} and domain = 'judge' and metrics_json = ${sql.json(candidate.metricsJson)}::jsonb
      returning id
    `;
    if (written.length !== 1) throw new Error(`Could not write immutable golden artifact for ${id}; policy metrics changed concurrently or the corpus artifact already exists.`);
    console.log(JSON.stringify({
      lane,
      action: "evaluate",
      id,
      status: candidate.status,
      incumbentBootstrap,
      corpusHash: artifact.corpusHash,
      fixtureCount: artifact.fixtureCount,
      verdictAgreementRate: artifact.metrics.verdictAgreementRate,
      compositeAgreementRate: artifact.metrics.agreementRate,
      extractionAgreementRate: artifact.metrics.extractionAgreementRate,
      injectionOutcomeImprovedCount: artifact.metrics.injectionOutcomeImprovedCount,
      schemaFailures: artifact.metrics.schemaFailures
    }, null, 2));
  } else if (command === "activate-shadow") {
    const [id] = commandArgs;
    if (!id || commandArgs.length !== 1) usage();
    const candidate = await requirePolicy(id);
    if (candidate.status !== "DRAFT") throw new Error(`activate-shadow expects a DRAFT policy; ${id} is ${candidate.status}.`);
    requireValidConfig(candidate);
    requireGolden(candidate);
    const evaluating = await sql<Array<{ id: string }>>`select id from policy_versions where domain = 'judge' and status = 'EVALUATING'`;
    if (evaluating.length > 0) throw new Error(`One EVALUATING judge policy already exists (${evaluating.map((row) => row.id).join(", ")}); reject or promote it before activating another.`);
    const updated = await sql`
      update policy_versions
      set status = 'EVALUATING'
      where id = ${id} and domain = 'judge' and status = 'DRAFT'
      returning id
    `;
    if (updated.length !== 1) throw new Error(`Could not activate ${id} for shadow evaluation; status changed concurrently.`);
    console.log(JSON.stringify({ lane, action: "activate-shadow", id, status: "EVALUATING" }, null, 2));
  } else if (command === "reject-shadow") {
    const [id] = commandArgs;
    if (!id || commandArgs.length !== 1) usage();
    const candidate = await requirePolicy(id);
    if (candidate.status !== "EVALUATING") throw new Error(`reject-shadow expects an EVALUATING policy; ${id} is ${candidate.status}.`);
    const updated = await sql`
      update policy_versions
      set status = 'REJECTED'
      where id = ${id} and domain = 'judge' and status = 'EVALUATING'
      returning id
    `;
    if (updated.length !== 1) throw new Error(`Could not reject shadow candidate ${id}; status changed concurrently.`);
    console.log(JSON.stringify({ lane, action: "reject-shadow", id, status: "REJECTED" }, null, 2));
  } else if (command === "compare") {
    const [candidateId, incumbentIdArg] = commandArgs;
    if (!candidateId || commandArgs.length > 2) usage();
    const candidate = await requirePolicy(candidateId);
    const incumbent = incumbentIdArg ? await requirePolicy(incumbentIdArg) : await requirePromotedPolicy();
    const comparison = compareGoldenEvaluations(requireGolden(incumbent), requireGolden(candidate));
    console.log(formatPolicyComparison(comparison));
  } else if (command === "promote") {
    const [id] = commandArgs;
    if (!id || commandArgs.length !== 1) usage();
    const candidate = await requirePolicy(id);
    const incumbent = await requirePromotedPolicy();
    if (candidate.id === incumbent.id) throw new Error(`${id} is already PROMOTED.`);
    if (!["DRAFT", "EVALUATING"].includes(candidate.status)) throw new Error(`promote expects a DRAFT or EVALUATING candidate; ${id} is ${candidate.status}. Use rollback for a prior ROLLED_BACK version.`);
    requireValidConfig(candidate);
    requireValidConfig(incumbent);
    // Stored artifacts prove that evaluation happened and preserve immutable
    // history, but promotion never trusts their summary numbers. Golden replay
    // is fixture-backed and zero-cost, so recompute both sides at the gate and
    // compare the fresh evidence.
    requireGolden(incumbent);
    requireGolden(candidate);
    const incumbentGolden = await evaluateJudgePolicyGolden({ ...incumbent, incumbentBootstrap: true });
    const candidateGolden = await evaluateJudgePolicyGolden(candidate);
    const failures = promotionGateFailures({ incumbent: incumbentGolden, candidate: candidateGolden, candidateMetricsJson: candidate.metricsJson });
    if (failures.length > 0) throw new Error(`Promotion refused by freshly recomputed hard gates:\n- ${failures.join("\n- ")}`);
    const comparison = compareGoldenEvaluations(incumbentGolden, candidateGolden);
    const result = await transitionPromoted({ action: "promote", candidate, incumbent, allowedCandidateStatuses: ["DRAFT", "EVALUATING"], comparison });
    console.log(JSON.stringify({ lane, action: "promote", goldenEvidence: "freshly_recomputed_at_promotion", ...result }, null, 2));
  } else if (command === "rollback") {
    const [id] = commandArgs;
    if (!id || commandArgs.length !== 1) usage();
    const candidate = await requirePolicy(id);
    const incumbent = await requirePromotedPolicy();
    if (candidate.id === incumbent.id) throw new Error(`${id} is already PROMOTED.`);
    if (candidate.status !== "ROLLED_BACK") throw new Error(`rollback expects a prior ROLLED_BACK policy; ${id} is ${candidate.status}.`);
    requireValidConfig(candidate);
    const result = await transitionPromoted({ action: "rollback", candidate, incumbent, allowedCandidateStatuses: ["ROLLED_BACK"] });
    console.log(JSON.stringify({ lane, action: "rollback", ...result }, null, 2));
  } else {
    usage();
  }
} finally {
  await sql.end({ timeout: 5 });
}
