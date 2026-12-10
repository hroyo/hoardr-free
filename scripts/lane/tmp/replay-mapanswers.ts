import postgres from "postgres";
import { JevJudgeModelPort } from "../../../packages/core/src/ports/llm/jev-judge-model.js";
import { readFileSync } from "node:fs";

async function main() {
  const env = readFileSync("env/dev.env", "utf8");
  const url = env.match(/^DATABASE_URL_DIRECT=(.*)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, "");
  if (!url) throw new Error("no DATABASE_URL_DIRECT");
  const sql = postgres(url, { prepare: false, max: 1 });
  const rows = await sql`
    select v.listing_id, r.typed_answers_json->'jevRaw' as raw
    from verdicts v join judge_receipts r on r.verdict_id = v.id
    where v.listing_id in ('lst_d38921c3-b1b3-45ef-a33c-46e81caf4fc0','lst_39747000-603b-413e-bf05-c6dd29b46a9b','lst_3e62b52c-3fb8-4b8e-98a9-91d5e1d8bc85','lst_46dd7c94-3644-44a6-b4ff-d8895f3ac8ba')
    order by v.listing_id`;
  const port = new JevJudgeModelPort();
  for (const row of rows) {
    const mapped = (port as unknown as { mapAnswers: (i: unknown, r: unknown) => Record<string, unknown> }).mapAnswers({}, row.raw);
    const catalog = mapped.catalog as { physical?: { quantityShape?: string } } | undefined;
    const evidence = mapped.evidence as { infoGaps?: string[] } | undefined;
    console.log(row.listing_id, JSON.stringify({
      postingMode: mapped.postingMode,
      qtyShape: catalog?.physical?.quantityShape,
      sufficient: mapped.evidenceSufficient,
      junk: mapped.junkSignals,
      gaps: evidence?.infoGaps
    }));
  }
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
