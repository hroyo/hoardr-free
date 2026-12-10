import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { controlledInheritedEnv, loadLaneEnv, validateLaneDistinction, validateLaneValues } from "./env.js";

const defaultRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * @returns {{ lane: "dev" | "prod"; args: string[]; explicit: boolean; envFiles: string[]; values: Record<string, string>; env: Record<string, string | undefined>; }}
 */
export function resolveAdminScriptLane(argv = process.argv.slice(2), root = defaultRoot) {
  const wantsProd = argv.includes("--prod");
  const wantsDev = argv.includes("--dev");
  if (wantsProd && wantsDev) {
    throw new Error("Pass either --dev or --prod, not both.");
  }

  const lane = wantsProd ? "prod" : "dev";
  const args = argv.filter((arg) => arg !== "--dev" && arg !== "--prod");
  const { values, files } = loadLaneEnv(root, lane);
  validateLaneValues(values, lane);
  validateLaneDistinction(root, values, lane);

  return {
    lane,
    args,
    explicit: wantsProd || wantsDev,
    envFiles: files,
    values,
    env: {
      ...controlledInheritedEnv(),
      ...values,
      HOARDR_LANE: lane,
      HOARDR_LANE_ENV_FILES: files.join(":"),
      EXPO_NO_DOTENV: "1"
    }
  };
}
