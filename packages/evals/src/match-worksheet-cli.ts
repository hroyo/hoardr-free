import { MATCH_CORPUS_WANTS } from "./match-corpus.js";
import { formatWorksheet, runWorksheet } from "./match-worksheet.js";

/**
 * Curation worksheet — per want, the real scorer's disposition of every
 * listing: admitted (with score/rankScore/effort/affinity + fulfillment
 * summary, sorted by rankScore) or withheld (geo / physics / tier floor).
 * Zero model spend.
 *
 * Usage:
 *   pnpm --dir packages/evals eval:worksheet              # all wants
 *   pnpm --dir packages/evals eval:worksheet design.credenza  # one want
 */
const wantKey = process.argv[2];
const wants = wantKey ? MATCH_CORPUS_WANTS.filter((want) => want.key === wantKey) : MATCH_CORPUS_WANTS;
if (wantKey && wants.length === 0) {
  console.error(`unknown want "${wantKey}" — keys:\n  ${MATCH_CORPUS_WANTS.map((want) => want.key).join("\n  ")}`);
  process.exit(1);
}

for (const want of wants) {
  const rows = await runWorksheet(want);
  console.log(formatWorksheet(want, rows));
}
