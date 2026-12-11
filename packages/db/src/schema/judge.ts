import { sql } from "drizzle-orm";
import { doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";

export const policyVersions = pgTable("policy_versions", {
    id: text("id").primaryKey(),
    domain: text("domain").notNull(),
    version: integer("version").notNull().default(1),
    status: text("status", { enum: ["DRAFT", "EVALUATING", "PROMOTED", "REJECTED", "ROLLED_BACK"] }).notNull().default("DRAFT"),
    configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default({}),
    metricsJson: jsonb("metrics_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    promotedAt: timestamp("promoted_at", { withTimezone: true })
}, (table) => [
    uniqueIndex("policy_versions_domain_version_unique").on(table.domain, table.version),
    uniqueIndex("policy_versions_one_promoted_per_domain").on(table.domain).where(sql`status = 'PROMOTED'`),
    uniqueIndex("policy_versions_one_evaluating_per_domain").on(table.domain).where(sql`status = 'EVALUATING'`),
    index("policy_versions_domain_status_idx").on(table.domain, table.status)
]);

export const verdicts = pgTable("verdicts", {
    id: text("id").primaryKey(),
    listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    policyVersionId: text("policy_version_id").notNull().references(() => policyVersions.id, { onDelete: "restrict" }),
    verdict: text("verdict", { enum: ["keeper", "reject", "needs_review"] }).notNull(),
    confidence: doublePrecision("confidence").notNull(),
    fairValueLowCents: integer("fair_value_low_cents").notNull().default(0),
    fairValueHighCents: integer("fair_value_high_cents").notNull().default(0),
    conditionGrade: text("condition_grade", { enum: ["new", "like_new", "good", "fair", "poor", "unknown"] }).notNull().default("unknown"),
    scamRisk: doublePrecision("scam_risk").notNull().default(0),
    structuredAttributesJson: jsonb("structured_attributes_json").$type<Record<string, unknown>>().notNull().default({}),
    worthExplanation: text("worth_explanation").notNull().default(""),
    modelCostMicros: integer("model_cost_micros").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
    uniqueIndex("verdicts_listing_policy_unique").on(table.listingId, table.policyVersionId),
    index("verdicts_listing_created_idx").on(table.listingId, table.createdAt),
    index("verdicts_verdict_idx").on(table.verdict)
]);

export const judgeReceipts = pgTable("judge_receipts", {
    id: text("id").primaryKey(),
    verdictId: text("verdict_id").notNull().references(() => verdicts.id, { onDelete: "cascade" }),
    typedAnswersJson: jsonb("typed_answers_json").$type<Record<string, unknown>>().notNull().default({}),
    deterministicChecksJson: jsonb("deterministic_checks_json").$type<Array<{ key: string; passed: boolean; detail: string }>>().notNull().default([]),
    vetoReasons: jsonb("veto_reasons").$type<string[]>().notNull().default([]),
    evidenceRefs: jsonb("evidence_refs").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
    uniqueIndex("judge_receipts_verdict_unique").on(table.verdictId)
]);

/** Plan 22 — the flag → queue → resolve-and-diff audit loop. snapshot_json
 * freezes raw category + catalog projection + verdict + policyVersionId AT
 * FLAG TIME; resolution_json records the post-fix re-judgment diff. */
export const listingFlags = pgTable("listing_flags", {
    id: text("id").primaryKey(),
    listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    flaggerId: text("flagger_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason", { enum: ["wrong_category", "missing_canonical", "needs_audit", "other"] }).notNull(),
    note: text("note"),
    snapshotJson: jsonb("snapshot_json").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: ["open", "resolved", "dismissed"] }).notNull().default("open"),
    resolutionJson: jsonb("resolution_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true })
}, (table) => [
    index("listing_flags_status_created_idx").on(table.status, table.createdAt),
    index("listing_flags_listing_idx").on(table.listingId)
]);

export const judgeTables = {
    policyVersions,
    verdicts,
    judgeReceipts,
    listingFlags
};
