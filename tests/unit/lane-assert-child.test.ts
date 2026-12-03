import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";

function runAssertChild(env: Record<string, string | undefined>) {
  return spawnSync(process.execPath, ["scripts/lane/assert-child.js"], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      ...env
    },
    encoding: "utf8"
  });
}

describe("lane package-script guard", () => {
  it("refuses direct package-script execution without lane proof", () => {
    const result = runAssertChild({});
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/without HOARDR_LANE/);
  });

  it("accepts explicit root lane-file execution", () => {
    const result = runAssertChild({
      HOARDR_LANE: "dev",
      HOARDR_LANE_ENV_FILES: "/repo/env/dev.env",
      EXPO_NO_DOTENV: "1"
    });
    expect(result.status).toBe(0);
  });

  it("accepts a Vercel project build only when the project proves the same lane", () => {
    const result = runAssertChild({
      HOARDR_LANE: "dev",
      HOARDR_LANE_AUTHORITY: "vercel-project",
      VERCEL: "1",
      VERCEL_PROJECT_NAME: "hoardr-dev"
    });
    expect(result.status).toBe(0);
  });

  it("refuses a Vercel project/lane mismatch", () => {
    const result = runAssertChild({
      HOARDR_LANE: "prod",
      HOARDR_LANE_AUTHORITY: "vercel-project",
      VERCEL: "1",
      VERCEL_PROJECT_NAME: "hoardr-dev"
    });
    expect(result.status).toBe(2);
  });
});
